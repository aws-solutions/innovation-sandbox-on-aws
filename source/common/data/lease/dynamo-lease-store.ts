// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import {
  BatchGetCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  UpdateCommand,
  type PutCommandInput,
} from "@aws-sdk/lib-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
import { backOff } from "exponential-backoff";
import { isDeepStrictEqual } from "node:util";
import pMap from "p-map";

import {
  OptionalItem,
  PaginatedQueryResult,
  PutResult,
  SingleItemResult,
} from "@amzn/innovation-sandbox-commons/data/common-types.js";
import {
  base64EncodeCompositeKey,
  decodePageIdentifier,
} from "@amzn/innovation-sandbox-commons/data/encoding.js";
import {
  BatchUnprocessedItemsError,
  ConcurrentDataModificationException,
  ItemAlreadyExists,
  ResourceLockConflictError,
  UnknownItem,
} from "@amzn/innovation-sandbox-commons/data/errors.js";
import {
  describeLifecycleTransition,
  getLeaseAssignmentWriteSnapshot,
  getLifecycleGuardSnapshot,
  LeaseAcquireLockProps,
  LeaseAcquireLockWithDesiredAssignmentsProps,
  LeaseAssignmentWriteSnapshot,
  LeaseLifecycleTransitionProps,
  LeaseLifecycleTransitionResult,
  LeaseRecordLifecycleDispatchProps,
  LeaseReleaseLockProps,
  LeaseRevertLifecycleTransitionProps,
  LeaseStore,
  LeaseUpdateMonitoringCostFieldsProps,
  LeaseUpdateMonitoringOwnedFieldsProps,
  LeaseUpdateTokenPollOwnedFieldsProps,
  LifecycleGuardFields,
  MonitoringCostFieldsSchema,
  MonitoringOwnedFieldsSchema,
  MonitoringProjectionFieldsSchema,
  TokenPollOwnedFieldsSchema,
} from "@amzn/innovation-sandbox-commons/data/lease/lease-store.js";
import {
  LeaseSchemaVersion,
  PersistedLease,
  PersistedLeaseSchema,
  PersistedLeaseStatusIndexKeySchema,
} from "@amzn/innovation-sandbox-commons/data/lease/lease.js";
import type { Metadata } from "@amzn/innovation-sandbox-commons/data/metadata.js";
import {
  buildExpectedFieldsCondition,
  chunk,
  matchesExpectedFields,
  parseResults,
  parseSingleItemResult,
  removeNullFieldsForDynamoDB,
  validateItem,
  withMetadata,
} from "@amzn/innovation-sandbox-commons/data/utils.js";
import {
  nowAsIsoDatetimeString,
  parseDatetime,
} from "@amzn/innovation-sandbox-commons/utils/time-utils.js";

import {
  BlockingLockIntents,
  DesiredAssignmentWithDisplaySchema,
  ExpiredLeaseStatus,
  LeaseKey,
  LeaseKeySchema,
  LeaseLifecycleDispatchSchema,
  LeaseLockIntent,
  LeaseResourceLock,
  LeaseResourceLockSchema,
  LeaseStatus,
  MonitoredLeaseStatus,
} from "@amzn/innovation-sandbox-shared/types/lease.js";
import {
  AttributeValue,
  ConditionalCheckFailedException,
} from "@aws-sdk/client-dynamodb";

/** Aliases for the fields a lifecycle transition or revert sets or removes. */
const SCOPED_NAME_PREFIX = "#lt_";
const SCOPED_VALUE_PREFIX = ":lt_";

/**
 * Builds a SET/REMOVE expression over aliased top-level fields (so reserved
 * names such as status and ttl need no special handling) that also stamps
 * meta.lastEditTime, so a whole-item update built from an earlier read is
 * rejected by its lastEditTime guard. A legacy lease without a meta map gets
 * the whole map instead; the two paths never appear together, since DynamoDB
 * rejects overlapping document paths.
 */
function buildScopedUpdateExpression(
  set: Record<string, unknown>,
  remove: readonly string[],
  meta?: { lastEditTime: string } | { create: Metadata },
): {
  updateExpression: string;
  expressionAttributeNames: Record<string, string>;
  expressionAttributeValues: Record<string, unknown>;
} {
  const effectiveMeta = meta ?? {
    lastEditTime: nowAsIsoDatetimeString(),
  };
  const expressionAttributeNames: Record<string, string> = {};
  const expressionAttributeValues: Record<string, unknown> = {};
  const setClauses = Object.entries(set).map(([field, value]) => {
    expressionAttributeNames[`${SCOPED_NAME_PREFIX}${field}`] = field;
    expressionAttributeValues[`${SCOPED_VALUE_PREFIX}${field}`] = value;
    return `${SCOPED_NAME_PREFIX}${field} = ${SCOPED_VALUE_PREFIX}${field}`;
  });
  if ("create" in effectiveMeta) {
    expressionAttributeNames[`${SCOPED_NAME_PREFIX}meta`] = "meta";
    expressionAttributeValues[`${SCOPED_VALUE_PREFIX}meta`] =
      effectiveMeta.create;
    setClauses.push(`${SCOPED_NAME_PREFIX}meta = ${SCOPED_VALUE_PREFIX}meta`);
  } else {
    expressionAttributeValues[`${SCOPED_VALUE_PREFIX}lastEditTime`] =
      effectiveMeta.lastEditTime;
    setClauses.push(`meta.lastEditTime = ${SCOPED_VALUE_PREFIX}lastEditTime`);
  }
  const removeClauses = remove.map((field) => {
    expressionAttributeNames[`${SCOPED_NAME_PREFIX}${field}`] = field;
    return `${SCOPED_NAME_PREFIX}${field}`;
  });
  return {
    updateExpression: [
      `SET ${setClauses.join(", ")}`,
      ...(removeClauses.length > 0
        ? [`REMOVE ${removeClauses.join(", ")}`]
        : []),
    ].join(" "),
    expressionAttributeNames,
    expressionAttributeValues,
  };
}

