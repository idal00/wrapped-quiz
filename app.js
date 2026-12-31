import { api as live } from './api.js?v=11';
import { demo } from './demo.js?v=11';

const DEMO = new URLSearchParams(location.search).has('demo');
const api = DEMO ? demo : live;
const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
const PRE = DEMO ? `wq-demo${new URLSearchParams(location.search).get('demo')}-` : 'wq-';
// Personal links. #p=id.token signs this browser in as that player; a third part is the code for the controls.
// #as=id.token does the same for one tab only, to try several players in one browser.
function takeLink() {
  const m = /^#(p|as)=([0-9a-f-]{36})\.([0-9a-f-]{36})(?:\.([\w-]+))?$/.exec(location.hash);
  if (!m) return false;
  const [, type, id, token, hostCode] = m;
  Object.keys(sessionStorage).filter((k) => k.startsWith(PRE)).forEach((k) => sessionStorage.removeItem(k));
  const to = type === 'as' ? sessionStorage : localStorage;
  if (type === 'as') {
    sessionStorage.setItem(`${PRE}tab`, '1');
    history.replaceState(null, '', location.pathname + location.search);
  } // a #p link stays in the address, so it also works when it is opened in another browser from there
  let old = null;
  try { old = JSON.parse(to.getItem(`${PRE}me`)); } catch { /* not signed in */ }
  if (old?.id !== id) ['draft', 'submitted', 'host'].forEach((k) => to.removeItem(PRE + k));
  to.setItem(`${PRE}me`, JSON.stringify({ id, token }));
  if (hostCode) to.setItem(`${PRE}host`, JSON.stringify(hostCode));
  return true;
}
takeLink();
const box = sessionStorage.getItem(`${PRE}tab`) ? sessionStorage : localStorage;
const store = {
  get(k) { try { return JSON.parse(box.getItem(PRE + k)); } catch { return null; } },
  set(k, v) { try { v == null ? box.removeItem(PRE + k) : box.setItem(PRE + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

// Two Wrapped cards show the three things we need.
const SHOTS = [
  [['song', 'podcast'], 'Top song and podcast', 'The card “Høydepunktene dine”'],
  [['age'], 'Listening age', 'The card “Ditt musikalske jeg”'],
];
// Or write the answers instead.
const FIELDS = { song: ['Top song and artist', 'text'], podcast: ['Top podcast', 'text', 'Write “none” if you have none'], age: ['Listening age', 'numeric'] };
const NONE = { podcast: 'no_podcast' }; // Wrapped doesn't show a podcast for everyone
const added = (p, kinds) => kinds.every((k) => p.submitted[k] || p[NONE[k]]);
// Parts 3 and 4 were dropped; the numbers match the database.
const PARTS = { 1: ['Top songs', 'green', '#62D2B5'], 2: ['Listening age', 'blue', '#7FCBEA'], 5: ['Podcasts', 'lemon', '#FFE07A'] };
const COLS = ['#4A1237', '#DE2F26', '#FF7F1F', '#FFC21A', '#FFFFFF'];
const BARS = ['#DE2F26', '#FF7F1F', '#FFC21A', '#FFFFFF', '#62D2B5', '#7FCBEA', '#C8A6F0', '#FFA3BE', '#FFC21A', '#FFFFFF'];

let me = store.get('me');
let code = store.get('host'); // whoever has the code can move the game on
let st = null;        // last player state
let hs = null;        // last host state
let draft = null;     // { round, pick, i, sent }
let sel = null;       // selected name in a sliding round
let busy = false;     // a finger is down
let editing = false;  // back on the submit form after finishing it
let uploading = {};
let writing = null;   // the card whose answers are being written
let confirmKey = null;
let last = '';
let prevShift = null;

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const isHost = () => location.hash === '#host';
// Answer options. Two people who share an account are one option, named "A & B" in label; they still play separately.
const label = (p) => p.label || p.name;
const nameOf = (id) => { const p = st.players.find((x) => x.id === id); return p ? label(p) : '?'; };
const two = (p) => (label(p).includes(' & ') ? ' two' : '');
const tag = (p) => esc(label(p)).replace(' &#38; ', '<br>&#38; ');
const and = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const few = (r) => (r.player_ids.length < 5 ? ' few' : '');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const img = (u) => (/^(https:\/\/|data:image\/)/.test(u || '') ? u : null);
const svg = (w, h, inner, ratio = '') => `<svg aria-hidden="true" viewBox="0 0 ${w} ${h}" ${ratio}>${inner}</svg>`;

let toastTimer;
function toast(msg) {
  toastEl.textContent = msg; toastEl.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, 5000);
}

/* ---------- moving the game on (only on phones with the code) ---------- */

function nextStep() {
  const r = hs.round, cur = hs.phase === 'playing' && r ? hs.parts.find((p) => p.part === r.part) : null;
  if (cur && cur.revealed < cur.total) return ['Next song', `data-do="part" data-part="${r.part}"`];
  const p = hs.parts.find((x) => !x.total || x.revealed < x.total);
  if (!p) return ['Show the final scores', 'data-do="finish"'];
  return [`Start ${PARTS[p.part][0].toLowerCase()}`, `data-do="part" data-part="${p.part}"`];
}
const nextButton = (cls = '') => { const [label, attr] = nextStep(); return `<button class="big yel ${cls}" ${attr}>${label}</button>`; };
// Under my own answer: next step after the reveal. hs can be one poll behind st.
const nextHere = () => (code && hs?.round?.id === st.round.id && hs.round.status === 'revealed' ? nextButton('stay') : '');
function skipHere() {
  const m = hs?.round?.id === st.round.id ? hs.round.missing : [];
  if (!code || !m.length) return '';
  return `<button class="big yel" data-do="reveal">${confirmKey === 'reveal' ? 'Show the answer now?' : `Go on without ${esc(m.length > 3 ? `${m.length} people` : and(m))}`}</button>`;
}

/* ---------- player screens ---------- */

const hostLink = () => (code ? '<button class="link hostlink" data-do="tohost">Controls</button>' : '');

function joinScreen() {
  const arcs = COLS.map((c, i) => { const r = 300 - i * 22 - 11; return `<path d="M${364 - r} 1400V364A${r} ${r} 0 0 1 364 ${364 - r}H390" fill="none" stroke="${c}" stroke-width="22.5"/>`; }).join('');
  return `<form class="s pink join" data-form="join">${svg(390, 1400, arcs)}${hostLink()}
    <h1>New Year’s Music Quiz</h1><p>Guess who played what in 2026.</p>
    <div class="end"><div><label class="t" for="name">Your name</label><input id="name" type="text" maxlength="40" autocomplete="given-name" required></div>
    <button class="big">Join in</button></div></form>`;
}

function submitScreen() {
  const left = SHOTS.filter(([kinds]) => !added(st.me, kinds)).length;
  const rows = SHOTS.map(([kinds, label, hint]) => {
    const on = added(st.me, kinds), id = kinds.join(' ');
    return `<div class="row"><span>${label}<small>${hint}</small></span><label class="file ${on ? 'on' : ''}">${uploading[id] ? 'Sending' : on ? 'Added' : 'Add'}<input type="file" accept="image/*" data-kinds="${id}" aria-label="${label}, screenshot"></label></div>
      ${writing === id ? `<form class="write" data-form="write" data-kinds="${id}">${kinds.map((k) => `<div><label class="t" for="w-${k}">${FIELDS[k][0]}</label><input id="w-${k}" type="text" inputmode="${FIELDS[k][1]}" maxlength="${k === 'age' ? 3 : 200}" autocomplete="off" placeholder="${FIELDS[k][2] || ''}" value="${esc(st.me.written?.[k])}" required></div>`).join('')}<button class="big">Save</button><button type="button" class="link" data-do="write" data-id="">Cancel</button></form>`
    : `<button class="link wl" data-do="write" data-id="${id}">${kinds.some((k) => st.me.written?.[k]) ? `You wrote: ${esc(kinds.map((k) => st.me.written[k]).filter(Boolean).join(', '))}. Change` : 'Write it instead'}</button>`}`;
  }).join('');
  return `<div class="s pink submit scroll" style="overflow-y:auto"><div class="bars"></div>${hostLink()}<h1>Share your Wrapped</h1>
    <p style="margin-top:10px">Add two screenshots, or write the answers. Other players can’t see them, so keep it secret.</p><div class="rows">${rows}</div>
    <p class="note">No podcast on your card? That’s fine, add it anyway.</p>
    <div class="end"><button class="big" data-do="submitted" ${left ? 'disabled' : ''}>${left ? `${left} left to add` : 'I’m done'}</button></div></div>`;
}

function waitScreen() {
  const arcs = COLS.map((c, i) => { const r = 195 - i * 20 - 10; return `<path d="M${195 - r} 1500V245A${r} ${r} 0 0 1 ${195 + r} 245V1500" fill="none" stroke="${c}" stroke-width="20.5"/>`; }).join('');
  const here = st.players.filter((p) => p.here).length;
  return `<div class="s blue wait">${svg(390, 1500, arcs)}${hostLink()}<h1>You’re in, ${esc(st.me.name)}</h1>
    <div class="n">${here}</div><p class="k">of ${st.players.length} ${here === 1 ? 'is' : 'are'} here</p>
    <ul class="pills">${st.players.map((p) => `<li class="${p.here ? 'on' : ''}">${esc(p.name)}</li>`).join('')}</ul>
    <div class="end">${code && hs?.phase === 'lobby' && hs.players.some((p) => p.ready) ? nextButton() : '<p class="k">Keep this page open. We start soon.</p>'}<button class="link" data-do="edit">Change my answers</button></div></div>`;
}

function lockButton(left, verb, ready) {
  const r = st.round;
  if (st.me.away) return '<button class="big" data-do="back">I’m back<small>The others went on without you.</small></button>';
  if (draft.sent) return `<button class="big off" data-do="unlock">Locked in<small>${r.guess_count} of ${st.players.length} have answered. Tap to change.</small></button>${skipHere()}`;
  return `<button class="big" data-do="lock" ${left ? 'disabled' : ''}>${left ? `${left} left to ${verb}` : ready}</button>`;
}

function songScreen() {
  const r = st.round, it = r.items[0], pick = draft.pick.player_id;
  const names = st.players.filter((p) => r.player_ids.includes(p.id)).map((p) =>
    `<button class="nm${two(p)} ${pick === p.id ? 'on' : ''}" aria-pressed="${pick === p.id}" data-do="pick" data-id="${p.id}">${tag(p)}</button>`).join('');
  const title = it.title || 'Mystery song', url = `https://open.spotify.com/track/${encodeURIComponent(it.song_id)}`;
  const cover = img(it.image) ? `<img src="${esc(img(it.image))}" alt="">` : '';
  return `<div class="s green"><p class="k">Song ${r.number} of ${r.total}</p>${hostLink()}<div class="band"></div>
    <a class="song" href="${url}" target="_blank" rel="noopener">${cover}<div><h1 class="${title.length > 22 || cover ? 'long' : ''}">${esc(title)}</h1><p>${esc(it.artist)}</p></div></a>
    <a class="spot" href="${url}" target="_blank" rel="noopener">${svg(18, 18, '<path d="M3 1L17 9L3 17Z" fill="#1ED760"/>', 'width="18"')}Play in Spotify</a>
    <h2 class="q">Whose top song is this?</h2><div class="names${few(st.round)}">${names}</div>
    <div class="end">${draft.sent || st.me.away ? lockButton(0) : `<button class="big" data-do="lock" ${pick ? '' : 'disabled'}>${pick ? `It’s ${esc(nameOf(pick))}` : 'Pick a name'}</button>`}</div></div>`;
}

function matchScreen() {
  const r = st.round, pick = draft.pick;
  const ps = st.players.filter((p) => r.player_ids.includes(p.id));
  const chip = (p) => `<button class="chip${two(p)} ${sel === p.id ? 'sel' : ''}" aria-pressed="${sel === p.id}" data-chip="${p.id}">${tag(p)}</button>`;
  const rows = r.items.map((it, i) => {
    const home = ps[i], who = ps.find((p) => pick[p.id] === it.key);
    const says = `${it.value}${who ? `, ${label(who)}` : ', empty'}`;
    return `<li class="line"><div>${home && !pick[home.id] ? chip(home) : ''}</div>
      <div class="slot" data-slot="${esc(it.key)}">${who ? chip(who) : ''}</div>
      <div class="num ${String(it.value).length > 2 ? 'long' : ''}" data-slot="${esc(it.key)}" role="button" tabindex="0" aria-label="${esc(says)}">${it.value}</div></li>`;
  }).join('');
  const left = r.player_ids.length - Object.keys(pick).length;
  return `<div class="s match ${PARTS[r.part][1]}"><p class="k">Listening age</p>${hostLink()}
    <h1>Slide each name to its age</h1>
    <ul class="lines" style="--n:${r.items.length}">${rows}</ul><div class="end">${lockButton(left, 'place', 'Lock it in')}</div></div>`;
}

function swipeScreen() {
  const r = st.round, pick = draft.pick, i = draft.i, n = r.items.length;
  const count = (it) => Object.values(pick).filter((k) => k === it.key).length;
  const art = COLS.map((c, k) => { const q = 110 - k * 10; return `<path d="M0 ${115 - q}H251A${q} ${q} 0 0 1 251 ${115 + q}H0" fill="none" stroke="${c}" stroke-width="10.5"/>`; }).join('');
  const cards = r.items.map((it, k) => `<div class="card" aria-hidden="${k !== i}">${img(it.image) ? `<img class="cov" draggable="false" src="${esc(img(it.image))}" alt="">` : `<div class="cov">${svg(60, 60, it.none ? '<path d="M14 14L46 46M46 14L14 46" stroke="#4A1237" stroke-width="7" stroke-linecap="round"/>' : '<circle cx="30" cy="30" r="26" fill="#DE2F26"/><circle cx="30" cy="30" r="17" fill="#FFC21A"/><circle cx="30" cy="30" r="7" fill="#4A1237"/>', 'width="76"')}</div>`}
      <div><b class="${(it.title || '').length > 24 ? 'l' : ''}">${it.none ? 'No podcast' : esc(it.title)}</b><small>Pick ${it.capacity}</small></div></div>`).join('');
  const dots = r.items.map((it, k) => `<i class="${k === i ? 'cur' : ''} ${count(it) >= it.capacity ? 'full' : ''}"></i>`).join('');
  const names = st.players.filter((p) => r.player_ids.includes(p.id)).map((p) => {
    const at = r.items.findIndex((it) => it.key === pick[p.id]), on = at === i, used = at >= 0 && !on;
    const at1 = used ? (r.items[at].none ? '–' : at + 1) : '';
    return `<button class="nm${two(p)} ${on ? 'on' : used ? 'used' : ''}" aria-pressed="${on}" data-do="assign" data-id="${p.id}">${tag(p)}${used ? `<b>${at1}</b>` : ''}</button>`;
  }).join('');
  const arrow = (d, l, dis) => `<button data-do="${d}" aria-label="${l}" ${dis ? 'disabled' : ''}>${svg(24, 24, `<path d="${d === 'prev' ? 'M15 4L7 12L15 20' : 'M9 4L17 12L9 20'}" fill="none" stroke="#4A1237" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`, 'width="24"')}</button>`;
  return `<div class="s ${PARTS[r.part][1]}"><p class="k">Podcast ${i + 1} of ${n}</p>${code ? '<button class="link hostlink" style="right:104px" data-do="tohost">Controls</button>' : ''}
    <div class="nav">${arrow('prev', 'Previous', i === 0)}${arrow('next', 'Next', i === n - 1)}</div>
    <div class="car pod" style="--h:clamp(164px,28dvh,240px)" data-car>${svg(390, 230, art, 'preserveAspectRatio="none"')}<div class="view"><div class="track">${cards}</div></div></div>
    <div class="dots" aria-hidden="true">${dots}</div><h1>Whose top podcast?</h1><div class="names${few(st.round)}">${names}</div>
    <div class="end">${lockButton(r.player_ids.length - Object.keys(pick).length, 'match', 'Lock it in')}</div></div>`;
}

function answerScreen() {
  const r = st.round, rv = r.reveal, mine = rv.results.find((x) => x.player_id === st.me.id)?.points ?? 0;
  const total = st.scores.find((x) => x.player_id === st.me.id)?.points ?? 0;
  const own = (it) => rv.owners[it.key] || [];
  if (r.part === 1) {
    const it = r.items[0], who = and(own(it).map(nameOf)), right = rv.results.filter((x) => x.points).length, g = r.my_answer?.player_id;
    return `<div class="s green ans"><p class="k" style="align-self:flex-start">Song ${r.number} of ${r.total}</p>${hostLink()}
      <div class="ring"><div>${esc(it.title || 'This song')} was<h1 class="${who.length > 7 ? 'long' : ''}">${esc(who)}</h1>${right} of ${st.players.length} got it</div></div>
      <div class="end" style="width:100%"><div class="mine"><div><b>${g ? `You guessed ${esc(nameOf(g))}` : 'You didn’t answer'}</b>${plural(total, 'point')} so far</div><i>+${mine}</i></div>
      ${nextHere() || `<p class="k" style="text-align:center">${r.number < r.total ? 'Next song coming up' : 'That was the last song'}</p>`}</div></div>`;
  }
  const pick = r.my_answer || {};
  const rows = r.items.map((it) => {
    const o = own(it), ok = r.player_ids.filter((p) => pick[p] === it.key && o.includes(p));
    const guess = r.player_ids.filter((p) => pick[p] === it.key);
    const note = ok.length === it.capacity ? 'You got it' : guess.length ? `You said ${esc(and(guess.map(nameOf)))}` : 'No answer';
    const names = `<div class="g"><b>${esc(o.length > it.capacity ? o.map(nameOf).join(' / ') : and(o.map(nameOf)))}</b>${r.part === 5 ? `${it.none ? 'No podcast' : esc(it.title)}<br>` : ''}${note}</div>`;
    const lead = r.part === 2 ? `<span class="v">${it.value}</span>` : img(it.image) ? `<img src="${esc(img(it.image))}" alt="">` : '';
    return `<li class="${ok.length === it.capacity ? 'ok' : ''}">${lead}${names}</li>`;
  }).join('');
  return `<div class="s scroll ${PARTS[r.part][1]}" style="overflow-y:auto"><p class="k">${PARTS[r.part][0]}</p>${hostLink()}<h1 style="margin-top:8px">You got ${mine} of ${r.player_ids.length}</h1>
    <ul class="res">${rows}</ul><div class="end"><div class="mine"><b>${plural(total, 'point')} so far</b><i>+${mine}</i></div></div>${nextHere()}</div>`;
}

const ranked = () => st.players.map((p) => ({ ...p, v: st.scores.find((x) => x.player_id === p.id)?.points ?? 0 })).sort((a, b) => b.v - a.v);

function scoreScreen(final) {
  const sc = ranked(), top = sc[0]?.v || 1, win = sc.filter((p) => p.v && p.v === sc[0].v);
  const title = win.length > 1 ? `${and(win.map((p) => p.name))} share the win` : win.length ? `${win[0].name} knows you all` : 'No points this time';
  return `<div class="s dark scores"><p class="k" style="color:#FFC21A">${final ? 'Final scores' : 'Scores so far'}</p>${hostLink()}<h1>${final ? esc(title) : 'Standings'}</h1>
    <ol>${sc.map((p, i) => `<li style="width:${50 + (50 * p.v) / top}%;background:${BARS[i % 10]};${i % 10 === 0 ? 'color:#fff' : ''}"><span>${esc(p.name)}${p.id === st.me?.id ? ' (you)' : ''}</span><span>${p.v}</span></li>`).join('')}</ol></div>`;
}

function syncDraft() {
  const r = st.round;
  if (!r || r.status !== 'open' || (draft && draft.round === r.id)) return;
  const kept = store.get('draft');
  draft = kept?.round === r.id ? kept : { round: r.id, pick: r.my_answer || {}, i: 0, sent: !!r.my_answer };
  sel = null; prevShift = null;
}

function playerScreen() {
  if (!st) return '<div class="s pink"><p class="k">Loading</p></div>';
  if (!st.me) return joinScreen();
  if (st.phase === 'done') return scoreScreen(true);
  if (st.phase === 'playing' && st.round) {
    if (st.round.status === 'revealed') return answerScreen();
    syncDraft();
    return st.round.part === 1 ? songScreen() : st.round.part === 5 ? swipeScreen() : matchScreen();
  }
  if (st.phase === 'playing') return scoreScreen(false);
  return editing || !store.get('submitted') ? submitScreen() : waitScreen();
}

/* ---------- host screen ---------- */

function hostScreen() {
  if (!code) {
    return `<form class="s dark host" data-form="host"><div class="bars"></div><p class="k">Controls</p><h1 style="margin:10px 0 24px">Run the game</h1>
      <label class="t" for="code">Code</label><input id="code" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" required><button class="big yel">Open controls</button><button type="button" class="link" data-do="toplayer">Back to the quiz</button></form>`;
  }
  if (!hs) return '<div class="s dark host"><p class="k">Loading</p></div>';
  const r = hs.round, playing = hs.phase === 'playing' && r;
  const parts = hs.parts.map((p) => {
    const on = playing && p.part === r.part, done = p.total && p.revealed === p.total;
    const note = on && p.part === 1 ? `Song ${r.number} of ${r.total}` : done ? 'Done' : on ? 'Now' : p.ready_players < hs.players.length ? `${p.ready_players} of ${hs.players.length} have this` : '';
    return `<button style="--c:${PARTS[p.part][2]}" class="${on ? 'on' : ''}" data-do="part" data-part="${p.part}" ${on || done || (playing && r.status === 'open') ? 'disabled' : ''}>${PARTS[p.part][0]}<small>${note}</small></button>`;
  }).join('');
  let head, main;
  if (hs.phase === 'done') {
    head = '<h1 style="margin-top:10px">The final scores are showing</h1>';
    main = '';
  } else if (!playing) {
    const ready = hs.players.filter((p) => p.ready).length;
    head = `<div class="n"><b>${ready}</b><h1>of ${hs.players.length} ready</h1></div>`;
    main = ready ? nextButton() : '<button class="big yel" disabled>Nobody is ready yet</button>';
  } else {
    const it = r.part === 1 ? st?.round?.id === r.id && st.round.items[0] : null;
    const spot = it ? `<a class="spot" href="https://open.spotify.com/track/${encodeURIComponent(it.song_id)}" target="_blank" rel="noopener">Play ${esc(it.title || 'the song')}</a>` : '';
    head = `<div class="n"><b>${r.guess_count}</b><h1>of ${hs.players.length} have answered</h1></div>${spot}${r.status === 'open' && r.missing.length ? `<p style="margin-top:12px">Waiting for ${esc(and(r.missing))}. The answer shows when they have answered.</p>` : ''}`;
    if (r.status === 'open') main = `<button class="big yel" data-do="reveal">${confirmKey === 'reveal' ? 'Show the answer now?' : r.missing.length ? 'Go on without them' : 'Show the answer'}</button>`;
    else main = nextButton();
  }
  const sure = (k, label, ask) => `<button class="link" data-do="${k}">${confirmKey === k ? ask : label}</button>`;
  const people = hs.phase === 'lobby' ? `<ul class="pl">${hs.players.map((p) => {
    const n = SHOTS.filter(([kinds]) => added(p, kinds)).length;
    return `<li><span>${esc(p.name)}</span><small>${p.ready ? 'Ready' : `${n} of 2 sent`}</small>${`<button class="link" data-do="remove" data-id="${p.id}">${confirmKey === `remove${p.id}` ? 'Sure?' : 'Remove'}</button>`}</li>`;
  }).join('')}</ul>` : '';
  return `<div class="s dark host scroll" style="overflow-y:auto"><div class="bars"></div><p class="k">Controls</p>${head}${main ? `<div class="now">${main}</div>` : ''}<div class="parts">${parts}</div>${people}
    <div class="end"><button class="big ghost" data-do="toplayer">My own quiz screen</button><div style="display:flex;justify-content:space-between">${hs.phase !== 'lobby' ? sure('lobby', 'Waiting screen', 'Go back to waiting?') : '<span></span>'}${sure('reset', 'Restart quiz', 'Erase all answers?')}</div></div></div>`;
}

/* ---------- drawing ---------- */

function render(force) {
  if (busy) return;
  const html = isHost() ? hostScreen() : playerScreen();
  if (html === last && !force) return;
  const a = document.activeElement, typed = [...app.querySelectorAll('input[type=text]')].map((x) => [x.id, x.value]), at = a?.matches?.('input[type=text]') ? a.id : null;
  const key = a?.dataset?.do ? `[data-do="${a.dataset.do}"]${a.dataset.id ? `[data-id="${a.dataset.id}"]` : ''}` : a?.dataset?.chip ? `[data-chip="${a.dataset.chip}"]` : null;
  const y = app.querySelector('.scroll')?.scrollTop;
  last = html;
  app.innerHTML = html;
  if (y) { const s = app.querySelector('.scroll'); if (s) s.scrollTop = y; }
  for (const [id, v] of typed) { const el = document.getElementById(id); if (el) el.value = v; }
  if (at) document.getElementById(at)?.focus();
  else if (key) app.querySelector(key)?.focus({ preventScroll: true });
  const track = app.querySelector('.track');
  if (track) {
    const to = `translateX(${-100 * draft.i}%)`;
    if (prevShift && prevShift !== to) { track.style.transform = prevShift; track.getBoundingClientRect(); track.classList.add('go'); }
    track.style.transform = to; prevShift = to;
  }
}

/* ---------- keeping in sync ---------- */

let pulling = false, fails = 0;
async function pull() {
  if (pulling) return;
  pulling = true;
  try {
    st = await api.state(me);
    if (me && !st.me) { me = null; store.set('me', null); store.set('submitted', null); }
    if (code) hs = await api.host.state(code);
    fails = 0;
  } catch (e) {
    if (/host code/i.test(e.message)) { code = null; store.set('host', null); }
    else if (++fails === 3) toast('No contact with the quiz. Trying again.');
  }
  pulling = false;
  render();
}
async function run(fn) {
  try { await fn(); } catch (e) { toast(e.name === 'TimeoutError' ? 'That took too long. Try again.' : e.message); }
  while (pulling) await new Promise((r) => setTimeout(r, 50));
  await pull();
}
const keep = () => store.set('draft', draft);

/* ---------- actions ---------- */

// Phone screenshots can be large. Shrink them, but keep the text readable.
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88))) || file;
  } catch { return file; } // e.g. a format this browser can't open; the server says no if it can't use it
}

