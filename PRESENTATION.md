# RepoVision — Hackathon Presentation Deck & Pitch Script

**Runtime:** ~3.5 to 4 minutes of speaking + live demo.
**Room setup:** App running at `http://localhost:5173`, one example repo ready (`obra/superpowers` or `expressjs/body-parser`), plus a PR or commit SHA from that repo ready for **PR Diff**, and sound enabled for the **Brag** finale.

> Stage directions are in *[brackets]*. Everything else is meant to be said aloud.

---

## Slide 1 — The Hook (0:00 – 0:30)

*[Stand up. Don't touch the screen yet. Ask the room.]*

"Quick show of hands — who has opened a repo on GitHub, clicked into `src/`, scrolled for about thirty seconds, and then quietly closed the tab because you had no idea where to start?"

*[Pause. Smile. Let a few hands go up.]*

"Right. The code was all there. The *understanding* wasn't.

That's why we built **RepoVision**. **Don't just read code. Understand how it works.**

Paste a GitHub URL, and in seconds you get an interactive, plain-English architecture map of the entire repository — built for developers onboarding onto a codebase, reviewing pull requests, or auditing how a system works."

*[Turn to the screen.]*

"Let me show you first, and then I'll show you why you can actually trust it."

---

## Slide 2 — Live Demo: Understanding & Navigation (0:30 – 1:30)

*[Paste `https://github.com/obra/superpowers` (or `expressjs/body-parser`) and hit **Analyze**. Talk while it runs.]*

"Notice the button doesn't show a fake percentage bar. It shows the three real pipeline stages: fetching source files, parsing the AST, and drawing the flowchart.

*[Plain-Language Guide and Flowchart appear.]*

On the left is the **Plain-Language Guide** — a step-by-step developer walkthrough. As I click through each step, the flowchart highlights the exact blocks involved in that stage.

Look at the diagram: a clean top-down hierarchy from the **Developer** actor down into domain subgraphs, with the real `[filename]` under every block and action-verb arrows showing how data moves.

*[Click a block. The Flow Neighborhood HUD and Monaco Source Drawer open.]*

Clicking any block opens its real source code in **Monaco**, lists every extracted symbol, and pops up our **Flow Neighborhood HUD** right on the canvas.

*[Toggle **Focus flow**.]*

Turn on **Focus flow**, and unrelated noise fades away so you can trace upstream callers and downstream dependencies step by step — or press **Impact** to run a 4-level reverse graph traversal showing what a change could potentially affect."

---

## Slide 3 — Live Demo: PR Diff Blast-Radius, Contributor Pie Chart & Ask AI (1:30 – 2:30)

*[Click **PR Diff** in the header, paste a PR URL or commit SHA, and run it.]*

"Now suppose you're reviewing a pull request. Paste any GitHub PR URL or commit SHA into **PR Diff**: RepoVision fetches the changed files, runs impact analysis on every modified file, and highlights **modified** blocks in amber and **impacted downstream** blocks in red directly on the architecture diagram.

*[Point to the **Contribution Breakdown** pie chart.]*

Right below that, you get a **Contributor Breakdown** pie chart. Click any contributor's slice, and the flowchart immediately highlights the exact architecture blocks that person worked on — so you know *who owns what* at a glance.

*[Click **Ask** in the header and click a starter chip like *"Where is auth handled?"* or type a question.]*

Have a specific question? Open **Ask**, type *"How does a request reach the database?"*, and RepoVision answers in plain English using only verified file paths and symbols — every citation pill is clickable straight to the diagram and Monaco.

*[Click **X-Ray** and **Export** briefly.]*

And for architecture audits and docs: **X-Ray** surfaces language mix, circular dependencies, hotspots, and API/database surfaces; **Export** gives you SVG, PNG, Mermaid source, or a full `ARCHITECTURE.md` in one click."

---

## Slide 4 — Under the Hood & The Trust Story (2:30 – 3:05)

*[Break eye contact from screen, face judges.]*

"So why should you trust it? Our core engineering rule is: **Static analysis gives you the truth; AI gives you the words — and we never let the words overwrite the truth.**

1. **Ingest:** We fetch the repo tree and supported source files (`.ts`, `.tsx`, `.js`, `.jsx`, `.py`) from GitHub's raw host with concurrency caps, byte budgets, and retry backoff.
2. **Parse:** We run the **TypeScript Compiler API** locally to parse real ASTs — extracting functions, classes, imports, routes, and database models into a typed graph with *detected* vs *inferred* confidence.
3. **Validate:** Gemini receives only a grounded `EvidencePack` of real paths and relationships. Every file path and arrow Gemini returns is validated against our parsed graph — anything hallucinated is discarded. And if AI is offline, our deterministic fallback still builds the full flowchart and Q&A."

---

## Slide 5 — Finale: 15-Second Brag Commercial & Close (3:05 – 3:45)

*[Click **Brag** in the header.]*

"And finally — when you ship a project, you shouldn't just understand it, you should be able to **pitch it**.

Every analysis can generate a **15-second product commercial** — rendered **100% locally in your browser** using HTML5 Canvas, `MediaRecorder`, a synthesized **Web Audio** ambient soundtrack, and optional **SpeechSynthesis** voiceover. Zero server rendering, zero uploads.

It extracts **who the product is built for**, **what problem it solves**, **how it works**, and **real codebase proof** — ready to download and share.

*[Let the video play briefly.]*

RepoVision works on private repos too using in-memory **MYK** tokens that are never stored or logged.

Don't just read code. Understand how it works. We're **RepoVision**, thank you!"

---

# Live Demo Talk Track (Beat-by-Beat)

| Beat | Action | What to say |
|---|---|---|
| 1 | Paste repo URL, press **Analyze** | "Real pipeline stages: fetching, parsing the AST, drawing the flowchart." |
| 2 | Step through **Guide** | "Plain-language walkthrough synchronized with the top-down Mermaid diagram." |
| 3 | Click a block + **Focus flow** + **Impact** | "Real source in Monaco, Flow Neighborhood HUD, and 4-level reverse BFS potential impact." |
| 4 | Open **PR Diff** + click **Pie Chart** slice | "Modified blocks in amber, impacted downstream in red, and click any contributor slice to highlight what they built." |
| 5 | Open **Ask** | "Evidence-grounded Q&A — every cited file pill is verified against the parsed graph." |
| 6 | Open **X-Ray** & **Export** | "Cycle detection, hotspots, routes/models, plus SVG, PNG, Mermaid, and `ARCHITECTURE.md`." |
| 7 | Click **Brag** (+ **Speak ad**) | "A 15-second product commercial with Web Audio music and voiceover, rendered 100% in the browser." |

**Network fallback:** If Wi-Fi is flaky, run `npm test` offline or open a preloaded analysis from Recent Repositories.

---

# Anticipated Judge Questions

**Q: Isn't this just GitDiagram?**
A: GitDiagram gives you a static Mermaid image. RepoVision adds a real AST analysis engine underneath, validates every path and arrow against that engine, adds a plain-language Guide, Flow Focus HUD, PR/Commit Blast-Radius + Contributor Pie Chart, grounded Ask the Codebase Q&A, 4-level Impact analysis, Architecture X-Ray, `ARCHITECTURE.md`/SVG/PNG exports, private MYK repo support, and an in-browser Brag commercial with audio — plus an offline deterministic fallback.

**Q: What happens when the AI is wrong or unavailable?**
A: Validation discards any node path or edge not backed by parsed evidence; if Gemini fails or no key is set, both the diagram builder and Ask Q&A fall back deterministically to AST/keyword evidence and surface a clear status badge.

**Q: How do you handle private repositories safely?**
A: In MYK mode, the fine-grained GitHub PAT is sent in an `Authorization` header, held strictly in memory for the request, never written to disk or logs, and private analysis IDs are never placed in URLs or `localStorage`.

**Q: Is the impact analysis guaranteed?**
A: No — and we explicitly mark it `potentialOnly: true` in the schema and UI. It traces static reverse dependencies up to depth 4 and never claims runtime behavior.

---

# One-Liner for Slides

> **RepoVision turns any GitHub URL into an evidence-grounded architecture map, PR blast-radius & contributor visualizer, codebase Q&A, X-Ray, and 15s product video — with AI that can't hallucinate your codebase.**
