const DISCRETE_UNITS = new Set(['pcs', 'pair', 'box', 'шт', 'пара', 'упак', 'упаковка'])

export function isDiscreteUnit(unit?: string | null): boolean {
  if (!unit) return false
  return DISCRETE_UNITS.has(unit.trim().toLowerCase())
}

/** Штучные единицы — целые. Мерные (mL, L, g, kg, mg) — до 3 знаков без хвостовых нулей. */
export function formatQty(
  value: number | string | null | undefined,
  unit?: string | null,
): string {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  if (isDiscreteUnit(unit)) return String(Math.round(n))
  return String(Number(n.toFixed(3)))
}

export function formatQtyWithUnit(
  value: number | string | null | undefined,
  unit?: string | null,
): string {
  const v = formatQty(value, unit)
  return v === '—' || !unit ? v : `${v} ${unit}`
}