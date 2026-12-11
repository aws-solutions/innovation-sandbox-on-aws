// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { ResourceLockConflictError } from "@amzn/innovation-sandbox-commons/data/errors.js";
import { DynamoLeaseStore } from "@amzn/innovation-sandbox-commons/data/lease/dynamo-lease-store.js";
import {
  LeaseSchemaVersion,
  PersistedExpiredLeaseSchema,
  PersistedMonitoredLease,
  PersistedMonitoredLeaseSchema,
} from "@amzn/innovation-sandbox-commons/data/lease/lease.js";
import { PersistedSandboxAccountSchema } from "@amzn/innovation-sandbox-commons/data/sandbox-account/sandbox-account.js";
import { LeaseFrozenEvent } from "@amzn/innovation-sandbox-commons/events/lease-frozen-event.js";
import {
  AccountNotInActiveError,
  CouldNotFindAccountError,
  InnovationSandbox,
} from "@amzn/innovation-sandbox-commons/innovation-sandbox.js";
import { generateSchemaData } from "@amzn/innovation-sandbox-commons/test/generate-schema-data.js";
import { mockGlobalConfig } from "@amzn/innovation-sandbox-commons/test/lambdas/fixtures.js";
import {
  mockedAccountStore,
  mockedBlueprintDeploymentService,
  mockedBlueprintStore,
  mockedIdcService,
  mockedIsbEventBridge,
  mockedLeaseStore,
  mockedOrganizationsTaggingService,
  mockedOrgsService,
  mockedSandboxSpacesUsageStore,
} from "@amzn/innovation-sandbox-commons/test/mocking/common-mocks.js";
import { createMockOf } from "@amzn/innovation-sandbox-commons/test/mocking/mock-utils.js";
import {
  type IdcIdentity,
  IdcIdentitySchema,
} from "@amzn/innovation-sandbox-shared/utils/auth-utils.js";
import { Logger } from "@aws-lambda-powertools/logger";
import { Tracer } from "@aws-lambda-powertools/tracer";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  UpdateCommand,
  type UpdateCommandInput,
} from "@aws-sdk/lib-dynamodb";
import { marshall } from "@aws-sdk/util-dynamodb";
import { mockClient } from "aws-sdk-client-mock";
import { DateTime } from "luxon";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

function createMockContext() {
  return {
    leaseStore: mockedLeaseStore(),
    sandboxAccountStore: mockedAccountStore(),
    idcService: mockedIdcService(),
    orgsService: mockedOrgsService(),
    organizationsTaggingService: mockedOrganizationsTaggingService(),
    eventBridgeClient: mockedIsbEventBridge(),
    logger: createMockOf(Logger),
    tracer: new Tracer(),
  };
}

const currentDateTime = DateTime.fromISO("2024-12-20T08:45:00.000Z", {
  zone: "utc",
}) as DateTime<true>;

