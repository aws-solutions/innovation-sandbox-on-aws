// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

export const DeploymentMethodSchema = z.enum([
  "source",
  "cloudformation_s3",
  "launch_wizard",
]);

// Older producers omit this field. Preserve the heartbeat if a value is unrecognized.
export const ReportedDeploymentMethodSchema =
  DeploymentMethodSchema.optional().catch(undefined);
