import type { Checkpoint } from "@/features/routes/routes.schema";

export interface ReadingRow {
  readonly label: string;
  readonly value: string;
}

/** Label/value rows for a checkpoint's wind, gusts, rain and snow readings. */
export function buildReadingRows(
  weather: NonNullable<Checkpoint["weather"]>,
): readonly ReadingRow[] {
  return [
    { label: "Sustained wind", value: `${weather.wind_mph.toFixed(1)} mph` },
    { label: "Gusts", value: `${weather.wind_gusts_mph.toFixed(1)} mph` },
    { label: "Rain + showers", value: `${weather.rain_in_hr.toFixed(2)} in/h` },
    { label: "Snow", value: `${weather.snow_in_hr.toFixed(2)} in/h` },
  ];
}
