// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { Logger } from "@aws-lambda-powertools/logger";
import { Tracer } from "@aws-lambda-powertools/tracer";
import {
  CreateLogGroupCommand,
  PutRetentionPolicyCommand,
  ResourceAlreadyExistsException,
} from "@aws-sdk/client-cloudwatch-logs";
import type {
  CdkCustomResourceEvent,
  CdkCustomResourceResponse,
  Context,
} from "aws-lambda";
import { z } from "zod";

import {
  LogGroupRetentionLambdaEnvironment,
  LogGroupRetentionLambdaEnvironmentSchema,
} from "@amzn/innovation-sandbox-commons/lambda/environments/log-group-retention-lambda-environment.js";
import baseMiddlewareBundle from "@amzn/innovation-sandbox-commons/lambda/middleware/base-middleware-bundle.js";
import { ValidatedEnvironment } from "@amzn/innovation-sandbox-commons/lambda/middleware/environment-validator.js";
import { IsbClients } from "@amzn/innovation-sandbox-commons/sdk-clients/index.js";

const tracer = new Tracer();
const logger = new Logger();

const PHYSICAL_RESOURCE_ID = "IsbLogGroupRetention";

// CloudFormation passes every custom resource property as a string.
const ResourcePropertiesSchema = z.object({
  LogGroupNames: z.array(z.string().min(1)).min(1),
  RetentionInDays: z.coerce.number().int().positive(),
});

type LogGroupRetentionContext = Context &
  ValidatedEnvironment<LogGroupRetentionLambdaEnvironment>;

/**
 * Sets retention on log groups that an AWS service creates on first use
 * (API Gateway execution logs, AgentCore runtime logs), so they are not stack
 * resources. Creates each group first when it does not exist yet, so the
 * retention applies from the first event. Delete leaves the groups and their
 * retention in place, matching the solution's RETAIN policy for logs.
 */
const lambdaHandler = async (
  event: CdkCustomResourceEvent,
  context: LogGroupRetentionContext,
): Promise<CdkCustomResourceResponse> => {
  if (event.RequestType === "Delete") {
    return { PhysicalResourceId: event.PhysicalResourceId };
  }

  const { LogGroupNames, RetentionInDays } = ResourcePropertiesSchema.parse(
    event.ResourceProperties,
  );
  const client = IsbClients.cloudWatchLogs(context.env);

  for (const logGroupName of LogGroupNames) {
    try {
      await client.send(new CreateLogGroupCommand({ logGroupName }));
    } catch (error) {
      if (!(error instanceof ResourceAlreadyExistsException)) {
        throw error;
      }
    }
    await client.send(
      new PutRetentionPolicyCommand({
        logGroupName,
        retentionInDays: RetentionInDays,
      }),
    );
    logger.info("Set log group retention", { logGroupName, RetentionInDays });
  }

  return { PhysicalResourceId: PHYSICAL_RESOURCE_ID };
};

export const handler = baseMiddlewareBundle({
  logger,
  tracer,
  environmentSchema: LogGroupRetentionLambdaEnvironmentSchema,
  moduleName: "log-group-retention",
}).handler(lambdaHandler);
