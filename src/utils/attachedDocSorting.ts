import { AttachedDoc } from '../types';

export const MAX_PDF_SLOTS = 10;
export const PDF_SLOT_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export function normalizeSlotNumber(val: unknown): number | undefined {
  if (typeof val !== 'number' && typeof val !== 'string') return undefined;
  const parsed = Number(val);
  if (!Number.isFinite(parsed)) return undefined;
  const rounded = Math.round(parsed);
  if (rounded >= 1 && rounded <= MAX_PDF_SLOTS) {
    return rounded;
  }
  return undefined;
}

export function isSectionMatch(tagOrName?: string, targetSection?: string): boolean {
  if (!tagOrName || !targetSection) return false;
  const tagLower = tagOrName.toLowerCase();
  const targetLower = targetSection.toLowerCase();

  const cleanTag = tagLower.replace(/[-\s_./#:]/g, '');
  const cleanTarget = targetLower.replace(/[-\s_./#:]/g, '');
  if (cleanTag && cleanTarget && (cleanTag.includes(cleanTarget) || cleanTarget.includes(cleanTag))) {
    return true;
  }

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
      keywords: ['acceptance', 'job acceptance', 'accept', 'অ্যাকসেপ্টেন্স'],
      synonyms: ['acceptance', 'job acceptance', 'job-acceptance', 'accept', 'অ্যাকসেপ্টেন্স'],
    },
    {
      keywords: ['confirmation', 'job confirmation', 'sponsorship'],
      synonyms: ['confirmation', 'job-confirmation', 'sponsor', 'conformation', 'কনফার্মেশন'],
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

export function isSameAttachmentSection(secA?: string, secB?: string): boolean {
  const a = (secA || '').trim().toLowerCase();
  const b = (secB || '').trim().toLowerCase();
  if (!a || !b) return false;
  return a === b || isSectionMatch(a, b);
}

/**
 * Sorts attached documents strictly in slot serial order (Slot 1 -> Slot 10).
 * Documents without an explicit slotNumber retain their relative order after slotted documents.
 */
export function sortAttachedDocsBySlot(docs: AttachedDoc[] = []): AttachedDoc[] {
  if (!Array.isArray(docs)) return [];
  return docs
    .map((doc, idx) => ({ doc, idx, slot: normalizeSlotNumber(doc?.slotNumber) }))
    .sort((a, b) => {
      const slotA = a.slot ?? 1000 + a.idx;
      const slotB = b.slot ?? 1000 + b.idx;
      if (slotA !== slotB) return slotA - slotB;
      return a.idx - b.idx;
    })
    .map((entry) =>
      entry.slot !== undefined && entry.doc.slotNumber !== entry.slot
        ? { ...entry.doc, slotNumber: entry.slot }
        : entry.doc
    );
}

/**
 * Inserts or replaces an attached document in a post/record while preserving slot numbers 1..10
 * and keeping `isPrimary` scoped per sectionTag.
 */
export function upsertAttachedDocInSlot(
  existing: AttachedDoc[] = [],
  incoming: AttachedDoc
): AttachedDoc[] {
  const targetSlot = normalizeSlotNumber(incoming.slotNumber);
  const incomingWithSlot: AttachedDoc = targetSlot
    ? { ...incoming, slotNumber: targetSlot }
    : { ...incoming };

  let next = (Array.isArray(existing) ? existing : []).filter((item) => {
    if (!item) return false;
    if (incomingWithSlot.id && item.id === incomingWithSlot.id) return false;
    if (targetSlot !== undefined && normalizeSlotNumber(item.slotNumber) === targetSlot) {
      return false;
    }
    return true;
  });

  if (incomingWithSlot.isPrimary) {
    next = next.map((item) => {
      if (
        !incomingWithSlot.sectionTag ||
        !item.sectionTag ||
        isSameAttachmentSection(item.sectionTag, incomingWithSlot.sectionTag)
      ) {
        return { ...item, isPrimary: false };
      }
      return item;
    });
  }

  next.push(incomingWithSlot);
  return sortAttachedDocsBySlot(next);
}

/**
 * Finds the next free slot number (1..10) given existing attachments.
 */
export function getNextAvailablePdfSlot(existing: AttachedDoc[] = []): number {
  const used = new Set<number>();
  (existing || []).forEach((doc, idx) => {
    const slot = normalizeSlotNumber(doc?.slotNumber) ?? (idx < MAX_PDF_SLOTS ? idx + 1 : undefined);
    if (slot) used.add(slot);
  });
  for (const n of PDF_SLOT_NUMBERS) {
    if (!used.has(n)) return n;
  }
  return MAX_PDF_SLOTS;
}

/**
 * Sorts attached documents for customer viewing below BHP's Official Document:
 * - Global search (no targetSectionTag): strictly Slot 1 -> Slot 10 serial order.
 * - Section search (targetSectionTag provided): matching section's Primary PDF first (right below BHP Official),
 *   then other PDFs in that section (by slot serial), then remaining PDFs in strict slot serial order.
 */
export function sortAttachedDocsForClientViewer(
  docs: AttachedDoc[] = [],
  targetSectionTag?: string
): AttachedDoc[] {
  const slotSorted = sortAttachedDocsBySlot(docs);
  if (!targetSectionTag || !targetSectionTag.trim()) {
    return slotSorted;
  }

  const primaryInSection: AttachedDoc[] = [];
  const otherInSection: AttachedDoc[] = [];
  const remainingDocs: AttachedDoc[] = [];

  for (const doc of slotSorted) {
    const matchesSection =
      isSectionMatch(doc.sectionTag, targetSectionTag) ||
      isSectionMatch(doc.name, targetSectionTag);
    if (matchesSection && doc.isPrimary) {
      primaryInSection.push(doc);
    } else if (matchesSection) {
      otherInSection.push(doc);
    } else {
      remainingDocs.push(doc);
    }
  }

  return [...primaryInSection, ...otherInSection, ...remainingDocs];
}
