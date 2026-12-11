// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import type { IsbRole } from "@amzn/innovation-sandbox-shared/utils/auth-utils";

// Labels match the implementation guide's Administrator, Manager and User guides.
const ROLE_LABELS: Record<IsbRole, string> = {
  Admin: "Administrator",
  Manager: "Manager",
  User: "User",
};

// Highest first. Access is nested: every route that allows Manager also allows
// Admin, and every route that allows User allows both, so the highest role a
// user holds describes all of their access.
const ROLE_PRECEDENCE: readonly IsbRole[] = ["Admin", "Manager", "User"];

/**
 * Returns the display label of the highest role in `roles`, or `undefined`
 * when there is none. A user in several Innovation Sandbox groups carries
 * every matching role, in no guaranteed order.
 */
export const getHighestRoleLabel = (
  roles: readonly IsbRole[],
): string | undefined => {
  const highest = ROLE_PRECEDENCE.find((role) => roles.includes(role));
  return highest === undefined ? undefined : ROLE_LABELS[highest];
};
