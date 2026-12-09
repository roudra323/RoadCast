import type { Feature, FeatureCollection, LineString, Point } from "geojson";
import type { LineLayerSpecification } from "react-map-gl/maplibre";
import type { Checkpoint, EvaluatedRoute, RiskLevel } from "@/features/routes/routes.schema";
import { MAP_UI_COLORS, RISK_COLORS, RISK_LABEL_COLORS } from "@/theme/theme";

export type LineColorPaint = Exclude<
  NonNullable<LineLayerSpecification["paint"]>["line-color"],
  undefined
>;
export type LngLatBoundsTuple = [[number, number], [number, number]];

/** Interactive WebGL layer ids shared by the layer tree and pointer hit-testing. */
export const ROUTE_HIT_LAYER_ID = "truck-routes-hit-area";
export const CHECKPOINT_LAYER_ID = "route-checkpoints-circles";

export const ROUTE_RISK_LINE_COLOR: LineColorPaint = [
  "match",
  ["get", "riskLevel"],
  1,
  RISK_COLORS.low,
  2,
  RISK_COLORS.moderate,
  3,
  RISK_COLORS.high,
  4,
  RISK_COLORS.severe,
  5,
  RISK_COLORS.noTravel,
  MAP_UI_COLORS.selectedRoute,
];

/** Solid label fill for a tier; always paired with white text (see RISK_LABEL_COLORS). */
export function getRiskLabelColor(riskLevel: RiskLevel | null): string {
  switch (riskLevel) {
    case 1:
      return RISK_LABEL_COLORS.low;
    case 2:
      return RISK_LABEL_COLORS.moderate;
    case 3:
      return RISK_LABEL_COLORS.high;
    case 4:
      return RISK_LABEL_COLORS.severe;
    case 5:
      return RISK_LABEL_COLORS.noTravel;
    case null:
      return RISK_LABEL_COLORS.unforecasted;
  }
}

/** Display name of a backend risk tier, for text that sits next to a colour. */
export function getRiskLevelName(riskLevel: RiskLevel | null): string {
  switch (riskLevel) {
    case 1:
      return "Low";
    case 2:
      return "Moderate";
    case 3:
      return "High";
    case 4:
      return "Severe";
    case 5:
      return "No Travel";
    case null:
      return "No forecast";
  }
}

/** Bright tier fill for bars and ribbons that carry no text; grey where there is no forecast. */
export function getRiskFillColor(riskLevel: RiskLevel | null): string {
  switch (riskLevel) {
    case 1:
      return RISK_COLORS.low;
    case 2:
      return RISK_COLORS.moderate;
    case 3:
      return RISK_COLORS.high;
    case 4:
      return RISK_COLORS.severe;
    case 5:
      return RISK_COLORS.noTravel;
    case null:
      return MAP_UI_COLORS.uncoveredBar;
  }
}

/** Bounding box around every route's line, or null when there are no coordinates. */
export function computeRoutesBounds(routes: readonly EvaluatedRoute[]): LngLatBoundsTuple | null {
  let minLon = Number.POSITIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLon = Number.NEGATIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  let count = 0;

  for (const route of routes) {
    for (const [lon, lat] of route.geometry.coordinates) {
      if (lon < minLon) minLon = lon;
      if (lat < minLat) minLat = lat;
      if (lon > maxLon) maxLon = lon;
      if (lat > maxLat) maxLat = lat;
      count += 1;
    }
  }

  if (count === 0) {
    return null;
  }

  if (maxLon - minLon < 0.01) {
    minLon -= 0.02;
    maxLon += 0.02;
  }
  if (maxLat - minLat < 0.01) {
    minLat -= 0.02;
    maxLat += 0.02;
  }

  return [
    [minLon, minLat],
    [maxLon, maxLat],
  ];
}

/** All routes as line features, flagged so the selected one draws on top. */
export function buildRoutesGeoJson(
  routes: readonly EvaluatedRoute[],
  selectedRouteId: string | null,
): FeatureCollection<LineString, { id: string; isSelected: number }> {
  return {
    type: "FeatureCollection",
    features: routes.map((route) => ({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: route.geometry.coordinates.map(([lon, lat]) => [lon, lat]),
      },
      properties: {
        id: route.id,
        isSelected: route.id === selectedRouteId ? 1 : 0,
      },
    })),
  };
}

/** Checkpoints as point features carrying their index and risk level. */
export function buildCheckpointsGeoJson(
  checkpoints: readonly Checkpoint[],
): FeatureCollection<Point, { index: number; riskLevel: number }> {
  return {
    type: "FeatureCollection",
    features: checkpoints.map((cp) => ({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [cp.lon, cp.lat],
      },
      properties: {
        index: cp.index,
        riskLevel: cp.risk_level ?? 0,
      },
    })),
  };
}

/** One-point collection for the truck with its heading, or null when there is no truck. */
export function buildTruckGeoJson(
  truck: { readonly lat: number; readonly lon: number; readonly headingDeg: number } | null,
): FeatureCollection<Point> | null {
  if (!truck) {
    return null;
  }
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [truck.lon, truck.lat],
        },
        properties: { heading_deg: truck.headingDeg },
      },
    ],
  };
}

/** Risk level of the checkpoint closest to a point (0 when there are none). */
function findNearestCheckpointRisk(
  lon: number,
  lat: number,
  checkpoints: readonly Checkpoint[],
): number {
  let bestRisk = 0;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (const cp of checkpoints) {
    const dLon = cp.lon - lon;
    const dLat = cp.lat - lat;
    const distSq = dLon * dLon + dLat * dLat;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestRisk = cp.risk_level ?? 0;
    }
  }
  return bestRisk;
}

/** Split the selected route into runs coloured by the nearest checkpoint's risk. */
export function buildRiskColoredRouteGeoJson(
  route: EvaluatedRoute | null,
): FeatureCollection<LineString, { riskLevel: number }> {
  if (!route || route.geometry.coordinates.length < 2) {
    return { type: "FeatureCollection", features: [] };
  }

  const coords = route.geometry.coordinates;
  const features: Feature<LineString, { riskLevel: number }>[] = [];
  let currentRisk: number | null = null;
  let runCoords: [number, number][] = [];

  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    if (!p0 || !p1) {
      continue;
    }
    const midLon = (p0[0] + p1[0]) * 0.5;
    const midLat = (p0[1] + p1[1]) * 0.5;
    const segRisk = findNearestCheckpointRisk(midLon, midLat, route.checkpoints);

    if (currentRisk === segRisk) {
      runCoords.push([p1[0], p1[1]]);
    } else {
      if (currentRisk !== null && runCoords.length >= 2) {
        features.push({
          type: "Feature",
          geometry: { type: "LineString", coordinates: runCoords },
          properties: { riskLevel: currentRisk },
        });
      }
      currentRisk = segRisk;
      runCoords = [
        [p0[0], p0[1]],
        [p1[0], p1[1]],
      ];
    }
  }

  if (currentRisk !== null && runCoords.length >= 2) {
    features.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: runCoords },
      properties: { riskLevel: currentRisk },
    });
  }

  return { type: "FeatureCollection", features };
}
