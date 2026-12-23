import { test } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { Brain, buildRequest } from '../src/core/brain.mjs';

// The real SDK, with the network swapped out.
function brainWith(status, body) {
  const calls = [];
  class Client extends Anthropic {
    constructor(o) {
      super({ ...o, maxRetries: 0, fetch: async (url, init) => {
        calls.push({ url: String(url), headers: new Headers(init.headers), body: init.body ? JSON.parse(init.body) : null });
        return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      } });
    }
  }
  return { brain: new Brain({ load: async () => Client }), calls };
}
const message = (text, stop = 'end_turn') => ({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text }], stop_reason: stop, usage: {} });

test('asks once and reads the plan', async () => {
  const { brain, calls } = brainWith(200, message('{"reply":"Hi","actions":[{"type":"mute","track":"Beat","on":true}]}'));
  const a = await brain.ask('sk-ant-test', { text: 'hello', context: { tempo: 140 } });
  assert.deepEqual(a, { reply: 'Hi', actions: [{ type: 'mute', track: 'Beat', on: true }] });
  assert.match(calls[0].url, /\/v1\/messages/);
  assert.match(calls[0].headers.get('anthropic-beta'), /server-side-fallback-2026-07-01/);
  assert.equal(calls[0].headers.get('authorization'), 'Bearer sk-ant-test');
  assert.equal(calls[0].body.output_config.format.type, 'json_schema');
  assert.ok(!('betas' in calls[0].body));
});

test('history starts with the artist and ends with the new request', () => {
  const r = buildRequest({ text: 'now', history: [{ from: 'ae', text: 'x' }, { from: 'me', text: 'a' }, { from: 'ae', text: 'b' }] });
  assert.deepEqual(r.messages.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.match(r.messages[2].content, /now$/);
});

test('every object in the schema is closed, as structured outputs require', () => {
  const walk = (s) => {
    if (!s || typeof s !== 'object') return;
    if (s.type === 'object') {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual(s.required, Object.keys(s.properties));
    }
    Object.values(s).forEach(walk);
  };
  walk(buildRequest({ text: 'x' }).output_config.format.schema);
});

test('problems come back in plain words', async () => {
  const err = (type, m = 'no') => ({ type: 'error', error: { type, message: m } });
  await assert.rejects(brainWith(401, err('authentication_error')).brain.checkKey('k'), /did not accept your API key/);
  await assert.rejects(brainWith(429, err('rate_limit_error')).brain.ask('k', { text: 'x' }), /Wait a minute/);
  await assert.rejects(brainWith(400, err('invalid_request_error', 'Your credit balance is too low')).brain.ask('k', { text: 'x' }), /out of API credit/);
  await assert.rejects(brainWith(200, message('{"reply":', 'max_tokens')).brain.ask('k', { text: 'x' }), /cut off/);
  await assert.rejects(brainWith(200, message('', 'refusal')).brain.ask('k', { text: 'x' }), /different way/);
  await assert.rejects(brainWith(200, message('nope')).brain.ask('k', { text: 'x' }), /garbled/);
});
