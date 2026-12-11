import { useEffect, useRef, useState } from 'react'
import type { Cell } from '@shared/types'
import { IPlay, ITrash } from './Icons'
import { Outputs } from './Outputs'

interface Props {
  cell: Cell
  index: number
  onRun: (source: string) => void
  onDelete: () => void
}

/** Editable notebook cell (used in the Notebook panel). */
export function CellView({ cell, index, onRun, onDelete }: Props): JSX.Element {
  const [src, setSrc] = useState(cell.source)
  const ta = useRef<HTMLTextAreaElement>(null)
  useEffect(() => setSrc(cell.source), [cell.source])
  useEffect(() => {
    if (ta.current) {
      ta.current.style.height = 'auto'
      ta.current.style.height = ta.current.scrollHeight + 'px'
    }
  }, [src])

  return (
    <div id={`cell-${cell.id}`} className={`cell ${cell.status}`}>
      <div className="cell-bar">
        <span className="cell-num">[{cell.status === 'running' ? '*' : index + 1}]</span>
        <span className={`cell-origin ${cell.origin}`}>{cell.origin === 'ai' ? 'AI' : 'You'}</span>
        <span className="grow" />
        <button className="icon-btn" title="Run (Shift+Enter)" onClick={() => onRun(src)} disabled={cell.status === 'running'}>
          <IPlay size={13} />
        </button>
        <button className="icon-btn" title="Delete cell" onClick={onDelete}>
          <ITrash size={13} />
        </button>
      </div>
      <textarea
        ref={ta}
        spellCheck={false}
        value={src}
        placeholder="# Python. DataFrames, pd, np, plt and nt are ready."
        onChange={(e) => setSrc(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.shiftKey || e.ctrlKey)) {
            e.preventDefault()
            onRun(src)
          }
          if (e.key === 'Tab') {
            e.preventDefault()
            const t = e.currentTarget
            const s = t.selectionStart
            setSrc(src.slice(0, s) + '    ' + src.slice(t.selectionEnd))
            requestAnimationFrame(() => t.setSelectionRange(s + 4, s + 4))
          }
        }}
      />
      {cell.status === 'running' && <div className="shimmer" />}
      {cell.outputs.length > 0 && (
        <div className="cell-out">
          <Outputs outputs={cell.outputs} name={`neurotabs-cell${index + 1}`} />
        </div>
      )}
    </div>
  )
}
