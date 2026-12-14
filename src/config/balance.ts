// 조정할 수치는 모두 여기 모은다. 단위: m, kg, s, rad, N·m. 다른 파일을 import하지 않는다.

/** 기계 안쪽 크기. 원점은 바닥 가운데, 정면(플레이어 쪽)이 +Z. */
export const MACHINE = {
  halfW: 0.46,
  halfD: 0.37,
  /** 크레인 레일 높이 */
  railY: 0.92,
  /** 유리 천장 높이 */
  ceilingY: 1.04,
  /** 배출구 구멍(바닥에 뚫려 있음)의 안쪽 경계 */
  chute: { minX: -0.46, maxX: -0.16, minZ: 0.07, maxZ: 0.37 },
  /** 배출구를 두른 투명 칸막이 높이와 두께 */
  chuteWallH: 0.2,
  chuteWallT: 0.012,
  /** 상품 받침 높이 (바닥보다 아래) */
  binY: -0.36,
  /** 기계 밑면(땅) 높이 */
  baseY: -0.55,
} as const;

export const CLAW = {
  /** 이동 최고 속도와 가속도. 가속이 클수록 많이 흔들린다 */
  moveSpeed: 0.37,
  moveAccel: 3.2,
  /** 벽에서 이만큼 안쪽까지만 간다 */
  wallMargin: 0.1,
  /** 줄 길이: 다 감았을 때 / 최대로 풀었을 때 */
  cableMin: 0.17,
  cableMax: 0.67,
  lowerSpeed: 0.46,
  liftSpeed: 0.4,
  /** 상승 시작 가속 (덜컹하는 정도) */
  liftAccel: 1.6,
  returnSpeed: 0.32,
  /** 줄의 뻣뻣함과 감쇠 */
  cableK: 7000,
  cableC: 70,
  /** 흔들림이 잦아드는 정도 (공기저항 + 줄 마찰), N·s/m */
  swingDamp: 1.0,
  tiltDamp: 0.014,
  yawK: 0.05,
  yawC: 0.008,
  headMass: 0.85,
  fingerMass: 0.07,
  /** 발의 벌림각: 벌렸을 때 / 끝까지 오므렸을 때 */
  openAngle: 0.78,
  closedAngle: -0.06,
  fingerCount: 3,
  fingerFriction: 0.74,
} as const;

/** 집게 힘 (발 하나의 관절 토크 한도). 실제 기계처럼 꼭대기에서 힘이 풀리는 구간이 있고, 화면 게이지로 그대로 보여준다. */
export const GRIP = {
  close: 0.3,
  lift: 0.115,
  /** 꼭대기에 '턱' 닿은 뒤부터 배출구까지 */
  carry: 0.055,
  open: 0.5,
} as const;

/** 단계별 시간 (초) */
export const TIMING = {
  aim: 30,
  close: 0.55,
  holdBeforeLift: 0.25,
  topPause: 0.35,
  settleOverChute: 0.45,
  release: 0.5,
  judge: 2.2,
  maxLower: 3.5,
} as const;

export const DOLL_PHYSICS = {
  count: 24,
  friction: 0.85,
  linearDamping: 0.25,
  angularDamping: 0.9,
  restDamping: 6,
  extraInertia: 2e-5,
  maxSpeed: 3.5,
} as const;

export const ECONOMY = {
  startCoins: 10,
  costPerPlay: 1,
  maxCoins: 99,
  /** 코인이 이보다 적으면 시간이 지나며 1개씩 찬다 */
  refillBelow: 5,
  refillSeconds: 60,
  /** 하루 한 번 무료 코인 */
  dailyBonus: 5,
  /** 이미 가진 인형을 또 뽑으면 돌려주는 코인 */
  duplicateRefund: { common: 1, rare: 2, legend: 5 },
} as const;

/** 목표 성공률 (자동 시뮬레이션으로 맞춘다) */
export const TARGET = { novice: [0.1, 0.25], aimed: [0.3, 0.45] } as const;

