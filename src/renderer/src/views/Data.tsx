import { useState } from 'react'
import type { ColumnProfile, DatasetProfile, FolderInfo } from '@shared/types'
import { IFolder } from '../components/Icons'
import { CloseButton } from '../components/CloseButton'
import { baseName, folderGroups } from '../scope'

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

interface Props {
  datasets: DatasetProfile[]
  folders: FolderInfo[]
  onOpen: (sample?: boolean) => void
  onOpenFolder: () => void
  onClose: (target: { names?: string[]; folder?: string }, label: string) => void
  loading: string | null
}

export function DataView({ datasets, folders, onOpen, onOpenFolder, onClose, loading }: Props): JSX.Element {
  const [sel, setSel] = useState(0)
  const d = datasets[Math.min(sel, datasets.length - 1)]
  const groups = folderGroups(datasets, folders)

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
          <button onClick={onOpenFolder}>Open a folder…</button>
          <button className="primary" onClick={() => onOpen()}>
            Open a table…
          </button>
        </div>
      </div>
      {loading && (
        <div className="callout">
          <span className="spinner sm" /> {loading}
        </div>
      )}
      {groups.map((g) => {
        const skipped = g.info?.skipped ?? []
        const ignored = Object.entries(g.info?.ignored ?? {})
        return (
          <div key={g.folder} className="folder-card">
            <div className="folder-head">
              <IFolder size={16} />
              <b>{g.name}</b>
              <span className="muted small">
                {g.tables.length} table{g.tables.length === 1 ? '' : 's'} · {g.tables.reduce((n, t) => n + t.rows, 0).toLocaleString()} rows
              </span>
              <span className="grow" />
              <CloseButton title="Close this folder (the files are not changed)" label="Close folder" onClose={() => onClose({ folder: g.folder }, `folder ${g.name}`)} />
              <span className="muted small path">{g.folder}</span>
            </div>
            {(skipped.length > 0 || ignored.length > 0 || g.info?.limitHit) && (
              <details className="folder-skips">
                <summary>
                  {skipped.length > 0 ? `${skipped.length} file${skipped.length === 1 ? '' : 's'} not loaded` : 'Other files ignored'}
                  {g.info?.limitHit ? ' · limit reached (60 tables, 200 MB per file, 500 MB in all)' : ''}
                </summary>
                {skipped.length > 0 && (
                  <ul>
                    {skipped.map((x) => (
                      <li key={x.file}>
                        <code>{x.file}</code> <span className="muted">{x.reason}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {ignored.length > 0 && <div className="muted small">Not tables, so ignored: {ignored.map(([ext, c]) => `${c} ${ext}`).join(', ')}</div>}
              </details>
            )}
          </div>
        )
      })}
      {!d && !loading && <div className="empty">Nothing open yet. Open a table, or a folder of tables.</div>}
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
          <div className="muted small path path-row">
            <span>
              {d.folder && d.file ? `${baseName(d.folder)} › ${d.file}` : d.path}
              {d.sheet ? ` [${d.sheet}]` : ''}
            </span>
            <CloseButton title="Close this table (the file is not changed)" label="Close table" onClose={() => onClose({ names: [d.name] }, d.name)} />
          </div>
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
