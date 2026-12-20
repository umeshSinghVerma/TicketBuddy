import { chat, list } from '@forge/llm';
import {
  SIMPLIFY_PART1_SYSTEM_PROMPT,
  SIMPLIFY_PART2_SYSTEM_PROMPT,
  buildPart1Prompt,
  buildPart2Prompt,
  stripMarkdownFences,
} from '../prompts/simplifyTicket';
import {
  EXTRACT_SYSTEM_PROMPT,
  PREP_PART1_SYSTEM_PROMPT,
  PREP_PART2_SYSTEM_PROMPT,
  buildExtractPrompt,
  buildPrepPart1Prompt,
  buildPrepPart2Prompt,
} from '../prompts/preparation';

// ---------------------------------------------------------------------------
// TicketBuddy analysis service
//   Tab 1 (Simplify Ticket): two-part Markdown split (rules 1-4, then rule 5)
//   Tab 2 (Preparation): frontend-chained Map-Reduce over uploaded
//     transcript/Slack text — tab2-extract (per chunk, speaker-free notes)
//     -> tab2-part1 / tab2-part2 (flowing Markdown guide). Fast modes stay
//     inside Forge's 25s.
//
// Tab 2 NO LONGER has a fake-data fallback: failed calls return a clear
// `{ error }` so the panel shows an honest message instead of invented data.
// ---------------------------------------------------------------------------

// Opus 4.8 for Tab 1 two-part split (no temperature/top_p supported)
const PART1_MODEL = 'claude-opus-4-8';

async function pickPart1Model() {
  try {
    const res = await list();
    console.debug('[aiService] available models for tab1:', res?.models?.map((m) => m.model));
    // Prefer Opus 4.8
    const preferred = (res.models || []).find(
      (m) => m.model === 'claude-opus-4-8'
    );
    if (preferred?.model) {
      console.debug('[aiService] pickPart1Model selected:', preferred.model);
      return preferred.model;
    }
    // Fallback to any active opus model
    const activeOpus = (res.models || []).find((m) => m.status === 'active' && m.model.includes('opus'));
    if (activeOpus?.model) {
      console.debug('[aiService] pickPart1Model selected:', activeOpus.model);
      return activeOpus.model;
    }
    // Last resort: any active model
    const activeModel = (res.models || []).find((m) => m.status === 'active');
    if (activeModel?.model) {
      console.debug('[aiService] pickPart1Model selected (last resort):', activeModel.model);
      return activeModel.model;
    }
    console.debug('[aiService] pickPart1Model selected (default):', PART1_MODEL);
    return PART1_MODEL;
  } catch (e) {
    console.warn('[aiService] pickPart1Model list() failed, using default:', e);
    console.debug('[aiService] pickPart1Model selected (error fallback):', PART1_MODEL);
    return PART1_MODEL;
  }
}

// ---------------- Tab 2 models — cached list() (once per warm container) ----

let modelListPromise = null;
function getCachedModels() {
  if (!modelListPromise) {
    modelListPromise = list()
      .then((res) => res?.models || [])
      .catch((e) => {
        console.warn('[aiService] list() failed, falling back to default model names:', e);
        return [];
      });
  }
  return modelListPromise;
}

// Pick the first supported candidate; else any active model in the same family;
// else the first candidate (chat() will surface a clear error if it's invalid).
async function pickModelFrom(candidates) {
  const models = await getCachedModels();
  for (const name of candidates) {
    const hit = models.find((m) => m.model === name && (!m.status || m.status === 'active'));
    if (hit?.model) return hit.model;
  }
  const family = String(candidates[0]).split('-')[1]; // 'haiku' | 'sonnet'
  const anyActive = models.find((m) => m.status === 'active' && m.model.includes(family));
  if (anyActive?.model) return anyActive.model;
  return candidates[0];
}

function joinContent(content) {
  return (Array.isArray(content) ? content : []).map((c) => c?.text || '').join('\n');
}

// ------------------------- shared fallback pieces -------------------------

