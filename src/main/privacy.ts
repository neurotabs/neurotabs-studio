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

function columnLine(c: DatasetProfile['columns'][number], locality: Locality): string {
  let line = `- ${c.name} (${c.kind}, ${c.dtype}), missing ${c.missingPct}%, ${c.unique} unique`
  if (c.piiFlags.length) {
    line += `. SENSITIVE (${c.piiFlags.join('; ')}): never print its values`
  } else if (c.stats) {
    const s = c.stats
    line += `, mean ${fmt(s.mean)}, sd ${fmt(s.std)}, min ${fmt(s.min)}, q25 ${fmt(s.q25)}, median ${fmt(s.median)}, q75 ${fmt(s.q75)}, max ${fmt(s.max)}`
  } else if (c.top && (locality === 'local' || c.unique <= 12)) {
    line += `, values: ${c.top.map((t) => `${t.value}=${t.count}`).join(', ')}`
  }
  return line
}

function tableContext(p: DatasetProfile, locality: Locality, maxChars: number): string {
  const head = `DataFrame \`${p.name}\`: ${p.rows} rows x ${p.cols} columns, ${p.duplicateRows} duplicate rows.`
  const tail: string[] = []
  if (p.outcomes?.length) tail.push(`Likely outcome columns: ${p.outcomes.join(', ')}`)
  if (p.groups?.length) tail.push(`Likely grouping columns: ${p.groups.join(', ')}`)
  if (p.warnings.length) tail.push(`Data-quality notes: ${p.warnings.slice(0, 8).join('; ')}${p.warnings.length > 8 ? '; …' : ''}`)
  const full = [head, ...p.columns.map((c) => columnLine(c, locality)), ...tail].join('\n')
  if (full.length <= maxChars) return full

  // Wide table: describe the most useful columns in detail, summarise the rest.
  const key = new Set([...(p.outcomes ?? []), ...(p.groups ?? [])])
  const rank = (c: DatasetProfile['columns'][number]): number =>
    c.piiFlags.length ? 0 : key.has(c.name) ? 1 : c.kind !== 'numeric' ? 2 : 3
  const ordered = [...p.columns].sort((a, b) => rank(a) - rank(b))
  const fixed = head.length + tail.join('\n').length + 400
  const detailed: string[] = []
  let used = fixed
  let n = 0
  for (const c of ordered) {
    const line = columnLine(c, locality)
    if (used + line.length + 1 > maxChars * 0.7 && n >= 3) break
    detailed.push(line)
    used += line.length + 1
    n++
  }
  const rest = ordered.slice(n)
  const kinds = rest.reduce<Record<string, number>>((m, c) => ((m[c.kind] = (m[c.kind] ?? 0) + 1), m), {})
  const room = Math.max(200, maxChars - used - 250)
  let names = ''
  for (const c of rest) {
    if (names.length + c.name.length + 2 > room) {
      names += ', …'
      break
    }
    names += (names ? ', ' : '') + c.name
  }
  const summary =
    `- … ${rest.length} more columns not described here (${Object.entries(kinds).map(([k, v]) => `${v} ${k}`).join(', ')}). ` +
    `Names: ${names}. Explore them in code (for example ${p.name}.describe() or ${p.name}.columns) and print only aggregates.`
  return [head, ...detailed, summary, ...tail].join('\n')
}

/** Column names that appear in several tables: the likely keys that link them. */
function sharedColumns(profiles: DatasetProfile[]): string[] {
  const where = new Map<string, { name: string; tables: string[] }>()
  for (const p of profiles) {
    for (const c of p.columns) {
      const k = c.name.trim().toLowerCase()
      const e = where.get(k) ?? { name: c.name, tables: [] }
      e.tables.push(p.name)
      where.set(k, e)
    }
  }
  return [...where.values()]
    .filter((e) => e.tables.length >= 2)
    .sort((a, b) => b.tables.length - a.tables.length)
    .slice(0, 8)
    .map((e) => `${e.name} (${e.tables.slice(0, 4).join(', ')}${e.tables.length > 4 ? ', …' : ''})`)
}

/** One line per table, for folders with too many tables to describe column by column. */
function indexContext(profiles: DatasetProfile[], maxChars: number): string {
  const shared = sharedColumns(profiles)
  const linkText = shared.length ? `Columns that appear in several tables (possible keys): ${shared.join('; ')}.` : ''
  const hint = 'Explore any table in code (for example df.describe(), nt.missing_report(df)) and print only aggregates.'
  const reserve = linkText.length + hint.length + 120
  const per = Math.max(0, Math.floor((maxChars - reserve) / profiles.length))
  const lines: string[] = []
  let used = 0
  for (const p of profiles) {
    const ident = p.columns.filter((c) => c.piiFlags.length).map((c) => c.name)
    const idText = ident.length ? `; identifying columns, never print their values: ${ident.slice(0, 6).join(', ')}` : ''
    const head = `- ${p.name} (${p.rows} rows x ${p.cols} cols)`
    let line = head
    const room = per - head.length - idText.length - 14
    if (room > 20) {
      const names: string[] = []
      let len = 0
      for (const c of p.columns) {
        if (len + c.name.length + 2 > room) break
        names.push(c.name)
        len += c.name.length + 2
      }
      line += `: ${names.join(', ')}${names.length < p.cols ? `, … (+${p.cols - names.length})` : ''}`
    }
    line += idText
    if (used + line.length + 1 > maxChars - reserve && lines.length >= 1) break
    lines.push(line)
    used += line.length + 1
  }
  const more = profiles.length - lines.length
  if (more > 0) lines.push(`- … ${more} more table${more === 1 ? '' : 's'} not listed here. Call nt.tables() to list every table.`)
  return [`${profiles.length} tables:`, ...lines, linkText, hint].filter(Boolean).join('\n')
}

/**
 * Table descriptions for the AI. One table, or a few, get a column-by-column description; wide tables
 * are summarised, and folders with many tables get one line per table so the prompt stays small.
 */
export function schemaContext(profiles: DatasetProfile[], locality: Locality, maxChars = Infinity, folderName?: string): string {
  if (!profiles.length) return 'No dataset is loaded yet. Ask the user to open a CSV, Excel or Parquet file, or a folder of them.'
  const header = folderName ? `Folder \`${folderName}\`: ${profiles.length} table${profiles.length === 1 ? '' : 's'}.\n` : ''
  if (profiles.length === 1) return header + tableContext(profiles[0], locality, maxChars - header.length)
  const share = Math.floor((maxChars - header.length) / profiles.length)
  if (share >= 1200) return header + profiles.map((p) => tableContext(p, locality, share)).join('\n\n')
  return header + indexContext(profiles, maxChars - header.length)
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
