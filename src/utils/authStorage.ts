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
let userSessionToken: string | null = null;
let adminSessionToken: string | null = null;

function dispatchUsersUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BHP_USERS_UPDATED_EVENT, { detail: registeredUsersCache }));
  }
}

function dispatchAuthChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(BHP_AUTH_STATE_EVENT, { detail: currentAuthUserCache }));
  }
}

export function setAdminSessionToken(token: string | null): void {
  adminSessionToken = token;
}

export function getAdminHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (adminSessionToken) {
    headers['X-Admin-Authorization'] = `Bearer ${adminSessionToken}`;
  }
  return headers;
}

function getUserHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (userSessionToken) {
    headers['Authorization'] = `Bearer ${userSessionToken}`;
  }
  return headers;
}

export async function restoreAuthSession(): Promise<AuthUser | null> {
  try {
    const res = await fetch('/api/auth/me', {
      credentials: 'include',
      cache: 'no-store',
      headers: getUserHeaders(),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && ct.includes('application/json')) {
      const data = await res.json().catch(() => null);
      if (data?.authenticated && data?.user) {
        setCurrentAuthUser(data.user);
        return data.user;
      }
    }
    setCurrentAuthUser(null);
    return null;
  } catch {
    return currentAuthUserCache;
  }
}

export async function syncRegisteredUsersFromFirestore(): Promise<AuthUser[]> {
  try {
    const res = await fetch('/api/users', {
      credentials: 'include',
      cache: 'no-store',
      headers: getAdminHeaders(),
    }).catch(() => null);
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

async function parseApiJson(res: Response): Promise<any> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  const raw = await res.text().catch(() => '');
  if (!raw) return null;
  if (!ct.includes('application/json') && raw.trim().startsWith('<')) {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function registerUser(
  username: string,
  emailOrUndefined?: string,
  password?: string,
  fullName?: string
): Promise<{ success: boolean; message: string; user?: AuthUser }> {
  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        username: username.trim(),
        ...(emailOrUndefined?.trim() ? { email: emailOrUndefined.trim() } : {}),
        password,
        ...(fullName?.trim() ? { fullName: fullName.trim() } : {}),
      }),
    });
    const data = await parseApiJson(res);
    if (!res.ok || !data?.success || !data?.user) {
      return {
        success: false,
        message:
          data?.message ||
          data?.error ||
          (res.status === 404 || res.status === 405
            ? 'Registration API endpoint is unavailable on this server.'
            : `Unable to create account (HTTP ${res.status}). Please try again.`),
      };
    }

    if (data.sessionToken) {
      userSessionToken = data.sessionToken;
    }
    setCurrentAuthUser(data.user);
    registeredUsersCache = [data.user, ...registeredUsersCache.filter((u) => u.id !== data.user.id)];
    dispatchUsersUpdated();
    return { success: true, message: data.message || 'Account created successfully.', user: data.user };
  } catch {
    return { success: false, message: 'Network error while creating account.' };
  }
}

