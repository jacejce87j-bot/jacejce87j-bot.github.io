export type SchedulingPrefillTicket = {
  scheduledAt?: string | null;
  fleetNum?: string | null;
  reg?: string | null;
  deviceId?: string | null;
  deviceType?: string | null;
  deviceCellNo?: string | null;
  trackingImei?: string | null;
  trackingType?: string | null;
  trackingCellNum?: string | null;
  make?: string | null;
  model?: string | null;
  colour?: string | null;
  vesaNum?: string | null;
};

export type SchedulingPrefillCard = {
  cardNumber: number;
  status: string;
  fieldAgentId: number | null;
  scheduledAt: string | null;
  fleetNum?: string | null;
  reg?: string | null;
  deviceId?: string | null;
  deviceType?: string | null;
  deviceCell?: string | null;
  trackingImei?: string | null;
  trackingType?: string | null;
  trackingCellNum?: string | null;
  make?: string | null;
  model?: string | null;
  colour?: string | null;
  vesa?: string | null;
};

export type SchedulingPrefill = {
  fieldAgentId: string;
  scheduledAt: string;
  fleetNum: string;
  reg: string;
  deviceId: string;
  deviceType: string;
  deviceCell: string;
  trackingImei: string;
  trackingType: string;
  trackingCellNum: string;
  make: string;
  model: string;
  colour: string;
  vesa: string;
};

export function getSchedulingPrefill(
  ticket: SchedulingPrefillTicket,
  jobCards: SchedulingPrefillCard[],
  defaultScheduledAt: string,
): SchedulingPrefill {
  const previousCards = jobCards
    .filter((card) => card.status === "cancelled" || card.status === "visit_failed")
    .sort((left, right) => right.cardNumber - left.cardNumber);
  const priorValue = (key: keyof SchedulingPrefillCard) =>
    previousCards
      .map((card) => card[key])
      .find((value): value is string => typeof value === "string" && value.trim().length > 0) ?? "";
  const value = (current: string | null | undefined, previousKey: keyof SchedulingPrefillCard) =>
    current?.trim() ? current : priorValue(previousKey);

  const previousTechnician = previousCards.find((card) => card.fieldAgentId !== null)?.fieldAgentId;
  const scheduledAt = ticket.scheduledAt?.trim()
    ? ticket.scheduledAt
    : previousCards.find((card) => card.scheduledAt)?.scheduledAt ?? defaultScheduledAt;

  return {
    fieldAgentId: previousTechnician == null ? "" : String(previousTechnician),
    scheduledAt,
    fleetNum: value(ticket.fleetNum, "fleetNum"),
    reg: value(ticket.reg, "reg"),
    deviceId: value(ticket.deviceId, "deviceId"),
    deviceType: value(ticket.deviceType, "deviceType"),
    deviceCell: value(ticket.deviceCellNo, "deviceCell"),
    trackingImei: value(ticket.trackingImei, "trackingImei"),
    trackingType: value(ticket.trackingType, "trackingType"),
    trackingCellNum: value(ticket.trackingCellNum, "trackingCellNum"),
    make: value(ticket.make, "make"),
    model: value(ticket.model, "model"),
    colour: value(ticket.colour, "colour"),
    vesa: value(ticket.vesaNum, "vesa"),
  };
}
