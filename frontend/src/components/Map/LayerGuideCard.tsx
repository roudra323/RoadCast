import { Stack, Typography } from "@mui/material";

interface GuideItem {
  readonly term: string;
  readonly meaning: string;
}

const GUIDE_ITEMS: readonly GuideItem[] = [
  {
    term: "Risk",
    meaning: "How hard driving will be, from wind, rain and snow, adjusted for your cargo weight.",
  },
  {
    term: "Wind, Rain, Snow",
    meaning: "The raw forecast: wind in mph, rain and snow in inches per hour (in/h).",
  },
  {
    term: "Shading",
    meaning: "The regional forecast for the hour on the slider. Calm areas stay clear.",
  },
  {
    term: "Dots",
    meaning: "Checkpoints on the route, each showing the forecast for when the truck gets there.",
  },
  {
    term: "Slider hour",
    meaning: "+Nh counts hours from the first forecast hour. Press play to watch the weather move.",
  },
];

/** Plain-language key for the weather layer panel, shown from its ⓘ button. */
export function LayerGuideCard() {
  return (
    <Stack spacing={0.75}>
      <Typography variant="subtitle2">Reading the weather layers</Typography>
      {GUIDE_ITEMS.map((item) => (
        <Typography key={item.term} variant="caption" sx={{ display: "block", lineHeight: 1.4 }}>
          <strong>{item.term}:</strong> {item.meaning}
        </Typography>
      ))}
    </Stack>
  );
}
