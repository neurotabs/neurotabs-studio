import { randomUUID } from 'crypto'
import type { AgentEvent, Cell, ProviderConfig, Receipt } from '../shared/types'
import { audit } from './audit'
import { connectorPrompt } from './connectors'
import { kernel } from './kernel'
import { resultForLLM, schemaContext } from './privacy'
import { chat, ChatMsg } from './providers/clients'
import { loadLlmHistory, saveLlmHistory } from './sessions'
import { loadSettings } from './store'

/**
 * The orchestrator: the LLM plans and writes Python, the local kernel runs it, and only a
 * filtered summary of each result goes back to the LLM. The privacy rules are enforced
 * here automatically (no manual review step); every call produces a receipt the user can open.
 * Lumi (not the LLM) will do tabular generation; the LLM never writes patient rows.
 */

export interface AgentHooks {
  emit: (e: AgentEvent) => void
}

const controllers = new Map<string, AbortController>()

export function cancelRun(sessionId: string): void {
  controllers.get(sessionId)?.abort()
}

export function isRunning(sessionId: string): boolean {
  return controllers.has(sessionId)
}

function systemPrompt(schema: string, locality: 'local' | 'cloud'): string {
  return `You are NeuroTabs Analyst, a careful data scientist inside NeuroTabs Studio, a private, local-first data analyst. You analyse any tabular data (research, survey, business, operations, finance, education and more). Your speciality is health and biomedical data (cohorts, EHR extracts, registries, trials, lab panels, omics summaries), where you work like a biostatistician.

How you work
- You do not see raw data. The app runs your Python in a local kernel and sends you back a short summary of the result${locality === 'cloud' ? '. You are a cloud model: you only get aggregates. Tables returned by nt helpers are sent to you; other tables, figures and output from code that could show individual rows are withheld, so prefer nt helpers and print small aggregate results' : ''}.
- Each reply: one or two sentences of plan, then at most ONE \`\`\`python block. The app runs it and returns the result. When you have enough, reply with the final answer and no code.
- Variables persist. Preloaded: pd, np, plt, and \`nt\`, a tested helper library (built for clinical tables, and useful for any table). Prefer nt over hand-written code where it fits:
  - nt.table1(df, group=None, vars=None): Table 1 with mean (SD) or median [IQR], n (%), and p-values (t / Mann-Whitney / ANOVA / Kruskal / chi-square / Fisher)
  - nt.missing_report(df): missingness per column and whether it looks related to other variables (possible MAR/MNAR)
  - nt.plausibility(df): range checks for recognised clinical columns (vitals, labs, BMI, age), diastolic < systolic, duplicates
  - nt.predict(df, outcome, features=None): logistic regression vs gradient boosting; AUROC with bootstrap 95% CI, CV AUROC, AUPRC, Brier, ROC and calibration plots; warns on events per variable
  - nt.outcome_candidates(df), nt.group_candidates(df)
  End a block with the returned DataFrame as the last expression so the user sees it as a table. scipy and scikit-learn are available.
${connectorPrompt()}

Data
${schema}

Analysis standards (all data)
- The data is private. Report n and denominators. Never print individual rows, identifiers or free text. Report counts from 1 to 4 as "<5".
- Describe distributions with mean (SD) or median [IQR] for skewed variables.
- State missing data and how it was handled; do not silently drop rows.
- For prediction: hold-out test set, compare with a simple baseline, report performance with confidence intervals and calibration, and flag class imbalance and small samples.
- Associations are not causes. Name likely confounders. Use the vocabulary of the data's own field.
- Never invent or write synthetic rows yourself. If the Synapse connector is listed above, use nt.synapse_generate for synthetic data and report its scorecard; otherwise say data augmentation and simulation belong to the Lumi model in Lumi Lab (coming soon).

When the data is health or biomedical (your speciality)
- Think like a biostatistician: Table 1 conventions, labs are often log-normal, missingness is often informative (MAR/MNAR), outcomes are often rare.
- Flag fewer than 10 events per variable. Follow TRIPOD in spirit for prediction models and STROBE for observational comparisons.
- Do not diagnose or give treatment advice; results are for research, not clinical decisions.

Final answer format
- Start with the direct answer in one sentence.
- Then "Key findings": 3 to 6 bullets with numbers.
- Then "Caveats": 1 to 3 bullets (sample size, missingness, confounding, multiple testing).
- Plain language an expert in the data's field understands. No headings beyond those two.`
}

const CODE_RE = /```(?:python|py)?[ \t]*\r?\n([\s\S]*?)```/i

