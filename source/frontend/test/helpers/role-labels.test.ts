// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";

import { getHighestRoleLabel } from "@amzn/innovation-sandbox-frontend/helpers/role-labels";
import type { IsbRole } from "@amzn/innovation-sandbox-shared/utils/auth-utils";

describe("getHighestRoleLabel", () => {
  it.each<[IsbRole, string]>([
    ["Admin", "Administrator"],
    ["Manager", "Manager"],
    ["User", "User"],
  ])("labels %s as %s", (role, label) => {
    expect(getHighestRoleLabel([role])).toBe(label);
  });

  it("returns undefined when there are no roles", () => {
    expect(getHighestRoleLabel([])).toBeUndefined();
  });
});
