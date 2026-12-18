// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { ArnFormat, Stack } from "aws-cdk-lib";
import { Effect, PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Construct } from "constructs";
import path from "node:path";

import { LogGroupRetentionLambdaEnvironmentSchema } from "@amzn/innovation-sandbox-commons/lambda/environments/log-group-retention-lambda-environment.js";
import { IsbLambdaFunctionCustomResource } from "@amzn/innovation-sandbox-infrastructure/components/isb-lambda-function-custom-resource";

export interface LogGroupRetentionProps {
  readonly namespace: string;
  /** Log groups an AWS service creates on first use, so the stack cannot own them. */
  readonly logGroupNames: string[];
  readonly retentionInDays: number;
}

/**
 * Sets retention on service-created log groups. Unlike CDK's LogRetention,
 * the provider's IAM is scoped to the named log groups instead of `*`.
 */
export class LogGroupRetention extends Construct {
  constructor(scope: Construct, id: string, props: LogGroupRetentionProps) {
    super(scope, id);

    // The construct id becomes the function name (ISB-<id>-<namespace>), so it
    // must be unique across the stack.
    const customResource = new IsbLambdaFunctionCustomResource(
      this,
      "LogGroupRetention",
      {
        description:
          "Custom resource lambda provider that sets retention on service-created log groups",
        entry: path.join(
          __dirname,
          "..",
          "..",
          "..",
          "..",
          "lambdas",
          "custom-resources",
          "log-group-retention",
          "src",
          "log-group-retention-handler.ts",
        ),
        handler: "handler",
        namespace: props.namespace,
        envSchema: LogGroupRetentionLambdaEnvironmentSchema,
        environment: {},
        customResourceType: "Custom::LogGroupRetention",
        customResourceProperties: {
          LogGroupNames: props.logGroupNames,
          RetentionInDays: props.retentionInDays,
        },
      },
    );

    const stack = Stack.of(this);
    customResource.lambdaFunction.addToRolePolicy(
      new PolicyStatement({
        effect: Effect.ALLOW,
        actions: ["logs:CreateLogGroup", "logs:PutRetentionPolicy"],
        resources: props.logGroupNames.map((logGroupName) =>
          stack.formatArn({
            service: "logs",
            resource: "log-group",
            resourceName: logGroupName,
            arnFormat: ArnFormat.COLON_RESOURCE_NAME,
          }),
        ),
      }),
    );
  }
}
