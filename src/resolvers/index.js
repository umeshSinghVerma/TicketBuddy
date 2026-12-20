import Resolver from '@forge/resolver';
import { getTicketContext, createSubtasks } from './jiraService';
import { getCodebaseContext } from './graphService';
import { analyzeTab1Part1, analyzeTab1Part2, extractChunkNotes, analyzeTab2Part1, analyzeTab2Part2 } from './aiService';
import { saveContext, loadContext, saveAnalysis, loadAnalysis } from './storeService';

// Note: analyzeTab1Only was removed - frontend now chains Part 1 → Part 2 via mode 'tab1-part1' and 'tab1-part2'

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

// Analysis modes, each a fast path that stays inside Forge's 25-second timeout:
// Tab 1 (fast path, Jira ticket only — fetched live):
//   'tab1-part1' -> Part 1 of two-part split (rules 1-4)
//   'tab1-part2' -> Part 2 of two-part split (rule 5), requires part1Text in payload
// Tab 2 (Map-Reduce over uploaded transcript/Slack text — NO Jira/GitHub round-trips;
//   ticket summary/description are passed by the panel, which loaded them on mount):
//   'tab2-extract' -> speaker-free factual notes for ONE chunk (Haiku). payload: { chunkText, sourceLabel, ticketSummary }. Returns { notes }.
//   'tab2-part1'   -> preparation guide Part 1 (rules 1-4, Markdown). payload: { ticketSummary, ticketDescription, extractedNotes }. NOT saved — returns immediately.
//   'tab2-part2'   -> preparation guide Part 2 (rule 5, continues Part 1). payload adds { part1Text }. NOT saved — returns immediately.
//   Persistence happens via the separate 'tab2-save' resolver below.
resolver.define('analyze', async (req) => {
  try {
    const issueKey = issueKeyOf(req);
    if (!issueKey) return { error: 'No issueKey available in this context.' };
    const p = req.payload || {};
    console.log('[analyze] start', { issueKey, mode: p.mode });

    // ---- TAB 2 MAP-REDUCE ----
    // Stage 1: compact notes for one chunk. Nothing persisted — the panel
    // holds the notes and sends back the combined set for synthesis.
    if (p.mode === 'tab2-extract') {
      const started = Date.now();
      const result = await extractChunkNotes({
        ticketSummary: p.ticketSummary || '',
        sourceLabel: p.sourceLabel || 'Conversation',
        chunkText: p.chunkText || '',
      });
      console.log('[analyze] tab2-extract done', { hasNotes: !!result?.notes, error: result?.error || '', elapsed_ms: Date.now() - started });
      return result;
    }

    // Stage 2: preparation guide Part 1 / Part 2 from combined notes.
    // NO KVS save here — the ~2s storage round-trip stays out of the 25s LLM
    // window; the panel persists the combined guide via the separate
    // 'tab2-save' resolver once Part 2 returns.
    if (p.mode === 'tab2-part1' || p.mode === 'tab2-part2') {
      const started = Date.now();
      const isPart1 = p.mode === 'tab2-part1';
      const result = isPart1
        ? await analyzeTab2Part1({
            ticketSummary: p.ticketSummary || '',
            ticketDescription: p.ticketDescription || '',
            extractedNotes: p.extractedNotes || '',
          })
        : await analyzeTab2Part2({
            ticketSummary: p.ticketSummary || '',
            ticketDescription: p.ticketDescription || '',
            extractedNotes: p.extractedNotes || '',
            part1Text: p.part1Text || '',
          });
      console.log('[analyze]', p.mode, 'done (no KVS save)', {
        elapsed_ms: Date.now() - started,
        error: result?.error || '',
        finish: result?.finishReason || '',
      });
      return result;
    }

    // ---- TAB 1 needs the live ticket from Jira ----
    const ticket = await getTicketContext(issueKey);
    console.log('[analyze] ticket ok', { summary: ticket?.summary, repoUrl: ticket?.repoUrl, hasError: !!ticket?.error });
    if (ticket?.error) return ticket;

    // PART 1: Rules 1-4, stopping at "both sides stuck"
    if (p.mode === 'tab1-part1') {
      console.log('[analyze] tab1-part1 fast path');
      const result = await analyzeTab1Part1(ticket);
      console.log('[analyze] done', { source: result?.source, hasPart1: !!result?.analysis?.tab1Part1Markdown });
      // Save Part 1 so we can chain Part 2 and so reload shows it
      await saveAnalysis(issueKey, { ...result, analysis: { tab1Markdown: result.analysis?.tab1Part1Markdown || '' } });
      return result;
    }

    // PART 2: Rule 5 only, continuing from Part 1
    if (p.mode === 'tab1-part2') {
      console.log('[analyze] tab1-part2 fast path');
      const part1Text = p.part1Text || '';
      const result = await analyzeTab1Part2(ticket, part1Text);
      console.log('[analyze] done', { source: result?.source, hasPart2: !!result?.analysis?.tab1Part2Markdown });
      // Append Part 2 to the saved analysis so reload shows full combined text
      const existing = await loadAnalysis(issueKey);
      const combined = (existing?.analysis?.tab1Markdown || '') + '\n\n' + (result.analysis?.tab1Part2Markdown || '');
      await saveAnalysis(issueKey, { ...result, analysis: { tab1Markdown: combined } });
      return result;
    }

    // No known mode — return a clear error instead of running a heavy path.
    return { error: `Unknown analyze mode: ${p.mode || '(none)'}` };
  } catch (e) {
    console.error('[analyze] FATAL', e);
    return { error: `Analyze failed: ${e.message || String(e)}`, stack: e.stack };
  }
});

// Lightweight persistence for the Tab 2 guide — runs AFTER both LLM calls so
// neither pays the ~2s KVS latency inside its 25s window.
resolver.define('tab2-save', async (req) => {
  const issueKey = issueKeyOf(req);
  if (!issueKey) return { error: 'No issueKey available in this context.' };
  try {
    const p = req.payload || {};
    const existing = await loadAnalysis(issueKey);
    const prev = existing?.analysis || {};
    // Fresh tab2 slice ONLY — Tab 1 fields stay intact via the prev spread,
    // and stale legacy keys (meetingStory, warnings, jargonDictionary,
    // actionItems) are deliberately dropped.
    const nextTab2 = {
      tab2Part1Markdown: String(p.tab2Part1Markdown || ''),
      tab2Part2Markdown: String(p.tab2Part2Markdown || ''),
    };
    await saveAnalysis(issueKey, {
      source: 'atlassian-ai',
      model: p.model || '',
      analysis: { ...prev, tab2: nextTab2 },
    });
    console.log('[analyze] tab2-save saved+merged', {
      keptTab1: !!(prev.tab1Markdown || prev.tab1),
      tab2Keys: Object.keys(nextTab2),
      droppedLegacyKeys: Object.keys(prev.tab2 || {}).filter((k) => !(k in nextTab2)),
    });
    return { saved: true };
  } catch (e) {
    console.error('[analyze] tab2-save failed', e);
    return { error: `Tab 2 save failed: ${e?.message || String(e)}` };
  }
});

resolver.define('saveContext', async (req) => saveContext(issueKeyOf(req), req.payload?.data || {}));
resolver.define('loadContext', async (req) => ({ context: await loadContext(issueKeyOf(req)) }));
resolver.define('saveAnalysis', async (req) => saveAnalysis(issueKeyOf(req), req.payload?.data || {}));
resolver.define('loadAnalysis', async (req) => ({ analysis: await loadAnalysis(issueKeyOf(req)) }));

export const handler = resolver.getDefinitions();