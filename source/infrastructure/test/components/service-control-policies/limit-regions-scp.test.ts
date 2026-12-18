// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// Evaluates the region SCP, as deployed with given parameters, against sample
// requests. A snapshot shows the policy text; only evaluation shows that IAM
// and STS work when us-east-1 is not a managed Region.

import { CfnCondition, CfnParameter, Fn, Stack } from "aws-cdk-lib";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { getInnovationSandboxLimitRegionsScp } from "@amzn/innovation-sandbox-infrastructure/components/service-control-policies/isb-get-scp";

const SCP_DIR = path.resolve(
  __dirname,
  "../../../lib/components/service-control-policies",
);
const NAMESPACE = "myisb";
const SCP_SIZE_LIMIT = 5120;

// PolicyDocument.toJSON() is untyped, and aws-cdk-lib exports no type for policy
// JSON. These type the intrinsic resolver and the fields isDenied reads.
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
interface Statement {
  Sid: string;
  Effect: "Allow" | "Deny";
  Action?: string | string[];
  NotAction?: string | string[];
  Condition?: Record<string, Record<string, string | string[]>>;
}
interface Policy {
  Version: string;
  Statement: Statement[];
}

// Deploy-time parameter values for one simulated installation.
interface Deployment {
  managedRegions: string[];
  principalExceptions?: string[];
  bedrockPatterns?: string[];
}

// The request context isDenied evaluates.
interface Request {
  action: string;
  region: string;
  principal: string;
}

/**
 * Synthesizes the SCP with deploy-time parameters, then resolves the
 * intrinsics the policy uses (Ref, Fn::If, Fn::Join, Fn::Split) with the given
 * parameter values, as CloudFormation would.
 */
function deployedPolicy({
  managedRegions,
  principalExceptions = [""],
  bedrockPatterns = [""],
}: Deployment): Policy {
  const stack = new Stack();
  const regions = new CfnParameter(stack, "IsbManagedRegions", {
    type: "CommaDelimitedList",
  });
  const exceptions = new CfnParameter(stack, "AdditionalPrincipalExceptions", {
    type: "CommaDelimitedList",
  });
  const patterns = new CfnParameter(stack, "BedrockPatterns", {
    type: "CommaDelimitedList",
  });
  const hasExceptions = new CfnCondition(stack, "HasExceptions", {
    expression: Fn.conditionNot(
      Fn.conditionEquals(Fn.join("", exceptions.valueAsList), ""),
    ),
  });
  const hasPatterns = new CfnCondition(stack, "HasPatterns", {
    expression: Fn.conditionNot(
      Fn.conditionEquals(Fn.join("", patterns.valueAsList), ""),
    ),
  });

  // Builds the shipped template, with the parameters as unresolved tokens.
  const document = getInnovationSandboxLimitRegionsScp({
    namespace: NAMESPACE,
    isbManagedRegions: regions.valueAsList,
    scpDirectoryPath: SCP_DIR,
    additionalPrincipalExceptions: exceptions.valueAsList,
    hasAdditionalPrincipalExceptionsConditionId: hasExceptions.logicalId,
    bedrockInferenceProfilePatterns: patterns.valueAsList,
    hasBedrockInferenceProfilePatternsConditionId: hasPatterns.logicalId,
  });

  const parameters: Record<string, string[]> = {
    IsbManagedRegions: managedRegions,
    AdditionalPrincipalExceptions: principalExceptions,
    BedrockPatterns: bedrockPatterns,
  };
  const conditions: Record<string, boolean> = {
    HasExceptions: principalExceptions.join("") !== "",
    HasPatterns: bedrockPatterns.join("") !== "",
  };
  const resolve = (value: Json): Json => {
    if (Array.isArray(value)) return value.map(resolve);
    if (value === null || typeof value !== "object") return value;
    if ("Ref" in value) {
      const resolved = parameters[value.Ref as string];
      if (!resolved) throw new Error(`unknown Ref ${String(value.Ref)}`);
      return resolved;
    }
    if ("Fn::If" in value) {
      const [condition, whenTrue, whenFalse] = value["Fn::If"] as Json[];
      return resolve(conditions[condition as string] ? whenTrue! : whenFalse!);
    }
    if ("Fn::Join" in value) {
      const [separator, parts] = value["Fn::Join"] as [string, Json];
      return (resolve(parts) as Json[]).flat().join(separator);
    }
    if ("Fn::Split" in value) {
      const [separator, source] = value["Fn::Split"] as [string, Json];
      return (resolve(source) as string).split(separator);
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, resolve(inner)]),
    );
  };
  return resolve(stack.resolve(document.toJSON()) as Json) as unknown as Policy;
}

