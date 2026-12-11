// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { ConcurrentDataModificationException } from "@amzn/innovation-sandbox-commons/data/errors.js";
import { PersistedMonitoredLeaseSchema } from "@amzn/innovation-sandbox-commons/data/lease/lease.js";
import {
  PersistedSandboxAccount,
  PersistedSandboxAccountSchema,
} from "@amzn/innovation-sandbox-commons/data/sandbox-account/sandbox-account.js";
import { CleanAccountRequest } from "@amzn/innovation-sandbox-commons/events/clean-account-request.js";
import { InnovationSandbox } from "@amzn/innovation-sandbox-commons/innovation-sandbox.js";
import { generateSchemaData } from "@amzn/innovation-sandbox-commons/test/generate-schema-data.js";
import {
  mockedAccountStore,
  mockedBlueprintDeploymentService,
  mockedBlueprintStore,
  mockedIsbEventBridge,
  mockedLeaseStore,
  mockedOrgsService,
} from "@amzn/innovation-sandbox-commons/test/mocking/common-mocks.js";
import { createMockOf } from "@amzn/innovation-sandbox-commons/test/mocking/mock-utils.js";
import { Logger } from "@aws-lambda-powertools/logger";
import { Tracer } from "@aws-lambda-powertools/tracer";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

function createMockContext() {
  return {
    leaseStore: mockedLeaseStore(),
    sandboxAccountStore: mockedAccountStore(),
    orgsService: mockedOrgsService(),
    isbEventBridgeClient: mockedIsbEventBridge(),
    blueprintStore: mockedBlueprintStore(),
    blueprintDeploymentService: mockedBlueprintDeploymentService(),
    logger: createMockOf(Logger),
    tracer: new Tracer(),
  };
}

