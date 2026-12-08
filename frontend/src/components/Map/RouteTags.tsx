import { ButtonBase } from "@mui/material";
import { Marker } from "react-map-gl/maplibre";
import { getRouteShortName } from "@/utils/routeComparison";
import type { LonLat } from "@/utils/routeGeometry";

export interface RouteTagPlacement {
  readonly routeId: string;
  readonly rank: number;
  readonly label: string;
  readonly coord: LonLat;
}

export interface RouteTagsProps {
  readonly tags: readonly RouteTagPlacement[];
  readonly selectedRouteId: string | null;
  readonly onSelectRoute: (routeId: string) => void;
}

/** One clickable `#rank · Route X` tag per corridor so dashed alternatives stay identifiable. */
export function RouteTags({ tags, selectedRouteId, onSelectRoute }: RouteTagsProps) {
  return (
    <>
      {tags.map((tag) => {
        const isSelected = tag.routeId === selectedRouteId;
        const shortName = getRouteShortName(tag.label);
        return (
          <Marker
            key={tag.routeId}
            longitude={tag.coord[0]}
            latitude={tag.coord[1]}
            anchor="center"
          >
            <ButtonBase
              onClick={() => onSelectRoute(tag.routeId)}
              aria-label={`Select ${shortName}, ranked number ${tag.rank}`}
              aria-pressed={isSelected}
              sx={{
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
          </Marker>
        );
      })}
    </>
  );
}
