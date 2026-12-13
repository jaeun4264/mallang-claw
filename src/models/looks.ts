// 인형의 겉모습 데이터: 얼굴, 칠, 물리에는 없는 장식. 몸의 형태는 balance.ts의 DOLLS를 그대로 쓴다.
import type { Capsule, V3 } from '../config/balance.ts';

/** 칠: 타원체 안쪽을 다른 색으로. stitch면 경계에 박음질 선을 넣는다 */
export interface Paint { c: V3; r: V3; color: string; stitch?: boolean }
export interface Extra { part: string; shape: Capsule; color?: string }
/** 정면(+Z)에서 본 x, y 위치. z는 표면에서 자동으로 찾는다 */
export interface Feature { part: string; x: number; y: number; w: number; h: number; d: number; color: string; gloss: number; rot?: number; shine?: boolean }
export interface Look { partColor?: Record<string, string>; paints: Paint[]; extras?: Extra[]; features: Feature[]; mouth?: { part: string; x: number; y: number; w: number; kind: 'w' | 'smile' | 'o'; color: string } }

const INK = '#2A211F';
const cap = (a: V3, b: V3, r: number): Capsule => ({ a, b, r });
const both = (f: Feature): Feature[] => [f, { ...f, x: -f.x, rot: f.rot ? -f.rot : undefined }];
const bothP = (p: Paint): Paint[] => [p, { ...p, c: [-p.c[0], p.c[1], p.c[2]] }];
const eye = (part: string, x: number, y: number, s = 0.0062, tall = 1.15): Feature[] => both({ part, x, y, w: s, h: s * tall, d: s * 0.6, color: INK, gloss: 1, shine: true });