describe("InnovationSandbox.resetLease()", () => {
  let mockContext: ReturnType<typeof createMockContext>;
  let mockAccount: PersistedSandboxAccount;

  beforeEach(() => {
    mockContext = createMockContext();
    mockAccount = generateSchemaData(PersistedSandboxAccountSchema, {
      awsAccountId: "123456789012",
      status: "Active",
    });

    mockContext.sandboxAccountStore.get.mockImplementation(
      async (accountId) => {
        return {
          result:
            accountId === mockAccount.awsAccountId ? mockAccount : undefined,
        };
      },
    );
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  test("should move account to CleanUp OU", async () => {
    const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Provisioning",
      awsAccountId: mockAccount.awsAccountId,
      blueprintId: "650e8400-e29b-41d4-a716-446655440001",
      blueprintName: "TestBlueprint",
    });

    await InnovationSandbox.resetLease(
      { lease, blueprintName: "TestBlueprint" },
      mockContext,
    );

    expect(
      mockContext.orgsService.transactionalMoveAccount,
    ).toHaveBeenCalledWith(mockAccount, mockAccount.status, "CleanUp");
  });

  test("should update lease status to PendingApproval", async () => {
    const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Provisioning",
      awsAccountId: mockAccount.awsAccountId,
    });

    await InnovationSandbox.resetLease(
      { lease, blueprintName: "TestBlueprint" },
      mockContext,
    );

    expect(
      mockContext.leaseStore.applyLifecycleTransition,
    ).toHaveBeenCalledWith({
      lease,
      lockOwnerId: expect.stringMatching(/^reset-/),
      timeoutSeconds: 120,
      transition: { type: "RESET" },
    });
    expect(mockContext.leaseStore.update).not.toHaveBeenCalled();
    // Its short lock is released only after the reset events are sent.
    const [{ lockOwnerId }] =
      mockContext.leaseStore.applyLifecycleTransition.mock.calls[0]!;
    expect(mockContext.leaseStore.releaseLock).toHaveBeenCalledWith({
      leaseId: lease.uuid,
      userEmail: lease.userEmail,
      ownerId: lockOwnerId,
    });
    expect(
      mockContext.leaseStore.releaseLock.mock.invocationCallOrder[0],
    ).toBeGreaterThan(
      mockContext.isbEventBridgeClient.sendIsbEvents.mock
        .invocationCallOrder[0]!,
    );
  });

  test("should send LeaseProvisioningFailedEvent and CleanAccountRequest", async () => {
    const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Provisioning",
      awsAccountId: mockAccount.awsAccountId,
    });
    const blueprintName = "TestBlueprint";

    await InnovationSandbox.resetLease({ lease, blueprintName }, mockContext);

    expect(mockContext.isbEventBridgeClient.sendIsbEvents).toHaveBeenCalledWith(
      mockContext.tracer,
      new CleanAccountRequest({
        accountId: mockAccount.awsAccountId,
        reason: "LEASE_RESET",
      }),
      expect.objectContaining({
        DetailType: "LeaseProvisioningFailed",
        Detail: {
          leaseId: {
            userEmail: lease.userEmail,
            uuid: lease.uuid,
          },
          accountId: mockAccount.awsAccountId,
          blueprintName,
        },
      }),
    );
  });

  test("releases the reset lock when event publication fails", async () => {
    const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Provisioning",
      awsAccountId: mockAccount.awsAccountId,
    });
    const eventError = new Error("Event publication failed");
    mockContext.isbEventBridgeClient.sendIsbEvents.mockRejectedValueOnce(
      eventError,
    );

    await expect(
      InnovationSandbox.resetLease(
        { lease, blueprintName: "TestBlueprint" },
        mockContext,
      ),
    ).rejects.toBe(eventError);

    const [{ lockOwnerId }] =
      mockContext.leaseStore.applyLifecycleTransition.mock.calls[0]!;
    expect(mockContext.leaseStore.releaseLock).toHaveBeenCalledWith({
      leaseId: lease.uuid,
      userEmail: lease.userEmail,
      ownerId: lockOwnerId,
    });
    expect(
      mockContext.leaseStore.releaseLock.mock.invocationCallOrder[0],
    ).toBeGreaterThan(
      mockContext.isbEventBridgeClient.sendIsbEvents.mock
        .invocationCallOrder[0]!,
    );
  });

  test("preserves the event error when reset lock release also fails", async () => {
    const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Provisioning",
      awsAccountId: mockAccount.awsAccountId,
    });
    const eventError = new Error("Event publication failed");
    mockContext.isbEventBridgeClient.sendIsbEvents.mockRejectedValueOnce(
      eventError,
    );
    mockContext.leaseStore.releaseLock.mockRejectedValueOnce(
      new Error("DynamoDB unavailable"),
    );

    await expect(
      InnovationSandbox.resetLease(
        { lease, blueprintName: "TestBlueprint" },
        mockContext,
      ),
    ).rejects.toBe(eventError);

    expect(mockContext.logger.warn).toHaveBeenCalledWith(
      "Failed to release the lease reset lock",
      expect.objectContaining({ errorMessage: "DynamoDB unavailable" }),
    );
  });

  test("should log reset with searchable properties", async () => {
    const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Provisioning",
      awsAccountId: mockAccount.awsAccountId,
    });

    await InnovationSandbox.resetLease(
      { lease, blueprintName: "TestBlueprint" },
      mockContext,
    );

    expect(mockContext.logger.info).toHaveBeenCalledWith(
      expect.stringContaining("Reset lease"),
      expect.objectContaining({
        blueprintName: "TestBlueprint",
        logDetailType: "LeaseReset",
        accountId: mockAccount.awsAccountId,
        reasonForReset: "ProvisioningFailed",
      }),
    );
  });

  test("should delete stack instance metadata when lease has blueprintId", async () => {
    const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Provisioning",
      awsAccountId: mockAccount.awsAccountId,
      blueprintId: "650e8400-e29b-41d4-a716-446655440001",
      blueprintName: "TestBlueprint",
    });

    await InnovationSandbox.resetLease(
      { lease, blueprintName: "TestBlueprint" },
      mockContext,
    );

    expect(
      mockContext.blueprintDeploymentService.deleteStackInstancesMetadata,
    ).toHaveBeenCalledWith(
      "650e8400-e29b-41d4-a716-446655440001",
      mockAccount.awsAccountId,
      mockContext.blueprintStore,
    );
  });

  test("should throw error if account not found", async () => {
    const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      awsAccountId: "nonexistent",
    });

    await expect(
      InnovationSandbox.resetLease(
        { lease, blueprintName: "TestBlueprint" },
        mockContext,
      ),
    ).rejects.toThrow("Unable to retrieve SandboxAccount information");
  });

  test("has no OU, metadata or event side effect when the lease changed before the reset", async () => {
    const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Provisioning",
      awsAccountId: mockAccount.awsAccountId,
      blueprintId: "650e8400-e29b-41d4-a716-446655440001",
    });
    mockContext.leaseStore.applyLifecycleTransition.mockRejectedValue(
      new ConcurrentDataModificationException("assignments changed"),
    );

    await expect(
      InnovationSandbox.resetLease(
        { lease, blueprintName: "TestBlueprint" },
        mockContext,
      ),
    ).rejects.toThrow(ConcurrentDataModificationException);

    expect(mockContext.orgsService.moveAccount).not.toHaveBeenCalled();
    expect(
      mockContext.blueprintDeploymentService.deleteStackInstancesMetadata,
    ).not.toHaveBeenCalled();
    expect(
      mockContext.isbEventBridgeClient.sendIsbEvents,
    ).not.toHaveBeenCalled();
  });

  test("reverts the reset and sends nothing when the OU move fails", async () => {
    const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Provisioning",
      awsAccountId: mockAccount.awsAccountId,
    });
    mockContext.orgsService.moveAccount.mockRejectedValue(
      new Error("OU move failed"),
    );

    await expect(
      InnovationSandbox.resetLease(
        { lease, blueprintName: "TestBlueprint" },
        mockContext,
      ),
    ).rejects.toThrow("OU move failed");

    const [applied] =
      mockContext.leaseStore.applyLifecycleTransition.mock.calls[0]!;
    expect(
      mockContext.leaseStore.revertLifecycleTransition,
    ).toHaveBeenCalledWith(applied);
    expect(
      mockContext.isbEventBridgeClient.sendIsbEvents,
    ).not.toHaveBeenCalled();
  });
});
