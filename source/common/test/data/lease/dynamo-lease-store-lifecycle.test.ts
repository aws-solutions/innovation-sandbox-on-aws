// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  UpdateCommand,
  type UpdateCommandInput,
} from "@aws-sdk/lib-dynamodb";
import { marshall } from "@aws-sdk/util-dynamodb";
import { mockClient } from "aws-sdk-client-mock";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import {
  ConcurrentDataModificationException,
  ResourceLockConflictError,
  UnknownItem,
} from "@amzn/innovation-sandbox-commons/data/errors.js";
import { DynamoLeaseStore } from "@amzn/innovation-sandbox-commons/data/lease/dynamo-lease-store.js";
import {
  LeaseSchemaVersion,
  PersistedMonitoredLeaseSchema,
  type PersistedMonitoredLease,
} from "@amzn/innovation-sandbox-commons/data/lease/lease.js";
import { generateSchemaData } from "@amzn/innovation-sandbox-commons/test/generate-schema-data.js";

const mockDynamoClient = mockClient(DynamoDBDocumentClient);

const NOW = "2024-06-01T12:00:00.000Z";
const LATER = "2024-06-01T12:00:30.000Z";
const PROFILE =
  "arn:aws:sso:::permissionSet/ssoins-1234567890abcdef/ps-aaaaaaaaaaaaaaaa";
const OWNER_PRINCIPAL = "11111111-1111-4111-8111-111111111111";
const MONITORING_FIELDS = [
  "totalCostAccrued",
  "lastCheckedDate",
  "lastEvaluatedSpend",
  "lastPredictedSpend",
];

function conditionFailed(item?: Record<string, unknown>) {
  return new ConditionalCheckFailedException({
    $metadata: {},
    message: "The conditional request failed",
    ...(item ? { Item: marshall(item, { removeUndefinedValues: true }) } : {}),
  });
}

/**
 * Applies the SET/REMOVE expression of a transition or revert to a plain row
 * the way DynamoDB would, so a test can interleave other writes with it.
 */
function applyUpdate(row: Record<string, any>, input: UpdateCommandInput) {
  const names = input.ExpressionAttributeNames ?? {};
  const values = input.ExpressionAttributeValues ?? {};
  const resolve = (path: string) =>
    path.split(".").map((segment) => names[segment] ?? segment);
  const [setPart, removePart] = input
    .UpdateExpression!.replace(/^SET /, "")
    .split(" REMOVE ");
  for (const clause of setPart!.split(", ")) {
    const [path, placeholder] = clause.split(" = ") as [string, string];
    const segments = resolve(path);
    const leaf = segments.pop()!;
    const target = segments.reduce((obj, segment) => obj[segment], row);
    target[leaf] = values[placeholder];
  }
  for (const path of removePart?.split(", ") ?? []) {
    delete row[resolve(path)[0]!];
  }
}

