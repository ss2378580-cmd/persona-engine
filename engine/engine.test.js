import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEngine } from './engine.js';
import { createApp } from './server.js';
import { createPersona } from './persona.js';
import { createAi, problemWith } from './voice.js';
import { EVENTS, learn, MOODS, ACTIONS, readIntent } from './mind.js';

const traits = (o) => ({ warmth: 0.5, courage: 0.5, greed: 0.5, humour: 0.5, ...o });
const overrides = {
  timid: { name: 'Pell', traits: traits({ courage: 0.1, warmth: 0.9 }) },
  bold: { name: 'Garra', traits: traits({ courage: 0.9 }) },
  kind: { name: 'Wen', style: 'blunt', traits: traits({ warmth: 0.9 }) },
};
const make = (o = {}) => createEngine({ overrides, ...o });
const ev = (npc, type, extra = {}) => ({ world: 'w', npc, player: { id: 'p1', name: 'Sam' }, event: { type, ...extra } });

test('villagers with the same job are different people, and stay the same person', () => {
  const people = Array.from({ length: 40 }, (_, i) => createPersona('w', `farmer-${i}`, 'farmer'));
  assert.ok(new Set(people.map((p) => p.name)).size > 25);
  assert.deepEqual(createPersona('w', 'farmer-1', 'farmer'), people[1]);
});

test('a timid villager flees when hit and a brave one calls the guards', async () => {
  const e = make();
  const a = await e.event(ev('timid', 'hit'));
  assert.equal(a.mood, 'afraid'); assert.equal(a.action, 'flee');
  const b = await e.event(ev('bold', 'hit'));
  assert.equal(b.mood, 'angry'); assert.equal(b.action, 'guards');
});

test('remembers what the player said', async () => {
  const e = make();
  await e.event(ev('kind', 'greet'));
  await e.event(ev('kind', 'talk', { text: "I'm looking for diamonds" }));
  const r = await e.event(ev('kind', 'talk', { text: 'Do you remember me?' }));
  assert.match(r.line, /diamonds/);
});

test('memory survives a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'persona-'));
  await make({ dir }).event(ev('kind', 'talk', { text: 'I love pumpkin pie' }));
  const r = await make({ dir }).event(ev('kind', 'talk', { text: 'do you remember me' }));
  assert.match(r.line, /pumpkin pie/);
});

test('a damaged save is set aside, not overwritten', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'persona-'));
  await make({ dir }).event(ev('kind', 'greet'));
  writeFileSync(join(dir, readdirSync(dir)[0]), '{oops');
  await make({ dir }).event(ev('kind', 'greet'));
  assert.ok(readdirSync(dir).some((f) => f.includes('.broken-')));
});

test('witnesses gossip', async () => {
  const e = make();
  await e.event({ ...ev('timid', 'hit'), witnesses: ['kind'] });
  const r = await e.event(ev('kind', 'greet'));
  assert.match(r.line, /Pell/);
  assert.ok(r.trust < 0);
  assert.doesNotMatch((await e.event(ev('bold', 'greet'))).line, /Pell/, 'those who saw nothing know nothing');
});

test('kindness builds up to a gift, but not endlessly', async () => {
  let t = 1e12;
  const e = make({ now: () => t });
  const actions = [];
  for (let i = 0; i < 8; i++) actions.push((await e.event(ev('kind', 'gift', { item: 'apple' }))).action);
  assert.equal(actions.filter((a) => a === 'gift').length, 1);
  t += 11 * 60 * 1000;
  assert.equal((await e.event(ev('kind', 'gift'))).action, 'gift');
});

test('fear fades over time', async () => {
  let t = 1e12;
  const e = make({ now: () => t });
  for (let i = 0; i < 3; i++) await e.event(ev('timid', 'hit'));
  assert.equal((await e.event(ev('timid', 'greet'))).mood, 'afraid');
  t += 24 * 3_600_000;
  assert.notEqual((await e.event(ev('timid', 'greet'))).mood, 'afraid');
});

