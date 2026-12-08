// Plays the plugin on a real Paper server with a bot. Run: npm run test:minecraft
// Needs: .tools/mc/paper.jar, .tools/bot (npm i mineflayer), .tools/jdk, and Mojang's EULA
// accepted by you in .tools/mc/eula.txt. Everything stays on this computer.
import { spawn } from 'node:child_process';
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const mc = join(root, '.tools', process.env.MC_DIR || 'mc');
const mineflayer = createRequire(join(root, '.tools', 'bot', 'x.js'))('mineflayer');
const VERSION = process.env.MC_VERSION || '1.21.11';
const PORT = 25599;
const ENGINE = 7979;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- fresh server ----
if (!existsSync(join(mc, 'eula.txt'))) throw new Error('Read https://www.minecraft.net/eula, then put eula=true in .tools/mc/eula.txt');
for (const d of ['world', 'world_nether', 'world_the_end', 'plugins', 'engine']) rmSync(join(mc, d), { recursive: true, force: true });
mkdirSync(join(mc, 'plugins', 'PersonaVillagers'), { recursive: true });
mkdirSync(join(mc, 'engine'));
copyFileSync(join(root, 'minecraft', 'target', 'PersonaVillagers-0.1.0.jar'), join(mc, 'plugins', 'PersonaVillagers.jar'));
writeFileSync(join(mc, 'plugins', 'PersonaVillagers', 'config.yml'), `engine-url: "http://127.0.0.1:${ENGINE}"\ngift: BREAD\n`);
writeFileSync(join(mc, 'server.properties'), [
  `server-port=${PORT}`, 'server-ip=127.0.0.1', 'online-mode=false', 'enforce-secure-profile=false', 'level-type=minecraft\\:flat',
  'generate-structures=false', 'spawn-protection=0', 'difficulty=easy', 'view-distance=5', 'simulation-distance=5',
  'max-players=2', 'allow-nether=false', 'sync-chunk-writes=false', '',
].join('\n'));

const uuid = (n) => `00000000-0000-0000-0000-00000000000${n}`;
const [KIND, TIMID, BOLD, WITNESS] = [1, 2, 3, 4].map(uuid);
const t = (o) => ({ warmth: 0.5, courage: 0.5, greed: 0.5, humour: 0.5, ...o });
writeFileSync(join(mc, 'engine', 'personas.json'), JSON.stringify({
  [KIND]: { name: 'Wen', style: 'blunt', traits: t({ warmth: 0.9 }) },
  [TIMID]: { name: 'Pell', style: 'blunt', traits: t({ courage: 0.1 }) },
  [BOLD]: { name: 'Garra', style: 'blunt', traits: t({ courage: 0.9, warmth: 0.1 }) },
  [WITNESS]: { name: 'Tam', style: 'blunt', traits: t({ warmth: 0.9 }) },
}));

// ---- engine ----
let engine;
async function startEngine() {
  engine = spawn(process.execPath, [join(root, 'engine', 'server.js')], {
    cwd: join(mc, 'engine'), stdio: 'ignore', env: { ...process.env, PERSONA_PORT: ENGINE, PERSONA_DATA: join(mc, 'engine', 'data') },
  });
  for (let i = 0; i < 50; i++) {
    await sleep(100);
    if (await fetch(`http://127.0.0.1:${ENGINE}/v1/health`).then((r) => r.ok, () => false)) return;
  }
  throw new Error('engine did not start');
}
const stopEngine = () => new Promise((r) => { engine.once('exit', r); engine.kill(); });

// ---- server ----
const jdk = join(root, '.tools', 'jdk', readdirSync(join(root, '.tools', 'jdk'))[0], 'bin', 'java.exe');
const log = createWriteStream(join(mc, 'test.log'));
let out = '';
let server;
function startServer() {
  server = spawn(jdk, ['-Xmx2G', '-jar', 'paper.jar', '--nogui'], { cwd: mc });
  for (const s of [server.stdout, server.stderr]) s.on('data', (d) => { const s = String(d).replace(/\[[\d;]*m/g, ''); out += s; log.write(s); });
}
const cmd = (c) => server.stdin.write(`${c}\n`);
async function logged(re, from = 0, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
    const m = out.slice(from).match(re);
    if (m) return m;
  }
  return null;
}
async function ask(c, re) {
  const from = out.length;
  cmd(c);
  return logged(re, from, 4000);
}
process.on('exit', () => { server?.kill(); engine?.kill(); });

// ---- results ----
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

await startEngine();
startServer();
if (!(await logged(/Done \([\d.]+s\)!/, 0, 240_000))) {
  console.log(out.slice(-3000));
  throw new Error('server did not start');
}
check('plugin loads and connects to the engine', await logged(/Connected to the persona engine/));

