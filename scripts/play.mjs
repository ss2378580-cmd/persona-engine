// Starts the persona engine, opens the village, and stops the engine when the game closes.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const tools = join(root, '.tools', 'luanti');
const version = existsSync(tools) ? readdirSync(tools)[0] : null;
const exe = version && join(tools, version, 'bin', 'luanti.exe');
if (!exe || !existsSync(exe)) {
  console.error('Luanti is missing. Download it from luanti.org and unpack it into .tools/luanti');
  process.exit(1);
}

const engine = spawn(process.execPath, ['engine/server.js'], { cwd: root, stdio: 'inherit' });
process.on('exit', () => engine.kill());

let ready = false;
for (let i = 0; i < 40 && !ready; i++) {
  await new Promise((r) => setTimeout(r, 100));
  ready = await fetch('http://127.0.0.1:7878/v1/health').then((r) => r.ok, () => false);
}
if (!ready) {
  console.error('The persona engine did not start.');
  process.exit(1);
}

const config = process.env.PERSONA_CONFIG || join(root, 'luanti', 'persona.conf');
const world = process.env.PERSONA_WORLD || join(root, 'worlds', 'village');
const game = spawn(exe, ['--config', config, '--world', world, '--gameid', 'persona_village', '--go'], {
  cwd: root, stdio: 'ignore', env: { ...process.env, LUANTI_GAME_PATH: join(root, 'luanti') },
});
game.on('error', (e) => { console.error(e.message); process.exit(1); });
game.on('exit', (code) => process.exit(code ?? 0));
