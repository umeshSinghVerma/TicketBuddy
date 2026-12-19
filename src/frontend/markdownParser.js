/**
 * TicketBuddy — Markdown Parser for Tab 1 (Simplify Ticket)
 * Normalizes the two-part explanation into clean rendering blocks.
 */

// ---------------------------------------------------------------------------
// Core types (for documentation — no TypeScript in this file)
// A "block" is one of:
//   { type: 'heading', level: 'h3', text: string }
//   { type: 'paragraph', text: string }
//   { type: 'bullet_list', items: string[] }
//   { type: 'numbered_list', items: string[] }
//   { type: 'code_block', language: string, code: string }
//   { type: 'hr' } (horizontal rule - will be dropped)
// ---------------------------------------------------------------------------

/**
 * Remove accidental outer ```markdown fences from model output
 */
function stripOuterFences(text) {
  if (!text) return '';
  let t = String(text).trim();
  // Remove leading ```markdown or ``` or ```txt etc.
  t = t.replace(/^```[a-zA-Z]*\s*/, '');
  // Remove trailing ```
  t = t.replace(/\s*```$/, '');
  return t.trim();
}

/**
 * Parse inline markdown segments: **bold**, *italic*, `code`
 * Returns array of { type: 'text' | 'bold' | 'italic' | 'code', content: string }
 */
export function parseInlineSegments(text) {
  if (!text) return [{ type: 'text', content: '' }];
  const parts = [];
  // Match **bold**, *italic* (but not single * in the middle of words), `code`
  // Order matters: bold first, then italic, then code
  const pattern = /(\*\*.+?\*\*|\*(?!\s).+?(?<!\s)\*|`.+?`)/g;
  let lastIndex = 0;
  let match;

  while ((match = pattern.exec(text)) !== null) {
    const [full] = match;
    const index = match.index;
    if (index > lastIndex) {
      parts.push({ type: 'text', content: text.slice(lastIndex, index) });
    }
    if (full.startsWith('**')) {
      parts.push({ type: 'bold', content: full.slice(2, -2) });
    } else if (full.startsWith('*') && !full.startsWith('**')) {
      parts.push({ type: 'italic', content: full.slice(1, -1) });
    } else if (full.startsWith('`')) {
      parts.push({ type: 'code', content: full.slice(1, -1) });
    }
    lastIndex = index + full.length;
  }
  if (lastIndex < text.length) {
    parts.push({ type: 'text', content: text.slice(lastIndex) });
  }
  // If no markdown found, return as single text segment
  return parts.length > 0 ? parts : [{ type: 'text', content: text }];
}

/**
 * Normalize a heading line to { type: 'heading', level: 'h3', text: string }
 * Handles # through ###### and standalone **Title** lines
 */
function parseHeading(line) {
  const trimmed = line.trimStart();

  // ATX headings: # through ######
  const atxMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
  if (atxMatch) {
    const hashes = atxMatch[1].length;
    let text = atxMatch[2].trim();
    // Strip redundant bold/backtick wrappers inside heading
    text = text.replace(/^\*\*(.+)\*\*$/, '$1');
    text = text.replace(/^`(.+)`$/, '$1');
    return { type: 'heading', level: 'h3', text }; // Normalize all to h3 for UI
  }

  // Standalone **Title** line (no trailing punctuation, short)
  const boldOnlyMatch = trimmed.match(/^\*\*([^*]+)\*\*$/);
  if (boldOnlyMatch) {
    const text = boldOnlyMatch[1].trim();
    // Only treat as heading if it looks like a title (short, no period)
    if (text.length < 80 && !/[.!?]$/.test(text)) {
      return { type: 'heading', level: 'h3', text };
    }
  }

  return null;
}

/**
 * Check if line starts a bullet list
 */
function isBulletLine(line) {
  const trimmed = line.trimStart();
  return /^[-*•–—]\s+/.test(trimmed);
}

