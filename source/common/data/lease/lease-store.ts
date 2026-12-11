// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { z } from "zod";

import {
  OptionalItem,
  PaginatedQueryResult,
  PutResult,
  SingleItemResult,
} from "@amzn/innovation-sandbox-commons/data/common-types.js";
import {
  PersistedLease,
  PersistedMonitoredLeaseSchema,
} from "@amzn/innovation-sandbox-commons/data/lease/lease.js";
import { Transaction } from "@amzn/innovation-sandbox-commons/utils/transactions.js";
import {
  DesiredAssignmentWithDisplay,
  ExpiredLeaseStatus,
  LeaseKey,
  type LeaseLifecycleDispatch,
  type LeaseLockIntent,
  type LeaseLockMeta,
  type LeaseResourceLock,
  LeaseStatus,
  MonitoredLeaseStatus,
  MonitoredLeaseStatusSchema,
} from "@amzn/innovation-sandbox-shared/types/lease.js";

export interface LeaseAcquireLockProps {
  leaseId: string;
  userEmail: string;
  ownerId: string;
  timeoutSeconds: number;
  meta?: LeaseLockMeta;
}

const LeaseAssignmentWriteSnapshotFields = [
  "status",
  "defaultPermissionSetArn",
  "allowedPermissionSetArns",
  "allowOwnerToShareLease",
  "desiredAssignments",
] as const;

export type LeaseAssignmentWriteSnapshot = Pick<
  PersistedLease,
  (typeof LeaseAssignmentWriteSnapshotFields)[number]
>;

/** Preserve undefined fields so conditional writes check their absence. */
export function getLeaseAssignmentWriteSnapshot(
  lease: LeaseAssignmentWriteSnapshot,
): LeaseAssignmentWriteSnapshot {
  return Object.fromEntries(
    LeaseAssignmentWriteSnapshotFields.map((field) => [field, lease[field]]),
  ) as LeaseAssignmentWriteSnapshot;
}

export interface LeaseAcquireLockWithDesiredAssignmentsProps extends LeaseAcquireLockProps {
  desiredAssignments: DesiredAssignmentWithDisplay[];
  /** Snapshot against which the API authorized and validated this write. */
  expectedLease?: LeaseAssignmentWriteSnapshot;
}

/**
 * The closed set of lease lifecycle transitions. Each carries only the target
 * values its caller decides; everything else it writes is fixed by its type.
 */
export type LeaseLifecycleTransition =
  | { type: "FREEZE" }
  | { type: "UNFREEZE" }
  | {
      type: "TERMINATE";
      expiredStatus: ExpiredLeaseStatus;
      endDate: string;
      ttl: number;
    }
  | {
      type: "PUBLISH";
      startDate: string;
      expirationDate: string | undefined;
      /** Already enriched and owner-normalized; written as-is. */
      desiredAssignments: DesiredAssignmentWithDisplay[];
    }
  | { type: "RESET" };

export interface LeaseLifecycleTransitionProps {
  /** The lease the caller decided this transition against. */
  lease: PersistedLease;
  /** Fresh, unique owner of the lock this transition takes. */
  lockOwnerId: string;
  timeoutSeconds: number;
  transition: LeaseLifecycleTransition;
}

export interface LeaseLifecycleTransitionResult {
  lock: LeaseResourceLock;
  /** The lease as stored after the transition. */
  lease: PersistedLease;
}

export type LeaseRevertLifecycleTransitionProps = Omit<
  LeaseLifecycleTransitionProps,
  "timeoutSeconds"
>;

/** What one lifecycle transition writes, derived from its type alone. */
export interface LifecycleTransitionWrite {
  sourceStatuses: readonly LeaseStatus[];
  targetStatus: LeaseStatus;
  /** Lock intent; undefined takes a lock that preempts nothing. */
  lockIntent: LeaseLockIntent | undefined;
  /** Transition-owned fields and the values they are set to. */
  set: Readonly<Record<string, unknown>>;
  /** Transition-owned fields that become absent. */
  remove: readonly string[];
}

/**
 * Fields lifecycle decisions are made from. A transition is rejected if any
 * changed since the caller read the lease. The policy fields freeze and
 * termination decisions read (editable through PATCH) are guarded but never
 * written by a transition. Monitoring-owned cost fields, meta and the lock
 * (governed by lock precedence) are deliberately excluded.
 */
