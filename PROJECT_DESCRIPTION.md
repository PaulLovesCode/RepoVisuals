# RepoVision — Project Description

> **Don't just read code. Understand how it works.**

RepoVision turns any GitHub repository into an interactive architecture flowchart you can actually explore. Paste a URL and get a single, GitDiagram-style view of how the system fits together — then click any block to read a plain-language explanation, open the real source code, jump to that file on GitHub at the exact line, and trace what a change could affect.

---

## The problem

Code is easy to publish and hard to understand. When you open an unfamiliar repository — a new team's codebase, an open-source dependency, a hackathon teammate's work — you're handed thousands of files with no map. You read one file at a time, guess at the relationships, and hope you didn't miss the piece that connects everything.

The tools that promise to help tend to fall short:

- **Reading source** tells you *what* a file does, not *how the system fits together*.
- **Documentation** is often missing, stale, or written for someone who already knows the codebase.
- **AI diagram tools** will happily invent plausible-looking architecture that doesn't exist, so you can't trust the picture.
- **Impact is invisible.** You change a shared utility and have no idea which parts of the system depend on it.

The result is hours of orientation time, avoidable bugs, and a lot of guessing.

---

## What RepoVision solves

RepoVision gives you a trustworthy, navigable map of a codebase in seconds — and connects that map back to the real code and the consequences of changing it.

1. **See the whole system at once.** A generated flowchart groups real files into modules and shows the relationships between them, with a plain-language overview written for a newcomer.
2. **Go from the map to the code in one click.** Every block links to real source, extracted symbols (functions, classes, methods), and the exact GitHub line — no more hunting through the file tree.
3. **Know what a change touches.** Impact analysis walks the dependency graph backwards to show direct and indirect dependents, the affected parts of the architecture, and the paths between them.
4. **Trust what you see.** The architecture is derived from real static analysis. AI helps name and group things, but every path and arrow is validated against the parsed graph — unsupported claims are discarded, and there's a deterministic fallback when AI is unavailable.
5. **Share and reuse the result.** Export the diagram as Mermaid source, copy a shareable analysis link, or generate a 14-second architecture video — rendered entirely in the browser — to show the system to someone else.

---

## Who it's for

- **New contributors** onboarding onto an unfamiliar codebase.
- **Reviewers and maintainers** who need to understand a change's blast radius before merging.
- **Students and hackathon teams** exploring open-source projects or each other's work.
- **Anyone evaluating a dependency** who wants to know how it's put together before adopting it.

---

## How it works

RepoVision runs a three-stage pipeline:

1. **Ingest.** Fetch the repository's file tree and supported source files (JS/TS/TSX/JSX and Python) from GitHub. Public files come from the raw host to conserve API quota; private files use a fine-grained token. Requests are batched, size-capped, and retried with backoff.
2. **Analyze — locally, with real parsers.** The TypeScript Compiler API extracts functions, classes, methods, imports, exports, call sites, API routes, and ORM models. Relative imports are resolved into a typed graph whose nodes and edges carry evidence snippets and confidence levels (*detected* vs *inferred*).
3. **Explain.** Gemini receives only evidence-backed material — real paths, real relationships, real routes, real models — and writes a short overview and names the diagram's boxes. A validation step then rejects any path or edge not backed by the parsed graph; if the AI fails or isn't configured, a deterministic diagram is built from the graph instead.

The result is stored behind a small in-memory store and served over a REST API to a React workspace, where the diagram, source viewer, symbol chips, and impact panel all operate on the same shared graph schema.

---

## Key differentiators

- **Evidence-grounded AI, not AI-invented architecture.** The AI never gets to fabricate a file or an arrow.
- **Works without an API key.** A deterministic static diagram keeps the core experience functional.
- **Source-level navigation.** Map → file → symbol → exact GitHub line, in a few clicks.
- **Reverse-dependency impact analysis.** Explicitly labeled as *potential* impact, because honest tools don't claim certainty they don't have.
- **Browser-rendered Brag video.** A shareable 14-second architecture reel made with Canvas + MediaRecorder — no server-side rendering or upload.
- **Private repository support with a clean security story.** Tokens travel only in an Authorization header, stay in memory, and are never stored or logged.
- **Built for messy, real-world repos.** Handles truncated GitHub trees, rate limits, oversized files, and partial failures with visible warnings instead of crashes.
- **Portable output.** Mermaid export with clickable GitHub links; shareable `?analysis=` links for public analyses.

---

## Technical stack

