// GPT에 줄 모델링 요청서를 게임 데이터에서 만든다: node tools/model-brief.ts
import { writeFileSync } from 'node:fs';
import { DOLLS, MACHINE } from '../src/config/balance.ts';
import type { DollSpec } from '../src/config/balance.ts';
import { FINGER_PATH, HINGE_R, HINGE_Y, CABLE_Y } from '../src/claw/sim.ts';
const cm = (v: number) => (Math.round(v * 1000) / 10).toString();
const KIND: Record<string, [string, string]> = {
  bear: ['앉아 있는 곰', '동그란 귀, 크림색 주둥이와 타원 배 패치, 발바닥 패치, 갈색 코'],
  bunny: ['앉아 있는 토끼', '몸보다 긴 귀(안쪽 분홍), 흰 배, 동그란 꼬리, 분홍 볼'],
  penguin: ['서 있는 달걀형 펭귄', '목 없이 머리와 몸이 한 덩어리, 하트형 흰 얼굴, 짧은 주황 부리와 발'],
  frog: ['납작하게 엎드린 개구리', '머리와 몸이 한 덩어리, 위로 솟은 눈, 넓은 웃는 입, 연한 배, 살구색 볼'],
  loafcat: ['식빵 자세로 엎드린 고양이', '앞뒤로 긴 식빵 몸통, 감은 눈, 세모 귀, 등 줄무늬 3개, 위로 선 꼬리'],
  octopus: ['둥근 머리의 문어', '머리가 곧 몸통, 사방으로 뻗은 짧은 다리 6개, 동그란 입, 분홍 볼'],
  elephant: ['앉아 있는 코끼리', '크고 둥근 귀(안쪽 분홍), 아래로 늘어진 짧은 코, 연한 배, 발바닥 패치'],
  whale: ['통통한 고래', '앞(+Z)을 보는 둥근 몸, 흰 배, 위로 들린 꼬리지느러미, 양옆 지느러미, 작은 물뿜는 구멍'],
  dino: ['앉아 있는 아기 공룡', '앞으로 나온 둥근 주둥이, 노란 배, 등에서 꼬리까지 주황 돌기, 굵은 꼬리'],
  star: ['통통한 다섯 꼭짓점 별', '정면을 보는 별, 작은 눈과 웃는 입, 주황 볼. 납작하지 않고 쿠션처럼 볼록'],
};
function bounds(d: DollSpec) {
  const lo = [9, 9, 9], hi = [-9, -9, -9];
  for (const p of d.parts) for (const s of p.shapes) for (const e of [s.a, s.b]) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], e[i] - s.r); hi[i] = Math.max(hi[i], e[i] + s.r); }
  return hi.map((h, i) => h - lo[i] + 0.007);
}
let o = `# GPT에게 맡길 모델링 요청서

게임은 **이 모델들 없이도 이미 돌아갑니다.** 지금은 코드로 만든 기본 인형이 들어 있고, GLB를 넣은 것만 하나씩 교체됩니다. 전부 만들 필요는 없습니다.

## 쓰는 법
1. 아래 **공통 프롬프트**를 GPT에 먼저 붙여 넣습니다.
2. 만들고 싶은 모델의 **개별 프롬프트**를 하나씩 붙여 넣습니다. 한 번에 하나가 결과가 좋습니다.
3. 받은 파일을 적힌 이름 그대로 \`game/models-glb/\` 폴더에 넣습니다.
4. \`play.cmd\`를 다시 실행하면 자동으로 크기를 맞추고, 관절도 자동으로 물립니다.

GPT가 GLB를 직접 못 만들면 "Blender Python 스크립트로 만들어 줘"라고 하고, Blender의 Scripting 탭에서 실행하면 GLB가 나옵니다.

## 필요한 것 (우선순위 순)

| 순위 | 파일 이름 | 무엇 | 크기 (가로×높이×앞뒤 cm) |
|---|---|---|---|
`;
const order = ['bear', 'bunny', 'loafcat', 'penguin', 'whale', 'elephant', 'dino', 'octopus', 'frog', 'star'];
const ds = order.map((id) => DOLLS.find((d) => d.id === id)!);
ds.forEach((d, i) => { o += `| ${i + 1} | \`${d.id}.glb\` | ${d.name} (${KIND[d.id][0]}) | ${bounds(d).map(cm).join(' × ')} |\n`; });
o += `| 11 (선택) | \`cabinet.glb\` | 뽑기 기계 겉모습 | 아래 참고 |
| 12 (선택) | \`claw_head.glb\` | 집게 머리 | 아래 참고 |
| 13 (선택) | \`claw_finger.glb\` | 집게 발 1개 | 아래 참고 |

11~13은 치수가 정확히 맞아야 해서 어렵습니다. 인형부터 권합니다.

---

## 공통 프롬프트 (처음에 한 번)

\`\`\`text
브라우저 3D 인형뽑기 게임에 쓸 봉제 인형 GLB를 만들어 줘. 모든 모델에 아래 조건을 지켜 줘.

형식
- glTF 2.0 바이너리(.glb) 파일 하나. 텍스처는 파일 안에 포함
- 단위는 미터, Y가 위, 얼굴이 +Z를 향함
- 삼각형 4,000개 이하, 재질 2개 이하(천 1개 + 눈·코 1개), 텍스처는 1024x1024 이하
- Draco, Meshopt, KTX2 압축은 쓰지 않음
- 뼈대, 애니메이션, 카메라, 조명, 바닥판은 넣지 않음 (관절은 게임이 자동으로 만듦)
- 노멀은 바깥쪽, 구멍이나 뒤집힌 면 없음, 변환은 모두 적용(apply transforms)

생김새
- 진짜 봉제 인형처럼 통통하고 살짝 눌린 모양. 부위가 만나는 곳은 부드럽게 이어짐
- 공과 원기둥을 그냥 붙인 티가 나면 안 됨
- 천 재질: roughness 0.9 이상, metallic 0. 짧은 털 느낌과 박음질 선은 텍스처나 노멀맵으로
- 눈은 작고 낮게, 까맣고 반짝이게(roughness 0.15) 하이라이트 포함
- 아래에 적은 부위별 위치와 굵기를 ±10% 안에서 지킬 것. 게임의 충돌 모양과 같아야 집게가 허공을 잡거나 몸을 파고들지 않음
- 팔, 다리, 귀는 몸통에서 떨어져 보이게(서로 붙지 않게). 관절에서 휘어지기 때문임
- 독자 디자인. 기존 캐릭터나 브랜드를 닮으면 안 됨

다 만들면 실제 크기(cm), 삼각형 수, 재질 수를 알려 줘.
\`\`\`

## 개별 프롬프트: 인형
`;
for (const d of ds) {
  const b = bounds(d);
  o += `\n### ${d.id}.glb: ${d.name}\n\n\`\`\`text\n파일 이름: ${d.id}.glb\n대상: ${KIND[d.id][0]} 봉제 인형\n특징: ${KIND[d.id][1]}\n색: 몸 ${d.colors.main}, 배·안쪽 ${d.colors.belly}, 포인트 ${d.colors.accent}\n전체 크기: 가로 ${cm(b[0])} × 높이 ${cm(b[1])} × 앞뒤 ${cm(b[2])} cm\n부위 (원점 = 몸통 가운데, 단위 cm, x 오른쪽+ / y 위+ / z 앞+. "A→B"는 A에서 B로 이어지는 둥근 막대):\n`;
  for (const p of d.parts) o += `- ${p.label}: ${p.shapes.map((s) => { const a = s.a.map(cm).join(', '), e = s.b.map(cm).join(', '); return `${a === e ? `(${a}) 공` : `(${a})→(${e})`} 반지름 ${cm(s.r)}`; }).join(' / ')}\n`;
  o += '```\n';
}
const c = MACHINE.chute;
o += `
## 개별 프롬프트: 기계와 집게 (선택)

이 세 개는 게임이 크기를 자동으로 맞추지 않으므로 **치수와 원점이 정확해야** 합니다.

### cabinet.glb

\`\`\`text
파일 이름: cabinet.glb
대상: 인형뽑기 기계 겉모습. 토마토색(#E4533D) 몸체, 크림색(#FFF4E0) 조작판, 크롬 테, 위쪽 간판(글자 "말랑 뽑기방"), 전구 장식
단위 미터, Y 위, 정면 +Z, 원점 = 유리 상자 안쪽 바닥의 가운데
- 유리 상자 안쪽 공간: x ${-MACHINE.halfW}~${MACHINE.halfW}, y 0~${MACHINE.ceilingY}, z ${-MACHINE.halfD}~${MACHINE.halfD}. 이 안에는 아무것도 넣지 말 것
- 네 모서리 기둥은 이 공간 바로 바깥, 두께 0.034. 지붕은 y ${MACHINE.ceilingY}~${MACHINE.ceilingY + 0.2}, 하부장은 y ${MACHINE.baseY}~-0.03
- 상품 출구: 정면 하부장의 x ${c.minX + 0.03}~${c.maxX}, y ${MACHINE.binY}~-0.15 부분은 뚫어 둘 것
- 유리판은 넣지 말 것(앞, 좌, 우는 뚫려 있어야 함). 바닥, 뒷벽, 배출구도 게임이 그리므로 넣지 말 것
- 조이스틱과 버튼은 조작판에 붙은 장식으로 포함
- 삼각형 20,000개 이하, 재질 5개 이하, 압축·애니메이션·조명 없음
\`\`\`

### claw_head.glb

\`\`\`text
파일 이름: claw_head.glb
대상: 인형뽑기 집게의 머리(모터 통). 크롬 + 토마토색 돔
단위 미터, Y 위, 원점 = 머리 가운데
- 지름 0.076 안, 높이는 y -0.036~${CABLE_Y + 0.005}
- 맨 위(y ${CABLE_Y})에 줄을 거는 작은 고리
- 발을 다는 경첩 3개: 중심에서 ${HINGE_R} 떨어진 y ${HINGE_Y} 높이, 위에서 봤을 때 -Z 방향을 기준으로 120도 간격
- 발은 넣지 말 것. 삼각형 4,000개 이하, 재질 2개 이하
\`\`\`

### claw_finger.glb

\`\`\`text
파일 이름: claw_finger.glb
대상: 인형뽑기 집게의 발 1개. 크롬 금속. 게임이 3개로 복제함
단위 미터, Y 위, 원점 = 경첩 축의 가운데 (맨 위 끝), 바깥쪽이 +X, 경첩 축은 Z
- 오므린 상태의 모양. 중심선이 다음 점들을 부드럽게 지남 (x, y): ${FINGER_PATH.map(([x, y]) => `(${x}, ${y})`).join(' → ')}
- 두께 약 0.008. 폭(Z)은 위쪽 0.013에서 아래쪽 0.032로 넓어짐
- 끝은 안쪽으로 굽어 인형을 받치는 넓고 둥근 판. 삼각형 1,500개 이하, 재질 1개
\`\`\`

## 넣은 뒤 확인할 것
- 얼굴이 정면을 보는가 (뒤를 보면 GPT에게 "Y축으로 180도 돌려 다시 내보내 줘")
- 들렸을 때 팔다리가 자연스럽게 늘어지는가 (찢어지면 "팔다리를 몸통과 떨어뜨려 줘")
- 파일을 읽지 못하면 게임은 멈추지 않고 기본 인형으로 돌아갑니다
`;
writeFileSync(new URL('../docs/모델링_요청서_GPT용.md', import.meta.url), o);
