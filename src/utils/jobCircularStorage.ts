import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  ensureAdminLockClaimed,
} from '../firebase';
import { JobCategory, JobRequirement, JobApplication } from '../types/jobCircular';
import { getAdminHeaders } from './authStorage';

export const JOB_CATEGORIES_UPDATED_EVENT = 'bhp_job_categories_updated';
export const JOB_REQUIREMENTS_UPDATED_EVENT = 'bhp_job_requirements_updated';
export const JOB_APPLICATIONS_UPDATED_EVENT = 'bhp_job_applications_updated';

const JOB_CATEGORIES_CONFIG_ID = 'job_categories';
const JOB_REQUIREMENTS_CONFIG_ID = 'job_requirements';

const LS_CATEGORIES_KEY = 'bhp_job_categories_v1';
const LS_REQUIREMENTS_KEY = 'bhp_job_requirements_v1';
const LS_DELETED_CATS_KEY = 'bhp_job_deleted_cat_ids_v1';
const LS_DELETED_REQS_KEY = 'bhp_job_deleted_req_ids_v1';
const LS_CATS_INIT_KEY = 'bhp_job_cats_initialized_v1';
const LS_REQS_INIT_KEY = 'bhp_job_reqs_initialized_v1';

export const DEFAULT_JOB_CATEGORIES: JobCategory[] = [
  { id: 'cat-electrician', name: 'Electrician', order: 1, createdAt: '2026-01-10' },
  { id: 'cat-cleaner', name: 'Cleaner', order: 2, createdAt: '2026-01-10' },
  { id: 'cat-plumber', name: 'Plumber', order: 3, createdAt: '2026-01-10' },
  { id: 'cat-mechanical', name: 'Mechanical', order: 4, createdAt: '2026-01-10' },
  { id: 'cat-food-packaging', name: 'Food Packaging', order: 5, createdAt: '2026-01-10' },
  { id: 'cat-driver', name: 'Driver', order: 6, createdAt: '2026-01-10' },
  { id: 'cat-construction', name: 'Construction', order: 7, createdAt: '2026-01-10' },
  { id: 'cat-housekeeping', name: 'Housekeeping', order: 8, createdAt: '2026-01-10' },
  { id: 'cat-shop-retail', name: 'Shop / Retail', order: 9, createdAt: '2026-01-10' },
  { id: 'cat-it-tech', name: 'IT & Technology', order: 10, createdAt: '2026-01-10' },
];

export const DEFAULT_JOB_REQUIREMENTS: JobRequirement[] = [
  {
    id: 'req-electrician',
    categoryId: 'cat-electrician',
    categoryName: 'Electrician',
    jobTitle: 'Industrial Electrician & Wireman (ইলেকট্রিশিয়ান)',
    vacancy: '35 Posts (৩৫ জন)',
    salary: '$4,200 - $5,600 AUD / Month (৳৩,৩০,০০০ - ৳৪,৪০,০০০)',
    location: 'Western Australia Sites & Regional Operations',
    dutyHours: '8 Hours / Day (Overtime allowed)',
    experience: '1-3 Years in Electrical Installation or Maintenance',
    ageLimit: '21 to 45 Years',
    education: 'SSC / Vocational / Diploma or Trade Training Certificate',
    requirements: [
      'Basic electrical wiring, switchboard installation and repair knowledge',
      'Familiarity with circuit diagrams, testing equipment and safety protocols',
      'Physical fitness for site operations and technical work',
      'Good teamwork and commitment to workplace safety standards',
    ],
    benefits: [
      'Free Accommodation (কোম্পানির ফ্রি আবাসন)',
      'Free Food / Food Allowance (ফ্রি খাবার বা খাবার ভাতা)',
      'Medical & Health Insurance (মেডিকেল ও হেলথ ইন্স্যুরেন্স)',
      'Annual Leave & Return Air Ticket (বার্ষিক ছুটি ও বিমান টিকেট)',
      'Overtime allowance as per company regulations',
    ],
    deadline: 'Open / Ongoing 2026 Recruitment',
    description: `গ্লোবাল অপারেশনের জন্য দক্ষ ও সহকারী ইলেকট্রিশিয়ান নিয়োগ করা হচ্ছে।`,
    status: 'Active',
    updatedAt: '2026-09-23',
  },
  {
    id: 'req-cleaner',
    categoryId: 'cat-cleaner',
    categoryName: 'Cleaner',
    jobTitle: 'Commercial & Facility Cleaner (ক্লিনার / পরিচ্ছন্নতাকর্মী)',
    vacancy: '50 Posts (৫০ জন)',
    salary: '$3,400 - $4,200 AUD / Month (৳২,৭০,০০০ - ৳৩,৩০,০০০)',
    location: 'Regional Operations Hubs, Camps & Facilities',
    dutyHours: '8 Hours / Day (Shift duty)',
    experience: 'Fresher or 6 months experience in cleaning/facility work',
    ageLimit: '20 to 45 Years',
    education: 'Class 8 / SSC pass',
    requirements: [
      'Offices, camp accommodations and utility facilities cleaning',
      'Waste management, sanitization and floor maintenance',
      'Punctual, disciplined and physically capable',
    ],
    benefits: [
      'Free Company Accommodation',
      'Free Food Provided',
      'Full Health & Medical Cover',
    ],
    deadline: 'Open / Ongoing 2026 Recruitment',
    description: `ক্যাম্প ও অফিস প্রাঙ্গণে পরিচ্ছন্নতা বজায় রাখার জন্য উদ্যমী কর্মী নিয়োগ চলছে।`,
    status: 'Active',
    updatedAt: '2026-09-23',
  },
];