export const LifecycleGuardFields = [
  ...LeaseAssignmentWriteSnapshotFields,
  "awsAccountId",
  "blueprintId",
  "approvedBy",
  "startDate",
  "expirationDate",
  "maxSpend",
  "leaseDurationInHours",
  "budgetThresholds",
  "durationThresholds",
  "rateLimits",
  "predictiveBudgetEnabled",
] as const;

/** Preserve undefined fields so conditional writes check their absence. */
export function getLifecycleGuardSnapshot(
  lease: PersistedLease,
): Record<(typeof LifecycleGuardFields)[number], unknown> {
  const record: Record<string, unknown> = lease;
  return Object.fromEntries(
    LifecycleGuardFields.map((field) => [field, record[field]]),
  ) as Record<(typeof LifecycleGuardFields)[number], unknown>;
}

/**
 * No transition sets or removes a monitoring-owned field (totalCostAccrued,
 * lastCheckedDate, lastEvaluatedSpend and the projection rates), so neither a
 * transition nor its revert overwrites a concurrent monitoring write.
 */
export function describeLifecycleTransition(
  transition: LeaseLifecycleTransition,
): LifecycleTransitionWrite {
  switch (transition.type) {
    case "FREEZE":
      return {
        sourceStatuses: ["Active"],
        targetStatus: "Frozen",
        lockIntent: "FREEZE",
        set: { status: "Frozen" },
        // A new transition: the marker is written again once it finishes.
        remove: ["lifecycleDispatch"],
      };
    case "UNFREEZE":
      return {
        sourceStatuses: ["Frozen"],
        targetStatus: "Active",
        lockIntent: "UNFREEZE",
        set: { status: "Active" },
        remove: [],
      };
    case "TERMINATE":
      return {
        sourceStatuses: MonitoredLeaseStatusSchema.options,
        targetStatus: transition.expiredStatus,
        lockIntent: "TERMINATE",
        set: {
          status: transition.expiredStatus,
          endDate: transition.endDate,
          ttl: transition.ttl,
        },
        remove: ["lifecycleDispatch"],
      };
    case "PUBLISH":
      return {
        sourceStatuses: ["Provisioning", "Active"],
        targetStatus: "Active",
        lockIntent: "PUBLISH",
        set: {
          status: "Active",
          startDate: transition.startDate,
          desiredAssignments: transition.desiredAssignments,
          ...(transition.expirationDate === undefined
            ? {}
            : { expirationDate: transition.expirationDate }),
        },
        remove:
          transition.expirationDate === undefined ? ["expirationDate"] : [],
      };
    case "RESET":
      return {
        sourceStatuses: ["Provisioning"],
        targetStatus: "PendingApproval",
        lockIntent: undefined,
        set: { status: "PendingApproval" },
        remove: ["awsAccountId", "approvedBy", "startDate", "expirationDate"],
      };
  }
}

export interface LeaseReleaseLockProps {
  leaseId: string;
  userEmail: string;
  ownerId: string;
}

// Scoped writes bypass the whole-item schema validation, so each validates the
// fields it sets against the same lease schema before they reach the table.
// The de-duplication fields are optional on the lease because older rows lack
// them; a write must still supply them, hence required(). Each props type
// below is derived from its schema, so the two cannot drift apart.
export const TokenPollOwnedFieldsSchema = PersistedMonitoredLeaseSchema.pick({
  lastEvaluatedSpend: true,
  lastPredictedSpend: true,
  lastEvaluatedHourlySpendRate: true,
  lastEvaluatedDailySpendRate: true,
}).required();

export const MonitoringCostFieldsSchema = PersistedMonitoredLeaseSchema.pick({
  totalCostAccrued: true,
  lastCheckedDate: true,
});

// Lease Monitoring always has a figure to compare against next run, so unlike
// the token poll it never writes a null lastEvaluatedSpend.
export const MonitoringOwnedFieldsSchema = MonitoringCostFieldsSchema.extend({
  lastEvaluatedSpend: z.number(),
});

export const MonitoringProjectionFieldsSchema =
  PersistedMonitoredLeaseSchema.pick({
    lastPredictedSpend: true,
    lastEvaluatedHourlySpendRate: true,
    lastEvaluatedDailySpendRate: true,
  }).required();

interface LeaseFieldsKey {
  leaseId: string;
  userEmail: string;
}

export type LeaseUpdateTokenPollOwnedFieldsProps = LeaseFieldsKey &
  z.infer<typeof TokenPollOwnedFieldsSchema>;

