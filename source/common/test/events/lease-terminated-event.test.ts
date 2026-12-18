// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, test } from "vitest";

import { PersistedMonitoredLeaseSchema } from "@amzn/innovation-sandbox-commons/data/lease/lease.js";
import { getLeaseTerminatedReason } from "@amzn/innovation-sandbox-commons/events/lease-terminated-event.js";
import { generateSchemaData } from "@amzn/innovation-sandbox-commons/test/generate-schema-data.js";

describe("getLeaseTerminatedReason", () => {
  test("returns UserTerminated reason payload for UserTerminated status", () => {
    const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
      status: "Active",
    });

    expect(getLeaseTerminatedReason("UserTerminated", lease)).toEqual({
      type: "UserTerminated",
      comment: "Terminated by user",
    });
  });

  test.each([
    ["the bill when no budget check total is given", undefined, 30],
    ["the budget check total when it is above the bill", 120, 120],
    ["the bill when it is above the budget check total", 10, 30],
  ])(
    "reports totalSpend as %s for BudgetExceeded status",
    (_case, budgetTotalSpend, expectedTotalSpend) => {
      const lease = generateSchemaData(PersistedMonitoredLeaseSchema, {
        status: "Active",
        maxSpend: 100,
        totalCostAccrued: 30,
      });

      expect(
        getLeaseTerminatedReason("BudgetExceeded", lease, budgetTotalSpend),
      ).toEqual({
        type: "BudgetExceeded",
        budget: 100,
        totalSpend: expectedTotalSpend,
      });
    },
  );

  describe("Expired", () => {
    const startDate = "2026-12-01T09:00:00.000Z";

    function expiredLease(props: {
      expirationDate?: string;
      leaseDurationInHours?: number;
    }) {
      return {
        ...generateSchemaData(PersistedMonitoredLeaseSchema, {
          status: "Active",
          startDate,
        }),
        expirationDate: props.expirationDate,
        leaseDurationInHours: props.leaseDurationInHours,
      };
    }

    test("reports the hours from the dates when no duration is stored", () => {
      const lease = expiredLease({
        expirationDate: "2026-12-03T09:00:00.000Z",
      });

      expect(getLeaseTerminatedReason("Expired", lease)).toEqual({
        type: "Expired",
        leaseDurationInHours: 48,
      });
    });

    test("reports the hours from the dates over an out-of-date stored duration", () => {
      const lease = expiredLease({
        expirationDate: "2026-12-04T09:00:00.000Z",
        leaseDurationInHours: 24,
      });

      expect(getLeaseTerminatedReason("Expired", lease)).toEqual({
        type: "Expired",
        leaseDurationInHours: 72,
      });
    });

    test("falls back to the stored duration when the expiration is not after the start", () => {
      const lease = expiredLease({
        expirationDate: startDate,
        leaseDurationInHours: 24,
      });

      expect(getLeaseTerminatedReason("Expired", lease)).toEqual({
        type: "Expired",
        leaseDurationInHours: 24,
      });
    });

    test("throws when neither the dates nor the stored value give a duration", () => {
      const lease = expiredLease({});

      expect(() => getLeaseTerminatedReason("Expired", lease)).toThrow(
        "Lease duration is expected to be defined for this flow.",
      );
    });
  });
});
