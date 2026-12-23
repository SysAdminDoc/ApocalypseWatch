export function finiteNumber(value) {
  if (value === null || value === undefined || typeof value === 'boolean' || String(value).trim() === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function deriveSignal(dashboard) {
  if (!dashboard) return null
  return dashboard.signals?.composite ?? {
    asOf: dashboard.current?.asOf,
    actualConcurrentCount: dashboard.current?.concurrentCount,
    expectedConcurrentCount: dashboard.current?.baselineMean,
    expectedConcurrentStdDev: dashboard.current?.baselineStdDev,
    divergence: dashboard.current?.divergence,
    sigmaShift: dashboard.current?.zScore,
    alertLevel: dashboard.current?.alertLevel,
    emergencyLevel: dashboard.current?.emergencyLevel,
    alarmExcessThreshold: dashboard.current?.alarmExcessThreshold,
    alarmSigmaThreshold: dashboard.current?.alarmSigmaThreshold,
  }
}

// Where Level 5 starts, in the unit the source uses: jets above expected, or standard deviations.
// Null when the source says neither, because guessing one would pass our number off as theirs.
export function deriveThreshold(signal) {
  const excess = finiteNumber(signal?.alarmExcessThreshold)
  if (excess !== null && excess > 0) return { value: excess, unit: 'jets' }
  const sigma = finiteNumber(signal?.alarmSigmaThreshold)
  if (sigma !== null && sigma > 0) return { value: sigma, unit: 'sigma' }
  return null
}

export function deriveDeviation(signal, unit) {
  if (unit === 'sigma') return finiteNumber(signal?.sigmaShift)
  const actual = finiteNumber(signal?.actualConcurrentCount)
  const expected = finiteNumber(signal?.expectedConcurrentCount)
  return actual !== null && expected !== null ? actual - expected : finiteNumber(signal?.divergence)
}

// Archives carry two decimals, so compare at that precision or a reading equal to the threshold falls short.
export function levelForThreshold(deviation, threshold) {
  const top = Math.round(threshold * 100)
  const value = Math.max(0, Math.round((finiteNumber(deviation) ?? 0) * 100))
  if (!(top > 0)) return 1
  if (value >= top) return 5
  return Math.min(4, Math.floor((value / top) * 4) + 1)
}

export function deriveEmergencyLevel(signal) {
  const supplied = finiteNumber(signal?.emergencyLevel)
  if (supplied !== null && supplied >= 1 && supplied <= 5) return Math.round(supplied)
  const threshold = deriveThreshold(signal)
  const deviation = threshold ? deriveDeviation(signal, threshold.unit) : null
  return deviation === null ? null : levelForThreshold(deviation, threshold.value)
}

export function isLocalApi(dashboardUrl) {
  return /^\/api\/dashboard(?:\?|$)/.test(dashboardUrl)
}

export function validateDashboard(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      !value.current || !Array.isArray(value.liveAircraft) || !value.trends ||
      (!Array.isArray(value.trends.archive) && value.trends.archive?.v !== 1)) {
    throw new Error('The data source did not return a supported dashboard snapshot.')
  }
  const signal = deriveSignal(value)
  if (finiteNumber(signal?.actualConcurrentCount) === null || deriveEmergencyLevel(signal) === null) {
    throw new Error('The snapshot is missing its activity reading.')
  }
  return value
}
