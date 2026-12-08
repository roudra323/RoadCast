import type { FeatureCollection, LineString, Point } from "geojson";
import {
  type CircleLayerSpecification,
  Layer,
  type LineLayerSpecification,
  Source,
} from "react-map-gl/maplibre";
import { MAP_UI_COLORS } from "@/theme/theme";
import { CHECKPOINT_CIRCLE_PAINT } from "@/utils/checkpointPaint";
import { CHECKPOINT_LAYER_ID, ROUTE_HIT_LAYER_ID, ROUTE_RISK_LINE_COLOR } from "@/utils/mapLayers";
import { TRUCK_ICON_ID } from "@/utils/truckIcon";

export interface CorridorMapLayersProps {
  readonly showWeather: boolean;
  readonly heatmapGeoJson: FeatureCollection<Point, Record<string, number>> | null;
  readonly heatmapPaint: NonNullable<CircleLayerSpecification["paint"]>;
  readonly routesGeoJson: FeatureCollection<LineString, { id: string; isSelected: number }>;
  readonly selectedRouteRiskGeoJson: FeatureCollection<LineString, { riskLevel: number }>;
  readonly checkpointsGeoJson: FeatureCollection<Point, { index: number; riskLevel: number }>;
  readonly truckGeoJson: FeatureCollection<Point> | null;
}

const TRUCK_DISC_PAINT = {
  "circle-radius": 16,
  "circle-color": MAP_UI_COLORS.truckMarker,
  "circle-stroke-width": 2.5,
  "circle-stroke-color": MAP_UI_COLORS.markerStroke,
} as const;

const UNSELECTED_ROUTE_PAINT: NonNullable<LineLayerSpecification["paint"]> = {
  "line-color": MAP_UI_COLORS.unselectedRoute,
  "line-width": 3,
  "line-dasharray": [2, 2],
  "line-opacity": 0.75,
};

/**
 * All corridor WebGL layers in draw order: weather wash, alternatives, selected casing,
 * risk-tinted selected route, checkpoints, then the moving truck on top.
 */
export function CorridorMapLayers({
  showWeather,
  heatmapGeoJson,
  heatmapPaint,
  routesGeoJson,
  selectedRouteRiskGeoJson,
  checkpointsGeoJson,
  truckGeoJson,
}: CorridorMapLayersProps) {
  return (
    <>
      {showWeather && heatmapGeoJson ? (
        <Source id="corridor-weather" type="geojson" data={heatmapGeoJson}>
          <Layer id="corridor-weather-cells" type="circle" paint={heatmapPaint} />
        </Source>
      ) : null}

      <Source id="truck-routes" type="geojson" data={routesGeoJson}>
        <Layer
          id={ROUTE_HIT_LAYER_ID}
          type="line"
          paint={{ "line-width": 14, "line-opacity": 0 }}
        />
        <Layer
          id="truck-routes-unselected"
          type="line"
          filter={["==", ["get", "isSelected"], 0]}
          paint={UNSELECTED_ROUTE_PAINT}
        />
        <Layer
          id="truck-routes-selected-casing"
          type="line"
          filter={["==", ["get", "isSelected"], 1]}
          layout={{ "line-cap": "round", "line-join": "round" }}
          paint={{ "line-color": MAP_UI_COLORS.selectedRouteCasing, "line-width": 7 }}
        />
      </Source>

      <Source id="selected-route-risk" type="geojson" data={selectedRouteRiskGeoJson}>
        <Layer
          id="selected-route-risk-segments"
          type="line"
          layout={{ "line-cap": "round", "line-join": "round" }}
          paint={{ "line-color": ROUTE_RISK_LINE_COLOR, "line-width": 4.5 }}
        />
      </Source>

      <Source id="route-checkpoints" type="geojson" data={checkpointsGeoJson}>
        <Layer id={CHECKPOINT_LAYER_ID} type="circle" paint={CHECKPOINT_CIRCLE_PAINT} />
      </Source>

      {truckGeoJson ? (
        <Source id="truck-position" type="geojson" data={truckGeoJson}>
          <Layer id="truck-position-disc" type="circle" paint={TRUCK_DISC_PAINT} />
          <Layer
            id="truck-position-glyph"
            type="symbol"
            layout={{
              "icon-image": TRUCK_ICON_ID,
              "icon-allow-overlap": true,
              "icon-ignore-placement": true,
            }}
          />
        </Source>
      ) : null}
    </>
  );
}
