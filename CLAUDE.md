# TicketBuddy

Full project specification lives in [INSTRUCTIONS.md](./INSTRUCTIONS.md) — read it first. It is the **updated 2-tab spec** (Simplify Ticket / Preparation); the older 3-tab draft in the parent folder is superseded.

## Locked decisions (do not revisit without asking)
- **2 tabs only**: `Simplify Ticket` + `Preparation` (updated spec governs).
- **Repo access (Option A, user decision 2026-12-12):** Atlassian-native sources (Jira remote links / description + dev-status endpoint + Teamwork Graph) provide repo URL + synced metadata. The public GitHub API (`api.github.com` + `raw.githubusercontent.com`, read-only, no token) additionally supplies the real file tree and ~10 key source files. Egress is declared in `manifest.yml`. Results are cached 10 min in KVS (`githubService.js`). For the 1-click demo, `bookReadsSample.js` is still the 1-click fallback.
- **AI**: `@forge/llms` (Atlassian AI) in resolvers for Tab 1/Tab 2 structured JSON, with a deterministic template-based fallback if AI is unavailable on the site.
- **Demo target**: Jira issue `BOOK-1` on the demo site `one-atlas-qohr.atlassian.net`, with `https://github.com/umeshSinghVerma/BookReads` linked in the description.
- **Never edit `app.id`** in `manifest.yml` — Forge generated it.

## Working rules (from the spec)
- Build incrementally, one module at a time; never rewrite the whole project in one pass.
- Frontend uses `@forge/react` UI Kit components only — no raw HTML tags in `src/frontend/index.jsx`.
- Handle missing repo links / empty uploads / AI failures with clear `SectionMessage` errors, never unhandled rejections.
- Keep all UI copy and prompts warm and beginner-friendly.
- `forge tunnel` runs in the background during development — edits go live automatically.
