/* Structured-output loop: ask -> parse -> validate -> (one retry with the error message) -> hand off.
 * `call(prompt, onChunk)` is injected so the same loop runs with Gemini, a mock, or another model later. */
import { validate, extractJson } from './validate.js';

export async function runStructured({ prompt, schema, call, onChunk, maxRetries = 1, extraCheck }) {
  const t0 = Date.now();
  const total = { inputTokens: 0, outputTokens: 0 };
  const errors = [];
  let ask = prompt, attempts = 0, lastText = '';
  for (let n = 0; n <= maxRetries; n++) {
    attempts++;
    const { text, usage } = await call(ask, (piece, soFar) => onChunk?.(piece, soFar, attempts));
    lastText = text;
    total.inputTokens += usage?.inputTokens || 0;
    total.outputTokens += usage?.outputTokens || 0;
    let data, problems;
    try { data = JSON.parse(extractJson(text)); problems = validate(schema, data); }
    catch (e) { problems = [`reply is not valid JSON (${e.message})`]; }
    if (!problems.length && extraCheck) problems = extraCheck(data);
    if (!problems.length) return { ok: true, data, attempts, validFirstTry: attempts === 1, errors, usage: total, latencyMs: Date.now() - t0 };
    errors.push(problems);
    ask = `${prompt}\n\nYour previous reply was rejected:\n${problems.slice(0, 8).map((p) => '- ' + p).join('\n')}\n\nPrevious reply:\n${text.slice(0, 2000)}\n\nReturn corrected JSON only, matching the schema exactly.`;
  }
  /* Out of retries: hand back to the caller (and so to the person) instead of guessing. */
  return { ok: false, data: null, attempts, validFirstTry: false, errors, lastText, usage: total, latencyMs: Date.now() - t0 };
}
