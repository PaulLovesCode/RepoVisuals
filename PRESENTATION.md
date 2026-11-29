# RepoVision — Hackathon Presentation Speech

**Runtime:** ~4 minutes of speaking + a 90-second live demo.
**Room setup:** App running at `http://localhost:5173`, and one example repo ready (`expressjs/body-parser`). Have the **Brag** button ready for the finale.

> Stage directions are in *[brackets]*. Everything else is meant to be said aloud.

---

## 1. The hook (0:00 – 0:30)

*[Stand up. Don't touch the screen yet. Ask the room.]*

"Quick show of hands — who has opened a repo on GitHub, clicked into `src/`, scrolled for about thirty seconds, and then quietly closed the tab because you had no idea where to start?"

*[Pause. Smile. Let a few hands go up.]*

"Right. The code was all there. The *understanding* wasn't.

That's the problem we built RepoVision for. Our tagline is: **Don't just read code. Understand how it works.**

Paste a GitHub URL, and in a few seconds you get one interactive architecture flowchart of the whole repository. Click any block and you're looking at the real source code, with a link to the exact line on GitHub. And when you're wondering *'if I change this, what else breaks?'* — you press one button and see every file that depends on it."

*[Turn to the screen.]*

"Let me show you. Actually — let me show you first, and then I'll tell you why it's trustworthy."

---

## 2. Live demo — the core loop (0:30 – 2:00)

*[Paste `https://github.com/expressjs/body-parser` and hit Analyze. Talk while it runs.]*

"Notice the button doesn't show you a fake percentage bar. It tells you exactly what phase it's in: fetching source files, parsing the AST, drawing the flowchart. Those aren't decorative — they're the three real stages of the pipeline."

*[Overview and diagram appear.]*

"There it is. One diagram, grouped into modules, with an overview written in plain English. Every one of these boxes maps to real files in the repo. Every arrow is backed by a real import or call edge that our analyzer found.

*[Click a block. The source viewer opens.]*

Now watch the click-through. I click a block — I get a plain-language description, the real source with the symbol highlighted, a list of every file in that block, and a chip for every function or class in the file. Click a symbol and it jumps straight to that line.

*[Click 'Open in GitHub'.] *

One click and I'm on GitHub at the exact line — not the file, the *line*.

*[Click 'Impact'.]*

And this is my favourite part. I press **Impact**, and we run a reverse graph traversal: who imports this, who imports *them*, out to four levels. It tells me direct vs indirect dependents, which parts of the architecture are affected, and the exact dependency paths. We label it explicitly as *potential* impact — we show you what could be affected, never claim what definitely will break."

---

## 3. Under the hood (2:00 – 2:45)

*[Break eye contact from screen, face judges.]*

"So how does it actually work? Three layers.

**First, we ingest.** We ask GitHub for the file tree and fetch the supported source files — TypeScript, JavaScript, TSX, JSX, and Python. Public files come from the raw host so we barely touch the 60-per-hour API limit. We cap file size, total bytes, and concurrency, and retry throttled requests with backoff. No crashes — just honest warnings in the UI.

**Second, we analyze — locally, with the TypeScript Compiler API.** We parse real ASTs to extract functions, classes, methods, imports, exports, call sites, even route declarations like `router.get('/users', …)` and ORM model classes. We resolve relative imports, and we build a typed graph of nodes and edges with confidence levels — *detected* versus *inferred* — plus evidence snippets pointing at the exact source location. Python gets a line-based parser for imports, classes, and functions.

**Third, we explain.** Gemini takes a tight, evidence-only pack — real paths, real relationships, real routes, real models — and writes a short overview and names the flowchart boxes. That's it. It names and groups; it does not get to invent structure."

---

## 4. The trust story — our key differentiator (2:45 – 3:30)

*[Lean in. This is the part to emphasize.]*

"This is the thing I want you to remember. **AI output is validated before it reaches you.**

Every path in the diagram is checked against the parsed graph. Every arrow is checked against a real edge. Anything unsupported is thrown away. If Gemini is unavailable, times out, or returns nonsense, we fall back to a deterministic diagram built straight from categories and import edges — so the tool still works with **no API key at all**. Two retries on transient 503s, a 45-second timeout, and a structured schema mean the demo doesn't die on stage.

We are also honest about what we don't know. Confidence badges distinguish detected from inferred. Route-to-model flows say their order is inferred from static imports, never observed at runtime. Impact results carry `potentialOnly: true`. The progress copy never claims a percentage we can't measure. In a world of confident AI hallucinations, we designed for *earned* trust."

---

## 5. The finale — Brag video (3:30 – 3:55)

*[Move to the Brag button. Build anticipation.]*

"And one last thing — because a hackathon demo should end with a little theatre.

*[Click **Brag**. The modal shows a live progress bar while it renders.]*

Every analysis can generate a **14-second architecture reel** — intro card, animated diagram with flowing edges, animated stat counters, and a closing card with the repo name.

Here's the kicker: **the video is rendered entirely in your browser.** Canvas plus MediaRecorder. No server-side rendering, no upload, no external video service. The diagram you explored is the diagram in the video. Wait about fourteen seconds — and you can play it, download it, and share it.

*[Let the video autoplay. Pause for the reaction.]*

That's a shareable architecture explainer, generated from a GitHub URL, in under a minute."

---

## 6. Close (3:55 – 4:10)

*[Face judges. Confident, not shouting.]*

"RepoVision is deployed — React and Vite on Vercel, the API on Render — with a shared type schema between client and server, typechecking across both workspaces, an offline analyzer self-check, and a live smoke script.

It supports private repos too: a fine-grained token sent only in an Authorization header, held in memory, never stored, never logged. Public analyses get shareable links and Mermaid export with clickable GitHub links; private IDs never appear in a URL.

We built this in [TEAM NAME / TIMEBOX]. The core insight is simple: **static analysis gives you the truth, AI gives you the words — and you should never let the words overwrite the truth.**

Don't just read code. Understand how it works. We're RepoVision, and we'd love to take your questions."

---

# Live Demo Talk Track (beat-by-beat)

Use this as a lookup card while driving the UI. Keep talking during every wait.

| Beat | Action | What to say |
|---|---|---|
| 1 | Paste `expressjs/body-parser`, press Analyze | "Watch the phases: fetching, parsing, drawing — real stages, no fake progress." |
| 2 | Overview + diagram load | "One flowchart, grouped by module, plain-English overview, every box backed by real files." |
| 3 | Click a block | "Description, real source, file list, symbol chips — all from one click." |
| 4 | Click a symbol chip | "Straight to the exact line." |
| 5 | Click "Open in GitHub" | "Same line, on GitHub. Zero hunting." |
| 6 | Click "Impact" | "Reverse BFS to depth four: direct and indirect dependents, affected categories, dependency paths — explicitly potential, not guaranteed." |
| 7 | Click "Mermaid" | "Copy the whole diagram as portable Mermaid source, with clickable links to GitHub." |
| 8 | Click "Share" | "Public analysis, one shareable `?analysis=` link." |
| 9 | Click "Brag" | "Now a 14-second reel, rendered right here in the browser. No server, no upload." |
| 10 | Video finishes, autoplays | "That's the diagram you just explored — now it's a video you can download." |

**Fallback if the network is flaky:** use the offline analyzer check (`npm test`) and a preloaded analysis ID from recents to keep the demo moving.

---

# Anticipated Judge Questions

**Q: Isn't this just GitDiagram?**
A: GitDiagram shows you an AI-generated diagram. We add a real AST analysis engine underneath it, validate every path and arrow against that engine, let you navigate into the actual source and symbols, run reverse-dependency impact analysis, export Mermaid, support private repos without retaining tokens, and generate a shareable video — all with a deterministic fallback that works with no API key.

**Q: What happens when the AI is wrong or unavailable?**
A: Validation discards any node path or edge not backed by parsed evidence; if nothing survives, or Gemini fails, we build the diagram deterministically from categories and import edges and surface a warning. The tool degrades, it doesn't break.

**Q: Why an in-memory store?**
A: It was the right call for an MVP — analysis IDs act as bearer capabilities, and it keeps the demo simple and fast. Share links and recents last until restart. Production would swap in Redis or Postgres behind the same store interface.

**Q: How do you handle huge repos and rate limits?**
A: GitHub truncates big trees alphabetically, so we detect the boundary and re-enumerate only the uncovered directories with a bounded request budget — tens of calls, not thousands. Public files use the raw host; fetches are batched, concurrent, retried with backoff, and capped by size and byte budgets. Non-fatal issues become visible warnings.

**Q: Is the impact analysis guaranteed?**
A: No — and we say so. It's static reverse-dependency traversal, so results are *potential* impact. We never claim runtime behavior. That honesty is a feature.

**Q: Which languages are supported?**
A: Full AST analysis for JS/TS/TSX/JSX via the TypeScript Compiler API, plus line-based extraction for Python imports, classes, and functions. The graph schema itself is language-agnostic.

---

# One-liner for the Q&A or a slide

> **RepoVision turns a GitHub URL into an evidence-grounded architecture flowchart, source-level navigation, change-impact analysis, and a shareable video — with AI that can't hallucinate your codebase.**
