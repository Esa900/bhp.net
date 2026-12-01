import { DocumentMenuItem, DOCUMENT_MENU_ITEMS } from '../data/menuNavigationItems';
import { isFirebaseAdminReady } from './firebaseClient';
import { fetchMenuConfigFromFirestore, saveMenuConfigToFirestore } from './firebaseCloud';

const STORAGE_KEY = 'bhp_custom_menu_items_v3';
export const MENU_ITEMS_UPDATED_EVENT = 'bhp_menu_items_updated';

/**
 * Get all 3-line menu items from localStorage, or return default items
 */
export function getStoredMenuItems(): DocumentMenuItem[] {
  try {
    let raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      // Check previous storage key if present
      const oldRaw = localStorage.getItem('bhp_custom_menu_items_v2');
      if (oldRaw) {
        raw = oldRaw;
      } else {
        // First time initialization: store defaults
        localStorage.setItem(STORAGE_KEY, JSON.stringify(DOCUMENT_MENU_ITEMS));
        return DOCUMENT_MENU_ITEMS;
      }
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      // Normalize any subMenu ending in " C" to " See"
      let hasChanges = false;
      const normalized = parsed.map((item: DocumentMenuItem) => {
        if (item.subMenu && (item.subMenu.endsWith(' C') || item.subMenu.endsWith(' c'))) {
          hasChanges = true;
          return {
            ...item,
            subMenu: item.subMenu.slice(0, -2) + ' See',
          };
        }
        return item;
      });

      if (hasChanges || !localStorage.getItem(STORAGE_KEY)) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
      }
      return normalized;
    }
  } catch (err) {
    console.warn('Failed to parse stored menu items from localStorage:', err);
  }
  return DOCUMENT_MENU_ITEMS;
}

let menuMutationEpoch = 0;

/**
 * Fetch latest menu items from Express server for multi-device sync
 */
export async function syncMenuItemsFromServer(): Promise<DocumentMenuItem[]> {
  if (typeof window === 'undefined') return getStoredMenuItems();

  const startEpoch = menuMutationEpoch;

  try {
    const res = await fetch('/api/menu-items', { cache: 'no-store' });
    if (menuMutationEpoch !== startEpoch) {
      return getStoredMenuItems();
    }
    if (res.ok) {
      const data = await res.json();
      if (data && Array.isArray(data.items) && data.items.length > 0) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data.items));
        window.dispatchEvent(new CustomEvent(MENU_ITEMS_UPDATED_EVENT, { detail: data.items }));
        return data.items;
      }
    }
  } catch (err) {
    console.warn('Network sync for menu items skipped:', err);
  }

  // Only read Firestore fallback if localStorage was never initialized and Express is unreachable
  if (!localStorage.getItem(STORAGE_KEY)) {
    try {
      const cloudItems = await fetchMenuConfigFromFirestore<DocumentMenuItem>('australia_menu');
      if (menuMutationEpoch === startEpoch && cloudItems && cloudItems.length > 0) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cloudItems));
        window.dispatchEvent(new CustomEvent(MENU_ITEMS_UPDATED_EVENT, { detail: cloudItems }));
        return cloudItems;
      }
    } catch (_) {}
  }

  return getStoredMenuItems();
}

/**
 * Save menu items list to localStorage and push to server immediately
 */
export function saveStoredMenuItems(items: DocumentMenuItem[]): void {
  menuMutationEpoch += 1;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(MENU_ITEMS_UPDATED_EVENT, { detail: items }));
      if (isFirebaseAdminReady()) {
        saveMenuConfigToFirestore('australia_menu', items).catch((err) =>
          console.warn('Firestore menu save note:', err)
        );
      }
      fetch('/api/menu-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(items),
      })
        .then(() => {
          menuMutationEpoch += 1;
        })
        .catch(() => {});
    }
  } catch (err) {
    console.error('Failed to save menu items to localStorage:', err);
  }
}

/**
 * Add a new 3-line menu item
 */
export function addStoredMenuItem(newItem: Omit<DocumentMenuItem, 'id'> & { id?: string }): DocumentMenuItem {
  const current = getStoredMenuItems();
  const id = newItem.id?.trim() || `menu-doc-${Date.now()}`;

  const item: DocumentMenuItem = {
    ...newItem,
    id,
  };

  const updated = [item, ...current];
  saveStoredMenuItems(updated);
  return item;
}

/**
 * Update an existing 3-line menu item
 */
export function updateStoredMenuItem(id: string, updates: Partial<DocumentMenuItem>): boolean {
  const current = getStoredMenuItems();
  const idx = current.findIndex((item) => item.id === id);
  if (idx === -1) return false;

  const updated = current.map((item, i) => (i === idx ? { ...item, ...updates } : item));

  saveStoredMenuItems(updated);
  return true;
}

/**
 * Delete a 3-line menu item by ID
 */
export function deleteStoredMenuItem(id: string): boolean {
  const current = getStoredMenuItems();
  const filtered = current.filter((item) => item.id !== id);
  if (filtered.length === current.length) return false;

  saveStoredMenuItems(filtered);
  return true;
}

/**
 * Reorder 3-line menu item (Move up or down)
 */
export function moveStoredMenuItem(id: string, direction: 'up' | 'down'): boolean {
  const current = [...getStoredMenuItems()];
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

/**
 * Reset all 3-line menu items back to default
 */
export function resetStoredMenuItems(): DocumentMenuItem[] {
  saveStoredMenuItems(DOCUMENT_MENU_ITEMS);
  return DOCUMENT_MENU_ITEMS;
}
