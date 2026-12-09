/**
 * Firestore Security Rules Verification Spec (Dirty Dozen TDD Suite)
 * Validates that every unauthorized / malformed payload is rejected with PERMISSION_DENIED.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: 'unauthenticated' | 'nonAdmin' | 'admin';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Document Create',
    collection: 'documents/doc-1',
    operation: 'create',
    auth: 'unauthenticated',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'doc-1', reference_no: 'REF-1', is_published: true },
  },
  {
    id: 2,
    name: 'Non-Admin Signed-In Delete',
    collection: 'documents/doc-1',
    operation: 'delete',
    auth: 'nonAdmin',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Oversized Document ID Poisoning',
    collection: `documents/${'x'.repeat(200)}`,
    operation: 'create',
    auth: 'admin',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Field Injection',
    collection: 'documents/doc-1',
    operation: 'create',
    auth: 'admin',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'doc-1', shadowBypass: true },
  },
  {
    id: 5,
    name: 'Unfiltered Public List Leak (Drafts)',
    collection: 'documents',
    operation: 'list',
    auth: 'unauthenticated',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Admin Privilege Escalation Over Existing Lock',
    collection: 'admins/attackerUid',
    operation: 'create',
    auth: 'nonAdmin',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Forged Author UID on Create',
    collection: 'documents/doc-2',
    operation: 'create',
    auth: 'admin',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'doc-2', author_uid: 'someone-else' },
  },
  {
    id: 8,
    name: 'Client-Backdated Created Timestamp',
    collection: 'documents/doc-3',
    operation: 'create',
    auth: 'admin',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'doc-3', created_at: '2020-01-01T00:00:00Z' },
  },
  {
    id: 9,
    name: 'Immutable Field Tampering on Update',
    collection: 'documents/doc-1',
    operation: 'update',
    auth: 'admin',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'doc-tampered' },
  },
  {
    id: 10,
    name: 'Public PII Listing on Users Collection',
    collection: 'users',
    operation: 'list',
    auth: 'nonAdmin',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Private App Config Read by Visitor',
    collection: 'app_config/inquiries',
    operation: 'get',
    auth: 'unauthenticated',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Unbounded Array Size Exhaustion',
    collection: 'documents/doc-4',
    operation: 'create',
    auth: 'admin',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'doc-4', attached_documents: new Array(60).fill({ name: 'a.pdf', dataUrl: 'https://x' }) },
  },
];
