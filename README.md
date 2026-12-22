<div align="center">

<img src="src/resources/logo.png" alt="TicketBuddy logo" width="88" />

# TicketBuddy

**Turn scary Jira tickets into calm, jargon-free walkthroughs — powered by the Feynman Technique, right inside the issue panel.**

An Atlassian Forge app for [Codegeist 2026](https://codegeist2026.devpost.com/) that helps new and junior developers understand unfamiliar bugs from first principles and move straight into the right code.

[![Forge](https://img.shields.io/badge/Atlassian-Forge-0052CC?style=for-the-badge&logo=atlassian&logoColor=white)](https://developer.atlassian.com/platform/forge/)
[![UI Kit](https://img.shields.io/badge/UI%20Kit-@forge%2Freact-172B4D?style=for-the-badge&logo=data&logoColor=white)](https://developer.atlassian.com/platform/forge/ui-kit/)
[![Atlassian AI](https://img.shields.io/badge/AI-@forge%2Fllm-FF8B00?style=for-the-badge&logo=anthropic&logoColor=white)](https://developer.atlassian.com/platform/forge/)
[![Codegeist](https://img.shields.io/badge/Codegeist-2026-6554C0?style=for-the-badge)](https://codegeist2026.devpost.com/)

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
    - [3 · Ask Rovo](#3--ask-rovo)
  - [🏗️ Architecture](#️-architecture)
    - [Request lifecycle (Tab 2)](#request-lifecycle-tab-2)
  - [🤖 How the AI Works](#-how-the-ai-works)
  - [🧰 Tech Stack](#-tech-stack)
  - [📁 Project Structure](#-project-structure)
  - [🚀 Getting Started](#-getting-started)
    - [Install the Live App](#install-the-live-app)
    - [Local Development](#local-development)
  - [🗺️ Roadmap](#️-roadmap)
  - [🔒 Privacy](#-privacy)
  - [🤝 Contributing](#-contributing)
  - [📄 License](#-license)

---

## 🩹 The Problem

Every engineering team has one document everyone avoids: **the onboarding ticket that nobody can actually read.**

When a new developer opens a real-world Jira issue, they're dropped straight into a wall of context they don't have:

| What the ticket says | What the new dev feels |
|---|---|
| *"Fix the `OperandAndResultMustHaveRowMajorLayout` failure in the FFT lowering path (see `6d2ab25`)."* | 💭 *"What's an operand? What lowers? Which repo is that even in?"* |
| A 45-minute standup summarized in 60 Slack messages nobody filtered | 💭 *"I have to re-read all of this AND understand the history behind it."* |
| *"Talk to me about this when you have time."* | 💭 *"…I don't have time to ask, because asking means interrupting."* |

The result is predictable:

- 😰 **Juniors stay stuck** — imposter hesitation makes "basic" questions feel risky
- ⏳ **Seniors get context-switched** — the same explanation gets given two or three times
- 🐌 **Tickets stall** — the person closest to the answer isn't the person holding the ticket

**Existing tools don't close this gap.** Standalone AI chat windows live *outside* Jira, so all the ticket context has to be copy-pasted. Wiki docs go stale. Pairing doesn't scale.

---

## ✨ The Solution

**TicketBuddy lives where the ticket lives** — a Forge panel embedded directly in the Jira issue — built around the **Feynman Technique**: if a concept can't be explained simply, unpack it step by step from the basics without hiding behind jargon.

> **🧠 Tab 1 — Simplify Ticket**
> Reads the Jira ticket and detects the linked GitHub repository, returning a calm, plain-English walkthrough starting from first principles.

> **📋 Tab 2 — Preparation**
> Upload your meeting transcript and Slack export. TicketBuddy distills everything into a structured two-part guide: *what this ticket is really asking* and *what to do about it* — keeping warnings, commit/PR references, and `(suggested by Name)` credits intact.

> **🤖 Ask Rovo — Code-Referenced Next Steps**
> With Rovo connected to GitHub, clicking **Ask Rovo** passes your simplified explanation along with all uploaded Teams transcripts and Slack messages to generate concrete next steps backed by code references directly from the repository.

No copy-pasting. No switching tabs. No "sorry to bother you."

---

## 🎥 Feature Tour

### 1 · Simplify Ticket

One persistent panel: idle → analyzing → done. The button, spinner, and generated walkthrough all live in the same dashed card so the layout never jumps.

<table>
  <tr>
    <td width="50%" valign="top">

**🗣️ Ticket in plain English**
Feynman-style rewrite of the issue with relatable explanations and zero unexplained jargon — broken into two calm, readable parts.

**🕵️ Auto repo detection**
GitHub URLs are pulled automatically from remote links and the ticket's Atlassian Document Format (ADF) body — labeled `Repo Link:` lines win, while inline/card links and root GitHub URLs are detected too without overwriting manual edits.

    </td>
    <td width="50%" valign="top">

**🗺️ Code-aware grounding**
Maps the issue description to the relevant repository context so new developers immediately know where the ticket belongs.

**🧭 Clear starting point**
Walks through what the system normally does, what broke, and why the fix matters — saved per issue with one-click regeneration.

    </td>
  </tr>
</table>

### 2 · Preparation

<table>
  <tr>
    <td width="50%" valign="top">

**📂 Two dropzones, side by side**
Upload Teams meeting transcripts and Slack conversation exports (`.txt` or `.md`) — multiple files per side, with long filenames truncating cleanly and showing the full name on hover.

**🧩 Map-reduce distillation**
Uploads are split cleanly along line boundaries, distilled into compact notes in parallel chunks, and synthesized into one guide — so even long transcripts fit comfortably inside every LLM call.

    </td>
    <td width="50%" valign="top">

**📝 A warm two-part guide**
Part 1 explains what's *really* being asked and the history behind it; Part 2 lays out the action plan. Critical warnings, commit/PR references, and `(suggested by Name)` credits are preserved.

**💾 Persists per issue**
Guides are saved in `@forge/kvs` keyed by issue key — reopen the ticket tomorrow and it's still there, with one-click **Reload** and **Ask Rovo** actions once generation completes.

    </td>
  </tr>
</table>

### 3 · Ask Rovo

Clicking **Ask Rovo** hands off your simplified ticket explanation along with all uploaded Teams transcripts and Slack messages to Rovo. Because Rovo is connected to GitHub, it translates that combined context into clear, actionable next steps with specific file and code references from the repository.

---

## 🏗️ Architecture

Everything runs natively on Atlassian Forge: the panel is `@forge/react` UI Kit, backend orchestration runs inside serverless Node resolvers, and no external API keys are required from users.

```mermaid
flowchart LR
    subgraph Jira["🎫 Jira Issue View"]
        Panel["TicketBuddy Panel<br/>(jira:issuePanel · @forge/react)"]
    end

    subgraph Forge["⚙️ Forge Resolvers (nodejs22.x)"]
        API["index.js<br/>resolver router"]
        JIRA["jiraService.js<br/>ticket context · ADF → text ·<br/>repo URL detection"]
        GH["githubService.js<br/>GitHub repo helpers ·<br/>KVS caching"]
        AI["aiService.js<br/>@forge/llm · model pick ·<br/>token caps · diagnostics"]
        STORE["storeService.js<br/>@forge/kvs · per-issue<br/>context + analysis"]
        PROMPTS["prompts/<br/>simplifyTicket.js · preparation.js<br/>+ Feynman skill files"]
    end

    EXT1["🐙 GitHub<br/>Repo Context"]
    EXT2["🤖 Atlassian AI<br/>@forge/llm"]
    ROVO["✨ Rovo<br/>Connected to GitHub"]
    KVS[("@forge/kvs<br/>cache + saved guides")]

    Panel -- "invoke()" --> API
    API --> JIRA & GH & AI & STORE
    JIRA -- "Jira REST" --> Jira
    GH --> EXT1
    AI --> EXT2
    AI --> PROMPTS
    GH & STORE --> KVS
    Panel -- "Ask Rovo" --> ROVO
    ROVO --> EXT1
```

### Request lifecycle (Tab 2)

```mermaid
sequenceDiagram
    participant U as 👤 Dev
    participant FE as Panel (React)
    participant R as Resolvers
    participant AI as Atlassian AI (@forge/llm)
    participant RV as Rovo + GitHub

    U->>FE: Drop transcript + Slack export
    U->>FE: Analyze with Atlassian AI
    loop every chunk (batches of 2, in parallel)
        FE->>R: analyze · mode=tab2-extract (Haiku)
        R->>AI: ≤8 tight bullets per chunk
        AI-->>R: compact notes
    end
    FE->>R: analyze · mode=tab2-part1 (Sonnet 4.6)
    R->>AI: rules 1–4 → Part 1 Markdown
    AI-->>FE: renders immediately
    FE->>R: analyze · mode=tab2-part2 (Sonnet 4.6)
    R->>AI: rule 5 → Part 2 Markdown
    FE->>R: tab2-save (KVS, zero LLM time)
    FE-->>U: Full guide + Reload + Ask Rovo
    U->>RV: Ask Rovo (explanation + transcripts + Slack)
    RV-->>U: Next steps with GitHub code references
```

**The key trick:** every stage runs in its own fast resolver call. No single call crowds Forge's 25-second timeout, KVS writes happen strictly outside LLM calls, and Part 1 paints on screen while Part 2 finishes underneath.

---

## 🤖 How the AI Works

| Stage | Model | Job | Guardrails |
|---|---|---|---|
| `tab1-part1` / `tab1-part2` | Claude (Opus) | Ticket → Feynman-style plain-English walkthrough in two parts | Tight token caps, deterministic template fallback |
| `tab2-extract` | Claude (Haiku) | Distill each transcript chunk → ≤8 compact bullets (~800 chars) | `(suggested by Name)` tags, paths, and commit IDs preserved |
| `tab2-part1` | Claude (Sonnet 4.6) | Rules 1–4: what's really being asked, history, people, warnings | `max_completion_tokens: 3000`, bullet deduplication |
| `tab2-part2` | Claude (Sonnet 4.6) | Rule 5: the action plan, continuing Part 1's thread | `max_completion_tokens: 2800`, sees Part 1 verbatim |
| **Ask Rovo** | Rovo + GitHub | Next implementation steps grounded in repository code | Receives explanation + Teams transcripts + Slack exports |

Supporting plumbing:

- **Chunking (`textChunker.js`)** — splits uploads at 8,500 chars along clean line boundaries with 2 lines of overlap so sentences never slice mid-word.
- **Feynman prompt skills** — tone and structure are guided by Feynman-technique and newcomer-explainer skill instructions under `src/prompts/skills/`.
- **Diagnostics** — every LLM call logs model, finish reason, elapsed ms, raw character count, and token usage for clear observability.
- **Safe Markdown rendering** — `markdownParser.js` maps model output directly to native UI Kit components (headings, lists, inline `<Code>`, and `<CodeBlock>`) with zero raw HTML.

---

## 🧰 Tech Stack

| Layer | Technology |
|---|---|
| Platform | [Atlassian Forge](https://developer.atlassian.com/platform/forge/) · Codegeist 2026 |
| Frontend | `@forge/react` 12.x UI Kit (Tabs, FilePicker, Tooltip, Spinner, xcss), React 18 |
| AI | `@forge/llm` 1.x (Claude Opus, Sonnet 4.6, Haiku via Atlassian AI) + Atlassian Rovo |
| Storage | `@forge/kvs` — per-issue context & saved guides |
| Backend | `@forge/resolver` + `@forge/api` (`nodejs22.x` resolvers: `getTicketContext`, `analyze`, `tab2-save`, and more) |
| Data sources | Jira Cloud REST API (ticket, comments, remote links, dev-status) · GitHub repository context |
| Tooling | Forge CLI, `forge lint`, `forge tunnel` |

---

## 📁 Project Structure

```text
ticket-buddy/
├── manifest.yml                    # jira:issuePanel · scopes · runtime configuration
├── PRIVACY.md                      # Public privacy policy for Forge distribution
├── src/
│   ├── frontend/
│   │   ├── index.jsx               # 2-tab UI Kit panel: Simplify Ticket + Preparation
│   │   ├── markdownParser.js       # Model Markdown → UI Kit components (no raw HTML)
│   │   └── textChunker.js          # Line-boundary chunker (8.5k chars, overlap 2)
│   ├── prompts/
│   │   ├── simplifyTicket.js       # Tab 1 Feynman prompt builders
│   │   ├── preparation.js          # Tab 2: EXTRACT → Part 1 → Part 2 + dedupe helper
│   │   └── skills/                 # Feynman technique + newcomer explainer skill notes
│   ├── resolvers/
│   │   ├── index.js                # Resolver router (analyze modes, tab2-save, KVS ops)
│   │   ├── jiraService.js          # Ticket context, ADF walking, repo URL detection
│   │   ├── githubService.js        # GitHub repo integration helpers
│   │   ├── graphService.js         # Teamwork Graph lookup module
│   │   ├── aiService.js            # LLM calls, model selection, diagnostics
│   │   └── storeService.js         # KVS read/write per issueKey
│   └── resources/                  # Logo, Teams + Slack glyphs
└── README.md
```

---

## 🚀 Getting Started

### Install the Live App

Try **TicketBuddy** directly on any Jira Cloud site (where you have site admin permissions) — zero setup and zero API keys needed:

- 🔗 **[Install TicketBuddy on Jira Cloud (Production)](https://developer.atlassian.com/console/install/3ca53dc9-83b9-43ac-8620-f347477388e1?signature=AYABeB4Wn85dF1D90YUEINOYoQMAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB337cKxFRax3w2GJflUU3IwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDE1QzpZzlu%2BZiawB7wIBEIA7RdzUyP5APddVj7tOv72VwWyB7c12diJPPQ6X8AuL6S7qZBeN3wR1AME40SmyD0eVbm%2FlDkDyGk3SalkAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHVNWBuT7EU2eSCKvT6OVPrAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMOCwMSHsHaBs%2BNFhxAgEQgDuk7I88jrIvCFdGSSzyE6KtEPskQ89G04BFmLqMAMwNi5CD2CnkfDTTp5KO8JqfqYVwkD053CzjHn6JkgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAVggQ%2BA9EvU6OO6MdH3sZ8QAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAw9Gb91Ma7j7eirM%2BwCARCAOwj0DN2LYmtbLjBBJuF%2F0hEOUlcmPtDQXcKu8a148TEXtZren%2F2WzKA6GtI%2FWw7YoqvCLhfrVGoNBP3lAgAAAAAMAAAQAAAAAAAAAAAAAAAAAJUyznJD3Gy7azMfRGL8Xin%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLCokrX6sgODvQLvxVgsv%2BZUaaQSSBSY9auTcYFlDDN29Etaoz7jWCZdFMiivJDQSqkTXp7LShX2Qw3HJHgO0Sc4T4%3D&product=jira)**

After installing, open **any Jira issue** → **Apps** → **TicketBuddy**.

### Local Development

**Prerequisites**
- Node.js 18+
- Forge CLI: `npm install -g @forge/cli`
- An Atlassian developer site with Forge enabled

```bash
# 1 · Install dependencies
npm install

# 2 · Log in and link your site
forge login

# 3 · Deploy to your development environment
forge deploy -e development
forge install -e development

# 4 · Live reload locally with a tunnel
forge tunnel
```

> 💡 **Tip:** The repo URL is auto-detected from remote links or a `Repo Link: https://github.com/owner/repo` line in the ticket description — or you can enter it manually in the GitHub repository field.

---

## 🗺️ Roadmap

- [x] Tab 1 — Simplify Ticket (two-part Feynman-style AI walkthrough)
- [x] Tab 2 — Preparation (map-reduce guide over transcript + Slack uploads)
- [x] GitHub repo auto-detection from ticket remote links and ADF descriptions
- [x] Per-issue persistence in `@forge/kvs` with one-click reload
- [x] Ask Rovo integration handing off explanation, transcripts, and Slack context to Rovo + GitHub
- [x] Production deployment & public Jira installation sharing link for Codegeist 2026
- [ ] **One-click Jira subtasks** — turn checklist steps directly into bite-sized subtasks from the panel
- [ ] **Expanded Teamwork Graph & IDE workflows** — surface broader cross-tool context and expose TicketBuddy actions inside external IDEs via MCP

---

## 🔒 Privacy

See [PRIVACY.md](PRIVACY.md) for details on how TicketBuddy handles Jira issue data, uploaded transcripts, and Forge storage.

---

## 🤝 Contributing

Contributions, ideas, and issues are welcome:

1. Fork the repo and create a feature branch (`git checkout -b feat/my-idea`)
2. Keep UI changes inside `@forge/react` UI Kit components (no raw HTML)
3. Run `forge lint` before committing

---

## 📄 License

Built for **Codegeist 2026**. License details to be added with the final release.

---

<div align="center">

<img src="src/resources/logo.png" alt="TicketBuddy" width="32" />

**TicketBuddy** — because no one should have to pretend they understand a ticket.

[⬆ Back to top](#ticketbuddy)

</div>
