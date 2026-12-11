import { execFile, spawn } from 'child_process'
import { accessSync, constants, existsSync, statfsSync } from 'fs'
import { cpus, freemem, platform, release, totalmem } from 'os'
import { join } from 'path'
import { app } from 'electron'
import type { CheckItem, SetupReport } from '../shared/types'
import { detectProviders } from './providers/detect'
import { dataDir, loadSettings } from './store'

/**
 * Startup device check. Read-only: it looks at the Python interpreter, installed packages,
 * AI runtimes and system resources. Nothing is installed until the user clicks Proceed.
 */

const PACKAGES: { mod: string; pip: string; label: string; required: boolean; why: string; min?: string }[] = [
  { mod: 'pandas', pip: 'pandas', label: 'pandas', required: true, why: 'tables and data handling', min: '1.5' },
  { mod: 'numpy', pip: 'numpy', label: 'NumPy', required: true, why: 'numerical computing' },
  { mod: 'matplotlib', pip: 'matplotlib', label: 'Matplotlib', required: true, why: 'figures' },
  { mod: 'scipy', pip: 'scipy', label: 'SciPy', required: true, why: 'statistical tests (Table 1 p-values)' },
  { mod: 'sklearn', pip: 'scikit-learn', label: 'scikit-learn', required: true, why: 'prediction models' },
  { mod: 'openpyxl', pip: 'openpyxl', label: 'openpyxl', required: false, why: 'open Excel files' },
  { mod: 'pyarrow', pip: 'pyarrow', label: 'PyArrow', required: false, why: 'open Parquet files' }
]

/** Packages connectors may install (only when the user clicks Install on that connector). */
export const CONNECTOR_PACKAGES = ['tabpfn', 'scgpt', 'scanpy', 'sdv', 'pyyaml']

const MIN_PY: [number, number] = [3, 9]

const PROBE = `
import sys, json, importlib.metadata as md
pk = json.loads(sys.argv[1])
out = {"version": ".".join(map(str, sys.version_info[:3])), "venv": sys.prefix != sys.base_prefix, "pip": None, "pkgs": {}}
try:
    out["pip"] = md.version("pip")
except Exception:
    pass
for dist in pk:
    try:
        out["pkgs"][dist] = md.version(dist)
    except Exception:
        out["pkgs"][dist] = None
print(json.dumps(out))
`

function run(cmd: string, args: string[], timeout = 20000): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout }, (e, out, err) => resolve({ ok: !e, out: String(out), err: String(err || e?.message || '') }))
  })
}

const ver = (v: string): number[] => v.split(/[.+-]/).map((x) => parseInt(x, 10) || 0)
const atLeast = (v: string, min: string): boolean => {
  const a = ver(v)
  const b = ver(min)
  for (let i = 0; i < b.length; i++) if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i]
  return true
}

const gb = (b: number): string => `${(b / 1024 ** 3).toFixed(1)} GB`

