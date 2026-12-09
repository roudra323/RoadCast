import { Box, ButtonBase } from "@mui/material";
import { Marker } from "react-map-gl/maplibre";
import { getRouteShortName } from "@/utils/routeComparison";
import type { LonLat } from "@/utils/routeGeometry";
import { touchHitAreaSx } from "@/theme/touchTargets";
import { quietMarkerWrapper } from "@/utils/markerA11y";

export interface RouteTagPlacement {
  readonly routeId: string;
  readonly rank: number;
  readonly label: string;
  readonly coord: LonLat;
}

/** Height of the stem between the tag and the road, so the label never sits on the road itself. */
const STEM_HEIGHT_PX = 12;

export interface RouteTagsProps {
  readonly tags: readonly RouteTagPlacement[];
  readonly selectedRouteId: string | null;
  readonly onSelectRoute: (routeId: string) => void;
}

/**
 * One clickable `#rank · Route X` tag per corridor so dashed alternatives stay identifiable.
 * Anchored by its bottom: the tag floats above the road and a thin stem points down to it.
 */
export function RouteTags({ tags, selectedRouteId, onSelectRoute }: RouteTagsProps) {
  return (
    <>
      {tags.map((tag) => {
        const isSelected = tag.routeId === selectedRouteId;
        const shortName = getRouteShortName(tag.label);
        return (
          <Marker
            key={tag.routeId}
            ref={(marker) => quietMarkerWrapper(marker, { decorative: false })}
            longitude={tag.coord[0]}
            latitude={tag.coord[1]}
            anchor="bottom"
          >
            <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
              <ButtonBase
                onClick={() => onSelectRoute(tag.routeId)}
                aria-label={`Select ${shortName}, ranked number ${tag.rank}`}
                aria-pressed={isSelected}
                sx={{
                  ...touchHitAreaSx,
                  px: 0.9,
                  py: 0.25,
                  borderRadius: 99,
                  fontSize: "0.7rem",
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                  border: 1,
                  borderColor: isSelected ? "primary.main" : "divider",
                  bgcolor: isSelected ? "primary.main" : "background.paper",
                  color: isSelected ? "primary.contrastText" : "text.secondary",
                  boxShadow: "0 1px 4px rgba(15, 23, 42, 0.2)",
                  "&:focus-visible": { outline: 2, outlineColor: "primary.main", outlineOffset: 2 },
                }}
              >
                #{tag.rank} · {shortName}
              </ButtonBase>
              <Box
                aria-hidden
                sx={{
                  width: 2,
                  height: STEM_HEIGHT_PX,
                  borderRadius: 1,
                  pointerEvents: "none",
                  bgcolor: isSelected ? "primary.main" : "text.secondary",
                }}
              />
            </Box>
          </Marker>
        );
      })}
    </>
  );
}