const ANALOGIES = [
  [/\bdeploy|deployment|release|pipeline|ci\b/i, 'Think of a deployment like mailing a package: if the packing step (build) fails, the package never leaves the warehouse — the users never get the new version.'],
  [/\blogin|auth|session|token|password/i, 'Think of login like a bouncer with a guest list: if the list (session store) is out of sync, a guest who should be on it gets turned away at the door.'],
  [/\bdatabase|query|sql|db\b/i, 'Think of a database like a filing cabinet: if the index card (query) points to the wrong drawer, you read the wrong file.'],
  [/\bapi|endpoint|request|timeout/i, 'Think of an API like a waiter in a restaurant: if the kitchen (backend) is slow, the waiter (API) gives up and you get no food (no response) — a timeout.'],
];

// ------------------------- Tab 2 Map-Reduce (fast modes) -------------------------

function tab2Error(stage, e) {
  console.error(`[aiService] ${stage} failed:`, e);
  return { error: `Tab 2 ${stage} failed: ${e?.message || String(e)}` };
}

// Shared diagnostics for Tab 2 calls. @forge/llm v1.1.1 typings: request has
// NO `thinking` option (cannot disable extended thinking) and the response's
// `usage` is an optional field; content parts are text-only in the types, so
// any block types beyond 'text' are surfaced here for visibility.
function logLlmDiagnostics(stage, { model, elapsedMs, res }) {
  const choice = res?.choices?.[0];
  const finishReason = choice?.finish_reason || choice?.stop_reason || 'n/a';
  const content = choice?.message?.content;
  const blocks = Array.isArray(content) ? content : [];
  const blockTypes = blocks.length
    ? blocks.map((b) => b?.type || 'unknown').join('+')
    : `single:${typeof content}`;
  const rawChars = joinContent(content).length;
  const u = res?.usage;
  const usage = u
    ? `in=${u.input_tokens ?? '?'} out=${u.output_tokens ?? '?'} total=${u.total_tokens ?? '?'}`
    : 'not-reported';
  console.log(`[${stage}] model=${model} finish=${finishReason} elapsed_ms=${elapsedMs} rawChars=${rawChars} blocks=[${blockTypes}] usage=${usage}`);
  return { finishReason, text: joinContent(content) };
}

// Stage 1 — compact notes for ONE chunk (Haiku, max_completion_tokens 2500 —
// raised because extended thinking cannot be disabled in @forge/llm and may
// consume part of the completion budget)
export async function extractChunkNotes({ ticketSummary, sourceLabel, chunkText }) {
  const started = Date.now();
  try {
    const model = await pickModelFrom(['claude-haiku-5-5', 'claude-haiku-4-5-20251001']);
    const res = await chat({
      model,
      max_completion_tokens: 2500,
      messages: [
        { role: 'system', content: [{ type: 'text', text: EXTRACT_SYSTEM_PROMPT }] },
        { role: 'user', content: [{ type: 'text', text: buildExtractPrompt({ summary: ticketSummary, chunkLabel: sourceLabel, chunkText }) }] },
      ],
    });
    const elapsedMs = Date.now() - started;
    const { text: raw } = logLlmDiagnostics('tab2-extract', { model, elapsedMs, res });
    const text = raw.trim();
    if (!text) return { error: 'Tab 2 extraction returned empty notes — please try again.' };
    return { notes: text, model, elapsedMs };
  } catch (e) {
    return tab2Error('extraction', e);
  }
}

// Stage 2a — Part 1 of the preparation guide: rules 1-4, flowing Markdown
// (Sonnet 4.6 — faster wall-clock than sonnet-5-5 within Forge's 25s,
// max_completion_tokens 3000). No temperature/top_p (SDK passes them through
// but the models here ignore/penalize nondeterminism for structured Markdown).
export async function analyzeTab2Part1({ ticketSummary, ticketDescription, extractedNotes }) {
  const started = Date.now();
  if (!String(extractedNotes || '').trim()) {
    return { error: 'Tab 2 Part 1 has no extracted notes to build from.' };
  }
  try {
    const model = await pickModelFrom(['claude-sonnet-4-6']);
    const res = await chat({
      model,
      max_completion_tokens: 3000,
      messages: [
        { role: 'system', content: [{ type: 'text', text: PREP_PART1_SYSTEM_PROMPT }] },
        { role: 'user', content: [{ type: 'text', text: buildPrepPart1Prompt({ summary: ticketSummary, description: ticketDescription, extractedNotes }) }] },
      ],
    });
    const elapsedMs = Date.now() - started;
    const { finishReason, text } = logLlmDiagnostics('tab2-part1', { model, elapsedMs, res });
    if (finishReason !== 'end_turn' && finishReason !== 'stop') {
      console.warn(`[tab2-part1] finish_reason=${finishReason} (likely truncated) — raw tail:`, text.slice(-150));
    }
    const markdown = stripMarkdownFences(text).trim();
    if (!markdown) return { error: 'Tab 2 Part 1 returned empty text — please try again.' };
    return { source: 'atlassian-ai', model, elapsedMs, finishReason, text: markdown, analysis: { tab2Part1Markdown: markdown } };
  } catch (e) {
    return tab2Error('tab2 part 1', e);
  }
}

