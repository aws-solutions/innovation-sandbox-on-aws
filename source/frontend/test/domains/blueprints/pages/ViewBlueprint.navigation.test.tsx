// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

// Separate from ViewBlueprint.test.tsx, which mocks the router and breadcrumb:
// the Edit navigation bug needs a real router and AppContext to reproduce.
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { describe, expect, test, vi } from "vitest";

import { AppContext } from "@amzn/innovation-sandbox-frontend/components/AppContext";
import { EditBlueprintBasicDetails } from "@amzn/innovation-sandbox-frontend/domains/blueprints/pages/EditBlueprintBasicDetails";
import { ViewBlueprint } from "@amzn/innovation-sandbox-frontend/domains/blueprints/pages/ViewBlueprint";
import { mockBlueprint } from "@amzn/innovation-sandbox-frontend/mocks/handlers/blueprintHandlers";
import { renderWithQueryClient } from "@amzn/innovation-sandbox-frontend/setupTests";

vi.mock("@amzn/innovation-sandbox-frontend/hooks/useUser", () => ({
  useUser: () => ({ isAdmin: true, isManager: false, isUser: false }),
}));

const blueprintId = mockBlueprint.blueprint.blueprintId;

describe("ViewBlueprint - Edit navigation", () => {
  test("the Edit button opens the edit basic details page", async () => {
    const router = createMemoryRouter(
      [
        { path: "/blueprints/:blueprintId", element: <ViewBlueprint /> },
        {
          path: "/blueprints/:blueprintId/edit/basic",
          element: <EditBlueprintBasicDetails />,
        },
      ],
      { initialEntries: [`/blueprints/${blueprintId}`] },
    );
    renderWithQueryClient(
      <AppContext>
        <RouterProvider router={router} />
      </AppContext>,
    );
    const user = userEvent.setup();

    await screen.findByRole("heading", { name: "Basic details" });
    await user.click(screen.getAllByRole("button", { name: "Edit" })[0]);

    expect(router.state.location.pathname).toBe(
      `/blueprints/${blueprintId}/edit/basic`,
    );
    expect(await screen.findByLabelText("Blueprint Name")).toBeInTheDocument();
  });
});
