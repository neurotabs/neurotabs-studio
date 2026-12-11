import type { ConnectorId } from '@shared/types'
import medgemma from '../assets/connectors/medgemma.png'
import scgpt from '../assets/connectors/scgpt.png'
import synapse from '../assets/connectors/synapse.png'
import tabpfn from '../assets/connectors/tabpfn.png'

/**
 * Official icons, downloaded from each project's own site:
 * TabPFN: Prior Labs favicon (priorlabs.ai). MedGemma: the Google icon used on Google's
 * Health AI Developer Foundations pages (MedGemma has no separate logo). scGPT: the Bo Wang
 * lab's GitHub avatar (scGPT has no separate logo). Synapse: assets/synapse-icon.png from its repository. Used only to identify each integration.
 */
export const CONNECTOR_ICON: Record<ConnectorId, string> = { tabpfn, medgemma, scgpt, synapse }
