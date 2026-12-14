import { useEffect, useMemo, useState } from 'react'
import { catalogFor, effectiveLocality, modelLabel } from '@shared/catalog'
import type { ProviderConfig, Settings } from '@shared/types'
import { api, errText } from '../api'
import { IChevron, ISearch } from '../components/Icons'
import { ProviderIcon } from '../components/ProviderIcon'
import { ProviderTabs, type ProviderPage } from '../components/ProviderTabs'
import { RowMenu } from '../components/RowMenu'
import { Toggle } from '../components/Toggle'

interface Props {
  settings: Settings
  setSettings: (s: Settings) => void
  go: (page: ProviderPage) => void
  notify: (text: string) => void
}

/** Choose which models appear in the model picker. */
export function Models({ settings, setSettings, go, notify }: Props): JSX.Element {
  const [query, setQuery] = useState('')
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const [updating, setUpdating] = useState(false)
  const [problems, setProblems] = useState<Record<string, string>>({})

  // Refresh each provider's model list when the page opens (a model downloaded since last time shows up).
  useEffect(() => {
    let alive = true
    const list = settings.providers.filter((p) => !catalogFor(p).fixedModels)
    if (!list.length) return
    setUpdating(true)
    Promise.allSettled(list.map((p) => api.refreshModels(p.id))).then(async (results) => {
      if (!alive) return
      const bad: Record<string, string> = {}
      results.forEach((r, i) => {
        if (r.status === 'rejected') bad[list[i].id] = errText(r.reason)
      })
      setProblems(bad)
      setSettings(await api.getSettings())
      setUpdating(false)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const q = query.trim().toLowerCase()
  const groups = useMemo(
    () =>
      settings.providers
        .map((p) => ({
          p,
          models: (p.models ?? []).filter((m) => !q || m.id.toLowerCase().includes(q) || modelLabel(m.id).toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
        }))
        .filter((g) => !q || g.models.length > 0),
    [settings.providers, q]
  )

  const run = async (fn: () => Promise<Settings>): Promise<void> => {
    try {
      setSettings(await fn())
    } catch (e) {
      notify(errText(e))
    }
  }

  const inUse = (p: ProviderConfig, id: string): boolean => settings.activeProviderId === p.id && p.model === id

  return (
    <div className="page pv-page">
      <ProviderTabs current="models" go={go} />
      <h1 className="pv-title">Models</h1>
      <p className="muted">Choose which models appear in the model picker</p>

      <label className="dir-search md-search">
        <ISearch size={15} />
        <input placeholder="Search models" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery('')} />
      </label>
      {updating && <div className="muted small md-updating">Updating model lists…</div>}

      {settings.providers.length === 0 && (
        <div className="pv-card">
          <div className="pv-empty">
            No models yet: connect a provider first.{' '}
            <button className="btn primary sm" onClick={() => go('providers')}>
              Connect a provider
            </button>
          </div>
        </div>
      )}
      {settings.providers.length > 0 && groups.length === 0 && <div className="muted md-none">No model matches "{query}".</div>}

      {groups.map(({ p, models }) => {
        const entry = catalogFor(p)
        const open = !closed[p.id] || Boolean(q)
        const on = (p.models ?? []).filter((m) => m.enabled).length
        return (
          <section key={p.id} className="md-group">
            <div className="md-head">
              <button className="md-toggle" onClick={() => setClosed((c) => ({ ...c, [p.id]: !c[p.id] }))}>
                <span className={`chev ${open ? 'open' : ''}`}>
                  <IChevron size={13} />
                </span>
                <ProviderIcon id={entry.id} size={20} />
                <span className="md-provider">{p.name}</span>
                <span className="muted small">
                  {on} of {(p.models ?? []).length} on
                </span>
              </button>
              <RowMenu
                items={[
                  { label: 'Refresh list', hidden: Boolean(entry.fixedModels), onClick: () => run(() => api.refreshModels(p.id)) },
                  { label: 'Turn all on', onClick: () => run(() => api.setAllModels(p.id, true)) },
                  { label: 'Turn all off', onClick: () => run(() => api.setAllModels(p.id, false)) }
                ]}
              />
            </div>
            {problems[p.id] && <div className="md-problem">Could not update this list: {problems[p.id]}</div>}
            {open && (
              <div className="pv-card md-list">
                {models.length === 0 && <div className="pv-empty">No models listed.</div>}
                {models.map((m) => {
                  const cloud = effectiveLocality(p, m.id) === 'cloud'
                  const used = inUse(p, m.id)
                  return (
                    <div key={m.id} className="md-row">
                      <div className="md-name">
                        {modelLabel(m.id)}
                        {modelLabel(m.id) !== m.id && <span className="md-id">{m.id}</span>}
                        {cloud && p.locality === 'local' && <span className="pill cloud" title="Runs on the provider's servers, not on this computer">cloud</span>}
                        {used && <span className="pv-badge on">In use</span>}
                      </div>
                      <Toggle
                        on={m.enabled}
                        disabled={used}
                        title={used ? 'In use: pick another model to switch this off' : m.enabled ? 'Hide from the model picker' : 'Show in the model picker'}
                        onChange={(v) => run(() => api.setModelEnabled(p.id, m.id, v))}
                      />
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
