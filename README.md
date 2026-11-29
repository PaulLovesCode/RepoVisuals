<div align="center">

<img src="./docs/images/hero-banner.svg" alt="RepoVision — Don't just read code. Understand how it works." width="100%" />

<br />

# RepoVision

**Don't just read code. Understand how it works.**

Interactive GitHub repository intelligence that turns any codebase into a grounded, clickable architecture flowchart — complete with a plain-language guide, PR blast-radius &amp; contributor pie chart, evidence-backed Q&amp;A, Architecture X-Ray, and an in-browser 15-second product commercial.

<p>
  <img src="https://img.shields.io/badge/React-18.3-61DAFB?style=flat-square&logo=react&logoColor=111111" alt="React 18" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.7" />
  <img src="https://img.shields.io/badge/Vite-6.0-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 6" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-3.4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A520-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js >= 20" />
  <img src="https://img.shields.io/badge/Express-4.21-111111?style=flat-square&logo=express&logoColor=white" alt="Express 4" />
  <img src="https://img.shields.io/badge/Mermaid-12.4-FF3670?style=flat-square&logo=mermaid&logoColor=white" alt="Mermaid 12" />
  <img src="https://img.shields.io/badge/Gemini_API-Grounded-4285F4?style=flat-square&logo=googlegemini&logoColor=white" alt="Gemini API" />
</p>

</div>

---

## Why RepoVision?

Opening an unfamiliar GitHub repository usually means clicking blindly through `src/` folders trying to piece together how data actually flows. Static diagram generators give you a picture, but you cannot click into real code, verify whether the AI hallucinated a file, or trace what a pull request will break.

RepoVision enforces one core rule:

> **Static analysis gives you the truth; AI gives you the words — and the words can never overwrite the truth.**

---

## Key Features

<img src="./docs/images/features-preview.svg" alt="RepoVision Workspace Capabilities" width="100%" />

- **GitDiagram-Style Flowchart &amp; Flow Focus HUD** — Top-down Mermaid subgraphs with actor nodes, `[filename]` tags under every block, action-verb edges, hover explainers, and a **Focus flow** toggle that dims unrelated nodes to isolate upstream callers and downstream dependencies.
- **Plain-Language Guide** — Step-by-step developer walkthrough (`4–8` stages) synchronized with the canvas so clicking a step highlights the exact architectural blocks involved.
- **PR / Commit Diff Blast-Radius &amp; Contributor Pie Chart** — Paste any GitHub PR URL, commit URL, or SHA to highlight **modified** blocks in amber and **potentially impacted** downstream blocks in red, alongside an interactive SVG donut **Contribution Breakdown** pie chart (click any contributor slice to highlight the blocks they worked on).
- **Evidence-Grounded "Ask the Codebase" Q&amp;A** — Ask questions in plain English (e.g. *"Where is auth handled?"* or *"How does a request reach the database?"*). Answers cite only verified file paths and nodes, with clickable pills that highlight the diagram and open Monaco.
- **Architecture X-Ray** — Modal diagnostics showing language mix, circular dependency cycles, code hotspots (by import/symbol density), and clickable API routes &amp; database models.
- **4-Level Impact Analysis** — Reverse BFS graph traversal up to depth 4 showing direct and indirect dependents (explicitly marked `potentialOnly: true`).
- **One-Click Exports** — Download **SVG**, **PNG**, raw **Mermaid** source, or a complete **`ARCHITECTURE.md`** onboarding pack.
- **15-Second Brag Commercial (with Audio)** — Generates a 5-scene product explainer video (`Audience → Problem → How It Works → Value & Proof → CTA`) 100% locally in the browser using HTML5 Canvas, `MediaRecorder`, a Web Audio API ambient soundtrack + chimes, and optional `SpeechSynthesis` voiceover.

---

## Architecture &amp; Trust Pipeline

<img src="./docs/images/architecture-pipeline.svg" alt="RepoVision End-to-End Architecture Pipeline" width="100%" />

```mermaid
flowchart TD
  Dev(("Developer")) -->|"pastes repo or PR URL"| UI["React Workspace<br/>[Workspace.tsx]"]
  UI -->|"POST /analyze"| API["Express API<br/>[repository.routes.ts]"]
  API -->|"fetches tree & files"| GH{{"GitHub REST &amp; Raw API"}}
  API -->|"parses AST & imports"| AST["TS Compiler &amp; Graph Builder<br/>[graphBuilder.ts]"]
  AST -->|"builds EvidencePack"| AI["Diagram &amp; Ask Services<br/>[diagram.service.ts]"]
  AI <-->|"strict JSON prompt"| Gemini{{"Gemini API"}}
  AI -->|"validates paths & edges"| Mermaid["Mermaid Compiler<br/>[DiagramCanvas.tsx]"]
```

