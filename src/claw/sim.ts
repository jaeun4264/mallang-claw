// 집게와 인형 더미의 물리. 화면과 무관해서 node에서도 그대로 돈다.
//  - 집게 머리는 줄(장력만 있는 스프링)에 실제로 매달린 동적 물체다. 레일이 움직이면 관성으로 흔들리고, 인형에 닿으면 줄이 느슨해지며 기운다.
//  - 발 3개는 토크 한도가 있는 모터 관절이다. 인형이 사이에 있으면 거기서 멈추고 마찰과 모양으로만 붙든다.
//  - 인형은 부위마다 따로 움직이는 래그돌이다. 잡힌 부위를 축으로 나머지가 매달린다.
// 성공 확률을 미리 뽑거나 인형을 집게에 붙이는 코드는 없다.
import RAPIER from '@dimforge/rapier3d-compat';
import { CLAW, DOLL_PHYSICS, GOLD, MACHINE, MACHINES, RARITY_WEIGHT, TIMING } from '../config/balance.ts';
import type { DollSpec, MachineConfig, MachineKind } from '../config/balance.ts';
import { makeRng } from '../core/rng.ts';
import type { Rng } from '../core/rng.ts';
import type { GameEvent, MissStage, Phase } from '../core/types.ts';

export const TICK = 1 / 60;
const SUB = 2;
const DT = TICK / SUB;
const G_STATIC = 0x0001, G_DOLL = 0x0002, G_CLAW = 0x0004;
const groups = (member: number, filter: number) => ((member << 16) | filter) >>> 0;

let ready: Promise<void> | null = null;
export const initPhysics = () => (ready ??= RAPIER.init());

type Body = RAPIER.RigidBody;
export interface Pose { p: [number, number, number]; q: [number, number, number, number] }
export interface Doll { uid: number; spec: DollSpec; bodies: Body[]; state: 'in' | 'won' | 'gone'; wonAt: number; rest: boolean; /** 금색. 물리는 똑같고 보이는 것과 기록만 다르다 */ gold: boolean }
interface RawMotors { jointConfigureMotorModel(h: number, axis: number, model: number): void; jointConfigureMotorPosition(h: number, axis: number, pos: number, k: number, c: number): void }
interface Vec { x: number; y: number; z: number }

/** 발의 모양 (관절 기준, x = 바깥쪽, y = 위). 화면 모델도 이 점들을 따라 만든다. 끝이 안으로 굽어 인형 밑을 받친다. */
export const FINGER_PATH: [number, number][] = [[0, 0], [0.05, -0.045], [0.06, -0.095], [0.036, -0.145], [-0.008, -0.168]];
export const FINGER_R = 0.0075;
export const HINGE_R = 0.034;
export const HINGE_Y = -0.036;
/** 집게 머리에서 줄이 묶인 높이 */
export const CABLE_Y = 0.05;
/** 발끝 안쪽 판: 인형을 받치는 넓은 면 */
export const FINGER_PAD = { halfW: 0.016, halfT: 0.004 } as const;

const rotate = (q: RAPIER.Rotation, v: Vec): Vec => {
  const { x, y, z, w } = q;
  const tx = 2 * (y * v.z - z * v.y), ty = 2 * (z * v.x - x * v.z), tz = 2 * (x * v.y - y * v.x);
  return { x: v.x + w * tx + y * tz - z * ty, y: v.y + w * ty + z * tx - x * tz, z: v.z + w * tz + x * ty - y * tx };
};
const qAxisY = (a: number) => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });

export class ClawSim {
  world!: RAPIER.World;
  rng: Rng;
  time = 0;
  phase: Phase = 'idle';
  phaseTime = 0;
  timeLeft = 0;
  carriage = { x: 0, z: 0, vx: 0, vz: 0 };
  cable: number = CLAW.cableMin;
  input = { x: 0, z: 0 };
  dolls: Doll[] = [];
  head!: Body;
  fingers: Body[] = [];
  private hinges: RAPIER.RevoluteImpulseJoint[] = [];
  private fingerCols: RAPIER.Collider[] = [];
  /** 콜라이더 핸들 → 인형과 부위 */
  private owner = new Map<number, { doll: Doll; part: number }>();
  private events: GameEvent[] = [];
  private fingerTarget: number = CLAW.openAngle;
  private torque = 0;
  private nextUid = 1;
  private moving = false;
  private liftV = 0;
  private slack = 0;
  private slackFor = 0;
  private early = false;
  private touched = false;
  /** 현재 들고 있는 인형 */
  held: Doll | null = null;
  heldPart = -1;
  private heldY0 = 0;
  private lifted = false;
  private lostFor = 0;
  private missStage: MissStage = 'empty';
  private lastHeldPart: string | null = null;
  private roundWon: string[] = [];
  private lastSlip = 0;
  private gripRel: Vec | null = null;
  private falling: { doll: Doll; vy: number } | null = null;

