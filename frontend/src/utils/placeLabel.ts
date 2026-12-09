const COUNTRY_SUFFIXES: readonly string[] = [
  ", United States of America",
  ", United States",
  ", USA",
];

/** Drop a trailing US country name so a trip title fits; other countries keep their name. */
export function shortPlaceLabel(label: string): string {
  const trimmed = label.trim();
  const suffix = COUNTRY_SUFFIXES.find((candidate) => trimmed.endsWith(candidate));
  return suffix ? trimmed.slice(0, -suffix.length) : trimmed;
}
