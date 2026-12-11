import { useCallback, useEffect, useRef, useState } from 'react'
import { ICopy, IDownload, IExpand, IClose, IZoomIn, IZoomOut } from './Icons'
import { api } from '../api'

const MIN = 0.1
const MAX = 8

/** Full-screen viewer: wheel or buttons to zoom, drag to pan, double-click to toggle fit and 100%. */
export function ImageViewer({ data, name, onClose }: { data: string; name: string; onClose: () => void }): JSX.Element {
  const stage = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null)
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 })
  const [fitScale, setFitScale] = useState(1)
  const [dragging, setDragging] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const drag = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null)

  const fit = useCallback(() => {
    const st = stage.current
    if (!st || !nat) return
    const s = Math.min((st.clientWidth - 48) / nat.w, (st.clientHeight - 48) / nat.h, 1.5)
    setFitScale(s)
    setView({ scale: s, x: -(nat.w * s) / 2, y: -(nat.h * s) / 2 })
  }, [nat])

  useEffect(fit, [fit])
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
      if (e.key === '+' || e.key === '=') zoomBy(1.25)
      if (e.key === '-') zoomBy(0.8)
      if (e.key === '0') fit()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('resize', fit)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', fit)
    }
  })

  // Zoom around a point given relative to the stage centre (default: the centre).
  const zoomBy = (factor: number, cx = 0, cy = 0): void =>
    setView((v) => {
      const scale = Math.min(MAX, Math.max(MIN, v.scale * factor))
      const k = scale / v.scale
      return { scale, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k }
    })

  const flash = (t: string): void => {
    setMsg(t)
    window.setTimeout(() => setMsg(null), 1600)
  }

  return (
    <div className="viewer" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="viewer-bar">
        <span className="viewer-name">{name}</span>
        <span className="grow" />
        <button onClick={() => zoomBy(0.8)} title="Zoom out (-)">
          <IZoomOut size={15} />
        </button>
        <span className="viewer-zoom">{Math.round(view.scale * 100)}%</span>
        <button onClick={() => zoomBy(1.25)} title="Zoom in (+)">
          <IZoomIn size={15} />
        </button>
        <button onClick={fit} title="Fit to window (0)">
          <IExpand size={14} /> Fit
        </button>
        <button
          onClick={() => {
            if (!nat) return
            setView({ scale: 1, x: -nat.w / 2, y: -nat.h / 2 })
          }}
          title="Actual size"
        >
          100%
        </button>
        <button onClick={async () => (await api.copyImage(data)) && flash('Copied to clipboard')} title="Copy image">
          <ICopy size={14} /> Copy
        </button>
        <button onClick={async () => (await api.saveImage(data, name)) && flash('Saved')} title="Export PNG">
          <IDownload size={14} /> Export PNG
        </button>
        <button onClick={onClose} title="Close (Esc)">
          <IClose size={14} />
        </button>
      </div>
      <div
        ref={stage}
        className={`viewer-stage ${dragging ? 'dragging' : ''}`}
        onWheel={(e) => {
          const r = stage.current!.getBoundingClientRect()
          zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2)
        }}
        onMouseDown={(e) => {
          drag.current = { sx: e.clientX, sy: e.clientY, x: view.x, y: view.y }
          setDragging(true)
        }}
        onMouseMove={(e) => {
          const d = drag.current
          if (d) setView((v) => ({ ...v, x: d.x + e.clientX - d.sx, y: d.y + e.clientY - d.sy }))
        }}
        onMouseUp={() => {
          drag.current = null
          setDragging(false)
        }}
        onMouseLeave={() => {
          drag.current = null
          setDragging(false)
        }}
        onDoubleClick={(e) => {
          if (!nat) return
          if (Math.abs(view.scale - fitScale) < 0.01) {
            const r = stage.current!.getBoundingClientRect()
            zoomBy(Math.max(1, fitScale * 2) / view.scale, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2)
          } else fit()
        }}
      >
        <img
          ref={img}
          src={`data:image/png;base64,${data}`}
          alt={name}
          draggable={false}
          onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
        />
        <div className="viewer-hint">Scroll to zoom · drag to move · double-click to zoom in or fit · Esc to close</div>
        {msg && <div className="img-flash viewer-flash">{msg}</div>}
      </div>
    </div>
  )
}