  /** 어느 기계인가: 인형 또는 인형 상자 */
  readonly kind: MachineKind;
  readonly cfg: MachineConfig;
  /** 집게 길이 배율과, 거기서 나오는 무게·관성 배율 */
  private readonly S: number; private readonly M: number;
  private readonly cableY: number;
  private get grip() { return this.cfg.grip; }

  constructor(seed: number, kind: MachineKind = 'plush') {
    this.kind = kind;
    this.cfg = MACHINES[kind];
    this.S = this.cfg.clawScale; this.M = this.cfg.clawMass;
    this.cableY = CABLE_Y * this.S;
    this.cable = this.cfg.cableMin;
    this.rng = makeRng(seed);
    this.build();
  }

  // ───────────────────────── 만들기
  private build() {
    const w = (this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }));
    w.timestep = DT;
    w.lengthUnit = 0.1;
    w.integrationParameters.numSolverIterations = 5;
    w.integrationParameters.numInternalPgsIterations = 2;
    this.buildMachine();
    this.buildClaw();
  }

  private buildMachine() {
    const { halfW: W, halfD: D, ceilingY: H, chuteWallT: wt, binY } = MACHINE, { chute: c, chuteWallH: wh } = this.cfg;
    const T = 0.3; // 두꺼운 벽: 빠르게 부딪혀도 뚫지 못한다
    const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, friction = 0.7) =>
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2)
          .setTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
          .setFriction(friction).setCollisionGroups(groups(G_STATIC, G_DOLL | G_CLAW)));
    // 바닥 (배출구만 뚫림)
    box(c.maxX, W + T, -T, 0, -D - T, D + T);
    box(-W - T, c.maxX, -T, 0, -D - T, c.minZ);
    // 유리와 뒷벽. 배출구 쪽은 받침까지 내려간다
    box(-W - T, -W, binY, H, -D - T, D + T, 0.25);
    box(W, W + T, -T, H, -D - T, D + T, 0.25);
    box(-W - T, W + T, -T, H, -D - T, -D, 0.25);
    box(-W - T, W + T, binY, H, D, D + T, 0.25);
    box(-W - T, W + T, H, H + T, -D - T, D + T, 0.25);
    // 배출구 칸막이와 통로
    box(c.maxX, c.maxX + wt, 0, wh, c.minZ, D, 0.2);
    box(-W, c.maxX + wt, 0, wh, c.minZ - wt, c.minZ, 0.2);
    box(c.maxX, c.maxX + T, binY, -T, c.minZ - T, D, 0.25);
    box(-W, c.maxX, binY, -T, c.minZ - T, c.minZ, 0.25);
    box(-W - T, c.maxX + T, binY - T, binY, c.minZ - T, D + T);
  }

  private buildClaw() {
    const w = this.world, S = this.S, M = this.M;
    const home = this.home();
    this.carriage = { x: home.x, z: home.z, vx: 0, vz: 0 };
    const y = MACHINE.railY - this.cable - this.cableY;
    const g = groups(G_CLAW, G_STATIC | G_DOLL);
    this.head = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(home.x, y, home.z).setCanSleep(false).setCcdEnabled(true).setAngularDamping(0.6));
    w.createCollider(RAPIER.ColliderDesc.cylinder(0.034 * S, 0.036 * S).setMass(CLAW.headMass * M).setFriction(0.3).setCollisionGroups(g), this.head);
    for (let i = 0; i < CLAW.fingerCount; i++) {
      const a = this.fingerYaw(i), q = qAxisY(a);
      const h = rotate(q, { x: HINGE_R * S, y: HINGE_Y * S, z: 0 });
      const f = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(home.x + h.x, y + h.y, home.z + h.z).setRotation(q).setCanSleep(false).setCcdEnabled(true));
      const n = FINGER_PATH.length - 1;
      for (let k = 0; k < n; k++) {
        const [x0, y0, x1, y1] = [...FINGER_PATH[k], ...FINGER_PATH[k + 1]].map((v) => v * S);
        const len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0);
        // 아래 두 마디는 넓적한 판, 위는 얇은 팔
        const wide = (k >= n - 2 ? FINGER_PAD.halfW : 0.007) * S;
        const col = w.createCollider(
          RAPIER.ColliderDesc.roundCuboid(len / 2, 0.002 * S, wide - 0.004 * S, 0.004 * S)
            .setTranslation((x0 + x1) / 2, (y0 + y1) / 2, 0)
            .setRotation({ x: 0, y: 0, z: Math.sin(ang / 2), w: Math.cos(ang / 2) })
            .setMass(CLAW.fingerMass * M / n).setFriction(CLAW.fingerFriction).setCollisionGroups(g), f);
        this.fingerCols.push(col);
      }
      const jd = RAPIER.JointData.revoluteWithAxes(h, { x: 0, y: 0, z: 0 }, rotate(q, { x: 0, y: 0, z: 1 }), { x: 0, y: 0, z: 1 });
      const j = w.createImpulseJoint(jd, this.head, f, true) as RAPIER.RevoluteImpulseJoint;
      j.setContactsEnabled(false);
      j.setLimits(CLAW.closedAngle - 0.04, CLAW.openAngle + 0.1);
      j.configureMotorModel(RAPIER.MotorModel.ForceBased);
      this.fingers.push(f);
      this.hinges.push(j);
    }
    this.setGrip(CLAW.openAngle, this.grip.open);
  }

  fingerYaw(i: number) { return (i / CLAW.fingerCount) * Math.PI * 2 + Math.PI / 2; }
  home() { const c = this.cfg.chute; return { x: (c.minX + c.maxX) / 2, z: (c.minZ + c.maxZ) / 2 }; }

  private setGrip(target: number, torque: number) {
    this.fingerTarget = target;
    this.torque = torque;
    const K = this.M * this.S ** 2;
    for (const j of this.hinges) {
      j.configureMotorPosition(target, 6 * K, 0.12 * K);
      j.setMotorMaxForce(torque);
    }
  }

  /** 더미를 새로 쌓고 가라앉힌다 */
  fill(count: number = this.cfg.count) {
    for (const d of [...this.dolls]) this.removeDoll(d);
    const bag = this.makeBag(count);
    let i = 0;
    // 층층이 떨어뜨린다: 배출구를 피해 격자에 조금씩 어긋나게
    const spots = [...this.cfg.spots];
    while (i < count) {
      for (let k = spots.length - 1; k > 0; k--) { const j = Math.floor(this.rng() * (k + 1)); [spots[k], spots[j]] = [spots[j], spots[k]]; }
      for (const [x, z] of spots) {
        if (i >= count) break;
        this.addDoll(bag[i++], x + (this.rng() - 0.5) * 0.04, this.cfg.dropY + this.rng() * 0.05, z + (this.rng() - 0.5) * 0.04);
      }
      for (let t = 0; t < 70; t++) this.physicsTick();
    }
    for (let t = 0; t < 150; t++) this.physicsTick();
    this.rescue();
    for (let t = 0; t < 60; t++) this.physicsTick();
    this.events.length = 0;
  }

  private makeBag(n: number): DollSpec[] {
    const bag: DollSpec[] = [];
    // 종류마다 하나씩은 꼭 넣고 나머지는 가중치로
    for (const d of this.cfg.specs) if (bag.length < n) bag.push(d);
    while (bag.length < n) bag.push(this.pickSpec());
    for (let k = bag.length - 1; k > 0; k--) { const j = Math.floor(this.rng() * (k + 1)); [bag[k], bag[j]] = [bag[j], bag[k]]; }
    return bag;
  }
  private pickSpec(): DollSpec {
    const all = this.cfg.specs;
    let r = this.rng() * all.reduce((s, d) => s + RARITY_WEIGHT[d.rarity], 0);
    for (const d of all) if ((r -= RARITY_WEIGHT[d.rarity]) <= 0) return d;
    return all[0];
  }

  addDoll(spec: DollSpec, x: number, y: number, z: number, rot?: RAPIER.Rotation): Doll {
    const w = this.world;
    // 앞을 조금 더 많이 보게, 살짝 눕힌 자세로
    const yaw = (this.rng() - 0.5) * Math.PI * (spec.box ? 0.8 : 1.7), tilt = -0.2 - this.rng() * 1.1;
    const qy = qAxisY(yaw), qx = { x: Math.sin(tilt / 2), y: 0, z: 0, w: Math.cos(tilt / 2) };
    const q = rot ?? { x: qy.w * qx.x, y: qy.y * qx.w, z: -qy.y * qx.x, w: qy.w * qx.w };
    const doll: Doll = { uid: this.nextUid++, spec, bodies: [], state: 'in', wonAt: 0, rest: false, gold: false };
    const index = new Map<string, number>();
    spec.parts.forEach((p, pi) => {
      index.set(p.id, pi);
      const o = rotate(q, { x: p.joint[0], y: p.joint[1], z: p.joint[2] });
      const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x + o.x, y + o.y, z + o.z).setRotation(q)
        .setLinearDamping(DOLL_PHYSICS.linearDamping).setAngularDamping(DOLL_PHYSICS.angularDamping).setCcdEnabled(true));
      if (spec.box) {
        // 상자: 모서리를 살짝 둥글린 단단한 육면체 하나
        const [hx, hy, hz] = spec.box.half, e = 0.003;
        const c = w.createCollider(RAPIER.ColliderDesc.roundCuboid(hx - e, hy - e, hz - e, e)
          .setMass(p.mass).setFriction(this.cfg.friction).setRestitution(0.05)
          .setCollisionGroups(groups(G_DOLL, G_STATIC | G_DOLL | G_CLAW)), b);
        this.owner.set(c.handle, { doll, part: pi });
      }
      for (const s of p.shapes) {
        const a = { x: s.a[0] - p.joint[0], y: s.a[1] - p.joint[1], z: s.a[2] - p.joint[2] };
        const e = { x: s.b[0] - s.a[0], y: s.b[1] - s.a[1], z: s.b[2] - s.a[2] };
        const len = Math.hypot(e.x, e.y, e.z);
        let cd: RAPIER.ColliderDesc;
        if (len < 1e-5) cd = RAPIER.ColliderDesc.ball(s.r);
        else {
          // Y축을 캡슐 방향으로 돌리는 회전
          const ux = e.x / len, uy = e.y / len, uz = e.z / len;
          const r = uy < -0.9999 ? { x: 1, y: 0, z: 0, w: 0 } : (() => { const n = Math.hypot(uz, -ux, 1 + uy); return { x: uz / n, y: 0, z: -ux / n, w: (1 + uy) / n }; })();
          cd = RAPIER.ColliderDesc.capsule(len / 2, s.r).setRotation(r);
        }
        const c = w.createCollider(cd.setTranslation(a.x + e.x / 2, a.y + e.y / 2, a.z + e.z / 2)
          .setMass(p.mass / p.shapes.length).setFriction(this.cfg.friction).setRestitution(0.02)
          .setCollisionGroups(groups(G_DOLL, G_STATIC | G_DOLL | G_CLAW)), b);
        this.owner.set(c.handle, { doll, part: pi });
      }
      // 가벼운 팔다리는 관성이 너무 작으면 접촉마다 떨린다. 회전 관성만 조금 보탠다
      const inertia = DOLL_PHYSICS.extraInertia * (spec.big?.scale ?? 1) ** 4;
      b.setAdditionalMassProperties(1e-4, { x: 0, y: 0, z: 0 }, { x: inertia, y: inertia, z: inertia }, { x: 0, y: 0, z: 0, w: 1 }, false);
      doll.bodies.push(b);
      if (p.parent !== null) {
        const ppi = index.get(p.parent)!, pp = spec.parts[ppi];
        const jd = RAPIER.JointData.spherical(
          { x: p.joint[0] - pp.joint[0], y: p.joint[1] - pp.joint[1], z: p.joint[2] - pp.joint[2] }, { x: 0, y: 0, z: 0 });
        const j = w.createImpulseJoint(jd, doll.bodies[ppi], b, true);
        j.setContactsEnabled(false);
        // 0.21은 구형 관절을 Generic 클래스로 돌려줘 모터 메서드가 없다. 같은 일을 하는 raw 함수를 부른다.
        const raw = (j as unknown as { rawSet: RawMotors }).rawSet;
        for (const ax of [RAPIER.JointAxis.AngX, RAPIER.JointAxis.AngY, RAPIER.JointAxis.AngZ]) {
          raw.jointConfigureMotorModel(j.handle, ax, RAPIER.MotorModel.ForceBased);
          raw.jointConfigureMotorPosition(j.handle, ax, 0, p.stiff, p.stiff * 0.06);
        }
      }
    });
    this.dolls.push(doll);
    return doll;
  }

  removeDoll(d: Doll) {
    for (const b of d.bodies) {
      for (let i = 0; i < b.numColliders(); i++) this.owner.delete(b.collider(i).handle);
    }
    for (const b of d.bodies) this.world.removeRigidBody(b);
    d.bodies = [];
    d.state = 'gone';
    this.dolls = this.dolls.filter((x) => x !== d);
    if (this.held === d) this.held = null;
    if (this.falling?.doll === d) this.falling = null;
  }

  dispose() { this.world.free(); this.dolls = []; this.owner.clear(); }

  // ───────────────────────── 조작
  start(): boolean {
    if (this.phase !== 'idle') return false;
    this.roundWon = [];
    this.missStage = 'empty';
    this.lastHeldPart = null;
    this.early = false;
    this.touched = false;
    this.lifted = false;
    this.held = null;
    this.heldPart = -1;
    this.falling = null;
    this.timeLeft = TIMING.aim;
    this.setPhase('aim');
    return true;
  }
  drop() {
    if (this.phase === 'aim') this.setPhase('lower');
    else if (this.phase === 'lower' && this.phaseTime > 0.15) this.early = true;
  }
  /** 실제로 들고 있는 인형. 닿기만 했으면 null */
  carrying() { return this.lifted ? this.held : null; }
  /** 집게 힘 0~1 (화면 게이지) */
  gripLevel() { return this.fingerTarget === CLAW.openAngle ? 0 : this.torque / this.grip.close; }
  private returnDist = 0;
  /** 배출구까지 옮긴 비율 0~1. 아직 올라가는 중이면 0 */
  carriedRatio() {
    if (this.phase === 'settle') return 1;
    if (this.phase !== 'return') return 0;
    const h = this.home();
    return this.returnDist < 0.03 ? 1 : Math.max(0, Math.min(1, 1 - Math.hypot(this.carriage.x - h.x, this.carriage.z - h.z) / this.returnDist));
  }
  /** 더미 위쪽 인형 하나를 금색으로 바꾼다. 난수를 쓰지 않아 다음 판의 물리가 달라지지 않는다 */
  gild(have: Record<string, number>): Doll | null {
    const c = this.cfg.chute, mx = MACHINE.halfW - this.cfg.wallMargin, mz = MACHINE.halfD - this.cfg.wallMargin;
    const all = this.dolls.filter((d) => d.state === 'in' && !d.gold).map((d) => ({ d, t: d.bodies[0].translation() }));
    const out = all.filter(({ t }) => !(t.x < c.maxX && t.z > c.minZ)), low = out.filter(({ t }) => t.y < GOLD.maxY), near = low.filter(({ t }) => Math.abs(t.x) <= mx && Math.abs(t.z) <= mz);
    const pool = [near, low, out, all].find((l) => l.length);
    if (!pool) return null;
    const score = ({ d, t }: (typeof all)[number]) => t.y + (have[d.spec.id] ? 0 : GOLD.newBonus);
    const best = pool.reduce((a, b) => (score(b) > score(a) ? b : a)).d;
    best.gold = true;
    return best;
  }
  drain(): GameEvent[] { const e = this.events; this.events = []; return e; }

  private emit(e: GameEvent) { this.events.push(e); }
  private setPhase(p: Phase) {
    const prev = this.phase;
    this.phase = p;
    this.phaseTime = 0;
    this.emit({ type: 'phase', phase: p, prev });
  }

  /** 검사용: 흔들림 없이 이 위치로 옮긴다 */
  teleport(x: number, z: number) {
    const c = this.carriage, dx = x - c.x, dz = z - c.z;
    c.x = x; c.z = z; c.vx = c.vz = 0;
    for (const b of [this.head, ...this.fingers]) { const t = b.translation(); b.setTranslation({ x: t.x + dx, y: t.y, z: t.z + dz }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true); }
  }

  /** 이 지점 바로 아래의 인형이나 바닥 (조준점용) */
  castDown(x: number, y: number, z: number) {
    const h = this.world.castRayAndGetNormal(new RAPIER.Ray({ x, y, z }, { x: 0, y: -1, z: 0 }), 2, true, undefined, groups(G_CLAW, G_STATIC | G_DOLL));
    return h ? { y: y - h.timeOfImpact, nx: h.normal.x, ny: h.normal.y, nz: h.normal.z } : { y: 0, nx: 0, ny: 1, nz: 0 };
  }

  // ───────────────────────── 한 틱 (1/60초)
  step() {
    this.phaseTime += TICK;
    this.control();
    this.physicsTick();
    this.observe();
  }

  private physicsTick() {
    for (let i = 0; i < SUB; i++) {
      // 레일 이동
      const c = this.carriage;
      c.x += c.vx * DT;
      c.z += c.vz * DT;
      this.applyCable();
      this.world.step();
    }
    this.time += TICK;
    for (const d of this.dolls) {
      // 놓여 있을 때는 천끼리 비비는 저항으로 빨리 멎고, 들리거나 떨어질 때는 자유롭게 흔들린다
      const t = d.bodies[0];
      if (t.isSleeping()) continue;
      const tv = t.linvel(), rest = d !== this.held && Math.hypot(tv.x, tv.y, tv.z) < 0.12;
      if (rest !== d.rest) { d.rest = rest; for (const b of d.bodies) b.setAngularDamping(rest ? DOLL_PHYSICS.restDamping : DOLL_PHYSICS.angularDamping); }
    }
    for (const d of this.dolls) for (const b of d.bodies) {
      if (b.isSleeping()) continue;
      const v = b.linvel(), s = Math.hypot(v.x, v.y, v.z);
      if (s > DOLL_PHYSICS.maxSpeed) { const k = DOLL_PHYSICS.maxSpeed / s; b.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, false); }
    }
  }

  private applyCable() {
    const h = this.head, t = h.translation(), q = h.rotation(), v = h.linvel(), w = h.angvel(), c = this.carriage;
    const r = rotate(q, { x: 0, y: this.cableY, z: 0 });
    const P = { x: t.x + r.x, y: t.y + r.y, z: t.z + r.z };
    const dx = c.x - P.x, dy = MACHINE.railY - P.y, dz = c.z - P.z;
    const d = Math.hypot(dx, dy, dz) || 1e-6, n = { x: dx / d, y: dy / d, z: dz / d };
    const ext = d - this.cable;
    this.slack = -ext;
    if (ext > 0) {
      const pv = { x: v.x + w.y * r.z - w.z * r.y, y: v.y + w.z * r.x - w.x * r.z, z: v.z + w.x * r.y - w.y * r.x };
      // 줄이 짧아지는 속도까지 포함한 감쇠
      const rate = (c.vx - pv.x) * n.x - pv.y * n.y + (c.vz - pv.z) * n.z - this.payout;
      const f = Math.max(0, Math.min(90 * this.M, (CLAW.cableK * ext + CLAW.cableC * rate) * this.M)) * DT;
      h.applyImpulseAtPoint({ x: n.x * f, y: n.y * f, z: n.z * f }, P, true);
    }
    // 흔들림 감쇠, 줄 꼬임이 되돌리는 힘
    const sd = CLAW.swingDamp * this.M * DT, I = this.M * this.S ** 2 * DT;
    h.applyImpulse({ x: (c.vx - v.x) * sd, y: 0, z: (c.vz - v.z) * sd }, true);
    const f = rotate(q, { x: 1, y: 0, z: 0 }), yaw = Math.atan2(-f.z, f.x);
    h.applyTorqueImpulse({ x: -w.x * CLAW.tiltDamp * I, y: (-yaw * CLAW.yawK - w.y * CLAW.yawC) * I, z: -w.z * CLAW.tiltDamp * I }, true);
  }
  /** 줄 길이 변화 속도 (풀면 +) */
  private payout = 0;

  private moveToward(tx: number, tz: number, speed: number): boolean {
    const c = this.carriage, dx = tx - c.x, dz = tz - c.z, d = Math.hypot(dx, dz);
    // 남은 거리에서 멈출 수 있는 속도
    const want = Math.min(speed, Math.sqrt(2 * CLAW.moveAccel * 0.35 * d));
    this.accelTo(d > 1e-4 ? (dx / d) * want : 0, d > 1e-4 ? (dz / d) * want : 0, CLAW.moveAccel * 0.6);
    if (d < 0.003) { c.x = tx; c.z = tz; c.vx = c.vz = 0; return true; }
    return false;
  }
  private accelTo(vx: number, vz: number, a: number) {
    const c = this.carriage, dx = vx - c.vx, dz = vz - c.vz, d = Math.hypot(dx, dz), m = a * TICK;
    if (d <= m) { c.vx = vx; c.vz = vz; } else { c.vx += (dx / d) * m; c.vz += (dz / d) * m; }
  }
  private winch(v: number) {
    this.payout = v;
    const n = this.cable + v * TICK;
    this.cable = Math.max(this.cfg.cableMin, Math.min(this.cfg.cableMax, n));
    if (n !== this.cable) this.payout = 0;
  }

  private control() {
    const c = this.carriage;
    this.payout = 0;
    const mx = MACHINE.halfW - this.cfg.wallMargin, mz = MACHINE.halfD - this.cfg.wallMargin;
    switch (this.phase) {
      case 'idle': this.accelTo(0, 0, CLAW.moveAccel); break;
      case 'aim': {
        this.timeLeft = Math.max(0, this.timeLeft - TICK);
        let { x, z } = this.input;
        const l = Math.hypot(x, z);
        if (l > 1) { x /= l; z /= l; }
        if ((c.x >= mx && x > 0) || (c.x <= -mx && x < 0)) { x = 0; c.vx = 0; c.x = Math.max(-mx, Math.min(mx, c.x)); }
        if ((c.z >= mz && z > 0) || (c.z <= -mz && z < 0)) { z = 0; c.vz = 0; c.z = Math.max(-mz, Math.min(mz, c.z)); }
        this.accelTo(x * CLAW.moveSpeed, z * CLAW.moveSpeed, CLAW.moveAccel);
        const now = l > 0.05;
        if (now !== this.moving) { this.moving = now; this.emit({ type: now ? 'moveStart' : 'moveStop' }); }
        if (this.timeLeft <= 0) this.setPhase('lower');
        break;
      }
      case 'lower': {
        if (this.moving) { this.moving = false; this.emit({ type: 'moveStop' }); }
        this.accelTo(0, 0, CLAW.moveAccel);
        this.winch(CLAW.lowerSpeed);
        if (!this.touched && this.phaseTime > 0.25 && this.slack > 0.004) { this.touched = true; this.emit({ type: 'touch', strength: Math.min(1, Math.abs(this.head.linvel().y) / CLAW.lowerSpeed) }); }
        // 줄이 느슨해지면(무언가에 얹혔으면) 멈춘다. 실제 기계의 줄 감지 스위치와 같다
        this.slackFor = this.phaseTime > 0.25 && this.slack > 0.003 ? this.slackFor + TICK : 0;
        if (this.slack > 0.014 || this.slackFor > 0.07 || this.cable >= this.cfg.cableMax || this.early || this.phaseTime > TIMING.maxLower) {
          this.setPhase('close');
          this.setGrip(CLAW.closedAngle, this.grip.close);
        }
        break;
      }
      case 'close':
        if (this.phaseTime >= TIMING.close + TIMING.holdBeforeLift) { this.judgeGrab(); this.setPhase('lift'); this.liftV = 0; }
        break;
      case 'lift': {
        this.liftV = Math.min(CLAW.liftSpeed, this.liftV + CLAW.liftAccel * TICK);
        this.winch(-this.liftV);
        if (this.phaseTime > 0.35 && this.torque !== this.grip.lift) this.setGrip(CLAW.closedAngle, this.grip.lift);
        if (this.cable <= this.cfg.cableMin) {
          this.emit({ type: 'topBump' });
          // 멈춤쇠에 부딪히는 충격: 실제로 머리가 튄다
          this.head.applyImpulse({ x: (this.rng() - 0.5) * 0.08 * this.M, y: -0.18 * this.M, z: (this.rng() - 0.5) * 0.08 * this.M }, true);
          this.setPhase('top');
        }
        break;
      }
      case 'top': {
        const t = Math.min(1, this.phaseTime / TIMING.topPause);
        this.setGrip(CLAW.closedAngle, this.grip.lift + (this.grip.carry - this.grip.lift) * t);
        if (t >= 1) { const h = this.home(); this.returnDist = Math.hypot(c.x - h.x, c.z - h.z); this.setPhase('return'); }
        break;
      }
      case 'return': { const h = this.home(); if (this.moveToward(h.x, h.z, CLAW.returnSpeed)) this.setPhase('settle'); break; }
      case 'settle':
        this.accelTo(0, 0, CLAW.moveAccel);
        if (this.phaseTime >= TIMING.settleOverChute) { this.setGrip(CLAW.openAngle, this.grip.open); this.setPhase('release'); }
        break;
      case 'release': if (this.phaseTime >= TIMING.release) this.setPhase('judge'); break;
      case 'judge': {
        const busy = this.dolls.some((d) => d.state === 'won');
        if ((this.phaseTime >= 0.7 && !busy && !this.overChute()) || this.phaseTime >= TIMING.judge) this.endRound();
        break;
      }
    }
  }

  /** 배출구 위 공중에 아직 떨어지는 인형이 있나 */
  private overChute() {
    const c = this.cfg.chute;
    return this.dolls.some((d) => { const t = d.bodies[0].translation(); return d.state === 'in' && t.x < c.maxX && t.z > c.minZ && Math.abs(d.bodies[0].linvel().y) > 0.1; });
  }

  private endRound() {
    for (const d of [...this.dolls]) if (d.state === 'won') this.removeDoll(d);
    this.rescue();
    // 뽑힌 만큼 채운다: 뒤쪽 위에서 떨어진다
    for (let k = 0; this.dolls.length < this.cfg.count; k++) this.addDoll(this.pickSpec(), ((k % 3) - 0.5) * (this.kind === 'big' ? 0.16 : 0.28) + (this.rng() - 0.5) * 0.06, 0.55 + 0.2 * Math.min(1, Math.floor(k / 3)), -0.1 - this.rng() * 0.12);
    this.emit({ type: 'roundEnd', won: this.roundWon, miss: this.roundWon.length ? null : this.missStage, part: this.lastHeldPart });
    this.setPhase('idle');
  }

  // ───────────────────────── 관찰: 물리 결과를 읽어 이벤트로 바꾼다
  /** 발이 닿은 인형 부위별 힘 */
  contacts(): Map<Doll, Map<number, number>> {
    const out = new Map<Doll, Map<number, number>>();
    for (const fc of this.fingerCols) {
      this.world.contactPairsWith(fc, (other) => {
        const o = this.owner.get(other.handle);
        if (!o) return;
        let f = 0, n = 0;
        this.world.contactPair(fc, other, (m) => { for (let i = 0; i < m.numContacts(); i++) if (m.contactDist(i) < 0.002) { n++; f += m.contactImpulse(i); } });
        if (!n) return;
        let parts = out.get(o.doll);
        if (!parts) out.set(o.doll, (parts = new Map()));
        parts.set(o.part, (parts.get(o.part) ?? 0) + f / DT + 1e-3);
      });
    }
    return out;
  }
  private strongest(c: Map<Doll, Map<number, number>>): { doll: Doll; part: number; parts: number[] } | null {
    let best: { doll: Doll; part: number; parts: number[] } | null = null, bf = 0;
    for (const [doll, parts] of c) {
      let sum = 0, p = 0, pf = -1;
      for (const [k, f] of parts) { sum += f; if (f > pf) { pf = f; p = k; } }
      if (sum > bf) { bf = sum; best = { doll, part: p, parts: [...parts.keys()] }; }
    }
    return best;
  }
  private judgeGrab() {
    const b = this.strongest(this.contacts());
    this.emit({ type: 'grab', doll: b ? b.doll.spec.id : null, parts: b ? b.parts.map((i) => b.doll.spec.parts[i].label) : [] });
    if (b) { this.missStage = 'touch'; this.lastHeldPart = b.doll.spec.parts[b.part].label; this.held = b.doll; this.heldPart = b.part; this.heldY0 = b.doll.bodies[0].translation().y; }
    this.lostFor = 0;
    this.gripRel = null;
  }

  private observe() {
    const carrying = this.phase === 'lift' || this.phase === 'top' || this.phase === 'return' || this.phase === 'settle';
    if (carrying) {
      const c = this.contacts();
      if (!this.lifted) {
        // 처음 조준한 것과 다른 인형이 딸려 올라올 수도 있다
        const b = this.strongest(c);
        if (b && b.doll !== this.held) { this.held = b.doll; this.heldY0 = b.doll.bodies[0].translation().y; }
        if (b) this.heldPart = b.part;
        if (this.held && b && b.doll === this.held && this.held.bodies[0].translation().y - this.heldY0 > 0.05) {
          this.lifted = true;
          this.missStage = 'lift';
          this.lastHeldPart = this.held.spec.parts[this.heldPart].label;
          this.emit({ type: 'lifted', doll: this.held.spec.id, part: this.lastHeldPart, gold: this.held.gold });
        }
      } else if (this.held) {
        const parts = c.get(this.held);
        if (parts) {
          this.lostFor = 0;
          this.detectSlip();
        } else if ((this.lostFor += TICK) > 0.12) {
          const stage: MissStage = this.phase === 'lift' ? 'lift' : this.phase === 'top' ? 'top' : 'return';
          this.missStage = stage;
          const p = this.held.bodies[0].translation(), c = this.cfg.chute;
          this.emit({ type: 'dropped', doll: this.held.spec.id, stage, gold: this.held.gold, gap: Math.hypot(Math.max(0, p.x - c.maxX), Math.max(0, c.minZ - p.z)) });
          this.falling = { doll: this.held, vy: 0 };
          this.held = null;
          this.lifted = false;
        }
      }
    }
    if (this.phase === 'release' && this.phaseTime < TICK * 1.5 && this.held && this.lifted) {
      this.missStage = 'chute';
      this.falling = { doll: this.held, vy: 0 };
      this.held = null;
    }
    if (this.falling) {
      const vy = this.falling.doll.bodies[0].linvel().y;
      if (this.falling.vy < -0.5 && vy > this.falling.vy * 0.5) { this.emit({ type: 'thud', strength: Math.min(1, -this.falling.vy / 3) }); this.falling = null; }
      else this.falling.vy = Math.min(this.falling.vy, vy);
    }
    const ch = this.cfg.chute;
    for (const d of this.dolls) {
      if (d.state !== 'in') continue;
      const t = d.bodies[0].translation();
      if (t.y < -0.1 && t.x < ch.maxX + 0.05 && t.z > ch.minZ - 0.05) {
        d.state = 'won';
        d.wonAt = this.time;
        this.roundWon.push(d.spec.id);
        this.emit({ type: 'won', doll: d.spec.id, gold: d.gold });
      }
    }
  }

  /** 집게 기준으로 인형이 얼마나 빨리 흘러내리는지 */
  private detectSlip() {
    const p = this.held!.bodies[this.heldPart].translation(), h = this.head.translation();
    const rel = { x: p.x - h.x, y: p.y - h.y, z: p.z - h.z };
    if (this.gripRel) {
      const v = (this.gripRel.y - rel.y) / TICK;
      if (v > 0.06 && this.time - this.lastSlip > 0.125) { this.lastSlip = this.time; this.emit({ type: 'slip', speed: Math.min(1, v / 0.5) }); }
    }
    this.gripRel = rel;
  }

  /** 기계 밖으로 나갔거나, 배출구 턱에 걸쳤거나, 값이 깨진 인형을 되돌린다 */
  private rescue() {
    const { halfW: W, halfD: D, ceilingY: H } = MACHINE, c = this.cfg.chute;
    for (const d of [...this.dolls]) {
      if (d.state !== 'in') continue;
      const t = d.bodies[0].translation();
      const bad = !Number.isFinite(t.x + t.y + t.z) || Math.abs(t.x) > W + 0.02 || Math.abs(t.z) > D + 0.02 || t.y > H || t.y < -0.02;
      const inChute = t.x < c.maxX - 0.02 && t.z > c.minZ + 0.02 && t.y < this.cfg.chuteWallH;
      if (bad || (inChute && this.phase === 'idle')) {
        const { spec, gold } = d;
        this.removeDoll(d);
        this.addDoll(spec, (this.rng() - 0.4) * 0.5, 0.55, -0.1 - this.rng() * 0.15).gold = gold;
      }
    }
  }

  fingerAngle(i: number) {
    // 머리 기준 발의 회전 (z축)
    const hq = this.head.rotation(), fq = this.fingers[i].rotation(), y = rotate(fq, { x: 0, y: -1, z: 0 });
    const inv = { x: -hq.x, y: -hq.y, z: -hq.z, w: hq.w }, l = rotate(inv, y), a = this.fingerYaw(i);
    return Math.atan2(l.x * Math.cos(a) - l.z * Math.sin(a), -l.y);
  }
}
