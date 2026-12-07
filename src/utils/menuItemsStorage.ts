import { DocumentMenuItem, DOCUMENT_MENU_ITEMS } from '../data/menuNavigationItems';

const STORAGE_KEY = 'bhp_custom_menu_items_v3';
const AU_JOB_ACCEPTANCE_MERGED_KEY = 'bhp_au_menu_job_acceptance_v1_merged';
export const MENU_ITEMS_UPDATED_EVENT = 'bhp_menu_items_updated';

function mergeJobAcceptanceMenuOnce(items: DocumentMenuItem[]): {
  merged: DocumentMenuItem[];
  didMerge: boolean;
} {
  if (typeof localStorage === 'undefined') {
    return { merged: items, didMerge: false };
  }
  if (localStorage.getItem(AU_JOB_ACCEPTANCE_MERGED_KEY) === '1') {
    return { merged: items, didMerge: false };
  }
  const alreadyHas = items.some((i) => i.id === 'job-acceptance-pending');
  localStorage.setItem(AU_JOB_ACCEPTANCE_MERGED_KEY, '1');
  if (alreadyHas) {
    return { merged: items, didMerge: false };
  }
  const jobAccItem = DOCUMENT_MENU_ITEMS.find((i) => i.id === 'job-acceptance-pending');
  if (!jobAccItem) {
    return { merged: items, didMerge: false };
  }
  const next = [...items];
  const firstIdx = next.findIndex((i) => i.id === 'australia-work-permit');
  const insertAt = firstIdx !== -1 ? firstIdx + 1 : Math.min(1, next.length);
  next.splice(insertAt, 0, jobAccItem);
  return { merged: next, didMerge: true };
}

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
      const { merged, didMerge } = mergeJobAcceptanceMenuOnce(normalized);
      if (didMerge) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      }
      return merged;
    }
  } catch (err) {
    console.warn('Failed to parse stored menu items from localStorage:', err);
  }
  return DOCUMENT_MENU_ITEMS;
}

let menuMutationEpoch = 0;
const MENU_DIRTY_KEY = 'bhp_custom_menu_items_dirty_v1';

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
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('application/json')) {
        const data = await res.json();
        if (data && Array.isArray(data.items) && data.items.length > 0) {
          const { merged } = mergeJobAcceptanceMenuOnce(data.items);
          localStorage.removeItem(MENU_DIRTY_KEY);
          const nextJson = JSON.stringify(merged);
          if (localStorage.getItem(STORAGE_KEY) !== nextJson) {
            localStorage.setItem(STORAGE_KEY, nextJson);
            window.dispatchEvent(new CustomEvent(MENU_ITEMS_UPDATED_EVENT, { detail: merged }));
          }
          return merged;
        }
      }
    }
  } catch (err) {
    console.warn('Network sync for menu items skipped:', err);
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
    localStorage.setItem(MENU_DIRTY_KEY, '1');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(MENU_ITEMS_UPDATED_EVENT, { detail: items }));
      fetch('/api/menu-items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(items),
      })
        .then((res) => {
          menuMutationEpoch += 1;
          if (res.ok) {
            localStorage.removeItem(MENU_DIRTY_KEY);
          }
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
