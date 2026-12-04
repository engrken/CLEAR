import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveCollectibleArrearsAmounts,
  resolvePenaltyArrearsAmounts,
} from "../lib/arrears-reconciliation.ts";

test("uses the stored penalty assessment and derives paid/credited from the live balance", () => {
  const result = resolvePenaltyArrearsAmounts({
    assessedAmount: "500.00",
    fineAmount: "300.00",
    hoursLate: 2,
    ratePerHour: 250,
    settlementAmounts: [200],
  });
  assert.equal(result.assessedAmount, 500);
  assert.equal(result.settledAmount, 200);
  assert.equal(result.outstandingAmount, 300);
  assert.equal(result.basisStatus, "VERIFIED");
});

test("reconstructs a legacy penalty from append-only settlement events", () => {
  const result = resolvePenaltyArrearsAmounts({
    assessedAmount: null,
    fineAmount: 300,
    hoursLate: 0,
    ratePerHour: 0,
    settlementAmounts: [250, -50, 0],
  });
  assert.equal(result.assessedAmount, 500);
  assert.equal(result.settledAmount, 200);
  assert.equal(result.basisStatus, "VERIFIED");
});

test("uses hours multiplied by rate only when no stored assessment or event evidence exists", () => {
  const result = resolvePenaltyArrearsAmounts({
    assessedAmount: null,
    fineAmount: 50,
    hoursLate: 2,
    ratePerHour: 100,
    settlementAmounts: [],
  });
  assert.equal(result.assessedAmount, 200);
  assert.equal(result.settledAmount, 150);
  assert.equal(result.basisStatus, "VERIFIED");
});

test("does not guess a legacy flat late fee without a stored assessment or event evidence", () => {
  const result = resolvePenaltyArrearsAmounts({
    assessedAmount: null,
    fineAmount: 300,
    hoursLate: 0,
    ratePerHour: 0,
    settlementAmounts: [],
  });
  assert.equal(result.assessedAmount, null);
  assert.equal(result.settledAmount, null);
  assert.equal(result.outstandingAmount, 300);
  assert.equal(result.basisStatus, "INCOMPLETE");
});

test("flags disagreement between the penalty live balance and settlement event total", () => {
  const result = resolvePenaltyArrearsAmounts({
    assessedAmount: 500,
    fineAmount: 250,
    hoursLate: 2,
    ratePerHour: 250,
    settlementAmounts: [200],
  });
  assert.equal(result.assessedAmount, 500);
  assert.equal(result.settledAmount, 250);
  assert.equal(result.basisStatus, "REVIEW");
  assert.match(result.note || "", /does not agree/);
});

test("flags invalid settlement event amounts even when the stored penalty assessment exists", () => {
  const result = resolvePenaltyArrearsAmounts({
    assessedAmount: 500,
    fineAmount: 300,
    hoursLate: 2,
    ratePerHour: 250,
    settlementAmounts: ["invalid"],
  });
  assert.equal(result.assessedAmount, 500);
  assert.equal(result.settledAmount, 200);
  assert.equal(result.basisStatus, "REVIEW");
  assert.match(result.note || "", /invalid amount/);
});

test("derives collectible assessed and settled values from the matching original fee", () => {
  const result = resolveCollectibleArrearsAmounts("800.00", "300.00");
  assert.equal(result.assessedAmount, 800);
  assert.equal(result.settledAmount, 500);
  assert.equal(result.outstandingAmount, 300);
  assert.equal(result.basisStatus, "VERIFIED");
});

test("keeps collectible outstanding visible when its original fee configuration is missing", () => {
  const result = resolveCollectibleArrearsAmounts(null, "125.00");
  assert.equal(result.assessedAmount, null);
  assert.equal(result.settledAmount, null);
  assert.equal(result.outstandingAmount, 125);
  assert.equal(result.basisStatus, "INCOMPLETE");
});

test("flags a collectible balance greater than its configured assessment", () => {
  const result = resolveCollectibleArrearsAmounts("200.00", "250.00");
  assert.equal(result.assessedAmount, null);
  assert.equal(result.outstandingAmount, 250);
  assert.equal(result.basisStatus, "INCOMPLETE");
});
