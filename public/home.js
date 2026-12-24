(() => {
  const panel = document.querySelector('#projects');
  const closeProjects = document.querySelector('#close-projects');
  const reopen = document.querySelector('#reopen');

  document.querySelector('#year').textContent = new Date().getFullYear();

  const scene = document.querySelector('.desktop');
  let leaving = 0;
  function setOpen(open) {
    clearTimeout(leaving);
    panel.classList.toggle('leaving', !open);
    panel.inert = !open;
    scene.classList.toggle('projects-open', open);
    if (open) panel.hidden = false;
    else leaving = setTimeout(() => { panel.hidden = true; }, 240);
    reopen.hidden = open;
    reopen.setAttribute('aria-expanded', String(open));
    panel.dispatchEvent(new CustomEvent(open ? 'projects-open' : 'projects-close'));
    (open ? closeProjects : reopen).focus({preventScroll: true});
  }

  closeProjects.addEventListener('click', () => setOpen(false));
  reopen.addEventListener('click', () => setOpen(true));
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || panel.hidden || panel.inert) return;
    setOpen(false);
  });
})();
