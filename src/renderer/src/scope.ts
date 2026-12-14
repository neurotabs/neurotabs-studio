import type { AgentScope, DatasetProfile, FolderInfo } from '@shared/types'

/**
 * What a question is about: one table, or every table of an opened folder. A folder is selected with
 * a key like "folder:C:\data\study"; a table with its name.
 */
export const FOLDER_PREFIX = 'folder:'
export const folderKey = (path: string): string => FOLDER_PREFIX + path
export const isFolderKey = (key?: string | null): boolean => Boolean(key && key.startsWith(FOLDER_PREFIX))

export const baseName = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p

export interface FolderGroup {
  folder: string
  name: string
  tables: DatasetProfile[]
  info?: FolderInfo
}

export function folderGroups(datasets: DatasetProfile[], infos: FolderInfo[] = []): FolderGroup[] {
  const map = new Map<string, FolderGroup>()
  for (const d of datasets) {
    if (!d.folder) continue
    const g = map.get(d.folder) ?? { folder: d.folder, name: baseName(d.folder), tables: [], info: infos.find((i) => i.folder === d.folder) }
    g.tables.push(d)
    map.set(d.folder, g)
  }
  return [...map.values()]
}

export const singleTables = (datasets: DatasetProfile[]): DatasetProfile[] => datasets.filter((d) => !d.folder)

export interface Scope {
  key: string
  label: string
  kind: 'table' | 'folder'
  tables: DatasetProfile[]
  group?: FolderGroup
}

const tableScope = (d: DatasetProfile): Scope => ({ key: d.name, label: d.name, kind: 'table', tables: [d] })

export function scopeExists(datasets: DatasetProfile[], key: string): boolean {
  return isFolderKey(key) ? datasets.some((d) => d.folder === key.slice(FOLDER_PREFIX.length)) : datasets.some((d) => d.name === key)
}

/** The scope to use when nothing valid is selected: the first folder, or the first table. */
export function defaultScopeKey(datasets: DatasetProfile[]): string | null {
  const first = datasets[0]
  return first ? (first.folder ? folderKey(first.folder) : first.name) : null
}

export function resolveScope(datasets: DatasetProfile[], key: string | null, infos: FolderInfo[] = []): Scope | null {
  if (key && isFolderKey(key)) {
    const group = folderGroups(datasets, infos).find((g) => g.folder === key.slice(FOLDER_PREFIX.length))
    if (group) return { key, label: group.name, kind: 'folder', tables: group.tables, group }
  } else if (key) {
    const t = datasets.find((d) => d.name === key)
    if (t) return tableScope(t)
  }
  const fallback = defaultScopeKey(datasets)
  return fallback && fallback !== key ? resolveScope(datasets, fallback, infos) : null
}

export const toAgentScope = (s: Scope): AgentScope => ({ key: s.key, label: s.label, kind: s.kind, tables: s.tables.map((t) => t.name) })
