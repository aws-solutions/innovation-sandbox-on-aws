// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { TextFilter } from "@cloudscape-design/components";
import createWrapper from "@cloudscape-design/components/test-utils/dom";
import { KeyCode } from "@cloudscape-design/test-utils-core/utils";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, test, vi } from "vitest";

import {
  FilterableColumnDefinition,
  FilterableTable,
  withFilteringDefaults,
} from "@amzn/innovation-sandbox-frontend/components/FilterableTable";

interface TestItem {
  id: string;
  name: string;
}

const items: TestItem[] = [
  { id: "1", name: "Alpha" },
  { id: "2", name: "Beta" },
  { id: "3", name: "Gamma" },
];

const columnDefinitions: FilterableColumnDefinition<TestItem>[] = [
  {
    id: "name",
    header: "Name",
    cell: (item) => item.name,
    sortingField: "name",
  },
];

const filteringProperties = [
  {
    key: "name",
    propertyLabel: "Name",
    groupValuesLabel: "Name values",
    operators: [":", "!:"],
  },
];

class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
window.ResizeObserver = ResizeObserver;

describe("FilterableTable", () => {
  test("locally paginates an eagerly loaded client collection", async () => {
    const user = userEvent.setup();

    render(
      <FilterableTable
        title="Client items"
        items={items}
        columnDefinitions={columnDefinitions}
        filteringProperties={filteringProperties}
        defaultPageSize={2}
        trackBy="id"
      />,
    );

    expect(screen.getByText("Alpha")).toBeVisible();
    expect(screen.getByText("Beta")).toBeVisible();
    expect(screen.queryByText("Gamma")).not.toBeInTheDocument();

    await user.click(
      createWrapper().findPagination()!.findNextPageButton().getElement(),
    );

    expect(screen.getByText("Gamma")).toBeVisible();
    expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
  });

  test("delegates pagination and page size in server mode", async () => {
    const onPageChange = vi.fn();
    const onPageSizeChange = vi.fn();
    const user = userEvent.setup();

    render(
      <FilterableTable
        collectionMode="server"
        title="Server items"
        items={[items[0]]}
        columnDefinitions={columnDefinitions}
        filter={
          <TextFilter
            filteringText=""
            filteringPlaceholder="Find server items"
            onChange={() => undefined}
          />
        }
        pageSize={20}
        pageSizeOptions={[
          { value: 20, label: "20 rows" },
          { value: 50, label: "50 rows" },
        ]}
        onPageSizeChange={onPageSizeChange}
        pagination={{
          currentPageIndex: 1,
          pagesCount: 1,
          openEnd: true,
          onChange: onPageChange,
          ariaLabels: {
            paginationLabel: "Custom server pagination",
          },
        }}
        counter="(1 loaded)"
        trackBy="id"
      />,
    );

    expect(screen.getByText("Alpha")).toBeVisible();
    expect(screen.getByPlaceholderText("Find server items")).toBeVisible();
    expect(screen.getByLabelText("Custom server pagination")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Next page" }),
    ).toBeInTheDocument();

    const table = createWrapper().findTable()!;
    await user.click(table.findPagination()!.findNextPageButton().getElement());
    expect(onPageChange).toHaveBeenCalledWith(2);

    const preferences = table.findCollectionPreferences()!;
    await user.click(preferences.findTriggerButton().getElement());
    const modal = preferences.findModal()!;
    const fiftyRows = modal
      .findPageSizePreference()!
      .findOptions()
      .find((option) =>
        option.findLabel().getElement().textContent?.includes("50 rows"),
      )!;
    await user.click(fiftyRows.findNativeInput().getElement());
    await user.click(modal.findConfirmButton()!.getElement());

    expect(onPageSizeChange).toHaveBeenCalledWith(50);
  });

  test("applies client defaults when switching from server mode", async () => {
    const { rerender } = render(
      <FilterableTable
        collectionMode="server"
        title="Items"
        items={items}
        columnDefinitions={columnDefinitions}
        pageSize={20}
        onPageSizeChange={() => undefined}
        trackBy="id"
      />,
    );

    rerender(
      <FilterableTable
        collectionMode="client"
        title="Items"
        items={items}
        columnDefinitions={columnDefinitions}
        filteringProperties={filteringProperties}
        defaultPageSize={1}
        defaultFilteringQuery={{
          tokens: [
            {
              propertyKey: "name",
              operator: "!:",
              value: "Beta",
            },
          ],
          operation: "and",
        }}
        trackBy="id"
      />,
    );

    await waitFor(() => expect(screen.getByText("(2/3)")).toBeVisible());
    expect(screen.getByText("Alpha")).toBeVisible();
    expect(screen.queryByText("Beta")).not.toBeInTheDocument();
    expect(screen.queryByText("Gamma")).not.toBeInTheDocument();
  });
});

function SelectableTable({
  pageScopedSelection,
  onSelectionChange,
  defaultPageSize,
}: {
  pageScopedSelection?: boolean;
  onSelectionChange: (selected: TestItem[]) => void;
  defaultPageSize?: number;
}) {
  const [selected, setSelected] = useState<TestItem[]>([]);
  return (
    <FilterableTable
      title="Selectable items"
      items={items}
      columnDefinitions={columnDefinitions}
      filteringProperties={filteringProperties}
      trackBy="id"
      selectionType="multi"
      selectedItems={selected}
      onSelectionChange={(next) => {
        setSelected(next);
        onSelectionChange(next);
      }}
      pageScopedSelection={pageScopedSelection}
      defaultPageSize={defaultPageSize}
    />
  );
}