export type LeaseUpdateMonitoringCostFieldsProps = LeaseFieldsKey &
  z.infer<typeof MonitoringCostFieldsSchema>;

export type LeaseUpdateMonitoringOwnedFieldsProps = LeaseFieldsKey &
  z.infer<typeof MonitoringOwnedFieldsSchema> & {
    /** Set only when the run projected; when omitted the stored rates are kept. */
    projection?: z.infer<typeof MonitoringProjectionFieldsSchema>;
  };

export interface LeaseRecordLifecycleDispatchProps {
  leaseId: string;
  userEmail: string;
  intent: LeaseLifecycleDispatch["intent"];
  /** The status the dispatched transition set; the marker is written only while it holds. */
  expectedStatus: LeaseStatus;
}

export abstract class LeaseStore {
  /**
   * Acquires a resource lock on a lease. Succeeds if:
   * - No lock exists
   * - The existing lock is owned by the same ownerId (idempotent re-acquire)
   * - The existing lock has expired
   * - The intent is critical (TERMINATE/FREEZE) and the existing lock is non-critical
   *
   * @throws {ResourceLockConflictError} if the lock is held by another owner and cannot be overridden
   */
  abstract acquireLock(
    props: LeaseAcquireLockProps,
  ): Promise<LeaseResourceLock>;

  /**
   * Applies one lifecycle transition in a single conditional write: takes a
   * lock for `lockOwnerId` under the same precedence as acquireLock (RESET
   * takes one that preempts nothing), requires the stored status and
   * LifecycleGuardFields to still match `lease`, and sets or removes only the
   * fields the transition owns, plus meta.lastEditTime. Monitoring fields are
   * neither checked nor overwritten.
   *
   * A retry that finds this exact lock and the transition's target values
   * already stored is treated as committed, even if monitoring wrote since.
   *
   * @throws {ConcurrentDataModificationException} if the source status does
   *   not allow the transition, or the status or a guarded field changed
   * @throws {ResourceLockConflictError} if a lock that cannot be preempted is held
   * @throws {UnknownItem} if the lease no longer exists
   */
  abstract applyLifecycleTransition(
    props: LeaseLifecycleTransitionProps,
  ): Promise<LeaseLifecycleTransitionResult>;

  /**
   * Compensates an applied transition: while `lockOwnerId` still holds the
   * lock and the lease is in the transition's target status, restores the
   * fields the transition set or removed to their values in `lease` and
   * removes the lock. Monitoring fields are left untouched.
   *
   * A no-op if a newer operation owns the lock or moved the lease.
   */
  abstract revertLifecycleTransition(
    props: LeaseRevertLifecycleTransitionProps,
  ): Promise<void>;

  /**
   * Atomically acquires a resource lock AND writes desiredAssignments on the lease record
   * in a single DynamoDB conditional write. This is the declarative model entry point:
   * the API persists intent (desired state + lock) atomically, then emits an event.
   *
   * Same lock acquisition semantics as acquireLock. When expectedLease is
   * supplied, atomically checks the validated profile/lifecycle/sharing state
   * and desired assignments, independently of unrelated monitoring metadata.
   *
   * @throws {ConcurrentDataModificationException} if validated state changed
   * @throws {ResourceLockConflictError} if another operation blocks the lock
   * @throws {UnknownItem} if the lease was deleted before a guarded write
   */
  abstract acquireLockWithDesiredAssignments(
    props: LeaseAcquireLockWithDesiredAssignmentsProps,
  ): Promise<LeaseResourceLock>;

  /**
   * Releases a resource lock on a lease. Succeeds if:
   * - The lease exists and no lock is held (idempotent)
   * - The lease exists and the lock is owned by the given ownerId
   * - The lock is held by a different owner (e.g., critical override took ownership)
   * - The lease does not exist
   *
   * This makes releaseLock safe for defensive cleanup in catch blocks and
   * overridden Step Functions whose lock was taken by a critical operation.
   */
  abstract releaseLock(props: LeaseReleaseLockProps): Promise<void>;

  /**
   * Writes only the cost scalars the Bedrock token poll owns, plus meta.lastEditTime,
   * leaving every other attribute untouched.
   *
   * On a lease with Bedrock token monitoring enabled the poll and Lease Monitoring write
   * the same record on different schedules. The whole-item `update` would carry a stale
   * copy of the other writer's fields and revert them, so each writer sets only the
   * attributes it owns and the two sets stay disjoint.
   *
   * @throws {UnknownItem} if the lease does not exist
   * @throws {ZodError} if a scalar does not satisfy the lease schema
   */
  abstract updateTokenPollOwnedFields(
    props: LeaseUpdateTokenPollOwnedFieldsProps,
  ): Promise<void>;

