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
import { hashPasswordClient, verifyPasswordClient } from './clientCrypto';

export const BHP_AUTH_STATE_EVENT = 'bhp_auth_state_changed';
export const BHP_USERS_UPDATED_EVENT = 'bhp_users_database_updated';

const STATIC_USERS_STORAGE_KEY = 'bhp_static_users_v1';
const STATIC_SESSION_STORAGE_KEY = 'bhp_static_session_v1';

interface StaticStoredUser {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: 'admin' | 'user' | 'employee';
  passwordHash: string;
  provider?: 'local' | 'google';
  createdAt: string;
  lastLoginAt?: string;
}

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

function sanitizeStaticUser(u: StaticStoredUser): AuthUser {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    fullName: u.fullName || u.username,
    role: u.role || 'user',
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
    hasPassword: Boolean(u.passwordHash),
  };
}

function readStaticUsersStore(): StaticStoredUser[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(STATIC_USERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((u) => u && u.id && u.username) : [];
  } catch {
    return [];
  }
}

function writeStaticUsersStore(users: StaticStoredUser[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STATIC_USERS_STORAGE_KEY, JSON.stringify(users));
  } catch {
    // ignore storage quota failures
  }
}

function readStaticSessionUserId(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(STATIC_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.userId && typeof parsed.expiresAt === 'number' && parsed.expiresAt > Date.now()) {
      return String(parsed.userId);
    }
    window.localStorage.removeItem(STATIC_SESSION_STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
}

function writeStaticSessionUserId(userId: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (!userId) {
      window.localStorage.removeItem(STATIC_SESSION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        STATIC_SESSION_STORAGE_KEY,
        JSON.stringify({
          userId,
          expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
        })
      );
    }
  } catch {
    // ignore
  }
}

function buildAutoEmail(username: string, existingUsers: StaticStoredUser[]): string {
  const base =
    username
      .toLowerCase()
      .replace(/[^a-z0-9_.-]/g, '')
      .replace(/^[.-]+|[.-]+$/g, '') || 'member';
  let candidate = `${base}@user.bhp.com`;
  let idx = 1;
  while (existingUsers.some((u) => u.email.toLowerCase() === candidate)) {
    candidate = `${base}.${idx}@user.bhp.com`;
    idx += 1;
  }
  return candidate;
}

async function fetchExpressApi(
  url: string,
  init?: RequestInit
): Promise<{ expressAvailable: boolean; ok: boolean; status: number; data: any }> {
  try {
    const res = await fetch(url, init);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const raw = await res.text().catch(() => '');
    const looksHtml = raw.trim().startsWith('<');
    if (res.status === 404 || res.status === 405 || (!ct.includes('application/json') && looksHtml)) {
      return { expressAvailable: false, ok: false, status: res.status, data: null };
    }
    let data: any = null;
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch {
        data = null;
      }
    }
    if (!ct.includes('application/json') && data === null) {
      return { expressAvailable: false, ok: false, status: res.status, data: null };
    }
    return { expressAvailable: true, ok: res.ok, status: res.status, data };
  } catch {
    return { expressAvailable: false, ok: false, status: 0, data: null };
  }
}

export function setAdminSessionToken(token: string | null): void {
  adminSessionToken = token;
}

export function getAdminHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (adminSessionToken) {
    headers['X-Admin-Authorization'] = `Bearer ${adminSessionToken}`;
  }
  return headers;
}

function getUserHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (userSessionToken) {
    headers['Authorization'] = `Bearer ${userSessionToken}`;
  }
  return headers;
}

export async function restoreAuthSession(): Promise<AuthUser | null> {
  try {
    const api = await fetchExpressApi('/api/auth/me', {
      credentials: 'include',
      cache: 'no-store',
      headers: getUserHeaders(),
    });

    if (api.expressAvailable) {
      if (api.ok && api.data?.authenticated && api.data?.user) {
        setCurrentAuthUser(api.data.user);
        return api.data.user;
      }
      setCurrentAuthUser(null);
      return null;
    }

    const staticUid = readStaticSessionUserId();
    if (staticUid) {
      const users = readStaticUsersStore();
      const matched = users.find((u) => u.id === staticUid);
      if (matched) {
        const sanitized = sanitizeStaticUser(matched);
        setCurrentAuthUser(sanitized);
        return sanitized;
      }
      writeStaticSessionUserId(null);
    }

    setCurrentAuthUser(null);
    return null;
  } catch {
    return currentAuthUserCache;
  }
}

