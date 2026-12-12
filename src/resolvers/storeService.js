import { kvs } from '@forge/kvs';

// Everything is persisted per issueKey (storage:app scope).
const CTX = (issueKey) => `context-${issueKey}`;
const ANALYSIS = (issueKey) => `analysis-${issueKey}`;

export async function saveContext(issueKey, data) {
  await kvs.set(CTX(issueKey), data);
  return { ok: true };
}

export async function loadContext(issueKey) {
  return (await kvs.get(CTX(issueKey))) || null;
}

export async function saveAnalysis(issueKey, data) {
  await kvs.set(ANALYSIS(issueKey), data);
  return { ok: true };
}

export async function loadAnalysis(issueKey) {
  return (await kvs.get(ANALYSIS(issueKey))) || null;
}