function place(id, key) {
  const pick = { ...draft.pick }, from = pick[id];
  const other = Object.keys(pick).find((p) => p !== id && pick[p] === key);
  if (key == null) delete pick[id];
  else { if (other) { if (from) pick[other] = from; else delete pick[other]; } pick[id] = key; }
  draft.pick = pick; draft.sent = false; sel = null; keep();
}
function assign(id) {
  const it = st.round.items[draft.i], pick = { ...draft.pick };
  if (pick[id] === it.key) delete pick[id];
  else {
    const here = Object.keys(pick).filter((p) => pick[p] === it.key);
    if (here.length >= it.capacity) delete pick[here[0]];
    delete pick[id]; pick[id] = it.key;
  }
  draft.pick = pick; draft.sent = false; keep();
}
const step = (d) => { draft.i = Math.max(0, Math.min(st.round.items.length - 1, draft.i + d)); keep(); };

function sure(k, fn) {
  if (confirmKey !== k) { confirmKey = k; setTimeout(() => { if (confirmKey === k) { confirmKey = null; render(); } }, 4000); return; }
  confirmKey = null; run(fn);
}

const actions = {
  tohost() { location.hash = '#host'; },
  toplayer() { location.hash = ''; },
  submitted() { store.set('submitted', true); editing = false; },
  edit() { editing = true; },
  write(el) { writing = el.dataset.id || null; },
  pick(el) { draft.pick = { player_id: el.dataset.id }; draft.sent = false; keep(); },
  assign(el) { assign(el.dataset.id); },
  prev() { step(-1); },
  next() { step(1); },
  unlock() { draft.sent = false; keep(); },
  lock() {
    draft.sent = true; keep();
    const d = draft;
    run(async () => { try { await api.answer(me, d.round, d.pick); } catch (e) { d.sent = false; keep(); throw e; } });
  },
  part(el) { run(() => api.host.next(code, +el.dataset.part)); },
  back() { run(() => api.back(me)); },
  reveal() {
    sure('reveal', async () => {
      await api.host.reveal(code);
      // Whoever moves the game on is here, even if they had not answered.
      if (me && !draft?.sent) await api.back(me);
    });
  },
  finish() { run(() => api.host.finish(code)); },
  lobby() { sure('lobby', () => api.host.lobby(code)); },
  reset() { sure('reset', () => api.host.reset(code)); },
  remove(el) { sure(`remove${el.dataset.id}`, () => api.host.remove(code, el.dataset.id)); },
};