export async function syncRegisteredUsersFromFirestore(): Promise<AuthUser[]> {
  try {
    const api = await fetchExpressApi('/api/users', {
      credentials: 'include',
      cache: 'no-store',
      headers: getAdminHeaders(),
    });

    if (api.expressAvailable) {
      if (api.ok && Array.isArray(api.data?.users)) {
        registeredUsersCache = api.data.users;
        dispatchUsersUpdated();
      }
    } else {
      const localUsers = readStaticUsersStore().map(sanitizeStaticUser);
      registeredUsersCache = localUsers;
      dispatchUsersUpdated();
    }

    if (auth.currentUser?.emailVerified) {
      const snap = await getDocs(query(collection(db, 'users'), limit(100))).catch(() => null);
      if (snap && !snap.empty) {
        const merged = new Map<string, AuthUser>(registeredUsersCache.map((u) => [u.id, u]));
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
  if (registeredUsersCache.length === 0) {
    const localUsers = readStaticUsersStore();
    if (localUsers.length > 0) {
      registeredUsersCache = localUsers.map(sanitizeStaticUser);
    }
  }
  return registeredUsersCache;
}

export async function registerUser(
  username: string,
  emailOrUndefined?: string,
  password?: string,
  fullName?: string
): Promise<{ success: boolean; message: string; user?: AuthUser }> {
  const cleanUsername = String(username || '').trim();
  const rawPassword = String(password || '');
  const cleanEmailInput = String(emailOrUndefined || '').trim().toLowerCase();
  const cleanFullName = String(fullName || cleanUsername).trim();

  if (!cleanUsername || cleanUsername.length < 3 || cleanUsername.length > 64) {
    return { success: false, message: 'Username must be between 3 and 64 characters.' };
  }
  if (!rawPassword.trim() || rawPassword.length < 4 || rawPassword.length > 128) {
    return { success: false, message: 'Password must be at least 4 characters long.' };
  }

  try {
    const api = await fetchExpressApi('/api/auth/register', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        username: cleanUsername,
        ...(cleanEmailInput ? { email: cleanEmailInput } : {}),
        password: rawPassword,
        ...(cleanFullName ? { fullName: cleanFullName } : {}),
      }),
    });

    if (api.expressAvailable) {
      if (!api.ok || !api.data?.success || !api.data?.user) {
        return {
          success: false,
          message:
            api.data?.message ||
            api.data?.error ||
            `Unable to create account (HTTP ${api.status}). Please try again.`,
        };
      }
      if (api.data.sessionToken) {
        userSessionToken = api.data.sessionToken;
      }
      setCurrentAuthUser(api.data.user);
      registeredUsersCache = [
        api.data.user,
        ...registeredUsersCache.filter((u) => u.id !== api.data.user.id),
      ];
      dispatchUsersUpdated();
      return {
        success: true,
        message: api.data.message || 'Account created successfully.',
        user: api.data.user,
      };
    }

    // Static-host fallback (e.g. Vercel / Shared App URL without Express backend)
    const users = readStaticUsersStore();
    if (users.some((u) => u.username.toLowerCase() === cleanUsername.toLowerCase())) {
      return { success: false, message: `Username "${cleanUsername}" is already taken.` };
    }
    if (cleanEmailInput && users.some((u) => u.email.toLowerCase() === cleanEmailInput)) {
      return { success: false, message: `Email "${cleanEmailInput}" is already registered.` };
    }

    const finalEmail = cleanEmailInput || buildAutoEmail(cleanUsername, users);
    const nowIso = new Date().toISOString();
    const passwordHash = await hashPasswordClient(rawPassword);
    const newUser: StaticStoredUser = {
      id: `user_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      username: cleanUsername,
      email: finalEmail,
      fullName: cleanFullName || cleanUsername,
      role: 'user',
      passwordHash,
      provider: 'local',
      createdAt: nowIso,
      lastLoginAt: nowIso,
    };

    const nextUsers = [newUser, ...users];
    writeStaticUsersStore(nextUsers);
    writeStaticSessionUserId(newUser.id);

    const sanitized = sanitizeStaticUser(newUser);
    setCurrentAuthUser(sanitized);
    registeredUsersCache = nextUsers.map(sanitizeStaticUser);
    dispatchUsersUpdated();

    return { success: true, message: 'Account created successfully.', user: sanitized };
  } catch {
    return { success: false, message: 'Unable to create account. Please try again.' };
  }
}

export async function createUserByAdmin(params: {
  username: string;
  password: string;
  email?: string;
  fullName?: string;
  role?: 'admin' | 'user' | 'employee';
}): Promise<{ success: boolean; message: string; user?: AuthUser }> {
  const cleanUsername = String(params.username || '').trim();
  const rawPassword = String(params.password || '');
  const cleanEmailInput = String(params.email || '').trim().toLowerCase();
  const cleanFullName = String(params.fullName || cleanUsername).trim();
  const role: 'admin' | 'user' | 'employee' =
    params.role === 'admin' || params.role === 'employee' ? params.role : 'user';

  if (!cleanUsername || cleanUsername.length < 3) {
    return { success: false, message: 'Username must be at least 3 characters long' };
  }
  if (!rawPassword.trim() || rawPassword.length < 4) {
    return { success: false, message: 'Password must be at least 4 characters long' };
  }

  try {
    const api = await fetchExpressApi('/api/users/create', {
      method: 'POST',
      credentials: 'include',
      headers: getAdminHeaders(),
      body: JSON.stringify(params),
    });

    let createdUser: AuthUser;
    if (api.expressAvailable) {
      if (!api.ok || !api.data?.success || !api.data?.user) {
        return {
          success: false,
          message: api.data?.message || api.data?.error || 'Failed to create user.',
        };
      }
      createdUser = api.data.user;
      if (Array.isArray(api.data.users)) {
        registeredUsersCache = api.data.users;
      } else {
        registeredUsersCache = [createdUser, ...registeredUsersCache];
      }
    } else {
      const users = readStaticUsersStore();
      if (users.some((u) => u.username.toLowerCase() === cleanUsername.toLowerCase())) {
        return { success: false, message: `Username "${cleanUsername}" is already in use.` };
      }
      const passwordHash = await hashPasswordClient(rawPassword);
      const newStaticUser: StaticStoredUser = {
        id: `user_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        username: cleanUsername,
        email: cleanEmailInput || buildAutoEmail(cleanUsername, users),
        fullName: cleanFullName || cleanUsername,
        role,
        passwordHash,
        provider: 'local',
        createdAt: new Date().toISOString(),
      };
      const nextUsers = [newStaticUser, ...users];
      writeStaticUsersStore(nextUsers);
      createdUser = sanitizeStaticUser(newStaticUser);
      registeredUsersCache = nextUsers.map(sanitizeStaticUser);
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
      message: `User "${createdUser.username}" created successfully!`,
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
    const api = await fetchExpressApi(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      credentials: 'include',
      headers: getAdminHeaders(),
      body: JSON.stringify(updates),
    });

    let updatedUser: AuthUser;
    if (api.expressAvailable) {
      if (!api.ok || !api.data?.success || !api.data?.user) {
        return {
          success: false,
          message: api.data?.message || api.data?.error || 'Failed to update user.',
        };
      }
      updatedUser = api.data.user;
      if (Array.isArray(api.data.users)) {
        registeredUsersCache = api.data.users;
      } else {
        registeredUsersCache = registeredUsersCache.map((u) => (u.id === id ? updatedUser : u));
      }
    } else {
      const users = readStaticUsersStore();
      const idx = users.findIndex((u) => u.id === id);
      if (idx === -1) {
        return { success: false, message: 'User not found in database.' };
      }
      const existing = users[idx];
      const nextUsername = String(updates.username || '').trim() || existing.username;
      const nextEmail = String(updates.email || '').trim().toLowerCase() || existing.email;
      const nextFullName = String(updates.fullName || '').trim() || existing.fullName;
      const nextRole = updates.role || existing.role;
      const nextPasswordRaw = String(updates.password || '');

      if (nextPasswordRaw.length > 0 && (!nextPasswordRaw.trim() || nextPasswordRaw.length < 4)) {
        return { success: false, message: 'Password must be at least 4 characters long' };
      }
      if (users.some((u) => u.id !== id && u.username.toLowerCase() === nextUsername.toLowerCase())) {
        return { success: false, message: `Username "${nextUsername}" is already in use.` };
      }

      const nextHash = nextPasswordRaw
        ? await hashPasswordClient(nextPasswordRaw)
        : existing.passwordHash;
      const nextStaticUser: StaticStoredUser = {
        ...existing,
        username: nextUsername,
        email: nextEmail,
        fullName: nextFullName,
        role: nextRole,
        passwordHash: nextHash,
      };
      const nextUsers = users.map((u) => (u.id === id ? nextStaticUser : u));
      writeStaticUsersStore(nextUsers);
      updatedUser = sanitizeStaticUser(nextStaticUser);
      registeredUsersCache = nextUsers.map(sanitizeStaticUser);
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
      message: 'User credentials updated successfully!',
      user: updatedUser,
    };
  } catch {
    return { success: false, message: 'Network error while updating user.' };
  }
}

