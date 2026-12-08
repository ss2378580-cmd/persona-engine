// Small local web server that games talk to. Run with: npm start
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { BadRequest, createEngine } from './engine.js';
import { createAi } from './voice.js';

const MAX_BODY = 16_384;

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) throw new BadRequest('request is too large');
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new BadRequest('body must be JSON');
  }
}

export function createApp(engine, { ai = false, log = console.error } = {}) {
  return createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    try {
      // Games never send Origin; web pages do. This stops websites poking the local engine.
      if (req.headers.origin) return send(403, { error: 'browsers are not allowed' });
      if (req.method === 'GET' && req.url === '/v1/health') return send(200, { ok: true, engine: 'persona', version: 1, ai });
      if (req.method === 'POST' && req.url === '/v1/npc') return send(200, engine.npc(await body(req)));
      if (req.method === 'POST' && req.url === '/v1/event') return send(200, await engine.event(await body(req)));
      return send(404, { error: 'not found' });
    } catch (e) {
      if (e instanceof BadRequest) return send(400, { error: e.message });
      log(e);
      return send(500, { error: 'the engine hit an error' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ai = createAi();
  let overrides = {};
  try {
    overrides = JSON.parse(readFileSync('personas.json', 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') console.error(`personas.json ignored: ${e.message}`);
  }
  const engine = createEngine({ dir: process.env.PERSONA_DATA || 'data', ai, overrides, log: console.error });
  const port = Number(process.env.PERSONA_PORT || 7878);
  const server = createApp(engine, { ai: Boolean(ai) });
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy. Is the engine already running?` : e.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => console.log(`Persona engine ready on http://127.0.0.1:${port} (${ai ? 'AI voices' : 'built-in voices'})`));
}