const selectRow = (name: string) =>
  act(() => {
    const table = createWrapper().findTable()!;
    const rowIndex = table
      .findRows()
      .findIndex((row) => row.getElement().textContent?.includes(name));
    table.findRowSelectionArea(rowIndex + 1)!.click();
  });

const applyFreeTextFilter = (text: string) =>
  act(() => {
    const filter = createWrapper().findPropertyFilter()!;
    filter.setInputValue(text);
    filter.findNativeInput().keydown(KeyCode.enter);
  });

describe("FilterableTable page-scoped selection", () => {
  test("drops selected rows that a filter hides", async () => {
    const onSelectionChange = vi.fn();
    render(
      <SelectableTable
        pageScopedSelection
        onSelectionChange={onSelectionChange}
      />,
    );

    selectRow("Alpha");
    expect(onSelectionChange).toHaveBeenLastCalledWith([items[0]]);

    applyFreeTextFilter("Beta");
    await waitFor(() => expect(onSelectionChange).toHaveBeenLastCalledWith([]));

    selectRow("Beta");
    expect(onSelectionChange).toHaveBeenLastCalledWith([items[1]]);
  });

  test("drops selected rows on another page", async () => {
    const onSelectionChange = vi.fn();
    render(
      <SelectableTable
        pageScopedSelection
        defaultPageSize={2}
        onSelectionChange={onSelectionChange}
      />,
    );

    selectRow("Alpha");
    selectRow("Beta");
    expect(onSelectionChange).toHaveBeenLastCalledWith([items[0], items[1]]);

    act(() => {
      createWrapper().findPagination()!.findNextPageButton().click();
    });
    await waitFor(() => expect(onSelectionChange).toHaveBeenLastCalledWith([]));
  });

  test("keeps hidden selections when page scoping is off", async () => {
    const onSelectionChange = vi.fn();
    render(<SelectableTable onSelectionChange={onSelectionChange} />);

    selectRow("Alpha");
    applyFreeTextFilter("Beta");
    await waitFor(() =>
      expect(createWrapper().findTable()!.findRows()).toHaveLength(1),
    );
    selectRow("Beta");

    expect(onSelectionChange).toHaveBeenLastCalledWith([items[0], items[1]]);
  });
});

describe("FilterableTable initial sorting", () => {
  test("sorts rows by the initial sorting column and marks its header", () => {
    render(
      <FilterableTable
        title="Sorted items"
        items={[items[2], items[0], items[1]]}
        columnDefinitions={columnDefinitions}
        filteringProperties={filteringProperties}
        trackBy="id"
        initialSortingColumn={{ sortingField: "name" }}
      />,
    );

    const table = createWrapper().findTable()!;
    expect(table.findRows().map((row) => row.getElement().textContent)).toEqual(
      ["Alpha", "Beta", "Gamma"],
    );
    expect(table.findAscSortedColumn()).not.toBeNull();
  });
});

describe("FilterableTable accessible names", () => {
  test("names the selection checkboxes and pagination buttons", () => {
    render(
      <FilterableTable
        title="Named items"
        items={items}
        columnDefinitions={columnDefinitions}
        filteringProperties={filteringProperties}
        trackBy="id"
        selectionType="multi"
        selectedItems={[]}
        onSelectionChange={vi.fn()}
        getItemLabel={(item) => item.name}
        defaultPageSize={2}
      />,
    );

    expect(
      screen.getByRole("checkbox", { name: "Select all rows on this page" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Select Alpha" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Next page" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Previous page" }),
    ).toBeInTheDocument();
  });

  test("falls back to the trackBy value for row checkboxes", () => {
    render(
      <FilterableTable
        title="Named items"
        items={items}
        columnDefinitions={columnDefinitions}
        filteringProperties={filteringProperties}
        trackBy="id"
        selectionType="multi"
        selectedItems={[]}
        onSelectionChange={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("checkbox", { name: "Select 1" }),
    ).toBeInTheDocument();
  });
});

describe("FilterableTable keyboard navigation", () => {
  test.each([
    [true, "grid"],
    [false, "table"],
  ])("enableKeyboardNavigation=%s renders a %s", (enabled, role) => {
    render(
      <FilterableTable
        title="Keyboard items"
        items={items}
        columnDefinitions={columnDefinitions}
        filteringProperties={filteringProperties}
        trackBy="id"
        enableKeyboardNavigation={enabled}
      />,
    );

    expect(screen.getByRole(role)).toBeInTheDocument();
  });
});

describe("withFilteringDefaults", () => {
  test("fills the group label and text operators", () => {
    expect(
      withFilteringDefaults([{ key: "name", propertyLabel: "Name" }]),
    ).toEqual([
      {
        key: "name",
        propertyLabel: "Name",
        groupValuesLabel: "Name values",
        operators: ["=", "!=", ":", "!:"],
      },
    ]);
  });

  test("keeps the group label and operators a definition sets", () => {
    expect(
      withFilteringDefaults([
        {
          key: "awsAccountId",
          propertyLabel: "AWS Account",
          groupValuesLabel: "Account values",
          operators: ["=", "!="],
        },
      ]),
    ).toEqual([
      {
        key: "awsAccountId",
        propertyLabel: "AWS Account",
        groupValuesLabel: "Account values",
        operators: ["=", "!="],
      },
    ]);
  });
});
