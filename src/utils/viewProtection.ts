const SHIELD_CLASS = 'app-capture-shield';

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable="true"]';
const SELECTABLE_SELECTOR = `${EDITABLE_SELECTOR}, .select-text`;
const PROTECTED_MEDIA_TAGS = new Set(['IMG', 'CANVAS', 'VIDEO', 'SVG']);

function getTargetElement(target: EventTarget | null): Element | null {
  if (!target) return null;
  if (target instanceof Element) return target;
  if (target instanceof Node) return target.parentElement;
  return null;
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = getTargetElement(target);
  return Boolean(el?.closest(EDITABLE_SELECTOR));
}

function isSelectableTarget(target: EventTarget | null): boolean {
  const el = getTargetElement(target);
  return Boolean(el?.closest(SELECTABLE_SELECTOR));
}

function isPrintScreenEvent(event: KeyboardEvent): boolean {
  return event.key === 'PrintScreen' || event.code === 'PrintScreen';
}

/**
 * Installs silent client-side view deterrents against casual saving, printing,
 * right-click copying, and screen-capture shortcuts without popups or clipboard wiping.
 */
export function setupViewProtection(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let shieldTimer: ReturnType<typeof setTimeout> | null = null;

  const clearShieldTimer = () => {
    if (shieldTimer !== null) {
      clearTimeout(shieldTimer);
      shieldTimer = null;
    }
  };

  const applyShield = () => {
    document.body.classList.add(SHIELD_CLASS);
  };

  const removeShield = () => {
    document.body.classList.remove(SHIELD_CLASS);
  };

  const triggerTemporaryShield = (durationMs = 1500) => {
    applyShield();
    clearShieldTimer();
    shieldTimer = setTimeout(() => {
      shieldTimer = null;
      if (!document.hidden) {
        removeShield();
      }
    }, durationMs);
  };

  const handleContextMenu = (event: MouseEvent) => {
    if (isEditableTarget(event.target)) return;
    event.preventDefault();
  };

  const handleDragStart = (event: DragEvent) => {
    const el = getTargetElement(event.target);
    const tag = el?.tagName?.toUpperCase() ?? '';
    if (PROTECTED_MEDIA_TAGS.has(tag) || !isEditableTarget(event.target)) {
      event.preventDefault();
    }
  };

  const handleCopyOrCut = (event: ClipboardEvent) => {
    if (isSelectableTarget(event.target)) return;
    event.preventDefault();
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();

    if (isPrintScreenEvent(event)) {
      event.preventDefault();
      triggerTemporaryShield(1500);
      return;
    }

    if ((event.ctrlKey || event.metaKey) && (key === 'p' || key === 's' || key === 'u')) {
      event.preventDefault();
      if (key === 'p' || key === 's') {
        triggerTemporaryShield(800);
      }
      return;
    }

    if (event.ctrlKey && event.shiftKey && key === 's') {
      event.preventDefault();
      triggerTemporaryShield(1500);
      return;
    }

    if (event.metaKey && event.shiftKey && (key === '3' || key === '4' || key === '5' || key === 's')) {
      event.preventDefault();
      triggerTemporaryShield(1500);
    }
  };

  const handleKeyUp = (event: KeyboardEvent) => {
    if (isPrintScreenEvent(event)) {
      triggerTemporaryShield(1500);
    }
  };

  const handleVisibilityChange = () => {
    if (document.hidden) {
      clearShieldTimer();
      applyShield();
    } else if (shieldTimer === null) {
      removeShield();
    }
  };

  const handleBeforePrint = () => {
    clearShieldTimer();
    applyShield();
  };

  const handleAfterPrint = () => {
    if (!document.hidden) {
      removeShield();
    }
  };

  if (document.hidden) {
    applyShield();
  }

  document.addEventListener('contextmenu', handleContextMenu, true);
  document.addEventListener('dragstart', handleDragStart, true);
  document.addEventListener('copy', handleCopyOrCut, true);
  document.addEventListener('cut', handleCopyOrCut, true);
  window.addEventListener('keydown', handleKeyDown, true);
  window.addEventListener('keyup', handleKeyUp, true);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('beforeprint', handleBeforePrint);
  window.addEventListener('afterprint', handleAfterPrint);

  return () => {
    clearShieldTimer();
    removeShield();
    document.removeEventListener('contextmenu', handleContextMenu, true);
    document.removeEventListener('dragstart', handleDragStart, true);
    document.removeEventListener('copy', handleCopyOrCut, true);
    document.removeEventListener('cut', handleCopyOrCut, true);
    window.removeEventListener('keydown', handleKeyDown, true);
    window.removeEventListener('keyup', handleKeyUp, true);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('beforeprint', handleBeforePrint);
    window.removeEventListener('afterprint', handleAfterPrint);
  };
}
