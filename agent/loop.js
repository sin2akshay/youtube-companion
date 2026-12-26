/* The agent loop: user query -> LLM -> [tool call -> tool result -> LLM]* -> final answer.
 * Every LLM call carries the whole history so far. `callLlm(prompt, system)` is injected, so the
 * extension, the command line runner and the tests share this file. */
import { extractJson } from '../llm/validate.js';
import { TOOLS, runTool } from './tools.js';

export const MAX_STEPS = 8;

export const SYSTEM = `You are an agent inside a browser extension that answers questions about the YouTube video the user has open.
You cannot see the video or its transcript. You learn about it only through these tools:

${Object.entries(TOOLS).map(([name, t], i) => `${i + 1}. ${name}: ${t.description}\n   parameters: ${JSON.stringify(t.parameters)}`).join('\n')}

Reply with ONE JSON object and nothing else, in one of these two forms:
{"thought": "<one sentence: why this step>", "tool_name": "<name>", "tool_arguments": { ... }}
{"thought": "<one sentence>", "answer": "<final answer for the user>"}

Rules:
- Call one tool per reply, then wait for its result.
- Never guess facts about the video, and never do arithmetic in your head: use the calculate tool.
- If a tool returns an error, fix the call or try another tool.
- In the final answer, give times as m:ss and only state what the tool results support.`;

const LABEL = { user: 'User', assistant: 'Assistant', tool: 'Tool Result' };
export const buildPrompt = (history) => history.map((m) => `${LABEL[m.role]}: ${m.content}`).join('\n\n') + '\n\nAssistant:';

const parse = (text) => { try { const j = JSON.parse(extractJson(text)); return j && typeof j === 'object' ? j : null; } catch { return null; } };

/* Returns { ok, answer, history }. `history` can be passed back in for a follow-up question.
 * onStep gets: {type:'llm', n, prompt, response} | {type:'tool', n, name, args, result, thought} | {type:'answer', n, answer, thought} */
export async function runAgent({ question, video, callLlm, onStep = () => {}, history = [], maxSteps = MAX_STEPS }) {
  const h = [...history, { role: 'user', content: question }];
  for (let n = 1; n <= maxSteps; n++) {
    const prompt = buildPrompt(h);
    const response = (await callLlm(prompt, SYSTEM)).trim();
    onStep({ type: 'llm', n, prompt, response });
    h.push({ role: 'assistant', content: response });
    const reply = parse(response);
    if (reply?.answer !== undefined) {
      const answer = typeof reply.answer === 'string' ? reply.answer : JSON.stringify(reply.answer);
      onStep({ type: 'answer', n, answer, thought: reply.thought });
      return { ok: true, answer, history: h };
    }
    if (!reply?.tool_name) {
      h.push({ role: 'user', content: 'That was not one of the two JSON forms. Reply with a single JSON object containing either "tool_name" or "answer".' });
      continue;
    }
    const args = reply.tool_arguments || {};
    const result = runTool(reply.tool_name, args, video);
    onStep({ type: 'tool', n, name: reply.tool_name, args, result, thought: reply.thought });
    h.push({ role: 'tool', content: JSON.stringify(result) });
  }
  const answer = `I stopped after ${maxSteps} steps without a final answer. Try a narrower question.`;
  onStep({ type: 'answer', n: maxSteps, answer });
  return { ok: false, answer, history: h };
}

/* Plain-text log of a run: what was sent to the model, what it replied, and what each tool returned. */
export function formatLog({ question, video, model, events }) {
  const out = [`## Query: ${question}`, '', `Video: ${video.title}${video.videoId ? ` (https://youtu.be/${video.videoId})` : ''}  `, `Model: ${model}`, ''];
  const block = (title, text) => out.push(`**${title}**`, '', '````', text, '````', '');
  for (const e of events) {
    if (e.type === 'llm') { out.push(`### LLM call ${e.n}`, ''); block('Sent (full history)', e.prompt); block('LLM response', e.response); }
    else if (e.type === 'tool') block(`Tool call: ${e.name}(${JSON.stringify(e.args)}) -> result`, JSON.stringify(e.result, null, 2));
    else if (e.type === 'answer') block('Final answer', e.answer);
    else if (e.type === 'error') block('Error', e.error);
  }
  out.push(`Tools used: ${events.filter((e) => e.type === 'tool').map((e) => e.name).join(', ') || 'none'}`, '');
  return out.join('\n');
}
