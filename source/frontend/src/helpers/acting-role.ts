// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import {
  getHighestRole,
  getRolesAtOrBelow,
  type IsbRole,
  IsbRoleSchema,
} from "@amzn/innovation-sandbox-shared/utils/auth-utils";

// Per tab, like the Cognito session (cognito-config.ts): a reload keeps the
// acting role, and closing the tab or signing out ends it.
const ACTING_ROLE_STORAGE_KEY = "isb.actingRole";

const listeners = new Set<() => void>();

/** The role this tab acts as, or `undefined` when it uses the user's own roles. */
export function getStoredActingRole(): IsbRole | undefined {
  const parsed = IsbRoleSchema.safeParse(
    globalThis.sessionStorage?.getItem(ACTING_ROLE_STORAGE_KEY),
  );
  return parsed.success ? parsed.data : undefined;
}

/** Stores the role this tab acts as; `undefined` returns to the user's own roles. */
export function setStoredActingRole(role: IsbRole | undefined): void {
  if (role === undefined) {
    globalThis.sessionStorage?.removeItem(ACTING_ROLE_STORAGE_KEY);
  } else {
    globalThis.sessionStorage?.setItem(ACTING_ROLE_STORAGE_KEY, role);
  }
  listeners.forEach((listener) => listener());
}

export function subscribeToActingRole(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Returns the role a user with `tokenRoles` acts as: `actingRole` when it is
 * below their highest role, otherwise `undefined`. The API applies the same
 * rule and rejects anything above the highest role.
 */
export function resolveActingRole(
  tokenRoles: readonly IsbRole[],
  actingRole: IsbRole | undefined,
): IsbRole | undefined {
  const highestRole = getHighestRole(tokenRoles);
  if (
    actingRole === undefined ||
    highestRole === undefined ||
    actingRole === highestRole
  ) {
    return undefined;
  }
  return getRolesAtOrBelow(highestRole).includes(actingRole)
    ? actingRole
    : undefined;
}

/**
 * Drops a stored acting role that no longer applies to `tokenRoles`, for
 * example after the user left a group or another user signed in to the tab,
 * so the API client never sends a role the API would reject.
 */
export function clearInapplicableActingRole(
  tokenRoles: readonly IsbRole[],
): void {
  const stored = getStoredActingRole();
  if (
    stored !== undefined &&
    resolveActingRole(tokenRoles, stored) === undefined
  ) {
    setStoredActingRole(undefined);
  }
}
