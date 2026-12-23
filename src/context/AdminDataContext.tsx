import React, { createContext, useContext, useState, useEffect } from 'react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { User } from 'firebase/auth';
import {
  auth,
  db,
  checkIsAdminInFirestore,
  signOutFirebaseAdmin,
  subscribeAdminAuth,
  ensureAdminLockClaimed,
} from '../firebase';
import { ADMIN_LOCK_LOST_EVENT } from '../utils/documentsFirestore';
import { getAdminHeaders, setAdminSessionToken } from '../utils/authStorage';
import { hashPasswordClient, verifyPasswordClient } from '../utils/clientCrypto';
import { CommodityItem, NewsItem, ReportItem, EventItem, StockMarketData } from '../types';
import { COMMODITIES, NEWS_ARTICLES, REPORTS, UPCOMING_EVENTS, STOCK_DATA } from '../data';
import { PositiveListOccupation } from '../types/portal';
import { POSITIVE_LIST_DATA } from '../data/portalData';

export interface JobPosting {
  id: string;
  title: string;
  department: string;
  location: string;
  type: 'Full-time' | 'Contract' | 'Part-time';
  experience: string;
  status: 'Active' | 'Draft' | 'Closed';
  postedDate: string;
  description: string;
}

export interface JobApplicant {
  id: string;
  name: string;
  email: string;
  phone: string;
  jobTitle: string;
  appliedDate: string;
  resumeFileName: string;
  status: 'New' | 'Under Review' | 'Shortlisted' | 'Rejected';
  notes: string;
}

export interface ContactSubmission {
  id: string;
  name: string;
  email: string;
  phone: string;
  country: string;
  inquiryType: string;
  message: string;
  submittedAt: string;
  status: 'New' | 'Replied' | 'Archived';
}

export interface Subscriber {
  id: string;
  email: string;
  subscribedAt: string;
  source: string;
}

export interface SiteSettings {
  brandName: string;
  logoText: string;
  footerCopyright: string;
  primaryEmail: string;
  supportPhone: string;
  facebookUrl: string;
  linkedinUrl: string;
  twitterUrl: string;
  youtubeUrl: string;
  announcementEnabled?: boolean;
  announcementText?: string;
}

export interface SeoSettings {
  metaTitle: string;
  metaDescription: string;
  keywords: string;
  ogImageUrl: string;
}

export interface StockApiConfig {
  provider: 'AlphaVantage' | 'Finnhub' | 'YahooFinance' | 'InternalSimulation';
  apiKey: string;
  pollingIntervalMinutes: number;
  autoRefresh: boolean;
  lastSyncStatus: 'Connected' | 'Error' | 'Idle';
  lastSyncTimestamp: string;
}

export type AdminRole = 'Super Admin' | 'Editor' | 'HR Manager';

interface AdminDataContextType {
  isAuthenticated: boolean;
  firebaseAdminUser: User | null;
  loginAdmin: (password: string) => Promise<boolean>;
  unlockAdminSession: (idToken?: string, verifiedUser?: User | null) => Promise<void>;
  logoutAdmin: () => void;
  changeAdminPassword: (oldPass: string, newPass: string) => Promise<{ success: boolean; message: string }>;

  commodities: CommodityItem[];
  addCommodity: (item: CommodityItem) => void;
  updateCommodity: (id: string, updated: Partial<CommodityItem>) => void;
  deleteCommodity: (id: string) => void;

  news: NewsItem[];
  addNews: (item: NewsItem) => void;
  updateNews: (id: string, updated: Partial<NewsItem>) => void;
  deleteNews: (id: string) => void;

  reports: ReportItem[];
  addReport: (item: ReportItem) => void;
  updateReport: (id: string, updated: Partial<ReportItem>) => void;
  deleteReport: (id: string) => void;

  events: EventItem[];
  addEvent: (item: EventItem) => void;
  updateEvent: (id: string, updated: Partial<EventItem>) => void;
  deleteEvent: (id: string) => void;

