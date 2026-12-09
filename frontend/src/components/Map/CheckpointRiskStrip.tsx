import { Box, Stack, Typography } from "@mui/material";
import type { HourRisk } from "@/utils/routeRiskTimeline";
import { getRiskFillColor, getRiskLevelName } from "@/utils/mapLayers";

export interface CheckpointRiskStripProps {
  readonly strip: readonly HourRisk[];
  /** Forecast hour the truck reaches the checkpoint; marked under its cell. */
  readonly etaHour: number;
}

/** Signed hour offset from arrival, e.g. "−2h", "Arrives", "+9h". */
function formatOffset(hour: number, etaHour: number): string {
  const offset = hour - etaHour;
  if (offset === 0) return "Arrives";
  return offset < 0 ? `−${Math.abs(offset)}h` : `+${offset}h`;
}

/** Row of hourly risk cells at one checkpoint, with the truck's arrival hour marked. */
export function CheckpointRiskStrip({ strip, etaHour }: CheckpointRiskStripProps) {
  const first = strip[0];
  const last = strip[strip.length - 1];
  if (!first || !last) return null;
  const summary = strip
    .map((cell) => `${formatOffset(cell.hour, etaHour)} ${getRiskLevelName(cell.risk)}`)
    .join(", ");

  return (
    <Stack spacing={0.5}>
      <Typography variant="caption" sx={{ color: "text.secondary", fontWeight: 600 }}>
        Risk here, hour by hour
      </Typography>
      <Box
        role="img"
        aria-label={`Regional risk near this checkpoint, by hour from arrival: ${summary}`}
        sx={{ display: "flex", gap: "2px" }}
      >
        {strip.map((cell) => (
          <Box
            key={cell.hour}
            sx={{ flex: 1, display: "flex", flexDirection: "column", gap: 0.25 }}
          >
            <Box sx={{ height: 10, borderRadius: 0.5, bgcolor: getRiskFillColor(cell.risk) }} />
            {/* Arrival marker: a small notch under the hour the truck gets here. */}
            <Box
              sx={{
                height: 4,
                mx: "auto",
                width: 4,
                borderRadius: "50%",
                bgcolor: cell.hour === etaHour ? "primary.main" : "transparent",
              }}
            />
          </Box>
        ))}
      </Box>
      <Stack
        direction="row"
        aria-hidden
        sx={{ justifyContent: "space-between", color: "text.secondary" }}
      >
        <Typography variant="caption">{formatOffset(first.hour, etaHour)}</Typography>
        <Typography variant="caption" sx={{ color: "primary.main", fontWeight: 600 }}>
          ● truck arrives
        </Typography>
        <Typography variant="caption">{formatOffset(last.hour, etaHour)}</Typography>
      </Stack>
    </Stack>
  );
}
