# Persona Engine

Gives game NPCs a personality, a memory and feelings about you. One engine, any game.

```
 Minecraft plugin ─┐
 Luanti mod ───────┼──►  persona engine  ──►  who they are · what they remember · how they respond
 your game ────────┘      (npm start)
```

Every NPC gets its own name, traits, dream, fear and past. They remember what you did and some of what you said, warm to you or hold a grudge, and gossip about you to anyone who saw. Memory is saved to disk.

## Play it now (no Minecraft needed)

Double-click `play.cmd`. Look at a villager and press **E** (or right-click) to talk, or press **T** and type to whoever is nearest. Left-click hits. Try:

- "I'm looking for my lost dog", then later "do you remember me?"
- Hit one villager while others watch, then talk to the others

Needs [Node.js](https://nodejs.org) 20+, and [Luanti](https://www.luanti.org) (free) unpacked in `.tools/luanti`.

## Minecraft

A plugin for Paper 1.21 servers, in `minecraft/`.

1. `npm start` to run the engine on the server's computer
2. Build with `mvn package` (JDK 21+) and copy `target/PersonaVillagers-0.1.0.jar` into the server's `plugins` folder
3. In game, `/persona` checks the connection

Right-click greets, `/talk <message>` speaks to the villager you are looking at, sneak + right-click gives the item you hold.

**Status:** a test bot plays it on real Paper servers, 1.21.11 and 26.1.2: talking, memory, gifts, trading, fleeing, gossip, anger, rescues and restarts all work. On 26.4 it loads, but has not been played. Not yet checked on a real server: iron golems attacking, villagers giving gifts or following you, discounts, and AI voices.

## Add it to another game

Send what happened:

```
POST http://127.0.0.1:7878/v1/event
{ "world": "my-game", "npc": "guard-1", "job": "guard",
  "player": { "id": "p1", "name": "Sam" },
  "event": { "type": "talk", "text": "I love pumpkins" },
  "witnesses": ["cook-2"] }
```

Get back how to respond:

```
{ "name": "Roma", "line": "Pumpkins, hm? I'll remember that.", "mood": "curious", "action": "none", "trust": 3, "fear": 0, ... }
```

- **Events:** greet, talk, hit, gift, trade, steal, insult, help, threaten, leave
- **Actions** your game carries out: none, flee, refuse, guards, gift, follow, discount
- `POST /v1/npc` with `world`, `npc` and `job` returns the NPC's whole persona

## Design your own characters

Put a `personas.json` next to this file. Anything left out is generated.

```json
{ "villager-1": { "name": "Old Pim", "style": "joking", "want": "to see the sea", "traits": { "courage": 0.1 } } }
```

Traits (0 to 1): warmth, courage, greed, humour. Styles: blunt, chatty, formal, dreamy, joking, nervous.

## AI voices (optional)

Without AI, NPCs use built-in lines. To have an AI model write them, set `PERSONA_AI_URL`, `PERSONA_AI_MODEL` and, if needed, `PERSONA_AI_KEY` before starting. Any OpenAI-compatible service works. AI only writes the words: moods, actions and memory always follow fixed rules, and a bad line falls back to a built-in one. What players say to NPCs is then sent to that service.

## Limits

- Without AI, NPCs understand only simple statements and questions, in English.
- A player's name never affects how an NPC treats them; there is a test for it.
- The engine only accepts connections from its own computer.

`npm test` runs the engine tests. `npm run test:minecraft` plays the plugin on a real server; its setup is at the top of `scripts/minecraft-test.mjs`.
