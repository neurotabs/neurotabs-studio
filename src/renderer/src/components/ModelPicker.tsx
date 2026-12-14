import { useEffect, useMemo, useRef, useState } from 'react'
import { catalogFor, effectiveLocality, modelLabel } from '@shared/catalog'
import type { Settings } from '@shared/types'
import { api, errText } from '../api'
import { ICheck, ICloud, IChevron, ILock } from './Icons'
import { ProviderIcon } from './ProviderIcon'

interface Props {
  settings: Settings
  setSettings: (s: Settings) => void
  goProviders: () => void
  goModels: () => void
}

/** The model button in the chat box: shows the model in use and lets you switch between connected models. */
export function ModelPicker({ settings, setSettings, goProviders, goModels }: Props): JSX.Element {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)

  const active = settings.providers.find((p) => p.id === settings.activeProviderId)
  const model = active?.model
  const strict = settings.privacyMode === 'strict'

  useEffect(() => {
    if (!open) return
    setQuery('')
    setErr(null)
    const close = (e: MouseEvent): void => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const q = query.trim().toLowerCase()
  const groups = useMemo(
    () =>
      settings.providers
        .map((p) => ({
          p,
          models: (p.models ?? []).filter((m) => (m.enabled || (p.id === settings.activeProviderId && p.model === m.id)) && (!q || m.id.toLowerCase().includes(q) || modelLabel(m.id).toLowerCase().includes(q)))
        }))
        .filter((g) => g.models.length > 0),
    [settings.providers, settings.activeProviderId, q]
  )
  const total = settings.providers.reduce((n, p) => n + (p.models ?? []).filter((m) => m.enabled).length, 0)
  const loc = active && model ? effectiveLocality(active, model) : 'cloud'

  const choose = async (providerId: string, id: string): Promise<void> => {
    setErr(null)
    try {
      setSettings(await api.selectModel(providerId, id))
      setOpen(false)
    } catch (e) {
      setErr(errText(e))
    }
  }

  return (
    <div className="mpick-wrap" ref={box}>
      <button type="button" className={`mpick-btn ${open ? 'on' : ''} ${active && model ? loc : 'none'}`} onClick={() => setOpen((v) => !v)} title={active && model ? `${active.name} · ${model}` : 'Choose a model'}>
        {active && model ? (
          <>
            {loc === 'local' ? <ILock size={12} /> : <ICloud size={12} />}
            <span className="mpick-label">{modelLabel(model)}</span>
          </>
        ) : (
          <span className="mpick-label">Choose a model</span>
        )}
        <IChevron size={11} />
      </button>

      {open && (
        <div className="mpick">
          {total > 8 && <input className="mpick-search" placeholder="Search models" value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />}
          <div className="mpick-list">
            {groups.length === 0 && (
              <div className="mpick-empty">
                {settings.providers.length === 0 ? 'No model connected yet.' : q ? `No model matches "${query}".` : 'No models are switched on.'}
              </div>
            )}
            {groups.map(({ p, models }) => (
              <div key={p.id}>
                <div className="mpick-group">
                  <ProviderIcon id={catalogFor(p).id} size={14} />
                  {p.name}
                </div>
                {models.map((m) => {
                  const cloud = effectiveLocality(p, m.id) === 'cloud'
                  const blocked = strict && cloud
                  const sel = p.id === settings.activeProviderId && p.model === m.id
                  return (
                    <button
                      key={m.id}
                      className={`mpick-row ${sel ? 'sel' : ''}`}
                      disabled={blocked}
                      title={blocked ? 'Strict privacy mode allows models on this computer only' : m.id}
                      onClick={() => choose(p.id, m.id)}
                    >
                      <span className="mpick-name">{modelLabel(m.id)}</span>
                      <span className={`mpick-tag ${cloud ? 'cloud' : 'local'}`}>{cloud ? 'cloud' : 'local'}</span>
                      {sel && <ICheck size={13} />}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
          {err && <div className="cx-error mpick-err">{err}</div>}
          <div className="mpick-foot">
            <button
              onClick={() => {
                setOpen(false)
                goProviders()
              }}
            >
              Connect a provider
            </button>
            <button
              onClick={() => {
                setOpen(false)
                goModels()
              }}
            >
              Manage models
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
