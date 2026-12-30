// Practice mode (?demo): a fake server in localStorage with nine simulated guests. Host code: demo
// ?demo=4 plays with four people in all (2 to 10, default 10).
const SIZE = Math.min(10, Math.max(2, +new URLSearchParams(location.search).get('demo') || 10));
const K = `wq-demo-${SIZE}`;
const N = ['Emil', 'Henrik', 'Ingrid', 'Jonas', 'Liv', 'Mats', 'Oskar', 'Sara', 'Thea', 'You'];
const SONGS = ['Midnight Ferry', 'Paper Moonlight', 'Sugar on the Dashboard', 'Northbound', 'Velvet Static', 'Two Left Shoes', 'Kitchen Disco', 'Slow Neon', 'Glasshouse', 'Midnight Ferry'];
const ARTISTS = ['The Paper Lanterns', 'Astrid Vale', 'Dash & Co', 'Polar Night Club', 'Mono Mia', 'The Odd Socks', 'Casa Blå', 'Lumen', 'Ferns', 'The Paper Lanterns'];
const AGES = [22, 63, 19, 34, 27, 78, 42, 34, 56, 31];
const COUNTS = [1290, 214, 2318, 702, 388, 1655, 861, 3472, 547, 1043];
const PODS = ['Brain Soup', 'Murder on Mondays', 'The Long Way Home', null, 'History After Dark', 'Brain Soup', 'Fjord and Found', 'The Kitchen Table', null, 'Two Idiots, One Map'];
const G = ['Indie pop,Synthwave,Norwegian rap,Disco,Folk rock', 'Metal,Doom metal,Hard rock,Grunge,Prog rock', 'Jazz,Bossa nova,Soul,Neo soul,Funk', 'Pop,Dance pop,Hyperpop,Europop,Synthpop', 'Techno,Deep house,Trance,Drum and bass,Ambient', 'Country,Americana,Bluegrass,Folk,Singer-songwriter', 'Hip hop,Trap,R&B,Afrobeats,Drill', 'Classical,Film music,Opera,Choral,Piano', 'Punk,Ska,Emo,Pop punk,Garage rock', 'Schlager,Musicals,Christmas,Children’s music,Eurodance'].map((x) => x.split(','));
const KINDS = ['song', 'age', 'genres', 'artists', 'podcast'];
const mix = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
const key = () => Math.random().toString(36).slice(2, 10);
const fresh = () => ({ phase: 'lobby', sub: {}, none: false, name: null, rounds: [], cur: null, n: 1, away: [] });
const load = () => JSON.parse(localStorage.getItem(K) || 'null') || fresh();
const save = (s) => localStorage.setItem(K, JSON.stringify(s));
const people = (s) => N.map((n, i) => ({ id: 'p' + i, name: i === 9 ? s.name || 'You' : n })).filter((p) => (p.id === 'p9' ? s.name : idx(p) < SIZE - 1)).sort((a, b) => a.name.localeCompare(b.name));
const idx = (p) => +p.id.slice(1);

