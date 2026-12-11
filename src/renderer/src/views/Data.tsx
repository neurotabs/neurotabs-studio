import { useState } from 'react'
import type { ColumnProfile, DatasetProfile } from '@shared/types'

const fmt = (x?: number | null): string =>
  x === null || x === undefined ? '–' : Math.abs(x) >= 1000 ? x.toFixed(0) : Number(x.toPrecision(3)).toString()

function Bar({ c, rows }: { c: ColumnProfile; rows: number }): JSX.Element | null {
  if (!c.top) return null
  return (
    <div className="bars">
      {c.top.slice(0, 6).map((t) => {
        const n = t.count === '<5' ? 2 : t.count
        return (
          <div key={t.value} className="bar-row">
            <span className="bar-label">{t.value}</span>
            <span className="bar-track">
              <span className="bar-fill" style={{ width: `${Math.max(2, (100 * n) / rows)}%` }} />
            </span>
            <span className="bar-n">{t.count}</span>
          </div>
        )
      })}
    </div>
  )
}

export function DataView({ datasets, onOpen }: { datasets: DatasetProfile[]; onOpen: (sample?: boolean) => void }): JSX.Element {
  const [sel, setSel] = useState(0)
  const d = datasets[Math.min(sel, datasets.length - 1)]

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Data</h1>
          <p className="muted">
            Files are read in place: nothing is copied or uploaded. Profiles below are computed locally. Counts under 5 are
            shown as "&lt;5".
          </p>
        </div>
        <div className="row">
          <button onClick={() => onOpen(true)}>Load demo cohort</button>
          <button className="primary" onClick={() => onOpen()}>
            Open a table…
          </button>
        </div>
      </div>
      {!d && <div className="empty">No dataset loaded.</div>}
      {d && (
        <>
          <div className="tabs">
            {datasets.map((x, i) => (
              <button key={x.name} className={`tab ${x === d ? 'on' : ''}`} onClick={() => setSel(i)}>
                {x.name}
              </button>
            ))}
          </div>
          <div className="stats-row">
            <div className="stat">
              <div className="stat-n">{d.rows.toLocaleString()}</div>
              <div className="muted small">rows</div>
            </div>
            <div className="stat">
              <div className="stat-n">{d.cols}</div>
              <div className="muted small">columns</div>
            </div>
            <div className="stat">
              <div className="stat-n">{d.duplicateRows}</div>
              <div className="muted small">duplicate rows</div>
            </div>
            <div className="stat">
              <div className="stat-n">{d.columns.filter((c) => c.piiFlags.length).length}</div>
              <div className="muted small">possibly identifying columns</div>
            </div>
          </div>
          {d.columns.some((c) => c.piiFlags.length) && (
            <div className="callout warn">
              <b>PII scan:</b> some columns may identify people. Their values are never sent to an LLM. The scan helps but
              proves nothing: combinations of age, postcode and rare diagnoses can still re-identify people. De-identification
              stays your responsibility under your approvals (ethics board, PDPA/GDPR/HIPAA).
            </div>
          )}
          {d.warnings.length > 0 && (
            <div className="callout">
              <b>Data quality:</b> {d.warnings.join(' · ')}
            </div>
          )}
          <div className="muted small path">{d.path}</div>
          <div className="col-grid">
            {d.columns.map((c) => (
              <div key={c.name} className={`col-card ${c.piiFlags.length ? 'pii' : ''}`}>
                <div className="col-head">
                  <span className="col-name">{c.name}</span>
                  <span className={`pill kind-${c.kind}`}>{c.kind}</span>
                </div>
                <div className="muted small">
                  {c.dtype} · {c.unique} unique · {c.missingPct}% missing
                </div>
                <div className="miss-track">
                  <span style={{ width: `${100 - c.missingPct}%` }} />
                </div>
                {c.stats && (
                  <div className="col-stats">
                    <span>mean {fmt(c.stats.mean)}</span>
                    <span>sd {fmt(c.stats.std)}</span>
                    <span>median {fmt(c.stats.median)}</span>
                    <span>
                      range {fmt(c.stats.min)}–{fmt(c.stats.max)}
                    </span>
                  </div>
                )}
                <Bar c={c} rows={d.rows} />
                {c.piiFlags.map((f) => (
                  <div key={f} className="pii-flag">
                    ⚠ {f}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
