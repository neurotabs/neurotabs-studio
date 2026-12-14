import { useEffect, useMemo, useRef, useState } from 'react'
import type { DatasetProfile } from '@shared/types'
import { ICheck, IChevron, IFolder, ITable } from './Icons'
import { folderKey, type FolderGroup, type Scope } from '../scope'

interface Props {
  scope: Scope | null
  groups: FolderGroup[]
  singles: DatasetProfile[]
  setActive: (key: string) => void
  onOpenTable: () => void
  onOpenFolder: () => void
}

/** The data button in the chat box: shows what questions are about and switches between tables and folders. */
export function DataPicker({ scope, groups, singles, setActive, onOpenTable, onOpenFolder }: Props): JSX.Element {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    const close = (e: MouseEvent): void => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const total = groups.reduce((n, g) => n + g.tables.length, 0) + singles.length
  const q = query.trim().toLowerCase()
  const hit = (name: string): boolean => !q || name.toLowerCase().includes(q)
  const shown = useMemo(
    () =>
      groups
        .map((g) => ({ g, tables: g.tables.filter((t) => hit(t.name)), folderHit: hit(g.name) }))
        .filter((x) => x.tables.length > 0 || x.folderHit),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, q]
  )
  const shownSingles = singles.filter((t) => hit(t.name))
  const nothing = shown.length === 0 && shownSingles.length === 0

  const choose = (key: string): void => {
    setActive(key)
    setOpen(false)
  }
  const isFolder = scope?.kind === 'folder'

  return (
    <div className="mpick-wrap" ref={box}>
      <button
        type="button"
        className={`mpick-btn dpick-btn ${open ? 'on' : ''} ${scope ? '' : 'none'}`}
        onClick={() => setOpen((v) => !v)}
        title={scope ? (isFolder ? `${scope.label} (folder, ${scope.tables.length} tables)` : scope.label) : 'Choose data'}
      >
        {isFolder ? <IFolder size={12} /> : <ITable size={12} />}
        <span className="mpick-label">{scope ? (isFolder ? `${scope.label} · ${scope.tables.length} tables` : scope.label) : 'Choose data'}</span>
        <IChevron size={11} />
      </button>

      {open && (
        <div className="mpick dpick">
          {total > 8 && <input className="mpick-search" placeholder="Search tables" value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />}
          <div className="mpick-list">
            {nothing && <div className="mpick-empty">{total === 0 ? 'Nothing is open yet.' : `No table matches "${query}".`}</div>}
            {shown.map(({ g, tables, folderHit }) => {
              const key = folderKey(g.folder)
              return (
                <div key={g.folder}>
                  <div className="mpick-group">
                    <IFolder size={14} />
                    {g.name}
                  </div>
                  {(folderHit || !q) && (
                    <button className={`mpick-row ${scope?.key === key ? 'sel' : ''}`} onClick={() => choose(key)} title={g.folder}>
                      <span className="mpick-name">All {g.tables.length} tables</span>
                      <span className="mpick-tag folder">folder</span>
                      {scope?.key === key && <ICheck size={13} />}
                    </button>
                  )}
                  {tables.map((t) => (
                    <button key={t.name} className={`mpick-row dpick-child ${scope?.key === t.name ? 'sel' : ''}`} onClick={() => choose(t.name)} title={t.file ?? t.path}>
                      <span className="mpick-name">{t.name}</span>
                      <span className="dpick-dim">
                        {t.rows.toLocaleString()} × {t.cols}
                      </span>
                      {scope?.key === t.name && <ICheck size={13} />}
                    </button>
                  ))}
                </div>
              )
            })}
            {shownSingles.length > 0 && (
              <div>
                {groups.length > 0 && (
                  <div className="mpick-group">
                    <ITable size={14} />
                    Single tables
                  </div>
                )}
                {shownSingles.map((t) => (
                  <button key={t.name} className={`mpick-row ${scope?.key === t.name ? 'sel' : ''}`} onClick={() => choose(t.name)} title={t.path}>
                    <span className="mpick-name">{t.name}</span>
                    <span className="dpick-dim">
                      {t.rows.toLocaleString()} × {t.cols}
                    </span>
                    {scope?.key === t.name && <ICheck size={13} />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="mpick-foot">
            <button
              onClick={() => {
                setOpen(false)
                onOpenTable()
              }}
            >
              Open a table
            </button>
            <button
              onClick={() => {
                setOpen(false)
                onOpenFolder()
              }}
            >
              Open a folder
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
