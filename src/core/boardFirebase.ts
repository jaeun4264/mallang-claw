// BoardRemote의 Firebase 구현. 무거우므로 첫 화면이 뜬 뒤 동적 import로만 부른다.
import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, connectAuthEmulator, getAuth, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getCountFromServer, getDocFromServer, getFirestore, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setLogLevel, where } from 'firebase/firestore';
import type { DocumentData } from 'firebase/firestore';
import { RemoteError } from './board.ts';
import type { BoardRemote, Fail, PlayerDoc } from './board.ts';
import type { FirebaseConfig } from '../config/firebase.ts';

const KIND: Record<string, Fail> = {
  'auth/popup-closed-by-user': 'closed', 'auth/cancelled-popup-request': 'closed', 'auth/user-cancelled': 'closed', 'auth/popup-blocked': 'blocked',
  'auth/network-request-failed': 'offline', unavailable: 'offline', 'deadline-exceeded': 'offline', 'permission-denied': 'denied', 'resource-exhausted': 'quota',
};
const codeOf = (e: unknown) => (e as { code?: string } | null)?.code ?? '';
const kind = (e: unknown): Fail => KIND[codeOf(e)] ?? 'failed';
/** Firebase 오류만 바꾼다. board.ts가 트랜잭션 안에서 던진 것은 그대로 돌려보낸다 */
const wrap = async <T>(p: Promise<T>): Promise<T> => { try { return await p; } catch (e) { throw codeOf(e) ? new RemoteError(kind(e), (e as Error).message) : e; } };
const ms = (t: unknown) => (t as { toMillis?: () => number } | null)?.toMillis?.() ?? Date.now();
const read = (uid: string, d: DocumentData): PlayerDoc => ({ uid, name: String(d.name), total: Number(d.total), at: ms(d.at), acks: Array.isArray(d.acks) ? d.acks.map(String) : [] });

export function createFirebase(config: FirebaseConfig, emulator: boolean): BoardRemote {
  const app = initializeApp(config), auth = getAuth(app), db = getFirestore(app);
  setLogLevel('silent');
  auth.languageCode = 'ko';
  if (emulator) { connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', 8181); }
  const players = collection(db, 'players'), ref = (uid: string) => doc(db, 'players', uid);
  return {
    onUser: (cb) => { onAuthStateChanged(auth, (u) => cb(u?.uid ?? null)); },
    async login() {
      const p = new GoogleAuthProvider();
      p.setCustomParameters({ prompt: 'select_account' });
      return (await wrap(signInWithPopup(auth, p))).user.uid;
    },
    logout: () => wrap(signOut(auth)),
    async get(uid) { const s = await wrap(getDocFromServer(ref(uid))); return s.exists() ? read(uid, s.data()) : null; },
    change: (uid, fn) => wrap(runTransaction(db, async (tx) => {
      const s = await tx.get(ref(uid)), now = s.exists() ? read(uid, s.data()) : null, c = fn(now), time = serverTimestamp();
      if (!c) return now;
      switch (c.type) {
        case 'remove': tx.delete(ref(uid)); return null;
        case 'create': tx.set(ref(uid), { name: c.name, total: c.total, at: time, nameAt: time, acks: c.acks }); return { uid, name: c.name, total: c.total, at: Date.now(), acks: c.acks };
        case 'rename': tx.update(ref(uid), { name: c.name, nameAt: time }); return { ...now!, name: c.name };
        case 'add': tx.update(ref(uid), { total: c.total, at: time, acks: c.acks }); return { ...now!, total: c.total, at: Date.now(), acks: c.acks };
      }
    })),
    // total로만 정렬한다. 두 칸으로 정렬하면 색인을 따로 배포해야 한다. 동점 순서는 board.ts가 맞춘다
    watch: (n, cb, fail) => onSnapshot(query(players, where('total', '>', 0), orderBy('total', 'desc'), limit(n)), { includeMetadataChanges: true },
      (s) => cb(s.docs.map((d) => read(d.id, d.data())), !s.metadata.fromCache), (e) => fail(kind(e))),
    countAbove: async (total, cap) => (await wrap(getCountFromServer(query(players, where('total', '>', total), limit(cap))))).data().count,
  };
}
