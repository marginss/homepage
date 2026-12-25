(() => {
  'use strict';
  const downloadable = item => item.download && /^(previews\/|data:image\/)/i.test(item.image);
  function valid(item) {
    if (!item || typeof item.title !== 'string' || !item.title.trim()) return false;
    if (downloadable(item)) return true;
    try { return /^https?:$/.test(new URL(item.url).protocol); }
    catch { return false; }
  }
  const catalog = projects.filter(valid);
  const count = catalog.length;
  if (!count) return;

  const panel = document.querySelector('#projects');
  const gallery = panel.querySelector('.project-list');
  const picker = panel.querySelector('.view-switch');
  const stage = gallery.querySelector('.project-stage');
  const dock = gallery.querySelector('.project-dock');
  const dockPrev = dock.querySelector('.dock-prev');
  const dockNext = dock.querySelector('.dock-next');
  const status = gallery.querySelector('.project-status');
  const template = gallery.querySelector('#project-card');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const palette = ['#89bacf','#b090ff','#539be4','#f4ac78','#eabc43','#69d9a8'];
  const wrap = i => (i % count + count) % count;
  const clamp = (x, min, max) => Math.min(max, Math.max(min, x));

  const seeds = [
    { x: -18, y: -6, rz: -3.2 },
    { x: 26, y: 10, rz: 4.0 },
    { x: -24, y: 18, rz: -4.8 },
    { x: 22, y: 24, rz: 3.2 },
    { x: -16, y: 30, rz: -2.4 }
  ];

  function cover(box, item, src = item.image || item.thumbnail) {
    box.dataset.initial = Array.from(item.title.trim())[0].toUpperCase();
    if (item.video) {
      const video = document.createElement('video');
      // The still loads once the page is ready and the clip on first play.
      const small = item.videoSmall && innerWidth * devicePixelRatio < 1300;
      video.dataset.src = small ? item.videoSmall : item.video;
      if (src) {
        if (document.readyState === 'complete') video.poster = src;
        else addEventListener('load', () => { video.poster = src; }, {once: true});
      }
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = 'none';
      video.setAttribute('muted', '');
      video.setAttribute('playsinline', '');
      video.setAttribute('loop', '');
      video.draggable = false;
      video.addEventListener('error', () => {
        video.remove();
        if (src) cover(box, Object.assign({}, item, {video: ''}), src);
      }, {once: true});
      box.append(video);
      return video;
    }
    if (!src) return null;
    const image = new Image();
    image.alt = '';
    image.draggable = false;
    image.decoding = 'async';
    image.loading = 'lazy';
    image.fetchPriority = 'low';
    image.addEventListener('error', () => image.remove(), {once: true});
    image.src = src;
    box.classList.toggle('fit', item.fit === 'contain' || !!downloadable(item));
    box.classList.toggle('artwork', !!downloadable(item));
    box.append(image);
    return null;
  }

  const cards = catalog.map((item, index) => {
    const card = template.content.firstElementChild.cloneNode(true);
    const info = card.querySelector('.project-info');
    const link = card.querySelector('.visit:not(.visit-secondary)');
    const repoLink = card.querySelector('.visit-secondary');
    const choose = card.querySelector('.select-project');
    const stars = card.querySelector('.stars');
    const tone = /^#[\da-f]{6}$/i.test(item.accent) ? item.accent : palette[index % palette.length];
    card.style.setProperty('--tone', tone);
    card.querySelector('h3').textContent = item.title;
    for (const [selector, value] of [['.subtitle', item.category], ['.description', item.description], ['.note', item.note]]) {
      const row = card.querySelector(selector);
      if (value) row.textContent = value;
      else row.remove();
    }
    if (Number.isSafeInteger(item.stars) && item.stars >= 0) {
      stars.append(item.stars.toLocaleString('en'));
      stars.title = item.stars + ' GitHub stars';
      stars.setAttribute('aria-label', stars.title);
    } else stars.remove();
    const video = cover(card.querySelector('.project-art'), item);
    if (downloadable(item)) {
      link.href = item.image;
      link.download = item.download;
      link.removeAttribute('target');
      link.querySelector('span').textContent = 'Save artwork';
      link.querySelector('path').setAttribute('d', 'M8 1v9M4 6l4 4 4-4M2 12v2h12v-2');
    } else link.href = item.url;
    link.setAttribute('aria-label', link.textContent.trim() + ' · ' + item.title);
    let hasGithub = false;
    if (typeof item.github === 'string') {
      try { hasGithub = /^https?:$/.test(new URL(item.github).protocol); } catch {}
    }
    if (hasGithub) {
      repoLink.href = item.github;
      repoLink.setAttribute('aria-label', 'GitHub · ' + item.title);
    } else repoLink.remove();
    choose.setAttribute('aria-label', 'Show ' + item.title + ' in stack');
    choose.addEventListener('click', event => {
      event.stopPropagation();
      if (grid) switchView(false, index);
      else select(index);
    });
    card.addEventListener('click', event => {
      if (grid || index === selected) return;
      event.preventDefault();
      select(index);
    });
    stage.append(card);

    return {card, info, link, choose, video, pose: null};
  });

  // The close button lines up with the card, whatever size it ends up with.
  new ResizeObserver(() => {
    if (cards[0].card.offsetWidth) panel.style.setProperty('--card', cards[0].card.offsetWidth + 'px');
  }).observe(cards[0].card);

  let selected = 0, grid = false, drag = null;
  let blockClick = false;

  function syncVideos() {
    const allowed = !panel.hidden && !panel.inert && !document.hidden && !reduce.matches &&
      !navigator.connection?.saveData;
    cards.forEach(({video}, i) => {
      if (!video) return;
      const active = allowed && (grid || i === selected);
      if (active) {
        if (!video.src) video.src = video.dataset.src;
        video.play().catch(() => {});
      }
      else video.pause();
    });
  }

  panel.querySelector('.empty').hidden = true;
  gallery.hidden = false;
  picker.hidden = count < 2;
  dock.hidden = count < 2;
  panel.addEventListener('projects-open', syncVideos);
  panel.addEventListener('projects-close', syncVideos);
  document.addEventListener('visibilitychange', syncVideos);
  reduce.addEventListener('change', syncVideos);
  if (count < 2) {
    cards[0].card.setAttribute('data-front', '');
    syncVideos();
    return;
  }

  const half = Math.floor(count / 2);
  function slot(i, active) {
    let rel = i - active;
    if (rel > half) rel -= count;
    if (rel < -half) rel += count;
    return rel;
  }

  function metrics() {
    const cw = cards[0].card.offsetWidth || 460;
    const sw = stage.clientWidth || 1000;
    const sh = stage.clientHeight || 560;
    const k = cw / 460;
    const maxSpread = Math.max(24, (sw - cw * 0.88) / 6.3);
    const spreadX = Math.min(90 * k, maxSpread);
    const kX = spreadX / 90;
    const kY = Math.min(k, sh / 560);
    return { cw, spreadX, kX, kY };
  }

  function pose(i, active, m = metrics()) {
    const rel = slot(i, active);
    const d = Math.abs(rel);
    const s = seeds[(i * 7 + active * 11) % seeds.length];
    let tx, ty, tz, rx, ry, rz, scale, sat, z;

    if (rel === 0) {
      tx = 0;
      ty = s.y * 0.15 * m.kY;
      tz = 0;
      rx = s.y * 0.08;
      ry = s.x * 0.08;
      rz = s.rz * 0.4;
      scale = 1;
      sat = 1;
      z = 100;
    } else if (count > 2 && count % 2 === 0 && d === count / 2) {
      tx = s.x * 0.4 * m.kX;
      ty = (s.y * 0.6 + 24 * d) * m.kY;
      tz = -55 * d;
      rx = s.y * 0.05;
      ry = s.x * 0.05;
      rz = (active % 2 === 0 ? 1 : -1) * Math.abs(s.rz) * 0.4;
      scale = 1 - Math.min(d * 0.055, 0.2);
      sat = Math.max(0.9 - d * 0.08, 0.6);
      z = 20 - d;
    } else if (rel > 0) {
      tx = s.x * 0.8 * m.kX + m.spreadX * rel;
      ty = (s.y * 0.8 + 26 * rel) * m.kY;
      tz = -40 * rel;
      rx = 2 * rel + s.y * 0.05;
      ry = -3 * rel + s.x * 0.05;
      rz = Math.abs(s.rz) + 2 * rel;
      scale = 1 - Math.min(rel * 0.05, 0.18);
      sat = Math.max(0.92 - rel * 0.06, 0.7);
      z = 40 - rel;
    } else {
      tx = s.x * 0.8 * m.kX - m.spreadX * d;
      ty = (s.y * 0.8 + 22 * d) * m.kY;
      tz = -50 * d;
      rx = -2.5 * d + s.y * 0.05;
      ry = 4 * d + s.x * 0.05;
      rz = -Math.abs(s.rz) - 1.8 * d;
      scale = 1 - Math.min(d * 0.06, 0.2);
      sat = Math.max(0.9 - d * 0.08, 0.65);
      z = 20 - d;
    }

    const alpha = d >= 4 ? 0 : 1;
    return [tx, ty, tz, rx, ry, rz, scale, alpha, sat, z];
  }

  function place(slide, p) {
    const [tx, ty, tz, rx, ry, rz, scale, alpha, sat, z] = p;
    const style = slide.card.style;
    style.setProperty('--tx', tx.toFixed(2) + 'px');
    style.setProperty('--ty', ty.toFixed(2) + 'px');
    style.setProperty('--tz', tz.toFixed(2) + 'px');
    style.setProperty('--rx', rx.toFixed(2) + 'deg');
    style.setProperty('--ry', ry.toFixed(2) + 'deg');
    style.setProperty('--rz', rz.toFixed(2) + 'deg');
    style.setProperty('--scale', String(scale));
    style.setProperty('--alpha', String(alpha));
    style.setProperty('--sat', String(sat));
    style.setProperty('--stack', String(z));
    slide.pose = p;
  }

  function mark(index) {
    const moveFocus = stage.contains(document.activeElement);
    selected = wrap(index);
    cards.forEach(({card, info, choose}, i) => {
      const distance = Math.abs(slot(i, selected));
      const outside = !grid && distance >= 4;
      card.toggleAttribute('data-front', !grid && distance === 0);
      card.inert = outside;
      info.inert = !grid && distance > 0;
      choose.hidden = outside || (!grid && distance === 0);
      choose.tabIndex = grid ? 0 : -1;
    });
    if (grid) stage.removeAttribute('aria-roledescription');
    else stage.setAttribute('aria-roledescription', 'carousel');
    if (moveFocus) cards[selected].link.focus({preventScroll: true});
    status.textContent = grid
      ? count + ' projects'
      : catalog[selected].title + ', ' + (selected + 1) + ' of ' + count;
    syncVideos();
  }

  function layout(index, instant = false) {
    mark(index);
    if (grid) return;
    if (instant || reduce.matches || panel.hidden) {
      stage.classList.add('instant');
      const m = metrics();
      cards.forEach((slide, i) => place(slide, pose(i, selected, m)));
      void stage.offsetWidth;
      stage.classList.remove('instant');
      return;
    }
    const m = metrics();
    cards.forEach((slide, i) => place(slide, pose(i, selected, m)));
  }

  function snap() {
    drag = null;
    stage.classList.remove('dragging');
    for (const {card} of cards) card.getAnimations().forEach(a => a.cancel());
    if (!grid) layout(selected, true);
  }

  function select(index) {
    if (grid || drag) return;
    for (const {card} of cards) card.getAnimations().forEach(a => a.cancel());
    layout(index, false);
  }
  const step = direction => select(wrap(selected + direction));

  function switchView(toGrid, index = selected) {
    if (grid === toGrid || drag) return;
    const before = cards.map(({card}) => ({
      box: card.getBoundingClientRect(),
      alpha: Number(getComputedStyle(card).opacity)
    }));
    snap();
    grid = toGrid;
    stage.classList.add('instant');
    gallery.dataset.view = grid ? 'grid' : 'stack';
    for (const button of picker.children) {
      button.setAttribute('aria-pressed', String(button.dataset.view === gallery.dataset.view));
    }
    mark(index);
    if (grid) {
      for (const slide of cards) {
        for (const prop of ['--tx','--ty','--tz','--rx','--ry','--rz','--scale','--alpha','--sat','--stack']) {
          slide.card.style.removeProperty(prop);
        }
        slide.pose = null;
      }
    } else {
      const m = metrics();
      cards.forEach((slide, i) => place(slide, pose(i, selected, m)));
    }
    stage.scrollTop = 0;
    if (grid) {
      const active = cards[selected].card;
      if (active.offsetTop + active.offsetHeight > stage.clientHeight) {
        stage.scrollTop = active.offsetTop - 20;
      }
    }
    void stage.offsetWidth;
    stage.classList.remove('instant');
    if (reduce.matches) return;

    const after = cards.map(({card}) => ({
      box: card.getBoundingClientRect(),
      transform: getComputedStyle(card).transform,
      alpha: Number(getComputedStyle(card).opacity)
    }));
    const bounds = stage.getBoundingClientRect();
    cards.forEach(({card}, i) => {
      const prev = before[i], dest = after[i];
      const origin = grid ? dest.box : prev.box;
      if (!dest.box.width || !dest.box.height) return;
      if (origin.top > bounds.bottom || origin.bottom < bounds.top) return;
      const dx = prev.box.x - dest.box.x + (prev.box.width - dest.box.width) / 2;
      const dy = prev.box.y - dest.box.y + (prev.box.height - dest.box.height) / 2;
      const shift = 'translate(' + dx + 'px,' + dy + 'px) scale(' + (prev.box.width / dest.box.width) + ',' + (prev.box.height / dest.box.height) + ')';
      const target = dest.transform === 'none' ? '' : ' ' + dest.transform;
      card.animate([
        { transform: shift + target, opacity: prev.alpha },
        { transform: dest.transform, opacity: dest.alpha }
      ], { duration: 440, easing: 'cubic-bezier(.22,.74,.15,1)' });
    });
  }

  picker.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) switchView(button.dataset.view === 'grid');
  });
  dockPrev.addEventListener('click', () => step(-1));
  dockNext.addEventListener('click', () => step(1));

  document.addEventListener('keydown', event => {
    if (panel.hidden || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
        event.target.closest('input,textarea,[contenteditable],.social')) return;
    if (grid) {
      const current = cards.findIndex(({card}) => card.contains(event.target));
      const columns = getComputedStyle(stage).gridTemplateColumns.split(' ').length;
      const delta = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-columns, ArrowDown:columns}[event.key];
      if (!delta && event.key !== 'Home' && event.key !== 'End') return;
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 :
        clamp((current < 0 ? selected : current) + delta, 0, count - 1);
      cards[index].link.focus();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') step(-1);
    else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') step(1);
    else if (event.key === 'Home') select(0);
    else if (event.key === 'End') select(count - 1);
    else return;
    event.preventDefault();
  });

  stage.addEventListener('pointerdown', event => {
    blockClick = false;
    if (grid || !event.isPrimary || event.button !== 0 || drag) return;
    for (const {card} of cards) card.getAnimations().forEach(a => a.cancel());
    const m = metrics();
    drag = {
      id: event.pointerId,
      start: event.clientX,
      y: event.clientY,
      last: event.clientX,
      time: event.timeStamp,
      moving: false,
      speed: 0,
      metrics: m,
      origin: cards.map((slide, i) => slide.pose ? slide.pose.slice() : pose(i, selected, m))
    };
    const host = event.target.closest('a,button') || stage;
    host.setPointerCapture(event.pointerId);
  });

  stage.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.start;
    if (!drag.moving) {
      const dy = event.clientY - drag.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
      if (Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
      drag.moving = blockClick = true;
      stage.classList.add('dragging');
    }
    const dt = Math.max(2, event.timeStamp - drag.time);
    const speed = 1000 * (event.clientX - drag.last) / dt;
    drag.speed += (speed - drag.speed) * (1 - Math.exp(-dt / 28));
    drag.time = event.timeStamp;
    drag.last = event.clientX;

    const cw = drag.metrics.cw;
    const fraction = Math.abs(dx) / cw;
    const direction = Math.sign(dx);
    const neighbor = wrap(selected - direction);
    const progress = Math.min(1, fraction / 0.68);

    cards.forEach((slide, i) => {
      const from = drag.origin[i];
      if (i === selected) {
        const p = from.slice();
        p[0] += direction * cw * (Math.min(0.62, fraction) + 0.18 * Math.max(0, fraction - 0.62));
        p[5] += direction * progress * 9;
        place(slide, p);
      } else {
        const to = pose(i, neighbor, drag.metrics);
        const p = from.map((x, k) => k === 9 ? from[9] : x + (to[k] - x) * progress);
        place(slide, p);
      }
    });
  });

  function release(event) {
    if (drag?.id !== event.pointerId) return;
    const gesture = drag;
    drag = null;
    if (!gesture.moving) {
      stage.classList.remove('dragging');
      return;
    }
    void stage.offsetWidth;
    stage.classList.remove('dragging');
    if (event.type !== 'pointerup') {
      layout(selected, false);
      return;
    }
    const dx = gesture.last - gesture.start;
    const speed = event.timeStamp - gesture.time > 90 ? 0 : gesture.speed;
    const flick = Math.abs(speed) > 480 && Math.abs(dx) > 12;
    const advance = flick ? speed * dx > 0 : Math.abs(dx) >= 0.25 * gesture.metrics.cw;
    const index = advance ? wrap(selected - Math.sign(dx)) : selected;
    layout(index, false);
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) {
    stage.addEventListener(type, release);
  }
  stage.addEventListener('dragstart', event => event.preventDefault());
  stage.addEventListener('click', event => {
    if (event.detail && blockClick) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  let wheelAcc = 0;
  let lastWheelAt = -Infinity;
  let lastSwapAt = -Infinity;
  let lastWheelDir = 0;
  let lastSwapDir = 0;
  stage.addEventListener('wheel', event => {
    if (grid || drag || event.ctrlKey) return;
    const unit = event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? 240 : 1;
    // Vertical scrolling opens and closes the projects, see home.js.
    if (Math.abs(event.deltaY) >= Math.abs(event.deltaX)) return;
    const delta = event.deltaX * unit;
    if (!delta) return;
    event.preventDefault();

    const now = performance.now();
    const dir = Math.sign(delta);
    if (now - lastWheelAt > 60 || (lastWheelDir && dir !== lastWheelDir)) {
      wheelAcc = 0;
    }
    lastWheelAt = now;
    lastWheelDir = dir;
    wheelAcc += delta;

    if (Math.abs(wheelAcc) >= 60) {
      const cooldown = dir === lastSwapDir ? 250 : 120;
      if (now - lastSwapAt > cooldown) {
        step(dir);
        lastSwapAt = now;
        lastSwapDir = dir;
      }
      wheelAcc = 0;
    }
  }, { passive: false });

  layout(0, true);
  panel.addEventListener('projects-open', snap);
  reduce.addEventListener('change', snap);
  new ResizeObserver(snap).observe(stage);
})();
