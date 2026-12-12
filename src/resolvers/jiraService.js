import { asUser, route } from '@forge/api';

// Matches github.com/owner/repo inside any text (description, remote links, ...)
const GITHUB_REPO_REGEX = /github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#]|$)/i;

export function adfToText(adf) {
  if (!adf) return '';
  if (typeof adf === 'string') return adf;
  const parts = [];
  const walk = (node) => {
    if (!node) return;
    if (node.text) parts.push(node.text);
    if (Array.isArray(node.content)) node.content.forEach(walk);
  };
  walk(adf);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export function extractRepoUrl(text) {
  if (!text) return null;
  const m = String(text).match(GITHUB_REPO_REGEX);
  return m ? `https://github.com/${m[1]}/${m[2]}` : null;
}

function summarizeDevStatus(dev) {
  if (!dev) return null;
  const repositories = (dev.detail || [])
    .flatMap((d) => d.repositories || [])
    .map((r) => ({
      name: r.name,
      url: r.url,
      branches: (r.branches || []).map((b) => b.name),
      commits: (r.commits || []).map((c) => ({ id: c.id, message: c.message, author: c.author?.name })),
      pullRequests: (r.pullRequests || []).map((p) => ({
        id: p.id,
        title: p.title,
        state: p.state,
        url: p.url,
        branch: p.branch?.name,
      })),
    }));
  return { repositories };
}

// Reads the current Jira issue via the Jira REST API (Atlassian-native).
// Repo discovery comes from remote links / description — NOT from calling GitHub directly.
export async function getTicketContext(issueKey) {
  try {
    const encodedKey = encodeURIComponent(issueKey);
    const issueRes = await asUser().requestJira(
      route`/rest/api/3/issue/${encodedKey}?fields=summary,description,issuetype,status,priority,assignee,project,comment&expand=renderedFields`
    );
    if (!issueRes.ok) {
      return { error: `Could not read issue ${issueKey} (HTTP ${issueRes.status})` };
    }
    const issue = await issueRes.json();
    const fields = issue.fields || {};
    const renderedDescription = (issue.renderedFields?.description || '').replace(/<[^>]+>/g, ' ');
    const description = adfToText(fields.description) || renderedDescription;

    let comments = [];
    try {
      const cRes = await asUser().requestJira(
        route`/rest/api/3/issue/${encodedKey}/comment?maxResults=100&orderBy=-created`
      );
      if (cRes.ok) {
        const c = await cRes.json();
        comments = (c.comments || []).map((cm) => ({
          author: cm.author?.displayName,
          body: adfToText(cm.body) || (cm.renderedBody || '').replace(/<[^>]+>/g, ' '),
          created: cm.created,
        }));
      }
    } catch (e) {
      // comments are optional context
    }

    // Remote links are populated by the GitHub-for-Jira integration
    let remoteLinks = [];
    try {
      const rRes = await asUser().requestJira(route`/rest/api/3/issue/${encodedKey}/remotelink`);
      if (rRes.ok) remoteLinks = await rRes.json();
    } catch (e) {
      // remote links are optional context
    }
    const githubLinks = (Array.isArray(remoteLinks) ? remoteLinks : []).map((l) => l?.object?.url).filter((u) => u && /github\.com/i.test(u));

    const repoUrl = githubLinks[0] || extractRepoUrl(description) || null;

    // Branches / commits / PRs synced into Jira by the GitHub integration
    let devStatus = null;
    try {
      const dRes = await asUser().requestJira(route`/rest/dev-status/1.0/issue/summary?issueId=${issue.id}`);
      if (dRes.ok) devStatus = summarizeDevStatus(await dRes.json());
    } catch (e) {
      // dev-status may be unavailable — not fatal
    }

    return {
      issueKey,
      id: issue.id,
      summary: fields.summary,
      description,
      type: fields.issuetype?.name,
      status: fields.status?.name,
      priority: fields.priority?.name,
      assignee: fields.assignee?.displayName,
      projectKey: fields.project?.key,
      comments,
      remoteLinks,
      repoUrl,
      devStatus,
    };
  } catch (e) {
    return { error: `getTicketContext failed: ${e.message || String(e)}`, stack: e.stack };
  }
}

export function toAdf(text) {
  return {
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text: String(text || '') }] }],
  };
}

// Turns Tab 1 checklist steps into real Jira subtasks under the current issue.
export async function createSubtasks(issueKey, steps) {
  console.log('[createSubtasks] start', { issueKey, stepCount: steps?.length });
  const encodedKey = encodeURIComponent(issueKey);
  const issueRes = await asUser().requestJira(
    route`/rest/api/3/issue/${encodedKey}?fields=project,issuetype`
  );
  if (!issueRes.ok) {
    const err = `Could not read parent issue ${issueKey} (HTTP ${issueRes.status})`;
    console.error('[createSubtasks] parent issue read failed', err);
    return { error: err };
  }
  const issue = await issueRes.json();
  const projectKey = issue.fields?.project?.key;
  const parentIssueType = issue.fields?.issuetype?.name;
  console.log('[createSubtasks] parent issue', { projectKey, parentIssueType });

  // Check if Sub-task issue type exists in project
  let subtaskType = null;
  try {
    const typesRes = await asUser().requestJira(
      route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`
    );
    if (typesRes.ok) {
      const types = await typesRes.json();
      subtaskType = types.find((t) => t.name === 'Sub-task' || t.subtask === true);
      console.log('[createSubtasks] project issue types:', types.map(t => t.name));
    }
  } catch (e) {
    console.warn('[createSubtasks] could not fetch issue types:', e);
  }

  const created = [];
  const failed = [];
  for (const step of steps || []) {
    const title = typeof step === 'string' ? step : step.title;
    try {
      const payload = {
        fields: {
          project: { key: projectKey },
          parent: { key: issueKey },
          summary: String(title || 'Step').slice(0, 255),
          description: toAdf(typeof step === 'string' ? step : step.explanation || ''),
          issuetype: { name: 'Sub-task' },
        },
      };
      console.log('[createSubtasks] creating subtask', { title, payloadFields: payload.fields });
      const res = await asUser().requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      console.log('[createSubtasks] response', { status: res.status, ok: res.ok });
      if (res.ok) {
        const body = await res.json();
        created.push({ key: body.key, summary: title });
      } else {
        const errBody = await res.text().catch(() => '');
        failed.push({ title, status: res.status, body: errBody.slice(0, 300) });
      }
    } catch (e) {
      failed.push({ title, error: String(e) });
    }
  }
  console.log('[createSubtasks] done', { created: created.length, failed: failed.length, failedDetails: failed });
  return { created, failed };
}
