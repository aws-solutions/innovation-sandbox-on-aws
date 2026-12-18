// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import {
  CloudWatchLogsClient,
  CreateLogGroupCommand,
  PutRetentionPolicyCommand,
  ResourceAlreadyExistsException,
} from "@aws-sdk/client-cloudwatch-logs";
import type { CdkCustomResourceEvent } from "aws-lambda";
import { mockClient } from "aws-sdk-client-mock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { LogGroupRetentionLambdaEnvironmentSchema } from "@amzn/innovation-sandbox-commons/lambda/environments/log-group-retention-lambda-environment.js";
import { generateSchemaData } from "@amzn/innovation-sandbox-commons/test/generate-schema-data.js";
import { mockContext } from "@amzn/innovation-sandbox-commons/test/lambdas/fixtures.js";
import { bulkStubEnv } from "@amzn/innovation-sandbox-commons/test/lambdas/utils.js";
import { handler } from "@amzn/innovation-sandbox-log-group-retention/log-group-retention-handler.js";

const testEnv = generateSchemaData(LogGroupRetentionLambdaEnvironmentSchema);
const logsMock = mockClient(CloudWatchLogsClient);

const LOG_GROUPS = ["/aws/apigateway/abc123/prod", "/aws/runtime-DEFAULT"];

const baseEvent = {
  LogicalResourceId: "LogicalResourceId",
  RequestId: "RequestId",
  ResourceType: "Custom::LogGroupRetention",
  ResponseURL: "ResponseURL",
  ServiceToken: "ServiceToken",
  StackId: "StackId",
  ResourceProperties: {
    ServiceToken: "ServiceToken",
    LogGroupNames: LOG_GROUPS,
    RetentionInDays: "90",
  },
};

const createEvent = {
  ...baseEvent,
  RequestType: "Create",
} as CdkCustomResourceEvent;

beforeEach(() => {
  bulkStubEnv(testEnv);
  logsMock.reset();
});

afterEach(() => {
  logsMock.reset();
});

describe("log-group-retention handler", () => {
  it("creates each log group and sets retention on create", async () => {
    const result = await handler(createEvent, mockContext(testEnv));

    expect(result).toEqual({ PhysicalResourceId: "IsbLogGroupRetention" });
    expect(
      logsMock
        .commandCalls(CreateLogGroupCommand)
        .map((call) => call.args[0].input.logGroupName),
    ).toEqual(LOG_GROUPS);
    expect(
      logsMock
        .commandCalls(PutRetentionPolicyCommand)
        .map((call) => call.args[0].input),
    ).toEqual(
      LOG_GROUPS.map((logGroupName) => ({
        logGroupName,
        retentionInDays: 90,
      })),
    );
  });

  it("sets retention when the service already created the log group", async () => {
    logsMock.on(CreateLogGroupCommand).rejects(
      new ResourceAlreadyExistsException({
        message: "exists",
        $metadata: {},
      }),
    );

    await handler(
      {
        ...baseEvent,
        RequestType: "Update",
        PhysicalResourceId: "IsbLogGroupRetention",
        OldResourceProperties: { ServiceToken: "ServiceToken" },
      } as CdkCustomResourceEvent,
      mockContext(testEnv),
    );

    expect(logsMock.commandCalls(PutRetentionPolicyCommand)).toHaveLength(2);
  });

  it("fails the deployment on other errors", async () => {
    logsMock.on(PutRetentionPolicyCommand).rejects(new Error("AccessDenied"));

    await expect(handler(createEvent, mockContext(testEnv))).rejects.toThrow(
      "AccessDenied",
    );
  });

  it("rejects a non-positive retention", async () => {
    await expect(
      handler(
        {
          ...createEvent,
          ResourceProperties: {
            ...baseEvent.ResourceProperties,
            RetentionInDays: "0",
          },
        } as CdkCustomResourceEvent,
        mockContext(testEnv),
      ),
    ).rejects.toThrow();
    expect(logsMock.calls()).toHaveLength(0);
  });

  it("leaves log groups in place on delete", async () => {
    const result = await handler(
      {
        ...baseEvent,
        RequestType: "Delete",
        PhysicalResourceId: "IsbLogGroupRetention",
      } as CdkCustomResourceEvent,
      mockContext(testEnv),
    );

    expect(result).toEqual({ PhysicalResourceId: "IsbLogGroupRetention" });
    expect(logsMock.calls()).toHaveLength(0);
  });
});
