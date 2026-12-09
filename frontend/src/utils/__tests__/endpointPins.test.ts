import { describe, expect, it } from "vitest";
import { resolveEndpointPins } from "@/utils/endpointPins";

const denver = { label: "Denver, CO", lat: 39.74, lon: -104.99 };
const slc = { label: "Salt Lake City, UT", lat: 40.76, lon: -111.89 };
const noRoute = {
  routeOrigin: null,
  routeDestination: null,
  routeOriginLabel: "Origin",
  routeDestinationLabel: "Destination",
};

describe("resolveEndpointPins", () => {
  it("pins picked places before any route exists and asks the camera to frame them", () => {
    const pins = resolveEndpointPins({ ...noRoute, pickedOrigin: denver, pickedDestination: slc });
    expect(pins.originCoord).toEqual([-104.99, 39.74]);
    expect(pins.destinationLabel).toBe("Salt Lake City, UT");
    expect(pins.pickedPoints).toHaveLength(2);
  });

  it("shows a single pin when only one place is picked", () => {
    const pins = resolveEndpointPins({ ...noRoute, pickedOrigin: denver, pickedDestination: null });
    expect(pins.destCoord).toBeNull();
    expect(pins.pickedPoints).toEqual([[-104.99, 39.74]]);
  });

  it("uses the route endpoints once a route is drawn and stops framing picks", () => {
    const pins = resolveEndpointPins({
      routeOrigin: [-105, 39.7],
      routeDestination: [-111.9, 40.8],
      routeOriginLabel: "Denver",
      routeDestinationLabel: "SLC",
      pickedOrigin: slc,
      pickedDestination: denver,
    });
    expect(pins.originCoord).toEqual([-105, 39.7]);
    expect(pins.originLabel).toBe("Denver");
    expect(pins.pickedPoints).toEqual([]);
  });
});
