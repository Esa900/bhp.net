import { AdminPost, AttachedDoc, PostCategory } from '../types';
import { getAdminHeaders } from './authStorage';
import { UploadAuthRequiredError, uploadDataUrlDocument } from './fileUpload';
import { sortAttachedDocsBySlot, upsertAttachedDocInSlot } from './attachedDocSorting';
import {
  adminPostToFirestoreDoc,
  deleteAllCountryDocumentsFromFirestore,
  deleteDocumentFromFirestore,
  fetchDocumentsByCountryFromFirestore,
  firestoreDocToAdminPost,
  saveDocumentRecordToFirestore,
} from './documentsFirestore';

export const POSTS_UPDATED_EVENT = 'bhp_posts_updated';

export const DEFAULT_CATEGORIES: PostCategory[] = [
  {
    id: 'cat-1',
    name: 'Employment Application & Verification',
    slug: 'employment-verification',
    description: 'Work permit verification, employment contracts, and employee onboarding records.',
  },
  {
    id: 'cat-2',
    name: 'Mining & Resources',
    slug: 'mining-resources',
    description: 'Operational updates, extraction technology, and global commodity extraction.',
  },
  {
    id: 'cat-3',
    name: 'Sustainability & ESG',
    slug: 'sustainability-esg',
    description: 'Decarbonisation targets, environmental biodiversity, and ethical governance.',
  },
  {
    id: 'cat-4',
    name: 'Visa & Immigration Permits',
    slug: 'visa-immigration',
    description: 'Visa sponsorship reference tracking, grant updates, and independent document lookup.',
  },
  {
    id: 'cat-5',
    name: 'Portal Circulars & Notices',
    slug: 'corporate-circulars',
    description: 'General portal releases, announcements, and uploaded reference notices.',
  },
];

const DELETED_POST_IDS_STORAGE_KEY = 'bhp_deleted_post_ids_v1';

let postsMemoryCache: AdminPost[] = [];
let postsMutationEpoch = 0;

function loadPersistedDeletedPostIds(): Set<string> {
  const set = new Set<string>();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(DELETED_POST_IDS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((id) => {
            if (typeof id === 'string' && id) set.add(id);
          });
        }
      }
    }
  } catch {
    // Ignore malformed storage
  }
  return set;
}

const knownDeletedPostIds = loadPersistedDeletedPostIds();

function persistKnownDeletedPostIds(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const list = Array.from(knownDeletedPostIds).slice(-500);
      window.localStorage.setItem(DELETED_POST_IDS_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {
    // Ignore quota errors
  }
}

export const getKnownDeletedPostIds = (): Set<string> => new Set(knownDeletedPostIds);

export const bumpPostsMutationEpoch = (): number => {
  postsMutationEpoch += 1;
  return postsMutationEpoch;
};

function updateMemoryPostsCache(posts: AdminPost[]) {
  const safeList = Array.isArray(posts)
    ? posts.filter((p) => p && (!p.id || !knownDeletedPostIds.has(p.id)))
    : [];
  postsMemoryCache = safeList;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(POSTS_UPDATED_EVENT, { detail: postsMemoryCache }));
  }
}

export const setAdminPostsCache = (posts: AdminPost[], bumpEpoch = true): void => {
  if (bumpEpoch) {
    postsMutationEpoch += 1;
  }
  updateMemoryPostsCache(posts);
};

export const getStoredAdminPosts = (): AdminPost[] => {
  return postsMemoryCache;
};

async function tryPostJsonExpress(url: string, bodyObj: unknown): Promise<{ ok: boolean; isExpressAvailable: boolean; payload: any }> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers: getAdminHeaders(),
      body: JSON.stringify(bodyObj),
    });
    const ct = (response.headers.get('content-type') || '').toLowerCase();
    if (response.status === 404 || response.status === 405 || !ct.includes('application/json')) {
      return { ok: false, isExpressAvailable: false, payload: null };
    }
    const payload = await response.json().catch(() => ({}));
    return { ok: response.ok, isExpressAvailable: true, payload };
  } catch {
    return { ok: false, isExpressAvailable: false, payload: null };
  }
}

