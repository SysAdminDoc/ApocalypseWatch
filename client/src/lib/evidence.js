import { DASHBOARD_URL, EMERGENCY_LEVELS } from './constants.js'
import { deriveDeviation, deriveThreshold, finiteNumber } from './signal.js'
import { describeProvider } from './provider.js'

function round(value, digits = 2) {
  const n = finiteNumber(value)
  if (n === null) return null
  const factor = 10 ** digits
  return Math.round(n * factor) / factor
}

function ageMinutes(value) {
  const n = finiteNumber(value)
  return n === null ? null : round(n / 60_000, 1)
}

export function buildEvidencePacket({
  data,
  signal,
  emergencyLevel,
  archiveHealth,
  sensitivity,
  lastFetchedAt,
  sourceUrl = window.location.href,
}) {
  const levelInfo = EMERGENCY_LEVELS[emergencyLevel - 1] ?? EMERGENCY_LEVELS[0]
  const asOf = data?.current?.asOf ?? signal?.asOf ?? data?.liveStatus?.latestSampledAt ?? null
  const asOfMs = asOf ? Date.parse(asOf) : NaN
  const generatedAt = new Date()
  const trackedCount = finiteNumber(data?.cohort?.trackedCount ?? data?.watchlist?.trackedCount)
  const airborne = finiteNumber(signal?.actualConcurrentCount ?? data?.current?.concurrentCount ?? data?.liveAircraft?.length)
  const provider = describeProvider(data?.liveStatus)
  const threshold = deriveThreshold(signal) ?? deriveThreshold(data?.current)
  const model = data?.page?.model

  return {
    schema: 'apocalypsewatch.evidence.v2',
    app: 'ApocalypseWatch',
    generatedAt: generatedAt.toISOString(),
    generatedAtLocal: generatedAt.toString(),
    sourceUrl,
    dashboardUrl: DASHBOARD_URL,
    mode: data?.mode ?? null,
    warning: data?.warning ?? null,
    limitation: 'Experimental activity signal, not an emergency warning or a forecast.',
    emergency: {
      level: emergencyLevel,
      label: levelInfo.label,
      tone: levelInfo.tone,
      asOf,
      asOfEpochMs: Number.isFinite(asOfMs) ? asOfMs : null,
      dataAgeMs: archiveHealth?.dataAgeMs ?? (Number.isFinite(asOfMs) ? generatedAt.getTime() - asOfMs : null),
      dataAgeMinutes: ageMinutes(archiveHealth?.dataAgeMs ?? (Number.isFinite(asOfMs) ? generatedAt.getTime() - asOfMs : null)),
    },
    counts: {
      tracked: trackedCount,
      airborne,
      liveAircraft: finiteNumber(data?.liveAircraft?.length),
      expectedConcurrent: round(signal?.expectedConcurrentCount ?? data?.current?.baselineMean),
      baselineStdDev: round(signal?.expectedConcurrentStdDev ?? data?.current?.baselineStdDev),
      aboveExpected: round(deriveDeviation(signal, 'jets')),
      sigmaShift: round(signal?.sigmaShift ?? data?.current?.zScore),
      levelFiveThreshold: threshold ? { value: round(threshold.value), unit: threshold.unit } : null,
    },
    model: {
      name: model?.name ?? signal?.concurrentPredictionModel ?? null,
      commit: model?.commit ?? null,
      activeHoliday: signal?.holidayLabel ?? null,
    },
    archive: {
      format: archiveHealth?.format ?? null,
      decodedSamples: archiveHealth?.sampleCount ?? 0,
      earliestSampleAt: archiveHealth?.earliestSampleAt ?? null,
      latestSampleAt: archiveHealth?.latestSampleAt ?? null,
      completeDays: archiveHealth?.completeDays ?? 0,
      partialDays: archiveHealth?.partialDays ?? 0,
      missingDays: archiveHealth?.missingDays ?? 0,
      expectedSlots: archiveHealth?.expectedSlots ?? 0,
      observedSlots: archiveHealth?.observedSlots ?? 0,
      missingSlots: archiveHealth?.missingSlots ?? 0,
      coverageRatio: round(archiveHealth?.coverageRatio, 4),
      delayed: Boolean(archiveHealth?.delayed),
      issue: archiveHealth?.issue ?? null,
    },
    sensitivity: sensitivity
      ? {
          threshold: round(sensitivity.threshold),
          unit: sensitivity.unit,
          currentLevel: sensitivity.currentLevel,
          currentDeviation: round(sensitivity.currentDeviation),
          peakLevel: sensitivity.peak?.level ?? null,
          peakDeviation: round(sensitivity.peak?.deviation),
          peakAt: sensitivity.peak?.at ?? null,
          scoredSamples: sensitivity.scoredSamples,
          levelCounts: sensitivity.levelCounts,
        }
      : null,
    freshness: {
      provider: provider.name,
      latestSampledAt: data?.liveStatus?.latestSampledAt ?? null,
      lastFetchedAt: lastFetchedAt?.toISOString?.() ?? null,
      lastError: data?.liveStatus?.lastError ?? null,
      nextRefreshAt: data?.liveStatus?.nextRefreshAt ?? null,
    },
    sources: [
      { label: 'Dashboard snapshot', url: DASHBOARD_URL },
      { label: 'Data', name: provider.name, url: provider.url },
      ...(provider.licenseUrl ? [{ label: 'Data license', name: provider.license, url: provider.licenseUrl }] : []),
      { label: 'Original project', name: 'kylemcdonald/ews', url: 'https://github.com/kylemcdonald/ews' },
    ],
  }
}

