// One-click demo data for the BookReads "Fix broken deployment" scenario.
// Used by the "Load Sample BookReads Files" button in Tab 2 (Preparation).

export const bookReadsSample = {
  repoUrl: 'https://github.com/umeshSinghVerma/BookReads',
  scenario: 'Fix broken deployment — BookReads staging deploy fails after the last merge',

  // Sample "codebase map" (in the live app this comes from the Atlassian/GitHub
  // connection via Jira remote links + dev-status + Teamwork Graph; the sample
  // stands in so the demo works with one click).
  fileMap: [
    { path: '.github/workflows/deploy.yml', oneLiner: 'The CI pipeline that builds and ships BookReads to staging — most likely place the break came from.', hint: 'Check the steps after "build": is a secret or env var missing?' },
    { path: 'config/deploy.yml', oneLiner: 'Deployment settings: environment variables, service name, health-check URL.', hint: 'Compare the staging block with the production block.' },
    { path: 'src/app.js', oneLiner: 'The main entry point — starts the web server and wires all routes together.', hint: 'Look at how the server reads config at startup.' },
    { path: 'src/db/connection.js', oneLiner: 'Opens the database connection using environment variables.', hint: 'If DATABASE_URL is wrong, the app crashes on boot — that is the classic broken deploy.' },
    { path: 'package.json', oneLiner: 'Lists dependencies and the exact commands CI runs (build, start).', hint: 'Check the "start" script matches what the deploy config expects.' },
    { path: 'src/routes/books.js', oneLiner: 'All the /books endpoints — reading, adding and updating books.', hint: 'Only touch this if the deploy error mentions routing.' },
    { path: 'src/auth/session.js', oneLiner: 'Login sessions and cookies. DO NOT TOUCH while debugging deploys.', hint: 'Seniors warned about this file — changes here break every logged-in user.' },
    { path: 'src/services/notify.js', oneLiner: 'Sends email/push notifications when a book is added.', hint: 'Not related to the deploy failure.' },
  ],

  meetingTranscript: `Priya: Okay, quick sync on BOOK-1 — the staging deploy of BookReads has been failing since yesterday's merge. Anyone looked yet?
Rahul: I checked the pipeline logs. The build step passes, but the deploy step fails right after "build" in .github/workflows/deploy.yml.
Priya: So it is not a code compile error. It fails when it tries to push to staging. What does the error say exactly?
Sana: "Error: secret DATABASE_URL is not set". I think the deploy job lost access to the staging secrets after the repo was moved.
Arjun: Right — the workflow reads DATABASE_URL and SESSION_SECRET from GitHub secrets, and the staging environment no longer has them configured.
Priya: Got it. So the fix is in config/deploy.yml and the workflow file — add the missing env vars mapping. Do not change src/db/connection.js, the code there is fine; the env var is just missing at deploy time.
Rahul: Also the health check is hitting the wrong URL — config/deploy.yml has healthcheck_url pointing to /api/health but the app serves /healthz now. That mismatch makes the deploy look "failed" even when the app is up.
Sana: Warning for whoever picks this up: do NOT touch src/auth/session.js. Last time someone "fixed" a session bug there it logged out every user and we had to rollback.
Arjun: And please do not edit the production block in config/deploy.yml — only staging. A careless edit there takes down prod.
Priya: Plan: 1) add DATABASE_URL + SESSION_SECRET to the staging env mapping in the workflow, 2) fix healthcheck_url in config/deploy.yml staging block, 3) redeploy and watch the canary, 4) smoke test /healthz and one /books call. Then we merge.
Rahul: One more thing — run a smoke test after deploy, not just watch CI go green. Last regression slipped through because everyone assumed green CI meant healthy.
Priya: Agreed. Jargon quick recap for the new folks: CI is the automated pipeline that builds and tests code; a canary is rolling the change out to a tiny bit of traffic first; a rollback means going back to the last working version.`,

  slackMessages: `priya — 9:02 AM
BOOK-1 update: staging deploy still red. It fails in the deploy step, not the build step. Anyone?

rahul — 9:05 AM
Error from CI: "secret DATABASE_URL is not set". Workflow .github/workflows/deploy.yml reads staging secrets that are not configured anymore.

sana — 9:07 AM
Also healthcheck_url in config/deploy.yml (staging block) points to /api/health but app now serves /healthz — so even a good deploy shows as failed

arjun — 9:10 AM
⚠️ do NOT touch src/auth/session.js while fixing this. changes there log out all users. and do not edit the production block in config/deploy.yml

priya — 9:12 AM
Fix list: 1) wire DATABASE_URL + SESSION_SECRET into staging env in the workflow 2) fix healthcheck_url to /healthz in staging block only 3) redeploy 4) smoke test /healthz and GET /books
priya — 9:13 AM
reminder: green CI is not enough — do a smoke test before calling it done. last regression got in exactly because of that`,
};