async function tryDeleteExpress(url: string): Promise<{ ok: boolean; isExpressAvailable: boolean; payload: any }> {
  try {
    const response = await fetch(url, {
      method: 'DELETE',
      credentials: 'include',
      headers: getAdminHeaders(),
    });
    const ct = (response.headers.get('content-type') || '').toLowerCase();
    if (response.status === 404 || response.status === 405 || !ct.includes('application/json')) {
      return { ok: false, isExpressAvailable: false, payload: null };
    }
    const payload = await response.json().catch(() => ({}));
    return { ok: response.ok, isExpressAvailable: true, payload };
  } catch {
    return { ok: false, isExpressAvailable: false, payload: null };
  }
}

export const syncAdminPostsFromServer = async (): Promise<AdminPost[]> => {
  const startEpoch = postsMutationEpoch;
  try {
    const [expressOutcome, firestoreRaw] = await Promise.all([
      fetch('/api/posts', { cache: 'no-store' })
        .then(async (r): Promise<{ status: 'ok' | 'unavailable' | 'error'; data: any }> => {
          const ct = (r.headers.get('content-type') || '').toLowerCase();
          if (r.status === 404 || r.status === 405 || !ct.includes('application/json')) {
            return { status: 'unavailable', data: null };
          }
          if (!r.ok) {
            return { status: 'error', data: null };
          }
          const data = await r.json().catch(() => null);
          return data ? { status: 'ok', data } : { status: 'error', data: null };
        })
        .catch(() => ({ status: 'unavailable' as const, data: null })),
      fetchDocumentsByCountryFromFirestore('australia').catch(() => []),
    ]);

    if (postsMutationEpoch !== startEpoch) {
      return postsMemoryCache;
    }

    const serverRes = expressOutcome.data;
    if (Array.isArray(serverRes?.deletedIds)) {
      let changed = false;
      serverRes.deletedIds.forEach((id: string) => {
        if (id && !knownDeletedPostIds.has(id)) {
          knownDeletedPostIds.add(id);
          changed = true;
        }
      });
      if (changed) persistKnownDeletedPostIds();
    }

    // If Express server is reachable but returned a transient 5xx/JSON error, do NOT merge stale Firestore docs
    // without fresh server deletedIds. If Express is unavailable on a static host, safely merge Firestore docs
    // filtered by persisted knownDeletedPostIds.
    if (expressOutcome.status === 'error') {
      updateMemoryPostsCache(postsMemoryCache);
      return postsMemoryCache;
    }

    const serverPosts: AdminPost[] = Array.isArray(serverRes?.posts)
      ? serverRes.posts
      : expressOutcome.status === 'unavailable'
        ? postsMemoryCache
        : [];
    const deletedSet = new Set<string>(knownDeletedPostIds);
    const firestorePosts: AdminPost[] = Array.isArray(firestoreRaw)
      ? firestoreRaw.map(firestoreDocToAdminPost)
      : [];

    const mergedMap = new Map<string, AdminPost>();
    serverPosts.forEach((p) => {
      if (p && p.id && !deletedSet.has(p.id)) {
        mergedMap.set(p.id, p);
      }
    });
    firestorePosts.forEach((p) => {
      if (p && p.id && !deletedSet.has(p.id)) {
        const existing = mergedMap.get(p.id);
        if (!existing || (p.updatedAt || 0) > (existing.updatedAt || 0)) {
          mergedMap.set(p.id, p);
        }
      }
    });

    const combined = Array.from(mergedMap.values()).sort(
      (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
    );
    updateMemoryPostsCache(combined);
    return combined;
  } catch (err) {
    console.warn('Australia posts sync notice:', err);
    return postsMemoryCache;
  }
};

async function sanitizeAndUploadPostFiles(post: AdminPost): Promise<AdminPost> {
  const cleanPost: AdminPost = { ...post };
  const refKey = (cleanPost.refNumber || cleanPost.id || '').trim();

  if (cleanPost.candidatePhotoUrl && cleanPost.candidatePhotoUrl.startsWith('data:')) {
    cleanPost.candidatePhotoUrl = await uploadDataUrlDocument(
      'candidate_photo.jpg',
      cleanPost.candidatePhotoUrl,
      'image',
      refKey
    );
  }

  if (cleanPost.imageUrl && cleanPost.imageUrl.startsWith('data:')) {
    cleanPost.imageUrl = await uploadDataUrlDocument(
      'post_cover.jpg',
      cleanPost.imageUrl,
      'image',
      refKey
    );
  }

  if (Array.isArray(cleanPost.galleryImages) && cleanPost.galleryImages.length > 0) {
    let inlineGalleryChars = 0;
    const nextGallery: string[] = [];
    for (let idx = 0; idx < cleanPost.galleryImages.length; idx++) {
      const img = cleanPost.galleryImages[idx];
      if (img && img.startsWith('data:')) {
        const forceBlob = inlineGalleryChars >= 360_000;
        const resolvedUrl = await uploadDataUrlDocument(
          `gallery_${idx + 1}.jpg`,
          img,
          'image',
          refKey,
          forceBlob
        );
        if (resolvedUrl.startsWith('data:')) {
          inlineGalleryChars += resolvedUrl.length;
        }
        nextGallery.push(resolvedUrl);
      } else {
        nextGallery.push(img);
      }
    }
    cleanPost.galleryImages = nextGallery;
  }

  if (cleanPost.attachedDocuments && cleanPost.attachedDocuments.length > 0) {
    const cleanAttached = await Promise.all(
      cleanPost.attachedDocuments.map(async (att) => {
        const fallbackSection = att.sectionTag || cleanPost.category || 'Australia Work Permit Documents';
        const isPdf =
          att.type === 'pdf' ||
          att.name.toLowerCase().endsWith('.pdf') ||
          Boolean(att.dataUrl && (att.dataUrl.includes('application/pdf') || att.dataUrl.includes('JVBERi')));
        const nextType: 'pdf' | 'image' | 'other' = isPdf ? 'pdf' : att.type;

        if (att.dataUrl && att.dataUrl.startsWith('data:')) {
          const uploadedUrl = await uploadDataUrlDocument(
            att.name || 'document.pdf',
            att.dataUrl,
            nextType,
            refKey
          );
          return {
            ...att,
            type: nextType,
            sectionTag: fallbackSection,
            dataUrl: uploadedUrl,
          };
        }
        return {
          ...att,
          type: nextType,
          sectionTag: fallbackSection,
        };
      })
    );
    cleanPost.attachedDocuments = sortAttachedDocsBySlot(cleanAttached);
  }

  return cleanPost;
}

export const upsertStoredAdminPostAsync = async (post: AdminPost): Promise<AdminPost[]> => {
  postsMutationEpoch += 1;
  if (post?.id && knownDeletedPostIds.delete(post.id)) {
    persistKnownDeletedPostIds();
  }
  const sanitized: AdminPost = {
    ...(await sanitizeAndUploadPostFiles(post)),
    updatedAt: Date.now(),
  };

  const [expressResult, firestoreResult] = await Promise.all([
    tryPostJsonExpress('/api/posts/upsert', { post: sanitized }),
    saveDocumentRecordToFirestore((uid) => adminPostToFirestoreDoc(sanitized, uid))
      .then((res) => ({ ok: Boolean(res), savedId: res?.id, error: null as Error | null }))
      .catch((err: any) => ({
        ok: false,
        savedId: undefined as string | undefined,
        error: err instanceof Error ? err : new Error(String(err)),
      })),
  ]);

  if (expressResult.isExpressAvailable && !expressResult.ok && !firestoreResult.ok) {
    throw new Error(expressResult.payload?.error || 'Failed to save Australia post.');
  }

  if (!expressResult.ok && !firestoreResult.ok) {
    if (firestoreResult.error) {
      throw firestoreResult.error;
    }
    throw new UploadAuthRequiredError(
      'সার্ভার বা ডেটাবেস সেশন ভেরিফাই করা নেই। অ্যাডমিন প্যানেলের উপরের Verify Admin বাটন থেকে একবার যাচাই করে পুনরায় সেভ করুন।'
    );
  }

  const finalPost: AdminPost =
    firestoreResult.savedId && firestoreResult.savedId !== sanitized.id
      ? { ...sanitized, id: firestoreResult.savedId }
      : sanitized;

  if (Array.isArray(expressResult.payload?.deletedIds)) {
    expressResult.payload.deletedIds.forEach((did: string) => {
      if (did) knownDeletedPostIds.add(did);
    });
    persistKnownDeletedPostIds();
  }

  let nextList: AdminPost[];
  if (expressResult.ok && Array.isArray(expressResult.payload?.posts)) {
    nextList = expressResult.payload.posts;
  } else if (finalPost.id !== sanitized.id) {
    nextList = [
      finalPost,
      ...postsMemoryCache.filter((p) => p.id !== sanitized.id && p.id !== finalPost.id),
    ];
  } else {
    const idx = postsMemoryCache.findIndex((p) => p.id === sanitized.id);
    nextList =
      idx !== -1
        ? postsMemoryCache.map((p, i) => (i === idx ? { ...p, ...sanitized } : p))
        : [sanitized, ...postsMemoryCache];
  }

  updateMemoryPostsCache(nextList);
  return nextList;
};

export const addAttachedDocToPostAsync = async (params: {
  postId: string;
  refNumber?: string;
  candidateName?: string;
  passportNumber?: string;
  fullPost?: AdminPost;
  doc: AttachedDoc;
}): Promise<AdminPost[]> => {
  postsMutationEpoch += 1;
  const { postId, refNumber, candidateName, passportNumber, fullPost, doc: rawNewDoc } = params;
  const refKey = (refNumber || fullPost?.refNumber || postId).trim();

  let sanitizedNewDoc: AttachedDoc = { ...rawNewDoc };
  const resolvedAttType =
    sanitizedNewDoc.type === 'image' || sanitizedNewDoc.type === 'other' ? sanitizedNewDoc.type : 'pdf';
  if (sanitizedNewDoc.dataUrl && sanitizedNewDoc.dataUrl.startsWith('data:')) {
    const uploadedUrl = await uploadDataUrlDocument(
      sanitizedNewDoc.name || 'document.pdf',
      sanitizedNewDoc.dataUrl,
      resolvedAttType,
      refKey
    );
    sanitizedNewDoc = { ...sanitizedNewDoc, dataUrl: uploadedUrl };
  }

  const cleanFullPost = fullPost ? await sanitizeAndUploadPostFiles(fullPost) : undefined;
  const existingTarget = postsMemoryCache.find((p) => p.id === postId) || cleanFullPost;
  const baseAttachedDocs =
    cleanFullPost?.attachedDocuments ?? existingTarget?.attachedDocuments ?? [];
  const updatedTargetPost: AdminPost | null = existingTarget
    ? {
        ...existingTarget,
        ...(cleanFullPost || {}),
        attachedDocuments: upsertAttachedDocInSlot(baseAttachedDocs, sanitizedNewDoc),
        updatedAt: Date.now(),
      }
    : null;

  const [expressResult, firestoreResult] = await Promise.all([
    tryPostJsonExpress('/api/posts/add-attached-doc', {
      postId,
      refNumber: refKey,
      candidateName,
      passportNumber,
      fullPost: cleanFullPost,
      attachedDoc: sanitizedNewDoc,
    }),
    updatedTargetPost
      ? saveDocumentRecordToFirestore((uid) => adminPostToFirestoreDoc(updatedTargetPost, uid))
          .then((res) => ({ ok: Boolean(res), savedId: res?.id, error: null as Error | null }))
          .catch((err: any) => ({
            ok: false,
            savedId: undefined as string | undefined,
            error: err instanceof Error ? err : new Error(String(err)),
          }))
      : Promise.resolve({ ok: false, savedId: undefined as string | undefined, error: null as Error | null }),
  ]);

  if (expressResult.ok && Array.isArray(expressResult.payload?.posts)) {
    const srvTarget = expressResult.payload.posts.find((p: AdminPost) => p.id === postId);
    if (srvTarget && !firestoreResult.ok) {
      await saveDocumentRecordToFirestore((uid) => adminPostToFirestoreDoc(srvTarget, uid)).catch(() => null);
    }
    updateMemoryPostsCache(expressResult.payload.posts);
    return expressResult.payload.posts;
  }

  if (firestoreResult.ok && updatedTargetPost) {
    const finalTarget: AdminPost =
      firestoreResult.savedId && firestoreResult.savedId !== updatedTargetPost.id
        ? { ...updatedTargetPost, id: firestoreResult.savedId }
        : updatedTargetPost;
    const nextList =
      finalTarget.id !== postId
        ? [finalTarget, ...postsMemoryCache.filter((p) => p.id !== postId && p.id !== finalTarget.id)]
        : postsMemoryCache.some((p) => p.id === postId)
        ? postsMemoryCache.map((p) => (p.id === postId ? finalTarget : p))
        : [finalTarget, ...postsMemoryCache];
    updateMemoryPostsCache(nextList);
    return nextList;
  }

  if (firestoreResult.error) {
    throw firestoreResult.error;
  }
  throw new UploadAuthRequiredError(
    expressResult.payload?.error ||
      'PDF সংযুক্ত করতে পারেনি। অ্যাডমিন প্যানেলের উপরের Verify Admin বাটন থেকে একবার যাচাই করে পুনরায় চেষ্টা করুন।'
  );
};

export const saveStoredAdminPostsAsync = async (posts: AdminPost[]): Promise<boolean> => {
  postsMutationEpoch += 1;
  const incomingIds = new Set(posts.map((p) => p?.id).filter(Boolean));
  postsMemoryCache.forEach((p) => {
    if (p?.id && !incomingIds.has(p.id)) {
      knownDeletedPostIds.add(p.id);
    }
  });
  const expressRes = await tryPostJsonExpress('/api/posts?replace=true', { posts });
  if (expressRes.isExpressAvailable && !expressRes.ok) {
    throw new Error(`Failed to save posts (${expressRes.payload?.error || 'Server error'})`);
  }
  if (Array.isArray(expressRes.payload?.deletedIds)) {
    expressRes.payload.deletedIds.forEach((did: string) => {
      if (did) knownDeletedPostIds.add(did);
    });
  }
  persistKnownDeletedPostIds();
  updateMemoryPostsCache(posts);
  return true;
};

export const saveStoredAdminPosts = (posts: AdminPost[]): void => {
  saveStoredAdminPostsAsync(posts).catch((err) => {
    console.warn('Save admin posts error:', err);
  });
};

export const deleteStoredAdminPostAsync = async (id: string): Promise<AdminPost[]> => {
  postsMutationEpoch += 1;
  knownDeletedPostIds.add(id);
  const [expressRes, fsDeleted] = await Promise.all([
    tryDeleteExpress(`/api/posts/${encodeURIComponent(id)}`),
    deleteDocumentFromFirestore(id).catch(() => false),
  ]);

  if (expressRes.isExpressAvailable && !expressRes.ok && !fsDeleted) {
    knownDeletedPostIds.delete(id);
    throw new Error(expressRes.payload?.error || 'Failed to delete post');
  }

  if (!expressRes.ok && !fsDeleted) {
    knownDeletedPostIds.delete(id);
    throw new Error(
      'ডিলিট করা যায়নি। অ্যাডমিন প্যানেলের উপরের Verify Admin বাটন থেকে একবার যাচাই করে পুনরায় চেষ্টা করুন।'
    );
  }

  if (Array.isArray(expressRes.payload?.deletedIds)) {
    expressRes.payload.deletedIds.forEach((did: string) => {
      if (did) knownDeletedPostIds.add(did);
    });
  }
  persistKnownDeletedPostIds();

  const nextList = expressRes.ok && Array.isArray(expressRes.payload?.posts)
    ? expressRes.payload.posts
    : postsMemoryCache.filter((p) => p.id !== id);
  updateMemoryPostsCache(nextList);
  return nextList;
};

export const deleteAllStoredAdminPostsAsync = async (): Promise<void> => {
  postsMutationEpoch += 1;
  postsMemoryCache.forEach((p) => {
    if (p?.id) knownDeletedPostIds.add(p.id);
  });
  const [expressRes, fsDeleted] = await Promise.all([
    tryPostJsonExpress('/api/posts/delete-all', {}),
    deleteAllCountryDocumentsFromFirestore('australia').catch(() => false),
  ]);
  if (expressRes.isExpressAvailable && !expressRes.ok && !fsDeleted) {
    throw new Error('Failed to delete all posts');
  }
  if (!expressRes.ok && !fsDeleted) {
    throw new Error(
      'ডিলিট করা যায়নি। অ্যাডমিন প্যানেলের উপরের Verify Admin বাটন থেকে একবার যাচাই করে পুনরায় চেষ্টা করুন।'
    );
  }
  if (Array.isArray(expressRes.payload?.deletedIds)) {
    expressRes.payload.deletedIds.forEach((did: string) => {
      if (did) knownDeletedPostIds.add(did);
    });
  }
  persistKnownDeletedPostIds();
  updateMemoryPostsCache([]);
};

export const deleteAllStoredAdminPosts = (): void => {
  deleteAllStoredAdminPostsAsync().catch((err) => {
    console.warn('Delete all posts error:', err);
  });
};

export const findAdminPostByQuery = (
  rawQuery: string,
  postsPool?: AdminPost[]
): AdminPost | null => {
  if (!rawQuery || !rawQuery.trim()) return null;
  const allPosts = (postsPool || postsMemoryCache).filter(
    (p) => p && p.status !== 'Archived' && p.status !== 'Draft'
  );
  const queryTrimmed = rawQuery.trim().toLowerCase();
  const cleanQuery = queryTrimmed.replace(/[-\s_./#:]/g, '');
  if (!cleanQuery) return null;

  const exactRefMatch = allPosts.find((p) => {
    const keys = [
      p.uniqueNumber,
      p.refNumber,
      p.tinOrRef,
      p.idNumber,
      p.verificationIdNo,
      p.transitionIdNo,
      p.id,
    ];
    return keys.some((k) => (k || '').toLowerCase().replace(/[-\s_./#:]/g, '') === cleanQuery);
  });
  if (exactRefMatch) return exactRefMatch;

  return (
    allPosts.find((p) => {
      const candidate = (p.candidateName || '').toLowerCase();
      const title = (p.title || '').toLowerCase();
      return (
        candidate.includes(queryTrimmed) ||
        title.includes(queryTrimmed) ||
        [
          p.uniqueNumber,
          p.refNumber,
          p.tinOrRef,
          p.idNumber,
          p.verificationIdNo,
          p.transitionIdNo,
        ].some((k) =>
          (k || '').toLowerCase().replace(/[-\s_./#:]/g, '').includes(cleanQuery)
        )
      );
    }) || null
  );
};

export const addStoredAdminPost = (post: AdminPost): void => {
  upsertStoredAdminPostAsync(post).catch(console.error);
};

export const updateStoredAdminPost = (id: string, updates: Partial<AdminPost>): boolean => {
  const existing = postsMemoryCache.find((p) => p.id === id);
  if (!existing) return false;
  upsertStoredAdminPostAsync({ ...existing, ...updates }).catch(console.error);
  return true;
};

export const deleteStoredAdminPost = (id: string): boolean => {
  const exists = postsMemoryCache.some((p) => p.id === id);
  deleteStoredAdminPostAsync(id).catch(console.error);
  return exists;
};