let skipClick = false;
app.addEventListener('click', (e) => {
  if (skipClick) { skipClick = false; return; }
  const chip = e.target.closest('[data-chip]');
  const slot = e.target.closest('[data-slot]');
  const b = e.target.closest('[data-do]');
  if (chip) {
    const id = chip.dataset.chip;
    if (sel && sel !== id && draft.pick[id]) place(sel, draft.pick[id]);
    else sel = sel === id ? null : id;
  } else if (slot) { if (!sel) return; place(sel, slot.dataset.slot); }
  else if (b && !b.disabled) actions[b.dataset.do](b);
  else return;
  render();
});
app.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.num')) { e.preventDefault(); e.target.click(); }
});
app.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.dataset.form, btn = e.target.querySelector('.big');
  btn.disabled = true;
  run(async () => {
    try {
      if (f === 'join') { me = await api.join(e.target.querySelector('#name').value.trim()); store.set('me', me); store.set('submitted', null); }
      else if (f === 'write') {
        const kinds = e.target.dataset.kinds.split(' ');
        await api.write(me, Object.fromEntries(kinds.map((k) => [k, e.target.querySelector(`#w-${k}`).value.trim()])));
        writing = null;
      } else {
        const c = e.target.querySelector('#code').value.trim();
        if (!(await api.host.login(c))) throw new Error('That code is wrong');
        code = c; store.set('host', c);
      }
    } finally { btn.disabled = false; }
  });
});
app.addEventListener('change', (e) => {
  const id = e.target.dataset.kinds, file = e.target.files?.[0];
  if (!id || !file) return;
  uploading[id] = true; render();
  run(async () => {
    try {
      const small = await shrink(file);
      for (const kind of id.split(' ')) await api.upload(me, kind, small);
    } finally { delete uploading[id]; }
  });
});

