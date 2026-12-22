// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { Alert, Button } from "@cloudscape-design/components";

import { getRoleLabel } from "@amzn/innovation-sandbox-frontend/helpers/role-labels";
import { useActingRole } from "@amzn/innovation-sandbox-frontend/hooks/useActingRole";

export const ActingRoleBanner = () => {
  const { ownRole, actingRole, actAs } = useActingRole();

  if (!actingRole || !ownRole) {
    return null;
  }

  const actingLabel = getRoleLabel(actingRole);
  const ownLabel = getRoleLabel(ownRole);

  return (
    <Alert
      type="warning"
      header={`Viewing as ${actingLabel}`}
      action={
        <Button onClick={() => actAs(ownRole)}>Return to {ownLabel}</Button>
      }
    >
      You see the pages, data and actions available to the {actingLabel} role.
      Actions you take are real and recorded under your name. Sandbox Spaces are
      unavailable until you return to {ownLabel}.
    </Alert>
  );
};
