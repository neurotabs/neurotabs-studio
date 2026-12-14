import { useEffect, useRef, useState, type ReactNode } from 'react'
import { IMore } from './Icons'

export interface MenuItem {
  label: string
  onClick: () => void
  hidden?: boolean
  danger?: boolean
  /** Ask for a second click, showing this text. */
  confirm?: string
}

/** The "…" menu at the end of a row. */
export function RowMenu({ items, icon, title = 'More' }: { items: MenuItem[]; icon?: ReactNode; title?: string }): JSX.Element {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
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
  useEffect(() => {
    if (!open) setPending(null)
  }, [open])

  return (
    <div className="rowmenu" ref={box}>
      <button className="icon-btn" title={title} onClick={() => setOpen((v) => !v)}>
        {icon ?? <IMore size={16} />}
      </button>
      {open && (
        <div className="rowmenu-pop">
          {items
            .filter((i) => !i.hidden)
            .map((i) => (
              <button
                key={i.label}
                className={`rowmenu-item ${i.danger ? 'danger' : ''} ${pending === i.label ? 'armed' : ''}`}
                onClick={() => {
                  if (i.confirm && pending !== i.label) return setPending(i.label)
                  setOpen(false)
                  i.onClick()
                }}
              >
                {pending === i.label && i.confirm ? i.confirm : i.label}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}