function prepare(s, part) {
  const ps = people(s);
  if (s.rounds.some((r) => r.part === part)) return;
  const add = (items, owners) => s.rounds.push({ id: s.n++, part, status: 'pending', ids: ps.map((p) => p.id), items, owners, ans: {} });
  if (part === 1) {
    for (const t of mix([...new Set(ps.map((p) => SONGS[idx(p)]))])) {
      const own = ps.filter((p) => SONGS[idx(p)] === t), k = key();
      add([{ key: k, song_id: '4uLU6hMCjMI75M1A2tKUQC', title: t, artist: ARTISTS[SONGS.indexOf(t)], image: null }], { [k]: own.map((p) => p.id) });
    }
    return;
  }
  const owners = {};
  let items;
  if (part === 2 || part === 4) {
    const v = part === 2 ? AGES : COUNTS;
    items = ps.map((p) => ({ key: key(), value: v[idx(p)], capacity: 1 })).sort((a, b) => a.value - b.value);
    items.forEach((it) => { owners[it.key] = ps.filter((p) => v[idx(p)] === it.value).map((p) => p.id); });
  } else if (part === 3) {
    items = mix(ps).map((p) => { const k = key(); owners[k] = [p.id]; return { key: k, genres: G[idx(p)], capacity: 1 }; });
  } else {
    const pod = (p) => (p.id === 'p9' && s.none ? null : PODS[idx(p)]);
    const names = mix([...new Set(ps.map(pod).filter(Boolean))]);
    if (ps.some((p) => !pod(p))) names.push(null);
    items = names.map((t) => { const k = key(), o = ps.filter((p) => pod(p) === t).map((p) => p.id); owners[k] = o; return { key: k, title: t, image: null, none: !t, capacity: o.length }; });
  }
  add(items, owners);
}
function points(r, a) {
  if (!a) return 0;
  if (r.part === 1) return Object.values(r.owners)[0].includes(a.player_id) ? 1 : 0;
  return Object.entries(a).filter(([p, k]) => r.owners[k]?.includes(p)).length;
}
function bots(s) {
  const r = s.rounds.find((x) => x.id === s.cur);
  if (r?.status !== 'open') return;
  for (const p of people(s)) {
    if (p.id === 'p1' && r.part === 2) continue; // Henrik's baby wakes up during the listening age part
    if (p.id === 'p9' || r.ans[p.id] || Math.random() > 0.3) continue;
    if (r.part === 1) r.ans[p.id] = { player_id: mix(Math.random() < 0.35 ? Object.values(r.owners)[0] : r.ids)[0] };
    else {
      const slots = mix(r.items.flatMap((i) => Array(i.capacity).fill(i.key)));
      r.ans[p.id] = Object.fromEntries(r.ids.map((id, i) => [id, slots[i]]));
    }
  }
}
// The answer comes out by itself once everyone who isn't away has answered.
function settle(s) {
  const r = s.rounds.find((x) => x.id === s.cur);
  if (r?.status === 'open') s.away = s.away.filter((p) => !r.ans[p]);
  if (r?.status === 'open' && people(s).every((p) => r.ans[p.id] || s.away.includes(p.id))) r.status = 'revealed';
}
function view(s) {
  bots(s); settle(s); save(s);
  const ps = people(s), r = s.rounds.find((x) => x.id === s.cur);
  const same = r ? s.rounds.filter((x) => x.part === r.part) : [];
  const done = s.rounds.filter((x) => x.status === 'revealed');
  return {
    phase: s.phase,
    me: s.name ? { id: 'p9', name: s.name, submitted: Object.fromEntries(KINDS.map((k) => [k, !!s.sub[k]])), no_podcast: s.none, away: s.away.includes('p9') } : null,
    players: ps.map((p) => ({ ...p, away: s.away.includes(p.id), here: p.id !== 'p5' || s.phase !== 'lobby' })),
    scores: ps.map((p) => ({ player_id: p.id, points: done.reduce((t, x) => t + points(x, x.ans[p.id]), 0) })),
    round: r ? {
      id: r.id, part: r.part, status: r.status, number: same.indexOf(r) + 1, total: same.length, player_ids: r.ids,
      guess_count: Object.keys(r.ans).length, my_answer: r.ans.p9 || null, items: r.items,
      reveal: r.status === 'revealed' ? { owners: r.owners, results: ps.map((p) => ({ player_id: p.id, points: points(r, r.ans[p.id]) })) } : null,
    } : null,
  };
}
const act = (f) => async (...a) => { const s = load(), out = f(s, ...a); save(s); return out; };
const host = (f) => act((s, c, ...a) => { if (c !== 'demo') throw new Error('Wrong host code'); return f(s, ...a); });

export const demo = {
  join: act((s, name) => { s.name = name; return { id: 'p9', token: 'demo' }; }),
  state: async () => view(load()),
  noPodcast: act((s, me, none) => { s.none = none; if (none) s.sub.podcast = false; }),
  back: act((s) => { s.away = s.away.filter((p) => p !== 'p9'); }),
  answer: act((s, me, round, a) => { const r = s.rounds.find((x) => x.id === round); if (r?.status !== 'open') throw new Error('Too late, the answer is out'); r.ans.p9 = a; settle(s); }),
  upload: act((s, me, kind) => { s.sub[kind] = true; if (kind === 'podcast') s.none = false; }),
  host: {
    login: async (c) => c === 'demo',
    state: host((s) => {
      const v = view(s);
      Object.assign(s, load());
      const r = s.rounds.find((x) => x.id === s.cur);
      return {
        phase: v.phase,
        players: v.players.map((p) => ({ ...p, submitted: p.id === 'p9' ? v.me.submitted : Object.fromEntries(KINDS.map((k) => [k, true])), no_podcast: p.id === 'p9' ? s.none : PODS[idx(p)] === null, ready: true })),
        parts: [1, 2, 3, 4, 5].map((part) => { const x = s.rounds.filter((q) => q.part === part); return { part, total: x.length, revealed: x.filter((q) => q.status === 'revealed').length, ready_players: v.players.length }; }),
        round: r ? { ...v.round, items: undefined, missing: v.players.filter((p) => !r.ans[p.id] && !p.away).map((p) => p.name) } : null,
      };
    }),
    next: host((s, part) => {
      prepare(s, part);
      const r = s.rounds.find((x) => x.part === part && x.status !== 'revealed');
      if (!r) return null;
      r.status = 'open'; s.cur = r.id; s.phase = 'playing';
      return r.id;
    }),
    reveal: host((s) => { const r = s.rounds.find((x) => x.id === s.cur); if (r?.status === 'open') { r.status = 'revealed'; s.away = people(s).map((p) => p.id).filter((p) => !r.ans[p]); } }),
    finish: host((s) => { s.phase = 'done'; }),
    lobby: host((s) => { s.phase = 'lobby'; s.cur = null; s.away = []; }),
    reset: host((s) => { s.rounds = []; s.cur = null; s.phase = 'lobby'; s.away = []; }),
    remove: host(() => { throw new Error('Not possible in practice mode'); }),
  },
};
