// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import createWrapper from "@cloudscape-design/components/test-utils/dom";
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  NavHeader,
  type NavHeaderProps,
} from "@amzn/innovation-sandbox-frontend/components/AppLayout/NavHeader";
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
const renderUserMenu = (
  user: IdcIdentity,
  props: Partial<NavHeaderProps> = {},
) => {
  render(
    <NavHeader title="Innovation Sandbox on AWS" user={user} {...props} />,
  );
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

  describe("View as", () => {
    const allRoles: IsbRole[] = ["Admin", "Manager", "User"];

    it("offers every available role and checks the one in effect", () => {
      const userMenu = renderUserMenu(userWithRoles(["User", "Admin"]), {
        availableRoles: allRoles,
        onActAs: vi.fn(),
      });
      userMenu.openDropdown();

      expect(userMenu.findItemCheckedById("view-as.Admin")).toBe("true");
      expect(userMenu.findItemCheckedById("view-as.Manager")).toBe("false");
      expect(userMenu.findItemCheckedById("view-as.User")).toBe("false");
      expect(userMenu.findItemById("exit")).not.toBeNull();
    });

    it("checks the acting role and marks it in the description", () => {
      const userMenu = renderUserMenu(userWithRoles(["Manager"]), {
        availableRoles: allRoles,
        actingRole: "Manager",
        onActAs: vi.fn(),
      });
      userMenu.openDropdown();

      expect(userMenu.findItemCheckedById("view-as.Manager")).toBe("true");
      expect(userMenu.findItemCheckedById("view-as.Admin")).toBe("false");
      expect(userMenu.findDescription()!.getElement().textContent).toBe(
        "jane.doe@example.com · Manager (viewing as)",
      );
    });

    it("passes the chosen role to onActAs", () => {
      const onActAs = vi.fn();
      const onExit = vi.fn();
      const userMenu = renderUserMenu(userWithRoles(["Admin"]), {
        availableRoles: allRoles,
        onActAs,
        onExit,
      });
      userMenu.openDropdown();
      userMenu.findItemById("view-as.User")!.click();

      expect(onActAs).toHaveBeenCalledExactlyOnceWith("User");
      expect(onExit).not.toHaveBeenCalled();
    });

    it("ignores the role already in effect", () => {
      const onActAs = vi.fn();
      const userMenu = renderUserMenu(userWithRoles(["Manager"]), {
        availableRoles: allRoles,
        actingRole: "Manager",
        onActAs,
      });
      userMenu.openDropdown();
      userMenu.findItemById("view-as.Manager")!.click();

      expect(onActAs).not.toHaveBeenCalled();
    });

    it("still signs out through Exit", () => {
      const onActAs = vi.fn();
      const onExit = vi.fn();
      const userMenu = renderUserMenu(userWithRoles(["Admin"]), {
        availableRoles: allRoles,
        onActAs,
        onExit,
      });
      userMenu.openDropdown();
      userMenu.findItemById("exit")!.click();

      expect(onExit).toHaveBeenCalledOnce();
      expect(onActAs).not.toHaveBeenCalled();
    });

    it("is absent for a user with a single role", () => {
      const userMenu = renderUserMenu(userWithRoles(["User"]), {
        availableRoles: ["User"],
        onActAs: vi.fn(),
      });
      userMenu.openDropdown();

      expect(userMenu.findItemById("view-as.User")).toBeNull();
      expect(userMenu.findItems()).toHaveLength(1);
    });
  });
});
