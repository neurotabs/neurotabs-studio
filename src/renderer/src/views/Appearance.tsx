import type { Settings } from '@shared/types'
import { api } from '../api'
import { CODE_FONTS, FONTS, TEXT_SIZES, type Choice } from '../appearance'

interface Props {
  settings: Settings
  setSettings: (s: Settings) => void
}

function FontOption({ c, on, onPick, sample, mono }: { c: Choice; on: boolean; onPick: () => void; sample: string; mono?: boolean }): JSX.Element {
  return (
    <button className={`font-opt wide ${on ? 'on' : ''}`} onClick={onPick}>
      <span className="font-name">
        {c.label}
        {c.note && <span className="muted small"> {c.note}</span>}
      </span>
      <span className="font-sample" style={{ fontFamily: c.stack ?? (mono ? 'var(--mono-default)' : 'var(--sans-default)') }}>
        {sample}
      </span>
    </button>
  )
}

/** Fonts and text size. Changes apply at once. */
export function AppearanceView({ settings, setSettings }: Props): JSX.Element {
  const pick = async (patch: Partial<Settings>): Promise<void> => setSettings(await api.updateSettings(patch))
  const reset = (): Promise<void> => pick({ font: 'default', codeFont: 'default', textSize: 'default' })
  const custom = [settings.font, settings.codeFont, settings.textSize].some((v) => v && v !== 'default')

  return (
    <div className="page pv-page">
      <div className="page-head">
        <div>
          <h1>Fonts and text size</h1>
          <p className="muted">Changes apply right away and are remembered.</p>
        </div>
        <button onClick={reset} disabled={!custom}>
          Reset to default
        </button>
      </div>

      <h3 className="set-sub">Text size</h3>
      <div className="font-row">
        {TEXT_SIZES.map((c) => (
          <button key={c.id} className={`font-opt ${(settings.textSize ?? 'default') === c.id ? 'on' : ''}`} onClick={() => pick({ textSize: c.id })}>
            <span style={{ fontSize: 12 + ((c.zoom ?? 1) - 1) * 24 }}>Aa</span>
            {c.label}
          </button>
        ))}
      </div>
      <p className="muted small">Makes text and the whole interface smaller or larger.</p>

      <h3 className="set-sub">Font</h3>
      <div className="font-grid">
        {FONTS.map((c) => (
          <FontOption key={c.id} c={c} on={(settings.font ?? 'default') === c.id} onPick={() => pick({ font: c.id })} sample="The quick brown fox: mean 7.2, n = 412" />
        ))}
      </div>

      <h3 className="set-sub">Code font</h3>
      <div className="font-grid">
        {CODE_FONTS.map((c) => (
          <FontOption key={c.id} c={c} on={(settings.codeFont ?? 'default') === c.id} onPick={() => pick({ codeFont: c.id })} sample="df.groupby('group').score.mean()" mono />
        ))}
      </div>
      <p className="muted small">Fonts that come with Windows are used when installed; otherwise the app falls back to a similar one.</p>
    </div>
  )
}
