// The web server: serves the game's files and the small API that lets two
// devices play each other. Still no npm dependencies.
//
// API (all JSON):
//   POST /api/games                      { name, fleet, variant } -> { code, token, seat }
//   POST /api/games/:code/join           { name }              -> { code, token, seat }
//   GET  /api/games/:code/state?token=                         -> view
//   GET  /api/games/:code/events?token=  Server-Sent Events; sends "state" with the view on every change
//   (board, fire, special and rematch reply with { ok, view })
//   POST /api/games/:code/board          { token, ships }
//   POST /api/games/:code/fire           { token, row, col }
//   POST /api/games/:code/special        { token, kind, target }  (Enhanced games only)
//   POST /api/games/:code/rematch        { token }
//   POST /api/games/:code/leave          { token }
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RoomStore, GameError, viewFor } from './rooms.js';

const root = fileURLToPath(new URL('..', import.meta.url));

// URL prefix -> folder on disk
const MOUNTS = [
  ['/shared/', join(root, 'shared')],
  ['/', join(root, 'public')],
];

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

const MAX_BODY = 16 * 1024;
const KEEPALIVE_MS = 20_000;

function resolvePath(urlPath) {
  for (const [prefix, dir] of MOUNTS) {
    if (!urlPath.startsWith(prefix)) continue;
    let rel = urlPath.slice(prefix.length) || 'index.html';
    if (rel.endsWith('/')) rel += 'index.html';
    const full = normalize(join(dir, rel));
    if (full !== dir && !full.startsWith(dir + sep)) return null; // no escaping the folder
    return full;
  }
  return null;
}

async function serveFile(req, res, urlPath) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  const file = resolvePath(urlPath);
  if (!file) {
    res.writeHead(404).end('Not found');
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new GameError('Request too large.', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(data && typeof data === 'object' ? data : {});
      } catch {
        reject(new GameError('Bad request.'));
      }
    });
    req.on('error', reject);
  });
}

export function createAppServer({ store = new RoomStore() } = {}) {
  // code -> Set of { res, seat } open event streams
  const streams = new Map();

  function broadcast(room) {
    for (const s of streams.get(room.code) || []) {
      s.res.write(`event: state\ndata: ${JSON.stringify(viewFor(room, s.seat))}\n\n`);
    }
  }

  function openStream(req, res, room, seat) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    const entry = { res, seat };
    if (!streams.has(room.code)) streams.set(room.code, new Set());
    streams.get(room.code).add(entry);
    const player = room.players[seat];
    player.connections += 1;
    room.version += 1;
    broadcast(room); // the opponent sees us come online; we get the current state
    const ping = setInterval(() => res.write(': ping\n\n'), KEEPALIVE_MS);
    req.on('close', () => {
      clearInterval(ping);
      player.connections = Math.max(0, player.connections - 1);
      room.version += 1;
      const set = streams.get(room.code);
      set?.delete(entry);
      if (set && !set.size) streams.delete(room.code);
      if (store.rooms.get(room.code) === room) broadcast(room);
    });
  }

  async function handleApi(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean); // ['api','games',code?,action?]
    if (parts[1] !== 'games' || parts.length > 4) throw new GameError('Not found.', 404);
    const [, , code, action] = parts;

    if (req.method === 'POST' && !code) {
      const body = await readJson(req);
      return sendJson(res, 201, store.create({ name: body.name, fleet: body.fleet, variant: body.variant }));
    }
    if (!code) throw new GameError('Not found.', 404);

    if (req.method === 'POST' && action === 'join') {
      const body = await readJson(req);
      const joined = store.join(code, { name: body.name });
      sendJson(res, 200, joined);
      broadcast(store.rooms.get(joined.code));
      return;
    }

    if (req.method === 'GET') {
      const { room, seat } = store.seatOf(code, url.searchParams.get('token'));
      if (action === 'state') return sendJson(res, 200, viewFor(room, seat));
      if (action === 'events') return openStream(req, res, room, seat);
      throw new GameError('Not found.', 404);
    }

    if (req.method === 'POST') {
      const body = await readJson(req);
      const { room, seat } = store.seatOf(code, body.token);
      if (action === 'board') store.submitBoard(room, seat, body.ships);
      else if (action === 'fire') store.fire(room, seat, body.row, body.col);
      else if (action === 'special') store.special(room, seat, body.kind, body.target);
      else if (action === 'rematch') store.rematch(room, seat);
      else if (action === 'leave') store.leave(room, seat);
      else throw new GameError('Not found.', 404);
      // The reply carries the new view too, so the page can update straight away.
      sendJson(res, 200, action === 'leave' ? { ok: true } : { ok: true, view: viewFor(room, seat) });
      broadcast(room);
      return;
    }
    throw new GameError('Not allowed.', 405);
  }

  const server = http.createServer(async (req, res) => {
    let url;
    let path;
    try {
      url = new URL(req.url, 'http://x');
      path = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (path.startsWith('/api/')) {
      try {
        await handleApi(req, res, url);
      } catch (err) {
        if (!(err instanceof GameError)) console.error(err);
        if (!res.headersSent) sendJson(res, err.status || 500, { error: err instanceof GameError ? err.message : 'Server error.' });
      }
      return;
    }
    await serveFile(req, res, path);
  });

  const sweeper = setInterval(() => store.sweep(), 10 * 60 * 1000);
  sweeper.unref();
  server.on('close', () => clearInterval(sweeper));
  return server;
}
