// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";

import { getHighestRoleLabel } from "@amzn/innovation-sandbox-frontend/helpers/role-labels";
import {
  type IsbRole,
  IsbRoleSchema,
} from "@amzn/innovation-sandbox-shared/utils/auth-utils";

describe("getHighestRoleLabel", () => {
  it.each<[IsbRole, string]>([
    ["Admin", "Administrator"],
    ["Manager", "Manager"],
    ["User", "User"],
  ])("labels %s as %s", (role, label) => {
    expect(getHighestRoleLabel([role])).toBe(label);
  });

  it("ranks every role in IsbRoleSchema", () => {
    for (const role of IsbRoleSchema.options) {
      expect(getHighestRoleLabel([role])).toBeDefined();
    }
  });

  it.each<[IsbRole[], string]>([
    [["User", "Admin"], "Administrator"],
    [["User", "Manager"], "Manager"],
    [["Manager", "User", "Admin"], "Administrator"],
  ])("returns the highest of %j regardless of claim order", (roles, label) => {
    expect(getHighestRoleLabel(roles)).toBe(label);
  });

  it("returns undefined when there are no roles", () => {
    expect(getHighestRoleLabel([])).toBeUndefined();
  });
});
