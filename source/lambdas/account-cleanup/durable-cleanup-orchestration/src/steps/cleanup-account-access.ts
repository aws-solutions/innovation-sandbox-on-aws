// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { CleanupContext } from "./types.js";

import {
  AccountAssignment,
  DeleteAccountAssignmentCommand,
  DescribeAccountAssignmentDeletionStatusCommand,
  ListAccountAssignmentsCommandInput,
  paginateListAccountAssignments,
  ResourceNotFoundException,
  SSOAdminClient,
  SSOAdminPaginationConfiguration,
  StatusValues,
  TargetType,
} from "@aws-sdk/client-sso-admin";
import { backOff } from "exponential-backoff";
import pThrottle from "p-throttle";

import type { AccessCleanupSummary } from "@amzn/innovation-sandbox-commons/data/cleanup-report/index.js";
import type { IdcConfig } from "@amzn/innovation-sandbox-commons/data/idc-stack-config/idc-stack-config.js";
import { principalPk } from "@amzn/innovation-sandbox-commons/data/principal/principal-dynamodb-keys.js";
import type { PrincipalStore } from "@amzn/innovation-sandbox-commons/data/principal/principal-store.js";
import type { PersistedAssignment } from "@amzn/innovation-sandbox-commons/data/principal/principal.js";
import { IsbServices } from "@amzn/innovation-sandbox-commons/isb-services/index.js";
import { ASSIGNMENT_WORKER_TIMEOUT_SECONDS } from "@amzn/innovation-sandbox-commons/lambda/environments/assignment-worker-environment.js";
import { IsbClients } from "@amzn/innovation-sandbox-commons/sdk-clients/index.js";
import { fromTemporaryIsbIdcCredentials } from "@amzn/innovation-sandbox-commons/utils/cross-account-roles.js";
import {
  now,
  parseDatetime,
} from "@amzn/innovation-sandbox-commons/utils/time-utils.js";

import { hasPendingAccountGrants } from "./pending-account-grants.js";

interface ProvisionedAssignment {
  assignment: AccountAssignment;
  permissionSetArn: string;
}

interface PrincipalCleanupResult {
  recordsFound: number;
  recordsDeleted: number;
  recordsFailed: number;
}

// 1 IDC mutation per second — conservative to stay well within 20 TPS shared limit.
const throttledIdcOperation = pThrottle({ limit: 1, interval: 1000 });

/**
 * Remediates lingering IDC assignments for a sandbox account before nuke
 * destroys resources, so users cannot interact with the account during cleanup.
 *
 * The built-in user permission set covers older leases. Custom ARNs come
 * from accepted grants recorded for the current lease on this account. Keep
 * the snapshot until all corresponding IDC deletions have finished.
 */
