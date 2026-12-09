import "maplibre-gl/dist/maplibre-gl.css";
import { Box, useMediaQuery, useTheme } from "@mui/material";
import { useRef, useState } from "react";
import Map, {
  type MapRef,
  NavigationControl,
  type ViewStateChangeEvent,
} from "react-map-gl/maplibre";
import { CheckpointDetailCard } from "@/components/Map/CheckpointDetailCard";
import { CheckpointPopup } from "@/components/Map/CheckpointPopup";
import { CorridorMapLayers } from "@/components/Map/CorridorMapLayers";
import { EndpointPins } from "@/components/Map/EndpointPins";
import { MapLayerControl } from "@/components/Map/MapLayerControl";
import { RouteTags } from "@/components/Map/RouteTags";
import { TruckCallout } from "@/components/Map/TruckCallout";
import { useCorridorMapData } from "@/components/Map/useCorridorMapData";
import { WeatherBadges } from "@/components/Map/WeatherBadges";
import { type RouteFitRequest, useMapCamera } from "@/components/Map/useMapCamera";
import { type CheckpointFocusRequest, useMapInteraction } from "@/components/Map/useMapInteraction";
import type { EvaluatedRoute, HeatmapPayload } from "@/features/routes/routes.schema";
import type { HeatmapMetric } from "@/utils/heatmapGeoJson";
import { CHECKPOINT_LAYER_ID, ROUTE_HIT_LAYER_ID } from "@/utils/mapLayers";
import { installTruckIcon } from "@/utils/truckIcon";
import { resolveEndpointPins } from "@/utils/endpointPins";
import type { PickedPlace } from "@/utils/tripConstraints";

/** OpenFreeMap's street basemap: roads and place names give truck routes their context. */
const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const INTERACTIVE_LAYERS = [CHECKPOINT_LAYER_ID, ROUTE_HIT_LAYER_ID];
/** react-map-gl sizes its canvas container via `style`; hoisted so it is not re-created per tick. */
const FULL_SIZE_MAP_STYLE = { width: "100%", height: "100%" } as const;
const CONTINENTAL_US_VIEW = { longitude: -98.5795, latitude: 39.8283, zoom: 4 } as const;
/** Zoom is tracked in quarter steps: fine enough for the truck heading, few re-renders. */
const ZOOM_STEPS_PER_LEVEL = 4;

export interface MapCanvasProps {
  readonly routes: readonly EvaluatedRoute[];
  readonly selectedRouteId: string | null;
  readonly heatmap: HeatmapPayload | null;
  readonly departureUtcIso: string | null;
  readonly destinationTz: string;
  readonly originLabel: string;
  readonly destinationLabel: string;
  /** Places picked in the form; pinned on the map until a route replaces them. */
  readonly pickedOrigin: PickedPlace | null;
  readonly pickedDestination: PickedPlace | null;
  readonly hourIndex: number;
  readonly heatmapMetric: HeatmapMetric;
  readonly focusRequest: CheckpointFocusRequest | null;
  readonly fitRequest: RouteFitRequest | null;
  readonly onSelectRoute: (routeId: string) => void;
  readonly onMetricChange: (nextMetric: HeatmapMetric) => void;
}

