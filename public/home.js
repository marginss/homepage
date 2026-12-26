(() => {
  const panel = document.querySelector('#projects');
  const closeProjects = document.querySelector('#close-projects');
  const reopen = document.querySelector('#reopen');

  document.querySelector('#year').textContent = new Date().getFullYear();

  const scene = document.querySelector('.desktop');
  let leaving = 0;
  function setOpen(open, quiet = false) {
    clearTimeout(leaving);
    panel.classList.toggle('leaving', !open);
    panel.inert = !open;
    scene.classList.toggle('projects-open', open);
    if (open) panel.hidden = false;
    else leaving = setTimeout(() => { panel.hidden = true; }, 240);
    reopen.hidden = open;
    reopen.setAttribute('aria-expanded', String(open));
    panel.dispatchEvent(new CustomEvent(open ? 'projects-open' : 'projects-close'));
    (open ? closeProjects : reopen).focus({preventScroll: true, ...(quiet && {focusVisible: false})});
  }

  closeProjects.addEventListener('click', () => setOpen(false));
  reopen.addEventListener('click', () => setOpen(true));

  // Scrolling down anywhere opens the projects and scrolling up closes them.
  // Touch screens use the buttons, so that swipes belong to the grass and sky.
  // The first movement counts, however small it is.
  const isOpen = () => !panel.hidden && !panel.inert;
  const grid = target => target.closest?.('.project-list[data-view="grid"] .project-stage');
  let turned = -Infinity, scrolled = -Infinity;
  function turn(down, sure) {
    if (down === isOpen()) return;
    // Trackpads can bounce back a little at the end of a gesture. Ignore that,
    // but follow a clear scroll the other way at once.
    const now = performance.now();
    if (!sure && now - turned < 500) return;
    turned = now;
    setOpen(down, true);
  }
  document.addEventListener('wheel', event => {
    if (event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    // The grid scrolls first. Only a new gesture at its top closes it.
    const list = grid(event.target), now = performance.now();
    const busy = list && (list.scrollTop > 0 || now - scrolled < 400);
    if (busy) { scrolled = now; return; }
    turn(event.deltaY > 0, event.deltaMode > 0 || Math.abs(event.deltaY) >= 40);
  }, {passive: true});

  document.addEventListener('keydown', event => {
    const plain = !event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey;
    if (plain && !isOpen() && (event.key === 'ArrowDown' || event.key === 'PageDown') || plain && isOpen() && event.key === 'PageUp') {
      event.preventDefault();
      setOpen(!isOpen());
      return;
    }
    if (event.key !== 'Escape' || event.defaultPrevented || panel.hidden || panel.inert) return;
    setOpen(false);
  });
})();
