// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import {
  OptionalItem,
  PaginatedQueryResult,
  SingleItemResult,
} from "@amzn/innovation-sandbox-commons/data/common-types.js";
import type { PersistedPermissionSetCacheItem } from "@amzn/innovation-sandbox-commons/data/permission-set/permission-set.js";
import type {
  GroupAssignmentInput,
  PersistedAssignment,
  PersistedGroupAssignment,
  PersistedGroupMembershipCache,
  PersistedPrincipalCacheItem,
  PersistedUserAssignment,
  UserAssignmentInput,
} from "@amzn/innovation-sandbox-commons/data/principal/principal.js";
import type { PrincipalType } from "@amzn/innovation-sandbox-shared/types/principal.js";

export interface DeleteAssignmentProps {
  principalId: string;
  principalType: PrincipalType;
  sk: string;
  expectedLastEditTime?: string;
  expectedState?: Pick<PersistedAssignment, "meta">;
}

export interface FindAssignmentProps {
  principalId: string;
  principalType: PrincipalType;
  leaseId: string;
  permissionSetArn?: string;
  builtInPermissionSetArn?: string;
}

export abstract class PrincipalStore {
  abstract saveAssignmentState(
    next: PersistedAssignment,
    previous?: PersistedAssignment,
  ): Promise<PersistedAssignment>;

  abstract getMatchingAssignmentRows(
    props: FindAssignmentProps,
  ): Promise<PersistedAssignment[]>;

  abstract getCleanupAssignments(
    accountId: string,
    currentLeaseId?: string,
  ): Promise<PersistedAssignment[]>;

  abstract hasRemainingCleanupAssignments(
    accountId: string,
    currentLeaseId?: string,
  ): Promise<boolean>;

  /**
   * @deprecated Assignment identity now includes the permission set. Use
   * {@link findAssignment} or {@link getAssignmentsForPrincipalAndLease}.
   */
  abstract getUserAssignment(
    userId: string,
    leaseId: string,
  ): Promise<SingleItemResult<PersistedUserAssignment>>;

  /**
   * @deprecated Assignment identity now includes the permission set. Use
   * {@link findAssignment} or {@link getAssignmentsForPrincipalAndLease}.
   */
  abstract getGroupAssignment(
    groupId: string,
    leaseId: string,
  ): Promise<SingleItemResult<PersistedGroupAssignment>>;

  abstract getAssignmentsForPrincipalAndLease(props: {
    principalId: string;
    principalType: PrincipalType;
    leaseId: string;
  }): Promise<PersistedAssignment[]>;

  abstract findAssignment(
    props: FindAssignmentProps,
  ): Promise<PersistedAssignment | undefined>;

  abstract deleteAssignment(props: DeleteAssignmentProps): Promise<boolean>;

  abstract getAssignmentsForLease(props: {
    /** Read every page, including pages containing only inactive assignments. */
    allPages?: boolean;
    leaseId: string;
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedAssignment>>;

  abstract getDirectAssignmentsForUser(props: {
    userId: string;
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedUserAssignment>>;

  abstract getGroupMembershipCache(
    userId: string,
  ): Promise<SingleItemResult<PersistedGroupMembershipCache>>;

  abstract putGroupMembershipCache(
    cache: PersistedGroupMembershipCache,
  ): Promise<void>;

  /**
   * @deprecated Deletes only the legacy lease key. Use {@link deleteAssignment}
   * with the stored sort key for an assignment found during cleanup.
   */
  abstract deleteUserAssignment(
    userId: string,
    leaseId: string,
  ): Promise<OptionalItem>;

  /**
   * @deprecated Deletes only the legacy lease key. Use {@link deleteAssignment}
   * with the stored sort key for an assignment found during cleanup.
   */
  abstract deleteGroupAssignment(
    groupId: string,
    leaseId: string,
  ): Promise<OptionalItem>;

  abstract batchPutAssignments(
    assignments: (UserAssignmentInput | GroupAssignmentInput)[],
  ): Promise<void>;

  abstract getAllGroupAssignmentKeys(): Promise<
    { groupId: string; leaseId: string; sk: string }[]
  >;

  abstract batchGetGroupAssignments(
    keys: { groupId: string; sk: string }[],
  ): Promise<PersistedGroupAssignment[]>;

  abstract batchPutCacheItems(
    items: PersistedPrincipalCacheItem[],
  ): Promise<void>;

  abstract getCacheItems(props: {
    type?: PrincipalType;
  }): Promise<PersistedPrincipalCacheItem[]>;

  abstract batchGetCacheItems(
    keys: { principalId: string; principalType: PrincipalType }[],
  ): Promise<PersistedPrincipalCacheItem[]>;

  abstract batchDeleteCacheItemsBySk(sks: string[]): Promise<void>;

  abstract batchPutPermissionSetCacheItems(
    items: PersistedPermissionSetCacheItem[],
  ): Promise<void>;

  abstract getPermissionSetCacheItem(
    permissionSetId: string,
  ): Promise<PersistedPermissionSetCacheItem | undefined>;

  abstract getPermissionSetCacheItems(props?: {
    consistentRead?: boolean;
  }): Promise<PersistedPermissionSetCacheItem[]>;

  abstract batchDeletePermissionSetCacheItemsBySk(sks: string[]): Promise<void>;

  abstract listAllAssignments(props: {
    pageIdentifier?: string;
    pageSize?: number;
  }): Promise<PaginatedQueryResult<PersistedAssignment>>;
}