export async function checkDevice(): Promise<SetupReport> {
  const pythonPath = loadSettings().pythonPath
  const items: CheckItem[] = []

  // 1. Python
  const probe = await run(pythonPath, ['-c', PROBE, JSON.stringify(PACKAGES.map((p) => p.pip))])
  let info: { version: string; venv: boolean; pip: string | null; pkgs: Record<string, string | null> } | null = null
  try {
    info = probe.ok ? JSON.parse(probe.out.trim().split('\n').pop() ?? '') : null
  } catch {
    info = null
  }
  const pyOk = Boolean(info && atLeast(info.version, MIN_PY.join('.')))
  items.push({
    id: 'python',
    group: 'python',
    label: 'Python',
    required: true,
    state: !info ? 'missing' : pyOk ? 'ok' : 'outdated',
    detail: !info
      ? `Not found ("${pythonPath}"). Python ${MIN_PY.join('.')} or newer runs your analyses on this computer.`
      : pyOk
        ? `Python ${info.version}${info.venv ? ' (virtual environment)' : ''}`
        : `Python ${info.version} is too old; ${MIN_PY.join('.')} or newer is needed.`
  })
  if (info) {
    items.push({
      id: 'pip',
      group: 'python',
      label: 'pip (package installer)',
      required: true,
      state: info.pip ? 'ok' : 'missing',
      detail: info.pip ? `pip ${info.pip}` : 'Needed to install the analysis packages. It will be set up with ensurepip.'
    })
  }

  // 2. Packages
  for (const p of PACKAGES) {
    const v = info?.pkgs[p.pip] ?? null
    const old = v && p.min && !atLeast(v, p.min)
    items.push({
      id: `pkg:${p.pip}`,
      group: 'packages',
      label: p.label,
      required: p.required,
      pip: p.pip,
      state: !info ? 'missing' : !v ? (p.required ? 'missing' : 'warn') : old ? 'outdated' : 'ok',
      detail: v ? `${v}${old ? ` (needs ${p.min}+)` : ''} · ${p.why}` : `Not installed · ${p.why}${p.required ? '' : ' (optional)'}`
    })
  }

  // 3. Kernel files shipped with the app
  const base = app.isPackaged ? process.resourcesPath : app.getAppPath()
  const kernelOk = existsSync(join(base, 'python', 'kernel.py')) && existsSync(join(base, 'python', 'nt_health.py'))
  items.push({
    id: 'kernel',
    group: 'python',
    label: 'NeuroTabs analysis kernel',
    required: true,
    state: kernelOk ? 'ok' : 'missing',
    detail: kernelOk ? 'Bundled with the app' : 'Kernel files are missing; reinstall NeuroTabs Studio.'
  })

  // 4. AI model (not required to open the app)
  const s = loadSettings()
  const active = s.providers.find((p) => p.id === s.activeProviderId)
  let found: string[] = []
  try {
    found = (await detectProviders()).filter((d) => d.suggestion || d.kind === 'server').map((d) => d.label)
  } catch {
    /* ignore */
  }
  items.push({
    id: 'ai',
    group: 'ai',
    label: 'AI model',
    required: false,
    state: active ? 'ok' : found.length ? 'warn' : 'warn',
    detail: active
      ? `${active.name}${active.model ? ` · ${active.model}` : ''} (${active.locality === 'local' ? 'runs on this computer' : 'cloud: aggregates only'})`
      : found.length
        ? `Not chosen yet. Found: ${found.join(', ')}. Pick one in Models.`
        : 'None found. Install Ollama or LM Studio for fully local use, or add Claude Code or an API key in Models.'
  })

  // 5. System
  const ram = totalmem()
  items.push({
    id: 'ram',
    group: 'system',
    label: 'Memory',
    required: false,
    state: ram >= 8 * 1024 ** 3 ? 'ok' : 'warn',
    detail: `${gb(ram)} total, ${gb(freemem())} free. ${ram >= 16 * 1024 ** 3 ? 'Enough for a 7B–14B local model.' : ram >= 8 * 1024 ** 3 ? 'Enough for a small (about 7B, 4-bit) local model.' : 'Local models may be slow; a cloud model may work better.'}`
  })
  items.push({ id: 'cpu', group: 'system', label: 'Processor', required: false, state: 'info', detail: `${cpus().length} cores · ${cpus()[0]?.model.trim() ?? ''}` })
  try {
    const st = statfsSync(dataDir())
    const free = st.bavail * st.bsize
    let writable = true
    try {
      accessSync(dataDir(), constants.W_OK)
    } catch {
      writable = false
    }
    items.push({
      id: 'disk',
      group: 'system',
      label: 'Storage',
      required: true,
      state: !writable ? 'missing' : free > 2 * 1024 ** 3 ? 'ok' : 'warn',
      detail: writable ? `${gb(free)} free for analyses and the local audit log` : `Cannot write to ${dataDir()}`
    })
  } catch {
    /* statfs unsupported */
  }
  items.push({ id: 'os', group: 'system', label: 'System', required: false, state: 'info', detail: `${platform() === 'win32' ? 'Windows' : platform()} ${release()}` })

  const needsPython = !pyOk
  const installable = items.filter((i) => i.required && i.pip && i.state !== 'ok').map((i) => i.pip!)
  const ready = items.every((i) => !i.required || i.state === 'ok')
  return { at: new Date().toISOString(), pythonPath, pythonVersion: info?.version ?? null, inVenv: Boolean(info?.venv), items, installable, needsPython, ready }
}

/**
 * Install Python packages with pip, streaming the output. Only called after the user clicks
 * Proceed; installs into the user's own site-packages (or the active virtual environment).
 */
export async function installPackages(pkgs: string[], onLog: (line: string) => void): Promise<boolean> {
  const allowed = new Set([...PACKAGES.map((p) => p.pip), ...CONNECTOR_PACKAGES])
  const list = pkgs.filter((p) => allowed.has(p))
  if (!list.length) return true
  const python = loadSettings().pythonPath
  const report = await checkDevice()

  const step = (args: string[]): Promise<boolean> =>
    new Promise((resolve) => {
      onLog(`> ${python} ${args.join(' ')}`)
      const proc = spawn(python, args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PIP_DISABLE_PIP_VERSION_CHECK: '1' } })
      const pipe = (d: Buffer): void => d.toString().split(/\r?\n/).filter(Boolean).forEach((l) => onLog(l))
      proc.stdout.on('data', pipe)
      proc.stderr.on('data', pipe)
      proc.on('error', (e) => {
        onLog(`Could not start Python: ${e.message}`)
        resolve(false)
      })
      proc.on('close', (code) => resolve(code === 0))
    })

  if (report.items.find((i) => i.id === 'pip')?.state !== 'ok') {
    if (!(await step(['-m', 'ensurepip', '--upgrade', ...(report.inVenv ? [] : ['--user'])]))) return false
  }
  return step(['-m', 'pip', 'install', '--upgrade', ...(report.inVenv ? [] : ['--user']), ...list])
}