// Stage 2b — Part 2 of the preparation guide: rule 5 only, continuing
// seamlessly from Part 1 (Sonnet 4.6, max_completion_tokens 2800).
export async function analyzeTab2Part2({ ticketSummary, ticketDescription, extractedNotes, part1Text }) {
  const started = Date.now();
  if (!String(extractedNotes || '').trim() || !String(part1Text || '').trim()) {
    return { error: 'Tab 2 Part 2 needs both the extracted notes and Part 1 text.' };
  }
  try {
    const model = await pickModelFrom(['claude-sonnet-4-6']);
    const res = await chat({
      model,
      max_completion_tokens: 2800,
      messages: [
        { role: 'system', content: [{ type: 'text', text: PREP_PART2_SYSTEM_PROMPT }] },
        { role: 'user', content: [{ type: 'text', text: buildPrepPart2Prompt({ summary: ticketSummary, description: ticketDescription, extractedNotes, part1Text }) }] },
      ],
    });
    const elapsedMs = Date.now() - started;
    const { finishReason, text } = logLlmDiagnostics('tab2-part2', { model, elapsedMs, res });
    if (finishReason !== 'end_turn' && finishReason !== 'stop') {
      console.warn(`[tab2-part2] finish_reason=${finishReason} (likely truncated) — raw tail:`, text.slice(-150));
    }
    const markdown = stripMarkdownFences(text).trim();
    if (!markdown) return { error: 'Tab 2 Part 2 returned empty text — please try again.' };
    return { source: 'atlassian-ai', model, elapsedMs, finishReason, text: markdown, analysis: { tab2Part2Markdown: markdown } };
  } catch (e) {
    return tab2Error('tab2 part 2', e);
  }
}

// --------------------------------- tab1-only fast path ------------------------------------

// Deterministic fallback for tab1-only (summary + description only) — returns Markdown string
function templateTab1OnlyMarkdown({ ticket }) {
  const safeTicket = ticket || {};
  const summary = safeTicket?.summary || 'this issue';
  const description = safeTicket?.description || '';
  const summaryText = [summary, description].filter(Boolean).join(' — ');
  const firstSentences = description.split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 2).join(' ');
  const analogy = (ANALOGIES.find(([re]) => re.test(summaryText + ' ' + description)) || [null, 'Think of the system like a chain of dominoes: one wrong piece tips the next one, and the visible bug is usually a few steps downstream from the real cause.'])[1];

  // Infer file paths from ticket description if any are mentioned
  const filePathMatches = description.match(/([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+(?:\.[a-zA-Z0-9]+)?)/g) || [];
  const uniquePaths = [...new Set(filePathMatches)].slice(0, 5);

  let md = '';
  md += `## In one sentence\n\n`;
  md += `The issue **${summary}** needs attention — ${firstSentences || 'the description explains what is broken and what "done" looks like.'}\n\n`;

  md += `## The picture to hold\n\n`;
  md += `${analogy}\n\n`;

  md += `## What's happening (mechanism first)\n\n`;
  md += `${firstSentences || 'The ticket description explains the problem in detail.'}\n\n`;

  if (uniquePaths.length > 0) {
    md += `## Where to start\n\n`;
    uniquePaths.forEach((p, i) => {
      md += `${i + 1}. **\`${p}\`** — Likely relevant to "${summary}" — open it first when tracing this issue.\n`;
    });
    md += '\n';
  }

  md += `## What "done" looks like\n\n`;
  md += `- The acceptance criteria from the ticket are met.\n`;
  md += `- The specific failure described no longer occurs.\n`;
  if (uniquePaths.length > 0) {
    md += `- Changes to \`${uniquePaths[0]}\` (and related files) resolve the root cause.\n`;
  }
  md += '\n';

  md += `## Where the analogy breaks\n\n`;
  md += `- The analogy simplifies the real concurrent/multi-component behavior into a single sequence.\n`;
  md += `- Real systems have multiple overlapping operations the analogy represents linearly.\n\n`;

  md += `## Words introduced here\n\n`;
  md += '*(No new technical terms introduced in this explanation — everything is described in everyday language.)*\n';

  return md;
}

