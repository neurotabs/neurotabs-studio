import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'fs'
import { join } from 'path'
import type { AuditEntry } from '../shared/types'
import { dataDir } from './store'

/** Local, append-only log of every request that leaves the app, with its exact payload. */
function auditDir(): string {
  const dir = join(dataDir(), 'audit')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

export function audit(entry: Omit<AuditEntry, 'at'>): void {
  const at = new Date().toISOString()
  const file = join(auditDir(), `audit-${at.slice(0, 10)}.jsonl`)
  appendFileSync(file, JSON.stringify({ at, ...entry }) + '\n', 'utf-8')
}

export function readAudit(limit = 300): AuditEntry[] {
  const files = readdirSync(auditDir())
    .filter((f) => f.endsWith('.jsonl'))
    .sort()
    .reverse()
  const out: AuditEntry[] = []
  for (const f of files) {
    const lines = readFileSync(join(auditDir(), f), 'utf-8').trim().split('\n').reverse()
    for (const l of lines) {
      if (!l) continue
      try {
        out.push(JSON.parse(l))
      } catch {
        /* skip a damaged line */
      }
      if (out.length >= limit) return out
    }
  }
  return out
}

export function auditFolder(): string {
  return auditDir()
}
