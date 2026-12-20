import { asUser, route } from '@forge/api';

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

// ---------------------------------------------------------------------------
// GitHub repo URL detection — works on raw ADF (or a plain string), collecting
// URLs from all three places they can live: plain text nodes, `link` marks
// (mark.attrs.href), and card nodes (inlineCard/blockCard/embedCard, attrs.url).
// ---------------------------------------------------------------------------

// Matches a github.com/owner/repo URL anywhere inside a line; trailing
// punctuation is cleaned separately so dots inside real repo names survive.
const GITHUB_URL_REGEX = /https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/gi;
const REPO_NAME_CLEANUP = (name) => name.replace(/[.,;:!?)>\]]+$/, '').replace(/\.git$/i, '');

// github.com paths that are NOT repo pages
const NON_REPO_FIRST_SEGMENTS = new Set([
  'orgs', 'organizations', 'settings', 'account', 'features', 'topics', 'collections',
  'events', 'sponsors', 'customer-stories', 'security', 'about', 'pricing',
  'notifications', 'login', 'signup', 'join', 'search', 'explore', 'mobile', 'teams',
]);
// github.com/owner/repo/<segment> sub-pages — a URL followed by one is not the repo root
const REPO_SUBPAGE_REGEX = /^\s*\/(issues?|pulls?|commit|commits|releases?|wiki|actions|projects|packages|discussions|advisories|graphs?|tree|blob|blame|find|new|edit|delete|settings|stargazers|forks?|watchers|labels?|milestones?|compare|tags|stars?)(\/|\?|#|\s|$)/i;

// ADF block types that end a "line" (so labels like "Repo Link:" stay on the
// same line as the URL next to them).
const LINE_BREAK_TYPES = new Set([
  'paragraph', 'heading', 'listItem', 'blockquote', 'codeBlock', 'rule',
  'mediaSingle', 'media', 'hardBreak', 'tableRow',
]);

// Flatten ADF into plain-text lines. Text nodes contribute visible text;
// link-mark hrefs and card URLs are appended right at their position so the
// surrounding line context survives. urlSources maps each URL to where it came
// from ('link' | 'inlineCard' | 'blockCard' | 'embedCard'); anything matched
// straight from visible text is 'text'. Handles both ADF objects and strings.
function adfToUrlLines(adf) {
  const lines = [];
  const urlSources = new Map();
  let cur = [];
  const flush = () => {
    const s = cur.join('').replace(/\s+/g, ' ').trim();
    if (s) lines.push(s);
    cur = [];
  };
  const walk = (node) => {
    if (!node) return;
    if (node.type === 'text' && typeof node.text === 'string') {
      cur.push(node.text);
      const link = (Array.isArray(node.marks) ? node.marks : []).find((m) => m && m.type === 'link' && m.attrs?.href);
      if (link) {
        cur.push(' ', link.attrs.href);
        urlSources.set(link.attrs.href, 'link');
      }
      return;
    }
    if (node.type === 'inlineCard' || node.type === 'blockCard' || node.type === 'embedCard') {
      if (node.attrs?.url) {
        cur.push(' ', node.attrs.url);
        urlSources.set(node.attrs.url, node.type);
      }
      return;
    }
    if (LINE_BREAK_TYPES.has(node.type)) flush();
    if (Array.isArray(node.content)) node.content.forEach(walk);
    if (LINE_BREAK_TYPES.has(node.type)) flush();
  };

  if (typeof adf === 'string') {
    String(adf).split(/\r?\n/).forEach((l) => {
      const s = l.trim();
      if (s) lines.push(s);
    });
  } else {
    walk(adf);
    flush();
  }
  return { lines, urlSources };
}

// Finds the best GitHub repo URL in a ticket description (ADF or string).
// Priority: (1) a URL on a line labeled "repo link/repo/repository/github",
// (2) a root repo URL (not followed by /issues, /pull, ...), (3) first found.
// Returns null or { url, source, priority, candidateCount }.
export function findRepoUrl(description) {
  if (!description) return null;
  const { lines, urlSources } = adfToUrlLines(description);
  const candidates = [];

  lines.forEach((line) => {
    const labeled = /\b(repo(?:sitory)?(?:\s+link)?|github)\b\s*[:\-]/i.test(line);
    GITHUB_URL_REGEX.lastIndex = 0;
    let m;
    while ((m = GITHUB_URL_REGEX.exec(line)) !== null) {
      const rawOwner = m[1];
      const rawRepo = m[2];
      const owner = REPO_NAME_CLEANUP(rawOwner);
      const repo = REPO_NAME_CLEANUP(rawRepo);
      if (!owner || !repo) continue;
      if (NON_REPO_FIRST_SEGMENTS.has(owner.toLowerCase())) continue;
      const url = `https://github.com/${owner}/${repo}`;
      const rest = line.slice(m.index + m[0].length);
      const isSubPage = REPO_SUBPAGE_REGEX.test(rest);
      const existing = candidates.find((c) => c.url === url);
      if (existing) {
        // Same repo seen again — merge the BETTER priority attributes so a
        // labeled/root occurrence isn't lost behind an earlier sub-page link.
        existing.labeled = existing.labeled || labeled;
        existing.isSubPage = existing.isSubPage && isSubPage;
        continue;
      }

      // Where did this URL physically come from?
      let source = 'text';
      for (const [knownUrl, src] of urlSources) {
        if (knownUrl.includes(m[0]) || m[0].includes(knownUrl)) { source = src; break; }
      }
      candidates.push({ url, source, labeled, isSubPage });
    }
  });

  if (!candidates.length) return null;
  const labeled = candidates.find((c) => c.labeled);
  const root = candidates.find((c) => !c.isSubPage);
  const best = labeled || root || candidates[0];
  return {
    url: best.url,
    source: best.source,
    priority: labeled ? 'labeled-line' : root ? 'root-url' : 'first-found',
    candidateCount: candidates.length,
  };
}

// Back-compat wrapper: returns just the normalized URL string or null.
export function extractRepoUrl(description) {
  return findRepoUrl(description)?.url || null;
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
    // Detect repo URL from the RAW ADF (incl. link marks + card nodes), not the
    // flattened text — cards carry attrs.url and would be lost in adfToText.
    const repoDetection = findRepoUrl(fields.description || description);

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

    const repoUrl = githubLinks[0] || repoDetection?.url || null;
    console.log('[getTicketContext] repo detection', {
      issueKey,
      candidates: repoDetection?.candidateCount ?? 0,
      source: repoUrl === githubLinks[0] && githubLinks[0] ? 'remoteLink' : repoDetection?.source || 'none',
      priority: repoUrl === githubLinks[0] && githubLinks[0] ? 'remoteLink' : repoDetection?.priority || 'none',
      repoUrl,
    });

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