**Client:** React, Vite, TypeScript, Tailwind CSS, `@xyflow/react` (graph canvas), Monaco Editor (source viewer).

**Server:** Node.js, Express, TypeScript, GitHub REST API, TypeScript Compiler API, Gemini `generateContent`.

**Shared:** one `graph.types.ts` schema is the single source of truth for client and server.

**Deployment:** Vercel (client) + Render (API). Verification via cross-workspace typechecking, an offline analyzer self-check, and a live API smoke script.

---

## Challenges we ran into

### 1. GitHub silently hides most of a large repository
GitHub caps a recursive tree response at roughly 100k entries / 7 MB, and the entries come back alphabetically. That means everything after the cut-off point simply disappears — a naive implementation would "successfully" analyze a huge repo while missing entire directories. We detect the truncation boundary from the last returned path, re-read only the uncovered directories, and recursively expand any subtree that's itself truncated. A hard budget of 250 tree requests keeps the recovery bounded to tens of calls instead of thousands.

### 2. Rate limits are a real ceiling
The unauthenticated GitHub API allows only 60 requests/hour. We moved public file downloads to `raw.githubusercontent.com` so only metadata and tree calls touch the REST API, batched fetches with bounded concurrency, and added retries with exponential backoff for throttled downloads. Hard caps on file size, total bytes, and file count keep the worst-case repo predictable — and partial failures become visible warnings instead of a broken analysis.

### 3. AI that invents architecture you can't trust
The obvious way to generate a diagram is to let the model name files and connections freely. The problem: it will confidently invent paths and arrows that don't exist. We flipped the relationship — static analysis produces the truth, and Gemini only receives an evidence pack of real paths, real edges, real routes, and real models. A validation pass then rejects every node path and every arrow not backed by the parsed graph. If the output fails validation, or Gemini is unavailable, we fall back to a deterministic diagram built from categories and import edges.

### 4. Gemini fails under load — and fails expensively
During testing, the model service returned intermittent 503s and 429s, and long timeouts made the UI feel hung. We tightened the timeout from 90s to 45s, added a single backoff retry for transient errors, requested strict JSON with a fixed schema and `responseMimeType`, and kept the deterministic fallback as a guaranteed exit path. The demo no longer dies because an upstream service had a bad moment.

### 5. Showing honest progress
The analysis is one long request, so there's no real percentage to report. Fake progress bars are a lie we didn't want to ship. Instead the button copy advances through the *actual* phases — "Fetching source files…", "Parsing AST…", "Drawing the flowchart…" — driven by timers, with a spinner. It communicates state without pretending to measure something we can't.

### 6. Private tokens that never leak
Private repo support means handling a credential safely on the client. The token is scoped by the user to Contents and Metadata read, sent only in an `Authorization` header, kept in React state for the lifetime of the request, and cleared afterward. It never goes into a URL, localStorage, a log, or an error message. Private analysis IDs are treated as bearer capabilities and are never placed in a shareable `?analysis=` link — only public analyses get share links and recents.

### 7. Extraction without a full Python parser
We support Python files but didn't want to pull in a heavyweight Python AST toolchain. We wrote a line-based parser that extracts imports, classes, and functions from real source lines, and are explicit in the README that it is not a full Python AST. Scoping the claim honestly was easier than pretending the coverage was complete.

### 8. Modern and legacy module systems
Real repositories mix ES imports, `require()`, dynamic `import()`, and re-exports. Treating only `import` statements as dependencies loses half the graph. We extended the AST visitor to recognize CommonJS calls, dynamic imports, and re-export declarations, then resolve relative specifiers back to actual files so the dependency graph reflects what the code really does.

### 9. Video rendering is constrained by the browser
We wanted a shareable architecture video without a rendering server. `MediaRecorder` format support varies by browser, and canvas capture is real-time — the 14-second reel genuinely takes 14 seconds to record. We negotiate the best supported format (MP4, then WebM variants), show a live progress bar, support cancellation via `AbortSignal`, clean up object URLs, and render every frame from the same validated diagram the user explored. The result stays entirely client-side: no upload, no external video service.

### 10. Keeping two workspaces in agreement
With a React client and an Express server, a field renamed on one side can silently break the other. We made `shared/graph.types.ts` the single source of truth for the graph schema, imported it as types only (so no runtime code is emitted), and added a typecheck script that runs across both workspaces. A single shared vocabulary for nodes, edges, evidence, and impact is what lets the diagram, source viewer, and impact panel all agree on what they're showing.
