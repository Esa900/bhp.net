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
    const rawDocs = await fetchDocumentsByCountryFromFirestore('australia');
    if (postsMutationEpoch !== startEpoch) {
      return postsMemoryCache;
    }
    const mapped = rawDocs.map(firestoreDocToAdminPost);
    updateMemoryPostsCache(mapped);
    return mapped;
  } catch (err) {
    console.warn('Firestore Australia posts sync notice:', err);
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

  await saveDocumentRecordToFirestore((uid) => adminPostToFirestoreDoc(sanitized, uid));

  const idx = postsMemoryCache.findIndex((p) => p.id === sanitized.id);
  const nextList =
    idx !== -1
      ? postsMemoryCache.map((p, i) => (i === idx ? { ...p, ...sanitized } : p))
      : [sanitized, ...postsMemoryCache];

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
  const { postId, refNumber, fullPost, doc: rawNewDoc } = params;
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
  const basePost =
    postsMemoryCache.find((p) => p.id === postId) ||
    cleanFullPost;

  if (!basePost) {
    throw new Error('Target Australia record was not found.');
  }

  const existingAttached = Array.isArray(basePost.attachedDocuments) ? [...basePost.attachedDocuments] : [];
  if (sanitizedNewDoc.isPrimary) {
    existingAttached.forEach((d) => {
      d.isPrimary = false;
    });
  }
  const filtered = existingAttached.filter((d) => d.id !== sanitizedNewDoc.id);
  const orderedAttached = sanitizedNewDoc.isPrimary
    ? [sanitizedNewDoc, ...filtered]
    : [...filtered, sanitizedNewDoc];

  const updatedPost: AdminPost = {
    ...basePost,
    attachedDocuments: orderedAttached,
    updatedAt: Date.now(),
  };

  return await upsertStoredAdminPostAsync(updatedPost);
};

export const saveStoredAdminPostsAsync = async (posts: AdminPost[]): Promise<boolean> => {
  postsMutationEpoch += 1;
  await Promise.all(posts.map((p) => upsertStoredAdminPostAsync(p)));
  return true;
};

export const saveStoredAdminPosts = (posts: AdminPost[]): void => {
  saveStoredAdminPostsAsync(posts).catch((err) => {
    console.warn('Firestore save admin posts error:', err);
  });
};

export const deleteStoredAdminPostAsync = async (id: string): Promise<AdminPost[]> => {
  postsMutationEpoch += 1;
  await deleteDocumentFromFirestore(id);
  const filtered = postsMemoryCache.filter((p) => p.id !== id);
  updateMemoryPostsCache(filtered);
  return filtered;
};

export const deleteAllStoredAdminPostsAsync = async (): Promise<void> => {
  postsMutationEpoch += 1;
  await deleteAllCountryDocumentsFromFirestore('australia');
  updateMemoryPostsCache([]);
};

export const deleteAllStoredAdminPosts = (): void => {
  deleteAllStoredAdminPostsAsync().catch((err) => {
    console.warn('Firestore delete all posts error:', err);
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
