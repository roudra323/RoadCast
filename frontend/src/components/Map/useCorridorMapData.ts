import { useMemo } from "react";
import type { RouteTagPlacement } from "@/components/Map/RouteTags";
import { useEasedHeading } from "@/components/Map/useEasedHeading";
import type { EvaluatedRoute, HeatmapPayload } from "@/features/routes/routes.schema";
import {
  buildHeatmapGeoJson,
  getHeatmapMeanLatitude,
  getHeatmapPropertyKey,
  type HeatmapMetric,
} from "@/utils/heatmapGeoJson";
import {
  buildHeatmapColorExpression,
  buildHeatmapOpacityExpression,
  buildHeatmapRadiusExpression,
} from "@/utils/heatmapPaint";
import {
  buildCheckpointsGeoJson,
  buildRiskColoredRouteGeoJson,
  buildRoutesGeoJson,
  buildTruckGeoJson,
  computeRoutesBounds,
} from "@/utils/mapLayers";
import { measurePolyline, pointAlongPolyline, type PolylineMeasure } from "@/utils/routeGeometry";
import { interpolateTruckPosition } from "@/utils/truckInterpolation";

export interface CorridorMapDataInput {
  readonly routes: readonly EvaluatedRoute[];
  readonly selectedRouteId: string | null;
  readonly heatmap: HeatmapPayload | null;
  readonly heatmapMetric: HeatmapMetric;
  readonly hourIndex: number;
  readonly departureUtcIso: string | null;
  /** Current map zoom, so the truck's heading ignores bends too small to see. */
  readonly mapZoom: number;
}

/** Route tags sit slightly off-center so overlapping corridors' tags do not stack exactly. */
const TAG_FRACTIONS = [0.5, 0.42, 0.58] as const;

/**
 * Derive every map source and paint object. Heavy builders (49-hour heatmap GeoJSON, route
 * measures) are memoized per response; only paint keys and the 1-point truck change per tick.
 */
export function useCorridorMapData(input: CorridorMapDataInput) {
  const { routes, selectedRouteId, heatmap, heatmapMetric, hourIndex, departureUtcIso, mapZoom } =
    input;

  const heatmapGeoJson = useMemo(
    () => (heatmap?.status === "ok" ? buildHeatmapGeoJson(heatmap) : null),
    [heatmap],
  );
  const heatmapRadius = useMemo(
    () =>
      heatmap
        ? buildHeatmapRadiusExpression(heatmap.grid_step_deg, getHeatmapMeanLatitude(heatmap))
        : 0,
    [heatmap],
  );
  // Shade the nearest forecast hour so the wash matches the checkpoint dot at the truck's ETA.
  const activePropertyKey = getHeatmapPropertyKey(heatmapMetric, Math.round(hourIndex));
  const heatmapPaint = useMemo(
    () => ({
      "circle-color": buildHeatmapColorExpression(heatmapMetric, activePropertyKey),
      "circle-opacity": buildHeatmapOpacityExpression(heatmapMetric, activePropertyKey),
      "circle-radius": heatmapRadius,
      "circle-blur": 1,
    }),
    [heatmapMetric, activePropertyKey, heatmapRadius],
  );

  const measures = useMemo(
    () =>
      new Map<string, PolylineMeasure>(
        routes.map((r) => [r.id, measurePolyline(r.geometry.coordinates)]),
      ),
    [routes],
  );
  const routeTags = useMemo<readonly RouteTagPlacement[]>(
    () =>
      routes.flatMap((route, i) => {
        const measure = measures.get(route.id);
        const coord = measure
          ? pointAlongPolyline(measure, TAG_FRACTIONS[i % TAG_FRACTIONS.length] ?? 0.5)
          : null;
        return coord ? [{ routeId: route.id, rank: route.rank, label: route.label, coord }] : [];
      }),
    [routes, measures],
  );

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null;
  const routesGeoJson = useMemo(
    () => buildRoutesGeoJson(routes, selectedRouteId),
    [routes, selectedRouteId],
  );
  const selectedRouteRiskGeoJson = useMemo(
    () => buildRiskColoredRouteGeoJson(selectedRoute),
    [selectedRoute],
  );
  const checkpointsGeoJson = useMemo(
    () => buildCheckpointsGeoJson(selectedRoute?.checkpoints ?? []),
    [selectedRoute],
  );
  const corridorBounds = useMemo(() => computeRoutesBounds(routes), [routes]);

  const selectedMeasure = selectedRoute ? measures.get(selectedRoute.id) : undefined;
  const truckSnapshot =
    selectedRoute && selectedMeasure && heatmap && departureUtcIso
      ? interpolateTruckPosition({
          route: selectedRoute,
          measure: selectedMeasure,
          baseUtcIso: heatmap.base_utc,
          departureUtcIso,
          hourIndex,
          mapZoom,
        })
      : null;
  const easedHeadingDeg = useEasedHeading(truckSnapshot?.headingDeg ?? null);
  const drawnTruck =
    truckSnapshot && easedHeadingDeg !== null
      ? { ...truckSnapshot, headingDeg: easedHeadingDeg }
      : truckSnapshot;

  const coords = selectedRoute?.geometry.coordinates ?? [];
  return {
    heatmapGeoJson,
    heatmapPaint,
    routesGeoJson,
    selectedRoute,
    selectedRouteRiskGeoJson,
    checkpointsGeoJson,
    corridorBounds,
    routeTags,
    truckSnapshot,
    truckGeoJson: buildTruckGeoJson(drawnTruck),
    originCoord: coords[0] ?? null,
    destCoord: coords[coords.length - 1] ?? null,
  };
}
