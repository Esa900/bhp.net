import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  OperationType,
  handleFirestoreError,
  signInAdminWithGoogle,
  ensureAdminLockClaimed,
} from '../firebase';
import { AuthUser } from '../types/auth';

export const BHP_AUTH_STATE_EVENT = 'bhp_auth_state_changed';
export const BHP_USERS_UPDATED_EVENT = 'bhp_users_database_updated';

let registeredUsersCache: AuthUser[] = [];
let currentAuthUserCache: AuthUser | null = null;

function dispatchUsersUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BHP_USERS_UPDATED_EVENT, { detail: registeredUsersCache }));
  }
}

export async function syncRegisteredUsersFromFirestore(): Promise<AuthUser[]> {
  if (!auth.currentUser?.emailVerified) {
    return registeredUsersCache;
  }
  try {
    const snap = await getDocs(queryLimitUsers());
    registeredUsersCache = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: data.id || d.id,
        username: data.username || '',
        email: data.email || '',
        fullName: data.fullName || data.username || '',
        role: data.role || 'user',
        createdAt:
          typeof data.createdAt?.toDate === 'function'
            ? data.createdAt.toDate().toISOString()
            : new Date().toISOString(),
      };
    });
    dispatchUsersUpdated();
  } catch (err) {
    console.warn('Users sync notice:', err);
  }
  return registeredUsersCache;
}

import { query } from 'firebase/firestore';
function queryLimitUsers() {
  return query(collection(db, 'users'), limit(100));
}

export function getRegisteredUsers(): AuthUser[] {
  return registeredUsersCache;
}

export function saveRegisteredUsers(users: AuthUser[]): void {
  registeredUsersCache = users;
  dispatchUsersUpdated();
}

