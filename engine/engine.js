// The persona engine: turns "something happened to an NPC" into "here is how they respond".
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createPersona, customise } from './persona.js';
import { cool, EVENTS, feel, hearRumour, learn, newBond, NOTABLE, react, readIntent } from './mind.js';
import { speak } from './voice.js';

export class BadRequest extends Error {}

const ID = /^[\w:.@-]{1,80}$/;
function id(value, what) {
  if (typeof value !== 'string' || !ID.test(value) || value in {}) throw new BadRequest(`${what} must be 1-80 letters, digits or _ : . @ -`);
  return value;
}
// Strips control characters and Minecraft colour codes.
const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f§]/g, ' ').trim().slice(0, max) : undefined);

export function createEngine({ dir, ai = null, overrides = {}, now = Date.now, log = () => {} }) {
  if (dir) mkdirSync(dir, { recursive: true });
  const worlds = new Map();
  const queues = new Map();
  const file = (w) => join(dir, `${createHash('sha256').update(w).digest('hex').slice(0, 20)}.json`);

  function load(world) {
    if (worlds.has(world)) return worlds.get(world);
    let data = { world, npcs: {}, bonds: {} };
    if (dir) {
      try {
        data = JSON.parse(readFileSync(file(world), 'utf8'));
      } catch (e) {
        if (e.code !== 'ENOENT') {
          // Keep the damaged save so it is never silently overwritten.
          renameSync(file(world), `${file(world)}.broken-${now()}`);
          log(`Save for ${world} was unreadable and has been set aside`);
        }
      }
    }
    worlds.set(world, data);
    return data;
  }

  function save(world) {
    if (!dir) return;
    writeFileSync(`${file(world)}.tmp`, JSON.stringify(worlds.get(world)));
    renameSync(`${file(world)}.tmp`, file(world));
  }

  function person(data, world, npcId, job) {
    data.npcs[npcId] ??= createPersona(world, npcId, clean(job, 40) || 'villager');
    const p = data.npcs[npcId];
    const j = clean(job, 40);
    if (j) p.job = j; // villagers can change profession and stay the same person
    return customise(p, Object.hasOwn(overrides, npcId) ? overrides[npcId] : {});
  }

  /** Get, or create, the person behind an NPC id. */
  function npc(req) {
    const world = id(req?.world, 'world');
    const data = load(world);
    const p = person(data, world, id(req.npc, 'npc'), req.job);
    save(world);
    return p;
  }

  async function handle(req) {
    const world = id(req.world, 'world');
    const npcId = id(req.npc, 'npc');
    const playerId = id(req.player?.id, 'player.id');
    const player = clean(req.player?.name, 32) || 'traveller';
    if (!EVENTS.includes(req.event?.type)) throw new BadRequest(`event.type must be one of ${EVENTS.join(', ')}`);
    const event = { type: req.event.type, text: clean(req.event.text, 300), item: clean(req.event.item, 40) };
    if (event.type === 'talk' && event.text) event.type = readIntent(event.text);

    const data = load(world);
    const persona = person(data, world, npcId, req.job);
    const key = `${npcId}/${playerId}`;
    const at = now();
    let bond = data.bonds[key] ?? newBond();
    bond = cool(bond, bond.at ? (at - bond.at) / 3_600_000 : 0);
    if (event.text) {
      event.learned = learn(event.text);
      bond = { ...bond, facts: { ...bond.facts, ...event.learned } };
    }
    bond = feel(persona, bond, event, at);
    const reaction = react(persona, bond, event, at);
    if (reaction.action === 'gift') bond.lastGift = at;

    const { line, source } = await speak({ persona, bond, event, reaction, player, ai, log });
    // Gossip may have reached this NPC while the AI was thinking; keep it.
    const heard = data.bonds[key]?.rumours ?? [];
    for (const r of heard) bond = hearRumour(persona, bond, r);
    if (event.text) bond.said = [...bond.said, { player: event.text, npc: line }].slice(-10);
    bond.at = at;
    data.bonds[key] = bond;

    if (NOTABLE[event.type]) {
      const witnesses = Array.isArray(req.witnesses) ? req.witnesses.slice(0, 20) : [];
      for (const w of new Set(witnesses)) {
        if (typeof w !== 'string' || !ID.test(w) || w in {} || w === npcId) continue;
        const wk = `${w}/${playerId}`;
        const before = data.bonds[wk] ?? newBond();
        data.bonds[wk] = { ...hearRumour(person(data, world, w), before, { type: event.type, about: persona.name, at }), at: before.at ?? at };
      }
    }
    save(world);
    return { name: persona.name, job: persona.job, line, mood: reaction.mood, action: reaction.action, why: reaction.why, event: event.type, trust: bond.trust, fear: bond.fear, source };
  }

  /** Events for one world run in order, so two quick hits can't overwrite each other's memory. */
  function event(req) {
    const k = `${req?.world}|${req?.npc}|${req?.player?.id}`;
    const run = (queues.get(k) ?? Promise.resolve()).then(() => handle(req ?? {}));
    const tail = run.catch(() => {}).then(() => { if (queues.get(k) === tail) queues.delete(k); });
    queues.set(k, tail);
    return run;
  }

  return { npc, event };
}