export type Rarity = 'common' | 'rare' | 'legend';
export type V3 = readonly [number, number, number];
/** 캡슐. a와 b가 같으면 공. 좌표는 인형 기준(서 있는 자세, 원점 = 몸통 가운데, 정면 +Z). */
export interface Capsule { a: V3; b: V3; r: number }
export interface PartSpec {
  id: string;
  /** 화면에 보여줄 부위 이름 */
  label: string;
  /** 부모 부위 id. 몸통은 null */
  parent: string | null;
  /** 관절 위치 (인형 기준) */
  joint: V3;
  mass: number;
  /** 관절이 제자리로 돌아가려는 힘 (N·m/rad). 작을수록 흐느적거린다 */
  stiff: number;
  shapes: Capsule[];
}
export interface DollSpec {
  id: string;
  name: string;
  rarity: Rarity;
  blurb: string;
  /** 집기 요령 (도감에 표시) */
  tip: string;
  /** 색: 주 / 배·안쪽 / 포인트 */
  colors: { main: string; belly: string; accent: string };
  parts: PartSpec[];
  /** 상자 기계에서만: 이 인형이 담긴 상자 */
  box?: BoxSpec;
  /** 대형 기계에서만: 기본 인형보다 몇 배 큰가 */
  big?: { of: string; scale: number };
}
/** 인형 상자. 원점은 상자 가운데, 창이 +Z. 안의 인형은 yaw만큼 돌리고 scale로 줄여 바닥에 앉힌다 */
export interface BoxSpec { half: V3; scale: number; yaw: number; offset: V3 }

const cap = (a: V3, b: V3, r: number): Capsule => ({ a, b, r });
const ball = (c: V3, r: number): Capsule => ({ a: c, b: c, r });
const mx = (v: V3): V3 => [-v[0], v[1], v[2]];
/** 왼쪽(+X 쪽)을 적으면 오른쪽까지 만든다. 인형이 정면을 보므로 +X가 인형의 왼쪽이다. */
function pair(id: string, label: string, parent: string, joint: V3, mass: number, stiff: number, shapes: Capsule[]): PartSpec[] {
  return [
    { id: id + 'L', label: '왼쪽 ' + label, parent, joint, mass, stiff, shapes },
    { id: id + 'R', label: '오른쪽 ' + label, parent, joint: mx(joint), mass, stiff, shapes: shapes.map((s) => cap(mx(s.a), mx(s.b), s.r)) },
  ];
}
const torso = (mass: number, shapes: Capsule[], label = '몸통'): PartSpec => ({ id: 'torso', label, parent: null, joint: [0, 0, 0], mass, stiff: 0, shapes });
const head = (joint: V3, mass: number, shapes: Capsule[], stiff = 0.12): PartSpec => ({ id: 'head', label: '머리', parent: 'torso', joint, mass, stiff, shapes });

