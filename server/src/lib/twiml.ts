const esc = (s: string) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]!));

/**
 * One-shot announcement: play once, then hang up. No <Gather>, no <Record>, no loops —
 * so there is no interactive conversation and nothing is recorded.
 */
export function buildTwiml(o: { audioUrl?: string | null; spokenText?: string | null; language?: string }): string {
  const body = o.audioUrl
    ? `<Play>${esc(o.audioUrl)}</Play>`
    : `<Say language="${esc(o.language && /^[a-zA-Z-]{2,10}$/.test(o.language) ? o.language : 'en-US')}">${esc(o.spokenText ?? '')}</Say>`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Pause length="1"/>${body}<Hangup/></Response>`;
}
