import { useEffect, useState } from 'react'
import { IClose } from './Icons'

interface Props {
  /** What closing does, shown on hover. */
  title: string
  onClose: () => void
  /** Show a text label instead of just the icon (used on the Data page). */
  label?: string
}

/** A close (x) button that asks for a second click, because closing drops the table from memory. */
export function CloseButton({ title, onClose, label }: Props): JSX.Element {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = window.setTimeout(() => setArmed(false), 3500)
    return () => window.clearTimeout(t)
  }, [armed])

  return (
    // A span, not a button: it sits inside the sidebar's row buttons.
    <span
      role="button"
      tabIndex={0}
      className={`close-btn ${armed ? 'armed' : ''} ${label ? 'with-label' : ''}`}
      title={armed ? 'Click again to close. Your file is not changed.' : title}
      onClick={(e) => {
        e.stopPropagation()
        if (!armed) return setArmed(true)
        setArmed(false)
        onClose()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          e.stopPropagation()
          if (!armed) return setArmed(true)
          setArmed(false)
          onClose()
        }
      }}
      onBlur={() => setArmed(false)}
    >
      {armed ? (label ? 'Click again to close' : 'Close?') : label ? label : <IClose size={11} />}
    </span>
  )
}
