import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  ensureAdminLockClaimed,
} from '../firebase';
import { DocumentMenuItem, DOCUMENT_MENU_ITEMS } from '../data/menuNavigationItems';
import { getAdminHeaders } from './authStorage';

export const MENU_ITEMS_UPDATED_EVENT = 'bhp_menu_items_updated';
const AUSTRALIA_MENU_DOC_ID = 'australia_menu';

let menuItemsMemoryCache: DocumentMenuItem[] = [...DOCUMENT_MENU_ITEMS];

function ensureJobAcceptancePresent(items: DocumentMenuItem[]): DocumentMenuItem[] {
  const hasJobAcc = items.some((i) => i.id === 'job-acceptance-pending');
  if (hasJobAcc) return items;
  const jobAccItem = DOCUMENT_MENU_ITEMS.find((i) => i.id === 'job-acceptance-pending');
  if (!jobAccItem) return items;
  const next = [...items];
  const firstIdx = next.findIndex((i) => i.id === 'australia-work-permit');
  const insertAt = firstIdx !== -1 ? firstIdx + 1 : Math.min(1, next.length);
  next.splice(insertAt, 0, jobAccItem);
  return next;
}

export function getStoredMenuItems(): DocumentMenuItem[] {
  return menuItemsMemoryCache;
}

export async function syncMenuItemsFromServer(): Promise<DocumentMenuItem[]> {
  try {
    const res = await fetch('/api/menu-items', { cache: 'no-store' }).catch(() => null);
    const ct = res ? (res.headers.get('content-type') || '').toLowerCase() : '';
    if (res && res.ok && ct.includes('application/json')) {
      const payload = await res.json().catch(() => null);
      if (Array.isArray(payload?.items) && payload.items.length > 0) {
        menuItemsMemoryCache = ensureJobAcceptancePresent(payload.items);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(MENU_ITEMS_UPDATED_EVENT, { detail: menuItemsMemoryCache })
          );
        }
        return menuItemsMemoryCache;
      }
    }

    const snap = await getDoc(doc(db, 'menu_configs', AUSTRALIA_MENU_DOC_ID)).catch(() => null);
    if (snap && snap.exists()) {
      const data = snap.data();
      if (Array.isArray(data.items) && data.items.length > 0) {
        menuItemsMemoryCache = ensureJobAcceptancePresent(data.items);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent(MENU_ITEMS_UPDATED_EVENT, { detail: menuItemsMemoryCache })
          );
        }
        return menuItemsMemoryCache;
      }
    }
  } catch (err) {
    console.warn('Australia menu items sync notice:', err);
  }
  return menuItemsMemoryCache;
}

async function persistMenuItems(items: DocumentMenuItem[]): Promise<void> {
  await fetch('/api/menu-items', {
    method: 'POST',
    credentials: 'include',
    headers: getAdminHeaders(),
    body: JSON.stringify({ items: items.slice(0, 50) }),
  }).catch(() => {});

  if (auth.currentUser?.emailVerified) {
    await ensureAdminLockClaimed(auth.currentUser).catch(() => false);
    const docRef = doc(db, 'menu_configs', AUSTRALIA_MENU_DOC_ID);
    const snap = await getDoc(docRef).catch(() => null);
    const existingData = snap && snap.exists() ? snap.data() : null;
    await setDoc(docRef, {
      configId: AUSTRALIA_MENU_DOC_ID,
      items: items.slice(0, 50),
      isPublicMenu: true,
      authorUid: existingData?.authorUid || auth.currentUser.uid,
      createdAt: existingData?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }
}

export function saveStoredMenuItems(items: DocumentMenuItem[]): void {
  menuItemsMemoryCache = items;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MENU_ITEMS_UPDATED_EVENT, { detail: items }));
  }
  persistMenuItems(items).catch(console.error);
}

export function addStoredMenuItem(
  newItem: Omit<DocumentMenuItem, 'id'> & { id?: string }
): DocumentMenuItem {
  const id = newItem.id?.trim() || `menu-doc-${Date.now()}`;
  const item: DocumentMenuItem = {
    ...newItem,
    id,
  };
  saveStoredMenuItems([item, ...menuItemsMemoryCache]);
  return item;
}

export function updateStoredMenuItem(id: string, updates: Partial<DocumentMenuItem>): boolean {
  const idx = menuItemsMemoryCache.findIndex((item) => item.id === id);
  if (idx === -1) return false;
  const updated = menuItemsMemoryCache.map((item, i) => (i === idx ? { ...item, ...updates } : item));
  saveStoredMenuItems(updated);
  return true;
}

export function deleteStoredMenuItem(id: string): boolean {
  const filtered = menuItemsMemoryCache.filter((item) => item.id !== id);
  if (filtered.length === menuItemsMemoryCache.length) return false;
  saveStoredMenuItems(filtered);
  return true;
}

export function moveStoredMenuItem(id: string, direction: 'up' | 'down'): boolean {
  const current = [...menuItemsMemoryCache];
  const index = current.findIndex((item) => item.id === id);
  if (index === -1) return false;

  const targetIndex = direction === 'up' ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= current.length) return false;

  const temp = current[index];
  current[index] = current[targetIndex];
  current[targetIndex] = temp;

  saveStoredMenuItems(current);
  return true;
}

export function resetStoredMenuItems(): DocumentMenuItem[] {
  saveStoredMenuItems(DOCUMENT_MENU_ITEMS);
  return DOCUMENT_MENU_ITEMS;
}
