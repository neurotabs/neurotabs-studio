import { useEffect, useState } from 'react'
import type { DetectedProvider, ProviderConfig, Settings } from '@shared/types'
import { api, errText } from '../api'

const PRESETS: Omit<ProviderConfig, 'id'>[] = [
  { name: 'Ollama', type: 'openai-compatible', baseUrl: 'http://127.0.0.1:11434/v1', model: '', locality: 'local' },
  { name: 'LM Studio', type: 'openai-compatible', baseUrl: 'http://127.0.0.1:1234/v1', model: '', locality: 'local' },
  { name: 'llama-server', type: 'openai-compatible', baseUrl: 'http://127.0.0.1:8080/v1', model: '', locality: 'local' },
  { name: 'Claude Code', type: 'claude-code', command: 'claude', model: '', locality: 'cloud' },
  { name: 'Gemini API', type: 'openai-compatible', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: '', locality: 'cloud' },
  { name: 'Custom endpoint', type: 'openai-compatible', baseUrl: 'https://', model: '', locality: 'cloud' }
]

function ProviderRow({
  p,
  active,
  settings,
  setSettings
}: {
  p: ProviderConfig
  active: boolean
  settings: Settings
  setSettings: (s: Settings) => void
}): JSX.Element {
  const [draft, setDraft] = useState(p)
  const [key, setKey] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => setDraft(p), [p])

  const save = async (withKey = false): Promise<void> => {
    setErr(null)
    try {
      setSettings(await api.saveProvider(draft, withKey ? key || null : undefined))
      if (withKey) setKey('')
    } catch (e) {
      setErr(errText(e))
    }
  }
  const strictBlocked = settings.privacyMode === 'strict' && p.locality === 'cloud'

  return (
    <div className={`prov ${active ? 'active' : ''}`}>
      <div className="prov-head">
        <label className="radio">
          <input
            type="radio"
            checked={active}
            disabled={strictBlocked}
            onChange={async () => setSettings(await api.updateSettings({ activeProviderId: p.id }))}
          />
          <span className="prov-name">{p.name}</span>
        </label>
        <span className={`pill ${p.locality}`}>{p.locality}</span>
        <span className="muted small">{p.type === 'claude-code' ? 'Claude Code (headless)' : 'OpenAI-compatible'}</span>
        <div className="grow" />
        {p.lastTest && (
          <span className={`test ${p.lastTest.ok ? 'ok' : 'bad'}`} title={p.lastTest.at}>
            {p.lastTest.ok ? '✓' : '✕'} {p.lastTest.message}
          </span>
        )}
        <button
          disabled={busy !== null || strictBlocked}
          onClick={async () => {
            setBusy('test')
            setErr(null)
            try {
              await api.saveProvider(draft, key ? key : undefined)
              if (key) setKey('')
              setSettings(await api.testProvider(p.id))
            } catch (e) {
              setErr(errText(e))
            }
            setBusy(null)
          }}
        >
          {busy === 'test' ? 'Testing…' : 'Test'}
        </button>
        <button className="ghost" onClick={async () => setSettings(await api.removeProvider(p.id))}>
          Remove
        </button>
      </div>
      {strictBlocked && <div className="muted small">Strict privacy mode: cloud providers are disabled.</div>}
      <div className="prov-body">
        <label>
          Name
          <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onBlur={() => save()} />
        </label>
        {draft.type === 'openai-compatible' ? (
          <label>
            Base URL
            <input value={draft.baseUrl ?? ''} onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })} onBlur={() => save()} />
          </label>
        ) : (
          <label>
            Command
            <input value={draft.command ?? ''} onChange={(e) => setDraft({ ...draft, command: e.target.value })} onBlur={() => save()} />
          </label>
        )}
        <label>
          Model
          <div className="row tight">
            <input
              list={`models-${p.id}`}
              value={draft.model ?? ''}
              placeholder={draft.type === 'claude-code' ? 'default (or sonnet, opus, haiku)' : 'model id'}
              onChange={(e) => setDraft({ ...draft, model: e.target.value })}
              onBlur={() => save()}
            />
            <datalist id={`models-${p.id}`}>
              {models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            {draft.type === 'openai-compatible' && (
              <button
                disabled={strictBlocked}
                onClick={async () => {
                  setErr(null)
                  try {
                    if (key) await save(true) // a pasted key is saved before it is used
                    const ms = await api.listModels(p.id)
                    setModels(ms)
                    if (!ms.length) setErr('The server returned no models.')
                  } catch (e) {
                    setErr(errText(e))
                  }
                }}
              >
                List
              </button>
            )}
          </div>
        </label>
        <label>
          Where it runs
          <select
            value={draft.locality}
            disabled={draft.type === 'claude-code'}
            title={draft.type === 'claude-code' ? 'Claude Code always sends prompts to Anthropic' : undefined}
            onChange={async (e) => {
              const next = { ...draft, locality: e.target.value as 'local' | 'cloud' }
              setDraft(next)
              setSettings(await api.saveProvider(next))
            }}
          >
            <option value="local">local: runs on this computer</option>
            <option value="cloud">cloud: data leaves this computer</option>
          </select>
        </label>
        {draft.type === 'openai-compatible' && (
          <label>
            API key {p.hasKey ? <span className="muted small">(saved, encrypted by the OS)</span> : <span className="muted small">(optional)</span>}
            <div className="row tight">
              <input
                type="password"
                value={key}
                placeholder={p.hasKey ? '••••••••' : 'paste key'}
                onChange={(e) => setKey(e.target.value)}
                onBlur={() => key && save(true)}
                onKeyDown={(e) => e.key === 'Enter' && key && save(true)}
              />
              <button onClick={() => save(true)} disabled={!key && !p.hasKey}>
                {key ? 'Save key' : 'Clear key'}
              </button>
            </div>
          </label>
        )}
      </div>
      {err && <div className="error-text">{err}</div>}
    </div>
  )
}

