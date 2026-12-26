/* ==========================================================================
   HXSN DIGITAL TECHNOLOGIES — OPTICAL LIQUID GLASS CONTACT CONTROLLER
   - Generates a procedural Fresnel convex-bevel displacement map on canvas
     for real perimeter SVG refraction + subtle RGB chromatic dispersion on
     capable Chromium desktop browsers (graceful CSS fallback elsewhere).
   - Tracks pointer reflections only while #contact is inside the viewport.
   - Powers the gliding liquid selection lens in the enhanced dropdown.
   - Smoothly morphs form panel height between Profile / Brief / Review.
   - Adds liquid ripple waves on royal-blue CTA button clicks.
   ========================================================================== */
(() => {
  const contact = document.getElementById('contact');
  if (!contact) return;

  const form = contact.querySelector('.contact-form');
  if (!form) return;

  const finePointer = matchMedia('(pointer:fine)').matches;
  const reducedMotion = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const isWideDesktop = () => innerWidth > 820;

  // 1. Mount dedicated optical backing layer inside .contact-form (behind content)
  let glassLayer = form.querySelector('.opt-glass-layer');
  if (!glassLayer) {
    glassLayer = document.createElement('div');
    glassLayer.className = 'opt-glass-layer';
    glassLayer.setAttribute('aria-hidden', 'true');
    const refract = document.createElement('div');
    refract.className = 'opt-glass-refract';
    glassLayer.appendChild(refract);
    form.prepend(glassLayer);
  }

  // 2. Procedural Fresnel convex-bevel SVG displacement filter (Chromium desktop)
  let opticsInitialized = false;
  const initOpticalSvgFilter = () => {
    if (opticsInitialized || reducedMotion || !finePointer || !isWideDesktop()) return;
    if (!CSS.supports?.('backdrop-filter', 'blur(1px)')) return;
    // Detect Chromium-family SVG filter-in-backdrop-filter support safely
    const isChromium = Boolean(window.chrome) && !/Firefox|Edg\b/i.test(navigator.userAgent) || /Edg\//i.test(navigator.userAgent);
    if (!isChromium) return;
    opticsInitialized = true;

    try {
      const size = 160;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const img = ctx.createImageData(size, size);
      const data = img.data;
      const edgeBand = 0.24; // concentrate refraction along outer glass bevel

      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const nx = (x / (size - 1)) * 2 - 1;
          const ny = (y / (size - 1)) * 2 - 1;
          const edgeDist = Math.max(Math.abs(nx), Math.abs(ny));
          // Smoothstep concentrated near the glass perimeter so center stays crisp
          const t = Math.max(0, Math.min(1, (edgeDist - (1 - edgeBand)) / edgeBand));
          const bevel = t * t * (3 - 2 * t);
          const mag = Math.hypot(nx, ny) || 1;
          const dx = (nx / mag) * bevel;
          const dy = (ny / mag) * bevel;

          const i = (y * size + x) * 4;
          data[i] = Math.round(128 + dx * 110);     // R = X displacement
          data[i + 1] = Math.round(128 + dy * 110); // G = Y displacement
          data[i + 2] = 128;                        // B = neutral
          data[i + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      const mapUrl = canvas.toDataURL('image/png');

      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.style.cssText = 'position:fixed;width:0;height:0;pointer-events:none;overflow:hidden;';

      svg.innerHTML = `
        <defs>
          <filter id="hxsn-optical-lens" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
            <feImage href="${mapUrl}" x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="dispMap"/>
            <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="16" xChannelSelector="R" yChannelSelector="G" result="dispR"/>
            <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="13" xChannelSelector="R" yChannelSelector="G" result="dispG"/>
            <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="10" xChannelSelector="R" yChannelSelector="G" result="dispB"/>
            <feColorMatrix in="dispR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r"/>
            <feColorMatrix in="dispG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g"/>
            <feColorMatrix in="dispB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b"/>
            <feBlend in="r" in2="g" mode="screen" result="rg"/>
            <feBlend in="rg" in2="b" mode="screen"/>
          </filter>
        </defs>
      `;
      document.body.appendChild(svg);
      document.documentElement.classList.add('has-svg-optics');
    } catch {
      // Gracefully keep pure CSS optical fallback
    }
  };

  // 3. Viewport-gated pointer reflection tracking (single shared listener, rAF)
  let inViewport = false;
  let pointerRaf = 0;
  let lastEvent = null;

  const applyPointerOptics = () => {
    pointerRaf = 0;
    if (!lastEvent || !inViewport || !isWideDesktop()) return;
    const e = lastEvent;

    const fr = form.getBoundingClientRect();
    if (fr.width > 0 && fr.height > 0) {
      const fx = Math.max(0, Math.min(100, ((e.clientX - fr.left) / fr.width) * 100));
      const fy = Math.max(0, Math.min(100, ((e.clientY - fr.top) / fr.height) * 100));
      const angle = (Math.atan2(fy - 50, fx - 50) * 180) / Math.PI + 90;
      form.style.setProperty('--opt-mx', `${fx.toFixed(1)}%`);
      form.style.setProperty('--opt-my', `${fy.toFixed(1)}%`);
      form.style.setProperty('--opt-angle', `${angle.toFixed(1)}deg`);
    }

    const card = e.target?.closest?.('.glass-contact');
    if (card) {
      const cr = card.getBoundingClientRect();
      const cx = Math.max(0, Math.min(100, ((e.clientX - cr.left) / cr.width) * 100));
      const cy = Math.max(0, Math.min(100, ((e.clientY - cr.top) / cr.height) * 100));
      card.style.setProperty('--opt-mx', `${cx.toFixed(1)}%`);
      card.style.setProperty('--opt-my', `${cy.toFixed(1)}%`);
    }

    const btn = e.target?.closest?.('.btn.primary, .submit-btn');
    if (btn) {
      const br = btn.getBoundingClientRect();
      const bx = Math.max(0, Math.min(100, ((e.clientX - br.left) / br.width) * 100));
      btn.style.setProperty('--opt-bx', `${bx.toFixed(1)}%`);
    }
  };

  if (finePointer && !reducedMotion) {
    contact.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || !inViewport || !isWideDesktop()) return;
      lastEvent = e;
      if (!pointerRaf) pointerRaf = requestAnimationFrame(applyPointerOptics);
    }, { passive: true });
  }

  // Only initialize SVG optics and track pointer while #contact is in/near view
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        inViewport = entry.isIntersecting;
        if (inViewport) initOpticalSvgFilter();
      });
    }, { rootMargin: '160px 0px' });
    io.observe(contact);
  } else {
    inViewport = true;
    initOpticalSvgFilter();
  }

  // 4. Liquid selection lens inside enhanced dropdown menus
  const wireDropdownLens = (menu) => {
    if (!menu || menu.dataset.lgLensWired === 'true') return;
    menu.dataset.lgLensWired = 'true';

    const lens = document.createElement('div');
    lens.className = 'lg-select-lens';
    lens.setAttribute('aria-hidden', 'true');
    menu.prepend(lens);

    const moveLensTo = (opt) => {
      if (!opt) {
        lens.classList.remove('is-active');
        return;
      }
      lens.style.transform = `translate3d(0, ${opt.offsetTop}px, 0)`;
      lens.style.height = `${opt.offsetHeight}px`;
      lens.classList.add('is-active');
    };

    menu.addEventListener('pointerover', (e) => {
      const opt = e.target?.closest?.('.custom-select-option');
      if (opt) moveLensTo(opt);
    }, { passive: true });
    menu.addEventListener('focusin', (e) => {
      const opt = e.target?.closest?.('.custom-select-option');
      if (opt) moveLensTo(opt);
    });
    menu.addEventListener('pointerleave', () => {
      const selected = menu.querySelector('.custom-select-option[aria-selected="true"]');
      moveLensTo(selected);
    }, { passive: true });
    menu.addEventListener('click', (e) => {
      const opt = e.target?.closest?.('.custom-select-option');
      if (!opt) return;
      const trigger = menu.closest('.select-wrap')?.querySelector('.custom-select-trigger');
      if (trigger && !reducedMotion) {
        trigger.classList.remove('is-liquid-selecting');
        void trigger.offsetWidth;
        trigger.classList.add('is-liquid-selecting');
        setTimeout(() => trigger.classList.remove('is-liquid-selecting'), 260);
      }
    }, { passive: true });
  };

  // Wire existing and late-enhanced dropdown menus safely
  form.querySelectorAll('.custom-select-menu').forEach(wireDropdownLens);
  const mo = new MutationObserver(() => {
    form.querySelectorAll('.custom-select-menu').forEach(wireDropdownLens);
  });
  mo.observe(form, { childList: true, subtree: true });

  // 5. Fluid liquid ripple on royal-blue CTA buttons inside #contact
  if (!reducedMotion) {
    form.addEventListener('pointerdown', (e) => {
      const btn = e.target?.closest?.('.btn.primary, .submit-btn');
      if (!btn || btn.disabled) return;
      const r = btn.getBoundingClientRect();
      const rip = document.createElement('span');
      rip.className = 'opt-btn-ripple';
      rip.setAttribute('aria-hidden', 'true');
      rip.style.left = `${e.clientX - r.left}px`;
      rip.style.top = `${e.clientY - r.top}px`;
      btn.appendChild(rip);
      const cleanup = () => rip.remove();
      rip.addEventListener('animationend', cleanup, { once: true });
      setTimeout(cleanup, 650);
    }, { passive: true });
  }

  // 6. Natural height morphing when switching Profile / Brief / Review steps
  if (!reducedMotion) {
    let morphTimer = 0;
    const morphHeight = (prevH) => {
      form.style.height = `${prevH}px`;
      void form.offsetHeight;
      form.style.height = 'auto';
      const nextH = form.getBoundingClientRect().height;
      if (Math.abs(nextH - prevH) < 4) {
        form.style.height = '';
        return;
      }
      form.style.height = `${prevH}px`;
      requestAnimationFrame(() => {
        form.style.height = `${nextH}px`;
        clearTimeout(morphTimer);
        morphTimer = setTimeout(() => {
          form.style.height = '';
        }, 460);
      });
    };

    form.addEventListener('click', (e) => {
      if (!e.target?.closest?.('.inquiry-next, .inquiry-back')) return;
      const prevH = form.getBoundingClientRect().height;
      requestAnimationFrame(() => morphHeight(prevH));
    });
  }
})();
