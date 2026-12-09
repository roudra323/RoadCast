import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import { Stack, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { getRiskLabelColor } from "@/utils/mapLayers";
import type { RouteWarning } from "@/utils/routeWarning";

export interface RouteWarningNoteProps {
  readonly warning: RouteWarning;
}

/** "Weather warning" note for the selected route, tinted with its worst tier's colour. */
export function RouteWarningNote({ warning }: RouteWarningNoteProps) {
  return (
    <Stack
      direction="row"
      spacing={1}
      role="note"
      sx={{ p: 1.25, borderRadius: "10px", bgcolor: alpha(warning.color, 0.08) }}
    >
      <WarningAmberRoundedIcon
        sx={{ fontSize: 20, color: getRiskLabelColor(warning.level), mt: "1px" }}
      />
      <Stack spacing={0.25}>
        <Typography variant="subtitle2" sx={{ lineHeight: 1.3 }}>
          Weather warning
        </Typography>
        <Typography variant="body2" sx={{ color: "text.secondary", lineHeight: 1.45 }}>
          {warning.sentence}
        </Typography>
      </Stack>
    </Stack>
  );
}
