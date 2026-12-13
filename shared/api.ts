// 서버와 화면이 같이 쓰는 API 타입과 저장 검사. node 전용 모듈을 import하지 않는다.
import type { SaveData } from '../src/core/types.ts';
import { DOLLS, ECONOMY } from '../src/config/balance.ts';

export interface HealthResponse { ok: true }
export interface CreatePlayerResponse { id: string; token: string }
export interface GetSaveResponse { save: SaveData | null; updatedAt: number | null }
export interface PutSaveRequest { save: unknown }
export interface PutSaveResponse { updatedAt: number }
export type ApiErrorCode =
  | 'bad_request' | 'bad_json' | 'bad_save' | 'unauthorized' | 'not_found'
  | 'method_not_allowed' | 'too_large' | 'forbidden_host' | 'server_error';
export interface ApiError { error: { code: ApiErrorCode; message: string } }

const DOLL_IDS: ReadonlySet<string> = new Set(DOLLS.map((d) => d.id));
const MAX_COUNT = 1_000_000;

function int(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
}

/** 모양, 범위, 인형 id를 검사한다. 통과하면 알려진 필드만 복사해 돌려준다. */
export function parseSave(raw: unknown): SaveData | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (o.version !== 1) return null;
  if (!int(o.coins, 0, ECONOMY.maxCoins)) return null;
  if (typeof o.refillAt !== 'number' || !Number.isFinite(o.refillAt) || o.refillAt < 0 || o.refillAt > 8.64e15) return null;
  if (typeof o.bonusDay !== 'string' || !(o.bonusDay === '' || /^\d{4}-\d{2}-\d{2}$/.test(o.bonusDay))) return null;
  const c = o.collection;
  if (typeof c !== 'object' || c === null || Array.isArray(c)) return null;
  const collection: Record<string, number> = {};
  for (const [k, v] of Object.entries(c)) {
    if (!DOLL_IDS.has(k) || !int(v, 0, MAX_COUNT)) return null;
    collection[k] = v;
  }
  if (!int(o.plays, 0, MAX_COUNT) || !int(o.wins, 0, MAX_COUNT) || !int(o.streak, 0, MAX_COUNT) || !int(o.bestStreak, 0, MAX_COUNT)) return null;
  if (o.wins > o.plays || o.streak > o.bestStreak) return null;
  return {
    version: 1, coins: o.coins, refillAt: o.refillAt, bonusDay: o.bonusDay, collection,
    plays: o.plays, wins: o.wins, streak: o.streak, bestStreak: o.bestStreak,
  };
}