export const DOLLS: DollSpec[] = [
  {
    id: 'bear', name: '몽글곰', rarity: 'common', blurb: '누구든 안아 주는 기본형 곰. 배가 제일 말랑하다.',
    tip: '목 아래 겨드랑이를 감싸면 안정적이에요.',
    colors: { main: '#B9794C', belly: '#F0D3AE', accent: '#6B3F2A' },
    parts: [
      torso(0.1, [cap([0, -0.016, 0], [0, 0.016, 0], 0.046)]),
      head([0, 0.052, 0], 0.07, [cap([-0.01, 0.094, 0.004], [0.01, 0.094, 0.004], 0.047), ball([0.042, 0.134, 0], 0.019), ball([-0.042, 0.134, 0], 0.019)]),
      ...pair('arm', '팔', 'torso', [0.04, 0.03, 0.006], 0.016, 0.02, [cap([0.052, 0.024, 0.008], [0.08, -0.012, 0.018], 0.019)]),
      ...pair('leg', '다리', 'torso', [0.028, -0.044, 0.016], 0.02, 0.03, [cap([0.032, -0.05, 0.026], [0.042, -0.054, 0.066], 0.022)]),
    ],
  },
  {
    id: 'bunny', name: '늘어진 토끼', rarity: 'common', blurb: '귀가 몸보다 길다. 본인은 자랑스러워한다.',
    tip: '귀만 잡으면 대롱대롱 매달려서 잘 빠져요.',
    colors: { main: '#F3E6E4', belly: '#FFFFFF', accent: '#F2A0AE' },
    parts: [
      torso(0.085, [cap([0, -0.018, 0], [0, 0.012, 0], 0.041)]),
      head([0, 0.046, 0], 0.06, [cap([-0.009, 0.084, 0.004], [0.009, 0.084, 0.004], 0.042)]),
      ...pair('ear', '귀', 'head', [0.02, 0.121, 0], 0.012, 0.014, [cap([0.024, 0.138, 0], [0.04, 0.208, -0.004], 0.0155)]),
      ...pair('arm', '팔', 'torso', [0.036, 0.024, 0.006], 0.012, 0.016, [cap([0.046, 0.018, 0.008], [0.066, -0.016, 0.018], 0.016)]),
      ...pair('leg', '다리', 'torso', [0.024, -0.044, 0.012], 0.016, 0.025, [cap([0.028, -0.05, 0.022], [0.034, -0.054, 0.07], 0.019)]),
    ],
  },
  {
    id: 'penguin', name: '뒤뚱펭', rarity: 'common', blurb: '물고기보다 군고구마를 좋아하는 펭귄.',
    tip: '둥근 몸이라 한가운데를 잡아야 해요.',
    colors: { main: '#3B4F7A', belly: '#FBF4E6', accent: '#F6A13A' },
    parts: [
      torso(0.15, [cap([0, -0.028, 0], [0, 0.044, 0], 0.053), ball([0, -0.03, 0.004], 0.057)]),
      ...pair('wing', '날개', 'torso', [0.05, 0.03, 0], 0.012, 0.018, [cap([0.064, 0.016, 0], [0.082, -0.032, 0.004], 0.0135)]),
      ...pair('foot', '발', 'torso', [0.024, -0.084, 0.018], 0.01, 0.03, [cap([0.026, -0.089, 0.026], [0.032, -0.09, 0.048], 0.015)]),
    ],
  },
  {
    id: 'frog', name: '납작개굴', rarity: 'common', blurb: '비 오는 날에만 눈을 반쯤 뜬다.',
    tip: '납작해서 발이 밑으로 들어가기 쉬워요.',
    colors: { main: '#7DBB62', belly: '#E9F2B8', accent: '#F08A7B' },
    parts: [
      torso(0.13, [cap([-0.026, -0.006, 0], [0.026, -0.006, 0], 0.046), cap([-0.02, 0.022, 0.006], [0.02, 0.022, 0.006], 0.044), ball([0.032, 0.07, 0.01], 0.021), ball([-0.032, 0.07, 0.01], 0.021)]),
      ...pair('arm', '앞다리', 'torso', [0.054, -0.016, 0.02], 0.012, 0.016, [cap([0.066, -0.024, 0.026], [0.08, -0.046, 0.04], 0.0145)]),
      ...pair('leg', '뒷다리', 'torso', [0.05, -0.034, -0.006], 0.018, 0.02, [cap([0.07, -0.036, -0.012], [0.104, -0.046, 0.012], 0.0165)]),
    ],
  },
  {
    id: 'loafcat', name: '식빵냥', rarity: 'common', blurb: '하루 스무 시간 구워지는 중.',
    tip: '길쭉하니 허리 가운데, 무게중심을 노리세요.',
    colors: { main: '#EBA35B', belly: '#FFF1DA', accent: '#B5652B' },
    parts: [
      torso(0.11, [cap([0, 0, -0.05], [0, 0, 0.024], 0.047), cap([-0.014, -0.008, -0.04], [0.014, -0.008, -0.04], 0.044)]),
      head([0, 0.026, 0.054], 0.055, [cap([-0.011, 0.044, 0.08], [0.011, 0.044, 0.08], 0.04), ball([0.03, 0.082, 0.078], 0.013), ball([-0.03, 0.082, 0.078], 0.013)]),
      { id: 'tail', label: '꼬리', parent: 'torso', joint: [0, 0.014, -0.096], mass: 0.014, stiff: 0.016, shapes: [cap([0, 0.026, -0.112], [0.02, 0.084, -0.124], 0.0135)] },
    ],
  },
  {
    id: 'octopus', name: '말랑문어', rarity: 'rare', blurb: '다리가 여섯 개뿐이라 자기는 문어가 아니라고 한다.',
    tip: '둥근 머리는 미끄러워요. 다리 위쪽을 움켜쥐세요.',
    colors: { main: '#E8657A', belly: '#FFC9C4', accent: '#8E2F52' },
    parts: [
      torso(0.11, [cap([0, 0.012, 0], [0, 0.036, 0], 0.056)], '머리'),
      ...[0, 1, 2, 3, 4, 5].map((i): PartSpec => {
        const t = (i / 6) * Math.PI * 2 + Math.PI / 6, c = Math.cos(t), s = Math.sin(t);
        return { id: 'leg' + i, label: '다리', parent: 'torso', joint: [c * 0.034, -0.034, s * 0.034], mass: 0.012, stiff: 0.012, shapes: [cap([c * 0.046, -0.046, s * 0.046], [c * 0.09, -0.062, s * 0.09], 0.0155)] };
      }),
    ],
  },
  {
    id: 'elephant', name: '코코끼리', rarity: 'rare', blurb: '코로 하는 악수에 자신이 있다.',
    tip: '머리가 무거워요. 목덜미를 감싸면 덜 기울어요.',
    colors: { main: '#8FA6C4', belly: '#DCE6F2', accent: '#F3B6C2' },
    parts: [
      torso(0.11, [cap([0, -0.016, -0.004], [0, 0.012, -0.004], 0.048)]),
      head([0, 0.046, 0.004], 0.085, [cap([-0.008, 0.088, 0.008], [0.008, 0.088, 0.008], 0.045), cap([0.058, 0.094, -0.006], [0.07, 0.08, -0.008], 0.026), cap([-0.058, 0.094, -0.006], [-0.07, 0.08, -0.008], 0.026)]),
      { id: 'trunk', label: '코', parent: 'head', joint: [0, 0.074, 0.05], mass: 0.014, stiff: 0.016, shapes: [cap([0, 0.064, 0.064], [0, 0.022, 0.084], 0.0145)] },
      ...pair('arm', '앞발', 'torso', [0.04, 0.016, 0.008], 0.014, 0.02, [cap([0.052, 0.008, 0.012], [0.072, -0.022, 0.022], 0.018)]),
      ...pair('leg', '뒷발', 'torso', [0.028, -0.046, 0.014], 0.02, 0.03, [cap([0.034, -0.05, 0.026], [0.04, -0.052, 0.058], 0.023)]),
    ],
  },
  {
    id: 'whale', name: '둥실고래', rarity: 'rare', blurb: '바다보다 이불 속이 좋다.',
    tip: '크고 무거워요. 몸통 한가운데가 아니면 기울어 빠져요.',
    colors: { main: '#4FA3B8', belly: '#EAF7F3', accent: '#2C6C86' },
    parts: [
      torso(0.2, [cap([0, 0, -0.018], [0, 0, 0.036], 0.058), cap([0, 0.002, -0.06], [0, 0, 0], 0.044)]),
      { id: 'tail', label: '꼬리', parent: 'torso', joint: [0, 0.008, -0.1], mass: 0.028, stiff: 0.04, shapes: [cap([0, 0.016, -0.112], [0, 0.034, -0.142], 0.018), cap([-0.034, 0.042, -0.158], [0.034, 0.042, -0.158], 0.014)] },
      ...pair('fin', '지느러미', 'torso', [0.052, -0.018, 0.012], 0.012, 0.02, [cap([0.066, -0.026, 0.01], [0.094, -0.04, -0.008], 0.0125)]),
    ],
  },
  {
    id: 'dino', name: '꼬마룡', rarity: 'rare', blurb: '불 대신 따뜻한 입김을 뿜는다.',
    tip: '꼬리 쪽으로 무게가 쏠려요. 조금 뒤를 노리세요.',
    colors: { main: '#57A88B', belly: '#F6E6A8', accent: '#E9794B' },
    parts: [
      torso(0.115, [cap([0, -0.022, -0.004], [0, 0.018, 0], 0.047)]),
      head([0, 0.052, 0.002], 0.07, [cap([0, 0.092, -0.004], [0, 0.086, 0.034], 0.038)]),
      { id: 'tail', label: '꼬리', parent: 'torso', joint: [0, -0.03, -0.046], mass: 0.035, stiff: 0.04, shapes: [cap([0, -0.036, -0.064], [0, -0.046, -0.092], 0.026), cap([0, -0.046, -0.092], [0, -0.04, -0.138], 0.015)] },
      ...pair('arm', '앞발', 'torso', [0.038, 0.022, 0.014], 0.009, 0.02, [cap([0.048, 0.016, 0.022], [0.058, 0.002, 0.04], 0.0135)]),
      ...pair('leg', '뒷발', 'torso', [0.03, -0.046, 0.01], 0.022, 0.03, [cap([0.036, -0.054, 0.016], [0.042, -0.058, 0.05], 0.023)]),
    ],
  },
  {
    id: 'star', name: '꼬마 별똥이', rarity: 'legend', blurb: '소원을 빌기도 전에 들켜 버린 별.',
    tip: '작고 납작해서 발끝으로 두 팔 사이를 걸어야 해요.',
    colors: { main: '#F7C948', belly: '#FFF0B5', accent: '#EE7B5A' },
    parts: [
      torso(0.085, [cap([-0.012, 0, 0], [0.012, 0, 0], 0.036), ball([0, 0.012, 0], 0.036)]),
      { id: 'top', label: '꼭지', parent: 'torso', joint: [0, 0.036, 0], mass: 0.012, stiff: 0.04, shapes: [cap([0, 0.05, 0], [0, 0.084, 0], 0.0165)] },
      ...pair('arm', '팔', 'torso', [0.034, 0.014, 0], 0.012, 0.035, [cap([0.05, 0.019, 0], [0.08, 0.028, 0], 0.0165)]),
      ...pair('leg', '다리', 'torso', [0.022, -0.028, 0], 0.012, 0.035, [cap([0.032, -0.042, 0], [0.05, -0.068, 0], 0.0165)]),
    ],
  },
];

