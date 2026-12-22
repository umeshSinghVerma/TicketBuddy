<div align="center">

<img src="src/resources/logo.png" alt="TicketBuddy logo" width="88" />

# TicketBuddy

**Turn scary Jira tickets into calm, jargon-free walkthroughs — right inside the issue panel.**

An Atlassian Forge app for [Codegeist 2026](https://www.atlassian.com) that helps new and junior developers
understand unfamiliar bugs before they ever have to hesitate and ask a senior teammate.

[![Forge](https://img.shields.io/badge/Atlassian-Forge-0052CC?style=for-the-badge&logo=atlassian&logoColor=white)](https://developer.atlassian.com/platform/forge/)
[![UI Kit](https://img.shields.io/badge/UI%20Kit-@forge%2Freact-172B4D?style=for-the-badge&logo=data&logoColor=white)](https://developer.atlassian.com/platform/forge/ui-kit/)
[![Atlassian AI](https://img.shields.io/badge/AI-@forge%2Fllm-FF8B00?style=for-the-badge&logo=anthropic&logoColor=white)](https://developer.atlassian.com/platform/forge/)
[![Codegeist](https://img.shields.io/badge/Codegeist-2026-6554C0?style=for-the-badge)](https://www.atlassian.com/)

<br />

<!-- 🎬 HERO GIF — full app demo: open a Jira issue → Simplify Ticket → Preparation guide -->
<img src="docs/demo-hero.gif" alt="TicketBuddy full demo" width="90%" />

<sub>🎬 <em>hero-demo.gif — 30-second end-to-end demo (add under <code>docs/</code>)</em></sub>

</div>

---

## 📖 Table of Contents

- [TicketBuddy](#ticketbuddy)
  - [📖 Table of Contents](#-table-of-contents)
  - [🩹 The Problem](#-the-problem)
  - [✨ The Solution](#-the-solution)
  - [🎥 Feature Tour](#-feature-tour)
    - [1 · Simplify Ticket](#1--simplify-ticket)
    - [2 · Preparation](#2--preparation)
  - [🏗️ Architecture](#️-architecture)
    - [Request lifecycle (Tab 2, the interesting one)](#request-lifecycle-tab-2-the-interesting-one)
  - [🤖 How the AI Works](#-how-the-ai-works)
  - [🧰 Tech Stack](#-tech-stack)
  - [📁 Project Structure](#-project-structure)
  - [🚀 Getting Started](#-getting-started)
    - [Prerequisites](#prerequisites)
    - [Run it](#run-it)
  - [🗺️ Roadmap](#️-roadmap)
  - [🤝 Contributing](#-contributing)
  - [📄 License](#-license)

---

## 🩹 The Problem

Every engineering team has one document everyone avoids: **the onboarding ticket that nobody can actually read.**

When a new developer opens a real-world Jira issue, they're dropped straight into a wall of context they don't have:

| What the ticket says | What the new dev feels |
|---|---|
| *"Fix the `OperandAndResultMustHaveRowMajorLayout` failure in the FFT lowering path (see `6d2ab25`)."* | 💭 *"What's an operand? What lowers? Which repo is that even in?"* |
| A 45-minute standup summarised in 60 Slack messages nobody filtered | 💭 *"I have to re-read all of this AND understand the history behind it."* |
| *"Talk to me about this when you have time."* | 💭 *"…I don't have time to ask, because asking means interrupting."* |

The result is predictable:

- 😰 ** juniors stay stuck** — imposter hesitation makes "basic" questions feel risky
- ⏳ **seniors get context-switched** — the same explanation gets given two or three times
- 🐌 **tickets stall** — the person closest to the answer isn't the person holding the ticket

**Existing tools don't close this gap.** LLM chat windows live *outside* Jira, so all the ticket context has to be copy-pasted. Wiki docs go stale. Pairing doesn't scale.

---

## ✨ The Solution

**TicketBuddy lives where the ticket lives** — a Forge panel embedded directly in the Jira issue — and does two jobs in one click each:

> **🧠 Tab 1 — Simplify Ticket**
> Reads the Jira ticket *and* the linked GitHub repository, then returns a plain-English explanation with a codebase map and a step-by-step "start here" checklist.

> **📋 Tab 2 — Preparation**
> You upload the meeting transcript and Slack export. TicketBuddy distils everything into a calm two-part preparation guide: *what this ticket is really asking* and *what to do about it* — with every `(suggested by Name)` credit intact.

No copy-pasting. No switching tabs. No "sorry to bother you."

---

## 🎥 Feature Tour

### 1 · Simplify Ticket

One persistent panel: idle → analyzing → done. The button, the spinner, and the result all live in the same dashed card — the layout never jumps.

<!-- 🖼️ Screenshot/GIF — Tab 1 idle state + one-click walkthrough -->
<img src="docs/tab1-simplify.gif" alt="Tab 1 - Simplify Ticket walkthrough" width="90%" />

<table>
  <tr>
    <td width="50%" valign="top">

**🗣️ Ticket in plain English**
Feynman-style rewrite of the issue with a relatable everyday analogy and zero unexplained jargon.

**🕵️ Auto repo detection**
GitHub URLs are pulled straight from the ticket's ADF body — labelled `Repo Link:` lines win, card/inline links and any root URL are found too.

    </td>
    <td width="50%" valign="top">

**🗺️ Codebase map**
The exact repos/files that own the feature, each with a one-sentence role — fetched from the public GitHub API (no token) and cached 10 minutes in KVS.

**🧭 Step-by-step checklist**
An ordered "start here" plan with file paths and hints, ready to turn into subtasks.

    </td>
  </tr>
</table>

### 2 · Preparation

<!-- 🖼️ Screenshot/GIF — Tab 2: upload transcript + Slack → guide -->
<img src="docs/tab2-preparation.gif" alt="Tab 2 - Preparation guide" width="90%" />

<table>
  <tr>
    <td width="50%" valign="top">

**📂 Two dropzones, side by side**
Meeting transcript (Teams export) and Slack conversation — multiple files per side, long filenames truncate cleanly with the full name on hover.

**🧩 Map-reduce distillation**
Uploads are split into clean chunks, notes are extracted per chunk, then merged into the guide — so even hour-long transcripts fit comfortably inside every LLM call.

    </td>
    <td width="50%" valign="top">

**📝 A warm two-part guide**
Part 1 explains what's *really* being asked and the history behind it; Part 2 lays out the plan. Warnings and `(suggested by Name)` credits are preserved verbatim.

**💾 Persists per issue**
Guides are saved to KVS keyed by issue key — reopen the ticket tomorrow and it's still there, with one-click **Reload** and **Ask Rovo** actions once generation completes.

    </td>
  </tr>
</table>

---

## 🏗️ Architecture

Everything runs as a Forge app: the panel is `@forge/react`, the heavy lifting happens in **resolvers**, and no credentials ever touch the frontend.

<!-- 🖼️ Static architecture diagram (export of the mermaid graph below) -->
<img src="docs/architecture.png" alt="TicketBuddy architecture diagram" width="100%" />

```mermaid
flowchart LR
    subgraph Jira["🎫 Jira Issue View"]
        Panel["TicketBuddy Panel<br/>(jira:issuePanel · @forge/react)"]
    end

    subgraph Forge["⚙️ Forge Resolvers (Node runtime)"]
        API["index.js<br/>resolver router"]
        JIRA["jiraService.js<br/>ticket context · ADF → text ·<br/>repo URL detection · subtasks"]
        GH["githubService.js<br/>public GitHub API · file tree ·<br/>key source files · 10-min KVS cache"]
        AI["aiService.js<br/>@forge/llm · model pick ·<br/>token caps · diagnostics"]
        STORE["storeService.js<br/>@forge/kvs · per-issue<br/>context + analysis"]
        PROMPTS["prompts/<br/>simplifyTicket.js · preparation.js<br/>+ Feynman skill files"]
    end

    EXT1["🐙 GitHub<br/>api.github.com (public, no token)"]
    EXT2["🤖 Atlassian AI<br/>@forge/llm"]
    KVS[("@forge/kvs<br/>cache + saved guides")]

    Panel -- "invoke()" --> API
    API --> JIRA & GH & AI & STORE
    JIRA -- "Jira REST" --> Jira
    GH --> EXT1
    AI --> EXT2
    AI --> PROMPTS
    GH & STORE --> KVS
```

### Request lifecycle (Tab 2, the interesting one)

```mermaid
sequenceDiagram
    participant U as 👤 Dev
    participant FE as Panel (React)
    participant R as Resolvers
    participant AI as Atlassian AI (@forge/llm)

    U->>FE: Drop transcript + Slack export
    U->>FE: ☆ Analyze with Atlassian AI
    loop every chunk (batches of 2, in parallel)
        FE->>R: analyze · mode=tab2-extract (Haiku)
        R->>AI: ≤8 tight bullets per chunk
        AI-->>R: compact notes
    end
    FE->>R: analyze · mode=tab2-part1 (Sonnet)
    R->>AI: rules 1–4 → Part 1 Markdown
    AI-->>FE: ✍️ renders immediately
    FE->>R: analyze · mode=tab2-part2 (Sonnet)
    R->>AI: rule 5 → Part 2 Markdown
    FE->>R: tab2-save (KVS, zero LLM time)
    FE-->>U: ✅ full guide + Reload + Ask Rovo
```

**The key trick:** every step is a *separate, fast* resolver call. No single call approaches Forge's 25-second limit, KVS writes happen strictly outside LLM calls, and Part 1 paints on screen while Part 2 is still writing — the progress line simply moves to the bottom of the guide.

---

## 🤖 How the AI Works

| Stage | Model | Job | Guardrails |
|---|---|---|---|
| `tab1-part1` / `tab1-part2` | Claude (Sonnet) | Ticket → plain-English walkthrough in two parts | Tight token caps, template fallback |
| `tab2-extract` | Claude (Haiku) | Distil each transcript chunk → ≤8 compact bullets (~800 chars) | `(suggested by Name)` tags + paths + commit IDs never dropped |
| `tab2-part1` | Claude (Sonnet 4.6) | Rules 1–4: what's really being asked, history, people, warnings | `max_completion_tokens: 3000`, bullet de-dup |
| `tab2-part2` | Claude (Sonnet 4.6) | Rule 5: the action plan, continuing Part 1's thread | `max_completion_tokens: 2800`, sees Part 1 verbatim |

Supporting plumbing:

- **Chunking** (`textChunker.js`) — uploads split at 8,500 chars on *clean line boundaries* with 2 lines of overlap, so sentences never get sliced mid-word.
- **Prompt skills** — the guide tone is governed by a Feynman-technique skill file and a newcomer-explainer skill under `src/prompts/skills/`.
- **Diagnostics** — every LLM call logs model, finish reason, elapsed ms, raw char count, and token usage, so truncation and slowness are visible in the resolver console, not guessed at.
- **Markdown rendering** — a small `markdownParser.js` maps model output to strict UI Kit components (headings, lists, inline `<Code>`) — no raw HTML ever reaches the DOM.

---

## 🧰 Tech Stack

| Layer | Technology |
|---|---|
| Platform | [Atlassian Forge](https://developer.atlassian.com/platform/forge/) · Codegeist 2026 |
| Frontend | `@forge/react` 12.x UI Kit (Tabs, FilePicker, Tooltip, Spinner, xcss…), React 18 |
| AI | `@forge/llm` 1.x (Claude models via Atlassian AI) |
| Storage | `@forge/kvs` — per-issue context & saved guides, GitHub cache (TTL 10 min) |
| Backend | `@forge/resolver` + `@forge/api` resolvers (`getTicketContext`, `analyze`, `tab2-save`, `createSubtasks`, …) |
| External data | Jira REST (ticket, comments, remote links, dev-status) · public GitHub API (file tree + key files) |
| Tooling | Forge CLI, `forge lint`, `forge tunnel` for live reload |

---

## 📁 Project Structure

```text
ticket-buddy/
├── manifest.yml                    # jira:issuePanel · scopes · egress (GitHub) · app.id (never edit)
├── src/
│   ├── frontend/
│   │   ├── index.jsx               # 2-tab UI Kit panel: Simplify Ticket + Preparation
│   │   ├── markdownParser.js       # model Markdown → UI Kit components (no raw HTML)
│   │   └── textChunker.js          # line-boundary chunker (8.5k chars, overlap 2)
│   ├── prompts/
│   │   ├── simplifyTicket.js       # Tab 1 prompt builders
│   │   ├── preparation.js          # Tab 2: EXTRACT → Part 1 → Part 2 + dedupe helper
│   │   └── skills/                 # Feynman technique + newcomer explainer skill notes
│   ├── resolvers/
│   │   ├── index.js                # resolver router (analyze modes, tab2-save, KVS ops)
│   │   ├── jiraService.js          # ticket context, ADF walking, repo URL detection
│   │   ├── githubService.js        # public GitHub file tree + key files, KVS cache
│   │   ├── graphService.js         # Teamwork Graph repo lookup
│   │   ├── aiService.js            # LLM calls, model picking, diagnostics
│   │   └── storeService.js         # KVS read/write per issueKey
│   └── resources/                  # logo, Teams + Slack glyphs
├── docs/                           # ← drop demo GIFs & architecture.png here
└── README.md
```

---

## 🚀 Getting Started

### Prerequisites

- Node.js 18+
- Forge CLI: `npm install -g @forge/cli`
- An Atlassian developer site with Forge enabled

### Run it

```bash
# 1 · install dependencies
npm install

# 2 · log in & link your site
forge login

# 3 · deploy to your dev site
forge deploy

# 4 · for local development, hot-reload with a tunnel
forge tunnel
```

Then open **any Jira issue** → Apps panel → **TicketBuddy**.

> 💡 **Tip:** the repo URL is auto-detected from a `Repo Link: https://github.com/owner/repo`
> line in the ticket description — or type it into the GitHub repository field manually.

> ⚠️ **Note:** `app.id` in `manifest.yml` is generated by Forge — never edit it by hand.

---

## 🗺️ Roadmap

- [x] Tab 1 — Simplify Ticket (two-part AI walkthrough)
- [x] Tab 2 — Preparation (map-reduce guide over transcript + Slack uploads)
- [x] GitHub repo auto-detection from ticket links (labelled → root → first-found)
- [x] Per-issue persistence in KVS with one-click reload
- [ ] **Rovo agent + MCP** — `rovo:agent`, action, and `rovo:mcp` so follow-up questions work in Rovo Chat *and* external IDEs (in progress)
- [ ] One-click subtask generation from the checklist
- [ ] E2E verification + production deployment for the Codegeist submission

---

## 🤝 Contributing

This is a hackathon project, but ideas and issues are welcome:

1. Fork the repo and create a feature branch (`git checkout -b feat/my-idea`)
2. Keep UI changes inside `@forge/react` UI Kit components (no raw HTML)
3. Run `forge lint` before committing

---

## 📄 License

Built for **Codegeist 2026**. License to be announced with the submission.

---

<div align="center">

<img src="src/resources/logo.png" alt="TicketBuddy" width="32" />

**TicketBuddy** — because no one should have to pretend they understand a ticket.

[⬆ Back to top](#ticketbuddy)

</div>