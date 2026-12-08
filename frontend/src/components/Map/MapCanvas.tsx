import "maplibre-gl/dist/maplibre-gl.css";
import { Box } from "@mui/material";
import type { FeatureCollection, LineString, Point } from "geojson";
import { useMemo } from "react";
import Map, { Layer, NavigationControl, Source } from "react-map-gl/maplibre";
import type { EvaluatedRoute, HeatmapPayload } from "@/features/routes/routes.schema";
import { RISK_COLORS } from "@/theme/theme";
import {
  buildHeatmapGeoJson,
  getHeatmapPropertyKey,
  type HeatmapMetric,
} from "@/utils/heatmapGeoJson";
import { interpolateTruckPosition } from "@/utils/truckInterpolation";

const DEFAULT_MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

export interface MapCanvasProps {
  readonly routes: readonly EvaluatedRoute[];
  readonly selectedRouteId: string | null;
  readonly heatmap: HeatmapPayload | null;
  readonly departureUtcIso: string | null;
  readonly hourIndex: number;
  readonly heatmapMetric: HeatmapMetric;
}

export function MapCanvas({
  routes,
  selectedRouteId,
  heatmap,
  departureUtcIso,
  hourIndex,
  heatmapMetric,
}: MapCanvasProps) {
  const heatmapGeoJson = useMemo(
    () => (heatmap && heatmap.status === "ok" ? buildHeatmapGeoJson(heatmap) : null),
    [heatmap],
  );

  const routesGeoJson = useMemo<FeatureCollection<LineString>>(() => {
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
  }, [routes, selectedRouteId]);

  const selectedRoute = useMemo(
    () => routes.find((route) => route.id === selectedRouteId) ?? routes[0] ?? null,
    [routes, selectedRouteId],
  );

  const checkpointsGeoJson = useMemo<FeatureCollection<Point>>(() => {
    const activeCheckpoints = selectedRoute ? selectedRoute.checkpoints : [];
    return {
      type: "FeatureCollection",
      features: activeCheckpoints.map((cp) => ({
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
  }, [selectedRoute]);

  const truckGeoJson = useMemo<FeatureCollection<Point> | null>(() => {
    if (!selectedRoute || !heatmap || !departureUtcIso) {
      return null;
    }
    const pos = interpolateTruckPosition({
      checkpoints: selectedRoute.checkpoints,
      baseUtcIso: heatmap.base_utc,
      departureUtcIso,
      travelTimeSec: selectedRoute.travel_time_sec,
      hourIndex,
    });
    if (!pos) {
      return null;
    }
    return {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: {
            type: "Point",
            coordinates: [pos.lon, pos.lat],
          },
          properties: {},
        },
      ],
    };
  }, [selectedRoute, heatmap, departureUtcIso, hourIndex]);

  const activePropertyKey = getHeatmapPropertyKey(heatmapMetric, hourIndex);

  return (
    <Box sx={{ position: "relative", width: "100%", height: "100%" }}>
      <Map
        initialViewState={{
          longitude: -98.5795,
          latitude: 39.8283,
          zoom: 4,
        }}
        mapStyle={DEFAULT_MAP_STYLE}
        style={{ width: "100%", height: "100%" }}
      >
        <NavigationControl position="top-right" />

        {heatmapGeoJson ? (
          <Source id="corridor-weather" type="geojson" data={heatmapGeoJson}>
            <Layer
              id="corridor-weather-cells"
              type="circle"
              paint={{
                "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 14, 6, 28, 9, 48],
                "circle-blur": 0.85,
                "circle-opacity": 0.35,
                "circle-color":
                  heatmapMetric === "risk"
                    ? [
                        "match",
                        ["get", activePropertyKey],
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
                        RISK_COLORS.low,
                      ]
                    : [
                        "interpolate",
                        ["linear"],
                        ["get", activePropertyKey],
                        0,
                        RISK_COLORS.low,
                        25,
                        RISK_COLORS.moderate,
                        40,
                        RISK_COLORS.high,
                        55,
                        RISK_COLORS.noTravel,
                      ],
              }}
            />
          </Source>
        ) : null}

        <Source id="truck-routes" type="geojson" data={routesGeoJson}>
          <Layer
            id="truck-routes-unselected"
            type="line"
            filter={["==", ["get", "isSelected"], 0]}
            paint={{
              "line-color": "#64748b",
              "line-width": 3,
              "line-dasharray": [2, 2],
              "line-opacity": 0.75,
            }}
          />
          <Layer
            id="truck-routes-selected"
            type="line"
            filter={["==", ["get", "isSelected"], 1]}
            paint={{
              "line-color": "#0f4c5c",
              "line-width": 5,
            }}
          />
        </Source>

        <Source id="route-checkpoints" type="geojson" data={checkpointsGeoJson}>
          <Layer
            id="route-checkpoints-circles"
            type="circle"
            paint={{
              "circle-radius": 5,
              "circle-stroke-width": 1.5,
              "circle-stroke-color": "#ffffff",
              "circle-color": [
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
                "#94a3b8",
              ],
            }}
          />
        </Source>

        {truckGeoJson ? (
          <Source id="synced-truck" type="geojson" data={truckGeoJson}>
            <Layer
              id="synced-truck-marker"
              type="circle"
              paint={{
                "circle-radius": 8,
                "circle-color": "#1d4ed8",
                "circle-stroke-width": 2.5,
                "circle-stroke-color": "#ffffff",
              }}
            />
          </Source>
        ) : null}
      </Map>
    </Box>
  );
}
