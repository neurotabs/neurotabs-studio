import { useEffect, useRef, useState } from 'react'
import type { CheckItem, SetupReport } from '@shared/types'
import { api, errText } from '../api'
import logo from '../assets/logo.png'
import { ICheck, IChevron, IClose } from './Icons'
import { PrivacyStatement } from './PrivacyStatement'

type Phase = 'checking' | 'review' | 'installing' | 'failed' | 'ready'

const GROUPS: { id: CheckItem['group']; label: string }[] = [
  { id: 'python', label: 'Python' },
  { id: 'packages', label: 'Analysis packages' },
  { id: 'ai', label: 'AI model' },
  { id: 'system', label: 'This computer' }
]

function StateIcon({ s }: { s: CheckItem['state'] }): JSX.Element {
  if (s === 'ok') return <span className="ck ok"><ICheck size={11} /></span>
  if (s === 'missing' || s === 'outdated') return <span className="ck bad"><IClose size={10} /></span>
  if (s === 'warn') return <span className="ck warn">!</span>
  return <span className="ck info">i</span>
}

/** Startup screen: checks this computer, and installs what is missing only after the user clicks Proceed. */
export function Preloader({ onDone }: { onDone: () => void }): JSX.Element {
  const [phase, setPhase] = useState<Phase>('checking')
  const [report, setReport] = useState<SetupReport | null>(null)
  const [withOptional, setWithOptional] = useState(true)
  const [log, setLog] = useState<string[]>([])
  const [showLog, setShowLog] = useState(false)
  const [showPrivacy, setShowPrivacy] = useState(false)
  const [pyPath, setPyPath] = useState('')
  const [leaving, setLeaving] = useState(false)
  const logEnd = useRef<HTMLDivElement>(null)
  const started = useRef(Date.now())

  const finish = (): void => {
    setLeaving(true)
    window.setTimeout(onDone, 320)
  }

  const check = async (): Promise<void> => {
    setPhase('checking')
    try {
      const r = await api.checkDevice()
      setReport(r)
      setPyPath(r.pythonPath)
      // Keep the splash up briefly so it does not flash.
      const wait = Math.max(0, 1100 - (Date.now() - started.current))
      window.setTimeout(() => setPhase(r.ready ? 'ready' : 'review'), wait)
    } catch (e) {
      setLog((l) => [...l, errText(e)])
      setPhase('failed')
    }
  }

  useEffect(() => {
    check()
    return api.onSetupLog((line) => setLog((l) => [...l.slice(-400), line]))
  }, [])

  // Everything required is in place: continue into the app on its own.
  useEffect(() => {
    if (phase === 'ready') {
      const t = window.setTimeout(finish, 700)
      return () => window.clearTimeout(t)
    }
  }, [phase])

  useEffect(() => logEnd.current?.scrollIntoView({ block: 'nearest' }), [log, showLog])

  const optional = report?.items.filter((i) => !i.required && i.pip && i.state !== 'ok').map((i) => i.pip!) ?? []
  const toInstall = [...(report?.installable ?? []), ...(withOptional ? optional : [])]

  const install = async (): Promise<void> => {
    setPhase('installing')
    setLog([])
    const ok = await api.installPackages(toInstall).catch(() => false)
    if (!ok) {
      setPhase('failed')
      setShowLog(true)
      return
    }
    started.current = Date.now()
    await check()
  }

  const missingRequired = report?.items.filter((i) => i.required && i.state !== 'ok') ?? []
  const firstRun = phase === 'review' || phase === 'installing' || phase === 'failed'

  return (
    <div className={`preloader ${leaving ? 'leaving' : ''}`}>
      <div className="titlebar" />
      <div className={`pre-card ${firstRun ? 'wide' : ''}`}>
        <div className="pre-brand">
          <div className={`pre-logo ${phase === 'checking' || phase === 'installing' ? 'busy' : ''}`}>
            <img src={logo} alt="" />
          </div>
          <div>
            <div className="pre-name">NeuroTabs Studio</div>
            <div className="pre-sub">
              {phase === 'checking' && 'Checking your computer…'}
              {phase === 'ready' && 'Everything is ready'}
              {phase === 'review' && (report?.needsPython ? 'Python is needed to analyse data' : 'A few things need to be installed first')}
              {phase === 'installing' && `Installing ${toInstall.length} package${toInstall.length > 1 ? 's' : ''}…`}
              {phase === 'failed' && 'Installation did not finish'}
            </div>
          </div>
        </div>

        {phase === 'checking' && !report && (
          <div className="pre-progress">
            <span />
          </div>
        )}

        {report && (
          <div className="pre-groups">
            {GROUPS.map((g) => {
              const list = report.items.filter((i) => i.group === g.id)
              if (!list.length) return null
              return (
                <div key={g.id} className="pre-group">
                  <div className="pre-group-title">{g.label}</div>
                  {list.map((i, n) => (
                    <div key={i.id} className={`pre-item ${i.state}`} style={{ animationDelay: `${n * 40}ms` }}>
                      <StateIcon s={i.state} />
                      <span className="pre-item-label">
                        {i.label}
                        {i.required && i.state !== 'ok' && <span className="pre-req">required</span>}
                      </span>
                      <span className="pre-item-detail" title={i.detail}>
                        {i.detail}
                      </span>
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        )}

        {phase === 'review' && report && !report.needsPython && (
          <div className="pre-action">
            <div className="pre-explain">
              NeuroTabs Studio will install{' '}
              <b>{report.installable.length ? report.installable.join(', ') : 'nothing required'}</b>
              {optional.length > 0 && withOptional ? <> and optional <b>{optional.join(', ')}</b></> : null} into your own Python
              with pip (from the Python Package Index). Nothing else on your computer is changed.
            </div>
            {optional.length > 0 && (
              <label className="pre-check">
                <input type="checkbox" checked={withOptional} onChange={(e) => setWithOptional(e.target.checked)} />
                Also install optional packages ({optional.join(', ')}) for Excel and Parquet files
              </label>
            )}
            <div className="pre-buttons">
              {missingRequired.length === 0 && (
                <button className="btn ghost" onClick={finish}>
                  Skip for now
                </button>
              )}
              <button className="btn primary" onClick={install} disabled={toInstall.length === 0}>
                Proceed to install
              </button>
            </div>
          </div>
        )}

        {phase === 'review' && report?.needsPython && (
          <div className="pre-action">
            <div className="pre-explain">
              NeuroTabs Studio runs your analyses with Python {`3.9+`} on this computer. Install Python from python.org (tick
              "Add python.exe to PATH"), then check again. If Python is already installed somewhere else, enter its path.
            </div>
            <div className="pre-path">
              <input value={pyPath} onChange={(e) => setPyPath(e.target.value)} placeholder="python or C:\path\to\python.exe" />
              <button
                className="btn"
                onClick={async () => {
                  await api.updateSettings({ pythonPath: pyPath.trim() || 'python' })
                  check()
                }}
              >
                Use this path
              </button>
            </div>
            <div className="pre-buttons">
              <button className="btn" onClick={() => api.openExternal('https://www.python.org/downloads/')}>
                Download Python
              </button>
              <button className="btn primary" onClick={check}>
                Check again
              </button>
            </div>
          </div>
        )}

        {(phase === 'installing' || phase === 'failed' || log.length > 0) && (
          <div className="pre-log-wrap">
            {phase === 'installing' && (
              <div className="pre-progress indeterminate">
                <span />
              </div>
            )}
            <button className="pre-log-toggle" onClick={() => setShowLog((v) => !v)}>
              <span className={`chev ${showLog ? 'open' : ''}`}>
                <IChevron size={11} />
              </span>
              {showLog ? 'Hide details' : 'Show details'}
              {phase === 'installing' && log.length > 0 && <span className="pre-log-last">{log[log.length - 1]}</span>}
            </button>
            <div className={`collapse ${showLog ? 'open' : ''}`}>
              <div>
                <pre className="pre-log">
                  {log.join('\n')}
                  <div ref={logEnd} />
                </pre>
              </div>
            </div>
          </div>
        )}

        {phase === 'failed' && (
          <div className="pre-action">
            <div className="pre-explain bad">
              Some packages could not be installed. Check your internet connection and the details above, then try again. You
              can also install them yourself with: <code>python -m pip install --user {toInstall.join(' ')}</code>
            </div>
            <div className="pre-buttons">
              <button className="btn ghost" onClick={check}>
                Check again
              </button>
              <button className="btn primary" onClick={install}>
                Try again
              </button>
            </div>
          </div>
        )}

        <div className="pre-foot">
          <span>{firstRun ? 'Nothing is installed until you click Proceed.' : 'Your data stays on this computer.'}</span>
          <a onClick={() => setShowPrivacy(true)}>Privacy statement</a>
        </div>
      </div>

      {showPrivacy && (
        <div className="modal-back" onClick={() => setShowPrivacy(false)}>
          <div className="modal statement-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="modal-title">Privacy statement</div>
              <button className="icon-btn" onClick={() => setShowPrivacy(false)} title="Close">
                <IClose size={15} />
              </button>
            </div>
            <div className="modal-scroll">
              <PrivacyStatement />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