  /**
   * Writes only the cost scalars Lease Monitoring owns, plus meta.lastEditTime, leaving
   * the poll-owned scalars untouched. Intended for leases with Bedrock token monitoring
   * enabled; where it is off use `updateMonitoringOwnedFields`.
   *
   * @throws {UnknownItem} if the lease does not exist
   * @throws {ZodError} if a scalar does not satisfy the lease schema
   */
  abstract updateMonitoringCostFields(
    props: LeaseUpdateMonitoringCostFieldsProps,
  ): Promise<void>;

  /**
   * Writes the cost scalars and de-duplication scalars Lease Monitoring owns on a lease
   * with Bedrock token monitoring off, plus meta.lastEditTime, leaving every other
   * attribute untouched.
   *
   * Lease Monitoring writes each lease from a copy read at scan start. A whole-item
   * `update` would revert a freeze, termination, lock or admin edit committed since
   * that read, so it sets only the attributes it owns.
   *
   * @throws {UnknownItem} if the lease does not exist
   * @throws {ZodError} if a scalar does not satisfy the lease schema
   */
  abstract updateMonitoringOwnedFields(
    props: LeaseUpdateMonitoringOwnedFieldsProps,
  ): Promise<void>;

  /**
   * Marks a terminate or freeze as finished: an attribute-scoped write, so it
   * never overwrites the resource lock or other fields written meanwhile.
   *
   * Written only while the lease is still in `expectedStatus`. A lease that a
   * later transition moved to another status (a termination preempting a
   * freeze) has superseded this dispatch, so its marker is left untouched and
   * the call is a no-op. The resource lock is deliberately not checked: the
   * asynchronous assignment processor may already have released it.
   *
   * @throws {UnknownItem} if the lease does not exist
   */
  abstract recordLifecycleDispatch(
    props: LeaseRecordLifecycleDispatchProps,
  ): Promise<void>;

  abstract create<T extends PersistedLease>(lease: T): Promise<T>;

  /**
   * Replaces an existing lease, guarded by the `expected` snapshot it was
   * built from: meta.lastEditTime (absent when the snapshot has none),
   * desiredAssignments and resourceLock must still match.
   *
   * @throws {ConcurrentDataModificationException} if the lease changed since `expected`
   * @throws {UnknownItem} if the lease no longer exists
   */
  abstract update<T extends PersistedLease>(
    lease: T,
    expected: PersistedLease,
  ): Promise<PutResult<T>>;

  transactionalUpdate<T extends PersistedLease>(
    lease: T,
    expected: PersistedLease,
  ): Transaction<PutResult<T>> {
    return new Transaction({
      beginTransaction: async () => {
        return this.update(lease, expected);
      },
      rollbackTransaction: async (putResult) => {
        await this.update(
          putResult.oldItem as PersistedLease,
          putResult.newItem,
        );
      },
    });
  }

  abstract delete(key: LeaseKey): Promise<OptionalItem>;

  /**
   * Rolls back a lease its own request created but could not approve, in one
   * conditional delete: removes it only while it is still PendingApproval,
   * holds no resource lock, and every field `created` was written with is
   * unchanged (meta excepted, since a rolled-back approval restamps it). A
   * lease that advanced or was edited since is kept.
   *
   * @returns whether the lease was deleted
   */
  abstract deleteUnchangedPendingLease(
    created: PersistedLease,
  ): Promise<boolean>;

  abstract get(
    key: LeaseKey,
    options?: { consistentRead?: boolean },
  ): Promise<SingleItemResult<PersistedLease>>;

  abstract batchGet(keys: LeaseKey[]): Promise<PersistedLease[]>;

  abstract findAll(props: {
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedLease>>;

  abstract findByUserEmail(props: {
    userEmail: string;
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedLease>>;

  abstract findByLeaseTemplateUuid(props: {
    status: LeaseStatus;
    uuid: string;
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedLease>>;

  abstract findByStatus(props: {
    status: LeaseStatus;
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedLease>>;

  abstract findByStatusAndAccountID(props: {
    status: MonitoredLeaseStatus | ExpiredLeaseStatus;
    awsAccountId: string;
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedLease>>;
}