describe("InnovationSandbox.freezeLease()", async () => {
  let mockContext: ReturnType<typeof createMockContext>;
  let mockLease: PersistedMonitoredLease;
  let mockUser: IdcIdentity;

  const mockLeaseAccount = generateSchemaData(PersistedSandboxAccountSchema, {
    status: "Active",
  });

  beforeEach(() => {
    mockContext = createMockContext();
    mockUser = generateSchemaData(IdcIdentitySchema);
    mockLease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Active",
      awsAccountId: mockLeaseAccount.awsAccountId,
      userEmail: mockUser.email,
      resourceLock: undefined,
    });

    mockContext.sandboxAccountStore.get.mockImplementation(
      async (accountId) => {
        return {
          result:
            accountId === mockLeaseAccount.awsAccountId
              ? mockLeaseAccount
              : undefined,
        };
      },
    );

    mockContext.idcService.getUserFromEmail.mockImplementation(
      async (email) => {
        if (email === mockUser.email) {
          return mockUser;
        } else {
          throw new Error("Invalid ISB User.");
        }
      },
    );

    vi.useFakeTimers();
    vi.setSystemTime(currentDateTime.toJSDate());
  });

  afterEach(() => {
    vi.resetAllMocks();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  test("leaves the lease untouched when the assignment lock cannot be acquired", async () => {
    // Regression: the lock used to be acquired AFTER the status/OU transaction,
    // so a conflict reported failure to the caller while the lease had already
    // flipped to Frozen.
    mockContext.leaseStore.applyLifecycleTransition.mockRejectedValue(
      new ResourceLockConflictError("Lock held by another operation"),
    );

    await expect(
      InnovationSandbox.freezeLease(
        {
          lease: mockLease,
          reason: { type: "ManuallyFrozen", comment: "test" },
        },
        mockContext,
      ),
    ).rejects.toThrow(ResourceLockConflictError);

    expect(mockContext.leaseStore.update).not.toHaveBeenCalled();
    expect(mockContext.leaseStore.transactionalUpdate).not.toHaveBeenCalled();
    expect(mockContext.orgsService.moveAccount).not.toHaveBeenCalled();
    expect(
      mockContext.organizationsTaggingService.updateStatusTag,
    ).not.toHaveBeenCalled();
    expect(mockContext.eventBridgeClient.sendIsbEvent).not.toHaveBeenCalled();
  });

  test("takes the FREEZE lock and sets the status in one guarded transition", async () => {
    await InnovationSandbox.freezeLease(
      {
        lease: mockLease,
        reason: { type: "ManuallyFrozen", comment: "test" },
      },
      mockContext,
    );

    expect(
      mockContext.leaseStore.applyLifecycleTransition,
    ).toHaveBeenCalledWith({
      lease: mockLease,
      lockOwnerId: expect.stringMatching(/^freeze-/),
      timeoutSeconds: 900,
      transition: { type: "FREEZE" },
    });
    expect(mockContext.leaseStore.update).not.toHaveBeenCalled();
    expect(mockContext.leaseStore.acquireLock).not.toHaveBeenCalled();
    // The lease write runs before the OU move.
    expect(
      mockContext.leaseStore.applyLifecycleTransition.mock
        .invocationCallOrder[0],
    ).toBeLessThan(
      mockContext.orgsService.moveAccount.mock.invocationCallOrder[0]!,
    );
  });

  test("reverts the transition when the OU move fails", async () => {
    mockContext.orgsService.moveAccount.mockRejectedValue(
      new Error("OU move failed"),
    );
    await expect(
      InnovationSandbox.freezeLease(
        {
          lease: mockLease,
          reason: { type: "ManuallyFrozen", comment: "test" },
        },
        mockContext,
      ),
    ).rejects.toThrow("OU move failed");
    const [applied] =
      mockContext.leaseStore.applyLifecycleTransition.mock.calls[0]!;
    expect(
      mockContext.leaseStore.revertLifecycleTransition,
    ).toHaveBeenCalledWith(applied);
    expect(mockContext.eventBridgeClient.sendIsbEvent).not.toHaveBeenCalled();
    expect(
      mockContext.leaseStore.recordLifecycleDispatch,
    ).not.toHaveBeenCalled();
  });

  test("Happy Path - Lease Frozen", async () => {
    await InnovationSandbox.freezeLease(
      {
        lease: mockLease,
        reason: {
          type: "ManuallyFrozen",
          comment: "test suite freeze action",
        },
      },
      mockContext,
    );

    expect(
      mockContext.leaseStore.applyLifecycleTransition,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        lease: mockLease,
        transition: { type: "FREEZE" },
      }),
    );

    // AssignmentRequested event emitted with FREEZE intent
    expect(mockContext.eventBridgeClient.sendIsbEvent).toHaveBeenCalledWith(
      mockContext.tracer,
      expect.objectContaining({
        DetailType: "AssignmentRequested",
        Detail: expect.objectContaining({
          intent: "FREEZE",
          leaseId: mockLease.uuid,
          leaseOwnerEmail: mockLease.userEmail,
        }),
      }),
    );

    expect(mockContext.orgsService.moveAccount).toHaveBeenCalledWith(
      mockLeaseAccount,
      "Active",
      "Frozen",
    );

    expect(
      mockContext.leaseStore.applyLifecycleTransition,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ transition: { type: "FREEZE" } }),
    );
    // Recorded last, after the LeaseFrozen event, and only while still Frozen.
    expect(mockContext.leaseStore.recordLifecycleDispatch).toHaveBeenCalledWith(
      {
        leaseId: mockLease.uuid,
        userEmail: mockLease.userEmail,
        intent: "FREEZE",
        expectedStatus: "Frozen",
      },
    );
    expect(
      vi.mocked(mockContext.leaseStore.recordLifecycleDispatch).mock
        .invocationCallOrder[0],
    ).toBeGreaterThan(
      vi
        .mocked(mockContext.eventBridgeClient.sendIsbEvent)
        .mock.invocationCallOrder.at(-1)!,
    );

    expect(mockContext.eventBridgeClient.sendIsbEvent).toHaveBeenCalledWith(
      mockContext.tracer,
      new LeaseFrozenEvent({
        leaseId: {
          userEmail: mockLease.userEmail,
          uuid: mockLease.uuid,
        },
        accountId: mockLeaseAccount.awsAccountId,
        reason: {
          type: "ManuallyFrozen",
          comment: "test suite freeze action",
        },
      }),
    );
  });

  test.each([
    {
      name: "BudgetExceeded",
      reason: {
        type: "BudgetExceeded",
        triggeredBudgetThreshold: 90,
        triggeredBy: "REPORTED",
        budget: 200,
        totalSpend: 100,
      },
    },
    {
      name: "SpendRateExceeded",
      reason: {
        type: "SpendRateExceeded",
        rateBasis: "HOURLY",
        thresholdRate: 3.2,
        measuredRate: 3.5,
        budget: 200,
        totalSpend: 60,
      },
    },
  ] as const)(
    "freezes on a $name reason through the same path and emits LeaseFrozen with the reason unchanged",
    async ({ reason }) => {
      await InnovationSandbox.freezeLease(
        { lease: mockLease, reason },
        mockContext,
      );

      expect(mockContext.orgsService.moveAccount).toHaveBeenCalledWith(
        mockLeaseAccount,
        "Active",
        "Frozen",
      );
      expect(
        mockContext.leaseStore.applyLifecycleTransition,
      ).toHaveBeenCalledWith(
        expect.objectContaining({ transition: { type: "FREEZE" } }),
      );
      const frozen = mockContext.eventBridgeClient.sendIsbEvent.mock.calls
        .map(([, event]) => event)
        .filter((event) => event instanceof LeaseFrozenEvent);
      expect(frozen).toHaveLength(1);
      expect((frozen[0] as LeaseFrozenEvent).Detail.reason).toEqual(reason);
      expect(frozen[0]).toEqual(
        new LeaseFrozenEvent({
          leaseId: { userEmail: mockLease.userEmail, uuid: mockLease.uuid },
          accountId: mockLeaseAccount.awsAccountId,
          reason,
        }),
      );
    },
  );

  test("keeps the lock and propagates when the AssignmentRequested publish fails after the freeze commits", async () => {
    // FREEZE is critical, so releaseLockOnEventFailure is false — the lock is
    // deliberately retained so a timeout-based recovery can detect the orphan.
    // This test proves we don't accidentally release it.
    const acquiredLock = {
      ownerId: "freeze-publish-fail",
      acquiredAt: "2024-12-20T08:45:00.000Z",
      expiresAt: "2024-12-20T09:00:00.000Z",
      meta: { intent: "FREEZE" as const },
    };
    mockContext.leaseStore.applyLifecycleTransition.mockResolvedValue({
      lock: acquiredLock,
      lease: { ...mockLease, status: "Frozen", resourceLock: acquiredLock },
    });
    // The first sendIsbEvent call is the AssignmentRequested publish (inside
    // publishAssignmentProcessingRequest); make it fail.
    mockContext.eventBridgeClient.sendIsbEvent.mockRejectedValue(
      new Error("EventBridge PutEvents throttled"),
    );

    await expect(
      InnovationSandbox.freezeLease(
        {
          lease: mockLease,
          reason: { type: "ManuallyFrozen", comment: "test" },
        },
        mockContext,
      ),
    ).rejects.toThrow("EventBridge PutEvents throttled");

    // Critical intent: lock must NOT be released — it stays so the
    // timeout-based recovery (or manual operator intervention) can detect
    // the orphan and retry.
    expect(mockContext.leaseStore.releaseLock).not.toHaveBeenCalled();

    // The transition DID commit (status write + OU move happened before publish)
    expect(mockContext.orgsService.moveAccount).toHaveBeenCalledWith(
      mockLeaseAccount,
      "Active",
      "Frozen",
    );
    expect(
      mockContext.leaseStore.revertLifecycleTransition,
    ).not.toHaveBeenCalled();
  });

  test("Fails when attempting to freeze a lease that is not active", async () => {
    const alreadyExpiredLease = generateSchemaData(
      PersistedExpiredLeaseSchema,
      {},
    );

    await expect(
      InnovationSandbox.freezeLease(
        {
          lease: alreadyExpiredLease,
          reason: {
            type: "ManuallyFrozen",
            comment: "test suite freeze action",
          },
        },
        mockContext,
      ),
    ).rejects.toThrow(AccountNotInActiveError);
  });

  test("Fails when account information cannot be recovered", async () => {
    mockContext.sandboxAccountStore.get.mockResolvedValueOnce({
      result: undefined,
    });

    await expect(
      InnovationSandbox.freezeLease(
        {
          lease: mockLease,
          reason: {
            type: "ManuallyFrozen",
            comment: "test suite freeze action",
          },
        },
        mockContext,
      ),
    ).rejects.toThrow(CouldNotFindAccountError);
  });

  test("writes the Status tag as Frozen after the OU move", async () => {
    await InnovationSandbox.freezeLease(
      {
        lease: mockLease,
        reason: { type: "ManuallyFrozen", comment: "test" },
      },
      mockContext,
    );

    expect(
      mockContext.organizationsTaggingService.updateStatusTag,
    ).toHaveBeenCalledWith(mockLeaseAccount.awsAccountId, "Frozen");
  });

  test("status-tag failure does not block the lifecycle", async () => {
    mockContext.organizationsTaggingService.updateStatusTag.mockRejectedValue(
      new Error("AccessDenied"),
    );

    await InnovationSandbox.freezeLease(
      {
        lease: mockLease,
        reason: { type: "ManuallyFrozen", comment: "test" },
      },
      mockContext,
    );

    // Lifecycle continues — event still emitted.
    expect(mockContext.eventBridgeClient.sendIsbEvent).toHaveBeenCalled();
  });
});