if (process.env.LOAD_ONLY) { // for Minecraft versions the bot can't join yet
  cmd('stop');
  await new Promise((r) => { server.once('exit', r); setTimeout(r, 30_000); });
  process.exit(failed ? 1 : 0);
}

const bot = mineflayer.createBot({ host: '127.0.0.1', port: PORT, username: 'Sam', version: VERSION, auth: 'offline' });
const chat = [];
bot.on('messagestr', (m) => chat.push(m));
bot.on('kicked', (r) => console.log('kicked', JSON.stringify(r)));
bot.on('error', (e) => console.log('bot error', e.message));
await new Promise((r) => bot.once('spawn', r));

/** Does something, then waits for a chat message matching re. */
async function hear(re, act, ms = 6000) {
  const from = chat.length;
  await act();
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
    const m = chat.slice(from).find((x) => re.test(x));
    if (m) return m;
  }
  console.log('   heard instead:', chat.slice(from));
  return null;
}
const who = (id) => Object.values(bot.entities).find((e) => e.uuid === id);
const pos = async (id) => (await ask(`data get entity ${id} Pos`, /entity data: \[([-\d.]+)d, ([-\d.]+)d, ([-\d.]+)d\]/))?.slice(1).map(Number);
async function near(id) {
  cmd(`execute at ${id} run tp Sam ~2 ~ ~`);
  await sleep(700);
  await bot.lookAt(who(id).position.offset(0, 1.4, 0), true);
  await sleep(200); // let the head turn reach the server
}
const closeWindow = () => { if (bot.currentWindow) bot.closeWindow(bot.currentWindow); };
async function click(id) {
  await near(id);
  await bot.activateEntity(who(id));
}
/** Mineflayer's own click always says "not sneaking", so send what a real sneaking player sends. */
async function sneakClick(id) {
  await near(id);
  bot.setControlState('sneak', true);
  await sleep(400);
  bot._client.write('use_entity', { target: who(id).id, mouse: 0, hand: 0, sneaking: true, location: { x: 0, y: 0, z: 0 } });
}
const apples = () => bot.inventory.items().filter((i) => i.name === 'apple').reduce((n, i) => n + i.count, 0);

