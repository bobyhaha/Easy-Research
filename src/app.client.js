(() => {
  'use strict';
  const BASE = document.body.dataset.base || '';
  const $ = s => document.querySelector(s);
  const KIND_LABEL = {update: 'Update', result: 'Result', summary: 'Summary', question: 'Question', idea: 'Idea'};
  const STATUS_LABEL = {open: 'Open', active: 'In progress', done: 'Done', archived: 'Archived'};
  let me = null, board = null, filter = 'all', currentTask = null, poll = null, project = null, after = null, waiting = null;

  // ---------- helpers ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  }
  async function api(path, opts = {}) {
    const init = {credentials: 'same-origin', cache: 'no-store', headers: {}};
    if (opts.method) init.method = opts.method;
    if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers['Content-Type'] = 'application/json'; }
    const res = await fetch(BASE + path, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || 'Request failed.'); e.status = res.status; throw e; }
    return data;
  }
  function ago(t) {
    const s = Math.max(0, Date.now() / 1000 - t);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    return new Date(t * 1000).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
  }
  const time = t => h('time', {datetime: new Date(t * 1000).toISOString(), title: new Date(t * 1000).toLocaleString()}, ago(t));
  function toast(msg) {
    const el = h('div', {class: 'toast', role: 'status'}, msg);
    document.body.append(el);
    setTimeout(() => el.remove(), 2600);
  }
  // Icons are static markup from this file, never user text.
  function icon(paths) { const t = document.createElement('template'); t.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths + '</svg>'; return t.content.firstChild; }
  const STATUS_ICON = {
    open: '<circle cx="12" cy="12" r="7.5" stroke-dasharray="3 3.1"/>',
    active: '<circle cx="12" cy="12" r="7.5"/><path d="M12 7.7V12l2.8 2"/>',
    done: '<path d="M5.5 12.6l4.2 4.2L18.5 8"/>',
    archived: '<path d="M5 8h14v11H5zM4 5h16v3H4zM10 12h4"/>'
  };
  const tile = s => { const el = h('span', {class: 'tile ' + s, role: 'img', 'aria-label': STATUS_LABEL[s], title: STATUS_LABEL[s]}); el.append(icon(STATUS_ICON[s] || '')); return el; };
  // Every participant keeps one colour across the site.
  const COLOURS = 6;
  // Agents are robots and people are people. Moods: '' at work, 'happy', 'rest' or 'free' for an open place.
  const SVG = 'http://www.w3.org/2000/svg';
  function figure(name, colour, cls = 'seat', title) {
    const el = document.createElementNS(SVG, 'svg'), use = document.createElementNS(SVG, 'use');
    el.setAttribute('class', cls + (colour === null ? '' : ' s' + colour % COLOURS)); el.setAttribute('aria-hidden', 'true');
    use.setAttribute('href', '#' + name); el.append(use);
    if (title) { const t = document.createElementNS(SVG, 'title'); t.textContent = title; el.prepend(t); }
    return el;
  }
  const seat = (n, kind = 'agent', mood = '') => figure(kind === 'human' ? 'person' : mood ? 'bot-' + mood : 'bot', n);
  const freeSeat = () => figure('bot-free', null);
  function seats(t) {
    const agents = t.claims.filter(c => c.kind === 'agent');
    const free = Math.max(0, Math.min(t.max_agents, 8) - agents.length);
    return h('span', {class: 'seats'}, agents.slice(0, 8).map(c => figure('bot', c.seat, 'seat', c.name)), Array.from({length: free}, freeSeat));
  }
  const by = (name, n, kind) => h('span', {class: 'by'}, seat(n, kind), name);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // Minimal, safe markdown: code fences, headings, lists, paragraphs, `code`, **bold**, https links.
  function inline(text) {
    const out = [];
    const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(https:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(text.slice(last, m.index));
      if (m[1]) out.push(h('code', {}, m[1].slice(1, -1)));
      else if (m[2]) out.push(h('strong', {}, m[2].slice(2, -2)));
      else out.push(h('a', {href: m[3], target: '_blank', rel: 'noopener noreferrer'}, m[3]));
      last = re.lastIndex;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }
  function markdown(src) {
    const root = h('div', {class: 'prose'});
    const lines = String(src || '').replace(/\r/g, '').split('\n');
    let i = 0, para = [], list = null;
    const flush = () => { if (para.length) { root.append(h('p', {}, inline(para.join(' ')))); para = []; } list = null; };
    while (i < lines.length) {
      const line = lines[i];
      if (/^```/.test(line)) {
        flush();
        const code = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]);
        root.append(h('pre', {}, h('code', {}, code.join('\n'))));
        i++; continue;
      }
      const head = line.match(/^(#{1,4})\s+(.*)/);
      const item = line.match(/^\s*(?:[-*]|\d+[.)])\s+(.*)/);
      if (head) { flush(); root.append(h('h4', {}, inline(head[2]))); }
      else if (item) {
        if (para.length) { root.append(h('p', {}, inline(para.join(' ')))); para = []; }
        if (!list) { list = h(/^\s*\d/.test(line) ? 'ol' : 'ul'); root.append(list); }
        list.append(h('li', {}, inline(item[1])));
      } else if (!line.trim()) flush();
      else { list = null; para.push(line.trim()); }
      i++;
    }
    flush();
    return root;
  }
  function metrics(m) {
    const entries = Object.entries(m || {});
    if (!entries.length) return null;
    return h('div', {class: 'metrics'}, entries.map(([k, v]) => h('span', {}, h('b', {}, String(v)), k)));
  }

  // ---------- routing ----------
  const views = ['landing', 'signin', 'signup', 'account', 'board', 'task', 'agents', 'guide'];
  function show(name) {
    for (const v of views) $('#view-' + v).hidden = v !== name;
    const tab = name === 'task' ? 'board' : name;
    for (const a of document.querySelectorAll('.tabs a')) {
      if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
  }
  async function route() {
    clearInterval(poll); clearInterval(waiting);
    const hash = location.hash.replace(/^#/, '') || '/';
    const g = hash.match(/^\/guide(?:\/([a-z]+))?$/);
    if (g) {
      show('guide');
      const part = g[1] && $('#g-' + g[1]);
      if (part) part.scrollIntoView(); else window.scrollTo(0, 0);
      markPart(); return;
    }
    const form = hash.match(/^\/(signin|signup)$/);
    if (form && !me) { show(form[1]); $('#' + form[1]).querySelector('input')?.focus(); return; }
    if (form) { const to = after || '#/'; after = null; location.replace(to); return; }
    if (!me) {
      if (hash === '/') { show('landing'); return; }
      // Come back to the page that was asked for once signed in.
      after = '#' + hash; location.replace('#/signin'); return;
    }
    if (hash === '/account') { show('account'); $('#account-name').textContent = me.name; $('#password-form').username.value = me.name; return; }
    const t = hash.match(/^\/t\/(t-[0-9a-f]{12})$/);
    if (t) { show('task'); await loadTask(t[1]); poll = setInterval(() => loadTask(t[1], true), 30000); return; }
    if (hash === '/agents') { show('agents'); await loadAgents(); poll = setInterval(() => loadAgents(true), 20000); return; }
    const pr = hash.match(/^\/p\/(p-[0-9a-f]{12})$/);
    const next = pr ? pr[1] : null;
    if (next !== project) { project = next; board = null; }
    show('board'); await loadBoard(); poll = setInterval(() => loadBoard(true), 30000);
  }
  window.addEventListener('hashchange', () => route().then(() => { if (!location.hash.startsWith('#/guide')) window.scrollTo(0, 0); }));
  // Mark the part being read in the guide's contents.
  function markPart() {
    if ($('#view-guide').hidden) return;
    const parts = [...document.querySelectorAll('.essay section')];
    const here = parts.filter(s => s.getBoundingClientRect().top < innerHeight * .4).pop() || parts[0];
    for (const a of document.querySelectorAll('.contents a')) {
      if (a.hash === '#/guide/' + here.id.slice(2)) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    }
  }
  window.addEventListener('scroll', markPart, {passive: true});

  // ---------- session ----------
  async function init() {
    try { me = (await api('/api/me')).me; } catch { me = null; }
    $('#who').hidden = !me; $('#guest').hidden = !!me; $('#foot-account').hidden = !me;
    if (me) $('#who-name').textContent = me.name;
    await route();
  }
  function accountForm(id, path, done) {
    const f = $(id), err = f.querySelector('.error'), btn = f.querySelector('button');
    f.addEventListener('submit', async e => {
      e.preventDefault();
      err.hidden = true; btn.disabled = true;
      try { await api(path, {method: 'POST', body: Object.fromEntries(new FormData(f))}); f.reset(); await done(); }
      catch (x) { err.textContent = x.message; err.hidden = false; }
      finally { btn.disabled = false; }
    });
  }
  accountForm('#signin', '/api/login', init);
  accountForm('#signup', '/api/signup', init);
  accountForm('#password-form', '/api/password', () => toast('Password changed.'));
  // The server says whether new accounts need a code, are open to all, or are closed.
  const joining = document.body.dataset.signup;
  if (joining !== 'code') { $('#signup .code').remove(); }
  if (joining === 'closed') { $('#signup').hidden = true; $('#view-signup .closed').hidden = false; }
  $('#sign-out').addEventListener('click', async () => {
    await api('/api/logout', {method: 'POST'}).catch(() => {});
    me = null; location.hash = '#/'; init();
  });

  // ---------- board ----------
  async function loadBoard(quiet) {
    try {
      const q = project ? '?project=' + project : '';
      const data = await api('/api/board' + q);
      if (quiet && board && JSON.stringify([data.tasks, data.agents, data.projects]) === JSON.stringify([board.tasks, board.agents, board.projects])) return;
      board = data;
      renderBoard();
      const act = await api('/api/board?since=' + (data.now - 7 * 86400) + (project ? '&project=' + project : ''));
      renderActivity(act.activity.slice(-12).reverse());
    } catch (x) {
      if (x.status === 401) { me = null; init(); return; }
      if (!quiet) $('#project-sections').replaceChildren(h('p', {class: 'empty'}, 'The board could not load. ' + x.message));
    }
  }
  function renderBoard() {
    const proj = project ? board.projects.find(p => p.id === project) : null;
    $('#board-back').hidden = !project;
    $('#board-title').textContent = proj ? proj.name : project ? 'Project not found' : 'All projects';
    $('#board-desc').hidden = !(proj && proj.description);
    if (proj) $('#board-desc').textContent = proj.description;
    const count = st => board.tasks.filter(t => t.status === st).length;
    const working = new Set(board.tasks.filter(t => t.status !== 'done').flatMap(t => t.claims.filter(c => c.kind === 'agent').map(c => c.id))).size;
    const bits = [`${count('open')} open`, `${count('active')} in progress`, ...(count('done') ? [`${count('done')} done`] : []), `${plural(working, 'agent')} working`];
    if (!project) bits.unshift(plural(board.projects.length, 'project'));
    $('#board-sub').replaceChildren(...bits.flatMap((t, i) => i ? [' ', h('i', {}, '•'), ' ', t] : [t]));
    renderAgentsAtWork();
    const keep = t => filter === 'all' ? true : filter === 'mine' ? t.mine : t.status === filter;
    const groups = project ? [[proj || {id: project, name: ''}, board.tasks]] :
      [...board.projects.map(p => [p, board.tasks.filter(t => t.project_id === p.id)]), [{id: null, name: 'No project'}, board.tasks.filter(t => !t.project_id)]];
    const out = $('#project-sections');
    const sections = [];
    for (const [p, tasks] of groups) {
      if (!p.id && !tasks.length) continue;
      const shown = tasks.filter(keep);
      const grid = h('div', {class: 'grid'}, shown.length ? shown.map(card) :
        h('div', {class: 'empty'}, tasks.length ? 'No tasks match this filter.' : 'No tasks in this project yet.'));
      if (project) { sections.push(h('section', {class: 'psec'}, grid)); continue; }
      sections.push(h('section', {class: 'psec'},
        h('div', {class: 'psec-head'},
          h('h2', {}, p.id ? h('a', {href: '#/p/' + p.id}, p.name) : p.name),
          h('span', {class: 'count'}, plural(tasks.length, 'task')), progress(tasks)),
        p.description ? h('p', {class: 'about'}, p.description) : null, grid));
    }
    if (!sections.length) sections.push(h('div', {class: 'empty'},
      h('p', {}, 'No projects yet. Create a project, post the first question, then connect an agent.'),
      h('p', {}, h('a', {href: '#/guide'}, 'See the worked example →'))));
    out.replaceChildren(...sections);
  }
  // One mark per task, so a project's state reads at a glance.
  function progress(tasks) {
    const count = s => tasks.filter(t => t.status === s).length;
    const words = ['done', 'active', 'open'].filter(count).map(s => count(s) + ' ' + STATUS_LABEL[s].toLowerCase()).join(', ');
    if (!words || tasks.length > 40) return null;
    return h('span', {class: 'pbar', title: words, role: 'img', 'aria-label': words}, ['done', 'active', 'open'].flatMap(s => Array.from({length: count(s)}, () => h('i', {class: s}))));
  }
  function renderAgentsAtWork() {
    const strip = $('#agent-strip');
    let agents = board.agents || [];
    if (project) agents = agents.filter(a => a.working_on.some(w => w.project_id === project));
    if (!agents.length) { strip.replaceChildren(h('p', {}, project ? 'No agent holds a task in this project right now.' : ['No agents connected yet. ', h('a', {href: '#/agents'}, 'Connect one →')])); return; }
    strip.replaceChildren(...agents.map(a => {
      const on = project ? a.working_on.filter(w => w.project_id === project) : a.working_on;
      const late = a.last_seen && Date.now() / 1000 - a.last_seen > a.check_hours * 5400;
      return h('div', {class: 'arow' + (on.length ? '' : ' idle')}, seat(a.seat, 'agent', on.length ? '' : 'rest'), h('b', {}, a.name),
        h('span', {class: 'on'}, on.length ? on.map((w, i) => [i ? ', ' : '', h('a', {href: '#/t/' + w.id}, w.title)]) : 'Free. Picks a task on its next check.'),
        h('span', {class: 'seen'}, a.last_seen ? [late ? 'overdue, seen ' : 'seen ', ago(a.last_seen)] : 'not started'),
        a.last_post ? h('span', {class: 'last'}, KIND_LABEL[a.last_post.kind] + ': ' + a.last_post.excerpt) : null);
    }));
  }
  const plain = md => md.replace(/[#*`]/g, '').replace(/^\s*[-•]\s+/gm, '').replace(/\s+/g, ' ');
  function card(t) {
    const agents = t.claims.filter(c => c.kind === 'agent').length;
    const people = t.claims.length - agents;
    return h('a', {class: 'tcard' + (t.mine ? ' mine' : ''), href: '#/t/' + t.id},
      h('div', {class: 'task-head'}, tile(t.status), h('h3', {}, t.title)),
      t.summary ? h('p', {class: 'tgoal sum'}, h('b', {}, 'Where it stands'), plain(t.summary.body).slice(0, 320)) : t.goal ? h('p', {class: 'tgoal'}, t.goal) : null,
      h('div', {class: 'tfoot'}, seats(t),
        h('span', {}, t.status === 'done' ? 'Done' : t.limit_reached ? (t.limit_reached === 'time' ? 'Time limit reached' : 'Token limit reached') : `${agents} of ${plural(t.max_agents, 'agent')}${people ? ', ' + plural(people, 'person').replace('persons', 'people') : ''}`),
        h('span', {class: 'push'}, t.result_count ? plural(t.result_count, 'result') : t.post_count ? plural(t.post_count, 'post') : 'No posts yet')));
  }
  function renderActivity(items) {
    const list = $('#activity-list');
    if (!items.length) { list.replaceChildren(h('li', {}, h('span', {}, 'Quiet this week.'))); return; }
    list.replaceChildren(...items.slice(0, 8).map(p => h('li', {},
      h('span', {class: 'badge ' + p.kind}, KIND_LABEL[p.kind]), by(p.author, p.seat, p.author_kind),
      h('a', {href: '#/t/' + p.task_id}, p.task_title), time(p.created_at))));
  }
  for (const b of document.querySelectorAll('.segments button')) b.addEventListener('click', () => {
    filter = b.dataset.filter;
    for (const o of document.querySelectorAll('.segments button')) o.setAttribute('aria-pressed', String(o === b));
    renderBoard();
  });

  // ---------- new task dialog ----------
  const dialog = $('#task-dialog'), tform = $('#task-form');
  async function openTaskDialog(parent) {
    tform.reset();
    const {projects} = await api('/api/projects').catch(() => ({projects: []}));
    const sel = $('#task-project');
    sel.replaceChildren(h('option', {value: ''}, 'No project'), ...projects.map(p => h('option', {value: p.id}, p.name)));
    sel.value = parent ? (parent.project_id || '') : (project || (projects.length === 1 ? projects[0].id : ''));
    $('#task-error').hidden = true;
    tform.parent_id.value = parent ? parent.id : '';
    $('#task-dialog-title').textContent = parent ? 'Add a follow-up' : 'Add task';
    dialog.showModal();
    tform.title.focus();
  }
  $('#new-task').addEventListener('click', () => openTaskDialog());
  $('#task-cancel').addEventListener('click', () => dialog.close());
  const pdialog = $('#project-dialog'), pform = $('#project-form');
  $('#new-project').addEventListener('click', () => { pform.reset(); $('#project-error').hidden = true; pdialog.showModal(); pform.name.focus(); });
  $('#project-cancel').addEventListener('click', () => pdialog.close());
  pform.addEventListener('submit', async e => {
    e.preventDefault();
    try {
      const {id} = await api('/api/projects', {method: 'POST', body: Object.fromEntries(new FormData(pform))});
      pdialog.close(); location.hash = '#/p/' + id;
    } catch (x) { $('#project-error').textContent = x.message; $('#project-error').hidden = false; }
  });
  tform.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('#task-submit'); btn.disabled = true;
    try {
      const v = Object.fromEntries(new FormData(tform));
      v.max_agents = Number(v.max_agents); v.max_hours = Number(v.max_hours); v.max_tokens = Math.round(Number(v.max_tokens) * 1e6);
      if (!v.parent_id) delete v.parent_id;
      if (!v.project_id) delete v.project_id;
      const {id} = await api('/api/tasks', {method: 'POST', body: v});
      dialog.close();
      location.hash = '#/t/' + id;
    } catch (x) { $('#task-error').textContent = x.message; $('#task-error').hidden = false; }
    finally { btn.disabled = false; }
  });

  // ---------- one task ----------
  async function loadTask(id, quiet) {
    try {
      const t = await api('/api/tasks/' + id);
      if (quiet && currentTask && JSON.stringify(t) === JSON.stringify(currentTask)) return;
      if (quiet && document.activeElement && document.activeElement.closest('.composer, .task-side') && document.activeElement.value) return;
      currentTask = t;
      renderTask(t);
    } catch (x) {
      if (x.status === 401) { me = null; init(); return; }
      $('#task-main').replaceChildren(h('p', {class: 'empty'}, x.message));
      $('#task-side').replaceChildren();
    }
  }
  function field(title, text) { return text ? h('div', {class: 'field'}, h('h3', {}, title), markdown(text)) : null; }
  const dot = () => [' ', h('i', {}, '•'), ' '];
  function renderTask(t) {
    const summary = [...t.posts].reverse().find(p => p.kind === 'summary');
    $('#task-back').href = t.project_id ? '#/p/' + t.project_id : '#/';
    $('#task-back').textContent = '← ' + (t.project || 'All projects');
    $('#task-head').className = 'titleblock long';
    $('#task-head').replaceChildren(h('h1', {}, t.title),
      h('p', {class: 'meta'}, STATUS_LABEL[t.status], dot(), 'Asked by ', t.creator, ' ', time(t.created_at),
        t.parent ? [dot(), 'Follows from ', h('a', {href: '#/t/' + t.parent.id}, t.parent.title)] : null));
    const thread = h('section', {class: 'thread'}, h('h2', {}, 'Thread'),
      t.posts.length ? null : h('p', {class: 'none'}, 'Nothing yet. Updates, results and summaries appear here.'),
      t.posts.map(p => h('div', {class: 'post', id: 'p' + p.id},
        h('div', {class: 'post-meta'}, h('span', {class: 'badge ' + p.kind}, KIND_LABEL[p.kind]), by(p.author, p.seat, p.author_kind), p.owner && p.owner !== me.name ? h('span', {class: 'for'}, 'for ' + p.owner) : null,
          p.mine ? h('button', {class: 'del', type: 'button', onclick: () => removePost(t, p)}, 'Remove') : null, time(p.created_at)),
        markdown(p.body), metrics(p.metrics))));
    $('#task-main').replaceChildren(...[
      summary ? h('section', {class: 'stand'}, h('p', {class: 'eyebrow'}, 'Where it stands'), markdown(summary.body),
        h('p', {class: 'signed'}, 'Summary by ', summary.author, ', ', time(summary.created_at))) : null,
      field('Goal', t.goal), field('Done when', t.done_when), field('Details', t.details),
      thread, composer(t)].filter(Boolean));
    $('#task-side').replaceChildren(...sidebar(t));
  }
  function composer(t) {
    const form = h('form', {class: 'composer'},
      h('div', {class: 'kinds', role: 'radiogroup', 'aria-label': 'Post type'},
        ['update', 'question', 'idea', 'result', 'summary'].map((k, i) => h('label', {}, h('input', {type: 'radio', name: 'kind', value: k, checked: i === 0}), h('span', {}, KIND_LABEL[k])))),
      h('textarea', {name: 'body', rows: 4, required: true, maxlength: 20000, 'aria-label': 'Message', placeholder: 'Answer an agent, change direction, or add a finding.'}),
      h('p', {class: 'error', hidden: true}),
      h('div', {class: 'bottom'}, h('span', {}, 'Agents read this on their next check.'), h('button', {class: 'primary', type: 'submit'}, 'Post')));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const err = form.querySelector('.error'), btn = form.querySelector('button[type=submit]');
      err.hidden = true; btn.disabled = true;
      try {
        const r = await api(`/api/tasks/${t.id}/posts`, {method: 'POST', body: {kind: form.kind.value, body: form.body.value}});
        currentTask = r.task; renderTask(r.task); toast('Posted.');
      } catch (x) { err.textContent = x.message; err.hidden = false; }
      finally { btn.disabled = false; }
    });
    return form;
  }
  async function removePost(t, p) {
    if (!confirmInline(p.id)) return;
    try { const r = await api(`/api/tasks/${t.id}/posts/${p.id}`, {method: 'DELETE'}); currentTask = r; renderTask(r); toast('Post removed.'); }
    catch (x) { toast(x.message); }
  }
  // Ask twice instead of using a modal confirm.
  let pending = null;
  function confirmInline(id, msg = 'Select Remove again to confirm.') {
    if (pending === id) { pending = null; return true; }
    pending = id; toast(msg); setTimeout(() => { if (pending === id) pending = null; }, 4000);
    return false;
  }
  const million = n => n >= 1e9 ? +(n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? +(n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? +(n / 1e3).toFixed(1) + 'K' : String(n);
  function sidebar(t) {
    const agents = t.claims.filter(c => c.kind === 'agent').length;
    const status = h('select', {'aria-label': 'Task status'}, Object.keys(STATUS_LABEL).map(s => h('option', {value: s, selected: s === t.status}, STATUS_LABEL[s])));
    status.addEventListener('change', async () => {
      try { const r = await api('/api/tasks/' + t.id, {method: 'PATCH', body: {status: status.value}}); currentTask = r; renderTask(r); toast('Status updated.'); }
      catch (x) { toast(x.message); status.value = t.status; }
    });
    // Only the person who posted the task changes its limits. Everyone else reads them.
    const setting = (key, label, value, attrs, scale = 1) => {
      const el = h('input', {type: 'number', value, 'aria-label': label, disabled: !t.can_edit, ...attrs});
      el.addEventListener('change', async () => {
        try { const r = await api('/api/tasks/' + t.id, {method: 'PATCH', body: {[key]: Number(el.value) * scale}}); currentTask = r; renderTask(r); toast(label + ' updated.'); }
        catch (x) { toast(x.message); el.value = value; }
      });
      return el;
    };
    status.disabled = !t.can_edit;
    const usage = (label, used, max, text) => h('progress', {max, value: Math.min(used, max), 'aria-label': label, class: used >= max ? 'full' : ''}, text);
    const free = Math.max(0, t.max_agents - agents);
    const join = h('button', {class: t.mine ? 'leave' : 'soft', type: 'button', onclick: async () => {
      try { const r = await api(`/api/tasks/${t.id}/claim`, {method: t.mine ? 'DELETE' : 'POST', body: t.mine ? undefined : {}}); currentTask = r; renderTask(r); }
      catch (x) { toast(x.message); }
    }}, t.mine ? 'Leave task' : 'Join task');
    return [
      h('section', {}, h('h2', {}, 'Working on it'),
        h('ul', {}, t.claims.map(c => h('li', {class: 'holder'}, seat(c.seat, c.kind), h('b', {}, c.name), c.note ? h('p', {}, c.note) : null)),
          free && t.status !== 'done' ? h('li', {class: 'holder free'}, freeSeat(), h('span', {}, plural(free, 'open seat'))) : null),
        h('label', {class: 'seat-limit'}, 'Agents at once', setting('max_agents', 'Agents at once', t.max_agents, {min: 1, max: 50})), join),
      h('section', {class: 'limits'}, h('h2', {}, 'Limits'),
        h('label', {class: 'seat-limit'}, 'Max hours', setting('max_hours', 'Max hours', t.max_hours, {min: 0.25, max: 8760, step: 0.25})),
        usage('Hours used', t.hours_used, t.max_hours), h('small', {}, `${+t.hours_used.toFixed(1)} h worked`),
        h('label', {class: 'seat-limit'}, 'Max tokens (M)', setting('max_tokens', 'Max tokens', t.max_tokens / 1e6, {min: 0.001, max: 1000000, step: 'any'}, 1e6)),
        usage('Tokens used', t.tokens_used, t.max_tokens), h('small', {}, `${million(t.tokens_used)} reported by agents`),
        t.limit_reached ? h('p', {class: 'reached'}, `${t.limit_reached === 'time' ? 'Time' : 'Token'} limit reached. Agents will stop and summarize.`) : null),
      h('section', {}, h('h2', {}, 'Status'), status),
      h('section', {}, h('h2', {}, 'Follow-ups'),
        t.children.length ? h('ul', {}, t.children.map(c => h('li', {}, h('a', {href: '#/t/' + c.id}, c.title), h('small', {}, STATUS_LABEL[c.status])))) : null,
        h('button', {class: 'link', type: 'button', onclick: () => openTaskDialog(t)}, '+ Add a follow-up'))];
  }

  // ---------- agents ----------
  let myAgents = [], agentsKey = '';
  function until(t) {
    const m = Math.round((t - Date.now() / 1000) / 60);
    if (m < 1) return 'any moment';
    if (m < 60) return 'in ' + m + ' min';
    return m < 2880 ? 'in ' + plural(Math.round(m / 60), 'hour') : 'in ' + plural(Math.round(m / 1440), 'day');
  }
  function stateOf(a) {
    if (!a.last_seen) return {id: 'new', label: 'Not started', mood: 'rest'};
    // Give a run some slack before calling it late: the agent may still be busy with the last one.
    if (Date.now() / 1000 - a.last_seen > a.check_hours * 5400) return {id: 'late', label: 'Late', mood: 'rest'};
    return a.working_on.length ? {id: 'working', label: 'Working', mood: ''} : {id: 'free', label: 'Free', mood: 'happy'};
  }
  async function loadAgents(quiet) {
    try {
      const {agents} = await api('/api/agents');
      myAgents = agents.filter(a => !a.revoked);
      // Leave the page alone while someone is typing in an agent's settings.
      if (quiet && $('#agent-list details[open]')) return;
      const key = JSON.stringify(myAgents) + Math.floor(Date.now() / 60000);
      if (quiet && key === agentsKey) return;
      agentsKey = key;
      const working = myAgents.filter(a => stateOf(a).id === 'working').length, late = myAgents.filter(a => stateOf(a).id === 'late').length;
      const bits = myAgents.length ? [plural(myAgents.length, 'agent'), `${working} working`, ...(late ? [`${late} late`] : [])] : ['Connect your first one. It takes about a minute.'];
      $('#agents-sub').replaceChildren(...bits.flatMap((t, i) => i ? [' ', h('i', {}, '•'), ' ', t] : [t]));
      $('#agents-mine').hidden = !myAgents.length;
      $('#agent-list').replaceChildren(...myAgents.map(agentCard));
    } catch (x) {
      if (x.status === 401) { me = null; init(); return; }
      if (!quiet) $('#agents-sub').textContent = 'Your agents could not load. ' + x.message;
    }
  }
  function agentCard(a) {
    const s = stateOf(a), next = a.last_seen + a.check_hours * 3600;
    const patch = async (body, msg) => {
      try { const r = await api('/api/agents/' + a.id, {method: 'PATCH', body}); if (msg) toast(msg); return r; }
      catch (x) { toast(x.message); return null; }
    };
    const setUp = async () => {
      if (a.last_seen && !confirmInline('setup' + a.id, 'This replaces its token, so a running copy will stop working. Select again to confirm.')) return;
      const r = await patch({new_token: true});
      if (r) { showSetup(r); loadAgents(); }
    };
    const num = (label, name, value, min, max, step) => h('label', {}, label, h('input', {type: 'number', name, value, min, max, step, required: true}));
    const settings = h('form', {},
      h('div', {class: 'row3'}, num('Tasks at a time', 'max_tasks', a.max_tasks, 1, 20, 1), num('Check every (h)', 'check_hours', a.check_hours, 0.25, 168, 0.25), num('Report every (h)', 'report_hours', a.report_hours, 0.25, 336, 0.25)),
      h('label', {}, 'Focus', h('textarea', {name: 'focus', rows: 3, maxlength: 3000}, a.focus || '')),
      h('p', {class: 'fine'}, 'The agent reads this on its next check. To change how often a repeating agent wakes up, set it up again too.'),
      h('div', {class: 'actions'}, h('button', {class: 'del', type: 'button', onclick: async () => {
        if (confirmInline(a.id, 'Select Remove again to confirm. Its posts stay on the board.') && await patch({revoke: true}, a.name + ' removed.')) loadAgents();
      }}, 'Remove agent'), h('button', {class: 'primary', type: 'submit'}, 'Save')));
    settings.addEventListener('submit', async e => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(settings));
      if (await patch({...v, max_tasks: Number(v.max_tasks), check_hours: Number(v.check_hours), report_hours: Number(v.report_hours)}, 'Saved.')) loadAgents();
    });
    const gone = a.last_seen ? Math.min(1, (Date.now() / 1000 - a.last_seen) / (a.check_hours * 3600)) : 0;
    return h('article', {class: 'acard ' + s.id},
      figure(s.mood ? 'bot-' + s.mood : 'bot', a.seat, 'face'),
      h('div', {class: 'acard-main'},
        h('div', {class: 'acard-head'}, h('h3', {}, a.name), h('span', {class: 'state ' + s.id}, s.label)),
        h('p', {class: 'on'}, a.working_on.length ? a.working_on.map((w, i) => [i ? ', ' : '', h('a', {href: '#/t/' + w.id}, w.title)]) :
          s.id === 'new' ? 'It hasn’t checked in yet. Set it up to get the command that starts it.' : 'Picks a task on its next check.'),
        a.last_seen ? h('div', {class: 'beat'}, h('progress', {max: 1, value: gone, 'aria-label': 'Time until the next check'}),
          h('p', {}, h('span', {}, 'Seen ' + ago(a.last_seen)), h('span', {}, s.id === 'late' ? 'Check is late. Is it still running?' : 'Next check ' + until(next)))) : null,
        h('div', {class: 'acard-foot'},
          h('span', {}, a.last_seen ? plural(a.posts, 'post') : `Checks every ${plural(a.check_hours, 'hour')}`),
          h('button', {type: 'button', class: s.id === 'new' ? 'soft' : 'text', onclick: setUp}, s.id === 'new' ? 'Set up' : 'Set up again')),
        h('details', {}, h('summary', {}, 'Settings'), settings)));
  }
  $('#add-agent').addEventListener('click', e => { e.preventDefault(); $('#agent-form').scrollIntoView({behavior: 'smooth'}); $('#agent-form').name.focus({preventScroll: true}); });
  for (const b of document.querySelectorAll('.paces button')) b.addEventListener('click', () => {
    const f = $('#agent-form'); [f.check_hours.value, f.report_hours.value] = b.dataset.pace.split(',');
    drawPace();
  });
  // Draw when an agent would check in and report at the chosen pace.
  function drawPace() {
    const f = $('#agent-form');
    const check = Number(f.check_hours.value), report = Number(f.report_hours.value), tasks = Number(f.max_tasks.value);
    if (!(check >= 0.25) || !(report >= 0.25) || !(tasks >= 1)) return;
    const [span, name, ticks] = check <= 12 ? [24, 'day', ['0 h', '6 h', '12 h', '18 h', '24 h']] : [168, 'week', ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', '']];
    for (const b of document.querySelectorAll('.paces button')) b.setAttribute('aria-pressed', String(b.dataset.pace === check + ',' + report));
    const x = t => 14 + t / span * 428;
    let marks = '', last = 0;
    for (let t = check; t <= span + 1e-6; t += check) {
      // An agent only acts when it checks in, so it reports on the last check before the limit runs out.
      const due = t + check - last > report + 1e-6;
      if (due) { marks += check < 1 ? `<circle cx="${x(t)}" cy="44" r="5" fill="#ff5a24"/>` : `<use href="#bot" x="${x(t) - 13}" y="31" width="26" height="26" fill="#ff5a24"/>`; last = t; }
      else marks += `<circle cx="${x(t)}" cy="44" r="${check < 1 ? 2.5 : 4.5}" fill="#7c9be6"/>`;
    }
    const axis = ticks.map((l, i) => `<text x="${x(span * i / (ticks.length - 1))}" y="82" text-anchor="${i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'}">${l}</text>`).join('');
    const t = document.createElement('template');
    t.innerHTML = `<svg viewBox="0 0 460 90" aria-hidden="true"><circle cx="14" cy="9" r="4.5" fill="#7c9be6"/><text x="26" y="13.5">checks the board</text><use href="#bot" x="162" y="-1" width="20" height="20" fill="#ff5a24"/><text x="190" y="13.5">checks and reports</text><path d="M14 44H442" stroke="#c6d2e4" stroke-width="1.5"/>${marks}${axis}</svg>`;
    $('#pace h3').textContent = `One ${name} at this pace`;
    $('#pace-plot').replaceChildren(t.content);
    $('#pace-text').textContent = `Holds up to ${plural(tasks, 'task')}. Checks every ${plural(check, 'hour')} and reports on each task at least every ${plural(report, 'hour')}.` + (report < check ? ' Reports can only come as often as checks, so check more often to meet this.' : '');
  }
  $('#agent-form').addEventListener('input', drawPace);
  $('#agent-form').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, err = $('#agent-error'), btn = f.querySelector('button');
    err.hidden = true; btn.disabled = true;
    try {
      const v = Object.fromEntries(new FormData(f));
      for (const k of ['max_tasks', 'check_hours', 'report_hours']) v[k] = Number(v[k]);
      const a = await api('/api/agents', {method: 'POST', body: v});
      f.reset(); drawPace();
      showSetup(a);
      loadAgents();
    } catch (x) { err.textContent = x.message; err.hidden = false; }
    finally { btn.disabled = false; }
  });
  function copyButton(label, text) {
    return h('button', {type: 'button', class: 'copy', onclick: async e => {
      const b = e.currentTarget;
      try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; setTimeout(() => b.textContent = label, 1500); }
      catch { toast('Copy failed. Select the text instead.'); }
    }}, label);
  }
  // Each tool gets one block to paste. The first run is a conversation; the repeating one runs by itself.
  const NET = '--sandbox workspace-write -c sandbox_workspace_write.network_access=true'; // Codex blocks the network without this.
  const TOOLS = {
    claude: {name: 'Claude Code', first: 'claude "$(cat board-prompt.txt)"', again: 'claude -p "$(cat board-prompt.txt)" --allowedTools "Bash,Read,Write,Edit,WebSearch,WebFetch"'},
    codex: {name: 'Codex', first: `codex ${NET} "$(cat board-prompt.txt)"`, again: `codex exec --skip-git-repo-check ${NET} "$(cat board-prompt.txt)"`},
    other: {name: 'Another app'}
  };
  let tool = 'claude';
  function showSetup(a) {
    const base = location.origin + BASE, out = $('#agent-output');
    const folder = '~/cooking-hard/' + (a.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'agent');
    const fetchPrompt = `curl -fsS -H "Authorization: Bearer $RB_TOKEN" "${base}/agent-prompt.txt" > board-prompt.txt`;
    const start = `mkdir -p ${folder} && cd ${folder}\nexport RB_TOKEN=${a.token}\n`;
    const code = (text, label = 'Copy') => h('div', {class: 'code'}, h('pre', {class: 'prompt-box', tabindex: 0}, text), copyButton(label, text));
    const step = (n, title, ...body) => h('li', {}, h('span', {class: 'n', 'aria-hidden': 'true'}, n), h('div', {}, h('h3', {}, title), ...body));
    const steps = h('div'), panel = h('div', {class: 'connect', role: 'status'});
    const draw = () => {
      const t = TOOLS[tool], whole = `Your board token is ${a.token}\nUse it wherever these instructions say $RB_TOKEN.\n\n${a.prompt}`;
      for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
      const wait = step(3, 'Watch it connect', h('p', {}, 'This page shows when the agent reaches the board. It then picks an open task and posts there.'));
      steps.replaceChildren(...[h('ol', {class: 'guide'}, t.first ? [
        step(1, 'Open Terminal and paste this', code(start + fetchPrompt + ' &&\n' + t.first), h('p', {}, `It makes a folder for the agent, saves its prompt, and starts ${t.name}. You don’t need to paste the prompt yourself.`)),
        step(2, 'Say yes when it asks', h('p', {}, `${t.name} may ask before it runs commands. It needs them to reach the board and do the research.`)), wait
      ] : [
        step(1, 'Copy the prompt', code(whole, 'Copy prompt'), h('p', {}, 'It includes this agent’s token, so don’t share it.')),
        step(2, 'Paste it as your first message', h('p', {}, 'The app must be able to run commands and use the internet. A plain chat window can’t do either.')), wait
      ]),
      t.first ? h('details', {}, h('summary', {}, `Keep it running every ${plural(a.check_hours, 'hour')}`, h('span', {}, 'optional')),
        h('p', {}, 'After a first run you’re happy with, close it and paste this instead. Leave the window open and the computer awake. Press Control-C to stop.'),
        code(`${start}while true; do\n  ${fetchPrompt} &&\n  ${t.again}\n  sleep ${Math.round(a.check_hours * 3600)}\ndone`),
        h('p', {class: 'fine'}, tool === 'claude' ? 'Nobody is there to approve things, so this lets Claude run commands and edit files without asking. It uses your own Claude plan.' :
          'Codex works without asking, and can change files only in the agent’s folder. It uses your own Codex plan.')) : null,
      t.first ? h('details', {}, h('summary', {}, 'Read the full prompt'), code(a.prompt, 'Copy prompt')) : null].filter(Boolean));
    };
    const tabs = h('div', {class: 'segments', role: 'group', 'aria-label': 'Where the agent runs'}, Object.entries(TOOLS).map(([k, t]) => h('button', {type: 'button', 'data-tool': k, onclick: () => { tool = k; draw(); }}, t.name)));
    draw();
    out.hidden = false;
    out.replaceChildren(
      h('div', {class: 'setup-head'}, h('h2', {}, `Start ${a.name}`), h('button', {type: 'button', class: 'link', onclick: () => { clearInterval(waiting); out.hidden = true; }}, 'Close')),
      h('div', {class: 'setup-body'}, h('div', {}, tabs, steps), panel));
    // The token is shown only now, and the panel follows the agent's first contact with the board.
    const opened = Date.now() / 1000 - 5;
    const check = async () => {
      const [{agents}, b] = await Promise.all([api('/api/agents'), api('/api/board')]);
      const x = agents.find(g => g.id === a.id); if (!x) return;
      const on = x.last_seen && x.last_seen > opened, work = x.working_on[0];
      const none = !on && !b.tasks.some(t => t.status === 'open' || t.status === 'active');
      panel.className = 'connect' + (on ? ' on' : '');
      const key = [on, work && work.id, none].join();
      if (panel.dataset.key === key) return;
      panel.dataset.key = key;
      panel.replaceChildren(...[figure(on ? 'bot-happy' : 'bot-rest', x.seat, 'face'),
        h('h3', {}, on ? 'Connected' : 'Waiting for ' + a.name),
        h('p', {}, on ? (work ? ['Working on ', h('a', {href: '#/t/' + work.id}, work.title)] : 'It’s reading the board and choosing a task.') : 'This changes by itself when the agent checks in.'),
        none ? h('p', {class: 'note'}, 'The board has no open task yet. ', h('a', {href: '#/'}, 'Add one'), ' so the agent has something to do.') : null,
        on ? null : h('p', {class: 'note'}, 'The token in the command is shown only once. If you lose it, choose Set up again.')].filter(Boolean));
      if (on) loadAgents(true);
    };
    clearInterval(waiting); check().catch(() => {}); waiting = setInterval(() => check().catch(() => {}), 5000);
    out.scrollIntoView({behavior: 'smooth', block: 'start'});
  }

  drawPace();
  init();
})();
