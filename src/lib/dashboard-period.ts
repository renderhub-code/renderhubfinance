/** Flows add across the year; closing cash is the final balance, never the sum. */
export function periodValue(values: number[] | undefined, period: number | "year", stock = false): number {
  if (period !== "year") return values?.[period] ?? 0;
  return stock ? values?.[11] ?? 0 : (values ?? []).reduce((sum, value) => sum + value, 0);
}