function readJsonLs<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonLs(key: string, value: unknown): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function loadDeletedSet(key: string): Set<string> {
  const list = readJsonLs<unknown>(key, []);
  const set = new Set<string>();
  if (Array.isArray(list)) {
    list.forEach((id) => {
      if (typeof id === 'string' && id) set.add(id);
    });
  }
  return set;
}

function persistDeletedSet(key: string, set: Set<string>): void {
  writeJsonLs(key, Array.from(set).slice(-500));
}

const deletedCategoryIds = loadDeletedSet(LS_DELETED_CATS_KEY);
const deletedRequirementIds = loadDeletedSet(LS_DELETED_REQS_KEY);

function loadInitialCategories(): JobCategory[] {
  const initialized = readJsonLs<boolean>(LS_CATS_INIT_KEY, false);
  const stored = readJsonLs<JobCategory[] | null>(LS_CATEGORIES_KEY, null);
  if (Array.isArray(stored) && (initialized || stored.length > 0)) {
    return stored.filter((c) => c && c.id && !deletedCategoryIds.has(c.id));
  }
  return DEFAULT_JOB_CATEGORIES.filter((c) => !deletedCategoryIds.has(c.id));
}

function loadInitialRequirements(): JobRequirement[] {
  const initialized = readJsonLs<boolean>(LS_REQS_INIT_KEY, false);
  const stored = readJsonLs<JobRequirement[] | null>(LS_REQUIREMENTS_KEY, null);
  if (Array.isArray(stored) && (initialized || stored.length > 0)) {
    return stored.filter((r) => r && r.id && !deletedRequirementIds.has(r.id));
  }
  return DEFAULT_JOB_REQUIREMENTS.filter((r) => !deletedRequirementIds.has(r.id));
}

let jobCategoriesCache: JobCategory[] = loadInitialCategories();
let jobRequirementsCache: JobRequirement[] = loadInitialRequirements();
let jobApplicationsCache: JobApplication[] = [];

// Mutation epochs prevent 5-second background polling from overwriting in-progress or recent edits/deletes
let categoriesEpoch = 0;
let requirementsEpoch = 0;

const broadcastEvent = (eventName: string) => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(eventName));
  }
};

function setCategoriesCache(next: JobCategory[], persistLocal = true): void {
  const filtered = Array.isArray(next)
    ? next.filter((c) => c && c.id && !deletedCategoryIds.has(c.id))
    : [];
  jobCategoriesCache = filtered;
  if (persistLocal) {
    writeJsonLs(LS_CATS_INIT_KEY, true);
    writeJsonLs(LS_CATEGORIES_KEY, filtered);
  }
  broadcastEvent(JOB_CATEGORIES_UPDATED_EVENT);
}

function setRequirementsCache(next: JobRequirement[], persistLocal = true): void {
  const filtered = Array.isArray(next)
    ? next.filter((r) => r && r.id && !deletedRequirementIds.has(r.id))
    : [];
  jobRequirementsCache = filtered;
  if (persistLocal) {
    writeJsonLs(LS_REQS_INIT_KEY, true);
    writeJsonLs(LS_REQUIREMENTS_KEY, filtered);
  }
  broadcastEvent(JOB_REQUIREMENTS_UPDATED_EVENT);
}

async function fetchJsonIfAvailable(url: string, init?: RequestInit): Promise<any> {
  try {
    const r = await fetch(url, { cache: 'no-store', ...init });
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (!r.ok || !ct.includes('application/json')) return null;
    return await r.json().catch(() => null);
  } catch {
    return null;
  }
}

