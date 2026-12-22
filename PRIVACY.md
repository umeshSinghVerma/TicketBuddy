# TicketBuddy Privacy Policy

Last updated: December 22, 2026

TicketBuddy is an Atlassian Forge app built for Codegeist 2026.

## Data We Access and Store
- **Jira issue data:** Issue summary, description, comments, remote links, and linked repository URLs, read via the Jira Cloud REST API solely to generate explanations and preparation guides inside the issue panel.
- **Uploaded context (optional):** Meeting transcript and Slack conversation files uploaded by the user in the Preparation tab.
- **Storage:** Generated walkthroughs, preparation guides, and short-lived public GitHub repository metadata caches are stored strictly inside your Jira site's Atlassian Forge Key-Value Store (`@forge/kvs`), scoped to your Atlassian installation. TicketBuddy does **not** operate any external database or server.
- **AI processing:** Ticket text and uploaded notes are processed using Atlassian's native Forge LLM (`@forge/llm`) module.
- **External requests:** Read-only requests to the public GitHub API (`api.github.com` and `raw.githubusercontent.com`) for linked public repositories.

## Data Retention & Deletion
Saved guides remain in Atlassian Forge storage until overwritten via reload or removed when the app is uninstalled from your Jira site.

## Contact
For questions or support, open an issue at https://github.com/umeshSinghVerma/TicketBuddy/issues