describe("DynamoLeaseStore lifecycle transitions", () => {
  let store: DynamoLeaseStore;
  let lease: PersistedMonitoredLease;

  beforeEach(() => {
    mockDynamoClient.reset();
    store = new DynamoLeaseStore({
      leaseTableName: "test-lease-table",
      client: mockDynamoClient as any,
    });
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
    lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Active",
      desiredAssignments: [
        {
          principalId: OWNER_PRINCIPAL,
          principalType: "USER",
          permissionSetArn: PROFILE,
        },
      ],
      defaultPermissionSetArn: PROFILE,
      allowedPermissionSetArns: [PROFILE],
      allowOwnerToShareLease: true,
      resourceLock: undefined,
      lifecycleDispatch: { intent: "FREEZE", dispatchedAt: NOW },
      totalCostAccrued: 10,
      lastEvaluatedSpend: 10,
      meta: { schemaVersion: 5, lastEditTime: "2024-06-01T11:00:00.000Z" },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const freeze = () =>
    store.applyLifecycleTransition({
      lease,
      lockOwnerId: "freeze-1",
      timeoutSeconds: 900,
      transition: { type: "FREEZE" },
    });

  test("FREEZE takes its lock and writes only transition-owned fields in one guarded update", async () => {
    mockDynamoClient
      .on(UpdateCommand)
      .callsFake(async (input: UpdateCommandInput) => {
        const row = structuredClone(lease) as Record<string, any>;
        applyUpdate(row, input);
        return { Attributes: row };
      });

    const { lock, lease: stored } = await freeze();

    const calls = mockDynamoClient.commandCalls(UpdateCommand);
    expect(calls).toHaveLength(1);
    const input = calls[0]!.args[0].input;
    expect(lock).toEqual({
      ownerId: "freeze-1",
      acquiredAt: NOW,
      expiresAt: "2024-06-01T12:15:00.000Z",
      meta: { intent: "FREEZE" },
    });
    expect(stored).toMatchObject({ status: "Frozen", resourceLock: lock });
    expect(stored).not.toHaveProperty("lifecycleDispatch");
    expect(stored.meta?.lastEditTime).toBe(
      input.ExpressionAttributeValues![":lt_lastEditTime"],
    );
    expect(input.UpdateExpression).toBe(
      "SET #lt_status = :lt_status, #lt_resourceLock = :lt_resourceLock, meta.lastEditTime = :lt_lastEditTime REMOVE #lt_lifecycleDispatch",
    );
    // Existing lock precedence: FREEZE preempts all but TERMINATE/FREEZE.
    expect(input.ConditionExpression).toContain(
      "NOT resourceLock.meta.intent IN (:terminate, :freeze)",
    );
    // Guards the source status, assignment/profile/sharing state and the
    // lifecycle decision fields.
    for (const field of [
      "status",
      "desiredAssignments",
      "defaultPermissionSetArn",
      "allowedPermissionSetArns",
      "allowOwnerToShareLease",
      "awsAccountId",
      "startDate",
      "expirationDate",
      "budgetThresholds",
      "durationThresholds",
      "rateLimits",
      "predictiveBudgetEnabled",
    ]) {
      expect(input.ExpressionAttributeNames).toHaveProperty(
        `#expected_${field}`,
        field,
      );
    }
    // Monitoring fields and meta are neither checked nor written.
    const mentioned = [
      ...Object.values(input.ExpressionAttributeNames!),
      input.ConditionExpression,
    ].join(" ");
    for (const field of MONITORING_FIELDS) {
      expect(mentioned).not.toContain(field);
    }
    expect(input.ConditionExpression).not.toContain("lastEditTime");
    expect(input.ExpressionAttributeNames).not.toHaveProperty("#expected_meta");
  });

  test("rejects an illegal source status without writing", async () => {
    lease = { ...lease, status: "Frozen" };
    await expect(freeze()).rejects.toThrow(ConcurrentDataModificationException);
    expect(mockDynamoClient.commandCalls(UpdateCommand)).toHaveLength(0);
  });

  test("PUBLISH writes its lock, the desired set, Active and the dates in one update", async () => {
    lease = { ...lease, status: "Provisioning", expirationDate: NOW };
    mockDynamoClient.on(UpdateCommand).resolves({ Attributes: lease });
    const desiredAssignments = [
      {
        principalId: OWNER_PRINCIPAL,
        principalType: "USER" as const,
        permissionSetArn: PROFILE,
        displayName: "Owner",
        email: "owner@example.com",
      },
    ];

    await store.applyLifecycleTransition({
      lease,
      lockOwnerId: "publish-1",
      timeoutSeconds: 300,
      transition: {
        type: "PUBLISH",
        startDate: NOW,
        expirationDate: undefined,
        desiredAssignments,
      },
    });

    const calls = mockDynamoClient.commandCalls(UpdateCommand);
    expect(calls).toHaveLength(1);
    const input = calls[0]!.args[0].input;
    expect(input.ExpressionAttributeValues).toMatchObject({
      ":lt_status": "Active",
      ":lt_startDate": NOW,
      ":lt_desiredAssignments": desiredAssignments,
      ":lt_resourceLock": { ownerId: "publish-1", meta: { intent: "PUBLISH" } },
    });
    expect(input.UpdateExpression).toContain("REMOVE #lt_expirationDate");
  });

  test("PUBLISH strips an undefined optional member from desired assignments", async () => {
    lease = { ...lease, status: "Provisioning" };
    mockDynamoClient.on(UpdateCommand).resolves({ Attributes: lease });

    await store.applyLifecycleTransition({
      lease,
      lockOwnerId: "publish-1",
      timeoutSeconds: 300,
      transition: {
        type: "PUBLISH",
        startDate: NOW,
        expirationDate: NOW,
        desiredAssignments: [
          {
            principalId: OWNER_PRINCIPAL,
            principalType: "USER",
            permissionSetArn: PROFILE,
            displayName: "Owner",
            email: undefined,
          },
        ],
      },
    });

    const [written] =
      mockDynamoClient.commandCalls(UpdateCommand)[0]!.args[0].input
        .ExpressionAttributeValues![":lt_desiredAssignments"];
    expect(Object.keys(written).sort()).toEqual([
      "displayName",
      "permissionSetArn",
      "principalId",
      "principalType",
    ]);
  });

  test("gives a legacy lease without meta a whole meta map, guarded against concurrent creation", async () => {
    lease = { ...lease, meta: undefined };
    mockDynamoClient
      .on(UpdateCommand)
      .callsFake(async (input: UpdateCommandInput) => {
        const row = structuredClone(lease) as Record<string, any>;
        applyUpdate(row, input);
        return { Attributes: row };
      });

    const { lease: stored } = await freeze();

    const input =
      mockDynamoClient.commandCalls(UpdateCommand)[0]!.args[0].input;
    const createdMeta = {
      schemaVersion: LeaseSchemaVersion,
      createdTime: NOW,
      lastEditTime: NOW,
    };
    expect(input.UpdateExpression).toContain("#lt_meta = :lt_meta");
    expect(input.UpdateExpression).not.toContain("meta.lastEditTime");
    expect(input.ConditionExpression).toMatch(
      / AND attribute_not_exists\(meta\)$/,
    );
    expect(input.ExpressionAttributeValues![":lt_meta"]).toEqual(createdMeta);
    expect(stored.meta).toEqual(createdMeta);
  });

  test("RESET takes a lock that preempts nothing and clears approval fields", async () => {
    lease = { ...lease, status: "Provisioning" };
    mockDynamoClient.on(UpdateCommand).resolves({
      Attributes: { ...lease, status: "PendingApproval" },
    });

    const { lock } = await store.applyLifecycleTransition({
      lease,
      lockOwnerId: "reset-1",
      timeoutSeconds: 120,
      transition: { type: "RESET" },
    });

    const input =
      mockDynamoClient.commandCalls(UpdateCommand)[0]!.args[0].input;
    expect(lock).not.toHaveProperty("meta");
    expect(input.ConditionExpression).not.toContain("resourceLock.meta.intent");
    expect(input.UpdateExpression).toContain(
      "REMOVE #lt_awsAccountId, #lt_approvedBy, #lt_startDate, #lt_expirationDate",
    );
    expect(input.UpdateExpression).not.toContain("totalCostAccrued");
  });

  test.each([
    [
      "the desired assignments changed",
      () => ({ ...lease, desiredAssignments: [] }),
      ConcurrentDataModificationException,
    ],
    [
      "the status changed",
      () => ({ ...lease, status: "Frozen" }),
      ConcurrentDataModificationException,
    ],
    [
      "another operation holds a blocking lock",
      () => ({
        ...lease,
        resourceLock: {
          ownerId: "terminate-other",
          acquiredAt: NOW,
          expiresAt: LATER,
          meta: { intent: "TERMINATE" },
        },
      }),
      ResourceLockConflictError,
    ],
  ])(
    "diagnoses a rejected transition when %s",
    async (_case, stored, error) => {
      mockDynamoClient.on(UpdateCommand).rejects(conditionFailed(stored()));
      await expect(freeze()).rejects.toThrow(error);
    },
  );

  test("reports a lease deleted before the transition", async () => {
    mockDynamoClient.on(UpdateCommand).rejects(conditionFailed());
    await expect(freeze()).rejects.toThrow(UnknownItem);
  });

  test("surfaces non-conditional DynamoDB failures unchanged", async () => {
    const error = new Error("DynamoDB unavailable");
    mockDynamoClient.on(UpdateCommand).rejects(error);

    await expect(freeze()).rejects.toBe(error);
  });

  test("recognizes its own committed transition on a lost-response retry after a monitoring write", async () => {
    const row = structuredClone(lease) as Record<string, any>;
    mockDynamoClient
      .on(UpdateCommand)
      .callsFake(async (input: UpdateCommandInput) => {
        // The first attempt commits, then monitoring writes its scalars
        // before the SDK retry fails the condition against the new row.
        applyUpdate(row, input);
        row.totalCostAccrued = 42;
        row.meta.lastEditTime = LATER;
        throw conditionFailed(row);
      });

    const { lock, lease: stored } = await freeze();

    expect(lock.ownerId).toBe("freeze-1");
    // The returned lease is the stored image, including the monitoring write,
    // which is still in the table, not reverted.
    expect(stored).toMatchObject({
      status: "Frozen",
      resourceLock: lock,
      totalCostAccrued: 42,
    });
    expect(row.totalCostAccrued).toBe(42);
  });

  test("does not mistake another owner's identical target state for its own commit", async () => {
    mockDynamoClient.on(UpdateCommand).rejects(
      conditionFailed({
        ...lease,
        status: "Frozen",
        resourceLock: {
          ownerId: "freeze-other",
          acquiredAt: NOW,
          expiresAt: LATER,
          meta: { intent: "FREEZE" },
        },
        lifecycleDispatch: undefined,
      }),
    );
    await expect(freeze()).rejects.toThrow(ConcurrentDataModificationException);
  });

  describe("revertLifecycleTransition()", () => {
    test("restores only lifecycle fields and its lock, preserving monitoring writes", async () => {
      const row = structuredClone(lease) as Record<string, any>;
      mockDynamoClient
        .on(UpdateCommand)
        .callsFakeOnce(async (input: UpdateCommandInput) => {
          applyUpdate(row, input);
          return { Attributes: row };
        });
      await freeze();
      // Monitoring writes between the transition and its revert.
      row.totalCostAccrued = 42;
      row.lastEvaluatedSpend = 42;
      mockDynamoClient
        .on(UpdateCommand)
        .callsFake(async (input: UpdateCommandInput) => {
          applyUpdate(row, input);
          return {};
        });

      await store.revertLifecycleTransition({
        lease,
        lockOwnerId: "freeze-1",
        transition: { type: "FREEZE" },
      });

      const input =
        mockDynamoClient.commandCalls(UpdateCommand)[1]!.args[0].input;
      expect(input.ConditionExpression).toBe(
        "attribute_exists(userEmail) AND #lt_resourceLock.ownerId = :revert_ownerId AND #lt_status = :revert_targetStatus",
      );
      expect(input.ExpressionAttributeValues).toMatchObject({
        ":revert_ownerId": "freeze-1",
        ":revert_targetStatus": "Frozen",
      });
      expect(row).toMatchObject({
        status: "Active",
        lifecycleDispatch: lease.lifecycleDispatch,
        totalCostAccrued: 42,
        lastEvaluatedSpend: 42,
      });
      expect(row).not.toHaveProperty("resourceLock");
    });

    test("removes transition fields absent from the source lease", async () => {
      const source = { ...lease, lifecycleDispatch: undefined };
      const row = {
        ...structuredClone(source),
        status: "Frozen",
        resourceLock: {
          ownerId: "freeze-1",
          acquiredAt: NOW,
          expiresAt: LATER,
          meta: { intent: "FREEZE" },
        },
      } as Record<string, any>;
      mockDynamoClient
        .on(UpdateCommand)
        .callsFake(async (input: UpdateCommandInput) => {
          applyUpdate(row, input);
          return {};
        });

      await store.revertLifecycleTransition({
        lease: source,
        lockOwnerId: "freeze-1",
        transition: { type: "FREEZE" },
      });

      expect(row.status).toBe("Active");
      expect(row).not.toHaveProperty("lifecycleDispatch");
      expect(row).not.toHaveProperty("resourceLock");
    });

    test("is a no-op once a newer owner or state replaced the transition", async () => {
      mockDynamoClient.on(UpdateCommand).rejects(conditionFailed(lease));
      await expect(
        store.revertLifecycleTransition({
          lease,
          lockOwnerId: "freeze-1",
          transition: { type: "FREEZE" },
        }),
      ).resolves.toBeUndefined();
    });

    test("surfaces non-conditional revert failures unchanged", async () => {
      const error = new Error("DynamoDB unavailable");
      mockDynamoClient.on(UpdateCommand).rejects(error);

      await expect(
        store.revertLifecycleTransition({
          lease,
          lockOwnerId: "freeze-1",
          transition: { type: "FREEZE" },
        }),
      ).rejects.toBe(error);
    });
  });
});
