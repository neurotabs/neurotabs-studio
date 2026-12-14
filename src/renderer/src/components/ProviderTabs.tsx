export type ProviderPage = 'providers' | 'models'

/** Switch between the Providers and Models pages. */
export function ProviderTabs({ current, go }: { current: ProviderPage; go: (v: ProviderPage) => void }): JSX.Element {
  return (
    <div className="dir-tabs pv-tabs">
      <button className={`dir-tab ${current === 'providers' ? 'on' : ''}`} onClick={() => go('providers')}>
        Providers
      </button>
      <button className={`dir-tab ${current === 'models' ? 'on' : ''}`} onClick={() => go('models')}>
        Models
      </button>
    </div>
  )
}
