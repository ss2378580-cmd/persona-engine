// How an NPC feels and what it does. Pure functions: same inputs, same result.
// The player's name is never an input to any decision here.

export const EVENTS = ['greet', 'talk', 'hit', 'gift', 'trade', 'steal', 'insult', 'help', 'threaten', 'leave'];
export const MOODS = ['wary', 'curious', 'warm', 'grateful', 'angry', 'afraid', 'hurt', 'neutral'];
export const ACTIONS = ['none', 'flee', 'refuse', 'guards', 'gift', 'follow', 'discount'];

const clamp = (n) => Math.max(-100, Math.min(100, Math.round(n)));

export const newBond = () => ({ trust: 0, fear: 0, met: 0, facts: {}, said: [], deeds: [], rumours: [], lastGift: 0 });

const EFFECT = {
  greet: [1, -1], talk: [3, -2], gift: [16, -6], help: [20, -8], trade: [5, -1], leave: [0, -1],
  hit: [-28, 26], steal: [-30, 6], insult: [-14, 2], threaten: [-18, 30],
};
export const NOTABLE = { hit: 'hit', steal: 'stole from', insult: 'insulted', threaten: 'threatened', help: 'helped', gift: 'gave a gift to' };
export const isCruel = (type) => ['hit', 'steal', 'insult', 'threaten'].includes(type);

/** Returns the bond after an event. */
export function feel(persona, bond, event, now) {
  const [trust, fear] = EFFECT[event.type];
  const { warmth, courage, greed } = persona.traits;
  const t = trust > 0 ? trust * (0.7 + warmth * 0.6) : trust * (1.3 - warmth * 0.6);
  const f = fear > 0 ? fear * (1.5 - courage) : fear;
  const bonus = event.type === 'gift' ? greed * 8 : 0;
  const deeds = NOTABLE[event.type]
    ? [...bond.deeds, { type: event.type, item: event.item, at: now }].slice(-8)
    : bond.deeds;
  return { ...bond, trust: clamp(bond.trust + t + bonus), fear: clamp(Math.max(0, bond.fear + f)), met: bond.met + 1, deeds };
}

/** What others said about this player nudges a first impression, at a fraction of the real thing. */
export function hearRumour(persona, bond, rumour) {
  if (bond.rumours.some((r) => r.type === rumour.type && r.about === rumour.about)) return bond;
  const [trust, fear] = EFFECT[rumour.type];
  return {
    ...bond,
    trust: clamp(bond.trust + trust * 0.4),
    fear: clamp(Math.max(0, bond.fear + (fear > 0 ? fear * 0.4 * (1.5 - persona.traits.courage) : 0))),
    rumours: [...bond.rumours, rumour].slice(-5),
  };
}

/** Feelings cool over real time: fear fades in hours, grudges in days. Kindness lasts. */
export function cool(bond, hours) {
  if (hours <= 0) return bond;
  return {
    ...bond,
    fear: clamp(bond.fear * 0.8 ** hours),
    trust: bond.trust < 0 ? clamp(bond.trust * 0.97 ** hours) : bond.trust,
  };
}

const GIFT_GAP_MS = 10 * 60 * 1000;

/** @returns {{mood:string, action:string, why:string}} */
export function react(persona, bond, event, now) {
  const { courage, warmth } = persona.traits;
  switch (event.type) {
    case 'hit':
    case 'threaten':
      return courage < 0.5
        ? { mood: 'afraid', action: 'flee', why: 'not brave enough to stand up to this' }
        : { mood: 'angry', action: 'guards', why: 'brave enough to fight back' };
    case 'steal': return { mood: 'angry', action: courage < 0.5 ? 'refuse' : 'guards', why: 'was robbed' };
    case 'insult': return { mood: 'hurt', action: bond.trust < -30 ? 'refuse' : 'none', why: 'was insulted' };
    case 'gift':
    case 'help': {
      const ready = now - (bond.lastGift || 0) > GIFT_GAP_MS;
      if (bond.trust >= 60 && ready) return { mood: 'grateful', action: 'gift', why: 'trusts the player and wants to give back' };
      return { mood: 'grateful', action: 'none', why: 'was treated kindly' };
    }
    case 'trade':
      if (bond.trust <= -30) return { mood: 'wary', action: 'refuse', why: 'does not trust the player enough to trade' };
      return { mood: bond.trust >= 40 ? 'warm' : 'neutral', action: bond.trust >= 40 ? 'discount' : 'none', why: 'is doing business' };
    case 'leave': return { mood: bond.trust >= 30 ? 'warm' : 'neutral', action: 'none', why: 'is saying goodbye' };
  }
  if (bond.fear >= 45) return { mood: 'afraid', action: courage < 0.3 ? 'flee' : 'none', why: 'still scared of the player' };
  if (bond.trust <= -25) return { mood: courage > 0.6 ? 'angry' : 'wary', action: bond.trust <= -50 ? 'refuse' : 'none', why: 'holds a grudge' };
  if (event.type === 'talk' && /\b(follow me|come with me)\b/i.test(event.text ?? '') && bond.trust >= 30) return { mood: 'warm', action: 'follow', why: 'trusts the player enough to follow' };
  if (bond.trust >= 30) return { mood: 'warm', action: 'none', why: 'likes the player' };
  if (bond.met <= 1) return warmth > 0.5 ? { mood: 'curious', action: 'none', why: 'is meeting someone new' } : { mood: 'wary', action: 'none', why: 'is careful with strangers' };
  return { mood: bond.trust < -5 ? 'wary' : 'neutral', action: 'none', why: 'has no strong feelings yet' };
}

// ---- remembering what the player says ----
const FACTS = [
  ['name', /\b(?:my name is|call me)\s+([a-z][a-z'-]{1,20})/i],
  ['likes', /\bi (?:really )?(?:like|love|enjoy)\s+([a-z][a-z ,'-]{1,40})/i],
  ['dislikes', /\bi (?:really )?(?:hate|dislike|can't stand)\s+([a-z][a-z ,'-]{1,40})/i],
  ['seeks', /\bi(?:'m| am) (?:looking|searching) for\s+([a-z][a-z ,'-]{1,40})/i],
  ['home', /\bi live\s+((?:in|near|by|on|under|at)\s+[a-z][a-z ,'-]{1,40})/i],
];
/** Likes such as "I love you" are not facts worth storing. */
const EMPTY = /^(you|it|this|that|them|him|her|to)\b/i;

export function learn(text) {
  const out = {};
  for (const [key, re] of FACTS) {
    const value = text.match(re)?.[1]?.replace(/\s+(and|but|because|so)\b.*$/i, '').split(',')[0].trim();
    // Stored from the villager's side: "my dog" becomes "your dog".
    if (value && !EMPTY.test(value)) out[key] = value.replace(/\bmy\b/gi, 'your');
  }
  return out;
}

/** Plain speech can be cruel or threatening; treat it as the event it really is. */
export function readIntent(text) {
  if (/\b(i(?:'ll| will| am going to|'m going to)|gonna)\s+(kill|hurt|hit|burn|rob)\s+(you|your|everyone|this village)\b/i.test(text)) return 'threaten';
  if (/\byou(?:'re| are)?\s+(?:so |such )?(?:an? )?(stupid|idiot|useless|ugly|pathetic|worthless|dumb)\b/i.test(text)) return 'insult';
  return 'talk';
}
