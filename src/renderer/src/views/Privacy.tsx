import { useEffect, useState } from 'react'
import type { AuditEntry, Settings } from '@shared/types'
import { api } from '../api'

export function Privacy({ settings, setSettings, goStatement }: { settings: Settings; setSettings: (s: Settings) => void; goStatement: () => void }): JSX.Element {
  const [log, setLog] = useState<AuditEntry[]>([])
  const [open, setOpen] = useState<number | null>(null)
  const [py, setPy] = useState(settings.pythonPath)
  const load = (): void => {
    api.readAudit().then(setLog)
  }
  useEffect(load, [])
  const update = async (patch: Partial<Settings>): Promise<void> => setSettings(await api.updateSettings(patch))

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Privacy</h1>
          <p className="muted">
            Patient rows stay on this computer. The LLM gets the schema, aggregates and short result summaries. These controls
            make that checkable. Read the full <a onClick={goStatement}>privacy statement</a>.
          </p>
        </div>
      </div>

      <h2>Mode</h2>
      <div className="mode-grid">
        <button className={`mode ${settings.privacyMode === 'strict' ? 'on' : ''}`} onClick={() => update({ privacyMode: 'strict' })}>
          <b>Strict</b>
          <span className="muted small">Local LLM providers only. Cloud providers are blocked and never contacted.</span>
        </button>
        <button className={`mode ${settings.privacyMode === 'standard' ? 'on' : ''}`} onClick={() => update({ privacyMode: 'standard' })}>
          <b>Standard</b>
          <span className="muted small">
            Cloud models allowed with a minimal view: schema, aggregates and scrubbed result summaries. Output from code that may
            print rows is withheld.
          </span>
        </button>
      </div>
      <div className="callout">
        Enforced automatically on every request: no review step. Each answer carries a receipt showing what was sent and
        what stayed on this computer, and the audit log below keeps the exact payloads.
      </div>

      <h2>What is sent to the LLM</h2>
      <table className="plain">
        <tbody>
          <tr>
            <th />
            <th>Local provider</th>
            <th>Cloud provider</th>
          </tr>
          <tr>
            <td>Column names, types, missingness</td>
            <td>yes</td>
            <td>yes</td>
          </tr>
          <tr>
            <td>Numeric summaries (mean, quantiles)</td>
            <td>yes</td>
            <td>yes</td>
          </tr>
          <tr>
            <td>Category counts (under 5 shown as "&lt;5")</td>
            <td>yes</td>
            <td>only for columns with ≤ 12 categories</td>
          </tr>
          <tr>
            <td>Values of possibly identifying columns</td>
            <td>no</td>
            <td>no</td>
          </tr>
          <tr>
            <td>Printed output of the code it wrote</td>
            <td>yes, truncated</td>
            <td>scrubbed and truncated; withheld if the code may print rows</td>
          </tr>
          <tr>
            <td>Tables shown in the notebook</td>
            <td>first 30 rows as text</td>
            <td>shape and column names only</td>
          </tr>
          <tr>
            <td>Figures, raw files</td>
            <td>no</td>
            <td>no</td>
          </tr>
        </tbody>
      </table>
      <p className="muted small">
        Limits: these are safeguards, not guarantees. Aggregates from small cohorts can still reveal information, and column
        names themselves can be sensitive. Anything sent to a cloud provider, including Claude Code, leaves this computer.
      </p>

      <h2>Python</h2>
      <div className="row tight">
        <input className="grow" value={py} onChange={(e) => setPy(e.target.value)} />
        <button disabled={py === settings.pythonPath} onClick={() => update({ pythonPath: py })}>
          Save and restart kernel
        </button>
      </div>
      <p className="muted small">Needs pandas, numpy and matplotlib. scikit-learn and openpyxl are optional.</p>

      <div className="row space">
        <h2>Audit log</h2>
        <div className="row tight">
          <button onClick={load}>Refresh</button>
          <button onClick={() => api.openAuditFolder()}>Open folder</button>
        </div>
      </div>
      <p className="muted small">Every LLM request with its exact payload, every response, block, code run, file load and export. Stored locally as JSON lines.</p>
      <div className="audit">
        {log.length === 0 && <div className="muted">Empty.</div>}
        {log.map((e, i) => (
          <div key={i} className="audit-row" onClick={() => setOpen(open === i ? null : i)}>
            <div className="audit-line">
              <span className="muted small mono">{e.at.replace('T', ' ').slice(0, 19)}</span>
              <span className={`pill kind-${e.kind}`}>{e.kind}</span>
              {e.provider && <span>{e.provider}</span>}
              {e.locality && <span className={`pill ${e.locality}`}>{e.locality}</span>}
            </div>
            {open === i && <pre className="audit-detail">{typeof e.detail === 'string' ? e.detail : JSON.stringify(e.detail, null, 2)}</pre>}
          </div>
        ))}
      </div>
    </div>
  )
}
