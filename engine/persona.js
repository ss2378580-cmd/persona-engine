// Who an NPC is. A persona is derived from the NPC's id, so the same villager is
// always the same person, and two villagers with the same job are different people.
import { createHash } from 'node:crypto';

/** Deterministic number generator seeded from text. */
export function seeded(text) {
  let a = createHash('sha256').update(text).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (r, list) => list[Math.floor(r() * list.length)];

const FIRST = ['Ba', 'Bri', 'Ca', 'Da', 'El', 'Fen', 'Ga', 'Hal', 'Is', 'Jo', 'Ka', 'Li', 'Ma', 'Ni', 'Or', 'Pe', 'Qui', 'Ro', 'Sa', 'Ta', 'Ul', 'Ve', 'Wi', 'Ya', 'Ze'];
const LAST = ['bel', 'dan', 'dra', 'fen', 'gar', 'kin', 'la', 'len', 'lo', 'mar', 'mi', 'na', 'nor', 'ra', 'ren', 'ri', 'sel', 'ska', 'tam', 'va', 'wen', 'zo'];

/** Speech styles only change wording. They are written to carry no stereotype of a real group. */
export const STYLES = ['blunt', 'chatty', 'formal', 'dreamy', 'joking', 'nervous'];

const QUIRKS = ['hums while working', 'collects odd pebbles', 'counts things under their breath', 'names every cloud', 'never finishes a story', 'is always a little hungry', 'talks to the crops', 'keeps a list of good days'];
const WANTS = ['to see the sea', 'to build a taller house than the neighbours', 'to find a lost ring', 'to learn to read maps', 'to win the harvest fair', 'to taste a golden apple', 'to write a song people remember', 'to keep a wolf as a pet'];
const FEARS = ['the dark past the last torch', 'deep water', 'being forgotten', 'thunder', 'caves', 'the sound of creaking doors', 'running out of food', 'owing anyone a favour'];
const PASTS = ['walked here alone after a flood', 'was born in this village and never left it', 'used to sail on a trading boat', 'once got lost underground for three days', 'gave up a bigger house for a quieter life', 'came here following a friend who moved on', 'once guarded a bridge nobody crossed', 'learned their trade from a stranger passing through'];

export const TRAITS = ['warmth', 'courage', 'greed', 'humour'];

export function createPersona(world, npcId, job = 'villager') {
  const r = seeded(`${world}|${npcId}`);
  const traits = Object.fromEntries(TRAITS.map((t) => [t, Math.round(r() * 100) / 100]));
  let style = pick(r, STYLES);
  if (style === 'nervous' && traits.courage > 0.6) style = 'blunt';
  return {
    id: npcId, name: pick(r, FIRST) + pick(r, LAST), job, traits, style,
    quirk: pick(r, QUIRKS), want: pick(r, WANTS), fear: pick(r, FEARS), past: pick(r, PASTS),
  };
}

const TEXT = ['name', 'job', 'quirk', 'want', 'fear', 'past'];

/** Applies a designer's overrides, ignoring anything malformed. */
export function customise(persona, o = {}) {
  const out = { ...persona, traits: { ...persona.traits } };
  for (const k of TEXT) if (typeof o[k] === 'string' && o[k].trim()) out[k] = o[k].trim().slice(0, 120);
  if (STYLES.includes(o.style)) out.style = o.style;
  for (const t of TRAITS) {
    const v = o.traits?.[t];
    if (typeof v === 'number' && v >= 0 && v <= 1) out.traits[t] = v;
  }
  return out;
}