export async function createUserByAdmin(params: {
  username: string;
  password: string;
  email?: string;
  fullName?: string;
  role?: 'admin' | 'user' | 'employee';
}): Promise<{ success: boolean; message: string; user?: AuthUser }> {
  try {
    const res = await fetch('/api/users/create', {
      method: 'POST',
      credentials: 'include',
      headers: getAdminHeaders(),
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data?.user) {
      return {
        success: false,
        message: data?.message || 'Failed to create user.',
      };
    }

    const createdUser: AuthUser = data.user;
    if (Array.isArray(data.users)) {
      registeredUsersCache = data.users;
    } else {
      registeredUsersCache = [createdUser, ...registeredUsersCache];
    }
    dispatchUsersUpdated();

    if (auth.currentUser?.emailVerified) {
      const admin = auth.currentUser;
      ensureAdminLockClaimed(admin)
        .then(() =>
          setDoc(doc(db, 'users', createdUser.id), {
            id: createdUser.id,
            username: createdUser.username,
            email: createdUser.email,
            fullName: createdUser.fullName || createdUser.username,
            role: createdUser.role || 'user',
            authorUid: admin.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        )
        .catch(() => {});
    }

    return {
      success: true,
      message: data.message || `User "${createdUser.username}" created successfully!`,
      user: createdUser,
    };
  } catch {
    return { success: false, message: 'Network error while creating user.' };
  }
}

export async function updateUserByAdmin(
  id: string,
  updates: {
    username?: string;
    password?: string;
    email?: string;
    fullName?: string;
    role?: 'admin' | 'user' | 'employee';
  }
): Promise<{ success: boolean; message: string; user?: AuthUser }> {
  try {
    const res = await fetch(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      credentials: 'include',
      headers: getAdminHeaders(),
      body: JSON.stringify(updates),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data?.user) {
      return {
        success: false,
        message: data?.message || 'Failed to update user.',
      };
    }

    const updatedUser: AuthUser = data.user;
    if (Array.isArray(data.users)) {
      registeredUsersCache = data.users;
    } else {
      registeredUsersCache = registeredUsersCache.map((u) => (u.id === id ? updatedUser : u));
    }
    dispatchUsersUpdated();

    if (auth.currentUser?.emailVerified) {
      updateDoc(doc(db, 'users', id), {
        username: updatedUser.username,
        email: updatedUser.email,
        fullName: updatedUser.fullName || updatedUser.username,
        role: updatedUser.role || 'user',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }

    return {
      success: true,
      message: data.message || 'User credentials updated successfully!',
      user: updatedUser,
    };
  } catch {
    return { success: false, message: 'Network error while updating user.' };
  }
}

export async function deleteUserByAdmin(id: string): Promise<{ success: boolean; message: string }> {
  try {
    const res = await fetch(`/api/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: getAdminHeaders(),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success) {
      return {
        success: false,
        message: data?.message || 'Failed to remove user.',
      };
    }

    if (Array.isArray(data.users)) {
      registeredUsersCache = data.users;
    } else {
      registeredUsersCache = registeredUsersCache.filter((u) => u.id !== id);
    }
    dispatchUsersUpdated();

    if (auth.currentUser?.emailVerified) {
      deleteDoc(doc(db, 'users', id)).catch(() => {});
    }

    if (currentAuthUserCache && currentAuthUserCache.id === id) {
      await logoutAuthUser();
    }

    return { success: true, message: data.message || 'User removed successfully.' };
  } catch {
    return { success: false, message: 'Network error while deleting user.' };
  }
}

export async function authenticateUser(
  username: string,
  password: string
): Promise<{ success: boolean; message: string; user?: AuthUser }> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ username: username.trim(), password }),
    });
    const data = await parseApiJson(res);
    if (!res.ok || !data?.success || !data?.user) {
      return {
        success: false,
        message: data?.message || data?.error || 'Invalid username/email or password.',
      };
    }
    if (data.sessionToken) {
      userSessionToken = data.sessionToken;
    }
    setCurrentAuthUser(data.user);
    return { success: true, message: data.message || 'Login successful!', user: data.user };
  } catch {
    return { success: false, message: 'Network error while signing in.' };
  }
}

export function getCurrentAuthUser(): AuthUser | null {
  return currentAuthUserCache;
}

export function setCurrentAuthUser(user: AuthUser | null): void {
  currentAuthUserCache = user
    ? {
        id: user.id,
        username: user.username,
        email: user.email,
        fullName: user.fullName || user.username,
        role: user.role || 'user',
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt || new Date().toISOString(),
        hasPassword: user.hasPassword,
      }
    : null;

  dispatchAuthChanged();
}

export async function logoutAuthUser(): Promise<void> {
  const token = userSessionToken;
  userSessionToken = null;
  setCurrentAuthUser(null);
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  } catch {
    // ignore network cleanup errors
  }
}

export async function authenticateWithSocialAccount(params: {
  provider: 'google' | 'facebook';
  email: string;
  fullName: string;
  customPassword?: string;
}): Promise<{ success: boolean; message?: string; user?: AuthUser; isNew?: boolean }> {
  try {
    const res = await fetch('/api/auth/social', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data?.user) {
      return {
        success: false,
        message: data?.message || 'Unable to sign in with Google account.',
      };
    }
    if (data.sessionToken) {
      userSessionToken = data.sessionToken;
    }
    setCurrentAuthUser(data.user);
    return { success: true, user: data.user, isNew: Boolean(data.isNew) };
  } catch {
    return { success: false, message: 'Network error during Google sign in.' };
  }
}

export async function authenticateWithFirebaseGoogle(
  idToken: string
): Promise<{ success: boolean; message?: string; user?: AuthUser }> {
  try {
    const res = await fetch('/api/auth/firebase-google', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data?.user) {
      return {
        success: false,
        message: data?.message || 'Google verification failed.',
      };
    }
    if (data.sessionToken) {
      userSessionToken = data.sessionToken;
    }
    setCurrentAuthUser(data.user);
    return { success: true, user: data.user };
  } catch {
    return { success: false, message: 'Network error verifying Google sign-in.' };
  }
}
