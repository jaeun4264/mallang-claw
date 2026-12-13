# 구조

```
config/balance.ts ─→ claw/sim.ts (물리, 화면 모름) ─events→ main.ts ─GameApi→ ui/
                                     │ pose                   ├→ audio/
                                     └→ models/ (보이는 것)    └→ core/store.ts → localStorage / server
```
- 약속은 `src/core/types.ts` (이벤트 `GameEvent`, UI 손잡이 `GameApi`, 저장 `SaveData`)
- import에는 `.ts` 확장자를 쓴다. `enum`, 생성자 매개변수 속성 같은 변환 문법은 쓰지 않는다
- 물리는 1/60초 고정, 화면은 보간

## 각 모듈이 내보낼 것
| 파일 | 내보내기 |
|---|---|
| `src/ui/ui.ts` | `mountUI(root: HTMLElement, api: GameApi): void` (CSS는 `src/ui/ui.css`를 import) |
| `src/audio/audio.ts` | `createAudio(): AudioOut` — `{ unlock(): void; handle(e: GameEvent): void; frame(m: { moving: number; winch: number; swing: number }): void; setVolume(sound: number, music: number): void; ui(kind: 'tap' \| 'coin' \| 'open' \| 'close'): void }` |
| `shared/api.ts`, `server/main.ts` | 아래 API |

UI 버튼 소리는 UI가 `root.dispatchEvent(new CustomEvent('ui-sound', { detail: 'tap' }))`로 알린다. main.ts가 소리에 연결한다.

## 서버 API (기본 127.0.0.1:8787, `PORT`로 변경)
단일 사용자 PC용 **저장 백업**이다. 계산은 게임이 하고 서버는 검증 후 보관한다.
| 메서드 | 경로 | 내용 |
|---|---|---|
| GET | `/api/health` | `{ ok: true }` |
| POST | `/api/players` | → `{ id, token }` (토큰은 해시로 저장) |
| GET | `/api/save` | `Authorization: Bearer <token>` → `{ save: SaveData \| null, updatedAt }` |
| PUT | `/api/save` | `{ save }` → `{ updatedAt }`. 모양, 범위, 인형 id 검사 |
그 밖의 GET은 `dist/`를 제공한다.

## 검사용 `window.__game` (개발 모드 또는 `?debug`)
`ready`, `state()`, `step(초)`, `setSeed(n)`, `dolls()`, `stats()`, `api`, `aimAt(uid, dx, dz)`
