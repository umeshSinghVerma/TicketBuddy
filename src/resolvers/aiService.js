import { chat, list } from '@forge/llm';
import {
  SIMPLIFY_PART1_SYSTEM_PROMPT,
  SIMPLIFY_PART2_SYSTEM_PROMPT,
  buildPart1Prompt,
  buildPart2Prompt,
  stripMarkdownFences,
} from '../prompts/simplifyTicket';

// ---------------------------------------------------------------------------
// TicketBuddy analysis: Ticket + codebase context + meeting.txt + slack.txt
//   -> structured JSON for Tab 1 (Simplify Ticket) and Tab 2 (Preparation)
// Primary path: Atlassian AI via @forge/llm (`chat`). If that is unavailable
// (no license, network, parse error) we fall back to a deterministic template
// analyzer so the demo never breaks.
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

const SYSTEM_PROMPT = [
  'You are TicketBuddy, a warm assistant inside a Jira issue panel that helps new/junior developers.',
  'Explain everything in plain, everyday English — zero corporate jargon. If you must use a technical term, define it in the same sentence.',
  'You receive: the Jira ticket, the linked GitHub repo info, a meeting transcript and Slack messages.',
  'Respond with STRICT JSON only — no markdown fences, no commentary — in exactly this shape:',
  JSON.stringify({
    tab1: {
      plainEnglishSummary: '2-3 sentences explaining what is broken/needed in everyday words',
      everydayAnalogy: 'a relatable real-world analogy of how the bug happens',
      codebaseMap: [{ path: 'src/file.js', oneLiner: 'one simple sentence on what this file does' }],
      steps: [{ stepNumber: 1, title: 'short step title', filePath: 'src/file.js', explanation: 'what to look at/change here', codeHint: 'small hint, not full code' }],
    },
    tab2: {
      meetingStory: [{ who: 'Person A', whatHappened: 'what they explained', whyItMatters: 'why it matters for this ticket' }],
      warnings: ['specific "do not touch / watch out" warnings mentioned in meeting or Slack, with the file if named'],
      jargonDictionary: [{ term: 'technical term', simpleMeaning: 'one simple sentence meaning' }],
    },
  }),
].join('\n');

const DEFAULT_MODEL = 'claude-opus-5-5';

async function pickModel() {
  try {
    // Use the list() function to discover supported models
    const res = await list();
    console.debug('[aiService] available models:', res?.models?.map(m => m.model));
    // Prefer Opus 5.5
    const preferred = (res.models || []).find((m) =>
      m.model === 'claude-opus-5-5'
    );
    if (preferred?.model) return preferred.model;
    // Fallback to Sonnet 5.5
    const fallback = (res.models || []).find((m) =>
      m.model === 'claude-sonnet-5-5'
    );
    if (fallback?.model) return fallback.model;
    // Fallback to Sonnet 4.5
    const fallback2 = (res.models || []).find((m) =>
      m.model === 'claude-sonnet-4-5-20250929' || m.model === 'claude-sonnet-4-5'
    );
    if (fallback2?.model) return fallback2.model;
    // Any active sonnet/opus model
    const activeModel = (res.models || []).find((m) => m.status === 'active' && (m.model.includes('sonnet') || m.model.includes('opus')));
    if (activeModel?.model) return activeModel.model;
    // Last resort
    return DEFAULT_MODEL;
  } catch (e) {
    console.warn('[aiService] list() failed, using default:', e);
    return DEFAULT_MODEL;
  }
}

function extractJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('LLM response contained no JSON object');
  return JSON.parse(text.slice(start, end + 1));
}

function normalizeAnalysis(raw) {
  const tab1 = raw.tab1 || {};
  const tab2 = raw.tab2 || {};
  return {
    tab1: {
      plainEnglishSummary: tab1.plainEnglishSummary || '',
      everydayAnalogy: tab1.everydayAnalogy || '',
      codebaseMap: Array.isArray(tab1.codebaseMap) ? tab1.codebaseMap : [],
      steps: Array.isArray(tab1.steps) ? tab1.steps : [],
    },
    tab2: {
      meetingStory: Array.isArray(tab2.meetingStory) ? tab2.meetingStory : [],
      warnings: Array.isArray(tab2.warnings) ? tab2.warnings : [],
      jargonDictionary: Array.isArray(tab2.jargonDictionary) ? tab2.jargonDictionary : [],
    },
  };
}

// ------------------------- deterministic fallback -------------------------

