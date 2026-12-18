// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { ArnFormat, Aws, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Effect, PolicyStatement, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { Key } from "aws-cdk-lib/aws-kms";
import { Construct } from "constructs";

import { isDevMode } from "@amzn/innovation-sandbox-infrastructure/helpers/deployment-mode";

/** The actions `Key.grantEncryptDecrypt` grants. */
const ENCRYPT_DECRYPT_ACTIONS = [
  "kms:Decrypt",
  "kms:Encrypt",
  "kms:ReEncrypt*",
  "kms:GenerateDataKey*",
];

export class IsbKmsKeys {
  private static readonly instances: { [key: string]: Key } = {};
  public static get(
    scope: Construct,
    namespace: string,
    keyId: string | undefined = undefined,
  ): Key {
    const isbKeyId = keyId ?? Stack.of(scope).stackName;
    IsbKmsKeys.instances[isbKeyId] ??= new Key(
      Stack.of(scope),
      `IsbKmsKey-${isbKeyId}`,
      {
        enableKeyRotation: true,
        description: `Encryption Key for Innovation Sandbox: ${isbKeyId}`,
        alias: `AwsSolutions/InnovationSandbox/${namespace}/${isbKeyId}`,
        removalPolicy: isDevMode(scope)
          ? RemovalPolicy.DESTROY
          : RemovalPolicy.RETAIN,
      },
    );
    return IsbKmsKeys.instances[isbKeyId];
  }

  /**
   * Lets CloudWatch Logs use the key for log groups in this account and
   * Region only. A service principal is not bound to an account, so without
   * the encryption-context condition the logs service could use the key on
   * behalf of log groups in any account (confused deputy).
   */
  public static grantCloudWatchLogs(key: Key): void {
    key.addToResourcePolicy(
      new PolicyStatement({
        sid: "AllowCloudWatchLogsInThisAccount",
        effect: Effect.ALLOW,
        principals: [
          new ServicePrincipal("logs.amazonaws.com", { region: Aws.REGION }),
        ],
        actions: ENCRYPT_DECRYPT_ACTIONS,
        resources: ["*"],
        conditions: {
          ArnLike: {
            "kms:EncryptionContext:aws:logs:arn": Stack.of(key).formatArn({
              service: "logs",
              resource: "log-group",
              resourceName: "*",
              arnFormat: ArnFormat.COLON_RESOURCE_NAME,
            }),
          },
        },
      }),
    );
  }

  /**
   * Lets an AWS service principal (for example EventBridge delivering to an
   * encrypted queue) use the key only on behalf of resources in this account.
   */
  public static grantServiceInThisAccount(key: Key, service: string): void {
    key.addToResourcePolicy(
      new PolicyStatement({
        effect: Effect.ALLOW,
        principals: [new ServicePrincipal(service)],
        actions: ENCRYPT_DECRYPT_ACTIONS,
        resources: ["*"],
        conditions: {
          StringEquals: { "aws:SourceAccount": Stack.of(key).account },
        },
      }),
    );
  }
}