/** 인형을 상자에 담는다. 상자 크기는 인형 크기에서 나오므로 종류마다 잡는 느낌이 다르다 */
const BOX = { scale: 0.44, margin: 0.007, minHalf: [0.043, 0.043, 0.036], mass: 0.11, density: 60 } as const;
const BOX_TIP: Record<string, string> = {
  bear: '상자는 눌리지 않아요. 한가운데를 똑바로 감싸세요.', bunny: '길쭉한 상자예요. 누워 있으면 허리 가운데를 노리세요.',
  penguin: '작고 반듯해서 발 사이에 쏙 들어와요.', frog: '넓적한 상자예요. 발이 긴 변을 감싸게 하세요.',
  loafcat: '옆으로 넓어요. 모서리에 걸리면 기울어 빠져요.', octopus: '거의 정육면체라 어느 쪽으로 잡아도 비슷해요.',
  elephant: '반듯한 상자예요. 발 하나가 윗면에 얹히지 않게 한가운데로 내리세요.', whale: '제일 무거운 상자예요. 무게중심이 전부예요.',
  dino: '깊은 상자예요. 옆에서 앞뒤 거리를 꼭 확인하세요.', star: '가벼운 상자예요. 얇은 쪽을 발끝으로 받치세요.',
};
function boxed(d: DollSpec): DollSpec {
  // 앞뒤로 긴 인형은 비스듬히 놓아 창으로 옆모습이 보이게 한다
  const yaw = d.id === 'whale' || d.id === 'loafcat' ? 0.95 : 0, c = Math.cos(yaw), s = Math.sin(yaw), k = BOX.scale;
  const lo = [9, 9, 9], hi = [-9, -9, -9];
  for (const p of d.parts) for (const q of p.shapes) for (const [x, y, z] of [q.a, q.b]) [x * c + z * s, y, -x * s + z * c].forEach((v, i) => { lo[i] = Math.min(lo[i], v - q.r); hi[i] = Math.max(hi[i], v + q.r); });
  const half = [0, 1, 2].map((i) => Math.max(BOX.minHalf[i], ((hi[i] - lo[i]) / 2) * k + BOX.margin)) as unknown as V3;
  const offset: V3 = [-((lo[0] + hi[0]) / 2) * k, -half[1] + 0.003 - lo[1] * k, -((lo[2] + hi[2]) / 2) * k];
  const mass = BOX.mass + half[0] * half[1] * half[2] * 8 * BOX.density;
  return { ...d, tip: BOX_TIP[d.id] ?? d.tip, box: { half, scale: k, yaw, offset }, parts: [{ id: 'box', label: '상자', parent: null, joint: [0, 0, 0], mass, stiff: 0, shapes: [] }] };
}
/** 인형과 id가 같다. 상자를 뽑으면 안에 든 인형이 도감에 들어간다 */
export const BOXES: DollSpec[] = DOLLS.map(boxed);

