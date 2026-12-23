import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getFirestore,
  Firestore,
  doc,
  getDoc,
  getDocFromServer,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { getStorage, FirebaseStorage } from 'firebase/storage';
import {
  getAuth,
  Auth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import appletConfig from '../firebase-applet-config.json';

/**
 * Firebase Configuration
 * Replace any placeholder values below or keep linked to firebase-applet-config.json:
 *   apiKey: "YOUR_API_KEY"
 *   authDomain: "YOUR_PROJECT_ID.firebaseapp.com"
 *   projectId: "YOUR_PROJECT_ID"
 *   storageBucket: "YOUR_PROJECT_ID.firebasestorage.app"
 *   messagingSenderId: "YOUR_MESSAGING_SENDER_ID"
 *   appId: "YOUR_APP_ID"
 */
export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || appletConfig.apiKey || 'YOUR_API_KEY',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || appletConfig.authDomain || 'YOUR_PROJECT_ID.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || appletConfig.projectId || 'YOUR_PROJECT_ID',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || appletConfig.storageBucket || 'YOUR_PROJECT_ID.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || appletConfig.messagingSenderId || 'YOUR_MESSAGING_SENDER_ID',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || appletConfig.appId || 'YOUR_APP_ID',
  firestoreDatabaseId:
    import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
    appletConfig.firestoreDatabaseId ||
    '(default)',
};

export const app: FirebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const db: Firestore = getFirestore(
  app,
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? firebaseConfig.firestoreDatabaseId
    : undefined
);

export const storage: FirebaseStorage = getStorage(app);
export const auth: Auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

// Validate Firestore connection on module boot
if (typeof window !== 'undefined') {
  testConnection().catch(() => {});
}

export async function checkIsAdminInFirestore(
  user: User | null = auth.currentUser,
  forceServer = true
): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  const adminRef = doc(db, 'admins', user.uid);
  try {
    const snap = forceServer ? await getDocFromServer(adminRef) : await getDoc(adminRef);
    return snap.exists();
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'unavailable' || code === 'failed-precondition') {
      const cached = await getDoc(adminRef).catch(() => null);
      return Boolean(cached && cached.exists());
    }
    return false;
  }
}

export async function ensureAdminLockClaimed(user: User | null = auth.currentUser): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  try {
    const adminRef = doc(db, 'admins', user.uid);
    let alreadyAdmin = await checkIsAdminInFirestore(user, true);
    if (alreadyAdmin) {
      return true;
    }

    // Refresh ID token once in case email_verified claim or auth state is stale
    await user.getIdToken(true).catch(() => '');
    alreadyAdmin = await checkIsAdminInFirestore(user, true);
    if (alreadyAdmin) {
      return true;
    }

    const batch = writeBatch(db);
    const lockRef = doc(db, 'system_locks', 'primary_admin');
    batch.set(adminRef, {
      uid: user.uid,
      email: user.email || `${user.uid}@admin.local`,
      createdAt: serverTimestamp(),
    });
    batch.set(lockRef, {
      lockId: 'primary_admin',
      ownerUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return true;
  } catch (err) {
    console.warn('Admin claim check notice:', err);
    return false;
  }
}

export async function signInAdminWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  if (!result.user.emailVerified) {
    await signOut(auth).catch(() => {});
    throw new Error('A verified Google email is required for admin access.');
  }
  const claimed = await ensureAdminLockClaimed(result.user);
  if (!claimed) {
    const email = result.user.email || 'selected account';
    await signOut(auth).catch(() => {});
    throw new Error(
      `"${email}" অ্যাকাউন্টটি ক্লাউড অ্যাডমিন লকের মালিক নয় (অন্য একটি Gmail অ্যাকাউন্টে লক চালু আছে)। আগের সেই Gmail দিয়ে সাইন-ইন করে উপরের "Switch Email" বাটন থেকে ইমেইল পরিবর্তন করুন।`
    );
  }
  return result.user;
}

export async function releaseAndSwitchAdminGoogleAccount(): Promise<User> {
  const current = auth.currentUser;
  if (current) {
    const holdsLock = await checkIsAdminInFirestore(current, true);
    if (holdsLock) {
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'admins', current.uid));
        batch.delete(doc(db, 'system_locks', 'primary_admin'));
        await batch.commit();
      } catch (err) {
        console.warn('Admin lock release notice:', err);
      }
    }
    await signOut(auth).catch(() => {});
  }
  return await signInAdminWithGoogle();
}

export async function signOutFirebaseAdmin(): Promise<void> {
  await signOut(auth);
}

export function subscribeAdminAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export function isFirebaseAdminSignedIn(): boolean {
  return Boolean(auth.currentUser && auth.currentUser.emailVerified);
}
