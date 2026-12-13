// Native scrolling, one-shot reveals, and a lightweight cover parallax.
// Content stays visible if scripting or motion support is unavailable.
export function initInvitationMotion() {
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const root = document.documentElement;
  const cover = document.querySelector('.cover');
  const nav = document.querySelector('.section-nav');
  const selectors = [
    '.section > .section-kicker', '.section > h2', '.section > .section-description',
    '.reveal > .section-kicker', '.reveal > h2', '.flower-mark', '#invitation-copy p', '#family-list p',
    '.vow-section .reveal > *', '.wedding-date', '.calendar-heading', '.calendar', '.countdown',
    '.countdown-caption', '#calendar-button', '.gallery-filters', '.gallery-grid button', '.gallery-empty',
    '.venue-heading', '.venue-live-map', '.map-links', '.transport-list details',
    '.guest-photo-intro', '.guest-photo-illustration', '.guest-photo-notice', '.photo-pick-actions',
    '.rsvp-section > .button', '.closing-section .reveal > *'
  ].join(',');
  const seen = new WeakSet();
  let observer;
  let frame = 0;
  let destroyed = false;

  function reveal(element, immediate = false) {
    if (immediate) element.classList.add('motion-instant');
    element.classList.remove('motion-pending');
    observer?.unobserve(element);
  }

  function updateScroll() {
    frame = 0;
    if (destroyed) return;
    const distance = Math.max(1, root.scrollHeight - innerHeight);
    nav?.style.setProperty('--reading-progress', String(Math.min(1, Math.max(0, scrollY / distance))));
    if (!cover || media.matches) return;
    const bounds = cover.getBoundingClientRect();
    if (bounds.bottom < 0) return;
    const progress = Math.min(1, Math.max(0, -bounds.top / bounds.height));
    cover.style.setProperty('--cover-shift', `${(progress * 54).toFixed(2)}px`);
    cover.style.setProperty('--cover-text-shift', `${(progress * 22).toFixed(2)}px`);
    cover.style.setProperty('--cover-text-opacity', String(1 - progress * .62));
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(updateScroll); }

  function refresh() {
    document.querySelectorAll(selectors).forEach((element, index) => {
      if (seen.has(element)) return;
      seen.add(element);
      element.classList.add('motion-item');
      element.style.setProperty('--reveal-delay', `${element.matches('.gallery-grid button') ? index % 3 * 65 : 0}ms`);
      if (!observer || media.matches || element.getBoundingClientRect().top < innerHeight * .88) return;
      element.classList.add('motion-pending');
      observer.observe(element);
    });
    revealHash();
    schedule();
  }

  function revealHash() {
    const target = document.getElementById(location.hash.slice(1));
    target?.querySelectorAll('.motion-pending').forEach(element => reveal(element, true));
  }
  function focusReveal(event) {
    const target = event.target.closest?.('.motion-pending');
    if (target) reveal(target, true);
  }
  function changeMotion() {
    if (!media.matches) { schedule(); return; }
    document.querySelectorAll('.motion-pending').forEach(element => reveal(element, true));
    cover?.style.setProperty('--cover-shift', '0px');
    cover?.style.setProperty('--cover-text-shift', '0px');
    cover?.style.setProperty('--cover-text-opacity', '1');
  }

  if ('IntersectionObserver' in window && !media.matches) {
    observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) reveal(entry.target);
    }), { threshold: 0, rootMargin: '0px 0px -9% 0px' });
  }
  const links = [...document.querySelectorAll('.section-nav a')];
  let sectionObserver;
  if ('IntersectionObserver' in window) {
    sectionObserver = new IntersectionObserver(entries => {
      const current = entries.find(entry => entry.isIntersecting);
      if (!current) return;
      links.forEach(link => {
        if (link.hash === `#${current.target.id}`) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    }, { rootMargin: '-12% 0px -65% 0px', threshold: 0 });
    links.forEach(link => { const target = document.getElementById(link.hash.slice(1)); if (target) sectionObserver.observe(target); });
  }
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.addEventListener('pageshow', schedule);
  window.addEventListener('hashchange', revealHash);
  document.addEventListener('focusin', focusReveal);
  media.addEventListener?.('change', changeMotion);
  refresh();
  return {
    refresh,
    destroy() {
      destroyed = true;
      observer?.disconnect();
      sectionObserver?.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('pageshow', schedule);
      window.removeEventListener('hashchange', revealHash);
      document.removeEventListener('focusin', focusReveal);
      media.removeEventListener?.('change', changeMotion);
      document.querySelectorAll('.motion-pending').forEach(element => reveal(element, true));
    }
  };
}
