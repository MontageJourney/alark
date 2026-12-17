(() => {
  document.documentElement.classList.add('js');

  const header = document.querySelector('.site-header');
  const progress = document.querySelector('.scroll-progress');
  const menuToggle = document.querySelector('.menu-toggle');
  const mobileMenu = document.getElementById('mobile-menu');

  function updateScroll() {
    const root = document.documentElement;
    const max = root.scrollHeight - root.clientHeight;
    const ratio = max > 0 ? Math.min(1, Math.max(0, root.scrollTop / max)) : 0;
    if (progress) progress.style.transform = `scaleX(${ratio})`;
    if (header) header.classList.toggle('is-scrolled', root.scrollTop > 8);
  }

  let scrollQueued = false;
  window.addEventListener('scroll', () => {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(() => {
      scrollQueued = false;
      updateScroll();
    });
  }, { passive: true });
  updateScroll();

  function setMenu(open) {
    if (!menuToggle || !mobileMenu) return;
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? '关闭导航菜单' : '打开导航菜单');
    mobileMenu.hidden = !open;
  }

  if (menuToggle && mobileMenu) {
    menuToggle.addEventListener('click', () => {
      setMenu(menuToggle.getAttribute('aria-expanded') !== 'true');
    });
    mobileMenu.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => setMenu(false)));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && menuToggle.getAttribute('aria-expanded') === 'true') {
        setMenu(false);
        menuToggle.focus();
      }
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 950) setMenu(false);
    });
  }

  const reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    reveals.forEach((el) => observer.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('is-visible'));
  }


  const demoVideo = document.getElementById('demo-video');
  const demoShell = document.getElementById('demo-video-shell');
  if (demoVideo && demoShell) {
    const demoSource = demoVideo.querySelector('source');
    const portraitQuery = window.matchMedia('(max-width: 900px) and (orientation: portrait)');
    const variants = {
      landscape: {
        src: '/assets/media/alark-demo-1080p60.mp4',
        poster: '/assets/images/video-poster.webp',
        width: 1920,
        height: 1080
      },
      portrait: {
        src: '/assets/media/alark-demo-portrait-1080x1920.mp4',
        poster: '/assets/images/video-poster-portrait.webp',
        width: 1080,
        height: 1920
      }
    };
    let currentOrientation = '';

    const applyOrientation = () => {
      const next = portraitQuery.matches ? 'portrait' : 'landscape';
      if (next === currentOrientation) return;

      const resumeTime = currentOrientation ? demoVideo.currentTime : 0;
      const wasPlaying = currentOrientation ? !demoVideo.paused : false;
      const variant = variants[next];

      currentOrientation = next;
      demoShell.dataset.orientation = next;
      demoVideo.pause();
      if (demoSource) demoSource.src = variant.src;
      demoVideo.poster = variant.poster;
      demoVideo.setAttribute('width', String(variant.width));
      demoVideo.setAttribute('height', String(variant.height));
      demoVideo.load();

      if (resumeTime > 0 || wasPlaying) {
        const restore = () => {
          if (resumeTime > 0) {
            try {
              demoVideo.currentTime = Math.min(resumeTime, Math.max(0, demoVideo.duration - 0.1));
            } catch (_) {}
          }
          if (wasPlaying) demoVideo.play().catch(() => {});
        };
        demoVideo.addEventListener('loadedmetadata', restore, { once: true });
      }
    };

    applyOrientation();
    if (portraitQuery.addEventListener) portraitQuery.addEventListener('change', applyOrientation);
    else if (portraitQuery.addListener) portraitQuery.addListener(applyOrientation);
  }

  const lightbox = document.getElementById('lightbox');
  const lightboxImage = document.getElementById('lightbox-image');
  const lightboxCaption = document.getElementById('lightbox-caption');
  const lightboxClose = lightbox ? lightbox.querySelector('.lightbox-close') : null;

  if (lightbox && lightboxImage && lightboxCaption) {
    document.querySelectorAll('[data-lightbox]').forEach((button) => {
      button.addEventListener('click', () => {
        const path = button.getAttribute('data-lightbox');
        if (!path) return;
        if (typeof lightbox.showModal !== 'function') {
          window.open(path, '_blank', 'noopener');
          return;
        }
        lightboxImage.src = path;
        lightboxImage.alt = button.getAttribute('aria-label') || 'Alark 界面截图';
        lightboxCaption.textContent = button.getAttribute('data-caption') || '';
        lightbox.showModal();
        document.documentElement.classList.add('modal-open');
      });
    });
    lightbox.addEventListener('close', () => {
      document.documentElement.classList.remove('modal-open');
      lightboxImage.src = '';
    });
    lightbox.addEventListener('click', (event) => {
      if (event.target === lightbox) lightbox.close();
    });
    if (lightboxClose) lightboxClose.addEventListener('click', () => lightbox.close());
  }
})();
