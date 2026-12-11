// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import createWrapper from "@cloudscape-design/components/test-utils/dom";
import { KeyCode } from "@cloudscape-design/test-utils-core/utils";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { BrowserRouter } from "react-router";
import { describe, expect, test, vi } from "vitest";

import { showSuccessToast } from "@amzn/innovation-sandbox-frontend/components/Toast";
import {
  ListApprovals,
  reconcileSelectedRequests,
} from "@amzn/innovation-sandbox-frontend/domains/leases/pages/ListApprovals";
import { ModalProvider } from "@amzn/innovation-sandbox-frontend/hooks/useModal";
import {
  createPendingLease,
  withLeaseId,
} from "@amzn/innovation-sandbox-frontend/mocks/factories/leaseFactory";
import { mockLeaseApi } from "@amzn/innovation-sandbox-frontend/mocks/mockApi";
import { server } from "@amzn/innovation-sandbox-frontend/mocks/server";
import { renderWithQueryClient } from "@amzn/innovation-sandbox-frontend/setupTests";
import { LEASE_NOT_PENDING_REVIEW_ERROR } from "@amzn/innovation-sandbox-shared/types/lease.js";

// Mock ResizeObserver
class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

window.ResizeObserver = ResizeObserver;

const OWNER_PRINCIPAL_ID = "11111111-1111-4111-8111-111111111111";
const OWNER_EMAIL = "owner@example.com";
const USER_ONE_PRINCIPAL_ID = "22222222-2222-4222-8222-222222222222";
const GROUP_PRINCIPAL_ID = "33333333-3333-4333-8333-333333333333";
const USER_TWO_PRINCIPAL_ID = "44444444-4444-4444-8444-444444444444";

// Mock the useBreadcrumb hook
// Toasts render into a ToastContainer these tests don't mount; mock them so a
// batch's success can be asserted directly. The review modal shows "Success"
// only briefly before it closes, so asserting on that text races the close.
vi.mock("@amzn/innovation-sandbox-frontend/components/Toast", () => ({
  showErrorToast: vi.fn(),
  showSuccessToast: vi.fn(),
}));

vi.mock("@amzn/innovation-sandbox-frontend/hooks/useBreadcrumb", () => ({
  useBreadcrumb: () => vi.fn(),
}));

