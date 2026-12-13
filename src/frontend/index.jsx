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
        setTab1Analysis({ ...defaultTab1, ...(analysisRes?.analysis?.tab1 || {}) });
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
        const safeTab1 = {
          plainEnglishSummary: rawTab1.plainEnglishSummary || '',
          everydayAnalogy: rawTab1.everydayAnalogy || '',
          codebaseMap: toArray(rawTab1.codebaseMap),
          steps: toArray(rawTab1.steps),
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

  // ---- Tab 1: Simplify Ticket ----
  const handleSimplify = () => {
    // Fast path: analyze ONLY the Jira ticket (summary + description) for Tab 1
    // No GitHub fetching, no meeting/slack - just the ticket itself
    runAnalyze({ repoUrl: repoUrl.trim() || undefined, mode: 'tab1' }, 'tab1');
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

            {/* Show loading indicator while analyzing */}
            {loading.tab1 && (
              <Stack space="space.100" style={{ marginBlockStart: 'space.100' }} alignInline="stretch">
                <Inline space="space.100" alignBlock="center">
                  <Spinner size="small" />
                  <Text size="small" color="subtle">Analyzing ticket with Atlassian AI…</Text>
                </Inline>
              </Stack>
            )}

            {/* Initial empty state: dashed card with Simplify ticket button */}
            {!loading.tab1 && !(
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
                      isDisabled={loading.tab1}
                    >
                      Simplify ticket
                    </Button>
                  </Inline>
                  <Text size="small" color="subtle" align="center">
                    Get a plain-English summary, relevant repo files, and a step-by-step implementation checklist.
                  </Text>
                </Stack>
              </Box>
            )}

            {/* Show generated content after analysis completes (has data) and not loading */}
            {(
              tab1Analysis?.plainEnglishSummary ||
              tab1Analysis?.everydayAnalogy ||
              (tab1Analysis?.codebaseMap?.length ?? 0) > 0 ||
              (tab1Analysis?.steps?.length ?? 0) > 0
            ) && !loading.tab1 && (
              <Stack space="space.250" style={{ marginBlockStart: 'space.100' }} alignInline="stretch">
                {/* Re-analyze action button at top of results */}
                <Stack space="space.100" alignInline="center">
                  <Inline space="space.100" alignBlock="center">
                    <Button
                      appearance="secondary"
                      onClick={handleSimplify}
                      isDisabled={loading.tab1}
                    >
                      Re-analyze ticket
                    </Button>
                  </Inline>
                </Stack>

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