export function Providers({ settings, setSettings }: { settings: Settings; setSettings: (s: Settings) => void }): JSX.Element {
  const [found, setFound] = useState<DetectedProvider[] | null>(null)
  const [scanning, setScanning] = useState(false)

  const scan = async (): Promise<void> => {
    setScanning(true)
    try {
      setFound(await api.detectProviders())
    } finally {
      setScanning(false)
    }
  }
  useEffect(() => {
    scan()
  }, [])

  const add = async (cfg: Omit<ProviderConfig, 'id'>): Promise<void> => {
    setSettings(await api.saveProvider({ ...cfg, id: '' }))
  }
  const alreadyAdded = (s?: Omit<ProviderConfig, 'id'>): boolean =>
    Boolean(s && settings.providers.some((p) => p.type === s.type && (p.baseUrl ?? p.command) === (s.baseUrl ?? s.command)))

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>LLM providers</h1>
          <p className="muted">
            The LLM only plans, writes code and explains; your data is analysed by the local kernel. Use any OpenAI-compatible
            endpoint (Ollama, LM Studio, llama-server, vLLM, Jan, or an API key) or the Claude Code CLI.
          </p>
        </div>
      </div>

      <h2>Configured</h2>
      {settings.providers.length === 0 && <div className="muted">None yet. Add one from the list below.</div>}
      {settings.providers.map((p) => (
        <ProviderRow key={p.id} p={p} active={p.id === settings.activeProviderId} settings={settings} setSettings={setSettings} />
      ))}

      <div className="row space">
        <h2>Found on this computer</h2>
        <button onClick={scan} disabled={scanning}>
          {scanning ? 'Scanning…' : 'Scan again'}
        </button>
      </div>
      <p className="muted small">
        Checks PATH, localhost ports 11434, 1234 and 8080, model folders and API-key variable names. Nothing is sent until you
        add and use a provider.
      </p>
      {found && found.length === 0 && (
        <div className="callout">
          No LLM runtime found. For fully local use install{' '}
          <a onClick={() => api.openExternal('https://ollama.com/download')}>Ollama</a> or{' '}
          <a onClick={() => api.openExternal('https://lmstudio.ai/')}>LM Studio</a> and pull a 7B–14B instruct model, then scan
          again.
        </div>
      )}
      <div className="found-list">
        {found?.map((f, i) => (
          <div key={i} className="found">
            <span className={`pill ${f.locality}`}>{f.locality}</span>
            <div className="found-main">
              <div>
                <b>{f.label}</b> <span className="muted small">{f.kind}</span>
              </div>
              <div className="muted small">{f.detail}</div>
              {f.models && f.models.length > 0 && <div className="muted small models">{f.models.slice(0, 8).join(' · ')}</div>}
            </div>
            {f.suggestion &&
              (alreadyAdded(f.suggestion) ? (
                <span className="muted small">added</span>
              ) : (
                <button onClick={() => add(f.suggestion!)}>Add</button>
              ))}
          </div>
        ))}
      </div>

      <h2>Add manually</h2>
      <div className="row wrap">
        {PRESETS.map((p) => (
          <button key={p.name} onClick={() => add(p)}>
            + {p.name}
          </button>
        ))}
      </div>
      <p className="muted small">
        Model choice: a good 7B–14B instruct model that writes Python reliably is a sensible start locally. A 4-bit 7B model needs
        about 4–5 GB RAM, a 14B about 9–10 GB.
      </p>
    </div>
  )
}
