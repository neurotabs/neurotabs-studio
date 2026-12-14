import claudeCode from '../assets/providers/claude-code.png'
import deepseek from '../assets/providers/deepseek.png'
import gemini from '../assets/providers/gemini.png'
import groq from '../assets/providers/groq.png'
import lmstudio from '../assets/providers/lmstudio.png'
import ollama from '../assets/providers/ollama.png'
import openai from '../assets/providers/openai.png'
import openrouter from '../assets/providers/openrouter.png'
import { IPlug } from './Icons'

/**
 * Each service's own icon, taken from its website, only to identify the provider.
 * Providers without one (llama.cpp, custom endpoints) get a plain plug.
 */
const ICONS: Record<string, string> = {
  'claude-code': claudeCode,
  ollama,
  lmstudio,
  gemini,
  deepseek,
  openai,
  groq,
  openrouter
}

export function ProviderIcon({ id, size = 22 }: { id?: string; size?: number }): JSX.Element {
  const src = id ? ICONS[id] : undefined
  if (src) return <img className="prov-icon" src={src} alt="" style={{ width: size, height: size }} />
  return (
    <span className="prov-icon plain" style={{ width: size, height: size }}>
      <IPlug size={Math.round(size * 0.65)} />
    </span>
  )
}
