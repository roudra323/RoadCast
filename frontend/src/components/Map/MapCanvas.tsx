import "maplibre-gl/dist/maplibre-gl.css";
import { Box } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import Map, { type MapRef, NavigationControl } from "react-map-gl/maplibre";
import { CheckpointPopup } from "@/components/Map/CheckpointPopup";
import { CorridorMapLayers } from "@/components/Map/CorridorMapLayers";
import { EndpointPins } from "@/components/Map/EndpointPins";
import { type BasemapStyleMode, MapLayerControl } from "@/components/Map/MapLayerControl";
import { RouteTags } from "@/components/Map/RouteTags";
import { TruckCallout } from "@/components/Map/TruckCallout";
import { useCorridorMapData } from "@/components/Map/useCorridorMapData";
import { type CheckpointFocusRequest, useMapInteraction } from "@/components/Map/useMapInteraction";
import type { EvaluatedRoute, HeatmapPayload } from "@/features/routes/routes.schema";
import type { HeatmapMetric } from "@/utils/heatmapGeoJson";
import { CHECKPOINT_LAYER_ID, ROUTE_HIT_LAYER_ID } from "@/utils/mapLayers";
import { installTruckIcon } from "@/utils/truckIcon";

const MAP_STYLE_URLS: Record<BasemapStyleMode, string> = {
  clean: "https://tiles.openfreemap.org/styles/positron",
  detailed: "https://tiles.openfreemap.org/styles/liberty",
};
const INTERACTIVE_LAYERS = [CHECKPOINT_LAYER_ID, ROUTE_HIT_LAYER_ID];
const FIT_OPTS = {
  padding: { top: 72, right: 56, bottom: 160, left: 56 },
  maxZoom: 11,
  duration: 700,
} as const;
const FOCUS_MIN_ZOOM = 7;
/** react-map-gl sizes its canvas container via `style`; hoisted so it is not re-created per tick. */
const FULL_SIZE_MAP_STYLE = { width: "100%", height: "100%" } as const;
const CONTINENTAL_US_VIEW = { longitude: -98.5795, latitude: 39.8283, zoom: 4 } as const;

export interface MapCanvasProps {
  readonly routes: readonly EvaluatedRoute[];
  readonly selectedRouteId: string | null;
  readonly heatmap: HeatmapPayload | null;
  readonly departureUtcIso: string | null;
  readonly destinationTz: string;
  readonly originLabel: string;
  readonly destinationLabel: string;
  readonly hourIndex: number;
  readonly heatmapMetric: HeatmapMetric;
  readonly focusRequest: CheckpointFocusRequest | null;
  readonly onSelectRoute: (routeId: string) => void;
  readonly onMetricChange: (nextMetric: HeatmapMetric) => void;
}

export function MapCanvas(props: MapCanvasProps) {
  const { routes, selectedRouteId, heatmap, focusRequest, onSelectRoute } = props;
  const mapRef = useRef<MapRef | null>(null);
  const isMapLoadedRef = useRef(false);
  const [showWeather, setShowWeather] = useState(true);
  const [basemapStyle, setBasemapStyle] = useState<BasemapStyleMode>("clean");

  const data = useCorridorMapData({
    routes,
    selectedRouteId,
    heatmap,
    heatmapMetric: props.heatmapMetric,
    hourIndex: props.hourIndex,
    departureUtcIso: props.departureUtcIso,
  });
  const { corridorBounds, selectedRoute, truckSnapshot } = data;
  const interaction = useMapInteraction(selectedRoute, onSelectRoute, focusRequest);

  useEffect(() => {
    if (corridorBounds && isMapLoadedRef.current) {
      mapRef.current?.fitBounds(corridorBounds, FIT_OPTS);
    }
  }, [corridorBounds]);

  // Imperative camera sync: fly to a hazard checkpoint chosen from the sidebar.
  const focusCheckpoint = focusRequest
    ? routes
        .find((r) => r.id === focusRequest.routeId)
        ?.checkpoints.find((cp) => cp.index === focusRequest.index)
    : undefined;
  const focusLon = focusCheckpoint?.lon;
  const focusLat = focusCheckpoint?.lat;
  const focusNonce = focusRequest?.nonce;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || focusLon === undefined || focusLat === undefined || focusNonce === undefined) {
      return;
    }
    map.flyTo({
      center: [focusLon, focusLat],
      zoom: Math.max(map.getZoom(), FOCUS_MIN_ZOOM),
      duration: 900,
    });
  }, [focusLon, focusLat, focusNonce]);

  const handleLoad = () => {
    isMapLoadedRef.current = true;
    const map = mapRef.current?.getMap();
    if (map) installTruckIcon(map);
    if (corridorBounds) {
      mapRef.current?.fitBounds(corridorBounds, { ...FIT_OPTS, duration: 0 });
    }
  };

  return (
    <Box sx={{ position: "relative", width: "100%", height: "100%" }}>
      <Map
        ref={mapRef}
        initialViewState={{ ...CONTINENTAL_US_VIEW, pitch: 0, bearing: 0 }}
        maxPitch={0}
        dragRotate={false}
        pitchWithRotate={false}
        touchPitch={false}
        mapStyle={MAP_STYLE_URLS[basemapStyle]}
        style={FULL_SIZE_MAP_STYLE}
        interactiveLayerIds={INTERACTIVE_LAYERS}
        cursor={interaction.isHoveringFeature ? "pointer" : "grab"}
        onLoad={handleLoad}
        onMouseMove={interaction.handleMouseMove}
        onMouseLeave={interaction.handleMouseLeave}
        onClick={interaction.handleClick}
      >
        <NavigationControl position="top-right" showCompass={false} />

        <CorridorMapLayers
          showWeather={showWeather}
          heatmapGeoJson={data.heatmapGeoJson}
          heatmapPaint={data.heatmapPaint}
          routesGeoJson={data.routesGeoJson}
          selectedRouteRiskGeoJson={data.selectedRouteRiskGeoJson}
          checkpointsGeoJson={data.checkpointsGeoJson}
          truckGeoJson={data.truckGeoJson}
        />

        <RouteTags
          tags={data.routeTags}
          selectedRouteId={selectedRoute?.id ?? null}
          onSelectRoute={onSelectRoute}
        />
        <EndpointPins
          originCoord={data.originCoord}
          destCoord={data.destCoord}
          originLabel={props.originLabel}
          destinationLabel={props.destinationLabel}
        />

        {truckSnapshot && selectedRoute ? (
          <TruckCallout
            truck={truckSnapshot}
            arrivalUtcIso={selectedRoute.arrival_utc}
            destinationTz={props.destinationTz}
          />
        ) : null}

        {interaction.popupCheckpoint ? (
          <CheckpointPopup
            checkpoint={interaction.popupCheckpoint}
            isPinned={interaction.isPinned}
            onClose={interaction.clearPinned}
          />
        ) : null}
      </Map>

      <MapLayerControl
        metric={props.heatmapMetric}
        showWeather={showWeather}
        basemapStyle={basemapStyle}
        disabled={!heatmap || heatmap.status !== "ok"}
        onMetricChange={props.onMetricChange}
        onToggleWeather={() => setShowWeather((prev) => !prev)}
        onBasemapChange={setBasemapStyle}
      />
    </Box>
  );
}
