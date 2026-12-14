# Future connectors and features (reading list)

Saved for later; not built. Details and design notes are kept in the Obsidian vault (`lumi/Model Connectors.md`, `lumi/Patient Similarity Digital Twin.md`).

## Biomedical foundation models (survey)

- **Paper:** "Tracing the rise of biomedical foundation models", Yuzhou Chang, Hao Cheng, Mirage Modi … Qin Ma (6 authors). *Nature Biotechnology*, 30 April 2026. [doi:10.1038/s41587-026-03135-y](https://www.nature.com/articles/s41587-026-03135-y)
- **Use:** an overview of biomedical foundation models, as a source for choosing connectors after TabPFN, MedGemma, scGPT, Synapse and MLDS.
- **Next step:** read the full text (no public abstract; journal login needed). For each model it covers, note the modality, whether weights are open, the licence, and whether it can run locally.

## Future connector candidates (from the survey's figure)

| Field | Most cited overall (citations) | Most cited since 2025 (citations) |
|---|---|---|
| Natural language | BioBERT (6,925), MultiMedQC (3,707), PubMedBERT (2,278) | MedGemma-27B (165), MediPhi-Instruct (13) |
| Imaging and signals | UNI (1,141), ConVIRT\* (1,003), MedCLIP\* (794) | BiomedCLIP\* (498), Quilt-1M\* (216), MedGemma\* (165) |
| Omics | scGPT (846), Geneformer (836), scBERT (509) | Nicheformer\* (81), OmiCLIP\* (58), scGPT-spatial (34) |
| Molecular sequences | ESM-1b (2,807), ProtTrans (1,207), DNABERT (1,051) | ESM3 (201), EVO2 (197), Borzoi (190) |

Transcribed from a figure in "Tracing the rise of biomedical foundation models" (*Nature Biotechnology*, 2026): the top three models by citations in each field, overall and since 2025. Names are written as they appear in the figure. The figure crop does not say what the asterisk (\*) means.

Already connectors in NeuroTabs Studio: **scGPT** and **MedGemma**. Next step for each candidate: check what data it takes, whether weights are open and under what licence, and whether it can run on a laptop.

## Patient-similarity digital twin (clustering)

- **Paper:** "Learning patient similarity from tumor genomics for precision oncology", Maha Shady, Brendan Reardon, Sharon Jiang … Eliezer M. Van Allen (10 authors). *Cell*, December 2026. [doi:10.1016/j.cell.2026.11.017](https://www.cell.com/cell/fulltext/S0092-8674(26)01399-1)
- **What it does (from the abstract):** a deep learning framework embeds tumour genomic profiles from real-world breast cancer and pan-cancer cohorts and measures patient similarity. It recovers clinically meaningful patient clusters linked to shared treatment outcomes, and patient-specific neighbourhoods that can inform treatment paths, including for patients without actionable biomarkers and with cancer of unknown primary.
- **Idea for NeuroTabs Studio:** embed the rows of a cohort table, cluster them, and summarise outcomes per cluster; plus a "patients like this one" view of the outcome distribution among a row's nearest neighbours.
- **Guardrails:** call it "patient similarity" or "virtual cohort" in the app, not "digital twin"; aggregates only, with groups under 5 suppressed; cluster differences are associations, not treatment effects; never a prediction for a real patient.
- **Next step:** read the full text for the architecture and whether code or weights are released, and under what licence. The abstract does not use the term "digital twin", and code and data availability could not be checked.
