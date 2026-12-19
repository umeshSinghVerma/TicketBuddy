import React, { useState, useEffect, useCallback, Component } from 'react';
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
} from '@forge/react';
import { invoke, rovo } from '@forge/bridge';
import { useProductContext } from '@forge/react';
import { parseExplanationBlocks, parseInlineSegments } from './markdownParser';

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
const CODE_TEXT_SIZE = 'small'; // inline code slightly smaller than body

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
          return (
            <Text
              as="span"
              size={CODE_TEXT_SIZE}
              key={key}
              style={{
                fontFamily: 'monospace',
                backgroundColor: 'var(--ds-background-accent-gray-subtlest, #f0f0f0)',
                padding: '1px 4px',
                borderRadius: '3px',
              }}
            >
              {seg.content}
            </Text>
          );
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

function formatJargon(dict) {
  return safeMap(dict, (d) => ({
    term: d?.term || d?.Term || '',
    meaning: d?.simpleMeaning || d?.Meaning || '',
  }));
}

function formatMeetingStory(story) {
  return safeMap(story, (m) => ({
    who: m?.who || 'Unknown',
    whatHappened: m?.whatHappened || '',
    whyItMatters: m?.whyItMatters || '',
  }));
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
  meetingStory: [],
  warnings: [],
  jargonDictionary: [],
};

