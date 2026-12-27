document.addEventListener('DOMContentLoaded',()=>{
  const loader=document.getElementById('pageLoader');
  const controller=window.__hxsnLoaderController;
  const finishLoader=(failed=false)=>{if(controller){controller.settle(failed);return;}if(!loader)return;loader.classList.toggle('is-error',failed);loader.classList.add('is-ready');loader.setAttribute('aria-hidden','true');document.documentElement.classList.remove('is-loading');};
  if (!controller) {
    const loaderTimeout=setTimeout(()=>finishLoader(true),2500);
    if (document.readyState === 'complete') finishLoader(false);
    else addEventListener('load',()=>{clearTimeout(loaderTimeout);finishLoader(false)},{once:true});
  }
  const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
  const loadFirebaseApp = async () => {
    if (window.FirebaseApp) return window.FirebaseApp;
    try {
      await import('/firebase-client.mjs?v=portfolio-performance-2026-11-13');
      return window.FirebaseApp || null;
    } catch {
      return null;
    }
  };
  const yearEl=$('#year');
  if(yearEl) yearEl.textContent=new Date().getFullYear();
  const backToTop=$('#backToTopBtn');
  if(backToTop){
    backToTop.addEventListener('click',e=>{
      e.preventDefault();
      window.scrollTo({top:0,behavior:'smooth'});
    });
  }

  // Animated mobile navigation
  const toggle=$('.nav-toggle'), nav=$('.main-nav');
  if(toggle&&nav){
    const close=()=>{nav.classList.remove('open');toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label','Open navigation');};
    toggle.addEventListener('click',e=>{e.stopPropagation();const open=nav.classList.toggle('open');toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'Close navigation':'Open navigation');});
    $$('.nav-link',nav).forEach((a,i)=>a.addEventListener('click',()=>setTimeout(close,220)));
    document.addEventListener('click',e=>{if(nav.classList.contains('open')&&!nav.contains(e.target)&&!toggle.contains(e.target))close();});
    document.addEventListener('keydown',e=>{if(e.key==='Escape')close();});
  }

  // Scroll reveal with stagger. Elements remain observed so they can replay in both directions.
  const reveals=$$('.reveal,.reveal-left,.reveal-right,.reveal-scale,.reveal-up');
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let previousScrollY=window.scrollY;
  const updateScrollDirection=()=>{
    const currentScrollY=window.scrollY;
    if(Math.abs(currentScrollY-previousScrollY)>1){
      document.documentElement.dataset.scrollDirection=currentScrollY>previousScrollY?'down':'up';
      previousScrollY=currentScrollY;
    }
  };
  addEventListener('scroll',updateScrollDirection,{passive:true});
  const revealImmediately = () => reveals.forEach(el => {
    el.style.transitionDelay = '0ms';
    el.classList.add('show');
  });
  if ('IntersectionObserver' in window && !reducedMotion.matches) {
    const ro=new IntersectionObserver(entries=>entries.forEach(entry=>{
      const element=entry.target;
      if(entry.isIntersecting){
        const d=Math.min(Number(element.dataset.delay||0),180);
        element.style.transitionDelay=`${d}ms`;
        element.classList.add('show');
        ro.unobserve(element);
      }
    }),{threshold:.05,rootMargin:'0px 0px 40px 0px'});
    reveals.forEach(el=>ro.observe(el));
  } else revealImmediately();

  // Timeline trigger
  const timelines=$$('.timeline');
  const to=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('active');to.unobserve(e.target);}}),{threshold:.25});
  timelines.forEach(el=>to.observe(el));

  // Counter animation
  const counters=$$('[data-count]');
  const co=new IntersectionObserver(entries=>entries.forEach(e=>{
    if(!e.isIntersecting)return;
    const el=e.target,target=Number(el.dataset.count),dur=1300,t0=performance.now();
    const suffix=target===100?'%':target===24?'/7':'+';
    const tick=t=>{const p=Math.min(1,(t-t0)/dur),ease=1-Math.pow(1-p,3);el.textContent=Math.round(target*ease)+suffix;if(p<1)requestAnimationFrame(tick)};
    requestAnimationFrame(tick);co.unobserve(el);
  }),{threshold:.6});
  counters.forEach(el=>co.observe(el));

  // Active nav by section
  const links=$$('.nav-link');
  const sections=links.map(a=>{
    const href=a.getAttribute('href')||'';
    return /^#[a-zA-Z0-9_-]+$/.test(href) ? $(href) : null;
  }).filter(Boolean);
  const so=new IntersectionObserver(entries=>entries.forEach(entry=>{
    if(!entry.isIntersecting)return;
    links.forEach(a=>{
      const active = a.hash === `#${entry.target.id}`;
      a.classList.toggle('active', active);
      if(active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }),{rootMargin:'-35% 0px -50% 0px'});
  sections.forEach(s=>so.observe(s));

  // Smooth anchor with sticky header compensation
  $$('a[href^="#"]:not(#backToTopBtn)').forEach(a=>a.addEventListener('click',e=>{const id=a.getAttribute('href');if(!id||id==='#')return;const target=$(id);if(!target)return;e.preventDefault();if(id==='#contact') window.dispatchEvent(new CustomEvent('portfolio:cta-clicked',{detail:{type:'contact'}}));window.scrollTo({top:target.getBoundingClientRect().top+window.scrollY-78,behavior:'smooth'});}));
  $$('.whatsapp, .glass-contact').forEach(a=>a.addEventListener('click',()=>window.dispatchEvent(new CustomEvent('portfolio:cta-clicked',{detail:{type:'whatsapp'}}))));

  // Large HASNAIN watermark is animated right-to-left by CSS.
  // Keep it deterministic on scroll rather than overriding the CSS animation.

  // Scroll progress bar
  const scrollBar=document.createElement('div');
  scrollBar.className='hxsn-scroll-progress';
  scrollBar.setAttribute('aria-hidden','true');
  document.body.appendChild(scrollBar);
  const updateScrollProgress=()=>{
    const maxScroll=Math.max(1,document.documentElement.scrollHeight-window.innerHeight);
    scrollBar.style.transform=`scaleX(${Math.min(1,Math.max(0,window.scrollY/maxScroll))})`;
  };
  addEventListener('scroll',updateScrollProgress,{passive:true});
  addEventListener('resize',updateScrollProgress,{passive:true});
  updateScrollProgress();

  // Advanced Liquid Glass Navigation & Navy-to-Black Footer controller
  (() => {
    const topbar = $('.topbar');
    const nav = $('.main-nav');
    const footer = $('#siteFooter') || $('.footer');
    const fine = matchMedia('(pointer:fine)').matches;
    const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;

    if (topbar) {
      const syncScrolled = () => topbar.classList.toggle('is-scrolled', window.scrollY > 24);
      addEventListener('scroll', syncScrolled, { passive: true });
      syncScrolled();

      if (fine && !reduced) {
        let navRaf = 0, navX = 50;
        topbar.addEventListener('pointermove', (e) => {
          if (e.pointerType === 'touch') return;
          const r = topbar.getBoundingClientRect();
          navX = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
          if (!navRaf) navRaf = requestAnimationFrame(() => {
            navRaf = 0;
            topbar.style.setProperty('--nav-mx', `${navX.toFixed(1)}%`);
          });
        }, { passive: true });
      }
    }

    // Gliding Liquid Glass pill across desktop nav links
    if (nav && fine && !reduced) {
      const links = [...nav.querySelectorAll('a')];
      if (links.length && !nav.querySelector('.lg-nav-pill')) {
        const pill = document.createElement('span');
        pill.className = 'lg-nav-pill';
        pill.setAttribute('aria-hidden', 'true');
        nav.prepend(pill);

        const movePill = (link) => {
          if (!link || innerWidth <= 960) {
            pill.classList.remove('is-visible');
            return;
          }
          pill.style.width = `${link.offsetWidth}px`;
          pill.style.transform = `translate3d(${link.offsetLeft}px,0,0)`;
          pill.classList.add('is-visible');
        };
        const resetToActive = () => movePill(nav.querySelector('a.active') || null);

        links.forEach((link) => {
          link.addEventListener('pointerenter', () => movePill(link), { passive: true });
          link.addEventListener('focus', () => movePill(link));
        });
        nav.addEventListener('pointerleave', resetToActive, { passive: true });
        nav.addEventListener('focusout', () => setTimeout(() => {
          if (!nav.contains(document.activeElement)) resetToActive();
        }, 0));
        addEventListener('resize', resetToActive, { passive: true });
        requestAnimationFrame(resetToActive);
      }
    }

    // Viewport-gated cursor reflection on the navy-to-black footer
    if (footer && fine && !reduced) {
      let ftVisible = false, ftRaf = 0, ftX = 50, ftY = 20;
      const paintFooter = () => {
        ftRaf = 0;
        footer.style.setProperty('--ft-mx', `${ftX.toFixed(1)}%`);
        footer.style.setProperty('--ft-my', `${ftY.toFixed(1)}%`);
      };
      footer.addEventListener('pointermove', (e) => {
        if (!ftVisible || e.pointerType === 'touch') return;
        const r = footer.getBoundingClientRect();
        ftX = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
        ftY = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100));
        if (!ftRaf) ftRaf = requestAnimationFrame(paintFooter);
      }, { passive: true });

      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((entries) => {
          ftVisible = entries.some((entry) => entry.isIntersecting);
        }, { rootMargin: '120px 0px' });
        io.observe(footer);
      } else {
        ftVisible = true;
      }
    }
  })();

  // Cursor glow + Premium white & blue custom cursor (GPU transform-only, zero layout shifts)
  const glow=$('.cursor-glow');
  const finePointer=matchMedia('(pointer:fine)').matches;
  const prefersReducedMotion=matchMedia('(prefers-reduced-motion:reduce)').matches;
  if(glow&&!finePointer) glow.remove();

  if(finePointer&&!prefersReducedMotion&&!document.querySelector('.hxsn-cursor-ring')){
    const cDot=document.createElement('div');
    const cRing=document.createElement('div');
    cDot.className='hxsn-cursor-dot';
    cRing.className='hxsn-cursor-ring';
    cDot.setAttribute('aria-hidden','true');
    cRing.setAttribute('aria-hidden','true');
    document.body.append(cRing,cDot);
    let tx=-100,ty=-100,rx=-100,ry=-100,vx=0,vy=0,curScale=1,scaleVel=0,rafId=0,hasPos=false,isPressed=false,isNavy=false,isBlue=false,isText=false;
    const activateCursor=()=>{
      document.documentElement.classList.add('has-premium-cursor');
      cDot.classList.add('is-visible');
      cRing.classList.add('is-visible');
    };
    const deactivateCursor=()=>{
      isPressed=false;
      curScale=1;
      scaleVel=0;
      vx=0;
      vy=0;
      document.documentElement.classList.remove('has-premium-cursor');
      cDot.classList.remove('is-visible','is-pressed');
      cRing.classList.remove('is-visible','is-pressed');
    };
    const renderCursor=()=>{
      // Critically-damped spring follow (zero jitter, snappy responsiveness)
      const ax=(tx-rx)*0.34;
      const ay=(ty-ry)*0.34;
      vx=(vx+ax)*0.58;
      vy=(vy+ay)*0.58;
      rx+=vx;
      ry+=vy;
      // Spring scale for liquid compression on press & gentle expansion on release
      const targetScale=isPressed?0.8:1;
      const sa=(targetScale-curScale)*0.38;
      scaleVel=(scaleVel+sa)*0.62;
      curScale+=scaleVel;
      const dist=Math.hypot(tx-rx,ty-ry);
      const scaleDiff=Math.abs(targetScale-curScale)+Math.abs(scaleVel);
      const dotScale=isPressed?0.82:1;
      const speed=Math.hypot(vx,vy);
      const stretch=isPressed?0:Math.min(0.12,speed*0.0085);
      const angle=stretch>0.003?Math.atan2(vy,vx):0;
      const sx=(1+stretch)*curScale;
      const sy=(1-stretch*0.55)*curScale;
      cDot.style.transform=`translate3d(${tx}px,${ty}px,0) scale(${dotScale})`;
      cRing.style.transform=`translate3d(${rx}px,${ry}px,0) rotate(${angle.toFixed(3)}rad) scale(${sx.toFixed(3)},${sy.toFixed(3)})`;
      if(glow) glow.style.transform=`translate3d(${tx}px,${ty}px,0) translate(-50%,-50%)`;
      if(dist>0.15||speed>0.15||stretch>0.003||scaleDiff>0.004){rafId=requestAnimationFrame(renderCursor);}
      else{
        rx=tx;ry=ty;vx=0;vy=0;curScale=targetScale;scaleVel=0;
        cRing.style.transform=`translate3d(${rx}px,${ry}px,0) scale(${curScale.toFixed(3)})`;
        rafId=0;
      }
    };
    const scheduleRender=()=>{if(!rafId)rafId=requestAnimationFrame(renderCursor);};
    const spawnRipple=(x,y)=>{
      // Cap active ripples to prevent stacking during rapid clicks
      const active=document.querySelectorAll('.hxsn-cursor-ripple');
      if(active.length>=2)active[0].remove();
      const ripple=document.createElement('span');
      ripple.className=isNavy?'hxsn-cursor-ripple is-on-navy':isBlue?'hxsn-cursor-ripple is-on-blue':'hxsn-cursor-ripple';
      ripple.setAttribute('aria-hidden','true');
      ripple.style.left=x+'px';
      ripple.style.top=y+'px';
      document.body.appendChild(ripple);
      const cleanup=()=>ripple.remove();
      ripple.addEventListener('animationend',cleanup,{once:true});
      setTimeout(cleanup,520);
    };
    document.documentElement.addEventListener('pointerenter',e=>{
      if(e.pointerType==='touch')return;
      tx=e.clientX;ty=e.clientY;
      if(!hasPos){rx=tx;ry=ty;hasPos=true;}
      activateCursor();
      scheduleRender();
    },{passive:true});
    addEventListener('pointermove',e=>{
      if(e.pointerType==='touch')return;
      tx=e.clientX;ty=e.clientY;
      if(!hasPos){rx=tx;ry=ty;hasPos=true;}
      activateCursor();
      const target=e.target;
      isText=Boolean(target&&target.closest&&target.closest('input,textarea,select,[contenteditable]'));
      const isHover=Boolean(!isText&&target&&target.closest&&target.closest('a,button,.project,.service-card,.tool,.faq,.glass-contact,.chat-launcher,.custom-select-trigger,[role="button"]'));
      isNavy=Boolean(target&&target.closest&&target.closest('.footer,.premium-footer,.chat-header'));
      isBlue=Boolean(!isNavy&&target&&target.closest&&target.closest('.btn.primary,.submit-btn,.chat-launcher,.privacy-consent-btn-allow'));
      cDot.classList.toggle('is-text',isText);cRing.classList.toggle('is-text',isText);
      cDot.classList.toggle('is-hovering',isHover);cRing.classList.toggle('is-hovering',isHover);
      cDot.classList.toggle('is-on-navy',isNavy);cRing.classList.toggle('is-on-navy',isNavy);
      cDot.classList.toggle('is-on-blue',isBlue);cRing.classList.toggle('is-on-blue',isBlue);
      scheduleRender();
    },{passive:true});
    addEventListener('pointerdown',e=>{
      if(e.pointerType==='touch'||e.button!==0)return;
      tx=e.clientX;ty=e.clientY;
      if(!hasPos){rx=tx;ry=ty;hasPos=true;}
      isPressed=true;
      cDot.classList.add('is-pressed');
      cRing.classList.add('is-pressed');
      if(!isText)spawnRipple(e.clientX,e.clientY);
      scheduleRender();
    },{passive:true});
    const releasePress=()=>{
      if(!isPressed)return;
      isPressed=false;
      // Subtle fluid expansion impulse on release
      scaleVel+=0.08;
      cDot.classList.remove('is-pressed');
      cRing.classList.remove('is-pressed');
      scheduleRender();
    };
    addEventListener('pointerup',releasePress,{passive:true});
    addEventListener('pointercancel',releasePress,{passive:true});
    document.documentElement.addEventListener('mouseleave',deactivateCursor);
    addEventListener('blur',deactivateCursor);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)deactivateCursor();});
  } else if(glow&&finePointer){
    let gx=-999,gy=-999,gRaf=0;
    addEventListener('pointermove',e=>{
      gx=e.clientX;gy=e.clientY;
      if(!gRaf){
        gRaf=requestAnimationFrame(()=>{
          gRaf=0;
          glow.style.transform=`translate3d(${gx}px,${gy}px,0) translate(-50%,-50%)`;
        });
      }
    },{passive:true});
  }

  // Pointer light inside cards + subtle 3D tilt
  if(matchMedia('(pointer:fine)').matches){
    $$('[data-tilt]').forEach(card=>{
      const move=e=>{const r=card.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;card.style.setProperty('--mx',(x*100)+'%');card.style.setProperty('--my',(y*100)+'%');card.style.setProperty('--pointer-rx', `${(0.5-y)*3.5}deg`); card.style.setProperty('--pointer-ry', `${(x-0.5)*5}deg`); card.style.setProperty('--pointer-y', '-7px');};
      card.addEventListener('pointermove',move);card.addEventListener('pointerleave',()=>{card.style.removeProperty('--pointer-rx');card.style.removeProperty('--pointer-ry');card.style.removeProperty('--pointer-y');});
    });
    const portrait=$('.tilt-target');
    if(portrait){
      const stage=portrait.closest('.hero-portrait');
      portrait.addEventListener('pointermove',e=>{const r=portrait.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;portrait.style.setProperty('--pointer-rx', `${(0.5-y)*4}deg`); portrait.style.setProperty('--pointer-ry', `${(x-0.5)*6}deg`);portrait.style.setProperty('--pointer-z', '7px');if(stage){stage.style.setProperty('--hero-parallax-x', `${(x-0.5)*8}px`);stage.style.setProperty('--hero-parallax-y', `${(y-0.5)*8}px`);}});
      portrait.addEventListener('pointerleave',()=>{portrait.style.removeProperty('--pointer-rx');portrait.style.removeProperty('--pointer-ry');portrait.style.removeProperty('--pointer-z');if(stage){stage.style.removeProperty('--hero-parallax-x');stage.style.removeProperty('--hero-parallax-y');}});
    }
  }

  // Magnetic hover for CTAs
  if(matchMedia('(pointer:fine)').matches){
    $$('.magnetic').forEach(el=>{el.addEventListener('pointermove',e=>{const r=el.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;el.style.transform=`translate(${x*.12}px,${y*.12}px)`});el.addEventListener('pointerleave',()=>el.style.transform='');});
  }

  // Button ripple
  $$('.ripple').forEach(el=>el.addEventListener('pointerdown',e=>{const r=el.getBoundingClientRect(),s=document.createElement('span');s.className='click-ripple';s.style.left=(e.clientX-r.left)+'px';s.style.top=(e.clientY-r.top)+'px';el.appendChild(s);setTimeout(()=>s.remove(),700);}));

  // Interactive Video Concept Preview Modal (MP4 / embed / concept placeholder)
  (() => {
    const modal = $('#videoPreviewModal');
    const stage = $('#videoModalStage');
    const titleEl = $('#videoModalTitle');
    const descEl = $('#videoModalDesc');
    const ctaEl = $('#videoModalCta');
    const closeBtn = $('#videoModalClose');
    if (!modal || !stage) return;

    const closeModal = () => {
      modal.hidden = true;
      stage.innerHTML = '';
      document.body.style.overflow = '';
    };
    const openModal = (card) => {
      const title = card.dataset.videoTitle || 'Video Concept Preview';
      const desc = card.dataset.videoDesc || '';
      const src = (card.dataset.videoSrc || '').trim();
      const embed = (card.dataset.videoEmbed || '').trim();
      const poster = card.dataset.videoPoster || '/images/project-ui.jpg';
      const cta = card.dataset.videoCta || '/ai-video-animation/';
      if (titleEl) titleEl.textContent = title;
      if (descEl) descEl.textContent = desc;
      if (ctaEl) ctaEl.setAttribute('href', cta);

      stage.innerHTML = '';
      if (src) {
        const video = document.createElement('video');
        video.controls = true;
        video.preload = 'none';
        video.playsInline = true;
        video.poster = poster;
        const source = document.createElement('source');
        source.src = src;
        source.type = 'video/mp4';
        video.appendChild(source);
        stage.appendChild(video);
      } else if (embed) {
        const iframe = document.createElement('iframe');
        iframe.src = embed;
        iframe.title = title;
        iframe.loading = 'lazy';
        iframe.allowFullscreen = true;
        stage.appendChild(iframe);
      } else {
        const img = document.createElement('img');
        img.src = poster;
        img.alt = title;
        img.loading = 'lazy';
        const banner = document.createElement('div');
        banner.className = 'video-placeholder-banner';
        banner.innerHTML = '<strong>CONCEPT REEL SLOT READY</strong><span>MP4 playback and embed player are configured. Demo concept videos will appear here once uploaded.</span>';
        stage.append(img, banner);
      }
      modal.hidden = false;
      document.body.style.overflow = 'hidden';
      closeBtn?.focus();
    };

    $$('[data-video-concept="true"]').forEach((card) => {
      card.setAttribute('tabindex', '0');
      card.setAttribute('role', 'button');
      card.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        e.stopImmediatePropagation();
        openModal(card);
      }, true);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openModal(card);
        }
      });
    });
    closeBtn?.addEventListener('click', closeModal);
    modal.querySelectorAll('[data-close-video]').forEach((el) => el.addEventListener('click', closeModal));
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });
  })();

  // FAQ — single-open accordion with synced accessibility state
  $$('button.faq').forEach(item=>{
    item.setAttribute('aria-expanded', item.classList.contains('open') ? 'true' : 'false');
    item.addEventListener('click',()=>{
      const wasOpen=item.classList.contains('open');
      $$('button.faq').forEach(other=>{other.classList.remove('open');other.setAttribute('aria-expanded','false');});
      item.classList.toggle('open',!wasOpen);
      item.setAttribute('aria-expanded',String(!wasOpen));
    });
    item.addEventListener('keydown',e=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();item.click();}
    });
  });

  // Professional project case-study modal
  const projectCopy = {
    'SEO': {
      title: 'SEARCH GROWTH STRATEGY',
      type: 'Case Study',
      challenge: 'A business website needed enhanced organic discoverability, technical crawl hygiene, and clear search-intent alignment for competitive keywords.',
      solution: 'Conducted a complete technical SEO audit, resolved crawl indexation barriers, mapped high-intent target keywords, and structured content architecture with semantic schema.',
      process: 'Technical Audit → Keyword Research → On-Page Optimization → Schema Markup → Search Console Monitoring',
      technologies: ['Technical SEO', 'Google Search Console', 'GA4', 'Schema.org', 'HTML5 Semantic Architecture'],
      deliverables: ['Technical audit direction', 'Keyword-cluster framework', 'Search measurement plan'],
      outcome: 'Concept outcome: an SEO audit and keyword-cluster framework for demonstrating technical search strategy.',
      tags: ['TECHNICAL SEO', 'ON-PAGE', 'ANALYTICS'],
      img: 'images/project-seo.jpg'
    },
    'Digital Marketing': {
      title: 'GROWTH MARKETING CAMPAIGN',
      type: 'Case Study',
      challenge: 'Converting incoming web traffic into qualified leads required a streamlined funnel and cohesive digital campaign messaging.',
      solution: 'Designed a multi-touchpoint marketing funnel with targeted landing pages, value propositions, and clear conversion paths.',
      process: 'Audience Analysis → Funnel Architecture → Landing Page Messaging → Conversion Tracking',
      technologies: ['Marketing Strategy', 'Content SEO', 'CRO', 'Analytics'],
      deliverables: ['Funnel architecture', 'Landing-page messaging', 'Conversion tracking framework'],
      outcome: 'Concept outcome: a campaign and measurement framework for planning content, landing pages, and conversion events.',
      tags: ['STRATEGY', 'CONTENT', 'CAMPAIGNS'],
      img: 'images/project-marketing.jpg'
    },
    'Web Development': {
      title: 'BUSINESS WEBSITE BUILD',
      type: 'Demo Project',
      challenge: 'Designing a responsive business portfolio with a dark visual system, accessible controls, and a clear path from discovery to enquiry.',
      solution: 'Built the front-end structure, responsive navigation, contact flow, SEO foundations, and supporting Node.js API routes for this portfolio demo.',
      role: 'Portfolio concept: strategy, UX direction, front-end implementation, API integration, and QA.',
      process: 'UI Prototyping → Responsive Coding → API Integration → Accessibility Testing',
      technologies: ['HTML5', 'CSS3', 'JavaScript', 'Node.js', 'Express', 'REST APIs'],
      deliverables: ['Responsive portfolio structure', 'Contact and enquiry flow', 'SEO and accessibility foundations'],
      outcome: 'Concept outcome: a responsive case-study direction for demonstrating web development and enquiry workflows.',
      tags: ['HTML/CSS', 'JAVASCRIPT', 'RESPONSIVE'],
      img: 'images/project-web.jpg'
    },
    'UI/UX Design': {
      title: 'PRODUCT UX EXPERIENCE',
      type: 'Demo Project',
      challenge: 'Designing an intuitive, visually striking interface system for a modern digital platform with clear visual hierarchy.',
      solution: 'Constructed end-to-end design specifications, interactive Figma prototypes, and a unified design system with dark-mode aesthetic.',
      process: 'User Journeys → Wireframes → High-Fidelity Mockups → Interactive Prototyping',
      technologies: ['Figma', 'Wireframes', 'Design Systems', 'Interaction Design'],
      deliverables: ['User-flow direction', 'Wireframe structure', 'Reusable interface patterns'],
      outcome: 'Concept outcome: an accessible UI prototype direction with documented user flows and reusable interface patterns.',
      tags: ['RESEARCH', 'WIREFRAMES', 'SYSTEM'],
      img: 'images/project-ui.jpg'
    }
  };

  const modal = document.createElement('div');
  modal.className = 'case-modal';
  modal.innerHTML = `
    <div class="case-modal-card" role="dialog" aria-modal="true" aria-label="Project case study">
      <button class="case-modal-close" type="button" aria-label="Close modal">×</button>
      <div class="case-modal-visual"><img alt="" width="900" height="600" decoding="async"></div>
      <div class="case-modal-content">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
          <span class="case-modal-kicker">SELECTED PROJECT</span>
          <span class="case-modal-type-badge" style="padding:2px 8px;border-radius:999px;font:700 9px Oswald,sans-serif;letter-spacing:1px;background:rgba(227,19,27,0.18);border:1px solid rgba(227,19,27,0.4);color:#ff4d5a;"></span>
        </div>
        <h4></h4>
        <div class="case-modal-breakdown" style="display:grid;gap:14px;margin:18px 0;font-size:12px;line-height:1.65;color:#c8c1bc;">
          <div><strong style="color:#ffffff;display:block;font-size:11px;letter-spacing:1px;text-transform:uppercase;margin-bottom:2px;">Challenge</strong><span class="cm-challenge"></span></div>
          <div><strong style="color:#ffffff;display:block;font-size:11px;letter-spacing:1px;text-transform:uppercase;margin-bottom:2px;">Solution</strong><span class="cm-solution"></span></div>
          <div><strong style="color:#ffffff;display:block;font-size:11px;letter-spacing:1px;text-transform:uppercase;margin-bottom:2px;">Role</strong><span class="cm-role"></span></div>
          <div><strong style="color:#ffffff;display:block;font-size:11px;letter-spacing:1px;text-transform:uppercase;margin-bottom:2px;">Deliverables</strong><span class="cm-deliverables"></span></div>
          <div><strong style="color:#ffffff;display:block;font-size:11px;letter-spacing:1px;text-transform:uppercase;margin-bottom:2px;">Process</strong><span class="cm-process"></span></div>
          <div><strong style="color:#ffffff;display:block;font-size:11px;letter-spacing:1px;text-transform:uppercase;margin-bottom:2px;">Outcome</strong><span class="cm-outcome"></span></div>
        </div>
        <div class="case-modal-tags"></div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const modalClose = $('.case-modal-close', modal);
  const modalImg = $('.case-modal-visual img', modal);
  const modalTitle = $('h4', modal);
  const modalTypeBadge = $('.case-modal-type-badge', modal);
  const cmChallenge = $('.cm-challenge', modal);
  const cmSolution = $('.cm-solution', modal);
  const cmRole = $('.cm-role', modal);
  const cmDeliverables = $('.cm-deliverables', modal);
  const cmProcess = $('.cm-process', modal);
  const cmOutcome = $('.cm-outcome', modal);
  const modalTags = $('.case-modal-tags', modal);

  const openProject = key => {
    const d = projectCopy[key];
    window.dispatchEvent(new CustomEvent('portfolio:project-viewed', { detail: { project: key } }));
    if (!d) return;
    modalImg.src = d.img;
    modalImg.alt = d.title;
    modalTitle.textContent = d.title;
    modalTypeBadge.textContent = d.type;
    cmChallenge.textContent = d.challenge;
    cmSolution.textContent = d.solution;
    cmRole.textContent = d.role || 'Concept project: strategy, design, implementation, and documentation.';
    cmDeliverables.textContent = (d.deliverables || []).join(' · ');
    cmProcess.textContent = d.process;
    cmOutcome.textContent = d.outcome;
    modalTags.innerHTML = d.tags.map(t => '<span>' + t + '</span>').join('');
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
    modalClose.focus();
  };

  const closeProject = () => {
    modal.classList.remove('open');
    document.body.style.overflow = '';
  };

  modalClose.addEventListener('click', closeProject);
  modal.addEventListener('click', e => { if (e.target === modal) closeProject(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeProject(); });

  $$('.project').forEach(card => {
    card.setAttribute('tabindex', '0');
    const open = () => openProject(card.dataset.project);
    card.addEventListener('click', e => { if (e.target.closest('a,button')) return; open(); });
    card.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && !modal.classList.contains('open')) {
        e.preventDefault();
        open();
      }
    });
  });

  // ==========================================================================
  // Modernized & Deployment-Proof Contact Form Controller
  // Features: Real-time accessible validation, loading state, multi-tiered
  // submission (Vercel/Netlify /api/contact -> FormSubmit static -> mailto fallback),
  // and screen-reader status announcements.
  // ==========================================================================
  const contactForm = $('#contactForm');
  if (contactForm) {
    const alertBox = $('#formAlert');
    const submitBtn = $('#contactSubmitBtn');
    const note = $('#formNote');
    const trackAnalytics = window.hxsnTrack || (() => {});

    const nameInput = $('#contact-name');
    const emailInput = $('#contact-email');
    const subjectInput = $('#contact-subject');
    const serviceSelect = $('#contact-service');
    const messageInput = $('#contact-message');
    const budgetInput = $('#contact-budget');
    const timelineInput = $('#contact-timeline');
    const urlInput = $('#contact-url');
    const contactMethodInput = $('#contact-method');
    const whatsappGroup = $('#whatsapp-group');
    const whatsappInput = $('#contact-whatsapp');

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    // Progressive enhancement for contact selects: the native select remains in the form,
    // while the accessible surface provides consistent styling and keyboard behavior.
    const enhanceDropdowns = () => {
      const wrappers = [...contactForm.querySelectorAll('.select-wrap')];
      wrappers.forEach((wrapper, index) => {
        const select = wrapper.querySelector('select');
        if (!select || wrapper.querySelector('.custom-select-trigger')) return;
        select.classList.add('is-enhanced');
        select.tabIndex = -1;
        select.setAttribute('aria-hidden', 'true');
        const menuId = `${select.id || 'contact-select'}-menu-${index}`;
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'custom-select-trigger';
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.setAttribute('aria-controls', menuId);
        const label = document.createElement('span');
        label.className = 'custom-select-value';
        trigger.append(label);
        const menu = document.createElement('div');
        menu.className = 'custom-select-menu';
        menu.id = menuId;
        menu.setAttribute('role', 'listbox');
        menu.setAttribute('tabindex', '-1');
        const options = [...(select.options || [])].map((option, optionIndex) => {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'custom-select-option';
          item.textContent = option.textContent;
          item.dataset.value = option.value;
          item.dataset.index = String(optionIndex);
          item.setAttribute('role', 'option');
          item.setAttribute('aria-selected', option.selected ? 'true' : 'false');
          item.addEventListener('click', () => {
            select.value = option.value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
            closeDropdown();
            trigger.focus();
          });
          menu.append(item);
          return item;
        });
        const setValue = () => {
          label.textContent = select.selectedOptions[0]?.textContent || '';
          options.forEach((item) => item.setAttribute('aria-selected', item.dataset.value === select.value ? 'true' : 'false'));
        };
        const closeDropdown = () => {
          wrapper.classList.remove('is-open');
          wrapper.style.zIndex = '';
          menu.style.zIndex = '';
          trigger.setAttribute('aria-expanded', 'false');
          menu.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
        };
        const openDropdown = () => {
          document.querySelectorAll('.select-wrap.is-open').forEach((open) => {
            if (open !== wrapper) {
              open.classList.remove('is-open');
              open.style.zIndex = '';
              open.querySelector('.custom-select-trigger')?.setAttribute('aria-expanded', 'false');
            }
          });
          wrapper.classList.add('is-open');
          wrapper.style.zIndex = '1000';
          menu.style.zIndex = '1001';
          trigger.setAttribute('aria-expanded', 'true');
        };
        trigger.addEventListener('click', () => wrapper.classList.contains('is-open') ? closeDropdown() : openDropdown());
        trigger.addEventListener('keydown', (event) => {
          if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); openDropdown(); }
          if (event.key === 'Escape') { closeDropdown(); trigger.focus(); }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            const current = select.selectedIndex;
            const next = event.key === 'ArrowDown' ? Math.min(current + 1, options.length - 1) : Math.max(current - 1, 0);
            select.value = options[next].dataset.value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
            options[next].focus();
          }
        });
        menu.addEventListener('keydown', (event) => {
          const current = document.activeElement?.dataset?.index ? Number(document.activeElement.dataset.index) : select.selectedIndex;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            options[Math.min(Math.max(current + (event.key === 'ArrowDown' ? 1 : -1), 0), options.length - 1)].focus();
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            document.activeElement?.click();
          } else if (event.key === 'Escape') { closeDropdown(); trigger.focus(); }
        });
        select.addEventListener('change', setValue);
        wrapper.append(trigger, menu);
        setValue();
      });
      const closeAllDropdowns = () => document.querySelectorAll('.select-wrap.is-open').forEach((wrapper) => {
        wrapper.classList.remove('is-open');
        wrapper.style.zIndex = '';
        wrapper.querySelector('.custom-select-menu')?.style.removeProperty('z-index');
        wrapper.querySelector('.custom-select-trigger')?.setAttribute('aria-expanded', 'false');
      });
      document.addEventListener('click', (event) => {
        if (!event.target.closest('.select-wrap')) closeAllDropdowns();
      });
      document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') document.querySelectorAll('.select-wrap.is-open').forEach((wrapper) => {
          wrapper.classList.remove('is-open');
          wrapper.querySelector('.custom-select-trigger')?.setAttribute('aria-expanded', 'false');
        });
      });
    };
    enhanceDropdowns();

    const setFieldError = (input, errorId, msg) => {
      if (!input) return;
      const group = input.closest('.form-group');
      const errEl = $('#' + errorId);
      if (group) group.classList.add('has-error');
      if (group) group.classList.remove('is-valid');
      if (errEl) errEl.textContent = msg;
      input.setAttribute('aria-invalid', 'true');
    };

    const clearFieldError = (input, errorId) => {
      if (!input) return;
      const group = input.closest('.form-group');
      const errEl = $('#' + errorId);
      if (group) group.classList.remove('has-error');
      if (group && input.value.trim().length > 0) group.classList.add('is-valid');
      if (errEl) errEl.textContent = '';
      input.removeAttribute('aria-invalid');
    };

    // Real-time validation after interaction
    if (nameInput) {
      nameInput.addEventListener('blur', () => {
        if (!nameInput.value.trim()) setFieldError(nameInput, 'name-error', 'Please enter your full name.');
        else if (nameInput.value.trim().length < 2) setFieldError(nameInput, 'name-error', 'Name must be at least 2 characters.');
        else clearFieldError(nameInput, 'name-error');
      });
      nameInput.addEventListener('input', () => {
        if (nameInput.closest('.form-group')?.classList.contains('has-error')) {
          if (nameInput.value.trim().length >= 2) clearFieldError(nameInput, 'name-error');
        }
      });
    }

    if (emailInput) {
      emailInput.addEventListener('blur', () => {
        const val = emailInput.value.trim();
        if (!val) setFieldError(emailInput, 'email-error', 'Please enter your email address.');
        else if (!emailRegex.test(val)) setFieldError(emailInput, 'email-error', 'Please enter a valid email (e.g. name@example.com).');
        else clearFieldError(emailInput, 'email-error');
      });
      emailInput.addEventListener('input', () => {
        if (emailInput.closest('.form-group')?.classList.contains('has-error')) {
          if (emailRegex.test(emailInput.value.trim())) clearFieldError(emailInput, 'email-error');
        }
      });
    }

    if (subjectInput) {
      subjectInput.addEventListener('blur', () => {
        if (!subjectInput.value.trim()) setFieldError(subjectInput, 'subject-error', 'Please enter a subject.');
        else if (subjectInput.value.trim().length < 3) setFieldError(subjectInput, 'subject-error', 'Subject must be at least 3 characters.');
        else clearFieldError(subjectInput, 'subject-error');
      });
      subjectInput.addEventListener('input', () => {
        if (subjectInput.closest('.form-group')?.classList.contains('has-error')) {
          if (subjectInput.value.trim().length >= 3) clearFieldError(subjectInput, 'subject-error');
        }
      });
    }

    if (messageInput) {
      messageInput.addEventListener('blur', () => {
        if (!messageInput.value.trim()) setFieldError(messageInput, 'message-error', 'Please provide project details.');
        else if (messageInput.value.trim().length < 10) setFieldError(messageInput, 'message-error', 'Please write at least 10 characters.');
        else clearFieldError(messageInput, 'message-error');
      });
      messageInput.addEventListener('input', () => {
        if (messageInput.closest('.form-group')?.classList.contains('has-error')) {
          if (messageInput.value.trim().length >= 10) clearFieldError(messageInput, 'message-error');
        }
      });
    }

    urlInput?.addEventListener('blur', () => {
      const value = urlInput.value.trim();
      if (!value) return clearFieldError(urlInput, 'url-error');
      try { new URL(value); clearFieldError(urlInput, 'url-error'); } catch { setFieldError(urlInput, 'url-error', 'Please enter a valid URL, including https://.'); }
    });

    const whatsappReqBadge = $('#whatsapp-req');
    const syncContactMethod = () => {
      const whatsappSelected = contactMethodInput?.value === 'WhatsApp';
      if (whatsappGroup) whatsappGroup.hidden = !whatsappSelected;
      if (whatsappInput) {
        whatsappInput.required = whatsappSelected;
        whatsappInput.setAttribute('aria-required', String(whatsappSelected));
      }
      if (whatsappReqBadge) {
        whatsappReqBadge.textContent = whatsappSelected ? '*' : '(optional)';
        whatsappReqBadge.className = whatsappSelected ? 'req' : 'optional';
      }
      if (!whatsappSelected && whatsappInput) { whatsappInput.value = ''; clearFieldError(whatsappInput, 'whatsapp-error'); }
    };
    contactMethodInput?.addEventListener('change', syncContactMethod);
    syncContactMethod();

    const inquirySteps = [...contactForm.querySelectorAll('[data-inquiry-step]')];
    const hasStepper = inquirySteps.length > 0;
    const stepIndicators = [...contactForm.querySelectorAll('[data-step-indicator]')];
    const stepTitle = $('#inquiryStepTitle');
    const nextStepBtn = contactForm.querySelector('.inquiry-next');
    let backStepBtn = null;
    const navigation = contactForm.querySelector('.inquiry-navigation');
    const reviewValues = {
      name: contactForm.querySelector('[data-review="name"]'),
      email: contactForm.querySelector('[data-review="email"]'),
      service: contactForm.querySelector('[data-review="service"]'),
      budget: contactForm.querySelector('[data-review="budget"]'),
      message: contactForm.querySelector('[data-review="message"]')
    };
    let currentInquiryStep = hasStepper ? 1 : 3;
    const stepTitles = ['Tell me who you are', 'Shape the project brief', 'Review and send your enquiry'];
    const renderInquiryStep = (step) => {
      if (!hasStepper) {
        currentInquiryStep = 3;
        if (submitBtn) submitBtn.closest('.form-bottom').hidden = false;
        return;
      }
      currentInquiryStep = step;
      inquirySteps.forEach((element) => {
        const isActive = Number(element.dataset.inquiryStep) === step;
        element.hidden = !isActive;
        element.classList.toggle('inquiry-step-active', isActive);
        if (isActive) {
          element.classList.remove('inquiry-step-enter');
          requestAnimationFrame(() => {
            element.classList.add('inquiry-step-enter');
            setTimeout(() => element.classList.remove('inquiry-step-enter'), 720);
          });
        }
      });
      stepIndicators.forEach((element) => element.classList.toggle('active', Number(element.dataset.stepIndicator) === step));
      if (stepTitle) stepTitle.textContent = stepTitles[step - 1];
      if (step > 1 && !backStepBtn && navigation) {
        backStepBtn = document.createElement('button');
        backStepBtn.className = 'btn secondary inquiry-back';
        backStepBtn.type = 'button';
        backStepBtn.setAttribute('aria-label', 'Go back to the previous inquiry step');
        backStepBtn.textContent = 'BACK';
        backStepBtn.addEventListener('click', () => renderInquiryStep(Math.max(currentInquiryStep - 1, 1)));
        navigation.prepend(backStepBtn);
      }
      if (step === 1 && backStepBtn) {
        backStepBtn.remove();
        backStepBtn = null;
      }
      if (nextStepBtn) nextStepBtn.hidden = step === 3;
      if (submitBtn) submitBtn.closest('.form-bottom').hidden = step !== 3;
      if (step === 3 && reviewValues.name) {
        reviewValues.name.textContent = nameInput?.value.trim() || '—';
        reviewValues.email.textContent = emailInput?.value.trim() || '—';
        reviewValues.service.textContent = serviceSelect?.value || '—';
        reviewValues.budget.textContent = budgetInput?.value || 'Not specified';
        reviewValues.message.textContent = messageInput?.value.trim() || '—';
      }
    };
    const validateInquiryStep = (step) => {
      if (step === 1) {
        nameInput?.dispatchEvent(new Event('blur'));
        emailInput?.dispatchEvent(new Event('blur'));
        subjectInput?.dispatchEvent(new Event('blur'));
        return Boolean(nameInput?.value.trim().length >= 2 && emailRegex.test(emailInput?.value.trim() || '') && subjectInput?.value.trim().length >= 3);
      }
      if (step === 2) {
        messageInput?.dispatchEvent(new Event('blur'));
        urlInput?.dispatchEvent(new Event('blur'));
        if (contactMethodInput?.value === 'WhatsApp' && (!whatsappInput?.value.trim() || whatsappInput.value.trim().length < 7)) setFieldError(whatsappInput, 'whatsapp-error', 'Please enter a valid WhatsApp number.');
        return Boolean(messageInput?.value.trim().length >= 10 && (!urlInput?.value.trim() || urlInput.checkValidity()) && (contactMethodInput?.value !== 'WhatsApp' || whatsappInput?.value.trim().length >= 7));
      }
      return true;
    };
    nextStepBtn?.addEventListener('click', () => {
      if (validateInquiryStep(currentInquiryStep)) renderInquiryStep(Math.min(currentInquiryStep + 1, 3));
    });
    contactForm.querySelector('#contact-privacy')?.addEventListener('change', (event) => {
      if (event.currentTarget.checked) {
        event.currentTarget.removeAttribute('aria-invalid');
        const privacyError = contactForm.querySelector('#privacy-error');
        if (privacyError) privacyError.textContent = '';
      }
    });
    renderInquiryStep(hasStepper ? 1 : 3);

    const OWNER_RECIPIENT = 'muhammadhasnayn007@gmail.com';
    const submitBtnText = submitBtn?.querySelector('.btn-text');
    const origSubmitLabel = submitBtnText ? submitBtnText.textContent : 'SUBMIT INQUIRY';
    let supportsDisplayTransition;
    const canTransitionDisplay = () => {
      if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
      if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
        supportsDisplayTransition = false;
        return false;
      }
      const probe = document.createElement('div');
      probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block; position: absolute; visibility: hidden; pointer-events: none;';
      document.body.appendChild(probe);
      getComputedStyle(probe).display;
      probe.style.display = 'none';
      supportsDisplayTransition = getComputedStyle(probe).display === 'block';
      probe.remove();
      return supportsDisplayTransition;
    };

    const showNoticeElement = (el) => {
      if (!el) return;
      el.removeAttribute('data-closing');
      el.style.removeProperty('display');
      el.style.removeProperty('background-color');
      el.style.removeProperty('border');
      el.style.removeProperty('color');
      el.hidden = false;
    };

    const hideNoticeElement = async (el) => {
      if (!el || el.hidden) return;
      if (canTransitionDisplay()) {
        el.hidden = true;
      } else {
        el.setAttribute('data-closing', '');
        const animations = typeof el.getAnimations === 'function' ? el.getAnimations() : [];
        if (animations.length > 0) {
          await Promise.race([
            Promise.allSettled(animations.map((a) => a.finished)),
            new Promise((resolve) => setTimeout(resolve, 600))
          ]);
        }
        if (el.hasAttribute('data-closing')) {
          el.removeAttribute('data-closing');
          el.hidden = true;
        }
      }
    };

    const buildDirectMailtoUrl = (payload, referenceId = '') => {
      const refTag = referenceId ? ` [${referenceId}]` : '';
      const mailSubject = encodeURIComponent(`[Portfolio Inquiry]${refTag} ${payload.subject || 'Project Enquiry'} - ${payload.name || 'Client'}`);
      const detailLines = [
        referenceId ? `Reference ID: ${referenceId}` : null,
        `Name: ${payload.name || ''}`,
        `Email: ${payload.email || ''}`,
        `Service: ${payload.service || 'General Project'}`,
        payload.contactMethod === 'WhatsApp' && payload.whatsapp ? `WhatsApp: ${payload.whatsapp}` : null,
        payload.budget ? `Budget: ${payload.budget}` : null,
        payload.timeline ? `Timeline: ${payload.timeline}` : null,
        payload.websiteUrl ? `Website: ${payload.websiteUrl}` : null,
        '',
        'Project Details:',
        String(payload.message || '').slice(0, 1200)
      ].filter((line) => line !== null).join('\n');
      return `mailto:${OWNER_RECIPIENT}?subject=${mailSubject}&body=${encodeURIComponent(detailLines)}`;
    };

    const buildPayloadSignature = (payload) => [
      payload.name,
      payload.email,
      payload.subject,
      payload.service,
      payload.message
    ].map((v) => String(v || '').trim().toLowerCase()).join('|');

    const getStatusIconSvg = (status, spin = false) => {
      if (status === 'success') {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.4 2.4 4.8-5.2"/></svg>';
      }
      if (status === 'pending') {
        return spin
          ? '<svg class="delivery-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3.2-6.9"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
      }
      if (status === 'info') {
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';
      }
      return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6"/><path d="m9 9 6 6"/></svg>';
    };

    let pendingDeliveryState = null;
    const deliveredHistory = new Map();
    let isDeliveryInFlight = false;
    let lastRetryAt = 0;

    const renderDeliveryNotice = ({
      status,
      title,
      message,
      referenceId = '',
      canRetry = false,
      retrying = false,
      mailtoUrl = '',
      spinningIcon = false,
      scrollIntoView = true
    }) => {
      if (!alertBox) return;
      const statusMeta = {
        success: { cls: 'form-alert delivery-notice success is-success', label: 'Success', role: 'status', live: 'polite' },
        pending: { cls: 'form-alert delivery-notice pending is-pending', label: 'Pending', role: 'status', live: 'polite' },
        failed: { cls: 'form-alert delivery-notice error is-failed', label: 'Failed', role: 'alert', live: 'assertive' },
        info: { cls: 'form-alert delivery-notice is-info', label: 'Notice', role: 'status', live: 'polite' }
      }[status] || { cls: 'form-alert delivery-notice error is-failed', label: 'Failed', role: 'alert', live: 'assertive' };

      alertBox.className = statusMeta.cls;
      alertBox.setAttribute('role', statusMeta.role);
      alertBox.setAttribute('aria-live', statusMeta.live);
      alertBox.setAttribute('aria-atomic', 'true');

      const refHtml = referenceId
        ? `<span class="delivery-ref-pill">Ref: ${escapeHtml(referenceId)}</span>`
        : '';

      const actionsParts = [];
      if (canRetry) {
        const retryIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M3 21v-5h5"/><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>';
        actionsParts.push(
          `<button type="button" class="delivery-action-btn delivery-retry-btn" id="deliveryRetryBtn"${retrying ? ' disabled aria-disabled="true"' : ''}>${retryIcon}<span>${retrying ? 'Retrying Email…' : 'Retry Email'}</span></button>`
        );
      }
      if (mailtoUrl) {
        const mailIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>';
        actionsParts.push(
          `<a href="${escapeHtml(mailtoUrl)}" class="delivery-action-btn delivery-direct-link" id="directEmailFallback">${mailIcon}<span>Send Direct Email ↗</span></a>`
        );
      }

      const actionsHtml = actionsParts.length
        ? `<div class="delivery-notice-actions">${actionsParts.join('')}</div>`
        : '';

      alertBox.innerHTML = `
        <div class="delivery-notice-icon" aria-hidden="true">${getStatusIconSvg(status, spinningIcon)}</div>
        <div class="delivery-notice-body">
          <div class="delivery-notice-header">
            <span class="delivery-status-badge"><span class="delivery-status-dot" aria-hidden="true"></span><span>${statusMeta.label}</span></span>
            ${refHtml}
          </div>
          <p class="delivery-notice-title">${escapeHtml(title)}</p>
          <p class="delivery-notice-message">${escapeHtml(message)}</p>
          ${actionsHtml}
        </div>
        <button type="button" class="delivery-dismiss-btn" aria-label="Dismiss delivery notice">&times;</button>
      `;

      showNoticeElement(alertBox);

      const dismissBtn = alertBox.querySelector('.delivery-dismiss-btn');
      dismissBtn?.addEventListener('click', () => {
        void hideNoticeElement(alertBox);
      });

      const retryBtn = alertBox.querySelector('#deliveryRetryBtn');
      retryBtn?.addEventListener('click', () => {
        void executeRetryDelivery();
      });

      if (scrollIntoView) {
        alertBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    };

    window.__hxsnRenderFormNotice = renderDeliveryNotice;

    const finalizeSuccessfulDelivery = (payload, referenceId, deliveryStatus = 'accepted') => {
      const payloadKey = buildPayloadSignature(payload);
      deliveredHistory.set(payloadKey, Date.now());
      pendingDeliveryState = null;

      window.dispatchEvent(new CustomEvent('portfolio:enquiry-submitted', {
        detail: { service: payload.service, contactMethod: payload.contactMethod, referenceId }
      }));
      trackAnalytics('contact_success', { service: payload.service || 'unknown' });
      void loadFirebaseApp().then((firebase) => firebase?.persistInquiryToFirestore(payload));

      const isConfirmed = deliveryStatus === 'delivered';
      renderDeliveryNotice({
        status: 'success',
        title: isConfirmed ? 'Delivery confirmed.' : 'Enquiry submitted successfully.',
        message: isConfirmed
          ? `Thank you, ${payload.name}. Your enquiry was saved and mailbox delivery was confirmed. Expect a response at ${payload.email} within 24 hours.`
          : `Thank you, ${payload.name}. Your enquiry was saved securely and accepted by our mail provider for delivery. Expect a response at ${payload.email} shortly.`,
        referenceId,
        canRetry: false
      });

      if (note) note.textContent = isConfirmed ? 'Delivery confirmed! Expect a prompt reply soon.' : 'Enquiry submitted successfully — accepted by mail provider!';
      if (submitBtnText) submitBtnText.textContent = 'EMAIL SENT ✓';

      contactForm.reset();
      syncContactMethod();
      serviceSelect?.dispatchEvent(new Event('change'));
      budgetInput?.dispatchEvent(new Event('change'));
      timelineInput?.dispatchEvent(new Event('change'));
      contactMethodInput?.dispatchEvent(new Event('change'));
      renderInquiryStep(hasStepper ? 1 : 3);
      $$('.form-group', contactForm).forEach((g) => g.classList.remove('is-valid', 'has-error'));

      setTimeout(() => {
        if (submitBtn) submitBtn.disabled = false;
        if (submitBtnText) submitBtnText.textContent = origSubmitLabel;
      }, 4500);
    };

    const handleDeliveryApiOutcome = (apiRes, data, payload) => {
      const payloadKey = buildPayloadSignature(payload);
      const inquiryId = data?.inquiryId || pendingDeliveryState?.inquiryId || '';
      const referenceId = data?.referenceId || pendingDeliveryState?.referenceId || '';
      const retryToken = data?.retryToken || pendingDeliveryState?.retryToken || '';
      const inquirySaved = Boolean(data?.inquirySaved || inquiryId);
      const deliveryStatus = data?.deliveryStatus || (apiRes.ok && data?.success && !data?.deliveryPending ? 'delivered' : data?.deliveryPending ? 'pending' : 'failed');
      const mailtoUrl = buildDirectMailtoUrl(payload, referenceId);

      if (apiRes.ok && data?.success && (deliveryStatus === 'delivered' || deliveryStatus === 'accepted')) {
        finalizeSuccessfulDelivery(payload, referenceId, deliveryStatus);
        return;
      }

      if (inquirySaved) {
        pendingDeliveryState = {
          inquiryId,
          referenceId,
          retryToken,
          payload,
          payloadKey,
          mailtoUrl
        };
      }

      if (deliveryStatus === 'pending' || apiRes.status === 202) {
        const pendingMsg = inquirySaved
          ? 'Your enquiry data is saved securely and email delivery is processing. Click Retry Email shortly or use Send Direct Email.'
          : 'Email delivery is still processing. Please wait a moment and click Retry Email or use Send Direct Email.';
        renderDeliveryNotice({
          status: 'pending',
          title: 'Processing...',
          message: pendingMsg,
          referenceId,
          canRetry: true,
          mailtoUrl
        });
        if (note) note.textContent = 'Enquiry saved. Email delivery is pending — use Retry Email or Send Direct Email above.';
        if (submitBtnText) submitBtnText.textContent = 'RETRY EMAIL ↗';
        if (submitBtn) submitBtn.disabled = false;
        return;
      }

      const duplicateBlocked = apiRes.status === 409 || data?.duplicatePrevented;
      const validationRejected = apiRes.status === 400;
      const rateLimited = apiRes.status === 429;
      const baseDetail = data?.detail || data?.error || 'Could not reach the email delivery service right now.';
      const failedMessage = inquirySaved
        ? `Your enquiry data was saved securely. ${baseDetail}`
        : `${baseDetail} Your typed details remain preserved below.`;

      renderDeliveryNotice({
        status: 'failed',
        title: 'Email could not be delivered.',
        message: failedMessage,
        referenceId,
        canRetry: !duplicateBlocked && !validationRejected,
        mailtoUrl: !validationRejected ? mailtoUrl : ''
      });
      if (note) note.textContent = duplicateBlocked || validationRejected ? baseDetail : 'Your enquiry details are preserved. Use Retry Email or Send Direct Email above.';
      if (submitBtnText) submitBtnText.textContent = validationRejected || rateLimited || duplicateBlocked ? origSubmitLabel : 'RETRY EMAIL ↗';
      if (submitBtn) submitBtn.disabled = false;
    };

    const setBusySubmitting = (busy, label = 'SENDING…') => {
      isDeliveryInFlight = busy;
      if (busy) {
        contactForm.dataset.submitting = 'true';
        contactForm.setAttribute('aria-busy', 'true');
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.classList.add('loading');
        }
        if (submitBtnText) submitBtnText.textContent = label;
      } else {
        delete contactForm.dataset.submitting;
        contactForm.removeAttribute('aria-busy');
        if (submitBtn) submitBtn.classList.remove('loading');
      }
    };

    const executeRetryDelivery = async () => {
      if (isDeliveryInFlight || !pendingDeliveryState) return;
      const now = Date.now();
      if (now - lastRetryAt < 2000) return;
      lastRetryAt = now;

      const { inquiryId, referenceId, retryToken, payload, mailtoUrl } = pendingDeliveryState;
      setBusySubmitting(true, 'RETRYING…');

      renderDeliveryNotice({
        status: 'pending',
        title: 'Email delivery is pending.',
        message: 'Retrying verified email delivery for your saved enquiry…',
        referenceId,
        canRetry: true,
        retrying: true,
        mailtoUrl,
        spinningIcon: true,
        scrollIntoView: false
      });
      if (note) note.textContent = 'Retrying email delivery…';

      try {
        const useRetryEndpoint = Boolean(inquiryId && referenceId && retryToken);
        const endpoint = useRetryEndpoint ? '/api/contact/retry' : '/api/contact';
        const requestPayload = useRetryEndpoint ? { inquiryId, referenceId, retryToken } : payload;
        const apiRes = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify(requestPayload)
        });
        const data = await apiRes.json().catch(() => ({}));
        setBusySubmitting(false);
        handleDeliveryApiOutcome(apiRes, data, payload);
      } catch {
        setBusySubmitting(false);
        const fallbackMsg = inquiryId
          ? 'Network connection issue while retrying. Your enquiry remains saved — please check your connection and retry or use Send Direct Email.'
          : 'Network connection error. Could not reach the server. Please retry or use Send Direct Email.';
        renderDeliveryNotice({
          status: 'failed',
          title: 'Email could not be delivered.',
          message: fallbackMsg,
          referenceId,
          canRetry: true,
          mailtoUrl
        });
        if (note) note.textContent = fallbackMsg;
        if (submitBtn) submitBtn.disabled = false;
        if (submitBtnText) submitBtnText.textContent = 'RETRY EMAIL ↗';
      }
    };

    contactForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      trackAnalytics('contact_start');
      if ((hasStepper && currentInquiryStep !== 3) || isDeliveryInFlight || contactForm.dataset.submitting === 'true') return;

      const privacyConsent = $('#contact-privacy');
      const privacyError = $('#privacy-error');
      if (privacyConsent && !privacyConsent.checked) {
        if (privacyError) privacyError.textContent = 'Please accept the privacy notice before submitting.';
        privacyConsent.setAttribute('aria-invalid', 'true');
        privacyConsent.focus();
        return;
      }
      if (privacyError) privacyError.textContent = '';
      privacyConsent?.removeAttribute('aria-invalid');

      // Honeypot spam protection check
      const honey = contactForm.querySelector('[name="_honey"]');
      if (honey && honey.value) return;

      // Validate all fields
      let isValid = true;
      let firstInvalid = null;

      const nameVal = nameInput ? nameInput.value.trim() : '';
      if (!nameVal || nameVal.length < 2) {
        setFieldError(nameInput, 'name-error', 'Please enter your full name (at least 2 characters).');
        isValid = false;
        firstInvalid = firstInvalid || nameInput;
      } else {
        clearFieldError(nameInput, 'name-error');
      }

      const emailVal = emailInput ? emailInput.value.trim() : '';
      if (!emailVal || !emailRegex.test(emailVal)) {
        setFieldError(emailInput, 'email-error', 'Please enter a valid email address.');
        isValid = false;
        firstInvalid = firstInvalid || emailInput;
      } else {
        clearFieldError(emailInput, 'email-error');
      }

      const subjectVal = subjectInput ? subjectInput.value.trim() : '';
      if (!subjectVal || subjectVal.length < 3) {
        setFieldError(subjectInput, 'subject-error', 'Please enter a subject (at least 3 characters).');
        isValid = false;
        firstInvalid = firstInvalid || subjectInput;
      } else {
        clearFieldError(subjectInput, 'subject-error');
      }

      const messageVal = messageInput ? messageInput.value.trim() : '';
      if (!messageVal || messageVal.length < 10) {
        setFieldError(messageInput, 'message-error', 'Please provide project details (at least 10 characters).');
        isValid = false;
        firstInvalid = firstInvalid || messageInput;
      } else {
        clearFieldError(messageInput, 'message-error');
      }

      const urlVal = urlInput?.value.trim() || '';
      if (urlVal) {
        try { new URL(urlVal); clearFieldError(urlInput, 'url-error'); }
        catch { setFieldError(urlInput, 'url-error', 'Please enter a valid URL, including https://.'); isValid = false; firstInvalid = firstInvalid || urlInput; }
      }
      if (contactMethodInput?.value === 'WhatsApp' && (!whatsappInput?.value.trim() || whatsappInput.value.trim().length < 7)) {
        setFieldError(whatsappInput, 'whatsapp-error', 'Please enter a valid WhatsApp number.'); isValid = false; firstInvalid = firstInvalid || whatsappInput;
      } else if (whatsappInput?.value.trim()) clearFieldError(whatsappInput, 'whatsapp-error');

      if (!isValid) {
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      const serviceVal = serviceSelect ? serviceSelect.value : 'SEO & Digital Marketing';
      const payload = {
        name: nameVal,
        email: emailVal,
        subject: subjectVal,
        service: serviceVal,
        message: messageVal,
        budget: budgetInput?.value.trim() || '',
        timeline: timelineInput?.value.trim() || '',
        websiteUrl: urlVal,
        contactMethod: contactMethodInput?.value || 'Email',
        whatsapp: whatsappInput?.value.trim() || '',
        privacyConsent: privacyConsent ? privacyConsent.checked : true
      };
      const payloadKey = buildPayloadSignature(payload);

      // Reuse the idempotent retry endpoint if this exact saved enquiry is awaiting email delivery.
      if (pendingDeliveryState && pendingDeliveryState.payloadKey === payloadKey && pendingDeliveryState.inquiryId && pendingDeliveryState.retryToken) {
        await executeRetryDelivery();
        return;
      }

      // Guard against duplicate client submissions for an enquiry already delivered in this session.
      const prevDeliveredAt = deliveredHistory.get(payloadKey);
      if (prevDeliveredAt && Date.now() - prevDeliveredAt < 60000) {
        renderDeliveryNotice({
          status: 'success',
          title: 'Email sent successfully.',
          message: 'This enquiry was already sent moments ago. Please wait a minute or adjust your details to send a new enquiry.',
          canRetry: false
        });
        return;
      }

      pendingDeliveryState = {
        inquiryId: '',
        referenceId: '',
        retryToken: '',
        payload,
        payloadKey,
        mailtoUrl: buildDirectMailtoUrl(payload)
      };

      setBusySubmitting(true, 'SENDING…');
      if (note) note.textContent = 'Saving enquiry and verifying email delivery…';
      renderDeliveryNotice({
        status: 'pending',
        title: 'Email delivery is pending.',
        message: 'Saving your enquiry and sending notification email…',
        canRetry: false,
        spinningIcon: true,
        scrollIntoView: false
      });

      try {
        const apiRes = await fetch('/api/contact', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify(payload)
        });
        const data = await apiRes.json().catch(() => ({}));
        setBusySubmitting(false);
        handleDeliveryApiOutcome(apiRes, data, payload);
      } catch {
        setBusySubmitting(false);
        renderDeliveryNotice({
          status: 'failed',
          title: 'Email could not be delivered.',
          message: 'Network connection error. Could not reach the backend server, but your typed details are preserved below.',
          canRetry: true,
          mailtoUrl: pendingDeliveryState.mailtoUrl
        });
        if (note) note.textContent = 'Network error. Use Retry Email or Send Direct Email above.';
        if (submitBtnText) submitBtnText.textContent = 'RETRY EMAIL ↗';
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  function safeExternalUrl(value) {
    try {
      const parsed = new URL(String(value));
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
    } catch {
      return null;
    }
  }

  function safeChatUrl(value) {
    const raw = String(value || '').trim();
    if (!raw || /[\s<>"'`]/.test(raw)) return null;
    if (raw.startsWith('#') && /^#[a-zA-Z0-9_-]+$/.test(raw)) {
      return { href: raw, external: false };
    }
    if (raw.startsWith('/') && !raw.startsWith('//')) {
      return { href: raw, external: false };
    }
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'mailto:') {
        return { href: parsed.href, external: false };
      }
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const isSameOrigin = parsed.origin === window.location.origin;
        return { href: parsed.href, external: !isSameOrigin || !parsed.hash };
      }
      return null;
    } catch {
      return null;
    }
  }

  // Helper function to escape HTML in frontend rendering
  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // ==========================================================================
  // HXSN ASSISTANT - AI CLIENT & LEAD ASSISTANT CONTROLLER
  // ==========================================================================
  const chatLauncher = $('#chatLauncher');
  const chatDrawer = $('#chatDrawer');
  const chatMinimizeBtn = $('#chatMinimizeBtn');
  const chatMessages = $('#chatMessages');
  const chatForm = $('#chatForm');
  const chatInput = $('#chatInput');
  const chatSendBtn = $('#chatSendBtn');
  const chatHandoffBanner = $('#chatHandoffBanner');
  const chatTransferBtn = $('#chatTransferBtn');

  if (chatLauncher && chatDrawer) {
    // Generate or retrieve session ID
    let sessionId = sessionStorage.getItem('hasnain_chat_session');
    if (!sessionId) {
      sessionId = 'session_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9);
      sessionStorage.setItem('hasnain_chat_session', sessionId);
    }

    const conversationHistory = [];
    let isWaitingResponse = false;
    let detectedService = '';

    const openChat = () => {
      chatDrawer.classList.add('open');
      chatDrawer.setAttribute('aria-hidden', 'false');
      chatLauncher.classList.add('chat-open');
      chatLauncher.setAttribute('aria-expanded', 'true');
      setTimeout(() => chatInput && chatInput.focus(), 250);
    };

    const closeChat = () => {
      chatDrawer.classList.remove('open');
      chatDrawer.setAttribute('aria-hidden', 'true');
      chatLauncher.classList.remove('chat-open');
      chatLauncher.setAttribute('aria-expanded', 'false');
    };

    chatLauncher.addEventListener('click', () => {
      if (chatDrawer.classList.contains('open')) {
        closeChat();
      } else {
        openChat();
      }
    });

    if (chatMinimizeBtn) {
      chatMinimizeBtn.addEventListener('click', closeChat);
    }

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && chatDrawer.classList.contains('open')) {
        closeChat();
      }
    });

    // Cursor-responsive Liquid Glass specular reflection on the JARVIS drawer
    if (window.matchMedia('(pointer: fine)').matches && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      let chatLightRaf = 0;
      let chatLightX = 50;
      let chatLightY = 18;
      chatDrawer.addEventListener('pointermove', e => {
        const rect = chatDrawer.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        chatLightX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
        chatLightY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
        if (!chatLightRaf) {
          chatLightRaf = requestAnimationFrame(() => {
            chatDrawer.style.setProperty('--chat-lg-x', `${chatLightX.toFixed(1)}%`);
            chatDrawer.style.setProperty('--chat-lg-y', `${chatLightY.toFixed(1)}%`);
            chatLightRaf = 0;
          });
        }
      }, { passive: true });
    }

    const isNearChatBottom = () => {
      if (!chatMessages) return true;
      return chatMessages.scrollHeight - chatMessages.scrollTop - chatMessages.clientHeight < 96;
    };

    const scrollChatToBottom = ({ force = false } = {}) => {
      if (!chatMessages) return;
      if (!force && !isNearChatBottom()) return;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!chatMessages) return;
          if (typeof chatMessages.scrollTo === 'function') {
            chatMessages.scrollTo({ top: chatMessages.scrollHeight, behavior: 'smooth' });
          } else {
            chatMessages.scrollTop = chatMessages.scrollHeight;
          }
        });
      });
    };

    const appendUserMessage = text => {
      const bubble = document.createElement('div');
      bubble.className = 'chat-bubble user';
      bubble.innerHTML = `
        <div class="bubble-content">
          <p>${escapeHtml(text)}</p>
        </div>
        <span class="bubble-time">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      `;
      chatMessages.appendChild(bubble);
      scrollChatToBottom({ force: true });
    };

    const appendAssistantMessage = (text, groundingSources = [], retryMessage = '') => {
      const shouldAutoScroll = isNearChatBottom();
      const bubble = document.createElement('div');
      bubble.className = 'chat-bubble assistant';
      
      // Detect action markers like [CONTACT HASNAIN], [START A PROJECT], [ACTION:CONTACT_HASNAIN]
      let actionLabel = null;
      const actionRegex = /\[(?:ACTION:)?(CONTACT_HASNAIN|START_PROJECT|CONTACT HASNAIN|START A PROJECT)\]/gi;
      const cleanedText = text.replace(actionRegex, (m, p1) => {
        const upper = p1.toUpperCase().replace(/_/g, ' ');
        if (upper.includes('START')) actionLabel = 'START A PROJECT';
        else actionLabel = 'CONTACT HASNAIN';
        return '';
      }).trim();

      const formatChatRichText = raw => {
        const linkTokens = [];
        const withPlaceholders = String(raw || '').replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
          const safe = safeChatUrl(url);
          const idx = linkTokens.length;
          if (!safe) {
            linkTokens.push(escapeHtml(label));
          } else {
            const attrs = safe.external ? ' target="_blank" rel="noopener noreferrer"' : '';
            linkTokens.push(`<a class="chat-inline-link" href="${escapeHtml(safe.href)}"${attrs}>${escapeHtml(label)}</a>`);
          }
          return `\u0000LINK${idx}\u0000`;
        });
        return escapeHtml(withPlaceholders)
          .replace(/`([^`]+)`/g, '<code>$1</code>')
          .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
          .replace(/\n/g, '<br>')
          .replace(/\u0000LINK(\d+)\u0000/g, (_, idx) => linkTokens[Number(idx)] || '');
      };

      // Convert line breaks and simple safe formatting
      const paragraphs = cleanedText.split('\n\n').filter(Boolean);
      let contentHtml = '';
      if (paragraphs.length > 1) {
        contentHtml = paragraphs.map(p => `<p>${formatChatRichText(p)}</p>`).join('');
      } else {
        contentHtml = `<p>${formatChatRichText(cleanedText)}</p>`;
      }

      let actionHtml = '';
      if (actionLabel) {
        actionHtml = `
          <div class="chat-action-container">
            <button type="button" class="chat-action-btn magnetic" data-action="contact" data-service="${escapeHtml(detectedService)}">
              <span>${actionLabel}</span>
              <b>↗</b>
            </button>
          </div>
        `;
      }

      const retryHtml = retryMessage
        ? '<button type="button" class="chat-retry-btn" aria-label="Retry the last message">Retry</button>'
        : '';

      let groundingHtml = '';
      if (groundingSources && groundingSources.length > 0) {
        groundingHtml = `
          <div class="grounding-sources">
            <div class="grounding-sources-label">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z"/></svg>
              Google Search Data:
            </div>
            <div class="grounding-sources-list">
              ${groundingSources.map(s => { const url = safeExternalUrl(s.url); const label = s.title || s.url || 'Source'; return url ? `<a class="grounding-source-chip" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(label)}">↗ ${escapeHtml(label)}</a>` : `<span class="grounding-source-chip">${escapeHtml(label)}</span>`; }).join('')}
            </div>
          </div>
        `;
      }

      bubble.innerHTML = `
        <div class="bubble-content">
          ${contentHtml}
          ${actionHtml}
          ${groundingHtml}
          ${retryHtml}
        </div>
        <span class="bubble-time">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      `;

      const retryBtn = bubble.querySelector('.chat-retry-btn');
      retryBtn?.addEventListener('click', () => {
        bubble.remove();
        sendChatMessage(retryMessage, { retry: true });
      });

      // Wire up Contact Hasnain / Start a Project action button
      const actionBtn = bubble.querySelector('.chat-action-btn');
      if (actionBtn) {
        actionBtn.addEventListener('click', e => {
          e.preventDefault();
          if (window.innerWidth <= 820) {
            closeChat();
          }
          const contactSection = document.getElementById('contact');
          if (contactSection) {
            window.scrollTo({
              top: contactSection.getBoundingClientRect().top + window.scrollY - 78,
              behavior: 'smooth'
            });
            const contactForm = document.getElementById('contactForm');
            const serviceSelect = document.getElementById('contact-service');
            const selectedService = actionBtn.dataset.service;
            if (serviceSelect && selectedService) {
              const option = [...serviceSelect.options].find(item => item.value.toLowerCase().includes(selectedService.toLowerCase().split(' & ')[0]));
              if (option) {
                serviceSelect.value = option.value;
                serviceSelect.dispatchEvent(new Event('change'));
              }
            }
            if (contactForm) {
              contactForm.classList.add('focused-glow');
              setTimeout(() => contactForm.classList.remove('focused-glow'), 2200);
            }
          }
        });
      }

      chatMessages.appendChild(bubble);
      scrollChatToBottom({ force: shouldAutoScroll });
    };

    const showTypingIndicator = () => {
      const shouldAutoScroll = isNearChatBottom();
      const indicator = document.createElement('div');
      indicator.className = 'chat-bubble assistant typing-indicator';
      indicator.id = 'chatTypingIndicator';
      indicator.innerHTML = `
        <div class="bubble-content">
          <div class="typing-dots" aria-label="HXSN Assistant is typing">
            <span class="typing-dot"></span>
            <span class="typing-dot"></span>
            <span class="typing-dot"></span>
          </div>
        </div>
      `;
      chatMessages.appendChild(indicator);
      scrollChatToBottom({ force: shouldAutoScroll });
    };

    const hideTypingIndicator = () => {
      const el = document.getElementById('chatTypingIndicator');
      if (el) el.remove();
    };

    const sendChatMessage = async (messageText, { retry = false } = {}) => {
      if (!messageText || isWaitingResponse) return;

      if (!retry) {
        appendUserMessage(messageText);
        conversationHistory.push({ role: 'user', content: messageText });
      }

      // Track candidate service mentioned in conversation
      const lower = messageText.toLowerCase();
      if (lower.includes('seo') || lower.includes('ranking')) detectedService = 'SEO & Search Growth';
      else if (lower.includes('python') || lower.includes('automation')) detectedService = 'Python Development';
      else if (lower.includes('ui') || lower.includes('ux') || lower.includes('design')) detectedService = 'UI/UX Design';
      else if (lower.includes('marketing') || lower.includes('campaign')) detectedService = 'Digital Marketing';
      else if (lower.includes('web') || lower.includes('website') || lower.includes('react')) detectedService = 'Web Development';

      if (chatInput) chatInput.value = '';
      isWaitingResponse = true;
      if (chatSendBtn) chatSendBtn.disabled = true;
      showTypingIndicator();

      try {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), 20000) : null;
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller ? controller.signal : undefined,
          body: JSON.stringify({
            sessionId,
            message: messageText,
            history: conversationHistory.slice(0, -1)
          })
        });
        if (timeoutId) clearTimeout(timeoutId);

        const data = await response.json().catch(() => ({}));
        hideTypingIndicator();

        if (response.ok && data.success && data.reply) {
          appendAssistantMessage(data.reply, data.groundingSources || []);
          conversationHistory.push({ role: 'assistant', content: data.reply });

          // Load the optional persistence SDK only after a chat response.
          void loadFirebaseApp().then(firebase => firebase?.persistChatSessionToFirestore(sessionId, messageText, data.leadStatus));

          // If lead qualification triggered, display handoff banner
          if (data.handoffAvailable && chatHandoffBanner) {
            chatHandoffBanner.style.display = 'flex';
            scrollChatToBottom();
          }
        } else {
          appendAssistantMessage(data.error || "The AI assistant is temporarily unavailable. You can also reach Hasnain directly via the Contact Form on this page.", [], messageText);
        }
      } catch (err) {
        hideTypingIndicator();
        appendAssistantMessage("Network communication error. Please feel free to retry or send a message directly using the Contact Form.", [], messageText);
      } finally {
        isWaitingResponse = false;
        if (chatSendBtn) chatSendBtn.disabled = false;
      }
    };

    // Form submission
    if (chatForm) {
      chatForm.addEventListener('submit', e => {
        e.preventDefault();
        const text = chatInput ? chatInput.value.trim() : '';
        if (text) sendChatMessage(text);
      });
    }

    // Modern IME-safe enter submit
    if (chatInput) {
      chatInput.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          if (chatForm.requestSubmit) chatForm.requestSubmit();
          else chatForm.dispatchEvent(new Event('submit', { cancelable: true }));
        }
      });
    }

    // Quick chips
    $$('.chat-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const prompt = chip.dataset.prompt;
        if (prompt) sendChatMessage(prompt);
      });
    });

    // Transfer to Contact Form feature
    if (chatTransferBtn) {
      chatTransferBtn.addEventListener('click', () => {
        closeChat();
        const contactSection = $('#contact');
        if (contactSection) {
          window.scrollTo({
            top: contactSection.getBoundingClientRect().top + window.scrollY - 78,
            behavior: 'smooth'
          });
        }

        // Pre-fill contact form inputs without submitting
        const serviceSelect = $('#contact-service');
        const messageInput = $('#contact-message');
        const nameInput = $('#contact-name');
        const alertBox = $('#formAlert');

        if (serviceSelect && detectedService) {
          const matchOption = [...serviceSelect.options].find(opt => opt.text.includes(detectedService) || opt.value.includes(detectedService));
          if (matchOption) {
            serviceSelect.value = matchOption.value;
            serviceSelect.dispatchEvent(new Event('change'));
          }
        }

        if (messageInput && !messageInput.value.trim()) {
          messageInput.focus();
        }

        if (typeof window.__hxsnRenderFormNotice === 'function') {
          window.__hxsnRenderFormNotice({
            status: 'info',
            title: 'Details Transferred from HXSN Assistant',
            message: 'Please review your contact information and project details below, then submit your enquiry.',
            canRetry: false,
            scrollIntoView: false
          });
        } else if (alertBox) {
          alertBox.className = 'form-alert delivery-notice is-info';
          alertBox.hidden = false;
          alertBox.innerHTML = `<div class="delivery-notice-body"><p class="delivery-notice-title">Details Transferred</p><p class="delivery-notice-message">Please review your contact info and project requirements below, then submit.</p></div>`;
        }

        if (nameInput) {
          setTimeout(() => nameInput.focus(), 600);
        }
      });
    }
  }

  // Fetch live system health & availability status to keep badges in sync
  fetch('/api/health')
    .then(r => r.json())
    .then(data => {
      if (data && data.availability) {
        const topAvail = $('#topAvailability');
        if (topAvail) topAvail.textContent = data.availability.toUpperCase();
      }
    })
    .catch(() => {});

  // Cinematic scroll depth: batch reads before writes on a single animation frame.
  const scrollDepthTargets = $$('[data-scroll-depth], .service-card, .project, .about-card, .tool, .testimonial, .journey-card, .work-method-card');
  let depthRaf = false;
  const updateScrollDepth = () => {
    depthRaf = false;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const vh = innerHeight;
    const halfVh = Math.max(vh * .5, 1);
    // Batch all layout reads first to prevent forced synchronous reflow
    const updates = [];
    for (let index = 0; index < scrollDepthTargets.length; index++) {
      const element = scrollDepthTargets[index];
      const rect = element.getBoundingClientRect();
      if (rect.bottom < -120 || rect.top > vh + 120) continue;
      const distance = (halfVh - (rect.top + rect.height * .5)) / halfVh;
      const progress = Math.max(-1, Math.min(1, distance));
      const direction = index % 2 === 0 ? 1 : -1;
      updates.push([element, progress, direction]);
    }
    // Apply all style writes together
    for (let i = 0; i < updates.length; i++) {
      const [element, progress, direction] = updates[i];
      element.style.setProperty('--scroll-depth-y', `${progress * -18}px`);
      element.style.setProperty('--scroll-depth-rx', `${progress * -3.2}deg`);
      element.style.setProperty('--scroll-depth-ry', `${progress * direction * 1.8}deg`);
      element.style.setProperty('--scroll-depth-scale', `${1 - Math.abs(progress) * 0.018}`);
      const visual = element.querySelector('.project-visual, img[data-depth-image]');
      if (visual) visual.style.setProperty('--image-depth-y', `${progress * -22}px`);
    }
  };
  addEventListener('scroll', () => { if (!depthRaf) { depthRaf = true; requestAnimationFrame(updateScrollDepth); } }, { passive: true });
  addEventListener('resize', () => { if (!depthRaf) { depthRaf = true; requestAnimationFrame(updateScrollDepth); } }, { passive: true });

  // Contact image subtle scroll parallax (rAF-guarded)
  const contact = $('.contact'), contactImg = $('.contact-bg img');
  let contactRaf = false;
  const update = () => {
    contactRaf = false;
    if (!contactImg || !contact) return;
    const r = contact.getBoundingClientRect();
    const p = (innerHeight * .5 - (r.top + r.height * .5)) / innerHeight;
    contactImg.style.transform = `scale(1.06) translate3d(0,${Math.max(-18, Math.min(18, p * 22))}px,0)`;
  };
  addEventListener('scroll', () => { if (!contactRaf) { contactRaf = true; requestAnimationFrame(update); } }, { passive: true });

  // Defer non-critical initial layout reads out of the critical load window
  const deferInitialVisuals = () => {
    if ('requestIdleCallback' in window) requestIdleCallback(() => { updateScrollDepth(); update(); }, { timeout: 1200 });
    else setTimeout(() => { updateScrollDepth(); update(); }, 180);
  };
  deferInitialVisuals();

  // Universal click feedback: links, buttons and cards get a tiny tactile pulse.
  const clickFeedbackTimers = new WeakMap();
  $$('a, button, .project, .glass-contact, .tech-card, .service-line').forEach(el => {
    el.addEventListener('pointerdown', () => {
      el.classList.remove('clicking');
      const previousTimer = clickFeedbackTimers.get(el);
      if (previousTimer) clearTimeout(previousTimer);
      requestAnimationFrame(() => {
        if (!el.isConnected) return;
        el.classList.add('clicking');
        const timer = setTimeout(() => {
          el.classList.remove('clicking');
          clickFeedbackTimers.delete(el);
        }, 420);
        clickFeedbackTimers.set(el, timer);
      });
    }, { passive: true });
  });

  // Scroll progress bar.
  const progress = document.createElement('div');
  progress.className = 'scroll-progress';
  document.body.appendChild(progress);
  let progressRaf = false;
  addEventListener('scroll', () => {
    if (progressRaf) return;
    progressRaf = true;
    requestAnimationFrame(() => {
      const h = document.documentElement.scrollHeight - innerHeight;
      progress.style.transform = `scaleX(${h > 0 ? scrollY / h : 0})`;
      progressRaf = false;
    });
  }, { passive: true });

  // Safely probe WebGL availability without noisy console errors
  const createSafeWebGLRenderer = (canvas) => {
    if (!canvas || typeof THREE === 'undefined' || !window.WebGLRenderingContext || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (canvas) canvas.dataset.webglFallback = 'true';
      return null;
    }
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl') || probe.getContext('experimental-webgl');
      if (!gl) {
        canvas.dataset.webglFallback = 'true';
        return null;
      }
      gl.getExtension?.('WEBGL_lose_context')?.loseContext?.();
      return new THREE.WebGLRenderer({
        canvas: canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance'
      });
    } catch {
      canvas.dataset.webglFallback = 'true';
      return null;
    }
  };

  // 3D Space & Spatial Plexus Network Animation using Three.js
  const initHero3DAnimation = () => {
    const canvas = document.getElementById('hero-3d-canvas');
    const renderer = createSafeWebGLRenderer(canvas);
    if (!renderer) return;

    const container = canvas.parentElement;
    const scene = new THREE.Scene();

    // Create Perspective Camera
    const camera = new THREE.PerspectiveCamera(60, container.clientWidth / container.clientHeight, 0.1, 1000);
    camera.position.z = 25;

    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.innerWidth < 768 ? 1 : 1.25));

    // Dynamic particles geometry
    const particleCount = window.innerWidth < 768 ? 60 : 120;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(particleCount * 3);
    const velocities = [];

    // Distribute particles inside a 3D spherical volume with random velocities
    for (let i = 0; i < particleCount; i++) {
      const radius = 15;
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2.0 * Math.PI;
      const phi = Math.acos(2.0 * v - 1.0);
      const r = radius * Math.cbrt(Math.random());

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);

      velocities.push({
        x: (Math.random() - 0.5) * 0.015,
        y: (Math.random() - 0.5) * 0.015,
        z: (Math.random() - 0.5) * 0.015
      });
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    // Create custom particle texture (circular glowing dots with red/crimson gradient)
    const particleTexture = (() => {
      const canvasTex = document.createElement('canvas');
      canvasTex.width = 16;
      canvasTex.height = 16;
      const ctx = canvasTex.getContext('2d');
      const grad = ctx.createRadialGradient(8, 8, 0, 8, 8, 8);
      grad.addColorStop(0, 'rgba(255, 77, 90, 1)'); // Bright red center
      grad.addColorStop(0.3, 'rgba(227, 19, 27, 0.8)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 16, 16);
      return new THREE.CanvasTexture(canvasTex);
    })();

    const material = new THREE.PointsMaterial({
      size: 0.65,
      map: particleTexture,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    const particleSystem = new THREE.Points(geometry, material);
    scene.add(particleSystem);

    // Create glowing 3D wireframe core (Icosahedron)
    const coreGeometry = new THREE.IcosahedronGeometry(4.5, 1);
    const coreMaterial = new THREE.MeshBasicMaterial({
      color: 0xe3131b,
      wireframe: true,
      transparent: true,
      opacity: 0.15,
      blending: THREE.AdditiveBlending
    });
    const coreMesh = new THREE.Mesh(coreGeometry, coreMaterial);
    scene.add(coreMesh);

    // Create a outer geometric ring/orbit
    const ringGeometry = new THREE.TorusGeometry(8, 0.04, 8, 64);
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: 0x8d0a10,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending
    });
    const ringMesh = new THREE.Mesh(ringGeometry, ringMaterial);
    ringMesh.rotation.x = Math.PI / 3;
    scene.add(ringMesh);

    // Mouse and scroll variables for subtle interactive movement
    let mouseX = 0;
    let mouseY = 0;
    let targetX = 0;
    let targetY = 0;
    let scrollYOffset = 0;

    const handleMouseMove = (e) => {
      mouseX = (e.clientX - window.innerWidth / 2) * 0.012;
      mouseY = (e.clientY - window.innerHeight / 2) * 0.012;
    };

    window.addEventListener('pointermove', handleMouseMove, { passive: true });

    // Handle Resize
    const handleResize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.innerWidth < 768 ? 1 : 1.25));
      renderer.setSize(w, h, false);
    };

    window.addEventListener('resize', handleResize, { passive: true });

    // Dynamic connections (Lines) between nearby particles
    const lineMaterial = new THREE.LineBasicMaterial({
      color: 0xe3131b,
      transparent: true,
      opacity: 0.08,
      blending: THREE.AdditiveBlending
    });

    let lineSegments = null;

    // Animation Loop
    let isVisible = true;
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      if (isVisible) requestAnimationFrame(animate);
    }, { threshold: 0.01 });
    visibilityObserver.observe(canvas);

    const animate = () => {
      if (!isVisible) return;
      requestAnimationFrame(animate);

      // Move and bounce particles
      const positionsArr = geometry.attributes.position.array;
      const linePositions = [];

      for (let i = 0; i < particleCount; i++) {
        // Apply velocity
        positionsArr[i * 3] += velocities[i].x;
        positionsArr[i * 3 + 1] += velocities[i].y;
        positionsArr[i * 3 + 2] += velocities[i].z;

        // Spherical boundary constraint
        const x = positionsArr[i * 3];
        const y = positionsArr[i * 3 + 1];
        const z = positionsArr[i * 3 + 2];
        const dist = Math.sqrt(x*x + y*y + z*z);

        if (dist > 15) {
          velocities[i].x *= -1;
          velocities[i].y *= -1;
          velocities[i].z *= -1;
        }

        // Build dynamic connection lines logic
        for (let j = i + 1; j < particleCount; j++) {
          const dx = x - positionsArr[j * 3];
          const dy = y - positionsArr[j * 3 + 1];
          const dz = z - positionsArr[j * 3 + 2];
          const d = Math.sqrt(dx*dx + dy*dy + dz*dz);

          if (d < 5) {
            linePositions.push(x, y, z);
            linePositions.push(positionsArr[j * 3], positionsArr[j * 3 + 1], positionsArr[j * 3 + 2]);
          }
        }
      }

      geometry.attributes.position.needsUpdate = true;

      // Rebuild connection lines mesh dynamically for high performance
      if (lineSegments) {
        scene.remove(lineSegments);
        lineSegments.geometry.dispose();
      }
      if (linePositions.length > 0) {
        const lineGeometry = new THREE.BufferGeometry();
        lineGeometry.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
        lineSegments = new THREE.LineSegments(lineGeometry, lineMaterial);
        scene.add(lineSegments);
      }

      // Smooth camera interpolation towards mouse targets (lerp)
      targetX += (mouseX - targetX) * 0.05;
      targetY += (mouseY - targetY) * 0.05;

      // Adjust camera positioning slightly based on scroll
      scrollYOffset += (window.scrollY * 0.015 - scrollYOffset) * 0.08;

      // Apply rotations
      particleSystem.rotation.y += 0.0012;
      particleSystem.rotation.x += 0.0006;
      coreMesh.rotation.y -= 0.002;
      coreMesh.rotation.x -= 0.001;
      ringMesh.rotation.z += 0.003;

      // Apply subtle mouse & scroll drift to the scene group or camera
      scene.position.x = targetX;
      scene.position.y = -targetY - scrollYOffset;

      renderer.render(scene, camera);
    };

    // Trigger WebGL fallback check
    try {
      animate();
    } catch (err) {
      console.warn("WebGL initialization failed, hiding canvas.", err);
      canvas.style.display = 'none';
    }
  };

  // 3D Services Floating Sacred Geometries using Three.js
  const initServices3DAnimation = () => {
    const canvas = document.getElementById('services-3d-canvas');
    const renderer = createSafeWebGLRenderer(canvas);
    if (!renderer) return;

    const container = canvas.parentElement;
    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(50, container.clientWidth / container.clientHeight, 0.1, 1000);
    camera.position.z = 20;

    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.innerWidth < 768 ? 1 : 1.25));

    // Create floating wireframe geometries
    const group = new THREE.Group();
    scene.add(group);

    const shapes = [];
    const geometries = [
      new THREE.IcosahedronGeometry(2.2, 1),
      new THREE.OctahedronGeometry(1.8, 1),
      new THREE.TorusGeometry(1.5, 0.35, 8, 24),
      new THREE.TetrahedronGeometry(1.8, 0)
    ];

    const colors = [0xe3131b, 0x8d0a10, 0xff4d5a, 0xff1e27];

    geometries.forEach((geom, idx) => {
      const mat = new THREE.MeshBasicMaterial({
        color: colors[idx % colors.length],
        wireframe: true,
        transparent: true,
        opacity: 0.12,
        blending: THREE.AdditiveBlending
      });
      const mesh = new THREE.Mesh(geom, mat);
      
      // Distribute them evenly horizontally
      mesh.position.x = (idx - 1.5) * 7.5;
      mesh.position.y = (Math.random() - 0.5) * 3;
      mesh.position.z = (Math.random() - 0.5) * 2;
      
        mesh.userData = {
        baseY: mesh.position.y,
        floatOffset: Math.random() * Math.PI * 2,
        floatSpeed: 0.004 + Math.random() * 0.004,
        rotSpeedX: (Math.random() - 0.5) * 0.005,
        rotSpeedY: (Math.random() - 0.5) * 0.005,
        rotSpeedZ: (Math.random() - 0.5) * 0.005
      };

      group.add(mesh);
      shapes.push(mesh);
    });

    let mouseX = 0, mouseY = 0;
    let targetX = 0, targetY = 0;

    window.addEventListener('pointermove', (e) => {
      mouseX = (e.clientX - window.innerWidth / 2) * 0.006;
      mouseY = (e.clientY - window.innerHeight / 2) * 0.006;
    }, { passive: true });

    const handleResize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.innerWidth < 768 ? 1 : 1.25));
      renderer.setSize(w, h, false);
    };
    window.addEventListener('resize', handleResize, { passive: true });

    let isVisible = true;
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      if (isVisible) requestAnimationFrame(animate);
    }, { threshold: 0.01 });
    visibilityObserver.observe(canvas);

    const animate = () => {
      if (!isVisible) return;
      requestAnimationFrame(animate);

      targetX += (mouseX - targetX) * 0.05;
      targetY += (mouseY - targetY) * 0.05;

      shapes.forEach(mesh => {
        mesh.rotation.x += mesh.userData.rotSpeedX;
        mesh.rotation.y += mesh.userData.rotSpeedY;
        mesh.rotation.z += mesh.userData.rotSpeedZ;

        mesh.userData.floatOffset += mesh.userData.floatSpeed;
        mesh.position.y = mesh.userData.baseY + Math.sin(mesh.userData.floatOffset) * 0.18;
      });

      group.position.x = targetX * 1.2;
      group.position.y = -targetY * 1.2;

      renderer.render(scene, camera);
    };

    try {
      animate();
    } catch (err) {
      canvas.style.display = 'none';
    }
  };

  // 3D Contact Interactive Particle Vortex using Three.js
  const initContact3DAnimation = () => {
    const canvas = document.getElementById('contact-3d-canvas');
    const renderer = createSafeWebGLRenderer(canvas);
    if (!renderer) return;

    const container = canvas.parentElement;
    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 0.1, 1000);
    camera.position.z = 18;

    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.innerWidth < 768 ? 1 : 1.25));

    const particleCount = window.innerWidth < 768 ? 140 : 320;
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(particleCount * 3);
    const waveOffsets = new Float32Array(particleCount);
    const baseY = new Float32Array(particleCount);

    for (let i = 0; i < particleCount; i++) {
      const theta = (i / particleCount) * Math.PI * 16;
      const r = (i / particleCount) * 11 + 2.5;
      const y = (Math.random() - 0.5) * 4;

      positions[i * 3] = r * Math.cos(theta);
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = r * Math.sin(theta);

      baseY[i] = y;
      waveOffsets[i] = Math.random() * Math.PI * 2;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const pTex = (() => {
      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 16;
      const ctx = c.getContext('2d');
      const grad = ctx.createRadialGradient(8, 8, 0, 8, 8, 8);
      grad.addColorStop(0, 'rgba(255, 77, 90, 0.9)');
      grad.addColorStop(0.3, 'rgba(141, 10, 16, 0.55)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 16, 16);
      return new THREE.CanvasTexture(c);
    })();

    const material = new THREE.PointsMaterial({
      size: 0.45,
      map: pTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    const particles = new THREE.Points(geometry, material);
    scene.add(particles);

    let mouseX = 0, mouseY = 0;
    let targetX = 0, targetY = 0;

    window.addEventListener('pointermove', (e) => {
      mouseX = (e.clientX - window.innerWidth / 2) * 0.005;
      mouseY = (e.clientY - window.innerHeight / 2) * 0.005;
    }, { passive: true });

    const handleResize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.innerWidth < 768 ? 1 : 1.25));
      renderer.setSize(w, h, false);
    };
    window.addEventListener('resize', handleResize, { passive: true });

    let clock = 0;
    let isVisible = true;
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      if (isVisible) requestAnimationFrame(animate);
    }, { threshold: 0.01 });
    visibilityObserver.observe(canvas);

    const animate = () => {
      if (!isVisible) return;
      requestAnimationFrame(animate);
      clock += 0.005;

      const pos = geometry.attributes.position.array;
      for (let i = 0; i < particleCount; i++) {
        pos[i * 3 + 1] = baseY[i] + Math.sin(clock + waveOffsets[i]) * 0.18;
      }
      geometry.attributes.position.needsUpdate = true;

      particles.rotation.y += 0.0008;

      targetX += (mouseX - targetX) * 0.05;
      targetY += (mouseY - targetY) * 0.05;

      particles.position.x = targetX * 2.5;
      particles.position.y = -targetY * 2.5;

      renderer.render(scene, camera);
    };

    try {
      animate();
    } catch (err) {
      canvas.style.display = 'none';
    }
  };

  // Optional WebGL scenes are downloaded only after load and skipped on mobile/save-data devices.
  const sceneInitializers = [
    ['hero-3d-canvas', initHero3DAnimation],
    ['services-3d-canvas', initServices3DAnimation],
    ['contact-3d-canvas', initContact3DAnimation]
  ].filter(([canvasId]) => document.getElementById(canvasId));
  const disableWebGL = matchMedia('(max-width: 820px), (prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData;
  const markScenesAsFallback = () => sceneInitializers.forEach(([canvasId]) => {
    document.getElementById(canvasId)?.setAttribute('data-webgl-fallback', 'true');
  });
  const safeInitScene = (initScene, canvasId) => {
    try {
      initScene();
    } catch (error) {
      console.warn('[v0] Optional 3D scene disabled:', canvasId, error);
      document.getElementById(canvasId)?.setAttribute('data-webgl-fallback', 'true');
    }
  };
  if (sceneInitializers.length && disableWebGL) {
    markScenesAsFallback();
  } else if (sceneInitializers.length) {
    const loadScenes = () => {
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
      script.async = true;
      script.onload = () => sceneInitializers.forEach(([canvasId, initScene]) => safeInitScene(initScene, canvasId));
      script.onerror = markScenesAsFallback;
      document.head.append(script);
    };
    const scheduleScenes = () => {
      if ('requestIdleCallback' in window) requestIdleCallback(loadScenes, { timeout: 1800 });
      else setTimeout(loadScenes, 600);
    };
    if (document.readyState === 'complete') scheduleScenes();
    else window.addEventListener('load', scheduleScenes, { once: true });
  }

  // Sync live availability indicator with Command Center owner settings
  fetch('/api/availability')
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!data?.label) return;
      const topAv = document.getElementById('topAvailability');
      if (topAv) topAv.textContent = String(data.label).toUpperCase();
      document.querySelectorAll('.availability-badge').forEach((badge) => {
        const dot = badge.querySelector('.pulse-dot');
        badge.textContent = '';
        if (dot) badge.appendChild(dot);
        badge.append(` ${String(data.label).toUpperCase()}`);
      });
    })
    .catch(() => {});
});

