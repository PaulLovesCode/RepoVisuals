# RepoVision

> Don't just read code. Understand how it works.

Interactive GitHub repository intelligence: turn a repository into an explorable
architecture map, then drill from architecture → module → file → symbol → real
source code, and trace what a change could affect.

## Stack

- **Client:** React + Vite + TypeScript, Tailwind CSS, `@xyflow/react`, Monaco Editor
- **Server:** Node.js + Express + TypeScript, GitHub REST API, TypeScript Compiler API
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

## API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/api/repositories/analyze` | Analyze a public repository |
| POST | `/api/repositories/private/analyze` | Analyze a private repository via MYK |
| GET | `/api/analysis/:id` | Analysis metadata |
| GET | `/api/analysis/:id/graph` | Architecture graph |
| GET | `/api/analysis/:id/files` | Analyzed file list |
| GET | `/api/analysis/:id/source?path=...&symbol=...` | Real source code |
| GET | `/api/analysis/:id/symbols` | Extracted symbols |
| GET | `/api/analysis/:id/impact/:nodeId` | Reverse-dependency impact analysis |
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
  BFS change-impact analysis, search, and CommonJS/dynamic import support.
- **Evidence features (done):** API route nodes from real route declarations and
  a Database block only when a DB library import or ORM model is found.
- **MYK (done):** token sent only in an `Authorization` header, held in memory,
  never stored or logged. Private access with a real team token still needs a
  live check.

Public file contents come from `raw.githubusercontent.com`; only repository
metadata and the file tree use the REST API, so the 60/hour unauthenticated
limit is rarely reached. Private repositories always use the authenticated API.
