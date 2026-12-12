# Project Instructions: TicketBuddy (Codegeist 2026 Atlassian Forge App)

## 1. Goal & Plain-English Concept
We are building **TicketBuddy**, an Atlassian Forge app living inside a **Jira Issue Panel** (`jira:issuePanel`) that helps new/junior developers understand unfamiliar bugs and features without hesitating to ask senior teammates basic questions repeatedly.

The app is organized into **2 clean tabs** inside the Jira ticket panel:

### Tab 1: `Simplify Ticket`
- **What it does:** Reads the open Jira ticket (summary, description, comments) AND fetches the linked GitHub repository's structure and key source files (e.g., `https://github.com/umeshSinghVerma/BookReads`).
- **What it displays:**
  - **The Ticket in Plain English:** Explains what is broken or needed in simple, everyday words with a relatable example—no confusing jargon.
  - **Codebase Map & Step-by-Step Guide:** Points to the exact files in the GitHub repo that handle this feature/bug, explains what each file does in 1 simple sentence, and gives an ordered checklist of where to start.
  - **Create Subtasks Button:** Lets the user turn the checklist steps into real Jira subtasks in one click.

### Tab 2: `Preparation`
- **What it does:** Gives the developer two upload boxes (`FilePicker` from `@forge/react` + optional paste fallback) to upload `.txt` files:
  1. **Meeting Transcript (`.txt`)**
  2. **Slack Messages (`.txt`)**
- **Analyze Button ("Analyze with Atlassian AI"):** Combines the uploaded meeting `.txt`, Slack `.txt`, Jira ticket, and GitHub codebase summary, saves them per `issueKey` in `@forge/kvs`, and displays:
  - **Simplified Meeting & Slack Story:** A clean chronological recap of what happened ("First, Person A explained... Then, Person B warned... Finally, the team agreed...") without messy raw logs.
  - **Warnings / Do Not Touch Box:** Highlights any file warnings or edge cases mentioned in the call or Slack.
  - **Jargon Dictionary:** Defines technical terms from the meeting/Slack in 1 simple sentence each.
  - **"Ask TicketBuddy in Rovo" Button:** Uses `@forge/bridge` (`rovo.open`) to launch Rovo Chat with our `rovo:agent`, which uses a Forge `action` to read the stored ticket, codebase, meeting `.txt`, and Slack `.txt` context so the user can ask follow-up questions freely.

---

## 2. Tech Stack & Atlassian Forge Rules
- **Modules in `manifest.yml`:**
  - `jira:issuePanel` (Title: `TicketBuddy`, UI Kit `@forge/react`)
  - `rovo:agent` + `action` (exposes `get-ticket-context` so Rovo Chat can answer questions grounded in the Jira ticket, GitHub repo, meeting `.txt`, and Slack `.txt`)
  - `rovo:mcp` (exposes `get-ticket-context` tool for external IDEs, with required `app.rovo` metadata block: `tag`, `description`, `keywords` < 50 chars)
- **Important `manifest.yml` Rules:**
  - Never overwrite the auto-generated `app.id` created by `forge create`.
  - Required scopes: `read:jira-work`, `write:jira-work`, `storage:app`.
  - **Repo access (Option A, user decision 2026-12-12):** Atlassian-native sources (Jira remote links / description + dev-status endpoint + Teamwork Graph) provide repo URL + synced metadata. The public GitHub read API (`api.github.com` + `raw.githubusercontent.com`, no token) additionally supplies the real file tree and ~10 key source files. Egress declared in `manifest.yml`. Results cached 10 min in KVS (`githubService.js`). For the 1-click demo, `bookReadsSample.js` is the 1-click fallback.
- **AI Execution:**
  - Use `@forge/llms` (Atlassian AI) inside Forge resolvers to generate the structured JSON for **Tab 1 (`Simplify Ticket`)** and **Tab 2 (`Preparation`)**, with a deterministic template fallback if AI is unavailable.
  - Use `rovo:agent` + `action` + `rovo.open()` (`@forge/bridge`) for interactive follow-up Q&A in Rovo Chat.

---

## 3. Folder Structure
```text
ticket-buddy/
├── manifest.yml                 # jira:issuePanel, rovo:agent, action, rovo:mcp & permissions
├── package.json
├── INSTRUCTIONS.md              # This specification
└── src/
    ├── frontend/
    │   └── index.jsx            # UI Kit frontend with 2 Tabs: "Simplify Ticket" and "Preparation"
    ├── resolvers/
    │   ├── index.js             # Main Forge resolver definitions
    │   ├── jiraService.js       # Reads current Jira ticket (fields, comments, remotelinks, dev-status) & creates subtasks via @forge/api
    │   ├── graphService.js      # Teamwork Graph queries for the connected GitHub repo (Atlassian-native repo access)
    │   ├── aiService.js         # Generates Tab 1 (Simplify Ticket) & Tab 2 (Preparation) outputs
    │   └── rovoActions.js       # Action handler for Rovo Agent & MCP tool
    └── sampleData/
        └── bookReadsSample.js   # Ready-to-use sample meeting.txt & slack.txt for BookReads ("Fix broken deployment")
```

## 4. UI Kit & Implementation Rules for Claude Code
- Strict UI Kit components: use `@forge/react` components only (Tabs, TabList, Tab, TabPanel, FilePicker, FileCard, Textfield, TextArea, Button, SectionMessage, Box, Stack, Inline, Heading, Text, Lozenge, Badge). Do not use raw HTML elements (`<div>`, `<input>`, `<p>`).
- Reading .txt files in Preparation Tab: use `FilePicker` from `@forge/react` for the meeting transcript `.txt` and Slack messages `.txt` inputs, extract their text content cleanly, and provide a "Load Sample BookReads Files" button so testing works in 1 click.
- Auto-detect GitHub Repo URL: check the Jira ticket's remote links / description for a `github.com/{owner}/{repo}` URL automatically (allow editing in a Textfield), defaulting to `https://github.com/umeshSinghVerma/BookReads` if found in the ticket.
- Build step-by-step: implement one module at a time and keep error handling graceful with `SectionMessage`.