/**
 * Mirrors the lifecycle guard condition (built with nullMatchesMissing) on a
 * rejected write's item image: null and absence are equivalent.
 */
function lifecycleGuardMatches(
  stored: Record<string, AttributeValue>,
  guardSnapshot: Record<string, unknown>,
): boolean {
  const isAbsent = (field: string) =>
    stored[field] === undefined || stored[field].NULL === true;
  return Object.entries(guardSnapshot).every(([field, expected]) =>
    expected === undefined || expected === null
      ? isAbsent(field)
      : matchesExpectedFields(stored, { [field]: expected }),
  );
}

export class DynamoLeaseStore extends LeaseStore {
  private readonly tableName: string;
  private readonly ddbClient: DynamoDBDocumentClient;

  constructor(props: {
    client: DynamoDBDocumentClient;
    leaseTableName: string;
  }) {
    super();
    this.tableName = props.leaseTableName;
    this.ddbClient = props.client;
  }

  /**
   * Builds the lock-acquisition ConditionExpression and its intent-related
   * attribute values.
   *
   * Precedence comes from BlockingLockIntents. The rule is expressed in the
   * condition rather than a read-then-write to avoid a TOCTOU race, and is
   * shared by both acquire paths so they cannot drift apart.
   */
  private buildLockAcquisitionCondition(props: {
    ownerId: string;
    acquiredAt: string;
    intent: LeaseLockIntent | undefined;
  }): {
    conditionExpression: string;
    expressionAttributeValues: Record<string, unknown>;
  } {
    const { ownerId, acquiredAt, intent } = props;

    const blockingIntents =
      intent !== undefined && intent in BlockingLockIntents
        ? BlockingLockIntents[intent as keyof typeof BlockingLockIntents]
        : undefined;

    const placeholderFor = (blocked: string) => `:${blocked.toLowerCase()}`;

    const conditionExpression = [
      "attribute_exists(userEmail) AND (",
      "attribute_not_exists(resourceLock)",
      "OR resourceLock.ownerId = :ownerId",
      "OR resourceLock.expiresAt < :acquiredAt",
      // Guard attribute_not_exists first: a lock written without meta must
      // still be preemptible by a critical intent.
      ...(blockingIntents
        ? [
            `OR (attribute_not_exists(resourceLock.meta.intent) OR NOT resourceLock.meta.intent IN (${blockingIntents
              .map(placeholderFor)
              .join(", ")}))`,
          ]
        : []),
      ")",
    ].join(" ");

    return {
      conditionExpression,
      expressionAttributeValues: {
        ":ownerId": ownerId,
        ":acquiredAt": acquiredAt,
        // Only declare placeholders the expression references; DynamoDB rejects
        // unused ExpressionAttributeValues.
        ...Object.fromEntries(
          (blockingIntents ?? []).map((blocked) => [
            placeholderFor(blocked),
            blocked,
          ]),
        ),
      },
    };
  }

