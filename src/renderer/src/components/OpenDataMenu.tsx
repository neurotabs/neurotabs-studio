import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IFile, IFolder, IPlus } from './Icons'

interface Props {
  onTable: () => void
  onFolder: () => void
}

/** The "+" next to Data: pick a table or a folder. Drawn over everything, so the sidebar never clips it. */
export function OpenDataMenu({ onTable, onFolder }: Props): JSX.Element {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const r = btn.current.getBoundingClientRect()
    const w = 280
    const h = 150
    const left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8)
    // Open downward when there is room, otherwise upward.
    const top = r.bottom + 6 + h > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6
    setPos({ left, top })
  }, [open])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      const t = e.target as Node
      if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    const away = (): void => setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    window.addEventListener('resize', away)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
      window.removeEventListener('resize', away)
    }
  }, [open])

  const pick = (fn: () => void) => (): void => {
    setOpen(false)
    fn()
  }

  return (
    <>
      <button ref={btn} className={`side-add-icon ${open ? 'on' : ''}`} title="Open data" onClick={() => setOpen((v) => !v)}>
        <IPlus size={14} />
      </button>
      {open &&
        pos &&
        createPortal(
          <div ref={pop} className="datamenu" style={{ left: pos.left, top: pos.top }} role="menu">
            <button className="datamenu-item" role="menuitem" autoFocus onClick={pick(onTable)}>
              <span className="datamenu-icon">
                <IFile size={18} />
              </span>
              <span>
                <b>Open a table</b>
                <small>One CSV, Excel or Parquet file</small>
              </span>
            </button>
            <button className="datamenu-item" role="menuitem" onClick={pick(onFolder)}>
              <span className="datamenu-icon">
                <IFolder size={18} />
              </span>
              <span>
                <b>Open a folder</b>
                <small>Every table inside it, subfolders too</small>
              </span>
            </button>
          </div>,
          document.body
        )}
    </>
  )
}
