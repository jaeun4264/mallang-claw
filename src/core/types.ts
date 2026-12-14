// 모듈 사이의 약속. 물리(claw)는 이벤트를 내고, UI와 소리는 듣기만 한다.
import type { MachineKind } from '../config/balance.ts';

export type Phase =
  | 'idle'      // 코인 대기
  | 'aim'       // 이동 중 (제한 시간 있음)
  | 'lower' | 'close' | 'lift' | 'top' | 'return' | 'settle' | 'release'
  | 'judge';    // 떨어지는 인형을 기다림

/** 어디까지 갔다가 놓쳤나. won이 아니면 실패 메시지에 쓴다. */
export type MissStage =
  | 'empty'     // 아무것도 못 잡음
  | 'touch'     // 닿았지만 들지 못함
  | 'lift'      // 들다가 빠짐
  | 'top'       // 꼭대기에서 '턱' 할 때 빠짐
  | 'return'    // 옮기다 빠짐
  | 'chute';    // 배출구까지 왔는데 걸치거나 튕김

export type GameEvent =
  | { type: 'phase'; phase: Phase; prev: Phase }
  | { type: 'moveStart' } | { type: 'moveStop' }
  /** 집게가 내려가다 무언가에 닿음 */
  | { type: 'touch'; strength: number }
  /** 다 오므린 뒤 닿아 있는 인형 (없으면 doll이 null) */
  | { type: 'grab'; doll: string | null; parts: string[] }
  /** 인형이 실제로 들리기 시작함 */
  | { type: 'lifted'; doll: string; part: string }
  /** 발에서 미끄러지는 중. 초당 최대 8번 */
  | { type: 'slip'; speed: number }
  | { type: 'topBump' }
  | { type: 'dropped'; doll: string; stage: MissStage }
  /** 인형이 바닥, 벽, 다른 인형에 떨어져 부딪침 */
  | { type: 'thud'; strength: number }
  /** 배출구로 들어감 */
  | { type: 'won'; doll: string }
  | { type: 'roundEnd'; won: string[]; miss: MissStage | null; part: string | null };

export interface InputState {
  /** -1~1. x: 오른쪽이 +, z: 앞(플레이어 쪽)이 + */
  x: number; z: number;
}

/** 도감과 코인. 로컬 저장과 서버가 같은 모양을 쓴다. */
export interface SaveData {
  version: 1;
  coins: number;
  /** 다음 자동 충전 기준 시각 (ms) */
  refillAt: number;
  /** 마지막으로 하루 보너스를 받은 날짜 YYYY-MM-DD */
  bonusDay: string;
  /** 인형 id → 뽑은 횟수 */
  collection: Record<string, number>;
  plays: number;
  wins: number;
  streak: number;
  bestStreak: number;
}

export interface Settings { sound: number; music: number; haptics: boolean; reducedMotion: boolean; /** 조준 레이저 */ laser: boolean; /** 마지막으로 하던 기계 */ machine: MachineKind }
export type ViewMode = 'front' | 'left' | 'right' | 'top';

/** main.ts가 UI에 넘기는 손잡이. UI는 이것 말고 게임을 직접 건드리지 않는다. */
export interface GameApi {
  on(cb: (e: GameEvent) => void): () => void;
  /** 코인 1개를 쓰고 조준 시작. 코인이 없거나 idle이 아니면 false */
  startRound(): boolean;
  /** aim이면 하강, lower이면 그 자리에서 바로 오므리기. 그 밖에는 무시 */
  drop(): void;
  setInput(x: number, z: number): void;
  setView(v: ViewMode): void;
  view(): ViewMode;
  /** 지금 앞에 선 기계 */
  machine(): MachineKind;
  /** 다른 기계로 옮긴다 (idle일 때만). 처음 가는 기계는 모델을 받느라 걸린다. 떠난 기계의 더미는 그대로 남는다 */
  setMachine(k: MachineKind): Promise<boolean>;
  /** 더미를 새로 채운다 (idle일 때만) */
  reshuffle(): boolean;
  claimBonus(): number;
  save(): SaveData;
  onSave(cb: (s: SaveData) => void): () => void;
  settings(): Settings;
  setSettings(p: Partial<Settings>): void;
  /** 매 프레임 바뀌는 값. UI는 초당 10번 정도만 읽는다 */
  live(): { phase: Phase; timeLeft: number; grip: number; held: string | null };
  /** 도감 그림 (투명 배경 PNG data URL). 처음 부를 때 그려 캐시한다. boxed면 상자째로 */
  thumbnail(dollId: string, boxed?: boolean): string;
}
