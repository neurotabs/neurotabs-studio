import type { Settings } from '@shared/types'

export interface Choice {
  id: string
  label: string
  /** CSS font-family value (fonts that ship with the operating system, plus the bundled default). */
  stack?: string
  note?: string
  /** Zoom factor for text sizes. */
  zoom?: number
}

export const FONTS: Choice[] = [
  { id: 'default', label: 'Inter', note: 'App default' },
  { id: 'system', label: 'Segoe UI', stack: "'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif", note: 'Windows system font' },
  { id: 'verdana', label: 'Verdana', stack: "Verdana, Tahoma, sans-serif", note: 'Wide and easy to read' },
  { id: 'arial', label: 'Arial', stack: "Arial, Helvetica, sans-serif", note: 'Plain and familiar' },
  { id: 'georgia', label: 'Georgia', stack: "Georgia, 'Times New Roman', serif", note: 'Serif' }
]

export const CODE_FONTS: Choice[] = [
  { id: 'default', label: 'Geist Mono', note: 'App default' },
  { id: 'cascadia', label: 'Cascadia Mono', stack: "'Cascadia Mono', 'Cascadia Code', Consolas, monospace" },
  { id: 'consolas', label: 'Consolas', stack: "Consolas, 'Courier New', monospace" },
  { id: 'courier', label: 'Courier New', stack: "'Courier New', Courier, monospace" }
]

export const TEXT_SIZES: Choice[] = [
  { id: 'small', label: 'Small', zoom: 0.9 },
  { id: 'default', label: 'Default', zoom: 1 },
  { id: 'large', label: 'Large', zoom: 1.15 },
  { id: 'xlarge', label: 'Extra large', zoom: 1.3 }
]

const find = (list: Choice[], id?: string): Choice => list.find((c) => c.id === id) ?? list[0]

/** Apply the saved font and size choices to the page. */
export function applyAppearance(s: Pick<Settings, 'font' | 'codeFont' | 'textSize'>): void {
  const root = document.documentElement
  const font = find(FONTS, s.font)
  const code = find(CODE_FONTS, s.codeFont)
  if (font.stack) root.style.setProperty('--sans', font.stack)
  else root.style.removeProperty('--sans')
  if (code.stack) root.style.setProperty('--mono', code.stack)
  else root.style.removeProperty('--mono')
  window.api.setTextZoom(find(TEXT_SIZES, s.textSize).zoom ?? 1)
}
