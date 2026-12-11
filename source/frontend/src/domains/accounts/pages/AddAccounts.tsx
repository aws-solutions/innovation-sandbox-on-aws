// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { Alert, Button, Header } from "@cloudscape-design/components";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { useAppLayoutContext } from "@amzn/innovation-sandbox-frontend/components/AppLayout/AppLayoutContext";
import { ContentLayout } from "@amzn/innovation-sandbox-frontend/components/ContentLayout";
import {
  FilterableColumnDefinition,
  FilterableTable,
  withFilteringDefaults,
} from "@amzn/innovation-sandbox-frontend/components/FilterableTable";
import { InfoLink } from "@amzn/innovation-sandbox-frontend/components/InfoLink";
import { Markdown } from "@amzn/innovation-sandbox-frontend/components/Markdown";
import { BatchActionReview } from "@amzn/innovation-sandbox-frontend/components/MultiSelectTableActionReview";
import {
  showErrorToast,
  showSuccessToast,
} from "@amzn/innovation-sandbox-frontend/components/Toast";
import {
  useAddAccount,
  useGetUnregisteredAccounts,
} from "@amzn/innovation-sandbox-frontend/domains/accounts/hooks";
import { UnregisteredAccountView } from "@amzn/innovation-sandbox-frontend/domains/accounts/model";
import { useBreadcrumb } from "@amzn/innovation-sandbox-frontend/hooks/useBreadcrumb";
import { useModal } from "@amzn/innovation-sandbox-frontend/hooks/useModal";

const FILTERING_PROPERTIES = withFilteringDefaults([
  { key: "Id", propertyLabel: "AWS Account ID" },
  { key: "Email", propertyLabel: "Email" },
  { key: "Name", propertyLabel: "Name" },
]);

export const AddAccounts = () => {
  const { setTools } = useAppLayoutContext();
  const setBreadcrumb = useBreadcrumb();
  const queryClient = useQueryClient();
  const {
    data: unregisteredAccounts,
    isLoading: getUnregisteredAccountsIsLoading,
    isFetching: getUnregisteredAccountsIsFetching,
    refetch,
  } = useGetUnregisteredAccounts();

  const { mutateAsync: addAccount } = useAddAccount({ skipInvalidation: true });

  const [selectedAccounts, setSelectedAccounts] = useState<
    UnregisteredAccountView[]
  >([]);

  const { showModal } = useModal();

  useEffect(() => {
    setBreadcrumb([
      { text: "Home", href: "/" },
      { text: "Accounts", href: "/accounts" },
      { text: "Add Accounts", href: "/accounts/new" },
    ]);
    setTools(<Markdown file="add-accounts" />);
  }, []);

  const deselectAccount = (accountId: string) =>
    setSelectedAccounts((prev) => prev.filter((a) => a.Id !== accountId));

  const showRegisterModal = () =>
    showModal({
      header: "Review Accounts to Register",
      content: (
        <BatchActionReview
          items={selectedAccounts}
          description={`${selectedAccounts.length} account(s) will be added to the account pool`}
          columnDefinitions={columnDefinitions}
          identifierKey="Id"
          sequential
          footer={
            <Alert type="warning" header="Warning">
              The accounts listed above will be nuked meaning all resources in
              the account will be deleted permanently.
              <br />
              This action cannot be undone!
            </Alert>
          }
          onSubmit={async (account: UnregisteredAccountView) => {
            await addAccount(account.Id);
            deselectAccount(account.Id);
          }}
          onSuccess={() => {
            // Invalidate both queries after all submissions complete
            queryClient.invalidateQueries({
              queryKey: ["accounts"],
              refetchType: "all",
            });
            queryClient.invalidateQueries({
              queryKey: ["unregisteredAccounts"],
              refetchType: "all",
            });
            showSuccessToast(
              "Accounts were successfully registered with the solution and are now in cleanup.",
            );
          }}
          onError={() =>
            showErrorToast(
              "One or more accounts failed to register, try resubmitting registration.",
              "Failed to register accounts",
            )
          }
        />
      ),
      size: "max",
    });

  const columnDefinitions: FilterableColumnDefinition<UnregisteredAccountView>[] =
    [
      {
        cell: (account: UnregisteredAccountView) => account.Id,
        header: "AWS Account ID",
        id: "Id",
      },
      {
        cell: (account: UnregisteredAccountView) => account.Email,
        header: "Email",
        id: "Email",
      },
      {
        cell: (account: UnregisteredAccountView) => account.Name,
        header: "Name",
        id: "Name",
      },
    ];

  return (
    <ContentLayout
      disablePadding
      header={
        <Header
          variant="h1"
          info={<InfoLink markdown="add-accounts" />}
          description="Select accounts to register with the solution"
        >
          Add Accounts
        </Header>
      }
    >
      <FilterableTable<UnregisteredAccountView>
        title="Unregistered Accounts"
        trackBy="Id"
        columnDefinitions={columnDefinitions}
        filteringProperties={FILTERING_PROPERTIES}
        items={unregisteredAccounts ?? []}
        loading={getUnregisteredAccountsIsFetching}
        loadingText="Loading unregistered accounts..."
        selectionType="multi"
        pageScopedSelection
        getItemLabel={(account) => account.Id}
        enableKeyboardNavigation
        selectedItems={selectedAccounts}
        onSelectionChange={setSelectedAccounts}
        onRefresh={() => refetch()}
        refreshAriaLabel="Refresh unregistered accounts"
        refreshDisabled={getUnregisteredAccountsIsLoading}
        headerActions={
          <Button
            variant="primary"
            onClick={showRegisterModal}
            disabled={selectedAccounts.length === 0}
          >
            Register
          </Button>
        }
      />
    </ContentLayout>
  );
};