describe("InnovationSandbox.freezeLease() preempted by a termination", () => {
  const mockDynamoClient = mockClient(DynamoDBDocumentClient);

  /**
   * One stored lease row behind a real DynamoLeaseStore. Updates apply their
   * SET/REMOVE expression; the only condition evaluated is the dispatch
   * marker's status fence, which is what this interleaving exercises.
   */
  function stubLeaseRow(initial: PersistedMonitoredLease) {
    const row = structuredClone(initial) as Record<string, any>;
    mockDynamoClient
      .on(UpdateCommand)
      .callsFake(async (input: UpdateCommandInput) => {
        const names = input.ExpressionAttributeNames ?? {};
        const values = input.ExpressionAttributeValues ?? {};
        const expectedStatus = values[":expectedStatus"];
        if (expectedStatus !== undefined && row.status !== expectedStatus) {
          throw new ConditionalCheckFailedException({
            $metadata: {},
            message: "The conditional request failed",
            Item: marshall(row, { removeUndefinedValues: true }),
          });
        }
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
        return { Attributes: structuredClone(row) };
      });
    return row;
  }

  beforeEach(() => {
    mockDynamoClient.reset();
    vi.useFakeTimers();
    vi.setSystemTime(currentDateTime.toJSDate());
  });

  afterEach(() => {
    vi.resetAllMocks();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  test("a freeze finishing after a termination cannot overwrite its terminal status or marker", async () => {
    const account = generateSchemaData(PersistedSandboxAccountSchema, {
      status: "Active",
    });
    const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Active",
      awsAccountId: account.awsAccountId,
      blueprintId: null,
      resourceLock: undefined,
      lifecycleDispatch: undefined,
      meta: {
        schemaVersion: LeaseSchemaVersion,
        createdTime: "2024-12-20T08:00:00.000Z",
        lastEditTime: "2024-12-20T08:00:00.000Z",
      },
    });
    const row = stubLeaseRow(lease);
    const context = {
      leaseStore: new DynamoLeaseStore({
        client: mockDynamoClient as unknown as DynamoDBDocumentClient,
        leaseTableName: "test-lease-table",
      }),
      sandboxAccountStore: mockedAccountStore(),
      idcService: mockedIdcService(),
      orgsService: mockedOrgsService(),
      organizationsTaggingService: mockedOrganizationsTaggingService(),
      eventBridgeClient: mockedIsbEventBridge(),
      blueprintStore: mockedBlueprintStore(),
      blueprintDeploymentService: mockedBlueprintDeploymentService(),
      sandboxSpacesUsageStore: mockedSandboxSpacesUsageStore(),
      globalConfig: mockGlobalConfig(),
      logger: createMockOf(Logger),
      tracer: new Tracer(),
    };
    context.sandboxAccountStore.get.mockResolvedValue({ result: account });
    // The termination runs to completion while the freeze is publishing its
    // final event, after the freeze transition committed.
    context.eventBridgeClient.sendIsbEvent.mockImplementation(
      async (_tracer, event) => {
        if (event instanceof LeaseFrozenEvent) {
          await InnovationSandbox.terminateLease(
            {
              lease: PersistedMonitoredLeaseSchema.parse(structuredClone(row)),
              expiredStatus: "ManuallyTerminated",
            },
            context,
          );
        }
      },
    );

    await InnovationSandbox.freezeLease(
      { lease, reason: { type: "ManuallyFrozen", comment: "test" } },
      context,
    );

    expect(row.status).toBe("ManuallyTerminated");
    expect(row.lifecycleDispatch).toEqual({
      intent: "TERMINATE",
      dispatchedAt: currentDateTime.toISO(),
    });
    expect(row.resourceLock.meta).toEqual({ intent: "TERMINATE" });
    // The freeze's own marker write was attempted and fenced off.
    const markerWrites = mockDynamoClient
      .commandCalls(UpdateCommand)
      .map(({ args }) => args[0].input.ExpressionAttributeValues ?? {})
      .filter((values) => ":lifecycleDispatch" in values)
      .map((values) => values[":lifecycleDispatch"].intent);
    expect(markerWrites).toEqual(["TERMINATE", "FREEZE"]);
  });
});
