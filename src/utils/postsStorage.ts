import { AdminPost, AttachedDoc, PostCategory } from '../types';
import { uploadDataUrlDocument } from './fileUpload';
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
    description: 'Commonwealth visa sponsorship approvals, grant circulars, and immi verification.',
  },
  {
    id: 'cat-5',
    name: 'Corporate Circulars & Notices',
    slug: 'corporate-circulars',
    description: 'Official executive releases, shareholder circulars, and verified audit filings.',
  },
];

let postsMemoryCache: AdminPost[] = [];
let postsMutationEpoch = 0;

export const bumpPostsMutationEpoch = (): number => {
  postsMutationEpoch += 1;
  return postsMutationEpoch;
};

function updateMemoryPostsCache(posts: AdminPost[]) {
  postsMemoryCache = Array.isArray(posts) ? posts : [];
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

export const syncAdminPostsFromServer = async (): Promise<AdminPost[]> => {
  const startEpoch = postsMutationEpoch;
  try {
    const [serverRes, firestoreRaw] = await Promise.all([
      fetch('/api/posts', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetchDocumentsByCountryFromFirestore('australia').catch(() => []),
    ]);

    if (postsMutationEpoch !== startEpoch) {
      return postsMemoryCache;
    }

    const serverPosts: AdminPost[] = Array.isArray(serverRes?.posts) ? serverRes.posts : [];
    const deletedSet = new Set<string>(
      Array.isArray(serverRes?.deletedIds) ? serverRes.deletedIds : []
    );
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
      'candidate_photo.png',
      cleanPost.candidatePhotoUrl,
      'image',
      refKey
    );
  }

  if (cleanPost.imageUrl && cleanPost.imageUrl.startsWith('data:')) {
    cleanPost.imageUrl = await uploadDataUrlDocument(
      'post_cover.png',
      cleanPost.imageUrl,
      'image',
      refKey
    );
  }

  if (Array.isArray(cleanPost.galleryImages) && cleanPost.galleryImages.length > 0) {
    cleanPost.galleryImages = await Promise.all(
      cleanPost.galleryImages.map(async (img, idx) => {
        if (img && img.startsWith('data:')) {
          return await uploadDataUrlDocument(`gallery_${idx + 1}.png`, img, 'image', refKey);
        }
        return img;
      })
    );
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
    cleanPost.attachedDocuments = cleanAttached;
  }

  return cleanPost;
}

export const upsertStoredAdminPostAsync = async (post: AdminPost): Promise<AdminPost[]> => {
  postsMutationEpoch += 1;
  const sanitized: AdminPost = {
    ...(await sanitizeAndUploadPostFiles(post)),
    updatedAt: Date.now(),
  };

  const response = await fetch('/api/posts/upsert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ post: sanitized }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || `Failed to save post (${response.status})`);
  }

  // Best-effort Firestore mirror if Cloud Admin is signed in
  saveDocumentRecordToFirestore((uid) => adminPostToFirestoreDoc(sanitized, uid)).catch(() => null);

  let nextList: AdminPost[];
  if (Array.isArray(payload?.posts)) {
    nextList = payload.posts;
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

  const response = await fetch('/api/posts/add-attached-doc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      postId,
      refNumber: refKey,
      candidateName,
      passportNumber,
      fullPost: cleanFullPost,
      attachedDoc: sanitizedNewDoc,
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || `Failed to attach document (${response.status})`);
  }

  if (Array.isArray(payload?.posts)) {
    updateMemoryPostsCache(payload.posts);
    const updatedTarget = payload.posts.find((p: AdminPost) => p.id === postId);
    if (updatedTarget) {
      saveDocumentRecordToFirestore((uid) => adminPostToFirestoreDoc(updatedTarget, uid)).catch(() => null);
    }
    return payload.posts;
  }

  return postsMemoryCache;
};

export const saveStoredAdminPostsAsync = async (posts: AdminPost[]): Promise<boolean> => {
  postsMutationEpoch += 1;
  const res = await fetch('/api/posts?replace=true', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ posts }),
  });
  if (!res.ok) {
    throw new Error(`Failed to save posts (${res.status})`);
  }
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
  const response = await fetch(`/api/posts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || `Failed to delete post (${response.status})`);
  }

  deleteDocumentFromFirestore(id).catch(() => {});

  const nextList = Array.isArray(payload?.posts)
    ? payload.posts
    : postsMemoryCache.filter((p) => p.id !== id);
  updateMemoryPostsCache(nextList);
  return nextList;
};

export const deleteAllStoredAdminPostsAsync = async (): Promise<void> => {
  postsMutationEpoch += 1;
  const response = await fetch('/api/posts/delete-all', { method: 'POST' });
  if (!response.ok) {
    throw new Error(`Failed to delete all posts (${response.status})`);
  }
  deleteAllCountryDocumentsFromFirestore('australia').catch(() => {});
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
  const allPosts = postsPool || postsMemoryCache;
  const queryTrimmed = rawQuery.trim().toLowerCase();
  const cleanQuery = queryTrimmed.replace(/[-\s_./#:]/g, '');
  if (!cleanQuery) return null;

  const exactRefMatch = allPosts.find((p) => {
    const keys = [p.refNumber, p.id, p.verificationIdNo, p.passportNumber];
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
        [p.refNumber, p.verificationIdNo, p.passportNumber].some((k) =>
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
