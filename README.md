# Neuro-triage Agentic

**EN** — An *open agentic website* (Cognizant / Mozilla AI open agentic web spec) for brain imaging triage. Three AI agents drive the page for a clinician: the **triage coordinator** loads an example or the visitor's image and runs the analysis, the **findings explainer** explains what the model saw, and the **care navigator** gives guideline-based next steps with their sources and checks the stroke time windows. The case is closed with a downloaded report after the visitor confirms.

**FR** — Un *site agentique ouvert* pour le tri d'imagerie cérébrale. Trois agents IA pilotent la page : le **coordinateur de triage** charge l'image et lance l'analyse, l'**explicateur des résultats** explique ce que le modèle a vu, le **navigateur de soins** donne la conduite à tenir avec ses sources et vérifie les fenêtres de temps de l'AVC. Le cas est clôturé avec un compte rendu téléchargé, après confirmation.

## What makes it different / Ce qui le distingue

- **The image never leaves the device.** MRI (glioma, meningioma, pituitary, no tumour) and non-contrast CT (haemorrhage, ischemic stroke, no visible lesion) models run in the browser with ONNX Runtime Web, hosted with the site so it also works on slow connections. The agents only read the result.
- **Safety rules stay in the page, not in the prompt.** Exam-type check before any diagnosis, a "review by a radiologist" result when "no lesion" is not certain enough, colour-image and low-confidence warnings, single-slice warnings. The agents call the same functions as the page's buttons.
- **Talking agents.** Each agent answers in its own voice (Edge "Natural" voices first), and the visitor can speak to them with the microphone.
- **Fully bilingual FR / EN**: page, next-steps sheets, case sheet, report and agents.
- **BYOK**: the visitor uses their own LLM key (Otari, OpenRouter, Google AI Studio, Groq, OpenAI, Anthropic…).

## Site actions

| Action | Effect | What it does |
| --- | --- | --- |
| `get_triage_state` | read | Image, result, warnings, outline measurements, case sheet, version |
| `get_protocol` | read | Next-steps sheet for a result, with sources and validation status |
| `load_sample` | write | Loads a public example image |
| `run_triage` | write | Exam-type check, classification, outline, next steps |
| `fill_case_sheet` | write | Case number, times, decision, notes; computes the timing check |
| `finalize_report` | irreversible | Locks the case and downloads the report, after a confirmation dialog |

Network source: `neuro_triage.hocon` → `neuro_triage.network.json` (built with the agentify-website skill). Runtime: `runtime/` from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web), unchanged.

## Run locally

```bash
node <agentic-web>/skills/agentify-website/scripts/serve_site.mjs . --port 8080
```

## Medical notice / Avertissement

Research prototype working toward clinical validation; not yet a certified medical device. It does not replace a radiologist or neurologist. The next-steps sheets are drafts not yet validated by a medical team.

Built by Georges MENYE BIBI (Yaoundé, Cameroon). Datasets: Jun Cheng brain tumour dataset (CC BY 4.0), TEKNOFEST 2021 stroke CT dataset (Turkish Ministry of Health), public Kaggle brain MRI collections.
