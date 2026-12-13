import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createServer } from '../server/main.ts';
import type { RunningServer } from '../server/main.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-'));
const dist = path.join(tmp, 'dist');
fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
fs.writeFileSync(path.join(dist, 'index.html'), '<h1>hi</h1>');
fs.writeFileSync(path.join(dist, 'assets', 'a-1.glb'), 'glb');
fs.writeFileSync(path.join(tmp, 'secret.txt'), 'secret');
const dbPath = path.join(tmp, 'data', 'g.db');

const goodSave = { version: 1, coins: 7, refillAt: 1000, bonusDay: '2026-01-02', collection: { bear: 2 }, plays: 5, wins: 2, streak: 1, bestStreak: 2 };
let srv: RunningServer;
const url = (p: string) => `http://127.0.0.1:${srv.port}${p}`;
const start = async () => { srv = await createServer({ dbPath, distDir: dist, port: 0, maxBodyBytes: 2048 }); };
function put(token: string, body: string) {
  return fetch(url('/api/save'), { method: 'PUT', headers: { Authorization: 'Bearer ' + token }, body });
}
function raw(p: string, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: srv.port, path: p, headers: { Host: host } }, (r) => { r.resume(); resolve(r.statusCode ?? 0); }).on('error', reject);
  });
}
function rawPath(p: string): Promise<number> {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: srv.port, path: p }, (r) => { r.resume(); resolve(r.statusCode ?? 0); }).on('error', reject);
  });
}

test('정상 흐름과 재시작 후 유지', async () => {
  await start();
  assert.deepEqual(await (await fetch(url('/api/health'))).json(), { ok: true });
  const p = await (await fetch(url('/api/players'), { method: 'POST' })).json() as { id: string; token: string };
  assert.ok(p.id && p.token.length >= 32);
  const h = { Authorization: 'Bearer ' + p.token };
  assert.deepEqual(await (await fetch(url('/api/save'), { headers: h })).json(), { save: null, updatedAt: null });
  const r = await put(p.token, JSON.stringify({ save: goodSave }));
  assert.equal(r.status, 200);
  await srv.close();
  fs.writeFileSync(path.join(tmp, 'token'), p.token);
  await start();
  const g = await (await fetch(url('/api/save'), { headers: h })).json() as { save: unknown; updatedAt: number };
  assert.deepEqual(g.save, goodSave);
  assert.equal(typeof g.updatedAt, 'number');
  // 토큰은 해시로만 저장
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbPath);
  const rows = db.prepare('SELECT token_hash FROM players').all() as { token_hash: string }[];
  db.close();
  assert.ok(rows.every((x) => x.token_hash !== p.token));
});

test('잘못된 토큰, 깨진 JSON, 큰 요청, 잘못된 save', async () => {
  const p = await (await fetch(url('/api/players'), { method: 'POST' })).json() as { token: string };
  assert.equal((await fetch(url('/api/save'))).status, 401);
  assert.equal((await fetch(url('/api/save'), { headers: { Authorization: 'Bearer ' + 'x'.repeat(43) } })).status, 401);
  assert.equal((await put('x'.repeat(43), JSON.stringify({ save: goodSave }))).status, 401);
  const bj = await put(p.token, '{nope');
  assert.equal(bj.status, 400);
  assert.equal(((await bj.json()) as { error: { code: string } }).error.code, 'bad_json');
  assert.equal((await put(p.token, JSON.stringify({ save: goodSave, pad: 'x'.repeat(5000) }))).status, 413);
  for (const bad of [
    { ...goodSave, coins: 100 }, { ...goodSave, coins: -1 }, { ...goodSave, coins: 1.5 },
    { ...goodSave, collection: { nope: 1 } }, { ...goodSave, version: 2 }, { ...goodSave, wins: 99 }, 'x', null,
  ]) {
    const x = await put(p.token, JSON.stringify({ save: bad }));
    assert.equal(x.status, 400, JSON.stringify(bad));
    assert.equal(((await x.json()) as { error: { code: string } }).error.code, 'bad_save');
  }
});

test('정적 파일, 경로 탈출, Host 검사', async () => {
  const idx = await fetch(url('/'));
  assert.equal(idx.status, 200);
  assert.equal(idx.headers.get('cache-control'), 'no-cache');
  const glb = await fetch(url('/assets/a-1.glb'));
  assert.equal(glb.headers.get('content-type'), 'model/gltf-binary');
  assert.match(glb.headers.get('cache-control') ?? '', /immutable/);
  for (const p of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/..%5c..%5csecret.txt', '/%00']) {
    const s = await rawPath(p);
    assert.ok(s >= 400 && s < 500, p + ' -> ' + s);
  }
  assert.equal(await raw('/api/health', 'evil.example.com'), 403);
  assert.equal(await raw('/api/health', 'localhost:8787'), 200);
  assert.equal(await (await fetch(url('/api/nope'))).status, 404);
  await srv.close();
});

test('포트 사용 중이면 거부', async () => {
  await start();
  await assert.rejects(createServer({ dbPath: ':memory:', distDir: dist, port: srv.port }), (e: NodeJS.ErrnoException) => e.code === 'EADDRINUSE');
  await srv.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});
