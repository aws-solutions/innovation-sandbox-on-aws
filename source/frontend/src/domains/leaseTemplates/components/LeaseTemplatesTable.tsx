// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import {
  Box,
  Button,
  ButtonDropdown,
  Modal,
  SpaceBetween,
  StatusIndicator,
  TextContent,
} from "@cloudscape-design/components";
import { DateTime, Duration } from "luxon";
import { useEffect, useState } from "react";

import { BlueprintName } from "@amzn/innovation-sandbox-frontend/components/BlueprintName";
import { ErrorPanel } from "@amzn/innovation-sandbox-frontend/components/ErrorPanel";
import {
  FEATURE_STATUS_MIN_WIDTH,
  FeatureStatusIndicator,
} from "@amzn/innovation-sandbox-frontend/components/FeatureStatusIndicator";
import {
  FilterableColumnDefinition,
  FilterableTable,
  withFilteringDefaults,
} from "@amzn/innovation-sandbox-frontend/components/FilterableTable";
import { TextLink } from "@amzn/innovation-sandbox-frontend/components/TextLink";
import { showSuccessToast } from "@amzn/innovation-sandbox-frontend/components/Toast";
import { VisibilityIndicator } from "@amzn/innovation-sandbox-frontend/domains/leaseTemplates/components/VisibilityIndicator";
import {
  useDeleteLeaseTemplates,
  useGetLeaseTemplates,
} from "@amzn/innovation-sandbox-frontend/domains/leaseTemplates/hooks";
import { LeaseTemplateView } from "@amzn/innovation-sandbox-frontend/domains/leaseTemplates/model";
import { useGetConfigurations } from "@amzn/innovation-sandbox-frontend/domains/settings/hooks";
import { createDateSortingComparator } from "@amzn/innovation-sandbox-frontend/helpers/date-sorting-comparator";
import { formatCurrency } from "@amzn/innovation-sandbox-frontend/helpers/util";

const NameCell = ({ item }: { item: LeaseTemplateView }) => (
  <>
    <Box>
      <TextLink to={`/lease_templates/${item.uuid}`}>{item.name}</TextLink>
    </Box>
    <Box>
      <small data-break-spaces>{item.description}</small>
    </Box>
  </>
);

const MaxSpendCell = ({ item }: { item: LeaseTemplateView }) => (
  <>
    {item.maxSpend ? (
      formatCurrency(item.maxSpend)
    ) : (
      <StatusIndicator type="info">No max budget</StatusIndicator>
    )}
  </>
);

const ExpiryCell = ({ item }: { item: LeaseTemplateView }) => (
  <>
    {item.leaseDurationInHours ? (
      `after ${Duration.fromObject({ hours: item.leaseDurationInHours }).toHuman()}`
    ) : (
      <StatusIndicator type="info">No expiry</StatusIndicator>
    )}
  </>
);

const CostReportCell = ({ item }: { item: LeaseTemplateView }) => {
  return item.costReportGroup ? (
    <span>{item.costReportGroup}</span>
  ) : (
    <StatusIndicator type="info">Not assigned</StatusIndicator>
  );
};

const FILTERING_PROPERTIES = withFilteringDefaults([
  { key: "name", propertyLabel: "Name" },
  { key: "uuid", propertyLabel: "Template ID" },
  { key: "description", propertyLabel: "Description", operators: [":", "!:"] },
  { key: "createdBy", propertyLabel: "Created by" },
  { key: "blueprintName", propertyLabel: "Blueprint" },
  { key: "costReportGroup", propertyLabel: "Cost Report Group" },
  { key: "visibility", propertyLabel: "Visibility" },
]);

const buildColumnDefinitions = ({
  leaseSharingEnabled,
  sandboxSpacesEnabled,
}: {
  leaseSharingEnabled: boolean;
  sandboxSpacesEnabled: boolean;
}): FilterableColumnDefinition<LeaseTemplateView>[] => [
  {
    id: "name",
    header: "Name",
    sortingField: "name",
    cell: (item: LeaseTemplateView) => <NameCell item={item} />,
  },
  {
    id: "createdBy",
    header: "Created by",
    sortingField: "createdBy",
    cell: (item: LeaseTemplateView) => item.createdBy,
  },
  {
    id: "blueprint",
    header: "Blueprint",
    sortingField: "blueprintName",
    cell: (item: LeaseTemplateView) => (
      <BlueprintName blueprintName={item.blueprintName} />
    ),
  },
  {
    id: "costReportGroup",
    header: "Cost Report Group",
    sortingField: "costReportGroup",
    cell: (item: LeaseTemplateView) => <CostReportCell item={item} />,
  },
  {
    id: "visibility",
    header: "Visibility",
    sortingField: "visibility",
    cell: (item: LeaseTemplateView) => <VisibilityIndicator item={item} />,
  },
  {
    id: "allowOwnerToShareLease",
    minWidth: FEATURE_STATUS_MIN_WIDTH,
    header: "Sharing",
    sortingField: "allowOwnerToShareLease",
    cell: (item: LeaseTemplateView) => (
      <FeatureStatusIndicator
        featureName="Lease sharing"
        enabled={item.allowOwnerToShareLease}
        globallyEnabled={leaseSharingEnabled}
      />
    ),
  },
  {
    id: "sandboxSpaces",
    minWidth: FEATURE_STATUS_MIN_WIDTH,
    header: "Sandbox Spaces",
    sortingField: "sandboxSpacesEnabled",
    cell: (item: LeaseTemplateView) => (
      <FeatureStatusIndicator
        featureName="Sandbox Spaces"
        enabled={item.sandboxSpacesEnabled}
        globallyEnabled={sandboxSpacesEnabled}
      />
    ),
  },
  {
    id: "maxSpend",
    header: "Max Budget",
    sortingField: "maxSpend",
    cell: (item: LeaseTemplateView) => <MaxSpendCell item={item} />,
  },
  {
    id: "leaseDurationInHours",
    header: "Expiry",
    sortingField: "leaseDurationInHours",
    cell: (item: LeaseTemplateView) => <ExpiryCell item={item} />,
  },
  {
    id: "meta.lastEditTime",
    header: "Last Updated",
    sortingComparator: createDateSortingComparator<LeaseTemplateView>(
      (a) => a.meta?.lastEditTime,
    ),
    cell: (item: LeaseTemplateView) =>
      item.meta?.lastEditTime
        ? DateTime.fromISO(item.meta.lastEditTime).toRelative()
        : "",
  },
];

