// Spogliatoio: invia le notifiche push. La chiama il database (pg_net) con la chiave segreta push_key del Vault.
// Chiavi (push_key, vapid_public, vapid_private) nel Vault del database, lette con public.push_cfg().
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) ?? '';
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
let cfg: Record<string, string> | null = null;
async function getCfg() {
  if (cfg) return cfg;
  let { data, error } = await db.rpc('push_cfg');
  if (error || !data?.push_key) throw new Error('config mancante');
  if (!data.vapid_private) { // primo avvio: crea le chiavi VAPID e le salva nel Vault
    const v = webpush.generateVAPIDKeys();
    await db.rpc('push_cfg_init', { p_public: v.publicKey, p_private: v.privateKey });
    ({ data } = await db.rpc('push_cfg'));
  }
  webpush.setVapidDetails('https://pianaecasti-oristano.github.io/spogliatoio/', data.vapid_public, data.vapid_private);
  return (cfg = data);
}
const APP = 'https://pianaecasti-oristano.github.io/spogliatoio/';
const COL: Record<string, string> = { '#ff5b14': 'Arancio', '#2456e8': 'Blu', '#f4f4f1': 'Bianco', '#1d1f24': 'Nero', '#d6223a': 'Rosso', '#ffc61a': 'Giallo', '#169c5a': 'Verde', '#7b3fe4': 'Viola', '#5bc2e7': 'Celeste' };
const cn = (c: string) => COL[c] ?? 'Squadra';
const when = (d: string) => new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }).format(new Date(d));
const hour = (d: string) => new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }).format(new Date(d));

// chi riceve cosa: preferenza da controllare e se servono solo i convocati che non hanno detto di no
const PREF: Record<string, string> = { conv: 'conv', rem: 'rem', full: 'full', drop: 'drop', promo: 'conv', kick: 'live', goal: 'live', end: 'mvp' };

Deno.serve(async req => {
  const c = await getCfg();
  if (req.method !== 'POST' || req.headers.get('x-push-key') !== c.push_key) return new Response('no', { status: 401 });
  const b = await req.json();
  if (b.t === 'init') return new Response('ok');
  const pref = PREF[b.t];
  if (!pref || !b.m) return new Response('skip');
  const { data: m } = await db.from('matches').select('*, groups(name)').eq('id', b.m).single();
  if (!m) return new Response('skip');
  const { data: pls } = await db.from('players').select('id, name, user_id, active, is_admin').eq('group_id', m.group_id);
  const pn = (id: string) => pls?.find(p => p.id === id)?.name ?? '?';
  const gname = m.groups?.name ?? 'Spogliatoio';
  const url = APP + '#m-' + m.id;
  let title = '', body = '', only: string[] | null = null;

  const score = async () => {
    const { data: ev } = await db.from('events').select('*').eq('match_id', m.id).eq('kind', 'g').order('created_at');
    const A: string[] = m.team_a?.p ?? [], B: string[] = m.team_b?.p ?? [];
    let a = 0, bb = 0;
    for (const e of ev ?? []) { const inA = A.includes(e.player_id), inB = B.includes(e.player_id); if (!inA && !inB) continue; if (inA !== !!e.own) a++; else bb++; }
    if (m.score_a != null) { a = m.score_a; bb = m.score_b; } // risultato scritto a mano dall'admin
    return { ev: ev ?? [], line: `${cn(m.team_a?.c)} ${a}–${bb} ${cn(m.team_b?.c)}`, A };
  };

  if (b.t === 'conv') { title = `Nuova partita · ${gname}`; body = `${when(m.starts_at)}${m.location ? ' · ' + m.location : ''}. Ci sei? Rispondi nell'app.`; }
  else if (b.t === 'rem') {
    const { data: cu } = await db.from('callups').select('player_id, status').eq('match_id', m.id);
    only = (cu ?? []).filter(c => c.status !== 'absent').map(c => c.player_id);
    const n = (cu ?? []).filter(c => c.status === 'present').length;
    title = `Oggi si gioca alle ${hour(m.starts_at)}`; body = `${m.location ? m.location + ' · ' : ''}${n} su ${m.fmt * 2} confermati. Se non ci sei, avvisa nell'app.`;
  }
  else if (b.t === 'full') { title = `Partita al completo · ${gname}`; body = `${when(m.starts_at)}: ci sono tutti i ${m.fmt * 2} giocatori.`; }
  else if (b.t === 'drop') {
    const { count } = await db.from('callups').select('*', { count: 'exact', head: true }).eq('match_id', m.id).eq('status', 'present');
    title = `${pn(b.p)} non c'è`; body = `Ha disdetto per ${when(m.starts_at)}. Confermati: ${count ?? 0} su ${m.fmt * 2}.`;
  }
  else if (b.t === 'promo') {
    only = [b.p];
    title = `Sei dentro! ⚽ · ${gname}`; body = `Si è liberato un posto per ${when(m.starts_at)}: da riserva passi tra i presenti. Se non puoi più, avvisa nell'app.`;
  }
  else if (b.t === 'kick') { const s = await score(); title = 'Si parte!'; body = `${s.line} · segui la diretta nell'app.`; }
  else if (b.t === 'goal') {
    const s = await score(), e = s.ev.find(x => x.id === b.e);
    if (!e) return new Response('skip');
    title = s.line;
    body = e.own ? `Autogol di ${pn(e.player_id)}` : `⚽ Gol di ${pn(e.player_id)}${e.assist_id ? ', assist ' + pn(e.assist_id) : ''}`;
    body += ` · ${e.minute}'`;
  }
  else if (b.t === 'end') { const s = await score(); title = `Finale: ${s.line}`; body = 'Vota l\'MVP nell\'app entro 48 ore.'; }

  // destinatari: giocatori attivi del gruppo con un account; chi ha fatto l'azione no, a meno che sia admin
  const users = [...new Set((pls ?? []).filter(p => p.active && p.user_id && (p.user_id !== b.by || p.is_admin) && (!only || only.includes(p.id))).map(p => p.user_id))];
  if (!users.length) return new Response('nobody');
  const { data: prefs } = await db.from('notify_prefs').select('user_id, prefs').in('user_id', users);
  const off = new Set((prefs ?? []).filter(r => r.prefs?.[pref] === false).map(r => r.user_id));
  const { data: subs } = await db.from('push_subs').select('*').in('user_id', users.filter(u => !off.has(u)));
  const msg = JSON.stringify({ title, body, url, tag: b.t === 'goal' || b.t === 'kick' || b.t === 'end' ? 'live-' + m.id : b.t + '-' + m.id });
  let sent = 0;
  await Promise.all((subs ?? []).map(async s => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, msg, { TTL: b.t === 'goal' ? 600 : 43200, urgency: 'high' }); sent++; }
    catch (err) { const c = (err as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await db.from('push_subs').delete().eq('endpoint', s.endpoint); }
  }));
  return new Response(JSON.stringify({ sent }), { headers: { 'Content-Type': 'application/json' } });
});
