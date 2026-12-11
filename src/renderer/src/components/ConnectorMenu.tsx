import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ConnectorId, ConnectorInfo } from '@shared/types'
import { api, errText } from '../api'
import { CONNECTOR_ICON } from './connectorIcons'
import { ICheck, IChevron, IExternal, ILock, IPuzzle } from './Icons'

type State = 'off' | 'ready' | 'setup' | 'terms'

const stateOf = (c: ConnectorInfo): State => (!c.config.acceptedTerms ? 'terms' : !c.config.enabled ? 'off' : c.ready ? 'ready' : 'setup')
const STATE_LABEL: Record<State, string> = { off: 'Off', ready: 'On', setup: 'Needs setup', terms: 'Not set up' }

function Switch({ c, onToggle }: { c: ConnectorInfo; onToggle: (on: boolean) => void }): JSX.Element {
  return (
    <label className={`switch sm ${!c.config.acceptedTerms ? 'locked' : ''}`} title={!c.config.acceptedTerms ? 'Accept the terms first' : c.config.enabled ? 'Turn off' : 'Turn on'} onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" checked={c.config.enabled} disabled={!c.config.acceptedTerms} onChange={(e) => onToggle(e.target.checked)} />
      <span />
    </label>
  )
}

/** Composer button with a compact connectors list; each row opens its details inside the menu. */
export function ConnectorMenu({ onManage }: { onManage: () => void }): JSX.Element {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<ConnectorInfo[] | null>(null)
  const [detail, setDetail] = useState<ConnectorId | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const listPane = useRef<HTMLDivElement>(null)
  const detailPane = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number | undefined>(undefined)

  const load = (): Promise<void> => api.listConnectors().then(setList).catch(() => {})
  useEffect(() => {
    load()
  }, [])
  useEffect(() => {
    if (!open) return
    load()
    const close = (e: MouseEvent): void => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      if (detail) setDetail(null)
      else setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open, detail])

  const save = async (id: ConnectorId, patch: Parameters<typeof api.saveConnector>[1]): Promise<void> => {
    setErr(null)
    try {
      await api.saveConnector(id, patch)
      await load()
    } catch (x) {
      setErr(errText(x))
    }
  }

  const enabled = list?.filter((c) => c.config.enabled).length ?? 0
  const d = list?.find((c) => c.id === detail)

  // The menu takes the height of the pane that is showing, and animates between them.
  useLayoutEffect(() => {
    const el = d ? detailPane.current : listPane.current
    if (open && el) setHeight(el.scrollHeight)
  }, [open, d, list, err])
  const manage = (): void => {
    setOpen(false)
    setDetail(null)
    onManage()
  }

  return (
    <div className="cmenu-wrap" ref={box}>
      <button
        type="button"
        className={`cmenu-btn ${open ? 'on' : ''}`}
        onClick={() => {
          setOpen((v) => !v)
          setDetail(null)
          setErr(null)
        }}
        title="Connectors"
      >
        <IPuzzle size={15} />
        {enabled > 0 && <span className="cmenu-count">{enabled}</span>}
      </button>

      {open && (
        <div className={`cmenu ${d ? 'show-detail' : ''}`} style={{ height }}>
          <div className="cmenu-track">
            {/* ---- list ---- */}
            <div className="cmenu-pane" ref={listPane}>
              <div className="cmenu-head">
                <span>Connectors</span>
                <span className="cmenu-sub">{enabled ? `${enabled} on` : 'all run on this computer'}</span>
              </div>
              {!list && <div className="cmenu-empty">Checking…</div>}
              <div className="cmenu-tabs">
                {list?.map((c) => {
                  const st = stateOf(c)
                  return (
                    <button key={c.id} type="button" className="cmenu-tab" onClick={() => setDetail(c.id)}>
                      <img className="cmenu-icon" src={CONNECTOR_ICON[c.id]} alt="" />
                      <span className="cmenu-name">{c.name}</span>
                      <span className={`cmenu-dot ${st}`} title={STATE_LABEL[st]} />
                      <span className="cmenu-state">{STATE_LABEL[st]}</span>
                      <span className="cmenu-chev">
                        <IChevron size={12} />
                      </span>
                    </button>
                  )
                })}
              </div>
              <button type="button" className="cmenu-manage" onClick={manage}>
                Manage connectors
                <IChevron size={12} />
              </button>
            </div>

            {/* ---- detail ---- */}
            <div className="cmenu-pane" ref={detailPane}>
              {d && (
                <>
                  <div className="cd-top">
                    <button type="button" className="cd-back" onClick={() => setDetail(null)} title="Back (Esc)">
                      <span className="back-chev">
                        <IChevron size={12} />
                      </span>
                    </button>
                    <img className="cd-icon" src={CONNECTOR_ICON[d.id]} alt="" />
                    <div className="cd-title">
                      <div className="cd-name">{d.name}</div>
                      <div className="cd-vendor">{d.vendor}</div>
                    </div>
                    <Switch c={d} onToggle={(on) => save(d.id, { enabled: on })} />
                  </div>
                  <div className="cd-body">
                    <div className="cd-pills">
                      <span className={`cmenu-state pill-${stateOf(d)}`}>{STATE_LABEL[stateOf(d)]}</span>
                      <span className="cd-local">
                        <ILock size={10} /> runs on this computer
                      </span>
                    </div>
                    <p className="cd-text">{d.tagline}</p>
                    <dl className="cd-io">
                      <dt>Input</dt>
                      <dd>{d.input}</dd>
                      <dt>Output</dt>
                      <dd>{d.output}</dd>
                    </dl>
                    <div className="cd-checks">
                      {d.checks.map((k) => (
                        <div key={k.label} className="cd-check" title={k.detail}>
                          <span className={`ck ${k.ok ? 'ok' : 'warn'}`}>{k.ok ? <ICheck size={10} /> : '!'}</span>
                          <span>{k.label}</span>
                        </div>
                      ))}
                    </div>
                    <label className="cd-terms">
                      <input
                        type="checkbox"
                        checked={d.config.acceptedTerms}
                        onChange={(e) => save(d.id, e.target.checked ? { acceptedTerms: true } : { acceptedTerms: false, enabled: false })}
                      />
                      <span>
                        I accept the {d.name} terms.{' '}
                        <a onClick={() => api.openExternal(d.licenceUrl)}>
                          Read <IExternal size={10} />
                        </a>
                      </span>
                    </label>
                    {err && <div className="cmenu-err">{err}</div>}
                  </div>
                  <button type="button" className="cmenu-manage" onClick={manage}>
                    {d.ready ? 'More settings' : d.missingPackages.length ? 'Install and set up' : 'Set up'}
                    <IChevron size={12} />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
