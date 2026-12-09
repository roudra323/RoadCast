/**
 * Display precision for route average risk. Display only: ranking happens in Python, which
 * compares averages at 4 decimals, so 4 is always enough to show a difference that mattered.
 */
export const MIN_AVG_RISK_DECIMALS = 2;
export const MAX_AVG_RISK_DECIMALS = 4;

/**
 * Fewest decimals (2–4) at which every distinct average reads differently, so two routes the
 * backend ranked apart never both show "1.05". Equal values (e.g. 1.0000 and 1.0000) stay at 2.
 */
export function pickAvgRiskDecimals(averages: readonly (number | null)[]): number {
  const values = averages.filter((value): value is number => value !== null);
  const distinctAtMax = new Set(values.map((value) => value.toFixed(MAX_AVG_RISK_DECIMALS)));
  for (let decimals = MIN_AVG_RISK_DECIMALS; decimals < MAX_AVG_RISK_DECIMALS; decimals += 1) {
    const shown = new Set(values.map((value) => value.toFixed(decimals)));
    if (shown.size === distinctAtMax.size) return decimals;
  }
  return MAX_AVG_RISK_DECIMALS;
}

/** Format one average with the shared number of decimals. */
export function formatAvgRisk(avgRisk: number, decimals: number): string {
  return avgRisk.toFixed(decimals);
}