// ---------------------------------------------------------------------------
// xcss style for empty-state card (module-level, not inline)
// ---------------------------------------------------------------------------
const emptyStateCardStyles = xcss({
  borderColor: 'color.border',
  borderStyle: 'dashed',
  borderWidth: 'border.width',
  borderRadius: 'radius.xlarge',
  padding: 'space.400',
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
// Main Panel
// ---------------------------------------------------------------------------

const App = () => {
  const ctx = useProductContext();
  const issueKey = ctx?.extension?.issueKey || ctx?.extension?.issue?.key;

  console.debug('[TicketBuddy] context:', ctx);
  console.debug('[TicketBuddy] issueKey:', issueKey);

  // ---- Shared state ----
  const [repoUrl, setRepoUrl] = useState('');
  const [tab1Analysis, setTab1Analysis] = useState({
    plainEnglishSummary: '',
    everydayAnalogy: '',
    codebaseMap: [],
    steps: [],
    markdown: '', // new: raw Markdown from tab1-only fast path
  });
  const [tab2Analysis, setTab2Analysis] = useState({
    meetingStory: [],
    warnings: [],
    jargonDictionary: [],
  });
  const [loading, setLoading] = useState({ tab1: false, tab2: false });
  const [error, setError] = useState({ tab1: '', tab2: '' });
  const [initError, setInitError] = useState('');
  const [isInitializing, setIsInitializing] = useState(true);

  // ---- Tab 2 upload state (support multiple files per side) ----
  const [meetingFiles, setMeetingFiles] = useState([]); // array of { name, text }
  const [slackFiles, setSlackFiles] = useState([]);     // array of { name, text }

  // Derived combined text for analysis
  const meetingText = meetingFiles.map(f => f.text).join('\n\n---\n\n');
  const slackText = slackFiles.map(f => f.text).join('\n\n---\n\n');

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
        if (ticketRes?.repoUrl) setRepoUrl(ticketRes.repoUrl);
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

  // ---- Common: run analyze with given payload ----
  const runAnalyze = useCallback(
    async (payload, tab) => {
      if (!issueKey) {
        setError({ ...error, [tab]: 'No issue context available.' });
        return;
      }
      setLoading({ ...loading, [tab]: true });
      setError({ ...error, [tab]: '' });
      try {
        const res = await invoke('analyze', { issueKey, ...payload });
        console.debug('[TicketBuddy] analyze response FULL:', JSON.stringify(res, null, 2));
        console.debug('[TicketBuddy] analyze response keys:', res ? Object.keys(res) : 'null');
        console.debug('[TicketBuddy] analysis keys:', res?.analysis ? Object.keys(res.analysis) : 'null');
        if (res?.source === 'fallback') {
          console.warn('TicketBuddy: using fallback analysis', res.fallbackReason);
        }
        // Handle both error responses and successful responses
        if (res?.error) {
          setError({ ...error, [tab]: `Analysis error: ${res.error}` });
          return;
        }
        // DEFENSIVE: normalize all array fields so nothing is ever undefined
        const rawTab1 = res?.analysis?.tab1 || {};
        const rawTab2 = res?.analysis?.tab2 || {};
        const tab1Markdown = res?.analysis?.tab1Markdown || '';
        const safeTab1 = {
          plainEnglishSummary: rawTab1.plainEnglishSummary || '',
          everydayAnalogy: rawTab1.everydayAnalogy || '',
          codebaseMap: toArray(rawTab1.codebaseMap),
          steps: toArray(rawTab1.steps),
          markdown: tab1Markdown,
        };
        const safeTab2 = {
          meetingStory: toArray(rawTab2.meetingStory),
          warnings: toArray(rawTab2.warnings),
          jargonDictionary: toArray(rawTab2.jargonDictionary),
        };
        if (tab === 'tab1') {
          setTab1Analysis(safeTab1);
          setTab2Analysis(safeTab2); // also save tab2 output
        } else {
          setTab2Analysis(safeTab2);
          setTab1Analysis(safeTab1); // also save tab1 output
        }
      } catch (e) {
        console.error('[TicketBuddy] analyze invoke failed:', e);
        setError({ ...error, [tab]: `Analysis failed: ${e}` });
      } finally {
        setLoading({ ...loading, [tab]: false });
      }
    },
    [issueKey, loading, error]
  );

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
    setMeetingFiles(prev => [...prev, ...newFiles]);
  };

  const onSlackChange = (files) => {
    const newFiles = toArray(files).map(f => ({ name: f.name, text: decodeFileData(f.data) }));
    if (newFiles.length === 0) return;
    setSlackFiles(prev => [...prev, ...newFiles]);
  };

  const removeMeetingFile = (index) => {
    setMeetingFiles(prev => prev.filter((_, i) => i !== index));
  };

  const removeSlackFile = (index) => {
    setSlackFiles(prev => prev.filter((_, i) => i !== index));
  };

  const loadBookReadsSample = async () => {
    // Import sample data dynamically to avoid bundling in prod if unused
    try {
      const { bookReadsSample } = await import('../sampleData/bookReadsSample.js');
      setRepoUrl(bookReadsSample.repoUrl);
      setMeetingFiles([{ name: 'meeting-transcript.txt (sample)', text: bookReadsSample.meetingTranscript }]);
      setSlackFiles([{ name: 'slack-messages.txt (sample)', text: bookReadsSample.slackMessages }]);
      // Auto-run analyze so 1-click demo works
      await runAnalyze(
        {
          repoUrl: bookReadsSample.repoUrl,
          meeting: bookReadsSample.meetingTranscript,
          slack: bookReadsSample.slackMessages,
          fileMap: bookReadsSample.fileMap,
        },
        'tab2'
      );
    } catch (e) {
      setError({ ...error, tab2: `Failed to load sample: ${e}` });
    }
  };

  const handleAnalyzeTab2 = () => {
    if (!repoUrl.trim()) {
      setError({ ...error, tab2: 'Please enter or detect the GitHub repo URL first.' });
      return;
    }
    runAnalyze({ repoUrl, meeting: meetingText, slack: slackText }, 'tab2');
  };

  const handleAskRovo = async () => {
    if (!tab2Analysis?.meetingStory?.length && !tab2Analysis?.warnings?.length) {
      alert('Nothing loaded yet — run "Analyze with Atlassian AI" first.');
      return;
    }
    try {
      // Build a concise prompt from Tab 2 context for Rovo
      const parts = [];
      if (tab2Analysis?.meetingStory?.length) {
        parts.push('Meeting summary:\n' + safeMap(tab2Analysis.meetingStory, (m) => `${m?.who}: ${m?.whatHappened}`).join('\n'));
      }
      if (tab2Analysis?.warnings?.length) {
        parts.push('⚠️ Warnings:\n' + safeMap(tab2Analysis.warnings, (w) => w).join('\n'));
      }
      if (tab2Analysis?.jargonDictionary?.length) {
        parts.push('Jargon:\n' + safeMap(tab2Analysis.jargonDictionary, (j) => `${j?.term}: ${j?.simpleMeaning}`).join('\n'));
      }
      const prompt = `I'm working on ticket ${issueKey || 'this issue'}. ${parts.join('\n\n')} What should I do next?`;
      await rovo.open({
        agentName: 'TicketBuddy',
        agentKey: 'ticket-buddy-agent',
        prompt,
      });
    } catch (e) {
      setError({ ...error, tab2: `Rovo open failed: ${e}` });
    }
  };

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
          onChange={(e) => setRepoUrl(e.target.value)}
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

            {/* Show loading indicator while Part 1 is analyzing */}
            {loadingPart1 && (
              <Stack space="space.100" style={{ marginBlockStart: 'space.100' }} alignInline="stretch">
                <Inline space="space.100" alignBlock="center">
                  <Spinner size="small" />
                  <Text size="small" color="subtle">Analyzing ticket (Part 1/2)…</Text>
                </Inline>
              </Stack>
            )}

            {/* Initial empty state: dashed card with Simplify ticket button */}
            {!loadingPart1 && !loadingPart2 && !tab1Analysis?.markdown && !tab1Analysis?.part1Text && !(
              tab1Analysis?.plainEnglishSummary ||
              tab1Analysis?.everydayAnalogy ||
              (tab1Analysis?.codebaseMap?.length ?? 0) > 0 ||
              (tab1Analysis?.steps?.length ?? 0) > 0
            ) && (
              <Box xcss={emptyStateCardStyles}>
                <Stack space="space.150" alignInline="center">
                  <Inline space="space.100" alignBlock="center">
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
                  </Inline>
                  <Text size="small" color="subtle" align="center">
                    Get a plain-English explanation in two fast parts.
                  </Text>
                </Stack>
              </Box>
            )}

            {/* Show Part 1 immediately when available, and Part 2 when ready */}
            {(tab1Analysis?.part1Text || tab1Analysis?.markdown) && (!loadingPart1 || loadingPart2) && (
              <Stack space="space.150" style={{ marginBlockStart: 'space.100' }} alignInline="stretch">
                {/* Re-analyze action button at top of results */}
                <Stack space="space.100" alignInline="center">
                  <Inline space="space.100" alignBlock="center">
                    <Button
                      appearance="secondary"
                      onClick={handleSimplify}
                      isDisabled={loadingPart1 || loadingPart2}
                    >
                      Re-analyze ticket
                    </Button>
                  </Inline>
                </Stack>

                {/* Combined Markdown (Part 1 + Part 2) or Part 1 only while Part 2 loads */}
                <Box padding="space.100" style={{ borderRadius: 'border.radius', backgroundColor: 'var(--ds-background-accent-gray-subtlest, #f8f9fa)' }}>
                  {renderExplanation(tab1Analysis?.markdown || tab1Analysis?.part1Text || '')}
                </Box>

                {/* Subtle loading indicator at bottom while Part 2 generates */}
                {loadingPart2 && (
                  <Inline space="space.075" alignBlock="center" style={{ paddingBlockStart: 'space.050' }}>
                    <Spinner size="small" />
                    <Text size="small" color="subtle">Finishing explanation (Part 2/2)…</Text>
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
              </Stack>
            )}
          </Stack>
          </Box>
        </TabPanel>

        {/* ============================ TAB 2 ============================ */}
        <TabPanel id="tab2">
          {error.tab2 && (
            <SectionMessage appearance="error" title="Error">
              <Text>{error.tab2}</Text>
            </SectionMessage>
          )}

          {/* Entire tab contents wrapped for breathing room below tab underline */}
          <Stack space="space.100">
            {/* Clean layout spacer for breathing room below tab underline */}
            <Box paddingBlock="space.050" />

            {/* Upload row: Teams logo + box on far left, Slack logo + box on far right — single horizontal line with wide gap */}
            <Box width="100%">
              <Inline alignBlock="start" spread="space-between" shouldWrap={false}>
                {/* Left Group: Microsoft Teams Logo (fixed top) + Meeting transcript FilePicker + chips */}
                <Stack space="space.050" style={{ flexShrink: 0 }}>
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
                              <Text
                                size="small"
                                color="subtle"
                                style={{
                                  maxWidth: '160px',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {file.name}
                              </Text>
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

                {/* Spacer: wide horizontal gap between the two groups */}
                <Box paddingInline="space.400" />

                {/* Right Group: Slack Logo (fixed top) + Slack messages FilePicker + chips */}
                <Stack space="space.050" style={{ flexShrink: 0 }}>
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
                              <Text
                                size="small"
                                color="subtle"
                                style={{
                                  maxWidth: '160px',
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {file.name}
                              </Text>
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
            </Box>

            {/* Action row with generous top/bottom spacing */}
            <Box paddingBlockStart="space.200" paddingBlockEnd="space.200">
              <Inline space="space.100">
                <Button appearance="primary" onClick={handleAnalyzeTab2} isLoading={loading.tab2}>
                  {loading.tab2 ? 'Analyzing…' : 'Analyze with Atlassian AI'}
                </Button>
                <Button onClick={loadBookReadsSample} isLoading={loading.tab2}>
                  Load BookReads sample
                </Button>
              </Inline>
            </Box>

            {/* Show loading indicator while analyzing */}
            {loading.tab2 && (
              <Stack space="space.100" style={{ marginBlockStart: 'space.100' }}>
                <Inline space="space.100" alignBlock="center">
                  <Spinner size="small" />
                  <Text size="small" color="subtle">Analyzing meeting transcript and Slack messages…</Text>
                </Inline>
              </Stack>
            )}

            {/* Show generated content only after analysis completes (has data) and not loading */}
            {(
              (tab2Analysis?.meetingStory?.length ?? 0) > 0 ||
              (tab2Analysis?.warnings?.length ?? 0) > 0 ||
              (tab2Analysis?.jargonDictionary?.length ?? 0) > 0
            ) && !loading.tab2 && (
              <Stack space="space.300" style={{ marginBlockStart: 'space.100' }}>
                <Stack space="space.050">
                  <Heading size="small">Meeting story</Heading>
                  {(tab2Analysis?.meetingStory?.length ?? 0) > 0 ? (
                    <Stack space="space.050">
                      {safeMap(tab2Analysis.meetingStory, (m, i) => (
                        <Box key={i} padding="space.050" style={{ borderLeft: '2px solid var(--ds-border-focused, #0052cc)' }}>
                          <Text weight="bold">{m?.who || 'Unknown'}</Text>
                          <Text size="small">{m?.whatHappened || ''}</Text>
                          <Text size="small" color="subtle">{m?.whyItMatters || ''}</Text>
                        </Box>
                      ))}
                    </Stack>
                  ) : (
                    <SectionMessage appearance="info">
                      <Text>No meeting story extracted.</Text>
                    </SectionMessage>
                  )}
                </Stack>

                <Stack space="space.050">
                  <Heading size="small">⚠️ Warnings — Do not touch / Watch out</Heading>
                  {(tab2Analysis?.warnings?.length ?? 0) > 0 ? (
                    <Stack space="space.050">
                      {safeMap(tab2Analysis.warnings, (w, i) => (
                        <SectionMessage key={i} appearance="warning">
                          <Text>{w}</Text>
                        </SectionMessage>
                      ))}
                    </Stack>
                  ) : (
                    <SectionMessage appearance="info">
                      <Text>No warnings generated.</Text>
                    </SectionMessage>
                  )}
                </Stack>

                <Stack space="space.050">
                  <Heading size="small">Jargon dictionary</Heading>
                  {(tab2Analysis?.jargonDictionary?.length ?? 0) > 0 ? (
                    <Stack space="space.050">
                      {safeMap(formatJargon(tab2Analysis.jargonDictionary), (j, i) => (
                        <Inline key={i} space="space.050">
                          <Text weight="bold">{j?.term || ''}</Text>
                          <Text size="small" color="subtle">{j?.meaning || ''}</Text>
                        </Inline>
                      ))}
                    </Stack>
                  ) : (
                    <SectionMessage appearance="info">
                      <Text>No jargon terms detected in the uploaded text.</Text>
                    </SectionMessage>
                  )}
                </Stack>

                <Stack space="space.075">
                  <Button appearance="primary" onClick={handleAskRovo}>
                    Ask TicketBuddy in Rovo
                  </Button>
                  <Text size="small" color="subtle">
                    Opens Rovo Chat with all this context pre-loaded.
                  </Text>
                </Stack>
              </Stack>
            )}
          </Stack>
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