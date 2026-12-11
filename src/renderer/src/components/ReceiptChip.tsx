import { useState } from 'react'
import type { Receipt } from '@shared/types'
import { ICloud, ILock, IChevron } from './Icons'

/** After-the-fact transparency instead of a send button: what left the machine, and what did not. */
export function ReceiptChip({ r }: { r: Receipt }): JSX.Element {
  const [open, setOpen] = useState(false)
  const kb = (r.chars / 1024).toFixed(1)
  return (
    <div className={`receipt ${open ? 'open' : ''}`}>
      <button className="receipt-chip" onClick={() => setOpen((v) => !v)}>
        {r.locality === 'cloud' ? <ICloud size={13} /> : <ILock size={13} />}
        {r.locality === 'cloud' ? `Sent ${kb} KB to ${r.provider}: schema and aggregates only` : `Stayed on this computer (${r.provider})`}
        <span className={`chev ${open ? 'open' : ''}`}>
          <IChevron size={11} />
        </span>
      </button>
      <div className={`collapse ${open ? 'open' : ''}`}>
        <div>
          <div className="receipt-body">
            <div className="receipt-cols">
              <div>
                <div className="receipt-h">Included</div>
                {r.contained.map((c) => (
                  <div key={c} className="receipt-li ok">
                    {c}
                  </div>
                ))}
              </div>
              <div>
                <div className="receipt-h">Kept on this computer</div>
                {r.withheld.map((c) => (
                  <div key={c} className="receipt-li no">
                    {c}
                  </div>
                ))}
              </div>
            </div>
            <details className="receipt-raw">
              <summary>Exact payload of the last request ({r.chars.toLocaleString()} characters)</summary>
              {r.messages.map((m, i) => (
                <div key={i}>
                  <div className="payload-role">{m.role}</div>
                  <pre>{m.content}</pre>
                </div>
              ))}
            </details>
          </div>
        </div>
      </div>
    </div>
  )
}