// --------------------------------- tab1-only fast path: PART 1 ------------------------------------

export async function analyzeTab1Part1(ticket) {
  try {
    const model = await pickPart1Model();
    const userContent = buildPart1Prompt({
      summary: ticket?.summary,
      description: ticket?.description,
    });

    try {
      const res = await chat({
        model,
        max_tokens: 1300,
        messages: [
          { role: 'system', content: [{ type: 'text', text: SIMPLIFY_PART1_SYSTEM_PROMPT }] },
          { role: 'user', content: [{ type: 'text', text: userContent }] },
        ],
      });
      const choice = res?.choices?.[0];
      const finishReason = choice?.finish_reason || choice?.stop_reason;
      console.debug('[aiService] tab1-part1 finish_reason:', finishReason, 'response_length:', (Array.isArray(choice?.message?.content) ? choice.message.content : []).map(c => c?.text || '').join('').length);
      if (finishReason && finishReason !== 'stop' && finishReason !== 'end_turn') {
        console.warn('[aiService] tab1-part1 truncated, finish_reason:', finishReason);
      }
      const content = choice?.message?.content;
      const text = (Array.isArray(content) ? content : []).map((c) => c?.text || '').join('\n');
      const markdown = stripMarkdownFences(text);

      return {
        source: 'atlassian-ai',
        model,
        analysis: {
          tab1Part1Markdown: markdown,
        },
      };
    } catch (e) {
      console.error('[aiService] tab1-part1 chat caught, using fallback:', e);
      return {
        source: 'fallback',
        fallbackReason: String(e),
        analysis: {
          tab1Part1Markdown: `[Fallback Part 1] ${templateTab1OnlyMarkdown({ ticket }).split('\n\n').slice(0, 3).join('\n\n')}`,
        },
      };
    }
  } catch (e) {
    return {
      source: 'fallback',
      fallbackReason: `outer error: ${e.message || String(e)}`,
      analysis: {
        tab1Part1Markdown: `[Fallback Part 1] ${templateTab1OnlyMarkdown({ ticket }).split('\n\n').slice(0, 3).join('\n\n')}`,
      },
    };
  }
}

// --------------------------------- tab1-only fast path: PART 2 ------------------------------------

export async function analyzeTab1Part2(ticket, part1Text) {
  try {
    const model = await pickPart1Model();
    const userContent = buildPart2Prompt({
      summary: ticket?.summary,
      description: ticket?.description,
      part1Text,
    });

    try {
      const res = await chat({
        model,
        max_tokens: 900,
        messages: [
          { role: 'system', content: [{ type: 'text', text: SIMPLIFY_PART2_SYSTEM_PROMPT }] },
          { role: 'user', content: [{ type: 'text', text: userContent }] },
        ],
      });
      const choice = res?.choices?.[0];
      console.debug('[aiService] tab1-part2 finish_reason:', choice?.finish_reason || choice?.stop_reason);
      const content = choice?.message?.content;
      const text = (Array.isArray(content) ? content : []).map((c) => c?.text || '').join('\n');
      const markdown = stripMarkdownFences(text);

      return {
        source: 'atlassian-ai',
        model,
        analysis: {
          tab1Part2Markdown: markdown,
        },
      };
    } catch (e) {
      console.error('[aiService] tab1-part2 chat caught, using fallback:', e);
      return {
        source: 'fallback',
        fallbackReason: String(e),
        analysis: {
          tab1Part2Markdown: `[Fallback Part 2] The fix is straightforward: the code now checks the condition before proceeding, so both Task A and Task B complete without getting stuck.`,
        },
      };
    }
  } catch (e) {
    return {
      source: 'fallback',
      fallbackReason: `outer error: ${e.message || String(e)}`,
      analysis: {
        tab1Part2Markdown: `[Fallback Part 2] The fix is straightforward: the code now checks the condition before proceeding, so both Task A and Task B complete without getting stuck.`,
      },
    };
  }
}