const toList = (value: string | string[] | undefined): string[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

// Unlike ArnLike, which matches each ARN segment separately, "*" here can span colons.
const iamWildcardToRegExp = (pattern: string, flags = "") =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".")}$`,
    flags,
  );

/**
 * Evaluates only the parts of SCP semantics this policy uses: Action and
 * NotAction wildcards, and the StringNotEquals, StringNotEqualsIgnoreCase and
 * ArnNotLike operators, which are true when the request lacks the key. This
 * checks our reading of the policy, not AWS's evaluation; no suitable offline
 * library evaluates SCPs.
 */
function isDenied(policy: Policy, request: Request): boolean {
  const context: Record<string, string> = {
    "aws:RequestedRegion": request.region,
    "aws:PrincipalARN": request.principal,
  };
  return policy.Statement.some((statement) => {
    if (statement.Effect !== "Deny") return false;
    const matches = (pattern: string) =>
      iamWildcardToRegExp(pattern, "i").test(request.action);
    const actionMatches = statement.Action
      ? toList(statement.Action).some(matches)
      : !toList(statement.NotAction).some(matches);
    if (!actionMatches) return false;
    return Object.entries(statement.Condition ?? {}).every(([operator, keys]) =>
      Object.entries(keys).every(([key, rawValues]) => {
        const actual = context[key];
        if (actual === undefined) return true;
        const values = toList(rawValues);
        switch (operator) {
          case "StringNotEquals":
            return !values.includes(actual);
          case "StringNotEqualsIgnoreCase":
            return !values.some(
              (v) => v.toLowerCase() === actual.toLowerCase(),
            );
          case "ArnNotLike":
            return !values.some((v) => iamWildcardToRegExp(v).test(actual));
          default:
            throw new Error(`unsupported condition operator ${operator}`);
        }
      }),
    );
  });
}

const LEASE_USER =
  "arn:aws:iam::123456789012:role/aws-reserved/sso.amazonaws.com/eu-west-1/AWSReservedSSO_myisb_IsbUsers_0123456789abcdef";
const ISB_ROLE = `arn:aws:iam::123456789012:role/InnovationSandbox-${NAMESPACE}-SandboxAccountRole`;

describe("Region restriction SCP", () => {
  const managedRegions = ["eu-west-1", "us-west-2"];
  const policyWithoutUsEast1 = deployedPolicy({ managedRegions });
  const leaseUserDenied =
    (policy: Policy) => (action: string, region: string) =>
      isDenied(policy, { action, region, principal: LEASE_USER });
  const deniedWithoutUsEast1 = leaseUserDenied(policyWithoutUsEast1);

  it("allows IAM, which reports us-east-1, without us-east-1 as a managed Region", () => {
    expect(deniedWithoutUsEast1("iam:ListRoles", "us-east-1")).toBe(false);
    expect(deniedWithoutUsEast1("iam:CreateRole", "us-east-1")).toBe(false);
  });

  it("allows the other global services, which report us-east-1, without us-east-1 as a managed Region", () => {
    expect(
      deniedWithoutUsEast1("cloudfront:CreateDistribution", "us-east-1"),
    ).toBe(false);
    expect(deniedWithoutUsEast1("route53:CreateHostedZone", "us-east-1")).toBe(
      false,
    );
    expect(deniedWithoutUsEast1("budgets:ModifyBudget", "us-east-1")).toBe(
      false,
    );
    // Regional services stay denied there; bucket listing works through a managed Region.
    expect(deniedWithoutUsEast1("s3:ListAllMyBuckets", "us-east-1")).toBe(true);
    expect(deniedWithoutUsEast1("s3:ListAllMyBuckets", "us-west-2")).toBe(
      false,
    );
    expect(deniedWithoutUsEast1("acm:RequestCertificate", "us-east-1")).toBe(
      true,
    );
  });

  it("denies regional services in an unmanaged us-east-1", () => {
    expect(deniedWithoutUsEast1("ec2:RunInstances", "us-east-1")).toBe(true);
    expect(deniedWithoutUsEast1("s3:CreateBucket", "us-east-1")).toBe(true);
    expect(deniedWithoutUsEast1("ec2:RunInstances", "eu-west-1")).toBe(false);
    expect(deniedWithoutUsEast1("ec2:RunInstances", "us-west-2")).toBe(false);
  });

  it("allows STS only in the managed Regions and us-east-1", () => {
    expect(deniedWithoutUsEast1("sts:AssumeRole", "eu-central-1")).toBe(true);
    expect(deniedWithoutUsEast1("sts:AssumeRole", "eu-west-1")).toBe(false);
    expect(deniedWithoutUsEast1("sts:AssumeRole", "us-west-2")).toBe(false);
    // The global STS endpoint and regional us-east-1 both report us-east-1.
    expect(deniedWithoutUsEast1("sts:AssumeRole", "us-east-1")).toBe(false);
  });

  it("denies IAM outside the managed Regions and us-east-1", () => {
    expect(deniedWithoutUsEast1("iam:CreateRole", "ap-south-1")).toBe(true);
  });

  it("denies the other global services outside the managed Regions and us-east-1", () => {
    expect(
      deniedWithoutUsEast1("cloudfront:CreateDistribution", "ap-south-1"),
    ).toBe(true);
    expect(deniedWithoutUsEast1("route53:CreateHostedZone", "ap-south-1")).toBe(
      true,
    );
    expect(deniedWithoutUsEast1("budgets:ModifyBudget", "ap-south-1")).toBe(
      true,
    );
  });

  it("keeps the current behavior when us-east-1 is a managed Region", () => {
    const deniedWithUsEast1 = leaseUserDenied(
      deployedPolicy({ managedRegions: ["us-east-1", ...managedRegions] }),
    );

    expect(deniedWithUsEast1("ec2:RunInstances", "us-east-1")).toBe(false);
    expect(deniedWithUsEast1("iam:CreateRole", "us-east-1")).toBe(false);
    expect(deniedWithUsEast1("ec2:RunInstances", "ap-south-1")).toBe(true);
    expect(deniedWithUsEast1("sts:AssumeRole", "ap-south-1")).toBe(true);
  });

  it.each([
    ["ec2:RunInstances", "us-east-1"],
    ["iam:CreateRole", "ap-south-1"],
    ["sts:AssumeRole", "eu-central-1"],
  ])("exempts the ISB roles from %s in %s", (action, region) => {
    expect(
      isDenied(policyWithoutUsEast1, { action, region, principal: ISB_ROLE }),
    ).toBe(false);
  });

  it("applies additional principal exceptions to both statements, only when set", () => {
    const exception = "arn:aws:iam::*:role/PlatformAutomation*";
    const principal = "arn:aws:iam::123456789012:role/PlatformAutomationDeploy";
    const withException = deployedPolicy({
      managedRegions,
      principalExceptions: [exception],
    });

    expect(
      withException.Statement.map(
        (s) => s.Condition!.ArnNotLike!["aws:PrincipalARN"],
      ),
    ).toEqual([
      expect.arrayContaining([exception]),
      expect.arrayContaining([exception]),
    ]);
    expect(
      isDenied(withException, {
        action: "iam:CreateRole",
        region: "ap-south-1",
        principal,
      }),
    ).toBe(false);
    expect(
      isDenied(policyWithoutUsEast1, {
        action: "iam:CreateRole",
        region: "ap-south-1",
        principal,
      }),
    ).toBe(true);
  });

  it("adds the Bedrock inference-profile exemption to DenyRegionAccess only", () => {
    const pattern = "arn:aws:bedrock:*:*:inference-profile/*";
    const withBedrock = deployedPolicy({
      managedRegions,
      bedrockPatterns: [pattern],
    });
    const bedrockKey = (policy: Policy) =>
      policy.Statement.map(
        (s) => s.Condition!.ArnNotLike!["bedrock:InferenceProfileArn"],
      );

    expect(bedrockKey(withBedrock)).toEqual([[pattern], undefined]);
    expect(bedrockKey(policyWithoutUsEast1)).toEqual([undefined, undefined]);
  });

  it("stays under the SCP size limit with a large deployment", () => {
    const commercialRegions = [
      "us-east-1",
      "us-east-2",
      "us-west-1",
      "us-west-2",
      "af-south-1",
      "ap-east-1",
      "ap-east-2",
      "ap-south-1",
      "ap-south-2",
      "ap-southeast-1",
      "ap-southeast-2",
      "ap-southeast-3",
      "ap-southeast-4",
      "ap-southeast-5",
      "ap-southeast-7",
      "ap-northeast-1",
      "ap-northeast-2",
      "ap-northeast-3",
      "ca-central-1",
      "ca-west-1",
      "eu-central-1",
      "eu-central-2",
      "eu-west-1",
      "eu-west-2",
      "eu-west-3",
      "eu-south-1",
      "eu-south-2",
      "eu-north-1",
      "il-central-1",
      "me-south-1",
      "me-central-1",
      "mx-central-1",
      "sa-east-1",
    ];
    const policy = deployedPolicy({
      managedRegions: commercialRegions,
      principalExceptions: Array.from(
        { length: 5 },
        (_, i) =>
          `arn:aws:iam::*:role/platform/automation/OrganizationPipelineRole${i}*`,
      ),
      bedrockPatterns: [
        "arn:aws:bedrock:*:*:inference-profile/us.*",
        "arn:aws:bedrock:*:*:inference-profile/eu.*",
        "arn:aws:bedrock:*:*:inference-profile/global.*",
      ],
    });

    expect(JSON.stringify(policy).length).toBeLessThan(SCP_SIZE_LIMIT);
  });
});
