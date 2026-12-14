// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useNavigate } from "react-router";

import { setStoredActingRole } from "@amzn/innovation-sandbox-frontend/helpers/acting-role";
import { useUser } from "@amzn/innovation-sandbox-frontend/hooks/useUser";
import {
  getHighestRole,
  getRolesAtOrBelow,
  type IsbRole,
} from "@amzn/innovation-sandbox-shared/utils/auth-utils";

/**
 * The signed-in user's own (highest) role, the roles they can act as, and a
 * function to switch between them.
 */
export const useActingRole = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { tokenRoles, actingRole } = useUser();
  const ownRole = getHighestRole(tokenRoles);
  const availableRoles = useMemo(
    () => (ownRole ? getRolesAtOrBelow(ownRole) : []),
    [ownRole],
  );

  const actAs = useCallback(
    (role: IsbRole) => {
      setStoredActingRole(role === ownRole ? undefined : role);
      // The API scopes data by role, so no cached response may survive the
      // switch. The home page is open to every role.
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== "currentUser",
      });
      navigate("/");
    },
    [ownRole, queryClient, navigate],
  );

  return { ownRole, actingRole, availableRoles, actAs };
};