/** 대형 인형: 길이는 k배, 무게는 솜이 성글어 k²배. 도감에는 따로 남는다 */
const BIG = 1.55;
const up = (v: V3): V3 => [v[0] * BIG, v[1] * BIG, v[2] * BIG];
export const BIG_DOLLS: DollSpec[] = DOLLS.map((d) => ({
  ...d, id: 'big_' + d.id, name: '대형 ' + d.name, big: { of: d.id, scale: BIG },
  parts: d.parts.map((p) => ({ ...p, joint: up(p.joint), mass: p.mass * BIG ** 2, stiff: p.stiff * BIG ** 3, shapes: p.shapes.map((s) => ({ a: up(s.a), b: up(s.b), r: s.r * BIG })) })),
}));
/** 도감에 남는 모든 인형 */
export const COLLECTIBLES: DollSpec[] = [...DOLLS, ...BIG_DOLLS];

export type MachineKind = 'plush' | 'box' | 'big';
export const MACHINE_KINDS: MachineKind[] = ['plush', 'box', 'big'];
export interface MachineConfig {
  name: string;
  specs: DollSpec[];
  count: number;
  friction: number;
  grip: { close: number; lift: number; carry: number; open: number };
  /** 집게 길이와 무게 배율 (인형 뽑기 기계 = 1) */
  clawScale: number; clawMass: number;
  cableMin: number; cableMax: number; wallMargin: number;
  chute: { minX: number; maxX: number; minZ: number; maxZ: number };
  chuteWallH: number;
  /** 채울 때 떨어뜨리는 자리와 높이 */
  spots: [number, number][]; dropY: number;
}
const SPOTS: [number, number][] = [[-0.33, -0.24], [-0.11, -0.24], [0.11, -0.24], [0.33, -0.24], [-0.3, -0.05], [-0.02, -0.02], [0.17, 0], [0.35, 0], [0.0, 0.24], [0.18, 0.24], [0.35, 0.24]];
const SMALL = { clawScale: 1, clawMass: 1, cableMin: CLAW.cableMin, cableMax: CLAW.cableMax, wallMargin: CLAW.wallMargin, chute: MACHINE.chute, chuteWallH: MACHINE.chuteWallH, spots: SPOTS, dropY: 0.2 };
/** 기계 세 대. 조작은 같고 안에 든 것과 집게가 다르다 */
export const MACHINES: Record<MachineKind, MachineConfig> = {
  plush: { name: '인형 뽑기', specs: DOLLS, count: DOLL_PHYSICS.count, friction: DOLL_PHYSICS.friction, grip: { ...GRIP }, ...SMALL },
  // 상자는 눌리지 않고 종이라 미끄럽다
  box: { name: '상자 뽑기', specs: BOXES, count: 26, friction: 0.6, grip: { close: 0.3, lift: 0.13, carry: 0.075, open: 0.5 }, ...SMALL },
  // 큰 인형 몇 개와 큰 집게. 배출구도 넓다
  big: {
    name: '대형 뽑기', specs: BIG_DOLLS, count: 8, friction: DOLL_PHYSICS.friction, grip: { close: 1.1, lift: 0.3, carry: 0.15, open: 1.8 },
    clawScale: 1.45, clawMass: 2.2, cableMin: 0.1, cableMax: 0.6, wallMargin: 0.14,
    chute: { minX: -0.46, maxX: -0.08, minZ: -0.03, maxZ: 0.37 }, chuteWallH: 0.15,
    spots: [[-0.26, -0.2], [0.1, -0.2], [0.28, 0.16], [0.3, -0.16], [0.1, 0.18]], dropY: 0.3,
  },
};

