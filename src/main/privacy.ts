import type { DatasetProfile, ExecResult, Locality } from '../shared/types'

/**
 * What the LLM is allowed to see. Patient rows never leave the kernel; the LLM gets
 * schema, aggregates and short result summaries. Cloud providers get a smaller view.
 * These are heuristics, not a guarantee: the payload preview and audit log are what make
 * it checkable.
 */

const SCRUBBERS: [RegExp, string][] = [
  [/[^@\s"'<>]+@[^@\s"'<>]+\.[a-z]{2,}/gi, '[email]'],
  [/\b\d[\s-]?\d{4}[\s-]?\d{5}[\s-]?\d{2}[\s-]?\d\b/g, '[national-id]'],
  [/\+?\d{1,3}[\s-]?\(?\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}\b/g, '[phone]'],
  [/\b(19|20)\d{2}[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])\b/g, '[date]'],
  [/\b(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](19|20)\d{2}\b/g, '[date]']
]

export function scrub(text: string): string {
  return SCRUBBERS.reduce((t, [re, rep]) => t.replace(re, rep), text)
}

const fmt = (x: number | null | undefined): string =>
  x === null || x === undefined ? 'NA' : Math.abs(x) >= 1000 ? x.toFixed(0) : Number(x.toPrecision(4)).toString()

export function schemaContext(profiles: DatasetProfile[], locality: Locality): string {
  if (!profiles.length) return 'No dataset is loaded yet. Ask the user to open a CSV, Excel or Parquet file.'
  return profiles
    .map((p) => {
      const lines = [`DataFrame \`${p.name}\`: ${p.rows} rows x ${p.cols} columns, ${p.duplicateRows} duplicate rows.`]
      for (const c of p.columns) {
        let line = `- ${c.name} (${c.kind}, ${c.dtype}), missing ${c.missingPct}%, ${c.unique} unique`
        if (c.piiFlags.length) {
          line += `. SENSITIVE (${c.piiFlags.join('; ')}): never print its values`
        } else if (c.stats) {
          const s = c.stats
          line += `, mean ${fmt(s.mean)}, sd ${fmt(s.std)}, min ${fmt(s.min)}, q25 ${fmt(s.q25)}, median ${fmt(s.median)}, q75 ${fmt(s.q75)}, max ${fmt(s.max)}`
        } else if (c.top && (locality === 'local' || c.unique <= 12)) {
          line += `, values: ${c.top.map((t) => `${t.value}=${t.count}`).join(', ')}`
        }
        lines.push(line)
      }
      if (p.outcomes?.length) lines.push(`Likely outcome columns: ${p.outcomes.join(', ')}`)
      if (p.groups?.length) lines.push(`Likely grouping columns: ${p.groups.join(', ')}`)
      if (p.warnings.length) lines.push(`Data-quality notes: ${p.warnings.join('; ')}`)
      return lines.join('\n')
    })
    .join('\n\n')
}

/** Code that is likely to print row-level data. In cloud mode its text output is withheld. */
const ROW_LEVEL = /\.(head|tail|sample|to_string|to_csv|to_markdown|itertuples|iterrows)\s*\(|\.tolist\(\)|print\(\s*\w+\s*\)|display\(|unique\(\)/

const LIMIT = { local: 4000, cloud: 1500 }

export function resultForLLM(code: string, r: ExecResult, locality: Locality): { text: string; withheld: string[] } {
  const parts: string[] = [r.ok ? `Execution finished in ${r.durationMs} ms.` : 'Execution failed.']
  const withhold = locality === 'cloud' && ROW_LEVEL.test(code)
  const withheld: string[] = []
  for (const o of r.outputs) {
    switch (o.type) {
      case 'stream': {
        if (withhold) {
          withheld.push('printed output of code that may show individual rows')
          parts.push(`[${o.name} withheld: the code may print row-level data. The user can see it in the notebook.]`)
        } else {
          const t = o.text.slice(0, LIMIT[locality])
          parts.push(`${o.name}:\n${locality === 'cloud' ? scrub(t) : t}${o.text.length > LIMIT[locality] ? '\n[truncated]' : ''}`)
        }
        break
      }
      case 'html':
        if (locality === 'local' && o.text) parts.push(`Displayed table:\n${o.text.slice(0, LIMIT.local)}`)
        else if (o.safe && o.text) parts.push(`Displayed aggregate table (nt helper, counts under 5 suppressed):\n${scrub(o.text).slice(0, 4000)}`)
        else {
          withheld.push('table contents (only its shape was sent)')
          parts.push(`[Displayed to the user only: ${o.summary}]`)
        }
        break
      case 'text':
        parts.push(`Value: ${(locality === 'cloud' ? scrub(o.data) : o.data).slice(0, LIMIT[locality])}`)
        break
      case 'image':
        withheld.push('figures')
        parts.push('[A figure was shown to the user.]')
        break
      case 'error': {
        const tb = o.traceback.split('\n').slice(-6).join('\n')
        parts.push(`Error ${o.ename}: ${o.evalue}\n${locality === 'cloud' ? scrub(tb) : tb}`)
        break
      }
    }
  }
  return { text: parts.join('\n\n'), withheld: [...new Set(withheld)] }
}
