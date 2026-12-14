// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearInapplicableActingRole,
  getStoredActingRole,
  resolveActingRole,
  setStoredActingRole,
  subscribeToActingRole,
} from "@amzn/innovation-sandbox-frontend/helpers/acting-role";
import { installMemorySessionStorage } from "@amzn/innovation-sandbox-frontend-test/utils/memorySessionStorage";
import type { IsbRole } from "@amzn/innovation-sandbox-shared/utils/auth-utils";

installMemorySessionStorage();

describe("acting role storage", () => {
  afterEach(() => {
    setStoredActingRole(undefined);
  });

  it("stores the role in sessionStorage and clears it", () => {
    setStoredActingRole("Manager");
    expect(getStoredActingRole()).toBe("Manager");
    expect(sessionStorage.getItem("isb.actingRole")).toBe("Manager");

    setStoredActingRole(undefined);
    expect(getStoredActingRole()).toBeUndefined();
    expect(sessionStorage.getItem("isb.actingRole")).toBeNull();
  });

  it("ignores a stored value that is not a role", () => {
    sessionStorage.setItem("isb.actingRole", "SuperAdmin");
    expect(getStoredActingRole()).toBeUndefined();
  });

  it("notifies subscribers until they unsubscribe", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToActingRole(listener);

    setStoredActingRole("User");
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    setStoredActingRole(undefined);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("resolveActingRole", () => {
  it.each<[IsbRole[], IsbRole | undefined, IsbRole | undefined]>([
    [["Admin"], "Manager", "Manager"],
    [["Admin"], "User", "User"],
    [["Manager"], "User", "User"],
    [["User", "Admin"], "Manager", "Manager"],
    // The user's own highest role is not acting.
    [["Admin"], "Admin", undefined],
    [["Manager", "User"], "Manager", undefined],
    // Never above the highest role in the token.
    [["Manager"], "Admin", undefined],
    [["User"], "Manager", undefined],
    [[], "User", undefined],
    [["Admin"], undefined, undefined],
  ])("token roles %j, stored %s -> %s", (tokenRoles, stored, expected) => {
    expect(resolveActingRole(tokenRoles, stored)).toBe(expected);
  });
});

describe("clearInapplicableActingRole", () => {
  afterEach(() => {
    setStoredActingRole(undefined);
  });

  it("keeps a role below the user's highest role", () => {
    setStoredActingRole("User");
    clearInapplicableActingRole(["Manager"]);
    expect(getStoredActingRole()).toBe("User");
  });

  it.each<[IsbRole[], IsbRole]>([
    [["Manager"], "Admin"],
    [["User"], "Manager"],
    [["Admin"], "Admin"],
  ])("clears a role token roles %j cannot act as (%s)", (tokenRoles, role) => {
    setStoredActingRole(role);
    clearInapplicableActingRole(tokenRoles);
    expect(getStoredActingRole()).toBeUndefined();
  });
});
