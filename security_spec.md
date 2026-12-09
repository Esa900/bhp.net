# Security Specification & Threat Model — BHP Document Verification System

## 1. Core Data Invariants
1. **Admin Authority Isolation**: Only verified Firebase Auth admins listed in `/admins/{uid}` (or owning `/system_locks/primary_admin`) may create, edit, or delete records in `/documents`, `/posts`, `/canada_documents`, `/verification_index`, `/menu_configs`, `/app_config`, and `/users`.
2. **Client Verification Search Without Login (Published Only)**: Unauthenticated visitors may query or read `/documents/{docId}` and `/verification_index/{lookupKey}` **only** when `resource.data.is_published == true` (`isPublished == true` for `verification_index`). Draft or unpublished records are invisible to non-admins.
3. **Strict Shape & Size Bounds**: Every document write must satisfy its entity validation helper (`hasAll`, `hasOnly`, `isValidId()`, type checks, string `.size()` limits, bounded arrays).
4. **Immutable Ownership & Server Timestamps**: `author_uid` / `authorUid` must match `request.auth.uid` on creation and remain immutable on update; `created_at` / `createdAt` must equal `request.time` on creation and remain immutable; `updated_at` / `updatedAt` must equal `request.time` on both creation and update.
5. **PII Isolation**: `/users` and `/job_applications` cannot be publicly listed or read; `/app_config` separates public configuration (`isPublicConfig == true`) from admin-only records (`isPublicConfig == false`).

## 2. Dirty Dozen Attack Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Document Create**: Anonymous visitor tries `setDoc(doc(db, 'documents', 'doc-1'), { reference_no: 'REF-1', ... })`.
2. **Non-Admin Signed-In User Document Delete**: Signed-in non-admin user tries `deleteDoc(doc(db, 'documents', 'doc-1'))`.
3. **Oversized Document ID Poisoning**: Attacker targets `/documents/${'a'.repeat(200)}` with a valid admin token.
4. **Shadow Field Injection**: Admin or attacker includes undeclared key `isSuperAdmin: true` on `/documents/doc-1`.
5. **Draft / Unpublished Leak via List**: Unauthenticated visitor queries `collection(db, 'documents')` without `where('is_published', '==', true)`.
6. **Admin Privilege Escalation**: Signed-in non-admin attempts to write `/admins/{uid}` when `/system_locks/primary_admin` already exists for another owner.
7. **Forged `author_uid` Impersonation**: Admin writes `/documents/doc-2` with `author_uid: 'other_uid'`.
8. **Backdated `created_at` Timestamp**: Admin submits `created_at: new Date('2020-01-01')` instead of `serverTimestamp()`.
9. **Immutable `created_at` Tampering on Update**: Admin modifies `created_at` or `id` during `updateDoc`.
10. **PII Public Listing on `/users`**: Anonymous or non-admin signed-in user executes `getDocs(collection(db, 'users'))`.
11. **PII Private Config Read**: Anonymous user executes `getDoc(doc(db, 'app_config', 'inquiries'))` where `isPublicConfig == false`.
12. **Unbounded Array / Payload DoS**: Admin or attacker submits `attached_documents` with 60 entries (> 50 max) or `notes` with > 20,000 chars.
