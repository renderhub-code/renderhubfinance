export type ColFilter =
  | { kind: "text"; q: string }
  | { kind: "date"; from: string; to: string }
  | { kind: "range"; min: string; max: string }
  | { kind: "set"; values: string[] };

export function isActive(filter: ColFilter | undefined): boolean {
  if (!filter) return false;
  if (filter.kind === "text") return filter.q.trim() !== "";
  if (filter.kind === "date") return !!(filter.from || filter.to);
  if (filter.kind === "range") return filter.min.trim() !== "" || filter.max.trim() !== "";
  return filter.values.length > 0;
}
function numberOf(value: string): number | null {
  if (!value.trim()) return null;
  const number = Number(value.trim().replace(/\./g, "").replace(",", "."));
  return Number.isFinite(number) ? number : null;
}
export function matches(filter: ColFilter | undefined, raw: string | number | null | undefined): boolean {
  if (!filter || !isActive(filter)) return true;
  if (filter.kind === "text") return String(raw ?? "").toLowerCase().includes(filter.q.trim().toLowerCase());
  if (filter.kind === "set") return filter.values.includes(String(raw ?? ""));
  if (filter.kind === "date") {
    const date = String(raw ?? "").slice(0, 10);
    return !!date && (!filter.from || date >= filter.from) && (!filter.to || date <= filter.to);
  }
  const value = Number(raw ?? 0);
  const min = numberOf(filter.min), max = numberOf(filter.max);
  return (min === null || value >= min) && (max === null || value <= max);
}