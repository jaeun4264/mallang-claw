# 구조

```
config/balance.ts ─→ claw/sim.ts (물리, 화면 모름) ─events→ main.ts ─GameApi→ ui/
                                     │ pose                   ├→ audio/
                                     └→ models/ (보이는 것)    └→ core/store.ts → localStorage / server
```
- 약속은 `src/core/types.ts` (이벤트 `GameEvent`, UI 손잡이 `GameApi`, 저장 `SaveData`)
- import에는 `.ts` 확장자를 쓴다. `enum`, 생성자 매개변수 속성 같은 변환 문법은 쓰지 않는다
- 물리는 1/60초 고정, 화면은 보간
- 솜, 금색, 주문, 도장 규칙은 `src/core/progress.ts`(순수 함수)에만 있다. 저장소, 서버 검사, UI가 함께 쓴다. `cheer`와 `progress` 이벤트는 물리가 아니라 `main.ts`가 낸다

## 빌보드
```
main.ts ─won→ core/board.ts (로그인, 올리기, 순위) ─BoardRemote→ core/boardFirebase.ts → Firestore players/{uid}
                 └→ core/ledger.ts (안 올린 개수, localStorage 'malang.board')      ↑ firestore.rules가 검사
ui/board.ts ←view()─┘
```
- `src/config/firebase.ts`가 null이면 `GameApi.board`가 null이고 화면에 아무것도 안 나온다
- 개수는 `collection`과 비교해 다시 세지 않는다. 장부에 쌓고, 묶음 이름(`acks`)으로 두 번 더하기를 막는다
- Firebase SDK는 동적 import라 첫 화면을 늦추지 않는다
- 규칙 검사: 에뮬레이터를 켜고 `node tools/rules-check.ts`. 화면 검사: 개발 서버 주소에 `?emu`

## 각 모듈이 내보낼 것
| 파일 | 내보내기 |
|---|---|
| `src/ui/ui.ts` | `mountUI(root: HTMLElement, api: GameApi): void` (CSS는 `src/ui/ui.css`를 import) |
| `src/audio/audio.ts` | `createAudio(): AudioOut` — `{ unlock(): void; handle(e: GameEvent): void; frame(m: { moving: number; winch: number; swing: number; beat?: number \| null }): void; setVolume(sound: number, music: number): void; ui(kind: 'tap' \| 'coin' \| 'open' \| 'close'): void }` |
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
