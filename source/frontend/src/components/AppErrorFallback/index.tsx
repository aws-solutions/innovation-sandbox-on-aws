// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import {
  Alert,
  Box,
  Button,
  SpaceBetween,
} from "@cloudscape-design/components";
import { useEffect } from "react";
import { useRouteError } from "react-router";

/**
 * Root route errorElement: a last-resort fallback for failures outside the page
 * boundary (for example in Authenticator or AppLayout). It uses only Cloudscape
 * primitives so it does not depend on the code that failed.
 */
export const AppErrorFallback = () => {
  const error = useRouteError();

  useEffect(() => {
    console.error("Application render failed", error);
  }, [error]);

  return (
    <Box padding="xxl">
      <Alert type="error" header="Innovation Sandbox couldn't be loaded">
        <SpaceBetween size="s">
          <Box variant="p">
            Something went wrong while loading the application. Reload the page
            to try again.
          </Box>
          <Box>
            <Button
              iconName="refresh"
              onClick={() => globalThis.location.reload()}
            >
              Reload page
            </Button>
          </Box>
        </SpaceBetween>
      </Alert>
    </Box>
  );
};
