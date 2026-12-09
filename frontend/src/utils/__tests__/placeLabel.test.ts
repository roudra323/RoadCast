import { describe, expect, it } from "vitest";
import { shortPlaceLabel } from "@/utils/placeLabel";

describe("shortPlaceLabel", () => {
  it("drops a trailing US country name", () => {
    expect(shortPlaceLabel("Denver, CO, United States")).toBe("Denver, CO");
    expect(shortPlaceLabel("Denver, CO, United States of America")).toBe("Denver, CO");
    expect(shortPlaceLabel("Denver, CO, USA")).toBe("Denver, CO");
  });

  it("keeps other countries and plain labels", () => {
    expect(shortPlaceLabel("Toronto, ON, Canada")).toBe("Toronto, ON, Canada");
    expect(shortPlaceLabel("Salt Lake City, UT")).toBe("Salt Lake City, UT");
  });
});
