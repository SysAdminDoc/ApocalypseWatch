import { formatDeviation, formatThreshold, formatTimestamp } from '../lib/format'

function sliderRange({ value, unit }) {
  if (unit === 'sigma') return { min: 1.5, max: 12, step: 0.5 }
  const step = value >= 100 ? 5 : value >= 20 ? 1 : 0.5
  return { min: Math.max(step, Math.round((value * 0.25) / step) * step), max: Math.round((value * 2) / step) * step, step }
}

function levelColor(level) {
  return `var(--level-${level})`
}

export function SensitivitySandbox({ preview, productionEmergencyLevel, productionThreshold, onThresholdChange }) {
  if (!preview) {
    return (
      <section className="card sensitivity-card" aria-labelledby="sensitivity-title">
        <div className="card-header">
          <div className="card-title" id="sensitivity-title">Sensitivity sandbox</div>
        </div>
        <p className="sensitivity-intro">
          The data source didn&apos;t say what threshold its levels use, so there&apos;s nothing to compare against.
        </p>
      </section>
    )
  }

  const range = sliderRange(productionThreshold)
  const hasSamples = preview.scoredSamples > 0
  const delta = preview.currentLevel - productionEmergencyLevel
  const deltaLabel = delta === 0 ? 'same as snapshot' : delta > 0 ? `${delta} level${delta === 1 ? '' : 's'} higher` : `${Math.abs(delta)} level${Math.abs(delta) === 1 ? '' : 's'} lower`

  return (
    <section className="card sensitivity-card" aria-labelledby="sensitivity-title">
      <div className="card-header">
        <div>
          <div className="card-title" id="sensitivity-title">Sensitivity sandbox</div>
          <div className="sensitivity-subtitle">Model preview · snapshot signal unchanged</div>
        </div>
        <div className="card-eyebrow">{preview.scoredSamples.toLocaleString()} scored samples</div>
      </div>

      <p className="sensitivity-intro">
        Move the threshold to see how the current reading and archive would map to activity levels. This preview
        doesn't change the main dial or any server settings.
      </p>

      <div className="sensitivity-control">
        <div className="sensitivity-control-head">
          <label htmlFor="sensitivity-threshold">Level 5 threshold</label>
          <output htmlFor="sensitivity-threshold">{formatThreshold({ value: preview.threshold, unit: preview.unit })}</output>
        </div>
        <input
          id="sensitivity-threshold"
          type="range"
          min={range.min}
          max={range.max}
          step={range.step}
          value={preview.threshold}
          aria-valuetext={formatThreshold({ value: preview.threshold, unit: preview.unit })}
          onChange={(event) => onThresholdChange(Number(event.target.value))}
          aria-describedby="sensitivity-help"
        />
        <div className="sensitivity-range" aria-hidden="true">
          <span>{formatThreshold({ value: range.min, unit: preview.unit })} · more sensitive</span>
          <span>{formatThreshold({ value: range.max, unit: preview.unit })} · less sensitive</span>
        </div>
        <p id="sensitivity-help" className="sensitivity-help">
          Lower thresholds escalate sooner. The snapshot&apos;s own threshold is {formatThreshold(productionThreshold)}{preview.unit === 'jets' ? ' above expected' : ''}.
        </p>
        <button type="button" className="evidence-action" disabled={preview.threshold === productionThreshold.value} onClick={() => onThresholdChange(null)}>
          Reset to snapshot threshold
        </button>
      </div>

      <div className="sensitivity-results" aria-live="polite">
        <div className="sensitivity-result sensitivity-result--preview">
          <span>Preview now</span>
          <strong style={{ color: levelColor(preview.currentLevel) }}>Level {preview.currentLevel}</strong>
          <small>{formatDeviation(preview.currentDeviation, preview.unit)} · {deltaLabel}</small>
        </div>
        <div className="sensitivity-result">
          <span>Snapshot dial</span>
          <strong style={{ color: levelColor(productionEmergencyLevel) }}>Level {productionEmergencyLevel}</strong>
          <small>unchanged snapshot reading</small>
        </div>
        <div className="sensitivity-result">
          <span>Archive peak</span>
          <strong style={{ color: levelColor(preview.peak.level) }}>Level {preview.peak.level}</strong>
          <small>{formatDeviation(preview.peak.deviation, preview.unit)}{preview.peak.at ? ` · ${formatTimestamp(preview.peak.at)}` : ''}</small>
        </div>
      </div>

      <div className="sensitivity-distribution" aria-label="Historical sample distribution by preview emergency level">
        <div className="sensitivity-distribution-head">
          <span>Historical preview distribution</span>
          <span>{hasSamples ? 'Each segment is a scored archive sample' : 'No archive samples have model metadata'}</span>
        </div>
        <div className="sensitivity-bar" role="img" aria-label={hasSamples ? Object.entries(preview.levelCounts).map(([level, count]) => `Level ${level}: ${count}`).join('; ') : 'No scored archive samples'}>
          {[1, 2, 3, 4, 5].map((level) => {
            const count = preview.levelCounts[level] ?? 0
            const width = preview.scoredSamples ? (count / preview.scoredSamples) * 100 : 0
            return <span key={level} className={`sensitivity-bar-segment sensitivity-bar-segment--${level}`} style={{ width: `${width}%` }} title={`Level ${level}: ${count}`} />
          })}
        </div>
        <div className="sensitivity-legend">
          {[1, 2, 3, 4, 5].map((level) => (
            <span key={level}><i className={`sensitivity-swatch sensitivity-swatch--${level}`} aria-hidden="true" />L{level} {preview.levelCounts[level] ?? 0}</span>
          ))}
        </div>
      </div>
    </section>
  )
}