export async function deleteUserByAdmin(id: string): Promise<{ success: boolean; message: string }> {
  try {
    const api = await fetchExpressApi(`/api/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: getAdminHeaders(),
    });

    if (api.expressAvailable) {
      if (!api.ok || !api.data?.success) {
        return {
          success: false,
          message: api.data?.message || api.data?.error || 'Failed to remove user.',
        };
      }
      if (Array.isArray(api.data.users)) {
        registeredUsersCache = api.data.users;
      } else {
        registeredUsersCache = registeredUsersCache.filter((u) => u.id !== id);
      }
    } else {
      const users = readStaticUsersStore();
      const target = users.find((u) => u.id === id);
      if (!target) {
        return { success: false, message: 'User not found.' };
      }
      const nextUsers = users.filter((u) => u.id !== id);
      writeStaticUsersStore(nextUsers);
      registeredUsersCache = nextUsers.map(sanitizeStaticUser);
      if (readStaticSessionUserId() === id) {
        writeStaticSessionUserId(null);
      }
    }

    dispatchUsersUpdated();

    if (auth.currentUser?.emailVerified) {
      deleteDoc(doc(db, 'users', id)).catch(() => {});
    }

    if (currentAuthUserCache && currentAuthUserCache.id === id) {
      await logoutAuthUser();
    }

    return { success: true, message: api.data?.message || 'User removed successfully.' };
  } catch {
    return { success: false, message: 'Network error while deleting user.' };
  }
}

export async function authenticateUser(
  username: string,
  password: string
): Promise<{ success: boolean; message: string; user?: AuthUser }> {
  const cleanIdentifier = String(username || '').trim().toLowerCase();
  const rawPassword = String(password || '');
  if (!cleanIdentifier || !rawPassword.trim()) {
    return { success: false, message: 'Username and password are required.' };
  }

  try {
    const api = await fetchExpressApi('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ username: username.trim(), password: rawPassword }),
    });

    if (api.expressAvailable) {
      if (!api.ok || !api.data?.success || !api.data?.user) {
        return {
          success: false,
          message: api.data?.message || api.data?.error || 'Invalid username/email or password.',
        };
      }
      if (api.data.sessionToken) {
        userSessionToken = api.data.sessionToken;
      }
      setCurrentAuthUser(api.data.user);
      return {
        success: true,
        message: api.data.message || 'Login successful!',
        user: api.data.user,
      };
    }

    // Static-host fallback
    const users = readStaticUsersStore();
    const matched = users.find(
      (u) => u.username.toLowerCase() === cleanIdentifier || u.email.toLowerCase() === cleanIdentifier
    );
    if (!matched || !(await verifyPasswordClient(rawPassword, matched.passwordHash))) {
      return { success: false, message: 'Invalid username/email or password.' };
    }

    matched.lastLoginAt = new Date().toISOString();
    writeStaticUsersStore(users);
    writeStaticSessionUserId(matched.id);

    const sanitized = sanitizeStaticUser(matched);
    setCurrentAuthUser(sanitized);
    return { success: true, message: 'Login successful!', user: sanitized };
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
  writeStaticSessionUserId(null);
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
  const cleanEmail = String(params.email || '').trim().toLowerCase();
  const customPassword = String(params.customPassword || '').trim();
  const cleanFullName = String(params.fullName || '').trim();
  if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length < 5) {
    return { success: false, message: 'Please enter a valid Google email address.' };
  }

  try {
    const api = await fetchExpressApi('/api/auth/social', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(params),
    });

    if (api.expressAvailable) {
      if (!api.ok || !api.data?.success || !api.data?.user) {
        return {
          success: false,
          message: api.data?.message || api.data?.error || 'Unable to sign in with Google account.',
        };
      }
      if (api.data.sessionToken) {
        userSessionToken = api.data.sessionToken;
      }
      setCurrentAuthUser(api.data.user);
      return { success: true, user: api.data.user, isNew: Boolean(api.data.isNew) };
    }

    // Static-host fallback
    const users = readStaticUsersStore();
    const existing = users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (existing) {
      if (!customPassword || !(await verifyPasswordClient(customPassword, existing.passwordHash))) {
        return {
          success: false,
          message: 'An account with this email already exists. Please enter its password.',
        };
      }
      existing.lastLoginAt = new Date().toISOString();
      writeStaticUsersStore(users);
      writeStaticSessionUserId(existing.id);
      const sanitized = sanitizeStaticUser(existing);
      setCurrentAuthUser(sanitized);
      return { success: true, user: sanitized, isNew: false };
    }

    const rawBase = cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '') || 'user';
    let candidateUsername = rawBase;
    let suffix = 1;
    while (users.some((u) => u.username.toLowerCase() === candidateUsername.toLowerCase())) {
      candidateUsername = `${rawBase}${suffix}`;
      suffix += 1;
    }

    const effectivePassword =
      customPassword.length >= 4
        ? customPassword
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const nowIso = new Date().toISOString();
    const newUser: StaticStoredUser = {
      id: `user_google_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      username: candidateUsername,
      email: cleanEmail,
      fullName: cleanFullName || candidateUsername,
      role: 'user',
      passwordHash: await hashPasswordClient(effectivePassword),
      provider: 'google',
      createdAt: nowIso,
      lastLoginAt: nowIso,
    };
    const nextUsers = [newUser, ...users];
    writeStaticUsersStore(nextUsers);
    writeStaticSessionUserId(newUser.id);

    const sanitized = sanitizeStaticUser(newUser);
    registeredUsersCache = nextUsers.map(sanitizeStaticUser);
    dispatchUsersUpdated();
    setCurrentAuthUser(sanitized);
    return { success: true, user: sanitized, isNew: true };
  } catch {
    return { success: false, message: 'Network error during Google sign in.' };
  }
}

