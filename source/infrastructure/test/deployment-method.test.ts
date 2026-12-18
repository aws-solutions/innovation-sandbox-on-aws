// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { App } from "aws-cdk-lib";
import { expect, it } from "vitest";

import { getSolutionContext } from "@amzn/innovation-sandbox-infrastructure/helpers/cdk-context";

it.each([
  [{}, "source"],
  [{ deploymentMethod: "source" }, "source"],
  [{ deploymentMethod: "cloudformation_s3" }, "cloudformation_s3"],
  [{ deploymentMethod: "launch_wizard" }, "launch_wizard"],
] as const)("parses CDK context %o as %s", (context, expected) => {
  expect(getSolutionContext(new App({ context }).node).deploymentMethod).toBe(
    expected,
  );
});

it.each(["", "unexpected", null])(
  "rejects an invalid deployment method %j",
  (deploymentMethod) => {
    expect(() =>
      getSolutionContext(new App({ context: { deploymentMethod } }).node),
    ).toThrow(/deploymentMethod/);
  },
);
