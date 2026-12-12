import { fetch as forgeFetch, route } from '@forge/api';
import { kvs } from '@forge/kvs';

// ---------------------------------------------------------------------------
// GitHub read access (Option A, user decision 2026-12-12).
// Atlassian-native sources (Jira remote links, dev-status, Teamwork Graph)
// still give us the repo URL + synced metadata. This module adds *read-only*
// calls to the public GitHub API so the AI gets the real file tree and a
// handful of key source files. Egress is declared in manifest.yml.
// Results are cached in KVS for 10 minutes to stay under the unauthenticated
// rate limit (60 req/hr). Everything here fails soft — it never throws.
// ---------------------------------------------------------------------------

const CACHE_TTL_MS = 60 * 1000; // 1 min for debugging
const MAX_KEY_FILES = 10;
const MAX_FILE_CHARS = 20000;
const MAX_FILE_BYTES = 120000; // skip huge files entirely
const USER_AGENT = 'TicketBuddy/1.0 (Atlassian Forge app)';

export function parseRepoFromUrl(url) {
  const m = String(url || '').match(
    /github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[/?#]|$)/i
  );
  if (!m) return null;
  return { owner: m[1], repo: m[2], url: `https://github.com/${m[1]}/${m[2]}` };
}

function ghRoute(path) {
  // Forge requires external URLs to be wrapped in the route tagged template literal
  return route`${path}`;
}

async function ghJson(url) {
  const res = await forgeFetch(ghRoute(url), {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' },
  });
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.text()).slice(0, 200); } catch (e) { /* ignore */ }
    throw new Error(`GitHub API HTTP ${res.status} ${detail}`);
  }
  return res.json();
}

async function ghRawText(url) {
  const res = await forgeFetch(ghRoute(url), { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`raw.githubusercontent.com HTTP ${res.status}`);
  return res.text();
}

const IGNORE_PATH = /(^|\/)(node_modules|dist|build|coverage|\.next|\.nuxt|out|vendor|__pycache__|\.git)(\/|$)/i;
const LOCK_FILE = /(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock|Gemfile\.lock|Cargo\.lock|poetry\.lock)$/i;
const BINARY_EXT = /\.(png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|eot|mp4|webm|mov|zip|gz|tar|jar|class|pdf|psd|db|sqlite)$/i;
const SOURCE_EXT = /\.(js|jsx|ts|tsx|mjs|cjs|py|rb|go|rs|java|kt|cs|php|sh|bash|yml|yaml|json|toml|ini|env|md|sql|graphql|gql|css|scss|html|vue|svelte|env\.example)$/i;

// Priority order for the "key files" the AI should see. Lower index wins;
// ties break towards shallower paths, then alphabetical.
const PRIORITY = [
  /^package\.json$/i,
  /^readme(\..*)?$/i,
  /^(src\/)?(app|server|main|index)\.[jt]sx?$/i,
  /^\.github\/workflows\/[^/]+\.ya?ml$/i,
  /^(config|deploy)[/-].*\.(ya?ml|json|toml|env\.example)$/i,
  /^(dockerfile|makefile|fly\.toml|railway\.json|vercel\.json|Procfile)$/i,
  /^src\//i,
  /^[^/]+\.(js|ts|py|rb|go)$/i,
];

function scorePath(path) {
  if (IGNORE_PATH.test(path) || LOCK_FILE.test(path) || BINARY_EXT.test(path) || !SOURCE_EXT.test(path)) return null;
  const idx = PRIORITY.findIndex((re) => re.test(path));
  return { idx: idx === -1 ? PRIORITY.length : idx, depth: path.split('/').length };
}

export async function getGitHubContext(repoUrl) {
  const repo = parseRepoFromUrl(repoUrl);
  if (!repo) return { ok: false, error: 'Not a github.com URL', repo: null };

  const cacheKey = `github-${repo.owner}/${repo.repo}`;
  try {
    const cached = await kvs.get(cacheKey);
    const fetchedAt = cached && cached.fetchedAt ? new Date(cached.fetchedAt).getTime() : 0;
    if (cached && fetchedAt && Date.now() - fetchedAt < CACHE_TTL_MS) {
      return { ...cached, fromCache: true };
    }
  } catch (e) {
    // cache is best-effort only
  }

  try {
    console.log('[GitHub] fetching repo info', repo);
    const infoRes = await forgeFetch(
      route`https://api.github.com/repos/${repo.owner}/${repo.repo}`,
      { headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' } }
    );
    console.log('[GitHub] repo info response', infoRes.status, infoRes.ok);
    if (!infoRes.ok) {
      const text = await infoRes.text().catch(() => '');
      throw new Error(`GitHub API HTTP ${infoRes.status} ${text.slice(0, 200)}`);
    }
    const info = await infoRes.json();
    const branch = info.default_branch || 'main';

    console.log('[GitHub] fetching tree', { owner: repo.owner, repo: repo.repo, branch });
    const treeRes = await forgeFetch(
      route`https://api.github.com/repos/${repo.owner}/${repo.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      { headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' } }
    );
    console.log('[GitHub] tree response', treeRes.status, treeRes.ok);
    if (!treeRes.ok) {
      const text = await treeRes.text().catch(() => '');
      throw new Error(`GitHub tree API HTTP ${treeRes.status} ${text.slice(0, 200)}`);
    }
    const treeResJson = await treeRes.json();
    const blobs = (treeResJson.tree || []).filter((t) => t.type === 'blob' && t.path);

    const selected = blobs
      .map((b) => ({ path: b.path, size: b.size || 0, score: scorePath(b.path) }))
      .filter((b) => b.score !== null)
      .sort((a, b) => a.score.idx - b.score.idx || a.score.depth - b.score.depth || a.path.localeCompare(b.path))
      .slice(0, MAX_KEY_FILES);

    const fileMap = [];
    for (const f of selected) {
      if (f.size > MAX_FILE_BYTES) {
        fileMap.push({ path: f.path, size: f.size, content: '', skipped: 'file too large to inline' });
        continue;
      }
      try {
        const rawUrl =
          `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/` +
          `${encodeURIComponent(branch)}/${f.path.split('/').map(encodeURIComponent).join('/')}`;
        console.log('[GitHub] fetching raw file', rawUrl);
        const rawRes = await forgeFetch(route`${rawUrl}`, { headers: { 'User-Agent': USER_AGENT } });
        console.log('[GitHub] raw file response', rawRes.status, rawRes.ok);
        if (!rawRes.ok) throw new Error(`raw.githubusercontent.com HTTP ${rawRes.status}`);
        const content = await rawRes.text();
        fileMap.push({ path: f.path, size: f.size, content: content.slice(0, MAX_FILE_CHARS) });
      } catch (e) {
        fileMap.push({ path: f.path, size: f.size, content: '', error: String(e && e.message || e) });
      }
    }

    const result = {
      ok: true,
      owner: repo.owner,
      repo: repo.repo,
      url: repo.url,
      defaultBranch: branch,
      description: info.description || '',
      language: info.language || '',
      topics: info.topics || [],
      private: !!info.private,
      totalFiles: blobs.length,
      treeTruncated: !!treeResJson.truncated,
      selectedFiles: selected.map((f) => f.path),
      fileMap,
      fetchedAt: new Date().toISOString(),
    };
    try { await kvs.set(cacheKey, result); } catch (e) { /* best-effort */ }
    return result;
  } catch (e) {
    console.error('[GitHub] getGitHubContext failed', e);
    return { ok: false, error: String(e && e.message || e), repo };
  }
}