export async function cleanupAccountAccess(
  ctx: CleanupContext,
): Promise<AccessCleanupSummary> {
  const { accountId, durableContext } = ctx;

  const store = IsbServices.principalStore(ctx.env);
  const account = await ctx.accountStore.get(accountId);
  if (account.error || !account.result)
    throw new Error(account.error ?? `Missing sandbox account ${accountId}`);
  const leaseId = account.result.currentLease?.leaseId;
  const records = await store.getCleanupAssignments(accountId, leaseId);
  await checkPendingGrants(ctx, records);
  const idcResults = await deleteAllAssignments(ctx, records);
  const idcFailed = idcResults.filter((r) => r.status === "rejected").length;
  const principalResults = idcFailed
    ? { recordsFound: records.length, recordsDeleted: 0, recordsFailed: 0 }
    : await deleteLeaseAssignmentRecords(ctx, store, records);
  const idcSucceeded = idcResults.length - idcFailed;
  const principalFailed = principalResults.recordsFailed;
  const principalSucceeded = principalResults.recordsDeleted;

  const errors: string[] = [];
  if (idcFailed > 0) {
    errors.push(
      `${idcFailed}/${idcResults.length} IDC assignment deletions failed`,
    );
  }
  if (principalFailed > 0) {
    errors.push(`${principalFailed} Principal Table record deletions failed`);
  }

  if (errors.length === 0) {
    try {
      if (await store.hasRemainingCleanupAssignments(accountId, leaseId)) {
        errors.push("Assignments changed during account cleanup");
      }
    } catch (error) {
      errors.push(
        `Failed to verify remaining assignments: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  // Write access cleanup summary to the report for the finalize step's metric
  const accessCleanupSummary: AccessCleanupSummary = {
    assignmentsFound: idcResults.length,
    assignmentsDeleted: idcSucceeded,
    principalRecordsFound: principalResults.recordsFound,
    principalRecordsDeleted: principalSucceeded,
    failed: errors.length > 0,
  };
  durableContext.logger.info("Account access cleanup complete", {
    accountId,
    ...accessCleanupSummary,
    idcDeletionsFailed: idcFailed,
    principalDeletionsFailed: principalFailed,
  });
  const { reportWriter, reportKey } = ctx;
  await reportWriter
    .updateReport(reportKey, {
      accessCleanupSummary,
    })
    .catch((error: unknown) => {
      durableContext.logger.warn(
        "Failed to write access cleanup summary to report",
        {
          accountId,
          error: error instanceof Error ? error.message : String(error),
        },
      );
    });

  if (errors.length > 0) {
    throw new Error(
      `Account access cleanup failed for account ${accountId}: ${errors.join("; ")}`,
    );
  }

  return accessCleanupSummary;
}

async function checkPendingGrants(
  ctx: CleanupContext,
  records: PersistedAssignment[],
) {
  const pending = records.filter((row) => row.status === "PENDING_GRANT");
  if (pending.length === 0) return;

  // The earlier IDC poll can finish before a reserved worker sends its request.
  // Only reconcile after those workers have expired and IDC has settled.
  const cutoff = now().minus({ seconds: ASSIGNMENT_WORKER_TIMEOUT_SECONDS });
  for (const row of pending) {
    if (
      !row.meta?.lastEditTime ||
      parseDatetime(row.meta.lastEditTime) >= cutoff
    ) {
      throw new Error(
        "A pending grant may still be submitted. Retry cleanup after the assignment worker has finished.",
      );
    }
  }
  if (await hasPendingAccountGrants(ctx)) {
    throw new Error(
      "An Identity Center grant is still in progress. Retry cleanup after it has finished.",
    );
  }
}

async function listPermissionSetAssignments(
  ssoAdminClient: SSOAdminClient,
  instanceArn: string,
  accountId: string,
  permissionSetArn: string,
): Promise<AccountAssignment[]> {
  const assignments: AccountAssignment[] = [];

  const paginatorConfig: SSOAdminPaginationConfiguration = {
    client: ssoAdminClient,
  };
  const input: ListAccountAssignmentsCommandInput = {
    InstanceArn: instanceArn,
    AccountId: accountId,
    PermissionSetArn: permissionSetArn,
  };

  const paginator = paginateListAccountAssignments(paginatorConfig, input);

  for await (const page of paginator) {
    if (page.AccountAssignments) {
      assignments.push(...page.AccountAssignments);
    }
  }

  return assignments;
}

function isProtectedOperationalAssignment(
  assignment: AccountAssignment,
  permissionSetArn: string,
  config: IdcConfig,
): boolean {
  if (assignment.PrincipalType !== "GROUP") {
    return false;
  }

  return (
    (permissionSetArn === config.adminPermissionSetArn &&
      assignment.PrincipalId === config.adminGroupId) ||
    (permissionSetArn === config.managerPermissionSetArn &&
      assignment.PrincipalId === config.managerGroupId)
  );
}

function permissionSetsForCleanup(
  userPermissionSetArn: string,
  records: PersistedAssignment[],
) {
  // A pending first grant authorizes reconciliation of only its exact principal.
  // An accepted grant or the built-in user set independently scopes the entire set.
  const scope = new Map<string, "ALL" | Set<string>>([
    [userPermissionSetArn, "ALL"],
  ]);
  for (const record of records) {
    const arn = record.permissionSetArn;
    if (!arn) continue;
    if (record.status === "PENDING_GRANT") {
      const principals = scope.get(arn);
      if (principals === "ALL") continue;
      const selected = principals ?? new Set<string>();
      selected.add(record.pk);
      scope.set(arn, selected);
    } else {
      scope.set(arn, "ALL");
    }
  }

  return scope;
}

async function listDeletableAssignments(
  ctx: CleanupContext,
  ssoAdminClient: SSOAdminClient,
  idcConfig: IdcConfig,
  records: PersistedAssignment[],
) {
  const { accountId, durableContext } = ctx;
  const assignments: ProvisionedAssignment[] = [];
  const failures: PromiseRejectedResult[] = [];
  let protectedAssignments = 0;
  let provisionedArns: Set<string> | undefined;

  const scope = permissionSetsForCleanup(
    idcConfig.userPermissionSetArn,
    records,
  );
  for (const [permissionSetArn, principals] of scope) {
    const permissionSetAssignments = await listPermissionSetAssignments(
      ssoAdminClient,
      idcConfig.ssoInstanceArn,
      accountId,
      permissionSetArn,
    ).catch(async (error: unknown) => {
      // A recorded set may since have been deleted. Confirm it is absent
      // on this account before discarding the history.
      if (error instanceof ResourceNotFoundException) {
        provisionedArns ??= new Set(
          await IsbServices.idcService(
            ctx.env,
            fromTemporaryIsbIdcCredentials(ctx.env),
          ).listPermissionSetsProvisionedToAccount(accountId),
        );
        if (!provisionedArns.has(permissionSetArn)) return [];
      }
      throw error;
    });

    for (const assignment of permissionSetAssignments) {
      const { PrincipalId: principalId, PrincipalType: principalType } =
        assignment;
      if (!principalId || !principalType) {
        const reason = new Error(
          "IDC returned an assignment without its principal",
        );
        durableContext.logger.error(reason.message, {
          accountId,
          permissionSetArn,
        });
        failures.push({ status: "rejected", reason });
        continue;
      }
      if (
        principals !== "ALL" &&
        !principals.has(principalPk({ principalId, principalType }))
      ) {
        continue;
      }
      if (
        isProtectedOperationalAssignment(
          assignment,
          permissionSetArn,
          idcConfig,
        )
      ) {
        protectedAssignments++;
        continue;
      }
      assignments.push({ assignment, permissionSetArn });
    }
  }

  durableContext.logger.info("Account access cleanup: assignments enumerated", {
    accountId,
    permissionSetsFound: scope.size,
    assignmentsToDelete: assignments.length,
    protectedAssignments,
  });

  return { assignments, failures };
}

async function deleteAllAssignments(
  ctx: CleanupContext,
  records: PersistedAssignment[],
): Promise<PromiseSettledResult<void>[]> {
  const { accountId, env, durableContext } = ctx;

  const idcCredentials = fromTemporaryIsbIdcCredentials(env);
  const ssoAdminClient = IsbClients.ssoAdmin(env, idcCredentials);
  const idcConfig = await IsbServices.idcStackConfigStore(env).get();
  const { ssoInstanceArn } = idcConfig;
  const { assignments, failures } = await listDeletableAssignments(
    ctx,
    ssoAdminClient,
    idcConfig,
    records,
  );

  durableContext.logger.info("Account access cleanup: assignments found", {
    accountId,
    assignmentsFound: assignments.length,
  });

  const throttledDelete = throttledIdcOperation(
    async ({ assignment, permissionSetArn }: ProvisionedAssignment) => {
      const response = await ssoAdminClient
        .send(
          new DeleteAccountAssignmentCommand({
            InstanceArn: ssoInstanceArn,
            PermissionSetArn: permissionSetArn,
            PrincipalId: assignment.PrincipalId,
            PrincipalType: assignment.PrincipalType,
            TargetId: accountId,
            TargetType: TargetType.AWS_ACCOUNT,
          }),
        )
        .catch((error: unknown) => {
          if (error instanceof ResourceNotFoundException) {
            return undefined;
          }
          throw error;
        });

      if (!response) {
        return;
      }

      const requestId = response.AccountAssignmentDeletionStatus?.RequestId;
      if (!requestId) {
        throw new Error(
          "IDC DeleteAccountAssignment did not return a deletion request ID",
        );
      }

      await pollDeletionStatus(ssoAdminClient, ssoInstanceArn, requestId);
    },
  );

  const deletions = await Promise.allSettled(
    assignments.map(({ assignment, permissionSetArn }) =>
      throttledDelete({ assignment, permissionSetArn })
        .then(() => {
          durableContext.logger.info(
            "Account access cleanup: deleted assignment",
            {
              accountId,
              permissionSetArn,
              principalId: assignment.PrincipalId,
              principalType: assignment.PrincipalType,
            },
          );
        })
        .catch((error: unknown) => {
          durableContext.logger.error(
            "Account access cleanup: failed to delete assignment",
            {
              accountId,
              permissionSetArn,
              principalId: assignment.PrincipalId,
              principalType: assignment.PrincipalType,
              error: error instanceof Error ? error.message : String(error),
            },
          );
          throw error;
        }),
    ),
  );
  return [...failures, ...deletions];
}

async function pollDeletionStatus(
  ssoAdminClient: SSOAdminClient,
  instanceArn: string,
  requestId: string,
): Promise<void> {
  await backOff(
    async () => {
      const response = await ssoAdminClient.send(
        new DescribeAccountAssignmentDeletionStatusCommand({
          InstanceArn: instanceArn,
          AccountAssignmentDeletionRequestId: requestId,
        }),
      );

      const status = response.AccountAssignmentDeletionStatus?.Status;

      if (status === StatusValues.SUCCEEDED) {
        return;
      }

      if (status === StatusValues.FAILED) {
        throw new Error(
          `IDC DeleteAccountAssignment failed: ${response.AccountAssignmentDeletionStatus?.FailureReason ?? "Unknown"} (requestId: ${requestId})`,
        );
      }

      throw new DeletionInProgressError(requestId);
    },
    {
      numOfAttempts: 5,
      startingDelay: 2000,
      jitter: "full",
      retry: (error: unknown) => error instanceof DeletionInProgressError,
    },
  );
}

async function deleteLeaseAssignmentRecords(
  ctx: CleanupContext,
  principalStore: PrincipalStore,
  records: PersistedAssignment[],
): Promise<PrincipalCleanupResult> {
  const { accountId, durableContext } = ctx;

  // Use the stored key and revision for both legacy and tuple-keyed records.
  const deletionResults = await Promise.allSettled(
    records.map((record) => {
      const principalId =
        record.principalType === "USER" ? record.userId : record.groupId;

      return principalStore
        .deleteAssignment({
          principalId,
          principalType: record.principalType,
          sk: record.sk,
          expectedState: { meta: record.meta },
        })
        .then((recordDeleted) => {
          durableContext.logger.info(
            "Account access cleanup: deleted Principal Table record",
            {
              accountId,
              leaseId: record.leaseId,
              principalId,
              principalType: record.principalType,
              sk: record.sk,
              recordDeleted,
            },
          );
          return recordDeleted;
        })
        .catch((error: unknown) => {
          durableContext.logger.error(
            "Account access cleanup: failed to delete Principal Table record",
            {
              accountId,
              leaseId: record.leaseId,
              principalId,
              principalType: record.principalType,
              sk: record.sk,
              error: error instanceof Error ? error.message : String(error),
            },
          );
          throw error;
        });
    }),
  );

  return deletionResults.reduce<PrincipalCleanupResult>(
    (result, deletionResult) => {
      if (deletionResult.status === "rejected") {
        result.recordsFailed++;
      } else if (deletionResult.value) {
        result.recordsDeleted++;
      } else {
        // The record was already absent, which is an idempotent success.
      }
      return result;
    },
    {
      recordsFound: records.length,
      recordsDeleted: 0,
      recordsFailed: 0,
    },
  );
}

class DeletionInProgressError extends Error {
  constructor(requestId: string) {
    super(
      `IDC DeleteAccountAssignment still in progress (requestId: ${requestId})`,
    );
    this.name = "DeletionInProgressError";
  }
}
