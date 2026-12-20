import React, { useState, useEffect, useRef, Component } from 'react';
import ForgeReconciler, {
  Tabs,
  TabList,
  Tab,
  TabPanel,
  Textfield,
  TextArea,
  Button,
  SectionMessage,
  Box,
  Stack,
  Inline,
  Heading,
  Text,
  Lozenge,
  Badge,
  FilePicker,
  FileCard,
  Spinner,
  CodeBlock,
  Link,
  Image,
  Icon,
  HelperMessage,
  xcss,
  Code,
  Tooltip,
} from '@forge/react';
import { invoke, rovo } from '@forge/bridge';
import { useProductContext } from '@forge/react';
import { parseExplanationBlocks, parseInlineSegments } from './markdownParser';
import { chunkConversationText } from './textChunker';

// ---------------------------------------------------------------------------
// Error Boundary: catches any render error and shows a friendly message
// ---------------------------------------------------------------------------
class ErrorBoundary extends Component {
  state = { hasError: false, error: null };

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[TicketBuddy] ErrorBoundary caught:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <Box padding="space.100">
          <SectionMessage appearance="error" title="TicketBuddy error">
            <Text>Something went wrong rendering the panel.</Text>
            <Text size="small" color="subtle">
              {this.state.error?.message || String(this.state.error)}
            </Text>
            <Text size="small" color="subtle">
              Please hard-refresh (Ctrl+Shift+R) or click Reset below.
            </Text>
            <Button
              appearance="primary"
              onClick={this.handleReset}
              style={{ marginTop: 'space.100' }}
            >
              Reset Panel
            </Button>
          </SectionMessage>
        </Box>
      );
    }
    return this.props.children;
  }
}

// ---------------------------------------------------------------------------
// Safe helpers
// ---------------------------------------------------------------------------
const toArray = (v) => (Array.isArray(v) ? v : []);

const safeMap = (arr, fn) => toArray(arr).map(fn);

// ---------------------------------------------------------------------------
// Typography constants — single source of truth for Tab 1 body scale
// ---------------------------------------------------------------------------
// @forge/react v12 Text sizes: 'small' | 'medium' | 'large' | 'xlarge'
// We use 'medium' as base body since it's Forge's default paragraph size.
const BODY_TEXT_SIZE = 'medium';
const BODY_LINE_HEIGHT = 1.6;

