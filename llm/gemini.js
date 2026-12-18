/* Streaming client for the Gemini API (generativelanguage.googleapis.com), plain fetch + SSE.
 * Runs in the extension's background worker and in Node (bench), so it takes `fetchImpl` and `baseUrl`. */
export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export async function streamGemini({ apiKey, model, prompt, system, temperature = 0.2, signal, onChunk, fetchImpl = fetch, baseUrl = GEMINI_BASE }) {
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature, responseMimeType: 'application/json' },
  };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  const res = await fetchImpl(`${baseUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },   /* header, not URL, so keys stay out of logs */
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let raw = '', msg = '';
    try { raw = await res.text(); msg = JSON.parse(raw)?.error?.message || ''; } catch { /* body was not JSON */ }
    const e = new Error(`Gemini ${res.status}${msg ? ': ' + msg : ''}`);
    e.status = res.status; e.raw = raw;
    e.daily = res.status === 429 && /PerDay|per day|daily/i.test(raw);   /* daily quota (RPD) vs per-minute (RPM) */
    throw e;
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', text = '', usage = { inputTokens: 0, outputTokens: 0 };
  const handle = (line) => {
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let j; try { j = JSON.parse(payload); } catch { return; }
    const piece = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    if (piece) { text += piece; onChunk?.(piece, text); }
    if (j.usageMetadata) usage = { inputTokens: j.usageMetadata.promptTokenCount ?? usage.inputTokens, outputTokens: (j.usageMetadata.candidatesTokenCount ?? 0) + (j.usageMetadata.thoughtsTokenCount ?? 0) };
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { handle(buf.slice(0, i).replace(/\r$/, '')); buf = buf.slice(i + 1); }
  }
  if (buf) handle(buf.trim());
  return { text, usage };
}
