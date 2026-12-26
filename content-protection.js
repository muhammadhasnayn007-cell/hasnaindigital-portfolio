/* ==========================================================================
   HXSN DIGITAL TECHNOLOGIES — CONTENT PROTECTION (BEST-EFFORT, NON-VISUAL)
   Deters casual copying, saving, printing, image downloading, and source
   viewing. Never blocks form fields, links, buttons, or the chat assistant.
   No overlays, popups, watermarks, or layout changes are introduced.
   ========================================================================== */
(() => {
  'use strict';
  if (window.__hxsnContentProtection) return;
  window.__hxsnContentProtection = true;

  const root = document.documentElement;
  root.classList.add('hxsn-protected');

  // Frame-busting fallback (server headers already enforce frame-ancestors 'self')
  try {
    if (window.top !== window.self) {
      let sameOrigin = false;
      try { sameOrigin = window.top.location.origin === window.location.origin; } catch { sameOrigin = false; }
      if (!sameOrigin) window.top.location.replace(window.location.href);
    }
  } catch { /* ignore cross-origin access errors */ }

  // Elements where normal text interaction must keep working
  const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
  const isEditable = (target) => Boolean(target && target.closest && target.closest(EDITABLE));

  // 1. Right-click / long-press context menu
  document.addEventListener('contextmenu', (e) => {
    if (!isEditable(e.target)) e.preventDefault();
  }, { capture: true });

  // 2. Text selection outside form fields
  document.addEventListener('selectstart', (e) => {
    if (!isEditable(e.target)) e.preventDefault();
  }, { capture: true });

  // 3. Copy / cut / paste outside form fields
  const blockClipboard = (e) => {
    if (isEditable(e.target)) return;
    e.preventDefault();
    if (e.clipboardData) {
      try { e.clipboardData.setData('text/plain', ''); } catch { /* ignore */ }
    }
  };
  document.addEventListener('copy', blockClipboard, { capture: true });
  document.addEventListener('cut', blockClipboard, { capture: true });
  document.addEventListener('paste', blockClipboard, { capture: true });

  // 4. Image and link dragging (prevents drag-to-desktop downloads)
  document.addEventListener('dragstart', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'IMG' || t.tagName === 'A' || t.tagName === 'SVG' || (t.closest && t.closest('img, a, picture, svg, video')))) {
      e.preventDefault();
    }
  }, { capture: true });

  // Mark existing and future images as non-draggable (no visual impact)
  const lockImages = (scope) => {
    (scope.querySelectorAll ? scope.querySelectorAll('img') : []).forEach((img) => {
      img.setAttribute('draggable', 'false');
    });
  };
  const onReady = () => {
    lockImages(document);
    if ('MutationObserver' in window) {
      new MutationObserver((mutations) => {
        for (const m of mutations) {
          m.addedNodes.forEach((node) => {
            if (node.nodeType !== 1) return;
            if (node.tagName === 'IMG') node.setAttribute('draggable', 'false');
            else lockImages(node);
          });
        }
      }).observe(document.body, { childList: true, subtree: true });
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', onReady, { once: true });
  else onReady();

  // 5. Save, print, view-source, and developer tool shortcuts
  const blockedCombo = (e) => {
    const key = (e.key || '').toLowerCase();
    const mod = e.ctrlKey || e.metaKey;

    if (key === 'f12') return true;                                    // DevTools
    if (mod && e.shiftKey && ['i', 'j', 'c', 'k'].includes(key)) return true; // DevTools panels
    if (e.metaKey && e.altKey && ['i', 'j', 'c', 'u'].includes(key)) return true; // macOS DevTools / source
    if (mod && ['s', 'p', 'u'].includes(key)) return true;            // Save, Print, View source
    if (!isEditable(e.target) && mod && ['a', 'c', 'x'].includes(key)) return true; // Select-all / copy outside fields
    return false;
  };
  document.addEventListener('keydown', (e) => {
    if (blockedCombo(e)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, { capture: true });

  // 6. Print: clear any print attempt that bypasses the keyboard shortcut
  window.addEventListener('beforeprint', () => {
    const sel = window.getSelection && window.getSelection();
    if (sel && sel.removeAllRanges) sel.removeAllRanges();
  });

  // 7. Best-effort screenshot mitigation: wipe clipboard after PrintScreen
  document.addEventListener('keyup', (e) => {
    if ((e.key || '') !== 'PrintScreen') return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText('').catch(() => {});
      }
    } catch { /* ignore */ }
  });
})();
