import { useMediaQuery, useTheme } from "@mui/material";
import { type RefObject, useEffect, useRef } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import type { EvaluatedRoute } from "@/features/routes/routes.schema";
import { PANEL_OCCUPIED_PX } from "@/theme/layout";
import { computeRoutesBounds, type LngLatBoundsTuple } from "@/utils/mapLayers";
import type { LonLat } from "@/utils/routeGeometry";

const FIT_PADDING = { top: 72, right: 56, bottom: 180, left: 56 } as const;
/** On desktop the route is framed in the map area right of the floating trip panel. */
const DESKTOP_FIT_PADDING = { ...FIT_PADDING, left: PANEL_OCCUPIED_PX + 48 } as const;
const FIT_MAX_ZOOM = 11;
const FIT_DURATION_MS = 700;
const FLY_DURATION_MS = 900;
const FOCUS_MIN_ZOOM = 7;
/** One picked place: close enough to see the city, far enough to keep context. */
const SINGLE_PIN_ZOOM = 8;
const PIN_PAIR_MAX_ZOOM = 9;

/** Ask the camera to frame one route (from a route card or map tag); `nonce` repeats a request. */
export interface RouteFitRequest {
  readonly routeId: string;
  readonly nonce: number;
}

export interface MapCameraInput {
  readonly mapRef: RefObject<MapRef | null>;
  readonly routes: readonly EvaluatedRoute[];
  readonly corridorBounds: LngLatBoundsTuple | null;
  readonly fitRequest: RouteFitRequest | null;
  /** Places picked in the form before analysis; the camera frames them as they change. */
  readonly pickedPoints: readonly LonLat[];
  /** Checkpoint to fly to after a hazard chip; `nonce` repeats the same target. */
  readonly focusTarget: {
    readonly lon: number;
    readonly lat: number;
    readonly nonce: number;
  } | null;
}

/** Imperative camera sync for new corridors, route selection and hazard focus. */
export function useMapCamera(input: MapCameraInput) {
  const { mapRef, routes, corridorBounds, fitRequest, focusTarget } = input;
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const isDesktop = useMediaQuery(useTheme().breakpoints.up("md"));
  const fitPadding = isDesktop ? DESKTOP_FIT_PADDING : FIT_PADDING;
  const isLoadedRef = useRef(false);
  const fitMs = reduceMotion ? 0 : FIT_DURATION_MS;

  useEffect(() => {
    if (corridorBounds && isLoadedRef.current) {
      mapRef.current?.fitBounds(corridorBounds, {
        padding: fitPadding,
        maxZoom: FIT_MAX_ZOOM,
        duration: fitMs,
      });
    }
  }, [mapRef, corridorBounds, fitMs, fitPadding]);

  const fitRouteId = fitRequest?.routeId;
  const fitNonce = fitRequest?.nonce;
  // Only a new request moves the camera; a routes refresh must not replay an old one.
  const handledFitNonceRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (fitNonce === undefined || fitNonce === handledFitNonceRef.current) return;
    handledFitNonceRef.current = fitNonce;
    const route = routes.find((candidate) => candidate.id === fitRouteId);
    const bounds = route ? computeRoutesBounds([route]) : null;
    if (bounds) {
      mapRef.current?.fitBounds(bounds, {
        padding: fitPadding,
        maxZoom: FIT_MAX_ZOOM,
        duration: fitMs,
      });
    }
  }, [mapRef, routes, fitRouteId, fitNonce, fitMs, fitPadding]);

  const focusLon = focusTarget?.lon;
  const focusLat = focusTarget?.lat;
  const focusNonce = focusTarget?.nonce;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || focusLon === undefined || focusLat === undefined || focusNonce === undefined) {
      return;
    }
    map.flyTo({
      center: [focusLon, focusLat],
      zoom: Math.max(map.getZoom(), FOCUS_MIN_ZOOM),
      // Centres the hazard in the visible map, not under the floating panel. `offset` applies to
      // this move only; `padding` would persist on the map and skew later route fits.
      offset: [isDesktop ? PANEL_OCCUPIED_PX / 2 : 0, 0],
      duration: reduceMotion ? 0 : FLY_DURATION_MS,
    });
  }, [mapRef, focusLon, focusLat, focusNonce, reduceMotion, isDesktop]);

  // Depend on plain numbers: a fresh points array each render must not re-run the move.
  const [pickA, pickB] = input.pickedPoints;
  const [aLon, aLat] = pickA ?? [];
  const [bLon, bLat] = pickB ?? [];
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isLoadedRef.current || aLon === undefined || aLat === undefined) return;
    const moveMs = reduceMotion ? 0 : FLY_DURATION_MS;
    if (bLon === undefined || bLat === undefined) {
      map.flyTo({
        center: [aLon, aLat],
        zoom: SINGLE_PIN_ZOOM,
        offset: [isDesktop ? PANEL_OCCUPIED_PX / 2 : 0, 0],
        duration: moveMs,
      });
      return;
    }
    const bounds: LngLatBoundsTuple = [
      [Math.min(aLon, bLon), Math.min(aLat, bLat)],
      [Math.max(aLon, bLon), Math.max(aLat, bLat)],
    ];
    map.fitBounds(bounds, { padding: fitPadding, maxZoom: PIN_PAIR_MAX_ZOOM, duration: moveMs });
  }, [mapRef, aLon, aLat, bLon, bLat, reduceMotion, isDesktop, fitPadding]);

  /** Call from the map's onLoad: frame any corridor that arrived before the map was ready. */
  const handleCameraLoad = () => {
    isLoadedRef.current = true;
    if (corridorBounds) {
      mapRef.current?.fitBounds(corridorBounds, {
        padding: fitPadding,
        maxZoom: FIT_MAX_ZOOM,
        duration: 0,
      });
    }
  };

  return { handleCameraLoad };
}
