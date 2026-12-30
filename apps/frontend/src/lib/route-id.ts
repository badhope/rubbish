export const positiveRouteId = (value: unknown) => {
  const n = typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value)) ? Number(value) : NaN
  return Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : undefined
}