export const syncJobCircularsFromServer = async (): Promise<void> => {
  const startCatEpoch = categoriesEpoch;
  const startReqEpoch = requirementsEpoch;

  try {
    const [catRes, reqRes, appRes] = await Promise.all([
      fetchJsonIfAvailable('/api/job-categories'),
      fetchJsonIfAvailable('/api/job-requirements'),
      fetchJsonIfAvailable('/api/job-applications', {
        credentials: 'include',
        headers: getAdminHeaders(),
      }),
    ]);

    // Sync categories ONLY if no local edit/delete happened during fetch
    if (startCatEpoch === categoriesEpoch) {
      let incomingCats: JobCategory[] | null = null;
      if (catRes?.initialized && Array.isArray(catRes.categories)) {
        incomingCats = catRes.categories;
      } else if (Array.isArray(catRes?.categories) && catRes.categories.length > 0) {
        incomingCats = catRes.categories;
      } else {
        const catSnap = await getDoc(doc(db, 'app_config', JOB_CATEGORIES_CONFIG_ID)).catch(() => null);
        if (catSnap?.exists()) {
          const data = catSnap.data();
          if (Array.isArray(data?.payload?.items)) {
            incomingCats = data.payload.items;
          }
        }
      }

      if (incomingCats !== null && startCatEpoch === categoriesEpoch) {
        const filtered = incomingCats.filter((c) => c && c.id && !deletedCategoryIds.has(c.id));
        const prevJson = JSON.stringify(jobCategoriesCache);
        const nextJson = JSON.stringify(filtered);
        if (prevJson !== nextJson) {
          setCategoriesCache(filtered, true);
        }
      }
    }

    // Sync requirements ONLY if no local edit/delete happened during fetch
    if (startReqEpoch === requirementsEpoch) {
      let incomingReqs: JobRequirement[] | null = null;
      if (reqRes?.initialized && Array.isArray(reqRes.requirements)) {
        incomingReqs = reqRes.requirements;
      } else if (Array.isArray(reqRes?.requirements) && reqRes.requirements.length > 0) {
        incomingReqs = reqRes.requirements;
      } else {
        const reqSnap = await getDoc(doc(db, 'app_config', JOB_REQUIREMENTS_CONFIG_ID)).catch(() => null);
        if (reqSnap?.exists()) {
          const data = reqSnap.data();
          if (Array.isArray(data?.payload?.items)) {
            incomingReqs = data.payload.items;
          }
        }
      }

      if (incomingReqs !== null && startReqEpoch === requirementsEpoch) {
        const filtered = incomingReqs.filter((r) => r && r.id && !deletedRequirementIds.has(r.id));
        const prevJson = JSON.stringify(jobRequirementsCache);
        const nextJson = JSON.stringify(filtered);
        if (prevJson !== nextJson) {
          setRequirementsCache(filtered, true);
        }
      }
    }

    if (Array.isArray(appRes?.applications)) {
      jobApplicationsCache = appRes.applications;
      broadcastEvent(JOB_APPLICATIONS_UPDATED_EVENT);
    }

    if (auth.currentUser?.emailVerified) {
      const appSnap = await getDocs(
        query(collection(db, 'job_applications'), orderBy('createdAt', 'desc'), limit(100))
      ).catch(() => null);
      if (appSnap && !appSnap.empty) {
        const existingMap = new Map(jobApplicationsCache.map((a) => [a.id, a]));
        appSnap.docs.forEach((d) => {
          const data = d.data();
          const item: JobApplication = {
            id: data.id || d.id,
            categoryId: data.categoryId || '',
            categoryName: data.categoryName || '',
            jobTitle: data.jobTitle || '',
            fullName: data.applicantName || data.fullName || '',
            phone: data.phone || '',
            email: data.email || '',
            age: data.age || '',
            education: data.education || '',
            experience: data.experience || '',
            presentAddress: data.presentAddress || '',
            nidOrPassport: data.passportNumber || data.nidOrPassport || '',
            notes: data.notes || '',
            status: data.status || 'Pending',
            appliedAt: data.appliedAt || '',
          };
          if (!existingMap.has(item.id)) {
            existingMap.set(item.id, item);
          }
        });
        jobApplicationsCache = Array.from(existingMap.values());
        broadcastEvent(JOB_APPLICATIONS_UPDATED_EVENT);
      }
    }
  } catch (err) {
    console.warn('Job circulars sync notice:', err);
  }
};

