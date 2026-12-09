import type { LonLat } from "@/utils/routeGeometry";
import type { PickedPlace } from "@/utils/tripConstraints";

export interface EndpointPinSet {
  readonly originCoord: LonLat | null;
  readonly destCoord: LonLat | null;
  readonly originLabel: string;
  readonly destinationLabel: string;
  /** Picked places the camera should frame; empty once a route is on the map. */
  readonly pickedPoints: readonly LonLat[];
}

export interface EndpointPinInput {
  readonly routeOrigin: LonLat | null;
  readonly routeDestination: LonLat | null;
  readonly routeOriginLabel: string;
  readonly routeDestinationLabel: string;
  readonly pickedOrigin: PickedPlace | null;
  readonly pickedDestination: PickedPlace | null;
}

/** Picked place as a `[lon, lat]` pair, or null. */
function toLonLat(place: PickedPlace | null): LonLat | null {
  return place ? [place.lon, place.lat] : null;
}

/**
 * Route endpoints win once a route is drawn; before that the pins show the places picked in
 * the form, so each choice lands on the map straight away.
 */
export function resolveEndpointPins(input: EndpointPinInput): EndpointPinSet {
  if (input.routeOrigin || input.routeDestination) {
    return {
      originCoord: input.routeOrigin,
      destCoord: input.routeDestination,
      originLabel: input.routeOriginLabel,
      destinationLabel: input.routeDestinationLabel,
      pickedPoints: [],
    };
  }
  const originCoord = toLonLat(input.pickedOrigin);
  const destCoord = toLonLat(input.pickedDestination);
  return {
    originCoord,
    destCoord,
    originLabel: input.pickedOrigin?.label ?? "Origin",
    destinationLabel: input.pickedDestination?.label ?? "Destination",
    pickedPoints: [originCoord, destCoord].filter((c): c is LonLat => c !== null),
  };
}