// ---------------------------------------------------------------------------
// Render parsed explanation blocks using Forge UI Kit primitives only
// ---------------------------------------------------------------------------
function renderExplanation(markdown) {
  if (!markdown || !markdown.trim()) return null;

  const blocks = parseExplanationBlocks(markdown);

  // Helper to render inline segments (bold, italic, code, plain text)
  // All inline spans use the exact same BODY_TEXT_SIZE so they never shift
  // relative to their surrounding paragraph/list line.
  const renderInline = (text) => {
    const segments = parseInlineSegments(text);
    return segments.map((seg, idx) => {
      const key = `seg-${idx}`;
      switch (seg.type) {
        case 'bold':
          return <Text as="span" size={BODY_TEXT_SIZE} weight="bold" key={key}>{seg.content}</Text>;
        case 'italic':
          return <Text as="span" size={BODY_TEXT_SIZE} style={{ fontStyle: 'italic' }} key={key}>{seg.content}</Text>;
        case 'code':
          // UI Kit <Code> — the platform's inline code treatment: body-sized
          // monospace on a subtle pill, stays strictly inline (no line break,
          // no size mismatch with surrounding text). Works inside paragraphs,
          // bullets and numbered lists via the shared inline renderer.
          return <Code key={key}>{seg.content}</Code>;
        default:
          return <Text as="span" size={BODY_TEXT_SIZE} key={key}>{seg.content}</Text>;
      }
    });
  };

  // -------------------------------------------------------------------------
  // Group blocks into sections: each heading + all following blocks until next heading
  // This lets us control heading→body spacing AND section→section gaps separately.
  // -------------------------------------------------------------------------
  const sections = [];
  let currentSection = { heading: null, body: [] };

  for (const block of blocks) {
    if (block.type === 'heading') {
      // Close current section if it has content
      if (currentSection.heading || currentSection.body.length > 0) {
        sections.push(currentSection);
      }
      currentSection = { heading: block, body: [] };
    } else {
      currentSection.body.push(block);
    }
  }
  // Push final section
  if (currentSection.heading || currentSection.body.length > 0) {
    sections.push(currentSection);
  }

  // Render a single section (heading + its body blocks)
  const renderSection = (section, sectionIdx) => {
    const isFirstSection = sectionIdx === 0;
    const sectionKey = `section-${sectionIdx}`;

    // Render the heading (if present)
    const headingNode = section.heading ? (
      <Box
        key={`${sectionKey}-heading`}
        style={{
          paddingBlockStart: isFirstSection ? 'space.0' : 'space.250',
          paddingBlockEnd: 'space.050',
        }}
      >
        <Text size="large" weight="bold">{section.heading.text}</Text>
      </Box>
    ) : null;

    // Render body blocks with smart grouping:
    // - If a paragraph ends with ':' and is immediately followed by a list,
    //   group them tightly (lead-in + list)
    // - Otherwise, normal inter-block spacing
    const bodyNodes = [];
    for (let i = 0; i < section.body.length; i++) {
      const block = section.body[i];
      const blockKey = `${sectionKey}-body-${i}`;
      const nextBlock = section.body[i + 1];
      const isLast = i === section.body.length - 1;

      // Check for lead-in paragraph: ends with ':' and next is a list
      const isLeadIn = block.type === 'paragraph' &&
        block.text.trim().endsWith(':') &&
        nextBlock && (nextBlock.type === 'bullet_list' || nextBlock.type === 'numbered_list');

      if (isLeadIn) {
        // Render lead-in paragraph + list together in a tight stack
        const listBlock = nextBlock;
        const listKey = `${sectionKey}-body-${i + 1}`;
        bodyNodes.push(
          <Stack key={`${blockKey}-${listKey}-group`} space="space.050">
            <Text key={blockKey} size={BODY_TEXT_SIZE} style={{ lineHeight: BODY_LINE_HEIGHT }}>
              {renderInline(block.text)}
            </Text>
            {renderList(listBlock, listKey)}
          </Stack>
        );
        i++; // Skip the list block since we rendered it
      } else {
        // Normal standalone block
        bodyNodes.push(renderBlock(block, blockKey));
      }
    }

    // Section: heading (optional) + body blocks
    // Tight heading→first-body gap (space.075), body inter-block (space.050) — tighter paragraph-to-paragraph
    return (
      <Stack key={sectionKey} space="space.100">
        {headingNode}
        <Stack space="space.050">{bodyNodes}</Stack>
      </Stack>
    );
  };

  // Render a single block (non-heading)
  const renderBlock = (block, key) => {
    switch (block.type) {
      case 'paragraph':
        // Use as="span" inside Box to avoid <p> default margins stacking with Stack gap
        return (
          <Box key={key}>
            <Text as="span" size={BODY_TEXT_SIZE} style={{ lineHeight: BODY_LINE_HEIGHT }}>
              {renderInline(block.text)}
            </Text>
          </Box>
        );
      case 'bullet_list':
        return renderList(block, key);
      case 'numbered_list':
        return renderList(block, key);
      case 'code_block':
        return <CodeBlock key={key} language={block.language}>{block.code}</CodeBlock>;
      default:
        return null;
    }
  };

  // Render a list (bullet or numbered) with compact item spacing
  const renderList = (block, key) => {
    const isNumbered = block.type === 'numbered_list';
    return (
      <Stack key={key} space="space.075" style={{ paddingInlineStart: 'space.200' }}>
        {block.items.map((item, itemIdx) => (
          <Inline key={`${key}-item-${itemIdx}`} space="space.100" alignBlock="start">
            <Text size={BODY_TEXT_SIZE} weight="bold">
              {isNumbered ? `${itemIdx + 1}.` : '•'}
            </Text>
            <Box style={{ flex: 1, minWidth: 0 }}>{renderInline(item)}</Box>
          </Inline>
        ))}
      </Stack>
    );
  };

  // -------------------------------------------------------------------------
  // Top-level: sections separated by generous gap (space.250)
  // -------------------------------------------------------------------------
  return (
    <Stack space="space.250">
      {sections.map((section, idx) => renderSection(section, idx))}
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function decodeFileData(data) {
  if (!data) return '';
  try {
    // Forge FilePicker supplies base64 encoded data
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  } catch (e) {
    // Already plain text or unexpected format
    return String(data);
  }
}

// ---------------------------------------------------------------------------
// Safe defaults for analysis state
// ---------------------------------------------------------------------------
const defaultTab1 = {
  plainEnglishSummary: '',
  everydayAnalogy: '',
  codebaseMap: [],
  steps: [],
  markdown: '',
  part1Text: '',
};
const defaultTab2 = {
  tab2Part1Markdown: '',
  tab2Part2Markdown: '',
};

// ---------------------------------------------------------------------------
// Persistent Tab 1 card — the SAME dashed-border box across every state
// (idle → loading → result) so the panel never collapses or jumps.
// Border-only base: NO padding and NO minHeight here, so each state controls
// its own sizing. (Box has no `style` prop in @forge/react 12.6.1 — flex
// centering via style is silently ignored, so idle/loading centering is done
// with symmetric paddingBlock + Stack/Inline alignInline="center" instead.)
// ---------------------------------------------------------------------------
const tab1CardBaseStyles = xcss({
  borderColor: 'color.border',
  borderStyle: 'dashed',
  borderWidth: 'border.width',
  borderRadius: 'radius.xlarge',
  width: '100%',
  boxSizing: 'border-box',
  alignSelf: 'stretch',
});

// ---------------------------------------------------------------------------
// Full-width Box helper for Forge UI Kit (style={{width:'100%'}} is ignored on Box)
// ---------------------------------------------------------------------------
const fullWidthBoxStyles = xcss({
  width: '100%',
  boxSizing: 'border-box',
});

// ---------------------------------------------------------------------------
// xcss style for dashed dropzone upload cards (Tab 2)
// ---------------------------------------------------------------------------
const dropzoneStyles = xcss({
  borderStyle: 'dashed',
  borderWidth: 'border.width',
  borderColor: 'color.border',
  borderRadius: 'border.radius',
  backgroundColor: 'color.background.neutral.subtle',
  padding: 'space.250',
  width: '100%',
  alignSelf: 'stretch',
});

// ---------------------------------------------------------------------------
// Attached-file chip width cap (Tab 2)
// Long filenames must never widen the dropzone column. `overflow: hidden` +
// `maxWidth` ARE valid in Box xcss (BoxProps validator), but whiteSpace /
// textOverflow / flexShrink are NOT — so the visible truncation is done by
// truncateFileName() + Text maxLines={1} below, and this just hard-caps the row.
// ---------------------------------------------------------------------------
const fileChipMaxWidthStyles = xcss({
  maxWidth: '220px',
  minWidth: 0,
  overflow: 'hidden',
});

// Trim a long filename to one short line while preserving the file extension
// (e.g. "15-Minute Engineering Meeting Transcript – OpenXLA #51931.md" →
// "15-Minute Engineering …(something).md"). Full name is shown via Tooltip.
function truncateFileName(name, maxLen = 28) {
  const s = String(name || '');
  if (s.length <= maxLen) return s;
  const dot = s.lastIndexOf('.');
  const ext = dot > 0 && s.length - dot <= 8 ? s.slice(dot) : '';
  const base = ext ? s.slice(0, dot) : s;
  const keep = Math.max(8, maxLen - ext.length - 1);
  return `${base.slice(0, keep)}…${ext}`;
}

// ---------------------------------------------------------------------------
// Main Panel
// ---------------------------------------------------------------------------

const App = () => {
  const ctx = useProductContext();
  const issueKey = ctx?.extension?.issueKey || ctx?.extension?.issue?.key;

  console.debug('[TicketBuddy] context:', ctx);
  console.debug('[TicketBuddy] issueKey:', issueKey);

  // ---- Shared state ----
  const [repoUrl, setRepoUrl] = useState('');
  // Tracks manual edits so the auto-detected repoUrl never overwrites what the
  // user typed during this session.
  const repoEditedRef = useRef(false);
  const [tab1Analysis, setTab1Analysis] = useState({
    plainEnglishSummary: '',
    everydayAnalogy: '',
    codebaseMap: [],
    steps: [],
    markdown: '', // new: raw Markdown from tab1-only fast path
  });
  const [tab2Analysis, setTab2Analysis] = useState({
    tab2Part1Markdown: '',
    tab2Part2Markdown: '',
  });
  const [tab2Status, setTab2Status] = useState(''); // live progress line for the Tab 2 chain
  const [ticketMeta, setTicketMeta] = useState({ summary: '', description: '' }); // reused across Tab 2 calls
  const [loading, setLoading] = useState({ tab1: false, tab2: false });
  const [error, setError] = useState({ tab1: '', tab2: '' });
  const [initError, setInitError] = useState('');
  const [isInitializing, setIsInitializing] = useState(true);

  // ---- Tab 2 upload state (support multiple files per side) ----
  const [meetingFiles, setMeetingFiles] = useState([]); // array of { name, text }
  const [slackFiles, setSlackFiles] = useState([]);     // array of { name, text }
  // Gentle "upload first" nudge that replaces the idle subtitle; clears
  // automatically the moment a file is attached in either dropzone.
  const [uploadHint, setUploadHint] = useState('');

  // ---- Load saved analysis + ticket context on mount (non-blocking) ----
  useEffect(() => {
    if (!issueKey) {
      console.debug('[TicketBuddy] no issueKey, skipping init');
      setIsInitializing(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        console.debug('[TicketBuddy] invoking loadAnalysis + getTicketContext');
        const [analysisRes, ticketRes] = await Promise.all([
          invoke('loadAnalysis', { issueKey }).catch((e) => { console.warn('loadAnalysis failed', e); return {}; }),
          invoke('getTicketContext', { issueKey }).catch((e) => { console.warn('getTicketContext failed', e); return {}; }),
        ]);
        if (cancelled) return;
        console.debug('[TicketBuddy] analysisRes:', analysisRes);
        console.debug('[TicketBuddy] ticketRes:', ticketRes);
        // Merge loaded data with safe defaults
        const loadedTab1 = analysisRes?.analysis?.tab1 || {};
        const loadedMarkdown = analysisRes?.analysis?.tab1Markdown || '';
        setTab1Analysis({ ...defaultTab1, ...loadedTab1, markdown: loadedMarkdown });
        setTab2Analysis({ ...defaultTab2, ...(analysisRes?.analysis?.tab2 || {}) });
        setTicketMeta({ summary: ticketRes?.summary || '', description: ticketRes?.description || '' });
        if (ticketRes?.repoUrl && !repoEditedRef.current) setRepoUrl(ticketRes.repoUrl);
      } catch (e) {
        if (!cancelled) {
          console.error('[TicketBuddy] init error:', e);
          setInitError(`Initial load failed: ${e}`);
        }
      } finally {
        if (!cancelled) {
          console.debug('[TicketBuddy] init complete');
          setIsInitializing(false);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [issueKey]);

  // ---- Tab 1: Simplify Ticket (two-part split) ----
  const [loadingPart1, setLoadingPart1] = useState(false);
  const [loadingPart2, setLoadingPart2] = useState(false);

  const handleSimplify = async () => {
    if (!issueKey) {
      setError({ ...error, tab1: 'No issue context available.' });
      return;
    }
    // Clear ALL previous state so re-analyze never mixes old output with new errors
    setTab1Analysis(prev => ({ ...prev, markdown: '', part1Text: '', plainEnglishSummary: '', everydayAnalogy: '', codebaseMap: [], steps: [] }));
    // Part 1
    setLoadingPart1(true);
    setError({ ...error, tab1: '' });
    try {
      const res1 = await invoke('analyze', { issueKey, mode: 'tab1-part1' });
      console.debug('[TicketBuddy] part1 response:', res1);
      if (res1?.error) {
        setError({ ...error, tab1: `Part 1 error: ${res1.error}` });
        setLoadingPart1(false);
        return;
      }
      const part1Markdown = res1?.analysis?.tab1Part1Markdown || res1?.analysis?.tab1Markdown || '';
      console.debug('[TicketBuddy] part1Markdown length:', part1Markdown.length, 'finish_reason logged in backend');
      if (!part1Markdown.trim()) {
        setError({ ...error, tab1: 'Part 1 returned empty text (check finish_reason in logs)' });
        setLoadingPart1(false);
        return;
      }
      // Update state with Part 1 immediately
      setTab1Analysis(prev => ({ ...prev, markdown: part1Markdown, part1Text: part1Markdown }));
    } catch (e) {
      console.error('[TicketBuddy] part1 invoke failed:', e);
      setError({ ...error, tab1: `Part 1 failed: ${e}` });
      setLoadingPart1(false);
      return;
    }
    setLoadingPart1(false);

    // Part 2 — auto-chain immediately
    // Use the part1Text we just set in state (already saved to KVS by backend)
    const loadRes = await invoke('loadAnalysis', { issueKey });
    const part1Text = loadRes?.analysis?.tab1Markdown || part1Markdown || '';
    if (!part1Text.trim()) {
      setError({ ...error, tab1: 'Part 1 returned empty — cannot continue.' });
      return;
    }
    setLoadingPart2(true);
    try {
      const res2 = await invoke('analyze', { issueKey, mode: 'tab1-part2', part1Text });
      console.debug('[TicketBuddy] part2 response:', res2);
      if (res2?.error) {
        setError({ ...error, tab1: `Part 2 error: ${res2.error}` });
        setLoadingPart2(false);
        return;
      }
      const part2Markdown = res2?.analysis?.tab1Part2Markdown || '';
      // Load the combined saved analysis (Part 1 + Part 2)
      const combinedRes = await invoke('loadAnalysis', { issueKey });
      const combinedMarkdown = combinedRes?.analysis?.tab1Markdown || '';
      setTab1Analysis(prev => ({ ...prev, markdown: combinedMarkdown, part1Text: '' }));
    } catch (e) {
      console.error('[TicketBuddy] part2 invoke failed:', e);
      setError({ ...error, tab1: `Part 2 failed: ${e}` });
    } finally {
      setLoadingPart2(false);
    }
  };


  // ---- Tab 2: Preparation ----
  const onMeetingChange = (files) => {
    const newFiles = toArray(files).map(f => ({ name: f.name, text: decodeFileData(f.data) }));
    if (newFiles.length === 0) return;
    setUploadHint('');
    setMeetingFiles(prev => [...prev, ...newFiles]);
  };

  const onSlackChange = (files) => {
    const newFiles = toArray(files).map(f => ({ name: f.name, text: decodeFileData(f.data) }));
    if (newFiles.length === 0) return;
    setUploadHint('');
    setSlackFiles(prev => [...prev, ...newFiles]);
  };

  const removeMeetingFile = (index) => {
    setMeetingFiles(prev => prev.filter((_, i) => i !== index));
  };

  const removeSlackFile = (index) => {
    setSlackFiles(prev => prev.filter((_, i) => i !== index));
  };

  // Map-Reduce chain: chunk uploads -> tab2-extract per chunk (live status)
  // -> tab2-part1 (render immediately) -> tab2-part2 (append). Every step is a
  // fast, separate function call, so nothing runs near Forge's 25s timeout.
  const handleAnalyzeTab2 = async () => {
    if (!issueKey) {
      setError((prev) => ({ ...prev, tab2: 'No issue context available.' }));
      return;
    }
    if (meetingFiles.length === 0 && slackFiles.length === 0) {
      // Quiet inline nudge inside the idle box — no error banner, no layout shift.
      setUploadHint('Please upload a meeting transcript or Slack conversation first.');
      return;
    }

    setLoading((prev) => ({ ...prev, tab2: true }));
    setError((prev) => ({ ...prev, tab2: '' }));
    setTab2Analysis({ ...defaultTab2 }); // clear stale output so old results never mix in

    try {
      // 1) Chunk every uploaded file on clean line boundaries
      const buildJobs = (files, kind) =>
        files.flatMap((f) =>
          chunkConversationText(f.text, {
            sourceLabel: files.length > 1 ? `${kind} — ${f.name.replace(/\.[^.]+$/, '')}` : kind,
          })
        );
      const jobs = [
        ...buildJobs(meetingFiles, 'Meeting Transcript'),
        ...buildJobs(slackFiles, 'Slack Conversation'),
      ];

      // 2) Extract notes per chunk in concurrent batches of 2 (order preserved
      //    via positional writes), with a live progress status line
      const noteSections = new Array(jobs.length).fill('');
      const EXTRACT_BATCH_SIZE = 2;
      for (let start = 0; start < jobs.length; start += EXTRACT_BATCH_SIZE) {
        const batch = jobs.slice(start, start + EXTRACT_BATCH_SIZE);
        setTab2Status(`Reading uploaded context (${start}/${jobs.length} done)...`);
        const batchResults = await Promise.all(
          batch.map((job) =>
            invoke('analyze', {
              issueKey,
              mode: 'tab2-extract',
              chunkText: job.text,
              sourceLabel: job.label,
              ticketSummary: ticketMeta.summary,
            })
          )
        );
        for (let bi = 0; bi < batch.length; bi++) {
          const res = batchResults[bi];
          if (res?.error) throw new Error(res.error);
          noteSections[start + bi] = `--- ${batch[bi].label} ---\n${res?.notes || ''}`;
        }
      }
      const combinedNotes = noteSections.join('\n\n');

      // 3) Preparation guide Part 1 (rules 1-4) — render immediately on return
      setTab2Status('Writing your preparation guide (Part 1/2)...');
      const part1Res = await invoke('analyze', {
        issueKey,
        mode: 'tab2-part1',
        extractedNotes: combinedNotes,
        ticketSummary: ticketMeta.summary,
        ticketDescription: ticketMeta.description,
      });
      if (part1Res?.error) throw new Error(part1Res.error);
      const part1Markdown = part1Res?.analysis?.tab2Part1Markdown || '';
      if (!part1Markdown.trim()) throw new Error('Part 1 returned empty text — please try again.');
      setTab2Analysis((prev) => ({ ...prev, tab2Part1Markdown: part1Markdown }));

      // 4) Part 2 (rule 5) — continues seamlessly from Part 1, then appended
      setTab2Status('Finishing your preparation guide (Part 2/2)...');
      const part2Res = await invoke('analyze', {
        issueKey,
        mode: 'tab2-part2',
        extractedNotes: combinedNotes,
        part1Text: part1Markdown,
        ticketSummary: ticketMeta.summary,
        ticketDescription: ticketMeta.description,
      });
      if (part2Res?.error) throw new Error(part2Res.error);
      const part2Markdown = part2Res?.analysis?.tab2Part2Markdown || '';
      setTab2Analysis((prev) => ({ ...prev, tab2Part2Markdown: part2Markdown }));

      // 5) Persist the combined guide via the separate lightweight save
      //    (neither LLM call pays the ~2s KVS latency). A save failure must
      //    not discard the already-rendered guide, so failures only warn.
      try {
        await invoke('tab2-save', {
          issueKey,
          tab2Part1Markdown: part1Markdown,
          tab2Part2Markdown: part2Markdown,
          model: part2Res?.model || '',
        });
      } catch (e) {
        console.warn('[TicketBuddy] tab2-save failed (guide still shown):', e);
      }
    } catch (e) {
      console.error('[TicketBuddy] tab2 chain failed:', e);
      setError((prev) => ({ ...prev, tab2: `Analysis failed: ${e?.message || e}` }));
    } finally {
      setTab2Status('');
      setLoading((prev) => ({ ...prev, tab2: false }));
    }
  };

  const handleAskRovo = async () => {
    const prepText = [tab2Analysis?.tab2Part1Markdown, tab2Analysis?.tab2Part2Markdown]
      .filter(Boolean)
      .join('\n\n');
    if (!prepText.trim()) {
      alert('Nothing loaded yet — run "Analyze with Atlassian AI" first.');
      return;
    }
    try {
      const prompt = `I'm working on ticket ${issueKey || 'this issue'}. Here is my preparation guide so far:\n\n${prepText}\n\nWhat should I do next?`;
      await rovo.open({
        agentName: 'TicketBuddy',
        agentKey: 'ticket-buddy-agent',
        prompt,
      });
    } catch (e) {
      setError({ ...error, tab2: `Rovo open failed: ${e}` });
    }
  };

  // ---- Tab 2 render flags ----
  // The top-right action cluster appears ONLY when both parts are complete and
  // no run is in progress. tab2Analysis is merged from saved KVS state on
  // mount, so this is also true when reopening a ticket with a stored guide.
  const hasBothTab2Parts = !!(tab2Analysis?.tab2Part1Markdown && tab2Analysis?.tab2Part2Markdown);
  const tab2HasOutput = !!(tab2Analysis?.tab2Part1Markdown || tab2Analysis?.tab2Part2Markdown);

  // ---- Render ----
  if (!issueKey) {
    return (
      <Box padding="space.100">
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center">
            <Image
              src="https://github.com/umeshSinghVerma/TicketBuddy/blob/master/src/resources/logo.png?raw=true"
              alt="TicketBuddy"
              width={26}
              height={26}
            />
            <Heading size="medium">TicketBuddy</Heading>
          </Inline>
          <SectionMessage appearance="warning" title="No issue context">
            <Text>TicketBuddy needs to run inside a Jira issue panel. Open any Jira issue to get started.</Text>
          </SectionMessage>
        </Stack>
      </Box>
    );
  }

  // Brief initializing state — avoids Forge's default grey skeleton
  if (isInitializing) {
    return (
      <Box padding="space.100">
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center">
            <Image
              src="https://github.com/umeshSinghVerma/TicketBuddy/blob/master/src/resources/logo.png?raw=true"
              alt="TicketBuddy"
              width={26}
              height={26}
            />
            <Heading size="medium">TicketBuddy</Heading>
            <Badge appearance="added">Loading…</Badge>
          </Inline>
          <Text size="small" color="subtle">
            Fetching ticket context…
          </Text>
        </Stack>
      </Box>
    );
  }

  return (
    <Box padding="space.100" xcss={fullWidthBoxStyles}>
      {initError && (
        <SectionMessage appearance="error" title="Initialization error">
          <Text>{initError}</Text>
        </SectionMessage>
      )}

      {/* Repo URL input (shared) */}
      <Stack space="space.025" alignInline="stretch">
        <Textfield
          label="GitHub repository"
          placeholder="https://github.com/owner/repo — auto-detected from ticket links"
          value={repoUrl}
          onChange={(e) => { repoEditedRef.current = true; setRepoUrl(e.target.value); }}
          isRequired
          elemBeforeInput={
            <Inline space="space.100" alignBlock="center">
              <Box paddingInlineStart="space.100">
                <Image
                  src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='%2324292f'><path d='M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z'/></svg>"
                  alt="GitHub"
                  width={16}
                  height={16}
                />
              </Box>
            </Inline>
          }
        />
        <HelperMessage>
          Detected from the ticket&apos;s remote links/description. Edit if needed.
        </HelperMessage>
      </Stack>

      <Box paddingBlockStart="space.150" xcss={fullWidthBoxStyles}>
        <Tabs defaultSelectedTab="tab1" appearance="fitted">
        <TabList>
          <Tab id="tab1">Simplify Ticket</Tab>
          <Tab id="tab2">Preparation</Tab>
        </TabList>

        {/* ============================ TAB 1 ============================ */}
        <TabPanel id="tab1">
          {/* Full-width wrapper inside TabPanel so empty-state card stretches */}
          <Box xcss={fullWidthBoxStyles}>
            {error.tab1 && (
              <SectionMessage appearance="error" title="Error">
                <Text>{error.tab1}</Text>
              </SectionMessage>
            )}

            {/* Vertical spacer + content with clear gaps - stretch to full panel width */}
            <Stack space="space.100" alignInline="stretch">
            {/* Clean layout spacer for breathing room below tab underline */}
            <Box paddingBlock="space.050" />

            {/* ONE persistent bordered card across all 3 Tab 1 states:
                idle → loading → result. Never unmounts, so the panel never
                collapses or jumps. Idle/loading content is centered with
                symmetric padding + aligned primitives; the result state flows
                top-left inside the box. */}
            {!((tab1Analysis?.part1Text || tab1Analysis?.markdown) && (!loadingPart1 || loadingPart2)) ? (
              /* Idle & loading share ONE identical symmetric wrapper: equal
                 top/bottom padding centers the content without minHeight or
                 CSS flex. Both states keep the same two-line footprint so the
                 box stays steady when the button swaps to a spinner. */
              <Box xcss={tab1CardBaseStyles} paddingBlock="space.500" paddingInline="space.300">
                <Stack space="space.150" alignInline="center" alignBlock="center">
                  <Inline space="space.100" alignBlock="center" alignInline="center">
                    {loadingPart1 || loadingPart2 ? (
                      <>
                        <Spinner size="small" />
                        <Text size="small" color="subtle">Analyzing ticket...</Text>
                      </>
                    ) : (
                      <>
                        {/* Subtle accent icon badge (24x24px, soft teal/blue tint with sparkle) */}
                        <Box
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: '50%',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: 'var(--ds-background-accent-blue-subtlest, #E8F4FD)',
                          }}
                        >
                          <Image
                            src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%230052CC' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><polygon points='12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2'/></svg>"
                            alt=""
                            width={14}
                            height={14}
                          />
                        </Box>
                        <Button
                          appearance="default"
                          onClick={handleSimplify}
                          isDisabled={loadingPart1}
                        >
                          Simplify ticket
                        </Button>
                      </>
                    )}
                  </Inline>
                  {/* Matching subtle second line keeps the footprint identical
                      between idle and loading so the box never jumps on click */}
                  <Text size="small" color="subtle" align="center">
                    {loadingPart1 || loadingPart2
                      ? 'This only takes a moment.'
                      : 'Turn this ticket into a calm, jargon-free walkthrough.'}
                  </Text>
                </Stack>
              </Box>
            ) : (
              /* Result state — same dashed box, reading padding, content
                 pinned top-left. No height cap: the explanation grows naturally. */
              <Box xcss={tab1CardBaseStyles} padding="space.300">
                <Inline alignBlock="start" spread="space-between">
                  {/* Explanation content column */}
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    {/* Combined Markdown (Part 1 + Part 2) or Part 1 only while Part 2 loads */}
                    {renderExplanation(tab1Analysis?.markdown || tab1Analysis?.part1Text || '')}

                    {/* Subtle loading line at the bottom while Part 2 generates */}
                    {loadingPart2 && (
                      <Inline space="space.075" alignBlock="center" style={{ paddingBlockStart: 'space.150' }}>
                        <Spinner size="small" />
                        <Text size="small" color="subtle">Finishing up...</Text>
                      </Inline>
                    )}

                    {/* Legacy: structured sections (for backward compatibility with full analysis) */}
                    {!tab1Analysis?.markdown && !tab1Analysis?.part1Text && (
                      <>
                    <Stack space="space.050">
                      <Heading size="small">What&apos;s this ticket about?</Heading>
                      <Inline space="space.050">
                        <Text weight="bold">Summary:</Text>
                        <Text>{tab1Analysis?.plainEnglishSummary || '—'}</Text>
                      </Inline>
                      <Inline space="space.050">
                        <Text weight="bold">Analogy:</Text>
                        <Text>{tab1Analysis?.everydayAnalogy || '—'}</Text>
                      </Inline>
                    </Stack>

                    <Stack space="space.050">
                      <Heading size="small">Codebase map</Heading>
                      {tab1Analysis?.codebaseMap?.length ? (
                        <Stack space="space.050">
                          {safeMap(tab1Analysis.codebaseMap, (c, i) => (
                            <Inline key={i} space="space.050">
                              <Text weight="bold">{c?.path || ''}</Text>
                              <Text size="small" color="subtle"> — {c?.oneLiner || ''}</Text>
                            </Inline>
                          ))}
                        </Stack>
                      ) : (
                        <SectionMessage appearance="info">
                          <Text>No codebase map available.</Text>
                        </SectionMessage>
                      )}
                    </Stack>

                    <Stack space="space.050">
                      <Heading size="small">Step-by-step checklist</Heading>
                      {tab1Analysis?.steps?.length ? (
                        <Stack space="space.050">
                          {safeMap(tab1Analysis.steps, (s, i) => (
                            <Box key={i} padding="space.050" style={{ borderLeft: '2px solid var(--ds-border-focused, #0052cc)' }}>
                              <Inline space="space.050">
                                <Text weight="bold">{s?.stepNumber && s?.stepNumber > 0 ? s?.stepNumber : i + 1}. {s?.title || 'Untitled step'}</Text>
                              </Inline>
                              <Text size="small" color="subtle">{s?.filePath || '-'}</Text>
                              <Text size="small">{s?.explanation || '-'}</Text>
                              <Text size="small" color="subtle">Hint: {s?.codeHint || '-'}</Text>
                            </Box>
                          ))}
                        </Stack>
                      ) : (
                        <SectionMessage appearance="info">
                          <Text>No steps generated.</Text>
                        </SectionMessage>
                      )}
                    </Stack>
                  </>
                )}
                  </Box>

                  {/* Icon-only re-analyze button, pinned to the top-right corner of the card */}
                  <Box style={{ flexShrink: 0, paddingInlineStart: 'space.150' }}>
                    <Tooltip content="Re-analyze ticket">
                      <Button
                        appearance="subtle"
                        spacing="none"
                        iconBefore="refresh"
                        onClick={handleSimplify}
                        isDisabled={loadingPart1 || loadingPart2}
                      />
                    </Tooltip>
                  </Box>
                </Inline>
              </Box>
            )}
          </Stack>
          </Box>
        </TabPanel>

        {/* ============================ TAB 2 ============================ */}
        <TabPanel id="tab2">
          {/* Full-width wrapper (same xcss as Tab 1) + stretch alignment —
              without both, Stack children shrink to content width and the
              dashed box stops at the dropzones' width instead of 100% */}
          <Box xcss={fullWidthBoxStyles}>
          {/* Entire tab contents wrapped for breathing room below tab underline */}
          <Stack space="space.100" alignInline="stretch">
            {/* Clean layout spacer for breathing room below tab underline */}
            <Box paddingBlock="space.050" />

            {/* Upload row: action cluster on the left slot (empty spacer when
                hidden so the dropzones never jump), and BOTH dropzones grouped
                together in one inner Inline pinned to the RIGHT (fixed gap,
                locked widths) in every state */}
            <Inline alignBlock="center" spread="space-between" space="space.300" shouldWrap={false}>
              {/* Left slot: star + Ask Rovo block (vertically centered against
                  the dropzone row) when both parts are done; empty Box otherwise
                  keeps the dropzones pinned right with no horizontal jump */}
              {hasBothTab2Parts && !loading.tab2 ? (
                <Stack alignInline="start" space="space.050">
                  <Inline alignBlock="center" space="space.100">
                    {/* Same blue star icon badge as Tab 1's Simplify ticket row */}
                    <Box
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: '50%',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'var(--ds-background-accent-blue-subtlest, #E8F4FD)',
                      }}
                    >
                      <Image
                        src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%230052CC' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><polygon points='12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2'/></svg>"
                        alt=""
                        width={14}
                        height={14}
                      />
                    </Box>
                    <Button appearance="default" onClick={handleAskRovo}>
                      Ask Rovo
                    </Button>
                  </Inline>
                  <Text size="small" color="subtle">
                    Ask follow-ups about this guide
                  </Text>
                </Stack>
              ) : (
                <Box />
              )}

              {/* Right slot: Teams + Slack dropzones always adjacent, pinned right */}
              <Inline space="space.300" alignBlock="start">
                {/* Teams: Microsoft Teams Logo (fixed top) + Meeting transcript FilePicker + chips */}
                <Stack space="space.050">
                  <Inline space="space.150" alignBlock="start" shouldWrap={false}>
                    {/* Logo anchored at top with top padding to vertically center against FilePicker box */}
                    <Box
                      style={{ width: 32, height: 32, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                      paddingBlockStart="space.150"
                      paddingBlockEnd="space.250"
                    >
                      <Image
                        src="https://github.com/umeshSinghVerma/TicketBuddy/blob/master/src/resources/teams.svg?raw=true"
                        alt="Microsoft Teams"
                        width={32}
                        height={32}
                      />
                    </Box>
                    {/* FilePicker + chips in a separate Stack that grows downward independently */}
                    <Stack space="space.025" alignBlock="start">
                      <FilePicker
                        onChange={onMeetingChange}
                        accept={['text/plain']}
                        description="Drop Meeting transcript for reference"
                      />
                      {/* Meeting transcript file chips — aligned with FilePicker left edge */}
                      {meetingFiles.length > 0 && (
                        <Stack space="space.025">
                          {meetingFiles.map((file, idx) => (
                            <Inline key={idx} space="space.050" alignBlock="center" shouldWrap={false}>
                              {/* Width-capped filename (truncated + native maxLines);
                                  tooltip still reveals the full name on hover */}
                              <Box xcss={fileChipMaxWidthStyles}>
                                <Tooltip content={file.name}>
                                  <Text size="small" color="subtle" maxLines={1}>
                                    {truncateFileName(file.name)}
                                  </Text>
                                </Tooltip>
                              </Box>
                              <Button
                                appearance="subtle"
                                spacing="compact"
                                onClick={() => removeMeetingFile(idx)}
                                aria-label={`Remove ${file.name}`}
                              >
                                ×
                              </Button>
                            </Inline>
                          ))}
                        </Stack>
                      )}
                    </Stack>
                  </Inline>
                </Stack>

                {/* Slack: Slack Logo (fixed top) + Slack messages FilePicker + chips */}
                <Stack space="space.050">
                  <Inline space="space.150" alignBlock="start" shouldWrap={false}>
                    {/* Logo anchored at top with top padding to vertically center against FilePicker box */}
                    <Box
                      style={{ width: 32, height: 32, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                      paddingBlockStart="space.150"
                      paddingBlockEnd="space.250"
                    >
                      <Image
                        src="https://github.com/umeshSinghVerma/TicketBuddy/blob/master/src/resources/slack.svg?raw=true"
                        alt="Slack"
                        width={32}
                        height={32}
                      />
                    </Box>
                    {/* FilePicker + chips in a separate Stack that grows downward independently */}
                    <Stack space="space.025" alignBlock="start">
                      <FilePicker
                        onChange={onSlackChange}
                        accept={['text/plain']}
                        description="Drop Slack conversation for reference"
                      />
                      {/* Slack messages file chips — aligned with FilePicker left edge */}
                      {slackFiles.length > 0 && (
                        <Stack space="space.025">
                          {slackFiles.map((file, idx) => (
                            <Inline key={idx} space="space.050" alignBlock="center" shouldWrap={false}>
                              {/* Width-capped filename (truncated + native maxLines);
                                  tooltip still reveals the full name on hover */}
                              <Box xcss={fileChipMaxWidthStyles}>
                                <Tooltip content={file.name}>
                                  <Text size="small" color="subtle" maxLines={1}>
                                    {truncateFileName(file.name)}
                                  </Text>
                                </Tooltip>
                              </Box>
                              <Button
                                appearance="subtle"
                                spacing="compact"
                                onClick={() => removeSlackFile(idx)}
                                aria-label={`Remove ${file.name}`}
                              >
                                ×
                              </Button>
                            </Inline>
                          ))}
                        </Stack>
                      )}
                    </Stack>
                  </Inline>
                </Stack>
              </Inline>
            </Inline>

            {/* ONE persistent full-width dashed box across idle → loading →
                Part 1 → complete, styled with the exact same constant Tab 1
                uses. The Analyze button lives INSIDE this box (idle), never as
                a separate row that could shift the layout. */}
            {tab2HasOutput ? (
              /* Result state: reading padding, top-left content — and the exact
                 same top-right icon-only reload layout Tab 1 uses */
              <Box xcss={tab1CardBaseStyles} padding="space.300">
                <Inline alignBlock="start" spread="space-between">
                  {/* Explanation content column */}
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    {renderExplanation(
                      [tab2Analysis?.tab2Part1Markdown, tab2Analysis?.tab2Part2Markdown].filter(Boolean).join('\n\n')
                    )}
                    {/* Bottom indicator while Part 2 generates — below the Part 1 output */}
                    {loading.tab2 && !tab2Analysis?.tab2Part2Markdown && (
                      <Box paddingBlockStart="space.150">
                        <Inline space="space.100" alignBlock="center">
                          <Spinner size="small" />
                          <Text size="small" color="subtle">Finishing up...</Text>
                        </Inline>
                      </Box>
                    )}
                  </Box>

                  {/* Icon-only re-analyze button, pinned to the top-right corner of the card */}
                  <Box style={{ flexShrink: 0, paddingInlineStart: 'space.150' }}>
                    <Tooltip content="Re-analyze">
                      <Button
                        appearance="subtle"
                        spacing="none"
                        iconBefore="refresh"
                        onClick={handleAnalyzeTab2}
                        isDisabled={loading.tab2}
                      />
                    </Tooltip>
                  </Box>
                </Inline>
              </Box>
            ) : (
              /* Idle / initial-loading / inline-error share ONE compact box */
              <Box xcss={tab1CardBaseStyles} paddingBlock="space.500" paddingInline="space.300">
                <Stack space="space.150" alignInline="center" alignBlock="center">
                  {loading.tab2 ? (
                    /* Initial loading: spinner dead center, no button */
                    <Inline space="space.100" alignBlock="center" alignInline="center">
                      <Spinner size="small" />
                      <Text size="small" color="subtle">{tab2Status || 'Reading uploaded context...'}</Text>
                    </Inline>
                  ) : (
                    <>
                      {error.tab2 && (
                        /* Compact inline runtime error — inside the box, never a
                           floating banner that shifts the dropzones */
                        <Text size="small" color="color.text.accent.red" align="center">
                          {error.tab2}
                        </Text>
                      )}
                      <Inline space="space.100" alignBlock="center" alignInline="center">
                        {/* Same blue star icon badge as Tab 1's Simplify ticket row */}
                        <Box
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: '50%',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: 'var(--ds-background-accent-blue-subtlest, #E8F4FD)',
                          }}
                        >
                          <Image
                            src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%230052CC' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><polygon points='12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2'/></svg>"
                            alt=""
                            width={14}
                            height={14}
                          />
                        </Box>
                        <Button appearance="default" onClick={handleAnalyzeTab2}>
                          Analyze with Atlassian AI
                        </Button>
                      </Inline>
                      <Text size="small" color="subtle" align="center">
                        {uploadHint || 'Turn your meeting and Slack notes into a clear prep guide.'}
                      </Text>
                    </>
                  )}
                </Stack>
              </Box>
            )}
          </Stack>
          </Box>
        </TabPanel>
      </Tabs>
    </Box>
    </Box>
  );
};

ForgeReconciler.render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);