  stockData: Record<string, StockMarketData>;
  updateStockPrice: (exchange: string, price: string, changePercent: string) => void;

  jobs: JobPosting[];
  addJob: (job: JobPosting) => void;
  updateJob: (id: string, updated: Partial<JobPosting>) => void;
  deleteJob: (id: string) => void;
  applicants: JobApplicant[];
  addApplicant: (applicant: Omit<JobApplicant, 'id' | 'appliedDate' | 'status'>) => void;
  updateApplicantStatus: (id: string, status: JobApplicant['status']) => void;
  deleteApplicant: (id: string) => void;
  clearAllApplicants: () => void;

  inquiries: ContactSubmission[];
  addInquiry: (inquiry: Omit<ContactSubmission, 'id' | 'submittedAt' | 'status'>) => void;
  updateInquiryStatus: (id: string, status: ContactSubmission['status']) => void;
  deleteInquiry: (id: string) => void;

  subscribers: Subscriber[];
  addSubscriber: (email: string) => boolean;
  exportSubscribersCsv: () => void;

  siteSettings: SiteSettings;
  updateSiteSettings: (settings: Partial<SiteSettings>) => void;

  seoSettings: SeoSettings;
  updateSeoSettings: (seo: Partial<SeoSettings>) => void;

  stockApiConfig: StockApiConfig;
  updateStockApiConfig: (config: Partial<StockApiConfig>) => void;
  testStockApiConnection: () => Promise<boolean>;

  adminRole: AdminRole;
  setAdminRole: (role: AdminRole) => void;

  positiveList: PositiveListOccupation[];
  addPositiveListOccupation: (item: PositiveListOccupation) => void;
  updatePositiveListOccupation: (anzscoCode: string, updated: Partial<PositiveListOccupation>) => void;
  deletePositiveListOccupation: (anzscoCode: string) => void;
  resetPositiveList: () => void;

  analytics: {
    totalVisitors: number;
    pageViews: number;
    bounceRate: string;
    avgSessionDuration: string;
  };
}

const defaultJobs: JobPosting[] = [
  {
    id: 'job-1',
    title: 'Senior Geotechnical Engineer',
    department: 'Mining Operations',
    location: 'Perth, WA, Australia',
    type: 'Full-time',
    experience: '5+ years',
    status: 'Active',
    postedDate: '10 Sep 2026',
    description: 'Lead geotechnical hazard assessments and open-pit ground support design for WA Iron Ore.',
  },
  {
    id: 'job-2',
    title: 'Process Automation Specialist',
    department: 'Technology & Innovation',
    location: 'Santiago, Chile',
    type: 'Full-time',
    experience: '3+ years',
    status: 'Active',
    postedDate: '07 Sep 2026',
    description: 'Optimize autonomous haulage operations and remote monitoring systems at Minera Escondida.',
  },
];

const defaultSiteSettings: SiteSettings = {
  brandName: 'BHP WORLD',
  logoText: 'BHP WORLD',
  footerCopyright: '© 2026 BHP WORLD. Independent portal — not affiliated with BHP Group Limited or any government agency.',
  primaryEmail: 'support@portal.local',
  supportPhone: '+61 0000 000 000',
  facebookUrl: '',
  linkedinUrl: '',
  twitterUrl: '',
  youtubeUrl: '',
  announcementEnabled: false,
  announcementText: 'BHP WORLD independent visa document lookup and network services updates.',
};

const defaultSeoSettings: SeoSettings = {
  metaTitle: 'BHP WORLD — Independent Visa & Network Services',
  metaDescription:
    'BHP WORLD is an independent and unofficial portal for visa document tracking, reference lookup, and network services.',
  keywords: 'BHP WORLD, Visa Services, Document Tracking, Network Services, Job Circulars',
  ogImageUrl: 'https://images.unsplash.com/photo-1578328819058-b69f3a3b0f6b?auto=format&fit=crop&w=1200&q=80',
};

