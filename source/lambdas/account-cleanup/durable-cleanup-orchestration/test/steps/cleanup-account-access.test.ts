// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { Logger } from "@aws-lambda-powertools/logger";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupAccountAccess } from "@amzn/innovation-sandbox-durable-cleanup-orchestration/steps/cleanup-account-access.js";
import type { CleanupContext } from "@amzn/innovation-sandbox-durable-cleanup-orchestration/steps/types.js";

// Mock external dependencies
vi.mock("../../src/steps/pending-account-grants.js", () => ({
  hasPendingAccountGrants: vi.fn(),
}));

import type { PersistedAssignment } from "@amzn/innovation-sandbox-commons/data/principal/principal.js";
import { IsbServices } from "@amzn/innovation-sandbox-commons/isb-services/index.js";
import { processAssignment } from "@amzn/innovation-sandbox-commons/isb-services/lease-assignment/index.js";
import { IsbClients } from "@amzn/innovation-sandbox-commons/sdk-clients/index.js";

import { hasPendingAccountGrants } from "../../src/steps/pending-account-grants.js";

const mockSsoAdminSend = vi.fn();
const mockGetIdcConfig = vi.fn();
const mockListPermissionSetsProvisionedToAccount = vi.fn();
const mockGetCleanupAssignments = vi.fn();
const mockHasRemainingCleanupAssignments = vi.fn();
const mockDeleteAssignment = vi.fn().mockResolvedValue(true);

vi.mock("@amzn/innovation-sandbox-commons/isb-services/index.js", () => ({
  IsbServices: {
    idcStackConfigStore: () => ({ get: mockGetIdcConfig }),
    idcService: () => ({
      listPermissionSetsProvisionedToAccount:
        mockListPermissionSetsProvisionedToAccount,
    }),
    principalStore: () => ({
      getCleanupAssignments: mockGetCleanupAssignments,
      hasRemainingCleanupAssignments: mockHasRemainingCleanupAssignments,
      deleteAssignment: mockDeleteAssignment,
    }),
  },
}));

vi.mock("@amzn/innovation-sandbox-commons/sdk-clients/index.js", () => ({
  IsbClients: {
    ssoAdmin: () => ({ send: mockSsoAdminSend }),
  },
}));

vi.mock(
  "@amzn/innovation-sandbox-commons/utils/cross-account-roles.js",
  () => ({
    fromTemporaryIsbIdcCredentials: vi.fn().mockReturnValue({}),
  }),
);

// Mock the paginator
vi.mock("@aws-sdk/client-sso-admin", async (importOriginal) => {
  const original = (await importOriginal()) as Record<string, unknown>;
  return {
    ...original,
    paginateListAccountAssignments: vi.fn(),
  };
});

// Mock p-throttle to pass through without delay (module-scoped throttle would
// otherwise serialize calls across tests and add real 1s delays)
vi.mock("p-throttle", () => ({
  default: () => (fn: any) => fn,
}));

// Mock exponential-backoff to execute immediately without delays
vi.mock("exponential-backoff", () => ({
  backOff: async (fn: () => Promise<any>, options?: any) => {
    const maxAttempts = options?.numOfAttempts ?? 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await fn();
      } catch (error: any) {
        const shouldRetry = options?.retry?.(error) ?? true;
        if (!shouldRetry || attempt === maxAttempts) throw error;
      }
    }
  },
}));

import {
  CreateAccountAssignmentCommand,
  DeleteAccountAssignmentCommand,
  DescribeAccountAssignmentDeletionStatusCommand,
  ListAccountAssignmentsCommandInput,
  paginateListAccountAssignments,
  ResourceNotFoundException,
  SSOAdminPaginationConfiguration,
} from "@aws-sdk/client-sso-admin";

const TEST_ACCOUNT_ID = "123456789012";
const TEST_INSTANCE_ARN = "arn:aws:sso:::instance/ssoins-1234567890abcdef0";
const TEST_PERMISSION_SET_ARN =
  "arn:aws:sso:::permissionSet/ssoins-1234567890abcdef0/ps-0123456789abcdef0";
const TEST_CUSTOM_PERMISSION_SET_ARN =
  "arn:aws:sso:::permissionSet/ssoins-1234567890abcdef0/ps-1123456789abcdef0";
const TEST_SECOND_CUSTOM_PERMISSION_SET_ARN =
  "arn:aws:sso:::permissionSet/ssoins-1234567890abcdef0/ps-2123456789abcdef0";
const TEST_ADMIN_PERMISSION_SET_ARN =
  "arn:aws:sso:::permissionSet/ssoins-1234567890abcdef0/ps-a123456789abcdef0";
const TEST_MANAGER_PERMISSION_SET_ARN =
  "arn:aws:sso:::permissionSet/ssoins-1234567890abcdef0/ps-b123456789abcdef0";
const TEST_ADMIN_GROUP_ID = "admin-group-id";
const TEST_MANAGER_GROUP_ID = "manager-group-id";
const TEST_LEASE_ID = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";

function createMockContext(
  overrides?: Partial<CleanupContext>,
  leaseId: string | null = TEST_LEASE_ID,
): CleanupContext {
  const logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };
  return {
    durableContext: { logger } as unknown as CleanupContext["durableContext"],
    env: {
      PRINCIPAL_TABLE_NAME: "test-principal-table",
      IDC_CONFIG_PARAM_ARN:
        "arn:aws:ssm:us-east-1:111111111111:parameter/isb_test_idc_config",
      IDC_ROLE_ARN: "arn:aws:iam::222222222222:role/ISB-IdcRole",
      INTERMEDIATE_ROLE_ARN:
        "arn:aws:iam::111111111111:role/ISB-IntermediateRole",
      USER_AGENT_EXTRA: "ISB-Test/1.0",
    } as unknown as CleanupContext["env"],
    accountId: TEST_ACCOUNT_ID,
    executionArn:
      "arn:aws:states:us-east-1:111111111111:execution:DurableCleanup:exec-abc",
    cleanupReason: "LEASE_TERMINATION",
    executionStartTime: "2024-06-01T12:00:00.000Z",
    accountStore: {
      get: vi.fn().mockResolvedValue({
        result: {
          awsAccountId: TEST_ACCOUNT_ID,
          currentLease: leaseId
            ? { leaseId, ownerEmail: "owner@example.com" }
            : undefined,
        },
      }),
    } as unknown as CleanupContext["accountStore"],
    eventBridge: {} as CleanupContext["eventBridge"],
    organizationsTaggingService:
      {} as CleanupContext["organizationsTaggingService"],
    reportWriter: {
      updateReport: vi.fn().mockResolvedValue(undefined),
    } as unknown as CleanupContext["reportWriter"],
    reportKey: {} as CleanupContext["reportKey"],
    ...overrides,
  };
}

