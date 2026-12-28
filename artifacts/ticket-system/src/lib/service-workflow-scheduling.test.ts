import assert from "node:assert/strict";
import { test } from "node:test";
import { getSchedulingPrefill } from "./service-workflow-scheduling";

test("reuses the Technician and available details from the latest cancelled or failed visit", () => {
  const prefill = getSchedulingPrefill(
    { fleetNum: null, reg: null, deviceId: null },
    [
      { cardNumber: 1, status: "cancelled", fieldAgentId: 7, scheduledAt: null, reg: "OLD-REG" },
      { cardNumber: 2, status: "visit_failed", fieldAgentId: 9, scheduledAt: null, fleetNum: "FLEET-9" },
      { cardNumber: 3, status: "scheduled", fieldAgentId: 11, scheduledAt: "2026-12-30T10:00:00.000Z", reg: "NEWER-REG" },
    ],
    "2026-12-28T13:00",
  );

  assert.equal(prefill.fieldAgentId, "9");
  assert.equal(prefill.fleetNum, "FLEET-9");
  assert.equal(prefill.reg, "OLD-REG");
  assert.equal(prefill.scheduledAt, "2026-12-28T13:00");
});

test("prefers parent Ticket values and keeps Technician and schedule editable as form values", () => {
  const prefill = getSchedulingPrefill(
    { scheduledAt: "2026-12-31T10:00:00.000Z", fleetNum: "TICKET-FLEET", reg: null },
    [{ cardNumber: 1, status: "cancelled", fieldAgentId: 7, scheduledAt: "2026-12-29T10:00:00.000Z", fleetNum: "CARD-FLEET", reg: "CARD-REG" }],
    "2026-12-28T13:00",
  );

  assert.equal(prefill.fieldAgentId, "7");
  assert.equal(prefill.scheduledAt, "2026-12-31T10:00:00.000Z");
  assert.equal(prefill.fleetNum, "TICKET-FLEET");
  assert.equal(prefill.reg, "CARD-REG");
});

test("Ticket 61's cancelled legacy visit prefills its previously assigned Technician", () => {
  const prefill = getSchedulingPrefill(
    {
      scheduledAt: null,
      fleetNum: null,
      reg: null,
      deviceId: null,
      deviceType: null,
      deviceCellNo: null,
      make: null,
      model: null,
      colour: null,
      vesaNum: null,
    },
    [{
      cardNumber: 1,
      status: "cancelled",
      fieldAgentId: 1,
      scheduledAt: null,
      fleetNum: null,
      reg: null,
      deviceId: null,
      deviceType: null,
      deviceCell: null,
      make: null,
      model: null,
      colour: null,
      vesa: null,
    }],
    "2026-12-28T13:00",
  );

  assert.equal(prefill.fieldAgentId, "1");
  assert.equal(prefill.fleetNum, "");
  assert.equal(prefill.reg, "");
});
