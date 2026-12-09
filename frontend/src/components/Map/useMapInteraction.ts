import { useState } from "react";
import type { MapLayerMouseEvent } from "react-map-gl/maplibre";
import type { Checkpoint, EvaluatedRoute } from "@/features/routes/routes.schema";
import { CHECKPOINT_LAYER_ID, ROUTE_HIT_LAYER_ID } from "@/utils/mapLayers";

interface CheckpointSelection {
  readonly routeId: string;
  readonly index: number;
}

/** Request (from a sidebar hazard chip) to pin a checkpoint popup; `nonce` makes repeats re-fire. */
export interface CheckpointFocusRequest extends CheckpointSelection {
  readonly nonce: number;
}

/** Checkpoint hover and pinned popups, route clicks, and the pointer cursor; a hazard focus request pins its checkpoint. */
export function useMapInteraction(
  selectedRoute: EvaluatedRoute | null,
  onSelectRoute: (routeId: string) => void,
  focusRequest: CheckpointFocusRequest | null,
) {
  const [hoveredCp, setHoveredCp] = useState<CheckpointSelection | null>(null);
  const [pinnedCp, setPinnedCp] = useState<CheckpointSelection | null>(null);
  const [isHoveringFeature, setIsHoveringFeature] = useState(false);
  const [handledFocusNonce, setHandledFocusNonce] = useState<number | null>(null);

  // Adjust state while rendering when a new focus request arrives (React's documented
  // alternative to mirroring props through useEffect).
  if (focusRequest && focusRequest.nonce !== handledFocusNonce) {
    setHandledFocusNonce(focusRequest.nonce);
    setPinnedCp({ routeId: focusRequest.routeId, index: focusRequest.index });
  }

  const activePinned = pinnedCp && pinnedCp.routeId === selectedRoute?.id ? pinnedCp : null;
  const activeHovered = hoveredCp && hoveredCp.routeId === selectedRoute?.id ? hoveredCp : null;
  const popupTarget = activePinned ?? activeHovered;
  const popupCheckpoint: Checkpoint | null =
    popupTarget && selectedRoute
      ? (selectedRoute.checkpoints.find((cp) => cp.index === popupTarget.index) ?? null)
      : null;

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
    isPinned: Boolean(activePinned),
    popupCheckpoint,
    clearPinned: () => setPinnedCp(null),
    handleMouseMove,
    handleMouseLeave,
    handleClick,
  };
}
