import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { defaultEnabled, effectiveLocality, isLoopbackUrl, modelLabel, type CatalogEntry } from '@shared/catalog'
import type { ProbeResult, ProviderConfig, Settings } from '@shared/types'
import { api, errText } from '../api'
import { ICheck, IChevron, IClose, ICopy, IExternal } from './Icons'
import { ProviderIcon } from './ProviderIcon'
import { Toggle } from './Toggle'

interface Props {
  entry: CatalogEntry
  /** "connect" adds the provider; "key" replaces the API key of a connected one. */
  mode: 'connect' | 'key'
  provider?: ProviderConfig
  onClose: () => void
  onDone: (settings: Settings, note: string) => void
}

/**
 * Connect a provider: enter a key, or check that a local runtime / the Claude Code CLI is there,
 * then choose which of its models to show. Nothing is saved until the models step is confirmed.
 */
export function ConnectDialog({ entry, mode, provider, onClose, onDone }: Props): JSX.Element {
  const auto = mode === 'connect' && (entry.auth === 'none' || entry.auth === 'claude-code')
  const [phase, setPhase] = useState<'checking' | 'form' | 'models'>(auto ? 'checking' : 'form')
  const [key, setKey] = useState('')
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [found, setFound] = useState<string[]>([])
  const [on, setOn] = useState<Record<string, boolean>>({})
  const [search, setSearch] = useState('')
  const [copied, setCopied] = useState(false)

  const custom = entry.id === 'custom'
  const keyed = entry.auth === 'api-key' || mode === 'key'
  const locality = entry.auth === 'claude-code' ? 'cloud' : custom ? (isLoopbackUrl(baseUrl.trim()) ? 'local' : 'cloud') : entry.locality
  const host = (() => {
    try {
      return new URL(provider?.baseUrl ?? entry.baseUrl ?? '').host
    } catch {
      return ''
    }
  })()

  useEffect(() => {
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  const check = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const r: ProbeResult = await api.probeProvider({
        catalogId: entry.id,
        baseUrl: custom ? baseUrl.trim() : undefined,
        apiKey: key.trim() || undefined
      })
      if (r.ok) {
        setFound(r.models)
        setOn(Object.fromEntries(r.models.map((id) => [id, defaultEnabled(entry, locality, id)])))
        setPhase('models')
      } else {
        setError(r.error ?? 'Could not connect.')
        setPhase('form')
      }
    } catch (e) {
      setError(errText(e))
      setPhase('form')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (auto) check()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const saveKey = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      onDone(await api.updateKey(provider!.id, key.trim()), 'API key updated')
    } catch (e) {
      setError(errText(e))
      setBusy(false)
    }
  }

  const finish = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const s = await api.connectProvider({
        catalogId: entry.id,
        name: name.trim() || undefined,
        baseUrl: custom ? baseUrl.trim() : undefined,
        apiKey: key.trim() || undefined,
        models: found.map((id) => ({ id, enabled: Boolean(on[id]) }))
      })
      onDone(s, `${custom && name.trim() ? name.trim() : entry.name} connected`)
    } catch (e) {
      setError(errText(e))
      setBusy(false)
    }
  }

  const q = search.trim().toLowerCase()
  const shown = found.filter((id) => !q || id.toLowerCase().includes(q) || modelLabel(id).toLowerCase().includes(q))
  const onCount = found.filter((id) => on[id]).length
  const allShownOn = shown.length > 0 && shown.every((id) => on[id])
  const canContinue = busy ? false : custom && mode === 'connect' ? Boolean(baseUrl.trim()) : keyed ? Boolean(key.trim()) : true

  // Rendered at the top of the window so no page styling can shrink the overlay.
  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal cx" role="dialog" aria-label={`Connect ${entry.name}`}>
        <div className="cx-head">
          <div className="cx-crumb">
            <span className="muted">{mode === 'key' ? 'API key' : 'Connect'}</span>
            <IChevron size={12} />
            <ProviderIcon id={entry.id} size={18} />
            <b>{provider?.name ?? entry.name}</b>
          </div>
          <button className="icon-btn" onClick={onClose} title="Close (Esc)">
            <IClose size={15} />
          </button>
        </div>

        <div className="cx-body">
          {phase === 'checking' && (
            <div className="cx-checking">
              <span className="spinner" /> Checking {entry.name}…
            </div>
          )}

          {/* ---- instructions for local runtimes and the Claude Code CLI ---- */}
          {phase === 'form' && auto && entry.setup && (
            <>
              <p className="cx-text">{entry.setup.text}</p>
              {entry.setup.command && (
                <div className="cx-cmd">
                  <code>{entry.setup.command}</code>
                  <button
                    className="icon-btn"
                    title="Copy"
                    onClick={() => {
                      navigator.clipboard?.writeText(entry.setup!.command!)
                      setCopied(true)
                      window.setTimeout(() => setCopied(false), 1500)
                    }}
                  >
                    {copied ? <ICheck size={14} /> : <ICopy size={14} />}
                  </button>
                </div>
              )}
              {error && <div className="cx-error">{error}</div>}
              <div className="cx-foot">
                <button className="btn ghost" onClick={() => api.openExternal(entry.setup!.installUrl)}>
                  {entry.setup.installLabel}
                </button>
                <button className="btn primary" onClick={check} disabled={busy}>
                  {busy ? 'Checking…' : 'Check again'}
                </button>
              </div>
            </>
          )}

          {/* ---- API key, or a custom endpoint ---- */}
          {phase === 'form' && !auto && (
            <>
              <p className="cx-text">
                {mode === 'key'
                  ? `Enter a new API key for ${provider?.name ?? entry.name}.`
                  : custom
                    ? 'Connect any server that speaks the OpenAI chat format: a local server, or a hosted service.'
                    : `Enter your ${entry.name} API key to connect and use ${entry.name} models in NeuroTabs Studio.`}
              </p>
              {custom && mode === 'connect' && (
                <>
                  <label className="cx-label">Name (optional)</label>
                  <input className="cx-input" placeholder="My server" value={name} onChange={(e) => setName(e.target.value)} />
                  <label className="cx-label">Address</label>
                  <input
                    className="cx-input mono"
                    placeholder="http://127.0.0.1:8000/v1"
                    value={baseUrl}
                    autoFocus
                    onChange={(e) => setBaseUrl(e.target.value)}
                  />
                </>
              )}
              <label className="cx-label">API key{custom && mode === 'connect' ? ' (if the server needs one)' : ''}</label>
              <input
                className="cx-input"
                type="password"
                placeholder="API key"
                value={key}
                autoFocus={!custom || mode === 'key'}
                onChange={(e) => setKey(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && canContinue && (mode === 'key' ? saveKey() : check())}
              />
              <div className="cx-hint">
                {keyed || key ? (
                  <>
                    Stored encrypted on this computer{host ? ` and sent only to ${host}` : ''}.{' '}
                  </>
                ) : null}
                {entry.keyUrl && (
                  <a onClick={() => api.openExternal(entry.keyUrl!)}>
                    Get an API key <IExternal size={11} />
                  </a>
                )}
              </div>
              {custom && mode === 'connect' && baseUrl.trim() && (
                <div className="cx-hint">
                  {isLoopbackUrl(baseUrl.trim()) ? 'This address is on this computer: treated as local.' : 'This address is not on this computer: treated as cloud, so it is blocked in Strict privacy mode.'}
                </div>
              )}
              {error && <div className="cx-error">{error}</div>}
              <div className="cx-foot">
                <button className="btn primary" onClick={mode === 'key' ? saveKey : check} disabled={!canContinue}>
                  {busy ? 'Checking…' : 'Continue'}
                </button>
              </div>
            </>
          )}

          {/* ---- choose models ---- */}
          {phase === 'models' && (
            <>
              <p className="cx-text">
                {found.length} model{found.length === 1 ? '' : 's'} found. Switch on the ones to show in the model picker; you can change this later in Models.
              </p>
              {found.length > 8 && <input className="cx-input" placeholder="Search models" value={search} autoFocus onChange={(e) => setSearch(e.target.value)} />}
              <div className="cx-models">
                {shown.map((id) => (
                  <div key={id} className="cx-model" onClick={() => setOn((m) => ({ ...m, [id]: !m[id] }))}>
                    <div className="cx-model-name">
                      {modelLabel(id)}
                      {modelLabel(id) !== id && <span className="md-id">{id}</span>}
                      {effectiveLocality({ locality }, id) === 'cloud' && locality === 'local' && <span className="pill cloud">cloud</span>}
                    </div>
                    <Toggle on={Boolean(on[id])} onChange={(v) => setOn((m) => ({ ...m, [id]: v }))} />
                  </div>
                ))}
                {!shown.length && <div className="muted small cx-empty">No model matches "{search}".</div>}
              </div>
              {error && <div className="cx-error">{error}</div>}
              <div className="cx-foot">
                <span className="muted small cx-count">{onCount} on</span>
                <button
                  className="btn ghost"
                  disabled={!shown.length}
                  onClick={() =>
                    setOn((prev) => {
                      const next = { ...prev }
                      for (const id of shown) next[id] = !allShownOn
                      return next
                    })
                  }
                >
                  {allShownOn ? 'Turn all off' : 'Turn all on'}
                </button>
                <button className="btn primary" onClick={finish} disabled={busy || onCount === 0}>
                  {busy ? 'Saving…' : 'Done'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
