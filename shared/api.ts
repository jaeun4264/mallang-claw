// 서버와 화면이 같이 쓰는 API 타입과 저장 검사. node 전용 모듈을 import하지 않는다.
import type { SaveData } from '../src/core/types.ts';
import { COLLECTIBLES, ECONOMY } from '../src/config/balance.ts';
import { normalizeProgress } from '../src/core/progress.ts';

export interface HealthResponse { ok: true }
export interface CreatePlayerResponse { id: string; token: string }
export interface GetSaveResponse { save: SaveData | null; updatedAt: number | null }
export interface PutSaveRequest { save: unknown }
export interface PutSaveResponse { updatedAt: number }
export type ApiErrorCode =
  | 'bad_request' | 'bad_json' | 'bad_save' | 'unauthorized' | 'not_found'
  | 'method_not_allowed' | 'too_large' | 'forbidden_host' | 'forbidden_origin' | 'too_many_players' | 'server_error';
export interface ApiError { error: { code: ApiErrorCode; message: string } }

const DOLL_IDS: ReadonlySet<string> = new Set(COLLECTIBLES.map((d) => d.id));
const MAX_COUNT = 1_000_000;

function int(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
}

/** 일부가 깨진 저장을 살린다. 못 쓰는 필드만 버리고 도감과 코인은 최대한 지킨다. */
export function repairSave(raw: unknown): SaveData | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const n = (v: unknown, d: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : d);
  const c = typeof o.collection === 'object' && o.collection !== null ? Object.entries(o.collection) : [];
  const collection: Record<string, number> = {};
  for (const [k, v] of c) if (DOLL_IDS.has(k) && n(v, 0, MAX_COUNT) > 0) collection[k] = n(v, 0, MAX_COUNT);
  const plays = n(o.plays, 0, MAX_COUNT), bestStreak = n(o.bestStreak, 0, MAX_COUNT);
  return parseSave({ version: 1, coins: n(o.coins, ECONOMY.startCoins, ECONOMY.maxCoins), refillAt: 0, bonusDay: typeof o.bonusDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.bonusDay) ? o.bonusDay : '', collection, plays, wins: Math.min(plays, n(o.wins, 0, MAX_COUNT)), streak: Math.min(bestStreak, n(o.streak, 0, MAX_COUNT)), bestStreak, progress: o.progress });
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
    // 새 필드가 깨졌다고 코인과 도감까지 버리지 않는다
    ...(o.progress === undefined ? {} : { progress: normalizeProgress(o.progress) }),
  };
}
