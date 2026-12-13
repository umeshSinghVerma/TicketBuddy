import { chat, list } from '@forge/llm';

// ---------------------------------------------------------------------------
// TicketBuddy analysis: Ticket + codebase context + meeting.txt + slack.txt
//   -> structured JSON for Tab 1 (Simplify Ticket) and Tab 2 (Preparation)
// Primary path: Atlassian AI via @forge/llm (`chat`). If that is unavailable
// (no license, network, parse error) we fall back to a deterministic template
// analyzer so the demo never breaks.
// ---------------------------------------------------------------------------

// Fast model for tab1-only analysis (well under 25s Forge limit)
const FAST_MODEL = 'claude-sonnet-5-5';

async function pickFastModel() {
  try {
    const res = await list();
    console.debug('[aiService] available models for tab1:', res?.models?.map((m) => m.model));
    // Prefer Sonnet 5.5
    const preferred = (res.models || []).find(
      (m) => m.model === 'claude-sonnet-5-5'
    );
    if (preferred?.model) return preferred.model;
    // Fallback to Sonnet 4.5 if 5.5 not available
    const fallback = (res.models || []).find((m) => m.model === 'claude-sonnet-4-5-20250929' || m.model === 'claude-sonnet-4-5');
    if (fallback?.model) return fallback.model;
    // Any active sonnet model
    const activeSonnet = (res.models || []).find((m) => m.status === 'active' && m.model.includes('sonnet'));
    if (activeSonnet?.model) return activeSonnet.model;
    return FAST_MODEL;
  } catch (e) {
    console.warn('[aiService] pickFastModel list() failed, using default:', e);
    return FAST_MODEL;
  }
}

// Concise system prompt for tab1-only (summary + description only, no repo/meeting/slack)
const TAB1_SYSTEM_PROMPT = [
  'You are TicketBuddy, a warm assistant inside a Jira issue panel that helps new/junior developers.',
  'Explain everything in plain, everyday English — zero corporate jargon. If you must use a technical term, define it in the same sentence.',
  'You receive ONLY the Jira ticket (summary + description). No GitHub repo, no meeting transcript, no Slack.',
  'Respond with STRICT JSON only — no markdown fences, no commentary — in exactly this shape:',
  JSON.stringify({
    tab1: {
      plainEnglishSummary: '2-3 sentences explaining what is broken/needed in everyday words',
      everydayAnalogy: 'a relatable real-world analogy of how the bug happens',
      codebaseMap: [{ path: 'src/file.js', oneLiner: 'one simple sentence on what this file does' }],
      steps: [{ stepNumber: 1, title: 'short step title', filePath: 'src/file.js', explanation: 'what to look at/change here', codeHint: 'small hint, not full code' }],
    },
  }),
].join('\n');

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

const DEFAULT_MODEL = 'claude-sonnet-5-5';

