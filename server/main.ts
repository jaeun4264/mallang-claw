// 단일 사용자 PC용 저장 백업 서버. 127.0.0.1에만 연다.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { parseSave } from '../shared/api.ts';
import type { ApiError, ApiErrorCode } from '../shared/api.ts';

export interface ServerOptions {
  /** SQLite 파일 경로. ':memory:'도 된다 */
  dbPath: string;
  /** 정적 파일 폴더 (빌드된 dist) */
  distDir: string;
  /** 0이면 빈 포트 */
  port: number;
  maxBodyBytes?: number;
}
export interface RunningServer {
  server: http.Server;
  port: number;
  close(): Promise<void>;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
};
const ORIGIN_OK = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i;
const MAX_PLAYERS = 1000;
const HOST_OK = /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/i;
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  });
  res.end(text);
}
function fail(res: http.ServerResponse, status: number, code: ApiErrorCode, message: string): void {
  const body: ApiError = { error: { code, message } };
  sendJson(res, status, body);
}

class TooLarge extends Error {}
function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const len = Number(req.headers['content-length']);
    if (Number.isFinite(len) && len > limit) { reject(new TooLarge()); return; }
    const chunks: Buffer[] = [];
    let n = 0;
    req.on('data', (c: Buffer) => {
      n += c.length;
      if (n > limit) { reject(new TooLarge()); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export function createServer(opts: ServerOptions): Promise<RunningServer> {
  const limit = opts.maxBodyBytes ?? 16 * 1024;
  const distRoot = path.resolve(opts.distDir);
  if (opts.dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(opts.dbPath)), { recursive: true });
  const db = new DatabaseSync(opts.dbPath);
  db.exec(`CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS saves (player_id TEXT PRIMARY KEY REFERENCES players(id), data TEXT NOT NULL, updated_at INTEGER NOT NULL);`);
  const countPlayers = db.prepare('SELECT COUNT(*) AS n FROM players');
  const insPlayer = db.prepare('INSERT INTO players (id, token_hash, created_at) VALUES (?, ?, ?)');
  const findPlayer = db.prepare('SELECT id FROM players WHERE token_hash = ?');
  const getSave = db.prepare('SELECT data, updated_at FROM saves WHERE player_id = ?');
  const putSave = db.prepare('INSERT INTO saves (player_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at');

  function auth(req: http.IncomingMessage): string | null {
    const m = /^Bearer ([A-Za-z0-9_-]{16,128})$/.exec(String(req.headers.authorization ?? ''));
    if (!m) return null;
    const row = findPlayer.get(sha256(m[1])) as { id: string } | undefined;
    return row ? row.id : null;
  }

  async function api(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): Promise<void> {
    const method = req.method ?? '';
    if (pathname === '/api/health') {
      if (method !== 'GET') return fail(res, 405, 'method_not_allowed', '허용되지 않는 요청입니다.');
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/players') {
      if (method !== 'POST') return fail(res, 405, 'method_not_allowed', '허용되지 않는 요청입니다.');
      await readBody(req, limit);
      if ((countPlayers.get() as { n: number }).n >= MAX_PLAYERS) return fail(res, 507, 'too_many_players', '저장 공간이 가득 찼습니다.');
      const id = crypto.randomUUID();
      const token = crypto.randomBytes(32).toString('base64url');
      insPlayer.run(id, sha256(token), Date.now());
      return sendJson(res, 201, { id, token });
    }
    if (pathname === '/api/save') {
      if (method !== 'GET' && method !== 'PUT') return fail(res, 405, 'method_not_allowed', '허용되지 않는 요청입니다.');
      const pid = auth(req);
      if (!pid) return fail(res, 401, 'unauthorized', '토큰이 없거나 올바르지 않습니다.');
      if (method === 'GET') {
        const row = getSave.get(pid) as { data: string; updated_at: number } | undefined;
        if (!row) return sendJson(res, 200, { save: null, updatedAt: null });
        return sendJson(res, 200, { save: JSON.parse(row.data), updatedAt: row.updated_at });
      }
      const body = await readBody(req, limit);
      let parsed: unknown;
      try { parsed = JSON.parse(body.toString('utf8')); } catch { return fail(res, 400, 'bad_json', 'JSON을 읽을 수 없습니다.'); }
      const raw = typeof parsed === 'object' && parsed !== null ? (parsed as { save?: unknown }).save : undefined;
      const save = parseSave(raw);
      if (!save) return fail(res, 400, 'bad_save', '저장 데이터의 모양이나 값이 올바르지 않습니다.');
      const updatedAt = Date.now();
      putSave.run(pid, JSON.stringify(save), updatedAt);
      return sendJson(res, 200, { updatedAt });
    }
    return fail(res, 404, 'not_found', '없는 경로입니다.');
  }

  function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): void {
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method_not_allowed', '허용되지 않는 요청입니다.');
    let rel: string;
    try { rel = decodeURIComponent(pathname); } catch { return fail(res, 400, 'bad_request', '잘못된 경로입니다.'); }
    if (rel.includes('\0') || rel.includes('\\')) return fail(res, 400, 'bad_request', '잘못된 경로입니다.');
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(distRoot, '.' + rel);
    if (file !== distRoot && !file.startsWith(distRoot + path.sep)) return fail(res, 403, 'not_found', '없는 경로입니다.');
    let st: fs.Stats | undefined;
    try { st = fs.statSync(file); } catch { st = undefined; }
    if (!st || !st.isFile()) return fail(res, 404, 'not_found', '없는 경로입니다.');
    try { if (!fs.realpathSync(file).startsWith(fs.realpathSync(distRoot) + path.sep)) return fail(res, 404, 'not_found', '없는 경로입니다.'); } catch { return fail(res, 404, 'not_found', '없는 경로입니다.'); }
    const ext = path.extname(file).toLowerCase();
    const hashed = rel.startsWith('/assets/');
    res.writeHead(200, {
      'Content-Type': MIME[ext] ?? 'application/octet-stream', 'Content-Length': st.size,
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    const s = fs.createReadStream(file);
    s.on('error', () => res.destroy());
    s.pipe(res);
  }

  const server = http.createServer((req, res) => {
    const handle = async () => {
      if (!HOST_OK.test(String(req.headers.host ?? ''))) return fail(res, 403, 'forbidden_host', '허용되지 않는 Host입니다.');
      // 다른 웹사이트가 이 PC의 서버를 몰래 부르지 못하게 한다
      const origin = req.headers.origin;
      if (origin !== undefined && !ORIGIN_OK.test(origin)) return fail(res, 403, 'forbidden_origin', '허용되지 않는 Origin입니다.');
      const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
      if (pathname.startsWith('/api/')) return api(req, res, pathname);
      return serveStatic(req, res, pathname);
    };
    handle().catch((e: unknown) => {
      if (res.headersSent) { res.destroy(); return; }
      if (e instanceof TooLarge) { res.setHeader('Connection', 'close'); return fail(res, 413, 'too_large', '요청이 너무 큽니다.'); }
      console.error('server error:', e);
      fail(res, 500, 'server_error', '서버에서 오류가 났습니다.');
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', (e) => { db.close(); reject(e); });
    server.listen(opts.port, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : opts.port;
      resolve({
        server, port,
        close: () => new Promise<void>((r) => { server.close(() => { db.close(); r(); }); server.closeAllConnections(); }),
      });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const port = Number(process.env.PORT ?? 8787);
  createServer({ dbPath: path.join(here, 'data', 'game.db'), distDir: path.join(here, '..', 'dist'), port })
    .then((s) => console.log(`인형뽑기 서버: http://127.0.0.1:${s.port}`))
    .catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'EADDRINUSE') console.error(`포트 ${port}이(가) 이미 사용 중입니다. 이미 서버가 켜져 있거나 다른 프로그램이 쓰는 중입니다. 다른 포트는 PORT 환경변수로 정하세요.`);
      else console.error('서버를 시작하지 못했습니다:', e.message);
      process.exit(1);
    });
}
