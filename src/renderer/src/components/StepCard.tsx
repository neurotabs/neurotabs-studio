import { useState } from 'react'
import type { Cell } from '@shared/types'
import { ICheck, IChevron, ICode, IClose } from './Icons'
import { Outputs } from './Outputs'

/** One analysis step inline in the conversation: what ran, and what it produced. */
export function StepCard({ cell, index }: { cell: Cell; index: number }): JSX.Element {
  const [showCode, setShowCode] = useState(false)
  const running = cell.status === 'running'
  const failed = cell.status === 'error'
  const helper = /\bnt\.(\w+)/.exec(cell.source)?.[1]
  const title = helper ? labelFor(helper) : 'Ran Python'

  return (
    <div id={`step-${cell.id}`} className={`step ${cell.status}`}>
      <button className="step-head" onClick={() => setShowCode((v) => !v)}>
        <span className={`step-icon ${cell.status}`}>{running ? <span className="spinner sm" /> : failed ? <IClose size={12} /> : <ICheck size={12} />}</span>
        <span className="step-title">{running ? `${title}…` : title}</span>
        <span className="step-meta">
          cell {index + 1}
          {cell.durationMs !== undefined && !running ? ` · ${(cell.durationMs / 1000).toFixed(2)} s` : ''} · on this computer
        </span>
        <span className="grow" />
        <span className="step-toggle">
          <ICode size={13} /> {showCode ? 'Hide code' : 'Code'}
          <span className={`chev ${showCode ? 'open' : ''}`}>
            <IChevron size={12} />
          </span>
        </span>
      </button>
      <div className={`collapse ${showCode ? 'open' : ''}`}>
        <div>
          <pre className="step-code">{cell.source}</pre>
        </div>
      </div>
      {running && <div className="shimmer" />}
      {cell.outputs.length > 0 && (
        <div className="step-out">
          <Outputs outputs={cell.outputs} name={`neurotabs-cell${index + 1}-${helper ? title.toLowerCase().replace(/[^a-z0-9]+/g, '-') : 'chart'}`} />
        </div>
      )}
    </div>
  )
}

function labelFor(helper: string): string {
  return (
    {
      table1: 'Built Table 1',
      missing_report: 'Checked missing data',
      plausibility: 'Checked clinical plausibility',
      predict: 'Trained and evaluated models',
      outcome_candidates: 'Looked for outcome columns',
      group_candidates: 'Looked for grouping columns',
      tabpfn: 'Ran TabPFN',
      medgemma_extract: 'Read notes with MedGemma',
      scgpt_embed: 'Embedded cells with scGPT',
      synapse_generate: 'Generated synthetic data (Synapse)',
      mlds_select: 'Ranked synthetic data (MLDS)'
    }[helper] ?? 'Ran Python'
  )
}
