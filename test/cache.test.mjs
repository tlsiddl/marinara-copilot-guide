// 캐시 조각 시험: GitHub 로그인 · 모델 요청 없음
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDirect, build, prepare } from '../lib/direct-shape.mjs';
import { createHourState, hourHandler, markHour } from '../lib/hour-cache.mjs';

const line = (i) => `장면 ${i}. ` + '등대의 불빛이 물결 위로 길게 누웠다. '.repeat(10);
const chat = (n) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: line(i) }));
const marksIn = (messages) => messages.flatMap((m) => m.content).filter((b) => b.cache_control).length;

test('대화가 진짜 역할로 나가고 캐시 표시는 바뀌지 않는 글에만 붙음', () => {
  const direct = createDirect({ hour: createHourState() });
  const plan = direct.plan(chat(21), { model: 'claude-opus-5.5' });
  assert.deepEqual(plan.messages.slice(0, 3).map((m) => m.role), ['user', 'assistant', 'user']);
  assert.equal(marksIn(plan.messages), 1);
  assert.equal(plan.messages.at(-1).content.some((b) => b.cache_control), false);
});

test('같은 역할이 이어지면 한 메시지로 묶고 첫 글은 늘 user', () => {
  const out = build(prepare([{ role: 'assistant', content: '안녕' }, { role: 'user', content: '가' }, { role: 'user', content: '나' }]));
  assert.deepEqual(out.map((m) => [m.role, m.content.length]), [['user', 1], ['assistant', 1], ['user', 2]]);
});

test('1시간 표시는 본문 글 안의 같은 글자를 건드리지 않음', () => {
  const body = JSON.stringify({ a: { cache_control: { type: 'ephemeral' } }, text: '"cache_control":{"type":"ephemeral"}' });
  const { text, n } = markHour(body);
  assert.equal(n, 1);
  assert.deepEqual(JSON.parse(text).a.cache_control, { type: 'ephemeral', ttl: '1h' });
  assert.equal(JSON.parse(text).text, JSON.parse(body).text);
});

const run = async (statusOf, { withDirect = false } = {}) => {
  const bodies = [];
  class Base { async sendRequest(req) { const b = await req.text(); bodies.push(b); const s = statusOf(b); return new Response('{}', { status: s }); } }
  const hour = createHourState();
  const direct = createDirect({ hour });
  if (withDirect) direct.put('s1', build(prepare(chat(3)), [0]));
  const handler = hourHandler(Base, hour, { wants: () => true, direct });
  const body = JSON.stringify({ messages: [{ role: 'user', content: [{ type: 'text', text: 'SDK 원래 모양', cache_control: { type: 'ephemeral' } }] }] });
  const res = await handler.sendRequest(new Request('https://example.test/v1/messages', { method: 'POST', body }), { sessionId: 's1' });
  return { res, bodies, hour, direct };
};

test('1시간 표시가 거절되면 같은 요청을 5분으로 다시 보내고 이후도 5분', async () => {
  const { res, bodies, hour } = await run((b) => (b.includes('"ttl":"1h"') ? 400 : 200));
  assert.equal(res.status, 200);
  assert.equal(bodies.length, 2);
  assert.equal(hour.on, false);
});

test('진짜 역할 모양이 거절되면 SDK 원래 모양으로 다시 보내고 이후는 예비 방식', async () => {
  const { res, bodies, hour, direct } = await run((b) => (b.includes('SDK 원래 모양') ? 200 : 400), { withDirect: true });
  assert.equal(res.status, 200);
  assert.match(bodies.at(-1), /SDK 원래 모양/);
  assert.equal(direct.on, false);
  assert.equal(hour.on, true);
});

test('권한 오류에는 다시 보내지 않고 둘 다 끔', async () => {
  const { res, bodies, hour, direct } = await run(() => 403, { withDirect: true });
  assert.equal(res.status, 403);
  assert.equal(bodies.length, 1);
  assert.equal(direct.on || hour.on, false);
});