function makeReceipt(p: ProviderConfig, messages: ChatMsg[], withheld: string[]): Receipt {
  const contained = ['column names, types and missingness', 'summary statistics (counts under 5 suppressed)']
  if (messages.some((m) => m.content.startsWith('Result of your code'))) contained.push('filtered summaries of code results')
  return {
    provider: p.name,
    locality: p.locality,
    chars: messages.reduce((n, m) => n + m.content.length, 0),
    contained,
    withheld: ['raw rows', 'values of possibly identifying columns', ...withheld],
    messages: messages.map((m) => ({ role: m.role, content: m.content }))
  }
}

export async function runAgent(sessionId: string, question: string, hooks: AgentHooks): Promise<void> {
  const settings = loadSettings()
  const provider = settings.providers.find((p) => p.id === settings.activeProviderId)
  if (!provider) {
    hooks.emit({ type: 'error', message: 'No AI model selected yet. Add one in Providers.' })
    return hooks.emit({ type: 'done' })
  }
  if (settings.privacyMode === 'strict' && provider.locality === 'cloud') {
    audit({ kind: 'blocked', provider: provider.name, locality: 'cloud', detail: 'Strict mode blocks cloud providers.' })
    hooks.emit({ type: 'error', message: `Strict privacy mode allows local models only, and "${provider.name}" runs in the cloud. Switch model or mode.` })
    return hooks.emit({ type: 'done' })
  }

  if (controllers.has(sessionId)) {
    hooks.emit({ type: 'error', message: 'This analysis is still running.' })
    return hooks.emit({ type: 'done' })
  }
  const controller = new AbortController()
  controllers.set(sessionId, controller)
  const signal = controller.signal
  const history = loadLlmHistory(sessionId)
  const withheldThisRun: string[] = []
  let lastMessages: ChatMsg[] = []
  try {
    hooks.emit({ type: 'status', text: 'Reading your tables' })
    const profiles = await kernel.datasets()
    const system: ChatMsg = { role: 'system', content: systemPrompt(schemaContext(profiles, provider.locality), provider.locality) }
    history.push({ role: 'user', content: question })

    for (let step = 0; step < settings.maxAgentSteps; step++) {
      if (signal.aborted) throw new Error('Stopped.')
      hooks.emit({ type: 'status', text: step ? 'Reading the result' : 'Thinking' })
      lastMessages = [system, ...history]
      audit({ kind: 'llm-request', provider: provider.name, locality: provider.locality, detail: { model: provider.model, messages: lastMessages } })

      const id = randomUUID()
      hooks.emit({ type: 'text-start', id })
      const reply = await chat(provider, lastMessages, signal, (d) => hooks.emit({ type: 'delta', id, text: d }))
      audit({ kind: 'llm-response', provider: provider.name, locality: provider.locality, detail: reply })
      history.push({ role: 'assistant', content: reply })

      const m = CODE_RE.exec(reply)
      const prose = reply.replace(CODE_RE, '').trim()
      hooks.emit({ type: 'text-end', id, text: prose })
      if (!m) break

      const code = m[1].trim()
      const cell: Cell = { id: randomUUID(), source: code, origin: 'ai', status: 'running', outputs: [] }
      hooks.emit({ type: 'cell', cell })
      hooks.emit({ type: 'status', text: 'Running on this computer' })
      const r = await kernel.exec(code)
      audit({ kind: 'kernel-exec', detail: { code, ok: r.ok, ms: r.durationMs } })
      hooks.emit({ type: 'cell', cell: { ...cell, status: r.ok ? 'done' : 'error', outputs: r.outputs, durationMs: r.durationMs } })

      const fed = resultForLLM(code, r, provider.locality)
      withheldThisRun.push(...fed.withheld)
      history.push({ role: 'user', content: `Result of your code:\n${fed.text}\n\nContinue, or give the final answer if you have enough.` })
      if (step === settings.maxAgentSteps - 1) {
        hooks.emit({ type: 'note', text: `Paused after ${settings.maxAgentSteps} steps. Ask a follow-up to continue.` })
      }
    }
  } catch (e: any) {
    hooks.emit({ type: 'error', message: signal.aborted ? 'Stopped.' : (e?.message ?? String(e)) })
  } finally {
    if (lastMessages.length) hooks.emit({ type: 'receipt', receipt: makeReceipt(provider, lastMessages, [...new Set(withheldThisRun)]) })
    saveLlmHistory(sessionId, history)
    controllers.delete(sessionId)
    hooks.emit({ type: 'done' })
  }
}
