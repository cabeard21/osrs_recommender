/** Keep small KO chances and signed chart deltas distinguishable from zero. */
export function formatProbability(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const percent = 100 * value;
  return percent !== 0 && Math.abs(percent) < 0.01
    ? Number(percent.toPrecision(3)) + "%"
    : percent.toFixed(2) + "%";
}