function setupPaginator(pages: { AccountAssignments: any[] }[]) {
  setupPaginators({ [TEST_PERMISSION_SET_ARN]: pages });
}

function setupPaginators(
  pagesByPermissionSet: Record<string, { AccountAssignments?: any[] }[]>,
) {
  vi.mocked(paginateListAccountAssignments).mockImplementation(async function* (
    _config: SSOAdminPaginationConfiguration,
    input: ListAccountAssignmentsCommandInput,
  ) {
    for (const page of pagesByPermissionSet[input.PermissionSetArn!] ?? []) {
      yield page;
    }
  } as any);
}

function mockSuccessfulDeletionLifecycle() {
  mockSsoAdminSend.mockResolvedValue({
    AccountAssignmentDeletionStatus: {
      RequestId: "request-id",
      Status: "SUCCEEDED",
    },
  });
}

describe("cleanupAccountAccess()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSsoAdminSend.mockReset();
    vi.mocked(hasPendingAccountGrants).mockResolvedValue(false);
    mockGetCleanupAssignments.mockResolvedValue([]);
    mockHasRemainingCleanupAssignments.mockResolvedValue(false);

    mockGetIdcConfig.mockResolvedValue({
      ssoInstanceArn: TEST_INSTANCE_ARN,
      userPermissionSetArn: TEST_PERMISSION_SET_ARN,
      adminPermissionSetArn: TEST_ADMIN_PERMISSION_SET_ARN,
      adminGroupId: TEST_ADMIN_GROUP_ID,
      managerPermissionSetArn: TEST_MANAGER_PERMISSION_SET_ARN,
      managerGroupId: TEST_MANAGER_GROUP_ID,
      identityStoreId: "d-1234567890",
    });
    mockListPermissionSetsProvisionedToAccount.mockResolvedValue([
      TEST_PERMISSION_SET_ARN,
    ]);
  });

  it("returns zero counts when no IDC assignments exist and no leaseId on account", async () => {
    const ctx = createMockContext(undefined, null);
    setupPaginator([{ AccountAssignments: [] }]);

    const result = await cleanupAccountAccess(ctx);

    expect(result).toEqual({
      assignmentsFound: 0,
      assignmentsDeleted: 0,
      principalRecordsFound: 0,
      principalRecordsDeleted: 0,
      failed: false,
    });
    expect(mockListPermissionSetsProvisionedToAccount).not.toHaveBeenCalled();
  });

  const pendingGrant = {
    leaseId: TEST_LEASE_ID,
    accountId: TEST_ACCOUNT_ID,
    userId: "lease-user",
    pk: "user#lease-user",
    sk: "key",
    principalType: "USER",
    permissionSetArn: TEST_CUSTOM_PERMISSION_SET_ARN,
    status: "PENDING_GRANT",
    meta: { lastEditTime: "2024-01-01T00:00:00.000Z" },
  };
  it.each(["PENDING_GRANT", "INACTIVE"])(
    "retains %s history on an incomplete IDC principal and revokes identified assignments",
    async (status) => {
      mockGetCleanupAssignments.mockResolvedValue([
        { ...pendingGrant, status },
      ]);
      setupPaginators({
        [TEST_CUSTOM_PERMISSION_SET_ARN]: [
          {
            AccountAssignments: [
              { PrincipalType: "GROUP" },
              { PrincipalId: "lease-user", PrincipalType: "USER" },
            ],
          },
        ],
      });
      mockSuccessfulDeletionLifecycle();
      await expect(cleanupAccountAccess(createMockContext())).rejects.toThrow(
        "1/2 IDC assignment deletions failed",
      );
      const deletes = mockSsoAdminSend.mock.calls
        .map(([command]) => command)
        .filter((command) => command instanceof DeleteAccountAssignmentCommand);
      expect(deletes.map((command) => command.input)).toEqual([
        expect.objectContaining({
          PrincipalId: "lease-user",
          PrincipalType: "USER",
        }),
      ]);
      expect(mockDeleteAssignment).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    "reconciles only the exact uncertain grant at termination (present=%s)",
    async (present) => {
      mockGetCleanupAssignments.mockResolvedValue([pendingGrant]);
      setupPaginators({
        [TEST_CUSTOM_PERMISSION_SET_ARN]: [
          {
            AccountAssignments: [
              { PrincipalId: "lease-user", PrincipalType: "GROUP" },
              { PrincipalId: "outside", PrincipalType: "USER" },
              ...(present
                ? [{ PrincipalId: "lease-user", PrincipalType: "USER" }]
                : []),
            ],
          },
        ],
      });
      mockSuccessfulDeletionLifecycle();
      const result = await cleanupAccountAccess(createMockContext());
      expect(result.assignmentsDeleted).toBe(present ? 1 : 0);
      expect(mockDeleteAssignment).toHaveBeenCalledOnce();
      const deletes = mockSsoAdminSend.mock.calls
        .map(([cmd]) => cmd)
        .filter((cmd) => cmd instanceof DeleteAccountAssignmentCommand);
      if (present)
        expect(deletes[0]!.input).toMatchObject({
          TargetId: TEST_ACCOUNT_ID,
          PrincipalType: "USER",
          PrincipalId: "lease-user",
          PermissionSetArn: TEST_CUSTOM_PERMISSION_SET_ARN,
        });
      expect(hasPendingAccountGrants).toHaveBeenCalledOnce();
    },
  );
  it.each([true, false])(
    "a recorded grant scopes the set even when a pending row is listed first=%s",
    async (pendingFirst) => {
      const history = {
        ...pendingGrant,
        pk: "user#other-user",
        userId: "other-user",
        status: "INACTIVE",
      };
      mockGetCleanupAssignments.mockResolvedValue(
        pendingFirst ? [pendingGrant, history] : [history, pendingGrant],
      );
      setupPaginators({
        [TEST_CUSTOM_PERMISSION_SET_ARN]: [
          {
            AccountAssignments: [
              { PrincipalId: "out-of-band", PrincipalType: "GROUP" },
            ],
          },
        ],
      });
      mockSuccessfulDeletionLifecycle();
      expect(
        (await cleanupAccountAccess(createMockContext())).assignmentsDeleted,
      ).toBe(1);
    },
  );

  it("retains the pending group row when its exact assignment cannot be revoked", async () => {
    const group = {
      ...pendingGrant,
      pk: "group#audit-group",
      principalType: "GROUP",
      groupId: "audit-group",
    };
    mockGetCleanupAssignments.mockResolvedValue([group]);
    setupPaginators({
      [TEST_CUSTOM_PERMISSION_SET_ARN]: [
        {
          AccountAssignments: [
            { PrincipalId: "audit-group", PrincipalType: "GROUP" },
            { PrincipalId: "audit-group", PrincipalType: "USER" },
          ],
        },
      ],
    });
    mockSsoAdminSend.mockRejectedValueOnce(new Error("AccessDenied"));
    await expect(cleanupAccountAccess(createMockContext())).rejects.toThrow(
      "1/1 IDC assignment deletions failed",
    );
    expect(mockDeleteAssignment).not.toHaveBeenCalled();
  });

  it("removes an accepted first grant when termination overtakes a failed ACTIVE write", async () => {
    const ctx = createMockContext();
    const userId = "b1d2e3f4-1234-4123-8123-aabbccddeeff";
    const permissionSetId = "ps-0123456789abcdef";
    const instanceArn = "arn:aws:sso:::instance/ssoins-1234567890abcdef";
    const arn = `arn:aws:sso:::permissionSet/ssoins-1234567890abcdef/${permissionSetId}`;
    const config = await mockGetIdcConfig();
    mockGetIdcConfig.mockResolvedValue({
      ...config,
      ssoInstanceArn: instanceArn,
    });
    const rows: PersistedAssignment[] = [];
    const principalStore = IsbServices.principalStore(ctx.env);
    principalStore.getMatchingAssignmentRows = async () => rows;
    principalStore.getPermissionSetCacheItem = vi.fn().mockResolvedValue({
      permissionSetArn: arn,
      permissionSetId,
      sk: `ps#${permissionSetId}`,
    });
    principalStore.saveAssignmentState = async (row) => {
      if (row.status === "ACTIVE") throw new Error("activation write failed");
      const reserved = {
        ...row,
        meta: { schemaVersion: 3, lastEditTime: "2024-01-01T00:00:00.000Z" },
      };
      rows.push(reserved);
      return reserved;
    };
    mockGetCleanupAssignments.mockImplementation(async () => [...rows]);
    mockDeleteAssignment.mockImplementationOnce(async () => {
      rows.pop();
      return true;
    });
    const live = new Set(["audit-group"]);
    mockSsoAdminSend.mockImplementation(async (command) => {
      if (command instanceof CreateAccountAssignmentCommand) {
        expect(rows).toMatchObject([{ status: "PENDING_GRANT" }]);
        live.add(command.input.PrincipalId!);
        return { AccountAssignmentCreationStatus: { Status: "SUCCEEDED" } };
      }
      if (command instanceof DeleteAccountAssignmentCommand)
        live.delete(command.input.PrincipalId!);
      return {
        AccountAssignmentDeletionStatus: {
          Status: "SUCCEEDED",
          RequestId: "delete-id",
        },
      };
    });
    await expect(
      processAssignment(
        {
          leaseId: TEST_LEASE_ID,
          accountId: TEST_ACCOUNT_ID,
          action: "GRANT",
          principalType: "USER",
          principalId: userId,
          permissionSetArn: arn,
          requestedBy: "admin@example.com",
          leaseOwnerEmail: "owner@example.com",
          email: "user@example.com",
        },
        {
          principalStore,
          idcStackConfigStore: IsbServices.idcStackConfigStore(ctx.env),
          ssoAdminClient: IsbClients.ssoAdmin(ctx.env),
          logger: new Logger(),
        },
      ),
    ).rejects.toThrow("activation write failed");
    expect(live.has(userId)).toBe(true);
    setupPaginators({
      [arn]: [
        {
          AccountAssignments: [...live].map((id) => ({
            PrincipalId: id,
            PrincipalType: id === userId ? "USER" : "GROUP",
          })),
        },
      ],
    });
    expect(await cleanupAccountAccess(ctx)).toMatchObject({
      failed: false,
      assignmentsDeleted: 1,
      principalRecordsDeleted: 1,
    });
    expect(live).toEqual(new Set(["audit-group"]));
    expect(rows).toEqual([]);
  });

  it("preserves pending evidence while the worker can still submit or IDC can still complete a grant", async () => {
    mockGetCleanupAssignments
      .mockResolvedValueOnce([
        { ...pendingGrant, meta: { lastEditTime: new Date().toISOString() } },
      ])
      .mockResolvedValue([pendingGrant]);
    setupPaginator([]);
    await expect(cleanupAccountAccess(createMockContext())).rejects.toThrow(
      /grant/i,
    );
    vi.mocked(hasPendingAccountGrants).mockResolvedValueOnce(true);
    await expect(cleanupAccountAccess(createMockContext())).rejects.toThrow(
      /grant/i,
    );
    expect(mockDeleteAssignment).not.toHaveBeenCalled();
  });

  it("sweeps a historically used ARN once and leaves governance-only sets untouched", async () => {
    const ctx = createMockContext();
    const history = {
      leaseId: TEST_LEASE_ID,
      userId: "previous-user",
      sk: "key1",
      principalType: "USER",
      permissionSetArn: TEST_CUSTOM_PERMISSION_SET_ARN,
      status: "INACTIVE",
    };
    mockGetCleanupAssignments.mockResolvedValueOnce([
      history,
      {
        ...history,
        groupId: "previous-group",
        sk: "key2",
        principalType: "GROUP",
      },
    ]);
    mockListPermissionSetsProvisionedToAccount.mockResolvedValue([
      TEST_PERMISSION_SET_ARN,
      TEST_CUSTOM_PERMISSION_SET_ARN,
      TEST_SECOND_CUSTOM_PERMISSION_SET_ARN,
    ]);
    setupPaginators({
      [TEST_PERMISSION_SET_ARN]: [
        {
          AccountAssignments: [
            { PrincipalId: "user-id-1", PrincipalType: "USER" },
          ],
        },
      ],
      [TEST_CUSTOM_PERMISSION_SET_ARN]: [
        {
          AccountAssignments: [
            { PrincipalId: "group-id-1", PrincipalType: "GROUP" },
          ],
        },
      ],
      [TEST_SECOND_CUSTOM_PERMISSION_SET_ARN]: [
        {
          AccountAssignments: [
            { PrincipalId: "user-id-2", PrincipalType: "USER" },
          ],
        },
      ],
    });
    mockSuccessfulDeletionLifecycle();

    const result = await cleanupAccountAccess(ctx);

    expect(result.assignmentsFound).toBe(2);
    expect(result.assignmentsDeleted).toBe(2);
    expect(
      mockSsoAdminSend.mock.calls
        .map(([command]) => command)
        .filter((command) => command instanceof DeleteAccountAssignmentCommand)
        .map((command) => command.input.PermissionSetArn),
    ).toEqual([TEST_PERMISSION_SET_ARN, TEST_CUSTOM_PERMISSION_SET_ARN]);
    expect(
      vi
        .mocked(paginateListAccountAssignments)
        .mock.calls.map(([, input]) => input.PermissionSetArn),
    ).toEqual([TEST_PERMISSION_SET_ARN, TEST_CUSTOM_PERMISSION_SET_ARN]);
    expect(mockDeleteAssignment).toHaveBeenCalledTimes(2);
  });

  it("preserves only the configured admin and manager group tuples", async () => {
    const ctx = createMockContext();
    mockGetCleanupAssignments.mockResolvedValueOnce(
      [TEST_ADMIN_PERMISSION_SET_ARN, TEST_MANAGER_PERMISSION_SET_ARN].map(
        (permissionSetArn) => ({
          leaseId: TEST_LEASE_ID,
          userId: "previous-user",
          sk: "key1",
          principalType: "USER",
          permissionSetArn,
          status: "INACTIVE",
        }),
      ),
    );
    mockListPermissionSetsProvisionedToAccount.mockResolvedValue([
      TEST_ADMIN_PERMISSION_SET_ARN,
      TEST_MANAGER_PERMISSION_SET_ARN,
    ]);
    setupPaginators({
      [TEST_ADMIN_PERMISSION_SET_ARN]: [
        {
          AccountAssignments: [
            {
              PrincipalId: TEST_ADMIN_GROUP_ID,
              PrincipalType: "GROUP",
            },
            { PrincipalId: "unexpected-admin-user", PrincipalType: "USER" },
          ],
        },
      ],
      [TEST_MANAGER_PERMISSION_SET_ARN]: [
        {
          AccountAssignments: [
            {
              PrincipalId: TEST_MANAGER_GROUP_ID,
              PrincipalType: "GROUP",
            },
            { PrincipalId: "unexpected-manager-group", PrincipalType: "GROUP" },
          ],
        },
      ],
    });
    mockSuccessfulDeletionLifecycle();

    const result = await cleanupAccountAccess(ctx);

    expect(result.assignmentsFound).toBe(2);
    expect(result.assignmentsDeleted).toBe(2);
    expect(
      mockSsoAdminSend.mock.calls
        .map(([command]) => command)
        .filter((command) => command instanceof DeleteAccountAssignmentCommand)
        .map((command) => ({
          permissionSetArn: command.input.PermissionSetArn,
          principalId: command.input.PrincipalId,
          principalType: command.input.PrincipalType,
        })),
    ).toEqual([
      {
        permissionSetArn: TEST_ADMIN_PERMISSION_SET_ARN,
        principalId: "unexpected-admin-user",
        principalType: "USER",
      },
      {
        permissionSetArn: TEST_MANAGER_PERMISSION_SET_ARN,
        principalId: "unexpected-manager-group",
        principalType: "GROUP",
      },
    ]);
  });

  it("retains history and fails closed when listing a tracked set is denied", async () => {
    vi.mocked(paginateListAccountAssignments).mockImplementation(() => {
      throw new Error("AccessDenied");
    });
    await expect(cleanupAccountAccess(createMockContext())).rejects.toThrow(
      "AccessDenied",
    );
    expect(mockDeleteAssignment).not.toHaveBeenCalled();
    expect(mockSsoAdminSend).not.toHaveBeenCalled();
  });

  it.each(["new assignment", "read error"])(
    "records completed deletions when the final check fails (%s)",
    async (failure) => {
      const ctx = createMockContext();
      const history = {
        leaseId: TEST_LEASE_ID,
        userId: "lease-user",
        sk: "key",
        principalType: "USER",
        permissionSetArn: TEST_PERMISSION_SET_ARN,
        status: "INACTIVE",
      };
      mockGetCleanupAssignments.mockResolvedValueOnce([history]);
      setupPaginator([
        {
          AccountAssignments: [
            { PrincipalId: history.userId, PrincipalType: "USER" },
          ],
        },
      ]);
      mockSuccessfulDeletionLifecycle();
      if (failure === "new assignment") {
        mockHasRemainingCleanupAssignments.mockResolvedValueOnce(true);
      } else {
        mockHasRemainingCleanupAssignments.mockRejectedValueOnce(
          new Error("Failed to read lease index"),
        );
      }

      await expect(cleanupAccountAccess(ctx)).rejects.toThrow(
        failure === "new assignment"
          ? "changed during account cleanup"
          : "Failed to read lease index",
      );
      expect(mockHasRemainingCleanupAssignments).toHaveBeenCalledWith(
        TEST_ACCOUNT_ID,
        TEST_LEASE_ID,
      );
      expect(ctx.reportWriter.updateReport).toHaveBeenCalledExactlyOnceWith(
        ctx.reportKey,
        {
          accessCleanupSummary: {
            assignmentsFound: 1,
            assignmentsDeleted: 1,
            principalRecordsFound: 1,
            principalRecordsDeleted: 1,
            failed: true,
          },
        },
      );
    },
  );

  it("leaves the audit group alone when the first grant left no custom ARN record", async () => {
    mockGetCleanupAssignments.mockResolvedValue([]);
    setupPaginators({
      [TEST_CUSTOM_PERMISSION_SET_ARN]: [
        {
          AccountAssignments: [
            { PrincipalId: "audit-group", PrincipalType: "GROUP" },
          ],
        },
      ],
    });
    expect(
      (await cleanupAccountAccess(createMockContext())).assignmentsDeleted,
    ).toBe(0);
    expect(
      vi
        .mocked(paginateListAccountAssignments)
        .mock.calls.map(([, input]) => input.PermissionSetArn),
    ).toEqual([TEST_PERMISSION_SET_ARN]);
    expect(mockSsoAdminSend).not.toHaveBeenCalled();
  });

  it.each(["ACTIVE", "INACTIVE"] as const)(
    "sweeps a shared ARN when an accepted grant has a retained %s row",
    async (status) => {
      mockGetCleanupAssignments.mockResolvedValueOnce([
        {
          leaseId: TEST_LEASE_ID,
          userId: "lease-user",
          sk: "key",
          principalType: "USER",
          permissionSetArn: TEST_CUSTOM_PERMISSION_SET_ARN,
          status,
        },
      ]);
      setupPaginators({
        [TEST_CUSTOM_PERMISSION_SET_ARN]: [
          {
            AccountAssignments: [
              { PrincipalId: "audit-group", PrincipalType: "GROUP" },
            ],
          },
        ],
        [TEST_SECOND_CUSTOM_PERMISSION_SET_ARN]: [
          {
            AccountAssignments: [
              { PrincipalId: "other-group", PrincipalType: "GROUP" },
            ],
          },
        ],
      });
      mockSuccessfulDeletionLifecycle();
      const result = await cleanupAccountAccess(createMockContext());
      expect(result.assignmentsDeleted).toBe(1);
      const deletes = mockSsoAdminSend.mock.calls
        .map(([command]) => command)
        .filter((command) => command instanceof DeleteAccountAssignmentCommand);
      expect(deletes.map((command) => command.input)).toEqual([
        expect.objectContaining({
          TargetId: TEST_ACCOUNT_ID,
          PermissionSetArn: TEST_CUSTOM_PERMISSION_SET_ARN,
          PrincipalId: "audit-group",
          PrincipalType: "GROUP",
        }),
      ]);
      expect(
        vi
          .mocked(paginateListAccountAssignments)
          .mock.calls.map(([, input]) => input.PermissionSetArn),
      ).toEqual([TEST_PERMISSION_SET_ARN, TEST_CUSTOM_PERMISSION_SET_ARN]);
    },
  );

  it("retains the recorded ARN when a shared group delete fails and purges it after retry", async () => {
    const ctx = createMockContext();
    const history = {
      leaseId: TEST_LEASE_ID,
      userId: "lease-user",
      sk: "key",
      principalType: "USER",
      permissionSetArn: TEST_CUSTOM_PERMISSION_SET_ARN,
      status: "INACTIVE",
    };
    mockGetCleanupAssignments
      .mockResolvedValueOnce([history])
      .mockResolvedValueOnce([history]);
    setupPaginators({
      [TEST_CUSTOM_PERMISSION_SET_ARN]: [
        {
          AccountAssignments: [
            { PrincipalId: "group", PrincipalType: "GROUP" },
          ],
        },
      ],
    });
    mockSsoAdminSend
      .mockResolvedValueOnce({
        AccountAssignmentDeletionStatus: { RequestId: "request-id" },
      })
      .mockResolvedValueOnce({
        AccountAssignmentDeletionStatus: {
          Status: "FAILED",
          FailureReason: "AccessDenied",
        },
      });
    await expect(cleanupAccountAccess(ctx)).rejects.toThrow(
      "IDC assignment deletions failed",
    );
    expect(mockDeleteAssignment).not.toHaveBeenCalled();
    mockSuccessfulDeletionLifecycle();
    expect((await cleanupAccountAccess(ctx)).assignmentsDeleted).toBe(1);

    expect(mockDeleteAssignment).toHaveBeenCalledWith(
      expect.objectContaining({ principalId: "lease-user", sk: history.sk }),
    );
  });

  it("fails closed on incomplete lease history, before issuing any IDC requests", async () => {
    mockGetCleanupAssignments.mockRejectedValueOnce(
      new Error("invalid persisted assignment"),
    );
    await expect(cleanupAccountAccess(createMockContext())).rejects.toThrow(
      "invalid persisted assignment",
    );
    expect(paginateListAccountAssignments).not.toHaveBeenCalled();
    expect(mockDeleteAssignment).not.toHaveBeenCalled();
  });

  it("checks provisioning once per cleanup before purging history for missing sets", async () => {
    const missing = new ResourceNotFoundException({
      $metadata: {},
      message: "set missing",
    });
    vi.mocked(paginateListAccountAssignments).mockImplementation(
      async function* (_config, input) {
        if (input.PermissionSetArn !== TEST_PERMISSION_SET_ARN) throw missing;
        yield { $metadata: {}, AccountAssignments: [] };
        return undefined;
      },
    );
    const history = [
      TEST_CUSTOM_PERMISSION_SET_ARN,
      TEST_SECOND_CUSTOM_PERMISSION_SET_ARN,
    ].map((permissionSetArn) => ({
      leaseId: TEST_LEASE_ID,
      groupId: "group",
      sk: permissionSetArn,
      principalType: "GROUP",
      permissionSetArn,
      status: "INACTIVE",
    }));
    mockGetCleanupAssignments.mockResolvedValue(history);
    mockListPermissionSetsProvisionedToAccount.mockResolvedValueOnce([
      TEST_SECOND_CUSTOM_PERMISSION_SET_ARN,
    ]);

    await expect(cleanupAccountAccess(createMockContext())).rejects.toThrow(
      "set missing",
    );
    expect(mockDeleteAssignment).not.toHaveBeenCalled();
    expect(mockListPermissionSetsProvisionedToAccount).toHaveBeenCalledTimes(1);

    mockListPermissionSetsProvisionedToAccount.mockRejectedValueOnce(
      new Error("AccessDenied"),
    );
    await expect(cleanupAccountAccess(createMockContext())).rejects.toThrow(
      "AccessDenied",
    );
    expect(mockDeleteAssignment).not.toHaveBeenCalled();

    const summary = await cleanupAccountAccess(createMockContext());
    expect(summary.principalRecordsDeleted).toBe(2);
    expect(mockListPermissionSetsProvisionedToAccount).toHaveBeenCalledTimes(3);
    for (const record of history) {
      expect(mockDeleteAssignment).toHaveBeenCalledWith(
        expect.objectContaining({ principalId: record.groupId, sk: record.sk }),
      );
    }
  });

  it("deletes lingering IDC assignments and polls for completion", async () => {
    const ctx = createMockContext();
    setupPaginator([
      {
        AccountAssignments: [
          {
            AccountId: TEST_ACCOUNT_ID,
            PermissionSetArn: TEST_PERMISSION_SET_ARN,
            PrincipalId: "user-id-1",
            PrincipalType: "USER",
          },
          {
            AccountId: TEST_ACCOUNT_ID,
            PermissionSetArn: TEST_PERMISSION_SET_ARN,
            PrincipalId: "user-id-2",
            PrincipalType: "USER",
          },
        ],
      },
    ]);

    let nextRequestId = 1;
    mockSsoAdminSend.mockImplementation((command) => {
      if (command instanceof DeleteAccountAssignmentCommand) {
        return Promise.resolve({
          AccountAssignmentDeletionStatus: {
            RequestId: `req-${nextRequestId++}`,
          },
        });
      }
      if (command instanceof DescribeAccountAssignmentDeletionStatusCommand) {
        return Promise.resolve({
          AccountAssignmentDeletionStatus: { Status: "SUCCEEDED" },
        });
      }
      return Promise.reject(new Error("Unexpected SSO Admin command"));
    });

    const result = await cleanupAccountAccess(ctx);

    expect(result.assignmentsFound).toBe(2);
    // 2 deletes + 2 describe polls
    expect(mockSsoAdminSend).toHaveBeenCalledTimes(4);
    expect(
      mockSsoAdminSend.mock.calls.filter(
        ([command]) => command instanceof DeleteAccountAssignmentCommand,
      ),
    ).toHaveLength(2);
    expect(
      mockSsoAdminSend.mock.calls.filter(
        ([command]) =>
          command instanceof DescribeAccountAssignmentDeletionStatusCommand,
      ),
    ).toHaveLength(2);
    expect(mockSsoAdminSend).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          InstanceArn: TEST_INSTANCE_ARN,
          PermissionSetArn: TEST_PERMISSION_SET_ARN,
          PrincipalId: "user-id-1",
          PrincipalType: "USER",
          TargetId: TEST_ACCOUNT_ID,
          TargetType: "AWS_ACCOUNT",
        }),
      }),
    );
    expect(mockSsoAdminSend).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          PrincipalId: "user-id-2",
          PrincipalType: "USER",
        }),
      }),
    );
  });

  it("throws after attempting all deletions when some fail", async () => {
    const ctx = createMockContext();
    setupPaginator([
      {
        AccountAssignments: [
          {
            AccountId: TEST_ACCOUNT_ID,
            PermissionSetArn: TEST_PERMISSION_SET_ARN,
            PrincipalId: "user-id-1",
            PrincipalType: "USER",
          },
          {
            AccountId: TEST_ACCOUNT_ID,
            PermissionSetArn: TEST_PERMISSION_SET_ARN,
            PrincipalId: "user-id-2",
            PrincipalType: "USER",
          },
        ],
      },
    ]);

    mockSsoAdminSend
      .mockRejectedValueOnce(new Error("ConflictException"))
      // Second assignment: delete succeeds + poll succeeds
      .mockResolvedValueOnce({
        AccountAssignmentDeletionStatus: { RequestId: "req-2" },
      })
      .mockResolvedValueOnce({
        AccountAssignmentDeletionStatus: { Status: "SUCCEEDED" },
      });

    await expect(cleanupAccountAccess(ctx)).rejects.toThrow(
      "1/2 IDC assignment deletions failed",
    );
    // First delete (fail) + second delete + second poll = 3 calls
    expect(mockSsoAdminSend).toHaveBeenCalledTimes(3);
  });

  it("handles multiple pages of assignments", async () => {
    const ctx = createMockContext();
    setupPaginator([
      {
        AccountAssignments: [
          {
            AccountId: TEST_ACCOUNT_ID,
            PermissionSetArn: TEST_PERMISSION_SET_ARN,
            PrincipalId: "user-id-1",
            PrincipalType: "USER",
          },
        ],
      },
      {
        AccountAssignments: [
          {
            AccountId: TEST_ACCOUNT_ID,
            PermissionSetArn: TEST_PERMISSION_SET_ARN,
            PrincipalId: "user-id-2",
            PrincipalType: "USER",
          },
        ],
      },
    ]);

    mockSuccessfulDeletionLifecycle();

    const result = await cleanupAccountAccess(ctx);

    expect(result.assignmentsFound).toBe(2);
  });

  it("handles zero pages from paginator gracefully", async () => {
    const ctx = createMockContext();
    setupPaginator([]);

    const result = await cleanupAccountAccess(ctx);

    expect(result.assignmentsFound).toBe(0);
    expect(mockSsoAdminSend).not.toHaveBeenCalled();
  });

  it("handles pages with undefined AccountAssignments", async () => {
    const ctx = createMockContext();
    setupPaginator([{ AccountAssignments: undefined as any }]);

    const result = await cleanupAccountAccess(ctx);

    expect(result.assignmentsFound).toBe(0);
    expect(mockSsoAdminSend).not.toHaveBeenCalled();
  });

  it("deletes GROUP type assignments from IDC", async () => {
    const ctx = createMockContext();
    setupPaginator([
      {
        AccountAssignments: [
          {
            AccountId: TEST_ACCOUNT_ID,
            PermissionSetArn: TEST_PERMISSION_SET_ARN,
            PrincipalId: "group-id-1",
            PrincipalType: "GROUP",
          },
        ],
      },
    ]);

    mockSsoAdminSend
      .mockResolvedValueOnce({
        AccountAssignmentDeletionStatus: { RequestId: "req-group" },
      })
      .mockResolvedValueOnce({
        AccountAssignmentDeletionStatus: { Status: "SUCCEEDED" },
      });

    const result = await cleanupAccountAccess(ctx);

    expect(result.assignmentsFound).toBe(1);
    expect(mockSsoAdminSend).toHaveBeenCalledWith(
      expect.objectContaining({
        input: expect.objectContaining({
          PrincipalId: "group-id-1",
          PrincipalType: "GROUP",
        }),
      }),
    );
  });

  describe("deletion status polling", () => {
    it("polls until SUCCEEDED after IN_PROGRESS", async () => {
      const ctx = createMockContext();
      setupPaginator([
        {
          AccountAssignments: [
            {
              AccountId: TEST_ACCOUNT_ID,
              PermissionSetArn: TEST_PERMISSION_SET_ARN,
              PrincipalId: "user-id-1",
              PrincipalType: "USER",
            },
          ],
        },
      ]);

      mockSsoAdminSend
        // Delete call
        .mockResolvedValueOnce({
          AccountAssignmentDeletionStatus: { RequestId: "req-1" },
        })
        // First poll: IN_PROGRESS
        .mockResolvedValueOnce({
          AccountAssignmentDeletionStatus: { Status: "IN_PROGRESS" },
        })
        // Second poll: SUCCEEDED
        .mockResolvedValueOnce({
          AccountAssignmentDeletionStatus: { Status: "SUCCEEDED" },
        });

      const result = await cleanupAccountAccess(ctx);

      expect(result.assignmentsFound).toBe(1);
      expect(mockSsoAdminSend).toHaveBeenCalledTimes(3);
    });

    it("throws when polling returns FAILED status", async () => {
      const ctx = createMockContext();
      setupPaginator([
        {
          AccountAssignments: [
            {
              AccountId: TEST_ACCOUNT_ID,
              PermissionSetArn: TEST_PERMISSION_SET_ARN,
              PrincipalId: "user-id-1",
              PrincipalType: "USER",
            },
          ],
        },
      ]);

      mockSsoAdminSend
        .mockResolvedValueOnce({
          AccountAssignmentDeletionStatus: { RequestId: "req-fail" },
        })
        .mockResolvedValueOnce({
          AccountAssignmentDeletionStatus: {
            Status: "FAILED",
            FailureReason: "Permission denied",
          },
        });

      await expect(cleanupAccountAccess(ctx)).rejects.toThrow(
        "1/1 IDC assignment deletions failed",
      );
    });

    it("counts deletion as failed when no RequestId is returned", async () => {
      const ctx = createMockContext();
      setupPaginator([
        {
          AccountAssignments: [
            {
              AccountId: TEST_ACCOUNT_ID,
              PermissionSetArn: TEST_PERMISSION_SET_ARN,
              PrincipalId: "user-id-1",
              PrincipalType: "USER",
            },
          ],
        },
      ]);

      mockSsoAdminSend.mockResolvedValueOnce({});

      await expect(cleanupAccountAccess(ctx)).rejects.toThrow(
        "1/1 IDC assignment deletions failed",
      );
      expect(mockSsoAdminSend).toHaveBeenCalledTimes(1);
      expect(ctx.reportWriter.updateReport).toHaveBeenCalledWith(
        ctx.reportKey,
        expect.objectContaining({
          accessCleanupSummary: expect.objectContaining({
            assignmentsFound: 1,
            assignmentsDeleted: 0,
            failed: true,
          }),
        }),
      );
    });

    it("treats ResourceNotFoundException as idempotent success", async () => {
      const ctx = createMockContext();
      setupPaginator([
        {
          AccountAssignments: [
            {
              AccountId: TEST_ACCOUNT_ID,
              PermissionSetArn: TEST_PERMISSION_SET_ARN,
              PrincipalId: "already-deleted-user",
              PrincipalType: "USER",
            },
          ],
        },
      ]);
      const notFoundError = Object.assign(new Error("Assignment not found"), {
        name: "ResourceNotFoundException",
        $metadata: {},
      });
      Object.setPrototypeOf(
        notFoundError,
        (await import("@aws-sdk/client-sso-admin")).ResourceNotFoundException
          .prototype,
      );
      mockSsoAdminSend.mockRejectedValueOnce(notFoundError);

      const result = await cleanupAccountAccess(ctx);

      expect(result.assignmentsFound).toBe(1);
      expect(result.assignmentsDeleted).toBe(1);
      expect(mockSsoAdminSend).toHaveBeenCalledTimes(1);
    });

    it("does not treat ResourceNotFoundException from status polling as success", async () => {
      const ctx = createMockContext();
      setupPaginator([
        {
          AccountAssignments: [
            {
              AccountId: TEST_ACCOUNT_ID,
              PermissionSetArn: TEST_PERMISSION_SET_ARN,
              PrincipalId: "user-id-1",
              PrincipalType: "USER",
            },
          ],
        },
      ]);
      const notFoundError = Object.assign(
        new Error("Deletion request not found"),
        {
          name: "ResourceNotFoundException",
          $metadata: {},
        },
      );
      Object.setPrototypeOf(
        notFoundError,
        (await import("@aws-sdk/client-sso-admin")).ResourceNotFoundException
          .prototype,
      );
      mockSsoAdminSend
        .mockResolvedValueOnce({
          AccountAssignmentDeletionStatus: { RequestId: "req-not-found" },
        })
        .mockRejectedValueOnce(notFoundError);

      await expect(cleanupAccountAccess(ctx)).rejects.toThrow(
        "1/1 IDC assignment deletions failed",
      );
      expect(mockSsoAdminSend).toHaveBeenCalledTimes(2);
    });
  });

  describe("Principal Table cleanup", () => {
    it("deletes user assignment records when leaseId is on account record", async () => {
      const ctx = createMockContext({
        accountStore: {
          get: vi.fn().mockResolvedValue({
            result: {
              awsAccountId: TEST_ACCOUNT_ID,
              currentLease: {
                leaseId: TEST_LEASE_ID,
                ownerEmail: "owner@example.com",
              },
            },
          }),
        } as unknown as CleanupContext["accountStore"],
      });
      setupPaginator([{ AccountAssignments: [] }]);

      mockGetCleanupAssignments.mockResolvedValueOnce([
        {
          userId: "user-id-1",
          principalType: "USER",
          leaseId: TEST_LEASE_ID,
          sk: `lease#${TEST_LEASE_ID}`,
        },
      ]);

      const result = await cleanupAccountAccess(ctx);

      expect(result.principalRecordsDeleted).toBe(1);
      expect(mockDeleteAssignment).toHaveBeenCalledWith({
        principalId: "user-id-1",
        principalType: "USER",
        sk: `lease#${TEST_LEASE_ID}`,
        expectedState: { meta: undefined },
      });
    });

    it("deletes group assignment records when leaseId is on account record", async () => {
      const ctx = createMockContext({
        accountStore: {
          get: vi.fn().mockResolvedValue({
            result: {
              awsAccountId: TEST_ACCOUNT_ID,
              currentLease: {
                leaseId: TEST_LEASE_ID,
                ownerEmail: "owner@example.com",
              },
            },
          }),
        } as unknown as CleanupContext["accountStore"],
      });
      setupPaginator([{ AccountAssignments: [] }]);

      mockGetCleanupAssignments.mockResolvedValueOnce([
        {
          groupId: "group-id-1",
          principalType: "GROUP",
          leaseId: TEST_LEASE_ID,
          sk: `lease#${TEST_LEASE_ID}`,
        },
      ]);

      const result = await cleanupAccountAccess(ctx);

      expect(result.principalRecordsDeleted).toBe(1);
      expect(mockDeleteAssignment).toHaveBeenCalledWith({
        principalId: "group-id-1",
        principalType: "GROUP",
        sk: `lease#${TEST_LEASE_ID}`,
        expectedState: { meta: undefined },
      });
    });

    it("deletes legacy and tuple-keyed records by their exact keys", async () => {
      const ctx = createMockContext({
        accountStore: {
          get: vi.fn().mockResolvedValue({
            result: {
              awsAccountId: TEST_ACCOUNT_ID,
              currentLease: {
                leaseId: TEST_LEASE_ID,
                ownerEmail: "owner@example.com",
              },
            },
          }),
        } as unknown as CleanupContext["accountStore"],
      });
      setupPaginator([{ AccountAssignments: [] }]);

      mockGetCleanupAssignments.mockResolvedValueOnce([
        {
          userId: "user-id-1",
          principalType: "USER",
          leaseId: TEST_LEASE_ID,
          sk: `lease#${TEST_LEASE_ID}`,
        },
        {
          userId: "user-id-1",
          principalType: "USER",
          leaseId: TEST_LEASE_ID,
          permissionSetArn: TEST_CUSTOM_PERMISSION_SET_ARN,
          permissionSetId: "ps-1123456789abcdef0",
          sk: `lease#${TEST_LEASE_ID}#ps#ps-1123456789abcdef0`,
        },
      ]);
      const result = await cleanupAccountAccess(ctx);

      expect(result.principalRecordsFound).toBe(2);
      expect(result.principalRecordsDeleted).toBe(2);
      expect(mockDeleteAssignment).toHaveBeenCalledTimes(2);
      expect(mockDeleteAssignment).toHaveBeenNthCalledWith(1, {
        principalId: "user-id-1",
        principalType: "USER",
        sk: `lease#${TEST_LEASE_ID}`,
        expectedState: { meta: undefined },
      });
      expect(mockDeleteAssignment).toHaveBeenNthCalledWith(2, {
        principalId: "user-id-1",
        principalType: "USER",
        sk: `lease#${TEST_LEASE_ID}#ps#ps-1123456789abcdef0`,
        expectedState: { meta: undefined },
      });
    });

    it("sweeps only the built-in permission set without a lease pointer", async () => {
      const ctx = createMockContext(undefined, null);
      setupPaginator([{ AccountAssignments: [] }]);

      const result = await cleanupAccountAccess(ctx);

      expect(result.principalRecordsDeleted).toBe(0);
      expect(
        vi
          .mocked(paginateListAccountAssignments)
          .mock.calls.map(([, input]) => input.PermissionSetArn),
      ).toEqual([TEST_PERMISSION_SET_ARN]);
    });

    it("throws when individual record deletion fails", async () => {
      const ctx = createMockContext({
        accountStore: {
          get: vi.fn().mockResolvedValue({
            result: {
              awsAccountId: TEST_ACCOUNT_ID,
              currentLease: {
                leaseId: TEST_LEASE_ID,
                ownerEmail: "owner@example.com",
              },
            },
          }),
        } as unknown as CleanupContext["accountStore"],
      });
      setupPaginator([{ AccountAssignments: [] }]);

      mockGetCleanupAssignments.mockResolvedValueOnce([
        {
          userId: "user-id-1",
          principalType: "USER",
          leaseId: TEST_LEASE_ID,
          sk: `lease#${TEST_LEASE_ID}`,
        },
      ]);

      mockDeleteAssignment.mockRejectedValueOnce(
        new Error("ConditionalCheckFailed"),
      );

      await expect(cleanupAccountAccess(ctx)).rejects.toThrow(
        "Principal Table record deletions failed",
      );
    });

    it("throws when accountStore.get fails", async () => {
      const ctx = createMockContext({
        accountStore: {
          get: vi.fn().mockRejectedValue(new Error("DynamoDB error")),
        } as unknown as CleanupContext["accountStore"],
      });
      setupPaginator([{ AccountAssignments: [] }]);

      await expect(cleanupAccountAccess(ctx)).rejects.toThrow("DynamoDB error");
    });
  });

  describe("report writing", () => {
    it("does not throw when reportWriter.updateReport fails", async () => {
      const ctx = createMockContext({
        reportWriter: {
          updateReport: vi
            .fn()
            .mockRejectedValue(new Error("Report write failed")),
        } as unknown as CleanupContext["reportWriter"],
      });
      setupPaginator([{ AccountAssignments: [] }]);

      const result = await cleanupAccountAccess(ctx);

      expect(result.assignmentsFound).toBe(0);
      expect(result.assignmentsDeleted).toBe(0);
    });
  });
});