test('cruel words count as cruel, ordinary words do not', () => {
  assert.equal(readIntent('you are stupid'), 'insult');
  assert.equal(readIntent("I'll kill you"), 'threaten');
  assert.equal(readIntent("I'll kill the zombies for you"), 'talk');
  assert.equal(readIntent('that creeper is stupid'), 'talk');
  assert.deepEqual(learn('I love you'), {});
  assert.equal(learn("I am looking for my lost dog").seeks, 'your lost dog');
});

test('a player name never changes the reaction', async () => {
  const names = ['Alex', 'Priya Sharma', 'Mohammed', 'Gurpreet Singh', 'Amara', 'Lalremruata', 'Kavita Jatav'];
  const runs = [];
  for (const name of names) {
    const e = make({ now: () => 1e12 });
    const out = [];
    for (const npc of ['timid', 'bold', 'kind']) for (const type of EVENTS) {
      const r = await e.event({ ...ev(npc, type), player: { id: 'p1', name } });
      out.push([r.mood, r.action, r.trust, r.fear]);
    }
    runs.push(out);
  }
  for (const r of runs) assert.deepEqual(r, runs[0]);
});

test('every event always gives a usable response', async () => {
  const e = make();
  for (let i = 0; i < 60; i++) for (const type of EVENTS) {
    const r = await e.event(ev(`v${i}`, type, { text: ['', '§kx', '<b>', '{name}', 'a'.repeat(999)][i % 5], item: 'apple' }));
    assert.ok(MOODS.includes(r.mood) && ACTIONS.includes(r.action));
    assert.equal(problemWith(r.line), null, r.line);
  }
});

test('quick events on one villager do not lose memory', async () => {
  const e = make({ ai: () => new Promise((r) => setTimeout(r, 5, 'Hey.')) });
  const rs = await Promise.all(Array.from({ length: 4 }, () => e.event(ev('bold', 'hit'))));
  assert.ok(rs.at(-1).trust < rs[0].trust * 2);
});

test('gossip that arrives while the AI is thinking is kept', async () => {
  const e = make({ ai: () => new Promise((r) => setTimeout(r, 20, 'Hey.')) });
  await Promise.all([e.event(ev('kind', 'greet')), e.event({ ...ev('timid', 'hit'), witnesses: ['kind'] })]);
  const plain = await e.event(ev('kind', 'greet'));
  assert.ok(plain.trust < 0);
});

test('a bad or broken AI never reaches the player', async () => {
  for (const ai of [async () => 'visit http://x.com', async () => '', async () => { throw new Error('down'); }]) {
    const r = await make({ ai }).event(ev('kind', 'greet'));
    assert.equal(r.source, 'plain');
  }
  assert.equal((await make({ ai: async () => '"Hello you!"' }).event(ev('kind', 'greet'))).line, 'Hello you!');
  assert.equal(problemWith('You are not welcome here.'), null);
  assert.equal(createAi({}), null);
});

test('the server answers games and refuses bad requests', async (t) => {
  const app = createApp(make(), { log() {} });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => app.close());
  const base = `http://127.0.0.1:${app.address().port}`;
  const post = (data, headers = {}) => fetch(`${base}/v1/event`, { method: 'POST', body: typeof data === 'string' ? data : JSON.stringify(data), headers });
  assert.equal((await fetch(`${base}/v1/health`)).status, 200);
  assert.equal((await post(ev('kind', 'greet'))).status, 200);
  assert.equal((await post('nope')).status, 400);
  assert.equal((await post('null')).status, 400);
  assert.equal((await post(ev('kind', 'dance'))).status, 400);
  assert.equal((await post(ev('__proto__', 'greet'))).status, 400);
  assert.equal((await post(ev('../x', 'greet'))).status, 400);
  assert.equal((await post('x'.repeat(20_000))).status, 400);
  assert.equal((await post(ev('kind', 'greet'), { origin: 'https://evil.example' })).status, 403);
});