/**
 * Check if line starts a numbered list
 */
function isNumberedLine(line) {
  const trimmed = line.trimStart();
  return /^\d+[.)]\s+/.test(trimmed);
}

/**
 * Check if line is a horizontal rule
 */
function isHorizontalRule(line) {
  const trimmed = line.trim();
  return /^-{3,}$/.test(trimmed) || /^\*{3,}$/.test(trimmed) || /^_{3,}$/.test(trimmed);
}

/**
 * Normalize the raw explanation text into structured blocks
 * This is the main export used by the frontend
 */
export function parseExplanationBlocks(rawText) {
  if (!rawText || !rawText.trim()) return [];

  const text = stripOuterFences(rawText);
  const lines = text.split('\n');
  const blocks = [];
  let i = 0;
  let pendingParagraph = '';

  function flushParagraph() {
    if (pendingParagraph.trim()) {
      blocks.push({ type: 'paragraph', text: pendingParagraph.trim() });
      pendingParagraph = '';
    }
  }

  // Helper: look ahead to find next non-empty line
  function peekNextNonEmptyLine(startIdx) {
    for (let j = startIdx; j < lines.length; j++) {
      const t = lines[j].trimStart();
      if (t) return { line: lines[j], trimmed: t, index: j };
    }
    return null;
  }

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trimStart();

    // Skip empty lines — but DON'T flush paragraph if the next non-empty line
    // continues a numbered list (the model may put blank lines between 1. and 2.)
    if (!trimmed) {
      const next = peekNextNonEmptyLine(i + 1);
      if (next && isNumberedLine(next.line)) {
        // Inside a numbered list gap — skip this blank line without flushing
        i++;
        continue;
      }
      flushParagraph();
      i++;
      continue;
    }

    // Horizontal rule — drop it completely
    if (isHorizontalRule(trimmed)) {
      flushParagraph();
      i++;
      continue;
    }

    // Code block
    if (trimmed.startsWith('```')) {
      flushParagraph();
      const lang = trimmed.slice(3).trim() || 'text';
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      blocks.push({ type: 'code_block', language: lang, code: codeLines.join('\n') });
      continue;
    }

    // Heading
    const heading = parseHeading(line);
    if (heading) {
      flushParagraph();
      blocks.push(heading);
      i++;
      continue;
    }

    // Bullet list
    if (isBulletLine(line)) {
      flushParagraph();
      const items = [];
      while (i < lines.length && isBulletLine(lines[i])) {
        const itemText = lines[i].trimStart().replace(/^[-*•–—]\s+/, '');
        items.push(itemText);
        i++;
      }
      blocks.push({ type: 'bullet_list', items });
      continue;
    }

    // Numbered list
    if (isNumberedLine(line)) {
      flushParagraph();
      const items = [];
      while (i < lines.length && isNumberedLine(lines[i])) {
        const itemText = lines[i].trimStart().replace(/^\d+[.)]\s+/, '');
        items.push(itemText);
        i++;
      }
      // Also absorb any following blank-line-separated numbered items
      // (model may write: "1. Foo\n\n1. Bar" meaning item 2)
      while (true) {
        const next = peekNextNonEmptyLine(i);
        if (next && isNumberedLine(next.line)) {
          // Skip the blank lines between
          i = next.index;
          const itemText = next.trimmed.replace(/^\d+[.)]\s+/, '');
          items.push(itemText);
          i++;
        } else {
          break;
        }
      }
      blocks.push({ type: 'numbered_list', items });
      continue;
    }

    // Regular paragraph - accumulate
    pendingParagraph += (pendingParagraph ? ' ' : '') + trimmed;
    i++;
  }

  // Flush any remaining paragraph
  flushParagraph();

  return blocks;
}

/**
 * Normalize raw text (clean up fences, etc.) — simple version
 */
export function normalizeMarkdown(rawText) {
  return stripOuterFences(rawText);
}