/** 기계에 채울 때의 비율 (희귀도별 가중치) */
export const RARITY_WEIGHT: Record<Rarity, number> = { common: 6, rare: 3, legend: 1.2 };

// ───────────────────────── 한 판 더: 솜, 금색 인형, 손님 주문, 도장 (규칙은 docs/GDD.md "한 판 더")
// 여기 있는 값은 집게 힘과 성공률을 바꾸지 않는다.

/** 판이 끝날 때 받는 솜. 멀리 갈수록 많다. 키는 core/types.ts의 MissStage와 won(성공) */
export const COTTON = {
  /** 이만큼 모이면 앞에 선 기계의 인형 하나가 금색이 된다 */
  need: 15,
  /** 처음 시작할 때와 이 기능이 없던 저장을 읽을 때의 값 */
  start: 8,
  gain: { empty: 1, touch: 1, lift: 2, top: 3, return: 4, chute: 5, won: 2 },
  /** 남은 솜이 이 값 이하면 결과 카드에 "금색 인형까지 솜 N"을 보인다 */
  nearly: 3,
} as const;

export const GOLD = {
  /** 한 기계에 동시에 있을 수 있는 금색 인형 수 */
  max: { plush: 3, box: 3, big: 1 } as Record<MachineKind, number>,
  /** 금색이 이미 최대일 때 솜이 가득 차면 대신 받는 코인 */
  overflowCoins: 2,
  /** 고르는 점수 = 몸통 높이(m) + 아직 금색으로 못 뽑은 종류면 이 값 */
  newBonus: 0.04,
  /** 몸통이 이보다 높으면 아직 떨어지는 중이라 고르지 않는다 (m) */
  maxY: 0.45,
  /** 천에 입히는 색, 스스로 내는 빛과 세기. 화면 톤매핑이 노랑을 옅게 만들어 일부러 진하게 둔다 */
  tint: '#F0A012', glow: '#E08A00', glowPower: 0.16,
  /** 금색으로 변하는 연출 길이 (초) */
  turnSeconds: 0.9,
} as const;

