// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { Logger } from "@aws-lambda-powertools/logger";
import {
  BatchGetCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  paginateQuery,
  paginateScan,
  PutCommand,
  QueryCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb";
import { backOff } from "exponential-backoff";
import pMap from "p-map";

import {
  OptionalItem,
  PaginatedQueryResult,
  SingleItemResult,
} from "@amzn/innovation-sandbox-commons/data/common-types.js";
import {
  base64EncodeCompositeKey,
  decodePageIdentifier,
} from "@amzn/innovation-sandbox-commons/data/encoding.js";
import { BatchUnprocessedItemsError } from "@amzn/innovation-sandbox-commons/data/errors.js";
import { withUpdatedMetadata } from "@amzn/innovation-sandbox-commons/data/metadata.js";
import type { PersistedPermissionSetCacheItem } from "@amzn/innovation-sandbox-commons/data/permission-set/permission-set.js";
import {
  PERMISSION_SET_CACHE_PK,
  permissionSetCacheSk,
  PermissionSetSchemaVersion,
  PersistedPermissionSetCacheItemSchema,
} from "@amzn/innovation-sandbox-commons/data/permission-set/permission-set.js";
import {
  GROUP_MEMBERSHIP_SK,
  groupPk,
  LEASE_SK_PREFIX,
  leaseSk,
  parseAssignmentSk,
  principalPk,
  userPk,
} from "@amzn/innovation-sandbox-commons/data/principal/principal-dynamodb-keys.js";
import type {
  DeleteAssignmentProps,
  FindAssignmentProps,
} from "@amzn/innovation-sandbox-commons/data/principal/principal-store.js";
import { PrincipalStore } from "@amzn/innovation-sandbox-commons/data/principal/principal-store.js";
import {
  AssignmentSchemaVersion,
  isActiveAssignment,
  PersistedAssignment,
  PersistedAssignmentLeaseIndexKeySchema,
  PersistedAssignmentSchema,
  PersistedGroupAssignment,
  PersistedGroupAssignmentSchema,
  PersistedGroupIndexProjectionSchema,
  PersistedGroupMembershipCache,
  PersistedGroupMembershipCacheSchema,
  PersistedPrincipalCacheItem,
  PersistedPrincipalCacheItemSchema,
  PersistedUserAssignment,
  PersistedUserAssignmentKeySchema,
  PersistedUserAssignmentSchema,
  PRINCIPAL_CACHE_GROUP_SK_PREFIX,
  PRINCIPAL_CACHE_PK,
  PRINCIPAL_CACHE_USER_SK_PREFIX,
  PrincipalSchemaVersion,
  type GroupAssignmentInput,
  type UserAssignmentInput,
} from "@amzn/innovation-sandbox-commons/data/principal/principal.js";
import {
  batchWriteWithRetry,
  buildExpectedFieldsCondition,
  chunk,
  parseResults,
  parseSingleItemResult,
  removeNullFieldsForDynamoDB,
  validateItem,
  withMetadata,
} from "@amzn/innovation-sandbox-commons/data/utils.js";
import { LogPatterns } from "@amzn/innovation-sandbox-commons/observability/logging.js";
import {
  datetimeAsString,
  parseDatetime,
} from "@amzn/innovation-sandbox-commons/utils/time-utils.js";
import type { PrincipalType } from "@amzn/innovation-sandbox-shared/types/principal.js";

const logger = new Logger({ serviceName: "DynamoPrincipalStore" });

// Legacy rows may have no metadata. Compare the snapshot for every transition and purge.
function assignmentWriteCondition(
  snapshot: Pick<PersistedAssignment, "meta">,
  operation: "update" | "delete",
) {
  const expected = buildExpectedFieldsCondition({
    meta: snapshot.meta,
  });
  const matches = expected.conditionExpression;
  return {
    ConditionExpression:
      operation === "update"
        ? `attribute_exists(pk) AND ${matches}`
        : `attribute_not_exists(pk) OR (${matches})`,
    ExpressionAttributeNames: expected.expressionAttributeNames,
    ...(Object.keys(expected.expressionAttributeValues).length > 0 && {
      ExpressionAttributeValues: expected.expressionAttributeValues,
    }),
  };
}

export class DynamoPrincipalStore extends PrincipalStore {
  private readonly tableName: string;
  private readonly ddbClient: DynamoDBDocumentClient;

  constructor(props: {
    client: DynamoDBDocumentClient;
    principalTableName: string;
  }) {
    super();
    this.tableName = props.principalTableName;
    this.ddbClient = props.client;
  }

  public override async saveAssignmentState(
    next: PersistedAssignment,
    previous?: PersistedAssignment,
  ): Promise<PersistedAssignment> {
    if (previous && (previous.pk !== next.pk || previous.sk !== next.sk)) {
      throw new Error("Assignment transition cannot change its key");
    }
    const item = PersistedAssignmentSchema.parse(
      withUpdatedMetadata(next, AssignmentSchemaVersion),
    );
    // Two writes can share a clock tick. Advance the existing optimistic-lock timestamp
    // even on a same-state retry, so a stale worker cannot purge the newer row.
    const priorTime = previous?.meta?.lastEditTime
      ? parseDatetime(previous.meta.lastEditTime)
      : undefined;
    if (
      priorTime?.isValid &&
      item.meta?.lastEditTime &&
      parseDatetime(item.meta.lastEditTime) <= priorTime
    ) {
      item.meta.lastEditTime = datetimeAsString(
        priorTime.plus({ milliseconds: 1 }),
      );
    }
    await this.ddbClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: removeNullFieldsForDynamoDB(item),
        ...(previous
          ? assignmentWriteCondition(previous, "update")
          : { ConditionExpression: "attribute_not_exists(pk)" }),
      }),
    );
    return item;
  }

  public override async getCleanupAssignments(
    accountId: string,
    currentLeaseId?: string,
  ): Promise<PersistedAssignment[]> {
    if (!currentLeaseId) return [];

    const rows: PersistedAssignment[] = [];
    const pages = paginateQuery(
      { client: this.ddbClient },
      {
        TableName: this.tableName,
        IndexName: "LeaseIndex",
        KeyConditionExpression: "#leaseId = :leaseId",
        // A reset lease can be reapproved on another account. Older rows have no account ID.
        FilterExpression:
          "attribute_not_exists(#account) OR #account = :account",
        ExpressionAttributeNames: {
          "#leaseId": "leaseId",
          "#account": "accountId",
        },
        ExpressionAttributeValues: {
          ":leaseId": currentLeaseId,
          ":account": accountId,
        },
      },
    );
    for await (const page of pages) {
      for (const item of page.Items ?? []) {
        const row = PersistedAssignmentSchema.parse(item);
        if (row.accountId && row.accountId !== accountId)
          throw new Error("Assignment belongs to a different sandbox account");
        // LeaseIndex can still return a deleted or superseded row on a cleanup retry.
        const current = await this.readCurrentCleanupAssignment(
          row,
          accountId,
          currentLeaseId,
        );
        if (current) rows.push(current);
      }
    }
    return rows;
  }

  public override async hasRemainingCleanupAssignments(
    accountId: string,
    currentLeaseId?: string,
  ): Promise<boolean> {
    const assignments = await this.getCleanupAssignments(
      accountId,
      currentLeaseId,
    );
    return assignments.length > 0;
  }

  private async readCurrentCleanupAssignment(
    { pk, sk }: Pick<PersistedAssignment, "pk" | "sk">,
    accountId: string,
    leaseId: string,
  ): Promise<PersistedAssignment | undefined> {
    const { Item } = await this.ddbClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { pk, sk },
        ConsistentRead: true,
      }),
    );
    if (!Item) return undefined;
    const row = PersistedAssignmentSchema.parse(Item);
    return row.leaseId === leaseId &&
      (!row.accountId || row.accountId === accountId)
      ? row
      : undefined;
  }

  /**
   * @deprecated Assignment identity now includes the permission set. Use
   * {@link findAssignment} or {@link getAssignmentsForPrincipalAndLease}.
   */
  public override async getUserAssignment(
    userId: string,
    leaseId: string,
  ): Promise<SingleItemResult<PersistedUserAssignment>> {
    const result = await this.ddbClient.send(
      new GetCommand({
        TableName: this.tableName,
        ConsistentRead: true,
        Key: { pk: userPk(userId), sk: leaseSk(leaseId) },
      }),
    );
    const parsed = parseSingleItemResult(
      result.Item,
      PersistedUserAssignmentSchema,
    );
    return parsed.result && !isActiveAssignment(parsed.result) ? {} : parsed;
  }

  /**
   * @deprecated Assignment identity now includes the permission set. Use
   * {@link findAssignment} or {@link getAssignmentsForPrincipalAndLease}.
   */
  public override async getGroupAssignment(
    groupId: string,
    leaseId: string,
  ): Promise<SingleItemResult<PersistedGroupAssignment>> {
    const result = await this.ddbClient.send(
      new GetCommand({
        TableName: this.tableName,
        ConsistentRead: true,
        Key: { pk: groupPk(groupId), sk: leaseSk(leaseId) },
      }),
    );
    const parsed = parseSingleItemResult(
      result.Item,
      PersistedGroupAssignmentSchema,
    );
    return parsed.result && !isActiveAssignment(parsed.result) ? {} : parsed;
  }

  /**
   * Returns active legacy and tuple-keyed assignments for one principal and lease.
   */
  public override async getAssignmentsForPrincipalAndLease(props: {
    principalId: string;
    principalType: PrincipalType;
    leaseId: string;
  }): Promise<PersistedAssignment[]> {
    return (await this.readPrincipalLeaseRows(props)).filter(
      isActiveAssignment,
    );
  }

  private async readPrincipalLeaseRows(props: {
    principalId: string;
    principalType: PrincipalType;
    leaseId: string;
  }): Promise<PersistedAssignment[]> {
    const items: Record<string, unknown>[] = [];
    const paginator = paginateQuery(
      { client: this.ddbClient },
      {
        TableName: this.tableName,
        ConsistentRead: true,
        KeyConditionExpression: "#pk = :pk AND begins_with(#sk, :skPrefix)",
        ExpressionAttributeNames: { "#pk": "pk", "#sk": "sk" },
        ExpressionAttributeValues: {
          ":pk": principalPk(props),
          ":skPrefix": leaseSk(props.leaseId),
        },
      },
    );
    for await (const page of paginator) {
      items.push(...(page.Items ?? []));
    }

    const { result, error } = parseResults(items, PersistedAssignmentSchema);
    if (error) throw new Error(error);
    return result;
  }

  /**
   * Finds an assignment by permission-set ARN, with explicit handling for a
   * suffix-less legacy record representing the immutable built-in permission
   * set rather than the lease's configurable default.
   */
  public override async findAssignment(
    props: FindAssignmentProps,
  ): Promise<PersistedAssignment | undefined> {
    const records = await this.getMatchingAssignmentRows(props);
    return records.find(isActiveAssignment);
  }

  public override async getMatchingAssignmentRows(
    props: FindAssignmentProps,
  ): Promise<PersistedAssignment[]> {
    const rows = await this.readPrincipalLeaseRows(props);
    return this.matchByPermissionSet(
      rows,
      props.permissionSetArn,
      props.builtInPermissionSetArn,
    );
  }

  private matchByPermissionSet(
    records: PersistedAssignment[],
    permissionSetArn?: string,
    builtInPermissionSetArn?: string,
  ): PersistedAssignment[] {
    if (permissionSetArn === undefined) {
      return records;
    }

    const exactMatches = records.filter(
      (record) => record.permissionSetArn === permissionSetArn,
    );

    if (
      builtInPermissionSetArn === undefined ||
      permissionSetArn !== builtInPermissionSetArn
    ) {
      return exactMatches;
    }

    const legacyDefaultMatches = records.filter(
      (record) =>
        record.permissionSetArn === undefined &&
        parseAssignmentSk(record.sk)?.permissionSetId === undefined,
    );
    return [...exactMatches, ...legacyDefaultMatches];
  }

  public override async getAssignmentsForLease(props: {
    allPages?: boolean;
    leaseId: string;
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedAssignment>> {
    const { leaseId, pageIdentifier, pageSize } = props;
    const pages = paginateQuery(
      {
        client: this.ddbClient,
        pageSize,
        startingToken: decodePageIdentifier(pageIdentifier, (decoded) =>
          PersistedAssignmentLeaseIndexKeySchema.refine(
            (cursor) => cursor.leaseId === leaseId,
          ).parse(decoded),
        ),
      },
      {
        TableName: this.tableName,
        IndexName: "LeaseIndex",
        KeyConditionExpression: "#leaseId = :leaseId",
        ExpressionAttributeNames: { "#leaseId": "leaseId" },
        ExpressionAttributeValues: { ":leaseId": leaseId },
      },
    );
    const result: PersistedAssignment[] = [];
    for await (const page of pages) {
      const parsed = parseResults(page.Items, PersistedAssignmentSchema);
      result.push(...parsed.result.filter(isActiveAssignment));
      if (!props.allPages || parsed.error) {
        return {
          ...parsed,
          result,
          nextPageIdentifier: base64EncodeCompositeKey(page.LastEvaluatedKey),
        };
      }
    }
    return { result, nextPageIdentifier: null };
  }

  public override async getDirectAssignmentsForUser(props: {
    userId: string;
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedUserAssignment>> {
    const { userId, pageIdentifier, pageSize } = props;
    const result = await this.ddbClient.send(
      new QueryCommand({
        TableName: this.tableName,
        ConsistentRead: true,
        KeyConditionExpression: "#pk = :pk AND begins_with(#sk, :skPrefix)",
        ExpressionAttributeNames: { "#pk": "pk", "#sk": "sk" },
        ExpressionAttributeValues: {
          ":pk": userPk(userId),
          ":skPrefix": LEASE_SK_PREFIX,
        },
        ExclusiveStartKey: decodePageIdentifier(pageIdentifier, (decoded) =>
          PersistedUserAssignmentKeySchema.refine(
            (cursor) => cursor.pk === userPk(userId),
          ).parse(decoded),
        ),
        Limit: pageSize,
      }),
    );
    const parsed = parseResults(result.Items, PersistedUserAssignmentSchema);
    return {
      ...parsed,
      result: parsed.result.filter(isActiveAssignment),
      nextPageIdentifier: base64EncodeCompositeKey(result.LastEvaluatedKey),
    };
  }

  public override async getGroupMembershipCache(
    userId: string,
  ): Promise<SingleItemResult<PersistedGroupMembershipCache>> {
    const result = await this.ddbClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: { pk: userPk(userId), sk: GROUP_MEMBERSHIP_SK },
      }),
    );
    return parseSingleItemResult(
      result.Item,
      PersistedGroupMembershipCacheSchema,
    );
  }

  @validateItem(PersistedGroupMembershipCacheSchema)
  @withMetadata(PrincipalSchemaVersion)
  public override async putGroupMembershipCache(
    cache: PersistedGroupMembershipCache,
  ): Promise<void> {
    await this.ddbClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: removeNullFieldsForDynamoDB(cache),
      }),
    );
  }

  /**
   * @deprecated Deletes only the legacy lease key. Use {@link deleteAssignment}
   * with the stored sort key for an assignment found during cleanup.
   */
  public override async deleteUserAssignment(
    userId: string,
    leaseId: string,
  ): Promise<OptionalItem> {
    return this.deleteAssignmentByKey(userPk(userId), leaseSk(leaseId));
  }

  /**
   * @deprecated Deletes only the legacy lease key. Use {@link deleteAssignment}
   * with the stored sort key for an assignment found during cleanup.
   */
  public override async deleteGroupAssignment(
    groupId: string,
    leaseId: string,
  ): Promise<OptionalItem> {
    return this.deleteAssignmentByKey(groupPk(groupId), leaseSk(leaseId));
  }

  /**
   * Deletes one assignment record by its real principal-table key.
   */
  public override async deleteAssignment(
    props: DeleteAssignmentProps,
  ): Promise<boolean> {
    if (parseAssignmentSk(props.sk) === undefined) {
      throw new Error(`Invalid assignment sort key: ${props.sk}`);
    }

    if (props.expectedState) {
      const result = await this.ddbClient.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: { pk: principalPk(props), sk: props.sk },
          ReturnValues: "ALL_OLD",
          ...assignmentWriteCondition(props.expectedState, "delete"),
        }),
      );
      return result.Attributes !== undefined;
    }
    const expected =
      "expectedLastEditTime" in props
        ? { lastEditTime: props.expectedLastEditTime }
        : undefined;
    const deleted = await this.deleteAssignmentByKey(
      principalPk(props),
      props.sk,
      expected,
    );
    return deleted !== undefined;
  }

  private async deleteAssignmentByKey(
    pk: string,
    sk: string,
    expected?: { lastEditTime?: string },
  ): Promise<OptionalItem> {
    const unchangedCondition =
      expected === undefined
        ? {}
        : {
            ConditionExpression:
              expected.lastEditTime === undefined
                ? "attribute_not_exists(#meta.#lastEditTime)"
                : "#meta.#lastEditTime = :expectedLastEditTime",
            ExpressionAttributeNames: {
              "#meta": "meta",
              "#lastEditTime": "lastEditTime",
            },
            ...(expected.lastEditTime === undefined
              ? {}
              : {
                  ExpressionAttributeValues: {
                    ":expectedLastEditTime": expected.lastEditTime,
                  },
                }),
          };

    const result = await this.ddbClient.send(
      new DeleteCommand({
        TableName: this.tableName,
        Key: { pk, sk },
        ReturnValues: "ALL_OLD",
        ...unchangedCondition,
      }),
    );
    return result.Attributes;
  }

  /**
   * Writes up to 25 assignment records in a single BatchWrite call with retry.
   *
   * **Important:** BatchWriteItem does not support condition expressions, so this
   * method will silently overwrite existing records.
   */
  public override async batchPutAssignments(
    assignments: (UserAssignmentInput | GroupAssignmentInput)[],
  ): Promise<void> {
    if (assignments.length === 0) return;
    if (assignments.length > 25) {
      throw new Error(
        `batchPutAssignments accepts at most 25 items, received ${assignments.length}`,
      );
    }

    const enrichedAssignments = assignments.map((assignment) =>
      withUpdatedMetadata(
        PersistedAssignmentSchema.parse(assignment),
        AssignmentSchemaVersion,
      ),
    );

    await batchWriteWithRetry({
      client: this.ddbClient,
      tableName: this.tableName,
      batches: [
        enrichedAssignments.map((assignment) => ({
          PutRequest: {
            Item: removeNullFieldsForDynamoDB(assignment),
          },
        })),
      ],
      concurrency: 1,
      numOfAttempts: 4,
      startingDelay: 100,
    });
  }

  /**
   * Scans the group index and returns each assignment's parsed lease ID and
   * verbatim sort key so tuple suffixes are preserved.
   */
  public override async getAllGroupAssignmentKeys(): Promise<
    { groupId: string; leaseId: string; sk: string }[]
  > {
    const allRawItems: Record<string, unknown>[] = [];
    const paginator = paginateScan(
      { client: this.ddbClient },
      { TableName: this.tableName, IndexName: "GroupIndex" },
    );
    for await (const page of paginator) {
      allRawItems.push(...(page.Items ?? []));
    }

    const { result: validProjections } = parseResults(
      allRawItems,
      PersistedGroupIndexProjectionSchema,
    );

    return validProjections.flatMap((projection) => {
      const parsed = parseAssignmentSk(projection.sk);
      return parsed
        ? [
            {
              groupId: projection.groupId,
              leaseId: parsed.leaseId,
              sk: projection.sk,
            },
          ]
        : [];
    });
  }

  /**
   * Retrieves group assignments using their exact stored sort keys, retrying
   * any unprocessed BatchGet keys.
   */
  public override async batchGetGroupAssignments(
    keys: { groupId: string; sk: string }[],
  ): Promise<PersistedGroupAssignment[]> {
    if (keys.length === 0) return [];

    // Dedupe input keys (BatchGetItem rejects duplicates). Tuple-stable
    // composite key avoids any chance of separator collision.
    const uniqueKeys = Array.from(
      new Map(
        keys.map((k) => [JSON.stringify([k.groupId, k.sk]), k] as const),
      ).values(),
    );

    const batches = chunk(uniqueKeys, 100);
    const allRawItems: Record<string, unknown>[] = [];

    await pMap(
      batches,
      async (batch) => {
        let pendingKeys = batch.map(({ groupId, sk }) => ({
          pk: groupPk(groupId),
          sk,
        }));

        await backOff(
          async () => {
            const result = await this.ddbClient.send(
              new BatchGetCommand({
                RequestItems: {
                  [this.tableName]: { Keys: pendingKeys, ConsistentRead: true },
                },
              }),
            );

            allRawItems.push(...(result.Responses?.[this.tableName] ?? []));

            const unprocessed =
              result.UnprocessedKeys?.[this.tableName]?.Keys ?? [];
            if (unprocessed.length > 0) {
              pendingKeys = unprocessed as typeof pendingKeys;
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

    const { result } = parseResults(
      allRawItems,
      PersistedGroupAssignmentSchema,
    );
    return result.filter(isActiveAssignment);
  }

  /**
   * Writes cached principal items to DynamoDB in batches of 25 with retry on unprocessed items.
   * Validates each item against the schema and enriches with metadata before writing.
   * Batches are written in parallel with a concurrency limit of 2.
   */
  public override async batchPutCacheItems(
    items: PersistedPrincipalCacheItem[],
  ): Promise<void> {
    if (items.length === 0) return;

    const enrichedItems = Array.from(
      new Map(
        items.map((item) => {
          const parsed = PersistedPrincipalCacheItemSchema.parse(item);
          return [
            parsed.sk,
            withUpdatedMetadata(parsed, PrincipalSchemaVersion),
          ] as const;
        }),
      ).values(),
    );

    await batchWriteWithRetry({
      client: this.ddbClient,
      tableName: this.tableName,
      batches: chunk(enrichedItems, 25).map((batch) =>
        batch.map((item) => ({
          PutRequest: { Item: removeNullFieldsForDynamoDB(item) },
        })),
      ),
    });
  }

  /**
   * Queries all cached principals from the `principalCache` partition.
   * Optionally filters by type using `begins_with(sk, "user#"|"group#")`.
   * Paginates internally and validates each item against the schema.
   * Invalid items are excluded from results and reported via the error field.
   */
  public override async getCacheItems(props: {
    type?: PrincipalType;
  }): Promise<PersistedPrincipalCacheItem[]> {
    const allRawItems: Record<string, unknown>[] = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;

    do {
      let keyCondition: string;
      const expressionNames: Record<string, string> = { "#pk": "pk" };
      const expressionValues: Record<string, unknown> = {
        ":pk": PRINCIPAL_CACHE_PK,
      };

      if (props.type === "USER") {
        keyCondition = "#pk = :pk AND begins_with(#sk, :skPrefix)";
        expressionNames["#sk"] = "sk";
        expressionValues[":skPrefix"] = PRINCIPAL_CACHE_USER_SK_PREFIX;
      } else if (props.type === "GROUP") {
        keyCondition = "#pk = :pk AND begins_with(#sk, :skPrefix)";
        expressionNames["#sk"] = "sk";
        expressionValues[":skPrefix"] = PRINCIPAL_CACHE_GROUP_SK_PREFIX;
      } else {
        keyCondition = "#pk = :pk";
      }

      const result = await this.ddbClient.send(
        new QueryCommand({
          TableName: this.tableName,
          KeyConditionExpression: keyCondition,
          ExpressionAttributeNames: expressionNames,
          ExpressionAttributeValues: expressionValues,
          ExclusiveStartKey: exclusiveStartKey,
        }),
      );

      allRawItems.push(...(result.Items ?? []));
      exclusiveStartKey = result.LastEvaluatedKey;
    } while (exclusiveStartKey);

    const { result } = parseResults(
      allRawItems,
      PersistedPrincipalCacheItemSchema,
    );
    return result;
  }

  /**
   * Retrieves multiple cached principals in a single BatchGetItem call.
   * Returns only items that exist in the cache; missing items are silently omitted.
   * Retries unprocessed keys with exponential backoff.
   */
  public override async batchGetCacheItems(
    keys: { principalId: string; principalType: PrincipalType }[],
  ): Promise<PersistedPrincipalCacheItem[]> {
    if (keys.length === 0) return [];

    let dynamoKeys = keys.map(({ principalId, principalType }) => {
      const skPrefix =
        principalType === "USER"
          ? PRINCIPAL_CACHE_USER_SK_PREFIX
          : PRINCIPAL_CACHE_GROUP_SK_PREFIX;
      return { pk: PRINCIPAL_CACHE_PK, sk: `${skPrefix}${principalId}` };
    });

    const allRawItems: Record<string, unknown>[] = [];

    await backOff(
      async () => {
        const result = await this.ddbClient.send(
          new BatchGetCommand({
            RequestItems: {
              [this.tableName]: { Keys: dynamoKeys },
            },
          }),
        );

        allRawItems.push(...(result.Responses?.[this.tableName] ?? []));

        const unprocessed =
          result.UnprocessedKeys?.[this.tableName]?.Keys ?? [];
        if (unprocessed.length > 0) {
          dynamoKeys = unprocessed as typeof dynamoKeys;
          throw new BatchUnprocessedItemsError(unprocessed.length);
        }
      },
      {
        numOfAttempts: 4,
        startingDelay: 100,
        jitter: "full",
        retry: (error: unknown) => error instanceof BatchUnprocessedItemsError,
      },
    );

    const { result } = parseResults(
      allRawItems,
      PersistedPrincipalCacheItemSchema,
    );
    return result;
  }

  /**
   * Deletes cached principal items by sort key in batches of 25 with retry on unprocessed items.
   * Batches are deleted in parallel with a concurrency limit of 2.
   * Used to remove stale records that no longer exist in Identity Store.
   */
  public override async batchDeleteCacheItemsBySk(
    sks: string[],
  ): Promise<void> {
    if (sks.length === 0) return;

    const uniqueSks = Array.from(new Set(sks));
    await batchWriteWithRetry({
      client: this.ddbClient,
      tableName: this.tableName,
      batches: chunk(uniqueSks, 25).map((batch) =>
        batch.map((sk) => ({
          DeleteRequest: { Key: { pk: PRINCIPAL_CACHE_PK, sk } },
        })),
      ),
    });
  }

  /**
   * Upserts permission-set cache items in batches, refreshing their metadata
   * and retrying unprocessed writes.
   */
  public override async batchPutPermissionSetCacheItems(
    items: PersistedPermissionSetCacheItem[],
  ): Promise<void> {
    if (items.length === 0) return;

    const enrichedItems = Array.from(
      new Map(
        items.map((item) => {
          const parsed = PersistedPermissionSetCacheItemSchema.parse(item);
          return [
            parsed.sk,
            withUpdatedMetadata(parsed, PermissionSetSchemaVersion),
          ] as const;
        }),
      ).values(),
    );

    await batchWriteWithRetry({
      client: this.ddbClient,
      tableName: this.tableName,
      batches: chunk(enrichedItems, 25).map((batch) =>
        batch.map((item) => ({
          PutRequest: { Item: removeNullFieldsForDynamoDB(item) },
        })),
      ),
    });
  }

  /**
   * Returns valid records from the permission-set cache partition. Invalid
   * records are dropped and logged so one corrupt row does not block catalog
   * reads or cache reconciliation.
   */
  public override async getPermissionSetCacheItem(
    permissionSetId: string,
  ): Promise<PersistedPermissionSetCacheItem | undefined> {
    const { Item } = await this.ddbClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: {
          pk: PERMISSION_SET_CACHE_PK,
          sk: permissionSetCacheSk(permissionSetId),
        },
        ConsistentRead: true,
      }),
    );
    if (!Item) return undefined;
    const parsed = PersistedPermissionSetCacheItemSchema.safeParse(Item);
    if (!parsed.success) {
      logger.warn(
        `${LogPatterns.DataValidationWarning.pattern}: ignoring invalid permission-set registration metadata`,
      );
      return undefined;
    }
    return parsed.data;
  }

  public override async getPermissionSetCacheItems(props?: {
    consistentRead?: boolean;
  }): Promise<PersistedPermissionSetCacheItem[]> {
    const allRawItems: Record<string, unknown>[] = [];
    const paginator = paginateQuery(
      { client: this.ddbClient },
      {
        TableName: this.tableName,
        KeyConditionExpression: "#pk = :pk",
        ExpressionAttributeNames: { "#pk": "pk" },
        ExpressionAttributeValues: { ":pk": PERMISSION_SET_CACHE_PK },
        ...(props?.consistentRead ? { ConsistentRead: true } : {}),
      },
    );
    for await (const page of paginator) {
      allRawItems.push(...(page.Items ?? []));
    }

    const { result, error } = parseResults(
      allRawItems,
      PersistedPermissionSetCacheItemSchema,
    );
    if (error !== undefined) {
      const invalidCount = allRawItems.length - result.length;
      logger.warn(
        `${LogPatterns.DataValidationWarning.pattern}: dropping permission-set cache records that failed schema validation`,
        {
          invalidRecordCount: invalidCount,
          error,
        },
      );
    }
    return result;
  }

  /**
   * Deletes permission-set cache items by sort key in retried batches.
   */
  public override async batchDeletePermissionSetCacheItemsBySk(
    sks: string[],
  ): Promise<void> {
    if (sks.length === 0) return;

    const uniqueSks = Array.from(new Set(sks));
    await batchWriteWithRetry({
      client: this.ddbClient,
      tableName: this.tableName,
      batches: chunk(uniqueSks, 25).map((batch) =>
        batch.map((sk) => ({
          DeleteRequest: { Key: { pk: PERMISSION_SET_CACHE_PK, sk } },
        })),
      ),
    });
  }

  /**
   * Scans the LeaseIndex GSI and returns assignment records with pagination.
   * A full scan is required because the GSI PK is `leaseId` — there is no
   * single partition to query for cross-lease data.
   */
  public override async listAllAssignments(props: {
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedAssignment>> {
    const { pageIdentifier, pageSize = 100 } = props;

    const result = await this.ddbClient.send(
      new ScanCommand({
        TableName: this.tableName,
        IndexName: "LeaseIndex",
        Select: "ALL_PROJECTED_ATTRIBUTES",
        Limit: pageSize,
        ExclusiveStartKey: decodePageIdentifier(pageIdentifier, (decoded) =>
          PersistedAssignmentLeaseIndexKeySchema.parse(decoded),
        ),
      }),
    );

    const { result: parsed } = parseResults(
      result.Items ?? [],
      PersistedAssignmentSchema,
    );

    return {
      result: parsed.filter(isActiveAssignment),
      nextPageIdentifier: base64EncodeCompositeKey(result.LastEvaluatedKey),
    };
  }
}
