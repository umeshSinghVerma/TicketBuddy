/**
 * TicketBuddy — Conversation chunker for Tab 2 (Preparation)
 *
 * Long Teams transcripts / Slack exports are chunked so every LLM call stays
 * well inside Forge's 25-second function timeout:
 *  - split on line boundaries (one line = one speaker message/turn)
 *  - chunks therefore always start/end on complete messages — timestamp and
 *    speaker lines like "[00:05:24] Priya:" are never cut through
 *  - oversized single lines (no message breaks) fall back to sentence-boundary
 *    cuts, then whitespace cuts — never mid-word
 *  - the last `overlapLines` lines of a chunk are carried into the next chunk
 *    so context across the boundary is not lost
 */

// Break one oversized line into pieces at sentence ends when possible,
// otherwise at whitespace — never mid-word.
function breakOversizedLine(line, maxChars) {
  const pieces = [];
  let rest = line;
  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars);
    // prefer the LAST sentence end (. ! ? followed by whitespace) inside the window
    const re = /[.!?](?=\s)/g;
    let cut = -1;
    let m;
    while ((m = re.exec(window)) !== null) cut = m.index + 1;
    if (cut > 0) {
      pieces.push(rest.slice(0, cut));
      rest = rest.slice(cut).replace(/^\s+/, '');
    } else {
      const ws = window.lastIndexOf(' ');
      const at = ws > 0 ? ws : maxChars;
      pieces.push(rest.slice(0, at));
      rest = rest.slice(at).replace(/^\s+/, '');
    }
  }
  if (rest) pieces.push(rest);
  return pieces;
}

/**
 * Chunk conversation text into labelled parts.
 *
 * @param {string} text raw transcript/Slack text
 * @param {object} [opts]
 * @param {string} opts.sourceLabel e.g. "Meeting Transcript" or "Slack Conversation"
 * @param {number} [opts.maxChars=8500] soft cap per chunk
 * @param {number} [opts.overlapLines=2] trailing lines carried into the next chunk
 * @returns {Array<{ label: string, index: number, total: number, text: string }>}
 */
export function chunkConversationText(text, { sourceLabel, maxChars = 8500, overlapLines = 2 } = {}) {
  const label = String(sourceLabel || 'Conversation').trim() || 'Conversation';
  const raw = String(text || '');
  if (!raw.trim()) return [];

  // 1) Expand any physically oversized lines first (sentence-safe cuts)
  const physical = [];
  for (const line of raw.split(/\r?\n/)) {
    if (line.length > maxChars) physical.push(...breakOversizedLine(line, maxChars));
    else physical.push(line);
  }

  // 2) Greedy pack lines up to maxChars; flush on line boundaries only
  const parts = [];
  let cur = [];
  let len = 0;

  const carryFrom = (lines) => {
    const n = Math.max(0, overlapLines);
    if (n === 0) return [];
    let carry = lines.slice(Math.max(0, lines.length - n)).filter((l) => l.trim().length > 0);
    // Guard: never carry more than half the budget, or the next chunk starts full
    while (carry.length > 1 && carry.reduce((s, l) => s + l.length + 1, 0) > maxChars / 2) {
      carry = carry.slice(1);
    }
    return carry;
  };

  for (const line of physical) {
    const addLen = line.length + 1;
    if (cur.length > 0 && len + addLen > maxChars) {
      parts.push(cur.join('\n').trim());
      cur = carryFrom(cur);
      len = cur.reduce((s, l) => s + l.length + 1, 0);
    }
    cur.push(line);
    len += addLen;
  }
  if (cur.some((l) => l.trim().length > 0)) {
    parts.push(cur.join('\n').trim());
  }

  // 3) Label each part: "Meeting Transcript (part 1 of 3)"
  const total = parts.length;
  return parts.map((t, i) => ({
    label: `${label} (part ${i + 1} of ${total})`,
    index: i + 1,
    total,
    text: t,
  }));
}