try {
  // A walled pen so nobody wanders off.
  cmd('time set day');
  for (const c of ['gamemode survival Sam', 'tp Sam 0 -60 0', 'fill -12 -60 -12 12 -57 12 minecraft:glass hollow', 'fill -11 -60 -11 11 -58 11 minecraft:air']) cmd(c);
  const spawnVillager = (n, x, z, job = 'farmer') => cmd(`summon villager ${x} -60 ${z} {UUID:[I;0,0,0,${n}],VillagerData:{profession:"minecraft:${job}",level:2,type:"minecraft:plains"},Offers:{Recipes:[{buy:{id:"minecraft:dirt",count:1},sell:{id:"minecraft:emerald",count:1},maxUses:99}]}}`);
  spawnVillager(1, 6, 6); spawnVillager(2, -6, 6); spawnVillager(3, -6, -6); spawnVillager(4, -5, 5);
  await sleep(1500);
  check('villagers are in the world', [KIND, TIMID, BOLD, WITNESS].every(who));

  check('/persona reports the engine is running', await hear(/engine is running/, () => bot.chat('/persona')));
  await sleep(6000);
  check('villagers get their own name tags', await ask(`data get entity ${KIND} CustomName`, /entity data: .*Wen/));

  let m = await hear(/^Wen: /, () => click(KIND));
  check('right-click makes a villager speak', m, m);
  closeWindow();

  await near(KIND);
  m = await hear(/^Wen: /, () => bot.chat("/talk I'm looking for my lost dog"));
  check('/talk gets a reply', m, m);
  await sleep(1600);
  await near(KIND);
  m = await hear(/^Wen: /, () => bot.chat('/talk do you remember me?'));
  check('the villager remembers what was said', /lost dog/.test(m ?? ''), m);

  cmd('give Sam apple 5');
  await sleep(800);
  await bot.equip(bot.inventory.items().find((i) => i.name === 'apple'), 'hand');
  m = await hear(/^Wen: /, () => sneakClick(KIND));
  await sleep(600);
  check('sneak + right-click gives exactly one item', m && apples() === 4, `${m}, ${apples()} apples left`);
  bot.setControlState('sneak', false);
  await sleep(1600);

  // Trading, through the real trade screen.
  cmd('give Sam dirt 4');
  await near(KIND);
  m = null;
  for (let i = 0; i < 3 && !m; i++) { // the bot's own trade clicks sometimes time out
    try {
      await near(KIND);
      const villager = await bot.openVillager(who(KIND));
      await sleep(2500);
      m = await hear(/^Wen: /, () => bot.trade(villager, 0, 1));
    } catch (e) {
      console.log('   bot retrying trade:', e.message);
    }
    closeWindow();
    await sleep(1000);
  }
  check('a trade is noticed', m, m);
  closeWindow();

  // Hitting a timid villager in front of a witness, with a wall right behind it.
  cmd(`tp ${TIMID} -10 -60 0`);
  cmd(`tp ${WITNESS} -8 -60 6`);
  await sleep(300);
  await near(TIMID);
  m = await hear(/^Pell: /, () => bot.attack(who(TIMID)));
  check('hitting a villager is noticed', m, m);
  await sleep(3500);
  const now = await pos(TIMID);
  const away = now ? Math.hypot(now[0] - bot.entity.position.x, now[2] - bot.entity.position.z) : 0;
  check('a timid villager gets away from you', away > 5, `${away.toFixed(1)} blocks away, from 2`);
  m = await hear(/^Tam: /, () => click(WITNESS));
  check('a witness has heard about it', /Pell/.test(m ?? ''), m);
  closeWindow();

  // Making a bold villager hate you until it won't trade.
  for (let i = 0; i < 2; i++) {
    cmd('effect give Sam minecraft:resistance 60 4 true');
    cmd(`effect give ${BOLD} minecraft:instant_health 1 3 true`);
    await near(BOLD);
    m = await hear(/^Garra: /, () => bot.attack(who(BOLD)));
    await sleep(1700);
  }
  check('a bold villager gets angry', m, m);
  cmd(`data merge entity ${BOLD} {NoAI:1b}`); // stop it running about, and move the others out of the way
  for (const id of [KIND, TIMID, WITNESS]) cmd(`tp ${id} 9 -60 9`);
  await near(BOLD);
  m = await hear(/^Garra: /, () => bot.chat('/talk you are stupid'));
  await sleep(1600);
  let opened = false;
  bot.once('windowOpen', () => { opened = true; });
  await click(BOLD);
  await sleep(1500);
  check('it then refuses to trade', m && !opened, m);
  bot.removeAllListeners('windowOpen');
  closeWindow();

  // Saving a villager from a monster.
  cmd('time set midnight');
  cmd('gamemode creative Sam'); // so the zombie hunts the villager, not the bot
  cmd(`tp ${KIND} 0 -60 0`);
  cmd('summon zombie -5 -60 0 {Health:4f,Tags:["prey"]}');
  await sleep(1800);
  const zombie = Object.values(bot.entities).find((e) => e.name === 'zombie');
  cmd('gamemode survival Sam'); // several hits, so the zombie turns on the player as it would in a real fight
  m = zombie && await hear(/^(Wen|Pell|Tam|Garra): /, async () => {
    for (let i = 0; i < 8 && bot.entities[zombie.id]; i++) {
      cmd('execute at @e[type=zombie,tag=prey,limit=1] run tp Sam ~ ~ ~-2');
      await sleep(700);
      if (!bot.entities[zombie.id]) break;
      await bot.lookAt(zombie.position.offset(0, 1, 0), true);
      bot.attack(zombie);
    }
  });
  check('killing its attacker counts as helping', m, m ?? (zombie ? 'no response' : 'no zombie'));
  cmd('kill @e[type=zombie]');
  cmd('time set day');

  // The engine restarting, and the engine being off.
  await stopEngine();
  await sleep(2000);
  const had = apples();
  await bot.equip(bot.inventory.items().find((i) => i.name === 'apple'), 'hand');
  m = await hear(/engine is not running/, () => sneakClick(KIND), 8000);
  await sleep(500);
  check('if the engine is off, you are told and keep your gift', m && apples() === had, m);
  bot.setControlState('sneak', false);
  await startEngine();
  await sleep(1700);
  for (const id of [KIND, WITNESS]) cmd(`data merge entity ${id} {NoAI:1b}`);
  cmd(`tp ${KIND} 0 -60 0`);
  await near(KIND);
  cmd(`execute at Sam run tp ${WITNESS} ~1 ~ ~`); // someone closer, but behind the player
  await sleep(300);
  await bot.lookAt(who(KIND).position.offset(0, 1.4, 0), true);
  await sleep(200);
  m = await hear(/^Wen: /, () => bot.chat('/talk do you remember me?'));
  check('memory survives a restart, and /talk reaches who you look at', /lost dog/.test(m ?? ''), m);

  bot.quit();
  await sleep(1000);
  const from = out.length;
  cmd('stop');
  await new Promise((r) => { server.once('exit', r); setTimeout(r, 30_000); });
  check('server stops cleanly', /Disabling PersonaVillagers/.test(out.slice(from)));
  const errors = out.split('\n').filter((l) => /persona/i.test(l) && /(ERROR|SEVERE|Exception|Could not)/.test(l) && !/ConnectException/.test(l));
  check('no plugin errors in the server log', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  check('test ran to the end', false, e.stack);
}
console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
