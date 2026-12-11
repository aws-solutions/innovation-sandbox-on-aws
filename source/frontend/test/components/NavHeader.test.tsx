// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import createWrapper from "@cloudscape-design/components/test-utils/dom";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { NavHeader } from "@amzn/innovation-sandbox-frontend/components/AppLayout/NavHeader";
import type {
  IdcIdentity,
  IsbRole,
} from "@amzn/innovation-sandbox-shared/utils/auth-utils";

const userWithRoles = (roles: IsbRole[]): IdcIdentity => ({
  type: "user",
  email: "jane.doe@example.com",
  displayName: "Jane Doe",
  userId: "test-user-id",
  roles,
});

// Utility 1 is the settings menu; utility 2 is the user menu.
const renderUserMenu = (user: IdcIdentity) => {
  render(<NavHeader title="Innovation Sandbox on AWS" user={user} />);
  return createWrapper()
    .findTopNavigation()!
    .findUtility(2)!
    .findMenuDropdownType()!;
};

describe("NavHeader", () => {
  it("shows the highest role after the email in the user menu", () => {
    const userMenu = renderUserMenu(userWithRoles(["User", "Admin"]));
    userMenu.openDropdown();

    expect(userMenu.findDescription()!.getElement().textContent).toBe(
      "jane.doe@example.com · Administrator",
    );
  });

  it("keeps the role out of the top bar", () => {
    const userMenu = renderUserMenu(userWithRoles(["Admin"]));

    expect(userMenu.findNativeButton().getElement().textContent).toBe(
      "Jane Doe",
    );
  });

  it("shows only the email when the roles claim is empty", () => {
    const userMenu = renderUserMenu(userWithRoles([]));
    userMenu.openDropdown();

    expect(userMenu.findDescription()!.getElement().textContent).toBe(
      "jane.doe@example.com",
    );
  });
});
