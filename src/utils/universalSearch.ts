import {
  UnifiedDocumentData,
  postToUnifiedDoc,
  canadaRecordToUnifiedDoc,
} from '../components/FullPdfDocumentViewer';
import {
  firestoreDocToAdminPost,
  firestoreDocToCanadaRecord,
  queryDocumentsByReferenceAsync,
} from './documentsFirestore';
import { getStoredAdminPosts } from './postsStorage';
import { getStoredCanadaDocuments } from './canadaStorage';

export interface UniversalSearchResult {
  document: UnifiedDocumentData;
  source: 'australia' | 'canada' | 'portal';
  rawRecord: any;
}

/**
 * Synchronous in-memory search (over already-synced Firestore records in memory only; zero localStorage).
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

  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const combinedAttached: any[] = [];

  const pushDoc = (att: any) => {
    if (!att || !att.dataUrl || att.dataUrl === '#') return;
    const key = `${att.name || ''}_${att.dataUrl || ''}`.toLowerCase();
    if (att.id && seenIds.has(att.id)) return;
    if (seenUrls.has(key)) return;
    if (att.id) seenIds.add(att.id);
    seenUrls.add(key);
    combinedAttached.push(att);
  };

  matchedCanada.forEach((c) => {
    const u = canadaRecordToUnifiedDoc(c);
    (u.attachedDocuments || []).forEach(pushDoc);
  });
  matchedPosts.forEach((p) => {
    const u = postToUnifiedDoc(p, 'australia');
    (u.attachedDocuments || []).forEach(pushDoc);
  });

  const sortedCombined = [
    ...combinedAttached.filter((d) => d.isPrimary),
    ...combinedAttached.filter((d) => !d.isPrimary),
  ];

  baseUnified.attachedDocuments =
    sortedCombined.length > 0 ? sortedCombined : baseUnified.attachedDocuments;

  return {
    document: baseUnified,
    source: preferCanada ? 'canada' : 'australia',
    rawRecord: preferCanada ? matchedCanada[0] : matchedPosts[0],
  };
}

/**
 * Asynchronous Cloud Firestore Search (works from any device/browser without client login).
 * Queries Firestore `documents` collection using where("reference_no", "==", searchInput.trim()).
 */
export async function searchUniversalDocumentAsync(
  rawQuery: string,
  _targetSection?: string,
  preferredSource?: 'australia' | 'canada'
): Promise<UniversalSearchResult | null> {
  const trimmed = (rawQuery || '').trim();
  if (!trimmed) return null;

  try {
    const rawDocs = await queryDocumentsByReferenceAsync(trimmed);
    if (rawDocs.length > 0) {
      const canadaRecords = rawDocs
        .filter((d) => d.country === 'canada')
        .map(firestoreDocToCanadaRecord);
      const australiaPosts = rawDocs
        .filter((d) => d.country !== 'canada')
        .map(firestoreDocToAdminPost);

      if (canadaRecords.length > 0 || australiaPosts.length > 0) {
        return mergeMatchedRecordsToResult(australiaPosts, canadaRecords, preferredSource);
      }
    }
  } catch (err) {
    console.warn('Firestore client search notice:', err);
    throw err;
  }

  return searchUniversalDocument(trimmed);
}