describe("ListApprovals", () => {
  const renderComponent = () =>
    renderWithQueryClient(
      <ModalProvider>
        <BrowserRouter>
          <ListApprovals />
        </BrowserRouter>
      </ModalProvider>,
    );

  const mockPendingLease = withLeaseId(createPendingLease(), "pending-lease-1");

  describe("reconcileSelectedRequests", () => {
    const leaseA = withLeaseId(createPendingLease(), "lease-a");
    const leaseB = withLeaseId(createPendingLease(), "lease-b");

    test("drops selections that are no longer pending", () => {
      // leaseA was approved elsewhere and is absent from the latest fetch.
      expect(reconcileSelectedRequests([leaseA, leaseB], [leaseB])).toEqual([
        leaseB,
      ]);
    });

    test("returns the same reference when every selection is still pending", () => {
      const selected = [leaseA, leaseB];
      // Same array reference avoids a needless re-render.
      expect(reconcileSelectedRequests(selected, [leaseA, leaseB])).toBe(
        selected,
      );
    });

    test("clears all selections when none remain pending", () => {
      expect(reconcileSelectedRequests([leaseA, leaseB], [])).toEqual([]);
    });
  });

  test("finds a request by its lease ID, as pasted from a details link", async () => {
    const leaseA = withLeaseId(createPendingLease(), "lease-find-a");
    const leaseB = withLeaseId(createPendingLease(), "lease-find-b");
    mockLeaseApi.returns([leaseA, leaseB]);
    server.use(mockLeaseApi.getHandler());
    renderComponent();

    await screen.findByText(leaseB.userEmail);
    act(() => {
      const filter = createWrapper().findPropertyFilter()!;
      filter.setInputValue(leaseB.leaseId);
      filter.findNativeInput().keydown(KeyCode.enter);
    });

    await waitFor(() => {
      const rows = createWrapper().findTable()!.findRows();
      expect(rows).toHaveLength(1);
      expect(rows[0].getElement()).toHaveTextContent(leaseB.userEmail);
    });
  });

  test("shows a load error with Retry instead of an empty queue when the fetch fails", async () => {
    const { getConfig } =
      await import("@amzn/innovation-sandbox-frontend/helpers/config");
    let requests = 0;
    server.use(
      http.get(`${getConfig().ApiUrl}/leases`, () => {
        requests += 1;
        return HttpResponse.json(
          { status: "error", message: "API Error" },
          { status: 500 },
        );
      }),
    );
    const user = userEvent.setup();
    renderComponent();

    expect(
      await screen.findByText("Failed to load approvals"),
    ).toBeInTheDocument();
    expect(screen.queryByText("No pending approvals")).not.toBeInTheDocument();

    const requestsBeforeRetry = requests;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(requests).toBeGreaterThan(requestsBeforeRetry));
  });

  test("names each request's checkbox by requester and lease, so one requester's leases are distinguishable", async () => {
    const first = withLeaseId(
      {
        ...createPendingLease(),
        userEmail: "same@example.com",
        uuid: "11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        originalLeaseTemplateName: "Template A",
      },
      "same-requester-1",
    );
    const second = withLeaseId(
      {
        ...createPendingLease(),
        userEmail: "same@example.com",
        uuid: "22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        originalLeaseTemplateName: "Template B",
      },
      "same-requester-2",
    );
    mockLeaseApi.returns([first, second]);
    server.use(mockLeaseApi.getHandler());
    renderComponent();

    expect(
      await screen.findByRole("checkbox", {
        name: "Select same@example.com, Template A (11111111)",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", {
        name: "Select same@example.com, Template B (22222222)",
      }),
    ).toBeInTheDocument();
  });

  test("renders the header correctly", async () => {
    renderComponent();
    const wrapper = createWrapper();
    const header = wrapper.findHeader();
    expect(header?.findHeadingText()?.getElement()).toHaveTextContent(
      "Approvals",
    );
    expect(header?.findDescription()?.getElement()).toHaveTextContent(
      "Manage requests to lease sandbox accounts",
    );
  });

  test("displays pending approvals when they exist", async () => {
    const mockPendingLeases = [createPendingLease(), createPendingLease()];
    mockLeaseApi.returns(mockPendingLeases);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(
        screen.getByText(mockPendingLeases[0].userEmail),
      ).toBeInTheDocument();
      expect(
        screen.getByText(mockPendingLeases[1].userEmail),
      ).toBeInTheDocument();
      expect(
        screen.getByText(mockPendingLeases[0].originalLeaseTemplateName),
      ).toBeInTheDocument();
      expect(
        screen.getByText(mockPendingLeases[1].originalLeaseTemplateName),
      ).toBeInTheDocument();
    });
  });

  test("displays 'No pending approvals' when there are none", async () => {
    mockLeaseApi.returns([]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      const wrapper = createWrapper();
      const table = wrapper.findTable();
      expect(table?.findEmptySlot()?.getElement()).toHaveTextContent(
        "No pending approvals",
      );
    });
  });

  test("allows selecting and deselecting requests", async () => {
    mockLeaseApi.returns([mockPendingLease]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText(mockPendingLease.userEmail)).toBeInTheDocument();
    });
    const wrapper = createWrapper();
    const table = wrapper.findTable();
    const checkbox = table?.findRowSelectionArea(1)?.findCheckbox();

    await userEvent.click(checkbox!.getElement());
    expect(table?.findSelectedRows()).toHaveLength(1);

    await userEvent.click(checkbox!.getElement());

    expect(table?.findSelectedRows()).toHaveLength(0);
  });

  test("shows modal when approve action is clicked", async () => {
    mockLeaseApi.returns([mockPendingLease]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText(mockPendingLease.userEmail)).toBeInTheDocument();
    });

    const wrapper = createWrapper();
    const table = wrapper.findTable();
    const rows = table?.findRows();
    await userEvent.click(
      rows![0].getElement().querySelector('input[type="checkbox"]')!,
    );

    const actionButton = wrapper.findButtonDropdown();
    await userEvent.click(actionButton!.findNativeButton().getElement());

    const approveButton = screen.getByText("Approve request(s)");
    await userEvent.click(approveButton);

    const modal = screen.getByRole("dialog");
    await waitFor(() => {
      expect(modal).toBeInTheDocument();
    });

    const modalContent = within(modal);

    expect(modalContent.getByText("Approve request(s)")).toBeInTheDocument();

    await waitFor(() =>
      expect(
        modalContent.getByText(mockPendingLease.userEmail),
      ).toBeInTheDocument(),
    );
  });

  test("shows modal when deny action is clicked", async () => {
    mockLeaseApi.returns([mockPendingLease]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText(mockPendingLease.userEmail)).toBeInTheDocument();
    });

    const wrapper = createWrapper();
    const table = wrapper.findTable();
    const rows = table?.findRows();
    await userEvent.click(
      rows![0].getElement().querySelector('input[type="checkbox"]')!,
    );

    const actionButton = wrapper.findButtonDropdown();
    await userEvent.click(actionButton!.findNativeButton().getElement());

    const approveButton = screen.getByText("Deny request(s)");
    await userEvent.click(approveButton);

    const modal = screen.getByRole("dialog");
    await waitFor(() => {
      expect(modal).toBeInTheDocument();
    });

    const modalContent = within(modal);

    expect(modalContent.getByText("Deny request(s)")).toBeInTheDocument();

    await waitFor(() =>
      expect(
        modalContent.getByText(mockPendingLease.userEmail),
      ).toBeInTheDocument(),
    );
  });

  test("displays comments in table", async () => {
    const leaseWithComments = createPendingLease({
      comments: "Need this for testing project",
    });
    mockLeaseApi.returns([leaseWithComments]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(
        screen.getByText("Need this for testing project"),
      ).toBeInTheDocument();
    });
  });

  test("displays shared principals count when lease has desired assignments", async () => {
    // desiredAssignments includes the owner as the first entry,
    // so 4 entries = owner + 3 shared principals
    const leaseWithAssignments = createPendingLease({
      userEmail: OWNER_EMAIL,
      desiredAssignments: [
        {
          principalId: OWNER_PRINCIPAL_ID,
          principalType: "USER",
          email: OWNER_EMAIL,
        },
        { principalId: USER_ONE_PRINCIPAL_ID, principalType: "USER" },
        { principalId: GROUP_PRINCIPAL_ID, principalType: "GROUP" },
        { principalId: USER_TWO_PRINCIPAL_ID, principalType: "USER" },
      ],
    });
    const leaseWithId = withLeaseId(leaseWithAssignments, "test-lease-123");
    mockLeaseApi.returns([leaseWithId] as any);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText("3 principals")).toBeInTheDocument();
    });

    const link = screen.getByText("3 principals").closest("a");
    expect(link).toHaveAttribute(
      "href",
      "/approvals/test-lease-123?tab=access",
    );
  });

  test("counts every legacy desired assignment when the owner is absent", async () => {
    const leaseWithAssignments = createPendingLease({
      userEmail: OWNER_EMAIL,
      desiredAssignments: [
        { principalId: USER_ONE_PRINCIPAL_ID, principalType: "USER" },
        { principalId: GROUP_PRINCIPAL_ID, principalType: "GROUP" },
      ],
    });
    mockLeaseApi.returns([leaseWithAssignments]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText("2 principals")).toBeInTheDocument();
    });
  });

  test("counts distinct shared principals rather than permission-set tuples", async () => {
    const leaseWithAssignments = createPendingLease({
      userEmail: OWNER_EMAIL,
      desiredAssignments: [
        {
          principalId: OWNER_PRINCIPAL_ID,
          principalType: "USER",
          email: OWNER_EMAIL,
          permissionSetArn:
            "arn:aws:sso:::permissionSet/ssoins-1234567890abcdef/ps-0123456789abcdef",
        },
        {
          principalId: OWNER_PRINCIPAL_ID,
          principalType: "USER",
          email: OWNER_EMAIL,
          permissionSetArn:
            "arn:aws:sso:::permissionSet/ssoins-1234567890abcdef/ps-1123456789abcdef",
        },
        {
          principalId: USER_ONE_PRINCIPAL_ID,
          principalType: "USER",
          permissionSetArn:
            "arn:aws:sso:::permissionSet/ssoins-1234567890abcdef/ps-0123456789abcdef",
        },
        {
          principalId: USER_ONE_PRINCIPAL_ID,
          principalType: "USER",
          permissionSetArn:
            "arn:aws:sso:::permissionSet/ssoins-1234567890abcdef/ps-1123456789abcdef",
        },
        {
          principalId: USER_ONE_PRINCIPAL_ID,
          principalType: "GROUP",
          permissionSetArn:
            "arn:aws:sso:::permissionSet/ssoins-1234567890abcdef/ps-0123456789abcdef",
        },
      ],
    });
    mockLeaseApi.returns([leaseWithAssignments]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText("2 principals")).toBeInTheDocument();
    });
  });

  test("displays dash when lease has no desired assignments", async () => {
    const leaseWithoutAssignments = createPendingLease({
      desiredAssignments: undefined,
    });
    mockLeaseApi.returns([leaseWithoutAssignments]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(
        screen.getByText(leaseWithoutAssignments.userEmail),
      ).toBeInTheDocument();
    });

    // The "Shared with" column should show "-" when no assignments
    const wrapper = createWrapper();
    const table = wrapper.findTable();
    const bodyCell = table?.findBodyCell(1, 6);
    expect(bodyCell?.getElement()).toHaveTextContent("-");
  });

  test("displays dash when lease has only the owner in desired assignments", async () => {
    // Only the owner entry (no additional shared principals)
    const leaseWithOwnerOnly = createPendingLease({
      userEmail: OWNER_EMAIL,
      desiredAssignments: [
        {
          principalId: OWNER_PRINCIPAL_ID,
          principalType: "USER",
          email: OWNER_EMAIL,
        },
      ],
    });
    mockLeaseApi.returns([leaseWithOwnerOnly]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(
        screen.getByText(leaseWithOwnerOnly.userEmail),
      ).toBeInTheDocument();
    });

    const wrapper = createWrapper();
    const table = wrapper.findTable();
    const bodyCell = table?.findBodyCell(1, 6);
    expect(bodyCell?.getElement()).toHaveTextContent("-");
  });

  test("displays singular principal text for single shared assignment", async () => {
    // Owner + 1 shared = 2 entries, displays "1 principal"
    const leaseWithOneShared = createPendingLease({
      userEmail: OWNER_EMAIL,
      desiredAssignments: [
        {
          principalId: OWNER_PRINCIPAL_ID,
          principalType: "USER",
          email: OWNER_EMAIL,
        },
        { principalId: USER_TWO_PRINCIPAL_ID, principalType: "USER" },
      ],
    });
    mockLeaseApi.returns([leaseWithOneShared]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText("1 principal")).toBeInTheDocument();
    });
  });

  test("successfully approves lease requests", async () => {
    const reviews: { leaseId: string; action: unknown }[] = [];
    vi.mocked(showSuccessToast).mockClear();
    const { http, HttpResponse } = await import("msw");
    const { getConfig } =
      await import("@amzn/innovation-sandbox-frontend/helpers/config");

    server.use(
      http.post(
        `${getConfig().ApiUrl}/leases/:leaseId/review`,
        async ({ params, request }) => {
          const { action } = (await request.json()) as { action: unknown };
          reviews.push({ leaseId: String(params.leaseId), action });
          return HttpResponse.json({
            status: "success",
            data: {},
          });
        },
      ),
    );

    mockLeaseApi.returns([mockPendingLease]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText(mockPendingLease.userEmail)).toBeInTheDocument();
    });

    const wrapper = createWrapper();
    const table = wrapper.findTable();
    const rows = table?.findRows();
    await userEvent.click(
      rows![0].getElement().querySelector('input[type="checkbox"]')!,
    );

    const actionButton = wrapper.findButtonDropdown();
    await userEvent.click(actionButton!.findNativeButton().getElement());

    const approveButton = screen.getByText("Approve request(s)");
    await userEvent.click(approveButton);

    const modal = screen.getByRole("dialog");
    await waitFor(() => {
      expect(modal).toBeInTheDocument();
    });

    const submitButton = within(modal).getByRole("button", {
      name: /Submit/i,
    });
    await userEvent.click(submitButton);

    await waitFor(() =>
      expect(showSuccessToast).toHaveBeenCalledWith(
        "Lease request(s) were successfully approved.",
      ),
    );
    expect(reviews).toEqual([
      { leaseId: mockPendingLease.leaseId, action: "Approve" },
    ]);
  });

  test("successfully denies lease requests", async () => {
    const reviews: { leaseId: string; action: unknown }[] = [];
    vi.mocked(showSuccessToast).mockClear();
    const { http, HttpResponse } = await import("msw");
    const { getConfig } =
      await import("@amzn/innovation-sandbox-frontend/helpers/config");

    server.use(
      http.post(
        `${getConfig().ApiUrl}/leases/:leaseId/review`,
        async ({ params, request }) => {
          const { action } = (await request.json()) as { action: unknown };
          reviews.push({ leaseId: String(params.leaseId), action });
          return HttpResponse.json({
            status: "success",
            data: {},
          });
        },
      ),
    );

    mockLeaseApi.returns([mockPendingLease]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText(mockPendingLease.userEmail)).toBeInTheDocument();
    });

    const wrapper = createWrapper();
    const table = wrapper.findTable();
    const rows = table?.findRows();
    await userEvent.click(
      rows![0].getElement().querySelector('input[type="checkbox"]')!,
    );

    const actionButton = wrapper.findButtonDropdown();
    await userEvent.click(actionButton!.findNativeButton().getElement());

    const denyButton = screen.getByText("Deny request(s)");
    await userEvent.click(denyButton);

    const modal = screen.getByRole("dialog");
    await waitFor(() => {
      expect(modal).toBeInTheDocument();
    });

    const submitButton = within(modal).getByRole("button", {
      name: /Submit/i,
    });
    await userEvent.click(submitButton);

    await waitFor(() =>
      expect(showSuccessToast).toHaveBeenCalledWith(
        "Lease request(s) were successfully denied.",
      ),
    );
    expect(reviews).toEqual([
      { leaseId: mockPendingLease.leaseId, action: "Deny" },
    ]);
  });

  test("treats an already-reviewed lease (benign 409) as success, not failure", async () => {
    const reviews: { leaseId: string; action: unknown }[] = [];
    vi.mocked(showSuccessToast).mockClear();
    const { http, HttpResponse } = await import("msw");
    const { getConfig } =
      await import("@amzn/innovation-sandbox-frontend/helpers/config");

    // The lease was approved in another session and is no longer pending.
    server.use(
      http.post(
        `${getConfig().ApiUrl}/leases/:leaseId/review`,
        async ({ params, request }) => {
          const { action } = (await request.json()) as { action: unknown };
          reviews.push({ leaseId: String(params.leaseId), action });
          return HttpResponse.json(
            {
              status: "fail",
              data: { errors: [{ message: LEASE_NOT_PENDING_REVIEW_ERROR }] },
            },
            { status: 409 },
          );
        },
      ),
    );

    mockLeaseApi.returns([mockPendingLease]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText(mockPendingLease.userEmail)).toBeInTheDocument();
    });

    const wrapper = createWrapper();
    const table = wrapper.findTable();
    const rows = table?.findRows();
    await userEvent.click(
      rows![0].getElement().querySelector('input[type="checkbox"]')!,
    );

    const actionButton = wrapper.findButtonDropdown();
    await userEvent.click(actionButton!.findNativeButton().getElement());

    const approveButton = screen.getByText("Approve request(s)");
    await userEvent.click(approveButton);

    const modal = screen.getByRole("dialog");
    await waitFor(() => {
      expect(modal).toBeInTheDocument();
    });

    const submitButton = within(modal).getByRole("button", {
      name: /Submit/i,
    });
    await userEvent.click(submitButton);

    await waitFor(() =>
      expect(showSuccessToast).toHaveBeenCalledWith(
        "Lease request(s) were successfully approved.",
      ),
    );
    expect(reviews).toEqual([
      { leaseId: mockPendingLease.leaseId, action: "Approve" },
    ]);
    expect(screen.queryByText("Failed")).not.toBeInTheDocument();
  });

  test("surfaces a non-benign 409 (no accounts available) as failure", async () => {
    const { http, HttpResponse } = await import("msw");
    const { getConfig } =
      await import("@amzn/innovation-sandbox-frontend/helpers/config");

    // A different 409 than the "not pending" one must NOT be skipped.
    server.use(
      http.post(`${getConfig().ApiUrl}/leases/:leaseId/review`, () => {
        return HttpResponse.json(
          {
            status: "fail",
            data: {
              errors: [
                {
                  message:
                    "There are no more sandbox accounts available. Please contact your administrator.",
                },
              ],
            },
          },
          { status: 409 },
        );
      }),
    );

    mockLeaseApi.returns([mockPendingLease]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText(mockPendingLease.userEmail)).toBeInTheDocument();
    });

    const wrapper = createWrapper();
    const table = wrapper.findTable();
    const rows = table?.findRows();
    await userEvent.click(
      rows![0].getElement().querySelector('input[type="checkbox"]')!,
    );

    const actionButton = wrapper.findButtonDropdown();
    await userEvent.click(actionButton!.findNativeButton().getElement());

    const approveButton = screen.getByText("Approve request(s)");
    await userEvent.click(approveButton);

    const modal = screen.getByRole("dialog");
    await waitFor(() => {
      expect(modal).toBeInTheDocument();
    });

    const submitButton = within(modal).getByRole("button", {
      name: /Submit/i,
    });
    await userEvent.click(submitButton);

    await waitFor(() => {
      expect(screen.getByText("Failed")).toBeInTheDocument();
    });
  });

  test("handles approval failure and shows error", async () => {
    const { http, HttpResponse } = await import("msw");
    const { getConfig } =
      await import("@amzn/innovation-sandbox-frontend/helpers/config");

    server.use(
      http.post(`${getConfig().ApiUrl}/leases/:leaseId/review`, () => {
        return HttpResponse.json(
          {
            status: "error",
            message: "Failed to approve lease",
          },
          { status: 500 },
        );
      }),
    );

    mockLeaseApi.returns([mockPendingLease]);
    server.use(mockLeaseApi.getHandler());

    renderComponent();

    await waitFor(() => {
      expect(screen.getByText(mockPendingLease.userEmail)).toBeInTheDocument();
    });

    const wrapper = createWrapper();
    const table = wrapper.findTable();
    const rows = table?.findRows();
    await userEvent.click(
      rows![0].getElement().querySelector('input[type="checkbox"]')!,
    );

    const actionButton = wrapper.findButtonDropdown();
    await userEvent.click(actionButton!.findNativeButton().getElement());

    const approveButton = screen.getByText("Approve request(s)");
    await userEvent.click(approveButton);

    const modal = screen.getByRole("dialog");
    await waitFor(() => {
      expect(modal).toBeInTheDocument();
    });

    const submitButton = within(modal).getByRole("button", {
      name: /Submit/i,
    });
    await userEvent.click(submitButton);

    await waitFor(() => {
      expect(screen.getByText("Failed")).toBeInTheDocument();
    });
  });
});
