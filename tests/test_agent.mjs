// Offline tests for the agent: node tests/test_agent.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluate } from '../agent/calc.js';
import { runTool } from '../agent/tools.js';
import { runAgent } from '../agent/loop.js';

const video = JSON.parse(readFileSync(new URL('../agent/sample-video.json', import.meta.url), 'utf8'));
assert.equal(evaluate('2+3*4'), 14);
assert.equal(evaluate('-2^2'), -4);
assert.equal(evaluate('(12:30 - 4:15) / 1.5'), 330);
assert.ok(Math.abs(evaluate('sum(exp(1),exp(1),exp(2),exp(3),exp(5),exp(8))') - 3162.283) < 0.01);
assert.throws(() => evaluate('process.exit(1)'));
assert.throws(() => evaluate('constructor(1)'));
assert.throws(() => evaluate('1/0'));
assert.equal(runTool('get_video_info', {}, video).duration, '10:00');
assert.ok(runTool('search_transcript', { query: 'flour' }, video).total_mentions >= 4);
for (const [name, args] of [['nope', {}], ['search_transcript', {}], ['search_transcript', { query: 'zebra' }],
  ['get_transcript_segment', { start: '2:00', end: '1:00' }], ['get_transcript_segment', { start: '0', end: '900' }], ['calculate', { expression: 'two plus two' }]]) {
  assert.ok(runTool(name, args, video).error, `${name} should explain the error`);
}

const replies = ['not json', '{"thought":"t","tool_name":"calculate","tool_arguments":{"expression":"600/1.75"}}', '{"answer":"about 5:43"}'];
const prompts = [], events = [];
const r = await runAgent({ question: 'q', video, callLlm: async (p) => { prompts.push(p); return replies.shift(); }, onStep: (e) => events.push(e) });
assert.equal(r.ok, true);
assert.equal(prompts.length, 3);
assert.ok(prompts[2].startsWith(prompts[1]), 'each call carries the whole history');
assert.ok(prompts[2].includes('Tool Result: {"expression":"600/1.75"'));
assert.equal(events.filter((e) => e.type === 'tool').length, 1);
const stuck = await runAgent({ question: 'q', video, maxSteps: 2, callLlm: async () => '{"tool_name":"get_video_info"}' });
assert.equal(stuck.ok, false);
console.log('agent tests passed');
