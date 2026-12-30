import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProd = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;

// Persistent Server Data Directory
const DATA_DIR = path.resolve(__dirname, 'server-data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const POSTS_FILE = path.join(DATA_DIR, 'posts.json');
const CANADA_DOCS_FILE = path.join(DATA_DIR, 'canada_documents.json');
const MENU_ITEMS_FILE = path.join(DATA_DIR, 'menu_items.json');
const CANADA_MENU_ITEMS_FILE = path.join(DATA_DIR, 'canada_menu_items.json');
const JOB_CATEGORIES_FILE = path.join(DATA_DIR, 'job_categories.json');
const JOB_REQUIREMENTS_FILE = path.join(DATA_DIR, 'job_requirements.json');
const JOB_APPLICATIONS_FILE = path.join(DATA_DIR, 'job_applications.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const ADMIN_AUTH_FILE = path.join(DATA_DIR, 'admin_auth.json');
const APP_CONFIG_FILE = path.join(DATA_DIR, 'app_config.json');
const DELETED_IDS_FILE = path.join(DATA_DIR, 'deleted_ids.json');

const USER_COOKIE_NAME = 'gn_session';
const ADMIN_COOKIE_NAME = 'gn_admin_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const INITIAL_ADMIN_HASH =
  'scrypt$cc9a7230676353d65e41a5378b83358e$f3cd73385e75fbd2b49ca4f415f436b02565e12f77a1332306a7060463b01dc100b06b91abb88adf0c0291d108cd10510a4cbba6fe272edf2bf90f3ee5d704ac';

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password: string, storedHash?: string): boolean {
  if (!password || !storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const result: Record<string, string> = {};
  if (!header) return result;
  header.split(';').forEach((part) => {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) return;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  });
  return result;
}

function buildCookieString(req: Request, name: string, value: string, maxAgeSeconds: number): string {
  const protoHeader = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const isHttps = req.secure || protoHeader.includes('https');
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function setAuthCookie(req: Request, res: Response, name: string, token: string, maxAgeSeconds = 604800) {
  res.append('Set-Cookie', buildCookieString(req, name, token, maxAgeSeconds));
}

function clearAuthCookie(req: Request, res: Response, name: string) {
  res.append('Set-Cookie', buildCookieString(req, name, '', 0));
}

function isSameOriginSafe(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!rawHost) return true;
  try {
    const parsed = new URL(origin);
    const originHost = parsed.host.toLowerCase();
    if (originHost === rawHost) return true;

    const originHostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const targetHostname = rawHost.split(':')[0].replace(/^www\./, '');
    if (originHostname && targetHostname && originHostname === targetHostname) {
      return true;
    }

    if (
      (originHostname === 'localhost' || originHostname === '127.0.0.1') &&
      (targetHostname === 'localhost' || targetHostname === '127.0.0.1')
    ) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

interface StoredUser {
  id: string;
  username: string;
  email: string;
  fullName?: string;
  role: 'admin' | 'user' | 'employee';
  passwordHash: string;
  provider?: 'local' | 'google';
  createdAt: string;
  lastLoginAt?: string;
}

interface SessionRecord {
  tokenHash: string;
  kind: 'user' | 'admin';
  userId: string;
  role: string;
  expiresAt: number;
  createdAt: number;
}

function sanitizeUser(u: StoredUser) {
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

function loadUsersStore(): StoredUser[] {
  const raw = readJsonFile<any[]>(USERS_FILE, []);
  let migrated = false;
  const normalized: StoredUser[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || !item.id || !item.username) continue;
    let passwordHash = typeof item.passwordHash === 'string' ? item.passwordHash : '';
    if (!passwordHash && typeof item.password === 'string' && item.password.length > 0) {
      passwordHash = hashPassword(item.password);
      migrated = true;
    }
    if (!passwordHash) {
      passwordHash = hashPassword(crypto.randomBytes(16).toString('hex'));
      migrated = true;
    }
    if ('password' in item) {
      migrated = true;
    }
    normalized.push({
      id: String(item.id),
      username: String(item.username),
      email: String(item.email || `${String(item.username).toLowerCase()}@portal.local`).toLowerCase(),
      fullName: String(item.fullName || item.username),
      role: item.role === 'admin' || item.role === 'employee' ? item.role : 'user',
      passwordHash,
      provider: item.provider === 'google' ? 'google' : 'local',
      createdAt: item.createdAt || new Date().toISOString(),
      lastLoginAt: item.lastLoginAt,
    });
  }
  if (migrated) {
    writeJsonFile(USERS_FILE, normalized);
  }
  return normalized;
}

function loadSessionsStore(): SessionRecord[] {
  const now = Date.now();
  const raw = readJsonFile<SessionRecord[]>(SESSIONS_FILE, []);
  const active = (Array.isArray(raw) ? raw : []).filter(
    (s) => s && typeof s.tokenHash === 'string' && typeof s.expiresAt === 'number' && s.expiresAt > now
  );
  if (active.length !== (Array.isArray(raw) ? raw.length : 0)) {
    writeJsonFile(SESSIONS_FILE, active);
  }
  return active;
}

function createServerSession(kind: 'user' | 'admin', userId: string, role: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const sessions = loadSessionsStore();
  sessions.push({
    tokenHash: sha256Hex(token),
    kind,
    userId,
    role,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  writeJsonFile(SESSIONS_FILE, sessions.slice(-500));
  return token;
}

function extractRawToken(req: Request, kind: 'user' | 'admin'): string {
  if (kind === 'admin') {
    const adminHeader = String(req.headers['x-admin-authorization'] || '');
    if (adminHeader.toLowerCase().startsWith('bearer ')) {
      return adminHeader.slice(7).trim();
    }
    const cookies = parseCookies(req);
    return cookies[ADMIN_COOKIE_NAME] || '';
  }
  const authHeader = String(req.headers.authorization || '');
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req);
  return cookies[USER_COOKIE_NAME] || '';
}

function getActiveSession(req: Request, kind: 'user' | 'admin'): SessionRecord | null {
  const token = extractRawToken(req, kind);
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  const sessions = loadSessionsStore();
  return sessions.find((s) => s.kind === kind && s.tokenHash === tokenHash && s.expiresAt > Date.now()) || null;
}

function revokeToken(req: Request, kind: 'user' | 'admin') {
  const token = extractRawToken(req, kind);
  if (!token) return;
  const tokenHash = sha256Hex(token);
  const sessions = loadSessionsStore();
  const next = sessions.filter((s) => !(s.kind === kind && s.tokenHash === tokenHash));
  if (next.length !== sessions.length) {
    writeJsonFile(SESSIONS_FILE, next);
  }
}

function revokeAllUserSessions(userId: string) {
  const sessions = loadSessionsStore();
  const next = sessions.filter((s) => !(s.kind === 'user' && s.userId === userId));
  if (next.length !== sessions.length) {
    writeJsonFile(SESSIONS_FILE, next);
  }
}

function loadFirebaseAppletConfig(): { apiKey?: string; projectId?: string; firestoreDatabaseId?: string } {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    }
  } catch {
    // ignore
  }
  return {};
}

async function verifyFirebaseIdToken(idToken: string): Promise<{ uid: string; email: string; emailVerified: boolean; displayName: string } | null> {
  if (!idToken) return null;
  const fbCfg = loadFirebaseAppletConfig();
  const apiKey = process.env.FIREBASE_WEB_API_KEY || fbCfg.apiKey;
  if (!apiKey) return null;
  try {
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const fbUser = Array.isArray(data?.users) ? data.users[0] : null;
    if (!fbUser || !fbUser.localId || !fbUser.email) return null;
    return {
      uid: String(fbUser.localId),
      email: String(fbUser.email).toLowerCase(),
      emailVerified: Boolean(fbUser.emailVerified),
      displayName: String(fbUser.displayName || fbUser.email.split('@')[0]),
    };
  } catch {
    return null;
  }
}

async function verifyFirebaseAdminDocExists(uid: string, idToken: string): Promise<boolean> {
  const fbCfg = loadFirebaseAppletConfig();
  const projectId = fbCfg.projectId;
  const dbId = fbCfg.firestoreDatabaseId || '(default)';
  if (!projectId || !uid || !idToken) return false;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/admins/${encodeURIComponent(uid)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    return res.ok;
  } catch {
    return false;
  }
}

function getAdminPasswordHash(): string {
  const envPass = process.env.ADMIN_PANEL_PASSWORD;
  if (envPass && envPass.trim()) {
    return hashPassword(envPass.trim());
  }
  const stored = readJsonFile<{ passwordHash?: string }>(ADMIN_AUTH_FILE, {});
  if (stored?.passwordHash && stored.passwordHash.startsWith('scrypt$')) {
    return stored.passwordHash;
  }
  writeJsonFile(ADMIN_AUTH_FILE, { passwordHash: INITIAL_ADMIN_HASH, updatedAt: new Date().toISOString() });
  return INITIAL_ADMIN_HASH;
}

interface DeletedIdsStore {
  posts: string[];
  canada: string[];
  attachments: string[];
}

function getDeletedIds(): DeletedIdsStore {
  const data = readJsonFile<DeletedIdsStore>(DELETED_IDS_FILE, { posts: [], canada: [], attachments: [] });
  return {
    posts: Array.isArray(data?.posts) ? data.posts : [],
    canada: Array.isArray(data?.canada) ? data.canada : [],
    attachments: Array.isArray(data?.attachments) ? data.attachments : [],
  };
}

function recordDeletedIds(type: 'posts' | 'canada' | 'attachments', ids: string[]) {
  if (!ids || ids.length === 0) return;
  const current = getDeletedIds();
  const nextSet = new Set([...current[type], ...ids.filter(Boolean)]);
  current[type] = Array.from(nextSet).slice(-5000);
  writeJsonFile(DELETED_IDS_FILE, current);
}

function clearDeletedId(type: 'posts' | 'canada' | 'attachments', id?: string) {
  if (!id) return;
  const current = getDeletedIds();
  if (current[type].includes(id)) {
    current[type] = current[type].filter((item) => item !== id);
    writeJsonFile(DELETED_IDS_FILE, current);
  }
}

function filterOutDeleted<T extends { id?: string }>(list: T[] = [], deletedList: string[] = []): T[] {
  if (!Array.isArray(list)) return [];
  if (!Array.isArray(deletedList) || deletedList.length === 0) return list;
  const delSet = new Set(deletedList);
  return list.filter((item) => item && (!item.id || !delSet.has(item.id)));
}

function getAttachmentSignatureKeys(att: any): string[] {
  if (!att) return [];
  const keys: string[] = [];
  if (att.id) keys.push(String(att.id).toLowerCase());
  const name = String(att.name || '').trim().toLowerCase();
  const sec = String(att.sectionTag || '').trim().toLowerCase();
  if (name) keys.push(`${sec}::${name}`);
  return keys;
}

function removeDeletedAttachmentsFromList(list: any[] = [], deletedAttachments: string[]): any[] {
  if (!Array.isArray(list) || deletedAttachments.length === 0) return Array.isArray(list) ? list : [];
  const delSet = new Set(deletedAttachments.map((k) => k.toLowerCase()));
  return list.filter((att) => !getAttachmentSignatureKeys(att).some((k) => delSet.has(k)));
}

function propagateRemovedAttachmentsAcrossClient(
  removedAtts: any[],
  sourceRec: any
) {
  if (!removedAtts || removedAtts.length === 0 || !sourceRec) return;

  const removedKeys = new Set<string>();
  const removedUrls = new Set<string>();
  removedAtts.forEach((att) => {
    getAttachmentSignatureKeys(att).forEach((k) => removedKeys.add(k));
    if (att?.dataUrl && att.dataUrl !== '#') {
      removedUrls.add(String(att.dataUrl));
    }
  });

  if (removedKeys.size === 0) return;
  recordDeletedIds('attachments', Array.from(removedKeys));

  const sourceRefs = new Set(
    [sourceRec.refNumber, sourceRec.tinOrRef, sourceRec.referenceNo, sourceRec.idNumber]
      .map((v) => String(v || '').toLowerCase().replace(/[-\s_./#:]/g, ''))
      .filter((v) => v.length >= 4)
  );
  const sourcePass = String(sourceRec.passportNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
  const sourceName = String(sourceRec.candidateName || '').toLowerCase().replace(/[-\s_./#:]/g, '');

  const isSameClient = (rec: any) => {
    if (!rec) return false;
    const recRefs = [rec.refNumber, rec.tinOrRef, rec.referenceNo, rec.idNumber]
      .map((v) => String(v || '').toLowerCase().replace(/[-\s_./#:]/g, ''))
      .filter((v) => v.length >= 4);
    if (recRefs.some((r) => sourceRefs.has(r))) return true;
    const recPass = String(rec.passportNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
    const recName = String(rec.candidateName || '').toLowerCase().replace(/[-\s_./#:]/g, '');
    if (sourcePass && recPass && sourcePass === recPass) {
      if (!sourceName || !recName || sourceName === recName) return true;
    }
    if (sourceName && sourceName.length >= 5 && recName === sourceName) return true;
    return false;
  };

  const filterAtt = (att: any) => !getAttachmentSignatureKeys(att).some((k) => removedKeys.has(k));

  // Sync removal to linked Canada documents
  try {
    const caDocs = readJsonFile<any[]>(CANADA_DOCS_FILE, []);
    let changed = false;
    const updatedCa = caDocs.map((c) => {
      if (!isSameClient(c)) return c;
      const before = Array.isArray(c.attachedDocuments) ? c.attachedDocuments : [];
      const after = before.filter(filterAtt);
      let nextFileUrl = c.documentFileUrl;
      let nextFileName = c.documentFileName;
      if (nextFileUrl && removedUrls.has(nextFileUrl)) {
        nextFileUrl = after[0]?.dataUrl || '';
        nextFileName = after[0]?.name || '';
        changed = true;
      }
      if (after.length !== before.length || changed) {
        changed = true;
        return {
          ...c,
          attachedDocuments: after,
          documentFileUrl: nextFileUrl,
          documentFileName: nextFileName,
          updatedAt: Date.now(),
        };
      }
      return c;
    });
    if (changed) writeJsonFile(CANADA_DOCS_FILE, updatedCa);
  } catch (e) {
    console.warn('Propagate removal to Canada error:', e);
  }

  // Sync removal to linked Australia/General posts
  try {
    const posts = readJsonFile<any[]>(POSTS_FILE, []);
    let changed = false;
    const updatedPosts = posts.map((p) => {
      if (!isSameClient(p)) return p;
      const before = Array.isArray(p.attachedDocuments) ? p.attachedDocuments : [];
      const after = before.filter(filterAtt);
      if (after.length !== before.length) {
        changed = true;
        return {
          ...p,
          attachedDocuments: after,
          updatedAt: Date.now(),
        };
      }
      return p;
    });
    if (changed) writeJsonFile(POSTS_FILE, updatedPosts);
  } catch (e) {
    console.warn('Propagate removal to Posts error:', e);
  }
}

// Helper to safely read JSON
function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf-8');
      if (content.trim()) {
        const parsed = JSON.parse(content);
        if (Array.isArray(fallback) && Array.isArray(parsed)) {
          return parsed as unknown as T;
        }
        if (!Array.isArray(fallback) && typeof parsed === 'object') {
          return parsed as unknown as T;
        }
      }
    }
  } catch (err) {
    console.error(`Error reading ${filePath}:`, err);
  }
  return fallback;
}

// Helper to safely write JSON
function writeJsonFile<T>(filePath: string, data: T): boolean {
  try {
    const tempPath = `${filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tempPath, filePath);
    return true;
  } catch (err) {
    console.error(`Error writing ${filePath}:`, err);
    return false;
  }
}

// =========================================================================
// INITIAL SERVER SEEDS
// =========================================================================
const INITIAL_DEFAULT_POSTS: any[] = [
  {
    id: 'post-doc-egp56',
    title: 'Canada Visa Application - MD IBRAHIM KHALIL MOZUMDER',
    refNumber: 'EGP56RU55H',
    content: 'Application for a Work Permit (D Category). Verified and endorsed by BHP Canada & IRCC.',
    category: 'Employment Application & Verification',
    author: 'BHP Operations',
    date: '2026-03-02',
    status: 'Published',
    imageUrl: 'https://images.unsplash.com/photo-1578328819058-b69f3a3b0f6b?auto=format&fit=crop&w=1200&q=80',
    galleryImages: [],
    attachedDocuments: [
      {
        id: 'att-post-egp56-pdf',
        name: 'Canada Visa Application - MD IBRAHIM KHALIL MOZUMDER.pdf',
        size: '737 KB',
        type: 'pdf',
        dataUrl: '/uploads/Canada_Visa_Application_MD_IBRAHIM_KHALIL_MOZUMDER.pdf',
        sectionTag: 'Work Permit Documents (ওয়ার্ক পারমিট)',
        isPrimary: true,
        uploadDate: '2026-03-02',
      },
      {
        id: 'att-post-egp56-offer',
        name: 'BHP_Official_Offer_Letter_and_Employment_Contract.pdf',
        size: '450 KB',
        type: 'pdf',
        dataUrl: '/uploads/Canada_Visa_Application_MD_IBRAHIM_KHALIL_MOZUMDER.pdf',
        sectionTag: 'Job Confirmation & Offer Letter (অফার লেটার)',
        isPrimary: false,
        uploadDate: '2026-03-02',
      },
    ],
    readTime: '4 min read',
    badges: ['VERIFIED', 'WORK PERMIT', 'D CATEGORY'],
    candidateName: 'MD IBRAHIM KHALIL MOZUMDER',
    passportNumber: 'A99014322',
    nationality: 'Bangladeshi',
    dateOfBirth: '1990-06-15',
    jobTitle: 'Commercial Transport & Heavy Mobile Equipment Operator',
    employerName: 'BHP Canada Operations Ltd',
    workLocation: 'Calgary, Alberta, Canada',
    salaryPackage: '$38.50 CAD / hr',
    visaSubclass: 'Work Permit (D Category)',
    issueDate: '2026-03-02',
    expiryDate: '2029-03-01',
    verificationIdNo: 'VRF-CAN-56RU55',
  },
];

const INITIAL_CANADA_DOCUMENTS = [
  {
    id: 'ca-doc-egp56',
    categoryType: 'work-permit-pending',
    mainTitle: 'Canada Visa Application - MD IBRAHIM KHALIL MOZUMDER',
    subMenu: 'Work Permit Documents Pending See',
    tinOrRef: 'EGP56RU55H',
    referenceNo: 'EGP56RU55H',
    idNumber: 'EGP56RU55H',
    verificationIdNo: 'VRF-CAN-56RU55',
    transitionIdNo: 'VFS-CAN-56RU55',
    candidateName: 'MD IBRAHIM KHALIL MOZUMDER',
    passportNumber: 'A99014322',
    nationality: 'Bangladeshi',
    dateOfBirth: '1990-06-15',
    jobTitle: 'Commercial Transport & Heavy Mobile Equipment Operator',
    employerName: 'BHP Canada Operations Ltd',
    workLocation: 'Calgary, Alberta, Canada',
    hourlyWageOrSalary: '$38.50 CAD / hr',
    workingHours: '40 hrs / week',
    status: 'Verified & Active',
    issueDate: '2026-03-02',
    expiryDate: '2029-03-01',
    officialDocNumber: 'WP-IRCC-EGP56RU55H',
    lmiaNumber: 'LMIA-CA-56RU55',
    documentFileName: 'Canada Visa Application - MD IBRAHIM KHALIL MOZUMDER.pdf',
    documentFileUrl: '/uploads/Canada_Visa_Application_MD_IBRAHIM_KHALIL_MOZUMDER.pdf',
    notes: 'Application for a Work Permit (D Category). Verified and endorsed by BHP Canada & IRCC.',
    createdAt: '2026-03-02T10:00:00.000Z',
    attachedDocuments: [
      {
        id: 'att-ca-egp56-pdf',
        name: 'Canada Visa Application - MD IBRAHIM KHALIL MOZUMDER.pdf',
        size: '737 KB',
        type: 'pdf',
        dataUrl: '/uploads/Canada_Visa_Application_MD_IBRAHIM_KHALIL_MOZUMDER.pdf',
        sectionTag: 'Work Permit Documents (ওয়ার্ক পারমিট)',
        isPrimary: true,
        uploadDate: '2026-03-02',
      },
      {
        id: 'att-ca-egp56-offer',
        name: 'BHP_Official_Offer_Letter_and_Employment_Contract.pdf',
        size: '450 KB',
        type: 'pdf',
        dataUrl: '/uploads/Canada_Visa_Application_MD_IBRAHIM_KHALIL_MOZUMDER.pdf',
        sectionTag: 'Job Confirmation & Offer Letter (অফার লেটার)',
        isPrimary: false,
        uploadDate: '2026-03-02',
      },
    ],
  },
];

const INITIAL_CANADA_MENU_ITEMS = [
  {
    id: 'work-permit-docs',
    mainTitle: 'Canada Work Permit Documents',
    subMenu: 'Employment Application Document See',
    fieldLabel: 'TIN / Reference Number',
    searchFieldKey: 'tinOrRef',
    placeholder: 'Enter official TIN or Reference Number...',
    samplePlaceholder: '',
    description: 'Verify official Canada Employment Application and Tax File Identification authorization.',
  },
  {
    id: 'offer-letter',
    mainTitle: 'Offer Letter of Employment Pending',
    subMenu: 'Offer Letter of Employment See',
    fieldLabel: 'ID Number',
    searchFieldKey: 'idNumber',
    placeholder: 'Enter official ID Number...',
    samplePlaceholder: '',
    description: 'Search official Canadian employer offer letter, compensation schedule, and LMIA approval details.',
  },
  {
    id: 'job-confirmation',
    mainTitle: 'Job Confirmation Pending',
    subMenu: 'Job Confirmation Pending See',
    fieldLabel: 'Verification ID No',
    searchFieldKey: 'verificationIdNo',
    placeholder: 'Enter official Verification ID No...',
    samplePlaceholder: '',
    description: 'Verify statutory Job Confirmation and Canadian employer sponsorship confirmation certificate.',
  },
  {
    id: 'biometric-vfs',
    mainTitle: 'Biometric Received Paper of VFS Global Document Pending',
    subMenu: 'Biometric Received Paper of VFS Global Document Pending See',
    fieldLabel: 'Transition ID No',
    searchFieldKey: 'transitionIdNo',
    placeholder: 'Enter official Transition ID No...',
    samplePlaceholder: '',
    description: 'Confirm VFS Global biometric enrollment collection, facial capture and transition tracking dispatch.',
  },
  {
    id: 'work-permit-pending',
    mainTitle: 'Work Permit Documents Pending',
    subMenu: 'Work Permit Documents Pending See',
    fieldLabel: 'Reference No',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter official Reference Number...',
    samplePlaceholder: '',
    description: 'Immigration, Refugees and Citizenship Canada (IRCC) work permit status and temporary resident visa verification.',
  },
  {
    id: 'lmia-docs-pending',
    mainTitle: 'LMIA Documents Pending',
    subMenu: 'LMIA Documents See',
    fieldLabel: 'LMIA / Reference Number',
    searchFieldKey: 'lmiaNumber',
    placeholder: 'Enter official LMIA or Reference Number...',
    samplePlaceholder: '',
    description: 'Verify official Labour Market Impact Assessment (LMIA) approval and employer authorization documents.',
  },
  {
    id: 'use-of-representative',
    mainTitle: 'Use of Representative Documents Pending',
    subMenu: 'Use of Representative Documents See',
    fieldLabel: 'Reference / Application No',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter official Reference or Application Number...',
    samplePlaceholder: '',
    description: 'Verify official IRCC Use of a Representative (IMM 5476) authorization and filing documents.',
  },
  {
    id: 'family-information-docs',
    mainTitle: 'Family Information Documents Pending',
    subMenu: 'Family Information Documents See',
    fieldLabel: 'Reference / ID Number',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter official Reference or ID Number...',
    samplePlaceholder: '',
    description: 'Verify official IRCC Family Information (IMM 5645 / IMM 5707) declarations and supporting records.',
  },
  {
    id: 'insurance-docs-pending',
    mainTitle: 'Insurance Documents Pending',
    subMenu: 'Insurance Documents See',
    fieldLabel: 'Policy / Reference Number',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter Insurance Policy or Reference Number...',
    samplePlaceholder: '',
    description: 'Verify official Canadian travel, medical, and employment insurance coverage certificates.',
  },
  {
    id: 'plane-ticket-docs',
    mainTitle: 'Plane Ticket Documents Pending',
    subMenu: 'Plane Ticket Documents See',
    fieldLabel: 'Ticket / Reference Number',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter Ticket PNR or Reference Number...',
    samplePlaceholder: '',
    description: 'Verify confirmed flight itinerary, e-ticket booking reference, and departure schedule documents.',
  },
  {
    id: 'visa-docs-pending',
    mainTitle: 'Visa Documents Pending',
    subMenu: 'Visa Documents See',
    fieldLabel: 'Visa / Reference Number',
    searchFieldKey: 'referenceNo',
    placeholder: 'Enter Visa or Reference Number...',
    samplePlaceholder: '',
    description: 'Verify issued Canada Temporary Resident Visa (TRV), visa approval letter, and IRCC clearance documents.',
  },
];


const INITIAL_MENU_ITEMS = [
  {
    id: 'australia-work-permit',
    mainTitle: 'Australia Work Permit Documents',
    subMenu: 'Employment Application Document See',
    fieldLabel: 'TIN / Reference Number',
    fieldKey: 'tinOrRef',
    placeholder: 'Enter official TIN or Reference Number...',
    documentType: 'application-form',
    sampleValue: '',
    description: 'Verify official Employment Application and Tax File Identification with Commonwealth Department of Home Affairs.',
    badge: 'TIN & Reference Verified',
    category: 'Work Permit',
  },
  {
    id: 'job-acceptance-pending',
    mainTitle: 'Job Acceptance Pending',
    subMenu: 'Job Acceptance See',
    fieldLabel: 'Reference / ID Number',
    fieldKey: 'acceptanceRefNo',
    placeholder: 'Enter official Reference No or ID Number...',
    documentType: 'job-acceptance',
    sampleValue: '',
    description: 'Verify formal Job Acceptance endorsement, signed candidate consent, and BHP nomination status.',
    badge: 'Job Acceptance Verified',
    category: 'Employment',
  },
  {
    id: 'offer-letter-pending',
    mainTitle: 'Offer Letter of Employment Pending',
    subMenu: 'Offer Letter of Employment See',
    fieldLabel: 'ID Number',
    fieldKey: 'idNumber',
    placeholder: 'Enter official ID Number or Passport Number...',
    documentType: 'employment-offer',
    sampleValue: '',
    description: 'Search official corporate employment agreement, remuneration schedule, and FIFO work allowances.',
    badge: 'Employer Declaration ID',
    category: 'Employment',
  },
  {
    id: 'job-confirmation-pending',
    mainTitle: 'Job Confirmation Pending',
    subMenu: 'Job Confirmation Pending See',
    fieldLabel: 'Verification ID No',
    fieldKey: 'verificationIdNo',
    placeholder: 'Enter official Verification ID No...',
    documentType: 'job-confirmation',
    sampleValue: '',
    description: 'Access uploaded Job Confirmation certificate reference records.',
    badge: 'Reference Record',
    category: 'Employment',
  },
  {
    id: 'biometric-vfs-pending',
    mainTitle: 'Biometric Received Paper of VFS Global Document Pending',
    subMenu: 'Biometric Received Paper of VFS Global Document Pending See',
    fieldLabel: 'Transition ID No',
    fieldKey: 'transitionIdNo',
    placeholder: 'Enter Transition ID No...',
    documentType: 'biometric-receipt',
    sampleValue: '',
    description: 'Track uploaded biometric appointment and enrollment receipt reference documents.',
    badge: 'Biometric Reference',
    category: 'Biometrics',
  },
  {
    id: 'work-permit-pending',
    mainTitle: 'Work Permit Documents Pending',
    subMenu: 'Work Permit Documents Pending See',
    fieldLabel: 'Reference No',
    fieldKey: 'referenceNo',
    placeholder: 'Enter Reference Number...',
    documentType: 'work-permit',
    sampleValue: '',
    description: 'Review uploaded work permit and temporary authorization reference documents.',
    badge: 'Work Permit Reference',
    category: 'Immigration',
  },
  {
    id: 'work-permit-issued',
    mainTitle: 'Work Permit Documents Issued',
    subMenu: 'Work Permit Documents Issued See',
    fieldLabel: 'Visa Grant Number',
    fieldKey: 'visaGrantNumber',
    placeholder: 'Enter Visa Grant Number...',
    documentType: 'work-permit',
    sampleValue: '',
    description: 'Review uploaded issued work permit and authorization reference records.',
    badge: 'Issued Record',
    category: 'Immigration',
  },
  {
    id: 'medical-report',
    mainTitle: 'Medical Fitness & Health Clearance',
    subMenu: 'Medical Report Verified See',
    fieldLabel: 'HAP ID / Medical Clearance No',
    fieldKey: 'hapId',
    placeholder: 'Enter HAP ID or Medical Clearance No...',
    documentType: 'medical-clearance',
    sampleValue: '',
    description: 'Review uploaded medical clearance reference reports.',
    badge: 'Health Reference',
    category: 'Health',
  },
  {
    id: 'insurance-policy',
    mainTitle: 'Health Insurance Cover (OVHC)',
    subMenu: 'Health Insurance Certificate See',
    fieldLabel: 'Insurance Policy Number',
    fieldKey: 'insuranceNo',
    placeholder: 'Enter Insurance Policy Number...',
    documentType: 'insurance-certificate',
    sampleValue: '',
    description: 'Review uploaded health insurance certificate reference records.',
    badge: 'Insurance Reference',
    category: 'Insurance',
  },
  {
    id: 'immi-card',
    mainTitle: 'Digital Identity Card Reference',
    subMenu: 'Identity Card Record See',
    fieldLabel: 'Card Number',
    fieldKey: 'immiCardNo',
    placeholder: 'Enter Card Number...',
    documentType: 'immicard-record',
    sampleValue: '',
    description: 'Review uploaded digital identity card reference documents.',
    badge: 'Identity Reference',
    category: 'Identity',
  },
  {
    id: 'air-ticket',
    mainTitle: 'Travel & Flight E-Ticket Reference',
    subMenu: 'Flight Booking E-Ticket See',
    fieldLabel: 'Ticket / Booking Reference (PNR)',
    fieldKey: 'ticketNumber',
    placeholder: 'Enter Airline Ticket or Booking Reference...',
    documentType: 'flight-ticket',
    sampleValue: '',
    description: 'Review uploaded flight itinerary and transit scheduling documents.',
    badge: 'Travel Reference',
    category: 'Logistics',
  },
  {
    id: 'australia-visas',
    mainTitle: 'Australia Visas Lookup',
    subMenu: 'Australia Visas Documents See',
    fieldLabel: 'Passport / Reference Number',
    fieldKey: 'passportOrRef',
    placeholder: 'Enter Passport Number or Reference Number...',
    documentType: 'work-permit',
    sampleValue: '',
    description: 'Search uploaded visa reference records and supporting documents.',
    badge: 'Visa Lookup',
    category: 'Visa Search',
  },
];

// Persistent Uploads Directory for attached PDFs and images
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
const PUBLIC_UPLOADS = path.resolve(__dirname, 'public', 'uploads');
if (!fs.existsSync(PUBLIC_UPLOADS)) {
  fs.mkdirSync(PUBLIC_UPLOADS, { recursive: true });
}

function detectSafeUploadExt(buffer: Buffer, nameHint = '', metaHeader = ''): { ext: '.pdf' | '.jpg' | '.png' | '.webp' | '.gif'; type: 'pdf' | 'image' } | null {
  if (!buffer || buffer.length < 8) return null;
  const lowerName = nameHint.toLowerCase();
  const lowerMeta = metaHeader.toLowerCase();

  // Check binary signatures (magic bytes) first — never trust filename extension alone
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') {
    return { ext: '.pdf', type: 'pdf' };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: '.jpg', type: 'image' };
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: '.png', type: 'image' };
  }
  const ascii6 = buffer.subarray(0, 6).toString('latin1');
  if (ascii6 === 'GIF87a' || ascii6 === 'GIF89a') {
    return { ext: '.gif', type: 'image' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return { ext: '.webp', type: 'image' };
  }

  // Strictly reject HTML, SVG, JS, XML, and any unrecognized binary type
  if (
    lowerMeta.includes('html') ||
    lowerMeta.includes('svg') ||
    lowerMeta.includes('javascript') ||
    lowerMeta.includes('xml') ||
    /\.(html?|svg|js|mjs|cjs|xml|xhtml|php|sh|exe)$/.test(lowerName)
  ) {
    return null;
  }

  return null;
}

// Helper to save base64 string to a file on disk (strictly restricted to verified PDF/image magic bytes)
function saveBase64ToFile(dataUrl: string, nameHint: string): string {
  if (!dataUrl || !dataUrl.startsWith('data:') || dataUrl.length < 50) return '';
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return '';
    const metaHeader = dataUrl.substring(0, commaIdx).toLowerCase();
    const base64Str = dataUrl.substring(commaIdx + 1);
    const buffer = Buffer.from(base64Str, 'base64');
    const detected = detectSafeUploadExt(buffer, nameHint, metaHeader);
    if (!detected) {
      return '';
    }
    const safeBase = (nameHint || 'document')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/\.[^/.]+$/, '')
      .slice(0, 80);
    const finalFileName = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${safeBase}${detected.ext}`;
    const targetPath = path.resolve(UPLOADS_DIR, finalFileName);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) return '';
    fs.writeFileSync(targetPath, buffer);
    try {
      const publicPath = path.resolve(PUBLIC_UPLOADS, finalFileName);
      if (publicPath.startsWith(PUBLIC_UPLOADS + path.sep)) {
        fs.writeFileSync(publicPath, buffer);
      }
    } catch (_) {}
    return `/uploads/${finalFileName}`;
  } catch (e) {
    console.error('Error saving base64 to file:', e);
    return '';
  }
}

function normalizeAttachedType(att: any, url: string): 'pdf' | 'image' | 'other' {
  const lowerUrl = (url || '').toLowerCase();
  const lowerName = (att?.name || '').toLowerCase();
  if (
    att?.type === 'pdf' ||
    lowerName.endsWith('.pdf') ||
    lowerUrl.endsWith('.pdf') ||
    lowerUrl.includes('application/pdf') ||
    (url || '').includes('JVBERi')
  ) {
    return 'pdf';
  }
  if (
    att?.type === 'image' ||
    lowerUrl.startsWith('data:image') ||
    Boolean(lowerName.match(/\.(jpg|jpeg|png|webp|gif)$/)) ||
    Boolean(lowerUrl.match(/\.(jpg|jpeg|png|webp|gif)$/))
  ) {
    return 'image';
  }
  return att?.type || 'other';
}

function isCompactInlineImage(url: string): boolean {
  return typeof url === 'string' && url.startsWith('data:image/') && url.length <= 185_000;
}

function processBase64InDoc(doc: any) {
  if (!doc) return doc;
  const copy = { ...doc };
  if (copy.documentFileUrl && copy.documentFileUrl.startsWith('data:') && !isCompactInlineImage(copy.documentFileUrl)) {
    copy.documentFileUrl = saveBase64ToFile(copy.documentFileUrl, copy.documentFileName || 'document.pdf');
  }
  if (copy.candidatePhotoUrl && copy.candidatePhotoUrl.startsWith('data:') && !isCompactInlineImage(copy.candidatePhotoUrl)) {
    copy.candidatePhotoUrl = saveBase64ToFile(copy.candidatePhotoUrl, 'candidate_photo.png');
  }
  if (copy.imageUrl && copy.imageUrl.startsWith('data:') && !isCompactInlineImage(copy.imageUrl)) {
    copy.imageUrl = saveBase64ToFile(copy.imageUrl, 'primary_image.png');
  }
  if (Array.isArray(copy.galleryImages)) {
    copy.galleryImages = copy.galleryImages.map((img: string, idx: number) =>
      img && img.startsWith('data:') && !isCompactInlineImage(img) ? saveBase64ToFile(img, `gallery_${idx + 1}.png`) : img
    );
  }
  const fallbackSectionTag = copy.category || copy.mainTitle || 'Work Permit Documents (ওয়ার্ক পারমিট)';
  if (Array.isArray(copy.attachedDocuments)) {
    copy.attachedDocuments = copy.attachedDocuments.map((att: any, idx: number) => {
      if (!att) return att;
      let nextUrl = att.dataUrl || '';
      if (nextUrl.startsWith('data:') && !isCompactInlineImage(nextUrl)) {
        nextUrl = saveBase64ToFile(nextUrl, att.name || 'attached_doc.pdf');
      }
      const normalizedType = normalizeAttachedType(att, nextUrl);
      return {
        ...att,
        id: att.id || `att-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        type: normalizedType,
        sectionTag: att.sectionTag || fallbackSectionTag,
        dataUrl: nextUrl,
      };
    });
  }
  return copy;
}

// Auto-seed files ONLY on initial boot when JSON files do not exist yet (never resurrect deleted records!)
function seedServerStorageIfEmpty() {
  const deleted = getDeletedIds();
  if (!fs.existsSync(POSTS_FILE)) {
    const initialPosts = filterOutDeleted(INITIAL_DEFAULT_POSTS, deleted.posts);
    writeJsonFile(POSTS_FILE, initialPosts);
    console.log('[Server Storage] Seeded posts.json with initial records');
  }

  if (!fs.existsSync(CANADA_DOCS_FILE)) {
    const initialCa = filterOutDeleted(INITIAL_CANADA_DOCUMENTS, deleted.canada);
    writeJsonFile(CANADA_DOCS_FILE, initialCa);
    console.log('[Server Storage] Seeded canada_documents.json with initial records');
  }

  const existingMenuItems = readJsonFile<any[]>(MENU_ITEMS_FILE, []);
  if (!existingMenuItems || existingMenuItems.length === 0) {
    writeJsonFile(MENU_ITEMS_FILE, INITIAL_MENU_ITEMS);
    console.log('[Server Storage] Seeded menu_items.json with initial items');
  }

  const existingCaMenuItems = readJsonFile<any[]>(CANADA_MENU_ITEMS_FILE, []);
  if (!existingCaMenuItems || existingCaMenuItems.length === 0) {
    writeJsonFile(CANADA_MENU_ITEMS_FILE, INITIAL_CANADA_MENU_ITEMS);
    console.log('[Server Storage] Seeded canada_menu_items.json with initial items');
  }
}

seedServerStorageIfEmpty();

function deduplicateAttachedDocs(list: any[] = []): any[] {
  const result: any[] = [];
  const seenIds = new Set<string>();
  const seenSigs = new Set<string>();
  for (const d of (Array.isArray(list) ? list : [])) {
    if (!d) continue;
    const idKey = d.id ? String(d.id).trim().toLowerCase() : '';
    const sigKey = `${String(d.sectionTag || 'default').trim().toLowerCase()}::${String(d.name || '').trim().toLowerCase()}::${String(d.dataUrl || '').trim()}`;
    if ((idKey && seenIds.has(idKey)) || (d.name && d.dataUrl && seenSigs.has(sigKey))) {
      continue;
    }
    if (idKey) seenIds.add(idKey);
    if (d.name && d.dataUrl) seenSigs.add(sigKey);
    result.push(d);
  }
  return result;
}

function mergeAttachedDocsLists(serverAtt: any[] = [], incomingAtt: any[] = [], preferIncoming = false): any[] {
  if (preferIncoming) {
    return deduplicateAttachedDocs(Array.isArray(incomingAtt) ? incomingAtt : []);
  }
  return deduplicateAttachedDocs([
    ...(Array.isArray(serverAtt) ? serverAtt : []),
    ...(Array.isArray(incomingAtt) ? incomingAtt : []),
  ]);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Allow up to 60MB for posts containing attached documents / scanned PDFs
  app.use(express.json({ limit: '60mb' }));
  app.use(express.urlencoded({ extended: true, limit: '60mb' }));

  // Strict CORS allowlist (never reflect arbitrary origins with credentials)
  const configuredAllowedOrigins = new Set<string>(
    [
      process.env.APP_URL || '',
      ...(process.env.ALLOWED_ORIGINS || '').split(','),
    ]
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        try {
          return new URL(s).origin.toLowerCase();
        } catch {
          return s.toLowerCase();
        }
      })
  );

  function isOriginAllowed(req: Request, originHeader: string): boolean {
    try {
      const parsed = new URL(originHeader);
      const originLower = parsed.origin.toLowerCase();
      if (configuredAllowedOrigins.has(originLower)) return true;

      const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      if (rawHost && parsed.host.toLowerCase() === rawHost) return true;

      const originHostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const targetHostname = rawHost.split(':')[0].replace(/^www\./, '');
      if (originHostname && targetHostname && originHostname === targetHostname) return true;

      if (
        !isProd &&
        (originHostname === 'localhost' || originHostname === '127.0.0.1') &&
        (targetHostname === 'localhost' || targetHostname === '127.0.0.1')
      ) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  function requireAdminSession(req: Request, res: Response): boolean {
    const adminSession = getActiveSession(req, 'admin');
    if (!adminSession) {
      res.status(401).json({ success: false, error: 'Admin authentication required.' });
      return false;
    }
    return true;
  }

  app.use((req, res, next) => {
    const reqOrigin = req.headers.origin;
    if (reqOrigin) {
      if (isOriginAllowed(req, reqOrigin)) {
        res.header('Access-Control-Allow-Origin', reqOrigin);
        res.header('Access-Control-Allow-Credentials', 'true');
        res.header('Vary', 'Origin');
      } else if (req.path.startsWith('/api/')) {
        res.status(403).json({ success: false, error: 'Cross-origin request blocked by CORS policy.' });
        return;
      }
    }
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header(
      'Access-Control-Allow-Headers',
      'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Admin-Authorization'
    );
    if (req.path.startsWith('/api/')) {
      res.header('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.header('Pragma', 'no-cache');
      res.header('Expires', '0');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(200);
      return;
    }
    next();
  });

  // Static uploads serving with nosniff header so browsers never execute uploaded bytes as HTML/JS
  const setUploadSecurityHeaders = (res: Response) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
  };
  app.use('/uploads', express.static(UPLOADS_DIR, { setHeaders: setUploadSecurityHeaders }));
  app.use('/uploads', express.static(PUBLIC_UPLOADS, { setHeaders: setUploadSecurityHeaders }));
  // Explicit 404 for missing /uploads/* so SPA catch-all never returns index.html as PDF bytes
  app.use('/uploads', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Uploaded document file not found' });
  });

  // =========================================================================
  // API: DIRECT FILE UPLOAD (Admin-only, strictly verified PDF/image types)
  // =========================================================================
  app.post('/api/upload-file', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    try {
      const { fileName, fileData } = req.body || {};
      if (!fileData || typeof fileData !== 'string') {
        res.status(400).json({ error: 'Missing fileData' });
        return;
      }
      const safeName = String(fileName || `upload_${Date.now()}.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_');
      const fileUrl = saveBase64ToFile(fileData, safeName);
      if (!fileUrl) {
        res.status(400).json({ error: 'Unsupported or unsafe file format. Only PDF, JPG, PNG, WEBP, and GIF are allowed.' });
        return;
      }
      const isPdf = fileUrl.endsWith('.pdf');
      res.json({
        success: true,
        fileName: safeName,
        fileUrl,
        type: isPdf ? 'pdf' : 'image',
      });
    } catch (err) {
      console.error('Upload endpoint error:', err);
      res.status(500).json({ error: 'Failed to process file upload' });
    }
  });

  // Raw binary file upload (Admin-only, magic-byte verified PDF/image only)
  app.post(
    '/api/upload-raw',
    express.raw({ type: '*/*', limit: '60mb' }),
    (req: Request, res: Response) => {
      if (!requireAdminSession(req, res)) return;
      try {
        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
        if (!buffer || buffer.length === 0) {
          res.status(400).json({ error: 'Empty file buffer received' });
          return;
        }
        const rawName = String(req.query.fileName || req.headers['x-file-name'] || `upload_${Date.now()}.pdf`);
        let decodedName = rawName;
        try {
          decodedName = decodeURIComponent(rawName);
        } catch (_) {}
        const detected = detectSafeUploadExt(buffer, decodedName);
        if (!detected) {
          res.status(400).json({ error: 'Unsupported or unsafe file format. Only PDF, JPG, PNG, WEBP, and GIF are allowed.' });
          return;
        }
        const safeBase = (decodedName || 'document')
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .replace(/\.[^/.]+$/, '')
          .slice(0, 80);
        const finalFileName = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${safeBase}${detected.ext}`;
        const targetPath = path.resolve(UPLOADS_DIR, finalFileName);
        if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid upload destination.' });
          return;
        }
        fs.writeFileSync(targetPath, buffer);
        try {
          const publicPath = path.resolve(PUBLIC_UPLOADS, finalFileName);
          if (publicPath.startsWith(PUBLIC_UPLOADS + path.sep)) {
            fs.writeFileSync(publicPath, buffer);
          }
        } catch (_) {}
        const fileUrl = `/uploads/${finalFileName}`;
        res.json({
          success: true,
          fileName: decodedName || finalFileName,
          fileUrl,
          type: detected.type,
        });
      } catch (err) {
        console.error('Raw upload endpoint error:', err);
        res.status(500).json({ error: 'Failed to save uploaded binary file' });
      }
    }
  );

  // =========================================================================
  // API: AUSTRALIA POSTS (Atomic upsert + Merge-safe multi-device persistence)
  // =========================================================================
  app.get('/api/posts', (_req: Request, res: Response) => {
    const deleted = getDeletedIds();
    const posts = filterOutDeleted(readJsonFile<any[]>(POSTS_FILE, []), deleted.posts);
    res.json({ success: true, posts, deletedIds: deleted.posts });
  });

  // Atomic single-post create/update endpoint — NEVER overwrites other devices' posts!
  app.post('/api/posts/upsert', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const rawPost = req.body?.post || req.body;
    if (!rawPost || !rawPost.id) {
      res.status(400).json({ error: 'Expected post object with id' });
      return;
    }
    const processed = {
      ...processBase64InDoc(rawPost),
      updatedAt: Date.now(),
    };
    clearDeletedId('posts', processed.id);

    const existingPosts = readJsonFile<any[]>(POSTS_FILE, []);
    const prevPost = existingPosts.find((p) => p.id === processed.id);

    // Detect any attachedDocuments that the admin explicitly removed
    const nextAttList = Array.isArray(processed.attachedDocuments) ? processed.attachedDocuments : [];
    const nextAttKeys = new Set<string>();
    nextAttList.forEach((a: any) => getAttachmentSignatureKeys(a).forEach((k) => nextAttKeys.add(k)));

    // Clear tombstones for attachments being saved now
    nextAttKeys.forEach((k) => clearDeletedId('attachments', k));

    const removedAtts = (prevPost?.attachedDocuments || []).filter(
      (old: any) => !getAttachmentSignatureKeys(old).some((k) => nextAttKeys.has(k))
    );

    const idx = existingPosts.findIndex((p) => p.id === processed.id);
    const updatedPosts =
      idx !== -1
        ? existingPosts.map((p, i) => (i === idx ? { ...p, ...processed, attachedDocuments: nextAttList } : p))
        : [processed, ...existingPosts];

    const saved = writeJsonFile(POSTS_FILE, updatedPosts);

    if (removedAtts.length > 0) {
      propagateRemovedAttachmentsAcrossClient(removedAtts, processed);
    }

    try {
      const ref = processed.refNumber || processed.id;
      if (nextAttList.length > 0) {
        nextAttList.forEach((att: any) => {
          crossSyncAttachedDocToBoth(ref, att, processed.candidateName, processed.passportNumber);
        });
      }
    } catch (e) {
      console.warn('Cross sync from post upsert error:', e);
    }

    const deleted = getDeletedIds();
    const latestPosts = filterOutDeleted(readJsonFile<any[]>(POSTS_FILE, updatedPosts), deleted.posts);
    res.json({ success: saved, post: processed, posts: latestPosts, deletedIds: deleted.posts });
  });

  // Delete a single Australia post safely across all devices
  app.delete('/api/posts/:id', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const targetId = req.params.id;
    const existingPosts = readJsonFile<any[]>(POSTS_FILE, []);
    recordDeletedIds('posts', [targetId]);
    const deleted = getDeletedIds();
    const filtered = filterOutDeleted(existingPosts.filter((p) => p.id !== targetId), deleted.posts);
    const saved = writeJsonFile(POSTS_FILE, filtered);
    res.json({ success: saved, posts: filtered, deletedIds: deleted.posts });
  });

  // Delete all Australia posts explicitly
  app.post('/api/posts/delete-all', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const existingPosts = readJsonFile<any[]>(POSTS_FILE, []);
    recordDeletedIds('posts', existingPosts.map((p) => p.id).filter(Boolean));
    const saved = writeJsonFile(POSTS_FILE, []);
    res.json({ success: saved, posts: [], deletedIds: getDeletedIds().posts });
  });

  // Bulk sync / save Australia posts (SMART MERGE by id — preserves other devices' posts unless ?replace=true)
  app.post('/api/posts', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const rawPosts = Array.isArray(req.body) ? req.body : req.body?.posts;
    if (!Array.isArray(rawPosts)) {
      res.status(400).json({ error: 'Expected an array of posts' });
      return;
    }
    const incoming = rawPosts.map(processBase64InDoc);
    const forceReplace = req.query.replace === 'true';

    let finalPosts: any[];
    if (forceReplace) {
      const existingBefore = readJsonFile<any[]>(POSTS_FILE, []);
      const incomingIds = new Set(incoming.map((p) => p?.id).filter(Boolean));
      const omittedIds = existingBefore
        .map((p) => p?.id)
        .filter((id) => Boolean(id) && !incomingIds.has(id));
      if (omittedIds.length > 0) {
        recordDeletedIds('posts', omittedIds);
      }
      incoming.forEach((p) => {
        if (p?.id) clearDeletedId('posts', p.id);
      });
      finalPosts = incoming;
    } else {
      const existing = readJsonFile<any[]>(POSTS_FILE, []);
      const deleted = getDeletedIds();
      const deletedSet = new Set(deleted.posts);
      const mergedMap = new Map<string, any>();

      existing.forEach((p) => {
        if (p && p.id && !deletedSet.has(p.id)) {
          mergedMap.set(p.id, p);
        }
      });

      incoming.forEach((p) => {
        if (!p || !p.id) return;
        if (deletedSet.has(p.id)) return;
        const cleanIncomingAtt = removeDeletedAttachmentsFromList(p.attachedDocuments || [], deleted.attachments);
        const prev = mergedMap.get(p.id);
        if (prev) {
          if ((prev.updatedAt || 0) > (p.updatedAt || 0)) {
            return; // Server already has newer version (e.g. attachments were removed)
          }
          mergedMap.set(p.id, {
            ...prev,
            ...p,
            attachedDocuments: mergeAttachedDocsLists(
              prev.attachedDocuments,
              cleanIncomingAtt,
              false
            ),
          });
        } else {
          mergedMap.set(p.id, { ...p, attachedDocuments: cleanIncomingAtt });
        }
      });

      finalPosts = Array.from(mergedMap.values());
    }

    const saved = writeJsonFile(POSTS_FILE, finalPosts);

    try {
      finalPosts.forEach((p: any) => {
        const ref = p.refNumber || p.id;
        if (Array.isArray(p.attachedDocuments)) {
          p.attachedDocuments.forEach((att: any) => {
            crossSyncAttachedDocToBoth(ref, att, p.candidateName, p.passportNumber);
          });
        }
      });
    } catch (e) {
      console.warn('Cross sync from posts error:', e);
    }

    const deletedNow = getDeletedIds();
    res.json({
      success: saved,
      count: finalPosts.length,
      posts: filterOutDeleted(readJsonFile<any[]>(POSTS_FILE, finalPosts), deletedNow.posts),
      deletedIds: deletedNow.posts,
    });
  });

  // =========================================================================
  // API: CANADA DOCUMENTS (Atomic upsert + Merge-safe multi-device persistence)
  // =========================================================================
  app.get('/api/canada-documents', (_req: Request, res: Response) => {
    const deleted = getDeletedIds();
    const docs = filterOutDeleted(readJsonFile<any[]>(CANADA_DOCS_FILE, []), deleted.canada);
    res.json({ success: true, documents: docs, deletedIds: deleted.canada });
  });

  // Atomic single-document create/update endpoint — NEVER overwrites other devices' docs!
  app.post('/api/canada-documents/upsert', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const rawDoc = req.body?.document || req.body;
    if (!rawDoc || !rawDoc.id) {
      res.status(400).json({ error: 'Expected document object with id' });
      return;
    }
    const processed = {
      ...processBase64InDoc(rawDoc),
      updatedAt: Date.now(),
    };
    clearDeletedId('canada', processed.id);

    const existingDocs = readJsonFile<any[]>(CANADA_DOCS_FILE, []);
    const prevDoc = existingDocs.find((d) => d.id === processed.id);

    const nextAttList = Array.isArray(processed.attachedDocuments) ? processed.attachedDocuments : [];
    const nextAttKeys = new Set<string>();
    nextAttList.forEach((a: any) => getAttachmentSignatureKeys(a).forEach((k) => nextAttKeys.add(k)));
    nextAttKeys.forEach((k) => clearDeletedId('attachments', k));

    const removedAtts = (prevDoc?.attachedDocuments || []).filter(
      (old: any) => !getAttachmentSignatureKeys(old).some((k) => nextAttKeys.has(k))
    );

    // Ensure documentFileUrl stays consistent when primary/all attachments are removed
    if (nextAttList.length === 0) {
      processed.documentFileUrl = '';
      processed.documentFileName = '';
    } else if (!processed.documentFileUrl) {
      processed.documentFileUrl = nextAttList[0].dataUrl;
      processed.documentFileName = nextAttList[0].name;
    }

    const idx = existingDocs.findIndex((d) => d.id === processed.id);
    const updatedDocs =
      idx !== -1
        ? existingDocs.map((d, i) => (i === idx ? { ...d, ...processed, attachedDocuments: nextAttList } : d))
        : [processed, ...existingDocs];

    const saved = writeJsonFile(CANADA_DOCS_FILE, updatedDocs);

    if (removedAtts.length > 0) {
      propagateRemovedAttachmentsAcrossClient(removedAtts, processed);
    }

    try {
      const ref = processed.tinOrRef || processed.referenceNo || processed.idNumber || processed.id;
      if (nextAttList.length > 0) {
        nextAttList.forEach((att: any) => {
          crossSyncAttachedDocToBoth(ref, att, processed.candidateName, processed.passportNumber);
        });
      }
    } catch (e) {
      console.warn('Cross sync from canada upsert error:', e);
    }

    const deleted = getDeletedIds();
    const latestDocs = filterOutDeleted(readJsonFile<any[]>(CANADA_DOCS_FILE, updatedDocs), deleted.canada);
    res.json({ success: saved, document: processed, documents: latestDocs, deletedIds: deleted.canada });
  });

  // Delete a single Canada document safely across all devices
  app.delete('/api/canada-documents/:id', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const targetId = req.params.id;
    const existingDocs = readJsonFile<any[]>(CANADA_DOCS_FILE, []);
    recordDeletedIds('canada', [targetId]);
    const deleted = getDeletedIds();
    const filtered = filterOutDeleted(existingDocs.filter((d) => d.id !== targetId), deleted.canada);
    const saved = writeJsonFile(CANADA_DOCS_FILE, filtered);
    res.json({ success: saved, documents: filtered, deletedIds: deleted.canada });
  });

  // Delete all Canada documents explicitly
  app.post('/api/canada-documents/delete-all', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const existingDocs = readJsonFile<any[]>(CANADA_DOCS_FILE, []);
    recordDeletedIds('canada', existingDocs.map((d) => d.id).filter(Boolean));
    const saved = writeJsonFile(CANADA_DOCS_FILE, []);
    res.json({ success: saved, documents: [], deletedIds: getDeletedIds().canada });
  });

  // Bulk sync / save Canada documents (SMART MERGE by id — preserves other devices' docs unless ?replace=true)
  app.post('/api/canada-documents', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const rawDocs = Array.isArray(req.body) ? req.body : req.body?.documents;
    if (!Array.isArray(rawDocs)) {
      res.status(400).json({ error: 'Expected an array of canada documents' });
      return;
    }
    const incoming = rawDocs.map(processBase64InDoc);
    const forceReplace = req.query.replace === 'true';

    let finalDocs: any[];
    if (forceReplace) {
      const existingBefore = readJsonFile<any[]>(CANADA_DOCS_FILE, []);
      const incomingIds = new Set(incoming.map((d) => d?.id).filter(Boolean));
      const omittedIds = existingBefore
        .map((d) => d?.id)
        .filter((id) => Boolean(id) && !incomingIds.has(id));
      if (omittedIds.length > 0) {
        recordDeletedIds('canada', omittedIds);
      }
      incoming.forEach((d) => {
        if (d?.id) clearDeletedId('canada', d.id);
      });
      finalDocs = incoming;
    } else {
      const existing = readJsonFile<any[]>(CANADA_DOCS_FILE, []);
      const deleted = getDeletedIds();
      const deletedSet = new Set(deleted.canada);
      const mergedMap = new Map<string, any>();

      existing.forEach((d) => {
        if (d && d.id && !deletedSet.has(d.id)) {
          mergedMap.set(d.id, d);
        }
      });

      incoming.forEach((d) => {
        if (!d || !d.id) return;
        if (deletedSet.has(d.id)) return;
        const cleanIncomingAtt = removeDeletedAttachmentsFromList(d.attachedDocuments || [], deleted.attachments);
        const prev = mergedMap.get(d.id);
        if (prev) {
          if ((prev.updatedAt || 0) > (d.updatedAt || 0)) {
            return;
          }
          mergedMap.set(d.id, {
            ...prev,
            ...d,
            attachedDocuments: mergeAttachedDocsLists(prev.attachedDocuments, cleanIncomingAtt, false),
          });
        } else {
          mergedMap.set(d.id, { ...d, attachedDocuments: cleanIncomingAtt });
        }
      });

      finalDocs = Array.from(mergedMap.values());
    }

    const saved = writeJsonFile(CANADA_DOCS_FILE, finalDocs);

    try {
      finalDocs.forEach((c: any) => {
        const ref = c.tinOrRef || c.referenceNo || c.idNumber;
        if (Array.isArray(c.attachedDocuments)) {
          c.attachedDocuments.forEach((att: any) => {
            crossSyncAttachedDocToBoth(ref, att, c.candidateName, c.passportNumber);
          });
        }
      });
    } catch (e) {
      console.warn('Cross sync from canada docs error:', e);
    }

    const deletedNow = getDeletedIds();
    res.json({
      success: saved,
      count: finalDocs.length,
      documents: filterOutDeleted(readJsonFile<any[]>(CANADA_DOCS_FILE, finalDocs), deletedNow.canada),
      deletedIds: deletedNow.canada,
    });
  });

  // Helper to sync an attached document to both Canada documents and Australia posts
  function crossSyncAttachedDocToBoth(
    refNumberOrTin: string,
    attachedDoc: any,
    clientName?: string,
    passportNo?: string
  ) {
    if (!refNumberOrTin && !clientName && !passportNo) return;
    const deleted = getDeletedIds();
    const cleanRef = String(refNumberOrTin || '').toLowerCase().replace(/[-\s_./#:]/g, '');
    const cleanName = String(clientName || '').toLowerCase().replace(/[-\s_./#:]/g, '');
    const cleanPass = String(passportNo || '').toLowerCase().replace(/[-\s_./#:]/g, '');

    // 1. Sync to Canada Documents
    try {
      const caDocs = filterOutDeleted(readJsonFile<any[]>(CANADA_DOCS_FILE, []), deleted.canada);
      let caChanged = false;
      const updatedCa = caDocs.map((c) => {
        const cTin = (c.tinOrRef || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const cRef = (c.referenceNo || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const cId = (c.idNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const cName = (c.candidateName || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const cPass = (c.passportNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');

        const isMatch =
          (cleanRef && (cTin === cleanRef || cRef === cleanRef || cId === cleanRef)) ||
          (cleanPass && cPass && cPass === cleanPass) ||
          (cleanName && cName && cName.length > 5 && (cName.includes(cleanName) || cleanName.includes(cName)));

        if (isMatch) {
          const existingList = Array.isArray(c.attachedDocuments) ? [...c.attachedDocuments] : [];
          // Deduplicate ONLY by exact id OR identical (name + sectionTag + dataUrl) so distinct scans with same filename are preserved
          const alreadyHas = existingList.some(
            (d) =>
              (attachedDoc.id && d.id === attachedDoc.id) ||
              (d.name === attachedDoc.name &&
                d.sectionTag === attachedDoc.sectionTag &&
                d.dataUrl === attachedDoc.dataUrl)
          );
          if (!alreadyHas) {
            caChanged = true;
            const merged = upsertServerAttachedInSlot(existingList, attachedDoc);
            return {
              ...c,
              attachedDocuments: merged,
              documentFileUrl: attachedDoc.isPrimary ? attachedDoc.dataUrl : (c.documentFileUrl || merged[0]?.dataUrl || attachedDoc.dataUrl),
              documentFileName: attachedDoc.isPrimary ? attachedDoc.name : (c.documentFileName || merged[0]?.name || attachedDoc.name),
              updatedAt: Date.now(),
            };
          }
        }
        return c;
      });
      if (caChanged) {
        writeJsonFile(CANADA_DOCS_FILE, updatedCa);
      }
    } catch (e) {
      console.warn('Cross sync to Canada error:', e);
    }

    // 2. Sync to Australia Posts
    try {
      const posts = filterOutDeleted(readJsonFile<any[]>(POSTS_FILE, []), deleted.posts);
      let pChanged = false;
      const updatedPosts = posts.map((p) => {
        const pRef = (p.refNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const pId = (p.id || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const pName = (p.candidateName || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const pPass = (p.passportNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');

        const isMatch =
          (cleanRef && (pRef === cleanRef || pId === cleanRef)) ||
          (cleanPass && pPass && pPass === cleanPass) ||
          (cleanName && pName && pName.length > 5 && (pName.includes(cleanName) || cleanName.includes(pName)));

        if (isMatch) {
          const existingList = Array.isArray(p.attachedDocuments) ? [...p.attachedDocuments] : [];
          // Deduplicate ONLY by exact id OR identical (name + sectionTag + dataUrl)
          const alreadyHas = existingList.some(
            (d) =>
              (attachedDoc.id && d.id === attachedDoc.id) ||
              (d.name === attachedDoc.name &&
                d.sectionTag === attachedDoc.sectionTag &&
                d.dataUrl === attachedDoc.dataUrl)
          );
          if (!alreadyHas) {
            pChanged = true;
            const merged = upsertServerAttachedInSlot(existingList, attachedDoc);
            return {
              ...p,
              attachedDocuments: merged,
              updatedAt: Date.now(),
            };
          }
        }
        return p;
      });
      if (pChanged) {
        writeJsonFile(POSTS_FILE, updatedPosts);
      }
    } catch (e) {
      console.warn('Cross sync to Australia error:', e);
    }
  }

  function normalizeSlotNum(val: any): number | undefined {
    const parsed = Number(val);
    if (!Number.isFinite(parsed)) return undefined;
    const rounded = Math.round(parsed);
    return rounded >= 1 && rounded <= 10 ? rounded : undefined;
  }

  function sortServerAttachedBySlot(list: any[] = []): any[] {
    return (Array.isArray(list) ? list : [])
      .map((doc, idx) => ({ doc, idx, slot: normalizeSlotNum(doc?.slotNumber) }))
      .sort((a, b) => {
        const slotA = a.slot ?? 1000 + a.idx;
        const slotB = b.slot ?? 1000 + b.idx;
        if (slotA !== slotB) return slotA - slotB;
        return a.idx - b.idx;
      })
      .map((entry) => entry.doc);
  }

  function upsertServerAttachedInSlot(existingList: any[] = [], incoming: any): any[] {
    const targetSlot = normalizeSlotNum(incoming?.slotNumber);
    const incSec = String(incoming?.sectionTag || '').trim().toLowerCase();
    const newSig = `${incSec || 'default'}::${String(incoming?.name || '').trim().toLowerCase()}`;

    let filtered = (Array.isArray(existingList) ? existingList : []).filter((d) => {
      if (!d) return false;
      if (incoming.id && d.id === incoming.id) return false;
      if (targetSlot !== undefined && normalizeSlotNum(d.slotNumber) === targetSlot) return false;
      const dSig = `${String(d.sectionTag || 'default').trim().toLowerCase()}::${String(d.name || '').trim().toLowerCase()}`;
      if (dSig === newSig && d.dataUrl === incoming.dataUrl) return false;
      return true;
    });

    if (incoming?.isPrimary) {
      filtered = filtered.map((d) => {
        const dSec = String(d.sectionTag || '').trim().toLowerCase();
        if (!incSec || !dSec || dSec === incSec || isSectionMatch(dSec, incSec)) {
          return { ...d, isPrimary: false };
        }
        return d;
      });
    }

    return deduplicateAttachedDocs(sortServerAttachedBySlot([...filtered, incoming]));
  }

  // Direct endpoint to attach a new PDF to an existing Canada post with section tag
  app.post('/api/canada-documents/add-attached-doc', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const { docId, referenceNo, candidateName, passportNumber, fullDocument } = req.body || {};
    const attachedDocRaw = req.body?.attachedDoc || req.body?.doc;
    if (!attachedDocRaw || (!docId && !referenceNo)) {
      res.status(400).json({ error: 'Missing attachedDoc/doc or document identifier (docId/referenceNo)' });
      return;
    }

    let attachedDoc = { ...attachedDocRaw };
    if (attachedDoc.dataUrl && attachedDoc.dataUrl.startsWith('data:')) {
      attachedDoc.dataUrl = saveBase64ToFile(attachedDoc.dataUrl, attachedDoc.name || 'document.pdf');
    }
    attachedDoc.type = normalizeAttachedType(attachedDoc, attachedDoc.dataUrl);
    if (!attachedDoc.id) {
      attachedDoc.id = `att-ca-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    }

    const docs = filterOutDeleted(readJsonFile<any[]>(CANADA_DOCS_FILE, []), getDeletedIds().canada);
    const cleanRef = String(referenceNo || '').toLowerCase().replace(/[-\s_./#:]/g, '');

    let targetIdx = docs.findIndex((d) => {
      if (docId && d.id === docId) return true;
      if (cleanRef) {
        const dTin = (d.tinOrRef || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const dRef = (d.referenceNo || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const dId = (d.idNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const dVrf = (d.verificationIdNo || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const dTrn = (d.transitionIdNo || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const dPass = (d.passportNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const dOff = (d.officialDocNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        if (
          dTin === cleanRef ||
          dRef === cleanRef ||
          dId === cleanRef ||
          dVrf === cleanRef ||
          dTrn === cleanRef ||
          dPass === cleanRef ||
          dOff === cleanRef
        ) {
          return true;
        }
      }
      if (passportNumber) {
        const pClean = passportNumber.toLowerCase().replace(/[-\s_./#:]/g, '');
        const dPass = (d.passportNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        if (pClean && dPass === pClean) return true;
      }
      return false;
    });

    if (targetIdx === -1 && fullDocument && fullDocument.id) {
      const processedBase = processBase64InDoc(fullDocument);
      clearDeletedId('canada', processedBase.id);
      docs.unshift(processedBase);
      targetIdx = 0;
    }

    if (targetIdx === -1) {
      if (!attachedDoc.sectionTag) {
        attachedDoc.sectionTag = 'Work Permit Documents (ওয়ার্ক পারমিট)';
      }
      getAttachmentSignatureKeys(attachedDoc).forEach((k) => clearDeletedId('attachments', k));
      const targetRef = referenceNo || docId;
      crossSyncAttachedDocToBoth(targetRef, attachedDoc, candidateName, passportNumber);
      const latestDocs = readJsonFile<any[]>(CANADA_DOCS_FILE, docs);
      res.json({ success: true, message: 'Attached and synced across records', documents: latestDocs });
      return;
    }

    const currentDoc = docs[targetIdx];
    const currentAttached = Array.isArray(currentDoc.attachedDocuments) ? [...currentDoc.attachedDocuments] : [];

    if (!attachedDoc.sectionTag) {
      attachedDoc.sectionTag = currentDoc.mainTitle || 'Work Permit Documents (ওয়ার্ক পারমিট)';
    }
    getAttachmentSignatureKeys(attachedDoc).forEach((k) => clearDeletedId('attachments', k));

    const updatedAttached = upsertServerAttachedInSlot(currentAttached, attachedDoc);

    docs[targetIdx] = {
      ...currentDoc,
      attachedDocuments: updatedAttached,
      documentFileUrl: updatedAttached[0]?.dataUrl || currentDoc.documentFileUrl || attachedDoc.dataUrl,
      documentFileName: updatedAttached[0]?.name || currentDoc.documentFileName || attachedDoc.name,
      updatedAt: Date.now(),
    };

    const saved = writeJsonFile(CANADA_DOCS_FILE, docs);

    const targetRef = currentDoc.tinOrRef || currentDoc.referenceNo || currentDoc.idNumber || referenceNo;
    crossSyncAttachedDocToBoth(
      targetRef,
      attachedDoc,
      currentDoc.candidateName || candidateName,
      currentDoc.passportNumber || passportNumber
    );

    const latestDocs = readJsonFile<any[]>(CANADA_DOCS_FILE, docs);
    res.json({ success: saved, document: docs[targetIdx], documents: latestDocs });
  });

  // Direct endpoint to attach a new PDF to an Australia post with section tag
  app.post('/api/posts/add-attached-doc', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const { postId, refNumber, candidateName, passportNumber, fullPost } = req.body || {};
    const attachedDocRaw = req.body?.attachedDoc || req.body?.doc;
    if (!attachedDocRaw || (!postId && !refNumber)) {
      res.status(400).json({ error: 'Missing attachedDoc/doc or post identifier (postId/refNumber)' });
      return;
    }

    let attachedDoc = { ...attachedDocRaw };
    if (attachedDoc.dataUrl && attachedDoc.dataUrl.startsWith('data:')) {
      attachedDoc.dataUrl = saveBase64ToFile(attachedDoc.dataUrl, attachedDoc.name || 'document.pdf');
    }
    attachedDoc.type = normalizeAttachedType(attachedDoc, attachedDoc.dataUrl);
    if (!attachedDoc.id) {
      attachedDoc.id = `att-au-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    }

    const posts = filterOutDeleted(readJsonFile<any[]>(POSTS_FILE, []), getDeletedIds().posts);
    const cleanRef = String(refNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');

    let targetIdx = posts.findIndex((p) => {
      if (postId && p.id === postId) return true;
      if (cleanRef) {
        const pRef = (p.refNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const pId = (p.id || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const pVrf = (p.verificationIdNo || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        const pPass = (p.passportNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        if (pRef === cleanRef || pId === cleanRef || pVrf === cleanRef || pPass === cleanRef) {
          return true;
        }
      }
      if (passportNumber) {
        const passClean = passportNumber.toLowerCase().replace(/[-\s_./#:]/g, '');
        const pPass = (p.passportNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        if (passClean && pPass === passClean) return true;
      }
      return false;
    });

    if (targetIdx === -1 && fullPost && fullPost.id) {
      const processedBase = processBase64InDoc(fullPost);
      clearDeletedId('posts', processedBase.id);
      posts.unshift(processedBase);
      targetIdx = 0;
    }

    if (targetIdx === -1) {
      if (!attachedDoc.sectionTag) {
        attachedDoc.sectionTag = 'Australia Work Permit Documents';
      }
      getAttachmentSignatureKeys(attachedDoc).forEach((k) => clearDeletedId('attachments', k));
      const targetRef = refNumber || postId;
      crossSyncAttachedDocToBoth(targetRef, attachedDoc, candidateName, passportNumber);
      const latestPosts = readJsonFile<any[]>(POSTS_FILE, posts);
      res.json({ success: true, message: 'Attached and synced across records', posts: latestPosts });
      return;
    }

    const currentPost = posts[targetIdx];
    const currentAttached = Array.isArray(currentPost.attachedDocuments) ? [...currentPost.attachedDocuments] : [];

    if (!attachedDoc.sectionTag) {
      attachedDoc.sectionTag = currentPost.category || 'Australia Work Permit Documents';
    }
    getAttachmentSignatureKeys(attachedDoc).forEach((k) => clearDeletedId('attachments', k));

    const updatedAttached = upsertServerAttachedInSlot(currentAttached, attachedDoc);

    posts[targetIdx] = {
      ...currentPost,
      attachedDocuments: updatedAttached,
      updatedAt: Date.now(),
    };

    const saved = writeJsonFile(POSTS_FILE, posts);

    const targetRef = currentPost.refNumber || refNumber;
    crossSyncAttachedDocToBoth(
      targetRef,
      attachedDoc,
      currentPost.candidateName || candidateName,
      currentPost.passportNumber || passportNumber
    );

    const latestPosts = readJsonFile<any[]>(POSTS_FILE, posts);
    res.json({ success: saved, post: posts[targetIdx], posts: latestPosts });
  });

  // =========================================================================
  // API: 3-LINE MENU ITEMS (Australia + Canada)
  // =========================================================================
  app.get('/api/menu-items', (_req: Request, res: Response) => {
    let items = readJsonFile<any[]>(MENU_ITEMS_FILE, INITIAL_MENU_ITEMS);
    if (Array.isArray(items) && !items.some((item) => item?.id === 'job-acceptance-pending')) {
      const jobAccItem = INITIAL_MENU_ITEMS.find((i) => i.id === 'job-acceptance-pending');
      if (jobAccItem) {
        const next = [...items];
        const firstIdx = next.findIndex((i) => i?.id === 'australia-work-permit');
        const insertAt = firstIdx !== -1 ? firstIdx + 1 : Math.min(1, next.length);
        next.splice(insertAt, 0, jobAccItem);
        items = next;
        writeJsonFile(MENU_ITEMS_FILE, items);
      }
    }
    res.json({ success: true, items });
  });

  app.post('/api/menu-items', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const items = Array.isArray(req.body) ? req.body : req.body?.items;
    if (!Array.isArray(items)) {
      res.status(400).json({ error: 'Expected an array of menu items' });
      return;
    }
    const saved = writeJsonFile(MENU_ITEMS_FILE, items);
    res.json({ success: saved, count: items.length, items });
  });

  app.get('/api/canada-menu-items', (_req: Request, res: Response) => {
    const items = readJsonFile<any[]>(CANADA_MENU_ITEMS_FILE, INITIAL_CANADA_MENU_ITEMS);
    res.json({ success: true, items });
  });

  app.post('/api/canada-menu-items', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const items = Array.isArray(req.body) ? req.body : req.body?.items;
    if (!Array.isArray(items)) {
      res.status(400).json({ error: 'Expected an array of canada menu items' });
      return;
    }
    const saved = writeJsonFile(CANADA_MENU_ITEMS_FILE, items);
    res.json({ success: saved, count: items.length, items });
  });

  // =========================================================================
  // API: JOB CIRCULAR CATEGORIES, REQUIREMENTS & APPLICATIONS
  // =========================================================================
  app.get('/api/job-categories', (_req: Request, res: Response) => {
    const categories = readJsonFile<any[]>(JOB_CATEGORIES_FILE, []);
    res.json({ success: true, categories, initialized: fs.existsSync(JOB_CATEGORIES_FILE) });
  });

  app.post('/api/job-categories', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const categories = Array.isArray(req.body) ? req.body : req.body?.categories;
    if (!Array.isArray(categories)) {
      res.status(400).json({ error: 'Expected an array of job categories' });
      return;
    }
    const saved = writeJsonFile(JOB_CATEGORIES_FILE, categories);
    res.json({ success: saved, count: categories.length, categories });
  });

  app.get('/api/job-requirements', (_req: Request, res: Response) => {
    const requirements = readJsonFile<any[]>(JOB_REQUIREMENTS_FILE, []);
    res.json({ success: true, requirements, initialized: fs.existsSync(JOB_REQUIREMENTS_FILE) });
  });

  app.post('/api/job-requirements', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const requirements = Array.isArray(req.body) ? req.body : req.body?.requirements;
    if (!Array.isArray(requirements)) {
      res.status(400).json({ error: 'Expected an array of job requirements' });
      return;
    }
    const saved = writeJsonFile(JOB_REQUIREMENTS_FILE, requirements);
    res.json({ success: saved, count: requirements.length, requirements });
  });

  app.get('/api/job-applications', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const applications = readJsonFile<any[]>(JOB_APPLICATIONS_FILE, []);
    res.json({ success: true, applications });
  });

  // Public/same-origin single application submission (appends safely, never overwrites existing applications)
  app.post('/api/job-applications/submit', (req: Request, res: Response) => {
    if (!isSameOriginSafe(req)) {
      res.status(403).json({ success: false, error: 'Invalid request origin.' });
      return;
    }
    const raw = req.body?.application || req.body || {};
    const fullName = String(raw.fullName || raw.applicantName || '').trim().slice(0, 200);
    if (!fullName) {
      res.status(400).json({ success: false, error: 'Applicant name is required.' });
      return;
    }
    const id = String(raw.id || `GN-APP-2026-${Math.floor(1000 + Math.random() * 9000)}`)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 64);
    const application = {
      id: id || `GN-APP-${Date.now()}`,
      categoryId: String(raw.categoryId || '').slice(0, 128),
      categoryName: String(raw.categoryName || '').slice(0, 200),
      jobTitle: String(raw.jobTitle || '').slice(0, 300),
      fullName,
      phone: String(raw.phone || '').slice(0, 64),
      email: String(raw.email || '').slice(0, 200),
      age: String(raw.age || '').slice(0, 32),
      education: String(raw.education || '').slice(0, 200),
      experience: String(raw.experience || '').slice(0, 1000),
      presentAddress: String(raw.presentAddress || '').slice(0, 500),
      nidOrPassport: String(raw.nidOrPassport || raw.passportNumber || '').slice(0, 100),
      notes: String(raw.notes || '').slice(0, 2000),
      status: 'Pending',
      appliedAt: String(raw.appliedAt || new Date().toISOString()).slice(0, 64),
    };
    const existing = readJsonFile<any[]>(JOB_APPLICATIONS_FILE, []);
    const next = [application, ...existing.filter((a) => a?.id !== application.id)].slice(0, 2000);
    const saved = writeJsonFile(JOB_APPLICATIONS_FILE, next);
    res.status(201).json({ success: saved, application });
  });

  app.post('/api/job-applications', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const applications = Array.isArray(req.body) ? req.body : req.body?.applications;
    if (!Array.isArray(applications)) {
      res.status(400).json({ error: 'Expected an array of job applications' });
      return;
    }
    const saved = writeJsonFile(JOB_APPLICATIONS_FILE, applications);
    res.json({ success: saved, count: applications.length, applications });
  });

  // =========================================================================
  // API: WEBSITE USER AUTHENTICATION & SESSIONS
  // =========================================================================
  app.get('/api/auth/me', (req: Request, res: Response) => {
    const session = getActiveSession(req, 'user');
    if (!session) {
      res.json({ authenticated: false, user: null });
      return;
    }
    const users = loadUsersStore();
    const matched = users.find((u) => u.id === session.userId);
    if (!matched) {
      revokeToken(req, 'user');
      clearAuthCookie(req, res, USER_COOKIE_NAME);
      res.json({ authenticated: false, user: null });
      return;
    }
    res.json({ authenticated: true, user: sanitizeUser(matched) });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    if (!isSameOriginSafe(req)) {
      res.status(403).json({ success: false, message: 'Invalid request origin.' });
      return;
    }
    const usernameInput = String(req.body?.username || '').trim().toLowerCase();
    const passwordInput = String(req.body?.password || '');
    if (!usernameInput || !passwordInput.trim()) {
      res.status(400).json({ success: false, message: 'Username and password are required.' });
      return;
    }

    const users = loadUsersStore();
    const matched = users.find(
      (u) => u.username.toLowerCase() === usernameInput || u.email.toLowerCase() === usernameInput
    );
    if (!matched || !verifyPassword(passwordInput, matched.passwordHash)) {
      res.status(401).json({ success: false, message: 'Invalid username/email or password.' });
      return;
    }

    matched.lastLoginAt = new Date().toISOString();
    writeJsonFile(USERS_FILE, users);

    const sessionToken = createServerSession('user', matched.id, matched.role);
    setAuthCookie(req, res, USER_COOKIE_NAME, sessionToken);
    res.json({
      success: true,
      message: 'Login successful!',
      user: sanitizeUser(matched),
      sessionToken,
    });
  });

  app.post('/api/auth/register', (req: Request, res: Response) => {
    if (!isSameOriginSafe(req)) {
      res.status(403).json({ success: false, message: 'Invalid request origin.' });
      return;
    }
    const cleanUsername = String(req.body?.username || '').trim();
    const rawPassword = String(req.body?.password || '');
    const rawEmail = String(req.body?.email || '').trim().toLowerCase();
    const cleanFullName = String(req.body?.fullName || cleanUsername).trim();

    if (!cleanUsername || cleanUsername.length < 3 || cleanUsername.length > 64) {
      res.status(400).json({ success: false, message: 'Username must be between 3 and 64 characters.' });
      return;
    }
    if (!rawPassword.trim() || rawPassword.length < 8 || rawPassword.length > 128) {
      res.status(400).json({ success: false, message: 'Password must be at least 8 characters long.' });
      return;
    }

    const users = loadUsersStore();
    if (users.some((u) => u.username.toLowerCase() === cleanUsername.toLowerCase())) {
      res.status(409).json({ success: false, message: `Username "${cleanUsername}" is already taken.` });
      return;
    }

    let cleanEmail = rawEmail;
    if (cleanEmail) {
      if (!cleanEmail.includes('@') || cleanEmail.length < 5) {
        res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
        return;
      }
      if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
        res.status(409).json({ success: false, message: `Email "${cleanEmail}" is already registered.` });
        return;
      }
    } else {
      const sanitizedBase =
        cleanUsername.toLowerCase().replace(/[^a-z0-9_.-]/g, '').replace(/^[.-]+|[.-]+$/g, '') || 'member';
      cleanEmail = `${sanitizedBase}@portal.local`;
      while (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
        cleanEmail = `${sanitizedBase}.${crypto.randomBytes(2).toString('hex')}@portal.local`;
      }
    }

    const nowIso = new Date().toISOString();
    const newUser: StoredUser = {
      id: `user_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      username: cleanUsername,
      email: cleanEmail,
      fullName: cleanFullName || cleanUsername,
      role: 'user',
      passwordHash: hashPassword(rawPassword),
      provider: 'local',
      createdAt: nowIso,
      lastLoginAt: nowIso,
    };

    const nextUsers = [newUser, ...users];
    const saved = writeJsonFile(USERS_FILE, nextUsers);
    if (!saved) {
      res.status(500).json({ success: false, message: 'Server failed to save account data. Please try again.' });
      return;
    }

    const sessionToken = createServerSession('user', newUser.id, newUser.role);
    setAuthCookie(req, res, USER_COOKIE_NAME, sessionToken);
    res.status(201).json({
      success: true,
      message: 'Account created successfully.',
      user: sanitizeUser(newUser),
      sessionToken,
    });
  });

  app.post('/api/auth/firebase-google', async (req: Request, res: Response) => {
    if (!isSameOriginSafe(req)) {
      res.status(403).json({ success: false, message: 'Invalid request origin.' });
      return;
    }
    const idToken = String(req.body?.idToken || '').trim();
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified || !verified.emailVerified) {
      res.status(401).json({ success: false, message: 'Verified Google Sign-In is required.' });
      return;
    }

    const users = loadUsersStore();
    let matched = users.find((u) => u.email.toLowerCase() === verified.email);
    const nowIso = new Date().toISOString();

    if (!matched) {
      const rawBase = verified.email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '') || 'user';
      let candidateUsername = rawBase;
      let suffix = 1;
      while (users.some((u) => u.username.toLowerCase() === candidateUsername.toLowerCase())) {
        candidateUsername = `${rawBase}${suffix}`;
        suffix += 1;
      }
      matched = {
        id: `user_g_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        username: candidateUsername,
        email: verified.email,
        fullName: verified.displayName || candidateUsername,
        role: 'user',
        passwordHash: hashPassword(crypto.randomBytes(16).toString('hex')),
        provider: 'google',
        createdAt: nowIso,
        lastLoginAt: nowIso,
      };
      users.unshift(matched);
    } else {
      matched.lastLoginAt = nowIso;
    }

    writeJsonFile(USERS_FILE, users);
    const sessionToken = createServerSession('user', matched.id, matched.role);
    setAuthCookie(req, res, USER_COOKIE_NAME, sessionToken);
    res.json({
      success: true,
      user: sanitizeUser(matched),
      sessionToken,
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    revokeToken(req, 'user');
    clearAuthCookie(req, res, USER_COOKIE_NAME);
    res.json({ success: true });
  });

  // =========================================================================
  // API: ADMIN PANEL AUTHENTICATION & REGISTERED USERS MANAGEMENT
  // =========================================================================
  app.get('/api/admin/me', (req: Request, res: Response) => {
    const session = getActiveSession(req, 'admin');
    res.json({ authenticated: Boolean(session) });
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    if (!isSameOriginSafe(req)) {
      res.status(403).json({ success: false, message: 'Invalid request origin.' });
      return;
    }
    const password = String(req.body?.password || '');
    const currentHash = getAdminPasswordHash();
    if (!verifyPassword(password, currentHash)) {
      res.status(401).json({ success: false, message: 'Incorrect admin password.' });
      return;
    }
    const adminToken = createServerSession('admin', 'primary_admin', 'admin');
    setAuthCookie(req, res, ADMIN_COOKIE_NAME, adminToken);
    res.json({ success: true, adminToken });
  });

  app.post('/api/admin/firebase-session', async (req: Request, res: Response) => {
    if (!isSameOriginSafe(req)) {
      res.status(403).json({ success: false, message: 'Invalid request origin.' });
      return;
    }
    const idToken = String(req.body?.idToken || '').trim();
    const verified = await verifyFirebaseIdToken(idToken);
    if (!verified || !verified.emailVerified) {
      res.status(401).json({ success: false, message: 'Verified Google admin session required.' });
      return;
    }
    const isAdminInFirestore = await verifyFirebaseAdminDocExists(verified.uid, idToken);
    if (!isAdminInFirestore) {
      res.status(403).json({ success: false, message: 'Google account does not hold the active Admin lock.' });
      return;
    }
    const adminToken = createServerSession('admin', verified.uid, 'admin');
    setAuthCookie(req, res, ADMIN_COOKIE_NAME, adminToken);
    res.json({ success: true, adminToken });
  });

  app.post('/api/admin/change-password', (req: Request, res: Response) => {
    const adminSession = getActiveSession(req, 'admin');
    if (!adminSession) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const oldPass = String(req.body?.oldPassword || '');
    const newPass = String(req.body?.newPassword || '').trim();
    if (!verifyPassword(oldPass, getAdminPasswordHash())) {
      res.status(400).json({ success: false, message: 'Current password does not match.' });
      return;
    }
    if (!newPass || newPass.length < 8) {
      res.status(400).json({ success: false, message: 'New password must be at least 8 characters.' });
      return;
    }
    writeJsonFile(ADMIN_AUTH_FILE, {
      passwordHash: hashPassword(newPass),
      updatedAt: new Date().toISOString(),
    });
    res.json({ success: true, message: 'Admin password updated successfully.' });
  });

  app.post('/api/admin/logout', (req: Request, res: Response) => {
    revokeToken(req, 'admin');
    clearAuthCookie(req, res, ADMIN_COOKIE_NAME);
    res.json({ success: true });
  });

  app.get('/api/users', (req: Request, res: Response) => {
    const adminSession = getActiveSession(req, 'admin');
    if (!adminSession) {
      res.status(401).json({ error: 'Admin authentication required' });
      return;
    }
    const users = loadUsersStore().map(sanitizeUser);
    res.json({ success: true, users });
  });

  app.post('/api/users/create', (req: Request, res: Response) => {
    const adminSession = getActiveSession(req, 'admin');
    if (!adminSession) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const cleanUsername = String(req.body?.username || '').trim();
    const rawPassword = String(req.body?.password || '');
    const cleanEmail = (
      String(req.body?.email || '').trim() || `${cleanUsername.toLowerCase()}@portal.local`
    ).toLowerCase();
    const cleanFullName = String(req.body?.fullName || cleanUsername).trim();
    const role: 'admin' | 'user' | 'employee' =
      req.body?.role === 'admin' || req.body?.role === 'employee' ? req.body.role : 'user';

    if (!cleanUsername || cleanUsername.length < 3) {
      res.status(400).json({ success: false, message: 'Username must be at least 3 characters long' });
      return;
    }
    if (!rawPassword.trim() || rawPassword.length < 8) {
      res.status(400).json({ success: false, message: 'Password must be at least 8 characters long' });
      return;
    }

    const users = loadUsersStore();
    if (users.some((u) => u.username.toLowerCase() === cleanUsername.toLowerCase())) {
      res.status(409).json({ success: false, message: `Username "${cleanUsername}" is already in use.` });
      return;
    }

    const id = `user_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const newUser: StoredUser = {
      id,
      username: cleanUsername,
      email: cleanEmail,
      fullName: cleanFullName || cleanUsername,
      role,
      passwordHash: hashPassword(rawPassword),
      provider: 'local',
      createdAt: new Date().toISOString(),
    };

    const nextUsers = [newUser, ...users];
    writeJsonFile(USERS_FILE, nextUsers);
    res.json({
      success: true,
      message: `User "${cleanUsername}" created successfully!`,
      user: sanitizeUser(newUser),
      users: nextUsers.map(sanitizeUser),
    });
  });

  app.put('/api/users/:id', (req: Request, res: Response) => {
    const adminSession = getActiveSession(req, 'admin');
    if (!adminSession) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const targetId = String(req.params.id || '').trim();
    const users = loadUsersStore();
    const idx = users.findIndex((u) => u.id === targetId);
    if (idx === -1) {
      res.status(404).json({ success: false, message: 'User not found in database.' });
      return;
    }

    const existing = users[idx];
    const nextUsername = String(req.body?.username || '').trim() || existing.username;
    const nextEmail = String(req.body?.email || '').trim().toLowerCase() || existing.email;
    const nextFullName = String(req.body?.fullName || '').trim() || existing.fullName;
    const nextRole: 'admin' | 'user' | 'employee' =
      req.body?.role === 'admin' || req.body?.role === 'employee' || req.body?.role === 'user'
        ? req.body.role
        : existing.role;
    const nextPasswordRaw = String(req.body?.password || '');
    if (nextPasswordRaw.length > 0 && (!nextPasswordRaw.trim() || nextPasswordRaw.length < 8)) {
      res.status(400).json({ success: false, message: 'Password must be at least 8 characters long' });
      return;
    }

    const duplicate = users.some(
      (u) => u.id !== targetId && u.username.toLowerCase() === nextUsername.toLowerCase()
    );
    if (duplicate) {
      res.status(409).json({ success: false, message: `Username "${nextUsername}" is already in use.` });
      return;
    }

    const updated: StoredUser = {
      ...existing,
      username: nextUsername,
      email: nextEmail,
      fullName: nextFullName,
      role: nextRole,
      passwordHash: nextPasswordRaw ? hashPassword(nextPasswordRaw) : existing.passwordHash,
    };

    const nextUsers = users.map((u) => (u.id === targetId ? updated : u));
    writeJsonFile(USERS_FILE, nextUsers);
    res.json({
      success: true,
      message: 'User credentials updated successfully!',
      user: sanitizeUser(updated),
      users: nextUsers.map(sanitizeUser),
    });
  });

  app.delete('/api/users/:id', (req: Request, res: Response) => {
    const adminSession = getActiveSession(req, 'admin');
    if (!adminSession) {
      res.status(401).json({ success: false, message: 'Admin authentication required.' });
      return;
    }
    const targetId = String(req.params.id || '').trim();
    const users = loadUsersStore();
    const target = users.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ success: false, message: 'User not found.' });
      return;
    }
    const nextUsers = users.filter((u) => u.id !== targetId);
    writeJsonFile(USERS_FILE, nextUsers);
    revokeAllUserSessions(targetId);
    res.json({
      success: true,
      message: `User "${target.username}" removed successfully.`,
      users: nextUsers.map(sanitizeUser),
    });
  });

  app.get('/api/app-config/:key', (req: Request, res: Response) => {
    const allConfig = readJsonFile<Record<string, any>>(APP_CONFIG_FILE, {});
    const key = String(req.params.key || '').trim();
    res.json({ success: true, payload: allConfig[key] || null });
  });

  app.post('/api/app-config/:key', (req: Request, res: Response) => {
    if (!requireAdminSession(req, res)) return;
    const key = String(req.params.key || '').trim();
    if (!key) {
      res.status(400).json({ error: 'Missing config key' });
      return;
    }
    const allConfig = readJsonFile<Record<string, any>>(APP_CONFIG_FILE, {});
    allConfig[key] = req.body?.payload || req.body || {};
    const saved = writeJsonFile(APP_CONFIG_FILE, allConfig);
    res.json({ success: saved, key, payload: allConfig[key] });
  });

  // =========================================================================
  // API: SYNC ALL DATA IN ONE CALL (Used by mobile clients on boot & search)
  // =========================================================================
  app.get('/api/sync-all', (_req: Request, res: Response) => {
    const deletedIds = getDeletedIds();
    const posts = filterOutDeleted(readJsonFile<any[]>(POSTS_FILE, []), deletedIds.posts);
    const canadaDocs = filterOutDeleted(readJsonFile<any[]>(CANADA_DOCS_FILE, []), deletedIds.canada);
    const menuItems = readJsonFile<any[]>(MENU_ITEMS_FILE, INITIAL_MENU_ITEMS);
    const canadaMenuItems = readJsonFile<any[]>(CANADA_MENU_ITEMS_FILE, INITIAL_CANADA_MENU_ITEMS);
    const jobCategories = readJsonFile<any[]>(JOB_CATEGORIES_FILE, []);
    const jobRequirements = readJsonFile<any[]>(JOB_REQUIREMENTS_FILE, []);
    res.json({
      success: true,
      timestamp: Date.now(),
      posts,
      canadaDocs,
      menuItems,
      canadaMenuItems,
      jobCategories,
      jobRequirements,
      deletedIds,
    });
  });

  // Comprehensive semantic section matcher for cross-device searches
  function isSectionMatch(tagOrName?: string, targetSection?: string): boolean {
    if (!tagOrName || !targetSection) return false;
    const tagLower = tagOrName.toLowerCase();
    const targetLower = targetSection.toLowerCase();

    // Direct substring or inclusion
    const cleanTag = tagLower.replace(/[-\s_./#:]/g, '');
    const cleanTarget = targetLower.replace(/[-\s_./#:]/g, '');
    if (cleanTag.includes(cleanTarget) || cleanTarget.includes(cleanTag)) {
      return true;
    }

    // Semantic category groupings
    const rules: { keywords: string[]; synonyms: string[] }[] = [
      {
        keywords: ['offer', 'letter', 'contract', 'appointment', 'অফার'],
        synonyms: ['offer', 'letter', 'contract', 'job-confirmation', 'appointment', 'অফার'],
      },
      {
        keywords: ['biometric', 'vfs', 'fingerprint', 'বায়োমেট্রিক', 'ভিএফএস'],
        synonyms: ['biometric', 'vfs', 'enrollment', 'facial', 'biometric-vfs', 'বায়োমেট্রিক', 'ভিএফএস'],
      },
      {
        keywords: ['confirmation', 'job confirmation', 'sponsorship'],
        synonyms: ['confirmation', 'job-confirmation', 'sponsor', 'conformation'],
      },
      {
        keywords: ['work permit', 'permit', 'application', 'wpd', 'ওয়ার্ক পারমিট'],
        synonyms: ['work-permit', 'permit', 'employment application', 'work permit', 'ওয়ার্ক পারমিট'],
      },
      {
        keywords: ['lmia', 'labour market'],
        synonyms: ['lmia', 'labour market', 'employment and social development'],
      },
      {
        keywords: ['representative', 'imm 5476', 'imm5476', 'রিপ্রেজেন্টেটিভ'],
        synonyms: ['representative', 'imm 5476', 'imm5476', 'রিপ্রেজেন্টেটিভ'],
      },
      {
        keywords: ['family', 'imm 5645', 'imm 5707', 'ফ্যামিলি'],
        synonyms: ['family', 'imm 5645', 'imm 5707', 'ফ্যামিলি'],
      },
      {
        keywords: ['medical', 'health', 'clinic', 'hospital', 'examination', 'মেডিকেল'],
        synonyms: ['medical', 'health', 'clinic', 'clearance', 'examination', 'doctor', 'মেডিকেল'],
      },
      {
        keywords: ['flight', 'ticket', 'air', 'pnr', 'airline', 'transit', 'plane', 'বুকিং', 'টিকেট'],
        synonyms: ['flight', 'ticket', 'airline', 'itinerary', 'air-ticket', 'plane', 'transit', 'booking', 'বুকিং', 'টিকেট'],
      },
      {
        keywords: ['tax', 'tfn', 'superannuation', 'revenue'],
        synonyms: ['tax', 'tfn', 'tin', 'superannuation', 'revenue', 'tax-cert'],
      },
      {
        keywords: ['insurance', 'bupa', 'medibank', 'ovhc', 'cover', 'ইনস্যুরেন্স'],
        synonyms: ['insurance', 'bupa', 'medibank', 'health cover', 'ovhc', 'policy', 'ইনস্যুরেন্স'],
      },
      {
        keywords: ['immi', 'immicard', 'card', 'evidence of immigration'],
        synonyms: ['immi', 'card', 'immicard', 'status'],
      },
      {
        keywords: ['visa', 'grant', 'vevo', 'approval', 'trv', 'ভিসা'],
        synonyms: ['visa', 'grant', 'vevo', 'approval', 'authorized', 'trv', 'ভিসা'],
      },
      {
        keywords: ['identity', 'passport', 'dossier', 'আইডেন্টিটি'],
        synonyms: ['identity', 'passport', 'dossier', 'particulars', 'আইডেন্টিটি'],
      },
    ];

    for (const rule of rules) {
      const targetHas = rule.keywords.some((k) => targetLower.includes(k));
      if (targetHas) {
        const tagHas = rule.synonyms.some((s) => tagLower.includes(s));
        if (tagHas) return true;
      }
    }

    const targetWords = targetLower.split(/[\s_./#:,()\-]+/).filter((w) => w.length >= 4);
    const tagWords = tagLower.split(/[\s_./#:,()\-]+/).filter((w) => w.length >= 4);
    for (const tw of targetWords) {
      if (tagWords.includes(tw)) return true;
    }

    return false;
  }

  // =========================================================================
  // API: DIRECT SEARCH (Cross-device instant verification lookup)
  // Guarantees that any query from phone 2, phone 3, PC, or tablet matches,
  // and aggregates ALL attached PDFs under that client across sections!
  // =========================================================================
  app.get('/api/search', (req: Request, res: Response) => {
    const rawQuery = String(req.query.q || '').trim();
    const deleted = getDeletedIds();
    const deletedPayload = { posts: deleted.posts, canada: deleted.canada };
    if (!rawQuery) {
      res.json({ found: false, result: null, deletedIds: deletedPayload });
      return;
    }
    const targetSection = String(req.query.section || req.query.targetSection || '').trim().toLowerCase();
    const preferredSource = String(req.query.source || '').trim().toLowerCase();

    const cleanQuery = rawQuery.toLowerCase().replace(/[-\s_./#:]/g, '');
    const queryLower = rawQuery.toLowerCase();

    const posts = filterOutDeleted(readJsonFile<any[]>(POSTS_FILE, []), deleted.posts).filter(
      (p) => p && p.status !== 'Archived' && p.status !== 'Draft'
    );
    const canadaDocs = filterOutDeleted(readJsonFile<any[]>(CANADA_DOCS_FILE, []), deleted.canada).filter(
      (c) => c && c.status !== 'Archived'
    );

    const digitsQuery = cleanQuery.replace(/\D/g, '');

    const matchesClean = (val?: string) => {
      if (!val) return false;
      const clean = val.toLowerCase().replace(/[-\s_./#:]/g, '');
      if (clean === cleanQuery || clean.includes(cleanQuery)) {
        return true;
      }
      if (clean.length >= 6 && cleanQuery.includes(clean)) {
        return true;
      }
      if (digitsQuery && digitsQuery.length >= 4) {
        const valDigits = clean.replace(/\D/g, '');
        if (valDigits && (valDigits === digitsQuery || valDigits.includes(digitsQuery))) {
          return true;
        }
      }
      return false;
    };

    // Helper to test if a post matches the query (never by passportNumber)
    const doesPostMatch = (p: any) => {
      const pCand = (p.candidateName || '').toLowerCase();
      const pTitle = (p.title || '').toLowerCase();
      return (
        matchesClean(p.uniqueNumber) ||
        matchesClean(p.refNumber) ||
        matchesClean(p.tinOrRef) ||
        matchesClean(p.idNumber) ||
        matchesClean(p.verificationIdNo) ||
        matchesClean(p.transitionIdNo) ||
        matchesClean(p.id) ||
        pCand.includes(queryLower) ||
        matchesClean(pCand) ||
        pTitle.includes(queryLower) ||
        matchesClean(pTitle)
      );
    };

    // Helper to test if a Canada doc matches the query (never by passportNumber)
    const doesCaMatch = (c: any) => {
      const cCand = (c.candidateName || '').toLowerCase();
      return (
        matchesClean(c.uniqueNumber) ||
        matchesClean(c.tinOrRef) ||
        matchesClean(c.idNumber) ||
        matchesClean(c.verificationIdNo) ||
        matchesClean(c.transitionIdNo) ||
        matchesClean(c.referenceNo) ||
        matchesClean(c.officialDocNumber) ||
        matchesClean(c.lmiaNumber) ||
        matchesClean(c.id) ||
        cCand.includes(queryLower) ||
        matchesClean(cCand) ||
        matchesClean(c.mainTitle)
      );
    };

    // Pass 1: Find all direct query matches in Australia posts and Canada documents
    const matchedPostsDirect = posts.filter(doesPostMatch);
    const matchedCanadaDirect = canadaDocs.filter(doesCaMatch);

    // Pass 2: Expand to ALL records belonging to the same matched client (across sections & countries)
    const matchedPassports = new Set<string>();
    const matchedNames = new Set<string>();
    const matchedRefKeys = new Set<string>();

    const collectIdentityKeys = (rec: any) => {
      if (!rec) return;
      const pass = (rec.passportNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
      if (pass.length >= 5) matchedPassports.add(pass);
      const name = (rec.candidateName || '').toLowerCase().replace(/[-\s_./#:]/g, '');
      if (name.length >= 5) matchedNames.add(name);
      [
        rec.uniqueNumber,
        rec.refNumber,
        rec.tinOrRef,
        rec.referenceNo,
        rec.idNumber,
        rec.verificationIdNo,
        rec.transitionIdNo,
      ].forEach((val) => {
        const cleanVal = (val || '').toLowerCase().replace(/[-\s_./#:]/g, '');
        if (cleanVal.length >= 4) matchedRefKeys.add(cleanVal);
      });
    };

    matchedPostsDirect.forEach(collectIdentityKeys);
    matchedCanadaDirect.forEach(collectIdentityKeys);

    const isSameClientRecord = (rec: any) => {
      if (!rec) return false;
      const recPass = (rec.passportNumber || '').toLowerCase().replace(/[-\s_./#:]/g, '');
      const recName = (rec.candidateName || '').toLowerCase().replace(/[-\s_./#:]/g, '');
      // Check ref key overlap
      const recRefs = [
        rec.uniqueNumber,
        rec.refNumber,
        rec.tinOrRef,
        rec.referenceNo,
        rec.idNumber,
        rec.verificationIdNo,
        rec.transitionIdNo,
      ]
        .map((v) => (v || '').toLowerCase().replace(/[-\s_./#:]/g, ''))
        .filter((v) => v.length >= 4);
      if (recRefs.some((r) => matchedRefKeys.has(r))) return true;
      // Check passport overlap (only if names don't conflict)
      if (recPass && matchedPassports.has(recPass)) {
        if (!recName || matchedNames.size === 0 || matchedNames.has(recName)) {
          return true;
        }
      }
      // Check candidate name overlap
      if (recName && matchedNames.has(recName)) return true;
      return false;
    };

    const matchedPosts = [...matchedPostsDirect];
    const seenPostIds = new Set(matchedPosts.map((p) => p.id));
    posts.forEach((p) => {
      if (p && !seenPostIds.has(p.id) && isSameClientRecord(p)) {
        seenPostIds.add(p.id);
        matchedPosts.push(p);
      }
    });

    const matchedCanada = [...matchedCanadaDirect];
    const seenCaIds = new Set(matchedCanada.map((c) => c.id));
    canadaDocs.forEach((c) => {
      if (c && !seenCaIds.has(c.id) && isSameClientRecord(c)) {
        seenCaIds.add(c.id);
        matchedCanada.push(c);
      }
    });

    // If matches found in either Canada or Australia, merge attachments across ALL client records
    if (matchedCanada.length > 0 || matchedPosts.length > 0) {
      // 1. Gather all attached documents across all matched records
      const allAttached: any[] = [];
      const seenKeys = new Set<string>();
      const seenIds = new Set<string>();

      const addAttachedDoc = (doc: any, parentSection?: string) => {
        if (!doc || !doc.dataUrl || doc.dataUrl === '#') return;
        const normalizedType = normalizeAttachedType(doc, doc.dataUrl);
        const normalizedSection = doc.sectionTag || parentSection || 'Work Permit Documents (ওয়ার্ক পারমিট)';
        const dedupKey = `${normalizedSection}_${doc.name || ''}_${doc.dataUrl || ''}`.trim().toLowerCase();
        if (doc.id && seenIds.has(doc.id)) return;
        if (seenKeys.has(dedupKey)) return;
        if (doc.id) seenIds.add(doc.id);
        seenKeys.add(dedupKey);
        allAttached.push({
          ...doc,
          type: normalizedType,
          sectionTag: normalizedSection,
        });
      };

      matchedCanada.forEach((c) => {
        const parentSec = c.mainTitle || c.subMenu || 'Work Permit Documents (ওয়ার্ক পারমিট)';
        if (Array.isArray(c.attachedDocuments)) {
          c.attachedDocuments.forEach((att: any) => addAttachedDoc(att, parentSec));
        }
        if (c.documentFileUrl && c.documentFileUrl !== '#') {
          const alreadyUrl = allAttached.some((d) => d.dataUrl === c.documentFileUrl);
          if (!alreadyUrl) {
            addAttachedDoc(
              {
                id: `ca-file-${c.id}`,
                name: c.documentFileName || `${c.mainTitle || 'Canada Document'}.pdf`,
                size: 'Official IRCC Document',
                type: normalizeAttachedType({ name: c.documentFileName }, c.documentFileUrl),
                dataUrl: c.documentFileUrl,
                sectionTag: parentSec,
                uploadDate: c.issueDate,
              },
              parentSec
            );
          }
        }
      });

      matchedPosts.forEach((p) => {
        const parentSec = p.category || p.title || 'Australia Work Permit Documents';
        if (Array.isArray(p.attachedDocuments)) {
          p.attachedDocuments.forEach((att: any) => addAttachedDoc(att, parentSec));
        }
        if (Array.isArray(p.galleryImages)) {
          p.galleryImages.forEach((imgUrl: string, idx: number) => {
            if (imgUrl && !imgUrl.includes('unsplash') && !allAttached.some((d) => d.dataUrl === imgUrl)) {
              addAttachedDoc(
                {
                  id: `gallery-doc-${p.id}-${idx}`,
                  name: `${p.title || 'Document'} - Scan ${idx + 1}`,
                  size: 'Official Image Record',
                  type: 'image',
                  dataUrl: imgUrl,
                  sectionTag: parentSec,
                  uploadDate: p.date,
                },
                parentSec
              );
            }
          });
        }
      });

      // 2. Select primary record base (preferring direct match first)
      let chosenRecord: any = null;
      let chosenSource: 'canada' | 'australia' = 'canada';

      if (preferredSource === 'australia' && matchedPostsDirect.length > 0) {
        chosenRecord = matchedPostsDirect[0];
        chosenSource = 'australia';
      } else if (preferredSource === 'canada' && matchedCanadaDirect.length > 0) {
        if (targetSection) {
          const catMatch = matchedCanadaDirect.find(
            (c) =>
              (c.categoryType && c.categoryType.toLowerCase().includes(targetSection)) ||
              (c.mainTitle && c.mainTitle.toLowerCase().includes(targetSection))
          );
          chosenRecord = catMatch || matchedCanadaDirect[0];
        } else {
          chosenRecord = matchedCanadaDirect[0];
        }
        chosenSource = 'canada';
      } else if (matchedCanada.length > 0) {
        if (targetSection) {
          const catMatch = matchedCanada.find(
            (c) =>
              (c.categoryType && c.categoryType.toLowerCase().includes(targetSection)) ||
              (c.mainTitle && c.mainTitle.toLowerCase().includes(targetSection))
          );
          chosenRecord = catMatch || matchedCanada[0];
        } else {
          chosenRecord = matchedCanada[0];
        }
        chosenSource = 'canada';
      } else if (matchedPosts.length > 0) {
        chosenRecord = matchedPosts[0];
        chosenSource = 'australia';
      }

      if (chosenRecord) {
        // 3. Keep baseline strictly in slotNumber (1 -> 10) serial order;
        //    only promote matching section primary (then section matches) when targetSection is provided.
        const slotSorted = sortServerAttachedBySlot(allAttached.map((att) => ({ ...att })));
        let orderedAttached = slotSorted;
        if (targetSection && slotSorted.length > 0) {
          const primaryInSec: any[] = [];
          const otherInSec: any[] = [];
          const rest: any[] = [];
          slotSorted.forEach((att) => {
            const matches =
              isSectionMatch(att.sectionTag, targetSection) || isSectionMatch(att.name, targetSection);
            if (matches && att.isPrimary) {
              primaryInSec.push(att);
            } else if (matches) {
              otherInSec.push(att);
            } else {
              rest.push(att);
            }
          });
          orderedAttached = [...primaryInSec, ...otherInSec, ...rest];
        }

        const consolidated = {
          ...chosenRecord,
          attachedDocuments: orderedAttached,
          documentFileUrl: orderedAttached[0]?.dataUrl || chosenRecord.documentFileUrl,
          documentFileName: orderedAttached[0]?.name || chosenRecord.documentFileName,
        };

        res.json({
          found: true,
          source: chosenSource,
          record: consolidated,
          totalAttachments: allAttached.length,
          deletedIds: deletedPayload,
        });
        return;
      }
    }

    res.json({ found: false, result: null, deletedIds: deletedPayload });
  });

  // =========================================================================
  // VITE / STATIC SERVING
  // =========================================================================
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Ensure API errors (e.g. payload too large) return JSON instead of Express HTML error pages
  app.use((err: any, req: Request, res: Response, next: any) => {
    if (req.path.startsWith('/api/')) {
      const status = err?.status || err?.statusCode || 500;
      const errMsg = err?.message || 'Server request error';
      res.status(status).json({
        success: false,
        message: errMsg,
        error: errMsg,
      });
      return;
    }
    next(err);
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GlobalNet Portal Full-Stack Server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal Server Error:', err);
  process.exit(1);
});
