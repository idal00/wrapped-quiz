// Talks to Supabase. The publishable key is meant to be public: tables are closed,
// and everything goes through functions that check the player token or host code.
const URL_ = 'https://tewfafdxileomptfxbhy.supabase.co';
const KEY = 'sb_publishable_1QXUh2IWwNHG8T4npxTJMA_WGdYDX-D';

async function rpc(fn, args = {}, wait = 15000) {
  const res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(wait),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.message || 'Something went wrong. Try again.');
  return data;
}

export const api = {
  join: (name) => rpc('wq_join', { p_name: name }),
  state: (me) => rpc('wq_get_state', { p_id: me?.id ?? null, p_token: me?.token ?? null }),
  none: (me, kind, none) => rpc(`wq_set_no_${kind}`, { p_id: me.id, p_token: me.token, p_none: none }),
  write: (me, answers) => rpc('wq_write', { p_id: me.id, p_token: me.token, p_answers: answers }),
  back: (me) => rpc('wq_set_back', { p_id: me.id, p_token: me.token }),
  answer: (me, round, answer) => rpc('wq_answer', { p_id: me.id, p_token: me.token, p_round: round, p_answer: answer }),
  async upload(me, kind, blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return rpc('wq_add_screenshot', { p_id: me.id, p_token: me.token, p_kind: kind, p_mime: blob.type, p_base64: btoa(bin) }, 60000);
  },
  host: {
    login: (c) => rpc('wq_host_login', { p_code: c }),
    state: (c) => rpc('wq_host_state', { p_code: c }),
    next: (c, part) => rpc('wq_host_next', { p_code: c, p_part: part }),
    reveal: (c) => rpc('wq_host_reveal', { p_code: c }),
    finish: (c) => rpc('wq_host_finish', { p_code: c }),
    lobby: (c) => rpc('wq_host_lobby', { p_code: c }),
    reset: (c) => rpc('wq_host_reset', { p_code: c }),
    remove: (c, id) => rpc('wq_host_remove_player', { p_code: c, p_player: id }),
  },
};
