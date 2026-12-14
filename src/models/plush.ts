// 천 재질: 짧은 털 결, 가장자리의 보송한 빛, 자수 같은 칠, 집게가 누른 자국.
import * as THREE from 'three';
import type { Paint } from './looks.ts';

const MAX = 10;
export const DENTS = 9;
/** 집게 발 마디들 (월드 좌표). 닿은 천이 안으로 눌려 들어간다 */
export const dentUniforms = {
  uDentA: { value: Array.from({ length: DENTS }, () => new THREE.Vector3(0, 99, 0)) },
  uDentB: { value: Array.from({ length: DENTS }, () => new THREE.Vector3(0, 99, 0)) },
};

export function plushMaterial(paints: Paint[], dent = true): THREE.Material {
  return plushify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), paints, dent);
}

/** 어떤 표준 재질이든 천처럼 만든다. 지오메트리에 gloss 속성이 있어야 한다 (0 = 천) */
export function plushify(m: THREE.MeshStandardMaterial, paints: Paint[] = [], dent = true): THREE.Material {
  if (paints.length > MAX) throw new Error('칠은 10개까지');
  const pc = Array.from({ length: MAX }, (_, i) => new THREE.Vector3(...(paints[i]?.c ?? [0, 99, 0])));
  const pr = Array.from({ length: MAX }, (_, i) => new THREE.Vector3(...(paints[i]?.r ?? [1, 1, 1])));
  const pk = Array.from({ length: MAX }, (_, i) => { const c = new THREE.Color(paints[i]?.color ?? '#fff'); return new THREE.Vector4(c.r, c.g, c.b, paints[i]?.stitch ? 1 : 0); });
  // 상자 속 인형은 집게에 눌리지 않는다. 셰이더가 다르므로 캐시 키도 나눈다
  m.customProgramCacheKey = () => `plush-${dent}`;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, dentUniforms, { uPc: { value: pc }, uPr: { value: pr }, uPk: { value: pk } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float gloss; varying float vGloss; varying vec3 vRest; varying float vDent;
        uniform vec3 uDentA[${DENTS}]; uniform vec3 uDentB[${DENTS}];`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest = position; vGloss = gloss; vDent = 0.0;')
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        if (${dent} && gloss < 0.0005) for (int i = 0; i < ${DENTS}; i++) {
          vec3 ab = uDentB[i] - uDentA[i], ap = transformed - uDentA[i];
          float t = clamp(dot(ap, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
          float d = length(ap - ab * t);
          float k = exp(-d * d / 0.00022);
          vDent = max(vDent, k);
        }
        transformed -= normalize(objectNormal) * vDent * 0.0095;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vGloss; varying vec3 vRest; varying float vDent;
        uniform vec3 uPc[${MAX}]; uniform vec3 uPr[${MAX}]; uniform vec4 uPk[${MAX}];
        float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
          return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fur = 0.0;
        if (vGloss < 0.0005) {
          float wob = (n3(vRest * 420.0) - 0.5) * 0.09;
          for (int i = 0; i < ${MAX}; i++) {
            vec3 q = (vRest - uPc[i]) / uPr[i]; float l = length(q) + wob, w = fwidth(l) + 0.02;
            diffuseColor.rgb = mix(diffuseColor.rgb, uPk[i].rgb, 1.0 - smoothstep(1.0 - w, 1.0 + w, l));
            if (uPk[i].a > 0.5) {
              float ring = 1.0 - smoothstep(0.025, 0.05, abs(length(q) - 0.9));
              float dash = smoothstep(-0.1, 0.25, sin(atan(q.y, q.x) * 26.0));
              diffuseColor.rgb *= 1.0 - ring * dash * 0.38;
            }
          }
          fur = n3(vRest * vec3(900.0, 620.0, 900.0)) * 0.6 + n3(vRest * 260.0) * 0.4;
          diffuseColor.rgb *= 0.84 + 0.26 * fur;
          diffuseColor.rgb *= 1.0 - vDent * 0.22;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(0.96, 0.12, clamp(vGloss, 0.0, 1.0));')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (vGloss < 0.0005) { vec3 e = vec3(0.0011, 0., 0.); vec3 p = vRest * 1.0;
          vec3 g = vec3(n3((p+e.xyy)*700.)-n3((p-e.xyy)*700.), n3((p+e.yxy)*700.)-n3((p-e.yxy)*700.), n3((p+e.yyx)*700.)-n3((p-e.yyx)*700.));
          normal = normalize(normal + (viewMatrix * vec4(g, 0.)).xyz * 0.28); }`)
      .replace('#include <opaque_fragment>', `
        if (vGloss < 0.0005) { float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.6);
          outgoingLight += diffuseColor.rgb * rim * (0.25 + 0.75 * fur) * 0.42; }
        #include <opaque_fragment>`);
  };
  return m;
}
