import { asApp } from '@forge/api';
import { parseRepoFromUrl, getGitHubContext } from './githubService';

export { parseRepoFromUrl };

// Codebase context = Teamwork Graph (Atlassian-native, best-effort) + the real
// file tree / key source files from the public GitHub API (egress in manifest).
// Any failure is non-fatal: the UI degrades to ticket text + Jira dev-status.
export async function getCodebaseContext(repoUrl, ticketContext) {
  try {
    const repo = parseRepoFromUrl(repoUrl);
    if (!repo) {
      return {
        repo: null,
        graph: null,
        github: null,
        fileMap: [],
        note: 'No GitHub repo URL found on this issue. Add a github.com link to the ticket or paste one in the panel.',
      };
    }

    let graph = null;
    let graphError = null;
    try {
      const query = `
        query SearchRepositories($cloudId: String!, $term: String!) {
          search(cloudId: $cloudId, term: $term, first: 5) {
            nodes {
              ari
              typename: __typename
            }
          }
        }
      `;
      const variables = { cloudId: undefined, term: `${repo.owner}/${repo.repo}` };
      const res = await asApp().requestTeamworkGraph(query, variables);
      if (res.ok) {
        graph = await res.json();
      } else {
        graphError = `Teamwork Graph HTTP ${res.status}`;
      }
    } catch (e) {
      graphError = String(e);
    }

    const github = await getGitHubContext(repo.url);

    return {
      repo,
      ticketDevStatus: ticketContext?.devStatus || null,
      graph,
      graphError,
      github,
      githubError: github?.ok ? null : (github?.error || 'GitHub read failed'),
      fileMap: Array.isArray(github?.fileMap) ? github.fileMap : [],
    };
  } catch (e) {
    return {
      repo: parseRepoFromUrl(repoUrl),
      graph: null,
      github: null,
      githubError: `getCodebaseContext failed: ${e.message || String(e)}`,
      fileMap: [],
    };
  }
}
