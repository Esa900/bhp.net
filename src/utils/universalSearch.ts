import {
  UnifiedDocumentData,
  postToUnifiedDoc,
  canadaRecordToUnifiedDoc,
  profileToUnifiedDoc,
} from '../components/FullPdfDocumentViewer';
import {
  firestoreDocToAdminPost,
  firestoreDocToCanadaRecord,
  queryDocumentsByReferenceAsync,
} from './documentsFirestore';
import { getStoredAdminPosts } from './postsStorage';
import { getStoredCanadaDocuments } from './canadaStorage';
import { AttachedDoc } from '../types';

export interface UniversalSearchResult {
  document: UnifiedDocumentData;
  source: 'australia' | 'canada' | 'portal';
  rawRecord: any;
}

/**
 * Synchronous in-memory search over already-synced records in memory (zero localStorage).
 */
export function searchUniversalDocument(rawQuery: string): UniversalSearchResult | null {
  if (!rawQuery || !rawQuery.trim()) return null;

  const queryTrimmed = rawQuery.trim().toLowerCase();
  const cleanQuery = queryTrimmed.replace(/[-\s_./#:]/g, '');
  if (!cleanQuery) return null;

  const matchesVal = (val?: string) => {
    if (!val) return false;
    const clean = val.toLowerCase().replace(/[-\s_./#:]/g, '');
    return clean === cleanQuery || (cleanQuery.length >= 4 && clean.includes(cleanQuery));
  };

  const adminPosts = getStoredAdminPosts();
  const canadaDocs = getStoredCanadaDocuments();

  const matchedPosts = adminPosts.filter(
    (p) =>
      matchesVal(p.refNumber) ||
      matchesVal(p.verificationIdNo) ||
      matchesVal(p.passportNumber) ||
      matchesVal(p.id) ||
      (p.candidateName || '').toLowerCase().includes(queryTrimmed)
  );

  const matchedCanada = canadaDocs.filter(
    (c) =>
      matchesVal(c.tinOrRef) ||
      matchesVal(c.idNumber) ||
      matchesVal(c.verificationIdNo) ||
      matchesVal(c.transitionIdNo) ||
      matchesVal(c.referenceNo) ||
      matchesVal(c.officialDocNumber) ||
      matchesVal(c.lmiaNumber) ||
      matchesVal(c.passportNumber) ||
      matchesVal(c.id) ||
      (c.candidateName || '').toLowerCase().includes(queryTrimmed)
  );

  if (matchedCanada.length === 0 && matchedPosts.length === 0) {
    return null;
  }

  return mergeMatchedRecordsToResult(matchedPosts, matchedCanada);
}

function mergeUniqueAttachedDocs(primary: AttachedDoc[] = [], extra: AttachedDoc[] = []): AttachedDoc[] {
  const result: AttachedDoc[] = [];
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();

  const pushDoc = (att: AttachedDoc) => {
    if (!att || !att.dataUrl || att.dataUrl === '#') return;
    const key = `${att.name || ''}_${att.dataUrl || ''}`.toLowerCase();
    if (att.id && seenIds.has(att.id)) return;
    if (seenKeys.has(key)) return;
    if (att.id) seenIds.add(att.id);
    seenKeys.add(key);
    result.push(att);
  };

  primary.forEach(pushDoc);
  extra.forEach(pushDoc);

  return result;
}

function mergeMatchedRecordsToResult(
  matchedPosts: ReturnType<typeof getStoredAdminPosts>,
  matchedCanada: ReturnType<typeof getStoredCanadaDocuments>,
  preferredSource?: 'australia' | 'canada'
): UniversalSearchResult {
  const preferCanada =
    preferredSource === 'canada'
      ? matchedCanada.length > 0
      : preferredSource === 'australia'
      ? matchedPosts.length === 0 && matchedCanada.length > 0
      : matchedCanada.length > 0;

  const baseUnified = preferCanada
    ? canadaRecordToUnifiedDoc(matchedCanada[0])
    : postToUnifiedDoc(matchedPosts[0], 'australia');

  const combinedAttached: AttachedDoc[] = [];
  matchedCanada.forEach((c) => {
    const u = canadaRecordToUnifiedDoc(c);
    (u.attachedDocuments || []).forEach((att) => combinedAttached.push(att));
  });
  matchedPosts.forEach((p) => {
    const u = postToUnifiedDoc(p, 'australia');
    (u.attachedDocuments || []).forEach((att) => combinedAttached.push(att));
  });

  const deduped = mergeUniqueAttachedDocs(combinedAttached, []);
  const primaryIdx = deduped.findIndex((d) => d.isPrimary === true);
  if (primaryIdx > 0) {
    const [primaryDoc] = deduped.splice(primaryIdx, 1);
    deduped.unshift(primaryDoc);
  }

  baseUnified.attachedDocuments =
    deduped.length > 0 ? deduped : baseUnified.attachedDocuments;

  return {
    document: baseUnified,
    source: preferCanada ? 'canada' : 'australia',
    rawRecord: preferCanada ? matchedCanada[0] : matchedPosts[0],
  };
}

/**
 * Unified Cross-Device Search (queries Express /api/search AND Firestore `documents` in parallel).
 * Works from any phone, laptop, or browser without requiring client login.
 */
export async function searchUniversalDocumentAsync(
  rawQuery: string,
  targetSection?: string,
  preferredSource?: 'australia' | 'canada'
): Promise<UniversalSearchResult | null> {
  const trimmed = (rawQuery || '').trim();
  if (!trimmed) return null;

  const params = new URLSearchParams({ q: trimmed });
  if (targetSection) params.set('section', targetSection);
  if (preferredSource) params.set('source', preferredSource);

  const [serverRes, firestoreDocs] = await Promise.all([
    fetch(`/api/search?${params.toString()}`, { cache: 'no-store' })
      .then(async (res) => {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        return res.ok && ct.includes('application/json') ? await res.json() : null;
      })
      .catch(() => null),
    queryDocumentsByReferenceAsync(trimmed).catch(() => []),
  ]);

  let firestoreResult: UniversalSearchResult | null = null;
  if (Array.isArray(firestoreDocs) && firestoreDocs.length > 0) {
    const canadaRecords = firestoreDocs
      .filter((d) => d.country === 'canada')
      .map(firestoreDocToCanadaRecord);
    const australiaPosts = firestoreDocs
      .filter((d) => d.country !== 'canada')
      .map(firestoreDocToAdminPost);

    if (canadaRecords.length > 0 || australiaPosts.length > 0) {
      firestoreResult = mergeMatchedRecordsToResult(australiaPosts, canadaRecords, preferredSource);
    }
  }

  if (serverRes?.found && serverRes.record) {
    const srvSource: 'australia' | 'canada' | 'portal' =
      serverRes.source === 'canada'
        ? 'canada'
        : serverRes.source === 'portal'
        ? 'portal'
        : 'australia';

    const unified =
      srvSource === 'canada'
        ? canadaRecordToUnifiedDoc(serverRes.record)
        : srvSource === 'portal'
        ? profileToUnifiedDoc(serverRes.record)
        : postToUnifiedDoc(serverRes.record, 'australia');

    if (firestoreResult && srvSource !== 'portal') {
      unified.attachedDocuments = mergeUniqueAttachedDocs(
        unified.attachedDocuments || [],
        firestoreResult.document.attachedDocuments || []
      );
    }

    return {
      document: unified,
      source: srvSource,
      rawRecord: serverRes.record,
    };
  }

  if (firestoreResult) {
    return firestoreResult;
  }

  return searchUniversalDocument(trimmed);
}