/* dragging names and swiping cards */
let g = null;
app.addEventListener('pointerdown', (e) => {
  if (g || (e.pointerType === 'mouse' && e.button)) return;
  skipClick = false;
  const chip = e.target.closest('[data-chip]'), car = e.target.closest('[data-car]');
  if (!chip && !car) return;
  g = { id: e.pointerId, x: e.clientX, y: e.clientY, chip, car, track: car?.querySelector('.track'), moved: false };
  busy = true;
  (chip || car).setPointerCapture(e.pointerId);
});
app.addEventListener('pointermove', (e) => {
  if (!g || e.pointerId !== g.id) return;
  const dx = e.clientX - g.x, dy = e.clientY - g.y;
  if (!g.moved && Math.hypot(dx, dy) < 7) return;
  g.moved = true;
  if (g.chip) {
    g.chip.classList.add('drag');
    g.chip.style.transform = `translate(${dx}px,${dy}px)`;
    const key = target(e)?.key;
    app.querySelectorAll('.slot').forEach((s) => s.classList.toggle('hot', !!key && s.dataset.slot === key));
  } else {
    const end = (draft.i === 0 && dx > 0) || (draft.i === st.round.items.length - 1 && dx < 0);
    g.dx = dx; g.track.classList.remove('go');
    g.track.style.transform = `translateX(calc(${-100 * draft.i}% + ${end ? dx / 4 : dx}px))`;
  }
});
// The row under the finger, or null left of the slots (which sends the name home).
function target(e) {
  const slots = [...app.querySelectorAll('.slot')], first = slots[0].getBoundingClientRect();
  if (e.clientX < first.left - 6) return null;
  let best = null, dist = Infinity;
  for (const s of slots) { const r = s.getBoundingClientRect(), d = Math.abs(e.clientY - (r.top + r.height / 2)); if (d < dist) { dist = d; best = s; } }
  return { key: best.dataset.slot };
}
function release(e) {
  if (!g || e.pointerId !== g.id) return;
  const d = g; g = null; busy = false;
  if (d.moved) {
    skipClick = true; setTimeout(() => { skipClick = false; }, 80);
    if (e.type === 'pointerup') {
      if (d.chip) place(d.chip.dataset.chip, target(e)?.key ?? null);
      else { prevShift = d.track.style.transform; if (Math.abs(d.dx) > 45) step(d.dx < 0 ? 1 : -1); }
    }
    // The round may have moved on while the finger was down.
    render(true);
  }
}
app.addEventListener('pointerup', release);
app.addEventListener('pointercancel', release);

window.addEventListener('storage', () => { code = store.get('host'); }); // the code was entered in another tab
window.addEventListener('hashchange', () => { if (takeLink()) { location.reload(); return; } app.scrollTop = 0; render(); pull(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
setInterval(() => { if (!document.hidden) pull(); }, 2000);
render();
pull();