export const LOOKS: Record<string, Look> = {
  bear: {
    paints: [
      { c: [0, -0.008, 0.05], r: [0.031, 0.036, 0.03], color: '#F0D3AE', stitch: true },
      { c: [0, 0.083, 0.052], r: [0.022, 0.0165, 0.02], color: '#F0D3AE' },
      ...bothP({ c: [0.043, 0.136, 0.018], r: [0.011, 0.011, 0.014], color: '#F0D3AE' }),
      ...bothP({ c: [0.0425, -0.054, 0.09], r: [0.013, 0.013, 0.01], color: '#F0D3AE', stitch: true }),
    ],
    features: [...eye('head', 0.0195, 0.1), { part: 'head', x: 0, y: 0.09, w: 0.0078, h: 0.0055, d: 0.005, color: '#4A2A1E', gloss: 0.7 }],
    mouth: { part: 'head', x: 0, y: 0.079, w: 0.011, kind: 'w', color: '#6B3F2A' },
  },
  bunny: {
    paints: [
      { c: [0, -0.01, 0.045], r: [0.026, 0.032, 0.026], color: '#FFFFFF', stitch: true },
      ...bothP({ c: [0.033, 0.17, 0.014], r: [0.0085, 0.036, 0.011], color: '#F2A0AE' }),
      ...bothP({ c: [0.029, 0.072, 0.04], r: [0.009, 0.006, 0.014], color: '#F7BCC5' }),
      ...bothP({ c: [0.034, -0.054, 0.09], r: [0.01, 0.01, 0.008], color: '#F2A0AE' }),
    ],
    extras: [{ part: 'torso', shape: cap([0, -0.03, -0.044], [0, -0.03, -0.044], 0.017), color: '#FFFFFF' }],
    features: [...eye('head', 0.0185, 0.085, 0.0058, 1.35), { part: 'head', x: 0, y: 0.077, w: 0.005, h: 0.0036, d: 0.0036, color: '#E47D90', gloss: 0.5 }],
    mouth: { part: 'head', x: 0, y: 0.07, w: 0.0095, kind: 'w', color: '#B5687A' },
  },
  penguin: {
    partColor: { footL: '#F6A13A', footR: '#F6A13A' },
    paints: [
      { c: [0, -0.034, 0.05], r: [0.04, 0.05, 0.04], color: '#FBF4E6' },
      ...bothP({ c: [0.0165, 0.04, 0.05], r: [0.021, 0.024, 0.04], color: '#FBF4E6' }),
      ...bothP({ c: [0.033, 0.024, 0.04], r: [0.009, 0.0065, 0.02], color: '#F9B9A0' }),
    ],
    features: [...eye('torso', 0.0195, 0.042), { part: 'torso', x: 0, y: 0.031, w: 0.0105, h: 0.006, d: 0.012, color: '#F6A13A', gloss: 0.15 }],
  },
  frog: {
    paints: [
      { c: [0, -0.02, 0.05], r: [0.046, 0.026, 0.036], color: '#E9F2B8' },
      ...bothP({ c: [0.044, 0.02, 0.04], r: [0.01, 0.0065, 0.02], color: '#F08A7B' }),
      ...bothP({ c: [0.032, 0.073, 0.034], r: [0.014, 0.0135, 0.014], color: '#FFFDF2' }),
    ],
    features: [...both({ part: 'torso', x: 0.032, y: 0.072, w: 0.0085, h: 0.0062, d: 0.004, color: INK, gloss: 1, shine: true }), ...both({ part: 'torso', x: 0.006, y: 0.033, w: 0.0014, h: 0.0014, d: 0.001, color: '#3F6B34', gloss: 0 })],
    mouth: { part: 'torso', x: 0, y: 0.021, w: 0.03, kind: 'smile', color: '#3F6B34' },
  },
  loafcat: {
    paints: [
      { c: [0, 0.034, 0.12], r: [0.02, 0.014, 0.02], color: '#FFF1DA' },
      { c: [0, -0.02, 0.07], r: [0.032, 0.022, 0.04], color: '#FFF1DA' },
      { c: [0, 0.05, -0.02], r: [0.06, 0.018, 0.0065], color: '#B5652B' },
      { c: [0, 0.05, -0.044], r: [0.06, 0.02, 0.0065], color: '#B5652B' },
      { c: [0, 0.05, -0.068], r: [0.06, 0.018, 0.0065], color: '#B5652B' },
      { c: [0, 0.086, 0.092], r: [0.0045, 0.015, 0.02], color: '#B5652B' },
      { c: [0.02, 0.086, -0.124], r: [0.02, 0.018, 0.02], color: '#FFF1DA' },
    ],
    extras: [
      { part: 'torso', shape: cap([0.024, -0.038, 0.05], [0.024, -0.038, 0.068], 0.0135), color: '#FFF1DA' },
      { part: 'torso', shape: cap([-0.024, -0.038, 0.05], [-0.024, -0.038, 0.068], 0.0135), color: '#FFF1DA' },
    ],
    features: [...both({ part: 'head', x: 0.018, y: 0.047, w: 0.0075, h: 0.0018, d: 0.0022, color: INK, gloss: 0.1, rot: 0.18 }), { part: 'head', x: 0, y: 0.0395, w: 0.0042, h: 0.003, d: 0.003, color: '#E0796B', gloss: 0.5 }],
    mouth: { part: 'head', x: 0, y: 0.0325, w: 0.0105, kind: 'w', color: '#8A4B22' },
  },
  octopus: {
    paints: [
      ...bothP({ c: [0.036, 0.008, 0.05], r: [0.0105, 0.007, 0.02], color: '#FF9FA6' }),
      { c: [0, -0.06, 0], r: [0.12, 0.016, 0.12], color: '#FFC9C4' },
      { c: [0.034, 0.07, 0.02], r: [0.011, 0.011, 0.011], color: '#F38C9B' },
      { c: [0.02, 0.085, 0.0], r: [0.007, 0.007, 0.007], color: '#F38C9B' },
    ],
    features: eye('torso', 0.021, 0.018, 0.0068),
    mouth: { part: 'torso', x: 0, y: 0.007, w: 0.0055, kind: 'o', color: '#8E2F52' },
  },
  elephant: {
    paints: [
      ...bothP({ c: [0.066, 0.086, 0.016], r: [0.019, 0.021, 0.013], color: '#F3B6C2' }),
      { c: [0, -0.01, 0.046], r: [0.028, 0.032, 0.024], color: '#DCE6F2', stitch: true },
      ...bothP({ c: [0.04, -0.052, 0.082], r: [0.013, 0.013, 0.008], color: '#F3B6C2' }),
    ],
    features: eye('head', 0.0225, 0.094, 0.0055),
  },
  whale: {
    paints: [
      { c: [0, -0.052, 0.02], r: [0.07, 0.04, 0.12], color: '#EAF7F3' },
      ...bothP({ c: [0.04, -0.004, 0.07], r: [0.0085, 0.0055, 0.02], color: '#F4A9A0' }),
    ],
    extras: [{ part: 'torso', shape: cap([0, 0.054, -0.01], [0, 0.066, -0.026], 0.009) }],
    features: eye('torso', 0.0325, 0.01, 0.0055),
    mouth: { part: 'torso', x: 0, y: -0.004, w: 0.017, kind: 'smile', color: '#2C6C86' },
  },
  dino: {
    paints: [
      { c: [0, -0.014, 0.048], r: [0.027, 0.038, 0.026], color: '#F6E6A8', stitch: true },
      ...bothP({ c: [0.024, 0.076, 0.06], r: [0.0075, 0.005, 0.02], color: '#F2A07E' }),
    ],
    extras: [
      { part: 'head', shape: cap([0, 0.128, -0.018], [0, 0.136, -0.022], 0.0085), color: '#E9794B' },
      { part: 'head', shape: cap([0, 0.102, -0.042], [0, 0.106, -0.05], 0.0085), color: '#E9794B' },
      { part: 'torso', shape: cap([0, 0.022, -0.044], [0, 0.026, -0.054], 0.009), color: '#E9794B' },
      { part: 'torso', shape: cap([0, -0.008, -0.048], [0, -0.004, -0.06], 0.009), color: '#E9794B' },
      { part: 'tail', shape: cap([0, -0.018, -0.092], [0, -0.01, -0.098], 0.0075), color: '#E9794B' },
    ],
    features: [...eye('head', 0.0235, 0.1, 0.0058), ...both({ part: 'head', x: 0.007, y: 0.094, w: 0.0015, h: 0.0015, d: 0.001, color: '#2F6B57', gloss: 0 })],
    mouth: { part: 'head', x: 0, y: 0.078, w: 0.017, kind: 'smile', color: '#2F6B57' },
  },
  star: {
    paints: [...bothP({ c: [0.0225, -0.001, 0.034], r: [0.0075, 0.005, 0.014], color: '#F59A6B' })],
    features: eye('torso', 0.0135, 0.0075, 0.005, 1.3),
    mouth: { part: 'torso', x: 0, y: 0.0005, w: 0.0085, kind: 'smile', color: '#A8632A' },
  },
};
