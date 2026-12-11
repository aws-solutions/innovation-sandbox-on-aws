// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isDynamicImportError,
  PageErrorBoundaryWithLocation,
} from "@amzn/innovation-sandbox-frontend/components/PageErrorBoundary";

const RAW_MESSAGE = "secret internal detail: cannot read properties of null";

let shouldThrow = true;
let thrownError: unknown = new Error(RAW_MESSAGE);

const Page = () => {
  if (shouldThrow) {
    throw thrownError;
  }
  return <div>Page content</div>;
};

const Navigator = () => {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate("/other?tab=2")}>
      Navigate
    </button>
  );
};

const renderBoundary = () =>
  render(
    <MemoryRouter initialEntries={["/page"]}>
      <nav>Side navigation</nav>
      <Navigator />
      <PageErrorBoundaryWithLocation>
        <Page />
      </PageErrorBoundaryWithLocation>
    </MemoryRouter>,
  );

describe("PageErrorBoundary", () => {
  beforeEach(() => {
    shouldThrow = true;
    thrownError = new Error(RAW_MESSAGE);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows the fallback and keeps the surrounding layout", () => {
    renderBoundary();

    expect(
      screen.getByText("This page couldn't be displayed"),
    ).toBeInTheDocument();
    expect(screen.getByText("Side navigation")).toBeInTheDocument();
  });

  it("does not display the raw exception text", () => {
    renderBoundary();

    expect(screen.queryByText(new RegExp(RAW_MESSAGE))).not.toBeInTheDocument();
  });

  it("logs the error with the component stack", () => {
    renderBoundary();

    expect(console.error).toHaveBeenCalledWith(
      "Page render failed",
      thrownError,
      expect.any(String),
    );
  });

  it("re-renders the page when Try again is clicked", async () => {
    renderBoundary();
    shouldThrow = false;

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(screen.getByText("Page content")).toBeInTheDocument();
  });

  it("clears the error when the location changes", async () => {
    renderBoundary();
    shouldThrow = false;

    await userEvent.click(screen.getByRole("button", { name: "Navigate" }));

    expect(screen.getByText("Page content")).toBeInTheDocument();
  });

  it.each([null, undefined, false])(
    "shows the fallback when %s is thrown",
    (value) => {
      thrownError = value;
      renderBoundary();

      expect(
        screen.getByText("This page couldn't be displayed"),
      ).toBeInTheDocument();
      expect(screen.getByText("Side navigation")).toBeInTheDocument();
    },
  );

  it("catches an error from a newly visited route once", async () => {
    const FailsOnOther = () => {
      if (useLocation().pathname === "/other") {
        throw new Error(RAW_MESSAGE);
      }
      return <div>Page content</div>;
    };
    render(
      <MemoryRouter initialEntries={["/page"]}>
        <Navigator />
        <PageErrorBoundaryWithLocation>
          <FailsOnOther />
        </PageErrorBoundaryWithLocation>
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Navigate" }));

    expect(
      screen.getByText("This page couldn't be displayed"),
    ).toBeInTheDocument();
    const caught = vi
      .mocked(console.error)
      .mock.calls.filter(([message]) => message === "Page render failed");
    expect(caught).toHaveLength(1);
  });

  it("offers only Reload page when a dynamic import fails", () => {
    thrownError = new TypeError(
      "Failed to fetch dynamically imported module: /assets/SandboxSpaces.js",
    );
    renderBoundary();

    expect(
      screen.getByRole("button", { name: "Reload page" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "This page could not be loaded. Reload the page to try again.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Try again" }),
    ).not.toBeInTheDocument();
  });
});

describe("isDynamicImportError", () => {
  it.each([
    ["Chromium", "Failed to fetch dynamically imported module: /a.js"],
    ["Safari", "Importing a module script failed."],
    ["Firefox", "error loading dynamically imported module: /a.js"],
  ])("detects the %s message", (_browser, message) => {
    expect(isDynamicImportError(new TypeError(message))).toBe(true);
  });

  it.each([
    new TypeError("x is undefined"),
    null,
    "Importing a module script failed",
  ])("does not match %s", (value) => {
    expect(isDynamicImportError(value)).toBe(false);
  });
});