async function persistAppConfigArray(configId: string, items: any[]): Promise<{ ok: boolean }> {
  const endpoint =
    configId === JOB_CATEGORIES_CONFIG_ID ? '/api/job-categories' : '/api/job-requirements';
  const body =
    configId === JOB_CATEGORIES_CONFIG_ID ? { categories: items } : { requirements: items };

  let expressOk = false;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      credentials: 'include',
      headers: getAdminHeaders(),
      body: JSON.stringify(body),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    expressOk = res.ok && ct.includes('application/json');
  } catch {
    expressOk = false;
  }

  let firestoreOk = false;
  if (auth.currentUser?.emailVerified) {
    try {
      await ensureAdminLockClaimed(auth.currentUser).catch(() => false);
      const refDoc = doc(db, 'app_config', configId);
      const snap = await getDoc(refDoc).catch(() => null);
      const existing = snap && snap.exists() ? snap.data() : null;
      await setDoc(refDoc, {
        configId,
        payload: { items },
        isPublicConfig: true,
        authorUid: existing?.authorUid || auth.currentUser.uid,
        createdAt: existing?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      firestoreOk = true;
    } catch (err) {
      console.warn(`Firestore ${configId} save notice:`, err);
      firestoreOk = false;
    }
  }

  return { ok: expressOk || firestoreOk };
}

export const getStoredJobCategories = (): JobCategory[] => jobCategoriesCache;

export const saveJobCategories = (categories: JobCategory[]): void => {
  categoriesEpoch += 1;
  setCategoriesCache(categories, true);
  persistAppConfigArray(JOB_CATEGORIES_CONFIG_ID, jobCategoriesCache).catch(console.error);
};

export const addJobCategory = (name: string): JobCategory => {
  const trimmed = name.trim();
  const slug = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const id = `cat-${slug}-${Date.now().toString().slice(-4)}`;
  if (deletedCategoryIds.delete(id)) {
    persistDeletedSet(LS_DELETED_CATS_KEY, deletedCategoryIds);
  }
  const newCat: JobCategory = {
    id,
    name: trimmed,
    order: jobCategoriesCache.length + 1,
    createdAt: new Date().toISOString().split('T')[0],
  };
  saveJobCategories([...jobCategoriesCache, newCat]);
  return newCat;
};

export const removeJobCategory = (id: string): void => {
  deletedCategoryIds.add(id);
  persistDeletedSet(LS_DELETED_CATS_KEY, deletedCategoryIds);
  saveJobCategories(jobCategoriesCache.filter((c) => c.id !== id));

  // Also remove any orphaned requirement tied to this deleted category so it never comes back
  const orphanedReqs = jobRequirementsCache.filter((r) => r.categoryId === id);
  if (orphanedReqs.length > 0) {
    orphanedReqs.forEach((r) => deletedRequirementIds.add(r.id));
    persistDeletedSet(LS_DELETED_REQS_KEY, deletedRequirementIds);
    saveJobRequirements(jobRequirementsCache.filter((r) => r.categoryId !== id));
  }
};

export const updateJobCategory = (id: string, newName: string): void => {
  const trimmed = newName.trim();
  saveJobCategories(
    jobCategoriesCache.map((c) => (c.id === id ? { ...c, name: trimmed } : c))
  );

  // Keep matching requirement's categoryName synchronized across the site
  const hasMatchingReq = jobRequirementsCache.some((r) => r.categoryId === id);
  if (hasMatchingReq) {
    saveJobRequirements(
      jobRequirementsCache.map((r) =>
        r.categoryId === id
          ? { ...r, categoryName: trimmed, updatedAt: new Date().toISOString().split('T')[0] }
          : r
      )
    );
  }
};

export const resetJobCategoriesToDefault = (): void => {
  deletedCategoryIds.clear();
  persistDeletedSet(LS_DELETED_CATS_KEY, deletedCategoryIds);
  saveJobCategories(DEFAULT_JOB_CATEGORIES);
};

export const getStoredJobRequirements = (): JobRequirement[] => jobRequirementsCache;

export const saveJobRequirements = (requirements: JobRequirement[]): void => {
  requirementsEpoch += 1;
  setRequirementsCache(requirements, true);
  persistAppConfigArray(JOB_REQUIREMENTS_CONFIG_ID, jobRequirementsCache).catch(console.error);
};

export const getJobRequirementByCategoryId = (categoryId: string): JobRequirement | null => {
  const found = jobRequirementsCache.find((r) => r.categoryId === categoryId);
  if (found) return found;
  const cat = jobCategoriesCache.find((c) => c.id === categoryId);
  if (cat) {
    const foundByName = jobRequirementsCache.find(
      (r) => r.categoryName.toLowerCase() === cat.name.toLowerCase()
    );
    if (foundByName) return foundByName;
  }
  return null;
};

export const upsertJobRequirement = (req: JobRequirement): void => {
  if (req.id && deletedRequirementIds.delete(req.id)) {
    persistDeletedSet(LS_DELETED_REQS_KEY, deletedRequirementIds);
  }
  const idx = jobRequirementsCache.findIndex(
    (r) => r.id === req.id || r.categoryId === req.categoryId
  );
  const nextReq = { ...req, updatedAt: new Date().toISOString().split('T')[0] };
  const updated =
    idx >= 0
      ? jobRequirementsCache.map((r, i) => (i === idx ? nextReq : r))
      : [nextReq, ...jobRequirementsCache];
  saveJobRequirements(updated);
};

export const deleteJobRequirement = (id: string): void => {
  deletedRequirementIds.add(id);
  persistDeletedSet(LS_DELETED_REQS_KEY, deletedRequirementIds);
  saveJobRequirements(jobRequirementsCache.filter((r) => r.id !== id));
};

export const resetJobRequirementsToDefault = (): void => {
  deletedRequirementIds.clear();
  persistDeletedSet(LS_DELETED_REQS_KEY, deletedRequirementIds);
  saveJobRequirements(DEFAULT_JOB_REQUIREMENTS);
};

export const getStoredJobApplications = (): JobApplication[] => jobApplicationsCache;

function persistApplicationsToServer(apps: JobApplication[]): void {
  fetch('/api/job-applications', {
    method: 'POST',
    credentials: 'include',
    headers: getAdminHeaders(),
    body: JSON.stringify({ applications: apps }),
  }).catch(console.error);
}

export const saveJobApplications = (apps: JobApplication[]): void => {
  jobApplicationsCache = apps;
  broadcastEvent(JOB_APPLICATIONS_UPDATED_EVENT);
  persistApplicationsToServer(apps);
};

export const addJobApplication = (
  appData: Omit<JobApplication, 'id' | 'appliedAt' | 'status'>
): JobApplication => {
  const randNum = Math.floor(1000 + Math.random() * 9000);
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

  const id = `GN-APP-2026-${randNum}`;
  const appliedAt = `${dateStr}, ${timeStr}`;

  const newApp: JobApplication = {
    ...appData,
    id,
    status: 'Pending',
    appliedAt,
  };

  jobApplicationsCache = [newApp, ...jobApplicationsCache];
  broadcastEvent(JOB_APPLICATIONS_UPDATED_EVENT);
  fetch('/api/job-applications/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ application: newApp }),
  }).catch(console.error);

  setDoc(doc(db, 'job_applications', id), {
    id,
    categoryId: String(appData.categoryId || '').slice(0, 128),
    categoryName: String(appData.categoryName || '').slice(0, 200),
    jobTitle: String(appData.jobTitle || '').slice(0, 300),
    applicantName: String(appData.fullName || 'Applicant').slice(0, 200),
    phone: String(appData.phone || '').slice(0, 64),
    email: String(appData.email || '').slice(0, 200),
    passportNumber: String(appData.nidOrPassport || '').slice(0, 100),
    experience: String(appData.experience || '').slice(0, 1000),
    notes: String(appData.notes || '').slice(0, 5000),
    status: 'Pending',
    appliedAt,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch(() => {});

  return newApp;
};

export const updateJobApplicationStatus = (
  id: string,
  newStatus: JobApplication['status']
): void => {
  jobApplicationsCache = jobApplicationsCache.map((a) =>
    a.id === id ? { ...a, status: newStatus } : a
  );
  broadcastEvent(JOB_APPLICATIONS_UPDATED_EVENT);
  persistApplicationsToServer(jobApplicationsCache);

  if (auth.currentUser?.emailVerified) {
    updateDoc(doc(db, 'job_applications', id), {
      status: newStatus,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }
};

export const deleteJobApplication = (id: string): void => {
  jobApplicationsCache = jobApplicationsCache.filter((a) => a.id !== id);
  broadcastEvent(JOB_APPLICATIONS_UPDATED_EVENT);
  persistApplicationsToServer(jobApplicationsCache);

  if (auth.currentUser?.emailVerified) {
    deleteDoc(doc(db, 'job_applications', id)).catch(() => {});
  }
};

export const clearAllJobApplications = (): void => {
  const prev = [...jobApplicationsCache];
  jobApplicationsCache = [];
  broadcastEvent(JOB_APPLICATIONS_UPDATED_EVENT);
  persistApplicationsToServer([]);

  if (auth.currentUser?.emailVerified && prev.length > 0) {
    const batch = writeBatch(db);
    prev.forEach((a) => {
      batch.delete(doc(db, 'job_applications', a.id));
    });
    batch.commit().catch(() => {});
  }
};