async function pickModel() {
  try {
    // Use the list() function to discover supported models
    const res = await list();
    console.debug('[aiService] available models:', res?.models?.map(m => m.model));
    // Prefer Sonnet 5.5
    const preferred = (res.models || []).find((m) =>
      m.model === 'claude-sonnet-5-5'
    );
    if (preferred?.model) return preferred.model;
    // Fallback to Sonnet 4.5
    const fallback = (res.models || []).find((m) =>
      m.model === 'claude-sonnet-4-5-20250929' || m.model === 'claude-sonnet-4-5'
    );
    if (fallback?.model) return fallback.model;
    // Any active sonnet model
    const activeSonnet = (res.models || []).find((m) => m.status === 'active' && m.model.includes('sonnet'));
    if (activeSonnet?.model) return activeSonnet.model;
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

// Deterministic fallback for tab1-only (summary + description only)
function templateTab1Only({ ticket }) {
  const safeTicket = ticket || {};
  const summaryText = [safeTicket?.summary, safeTicket?.description].filter(Boolean).join(' — ');
  const firstSentences = (safeTicket?.description || '').split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 2).join(' ');
  const analogy = (ANALOGIES.find(([re]) => re.test(summaryText + ' ' + (safeTicket?.description || ''))) || [null, 'Think of the system like a chain of dominoes: one wrong piece tips the next one, and the visible bug is usually a few steps downstream from the real cause.'])[1];

  // Infer file paths from ticket description if any are mentioned
  const filePathMatches = (safeTicket?.description || '').match(/([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+(?:\.[a-zA-Z0-9]+)?)/g) || [];
  const uniquePaths = [...new Set(filePathMatches)].slice(0, 5);
  const codebaseMap = uniquePaths.map((p) => ({ path: p, oneLiner: `Likely relevant to "${safeTicket?.summary || 'this issue'}" — open it first when tracing this bug.` }));

  const steps = uniquePaths.length
    ? uniquePaths.map((p, i) => ({
        stepNumber: i + 1,
        title: `Open ${p.split('/').pop()}`,
        filePath: p,
        explanation: `Read this file to see how it contributes to "${safeTicket?.summary || 'this ticket'}".`,
        codeHint: 'Look for where the input is handled and where the output is produced.',
      }))
    : [{ stepNumber: 1, title: 'Read the ticket description', filePath: '(Jira ticket)', explanation: 'The ticket description lists what is broken and what "done" looks like.', codeHint: 'Start with the acceptance criteria.' }];

  return {
    tab1: {
      plainEnglishSummary: firstSentences || `The ticket "${safeTicket?.summary || 'this issue'}" needs attention. Read the description in Jira for the details.`,
      everydayAnalogy: analogy,
      codebaseMap,
      steps,
    },
  };
}

export async function analyzeTab1Only(ticket) {
  try {
    const model = await pickFastModel();
    const userContent = [
      `JIRA TICKET (${ticket?.issueKey || 'unknown'}):`,
      `Summary: ${ticket?.summary || ''}`,
      `Type: ${ticket?.type || ''} | Status: ${ticket?.status || ''}`,
      `Description: ${(ticket?.description || '').slice(0, 3000)}`,
      Array.isArray(ticket?.comments) && ticket.comments.length
        ? `Recent comments: ${ticket.comments.slice(0, 3).map((c) => `${c.author}: ${c.body}`).join(' | ')}`
        : '',
    ].join('\n');

    try {
      const res = await chat({
        model,
        temperature: 0.2,
        max_completion_tokens: 1200,
        messages: [
          { role: 'system', content: [{ type: 'text', text: TAB1_SYSTEM_PROMPT }] },
          { role: 'user', content: [{ type: 'text', text: userContent }] },
        ],
      });
      const content = res?.choices?.[0]?.message?.content;
      const text = (Array.isArray(content) ? content : []).map((c) => c?.text || '').join('\n');

      // Parse and validate JSON response
      const start = text.indexOf('{');
      const end = text.lastIndexOf('}');
      if (start === -1 || end <= start) throw new Error('LLM response contained no JSON object');
      const raw = JSON.parse(text.slice(start, end + 1));

      // Normalize to ensure tab1 structure
      const tab1 = raw.tab1 || {};
      return {
        source: 'atlassian-ai',
        model,
        analysis: {
          tab1: {
            plainEnglishSummary: tab1.plainEnglishSummary || '',
            everydayAnalogy: tab1.everydayAnalogy || '',
            codebaseMap: Array.isArray(tab1.codebaseMap) ? tab1.codebaseMap : [],
            steps: Array.isArray(tab1.steps) ? tab1.steps : [],
          },
        },
      };
    } catch (e) {
      console.error('[aiService] tab1 chat caught, using fallback:', e);
      return {
        source: 'fallback',
        fallbackReason: String(e),
        analysis: templateTab1Only({ ticket }),
      };
    }
  } catch (e) {
    return {
      source: 'fallback',
      fallbackReason: `outer error: ${e.message || String(e)}`,
      analysis: templateTab1Only({ ticket }),
    };
  }
}