/** play: 판을 끝냄, lift: 들어 올림, carry: 꼭대기를 지나서도 들고 있음 (셋 다 한 판에 최대 1), win: 뽑은 개수 */
export type OrderGoal = 'play' | 'lift' | 'carry' | 'win';
export interface OrderSpec {
  id: string;
  text: string;
  goal: OrderGoal;
  count: number;
  /** 보상. 둘 중 하나만 적는다 */
  coins?: number;
  cotton?: number;
  /** 이 기계에서 한 것만 센다 */
  machine?: MachineKind;
  /** 기본 인형 id. 상자 속 인형과 대형도 같은 종류로 센다 */
  doll?: string;
  /** 들어 올린 순간 잡은 부위 이름이 이 글자로 끝나야 한다 */
  part?: string;
}
/** 동시에 받는 주문 수 */
export const ORDER_SLOTS = 3;
/** 앞에서부터 차례로 나오고 끝까지 가면 ORDER_LOOP_FROM으로 돌아간다. 기한은 없다 */
export const ORDERS: OrderSpec[] = [
  { id: 'play3', text: '3판 해 보기', goal: 'play', count: 3, cotton: 3 },
  { id: 'lift1', text: '아무 인형이나 들어 올리기', goal: 'lift', count: 1, coins: 1 },
  { id: 'carry1', text: "꼭대기 '턱'을 버티고 옮기기", goal: 'carry', count: 1, coins: 2 },
  // 여기부터 되풀이된다 (ORDER_LOOP_FROM)
  { id: 'bear', text: '몽글곰 들어 올리기', goal: 'lift', count: 2, cotton: 3, doll: 'bear' },
  { id: 'win2', text: '아무거나 뽑기', goal: 'win', count: 2, coins: 1 },
  { id: 'head3', text: '머리를 잡고 들어 올리기', goal: 'lift', count: 3, cotton: 4, part: '머리' },
  { id: 'lift8', text: '아무 인형이나 들어 올리기', goal: 'lift', count: 8, coins: 2 },
  { id: 'box3', text: '상자 뽑기에서 들어 올리기', goal: 'lift', count: 3, coins: 1, machine: 'box' },
  { id: 'penguin', text: '뒤뚱펭 들어 올리기', goal: 'lift', count: 2, cotton: 3, doll: 'penguin' },
  { id: 'carry4', text: "꼭대기 '턱'을 버티고 옮기기", goal: 'carry', count: 4, coins: 1 },
  { id: 'whale', text: '둥실고래 들어 올리기', goal: 'lift', count: 2, cotton: 3, doll: 'whale' },
  { id: 'play10', text: '10판 해 보기', goal: 'play', count: 10, coins: 2 },
  { id: 'big2', text: '대형 뽑기에서 들어 올리기', goal: 'lift', count: 2, coins: 1, machine: 'big' },
  { id: 'ear1', text: '늘어진 토끼의 귀를 잡고 들어 올리기', goal: 'lift', count: 1, cotton: 5, doll: 'bunny', part: '귀' },
  { id: 'win4', text: '아무거나 뽑기', goal: 'win', count: 4, coins: 2 },
  { id: 'elephant', text: '코코끼리 들어 올리기', goal: 'lift', count: 2, cotton: 3, doll: 'elephant' },
  { id: 'carry6', text: "꼭대기 '턱'을 버티고 옮기기", goal: 'carry', count: 6, cotton: 5 },
  { id: 'boxwin', text: '상자 뽑기에서 뽑기', goal: 'win', count: 2, cotton: 5, machine: 'box' },
  { id: 'star', text: '꼬마 별똥이 들어 올리기', goal: 'lift', count: 2, cotton: 5, doll: 'star' },
];
/** 끝까지 간 뒤 돌아가는 자리. 앞의 세 개는 처음 한 번만 나온다 */
export const ORDER_LOOP_FROM = 3;

/** 도장 = 뽑은 종류 수 + 금색으로 뽑은 종류 수 (보통 10 + 대형 10, 두 벌). 모이면 기계 조명이 열린다 */
export interface LightTheme { id: string; name: string; need: number; /** 전구에 번갈아 칠하는 색 */ bulbs: string[]; /** 조준점과 레이저 색 */ laser: string }
export const LIGHTS: LightTheme[] = [
  { id: 'base', name: '골목 노랑', need: 0, bulbs: ['#FFF4E0', '#F9C846'], laser: '#FF2F2F' },
  { id: 'mint', name: '박하사탕', need: 3, bulbs: ['#FFF4E0', '#7CC6B2'], laser: '#19E3B1' },
  { id: 'tomato', name: '떡볶이집', need: 7, bulbs: ['#FFF4E0', '#E4533D'], laser: '#FF6A3D' },
  { id: 'berry', name: '딸기우유', need: 12, bulbs: ['#FFF4E0', '#F2A0AE'], laser: '#FF5FA2' },
  { id: 'night', name: '새벽 편의점', need: 18, bulbs: ['#DCE6F2', '#4FA3B8'], laser: '#35C8FF' },
  { id: 'citrus', name: '귤 상자', need: 25, bulbs: ['#F6A13A', '#7DBB62'], laser: '#B6F03A' },
  { id: 'party', name: '생일 파티', need: 32, bulbs: ['#E4533D', '#F9C846', '#7CC6B2', '#F2A0AE'], laser: '#FFD21F' },
  { id: 'gold', name: '황금 뽑기방', need: 40, bulbs: ['#F9C846', '#FFD76A', '#FFF0B5'], laser: '#FFC400' },
];