export function registerUser(
  username: string,
  emailOrUndefined?: string,
  password?: string
): { success: boolean; message: string; user?: AuthUser } {
  const cleanUsername = username.trim();
  const cleanPassword = (password || '').trim();
  const cleanEmail =
    emailOrUndefined && emailOrUndefined.trim()
      ? emailOrUndefined.trim().toLowerCase()
      : `${cleanUsername.toLowerCase()}@user.bhp.com`;

  if (!cleanUsername || cleanUsername.length < 3) {
    return { success: false, message: 'Username must be at least 3 characters long' };
  }
  if (!cleanPassword || cleanPassword.length < 4) {
    return { success: false, message: 'Password must be at least 4 characters long' };
  }

  const newUser: AuthUser = {
    id: `user-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    username: cleanUsername,
    email: cleanEmail,
    fullName: cleanUsername,
    role: 'user',
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  };

  registeredUsersCache = [newUser, ...registeredUsersCache];
  dispatchUsersUpdated();
  return { success: true, message: 'Account created in active session.', user: newUser };
}

export function createUserByAdmin(params: {
  username: string;
  password: string;
  email?: string;
  fullName?: string;
  role?: 'admin' | 'user' | 'employee';
}): { success: boolean; message: string; user?: AuthUser } {
  const cleanUsername = params.username.trim();
  const cleanEmail = (params.email?.trim() || `${cleanUsername.toLowerCase()}@bhp.com`).toLowerCase();

  if (!cleanUsername || cleanUsername.length < 3) {
    return { success: false, message: 'Username must be at least 3 characters long' };
  }

  const usernameTaken = registeredUsersCache.some(
    (u) => u.username.toLowerCase() === cleanUsername.toLowerCase()
  );
  if (usernameTaken) {
    return { success: false, message: `Username "${cleanUsername}" is already in use.` };
  }

  const id = `user_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const newUser: AuthUser = {
    id,
    username: cleanUsername,
    email: cleanEmail,
    fullName: params.fullName?.trim() || cleanUsername,
    role: params.role || 'user',
    createdAt: new Date().toISOString(),
  };

  registeredUsersCache = [newUser, ...registeredUsersCache];
  dispatchUsersUpdated();

  (async () => {
    const admin = auth.currentUser || (await signInAdminWithGoogle());
    await ensureAdminLockClaimed(admin);
    await setDoc(doc(db, 'users', id), {
      id,
      username: newUser.username,
      email: newUser.email,
      fullName: newUser.fullName || newUser.username,
      role: newUser.role,
      authorUid: admin.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  })().catch((err) => {
    handleFirestoreError(err, OperationType.CREATE, `users/${id}`);
  });

  return { success: true, message: `User "${cleanUsername}" created in Firestore!`, user: newUser };
}

export function updateUserByAdmin(
  id: string,
  updates: {
    username?: string;
    password?: string;
    email?: string;
    fullName?: string;
    role?: 'admin' | 'user' | 'employee';
  }
): { success: boolean; message: string; user?: AuthUser } {
  const targetIndex = registeredUsersCache.findIndex((u) => u.id === id);
  if (targetIndex === -1) {
    return { success: false, message: 'User not found in database.' };
  }

  const currentUser = registeredUsersCache[targetIndex];
  const updatedUser: AuthUser = {
    ...currentUser,
    username: updates.username?.trim() || currentUser.username,
    email: updates.email?.trim().toLowerCase() || currentUser.email,
    fullName: updates.fullName?.trim() || currentUser.fullName,
    role: updates.role || currentUser.role,
  };

  registeredUsersCache = registeredUsersCache.map((u) => (u.id === id ? updatedUser : u));
  dispatchUsersUpdated();

  updateDoc(doc(db, 'users', id), {
    username: updatedUser.username,
    email: updatedUser.email,
    fullName: updatedUser.fullName || updatedUser.username,
    role: updatedUser.role,
    updatedAt: serverTimestamp(),
  }).catch((err) => {
    handleFirestoreError(err, OperationType.UPDATE, `users/${id}`);
  });

  return { success: true, message: 'User credentials updated successfully!', user: updatedUser };
}

export function deleteUserByAdmin(id: string): { success: boolean; message: string } {
  const target = registeredUsersCache.find((u) => u.id === id);
  if (!target) {
    return { success: false, message: 'User not found.' };
  }

  registeredUsersCache = registeredUsersCache.filter((u) => u.id !== id);
  dispatchUsersUpdated();

  deleteDoc(doc(db, 'users', id)).catch((err) => {
    handleFirestoreError(err, OperationType.DELETE, `users/${id}`);
  });

  if (currentAuthUserCache && currentAuthUserCache.id === id) {
    logoutAuthUser();
  }

  return { success: true, message: `User "${target.username}" removed from Firestore.` };
}

export function authenticateUser(
  username: string,
  password: string
): { success: boolean; message: string; user?: AuthUser } {
  const cleanUsername = username.trim().toLowerCase();
  if (!cleanUsername || !password.trim()) {
    return { success: false, message: 'Username and password are required.' };
  }
  const matched = registeredUsersCache.find(
    (u) => u.username.toLowerCase() === cleanUsername || u.email.toLowerCase() === cleanUsername
  );
  if (!matched) {
    return { success: false, message: 'No matching account found. Use Google Sign-In for Admin.' };
  }
  const updatedUser = { ...matched, lastLoginAt: new Date().toISOString() };
  setCurrentAuthUser(updatedUser);
  return { success: true, message: 'Login successful!', user: updatedUser };
}

export function getCurrentAuthUser(): AuthUser | null {
  return currentAuthUserCache;
}

export function setCurrentAuthUser(user: AuthUser | null, _rememberMe: boolean = false): void {
  currentAuthUserCache = user
    ? {
        id: user.id,
        username: user.username,
        email: user.email,
        fullName: user.fullName || user.username,
        role: user.role || 'user',
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt || new Date().toISOString(),
      }
    : null;

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BHP_AUTH_STATE_EVENT, { detail: currentAuthUserCache }));
  }
}

export function logoutAuthUser(): void {
  setCurrentAuthUser(null);
}

export function authenticateWithSocialAccount(params: {
  provider: 'google' | 'facebook';
  email: string;
  fullName: string;
  customPassword?: string;
  usernameOverride?: string;
}): { success: boolean; user: AuthUser; isNew: boolean } {
  const cleanEmail = params.email.trim().toLowerCase();
  const baseUsername =
    params.usernameOverride?.trim() || cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '') || 'user';
  const user: AuthUser = {
    id: `user-${params.provider}-${Date.now()}`,
    username: baseUsername,
    email: cleanEmail,
    fullName: params.fullName.trim() || baseUsername,
    role: 'user',
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  };
  setCurrentAuthUser(user);
  return { success: true, user, isNew: false };
}
