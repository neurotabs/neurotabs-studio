import { Dispatch, SetStateAction, useEffect, useMemo, useRef, useState } from 'react'
import type { Cell, ChatItem, DatasetProfile, FolderInfo, Settings } from '@shared/types'
import { uid } from '../api'
import { folderGroups, folderKey, resolveScope, singleTables, type Scope } from '../scope'
import { CellView } from '../components/CellView'
import { ConnectorMenu } from '../components/ConnectorMenu'
import { ModelPicker } from '../components/ModelPicker'
import {
  IArrowUp, IBook, IClose, IDownload, IFile, IFolder, IGroups, IPlus, IPulse, IRefresh, IShield, ISpark, IStop, ITable, ITarget
} from '../components/Icons'
import { Markdown } from '../components/Markdown'
import { ReceiptChip } from '../components/ReceiptChip'
import { StepCard } from '../components/StepCard'

interface Props {
  title: string
  onRename: (title: string) => void
  settings: Settings
  datasets: DatasetProfile[]
  activeDs: string | null
  setActiveDs: (n: string) => void
  cells: Cell[]
  setCells: Dispatch<SetStateAction<Cell[]>>
  items: ChatItem[]
  status: string | null
  onAsk: (q: string) => void
  onRunCell: (id: string, source: string) => void
  onOpenData: (sample?: boolean) => void
  onOpenFolder: () => void
  folders: FolderInfo[]
  onCancel: () => void
  onRestartKernel: () => void
  onExport: () => void
  goProviders: () => void
  goModels: () => void
  setSettings: (s: Settings) => void
  goStatement: () => void
  goConnectors: () => void
}

interface Workflow {
  key: string
  title: string
  sub: string
  Icon: (p: { size?: number }) => JSX.Element
  prompt?: string
  soon?: boolean
}

const LUMI_TILES: Workflow[] = [
  { key: 'augment', title: 'Augment cohort', sub: 'More patients like a rare subgroup', Icon: ISpark, soon: true },
  { key: 'simulate', title: 'Simulate patients', sub: 'Virtual cohort for in silico experiments', Icon: ISpark, soon: true }
]

function workflows(scope: Scope | null): Workflow[] {
  if (scope?.kind === 'folder') {
    const f = scope.label
    return [
      {
        key: 'explore', title: "What's in this folder?", sub: 'Every table: size, contents and how they connect', Icon: IFolder,
        prompt: `Give me an overview of the folder ${f}: for each table say what it seems to hold (rows, columns, main variables), which tables link to each other and through which columns, and any data-quality problems.`
      },
      {
        key: 'quality', title: 'Data quality, table by table', sub: 'Missing values, duplicates, odd values', Icon: IPulse,
        prompt: `Check data quality in every table of ${f}: missing values, duplicate rows, implausible values and inconsistent codes. Summarise table by table.`
      },
      {
        key: 'link', title: 'Link the tables', sub: 'Find the keys and test the joins', Icon: IGroups,
        prompt: `Use nt.links() to find the columns that link the tables in ${f}. Check that the joins work (how many rows match, duplicated keys) and tell me which tables can be combined into one table for analysis.`
      },
      ...LUMI_TILES
    ]
  }
  const d: DatasetProfile | undefined = scope?.tables[0]
  const ds = d?.name ?? 'the table'
  const outcome = d?.outcomes[0]
  const group = d?.groups[0] ?? outcome
  return [
    {
      key: 'profile', title: 'Profile & data quality', sub: 'Describe the data, missing values, plausibility', Icon: IPulse,
      prompt: `Profile ${ds}: describe the cohort, check data quality, missing data patterns and clinical plausibility of the values.`
    },
    {
      key: 'table1', title: 'Table 1', sub: group ? `Baseline characteristics by ${group}` : 'Baseline characteristics', Icon: ITable,
      prompt: `Build Table 1 for ${ds}${group ? ` stratified by ${group}` : ''}, and summarise the main differences.`
    },
    {
      key: 'compare', title: 'Compare groups', sub: outcome ? `What differs by ${outcome}?` : 'Which characteristics differ?', Icon: IGroups,
      prompt: outcome
        ? `In ${ds}, which characteristics are associated with ${outcome}? Report effect sizes and adjust for age and sex if present.`
        : `In ${ds}, compare the main groups and report which characteristics differ.`
    },
    {
      key: 'predict', title: 'Predict an outcome', sub: outcome ? `Model ${outcome}, discrimination & calibration` : 'Discrimination & calibration', Icon: ITarget,
      prompt: `Predict ${outcome ?? 'the main outcome'} in ${ds}. Compare logistic regression with gradient boosting and report AUROC with 95% CI and calibration. Is the model trustworthy at this sample size?`
    },
    ...LUMI_TILES
  ]
}