const deleteConfirmationText = (count: number) => {
  if (count === 0) {
    return "The selected lease templates are no longer listed. Close this dialog and select them again.";
  }
  return count === 1
    ? "Are you sure you want to remove 1 lease template?"
    : `Are you sure you want to remove ${count} lease templates?`;
};

export const LeaseTemplatesTable = () => {
  // get lease templates using react query hook
  const {
    data: leaseTemplates,
    isFetching,
    isError,
    refetch,
    error: getError,
  } = useGetLeaseTemplates();
  const { data: config } = useGetConfigurations();
  const columnDefinitions = buildColumnDefinitions({
    leaseSharingEnabled: !!config?.leases.leaseSharingEnabled,
    sandboxSpacesEnabled: !!config?.agent.sandboxSpacesEnabled,
  });

  // selected items state
  const [selectedItems, setSelectedItems] = useState<LeaseTemplateView[]>([]);

  // state to show/hide delete modal dialog
  const [isDeleteModalVisible, setDeleteModalVisible] = useState(false);
  const [showDeleteError, setShowDeleteError] = useState(false);

  // hook to delete lease templates
  const {
    mutateAsync: deleteLeaseTemplates,
    isPending: isDeleting,
    isError: isDeleteError,
    error: deleteError,
  } = useDeleteLeaseTemplates();

  // hide error message when displaying modal
  useEffect(() => {
    setShowDeleteError(false);
  }, [isDeleteModalVisible]);

  // show modal error message if error occurred during delete
  useEffect(() => {
    setShowDeleteError(isDeleteError);
  }, [isDeleteError]);

  // delete lease templates using above hook when confirming in modal dialog
  const handleDelete = async () => {
    const selectedIds = selectedItems.map((x) => x.uuid);
    // A refresh can clear the selection while the modal is open.
    if (selectedIds.length === 0) {
      return;
    }
    try {
      await deleteLeaseTemplates(selectedIds);
    } catch {
      return;
    }
    setSelectedItems([]);
    setDeleteModalVisible(false);
    showSuccessToast("Lease template(s) deleted.");
  };

  if (isError) {
    return (
      <ErrorPanel
        retry={refetch}
        description="Could not load lease templates. Please try again."
        error={getError}
      />
    );
  }

  return (
    <>
      <FilterableTable<LeaseTemplateView>
        title="Lease Templates"
        trackBy="uuid"
        columnDefinitions={columnDefinitions}
        initialSortingColumn={{ sortingField: "name" }}
        getItemLabel={(template) => template.name}
        filteringProperties={FILTERING_PROPERTIES}
        items={leaseTemplates ?? []}
        loading={isFetching}
        loadingText="Loading lease templates..."
        selectionType="multi"
        pageScopedSelection
        selectedItems={selectedItems}
        onSelectionChange={setSelectedItems}
        onRefresh={() => refetch()}
        refreshAriaLabel="Refresh lease templates"
        headerActions={
          <ButtonDropdown
            disabled={selectedItems.length === 0}
            items={[{ text: "Delete", id: "delete" }]}
            onItemClick={({ detail }) => {
              if (detail.id === "delete") {
                setDeleteModalVisible(true);
              }
            }}
          >
            Actions
          </ButtonDropdown>
        }
      />

      <Modal
        visible={isDeleteModalVisible}
        header="Remove lease templates"
        closeAriaLabel="Close"
        onDismiss={() => setDeleteModalVisible(false)}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                variant="link"
                onClick={() => setDeleteModalVisible(false)}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={handleDelete}
                disabled={selectedItems.length === 0}
                loading={isDeleting}
              >
                Delete
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <TextContent>
            {deleteConfirmationText(selectedItems.length)}
          </TextContent>

          {showDeleteError && (
            <ErrorPanel
              description="An error occurred. Please try again."
              error={deleteError as Error}
            />
          )}
        </SpaceBetween>
      </Modal>
    </>
  );
};
