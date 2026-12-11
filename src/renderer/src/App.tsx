import { SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AgentEvent, Cell, ChatItem, DatasetProfile, Session, SessionMeta, Settings } from '@shared/types'
import { api, errText, uid } from './api'
import { HistoryList } from './components/HistoryList'
import { Preloader } from './components/Preloader'
import { PrivacyStatement } from './components/PrivacyStatement'
import logo from './assets/logo.png'
import { IChat, IChevron, IGear, IPlus, ISpark, ITable, IUser } from './components/Icons'
import { ConnectorsView } from './views/Connectors'
import { Analyst } from './views/Analyst'
import { DataView } from './views/Data'
import { LumiLab } from './views/LumiLab'
import { Privacy } from './views/Privacy'
import { Providers } from './views/Providers'
import { SettingsView } from './views/Settings'

type View = 'analyst' | 'data' | 'lumi' | 'connectors' | 'providers' | 'privacy' | 'settings' | 'statement'

const NAV: { id: View; label: string; Icon: (p: { size?: number }) => JSX.Element; soon?: boolean }[] = [
  { id: 'analyst', label: 'Analyst', Icon: IChat },
  { id: 'data', label: 'Data', Icon: ITable },
  { id: 'lumi', label: 'Lumi Lab', Icon: ISpark, soon: true },
]

/** Pages reached from Settings (not in the sidebar). */
const SETTINGS_PAGES: View[] = ['providers', 'privacy', 'connectors', 'statement']

function blankSession(): Session {
  const now = new Date().toISOString()
  return { id: `s-${Date.now().toString(36)}-${uid()}`, title: 'New analysis', createdAt: now, updatedAt: now, turns: 0, items: [], cells: [], tables: [] }
}

function makeTitle(q: string): string {
  const t = q.replace(/\s+/g, ' ').trim()
  if (t.length <= 60) return t
  const cut = t.slice(0, 60)
  return cut.slice(0, cut.lastIndexOf(' ') > 30 ? cut.lastIndexOf(' ') : 60).replace(/[,.;:?!-]+$/, '') + '…'
}

const hasContent = (s: Session): boolean => s.items.length > 0 || s.cells.length > 0

/** Apply one streamed agent event to a session. */
function applyEvent(s: Session, e: AgentEvent): Session {
  const items = s.items
  switch (e.type) {
    case 'text-start':
      return { ...s, items: [...items, { id: e.id, kind: 'assistant', text: '', streaming: true }] }
    case 'delta':
      return { ...s, items: items.map((x) => (x.id === e.id ? { ...x, text: (x.text ?? '') + e.text } : x)) }
    case 'text-end':
      return {
        ...s,
        items: e.text ? items.map((x) => (x.id === e.id ? { ...x, text: e.text, streaming: false } : x)) : items.filter((x) => x.id !== e.id)
      }
    case 'cell': {
      const i = s.cells.findIndex((c) => c.id === e.cell.id)
      const cells = i < 0 ? [...s.cells, e.cell] : s.cells.map((c) => (c.id === e.cell.id ? e.cell : c))
      const withStep: ChatItem[] = items.some((x) => x.cellId === e.cell.id) ? items : [...items, { id: uid(), kind: 'step', cellId: e.cell.id }]
      return { ...s, cells, items: withStep }
    }
    case 'receipt':
      return { ...s, items: [...items, { id: uid(), kind: 'receipt', receipt: e.receipt }] }
    case 'note':
      return { ...s, items: [...items, { id: uid(), kind: 'note', text: e.text }] }
    case 'error':
      return { ...s, items: [...items, { id: uid(), kind: 'error', text: e.message }] }
    case 'done':
      return { ...s, items: items.map((x) => (x.streaming ? { ...x, streaming: false } : x)) }
    default:
      return s
  }
}

