import { useState } from "react";
import type { MapLayerMouseEvent } from "react-map-gl/maplibre";
import type { Checkpoint, EvaluatedRoute } from "@/features/routes/routes.schema";
import { CHECKPOINT_LAYER_ID, ROUTE_HIT_LAYER_ID } from "@/utils/mapLayers";

interface CheckpointSelection {
  readonly routeId: string;
  readonly index: number;
}

/** A hazard chip click: pin this checkpoint and fly to it. Each click is a new object. */
export interface CheckpointFocusRequest extends CheckpointSelection {
  readonly lon: number;
  readonly lat: number;
}

/** Checkpoint hover and pinned popups, route clicks, and the pointer cursor; a hazard focus request pins its checkpoint. */
export function useMapInteraction(
  routes: readonly EvaluatedRoute[],
  selectedRoute: EvaluatedRoute | null,
  onSelectRoute: (routeId: string) => void,
  focusRequest: CheckpointFocusRequest | null,
) {
  const [hoveredCp, setHoveredCp] = useState<CheckpointSelection | null>(null);
  const [pinnedCp, setPinnedCp] = useState<CheckpointSelection | null>(null);
  const [isHoveringFeature, setIsHoveringFeature] = useState(false);
  const [seenRoutes, setSeenRoutes] = useState(routes);
  const [seenFocusRequest, setSeenFocusRequest] = useState<CheckpointFocusRequest | null>(null);

  // Adjust state while rendering when these props change (React's documented alternative to
  // mirroring props through useEffect). Route ids repeat between trips, so new routes drop the pin.
  if (routes !== seenRoutes) {
    setSeenRoutes(routes);
    setPinnedCp(null);
  }
  if (focusRequest !== seenFocusRequest) {
    setSeenFocusRequest(focusRequest);
    setPinnedCp(focusRequest);
  }

  const activePinned = pinnedCp && pinnedCp.routeId === selectedRoute?.id ? pinnedCp : null;
  const activeHovered = hoveredCp && hoveredCp.routeId === selectedRoute?.id ? hoveredCp : null;
  const findCheckpoint = (target: CheckpointSelection | null): Checkpoint | null =>
    target && selectedRoute
      ? (selectedRoute.checkpoints.find((cp) => cp.index === target.index) ?? null)
      : null;
  const pinnedCheckpoint = findCheckpoint(activePinned);
  const hoveredCheckpoint = findCheckpoint(activeHovered);

  const handleMouseMove = (event: MapLayerMouseEvent) => {
    const feature = event.features?.[0];
    if (!feature) {
      setIsHoveringFeature(false);
      setHoveredCp(null);
      return;
    }
    const rawIndex = feature.properties?.["index"];
    if (feature.layer.id === CHECKPOINT_LAYER_ID && typeof rawIndex === "number" && selectedRoute) {
      setIsHoveringFeature(true);
      setHoveredCp({ routeId: selectedRoute.id, index: rawIndex });
      return;
    }
    if (feature.layer.id === ROUTE_HIT_LAYER_ID) {
      setIsHoveringFeature(true);
      setHoveredCp(null);
      return;
    }
    setIsHoveringFeature(false);
    setHoveredCp(null);
  };

  const handleMouseLeave = () => {
    setIsHoveringFeature(false);
    setHoveredCp(null);
  };

  const handleClick = (event: MapLayerMouseEvent) => {
    const feature = event.features?.[0];
    const rawIndex = feature?.properties?.["index"];
    if (
      feature?.layer.id === CHECKPOINT_LAYER_ID &&
      typeof rawIndex === "number" &&
      selectedRoute
    ) {
      setPinnedCp({ routeId: selectedRoute.id, index: rawIndex });
      return;
    }
    const routeId = feature?.properties?.["id"];
    if (feature?.layer.id === ROUTE_HIT_LAYER_ID && typeof routeId === "string") {
      setPinnedCp(null);
      onSelectRoute(routeId);
      return;
    }
    setPinnedCp(null);
  };

  return {
    isHoveringFeature,
    /** Clicked (or hazard-focused) checkpoint; stays until closed or the map is clicked. */
    pinnedCheckpoint,
    /** Checkpoint under the pointer, if any. */
    hoveredCheckpoint,
    clearPinned: () => setPinnedCp(null),
    handleMouseMove,
    handleMouseLeave,
    handleClick,
  };
}
