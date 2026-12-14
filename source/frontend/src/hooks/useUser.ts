// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { useQuery } from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";

import {
  clearInapplicableActingRole,
  getStoredActingRole,
  resolveActingRole,
  subscribeToActingRole,
} from "@amzn/innovation-sandbox-frontend/helpers/acting-role";
import { CognitoAuthService } from "@amzn/innovation-sandbox-frontend/helpers/CognitoAuthService";

export type { IdcIdentity } from "@amzn/innovation-sandbox-shared/utils/auth-utils.js";

/**
 * Hook to get current user information and role-based flags.
 *
 * While the user acts as a lower role, `user.roles` and the flags reflect that
 * role, matching what the API grants; `tokenRoles` keeps the roles in the ID
 * token and `actingRole` names the role acted as.
 */
export const useUser = () => {
  const {
    data: authResult,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["currentUser"],
    queryFn: async () => {
      const result = await CognitoAuthService.getCurrentUser();
      if (result.status === "authenticated") {
        // Runs before any page renders, so no request carries a stale role.
        clearInapplicableActingRole(result.user.roles);
      }
      return result;
    },
    staleTime: 5 * 60 * 1000, // 5 minutes
    retry: 1,
  });
  const storedActingRole = useSyncExternalStore(
    subscribeToActingRole,
    getStoredActingRole,
  );

  const tokenUser =
    authResult?.status === "authenticated" ? authResult.user : undefined;
  const authError =
    authResult?.status === "incomplete_claims" ? authResult.message : undefined;
  const tokenRoles = tokenUser?.roles ?? [];
  const actingRole = resolveActingRole(tokenRoles, storedActingRole);
  const user = useMemo(
    () =>
      tokenUser && actingRole
        ? { ...tokenUser, roles: [actingRole] }
        : tokenUser,
    [tokenUser, actingRole],
  );
  const roles = user?.roles || [];

  return {
    user,
    authError,
    roles,
    tokenRoles,
    actingRole,
    isLoading,
    error,
    isAdmin: roles.includes("Admin"),
    isManager: roles.includes("Manager"),
    isUser: roles.includes("User"),
  };
};