const defaultStockApiConfig: StockApiConfig = {
  provider: 'InternalSimulation',
  apiKey: 'INTERNAL_SIM_KEY',
  pollingIntervalMinutes: 5,
  autoRefresh: true,
  lastSyncStatus: 'Connected',
  lastSyncTimestamp: '2026-09-17 03:30 AEST',
};

const STATIC_ADMIN_HASH_KEY = 'bhp_static_admin_hash_v1';
const STATIC_ADMIN_SESSION_KEY = 'bhp_static_admin_unlocked_v1';
const INITIAL_ADMIN_PBKDF2_HASH =
  'pbkdf2$5a69309ddd8679e8bf03b5d82bf8a527$9304f38e709d0a7c79a1a7b61b4c76664311a4b57380f9b62935e61a4bf6255f';

function getStaticAdminHash(): string {
  if (typeof window !== 'undefined' && window.localStorage) {
    const stored = window.localStorage.getItem(STATIC_ADMIN_HASH_KEY);
    if (stored && stored.startsWith('pbkdf2$')) return stored;
  }
  return INITIAL_ADMIN_PBKDF2_HASH;
}

const AdminDataContext = createContext<AdminDataContextType | undefined>(undefined);

async function saveConfigDoc(configId: string, payload: Record<string, any>, isPublicConfig: boolean) {
  try {
    await fetch(`/api/app-config/${encodeURIComponent(configId)}`, {
      method: 'POST',
      credentials: 'include',
      headers: getAdminHeaders(),
      body: JSON.stringify({ payload }),
    });
  } catch (err) {
    console.warn(`Server config save notice (${configId}):`, err);
  }

  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const adminSnap = await getDoc(doc(db, 'admins', user.uid)).catch(() => null);
  if (!adminSnap?.exists()) {
    const claimed = await ensureAdminLockClaimed(user).catch(() => false);
    if (!claimed) return;
  }
  const docRef = doc(db, 'app_config', configId);
  try {
    const snap = await getDoc(docRef);
    const existing = snap.exists() ? snap.data() : null;
    await setDoc(docRef, {
      configId,
      payload,
      isPublicConfig,
      authorUid: existing?.authorUid || user.uid,
      createdAt: existing?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn(`Firestore config mirror skipped (${configId}):`, err);
  }
}

export const AdminDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [commodities, setCommodities] = useState<CommodityItem[]>(COMMODITIES);
  const [news, setNews] = useState<NewsItem[]>(NEWS_ARTICLES);
  const [reports, setReports] = useState<ReportItem[]>(REPORTS);
  const [events, setEvents] = useState<EventItem[]>(UPCOMING_EVENTS);
  const [jobs, setJobs] = useState<JobPosting[]>(defaultJobs);
  const [applicants, setApplicants] = useState<JobApplicant[]>([]);
  const [inquiries, setInquiries] = useState<ContactSubmission[]>([]);
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(defaultSiteSettings);
  const [seoSettings, setSeoSettings] = useState<SeoSettings>(defaultSeoSettings);
  const [stockApiConfig, setStockApiConfig] = useState<StockApiConfig>(defaultStockApiConfig);
  const [positiveList, setPositiveList] = useState<PositiveListOccupation[]>(POSITIVE_LIST_DATA);
  const [stockData, setStockData] = useState<Record<string, StockMarketData>>(STOCK_DATA);

  const [adminRole, setAdminRole] = useState<AdminRole>('Super Admin');
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [firebaseAdminUser, setFirebaseAdminUser] = useState<User | null>(null);
  const pendingVerifiedUidRef = React.useRef<string | null>(null);

  // Sync app_config & verify existing admin session on boot
  useEffect(() => {
    fetch('/api/admin/me', { credentials: 'include', cache: 'no-store' })
      .then(async (res) => {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.status === 404 || res.status === 405 || !ct.includes('application/json')) {
          if (typeof window !== 'undefined' && window.sessionStorage?.getItem(STATIC_ADMIN_SESSION_KEY) === '1') {
            setIsAuthenticated(true);
          }
          return;
        }
        const data = res.ok ? await res.json().catch(() => null) : null;
        if (data?.authenticated) {
          setIsAuthenticated(true);
        }
      })
      .catch(() => {
        if (typeof window !== 'undefined' && window.sessionStorage?.getItem(STATIC_ADMIN_SESSION_KEY) === '1') {
          setIsAuthenticated(true);
        }
      });

    const handleLockLost = () => {
      pendingVerifiedUidRef.current = null;
      setFirebaseAdminUser(null);
    };
    window.addEventListener(ADMIN_LOCK_LOST_EVENT, handleLockLost);

    const unsub = subscribeAdminAuth(async (user) => {
      if (user && user.emailVerified) {
        try {
          let isActualAdmin = await checkIsAdminInFirestore(user, true);
          if (!isActualAdmin && pendingVerifiedUidRef.current === user.uid) {
            isActualAdmin = await ensureAdminLockClaimed(user).catch(() => false);
          }
          if (isActualAdmin) {
            pendingVerifiedUidRef.current = user.uid;
            setFirebaseAdminUser(user);
            const idToken = await user.getIdToken().catch(() => '');
            if (idToken) {
              const res = await fetch('/api/admin/firebase-session', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken }),
              }).catch(() => null);
              const data = res && res.ok ? await res.json().catch(() => null) : null;
              if (data?.adminToken) {
                setAdminSessionToken(data.adminToken);
              }
            }
            setIsAuthenticated(true);
            return;
          }
        } catch {
          // Non-admin or lock not owned by this account
        }
      }
      pendingVerifiedUidRef.current = null;
      setFirebaseAdminUser(null);
    });

    (async () => {
      try {
        const fetchServerConfig = async (key: string) => {
          const res = await fetch(`/api/app-config/${encodeURIComponent(key)}`, { cache: 'no-store' });
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!res.ok || !ct.includes('application/json')) return null;
          const data = await res.json().catch(() => null);
          return data?.payload || null;
        };

        const [
          srvSite,
          srvSeo,
          srvNews,
          siteSnap,
          seoSnap,
          newsSnap,
        ] = await Promise.all([
          fetchServerConfig('site_settings').catch(() => null),
          fetchServerConfig('seo_settings').catch(() => null),
          fetchServerConfig('news_items').catch(() => null),
          getDoc(doc(db, 'app_config', 'site_settings')).catch(() => null),
          getDoc(doc(db, 'app_config', 'seo_settings')).catch(() => null),
          getDoc(doc(db, 'app_config', 'news_items')).catch(() => null),
        ]);

        const sitePayload = srvSite || (siteSnap?.exists() ? siteSnap.data().payload : null);
        if (sitePayload) {
          setSiteSettings({ ...defaultSiteSettings, ...sitePayload });
        }

        const seoPayload = srvSeo || (seoSnap?.exists() ? seoSnap.data().payload : null);
        if (seoPayload) {
          setSeoSettings({ ...defaultSeoSettings, ...seoPayload });
        }

        const newsPayload = srvNews || (newsSnap?.exists() ? newsSnap.data().payload : null);
        if (newsPayload && Array.isArray(newsPayload.items)) {
          setNews(newsPayload.items);
        }
      } catch (err) {
        console.warn('Initial config load notice:', err);
      }
    })();

    return () => {
      unsub();
      window.removeEventListener(ADMIN_LOCK_LOST_EVENT, handleLockLost);
    };
  }, []);

  const loginAdmin = async (password: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
        body: JSON.stringify({ password }),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404 || res.status === 405 || !ct.includes('application/json')) {
        const validStatic = await verifyPasswordClient(password, getStaticAdminHash());
        if (validStatic) {
          if (typeof window !== 'undefined' && window.sessionStorage) {
            window.sessionStorage.setItem(STATIC_ADMIN_SESSION_KEY, '1');
          }
          setIsAuthenticated(true);
          return true;
        }
        return false;
      }
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        if (data.adminToken) {
          setAdminSessionToken(data.adminToken);
        }
        setIsAuthenticated(true);
        return true;
      }
      return false;
    } catch {
      const validStatic = await verifyPasswordClient(password, getStaticAdminHash()).catch(() => false);
      if (validStatic) {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.setItem(STATIC_ADMIN_SESSION_KEY, '1');
        }
        setIsAuthenticated(true);
        return true;
      }
      return false;
    }
  };

  const unlockAdminSession = async (idToken?: string, verifiedUser?: User | null): Promise<void> => {
    const activeUser = verifiedUser ?? (auth.currentUser?.emailVerified ? auth.currentUser : null);
    if (activeUser && activeUser.emailVerified) {
      const holdsLock = await checkIsAdminInFirestore(activeUser, true);
      if (holdsLock) {
        pendingVerifiedUidRef.current = activeUser.uid;
        setFirebaseAdminUser(activeUser);
      } else {
        pendingVerifiedUidRef.current = null;
        setFirebaseAdminUser(null);
      }
    }
    if (idToken) {
      const res = await fetch('/api/admin/firebase-session', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }).catch(() => null);
      const data = res && res.ok ? await res.json().catch(() => null) : null;
      if (data?.adminToken) {
        setAdminSessionToken(data.adminToken);
      }
    }
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(STATIC_ADMIN_SESSION_KEY, '1');
    }
    setIsAuthenticated(true);
  };

  const logoutAdmin = () => {
    fetch('/api/admin/logout', {
      method: 'POST',
      credentials: 'include',
      headers: getAdminHeaders(),
    }).catch(() => {});
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(STATIC_ADMIN_SESSION_KEY);
    }
    setAdminSessionToken(null);
    pendingVerifiedUidRef.current = null;
    setIsAuthenticated(false);
    setFirebaseAdminUser(null);
    signOutFirebaseAdmin().catch(() => {});
  };

  const updateStockPrice = (exchange: string, price: string, changePercent: string) => {
    setStockData((prev) => {
      const existing = (prev && prev[exchange]) || STOCK_DATA[exchange] || STOCK_DATA.ASX;
      const cleanPercent = String(changePercent || '').trim();
      const isPositive = !cleanPercent.startsWith('-');
      return {
        ...prev,
        [exchange]: {
          ...existing,
          price: String(price || '0.00'),
          changePercent: cleanPercent || '0.00%',
          isPositive,
          timestamp: `Updated ${new Date().toLocaleTimeString()} (Admin)`,
        },
      };
    });
  };

  const addPositiveListOccupation = (item: PositiveListOccupation) => {
    setPositiveList((prev) => {
      const exists = prev.some((o) => o.anzscoCode === item.anzscoCode);
      return exists
        ? prev.map((o) => (o.anzscoCode === item.anzscoCode ? item : o))
        : [item, ...prev];
    });
  };

  const updatePositiveListOccupation = (anzscoCode: string, updated: Partial<PositiveListOccupation>) => {
    setPositiveList((prev) =>
      prev.map((item) => (item.anzscoCode === anzscoCode ? { ...item, ...updated } : item))
    );
  };

  const deletePositiveListOccupation = (anzscoCode: string) => {
    setPositiveList((prev) => prev.filter((item) => item.anzscoCode !== anzscoCode));
  };

  const resetPositiveList = () => {
    setPositiveList(POSITIVE_LIST_DATA);
  };

  const addCommodity = (item: CommodityItem) => setCommodities((prev) => [item, ...prev]);
  const updateCommodity = (id: string, updated: Partial<CommodityItem>) =>
    setCommodities((prev) => prev.map((c) => (c.id === id ? { ...c, ...updated } : c)));
  const deleteCommodity = (id: string) =>
    setCommodities((prev) => prev.filter((c) => c.id !== id));

  const addNews = (item: NewsItem) => {
    setNews((prev) => {
      const next = [item, ...prev];
      saveConfigDoc('news_items', { items: next }, true).catch(() => {});
      return next;
    });
  };
  const updateNews = (id: string, updated: Partial<NewsItem>) => {
    setNews((prev) => {
      const next = prev.map((n) => (n.id === id ? { ...n, ...updated } : n));
      saveConfigDoc('news_items', { items: next }, true).catch(() => {});
      return next;
    });
  };
  const deleteNews = (id: string) => {
    setNews((prev) => {
      const next = prev.filter((n) => n.id !== id);
      saveConfigDoc('news_items', { items: next }, true).catch(() => {});
      return next;
    });
  };

  const addReport = (item: ReportItem) => setReports((prev) => [item, ...prev]);
  const updateReport = (id: string, updated: Partial<ReportItem>) =>
    setReports((prev) => prev.map((r) => (r.id === id ? { ...r, ...updated } : r)));
  const deleteReport = (id: string) =>
    setReports((prev) => prev.filter((r) => r.id !== id));

  const addEvent = (item: EventItem) => setEvents((prev) => [item, ...prev]);
  const updateEvent = (id: string, updated: Partial<EventItem>) =>
    setEvents((prev) => prev.map((e) => (e.id === id ? { ...e, ...updated } : e)));
  const deleteEvent = (id: string) =>
    setEvents((prev) => prev.filter((e) => e.id !== id));

  const addJob = (job: JobPosting) => setJobs((prev) => [job, ...prev]);
  const updateJob = (id: string, updated: Partial<JobPosting>) =>
    setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...updated } : j)));
  const deleteJob = (id: string) => setJobs((prev) => prev.filter((j) => j.id !== id));

  const updateApplicantStatus = (id: string, status: JobApplicant['status']) =>
    setApplicants((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)));
  const addApplicant = (data: Omit<JobApplicant, 'id' | 'appliedDate' | 'status'>) => {
    const newApplicant: JobApplicant = {
      ...data,
      id: `app-${Date.now()}`,
      appliedDate: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      status: 'New',
    };
    setApplicants((prev) => [newApplicant, ...prev]);
  };
  const deleteApplicant = (id: string) =>
    setApplicants((prev) => prev.filter((a) => a.id !== id));
  const clearAllApplicants = () => setApplicants([]);

  const addInquiry = (data: Omit<ContactSubmission, 'id' | 'submittedAt' | 'status'>) => {
    const newInquiry: ContactSubmission = {
      ...data,
      id: `inq-${Date.now()}`,
      submittedAt: new Date().toLocaleString(),
      status: 'New',
    };
    setInquiries((prev) => [newInquiry, ...prev]);
  };
  const updateInquiryStatus = (id: string, status: ContactSubmission['status']) =>
    setInquiries((prev) => prev.map((inq) => (inq.id === id ? { ...inq, status } : inq)));
  const deleteInquiry = (id: string) =>
    setInquiries((prev) => prev.filter((inq) => inq.id !== id));

  const addSubscriber = (email: string): boolean => {
    if (!email || !email.includes('@')) return false;
    if (!subscribers.some((s) => s.email.toLowerCase() === email.toLowerCase())) {
      const newSub: Subscriber = {
        id: `sub-${Date.now()}`,
        email,
        subscribedAt: new Date().toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' }),
        source: 'Website Submission',
      };
      setSubscribers((prev) => [newSub, ...prev]);
    }
    return true;
  };

  const exportSubscribersCsv = () => {
    const headers = 'ID,Email,Subscribed Date,Source\n';
    const rows = subscribers
      .map((s) => `"${s.id}","${s.email}","${s.subscribedAt}","${s.source}"`)
      .join('\n');
    const blob = new Blob([headers + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `bhp_newsletter_subscribers_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const updateSiteSettings = (settings: Partial<SiteSettings>) => {
    setSiteSettings((prev) => {
      const next = { ...prev, ...settings };
      saveConfigDoc('site_settings', next, true).catch(() => {});
      return next;
    });
  };

  const updateSeoSettings = (seo: Partial<SeoSettings>) => {
    setSeoSettings((prev) => {
      const next = { ...prev, ...seo };
      saveConfigDoc('seo_settings', next, true).catch(() => {});
      return next;
    });
  };

  const updateStockApiConfig = (config: Partial<StockApiConfig>) =>
    setStockApiConfig((prev) => ({ ...prev, ...config }));

  const testStockApiConnection = async (): Promise<boolean> => {
    return new Promise((resolve) => {
      setTimeout(() => {
        setStockApiConfig((prev) => ({
          ...prev,
          lastSyncStatus: 'Connected',
          lastSyncTimestamp: new Date().toLocaleTimeString() + ' UTC',
        }));
        resolve(true);
      }, 600);
    });
  };

  const changeAdminPassword = async (
    oldPass: string,
    newPass: string
  ): Promise<{ success: boolean; message: string }> => {
    const cleanNew = String(newPass || '').trim();
    if (!cleanNew || cleanNew.length < 8) {
      return { success: false, message: 'New password must be at least 8 characters.' };
    }
    try {
      const res = await fetch('/api/admin/change-password', {
        method: 'POST',
        credentials: 'include',
        headers: getAdminHeaders(),
        body: JSON.stringify({ oldPassword: oldPass, newPassword: cleanNew }),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404 || res.status === 405 || !ct.includes('application/json')) {
        const matches = await verifyPasswordClient(oldPass, getStaticAdminHash());
        if (!matches) {
          return { success: false, message: 'Current password does not match.' };
        }
        const nextHash = await hashPasswordClient(cleanNew);
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(STATIC_ADMIN_HASH_KEY, nextHash);
        }
        return { success: true, message: 'Admin password updated successfully.' };
      }
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        return { success: true, message: data.message || 'Admin password updated.' };
      }
      return { success: false, message: data?.message || 'Unable to change admin password.' };
    } catch {
      return { success: false, message: 'Network error updating password.' };
    }
  };

  const analytics = {
    totalVisitors: 1428950,
    pageViews: 4892110,
    bounceRate: '28.4%',
    avgSessionDuration: '3m 42s',
  };

  return (
    <AdminDataContext.Provider
      value={{
        isAuthenticated,
        firebaseAdminUser,
        loginAdmin,
        unlockAdminSession,
        logoutAdmin,
        changeAdminPassword,
        commodities,
        addCommodity,
        updateCommodity,
        deleteCommodity,
        news,
        addNews,
        updateNews,
        deleteNews,
        reports,
        addReport,
        updateReport,
        deleteReport,
        events,
        addEvent,
        updateEvent,
        deleteEvent,
        stockData,
        updateStockPrice,
        jobs,
        addJob,
        updateJob,
        deleteJob,
        applicants,
        addApplicant,
        updateApplicantStatus,
        deleteApplicant,
        clearAllApplicants,
        inquiries,
        addInquiry,
        updateInquiryStatus,
        deleteInquiry,
        subscribers,
        addSubscriber,
        exportSubscribersCsv,
        siteSettings,
        updateSiteSettings,
        seoSettings,
        updateSeoSettings,
        stockApiConfig,
        updateStockApiConfig,
        testStockApiConnection,
        adminRole,
        setAdminRole,
        positiveList,
        addPositiveListOccupation,
        updatePositiveListOccupation,
        deletePositiveListOccupation,
        resetPositiveList,
        analytics,
      }}
    >
      {children}
    </AdminDataContext.Provider>
  );
};

export const useAdminData = () => {
  const context = useContext(AdminDataContext);
  if (!context) {
    throw new Error('useAdminData must be used within an AdminDataProvider');
  }
  return context;
};
