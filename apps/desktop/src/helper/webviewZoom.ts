/** Shared by startup, settings notifications and the zoom shortcuts. */
export function normalizeZoom(current: unknown): number {
  const value = Number(current)
  return Number.isFinite(value) && value >= 0.5 && value <= 2 ? value : 1
}
