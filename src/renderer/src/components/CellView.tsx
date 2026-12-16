import { useEffect, useRef, useState } from 'react'
import type { Cell } from '@shared/types'
import { IArrowUp, IChevron, ICopy, IPencil, IPlay, ITrash } from './Icons'
import { CodeEditor } from './CodeEditor'
import { Markdown } from './Markdown'
import { Outputs } from './Outputs'

interface Props {
  cell: Cell
  /** Position among the code cells, for the [n] label. */
  number: number
  canUp: boolean
  canDown: boolean
  busy: boolean
  onRun: (source: string) => void
  onCommit: (source: string) => void
  onDelete: () => void
  onMove: (dir: -1 | 1) => void
}

/** One notebook cell, laid out like Google Colab: run button in the gutter, code box, output underneath. */
export function CellView({ cell, number, canUp, canDown, busy, onRun, onCommit, onDelete, onMove }: Props): JSX.Element {
  const isText = cell.kind === 'text'
  const [src, setSrc] = useState(cell.source)
  const [editing, setEditing] = useState(isText && !cell.source)
  const ta = useRef<HTMLTextAreaElement>(null)
  const running = cell.status === 'running'

  useEffect(() => setSrc(cell.source), [cell.source])
  useEffect(() => {
    // Only the Markdown box needs sizing; the code editor grows with its coloured copy.
    if (isText && ta.current) {
      ta.current.style.height = 'auto'
      ta.current.style.height = ta.current.scrollHeight + 'px'
    }
  }, [src, editing, isText])
  useEffect(() => {
    if (editing) ta.current?.focus()
  }, [editing])

  const run = (): void => {
    if (isText || running || busy) return
    onCommit(src)
    onRun(src)
  }
  const copy = (): void => void navigator.clipboard?.writeText(src)

  return (
    <div id={`cell-${cell.id}`} className={`cell ${isText ? 'text' : 'code'} ${cell.status}`}>
      <div className="cell-gutter">
        {!isText && (
          <>
            <button
              className={`run-circle ${running ? 'running' : ''}`}
              title={busy ? 'Wait for the AI to finish' : 'Run cell (Shift+Enter)'}
              onClick={run}
              disabled={running || busy}
            >
              {running ? <span className="spinner sm" /> : <IPlay size={14} />}
            </button>
            <span className="cell-num">[{running ? '*' : number}]</span>
          </>
        )}
      </div>

      <div className="cell-col">
        <div className="cell-box">
          <div className="cell-toolbar">
            {!isText && <span className={`cell-origin ${cell.origin}`}>{cell.origin === 'ai' ? 'AI' : 'You'}</span>}
            {isText && !editing && (
              <button className="icon-btn" title="Edit text" onClick={() => setEditing(true)}>
                <IPencil size={13} />
              </button>
            )}
            <button className="icon-btn" title="Move up" onClick={() => onMove(-1)} disabled={!canUp}>
              <IArrowUp size={13} />
            </button>
            <button className="icon-btn flip" title="Move down" onClick={() => onMove(1)} disabled={!canDown}>
              <IChevron size={13} />
            </button>
            <button className="icon-btn" title="Copy" onClick={copy}>
              <ICopy size={13} />
            </button>
            <button className="icon-btn" title="Delete cell" onClick={onDelete}>
              <ITrash size={13} />
            </button>
          </div>

          {isText && !editing ? (
            <div className="cell-text" onDoubleClick={() => setEditing(true)} title="Double-click to edit">
              {cell.source.trim() ? <Markdown text={cell.source} /> : <span className="muted">Empty text. Double-click to edit.</span>}
            </div>
          ) : isText ? (
            <textarea
              ref={ta}
              className="cell-textarea text"
              spellCheck
              value={src}
              placeholder="Write notes in Markdown. Click outside to finish."
              onChange={(e) => setSrc(e.target.value)}
              onBlur={() => {
                if (src !== cell.source) onCommit(src)
                setEditing(false)
              }}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' && (e.shiftKey || e.ctrlKey)) || e.key === 'Escape') {
                  e.preventDefault()
                  e.currentTarget.blur()
                }
              }}
            />
          ) : (
            <CodeEditor
              ref={ta}
              value={src}
              onChange={setSrc}
              label={`Code of cell ${number}`}
              placeholder="# Python. DataFrames, pd, np, plt and nt are ready."
              onBlur={() => {
                if (src !== cell.source) onCommit(src)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.shiftKey || e.ctrlKey)) {
                  e.preventDefault()
                  run()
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
          )}
          {running && <div className="shimmer" />}
        </div>
        {!isText && cell.outputs.length > 0 && (
          <div className="cell-out">
            <Outputs outputs={cell.outputs} name={`neurotabs-cell${number}`} />
          </div>
        )}
      </div>
    </div>
  )
}