export function buildEvidenceText(packet) {
  const coveragePct = packet.archive.coverageRatio === null ? 'n/a' : `${Math.round(packet.archive.coverageRatio * 100)}%`
  const age = packet.emergency.dataAgeMinutes === null ? 'n/a' : `${packet.emergency.dataAgeMinutes} min`
  const expected = packet.counts.expectedConcurrent === null ? 'n/a' : packet.counts.expectedConcurrent
  const sigma = packet.counts.sigmaShift === null ? 'n/a' : `${packet.counts.sigmaShift} sigma`
  const threshold = packet.counts.levelFiveThreshold
  const providerUrl = packet.sources.find((source) => source.label === 'Data')?.url

  return [
    `ApocalypseWatch evidence packet generated: ${packet.generatedAt} UTC`,
    `Browser-local generation time: ${packet.generatedAtLocal}`,
    `Data mode: ${packet.mode === 'demo' ? 'Synthetic demo, not measured aircraft activity' : packet.mode ?? 'not supplied'}`,
    packet.limitation,
    ...(packet.warning ? [`Data notice: ${packet.warning}`] : []),
    `Level ${packet.emergency.level}/5: ${packet.emergency.label}`,
    `Reading as of: ${packet.emergency.asOf ?? 'n/a'} (ISO 8601 UTC)`,
    `Airborne tracked jets: ${packet.counts.airborne ?? 'n/a'} of ${packet.counts.tracked ?? 'n/a'}`,
    `Expected concurrent count: ${expected}; deviation: ${packet.counts.aboveExpected ?? 'n/a'} jets (${sigma})`,
    `Level 5 starts at: ${threshold ? `${threshold.value} ${threshold.unit === 'jets' ? 'jets above expected' : 'sigma'}` : 'not supplied by the source'}`,
    ...(packet.model.name ? [`Model: ${packet.model.name}${packet.model.commit ? ` (${packet.model.commit.slice(0, 7)})` : ''}`] : []),
    ...(packet.model.activeHoliday ? [`Active holiday window: ${packet.model.activeHoliday}`] : []),
    `Data age: ${age}; provider: ${packet.freshness.provider}${providerUrl ? ` (${providerUrl})` : ''}`,
    `Archive coverage: ${coveragePct} (${packet.archive.observedSlots}/${packet.archive.expectedSlots} half-hour slots)`,
    `Source: ${packet.sourceUrl}`,
  ].join('\n')
}

export function downloadJson(filename, payload) {
  const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