export async function authenticateWithFirebaseGoogle(
  idToken: string
): Promise<{ success: boolean; message?: string; user?: AuthUser }> {
  try {
    const api = await fetchExpressApi('/api/auth/firebase-google', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ idToken }),
    });

    if (api.expressAvailable) {
      if (!api.ok || !api.data?.success || !api.data?.user) {
        return {
          success: false,
          message: api.data?.message || api.data?.error || 'Google verification failed.',
        };
      }
      if (api.data.sessionToken) {
        userSessionToken = api.data.sessionToken;
      }
      setCurrentAuthUser(api.data.user);
      return { success: true, user: api.data.user };
    }

    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.email || !fbUser.emailVerified) {
      return { success: false, message: 'Verified Google Sign-In is required.' };
    }

    const cleanEmail = fbUser.email.toLowerCase();
    const users = readStaticUsersStore();
    let matched = users.find((u) => u.email.toLowerCase() === cleanEmail);
    const nowIso = new Date().toISOString();

    if (!matched) {
      const rawBase = cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '') || 'user';
      let candidateUsername = rawBase;
      let suffix = 1;
      while (users.some((u) => u.username.toLowerCase() === candidateUsername.toLowerCase())) {
        candidateUsername = `${rawBase}${suffix}`;
        suffix += 1;
      }
      matched = {
        id: `user_g_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        username: candidateUsername,
        email: cleanEmail,
        fullName: fbUser.displayName || candidateUsername,
        role: 'user',
        passwordHash: await hashPasswordClient(
          `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
        ),
        provider: 'google',
        createdAt: nowIso,
        lastLoginAt: nowIso,
      };
      users.unshift(matched);
    } else {
      matched.lastLoginAt = nowIso;
    }

    writeStaticUsersStore(users);
    writeStaticSessionUserId(matched.id);

    const sanitized = sanitizeStaticUser(matched);
    registeredUsersCache = users.map(sanitizeStaticUser);
    dispatchUsersUpdated();
    setCurrentAuthUser(sanitized);
    return { success: true, user: sanitized };
  } catch {
    return { success: false, message: 'Network error verifying Google sign-in.' };
  }
}
