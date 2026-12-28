import { describe, expect, it } from "vitest";
import { EMPTY_TRIP_FORM, type TripFormValues } from "@/features/routes/tripForm.schema";
import { tripDraftSchema, type TripDraft } from "@/features/tripParse/tripParse.schema";
import { applyTripDraft, hasTripDraftValues } from "@/features/tripParse/tripDraft";

const DENVER = { label: "Denver, CO", lat: 39.74, lon: -104.99, timezone: "America/Denver" };
const EMPTY_DRAFT: TripDraft = {
  origin: null,
  destination: null,
  departure_local: null,
  load_weight_lb: null,
  interval_miles: null,
  apply_hos_breaks: null,
  notes: [],
  model: "m",
};
const FILLED_FORM: TripFormValues = {
  origin: DENVER,
  destination: { label: "Old place", lat: 1, lon: 1 },
  departure_local: "2026-12-29T06:00",
  load_weight_lb: 10_000,
  interval_miles: 50,
  apply_hos_breaks: true,
  demo_storm_mode: true,
};

describe("applyTripDraft", () => {
  it("fills stated values and keeps the departure as a raw wall clock", () => {
    const values = applyTripDraft(
      {
        ...EMPTY_DRAFT,
        origin: DENVER,
        departure_local: "2026-12-30T06:00",
        load_weight_lb: 0,
        interval_miles: 10,
        apply_hos_breaks: false,
      },
      FILLED_FORM,
    );
    expect(values.origin).toEqual(DENVER);
    expect(values.departure_local).toBe("2026-12-30T06:00");
    expect(values.load_weight_lb).toBe(0);
    expect(values.interval_miles).toBe(10);
    expect(values.apply_hos_breaks).toBe(false);
  });

  it("blanks unstated trip details but keeps the option toggles", () => {
    const values = applyTripDraft({ ...EMPTY_DRAFT, origin: DENVER }, FILLED_FORM);
    expect(values.destination).toEqual(EMPTY_TRIP_FORM.destination);
    expect(values.departure_local).toBe("");
    expect(values.load_weight_lb).toBeNull();
    expect(values.interval_miles).toBe(50);
    expect(values.demo_storm_mode).toBe(true);
  });
});

describe("hasTripDraftValues", () => {
  it("treats zero weight and false as stated values", () => {
    expect(hasTripDraftValues(EMPTY_DRAFT)).toBe(false);
    expect(hasTripDraftValues({ ...EMPTY_DRAFT, load_weight_lb: 0 })).toBe(true);
    expect(hasTripDraftValues({ ...EMPTY_DRAFT, apply_hos_breaks: false })).toBe(true);
  });
});

describe("trip draft schema", () => {
  it("rejects weights and departures the form could not hold", () => {
    expect(tripDraftSchema.safeParse(EMPTY_DRAFT).success).toBe(true);
    expect(tripDraftSchema.safeParse({ ...EMPTY_DRAFT, load_weight_lb: 150_001 }).success).toBe(
      false,
    );
    expect(
      tripDraftSchema.safeParse({ ...EMPTY_DRAFT, departure_local: "2026-12-30T06:00Z" }).success,
    ).toBe(false);
  });
});
