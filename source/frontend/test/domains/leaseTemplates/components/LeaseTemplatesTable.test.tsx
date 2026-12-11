// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import createWrapper from "@cloudscape-design/components/test-utils/dom";
import { KeyCode } from "@cloudscape-design/test-utils-core/utils";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { BrowserRouter as Router } from "react-router";
import { describe, expect, test } from "vitest";

import { LeaseTemplatesTable } from "@amzn/innovation-sandbox-frontend/domains/leaseTemplates/components/LeaseTemplatesTable";
import { getConfig } from "@amzn/innovation-sandbox-frontend/helpers/config";
import { createConfiguration } from "@amzn/innovation-sandbox-frontend/mocks/factories/configurationFactory";
import { adminConfigGetHandler } from "@amzn/innovation-sandbox-frontend/mocks/handlers/configurationHandlers";
import { mockLeaseTemplates } from "@amzn/innovation-sandbox-frontend/mocks/handlers/leaseTemplateHandlers";
import { mockLeaseTemplateApi } from "@amzn/innovation-sandbox-frontend/mocks/mockApi";
import { server } from "@amzn/innovation-sandbox-frontend/mocks/server";
import { renderWithQueryClient } from "@amzn/innovation-sandbox-frontend/setupTests";

describe("LeaseTemplatesTable", () => {
  const renderComponent = () =>
    renderWithQueryClient(
      <Router>
        <LeaseTemplatesTable />
      </Router>,
    );

  test("renders the table with lease templates", async () => {
    renderComponent();

    await waitFor(() => {
      expect(screen.getByText("Lease Templates")).toBeInTheDocument();
      expect(screen.getByText(mockLeaseTemplates[0].name)).toBeInTheDocument();
      expect(screen.getByText(mockLeaseTemplates[1].name)).toBeInTheDocument();
    });
  });

  test("handles error when fetching lease templates fails", async () => {
    server.use(
      http.get(`${getConfig().ApiUrl}/leaseTemplates`, () => {
        return HttpResponse.json(
          { status: "error", message: "Failed to fetch lease templates" },
          { status: 500 },
        );
      }),
    );

    renderComponent();

    await waitFor(() => {
      expect(
        screen.getByText("Could not load lease templates. Please try again."),
      ).toBeInTheDocument();
    });
  });

  test("allows selecting and deleting lease templates", async () => {
    renderComponent();
    const user = userEvent.setup();

    // Waiting for initial render
    await waitFor(() => {
      expect(screen.getByText(mockLeaseTemplates[0].name)).toBeInTheDocument();
    });

    // Select a template
    const basicTemplateRow = screen
      .getByText(mockLeaseTemplates[0].name)
      .closest("tr");
    if (!basicTemplateRow) throw new Error("Basic Template row not found");

    const checkbox = within(basicTemplateRow).getByRole("checkbox");
    await user.click(checkbox);

    // Open actions dropdown
    const actionsButton = screen.getByText("Actions");
    await user.click(actionsButton);

    // Click delete option
    const deleteOption = await screen.findByRole("menuitem", {
      name: /delete/i,
    });
    await user.click(deleteOption);

    // Confirming deletion
    const confirmButton = await screen.findByRole("button", {
      name: /delete/i,
    });
    await user.click(confirmButton);

    // Waiting for the deletion process and refetch
    await waitFor(() => {
      expect(
        screen.queryByText(mockLeaseTemplates[0].name),
      ).not.toBeInTheDocument();
    });

    // Checking if other templates still exist
    expect(screen.getByText(mockLeaseTemplates[1].name)).toBeInTheDocument();
  });

  test("keeps the delete modal open and shows the error when the delete fails", async () => {
    // An earlier test deletes from the shared mock data.
    mockLeaseTemplateApi.returns(mockLeaseTemplates);
    server.use(
      mockLeaseTemplateApi.getHandler(),
      http.delete(`${getConfig().ApiUrl}/leaseTemplates/:id`, () =>
        HttpResponse.json({ status: "error" }, { status: 500 }),
      ),
    );
    renderComponent();
    const user = userEvent.setup();

    const row = (await screen.findByText(mockLeaseTemplates[0].name)).closest(
      "tr",
    );
    if (!row) throw new Error("Template row not found");
    await user.click(within(row).getByRole("checkbox"));
    await user.click(screen.getByText("Actions"));
    await user.click(await screen.findByRole("menuitem", { name: /delete/i }));
    await user.click(await screen.findByRole("button", { name: /delete/i }));

    const dialog = await screen.findByRole("dialog");
    await waitFor(() => {
      expect(
        within(dialog).getByText("An error occurred. Please try again."),
      ).toBeInTheDocument();
    });
    expect(screen.getByText(mockLeaseTemplates[0].name)).toBeInTheDocument();
  });

  test("finds a template by its ID, as pasted from a details link", async () => {
    mockLeaseTemplateApi.returns(mockLeaseTemplates);
    server.use(mockLeaseTemplateApi.getHandler());
    renderComponent();
    const target = mockLeaseTemplates[1];

    await screen.findByText(target.name);
    act(() => {
      const filter = createWrapper().findPropertyFilter()!;
      filter.setInputValue(target.uuid);
      filter.findNativeInput().keydown(KeyCode.enter);
    });

    await waitFor(() => {
      const rows = createWrapper().findTable()!.findRows();
      expect(rows).toHaveLength(1);
      expect(rows[0].getElement()).toHaveTextContent(target.name);
    });
  });

  test("names the delete modal's close button and shows the selection count", async () => {
    mockLeaseTemplateApi.returns(mockLeaseTemplates);
    server.use(mockLeaseTemplateApi.getHandler());
    renderComponent();
    const user = userEvent.setup();

    const row = (await screen.findByText(mockLeaseTemplates[0].name)).closest(
      "tr",
    );
    if (!row) throw new Error("Template row not found");
    await user.click(within(row).getByRole("checkbox"));
    await user.click(screen.getByText("Actions"));
    await user.click(await screen.findByRole("menuitem", { name: /delete/i }));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("button", { name: "Close" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Are you sure you want to remove 1 lease template?",
      ),
    ).toBeInTheDocument();
  });

  test("disables Delete when a refresh removes the selected template while the modal is open", async () => {
    mockLeaseTemplateApi.returns(mockLeaseTemplates);
    let deleteRequests = 0;
    server.use(
      mockLeaseTemplateApi.getHandler(),
      http.delete(`${getConfig().ApiUrl}/leaseTemplates/:id`, () => {
        deleteRequests += 1;
        return HttpResponse.json({ status: "success" });
      }),
    );
    renderComponent();
    const user = userEvent.setup();
    const target = mockLeaseTemplates[0];

    const row = (await screen.findByText(target.name)).closest("tr");
    if (!row) throw new Error("Template row not found");
    await user.click(within(row).getByRole("checkbox"));
    await user.click(screen.getByText("Actions"));
    await user.click(await screen.findByRole("menuitem", { name: /delete/i }));
    const dialog = await screen.findByRole("dialog");

    // Another user deletes the template; a refresh drops it from the list.
    mockLeaseTemplateApi.returns(
      mockLeaseTemplates.filter((template) => template.uuid !== target.uuid),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh lease templates" }),
    );

    const deleteButton = within(dialog).getByRole("button", { name: "Delete" });
    await waitFor(() => expect(deleteButton).toBeDisabled());
    expect(within(dialog).getByText(/no longer listed/)).toBeInTheDocument();
    fireEvent.click(deleteButton);
    expect(deleteRequests).toBe(0);
  });

  test("refreshes the table data", async () => {
    const initialTemplates = [...mockLeaseTemplates];
    const refreshedTemplates = [mockLeaseTemplates[0]];

    let callCount = 0;
    server.use(
      http.get(`${getConfig().ApiUrl}/leaseTemplates`, () => {
        callCount++;
        const data = callCount === 1 ? initialTemplates : refreshedTemplates;
        return HttpResponse.json({
          status: "success",
          data: { result: data, nextPageIdentifier: null },
        });
      }),
    );

    renderComponent();
    const user = userEvent.setup();

    await waitFor(() => {
      expect(screen.getByText(initialTemplates[0].name)).toBeInTheDocument();
      expect(screen.getByText(initialTemplates[1].name)).toBeInTheDocument();
    });

    const refreshButton = screen.getByRole("button", {
      name: "Refresh lease templates",
    });

    await user.click(refreshButton);

    await waitFor(() => {
      expect(screen.getByText(refreshedTemplates[0].name)).toBeInTheDocument();
      expect(
        screen.queryByText(initialTemplates[1].name),
      ).not.toBeInTheDocument();
    });
  });

  test("navigates to edit page when clicking on a template name", async () => {
    server.use(
      http.get(`${getConfig().ApiUrl}/leaseTemplates`, () => {
        return HttpResponse.json({
          status: "success",
          data: { result: mockLeaseTemplates, nextPageIdentifier: null },
        });
      }),
    );

    renderComponent();
    const user = userEvent.setup();

    await waitFor(() => {
      expect(screen.getByText(mockLeaseTemplates[0].name)).toBeInTheDocument();
    });

    const templateLink = screen.getByText(mockLeaseTemplates[0].name);
    await user.click(templateLink);

    expect(templateLink.closest("a")).toHaveAttribute(
      "href",
      `/lease_templates/${mockLeaseTemplates[0].uuid}`,
    );
  });

  test("shows a template's enabled settings as overridden when the features are off globally", async () => {
    server.use(
      adminConfigGetHandler(
        createConfiguration({
          leases: { leaseSharingEnabled: false },
          agent: { sandboxSpacesEnabled: false },
        }),
      ),
      http.get(`${getConfig().ApiUrl}/leaseTemplates`, () =>
        HttpResponse.json({
          status: "success",
          data: {
            result: [
              {
                ...mockLeaseTemplates[0],
                allowOwnerToShareLease: true,
                sandboxSpacesEnabled: true,
              },
            ],
            nextPageIdentifier: null,
          },
        }),
      ),
    );

    renderComponent();

    // One for Sharing, one for Sandbox Spaces.
    await waitFor(() => {
      expect(screen.getAllByText("Disabled (overridden)")).toHaveLength(2);
    });
  });
});
