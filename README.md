# RepoVision

> Don't just read code. Understand how it works.

Interactive GitHub repository intelligence: turn a repository into a single
GitDiagram-style flowchart, then click any block to read a plain-language
overview, open the real source, jump to that file on GitHub, and trace what a
change could affect.

## Stack

- **Client:** React + Vite + TypeScript, Tailwind CSS, `@xyflow/react`, Monaco Editor
- **Server:** Node.js + Express + TypeScript, GitHub REST API, TypeScript Compiler API, Gemini `generateContent`
- **Shared:** `shared/graph.types.ts` is the single source of truth for the graph schema
- **Storage:** in-memory for the MVP

## Run locally

```bash
npm install
npm run dev
```

Client: http://localhost:5173 · API: http://localhost:4000/api/health

For public repositories no token is required. For private repositories, select
MYK in the UI and supply a fine-grained GitHub Personal Access Token. It is sent
in an `Authorization` header over the same origin, held only in memory, and never
stored or logged.

Set `GEMINI_API_KEY` on the server to have Gemini write the overview and draw the
flowchart. The key never reaches the browser. Without it, the same flowchart is
built deterministically from real paths and import edges. Gemini output is
validated: any path or arrow not backed by the parsed graph is discarded, so the
diagram cannot invent structure.

Public analyses get a shareable `?analysis=<id>` link and a Mermaid export button
in the workspace. Recent public repositories are kept in the browser's local
storage. Analysis IDs are bearer capabilities: private analysis IDs are never put
in URLs or browser storage. Share links and recents work until the server
restarts or the in-memory analysis is evicted.

## API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/api/repositories/analyze` | Analyze a public repository |
| POST | `/api/repositories/private/analyze` | Analyze a private repository via MYK |
| GET | `/api/analysis/:id` | Full analysis record (summary, graph, diagram + Mermaid) |
| GET | `/api/analysis/:id/graph` | Architecture graph |
| GET | `/api/analysis/:id/files` | Analyzed file list |
| GET | `/api/analysis/:id/source?path=...&symbol=...` | Real source code |
| GET | `/api/analysis/:id/symbols` | Extracted symbols |
| GET | `/api/analysis/:id/impact/:nodeId` | Reverse-dependency impact analysis |
| GET | `/api/analysis/:id/diagram` | The generated flowchart + overview (also returned by analyze) |
| GET | `/api/analysis/:id/overview` | Component-level architecture map + plain-language summary |
| GET | `/api/analysis/:id/flows` | Evidence-based API route → service → model chains |
| DELETE | `/api/analysis/:id` | Delete analysis data |

## Verification

```bash
npm run typecheck   # both workspaces
npm test            # offline analyzer self-check
node scripts/smoke.mjs https://github.com/expressjs/body-parser   # live API check
```

## Status

- **Milestone 1 (done):** public repository → GitHub file tree → JS/TS AST
  analysis → interactive graph → click a file/symbol to see its real source code.
- **Exploration (done):** module/file/symbol hierarchy, evidence badges, reverse
  BFS change-impact analysis, search, CommonJS/dynamic imports, and line-based
  Python import/class/function extraction (no full Python AST).
- **Evidence features (done):** API route nodes from real route declarations,
  a Database block only when a DB library import or ORM model is found, and an
  API Flow panel whose chains come from import edges (order is inferred, never
  claimed as runtime behavior).
- **MYK (done):** token sent only in an `Authorization` header, held in memory,
  never stored or logged. Private access with a real team token still needs a
  live check.

## Deployment

- **Client (Vercel):** import the repo root; `vercel.json` builds `client/dist`.
  Set `VITE_API_URL` to the Render service URL (no trailing slash).
- **API (Render):** `render.yaml` defines the web service. Set `CLIENT_ORIGIN`
  to the Vercel URL, comma-separated with `http://localhost:5173` if needed, and
  `GEMINI_API_KEY` to a server-side Gemini key. `REQUIRE_HTTPS=1` is optional
  (unset by default); Render already serves HTTPS.

Public file contents come from `raw.githubusercontent.com`; only repository
metadata and the file tree use the REST API, so the 60/hour unauthenticated
limit is rarely reached. Private repositories always use the authenticated API.