  public override async acquireLock(
    props: LeaseAcquireLockProps,
  ): Promise<LeaseResourceLock> {
    const { leaseId, userEmail, ownerId, timeoutSeconds, meta } = props;
    const acquiredAt = nowAsIsoDatetimeString();
    const expiresAt = parseDatetime(acquiredAt)
      .plus({ seconds: timeoutSeconds })
      .toISO();

    const parseResult = LeaseResourceLockSchema.safeParse({
      ownerId,
      acquiredAt,
      expiresAt,
      meta,
    });

    if (!parseResult.success) {
      throw new Error(
        `Invalid lock data for lease ${leaseId}: ${parseResult.error.message}`,
      );
    }

    const lock = parseResult.data;

    const { conditionExpression, expressionAttributeValues } =
      this.buildLockAcquisitionCondition({
        ownerId,
        acquiredAt,
        intent: meta?.intent,
      });

    try {
      await this.ddbClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { userEmail, uuid: leaseId },
          UpdateExpression: "SET resourceLock = :lock",
          ConditionExpression: conditionExpression,
          ExpressionAttributeValues: {
            ...expressionAttributeValues,
            ":lock": lock,
          },
        }),
      );
    } catch (error: unknown) {
      if (error instanceof ConditionalCheckFailedException) {
        throw new ResourceLockConflictError(
          `Lock conflict on lease ${leaseId}: held by another owner and not expired`,
        );
      }
      throw error;
    }

    return lock;
  }

  public override async acquireLockWithDesiredAssignments(
    props: LeaseAcquireLockWithDesiredAssignmentsProps,
  ): Promise<LeaseResourceLock> {
    const {
      leaseId,
      userEmail,
      ownerId,
      timeoutSeconds,
      meta,
      desiredAssignments,
      expectedLease,
    } = props;
    const acquiredAt = nowAsIsoDatetimeString();
    const expiresAt = parseDatetime(acquiredAt)
      .plus({ seconds: timeoutSeconds })
      .toISO();

    const parseResult = LeaseResourceLockSchema.safeParse({
      ownerId,
      acquiredAt,
      expiresAt,
      meta,
    });

    if (!parseResult.success) {
      throw new Error(
        `Invalid lock data for lease ${leaseId}: ${parseResult.error.message}`,
      );
    }

    const lock = parseResult.data;

    // Validate desiredAssignments against schema
    const parsedDesired = desiredAssignments.map((a) =>
      DesiredAssignmentWithDisplaySchema.parse(a),
    );

    const { conditionExpression, expressionAttributeValues } =
      this.buildLockAcquisitionCondition({
        ownerId,
        acquiredAt,
        intent: meta?.intent,
      });

    // Compare the state used for assignment validation. Monitoring metadata
    // does not participate, so scoped monitoring writes cannot invalidate it.
    const validatedState = expectedLease
      ? getLeaseAssignmentWriteSnapshot(expectedLease)
      : undefined;
    const validationCondition = validatedState
      ? buildExpectedFieldsCondition(validatedState)
      : undefined;

    try {
      await this.ddbClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { userEmail, uuid: leaseId },
          UpdateExpression:
            "SET resourceLock = :lock, desiredAssignments = :desiredAssignments",
          ReturnValuesOnConditionCheckFailure: validatedState
            ? "ALL_OLD"
            : undefined,
          ConditionExpression: validationCondition
            ? `(${conditionExpression}) AND ${validationCondition.conditionExpression}`
            : conditionExpression,
          ExpressionAttributeNames:
            validationCondition?.expressionAttributeNames,
          ExpressionAttributeValues: {
            ...expressionAttributeValues,
            ...validationCondition?.expressionAttributeValues,
            ":lock": lock,
            ":desiredAssignments": parsedDesired,
          },
        }),
      );
    } catch (error: unknown) {
      if (error instanceof ConditionalCheckFailedException) {
        // A retry can fail after its first attempt committed. Recover only if
        // this exact lock and desired set are stored and validation still holds.
        if (
          validatedState &&
          matchesExpectedFields(error.Item, {
            ...validatedState,
            resourceLock: lock,
            desiredAssignments: parsedDesired,
          })
        ) {
          return lock;
        }
        throw this.getAssignmentWriteConflict(leaseId, validatedState, error);
      }
      throw error;
    }

    return lock;
  }

  private getAssignmentWriteConflict(
    leaseId: string,
    validatedState: LeaseAssignmentWriteSnapshot | undefined,
    error: ConditionalCheckFailedException,
  ): Error {
    if (validatedState) {
      // Diagnose the rejected write from its own item image. Reading again
      // could observe a later change and misidentify the failed guard.
      const storedFields = error.Item;
      if (!storedFields) {
        return new UnknownItem(`Lease ${leaseId} no longer exists.`);
      }
      const expectedFields = marshall(validatedState, {
        removeUndefinedValues: true,
      });
      const changedFields = Object.keys(validatedState).filter(
        (field) =>
          !isDeepStrictEqual(expectedFields[field], storedFields[field]),
      );
      if (changedFields.length > 0) {
        return new ConcurrentDataModificationException(
          `Assignment validation conflict on lease ${leaseId}: ${changedFields.join(", ")} changed after validation`,
        );
      }
    }
    return new ResourceLockConflictError(
      `Lock conflict on lease ${leaseId}: resource lock is unavailable`,
    );
  }

  public override async releaseLock(
    props: LeaseReleaseLockProps,
  ): Promise<void> {
    const { leaseId, userEmail, ownerId } = props;
    try {
      await this.ddbClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { userEmail, uuid: leaseId },
          UpdateExpression: "REMOVE resourceLock",
          ConditionExpression:
            "attribute_exists(userEmail) AND (attribute_not_exists(resourceLock) OR resourceLock.ownerId = :ownerId)",
          ExpressionAttributeValues: {
            ":ownerId": ownerId,
          },
        }),
      );
    } catch (error: unknown) {
      if (error instanceof ConditionalCheckFailedException) {
        // No-op: lock doesn't exist, already released, or owned by someone else
        // (e.g., a critical override took ownership). This makes releaseLock safe
        // for defensive cleanup in catch blocks and overridden Step Functions.
        return;
      }
      throw error;
    }
  }

  private resolveLifecycleTransitionConflict(props: {
    stored: Record<string, AttributeValue> | undefined;
    leaseId: string;
    lock: LeaseResourceLock;
    set: Record<string, unknown>;
    remove: readonly string[];
    createdMeta: Metadata | undefined;
    guardSnapshot: Record<string, unknown>;
    validatedProjection: PersistedLease;
  }): LeaseLifecycleTransitionResult {
    const {
      stored,
      leaseId,
      lock,
      set,
      remove,
      createdMeta,
      guardSnapshot,
      validatedProjection,
    } = props;

    // Diagnose the rejected write from its own item image. Reading again
    // could observe a later change and misidentify the failed guard.
    if (!stored) {
      throw new UnknownItem(`Lease ${leaseId} no longer exists.`);
    }

    // A retry whose first attempt committed finds its own unique lock and
    // target values; monitoring writes made since do not disqualify it.
    if (
      matchesExpectedFields(stored, {
        ...set,
        ...Object.fromEntries(remove.map((field) => [field, undefined])),
      })
    ) {
      // Return the stored image, so concurrent monitoring values show.
      const committed = PersistedLeaseSchema.safeParse(unmarshall(stored));
      return {
        lock,
        lease: committed.success ? committed.data : validatedProjection,
      };
    }

    if (
      (createdMeta && stored.meta !== undefined) ||
      !lifecycleGuardMatches(stored, guardSnapshot)
    ) {
      throw new ConcurrentDataModificationException(
        `Lifecycle state conflict on lease ${leaseId}: the lease changed after it was read`,
      );
    }

    throw new ResourceLockConflictError(
      `Lock conflict on lease ${leaseId}: resource lock is unavailable`,
    );
  }

  public override async applyLifecycleTransition(
    props: LeaseLifecycleTransitionProps,
  ): Promise<LeaseLifecycleTransitionResult> {
    const { lease: source, lockOwnerId, timeoutSeconds, transition } = props;
    const { userEmail, uuid: leaseId } = source;
    const write = describeLifecycleTransition(transition);
    if (!write.sourceStatuses.includes(source.status)) {
      throw new ConcurrentDataModificationException(
        `Lease ${leaseId} status does not allow the ${transition.type} transition.`,
      );
    }

    const acquiredAt = nowAsIsoDatetimeString();
    const lock = LeaseResourceLockSchema.parse({
      ownerId: lockOwnerId,
      acquiredAt,
      expiresAt: parseDatetime(acquiredAt)
        .plus({ seconds: timeoutSeconds })
        .toISO(),
      ...(write.lockIntent === undefined
        ? {}
        : { meta: { intent: write.lockIntent } }),
    });
    const set: Record<string, unknown> = {
      ...write.set,
      ...(transition.type === "PUBLISH"
        ? {
            // The document client rejects undefined members inside a map.
            desiredAssignments: transition.desiredAssignments.map((a) =>
              Object.fromEntries(
                Object.entries(
                  DesiredAssignmentWithDisplaySchema.parse(a),
                ).filter(([, value]) => value !== undefined),
              ),
            ),
          }
        : {}),
      resourceLock: lock,
    };

    // A legacy lease without a meta map gets a whole one, guarded so a
    // concurrent metadata creation is not overwritten.
    const createdMeta: Metadata | undefined = source.meta
      ? undefined
      : {
          schemaVersion: LeaseSchemaVersion,
          createdTime: acquiredAt,
          lastEditTime: acquiredAt,
        };

    // Validate the lease this transition produces before writing any of it,
    // so an invalid target never reaches the table. The projection carries
    // the metadata the write stamps.
    const projected: Record<string, unknown> = {
      ...source,
      ...set,
      meta: createdMeta ?? { ...source.meta, lastEditTime: acquiredAt },
    };
    for (const field of write.remove) {
      delete projected[field];
    }
    const validatedProjection = PersistedLeaseSchema.parse(projected);

    const lockCondition = this.buildLockAcquisitionCondition({
      ownerId: lockOwnerId,
      acquiredAt,
      intent: write.lockIntent,
    });
    const guardSnapshot = getLifecycleGuardSnapshot(source);
    const guard = buildExpectedFieldsCondition(guardSnapshot, {
      nullMatchesMissing: LifecycleGuardFields,
    });
    const update = buildScopedUpdateExpression(
      set,
      write.remove,
      createdMeta ? { create: createdMeta } : { lastEditTime: acquiredAt },
    );
    const metaCondition = createdMeta ? " AND attribute_not_exists(meta)" : "";

    try {
      const { Attributes } = await this.ddbClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { userEmail, uuid: leaseId },
          UpdateExpression: update.updateExpression,
          ConditionExpression: `(${lockCondition.conditionExpression}) AND ${guard.conditionExpression}${metaCondition}`,
          ExpressionAttributeNames: {
            ...guard.expressionAttributeNames,
            ...update.expressionAttributeNames,
          },
          ExpressionAttributeValues: {
            ...lockCondition.expressionAttributeValues,
            ...guard.expressionAttributeValues,
            ...update.expressionAttributeValues,
          },
          ReturnValues: "ALL_NEW",
          ReturnValuesOnConditionCheckFailure: "ALL_OLD",
        }),
      );
      // The write has committed; an unparsable image must not stop the
      // caller, so fall back to the projection validated before the write.
      const written = PersistedLeaseSchema.safeParse(Attributes);
      return {
        lock,
        lease: written.success ? written.data : validatedProjection,
      };
    } catch (error: unknown) {
      if (!(error instanceof ConditionalCheckFailedException)) {
        throw error;
      }
      return this.resolveLifecycleTransitionConflict({
        stored: error.Item,
        leaseId,
        lock,
        set,
        remove: write.remove,
        createdMeta,
        guardSnapshot,
        validatedProjection,
      });
    }
  }

  public override async revertLifecycleTransition(
    props: LeaseRevertLifecycleTransitionProps,
  ): Promise<void> {
    const { lease: source, lockOwnerId, transition } = props;
    const write = describeLifecycleTransition(transition);
    const sourceFields: Record<string, unknown> = source;

    const restore: Record<string, unknown> = {};
    const remove: string[] = ["resourceLock"];
    for (const field of new Set([...Object.keys(write.set), ...write.remove])) {
      const value = sourceFields[field];
      if (value === undefined || value === null) {
        remove.push(field);
      } else {
        restore[field] = value;
      }
    }
    const update = buildScopedUpdateExpression(restore, remove);

    try {
      await this.ddbClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { userEmail: source.userEmail, uuid: source.uuid },
          UpdateExpression: update.updateExpression,
          // Only this operation's own, still-applied transition is reverted.
          ConditionExpression: `attribute_exists(userEmail) AND ${SCOPED_NAME_PREFIX}resourceLock.ownerId = :revert_ownerId AND ${SCOPED_NAME_PREFIX}status = :revert_targetStatus`,
          ExpressionAttributeNames: update.expressionAttributeNames,
          ExpressionAttributeValues: {
            ...update.expressionAttributeValues,
            ":revert_ownerId": lockOwnerId,
            ":revert_targetStatus": write.targetStatus,
          },
        }),
      );
    } catch (error: unknown) {
      if (error instanceof ConditionalCheckFailedException) {
        // A newer operation owns or moved the lease, or this revert already
        // committed: nothing of this operation is left to undo.
        return;
      }
      throw error;
    }
  }

  public override async updateTokenPollOwnedFields(
    props: LeaseUpdateTokenPollOwnedFieldsProps,
  ): Promise<void> {
    const { leaseId, userEmail, ...scalars } = props;
    const {
      lastEvaluatedSpend,
      lastPredictedSpend,
      lastEvaluatedHourlySpendRate,
      lastEvaluatedDailySpendRate,
    } = TokenPollOwnedFieldsSchema.parse(scalars);
    await this.updateOwnedFields({
      leaseId,
      userEmail,
      setClauses:
        "lastEvaluatedSpend = :lastEvaluatedSpend, lastPredictedSpend = :lastPredictedSpend, lastEvaluatedHourlySpendRate = :lastEvaluatedHourlySpendRate, lastEvaluatedDailySpendRate = :lastEvaluatedDailySpendRate",
      expressionAttributeValues: {
        ":lastEvaluatedSpend": lastEvaluatedSpend,
        ":lastPredictedSpend": lastPredictedSpend,
        ":lastEvaluatedHourlySpendRate": lastEvaluatedHourlySpendRate,
        ":lastEvaluatedDailySpendRate": lastEvaluatedDailySpendRate,
      },
    });
  }

  public override async updateMonitoringCostFields(
    props: LeaseUpdateMonitoringCostFieldsProps,
  ): Promise<void> {
    const { leaseId, userEmail, ...scalars } = props;
    const { totalCostAccrued, lastCheckedDate } =
      MonitoringCostFieldsSchema.parse(scalars);
    await this.updateOwnedFields({
      leaseId,
      userEmail,
      setClauses:
        "totalCostAccrued = :totalCostAccrued, lastCheckedDate = :lastCheckedDate",
      expressionAttributeValues: {
        ":totalCostAccrued": totalCostAccrued,
        ":lastCheckedDate": lastCheckedDate,
      },
    });
  }

  public override async recordLifecycleDispatch(
    props: LeaseRecordLifecycleDispatchProps,
  ): Promise<void> {
    const { leaseId, userEmail, intent, expectedStatus } = props;
    try {
      await this.ddbClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { userEmail, uuid: leaseId },
          UpdateExpression:
            "SET lifecycleDispatch = :lifecycleDispatch, meta.lastEditTime = :lastEditTime",
          ConditionExpression:
            "attribute_exists(userEmail) AND #status = :expectedStatus",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: {
            ":lifecycleDispatch": LeaseLifecycleDispatchSchema.parse({
              intent,
              dispatchedAt: nowAsIsoDatetimeString(),
            }),
            ":lastEditTime": nowAsIsoDatetimeString(),
            ":expectedStatus": expectedStatus,
          },
          ReturnValuesOnConditionCheckFailure: "ALL_OLD",
        }),
      );
    } catch (error: unknown) {
      if (error instanceof ConditionalCheckFailedException) {
        if (!error.Item) {
          throw new UnknownItem("Unknown Lease.");
        }
        // A later transition moved the lease on and owns its marker.
        return;
      }
      throw error;
    }
  }

  public override async updateMonitoringOwnedFields(
    props: LeaseUpdateMonitoringOwnedFieldsProps,
  ): Promise<void> {
    const { leaseId, userEmail, projection, ...scalars } = props;
    const { totalCostAccrued, lastCheckedDate, lastEvaluatedSpend } =
      MonitoringOwnedFieldsSchema.parse(scalars);
    const rates =
      projection === undefined
        ? undefined
        : MonitoringProjectionFieldsSchema.parse(projection);
    await this.updateOwnedFields({
      leaseId,
      userEmail,
      setClauses: [
        "totalCostAccrued = :totalCostAccrued, lastCheckedDate = :lastCheckedDate, lastEvaluatedSpend = :lastEvaluatedSpend",
        ...(rates === undefined
          ? []
          : [
              "lastPredictedSpend = :lastPredictedSpend, lastEvaluatedHourlySpendRate = :lastEvaluatedHourlySpendRate, lastEvaluatedDailySpendRate = :lastEvaluatedDailySpendRate",
            ]),
      ].join(", "),
      expressionAttributeValues: {
        ":totalCostAccrued": totalCostAccrued,
        ":lastCheckedDate": lastCheckedDate,
        ":lastEvaluatedSpend": lastEvaluatedSpend,
        ...(rates === undefined
          ? {}
          : {
              ":lastPredictedSpend": rates.lastPredictedSpend,
              ":lastEvaluatedHourlySpendRate":
                rates.lastEvaluatedHourlySpendRate,
              ":lastEvaluatedDailySpendRate": rates.lastEvaluatedDailySpendRate,
            }),
      },
    });
  }

  /**
   * Attribute-scoped write for fields a single writer owns (the cost
   * scalars). Appends the meta.lastEditTime stamp to
   * the caller's SET clauses, requires the lease to exist, and maps a failed
   * existence check to UnknownItem. Unlike a full-item update, it never
   * overwrites fields other writers hold, such as the resource lock.
   */
  private async updateOwnedFields(props: {
    leaseId: string;
    userEmail: string;
    setClauses: string;
    expressionAttributeValues: Record<string, unknown>;
  }): Promise<void> {
    const { leaseId, userEmail, setClauses, expressionAttributeValues } = props;
    try {
      await this.ddbClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { userEmail, uuid: leaseId },
          UpdateExpression: `SET ${setClauses}, meta.lastEditTime = :lastEditTime`,
          ConditionExpression: "attribute_exists(userEmail)",
          ExpressionAttributeValues: {
            ...expressionAttributeValues,
            ":lastEditTime": nowAsIsoDatetimeString(),
          },
        }),
      );
    } catch (error: unknown) {
      if (error instanceof ConditionalCheckFailedException) {
        throw new UnknownItem("Unknown Lease.");
      }
      throw error;
    }
  }

  @validateItem(PersistedLeaseSchema)
  @withMetadata(LeaseSchemaVersion)
  public override async update<T extends PersistedLease>(
    lease: T,
    expected: PersistedLease,
  ): Promise<PutResult<T>> {
    const item = removeNullFieldsForDynamoDB(lease);
    const input: PutCommandInput = {
      TableName: this.tableName,
      Item: item,
      ReturnValues: "ALL_OLD",
      ConditionExpression: "attribute_exists(userEmail)",
    };

    // Lock/assignment writes intentionally do not advance lastEditTime.
    // Checking only that token lets a stale PATCH erase an accepted desired
    // set, even after its processing lock has already been released.
    // Whole-item writes strip null locks; stored NULL and absence both mean
    // no lock. Other fields retain exact comparison semantics.
    const assignmentCondition = buildExpectedFieldsCondition(
      {
        desiredAssignments: expected.desiredAssignments,
        resourceLock: expected.resourceLock,
      },
      { nullMatchesMissing: ["resourceLock"] },
    );
    const expectedTime = expected.meta?.lastEditTime;
    // A legacy row without a lastEditTime must still lack one.
    const timeCondition =
      expectedTime === undefined
        ? "attribute_not_exists(meta.lastEditTime)"
        : "meta.lastEditTime = :expectedTime";
    input.ConditionExpression += ` AND ${timeCondition} AND ${assignmentCondition.conditionExpression}`;
    input.ExpressionAttributeNames =
      assignmentCondition.expressionAttributeNames;
    const expressionAttributeValues = {
      ...(expectedTime === undefined ? {} : { ":expectedTime": expectedTime }),
      ...assignmentCondition.expressionAttributeValues,
    };
    // A legacy snapshot with no lastEditTime, lock or desired set needs no
    // values, and DynamoDB rejects an empty ExpressionAttributeValues map.
    if (Object.keys(expressionAttributeValues).length > 0) {
      input.ExpressionAttributeValues = expressionAttributeValues;
    }
    input.ReturnValuesOnConditionCheckFailure = "ALL_OLD";

    return this.ddbClient
      .send(new PutCommand(input))
      .then((result) => ({
        oldItem: result.Attributes,
        newItem: lease,
      }))
      .catch((error: unknown) => {
        if (error instanceof ConditionalCheckFailedException) {
          if (!error.Item) {
            throw new UnknownItem("Unknown Lease.");
          }
          // A committed retry must match the entire replacement, including its
          // generated metadata. The lost response's old image is unavailable;
          // retain the caller's original snapshot as the change baseline.
          if (matchesExpectedFields(error.Item, item, { exact: true })) {
            return { oldItem: expected, newItem: lease };
          }
          throw new ConcurrentDataModificationException(
            "The lease has been modified from the expected value.",
          );
        }
        throw error;
      });
  }

  @validateItem(PersistedLeaseSchema)
  @withMetadata(LeaseSchemaVersion)
  public override async create<T extends PersistedLease>(lease: T): Promise<T> {
    try {
      await this.ddbClient.send(
        new PutCommand({
          TableName: this.tableName,
          Item: removeNullFieldsForDynamoDB(lease),
          ConditionExpression: "attribute_not_exists(userEmail)", //PK -- ensures item does not exist
        }),
      );
      return lease;
    } catch (error: unknown) {
      if (error instanceof ConditionalCheckFailedException) {
        throw new ItemAlreadyExists("Lease already exists.");
      }
      throw error; // Re-throw other errors
    }
  }

  public override async get(
    key: LeaseKey,
    options?: { consistentRead?: boolean },
  ): Promise<SingleItemResult<PersistedLease>> {
    const result = await this.ddbClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: key,
        ...(options?.consistentRead && { ConsistentRead: true }),
      }),
    );

    return parseSingleItemResult(result.Item, PersistedLeaseSchema);
  }

  public override async batchGet(keys: LeaseKey[]): Promise<PersistedLease[]> {
    if (keys.length === 0) return [];

    // Deduplicate input keys (BatchGetItem rejects duplicates). Tuple-stable
    // composite key avoids any chance of separator collision.
    const uniqueKeys = Array.from(
      new Map(
        keys.map((k) => [JSON.stringify([k.userEmail, k.uuid]), k] as const),
      ).values(),
    );

    const batches = chunk(uniqueKeys, 100);
    const allRawItems: Record<string, unknown>[] = [];

    await pMap(
      batches,
      async (batch) => {
        let pendingKeys: LeaseKey[] = batch;

        await backOff(
          async () => {
            const result = await this.ddbClient.send(
              new BatchGetCommand({
                RequestItems: {
                  [this.tableName]: { Keys: pendingKeys },
                },
              }),
            );

            allRawItems.push(...(result.Responses?.[this.tableName] ?? []));

            const unprocessed =
              result.UnprocessedKeys?.[this.tableName]?.Keys ?? [];
            if (unprocessed.length > 0) {
              pendingKeys = unprocessed as LeaseKey[];
              throw new BatchUnprocessedItemsError(unprocessed.length);
            }
          },
          {
            numOfAttempts: 4,
            startingDelay: 100,
            jitter: "full",
            retry: (error: unknown) =>
              error instanceof BatchUnprocessedItemsError,
          },
        );
      },
      { concurrency: 5 },
    );

    const { result } = parseResults(allRawItems, PersistedLeaseSchema);
    return result;
  }

  public override async delete(key: LeaseKey): Promise<OptionalItem> {
    const result = await this.ddbClient.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: key,
        ReturnValues: "ALL_OLD",
      }),
    );

    return result.Attributes;
  }

  public override async deleteUnchangedPendingLease(
    created: PersistedLease,
  ): Promise<boolean> {
    const { meta: _meta, ...createdFields } = created;
    const expected: Record<string, unknown> = {
      ...createdFields,
      status: "PendingApproval",
      resourceLock: undefined,
    };
    // Stored rows omit null fields, so null and absence are equivalent.
    const condition = buildExpectedFieldsCondition(expected, {
      nullMatchesMissing: Object.keys(expected),
    });
    try {
      await this.ddbClient.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: { userEmail: created.userEmail, uuid: created.uuid },
          ConditionExpression: `attribute_exists(userEmail) AND ${condition.conditionExpression}`,
          ExpressionAttributeNames: condition.expressionAttributeNames,
          ExpressionAttributeValues: condition.expressionAttributeValues,
        }),
      );
      return true;
    } catch (error: unknown) {
      if (error instanceof ConditionalCheckFailedException) {
        return false;
      }
      throw error;
    }
  }

  public override async findAll(props: {
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedLease>> {
    const { pageIdentifier, pageSize } = props;

    const result = await this.ddbClient.send(
      new ScanCommand({
        TableName: this.tableName,
        ExclusiveStartKey: decodePageIdentifier(pageIdentifier, (decoded) =>
          LeaseKeySchema.parse(decoded),
        ),
        Limit: pageSize,
      }),
    );

    return {
      ...parseResults(result.Items, PersistedLeaseSchema),
      nextPageIdentifier: base64EncodeCompositeKey(result.LastEvaluatedKey),
    };
  }

  public override async findByStatus(props: {
    status: LeaseStatus;
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedLease>> {
    const { status, pageIdentifier, pageSize } = props;

    const result = await this.ddbClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "StatusIndex",
        KeyConditionExpression: "#leaseStatus = :leaseStatus",
        ExpressionAttributeNames: {
          "#leaseStatus": "status",
        },
        ExpressionAttributeValues: {
          ":leaseStatus": status,
        },
        ExclusiveStartKey: decodePageIdentifier(pageIdentifier, (decoded) =>
          PersistedLeaseStatusIndexKeySchema.refine(
            (cursor) => cursor.status === status,
          ).parse(decoded),
        ),
        Limit: pageSize,
      }),
    );

    return {
      ...parseResults(result.Items, PersistedLeaseSchema),
      nextPageIdentifier: base64EncodeCompositeKey(result.LastEvaluatedKey),
    };
  }

  public override async findByStatusAndAccountID(props: {
    status: MonitoredLeaseStatus | ExpiredLeaseStatus; //types that include awsAccountId
    awsAccountId: string;
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedLease>> {
    const { status, awsAccountId, pageIdentifier, pageSize } = props;

    const result = await this.ddbClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "StatusIndex",
        KeyConditionExpression: "#leaseStatus = :leaseStatus",
        FilterExpression: `#awsAccountId = :awsAccountId`,
        ExpressionAttributeNames: {
          "#leaseStatus": "status",
          "#awsAccountId": "awsAccountId",
        },
        ExpressionAttributeValues: {
          ":leaseStatus": status,
          ":awsAccountId": awsAccountId,
        },
        ExclusiveStartKey: decodePageIdentifier(pageIdentifier, (decoded) =>
          PersistedLeaseStatusIndexKeySchema.refine(
            (cursor) => cursor.status === status,
          ).parse(decoded),
        ),
        Limit: pageSize,
      }),
    );

    return {
      ...parseResults(result.Items, PersistedLeaseSchema),
      nextPageIdentifier: base64EncodeCompositeKey(result.LastEvaluatedKey),
    };
  }

  public override async findByUserEmail(props: {
    userEmail: string;
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedLease>> {
    const { userEmail, pageIdentifier, pageSize } = props;

    const result = await this.ddbClient.send(
      new QueryCommand({
        TableName: this.tableName,
        KeyConditionExpression: "#userEmail = :userEmail",
        ExpressionAttributeNames: {
          "#userEmail": "userEmail",
        },
        ExpressionAttributeValues: {
          ":userEmail": userEmail,
        },
        ExclusiveStartKey: decodePageIdentifier(pageIdentifier, (decoded) =>
          LeaseKeySchema.refine(
            (cursor) => cursor.userEmail === userEmail,
          ).parse(decoded),
        ),
        Limit: pageSize,
      }),
    );
    return {
      ...parseResults(result.Items, PersistedLeaseSchema),
      nextPageIdentifier: base64EncodeCompositeKey(result.LastEvaluatedKey),
    };
  }

  public override async findByLeaseTemplateUuid(props: {
    status: LeaseStatus;
    uuid: string;
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedLease>> {
    const { status, uuid, pageIdentifier, pageSize } = props;

    const result = await this.ddbClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "StatusIndex",
        KeyConditionExpression:
          "#leaseStatus = :leaseStatus AND #leaseTemplateKey = :templateUuid",
        ExpressionAttributeNames: {
          "#leaseStatus": "status",
          "#leaseTemplateKey": "originalLeaseTemplateUuid",
        },
        ExpressionAttributeValues: {
          ":leaseStatus": status,
          ":templateUuid": uuid,
        },
        ExclusiveStartKey: decodePageIdentifier(pageIdentifier, (decoded) =>
          PersistedLeaseStatusIndexKeySchema.refine(
            (cursor) =>
              cursor.status === status &&
              cursor.originalLeaseTemplateUuid === uuid,
          ).parse(decoded),
        ),
        Limit: pageSize,
      }),
    );
    return {
      ...parseResults(result.Items, PersistedLeaseSchema),
      nextPageIdentifier: base64EncodeCompositeKey(result.LastEvaluatedKey),
    };
  }
}