export default function App(): JSX.Element {
  const [booted, setBooted] = useState(false)
  const [view, setView] = useState<View>('analyst')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [datasets, setDatasets] = useState<DatasetProfile[]>([])
  const [activeDs, setActiveDs] = useState<string | null>(null)
  const [history, setHistory] = useState<SessionMeta[]>([])
  const [sessions, setSessions] = useState<Record<string, Session>>(() => {
    const s = blankSession()
    return { [s.id]: s }
  })
  const [currentId, setCurrentId] = useState<string>(() => Object.keys(sessions)[0])
  const [running, setRunning] = useState<Record<string, string>>({})
  const [kernelInfo, setKernelInfo] = useState<string>('starting')
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<number>()
  const dirty = useRef(new Set<string>())

  const current = sessions[currentId]
  const status = running[currentId] ?? null

  const notify = useCallback((t: string) => {
    setToast(t)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 5000)
  }, [])

  const updateSession = useCallback((id: string, fn: (s: Session) => Session) => {
    setSessions((all) => {
      if (!all[id]) return all
      dirty.current.add(id)
      return { ...all, [id]: fn(all[id]) }
    })
  }, [])

  // Autosave changed sessions (debounced). Empty sessions are not saved, so they never clutter history.
  useEffect(() => {
    const t = window.setTimeout(async () => {
      const ids = [...dirty.current]
      dirty.current.clear()
      let saved = false
      for (const id of ids) {
        const s = sessions[id]
        if (s && hasContent(s)) {
          await api.saveSession({ ...s, items: s.items.map((x) => (x.streaming ? { ...x, streaming: false } : x)) })
          saved = true
        }
      }
      if (saved) setHistory(await api.listSessions())
    }, 500)
    return () => window.clearTimeout(t)
  }, [sessions])

  // Appearance: resolve 'system' with the OS setting and keep <html data-theme> in sync.
  useEffect(() => {
    const pref = settings?.theme ?? 'dark'
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      const root = document.documentElement
      const next = pref === 'system' ? (mq.matches ? 'dark' : 'light') : pref
      if (root.dataset.theme === next) return
      root.classList.add('theme-switching')
      root.dataset.theme = next
      window.setTimeout(() => root.classList.remove('theme-switching'), 260)
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [settings?.theme])

  const refreshDatasets = useCallback(
    () =>
      api
        .datasets()
        .then((ds) => {
          setDatasets(ds)
          setActiveDs((cur) => (cur && ds.some((d) => d.name === cur) ? cur : (ds[0]?.name ?? null)))
          return ds
        })
        .catch(() => [] as DatasetProfile[]),
    []
  )

  const startKernel = useCallback(() => {
    setKernelInfo('starting')
    api
      .startKernel()
      .then((k) => {
        setKernelInfo(`Python ${k.python}`)
        refreshDatasets()
      })
      .catch((e) => setKernelInfo(`error: ${errText(e)}`))
  }, [refreshDatasets])

  useEffect(() => {
    api.getSettings().then(setSettings)
    api.listSessions().then(setHistory)
  }, [])

  // Start the Python kernel only after the startup check has passed (or was completed).
  useEffect(() => {
    if (!booted) return
    api.getSettings().then(setSettings)
    startKernel()
  }, [booted, startKernel])

  useEffect(
    () =>
      api.onAgentEvent(({ sessionId, event }) => {
        if (event.type === 'status') setRunning((r) => ({ ...r, [sessionId]: event.text }))
        else if (event.type === 'done')
          setRunning((r) => {
            const { [sessionId]: _, ...rest } = r
            return rest
          })
        updateSession(sessionId, (s) => ({ ...applyEvent(s, event), updatedAt: new Date().toISOString() }))
        if (event.type === 'cell' && event.cell.status !== 'running') refreshDatasets()
      }),
    [updateSession, refreshDatasets]
  )

  const ask = async (q: string): Promise<void> => {
    const id = currentId
    const tables = datasets.map((d) => ({ name: d.name, path: d.path })).filter((t) => t.path)
    updateSession(id, (s) => ({
      ...s,
      title: s.turns === 0 ? makeTitle(q) : s.title,
      turns: s.turns + 1,
      updatedAt: new Date().toISOString(),
      tables: [...s.tables, ...tables.filter((t) => !s.tables.some((x) => x.name === t.name))],
      items: [...s.items, { id: uid(), kind: 'user', text: q }]
    }))
    setRunning((r) => ({ ...r, [id]: 'Starting' }))
    try {
      await api.runAgent(id, q)
    } catch (e) {
      updateSession(id, (s) => ({ ...s, items: [...s.items, { id: uid(), kind: 'error', text: errText(e) }] }))
      setRunning((r) => {
        const { [id]: _, ...rest } = r
        return rest
      })
    }
  }

  const setCells = useCallback(
    (fn: SetStateAction<Cell[]>) => updateSession(currentId, (s) => ({ ...s, cells: typeof fn === 'function' ? fn(s.cells) : fn })),
    [currentId, updateSession]
  )

  const runCell = async (id: string, source: string): Promise<void> => {
    const sid = currentId
    const patch = (fn: (c: Cell) => Cell): void => updateSession(sid, (s) => ({ ...s, cells: s.cells.map((c) => (c.id === id ? fn(c) : c)) }))
    patch((c) => ({ ...c, source, status: 'running', outputs: [] }))
    try {
      const r = await api.exec(source)
      patch((c) => ({ ...c, status: r.ok ? 'done' : 'error', outputs: r.outputs, durationMs: r.durationMs }))
      refreshDatasets()
    } catch (e) {
      patch((c) => ({ ...c, status: 'error', outputs: [{ type: 'error', ename: 'KernelError', evalue: errText(e), traceback: '' }] }))
    }
  }

  const openData = async (sample = false): Promise<void> => {
    try {
      const loaded = sample ? [await api.loadSample()] : await api.openData()
      if (!loaded.length) return
      await refreshDatasets()
      setActiveDs(loaded[0].name)
      const pii = loaded.flatMap((d) => d.columns.filter((c) => c.piiFlags.length).map((c) => c.name))
      notify(
        `Loaded ${loaded.map((d) => `${d.name} · ${d.rows.toLocaleString()} rows`).join(', ')}` +
          (pii.length ? ` · ${pii.length} possibly identifying column${pii.length > 1 ? 's' : ''} (${pii.slice(0, 3).join(', ')}) kept local` : '')
      )
    } catch (e) {
      notify(`Could not load: ${errText(e)}`)
    }
  }

  const newChat = (): void => {
    setView('analyst')
    // Reuse the current session if it is still empty.
    if (current && !hasContent(current)) return
    const s = blankSession()
    setSessions((all) => ({ ...all, [s.id]: s }))
    setCurrentId(s.id)
  }

  const openSession = async (id: string): Promise<void> => {
    setView('analyst')
    let s: Session | null | undefined = sessions[id]
    if (!s) {
      s = await api.getSession(id)
      if (!s) {
        notify('That analysis could not be opened.')
        setHistory(await api.listSessions())
        return
      }
      const loaded = s
      setSessions((all) => ({ ...all, [id]: loaded }))
    }
    // Drop the empty session we are leaving.
    setSessions((all) => {
      const cur = all[currentId]
      if (cur && currentId !== id && !hasContent(cur)) {
        const { [currentId]: _, ...rest } = all
        return rest
      }
      return all
    })
    setCurrentId(id)
    // Reopen the tables this analysis used, if they are not loaded any more.
    const loadedNames = new Set(datasets.map((d) => d.name))
    const missing = s.tables.filter((t) => !loadedNames.has(t.name))
    if (missing.length) {
      const failed: string[] = []
      for (const t of missing) {
        try {
          await api.loadTable(t.path, t.name)
        } catch {
          failed.push(t.name)
        }
      }
      await refreshDatasets()
      notify(
        failed.length
          ? `Could not reopen ${failed.join(', ')}: the file may have moved. Earlier results are still shown.`
          : `Reopened ${missing.map((t) => t.name).join(', ')} for this analysis.`
      )
    }
    const first = s.tables[0]?.name
    if (first) setActiveDs(first)
  }

  const patchSession = async (id: string, patch: { title?: string; pinned?: boolean }): Promise<void> => {
    // Keep the in-memory copy in step, so a later autosave does not undo the change.
    setSessions((all) => (all[id] ? { ...all, [id]: { ...all[id], ...patch } } : all))
    setHistory(await api.patchSession(id, patch))
  }

  const removeSession = async (id: string): Promise<void> => {
    setHistory(await api.deleteSession(id))
    setRunning((r) => {
      const { [id]: _, ...rest } = r
      return rest
    })
    setSessions((all) => {
      const { [id]: _, ...rest } = all
      return rest
    })
    if (id === currentId) {
      const s = blankSession()
      setSessions((all) => ({ ...all, [s.id]: s }))
      setCurrentId(s.id)
    }
  }

  const provider = settings?.providers.find((p) => p.id === settings.activeProviderId)
  const kernelOk = kernelInfo.startsWith('Python')
  const runningIds = useMemo(() => new Set(Object.keys(running)), [running])

  if (!booted) return <Preloader onDone={() => setBooted(true)} />

  return (
    <div className="app">
      <div className="titlebar" />
      <aside className="sidebar">
        <div className="brand">
          <img className="logo" src={logo} alt="" />
          <div>
            <div className="brand-name">NeuroTabs Studio</div>
            <div className="brand-sub">private data analyst</div>
          </div>
        </div>
        <button className="new-btn" onClick={newChat}>
          <IPlus size={15} /> New analysis
        </button>
        <nav>
          {NAV.map(({ id, label, Icon, soon }) => (
            <button key={id} className={`nav ${view === id ? 'on' : ''}`} onClick={() => setView(id)}>
              <Icon size={16} />
              <span>{label}</span>
              {soon && <span className="soon">soon</span>}
            </button>
          ))}
        </nav>

        <HistoryList
          sessions={history}
          currentId={view === 'analyst' ? currentId : null}
          running={runningIds}
          onOpen={openSession}
          onDelete={removeSession}
          onPatch={patchSession}
        />

        <div className="side-tables">
          <div className="side-title">
            Tables
            <button className="side-add-icon" title="Open table" onClick={() => openData()}>
              <IPlus size={13} />
            </button>
          </div>
          {datasets.length === 0 && <div className="side-empty">No table open</div>}
          {datasets.map((d) => (
            <button
              key={d.name}
              className={`side-ds ${activeDs === d.name ? 'on' : ''}`}
              title={d.path}
              onClick={() => {
                setActiveDs(d.name)
                setView('analyst')
              }}
            >
              <span className="ds-name">{d.name}</span>
              <span className="ds-dim">
                {d.rows.toLocaleString()} × {d.cols}
              </span>
            </button>
          ))}
        </div>
        <div className="side-foot">
          <button
            className="status-strip"
            onClick={() => setView('settings')}
            title={`${kernelOk ? `Local kernel: ${kernelInfo}` : 'Kernel: ' + kernelInfo}\n${provider ? `AI model: ${provider.name}${provider.model ? ' · ' + provider.model : ''} (${provider.locality})` : 'No AI model chosen'}\n${settings?.privacyMode === 'strict' ? 'Privacy: strict, local models only' : 'Privacy: rows never leave this computer'}`}
          >
            <span className={`dot ${kernelOk ? 'ok' : kernelInfo.startsWith('error') ? 'bad' : 'idle'}`} />
            <span className="strip-text">{kernelOk ? kernelInfo : kernelInfo.startsWith('error') ? 'Python error' : 'Starting…'}</span>
            <span className={`dot ${provider ? (provider.locality === 'local' ? 'ok' : 'cloud') : 'bad'}`} />
            <span className="strip-text">{provider ? provider.name : 'No AI model'}</span>
          </button>
          <div className="account-row">
            <button className="account-btn" onClick={() => setView('settings')} title="Account and teams">
              <span className="avatar">
                <IUser size={14} />
              </span>
              <span className="account-text">
                <span>Local profile</span>
                <span className="account-sub">Sign in · Teams soon</span>
              </span>
            </button>
            <button className={`icon-btn gear ${view === 'settings' || SETTINGS_PAGES.includes(view) ? 'on' : ''}`} onClick={() => setView('settings')} title="Settings">
              <IGear size={16} />
            </button>
          </div>
        </div>
      </aside>

      <main className="content">
        <div key={view === 'analyst' ? `analyst-${currentId}` : view} className="view-anim">
          {SETTINGS_PAGES.includes(view) && (
            <button className="back-link" onClick={() => setView('settings')}>
              <span className="back-chev">
                <IChevron size={12} />
              </span>
              Settings
            </button>
          )}
          {view === 'analyst' && settings && current && (
            <Analyst
              title={hasContent(current) ? current.title : 'New analysis'}
              onRename={(t) => patchSession(currentId, { title: t })}
              settings={settings}
              datasets={datasets}
              activeDs={activeDs}
              setActiveDs={setActiveDs}
              cells={current.cells}
              setCells={setCells}
              items={current.items}
              status={status}
              onAsk={ask}
              onRunCell={runCell}
              onOpenData={openData}
              onCancel={() => api.cancelAgent(currentId)}
              onRestartKernel={() =>
                api.restartKernel().then(() => {
                  refreshDatasets()
                  notify('Kernel restarted: variables cleared. Reopen your tables.')
                })
              }
              onExport={async () => {
                const f = await api.exportNotebook(current.cells)
                if (f) notify(`Saved ${f} (code only, no patient data)`)
              }}
              goProviders={() => setView('providers')}
              goStatement={() => setView('statement')}
              goConnectors={() => setView('connectors')}
            />
          )}
          {view === 'data' && <DataView datasets={datasets} onOpen={openData} />}
          {view === 'lumi' && <LumiLab datasets={datasets} />}
          {view === 'connectors' && <ConnectorsView />}
          {view === 'statement' && (
            <div className="page">
              <div className="page-head">
                <div>
                  <h1>Privacy statement</h1>
                </div>
              </div>
              <PrivacyStatement />
            </div>
          )}
          {view === 'settings' && settings && (
            <SettingsView settings={settings} setSettings={setSettings} goModels={() => setView('providers')} goPrivacy={() => setView('privacy')} goStatement={() => setView('statement')} goConnectors={() => setView('connectors')} />
          )}
          {view === 'providers' && settings && <Providers settings={settings} setSettings={setSettings} />}
          {view === 'privacy' && settings && (
            <Privacy
              goStatement={() => setView('statement')}
              settings={settings}
              setSettings={(s) => {
                setSettings(s)
                if (s.pythonPath !== settings.pythonPath) startKernel()
              }}
            />
          )}
        </div>
      </main>
      {toast && (
        <div className="toast" key={toast}>
          {toast}
        </div>
      )}
    </div>
  )
}
