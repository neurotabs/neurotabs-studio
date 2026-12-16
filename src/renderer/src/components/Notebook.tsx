import { Dispatch, SetStateAction, useRef, useState } from 'react'
import type { Cell } from '@shared/types'
import { uid } from '../api'
import { CellView } from './CellView'
import { IBook, IClose, IDownload, IExpand, IPlay, IPlus, IRefresh } from './Icons'

interface Props {
  open: boolean
  cells: Cell[]
  setCells: Dispatch<SetStateAction<Cell[]>>
  /** Runs one cell; resolves to false when it failed. */
  onRunCell: (id: string, source: string) => Promise<boolean>
  onRestartKernel: () => void
  onExport: () => void
  onClose: () => void
  /** The AI is working: the kernel is busy, so running cells waits. */
  busy: boolean
}

/** The notebook panel, laid out like Google Colab: a toolbar on top, then a list of code and text cells. */
export function Notebook({ open, cells, setCells, onRunCell, onRestartKernel, onExport, onClose, busy }: Props): JSX.Element {
  const [wide, setWide] = useState(false)
  const [runningAll, setRunningAll] = useState(false)
  const stop = useRef(false)
  // Always the latest cells, so "Run all" runs the code as it is on screen after a text box loses focus.
  const latest = useRef(cells)
  latest.current = cells

  const add = (at: number, kind: 'code' | 'text'): void => {
    const c: Cell = { id: uid(), source: '', origin: 'user', status: 'idle', outputs: [], kind }
    setCells((cs) => [...cs.slice(0, at), c, ...cs.slice(at)])
    setTimeout(() => document.querySelector<HTMLTextAreaElement>(`#cell-${c.id} textarea`)?.focus(), 60)
  }
  const move = (i: number, dir: -1 | 1): void =>
    setCells((cs) => {
      const j = i + dir
      if (j < 0 || j >= cs.length) return cs
      const next = [...cs]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })

  const runAll = async (): Promise<void> => {
    if (runningAll || busy) return
    setRunningAll(true)
    stop.current = false
    try {
      for (const c of latest.current.filter((x) => x.kind !== 'text' && x.source.trim())) {
        if (stop.current) break
        const current = latest.current.find((x) => x.id === c.id)
        if (!current) continue
        const ok = await onRunCell(c.id, current.source)
        if (!ok) break // like Colab, stop at the first error
      }
    } finally {
      setRunningAll(false)
    }
  }

  const codeCount = cells.filter((c) => c.kind !== 'text').length
  let n = 0

  const Insert = ({ at }: { at: number }): JSX.Element => (
    <div className="nb-insert">
      <span className="nb-insert-line" />
      <button onClick={() => add(at, 'code')}>
        <IPlus size={11} /> Code
      </button>
      <button onClick={() => add(at, 'text')}>
        <IPlus size={11} /> Text
      </button>
      <span className="nb-insert-line" />
    </div>
  )

  return (
    <aside className={`nb-panel ${open ? 'open' : ''} ${wide ? 'wide' : ''}`}>
      <div className="nb-head">
        <IBook size={15} />
        <span className="nb-title">Notebook</span>
        <span className="grow" />
        <button className="icon-btn" title={wide ? 'Make narrower' : 'Make wider'} onClick={() => setWide((v) => !v)}>
          <IExpand size={14} />
        </button>
        <button className="icon-btn" title="Close" onClick={onClose}>
          <IClose size={14} />
        </button>
      </div>
      <div className="nb-toolbar">
        <button className="btn sm" onClick={() => add(cells.length, 'code')}>
          <IPlus size={12} /> Code
        </button>
        <button className="btn sm" onClick={() => add(cells.length, 'text')}>
          <IPlus size={12} /> Text
        </button>
        <span className="nb-sep" />
        {runningAll ? (
          <button className="btn sm" onClick={() => (stop.current = true)}>
            Stop after this cell
          </button>
        ) : (
          <button className="btn sm" onClick={runAll} disabled={!codeCount || busy} title={busy ? 'Wait for the AI to finish' : 'Run every code cell from the top'}>
            <IPlay size={12} /> Run all
          </button>
        )}
        <span className="grow" />
        <button className="icon-btn" title="Restart kernel (clears variables)" onClick={onRestartKernel}>
          <IRefresh size={14} />
        </button>
        <button className="icon-btn" title="Export .ipynb (code and notes, no results)" onClick={onExport} disabled={!cells.length}>
          <IDownload size={14} />
        </button>
      </div>
      <div className="nb-body">
        {cells.length === 0 ? (
          <div className="nb-empty">
            <p>Every step the AI runs appears here as an editable cell. You can also write your own.</p>
            <div className="row">
              <button className="btn sm" onClick={() => add(0, 'code')}>
                <IPlus size={12} /> Code
              </button>
              <button className="btn sm" onClick={() => add(0, 'text')}>
                <IPlus size={12} /> Text
              </button>
            </div>
          </div>
        ) : (
          <>
            <Insert at={0} />
            {cells.map((c, i) => {
              if (c.kind !== 'text') n += 1
              return (
                <div key={c.id}>
                  <CellView
                    cell={c}
                    number={n}
                    canUp={i > 0}
                    canDown={i < cells.length - 1}
                    busy={busy || runningAll}
                    onRun={(src) => void onRunCell(c.id, src)}
                    onCommit={(src) => setCells((cs) => cs.map((x) => (x.id === c.id ? { ...x, source: src } : x)))}
                    onDelete={() => setCells((cs) => cs.filter((x) => x.id !== c.id))}
                    onMove={(d) => move(i, d)}
                  />
                  <Insert at={i + 1} />
                </div>
              )
            })}
          </>
        )}
      </div>
    </aside>
  )
}
