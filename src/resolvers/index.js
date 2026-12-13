import Resolver from '@forge/resolver';
import { getTicketContext, createSubtasks } from './jiraService';
import { getCodebaseContext } from './graphService';
import { analyzeContext, analyzeTab1Only } from './aiService';
import { saveContext, loadContext, saveAnalysis, loadAnalysis } from './storeService';

const resolver = new Resolver();

// The issue panel sends issueKey in the payload; fall back to the extension context.
const issueKeyOf = (req) =>
  req.payload?.issueKey ||
  req.context?.extension?.issueKey ||
  req.context?.issueKey ||
  req.context?.extension?.issue?.key;

resolver.define('getTicketContext', async (req) => {
  const issueKey = issueKeyOf(req);
  if (!issueKey) return { error: 'No issueKey available in this context.' };
  return getTicketContext(issueKey);
});

resolver.define('getCodebaseContext', async (req) => {
  const issueKey = issueKeyOf(req);
  const ticket = issueKey ? await getTicketContext(issueKey) : null;
  const repoUrl = req.payload?.repoUrl || ticket?.repoUrl;
  return getCodebaseContext(repoUrl, ticket);
});

resolver.define('createSubtasks', async (req) => {
  const issueKey = issueKeyOf(req);
  if (!issueKey) return { error: 'No issueKey available in this context.' };
  return createSubtasks(issueKey, req.payload?.steps || []);
});

// Combines ticket + codebase + uploaded meeting/slack, persists per issueKey,
// and produces the Tab 1 / Tab 2 analysis.
// mode: 'tab1' -> fast path, only Jira ticket (summary + description), no GitHub/meeting/slack
resolver.define('analyze', async (req) => {
  try {
    const issueKey = issueKeyOf(req);
    if (!issueKey) return { error: 'No issueKey available in this context.' };
    const p = req.payload || {};
    console.log('[analyze] start', { issueKey, repoUrl: p.repoUrl, mode: p.mode });

    const ticket = await getTicketContext(issueKey);
    console.log('[analyze] ticket ok', { summary: ticket?.summary, repoUrl: ticket?.repoUrl, hasError: !!ticket?.error });
    if (ticket?.error) return ticket;

    // Fast path for Simplify Ticket (tab1 only) - NO GitHub fetching
    if (p.mode === 'tab1') {
      console.log('[analyze] tab1-only fast path');
      const result = await analyzeTab1Only(ticket);
      console.log('[analyze] done', { source: result?.source, hasTab1: !!result?.analysis?.tab1 });
      await saveAnalysis(issueKey, result);
      return result;
    }

    // Full path for Preparation tab (tab1 + tab2)
    const codebase = await getCodebaseContext(p.repoUrl || ticket?.repoUrl, ticket);
    console.log('[analyze] codebase ok', { hasFileMap: !!codebase?.fileMap, fileCount: codebase?.fileMap?.length, githubOk: codebase?.github?.ok });
    if (p.fileMap) codebase.fileMap = p.fileMap;

    const context = {
      ticket,
      codebase,
      meeting: p.meeting || '',
      slack: p.slack || '',
      savedAt: new Date().toISOString(),
    };
    await saveContext(issueKey, context);

    const result = await analyzeContext({
      ticket,
      codebase,
      meeting: context.meeting,
      slack: context.slack,
    });
    console.log('[analyze] done', { source: result?.source, hasTab1: !!result?.analysis?.tab1, hasTab2: !!result?.analysis?.tab2 });
    await saveAnalysis(issueKey, result);
    return result;
  } catch (e) {
    console.error('[analyze] FATAL', e);
    return { error: `Analyze failed: ${e.message || String(e)}`, stack: e.stack };
  }
});

resolver.define('saveContext', async (req) => saveContext(issueKeyOf(req), req.payload?.data || {}));
resolver.define('loadContext', async (req) => ({ context: await loadContext(issueKeyOf(req)) }));
resolver.define('saveAnalysis', async (req) => saveAnalysis(issueKeyOf(req), req.payload?.data || {}));
resolver.define('loadAnalysis', async (req) => ({ analysis: await loadAnalysis(issueKeyOf(req)) }));

export const handler = resolver.getDefinitions();