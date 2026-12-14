// 빌보드가 쓸 Firebase 프로젝트. null이면 빌보드와 로그인이 통째로 숨고 게임은 로컬로만 돈다.
// 값 얻는 법: docs/빌보드_켜기.md
// 여기 apiKey는 비밀 키가 아니라 "어느 프로젝트인지" 알리는 공개 이름표다. 막는 일은 firestore.rules와 허용 도메인이 한다.
// 서비스 계정 키(private_key가 든 JSON)는 절대 넣지 않는다.
export interface FirebaseConfig { apiKey: string; authDomain: string; projectId: string; appId: string }

export const FIREBASE: FirebaseConfig | null = null;
