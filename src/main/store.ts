import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { catalogFor, isLoopbackUrl } from '../shared/catalog'
import type { ProviderConfig, Settings } from '../shared/types'

const DEFAULTS: Settings = {
  pythonPath: process.platform === 'win32' ? 'python' : 'python3',
  privacyMode: 'standard',
  providers: [],
  maxAgentSteps: 6,
  theme: 'dark'
}

function dataDir(): string {
  const dir = app.getPath('userData')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

const settingsFile = (): string => join(dataDir(), 'settings.json')
const keysFile = (): string => join(dataDir(), 'keys.json')

/**
 * Keep saved providers consistent:
 * - Claude Code always sends prompts to Anthropic, so it is never local.
 * - An address that is not this computer is never local.
 * - Providers saved before model lists existed get a list with their current model.
 */
function normalizeProvider(p: ProviderConfig): ProviderConfig {
  const entry = catalogFor(p)
  const remote = p.type !== 'claude-code' && !isLoopbackUrl(p.baseUrl ?? '')
  return {
    ...p,
    catalogId: p.catalogId ?? entry.id,
    locality: p.type === 'claude-code' || remote ? 'cloud' : p.locality,
    models: p.models ?? (p.model ? [{ id: p.model, enabled: true }] : [])
  }
}

function enforce(s: Settings): Settings {
  return { ...s, providers: s.providers.map(normalizeProvider) }
}

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(readFileSync(settingsFile(), 'utf-8'))
    return enforce({ ...DEFAULTS, ...raw })
  } catch {
    return { ...DEFAULTS }
  }
}

export function saveSettings(s: Settings): Settings {
  s = enforce(s)
  writeFileSync(settingsFile(), JSON.stringify(s, null, 2), 'utf-8')
  return s
}

export function updateSettings(patch: Partial<Settings>): Settings {
  return saveSettings({ ...loadSettings(), ...patch })
}

// ---- API keys: encrypted with the OS credential store (DPAPI / Keychain / libsecret).

function readKeys(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(keysFile(), 'utf-8'))
  } catch {
    return {}
  }
}

export function setKey(providerId: string, key: string | null): void {
  const keys = readKeys()
  if (!key) delete keys[providerId]
  else {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('OS encryption is not available, so the key was not saved.')
    }
    keys[providerId] = safeStorage.encryptString(key).toString('base64')
  }
  writeFileSync(keysFile(), JSON.stringify(keys), 'utf-8')
}

export function getKey(providerId: string): string | undefined {
  const enc = readKeys()[providerId]
  if (!enc) return undefined
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return undefined
  }
}

export function hasKey(providerId: string): boolean {
  return Boolean(readKeys()[providerId])
}

export { dataDir }