/** 당첨 연출 세기. 1 흔함, 2 희귀 또는 처음 뽑은 인형, 3 전설·금색·한 번에 2개 이상. 해당하는 것 중 가장 높은 것 */
export const CHEER = {
  1: { seconds: 0.9, confetti: 24, shake: 0.004 },
  2: { seconds: 1.6, confetti: 60, shake: 0.008 },
  3: { seconds: 2.6, confetti: 120, shake: 0.014 },
} as const;

/** 들고 있는 동안의 두근거림. 소리 간격 (초): 올라갈 때 / 옮기기 시작할 때 → 배출구 바로 앞 */
export const TENSION = { liftBeat: 0.85, carryBeatFar: 0.62, carryBeatNear: 0.36, musicDuck: 0.4, duckSeconds: 0.25 } as const;

// ───────────────────────── 빌보드 (규칙은 docs/GDD.md "빌보드")
// "규칙" 표시가 있는 값은 firestore.rules에도 같은 숫자로 적는다. 한쪽만 바꾸면 정상 기록이 거절된다.
export const BOARD = {
  /** 구독하는 줄 수 / 넓은 화면 판에 보이는 줄 수 */
  top: 10, panelRows: 5,
  /** 내 순위를 세는 한도. 넘으면 "1000위 밖" (규칙: 목록 limit 최대) */
  rankCap: 1000,
  /** 별명 글자 수와 쓸 수 있는 글자 (규칙) */
  nameMin: 2, nameMax: 10, namePattern: '^[가-힣A-Za-z0-9]{2,10}$',
  /** 별명을 다시 바꿀 수 있을 때까지 (초, 규칙) */
  nameGap: 600,
  /** 별명에 들어 있으면 거절. 영문은 소문자로 바꿔 비교한다 (규칙) */
  nameBlock: ['씨발', '시발', '병신', '개새끼', '좆', '보지', '자지', '섹스', '창녀', '느금마', '니애미', 'fuck', 'shit', 'nigger', '운영자', '관리자', 'admin'],
  /** 미리 넣어 주는 별명 = 앞 + 뒤 + 두 자리 수 */
  nameFront: ['졸린', '말랑', '포근', '수줍은', '배고픈', '느긋한', '씩씩한', '동그란'],
  nameBack: ['곰', '토끼', '펭귄', '고래', '개구리', '코끼리', '고양이', '별똥'],
  /** 첫 문서의 개수와 한 번에 올리는 개수의 최대 (규칙) */
  stepMax: 300,
  /** 한 번에 올릴 수 있는 양 = burst + 지난 초 / secondsPerDoll (규칙) */
  burst: 10, secondsPerDoll: 10,
  /** 올리는 간격 (초): 규칙이 막는 최소 / 게임이 실제로 지키는 값 */
  ruleGap: 10, sendGap: 20,
  /** 지난 시간을 이만큼 깎아 계산한다. 기기 시계가 빠를 때를 위한 여유 (초) */
  clockSlack: 5,
  /** 총수의 최대 (규칙) */
  totalMax: 99999,
  /** 문서에 남기는 최근 묶음 이름 수, 이름 길이, 이어 붙인 길이 최대 (acksMax와 acksChars는 규칙) */
  acksMax: 5, ackLength: 12, acksChars: 80,
  /** 실패 뒤 다시 보내기 (초): 처음 → 두 배씩 → 최대, 무료 한도를 넘었을 때 */
  retryFirst: 30, retryMax: 600, retryQuota: 1800,
  /** 10위 밖일 때 내 순위를 다시 묻는 최소 간격 (초) */
  rankGap: 60,
  /** 구독 끊기 (초): 탭이 가려진 뒤 / 입력이 없을 때 */
  hiddenStop: 30, idleStop: 180,
  /** 목록을 이만큼 기다려도 안 오면 끊김으로 보인다 (초) */
  loadTimeout: 8,
  /** 연출 (초): 줄이 미끄러짐 / 내 순위가 올랐을 때 색 / "▲2" 표시 */
  slide: 0.3, flash: 0.6, riseShown: 4,
} as const;
