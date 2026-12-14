/** On/off switch. */
export function Toggle({ on, onChange, disabled, title }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean; title?: string }): JSX.Element {
  return (
    <label className={`switch sm ${disabled ? 'locked' : ''}`} title={title} onClick={(e) => e.stopPropagation()}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  )
}