1. **Ingest:** Fetches the repository tree and supported source files (`.ts`, `.tsx`, `.js`, `.jsx`, `.py`) from GitHub's raw host with concurrency caps, byte budgets, and retry backoff.
2. **Parse:** Uses the **TypeScript Compiler API** to extract real functions, classes, methods, imports, exports, route declarations, and database models into a typed `AnalysisGraph` (`shared/graph.types.ts`).
3. **Validate:** Sends only a compact `EvidencePack` (real paths, folder counts, import pairs, routes, models, README) to Gemini. Every node path and edge returned by Gemini is checked against the parsed graph — ungrounded claims are discarded. If Gemini is unavailable or no key is set, a deterministic static builder generates the full flowchart and walkthrough offline.

---

## Tech Stack

| Layer | Technology | Role in RepoVision |
| --- | --- | --- |
| **Frontend UI** | React 18, TypeScript, Vite, Tailwind CSS | Fast SPA workspace with Notion/Linear-inspired minimal UI |
| **Diagramming** | Mermaid 12 (`flowchart TD`), custom SVG | Top-down subgraphs, zoom/pan canvas, Flow Focus HUD, and interactive Contributor Pie Chart |
| **Code &amp; Video** | Monaco Editor, HTML5 Canvas, `MediaRecorder`, Web Audio API, `SpeechSynthesis` | In-drawer syntax-highlighted source viewer + 100% client-side 15s commercial generator with synthesized music &amp; voiceover |
| **Backend API** | Node.js ≥ 20, Express 4, `tsx`, TypeScript | REST endpoints, rate limiting, PR/commit diff analysis, and in-memory analysis store |
| **Static Analysis** | TypeScript Compiler API (`typescript`) | AST parsing for JS/TS/TSX/JSX + line-based extraction for Python + 4-level reverse BFS impact engine |
| **AI Grounding** | Google Gemini `generateContent` REST API | Plain-language architecture summaries, walkthroughs, and evidence-cited Q&amp;A (with offline static fallback) |
| **Shared Contract** | `shared/graph.types.ts` | Single source of truth for `AnalysisGraph`, `RepoDiagram`, `DiffBlastRadiusResult`, and `AskCodebaseResponse` |

---

## Run Locally

```bash
npm install
npm run dev
```

- **Client:** `http://localhost:5173`
- **API Health:** `http://localhost:4000/api/health`

### Optional Environment Variables (`.env` in repo root or `server/`)

- `GEMINI_API_KEY` — Enables Gemini-authored overviews, flowcharts, and AI-powered **Ask the Codebase** answers. The key stays strictly on the server and never reaches the browser. Without it, RepoVision runs in deterministic static mode.
- `GEMINI_MODEL` — Defaults to `gemini-3.8-flash` (or your configured Gemini model).
- `CLIENT_ORIGIN` — Comma-separated allowed CORS origins (defaults to `http://localhost:5173`).

### Public vs. Private Repositories (MYK)

- **Public repositories** require no token, fetch file contents from `raw.githubusercontent.com`, and receive a shareable `?analysis=<id>` URL.
- **Private repositories** use **MYK (Manage Your Key)**: paste a fine-grained GitHub Personal Access Token in the UI. It is sent in an `Authorization` header, kept strictly in memory per request, never stored or logged, and private analysis IDs are never put in URLs or `localStorage`.

---

## API Reference

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service health check |
| `POST` | `/api/repositories/analyze` | Analyze a public GitHub repository |
| `POST` | `/api/repositories/private/analyze` | Analyze a private repository via MYK |
| `GET` | `/api/analysis/:id` | Full analysis record (summary, graph, diagram + Mermaid) |
| `GET` | `/api/analysis/:id/graph` | Raw `AnalysisGraph` nodes and edges |
| `GET` | `/api/analysis/:id/files` | Analyzed file list with language, size, and category |
| `GET` | `/api/analysis/:id/source?path=...&symbol=...` | Source file content + optional symbol line selection |
| `GET` | `/api/analysis/:id/symbols` | Extracted functions, classes, routes, and models |
| `GET` | `/api/analysis/:id/impact/:nodeId` | 4-level reverse-BFS potential impact analysis |
| `GET` | `/api/analysis/:id/diagram` | Generated flowchart, walkthrough, and Mermaid source |
| `GET` | `/api/analysis/:id/overview` | Component-level architecture map |
| `GET` | `/api/analysis/:id/flows` | Inferred API route → service → model chains |
| `POST` | `/api/analysis/:id/diff-impact` | PR / commit blast-radius + contributor file breakdown |
| `POST` | `/api/analysis/:id/ask` | Evidence-grounded Q&amp;A over the analyzed codebase |
| `DELETE` | `/api/analysis/:id` | Delete an analysis from memory |

---

## Verification

```bash
npm run typecheck   # TypeScript check across server + client
npm test            # Offline analyzer, export, X-Ray, diff, Q&A & brag story self-check
npm run build       # Production server check + Vite client bundle
node scripts/smoke.mjs https://github.com/expressjs/body-parser   # Live API smoke check
```

---

## Deployment

- **Client (Vercel):** Import the repo root; `vercel.json` builds `client/dist`. Set `VITE_API_URL` to your Render API URL (no trailing slash).
- **API (Render):** `render.yaml` defines the Node web service. Set `CLIENT_ORIGIN` to your Vercel URL and `GEMINI_API_KEY` on the server. `REQUIRE_HTTPS=1` is optional (Render terminates TLS at the edge).
