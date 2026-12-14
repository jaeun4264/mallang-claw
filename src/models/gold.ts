// 금색 인형의 재질과 반짝이. 원본 재질은 같은 종류가 함께 쓰므로 복제해서 바꾼다.
import * as THREE from 'three';
import { GOLD } from '../config/balance.ts';

const TINT = new THREE.Color(GOLD.tint);
/** 원래 색의 밝기만 남기고 금색을 입힌다. 그냥 곱하면 파란 인형이 탁한 풀색이 된다. 눈(gloss)은 그대로 */
export function goldMaterial(src: THREE.Material, plush: boolean): THREE.Material {
  const std = src as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial || src.transparent) return src;
  const m = std.clone(), before = src.onBeforeCompile, key = src.customProgramCacheKey();
  m.emissive.set(GOLD.glow); m.emissiveMap = null; m.emissiveIntensity = GOLD.glowPower;
  m.customProgramCacheKey = () => `${key}-gold-${plush}`;
  m.onBeforeCompile = (s, r) => {
    before.call(src, s, r);
    s.uniforms.uGold = { value: TINT };
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n uniform vec3 uGold;')
      .replace('#include <roughnessmap_fragment>', `${plush ? 'if (vGloss < 0.0005)' : ''} {
        float gl = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        diffuseColor.rgb = mix(diffuseColor.rgb, uGold * (0.5 + 0.85 * sqrt(gl)), ${plush ? '0.88' : '0.6'}); }
        #include <roughnessmap_fragment>`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        ${plush ? 'if (vGloss < 0.0005)' : ''} { metalnessFactor = 0.55; roughnessFactor = 0.36; }`);
  };
  return m;
}

let star: THREE.Texture | null = null;
function starTex() {
  if (star) return star;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!; g.translate(32, 32); g.fillStyle = '#fff';
  g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, r = i % 2 ? 6 : 30; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill();
  return (star = new THREE.CanvasTexture(c));
}
/** 인형 둘레를 도는 반짝이는 점 4개 */
export class Sparkle {
  readonly points: THREE.Points;
  private readonly r: number;
  constructor(scale: number) {
    this.r = 0.09 * scale;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ map: starTex(), color: '#FFF3C4', size: 0.055 * Math.sqrt(scale), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.points.frustumCulled = false; this.points.renderOrder = 4;
  }
  update(p: THREE.Vector3, t: number, on: boolean) {
    this.points.visible = on;
    if (!on) return;
    const a = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < 4; i++) { const w = (t / 1.5 + i / 4) * Math.PI * 2; a.setXYZ(i, p.x + Math.cos(w) * this.r, p.y + 0.05 + 0.035 * Math.sin(w * 2 + i), p.z + Math.sin(w) * this.r); }
    a.needsUpdate = true;
    (this.points.material as THREE.PointsMaterial).opacity = 0.55 + 0.45 * Math.sin(t * 5);
  }
  dispose() { this.points.geometry.dispose(); (this.points.material as THREE.Material).dispose(); }
}
