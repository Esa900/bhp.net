import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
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

function persistUsersToServer(users: AuthUser[]) {
  fetch('/api/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ users }),
  }).catch(console.error);
}

export async function syncRegisteredUsersFromFirestore(): Promise<AuthUser[]> {
  try {
    const res = await fetch('/api/users', { cache: 'no-store' }).catch(() => null);
    const ct = res ? (res.headers.get('content-type') || '').toLowerCase() : '';
    if (res && res.ok && ct.includes('application/json')) {
      const payload = await res.json().catch(() => null);
      if (Array.isArray(payload?.users)) {
        registeredUsersCache = payload.users;
        dispatchUsersUpdated();
      }
    }

    if (auth.currentUser?.emailVerified) {
      const snap = await getDocs(query(collection(db, 'users'), limit(100))).catch(() => null);
      if (snap && !snap.empty) {
        const merged = new Map<string, AuthUser>(
          registeredUsersCache.map((u) => [u.id, u])
        );
        snap.docs.forEach((d) => {
          const data = d.data();
          const id = data.id || d.id;
          if (!merged.has(id)) {
            merged.set(id, {
              id,
              username: data.username || '',
              email: data.email || '',
              fullName: data.fullName || data.username || '',
              role: data.role || 'user',
              createdAt:
                typeof data.createdAt?.toDate === 'function'
                  ? data.createdAt.toDate().toISOString()
                  : new Date().toISOString(),
            });
          }
        });
        registeredUsersCache = Array.from(merged.values());
        dispatchUsersUpdated();
      }
    }
  } catch (err) {
    console.warn('Users sync notice:', err);
  }
  return registeredUsersCache;
}

export function getRegisteredUsers(): AuthUser[] {
  return registeredUsersCache;
}

export function saveRegisteredUsers(users: AuthUser[]): void {
  registeredUsersCache = users;
  dispatchUsersUpdated();
  persistUsersToServer(users);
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
    password: cleanPassword,
    role: 'user',
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  };

  registeredUsersCache = [newUser, ...registeredUsersCache];
  dispatchUsersUpdated();
  persistUsersToServer(registeredUsersCache);
  return { success: true, message: 'Account created successfully.', user: newUser };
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
    password: params.password,
    role: params.role || 'user',
    createdAt: new Date().toISOString(),
  };

  registeredUsersCache = [newUser, ...registeredUsersCache];
  dispatchUsersUpdated();
  persistUsersToServer(registeredUsersCache);

  if (auth.currentUser?.emailVerified) {
    const admin = auth.currentUser;
    ensureAdminLockClaimed(admin)
      .then(() =>
        setDoc(doc(db, 'users', id), {
          id,
          username: newUser.username,
          email: newUser.email,
          fullName: newUser.fullName || newUser.username,
          role: newUser.role,
          authorUid: admin.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      )
      .catch(() => {});
  }

  return { success: true, message: `User "${cleanUsername}" created successfully!`, user: newUser };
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
    password: updates.password?.trim() ? updates.password.trim() : currentUser.password,
    email: updates.email?.trim().toLowerCase() || currentUser.email,
    fullName: updates.fullName?.trim() || currentUser.fullName,
    role: updates.role || currentUser.role,
  };

  registeredUsersCache = registeredUsersCache.map((u) => (u.id === id ? updatedUser : u));
  dispatchUsersUpdated();
  persistUsersToServer(registeredUsersCache);

  if (auth.currentUser?.emailVerified) {
    updateDoc(doc(db, 'users', id), {
      username: updatedUser.username,
      email: updatedUser.email,
      fullName: updatedUser.fullName || updatedUser.username,
      role: updatedUser.role,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

  return { success: true, message: 'User credentials updated successfully!', user: updatedUser };
}

export function deleteUserByAdmin(id: string): { success: boolean; message: string } {
  const target = registeredUsersCache.find((u) => u.id === id);
  if (!target) {
    return { success: false, message: 'User not found.' };
  }

  registeredUsersCache = registeredUsersCache.filter((u) => u.id !== id);
  dispatchUsersUpdated();
  persistUsersToServer(registeredUsersCache);

  if (auth.currentUser?.emailVerified) {
    deleteDoc(doc(db, 'users', id)).catch(() => {});
  }

  if (currentAuthUserCache && currentAuthUserCache.id === id) {
    logoutAuthUser();
  }

  return { success: true, message: `User "${target.username}" removed successfully.` };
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
    return { success: false, message: 'No matching account found.' };
  }
  if (matched.password && matched.password !== password) {
    return { success: false, message: 'Incorrect password.' };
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