/** While streaming, show only the prose before the code fence; code appears as a step card. */
function visibleText(t: string, streaming?: boolean): { text: string; writingCode: boolean } {
  if (!streaming) return { text: t, writingCode: false }
  const i = t.indexOf('```')
  return i >= 0 ? { text: t.slice(0, i), writingCode: true } : { text: t, writingCode: false }
}

export function Analyst(p: Props): JSX.Element {
  const [q, setQ] = useState('')
  const [nbOpen, setNbOpen] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const provider = p.settings.providers.find((x) => x.id === p.settings.activeProviderId)
  const busy = p.status !== null
  const scope = useMemo(() => resolveScope(p.datasets, p.activeDs, p.folders), [p.datasets, p.activeDs, p.folders])
  const ds = scope?.kind === 'table' ? scope.tables[0] : undefined // the table, when one table is selected
  const groups = useMemo(() => folderGroups(p.datasets, p.folders), [p.datasets, p.folders])
  const singles = useMemo(() => singleTables(p.datasets), [p.datasets])
  const flows = useMemo(() => workflows(scope), [scope])
  const cellIndex = useMemo(() => new Map(p.cells.map((c, i) => [c.id, i])), [p.cells])

  // Follow the conversation while the user is near the bottom.
  useEffect(() => {
    const el = scroller.current
    if (!p.items.length) return
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 240) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [p.items, p.cells, p.status])

  useEffect(() => {
    if (input.current) {
      input.current.style.height = 'auto'
      input.current.style.height = Math.min(input.current.scrollHeight, 200) + 'px'
    }
  }, [q])

  const send = (text: string): void => {
    const t = text.trim()
    if (!t || busy || !provider) return
    setQ('')
    p.onAsk(t)
  }

  const empty = p.items.length === 0

  return (
    <div className="analyst">
      <div className="analyst-main">
        <header className="topbar">
          {renaming !== null ? (
            <input
              className="topbar-edit"
              autoFocus
              value={renaming}
              onChange={(e) => setRenaming(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={() => {
                if (renaming.trim()) p.onRename(renaming.trim())
                setRenaming(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') setRenaming(null)
              }}
            />
          ) : (
            <button
              className="topbar-title"
              title={empty ? undefined : 'Rename'}
              disabled={empty}
              onClick={() => setRenaming(p.title)}
            >
              {p.title}
            </button>
          )}
          <div className="grow" />
          <button className={`top-btn ${nbOpen ? 'on' : ''}`} onClick={() => setNbOpen((v) => !v)}>
            <IBook size={15} /> Notebook{p.cells.length ? <span className="count">{p.cells.length}</span> : null}
          </button>
        </header>

        <div className="scroller" ref={scroller}>
          <div className="column">
            {empty ? (
              <div className="hero">
                <div className="hero-badge">
                  <IShield size={13} /> Your data stays on this computer
                </div>
                <h1 className="hero-title">What do you want to learn from your data?</h1>
                <p className="hero-sub">
                  Ask in plain language. The AI plans the analysis, your computer runs it, and every result comes with the code
                  that made it.
                </p>
                <div className="hero-special">
                  Works with any table · Specialised in <b>health & biomedical data</b> with Lumi
                </div>

                {!scope ? (
                  <div className="drop">
                    <div className="drop-icon">
                      <IFile size={22} />
                    </div>
                    <div className="drop-title">Open a table or a folder to begin</div>
                    <div className="drop-sub">CSV, Excel or Parquet. A folder opens every table inside it. Read in place, never uploaded.</div>
                    <div className="row center">
                      <button className="btn primary" onClick={() => p.onOpenData()}>
                        Open a table
                      </button>
                      <button className="btn primary" onClick={() => p.onOpenFolder()}>
                        Open a folder
                      </button>
                      <button className="btn" onClick={() => p.onOpenData(true)}>
                        Try the demo cohort
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="ds-card">
                    <div className="ds-card-icon">{scope.kind === 'folder' ? <IFolder size={18} /> : <ITable size={18} />}</div>
                    <div className="grow">
                      <div className="ds-card-name">{scope.label}</div>
                      <div className="ds-card-sub">
                        {scope.kind === 'folder' ? (
                          <>
                            {scope.tables.length} tables · {scope.tables.reduce((n, t) => n + t.rows, 0).toLocaleString()} rows in total ·{' '}
                            {scope.tables.slice(0, 4).map((t) => t.name).join(', ')}
                            {scope.tables.length > 4 ? ` and ${scope.tables.length - 4} more` : ''}
                            {scope.group?.info?.skipped.length ? ` · ${scope.group.info.skipped.length} file(s) not loaded (see Data)` : ''}
                          </>
                        ) : (
                          ds && (
                            <>
                              {ds.rows.toLocaleString()} rows · {ds.cols} columns
                              {ds.outcomes[0] ? ` · outcome? ${ds.outcomes[0]}` : ''}
                              {ds.columns.some((c) => c.piiFlags.length) ? ` · ${ds.columns.filter((c) => c.piiFlags.length).length} identifying column(s) kept local` : ''}
                            </>
                          )
                        )}
                      </div>
                    </div>
                    <button className="btn ghost sm" onClick={() => p.onOpenData()}>
                      <IPlus size={13} /> Table
                    </button>
                    <button className="btn ghost sm" onClick={() => p.onOpenFolder()}>
                      <IPlus size={13} /> Folder
                    </button>
                  </div>
                )}

                <div className="flows">
                  {flows.map((f, i) => (
                    <button
                      key={f.key}
                      className={`flow ${f.soon ? 'soon-flow' : ''}`}
                      style={{ animationDelay: `${60 + i * 35}ms` }}
                      disabled={f.soon || !scope || !provider || busy}
                      onClick={() => f.prompt && send(f.prompt)}
                      title={f.soon ? 'Runs on the Lumi model, still in research' : f.prompt}
                    >
                      <span className="flow-icon">
                        <f.Icon size={17} />
                      </span>
                      {f.soon && <span className="soon flow-soon">Lumi · soon</span>}
                      <span className="flow-title">{f.title}</span>
                      <span className="flow-sub">{f.sub}</span>
                    </button>
                  ))}
                </div>
                {!provider && (
                  <div className="hint">
                    Choose an AI model first: <a onClick={p.goProviders}>set one up</a>. A local model (Ollama, LM Studio) keeps
                    everything on this computer.
                  </div>
                )}
              </div>
            ) : (
              <div className="thread">
                {p.items.map((it) => {
                  switch (it.kind) {
                    case 'user':
                      return (
                        <div key={it.id} className="msg-user">
                          {it.text}
                        </div>
                      )
                    case 'assistant': {
                      const v = visibleText(it.text ?? '', it.streaming)
                      return (
                        <div key={it.id} className="msg-ai">
                          {v.text.trim() ? <Markdown text={v.text} /> : !v.writingCode && <span className="typing"><i /><i /><i /></span>}
                          {v.writingCode && <div className="writing">Writing analysis code…</div>}
                        </div>
                      )
                    }
                    case 'step': {
                      const c = p.cells.find((x) => x.id === it.cellId)
                      return c ? <StepCard key={it.id} cell={c} index={cellIndex.get(c.id) ?? 0} /> : null
                    }
                    case 'receipt':
                      return <ReceiptChip key={it.id} r={it.receipt!} />
                    case 'note':
                      return (
                        <div key={it.id} className="msg-note">
                          {it.text}
                        </div>
                      )
                    case 'error':
                      return (
                        <div key={it.id} className="msg-error">
                          {it.text}
                        </div>
                      )
                  }
                })}
                {busy && !p.items.some((x) => x.streaming) && (
                  <div className="status-line">
                    <span className="pulse-dot" /> {p.status}…
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="composer-wrap">
          <form
            className={`composer ${busy ? 'busy' : ''}`}
            onSubmit={(e) => {
              e.preventDefault()
              send(q)
            }}
          >
            <textarea
              ref={input}
              rows={1}
              placeholder={!provider ? 'Choose an AI model to start…' : scope ? (scope.kind === 'folder' ? `Ask about the ${scope.label} folder…` : `Ask about ${scope.label}…`) : 'Open a table or a folder, then ask about it…'}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send(q)
                }
              }}
            />
            <div className="composer-bar">
              <ConnectorMenu onManage={p.goConnectors} />
              {p.datasets.length > 0 && (
                <label className="pill-select">
                  {scope?.kind === 'folder' ? <IFolder size={13} /> : <ITable size={13} />}
                  <select value={scope?.key} onChange={(e) => p.setActiveDs(e.target.value)} title="What your questions are about">
                    {groups.map((g) => (
                      <optgroup key={g.folder} label={`${g.name} (folder)`}>
                        <option value={folderKey(g.folder)}>All {g.tables.length} tables</option>
                        {g.tables.map((t) => (
                          <option key={t.name} value={t.name}>
                            {t.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    {groups.length > 0 && singles.length > 0 ? (
                      <optgroup label="Single tables">
                        {singles.map((t) => (
                          <option key={t.name} value={t.name}>
                            {t.name}
                          </option>
                        ))}
                      </optgroup>
                    ) : (
                      singles.map((t) => (
                        <option key={t.name} value={t.name}>
                          {t.name}
                        </option>
                      ))
                    )}
                  </select>
                </label>
              )}
              <ModelPicker settings={p.settings} setSettings={p.setSettings} goProviders={p.goProviders} goModels={p.goModels} />
              <div className="grow" />
              {busy ? (
                <button type="button" className="send stop" onClick={p.onCancel} title="Stop">
                  <IStop size={14} />
                </button>
              ) : (
                <button className="send" type="submit" disabled={!q.trim() || !provider} title="Send (Enter)">
                  <IArrowUp size={16} />
                </button>
              )}
            </div>
          </form>
          <div className="composer-foot">
            AI can make mistakes. Results are for research, not clinical decisions. <a onClick={p.goStatement}>Privacy statement</a>
          </div>
        </div>
      </div>

      <aside className={`nb-panel ${nbOpen ? 'open' : ''}`}>
        <div className="nb-head">
          <IBook size={15} />
          <span className="nb-title">Notebook</span>
          <span className="grow" />
          <button className="icon-btn" title="Restart kernel (clears variables)" onClick={p.onRestartKernel}>
            <IRefresh size={14} />
          </button>
          <button className="icon-btn" title="Export .ipynb (code only)" onClick={p.onExport} disabled={!p.cells.length}>
            <IDownload size={14} />
          </button>
          <button className="icon-btn" title="Close" onClick={() => setNbOpen(false)}>
            <IClose size={14} />
          </button>
        </div>
        <div className="nb-body">
          {p.cells.length === 0 && <div className="nb-empty">Every step the AI runs appears here as an editable cell. You can also write your own.</div>}
          {p.cells.map((c, i) => (
            <CellView
              key={c.id}
              cell={c}
              index={i}
              onRun={(src) => p.onRunCell(c.id, src)}
              onDelete={() => p.setCells((cs) => cs.filter((x) => x.id !== c.id))}
            />
          ))}
          <button
            className="btn ghost add-cell"
            onClick={() => {
              const c: Cell = { id: uid(), source: '', origin: 'user', status: 'idle', outputs: [] }
              p.setCells((cs) => [...cs, c])
              setTimeout(() => document.querySelector<HTMLTextAreaElement>(`#cell-${c.id} textarea`)?.focus(), 40)
            }}
          >
            <IPlus size={13} /> Code cell
          </button>
        </div>
      </aside>
    </div>
  )
}