const WARNING_CUES = /\b(warn|warning|do not|don't|never|careful|watch out|breaks?|risky)\b/i;
const PERSON_LINE = /^\s*([A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)?)\s*[:–-]\s*(.+)$/;

const ANALOGIES = [
  [/\bdeploy|deployment|release|pipeline|ci\b/i, 'Think of a deployment like mailing a package: if the packing step (build) fails, the package never leaves the warehouse — the users never get the new version.'],
  [/\blogin|auth|session|token|password/i, 'Think of login like a bouncer with a guest list: if the list (session store) is out of sync, a guest who should be on it gets turned away at the door.'],
  [/\bdatabase|query|sql|db\b/i, 'Think of a database like a filing cabinet: if the index card (query) points to the wrong drawer, you read the wrong file.'],
  [/\bapi|endpoint|request|timeout/i, 'Think of an API like a waiter in a restaurant: if the kitchen (backend) is slow, the waiter (API) gives up and you get no food (no response) — a timeout.'],
];

function templateAnalysis({ ticket, codebase, meeting, slack }) {
  const safeTicket = ticket || {};
  const fileMap = Array.isArray(codebase?.fileMap) ? codebase.fileMap : [];
  const summaryText = [safeTicket?.summary, safeTicket?.description].filter(Boolean).join(' — ');
  const firstSentences = (safeTicket?.description || '').split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 2).join(' ');
  const analogy = (ANALOGIES.find(([re]) => re.test(summaryText + ' ' + (safeTicket?.description || ''))) || [null, 'Think of the system like a chain of dominoes: one wrong piece tips the next one, and the visible bug is usually a few steps downstream from the real cause.'])[1];

  const firstComment = (c) =>
    String(c || '').split('\n').map((l) => l.trim()).find((l) => /^(?:\/\/|#|\/\*|<!--|--|\*)/.test(l)) || '';
  const oneLinerOf = (f) =>
    f.oneLiner || firstComment(f.content) || `Handles part of the ${safeTicket?.type || 'issue'} — open it first when tracing this bug.`;
  const codebaseMap = fileMap.map((f) => ({ path: f.path, oneLiner: oneLinerOf(f) }));
  const steps = fileMap.slice(0, 8).map((f, i) => ({
    stepNumber: i + 1,
    title: `Open ${String(f.path || 'file').split('/').pop()}`,
    filePath: f.path,
    explanation:
      `Read this file to see how it contributes to "${safeTicket?.summary || 'this ticket'}".` +
      (firstComment(f.content) ? ` It starts with: "${firstComment(f.content)}".` : ''),
    codeHint: f.hint || 'Look for where the input is handled and where the output is produced.',
  }));

  const beats = [meeting, slack].filter(Boolean).flatMap((txt) =>
    String(txt).split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 3)
  );
  const meetingStory = beats.slice(0, 12).map((line, i) => {
    const m = line.match(PERSON_LINE);
    return {
      who: m ? m[1] : `Message ${i + 1}`,
      whatHappened: m ? m[2] : line,
      whyItMatters: 'Context for this ticket — mentioned in the meeting/Slack discussion.',
    };
  });
  const warnings = beats.filter((l) => WARNING_CUES.test(l)).map((l) => {
    const m = l.match(PERSON_LINE);
    return `${m ? m[1] + ' said: ' : ''}${m ? m[2] : l}`;
  }).slice(0, 10);

  const JARGON = [
    ['deploy', 'putting the new version of the app live for users'],
    ['session', 'the logged-in state the server remembers about you between page loads'],
    ['token', 'a small secret code proving who you are'],
    ['endpoint', 'a specific address on a server that answers a specific kind of request'],
    ['API', 'a waiter between two programs — you ask, it brings back data'],
    ['timeout', 'giving up on a request after waiting too long'],
    ['merge conflict', 'two people changed the same line of code — a human must pick which version stays'],
    ['rollback', 'undoing a release and going back to the previous working version'],
    ['PR', 'pull request — asking the team to review your code changes before merging'],
    ['CI/CD', 'the automated pipeline that builds and releases code when you push'],
    ['cache', 'a quick-lookup copy of data so the app does not have to recompute it every time'],
    ['regression', 'a fix that accidentally broke something that used to work'],
  ];
  const text = `${meeting || ''}\n${slack || ''}`;
  const jargonDictionary = JARGON.filter(([term]) => new RegExp(`\\b${term}\\b`, 'i').test(text)).map(([term, simpleMeaning]) => ({ term: term[0].toUpperCase() + term.slice(1), simpleMeaning }));

  return {
    tab1: {
      plainEnglishSummary: firstSentences || `The ticket "${safeTicket?.summary || 'this issue'}" needs attention. Read the description in Jira for the details.`,
      everydayAnalogy: analogy,
      codebaseMap,
      steps: steps.length ? steps : [{ stepNumber: 1, title: 'Read the ticket description', filePath: '(Jira ticket)', explanation: 'The ticket description lists what is broken and what "done" looks like.', codeHint: 'Start with the acceptance criteria.' }],
    },
    tab2: {
      meetingStory,
      warnings: warnings.length ? warnings : ['No explicit warnings were found in the meeting or Slack text.'],
      jargonDictionary,
    },
  };
}

// --------------------------------- main ------------------------------------

export async function analyzeContext({ ticket, codebase, meeting, slack }) {
  try {
    const model = await pickModel();
    const fileMap = Array.isArray(codebase?.fileMap) ? codebase.fileMap : [];
    const userContent = [
      `JIRA TICKET (${ticket?.issueKey || 'unknown'}):`,
      `Summary: ${ticket?.summary || ''}`,
      `Type: ${ticket?.type || ''} | Status: ${ticket?.status || ''}`,
      `Description: ${(ticket?.description || '').slice(0, 3000)}`,
      Array.isArray(ticket?.comments) && ticket.comments.length ? `Comments: ${ticket.comments.map((c) => `${c.author}: ${c.body}`).join(' | ').slice(0, 2000)}` : '',
      '',
      `LINKED GITHUB REPO: ${codebase?.repo?.url || ticket?.repoUrl || 'none linked'}`,
      codebase?.github?.ok
        ? `Repo: ${codebase.github.totalFiles} files total on branch "${codebase.github.defaultBranch}"; showing the ${fileMap.length} most relevant below.`
        : '',
      codebase?.ticketDevStatus?.repositories?.length
        ? `Dev info synced by Atlassian from GitHub: ${JSON.stringify(codebase.ticketDevStatus.repositories).slice(0, 2000)}`
        : '',
      fileMap.length
        ? `KEY SOURCE FILES (path + first ~1200 chars of each):\n${fileMap.map((f) => `--- ${f.path} ---\n${String(f.content || f.oneLiner || '(content unavailable)').slice(0, 1200)}`).join('\n')}`
        : '(no file map available — rely on the ticket text and dev info)',
      codebase?.githubError ? `GitHub read note: ${codebase.githubError}` : '',
      codebase?.graphError ? `Teamwork Graph note: ${codebase.graphError}` : '',
      '',
      `MEETING TRANSCRIPT:\n${String(meeting || '').slice(0, 6000) || '(none uploaded)'}`,
      '',
      `SLACK MESSAGES:\n${String(slack || '').slice(0, 6000) || '(none uploaded)'}`,
    ].join('\n');

    try {
      const res = await chat({
        model,
        temperature: 0.3,
        max_completion_tokens: 2500,
        messages: [
          { role: 'system', content: [{ type: 'text', text: SYSTEM_PROMPT }] },
          { role: 'user', content: [{ type: 'text', text: userContent }] },
        ],
      });
      const content = res?.choices?.[0]?.message?.content;
      const text = (Array.isArray(content) ? content : []).map((c) => c?.text || '').join('\n');
      return { source: 'atlassian-ai', model, analysis: normalizeAnalysis(extractJson(text)) };
    } catch (e) {
    console.error('[aiService] chat caught, using fallback:', e);
    const fallback = {
      source: 'fallback',
      fallbackReason: String(e),
      analysis: templateAnalysis({ ticket, codebase, meeting, slack }),
    };
    console.debug('[aiService] fallback analysis shape:', {
      source: fallback.source,
      tab1Keys: Object.keys(fallback.analysis.tab1 || {}),
      tab2Keys: Object.keys(fallback.analysis.tab2 || {}),
      codebaseMapIsArray: Array.isArray(fallback.analysis.tab1?.codebaseMap),
      stepsIsArray: Array.isArray(fallback.analysis.tab1?.steps),
      meetingStoryIsArray: Array.isArray(fallback.analysis.tab2?.meetingStory),
      warningsIsArray: Array.isArray(fallback.analysis.tab2?.warnings),
      jargonIsArray: Array.isArray(fallback.analysis.tab2?.jargonDictionary),
    });
    return fallback;
  }
  } catch (e) {
    // Last-resort: always return a well-formed analysis so the frontend never crashes
    return {
      source: 'fallback',
      fallbackReason: `outer error: ${e.message || String(e)}`,
      analysis: templateAnalysis({ ticket, codebase, meeting, slack }),
    };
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