/** The MapLibre map: corridor layers, pins, route tags, truck and hazard callouts, popups and layer controls. */
export function MapCanvas(props: MapCanvasProps) {
  const { routes, selectedRouteId, heatmap, focusRequest, onSelectRoute } = props;
  const mapRef = useRef<MapRef | null>(null);
  // Desktop docks the clicked checkpoint's details beside the layer bar; phones keep the popup.
  const isDesktop = useMediaQuery(useTheme().breakpoints.up("md"));
  const [showWeather, setShowWeather] = useState(true);
  const [mapZoom, setMapZoom] = useState<number>(CONTINENTAL_US_VIEW.zoom);
  const handleZoom = (event: ViewStateChangeEvent) =>
    setMapZoom(Math.round(event.viewState.zoom * ZOOM_STEPS_PER_LEVEL) / ZOOM_STEPS_PER_LEVEL);

  const data = useCorridorMapData({
    routes,
    selectedRouteId,
    heatmap,
    heatmapMetric: props.heatmapMetric,
    hourIndex: props.hourIndex,
    departureUtcIso: props.departureUtcIso,
    mapZoom,
  });
  const { corridorBounds, selectedRoute, truckSnapshot } = data;
  const interaction = useMapInteraction(selectedRoute, onSelectRoute, focusRequest);
  const { pinnedCheckpoint, hoveredCheckpoint } = interaction;
  const dockedCheckpoint = isDesktop ? pinnedCheckpoint : null;
  // The popup previews a hovered dot; on phones it also holds the pinned one.
  const popupCheckpoint = isDesktop
    ? hoveredCheckpoint !== pinnedCheckpoint
      ? hoveredCheckpoint
      : null
    : (pinnedCheckpoint ?? hoveredCheckpoint);

  const pins = resolveEndpointPins({
    routeOrigin: data.originCoord,
    routeDestination: data.destCoord,
    routeOriginLabel: props.originLabel,
    routeDestinationLabel: props.destinationLabel,
    pickedOrigin: props.pickedOrigin,
    pickedDestination: props.pickedDestination,
  });

  // Hazard focus: fly to the chosen checkpoint.
  const focusCheckpoint = focusRequest
    ? routes
        .find((r) => r.id === focusRequest.routeId)
        ?.checkpoints.find((cp) => cp.index === focusRequest.index)
    : undefined;
  const { handleCameraLoad } = useMapCamera({
    mapRef,
    routes,
    corridorBounds,
    fitRequest: props.fitRequest,
    pickedPoints: pins.pickedPoints,
    focusTarget:
      focusCheckpoint && focusRequest
        ? { lon: focusCheckpoint.lon, lat: focusCheckpoint.lat, nonce: focusRequest.nonce }
        : null,
  });

  const handleLoad = () => {
    const map = mapRef.current?.getMap();
    if (map) installTruckIcon(map);
    handleCameraLoad();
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
        mapStyle={MAP_STYLE_URL}
        style={FULL_SIZE_MAP_STYLE}
        interactiveLayerIds={INTERACTIVE_LAYERS}
        cursor={interaction.isHoveringFeature ? "pointer" : "grab"}
        onLoad={handleLoad}
        onZoom={handleZoom}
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

        {showWeather && selectedRoute ? (
          <WeatherBadges checkpoints={selectedRoute.checkpoints} />
        ) : null}

        <RouteTags
          tags={data.routeTags}
          selectedRouteId={selectedRoute?.id ?? null}
          onSelectRoute={onSelectRoute}
        />
        <EndpointPins
          originCoord={pins.originCoord}
          destCoord={pins.destCoord}
          originLabel={pins.originLabel}
          destinationLabel={pins.destinationLabel}
        />

        {truckSnapshot && selectedRoute ? (
          <TruckCallout
            truck={truckSnapshot}
            arrivalUtcIso={selectedRoute.arrival_utc}
            destinationTz={props.destinationTz}
          />
        ) : null}

        {popupCheckpoint ? (
          <CheckpointPopup
            checkpoint={popupCheckpoint}
            isPinned={popupCheckpoint === pinnedCheckpoint}
            onClose={interaction.clearPinned}
          />
        ) : null}
      </Map>

      {/* Right rail: layer bar on top, the clicked checkpoint's details docked below it. */}
      <Box
        sx={{
          position: "absolute",
          top: 12,
          right: 52,
          zIndex: 10,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: 1,
        }}
      >
        <MapLayerControl
          metric={props.heatmapMetric}
          showWeather={showWeather}
          disabled={!heatmap || heatmap.status !== "ok"}
          onMetricChange={props.onMetricChange}
          onToggleWeather={() => setShowWeather((prev) => !prev)}
        />
        {dockedCheckpoint ? (
          <CheckpointDetailCard
            checkpoint={dockedCheckpoint}
            heatmap={heatmap}
            onClose={interaction.clearPinned}
          />
        ) : null}
      </Box>
    </Box>
  );
}
