import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  OperationType,
  handleFirestoreError,
  signInAdminWithGoogle,
  ensureAdminLockClaimed,
} from '../firebase';
import { DocumentMenuItem, DOCUMENT_MENU_ITEMS } from '../data/menuNavigationItems';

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
    const snap = await getDoc(doc(db, 'menu_configs', AUSTRALIA_MENU_DOC_ID));
    if (snap.exists()) {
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
    console.warn('Australia menu items Firestore sync notice:', err);
  }
  return menuItemsMemoryCache;
}

async function persistMenuItemsToFirestore(items: DocumentMenuItem[]): Promise<void> {
  const user = auth.currentUser || (await signInAdminWithGoogle());
  await ensureAdminLockClaimed(user);

  const docRef = doc(db, 'menu_configs', AUSTRALIA_MENU_DOC_ID);
  try {
    const snap = await getDoc(docRef);
    const existingData = snap.exists() ? snap.data() : null;
    await setDoc(docRef, {
      configId: AUSTRALIA_MENU_DOC_ID,
      items: items.slice(0, 50),
      isPublicMenu: true,
      authorUid: existingData?.authorUid || user.uid,
      createdAt: existingData?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `menu_configs/${AUSTRALIA_MENU_DOC_ID}`);
  }
}

export function saveStoredMenuItems(items: DocumentMenuItem[]): void {
  menuItemsMemoryCache = items;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(MENU_ITEMS_UPDATED_EVENT, { detail: items }));
  }
  persistMenuItemsToFirestore(items).catch(console.error);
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
