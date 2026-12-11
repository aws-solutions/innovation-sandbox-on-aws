// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import {
  Alert,
  Box,
  Button,
  SpaceBetween,
} from "@cloudscape-design/components";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { useLocation } from "react-router";

/** A failed dynamic `import()`. Matches the Chromium, Safari and Firefox messages. */
export const isDynamicImportError = (error: unknown): boolean =>
  error instanceof Error &&
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
    error.message,
  );

interface PageErrorFallbackProps {
  error: unknown;
  onRetry: () => void;
}

const PageErrorFallback = ({ error, onRetry }: PageErrorFallbackProps) => {
  const importError = isDynamicImportError(error);
  return (
    <Box padding={{ vertical: "l" }}>
      <Alert type="error" header="This page couldn't be displayed">
        <SpaceBetween size="s">
          <Box variant="p">
            {importError
              ? "This page could not be loaded. Reload the page to try again."
              : "Something went wrong while displaying this page. Try again, or reload the page if the problem continues."}
          </Box>
          <SpaceBetween direction="horizontal" size="xs">
            {!importError && (
              <Button iconName="refresh" onClick={onRetry}>
                Try again
              </Button>
            )}
            <Button onClick={() => globalThis.location.reload()}>
              Reload page
            </Button>
          </SpaceBetween>
        </SpaceBetween>
      </Alert>
    </Box>
  );
};

interface PageErrorBoundaryProps {
  /** A change to this value clears a caught error. */
  resetKey: string;
  children: ReactNode;
}

interface PageErrorBoundaryState {
  resetKey: string;
  // Tracked separately because any value can be thrown, including null or undefined.
  hasError: boolean;
  error: unknown;
}

/**
 * Catches render-time errors in a page so the surrounding layout and navigation
 * stay usable. Event-handler and asynchronous errors are not caught here; they
 * surface through toasts and query error states.
 *
 * A class because React supports error boundaries only as class components.
 * The function-component alternative, a per-route `errorElement`, would mean
 * moving the route table into the data router.
 */
export class PageErrorBoundary extends Component<
  PageErrorBoundaryProps,
  PageErrorBoundaryState
> {
  state: PageErrorBoundaryState = {
    resetKey: this.props.resetKey,
    hasError: false,
    error: undefined,
  };

  // Clears the error before the new route renders, so an error it throws is kept.
  static getDerivedStateFromProps(
    props: PageErrorBoundaryProps,
    state: PageErrorBoundaryState,
  ): Partial<PageErrorBoundaryState> | null {
    return props.resetKey === state.resetKey
      ? null
      : { resetKey: props.resetKey, hasError: false, error: undefined };
  }

  static getDerivedStateFromError(
    error: unknown,
  ): Partial<PageErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("Page render failed", error, info.componentStack);
  }

  reset = () => {
    this.setState({ hasError: false, error: undefined });
  };

  render() {
    if (this.state.hasError) {
      return (
        <PageErrorFallback error={this.state.error} onRetry={this.reset} />
      );
    }
    return this.props.children;
  }
}

/** Resets the boundary on every navigation, including query-string changes. */
export const PageErrorBoundaryWithLocation = ({
  children,
}: {
  children: ReactNode;
}) => {
  const location = useLocation();
  return (
    <PageErrorBoundary resetKey={location.key}>{children}</PageErrorBoundary>
  );
};
