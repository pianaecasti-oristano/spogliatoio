'use strict';
{
const H = 36e5, DAY = 864e5;
const CFG = window.SPOGLIATOIO_CONFIG || {};
const COL = [
  {n:'Arancio', c:'#ff5b14'}, {n:'Blu', c:'#2456e8'}, {n:'Bianco', c:'#f4f4f1'}, {n:'Nero', c:'#1d1f24'},
  {n:'Rosso', c:'#d6223a'}, {n:'Giallo', c:'#ffc61a'}, {n:'Verde', c:'#169c5a'}, {n:'Viola', c:'#7b3fe4'}, {n:'Celeste', c:'#5bc2e7'}
];
const MOD = {5:['2-2','1-2-1','3-1','2-1-1'], 7:['3-2-1','2-3-1','3-1-2','2-2-2'], 8:['3-3-1','3-2-2','2-3-2','3-1-3']};
const POS = [['P','Portiere'],['D','Difensore'],['C','Centrocampista'],['A','Attaccante'],['J','Jolly']];
const posName = k => (POS.find(x => x[0] === k) || POS[4])[1];
const KEEP = [0, 4, 5, 6, 8, 10];
// capacità della carta giocatore: ognuno si valuta da 1 a 10
const SK = [['vel','Velocità','VEL'],['tir','Tiro','TIR'],['pas','Passaggio','PAS'],['dri','Dribbling','DRI'],['dif','Difesa','DIF'],['fis','Fisico','FIS']];
const ovr = sk => sk ? Math.round(SK.reduce((t, [k]) => t + (sk[k] || 5), 0) / SK.length * 10) : null;
const AVC = ['#3b4150','#2456e8','#169c5a','#7b3fe4','#c2410c','#0e7490','#9d174d','#4d7c0f'];

/* ---------- stato ---------- */
let sb = null, user = null, loaded = false, dirty = false;
let P = [], G = [], M = [], F = [];
let route = 'home', mtab = {}, sel = null, dsel = null, ft = 'A', hf = {g:'', q:''}, evk = 'g', rks = 'g', lg = null, shot = null;
let recovering = false, authInfo = '', authKnown = false;
// schermata di avvio: resta almeno 1,2 s e sparisce quando l'app è pronta (al massimo dopo 6 s)
const T0 = Date.now();
function hideSplash() {
  const s = document.getElementById('splash'); if (!s || s.dataset.out) return;
  s.dataset.out = 1;
  setTimeout(() => { s.classList.add('out'); setTimeout(() => s.remove(), 500); }, Math.max(0, 1200 - (Date.now() - T0)));
}
setTimeout(hideSplash, 6000);
// notifiche push
const NOTI = [['conv','Nuova partita','quando l\'admin o il mister crea una partita e ti convoca'],['rem','Promemoria','circa 3 ore prima della partita'],
  ['full','Partita al completo','quando si arriva al numero giusto di giocatori'],['drop','Qualcuno non c\'è più','quando un confermato disdice'],
  ['live','Diretta','calcio d\'inizio, gol, assist, autogol e punteggio'],['mvp','Fine partita e voto MVP','risultato finale e invito a votare']];
let npref = {}, pushOn = null, pushBusy = false;
let authMode = 'in', authErr = '', joinInfo = null, joinCode = null, busy = false, installEvt = null;

/* ---------- helper ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pl = id => P.find(p => p.id === id) || {id, n:'?', r:3, pos:'J'};
const nm = id => esc(pl(id).n);
const injB = id => pl(id)?.inj ? ' <span class="inj" title="Infortunato" role="img" aria-label="infortunato">✚</span>' : '';
/* iniziali: prima lettera del nome + iniziale del cognome (o della seconda parte del nick, es. MaxLocomotiva90 → ML);
   con un nome solo, un'altra lettera del nome scelta in modo che nel gruppo non ci siano due iniziali uguali */
const iniOpts = n => {
  const w = String(n || '?').split(/[\s._\-'’]+|(?<=[a-zà-ÿ])(?=[A-Z])|(?<=[^\d])(?=\d)/).map(x => x.replace(/[^\p{L}\d]/gu, '')).filter(Boolean);
  if (!w.length) return ['?'];
  const f = w[0][0], o = [];
  if (w.length > 1) w.slice(1).forEach(x => o.push(f + x[0]));
  const rest = w.join('').slice(1), cons = [...rest].filter(c => !/[aeiouàèéìòù\d]/i.test(c)), voc = [...rest].filter(c => /[aeiouàèéìòù]/i.test(c));
  [...cons, ...voc, ...rest].forEach(c => o.push(f + c));
  o.push(f);
  return [...new Set(o.map(x => x.toUpperCase()))];
};
let iniP = null, iniM = {};
const ini = id => {
  if (iniP !== P) {
    iniP = P; iniM = {};
    const used = {};
    [...P].sort((a, b) => (iniOpts(b.n).length > 1 && /\s|[a-z][A-Z]/.test(b.n)) - (iniOpts(a.n).length > 1 && /\s|[a-z][A-Z]/.test(a.n)) || String(a.id).localeCompare(String(b.id))).forEach(p => {
      const u = used[p.g] = used[p.g] || new Set(), op = iniOpts(p.n), pick = op.find(x => !u.has(x)) || op[0];
      u.add(pick); iniM[p.id] = pick;
    });
  }
  return esc(iniM[id] || iniOpts(pl(id).n)[0]);
};
const hash = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };
const avc = id => AVC[hash(id) % AVC.length];
const av = (id, cls = '') => `<span class="av ${cls}" style="background:${avc(id)}">${ini(id)}</span>`;
const grp = id => G.find(g => g.id === id);
const mt = id => M.find(m => m.id === id) || (/^[0-9a-f]{8}$/.test(id) ? M.find(m => m.id.startsWith(id)) : undefined);
const colName = c => (COL.find(x => x.c === c) || {n:'Squadra'}).n;
const light = c => ['#f4f4f1','#ffc61a','#5bc2e7'].includes(c);
const tdot = c => `<span class="dot" style="background:${c}"></span>`;
const fmtD = (t, o) => new Date(t).toLocaleDateString('it-IT', o);
const hm = t => new Date(t).toLocaleTimeString('it-IT', {hour:'2-digit', minute:'2-digit'});
const day = t => fmtD(t, {weekday:'short', day:'numeric', month:'short'});
const sideOf = (m, p) => m.A.p.includes(p) ? 'A' : m.B.p.includes(p) ? 'B' : null;
// squadra a cui va il gol: l'autogol conta per gli avversari di chi l'ha fatto
const gs = (m, g) => { const s = sideOf(m, g.p); return g.o ? (s === 'A' ? 'B' : s === 'B' ? 'A' : null) : s; };
// risultato scritto a mano dall'admin (anche senza marcatori), altrimenti calcolato dai gol
const score = m => m.sa != null ? {a:m.sa, b:m.sb} : gscore(m);
const gscore = m => { let a = 0, b = 0; m.goals.forEach(g => { const s = gs(m, g); if (s === 'A') a++; else if (s === 'B') b++; }); return {a, b}; };
const tally = m => { const t = {}; Object.values(m.votes).forEach(p => t[p] = (t[p] || 0) + 1); return t; };
const leader = m => { const t = tally(m); let best = null; for (const k in t) if (!best || t[k] > t[best]) best = k; return best; };
const closed = m => m.st === 'done' && m.vd && Date.now() > m.vd;
const mvp = m => closed(m) ? leader(m) : null;
const counts = m => { const v = Object.values(m.cu); return {y:v.filter(x => x === 'present').length, n:v.filter(x => x === 'absent').length, w:v.filter(x => x === 'pending').length, r:v.filter(x => x === 'reserve').length, t:v.length || 1}; };
// riserve in ordine di risposta: la prima entra quando un presente rinuncia
const resQ = m => Object.keys(m.cu).filter(p => m.cu[p] === 'reserve').sort((a, b) => (m.ra[a] || Infinity) - (m.ra[b] || Infinity) || a.localeCompare(b));
const resN = (m, p) => resQ(m).indexOf(p) + 1;
const full = m => counts(m).y >= m.fmt * 2;
const meIn = gid => P.find(p => p.g === gid && p.uid === user?.id && p.act)?.id || null;
const isAdm = gid => !!P.find(p => p.g === gid && p.uid === user?.id && p.act && p.adm);
// mister: aggiunge giocatori, crea partite (modifica/elimina le sue) e compone le squadre
const isMis = gid => !!P.find(p => p.g === gid && p.uid === user?.id && p.act && p.mis);
const isStaff = gid => isAdm(gid) || isMis(gid);
const canEditM = m => isAdm(m.g) || (isMis(m.g) && m.cb === user?.id && m.st !== 'done');
const roleTag = x => x.adm ? ' · admin' : x.mis ? ' · mister' : '';
const myName = () => user?.user_metadata?.name || (user?.email || '').split('@')[0] || 'Io';
const opT = t => `${day(t)} alle ${hm(t)}`; // quando si attiva una partita programmata
const ymd = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const inviteUrl = g => location.origin + location.pathname + '#join-' + g.code;
// cronometro della diretta: secondi giocati, minuto corrente, mm:ss
const el = m => m.ca + (m.cs ? Math.max(0, (Date.now() - m.cs) / 1000) : 0);
const liveMin = m => Math.min(200, Math.floor(el(m) / 60) + 1);
const clock = s => { s = Math.floor(s); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
const defTab = m => m.st === 'done' ? 'tab' : m.cs ? 'live' : 'conv';
const pct = s => s.pr ? Math.round(s.w / s.pr * 100) : 0;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;

// giocatori in ordine di presenze (partite concluse giocate), poi per nome
const byPres = (ids, gid) => { const pr = Object.fromEntries(ids.map(p => [p, stats(p, gid).pr])); return ids.slice().sort((a, b) => pr[b] - pr[a] || pl(a).n.localeCompare(pl(b).n)); };
function stats(pid, gid) {
  const s = {pr:0, g:0, a:0, mvp:0, w:0, d:0, l:0};
  if (!pid) return s;
  M.filter(m => m.st === 'done' && (!gid || m.g === gid)).forEach(m => {
    const sd = sideOf(m, pid);
    if (sd) {
      s.pr++;
      const sc = score(m), mine = sd === 'A' ? sc.a : sc.b, oth = sd === 'A' ? sc.b : sc.a;
      if (mine > oth) s.w++; else if (mine < oth) s.l++; else s.d++;
    }
    m.goals.forEach(g => { if (g.p === pid && !g.o) s.g++; if (g.a === pid) s.a++; });
    if (mvp(m) === pid) s.mvp++;
  });
  return s;
}

/* ---------- messaggi ---------- */
let tt, back = null;
function toast(msg) {
  const t = document.getElementById('toast');
  document.getElementById('tmsg').textContent = msg;
  t.classList.add('open'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('open'), 3500);
}
const errMsg = e => {
  const m = e?.message || String(e);
  if (/Invalid login credentials/i.test(m)) return 'Email o password sbagliate.';
  if (/already registered/i.test(m)) return 'Questa email ha già un account: accedi.';
  if (/Password should be/i.test(m)) return 'La password deve avere almeno 6 caratteri.';
  if (/different from the old/i.test(m)) return 'La nuova password deve essere diversa da quella vecchia.';
  if (/rate limit/i.test(m)) return 'Troppe richieste in poco tempo: riprova più tardi.';
  if (/Email not confirmed/i.test(m)) return 'Conferma prima la tua email (controlla la posta).';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Connessione assente. Riprova.';
  if (/row-level security/i.test(m)) return 'Non hai il permesso per farlo.';
  return m;
};
async function db(q, ok) {
  const {data, error} = await q;
  if (error) { toast(errMsg(error)); await reload(); return null; }
  if (ok) toast(ok);
  return data ?? true;
}

/* ---------- dati ---------- */
async function reload() {
  if (!user) return;
  const t = n => sb.from(n).select('*');
  const r = await Promise.all([t('groups'), t('players'), t('matches'), t('callups'), t('events'), t('votes'), t('fields')]);
  const bad = r.find(x => x.error);
  if (bad) { toast(errMsg(bad.error)); return; }
  const [gr, pr, mr, cr, er, vr, fr] = r.map(x => x.data);
  F = fr.map(f => ({id:f.id, g:f.group_id, n:f.name, ad:f.address, lat:f.lat, lng:f.lng, sv:f.services || [], ph:f.phone, no:f.notes})).sort((a, b) => a.n.localeCompare(b.n));
  sb.from('notify_prefs').select('prefs').maybeSingle().then(({data}) => { if (data) npref = data.prefs || {}; });
  P = pr.map(r => ({id:r.id, n:r.name, r:r.level, pos:r.pos || 'J', sk:r.skills || null, uid:r.user_id, g:r.group_id, adm:r.is_admin, mis:!!r.is_coach, act:r.active, inj:!!r.injured}));
  G = gr.map(g => ({id:g.id, n:g.name, d:g.descr, c:g.color, code:g.invite_code, ru:g.rules || '',
    pl:P.filter(p => p.g === g.id && p.act).sort((a, b) => a.n.localeCompare(b.n)).map(p => p.id)}));
  M = mr.map(m => ({id:m.id, g:m.group_id, cb:m.created_by, caps:m.captains || [], dt:Date.parse(m.starts_at), loc:m.location, fid:m.field_id, fmt:m.fmt, st:m.status,
    A:{c:m.team_a.c, f:m.team_a.f, p:[...(m.team_a.p || [])]}, B:{c:m.team_b.c, f:m.team_b.f, p:[...(m.team_b.p || [])]},
    vd:m.vote_deadline ? Date.parse(m.vote_deadline) : null, cs:m.clock_start ? Date.parse(m.clock_start) : null, ca:m.clock_acc || 0, km:m.keeper_min ?? 6, sa:m.score_a, sb:m.score_b, lk:!!m.score_locked, op:m.opens_at ? Date.parse(m.opens_at) : null, cu:{}, ra:{}, goals:[], cards:[], votes:{}}));
  const byId = Object.fromEntries(M.map(m => [m.id, m]));
  const off = new Set(P.filter(p => !p.act).map(p => p.id));
  cr.forEach(c => { const m = byId[c.match_id]; if (m && !(m.st !== 'done' && off.has(c.player_id))) { m.cu[c.player_id] = c.status; m.ra[c.player_id] = c.responded_at ? Date.parse(c.responded_at) : 0; } });
  er.sort((a, b) => a.minute - b.minute).forEach(e => {
    const m = byId[e.match_id]; if (!m) return;
    if (e.kind === 'g') m.goals.push({id:e.id, p:e.player_id, a:e.assist_id, m:e.minute, o:!!e.own});
    else m.cards.push({id:e.id, p:e.player_id, k:e.card, m:e.minute});
  });
  vr.forEach(v => { if (byId[v.match_id]) byId[v.match_id].votes[v.voter_id] = v.player_id; });
  loaded = true; if (pushOn === null) checkPush();
  safeRender();
}
// non ridisegnare mentre l'utente scrive o trascina
function safeRender() {
  const a = document.activeElement;
  const typing = a && ['INPUT','SELECT','TEXTAREA'].includes(a.tagName);
  if (typing || drag || document.getElementById('ov').classList.contains('open')) { dirty = true; return; }
  dirty = false; render();
}
let rt;
const reloadSoon = () => { clearTimeout(rt); rt = setTimeout(reload, 500); };

/* ---------- viste ---------- */
function matchCard(m) {
  const d = new Date(m.dt), c = counts(m), s = score(m), g = grp(m.g), me = meIn(m.g);
  let right;
  if (m.st === 'done') right = `<span class="score">${tdot(m.A.c)}${s.a}–${s.b}${tdot(m.B.c)}</span>`;
  else if (m.op) right = `<span class="pill sp">🕒 Programmata</span>`;
  else if (m.cs) right = `<span class="pill on sp">● In diretta</span>`;
  else right = `<span class="pill sp ${m.cu[me] === 'pending' ? 'on' : m.cu[me] === 'reserve' ? 'rs' : ''}">${m.cu[me] === 'pending' ? 'Rispondi' : m.cu[me] === 'reserve' ? 'Riserva ' + resN(m, me) : c.y + '/' + m.fmt * 2 + ' presenti'}</span>`;
  return `<a class="card mc" href="#m-${m.id}">
    <span class="cal"><b>${d.getDate()}</b><span>${fmtD(m.dt, {month:'short'})}</span></span>
    <span style="flex:1"><span class="t">${esc(cap(fmtD(m.dt, {weekday:'long'})))} · ${hm(m.dt)}</span><br><span class="s">${G.length > 1 ? esc(g?.n) + ' · ' : ''}${esc(m.loc)}${m.op ? `<br>Si attiva ${opT(m.op)}` : ''}</span></span>
    ${right}</a>`;
}

function vAuth() {
  if (authMode === 'reset') {
    hd(`<div class="hero"><div class="kick">Password dimenticata</div><h1>Recupera l'accesso</h1><p>Ti mandiamo per email un link per scegliere una password nuova.</p></div>`);
    return `<div class="card auth"><form id="resetf">
      <div><label for="re">La tua email</label><input id="re" type="email" required autocomplete="email"></div>
      ${authErr ? `<p class="err">${esc(authErr)}</p>` : ''}${authInfo ? `<p class="ok">${esc(authInfo)}</p>` : ''}
      <button class="btn" style="width:100%" ${busy ? 'disabled' : ''}>${busy ? 'Un attimo…' : 'Mandami il link'}</button>
      <button type="button" class="btn ghost" style="width:100%" data-act="amode" data-v="in">Torna all'accesso</button>
      <p class="small mut">Non arriva niente? Guarda nello spam. Se ancora niente, chiedi all'admin del gruppo.</p></form></div>`;
  }
  const up = authMode === 'up';
  hd(`<div class="hero"><div class="kick">Calcetto tra amici</div><h1>${up ? 'Crea il tuo account' : 'Entra nello spogliatoio'}</h1>
    <p>Convocazioni, squadre, tabellino e voto del migliore in campo, condivisi con il tuo gruppo.</p></div>`);
  return `<img class="brand" src="icons/logo.png" alt="Terzo Tempo" width="520" height="561">
    ${joinCode ? '<div class="banner"><b>Ti hanno invitato in un gruppo.</b><br><span class="small mut">Accedi o crea un account per entrare.</span></div>' : ''}
    <div class="card auth"><div class="seg" style="margin-bottom:14px">
      <button class="${!up ? 'on' : ''}" data-act="amode" data-v="in" style="flex:1">Accedi</button>
      <button class="${up ? 'on' : ''}" data-act="amode" data-v="up" style="flex:1">Registrati</button></div>
    <form id="authf">
      ${up ? '<div><label for="an">Il tuo nome</label><input id="an" required maxlength="40" autocomplete="nickname" placeholder="Come ti chiamano al campo"></div>' : ''}
      <div><label for="ae">Email</label><input id="ae" type="email" required autocomplete="email"></div>
      <div><label for="ap">Password</label><input id="ap" type="password" required minlength="6" autocomplete="${up ? 'new-password' : 'current-password'}"></div>
      ${authErr ? `<p class="err">${esc(authErr)}</p>` : ''}
      <button class="btn" style="width:100%" ${busy ? 'disabled' : ''}>${busy ? 'Un attimo…' : up ? 'Crea account' : 'Accedi'}</button>
      ${up ? '<p class="small mut" style="text-align:center">Creando l\'account accetti l\'<a href="privacy.html">informativa sulla privacy</a>.</p>' : '<p class="small mut" style="text-align:center">Password dimenticata? Chiedi all\'admin del tuo gruppo.</p>'}
    </form></div>`;
}
function vNewPass() {
  const tmp = !recovering;
  hd(`<div class="hero"><div class="kick">${tmp ? 'Password provvisoria' : 'Recupero password'}</div><h1>Scegli una password nuova</h1>${tmp ? '<p>Sei entrato con la password provvisoria data dall\'admin. Scegline una tua per continuare.</p>' : ''}</div>`);
  return `<div class="card auth"><form id="npf">
    <div><label for="np1">Nuova password</label><input id="np1" type="password" required minlength="6" autocomplete="new-password"></div>
    <div><label for="np2">Ripetila</label><input id="np2" type="password" required minlength="6" autocomplete="new-password"></div>
    ${authErr ? `<p class="err">${esc(authErr)}</p>` : ''}
    <button class="btn" style="width:100%">Salva la password</button>
    ${tmp ? '<button type="button" class="btn ghost" style="width:100%" data-act="logout">Esci</button>' : ''}</form></div>`;
}

function vSetup() {
  hd(`<div class="hero"><h1>Connessione lenta</h1><p>L'app non si è caricata del tutto.</p></div>`);
  return `<div class="card" style="margin-top:18px"><p style="margin-bottom:12px">Controlla di avere rete e riprova.</p><button class="btn" style="width:100%" onclick="location.reload()">Riprova</button></div>`;
}

function vJoin() {
  hd(`<div class="hero"><div class="kick">Invito</div><h1>${joinInfo ? esc(joinInfo.name) : 'Gruppo'}</h1>${joinInfo?.descr ? `<p>${esc(joinInfo.descr)}</p>` : ''}</div>`);
  if (!joinInfo) return '<div class="load">Controllo l\'invito…</div>';
  if (joinInfo.bad) return '<p class="card empty" style="margin-top:18px">Questo invito non è valido. Chiedi all\'admin un link nuovo.</p>';
  const free = joinInfo.free || [];
  if (joinInfo.back) return `<div class="card" style="margin-top:18px"><p style="margin-bottom:12px">Eri in rosa come <b>${esc(joinInfo.back)}</b>. Tocca qui per rientrare: ritrovi presenze, gol e statistiche.</p>
    <button class="btn" style="width:100%" data-act="join" data-p="">Rientra come ${esc(joinInfo.back)}</button></div>`;
  return `<h2>Chi sei?</h2>
    ${free.length ? `<p class="small mut" style="margin-bottom:10px">Se l'admin ti ha già messo in rosa, tocca il tuo nome: ritrovi presenze e gol.</p>
    <div class="card"><div class="chips">${free.map(p => `<button class="chip btnlike" data-act="join" data-p="${p.id}"><span class="av" style="background:${avc(p.id)}">${esc(iniOpts(p.name)[0])}</span>${esc(p.name)}</button>`).join('')}</div></div>
    <p class="small mut" style="margin:14px 0 8px">Non ci sei?</p>` : ''}
    <button class="btn" style="width:100%" data-act="join" data-p="">Entra come ${esc(myName())}</button>`;
}

/* ---------- gruppo corrente ---------- */
let cg = localStorage.getItem('cg') || null;
const curG = () => grp(cg) || G[0] || null;
const setG = id => { cg = id; try { localStorage.setItem('cg', id); } catch {} };
function gHead(g, title, sub) {
  hd(`<div class="hero">${g ? `<button class="gsw" data-act="gsw"><span class="gi xs" style="background:${g.c}">${esc(g.n[0])}</span>${esc(g.n)}${G.length > 1 ? ' <span aria-hidden="true">▾</span>' : ''}</button>` : ''}<h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>`);
}
const joinForm = () => `<form id="joinf" class="card" style="margin-top:12px"><label for="jl">Hai un link d'invito? Incollalo qui</label>
  <div class="row" style="flex-wrap:nowrap;margin-top:6px"><input id="jl" placeholder="https://…#join-… oppure il codice" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Link d'invito"><button class="btn">Entra</button></div></form>`;
const noGroup = () => `<div class="card empty" style="margin-top:18px">Non sei ancora in nessun gruppo.<br>Entra con il link d'invito di un amico, oppure crea il tuo gruppo.</div>
  ${joinForm()}
  <button class="btn ghost" style="margin-top:12px;width:100%" data-act="newg">+ Crea un gruppo</button>`;

/* ---------- Partite ---------- */
function vMatches() {
  const g = curG();
  if (!g) { gHead(null, `Ciao ${esc(myName())}`); return noGroup(); }
  const adm = isAdm(g.id), ms = M.filter(m => m.g === g.id).sort((a, b) => a.dt - b.dt);
  const up = ms.filter(m => m.st === 'sched'), act = up.filter(m => !m.op), nx = act.find(m => m.dt > Date.now() - 6 * H) || act[0];
  gHead(g, nx ? 'La prossima partita' : 'Partite');
  let h = nAsk();
  if (nx) {
    const me = meIn(nx.g), r = nx.cu[me], c = counts(nx);
    h += `<section class="next" data-go="#m-${nx.id}">
      <svg width="200" height="200" viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="none" stroke="#fff" stroke-width="5"/><path d="M50 30l14 10-5 17H41l-5-17z" fill="#fff"/><path d="M50 30V8M64 40l20-8M59 57l12 18M41 57L29 75M36 40l-20-8" stroke="#fff" stroke-width="4"/></svg>
      <div class="small" style="font-weight:600">${nx.cs ? '● In diretta' : esc(nx.loc)}</div>
      <div class="big">${esc(day(nx.dt))} · ${hm(nx.dt)}</div>
      <div class="small">${c.y} presenti${c.r ? `, ${c.r} ${c.r === 1 ? 'riserva' : 'riserve'}` : ''}, ${c.w} in attesa</div>
      ${wxHtml(nx, 'nx')}
      ${me && nx.st === 'sched' ? `<div class="nxcu">${cuSeg(nx, me, true, true)}${full(nx) && r !== 'present' && r !== 'reserve' ? '<p class="small" style="margin-top:6px">Partita al completo: rispondendo Presente entri in riserva.</p>' : ''}</div>` : ''}
      <div class="row" style="margin-top:12px;justify-content:center"><a class="btn ghost nxopen" href="#m-${nx.id}">Apri</a></div></section>`;
  }
  const rest = up.filter(m => m !== nx);
  h += `<div class="row"><h2>In programma</h2>${isStaff(g.id) ? `<button class="btn sm sp" data-act="newm" data-g="${g.id}" style="margin-top:18px">+ Nuova partita</button>` : ''}</div>
    <div class="stack">${rest.map(matchCard).join('') || `<p class="card empty">${nx ? 'Nessun\'altra partita in programma.' : 'Nessuna partita in programma.'}</p>`}</div>`;
  const q = hf.q.trim().toLowerCase();
  const dn = ms.filter(m => m.st === 'done' && (!q || [...m.A.p, ...m.B.p].some(p => pl(p).n.toLowerCase().includes(q)))).reverse();
  h += `<h2>Giocate</h2>${ms.some(m => m.st === 'done') ? `<input id="hq" type="search" placeholder="Cerca le partite di un giocatore" value="${esc(hf.q)}" autocomplete="off" aria-label="Cerca per giocatore" style="margin-bottom:10px">` : ''}
    <div class="stack">${dn.map(m => {
      const s = score(m), w = mvp(m), sc = {};
      m.goals.forEach(x => { const k = x.o ? x.p + '|o' : x.p; sc[k] = (sc[k] || 0) + 1; });
      return `<a class="card" href="#m-${m.id}" style="display:block;text-decoration:none;color:inherit">
        <div class="row" style="flex-wrap:nowrap"><div><b>${esc(cap(fmtD(m.dt, {weekday:'long', day:'numeric', month:'long'})))}</b><br><span class="small mut">${esc(m.loc)}</span></div><span class="score">${tdot(m.A.c)}${s.a}–${s.b}${tdot(m.B.c)}</span></div>
        <p class="small" style="margin-top:8px"><span class="mut">Gol:</span> ${Object.entries(sc).map(([k, n]) => nm(k.split('|')[0]) + (k.endsWith('|o') ? ' (aut.)' : '') + (n > 1 ? ' ×' + n : '')).join(', ') || 'nessuno'}</p>
        <p class="small"><span class="mut">MVP:</span> ${w ? `<b>${nm(w)}</b>` : closed(m) ? 'nessuno' : 'voto in corso'}</p></a>`;
    }).join('') || `<p class="card empty">${q ? 'Nessuna partita trovata.' : 'Ancora nessuna partita giocata.'}</p>`}</div>`;
  return h;
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/* ---------- Giocatori ---------- */
function vPlayers() {
  const g = curG();
  if (!g) { gHead(null, 'Giocatori'); return noGroup(); }
  const adm = isAdm(g.id), me = meIn(g.id), list = byPres(g.pl, g.id);
  gHead(g, 'Giocatori', `${g.pl.length} in rosa${g.d ? ' · ' + esc(g.d) : ''}`);
  return `<h2>Rosa</h2><div class="card plist">${list.map(p => {
      const x = pl(p), s = stats(p, g.id);
      return `<a class="prow" href="#pl-${p}">${av(p)}<span class="pn"><b>${nm(p)}</b>${injB(p)}${x.sk ? ` <span class="ovr">${ovr(x.sk)}</span>` : ''}${p === me ? ' <span class="pill">tu</span>' : ''}<br>
        <span class="small mut">${posName(x.pos)} · livello ${x.r}${roleTag(x)}${!x.uid ? ' · senza account' : ''}</span></span>
        <span class="pc"><b>${s.pr}</b><span>pres.</span></span><span class="chev" aria-hidden="true">›</span></a>`;
    }).join('') || '<p class="empty">Nessun giocatore.</p>'}
    ${isStaff(g.id) ? `<form class="row" id="addp" data-g="${g.id}" style="margin-top:12px;flex-wrap:nowrap"><input id="np" placeholder="Nome nuovo giocatore" maxlength="40" autocomplete="off" aria-label="Nome nuovo giocatore"><button class="btn">Aggiungi</button></form>` : ''}</div>
    <p class="note" style="margin-top:8px">In ordine di presenze. Tocca un giocatore per vedere le sue statistiche${adm ? ' e modificarlo' : ''}.</p>`;
}

/* ---------- Gruppo: regole, invito, offrimi una birra ---------- */
const RULES_EX = `1. Conferma o disdici entro il giorno prima della partita.
2. Chi disdice all'ultimo cerca un sostituto.
3. Il campo si divide tra i presenti e si paga prima di giocare.
4. Al campo 10 minuti prima, scarpe già allacciate.
5. Niente entrate pericolose: si gioca per divertirsi.
6. Il terzo tempo non si salta.`;
// dentro l'app Android il banner non compare: Google Play limita i link a pagamenti esterni
const inTwa = (() => {
  try {
    if (new URLSearchParams(location.search).get('app') === 'android' || document.referrer.startsWith('android-app://it.terzotempo.app')) sessionStorage.setItem('twa', '1');
    return sessionStorage.getItem('twa') === '1';
  } catch { return false; }
})();
const DONATE = inTwa ? '' : (CFG.DONATE_URL || '').trim();
const donateCard = () => DONATE ? `<a class="donate" href="${esc(DONATE)}" target="_blank" rel="noopener"><span class="dic" aria-hidden="true">🍺</span><span><b>Ti piace Terzo Tempo?</b><br><span class="small">Offrimi una birra o un caffè: aiuta a tenere viva l'app.</span></span><span class="chev" aria-hidden="true">›</span></a>` : '';
function vGroup() {
  const g = curG();
  gHead(g, 'Gruppo', g?.d ? esc(g.d) : '');
  if (!g) return '<p class="card empty" style="margin-top:18px">Non sei ancora in un gruppo.</p>';
  const adm = isAdm(g.id);
  return `<h2>Regole del gruppo</h2><div class="card rules">${g.ru ? `<div class="rtext">${esc(g.ru)}</div>` : `<p class="empty" style="padding:6px 0">${adm ? 'Non hai ancora scritto le regole. Mettile qui: tutti i giocatori le trovano in questa scheda.' : "L'admin non ha ancora scritto le regole."}</p>`}
    ${adm ? `<button class="btn sm ${g.ru ? 'ghost' : ''}" style="margin-top:12px" data-act="rules" data-g="${g.id}">${g.ru ? 'Modifica le regole' : 'Scrivi le regole'}</button>` : ''}</div>
    <h2>Invita gli amici</h2><div class="card"><p class="small mut" style="margin-bottom:8px">Manda questo link nel gruppo WhatsApp: chi lo apre si registra ed entra nel gruppo. Chi è "senza account" può prendersi il suo nome.</p>
      <div class="invite"><span style="flex:1">${esc(inviteUrl(g))}</span></div>
      <div class="row" style="margin-top:10px"><button class="btn sm" data-act="share" data-g="${g.id}">Condividi link</button><a class="btn sm ghost" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Entra nel gruppo "${g.n}" su Terzo Tempo 👉 ${inviteUrl(g)}`)}">WhatsApp</a></div></div>
    <h2>Impostazioni</h2><div class="row">${adm ? `<button class="btn ghost" data-act="editg" data-g="${g.id}">Modifica gruppo</button>` : ''}<button class="btn ghost" data-act="leave" data-g="${g.id}">Esci dal gruppo</button></div>
    ${donateCard()}
    <img class="brand sm" src="icons/logo.png" alt="Terzo Tempo" width="520" height="561">`;
}

/* ---------- Statistiche ---------- */
const RK = [['g','Gol'],['a','Assist'],['mvp','MVP'],['pr','Presenze'],['w','% vittorie']];
function vStats() {
  const g = curG();
  if (!g) { gHead(null, 'Statistiche'); return noGroup(); }
  const me = meIn(g.id), done = M.filter(m => m.g === g.id && m.st === 'done');
  const rows = g.pl.map(p => ({p, ...stats(p, g.id)}));
  const goals = done.reduce((s, m) => { const x = score(m); return s + x.a + x.b; }, 0);
  gHead(g, 'Statistiche', `${done.length} ${done.length === 1 ? 'partita giocata' : 'partite giocate'}`);
  if (!done.length) return '<p class="card empty" style="margin-top:18px">Le statistiche compaiono dopo la prima partita conclusa.</p>';
  const best = (k, f = r => r[k]) => rows.filter(r => f(r) > 0).sort((a, b) => f(b) - f(a) || b.pr - a.pr)[0];
  const tops = [['Capocannoniere', best('g'), r => `${r.g} gol`], ['Assistman', best('a'), r => `${r.a} assist`], ['Più volte MVP', best('mvp'), r => `${r.mvp} MVP`],
    ['Più presente', best('pr'), r => `${r.pr} presenze`]];
  const k = RK.some(x => x[0] === rks) ? rks : 'g';
  const sorter = {g:(a, b) => b.g - a.g || b.a - a.a, a:(a, b) => b.a - a.a || b.g - a.g, mvp:(a, b) => b.mvp - a.mvp || b.g - a.g, pr:(a, b) => b.pr - a.pr || b.g - a.g, w:(a, b) => pct(b) - pct(a) || b.w - a.w || b.pr - a.pr}[k];
  rows.sort(sorter);
  const val = r => k === 'w' ? pct(r) + '%' : r[k];
  return `<div class="kpis" style="margin-top:18px">
      <div class="kpi"><b>${done.length}</b><span>Partite</span></div><div class="kpi a"><b>${goals}</b><span>Gol</span></div>
      <div class="kpi"><b>${(goals / done.length).toFixed(1).replace('.', ',')}</b><span>Gol a partita</span></div><div class="kpi"><b>${g.pl.length}</b><span>Giocatori</span></div></div>
    <div class="tops">${tops.filter(t => t[1]).map(([l, r, f]) => `<a class="card topc" href="#pl-${r.p}">${av(r.p)}<span><span class="small mut">${l}</span><br><b>${nm(r.p)}</b> <span class="small mut">${f(r)}</span></span></a>`).join('')}</div>
    <h2>Classifica</h2>
    <div class="seg scroll" role="group" aria-label="Ordina la classifica">${RK.map(([x, l]) => `<button class="${x === k ? 'on' : ''}" data-act="rks" data-v="${x}">${l}</button>`).join('')}</div>
    <div class="card plist" style="margin-top:10px">${rows.map((r, i) => `<a class="prow" href="#pl-${r.p}"><span class="rn">${i + 1}</span>${av(r.p)}<span class="pn"><b>${nm(r.p)}</b>${r.p === me ? ' <span class="pill">tu</span>' : ''}<br>
      <span class="small mut">${r.g} gol · ${r.a} assist · ${r.mvp} MVP · ${r.w}-${r.d}-${r.l}</span></span><span class="pc big"><b>${val(r)}</b></span></a>`).join('')}</div>
    <p class="note">V-P-S: vittorie, pareggi e sconfitte. Contano solo le partite concluse.</p>`;
}

/* ---------- Scheda del singolo giocatore ---------- */
function pCard(x, can) {
  const sk = x.sk, o = ovr(sk), c = grp(x.g)?.c || '#ff5b14';
  return `<div class="pcard" style="--pc:${c}">
    <div class="pc-top"><div class="pc-o"><b>${o ?? '?'}</b><span>${x.pos === 'J' ? 'JOLLY' : posName(x.pos).toUpperCase()}</span></div>
      <div class="pc-n">${av(x.id, 'lg')}<b>${esc(x.n)}${injB(x.id)}</b></div></div>
    <div class="pc-sk">${SK.map(([k, , ab]) => `<div><b>${sk ? sk[k] : '–'}</b><span>${ab}</span><i><em style="width:${sk ? sk[k] * 10 : 0}%"></em></i></div>`).join('')}</div>
    ${can ? `<button class="btn" data-act="skills" data-p="${x.id}">${sk ? 'Aggiorna le capacità' : 'Imposta le tue capacità'}</button>`
      : sk ? '' : '<p class="small" style="opacity:.75;text-align:center">Capacità non ancora impostate.</p>'}
  </div>`;
}
function vPlayer(id) {
  const x = P.find(p => p.id === id); if (!x) return loaded ? vPlayers() : '';
  const g = grp(x.g), s = stats(id, x.g), adm = isAdm(x.g), me = meIn(x.g) === id;
  hd(`<div class="hero"><div class="row" style="flex-wrap:nowrap;gap:16px">${av(id, 'lg')}<div><div class="kick" style="margin:0">${esc(g?.n)}</div><h1>${nm(id)}</h1>
    <p style="margin-top:4px">${posName(x.pos)} · livello ${x.r}${roleTag(x)}${!x.act ? ' · fuori rosa' : ''}${x.inj ? ' · <b style="color:#ff6b7f">infortunato</b>' : ''}</p></div></div></div>`);
  const ms = M.filter(m => m.g === x.g && m.st === 'done' && sideOf(m, id)).sort((a, b) => b.dt - a.dt);
  const gpm = s.pr ? (s.g / s.pr).toFixed(2).replace('.', ',') : '0';
  // serie di risultati
  const res = m => { const sd = sideOf(m, id), sc = score(m), a = sd === 'A' ? sc.a : sc.b, b = sd === 'A' ? sc.b : sc.a; return a > b ? 'V' : a < b ? 'S' : 'P'; };
  const form = ms.slice(0, 5).map(res);
  return `${pCard(x, me || (adm && !x.uid))}<div class="kpis" style="margin-top:10px">
      <div class="kpi"><b>${s.pr}</b><span>Presenze</span></div><div class="kpi a"><b>${s.g}</b><span>Gol</span></div>
      <div class="kpi"><b>${s.a}</b><span>Assist</span></div><div class="kpi"><b style="color:var(--gold)">${s.mvp}</b><span>MVP</span></div></div>
    <div class="kpis" style="margin-top:8px">
      <div class="kpi"><b style="color:#169c5a">${s.w}</b><span>Vittorie</span></div><div class="kpi"><b>${s.d}</b><span>Pareggi</span></div>
      <div class="kpi"><b style="color:#d6223a">${s.l}</b><span>Sconfitte</span></div><div class="kpi a"><b>${pct(s)}%</b><span>Vinte</span></div></div>
    <div class="card row" style="margin-top:10px;justify-content:space-between"><span><span class="small mut">Gol a partita</span><br><b style="font:800 26px 'Barlow Condensed'">${gpm}</b></span>
      <span style="text-align:right"><span class="small mut">${form.length > 1 ? `Ultime ${form.length} partite` : 'Ultima partita'}</span><br>${form.map(r => `<span class="res ${r}">${r}</span>`).join('') || '<span class="mut">—</span>'}</span></div>
    <h2>Partite giocate</h2><div class="stack">${ms.map(m => {
      const r = res(m), sc = score(m), gl = m.goals.filter(q => q.p === id && !q.o).length, as = m.goals.filter(q => q.a === id).length;
      return `<a class="card mc" href="#m-${m.id}"><span class="res ${r} lg">${r}</span><span style="flex:1"><span class="t">${esc(cap(fmtD(m.dt, {weekday:'short', day:'numeric', month:'short'})))}</span><br>
        <span class="s">${[gl ? gl + (gl > 1 ? ' gol' : ' gol') : '', as ? as + ' assist' : '', mvp(m) === id ? 'MVP' : ''].filter(Boolean).join(' · ') || 'nessun gol o assist'}</span></span>
        <span class="score">${tdot(m.A.c)}${sc.a}–${sc.b}${tdot(m.B.c)}</span></a>`;
    }).join('') || '<p class="card empty">Nessuna partita giocata finora.</p>'}</div>
    ${(me || adm) && x.act ? `<button class="btn ghost ${x.inj ? '' : 'danger-t'}" style="margin-top:22px;width:100%" data-act="inj" data-p="${id}">${x.inj ? (me ? '✓ Sono guarito, togli infortunato' : '✓ Guarito, togli infortunato') : (me ? '✚ Sono infortunato' : '✚ Segna come infortunato')}</button>` : ''}
    ${adm ? `<button class="btn ghost" style="margin-top:10px;width:100%" data-act="editp" data-p="${id}">Modifica nome, ruolo, livello</button>
      ${x.uid && x.uid !== user.id && x.act && !x.adm ? `<button class="btn ghost" style="margin-top:10px;width:100%" data-act="tpw0" data-p="${id}">Password provvisoria</button>` : ''}
      ${x.uid !== user.id && x.act ? `<button class="btn ghost danger-t" style="margin-top:10px;width:100%" data-act="rmp0" data-p="${id}">Togli dalla rosa</button>` : ''}` : me ? '<p class="note">Il tuo ruolo preferito lo cambi dal Profilo.</p>' : ''}
    ${me ? vNotif() : ''}`;
}

/* ---------- messaggi WhatsApp pronti (l'app li scrive, tu premi invio) ---------- */
const EMO = {'#ff5b14':'🟠','#2456e8':'🔵','#f4f4f1':'⚪','#1d1f24':'⚫','#d6223a':'🔴','#ffc61a':'🟡','#169c5a':'🟢','#7b3fe4':'🟣','#5bc2e7':'🩵'};
const numEmo = n => n <= 10 ? (n === 10 ? '🔟' : n + '\uFE0F\u20E3') : n + '.';
const waUrl = t => 'https://wa.me/?text=' + encodeURIComponent(t);
function waMsgs(m) {
  const url = location.origin + location.pathname + '#m-' + m.id.slice(0, 8), need = m.fmt * 2;
  const when = `${cap(fmtD(m.dt, {weekday:'long', day:'numeric', month:'long'}))}, ${hm(m.dt)}`;
  const today = new Date(m.dt).toDateString() === new Date().toDateString();
  const who = st => Object.keys(m.cu).filter(p => m.cu[p] === st).map(p => pl(p).n);
  const list = a => a.map((n, i) => `${numEmo(i + 1)} ${n}`).join('\n');
  const out = [];
  if (m.st !== 'done') {
    const y = who('present'), w = who('pending'), miss = need - y.length, rs = resQ(m).map(p => pl(p).n);
    const rl = rs.length ? `\n🟡 Riserve:\n${list(rs)}` : '';
    out.push(['Convocazione', `⚽ *${when}*\n📍 ${m.loc}${hasPos(fd(m.fid)) ? `\n🗺️ ${gmaps(fd(m.fid))}` : ''}${y.length ? `\n✅ Ci sono (${y.length}/${need}):\n${list(y)}` : ''}\nConvocazioni aperte, rispondi qui 👉 ${url}`]);
    out.push([today ? 'Promemoria di oggi' : 'Chi c\'è finora', `⏰ *${today ? 'Oggi, ' + hm(m.dt) : when}* · ${m.loc}\n✅ Ci sono (${y.length}/${need}):${y.length ? '\n' + list(y) : ' ancora nessuno'}${w.length ? `\n❓ ${w.length === 1 ? '1 non ha' : w.length + ' non hanno'} ancora risposto` : ''}${rl}\n${miss > 0 ? (miss === 1 ? 'Manca 1 giocatore.' : `Mancano ${miss} giocatori.`) : 'Siamo al completo! 💪'}\n👉 ${url}`]);
    if (y.length) out.push(['Convocazioni chiuse', `🔒 *Convocazioni chiuse*\n📅 ${when} · ${m.loc}\n✅ Giocano (${y.length}/${need}):\n${list(y)}${rl}\n${miss > 0 ? `⚠️ ${miss === 1 ? 'Manca ancora 1 giocatore.' : `Mancano ancora ${miss} giocatori.`}` : 'Ci vediamo in campo! ⚽'}\n👉 ${url}`]);
    if (miss > 0) out.push(['Cerchiamo giocatori', `🆘 ${miss === 1 ? 'Manca *1 giocatore*' : `Mancano *${miss} giocatori*`}\n📅 ${when} · ${m.loc}${y.length ? `\n✅ Ci sono (${y.length}/${need}):\n${list(y)}` : ''}\nChi viene? 👉 ${url}`]);
  }
  if (m.A.p.length || m.B.p.length) out.push(['Squadre', `*Squadre · ${day(m.dt)}*\n${['A','B'].map(t => `\n${EMO[m[t].c] || '▪️'} *${colName(m[t].c)}*\n${list(m[t].p.map(p => pl(p).n)) || '—'}`).join('\n')}\n\n👉 ${url}`]);
  if (m.st === 'done') {
    const sc = score(m), gl = {};
    m.goals.filter(q => !q.o).forEach(q => gl[q.p] = (gl[q.p] || 0) + 1);
    const mk = Object.entries(gl).sort((a, b) => b[1] - a[1]).map(([p, n]) => `⚽ ${pl(p).n}${n > 1 ? ' ×' + n : ''}`).join('\n');
    const mv = mvp(m);
    out.unshift(['Risultato', `🏁 *${EMO[m.A.c] || ''} ${colName(m.A.c)} ${sc.a}–${sc.b} ${colName(m.B.c)} ${EMO[m.B.c] || ''}*\n${day(m.dt)}${mk ? `\n\n${mk}` : ''}${mv ? `\n\n🏆 MVP: ${pl(mv).n}` : m.vd && Date.now() < m.vd ? `\n\n🗳️ Votate l'MVP entro ${fmtD(m.vd, {weekday:'short', day:'numeric'})}, ${hm(m.vd)}` : ''}\n👉 ${url}`]);
  }
  return out;
}
function waModal(m, intro) {
  modal(`<h3 style="font-size:26px">Avvisa su WhatsApp</h3><p class="small mut" style="margin-top:4px">${intro || 'Scegli il messaggio: si apre WhatsApp già scritto, tu scegli il gruppo o la persona e premi invio.'}</p>
    <div class="wams">${waMsgs(m).map(([t, x]) => `<div class="wam"><b>${t}</b><div class="wap">${esc(x)}</div><a class="btn sm" target="_blank" rel="noopener" href="${waUrl(x)}">Manda</a></div>`).join('')}</div>
    <button class="btn ghost" style="width:100%;margin-top:12px" data-act="cancel">Chiudi</button>`);
}

/* ---------- Campi: mappa, indicazioni, servizi ---------- */
const SV = [['spo','👕','Spogliatoi'],['doc','🚿','Docce'],['cal','♨️','Acqua calda'],['bag','🚻','Bagni'],['bar','☕','Bar'],['par','🅿️','Parcheggio'],
  ['cop','🏠','Coperto'],['luc','💡','Luci per la sera'],['sin','🌱','Erba sintetica'],['def','❤️','Defibrillatore']];
const PINI = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>';
const fd = id => id ? F.find(f => f.id === id) : null;
const hasPos = f => f && f.lat != null && f.lng != null;
const gmaps = f => hasPos(f) ? `https://www.google.com/maps/dir/?api=1&destination=${f.lat},${f.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(f.ad || f.n)}`;
const waze = f => `https://waze.com/ul?ll=${f.lat},${f.lng}&navigate=yes`;
const amaps = f => `https://maps.apple.com/?daddr=${f.lat},${f.lng}`;

/* ---------- Meteo al campo (Open-Meteo: gratuito, senza chiave) ---------- */
const WX_DAYS = 10, WX_TTL = 30 * 6e4;
const wxC = (() => { try { return JSON.parse(localStorage.getItem('wx') || '{}'); } catch { return {}; } })(), wxBusy = {};
const wxKey = f => `${(+f.lat).toFixed(2)},${(+f.lng).toFixed(2)}`;
function wxLoad(k) {
  const c = wxC[k];
  if (wxBusy[k] || (c && Date.now() - (c.at || c.fail) < (c.t ? WX_TTL : 5 * 6e4))) return;
  wxBusy[k] = 1;
  const [la, lo] = k.split(','), ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 10000);
  fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,is_day&daily=sunset&timezone=auto&timeformat=unixtime&forecast_days=16`, {signal: ctl.signal})
    .then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => {
      const h = d.hourly, ms = a => a.map(x => x * 1000);
      wxC[k] = {at: Date.now(), t: ms(h.time), te: h.temperature_2m, pp: h.precipitation_probability, mm: h.precipitation, wc: h.weather_code, ws: h.wind_speed_10m, dy: h.is_day, ss: ms(d.daily.sunset || [])};
      for (const x in wxC) if (Date.now() - (wxC[x].at || wxC[x].fail) > DAY) delete wxC[x];
      try { localStorage.setItem('wx', JSON.stringify(wxC)); } catch {}
    }).catch(() => { if (!wxC[k]?.t) wxC[k] = {fail: Date.now()}; else wxC[k].at = Date.now() - WX_TTL + 5 * 6e4; })
    .finally(() => { clearTimeout(to); delete wxBusy[k]; wxPaint(); });
}
// previsione per l'ora della partita (l'ora del calcio d'inizio e quella dopo)
function wxOf(m) {
  const f = fd(m.fid), now = Date.now();
  if (!hasPos(f) || m.st === 'done' || m.dt < now - 3 * H) return null;
  if (m.dt > now + WX_DAYS * DAY) return {far: m.dt - WX_DAYS * DAY};
  const k = wxKey(f), c = wxC[k];
  wxLoad(k);
  if (!c?.t) return c?.fail ? null : {wait: 1};
  let i = -1; c.t.forEach((t, x) => { if (t <= m.dt) i = x; });
  if (i < 0 || i >= c.t.length - 1 && c.t[i] < m.dt - H) return null;
  const j = Math.min(i + 1, c.t.length - 1), both = a => [a[i], a[j]].filter(v => v != null);
  const pp = both(c.pp), ss = c.ss.find(t => new Date(t).toDateString() === new Date(m.dt).toDateString());
  return {k, i, wc: Math.max(...both(c.wc)), dy: c.dy[i], te: Math.round(c.te[i]), pp: pp.length ? Math.max(...pp) : null,
    mm: both(c.mm).reduce((s, v) => s + v, 0), ws: Math.round(Math.max(...both(c.ws))), ss};
}
const wxIco = (c, d) => c === 0 ? (d ? '☀️' : '🌙') : c <= 2 ? (d ? '🌤️' : '☁️') : c === 3 ? '☁️' : c <= 48 ? '🌫️' : c <= 57 ? '🌦️' : c <= 67 ? '🌧️' : c <= 77 ? '🌨️' : c <= 82 ? '🌦️' : c <= 86 ? '🌨️' : '⛈️';
const wxTxt = c => c === 0 ? 'Sereno' : c <= 2 ? 'Poco nuvoloso' : c === 3 ? 'Nuvoloso' : c <= 48 ? 'Nebbia' : c <= 57 ? 'Pioggerella' : c <= 67 ? 'Pioggia' : c <= 77 ? 'Neve' : c <= 82 ? 'Rovesci' : c <= 86 ? 'Neve' : 'Temporale';
const wxRain = p => p <= 20 ? 'improbabile' : p <= 50 ? 'possibile' : p <= 75 ? 'probabile' : 'quasi certa';
const wxBar = p => `<span class="wxbar" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}" aria-label="Probabilità di pioggia ${p}%"><i style="left:${p}%"></i></span>`;
// kind: 'nx' riquadro arancione della prossima partita, 'mh' intestazione della partita
function wxHtml(m, kind) {
  const w = wxOf(m); if (!w) return '';
  const tag = kind === 'mh' && w.i != null ? `button type="button" data-act="wx" data-m="${m.id}"` : 'div';
  let in_;
  if (w.far) in_ = `<span class="wxi">🌦️</span><span class="wxt small">Previsione meteo disponibile da ${esc(day(w.far))}</span>`;
  else if (w.wait) in_ = `<span class="wxi">⏳</span><span class="wxt small">Meteo in arrivo…</span>`;
  else in_ = `<span class="wxi">${wxIco(w.wc, w.dy)}</span><span class="wxt"><b>${w.te}° · ${wxTxt(w.wc)}</b>${w.pp != null ? `<span class="wxr"><span class="small">Pioggia ${w.pp}% · ${wxRain(w.pp)}</span>${wxBar(w.pp)}</span>` : ''}</span>${kind === 'mh' ? '<span class="chev" aria-hidden="true">›</span>' : ''}`;
  return `<${tag} class="wx wx-${kind}" data-wx="${m.id}" data-k="${kind}"${kind === 'mh' && w.i != null ? ' aria-label="Meteo della partita, dettagli"' : ''}>${in_}</${tag.split(' ')[0]}>`;
}
function wxPaint() {
  document.querySelectorAll('[data-wx]').forEach(el => { const m = mt(el.dataset.wx); el.outerHTML = (m && wxHtml(m, el.dataset.k)) || ''; });
}
function wxModal(m) {
  const w = wxOf(m), c = w && wxC[w.k]; if (!c?.t) return;
  const rows = [];
  for (let x = Math.max(0, w.i - 1); x <= Math.min(c.t.length - 1, w.i + 2); x++) {
    const p = c.pp[x];
    rows.push(`<div class="wxh${x === w.i ? ' on' : ''}"><b>${hm(c.t[x])}</b><span class="wxi">${wxIco(c.wc[x], c.dy[x])}</span><span>${Math.round(c.te[x])}°</span>
      <span class="wxhp">${p != null ? `<span class="small">${p}%${c.mm[x] ? ` · ${String(c.mm[x]).replace('.', ',')} mm` : ''}</span>${wxBar(p)}` : '<span class="small mut">—</span>'}</span><span class="small mut">${Math.round(c.ws[x])} km/h</span></div>`);
  }
  modal(`<h3 style="font-size:26px">Meteo al campo</h3><p class="small mut" style="margin-top:4px">${esc(fd(m.fid)?.n || m.loc)} · ${esc(day(m.dt))} · calcio d'inizio alle ${hm(m.dt)}</p>
    <div class="card wxbig"><span class="wxi">${wxIco(w.wc, w.dy)}</span><span><b style="font:800 30px 'Barlow Condensed'">${w.te}°</b> ${wxTxt(w.wc)}<br>
      <span class="small mut">Vento fino a ${w.ws} km/h${w.ss ? ` · tramonto alle ${hm(w.ss)}` : ''}</span></span></div>
    ${w.pp != null ? `<p style="margin-top:12px"><b>Pioggia ${w.pp}%</b> · ${wxRain(w.pp)}</p>${wxBar(w.pp)}<div class="wxsc small mut"><span>0%</span><span>50%</span><span>100%</span></div>` : ''}
    <h2 style="font-size:20px;margin-top:18px">Ora per ora</h2><div class="card wxhs">${rows.join('')}</div>
    <p class="note">Probabilità di pioggia: la più alta tra l'ora del calcio d'inizio e quella dopo. Previsioni di Open-Meteo, aggiornate ogni mezz'ora; compaiono ${WX_DAYS} giorni prima della partita e sono più affidabili man mano che si avvicina.</p>
    <button class="btn ghost" style="width:100%;margin-top:12px" data-act="cancel">Chiudi</button>`);
}
const svChips = (sv, all) => (all ? SV : SV.filter(x => sv.includes(x[0]))).map(([k, e, n]) => `<span class="pill sv ${sv.includes(k) ? 'on' : ''}">${e} ${n}</span>`).join('');
function fieldSel(gid, fid, loc) {
  const fs = F.filter(f => f.g === gid), cur = fd(fid) ? fid : fs.find(f => f.n.toLowerCase() === (loc || '').trim().toLowerCase())?.id || (fs.length ? fs[0].id : '');
  return `<div><label for="nfi">Campo</label><select id="nfi" onchange="document.getElementById('nlw').hidden = this.value !== ''">${fs.map(f => `<option value="${f.id}" ${f.id === cur ? 'selected' : ''}>${esc(f.n)}</option>`).join('')}<option value="" ${cur ? '' : 'selected'}>Altro campo (scrivi il nome)</option></select></div>
    <div id="nlw" ${cur ? 'hidden' : ''}><label for="nl">Nome del campo</label><input id="nl" maxlength="60" value="${cur ? '' : esc(loc || '')}"></div>`;
}
function fieldVal() {
  const f = fd(document.getElementById('nfi')?.value);
  return f ? {field_id: f.id, location: f.n} : {field_id: null, location: (document.getElementById('nl')?.value || '').trim()};
}
function vFields() {
  const g = curG();
  if (!g) { gHead(null, 'Campi'); return noGroup(); }
  const adm = isAdm(g.id), fs = F.filter(f => f.g === g.id), pos = fs.filter(hasPos);
  const used = id => M.filter(m => m.fid === id).length;
  gHead(g, 'Campi', fs.length ? `${fs.length} ${fs.length === 1 ? 'campo' : 'campi'} del gruppo` : '');
  return `${pos.length ? `<div class="map" id="map" data-ids="${pos.map(f => f.id).join(',')}"></div>` : ''}
    <div class="row"><h2>Dove giochiamo</h2>${adm ? `<button class="btn sm sp" data-act="newf" data-g="${g.id}" style="margin-top:18px">+ Nuovo campo</button>` : ''}</div>
    <div class="stack">${fs.map(f => `<a class="card fcard" href="#f-${f.id}"><span class="fpin ${hasPos(f) ? '' : 'off'}">${PINI}</span><span style="flex:1;min-width:0"><b>${esc(f.n)}</b><br>
      <span class="small mut">${esc(f.ad) || (adm ? 'Manca l\'indirizzo: tocca per completarlo' : 'Indirizzo non inserito')}${used(f.id) ? ` · ${used(f.id)} ${used(f.id) === 1 ? 'partita' : 'partite'}` : ''}</span>
      ${f.sv.length ? `<span class="svs">${SV.filter(x => f.sv.includes(x[0])).map(x => `<span title="${x[2]}">${x[1]}</span>`).join('')}</span>` : ''}</span><span class="mut">›</span></a>`).join('')
      || `<p class="card empty">Nessun campo ancora.${adm ? ' Aggiungi quelli dove giocate: indirizzo, mappa e servizi.' : ' L\'admin del gruppo può aggiungerli.'}</p>`}</div>`;
}
function vField(id) {
  const f = fd(id); if (!f) return loaded ? vFields() : '';
  const adm = isAdm(f.g), ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const ms = M.filter(m => m.fid === f.id), nx = ms.filter(m => m.st === 'sched').sort((a, b) => a.dt - b.dt)[0];
  hd(`<div class="hero"><div class="kick">Campo</div><h1>${esc(f.n)}</h1>${f.ad ? `<p>${esc(f.ad)}</p>` : ''}</div>`);
  return `${hasPos(f) ? `<div class="map" id="map" data-ids="${f.id}"></div>
      <div class="dirs"><a class="btn" target="_blank" rel="noopener" href="${gmaps(f)}">${PINI} Google Maps</a><a class="btn ghost" target="_blank" rel="noopener" href="${waze(f)}">Waze</a>${ios ? `<a class="btn ghost" target="_blank" rel="noopener" href="${amaps(f)}">Mappe</a>` : ''}</div>`
    : `<p class="card empty" style="margin-top:18px">Posizione non ancora inserita.${f.ad ? ` <a href="${gmaps(f)}" target="_blank" rel="noopener">Cerca l'indirizzo su Google Maps</a>` : ''}</p>`}
    <h2>Servizi</h2><div class="card"><div class="svwrap">${svChips(f.sv, true)}</div></div>
    ${f.ph || f.no ? `<h2>Info</h2><div class="card">${f.ph ? `<p>📞 <a href="tel:${esc(f.ph.replace(/[^+\d]/g, ''))}">${esc(f.ph)}</a></p>` : ''}${f.no ? `<p class="small" style="white-space:pre-wrap;margin-top:${f.ph ? 8 : 0}px">${esc(f.no)}</p>` : ''}</div>` : ''}
    ${nx ? `<h2>Prossima partita qui</h2><div class="stack">${matchCard(nx)}</div>` : ''}
    <p class="note">${ms.filter(m => m.st === 'done').length} partite giocate qui.</p>
    ${adm ? `<button class="btn ghost" style="margin-top:18px;width:100%" data-act="editf" data-f="${f.id}">Modifica campo</button>
      <button class="btn ghost danger-t" style="margin-top:10px;width:100%" data-act="delf0" data-f="${f.id}">Elimina campo</button>` : ''}`;
}
function fieldForm(f, gid) {
  f = f || {n:'', ad:'', lat:null, lng:null, sv:[], ph:'', no:''};
  modal(`<h3 style="font-size:26px">${f.id ? 'Modifica campo' : 'Nuovo campo'}</h3><form id="fdf" data-f="${f.id || ''}" data-g="${gid}">
    <div><label for="fn">Nome</label><input id="fn" required maxlength="60" value="${esc(f.n)}" placeholder="Es. Campo Sa Rodia"></div>
    <div><label for="fa">Indirizzo</label><div class="row" style="flex-wrap:nowrap"><input id="fa" maxlength="200" value="${esc(f.ad)}" placeholder="Via, città, o link di Google Maps"><button type="button" class="btn ghost" data-act="geo">Cerca</button></div><div id="fres" class="geores"></div></div>
    <div class="map sm" id="fmap" data-lat="${f.lat ?? ''}" data-lng="${f.lng ?? ''}"></div>
    <p class="small mut" id="fpos">${hasPos(f) ? 'Posizione segnata. Tocca la mappa per spostarla.' : 'Cerca l\'indirizzo, incolla il link del campo da Google Maps, oppure tocca la mappa nel punto giusto.'}</p>
    <button type="button" class="btn ghost" style="width:100%" data-act="geome">📍 Sono al campo: usa la mia posizione</button>
    <div><label>Servizi</label><div class="svwrap">${SV.map(([k, e, n]) => `<button type="button" class="pill sv ${f.sv.includes(k) ? 'on' : ''}" data-act="svt" data-k="${k}" aria-pressed="${f.sv.includes(k)}">${e} ${n}</button>`).join('')}</div></div>
    <div><label for="fp">Telefono (facoltativo)</label><input id="fp" type="tel" maxlength="30" value="${esc(f.ph)}"></div>
    <div><label for="fno">Note (facoltative)</label><textarea id="fno" maxlength="500" rows="3" placeholder="Prezzo, come prenotare, ingresso…">${esc(f.no)}</textarea></div>
    <div class="row"><button type="button" class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp">Salva</button></div></form>`);
  setTimeout(mountFormMap, 60);
}
// mappe (Leaflet + OpenStreetMap), caricate solo quando servono
let LL = null, maps = [];
const leaflet = () => LL || (LL = new Promise((ok, ko) => {
  const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'vendor/leaflet/leaflet.css'; document.head.append(c);
  const s = document.createElement('script'); s.src = 'vendor/leaflet/leaflet.js'; s.onload = () => ok(window.L); s.onerror = () => { LL = null; ko(); }; document.head.append(s);
}));
const pinIcon = L => L.divIcon({className: 'mpin', html: '<span></span>', iconSize: [30, 30], iconAnchor: [15, 30], popupAnchor: [0, -28]});
const tiles = L => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '© OpenStreetMap'});
async function mountMaps() {
  maps.forEach(x => x.remove()); maps = [];
  const el = document.getElementById('map'); if (!el) return;
  let L; try { L = await leaflet(); } catch { el.innerHTML = '<p class="small mut" style="padding:14px">Mappa non disponibile senza rete.</p>'; return; }
  if (!el.isConnected) return;
  const fs = el.dataset.ids.split(',').map(fd).filter(hasPos);
  const mp = L.map(el, {scrollWheelZoom: false}); maps.push(mp); tiles(L).addTo(mp);
  fs.forEach(f => { const mk = L.marker([f.lat, f.lng], {icon: pinIcon(L)}).addTo(mp); if (fs.length > 1) mk.bindPopup(`<b>${esc(f.n)}</b><br><a href="#f-${f.id}">Apri</a> · <a href="${gmaps(f)}" target="_blank" rel="noopener">Indicazioni</a>`); });
  if (fs.length === 1) mp.setView([fs[0].lat, fs[0].lng], 16); else mp.fitBounds(fs.map(f => [f.lat, f.lng]), {padding: [30, 30], maxZoom: 15});
}
let fmap = null, fmk = null;
async function mountFormMap() {
  const el = document.getElementById('fmap'); if (!el) return;
  let L; try { L = await leaflet(); } catch { el.hidden = true; return; }
  if (fmap) fmap.remove();
  const lat = parseFloat(el.dataset.lat), lng = parseFloat(el.dataset.lng), ok = !isNaN(lat) && !isNaN(lng);
  const g = F.filter(f => f.g === document.getElementById('fdf').dataset.g && hasPos(f))[0];
  fmap = L.map(el); tiles(L).addTo(fmap); fmk = null;
  fmap.setView(ok ? [lat, lng] : g ? [g.lat, g.lng] : [39.9, 8.59], ok ? 16 : g ? 13 : 12); // senza campi: Oristano
  if (ok) setPin(lat, lng, true);
  fmap.on('click', e => setPin(e.latlng.lat, e.latlng.lng));
}
const fmsg = t => { const e = document.getElementById('fpos'); if (e) e.textContent = t; };
// coordinate scritte o link di Google Maps / Apple Maps / OpenStreetMap incollati
function parseCoords(t) {
  const m = t.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/) || t.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/)
    || t.match(/[?&](?:q|query|ll|daddr|destination|mlat)=(-?\d{1,2}\.\d+)(?:,|%2C|&mlon=)\s*(-?\d{1,3}\.\d+)/i) || t.match(/^\s*(-?\d{1,2}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)\s*$/);
  if (!m) return null;
  const lat = +m[1], lng = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
}
// cerca l'indirizzo: OpenStreetMap (Nominatim), poi Photon; prova anche senza numero civico
async function geocode(q) {
  const tries = [q, q.replace(/\b\d+[a-z]?\b/gi, '').replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ').trim()].filter((x, i, a) => x && a.indexOf(x) === i);
  let failed = 0;
  for (const t of tries) {
    try {
      const r = await (await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=it&countrycodes=it&q=' + encodeURIComponent(t))).json();
      if (r.length) return r.map(x => ({lat: +x.lat, lng: +x.lon, label: x.display_name.split(', ').slice(0, 4).join(', ')}));
    } catch { failed++; }
    try {
      const r = await (await fetch('https://photon.komoot.io/api/?limit=5&lang=it&lat=39.9&lon=8.6&q=' + encodeURIComponent(t))).json();
      const f = (r.features || []).filter(x => x.properties?.countrycode === 'IT');
      if (f.length) return f.map(x => { const p = x.properties; return {lat: x.geometry.coordinates[1], lng: x.geometry.coordinates[0], label: [p.name, p.street && (p.street + (p.housenumber ? ' ' + p.housenumber : '')), p.city || p.county].filter(Boolean).join(', ')}; });
    } catch { failed++; }
  }
  return failed >= tries.length * 2 ? null : [];
}
function setPin(lat, lng, keep) {
  const el = document.getElementById('fmap'); if (!el || !fmap) return;
  el.dataset.lat = lat.toFixed(6); el.dataset.lng = lng.toFixed(6);
  if (fmk) fmk.setLatLng([lat, lng]); else fmk = window.L.marker([lat, lng], {icon: pinIcon(window.L), draggable: true}).addTo(fmap).on('dragend', e => { const p = e.target.getLatLng(); setPin(p.lat, p.lng, true); });
  if (!keep) fmap.setView([lat, lng], Math.max(fmap.getZoom(), 16));
  document.getElementById('fpos').textContent = 'Posizione segnata. Trascina il segnaposto per correggerla.';
}

const mTabs = m => [['conv','Convocati'],['sq','Squadre'],['form','Formazione'], ...(m.st === 'done' ? [] : [['live', m.cs ? '● Diretta' : 'Diretta']]), ['tab','Tabellino'],['mvp','MVP']];
function vMatch(id) {
  const m = mt(id); if (!m) return loaded ? vMatches() : '';
  const g = grp(m.g), tabs = mTabs(m);
  const t = tabs.some(x => x[0] === mtab[id]) ? mtab[id] : defTab(m);
  hd(`<div class="hero mhero"><div class="mtop"><div><div class="kick">${esc(g?.n)}</div><h1>${esc(day(m.dt))} · ${hm(m.dt)}</h1></div>${m.op ? '' : `<button class="wabtn sm" data-act="wa" data-m="${id}"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2s.2-1.1.1-1.2-.2-.2-.4-.3z"/></svg><span>Avvisa</span></button>`}</div>
    <p>${fd(m.fid) ? `<a class="hlink" href="#f-${m.fid}">${esc(m.loc)}</a>` : esc(m.loc)} · calcetto a ${m.fmt} · ${m.st === 'done' ? 'conclusa' : m.op ? 'programmata' : 'in programma'}</p>
    ${wxHtml(m, 'mh')}
    <div class="tabs ul" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${k === t}" class="${k === t ? 'on' : ''}" data-act="tab" data-m="${id}" data-t="${k}">${l}</button>`).join('')}</div></div>`);
  const opn = m.op ? `<div class="card opn"><span><b>🕒 Si attiva ${opT(m.op)}</b><br><span class="small mut">Per ora la vedono solo admin e mister. A quell'ora compare a tutti e parte la convocazione.</span></span>
    ${canEditM(m) ? `<button class="btn sm" data-act="opnow" data-m="${id}">Attiva ora</button>` : ''}</div>` : '';
  return opn + ({conv:tConv, sq:tSq, form:tForm, live:tLive, tab:tTab, mvp:tMvp})[t](m);
}

function tConv(m) {
  const c = counts(m), lock = m.st === 'done', adm = isAdm(m.g), me = meIn(m.g);
  const row = p => {
    const v = m.cu[p], ed = !lock && (adm || p === me);
    return `<div class="cu">${av(p)}<span class="nm">${nm(p)}${injB(p)}${p === me ? ' <span class="pill">tu</span>' : ''}${v === 'reserve' ? ` <span class="pill rs">riserva ${resN(m, p)}</span>` : ''}</span>
      ${cuSeg(m, p, ed)}</div>`;
  };
  const pr = Object.fromEntries(Object.keys(m.cu).map(p => [p, stats(p, m.g).pr]));
  const so = ['present','reserve','pending','absent'];
  const ord = Object.keys(m.cu).sort((a, b) => (b === me) - (a === me) || so.indexOf(m.cu[a]) - so.indexOf(m.cu[b]) || (m.cu[a] === 'reserve' ? resN(m, a) - resN(m, b) : 0) || pr[b] - pr[a] || pl(a).n.localeCompare(pl(b).n));
  const need = m.fmt * 2;
  return `<div class="cusum"><h2>Chi c'è</h2><div class="card">
    <div class="row" style="justify-content:space-between;margin-bottom:10px"><b style="font:800 30px 'Barlow Condensed'">${c.y} <span class="mut" style="font-size:18px">su ${need} necessari</span></b><span class="small mut">${c.r ? `${c.r} ${c.r === 1 ? 'riserva' : 'riserve'} · ` : ''}${c.n} assenti · ${c.w} in attesa</span></div>
    <div class="prog"><i style="width:${c.y / c.t * 100}%;background:#169c5a"></i><i style="width:${c.w / c.t * 100}%;background:var(--line)"></i><i style="width:${c.n / c.t * 100}%;background:#d6223a"></i></div>
    <p class="small mut" style="margin-top:8px">${c.y >= need ? 'Numero raggiunto: si gioca. Chi risponde adesso entra in riserva e prende il posto di chi rinuncia.' : (need - c.y === 1 ? 'Manca 1 giocatore.' : `Mancano ${need - c.y} giocatori.`)}</p></div></div>
    <div class="card" style="margin-top:10px">${ord.map(row).join('') || '<p class="empty">Nessun convocato.</p>'}</div>
    ${lock ? '' : '<p class="small mut legend"><span class="dot y"></span>Pres. = presente <span class="dot r"></span>Ris. = riserva <span class="dot n"></span>Ass. = assente<br>Ripremi Ass. per togliere l\'assenza.</p>'}
    ${lock ? '<p class="lock">Partita conclusa: le convocazioni sono chiuse.</p>' : adm ? '' : '<p class="lock">Puoi cambiare solo la tua risposta. L\'admin gestisce gli altri.</p>'}
    ${canEditM(m) ? `<div class="row" style="margin-top:22px">${!lock ? `<button class="btn ghost sm" data-act="editm" data-m="${m.id}">${m.op ? 'Modifica data, campo e attivazione' : 'Modifica data e campo'}</button>` : ''}<button class="btn ghost sm" data-act="delm" data-m="${m.id}">Elimina partita</button></div>` : ''}`;
}

function chip(p, drag, m) {
  const r = pl(p).r;
  const ps = pl(p).pos;
  return `<button class="chip ${sel === p ? 'sel' : ''}" ${drag ? `data-drag="${p}"` : 'tabindex="-1"'}>${av(p)}${nm(p)}${m ? capB(m, p) : ''}${injB(p)}${ps !== 'J' ? `<span class="ps" title="${posName(ps)}">${ps}</span>` : ''} <i class="lv" title="Livello ${r} su 5">${'●'.repeat(r)}${'○'.repeat(5 - r)}</i></button>`;
}

function tSq(m) {
  const pres = Object.keys(m.cu).filter(p => m.cu[p] === 'present');
  const free = byPres(pres.filter(p => !sideOf(m, p)), m.g);
  const ed = canT(m) && m.st !== 'done', adm = isAdm(m.g);
  const f = t => m[t].p.reduce((s, p) => s + pl(p).r, 0);
  const fullZ = k => k !== 'N' && m[k].p.length >= m.fmt;
  const zone = (k, title, c, list, wide) => `<div class="zone ${wide ? 'wide' : ''} ${sel && ed && !fullZ(k) ? 'tap' : ''} ${fullZ(k) ? 'full' : ''}" data-zone="${k}">
    <div class="zh">${c ? tdot(c) : ''}${title} <span class="mut"${c && fullZ(k) ? ' title="Squadra al completo"' : ''}>${c ? `${list.length}/${m.fmt}` : list.length}</span>${c ? `<span class="f">forza ${f(k)}</span>` : ''}</div>
    <div class="chips">${list.map(p => chip(p, ed, m)).join('') || `<span class="small mut">${ed ? 'Trascina qui i giocatori' : 'Nessuno'}</span>`}</div></div>`;
  const caps = m.caps.filter(p => pl(p)?.id);
  return `<div class="row"><h2>Componi le squadre</h2></div>
    ${m.st !== 'done' && (adm || caps.length) ? `<div class="card caps"><span><span class="small mut">Capitani</span><br><b>${caps.map(p => nm(p)).join(' e ') || 'nessuno'}</b></span>${adm ? `<button class="btn sm ghost" data-act="caps" data-m="${m.id}">${caps.length ? 'Cambia' : 'Scegli'}</button>` : ''}</div>` : ''}
    ${ed ? `<p class="small mut" style="margin-bottom:10px">${sel ? `<b>${nm(sel)}</b> selezionato: tocca un giocatore dell'altra squadra per scambiarli${sideOf(m, sel) === 'A' && !fullZ('B') || sideOf(m, sel) === 'B' && !fullZ('A') || !sideOf(m, sel) && (!fullZ('A') || !fullZ('B')) ? ', oppure tocca una squadra per spostarlo' : ''}.` : `Massimo ${m.fmt} per squadra. Trascina i giocatori o tocca un giocatore e poi la squadra; a squadre complete tocca un giocatore e poi uno dell'altra squadra per scambiarli.`}</p>` : `<p class="lock" style="margin-bottom:10px">Solo ${caps.length ? 'admin, mister e capitani possono' : 'l\'admin e il mister possono'} comporre le squadre.</p>`}
    <div class="zones">
      ${zone('A', colName(m.A.c), m.A.c, m.A.p)}
      ${zone('B', colName(m.B.c), m.B.c, m.B.p)}
      ${m.st !== 'done' ? zone('N', 'Da assegnare', null, free, true) : ''}
    </div>
    ${ed ? `<div class="row" style="margin-top:12px"><button class="btn" data-act="bal" data-m="${m.id}">Bilancia in automatico</button><button class="btn ghost" data-act="clr" data-m="${m.id}">Svuota</button></div>` : ''}
    ${m.st !== 'done' ? sheetBtn(m) : ''}
    <p class="note">La forza è la somma dei livelli dei giocatori (li imposta l'admin nella rosa); il bilanciamento automatico la rende il più simile possibile e, se tra i presenti ci sono almeno due portieri, ne mette uno per squadra. La P accanto al nome indica il ruolo preferito.</p>`;
}

function slots(fm, side) {
  const lines = fm.split('-').map(Number), out = [];
  const W = 300, Hh = 460, y0 = 372, y1 = 268;
  out.push([W / 2, 428]);
  lines.forEach((k, li) => {
    const y = lines.length === 1 ? 320 : y0 - (y0 - y1) * li / (lines.length - 1);
    for (let i = 0; i < k; i++) out.push([W * (i + 1) / (k + 1), y]);
  });
  return side === 'B' ? out.map(([x, y]) => [W - x, Hh - y]) : out;
}

function pitch(m, ed) {
  let s = `<svg class="pitch" viewBox="0 0 300 460" role="img" aria-label="Campo con le due formazioni">
    ${Array.from({length:8}, (_, i) => `<rect x="0" y="${i * 57.5}" width="300" height="57.5" fill="${i % 2 ? 'var(--grass)' : 'var(--grass2)'}"/>`).join('')}
    <g fill="none" stroke="#ffffffc0" stroke-width="2"><rect x="12" y="12" width="276" height="436" rx="4"/><line x1="12" y1="230" x2="288" y2="230"/><circle cx="150" cy="230" r="38"/>
    <path d="M85 12v26a65 65 0 0 0 130 0V12M85 448v-26a65 65 0 0 1 130 0v26"/><rect x="125" y="4" width="50" height="8"/><rect x="125" y="448" width="50" height="8"/></g>
    <circle cx="150" cy="230" r="3" fill="#fff"/>`;
  ['A','B'].forEach(t => {
    const tm = m[t], sl = slots(tm.f, t), tc = light(tm.c) ? '#14161b' : '#fff';
    sl.forEach(([x, y], i) => {
      const p = tm.p[i], on = dsel && dsel.t === t && dsel.i === i;
      s += `<g ${ed ? `data-act="dot" data-t="${t}" data-i="${i}"` : ''}>`;
      if (p) s += `<circle cx="${x}" cy="${y}" r="17" fill="${tm.c}" stroke="${on ? '#ff5b14' : '#fff'}" stroke-width="${on ? 5 : 2}"/>
        <text x="${x}" y="${y + 5}" text-anchor="middle" font-size="14" fill="${tc}">${i === 0 ? 'P' : ini(p)}</text>
        <text x="${x}" y="${y + 32}" text-anchor="middle" font-size="12" fill="#fff">${nm(p)}</text>`;
      else s += `<circle cx="${x}" cy="${y}" r="17" fill="none" stroke="#ffffffaa" stroke-width="2" stroke-dasharray="4 4"/><text x="${x}" y="${y + 5}" text-anchor="middle" font-size="14" fill="#ffffffcc">?</text>`;
      s += `</g>`;
    });
  });
  return s + '</svg>';
}

function tForm(m) {
  const ed = canT(m) && m.st !== 'done', tm = m[ft], need = m.fmt;
  const bench = t => m[t].p.slice(need).map(nm).join(', ');
  const mods = MOD[m.fmt].includes(tm.f) ? MOD[m.fmt] : [tm.f, ...MOD[m.fmt]];
  return `<h2>Formazione</h2>
    <div class="seg" style="margin-bottom:12px;max-width:320px">${['A','B'].map(t => `<button class="${ft === t ? 'on' : ''}" data-act="ft" data-t="${t}" style="flex:1">${tdot(m[t].c)} ${colName(m[t].c)}</button>`).join('')}</div>
    ${ed ? `<div class="card" style="margin-bottom:12px">
      <label for="mod">Modulo ${colName(tm.c)}</label>
      <select id="mod" data-m="${m.id}">${mods.map(x => `<option ${x === tm.f ? 'selected' : ''}>${x}</option>`).join('')}</select>
      <label style="margin-top:12px">Colore casacca</label>
      <div class="sw">${COL.map(c => `<button aria-label="${c.n}" title="${c.n}" class="${c.c === tm.c ? 'on' : ''}" style="background:${c.c}" data-act="col" data-m="${m.id}" data-c="${c.c}" ${c.c === m[ft === 'A' ? 'B' : 'A'].c ? 'disabled' : ''}></button>`).join('')}</div>
    </div>` : `<p class="lock" style="margin-bottom:10px">Modulo ${esc(tm.f)}. Solo admin, mister e capitani possono cambiare modulo e colori.</p>`}
    ${pitch(m, ed)}
    ${ed ? '<p class="small mut" style="margin-top:8px">Tocca due giocatori della stessa squadra per scambiarli di posizione. Il primo della lista va in porta.</p>' : ''}
    ${['A','B'].map(t => bench(t) ? `<p class="small" style="margin-top:6px"><b>Panchina ${colName(m[t].c)}:</b> ${bench(t)}</p>` : '').join('')}
    ${m.A.p.length + m.B.p.length ? `<button class="btn" style="margin-top:14px;width:100%" data-act="shot" data-k="pitch" data-m="${m.id}">Condividi il campetto</button>` : ''}`;
}

const BALL = `<svg width="22" height="22" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#fff" stroke="#14161b" stroke-width="1.6"/><path d="M12 7l4 3-1.5 4.5h-5L8 10z" fill="#14161b"/></svg>`;
const evs = m => [...m.goals.map(g => ({...g, t:'g'})), ...m.cards.map(c => ({...c, t:'c'}))].sort((a, b) => a.m - b.m);
function evList(m, ed, rev) {
  const ev = evs(m); if (rev) ev.reverse();
  return `<div class="card" style="margin-top:10px">${ev.map(e => {
    const side = sideOf(m, e.p), c = side ? m[side].c : '#999';
    const ic = e.t === 'g' ? BALL : `<span class="crd" style="background:${e.k === 'y' ? '#ffc61a' : '#d6223a'}"></span>`;
    return `<div class="ev"><span class="m">${e.m ? e.m + "'" : '–'}</span><span class="ic">${ic}</span><span>${tdot(c)} <b>${nm(e.p)}</b>${e.t === 'g' && e.o ? `<br><span class="small" style="color:#d6223a">autogol, punto per ${colName(m[gs(m, e)]?.c)}</span>` : e.t === 'g' && e.a ? `<br><span class="small mut">assist ${nm(e.a)}</span>` : e.t === 'c' ? `<br><span class="small mut">cartellino ${e.k === 'y' ? 'giallo' : 'rosso'}</span>` : ''}</span>
      ${ed ? `<button class="x" aria-label="Elimina" data-act="del" data-m="${m.id}" data-id="${e.id}">×</button>` : ''}</div>`;
  }).join('') || '<p class="empty">Nessun evento ancora.</p>'}</div>`;
}
function scoreBoard(m, note) {
  const s = score(m);
  return `<div class="sb">
      <div class="tm">${tdot(m.A.c)}${colName(m.A.c)}</div>
      <div class="num">${s.a}–${s.b}</div>
      <div class="tm">${colName(m.B.c)}${tdot(m.B.c)}</div></div>
      ${note ? `<p class="small mut" style="text-align:center;margin-top:6px">${note}</p>` : ''}`;
}

function tLive(m) {
  const ed = isAdm(m.g), run = !!m.cs, e = el(m);
  let h = `<h2>Partita in diretta</h2>`;
  if (!m.A.p.length || !m.B.p.length) return h + '<p class="card empty">Componi prima le due squadre: poi da qui fai partire il cronometro e segni i gol.</p>';
  h += `<div class="card live">
    <div class="clk" id="clk" aria-live="off">${clock(e)}</div>
    <div class="small mut" style="text-align:center">${run ? 'Si gioca' : e ? 'In pausa' : 'Cronometro fermo'}</div>
    ${scoreBoard(m)}
    ${m.km ? `<div class="kp" id="kp">${keepTxt(m)}</div>` : ''}
  </div>`;
  if (ed) {
    const last = m.goals.at(-1);
    h += `<div class="gbtns">${['A','B'].map(t => `<button class="gbtn" style="background:${m[t].c};color:${light(m[t].c) ? '#14161b' : '#fff'}" data-act="lgoal" data-m="${m.id}" data-t="${t}"><span>GOL</span>${colName(m[t].c)}</button>`).join('')}</div>
      <div class="row" style="margin-top:10px">
        <button class="btn ${run ? 'ghost' : ''}" style="flex:1" data-act="clk" data-m="${m.id}">${run ? '❚❚ Pausa' : e ? '▶ Riprendi' : '▶ Avvia cronometro'}</button>
        ${!run && e ? `<button class="btn ghost" data-act="clkr" data-m="${m.id}">Azzera</button>` : ''}
      </div>
      ${SR ? `<button class="btn mic" style="margin-top:10px;width:100%" data-act="voice" data-m="${m.id}">🎤 Comando vocale</button>` : ''}
      ${last ? `<button class="btn ghost" style="margin-top:10px;width:100%" data-act="undo" data-m="${m.id}">↩ Annulla ultimo gol (${nm(last.p)}${last.o ? ', autogol' : ''}${last.m ? `, ${last.m}'` : ''})</button>` : ''}
      <div class="card row" style="margin-top:10px;flex-wrap:nowrap"><label for="km" style="margin:0;flex:1">Cambio portiere ogni</label>
        <select id="km" data-m="${m.id}" style="width:auto">${KEEP.map(k => `<option value="${k}" ${k === m.km ? 'selected' : ''}>${k ? k + ' minuti' : 'mai'}</option>`).join('')}</select></div>
      <p class="small mut" style="margin-top:6px">Trillo all'avvio. Per il cambio portiere: trillo 30 secondi prima, conto alla rovescia negli ultimi 10, poi il cronometro si ferma 30 secondi e riparte da solo. Lo schermo resta acceso mentre sei su questa pagina.${SR ? ' Comando vocale: "gol Marco assist Luca", "autogol Paolo", "annulla".' : ''}</p>`;
  } else h += '<p class="lock">Il cronometro e i gol li gestisce l\'admin: qui li vedi in tempo reale.</p>';
  h += `<h2>Eventi</h2>${evList(m, false, true)}`;
  if (ed) h += `<button class="btn ghost" style="margin-top:12px;width:100%" data-act="close" data-m="${m.id}">Fine partita: concludi e apri il voto MVP</button>`;
  return h;
}
function keepTxt(m) {
  const per = m.km * 60, left = per - (el(m) % per);
  return `🧤 Prossimo cambio portiere tra <b>${clock(left)}</b>`;
}

function mStats(m) {
  const T = {A:{g:0, a:0, y:0, r:0, n:m.A.p.length, f:0}, B:{g:0, a:0, y:0, r:0, n:m.B.p.length, f:0}}, t = tally(m);
  const ps = [...m.A.p, ...m.B.p].map(p => ({p, s:sideOf(m, p), g:0, a:0, y:0, r:0, v:t[p] || 0}));
  const by = Object.fromEntries(ps.map(x => [x.p, x]));
  ['A','B'].forEach(k => T[k].f = m[k].p.reduce((s, p) => s + pl(p).r, 0));
  m.goals.forEach(g => { const x = by[g.p], t = gs(m, g); if (t) T[t].g++; if (x && !g.o) x.g++; if (g.a && by[g.a]) { by[g.a].a++; T[by[g.a].s].a++; } });
  m.cards.forEach(c => { const x = by[c.p]; if (x) { x[c.k]++; T[x.s][c.k]++; } });
  if (m.sa != null) { T.A.g = m.sa; T.B.g = m.sb; }
  ps.sort((a, b) => (b.g * 2 + b.a) - (a.g * 2 + a.a) || b.v - a.v || pl(a.p).n.localeCompare(pl(b.p).n));
  return {T, ps};
}
const ROWS = [['g','Gol'],['a','Assist'],['y','Cartellini gialli'],['r','Cartellini rossi'],['n','Giocatori in campo'],['f','Forza (somma livelli)']];
function tStats(m) {
  const {T, ps} = mStats(m);
  return `<h2>Statistiche della partita</h2><div class="card">
    <div class="row" style="justify-content:space-between;font-weight:700"><span>${tdot(m.A.c)} ${colName(m.A.c)}</span><span>${colName(m.B.c)} ${tdot(m.B.c)}</span></div>
    ${ROWS.map(([k, l]) => { const a = T.A[k], b = T.B[k], tot = a + b || 1; return `<div class="cmp"><b>${a}</b><span>${l}</span><b>${b}</b>
      <div class="cbars"><div class="cbar"><i style="width:${a / tot * 100}%;background:${m.A.c}"></i></div><div class="cbar r"><i style="width:${b / tot * 100}%;background:${m.B.c}"></i></div></div></div>`; }).join('')}
  </div>
  <div class="card" style="margin-top:10px"><table class="rk"><thead><tr><th>Giocatore</th><th>Gol</th><th>Ass.</th><th title="Cartellini">Cart.</th><th title="Voti MVP">Voti</th></tr></thead><tbody>
    ${ps.map(x => `<tr><td><span class="row" style="flex-wrap:nowrap;gap:6px">${tdot(m[x.s].c)}${nm(x.p)}${mvp(m) === x.p ? ' <span class="pill" style="color:var(--gold)">MVP</span>' : ''}</span></td><td>${x.g ? `<b>${x.g}</b>` : 0}</td><td>${x.a}</td><td>${x.y || x.r ? `${x.y ? `<span class="crd sm" style="background:#ffc61a"></span>${x.y > 1 ? x.y : ''}` : ''}${x.r ? `<span class="crd sm" style="background:#d6223a"></span>${x.r > 1 ? x.r : ''}` : ''}` : '–'}</td><td>${x.v}</td></tr>`).join('')}
  </tbody></table></div>`;
}

function tTab(m) {
  const ed = isAdm(m.g), ev = evs(m);
  const has = m.A.p.length + m.B.p.length > 0;
  const opts = blank => (blank ? '<option value="">Nessun assist</option>' : '') + ['A','B'].map(t => `<optgroup label="${colName(m[t].c)}">${m[t].p.map(p => `<option value="${p}">${nm(p)}</option>`).join('')}</optgroup>`).join('');
  const gsc = gscore(m), hand = m.sa != null, diff = hand && (gsc.a !== m.sa || gsc.b !== m.sb);
  const note = m.st !== 'done' ? 'Risultato calcolato dai gol inseriti' : m.lk ? '🔒 Risultato confermato' : hand ? 'Finale, scritto a mano' : 'Finale';
  let h = `<h2>Tabellino</h2><div class="card">${scoreBoard(m, note)}
    ${diff && m.goals.length ? `<p class="small mut" style="text-align:center">Dai gol del tabellino sarebbe ${gsc.a}–${gsc.b}</p>` : ''}
    ${m.st === 'done' && has ? `<button class="btn" style="margin-top:14px;width:100%" data-act="shot" data-m="${m.id}">Condividi il risultato</button>` : ''}
    ${ed && m.st === 'done' ? m.lk ? `<button class="btn ghost" style="margin-top:10px;width:100%" data-act="unlk" data-m="${m.id}">🔓 Sblocca il risultato</button>`
      : `<button class="btn ghost" style="margin-top:10px;width:100%" data-act="scr" data-m="${m.id}">✏️ Modifica risultato</button>` : ''}
    ${ed && has && m.st !== 'done' ? `<button class="btn" style="margin-top:14px;width:100%" data-act="scr" data-m="${m.id}">✏️ Scrivi il risultato finale</button>` : ''}
    ${m.st !== 'done' ? sheetBtn(m) : ''}</div>`;
  if (!has) return h + '<p class="card empty" style="margin-top:10px">Componi prima le squadre per compilare il tabellino.</p>';
  h += evList(m, ed && !m.lk);
  if (m.st === 'done') h += tStats(m);
  if (ed && m.lk) h += '<p class="lock">Risultato confermato: per cambiare il tabellino prima sbloccalo.</p>';
  else if (ed) {
    h += `<button class="btn ghost" style="margin-top:12px;width:100%" data-act="fogl" data-m="${m.id}">📝 Riporta dal foglio partita</button>
      <h2>Aggiungi evento</h2><form class="card" id="evf" data-m="${m.id}">
      <div class="seg" style="margin-bottom:12px"><button type="button" class="${evk === 'g' ? 'on' : ''}" data-act="evk" data-k="g" style="flex:1">Gol</button><button type="button" class="${evk === 'o' ? 'on' : ''}" data-act="evk" data-k="o" style="flex:1">Autogol</button><button type="button" class="${evk === 'c' ? 'on' : ''}" data-act="evk" data-k="c" style="flex:1">Cartellino</button></div>
      <div class="fg">
        <div><label for="ep">${evk === 'g' ? 'Marcatore' : evk === 'o' ? 'Chi ha fatto autogol' : 'Giocatore'}</label><select id="ep">${opts(false)}</select></div>
        ${evk === 'o' ? '' : evk === 'g' ? `<div><label for="ea">Assist</label><select id="ea">${opts(true)}</select></div>` : `<div><label for="ek">Colore</label><select id="ek"><option value="y">Giallo</option><option value="r">Rosso</option></select></div>`}
        <div><label for="em">Minuto</label><input id="em" type="number" min="0" max="200" inputmode="numeric" value="${m.cs || m.ca ? liveMin(m) : Math.min(60, (ev.at(-1)?.m || 0) + 5)}"></div>
      </div>
      <button class="btn" style="margin-top:12px;width:100%">${evk === 'g' ? 'Aggiungi gol' : evk === 'o' ? 'Aggiungi autogol' : 'Aggiungi cartellino'}</button></form>`;
    if (m.st !== 'done') h += `<button class="btn ghost" style="margin-top:12px;width:100%" data-act="close" data-m="${m.id}">Concludi la partita e apri il voto MVP</button>`;
  } else h += '<p class="lock">Solo l\'admin compila il tabellino.</p>';
  return h;
}

function tMvp(m) {
  if (m.st !== 'done') return `<h2>Voto MVP</h2><p class="card empty">La votazione si apre quando l'admin conclude la partita, e resta aperta 48 ore.</p>`;
  const me = meIn(m.g), players = [...m.A.p, ...m.B.p], t = tally(m), tot = Object.keys(m.votes).length, max = Math.max(1, ...Object.values(t));
  const isClosed = closed(m), lead = leader(m), mine = m.votes[me], played = players.includes(me);
  const left = Math.max(0, Math.ceil((m.vd - Date.now()) / H));
  let h = `<h2>Migliore in campo</h2>`;
  if (isClosed && lead) h += `<div class="mvp">${av(lead, 'lg')}<div><div class="small" style="color:var(--gold);font-weight:700">MVP della partita</div><h3 style="font-size:32px">${nm(lead)}</h3><div class="small" style="color:#c9ccd3">${t[lead]} voti su ${tot}</div></div></div>`;
  else if (isClosed) h += `<p class="card empty">Votazione chiusa senza voti.</p>`;
  else h += `<div class="card row"><div><b>${left} ore</b> <span class="mut">alla chiusura del voto</span><br><span class="small mut">${tot} voti su ${players.length} giocatori${mine ? ' · hai votato ' + nm(mine) : played ? ' · manca il tuo voto' : ''}</span></div></div>`;
  h += `<div class="card" style="margin-top:10px">${players.slice().sort((a, b) => (t[b] || 0) - (t[a] || 0)).map(p => {
    const n = t[p] || 0, side = sideOf(m, p);
    return `<div class="vt ${isClosed && p === lead ? 'win' : ''}">${av(p)}<div class="b"><div class="row" style="flex-wrap:nowrap"><b>${nm(p)}</b>${tdot(m[side].c)}<span class="sp small mut">${n} ${n === 1 ? 'voto' : 'voti'}</span></div><div class="bar2"><i style="width:${n / max * 100}%"></i></div></div>
      ${!isClosed && played ? `<button class="btn sm ${mine === p ? '' : 'ghost'}" data-act="vote" data-m="${m.id}" data-p="${p}" ${p === me ? 'disabled' : ''}>${p === me ? 'Sei tu' : mine === p ? 'Votato' : 'Vota'}</button>` : ''}</div>`;
  }).join('')}</div>
  <p class="note">${isClosed ? 'Votazione chiusa.' : played ? 'Puoi cambiare il voto finché la votazione è aperta. Non puoi votare te stesso.' : 'Votano solo i giocatori scesi in campo.'}</p>`;
  return h;
}

/* ---------- notifiche push ---------- */
const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function checkPush() {
  if (!pushOk() || !navigator.serviceWorker.controller && location.protocol !== 'https:') { pushOn = false; return; }
  navigator.serviceWorker.ready.then(r => r.pushManager.getSubscription()).then(s => { const v = !!s && Notification.permission === 'granted'; if (v !== pushOn) { pushOn = v; safeRender(); } }).catch(() => {});
}
const b64u = s => { const b = atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function pushEnable() {
  pushBusy = true; safeRender();
  try {
    if (await Notification.requestPermission() !== 'granted') { toast('Permesso negato: le notifiche restano spente'); return; }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const {data: key, error: ke} = await sb.rpc('push_public_key');
      if (ke || !key) { toast('Notifiche non ancora pronte sul server'); return; }
      sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: b64u(key)});
    }
    const j = sub.toJSON();
    await sb.from('push_subs').delete().eq('endpoint', j.endpoint);
    const {error} = await sb.from('push_subs').insert({endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth});
    if (error) { toast(errMsg(error)); return; }
    pushOn = true; toast('Notifiche attive su questo telefono');
  } catch (e) { toast('Non sono riuscito ad attivarle: ' + (e.message || e)); }
  finally { pushBusy = false; safeRender(); }
}
async function pushDisable(quiet) {
  try {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if (sub) { await sb.from('push_subs').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
  } catch {}
  pushOn = false; if (!quiet) { toast('Notifiche spente su questo telefono'); safeRender(); }
}
// avviso in cima a Partite finché le notifiche non sono attive (con "Più tardi" sparisce per 3 giorni)
function nAsk() {
  if (Date.now() - (+localStorage.getItem('nask') || 0) < 3 * DAY) return '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  let t, a;
  if (pushOk()) {
    if (pushOn !== false || Notification.permission === 'denied') return '';
    t = 'Ricevi convocazioni, promemoria, chi disdice e i gol in diretta anche quando non sei al campo.';
    a = `<button class="btn sm" data-act="pushon" ${pushBusy ? 'disabled' : ''}>${pushBusy ? 'Un attimo…' : 'Attiva'}</button>`;
  } else if (ios && !standalone()) {
    t = 'Su iPhone le notifiche arrivano solo se Terzo Tempo è sulla schermata Home: in Safari tocca <b>Condividi</b> (il quadrato con la freccia), poi <b>Aggiungi a schermata Home</b>. Apri l\'app da lì e attivale.';
    a = '';
  } else return '';
  return `<div class="card nask"><b>Attiva le notifiche</b><p class="small" style="margin:4px 0 10px">${t}</p><div class="row">${a}<button class="btn sm ghost" data-act="nlater">Più tardi</button></div></div>`;
}

function vNotif() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  let h;
  if (!pushOk()) h = ios ? '<p class="small">Su iPhone le notifiche arrivano solo se Terzo Tempo è sulla schermata Home: in Safari tocca <b>Condividi</b>, poi <b>Aggiungi a schermata Home</b>, e apri l\'app da lì.</p>'
    : '<p class="small">Questo browser non supporta le notifiche. Prova con Chrome.</p>';
  else if (Notification.permission === 'denied') h = '<p class="small">Hai bloccato le notifiche per Terzo Tempo. Riattivale dalle impostazioni del telefono (Impostazioni del sito &gt; Notifiche) e torna qui.</p>';
  else if (pushOn === null) h = '<p class="small mut">Controllo…</p>';
  else if (!pushOn) h = `<p class="small mut" style="margin-bottom:10px">Convocazioni, promemoria, chi disdice e la diretta dei gol anche quando non sei al campo.</p><button class="btn" style="width:100%" data-act="pushon" ${pushBusy ? 'disabled' : ''}>${pushBusy ? 'Un attimo…' : 'Attiva le notifiche'}</button>`;
  else h = `<div class="ntogs">${NOTI.map(([k, n, d]) => `<button type="button" class="ntog ${npref[k] === false ? '' : 'on'}" data-act="npref" data-k="${k}" aria-pressed="${npref[k] !== false}"><span><b>${n}</b><br><span class="small mut">${d}</span></span><span class="swt"></span></button>`).join('')}</div>
    <button class="btn ghost" style="width:100%;margin-top:12px" data-act="pushoff">Spegni le notifiche su questo telefono</button>`;
  return `<h2>Notifiche</h2><div class="card">${h}</div>`;
}

function vProfile() {
  const mine = G.map(g => meIn(g.id)).filter(Boolean);
  const s = mine.reduce((acc, pid) => { const x = stats(pid); for (const k in acc) acc[k] += x[k]; return acc; }, {pr:0, g:0, a:0, mvp:0, w:0, d:0, l:0});
  const myPos = pl(mine[0]).pos || 'J';
  hd(`<div class="hero"><div class="row" style="flex-wrap:nowrap;gap:16px"><span class="av lg" style="background:${avc(user.id)}">${(P.find(x => x.uid === user.id) ? ini(P.find(x => x.uid === user.id).id) : esc(iniOpts(myName())[0]))}</span><div><h1>${esc(myName())}</h1><p style="margin-top:4px">${esc(user.email)} · ${G.length} ${G.length === 1 ? 'gruppo' : 'gruppi'}</p></div></div></div>`);
  const last = M.filter(m => m.st === 'done' && mine.some(p => sideOf(m, p))).sort((a, b) => b.dt - a.dt).slice(0, 10);
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  return `<div class="kpis" style="margin-top:18px">
      <div class="kpi"><b>${s.pr}</b><span>Presenze</span></div><div class="kpi a"><b>${s.g}</b><span>Gol</span></div>
      <div class="kpi"><b>${s.a}</b><span>Assist</span></div><div class="kpi"><b style="color:var(--gold)">${s.mvp}</b><span>MVP</span></div></div>
    <div class="kpis" style="margin-top:8px">
      <div class="kpi"><b style="color:#169c5a">${s.w}</b><span>Vittorie</span></div><div class="kpi"><b>${s.d}</b><span>Pareggi</span></div>
      <div class="kpi"><b style="color:#d6223a">${s.l}</b><span>Sconfitte</span></div><div class="kpi a"><b>${pct(s)}%</b><span>Vinte</span></div></div>
    <h2>Ultime partite giocate</h2><div class="stack">${last.slice(0, 5).map(matchCard).join('') || '<p class="card empty">Nessuna partita giocata finora.</p>'}</div>
    <div class="row"><h2>I tuoi gruppi</h2><button class="btn sm ghost sp" data-act="newg" style="margin-top:18px">+ Nuovo gruppo</button></div>
    <div class="stack">${G.map(g => `<button class="card grp" data-act="pickg" data-g="${g.id}"><span class="gi" style="background:${g.c}">${esc(g.n[0])}</span>
      <span style="flex:1"><b>${esc(g.n)}</b><br><span class="mut small">${g.pl.length} giocatori${isAdm(g.id) ? ' · sei admin' : isMis(g.id) ? ' · sei mister' : ''}</span></span>${g.id === curG()?.id ? '<span class="pill on">attivo</span>' : '<span class="pill">apri</span>'}</button>`).join('') || '<p class="card empty">Nessun gruppo.</p>'}</div>
    ${joinForm()}
    ${standalone() ? '' : `<h2>Installa l'app</h2><div class="card">${installEvt ? '<p class="small mut" style="margin-bottom:10px">Aggiungi Terzo Tempo alla schermata Home: si apre come un\'app.</p><button class="btn" data-act="install">Installa</button>'
      : ios ? '<p class="small">Su iPhone: in Safari tocca <b>Condividi</b> (il quadrato con la freccia) e poi <b>Aggiungi a schermata Home</b>.</p>'
      : '<p class="small">Dal menu del browser (i tre puntini) scegli <b>Installa app</b> o <b>Aggiungi a schermata Home</b>.</p>'}</div>`}
    ${mine.length ? `<h2>Il tuo ruolo preferito</h2><div class="card"><div class="lvsel pos" role="group" aria-label="Ruolo preferito">${POS.map(([k, n]) => `<button type="button" class="${k === myPos ? 'on' : ''}" data-act="mypos" data-v="${k}">${n}</button>`).join('')}</div>
      <p class="small mut" style="margin-top:8px">Serve all'admin per fare le squadre: con due portieri presenti, il bilanciamento ne mette uno per parte.</p></div>` : ''}
    ${vNotif()}
    ${vData()}
    <h2>Account</h2><div class="card"><form id="namef" class="row" style="flex-wrap:nowrap"><input id="mn" value="${esc(myName())}" maxlength="40" aria-label="Il tuo nome" required><button class="btn">Salva nome</button></form>
    <form id="pwf" style="margin-top:14px"><label for="pw1">Cambia password</label>
      <div class="fg"><input id="pw1" type="password" minlength="6" required autocomplete="new-password" placeholder="Nuova password" aria-label="Nuova password"><input id="pw2" type="password" minlength="6" required autocomplete="new-password" placeholder="Ripetila" aria-label="Ripeti la nuova password"></div>
      <button class="btn ghost" style="margin-top:8px;width:100%">Salva la nuova password</button></form>
    <button class="btn ghost" style="margin-top:12px;width:100%" data-act="logout">Esci</button>
    <button class="btn ghost" style="margin-top:8px;width:100%" data-act="delacc">Elimina account</button></div>
    ${donateCard()}
    <p class="note" style="text-align:center"><a href="privacy.html" style="color:inherit">Informativa sulla privacy</a></p>`;
}

/* ---------- esporta e importa i dati (solo admin) ---------- */
let dgSel = null, imp = null, expF = null;
const admGroups = () => G.filter(g => isAdm(g.id));
const dataG = () => { const a = admGroups(); return a.find(g => g.id === dgSel) || a.find(g => g.id === curG()?.id) || a[0] || null; };
function vData() {
  const a = admGroups(), g = dataG();
  if (!g) return '';
  return `<h2>Dati del gruppo</h2><div class="card"><p class="small mut" style="margin-bottom:10px">Solo per l'admin. Scarica una copia dei dati del gruppo (giocatori, campi, partite, convocazioni, tabellino e voti MVP) o ricaricala da un backup.</p>
    ${a.length > 1 ? `<label for="dg">Gruppo</label><select id="dg" style="margin-bottom:10px">${a.map(x => `<option value="${x.id}" ${x.id === g.id ? 'selected' : ''}>${esc(x.n)}</option>`).join('')}</select>` : `<p class="small" style="margin-bottom:10px">Gruppo: <b>${esc(g.n)}</b></p>`}
    <div class="row"><button class="btn sm" data-act="exp">Esporta</button><button class="btn sm ghost" data-act="imp">Importa</button></div>
    <input type="file" id="impf" accept=".json,application/json" hidden></div>`;
}
// legge tutte le righe, anche oltre le 1000 che Supabase dà in una volta
async function rows(mk) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    const {data, error} = await mk().range(i, i + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}
async function backupOf(gid) {
  const [gr, players, fields, matches, cu, ev, vo] = await Promise.all([
    rows(() => sb.from('groups').select('*').eq('id', gid)),
    rows(() => sb.from('players').select('*').eq('group_id', gid).order('created_at').order('id')),
    rows(() => sb.from('fields').select('*').eq('group_id', gid).order('created_at').order('id')),
    rows(() => sb.from('matches').select('*').eq('group_id', gid).order('starts_at').order('id')),
    rows(() => sb.from('callups').select('*').order('match_id').order('player_id')),
    rows(() => sb.from('events').select('*').order('id')),
    rows(() => sb.from('votes').select('*').order('match_id').order('voter_id'))]);
  const ids = new Set(matches.map(m => m.id)), inG = x => ids.has(x.match_id);
  const {invite_code, ...group} = gr[0] || {id: gid};
  return {app: 'terzotempo', v: 1, at: new Date().toISOString(), group, players, fields, matches,
    callups: cu.filter(inG), events: ev.filter(inG), votes: vo.filter(inG)};
}
const fileSlug = g => (g.n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'gruppo');
const csv = rs => '\uFEFF' + rs.map(r => r.map(v => { v = String(v ?? ''); return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(';')).join('\r\n');
function playersCsv(g) {
  const ids = P.filter(p => p.g === g.id).sort((a, b) => b.act - a.act || a.n.localeCompare(b.n));
  return csv([['Nome', 'Ruolo', 'Admin o mister', 'In rosa', 'Account', 'Presenze', 'Gol', 'Assist', 'MVP', 'Vittorie', 'Pareggi', 'Sconfitte', '% vittorie'],
    ...ids.map(p => { const s = stats(p.id, g.id); return [p.n, posName(p.pos), p.adm ? 'admin' : p.mis ? 'mister' : '', p.act ? 'sì' : 'no', p.uid ? 'sì' : 'no', s.pr, s.g, s.a, s.mvp, s.w, s.d, s.l, pct(s)]; })]);
}
function matchesCsv(g) {
  const ms = M.filter(m => m.g === g.id).sort((a, b) => a.dt - b.dt);
  const names = ids => ids.map(id => pl(id).n).join(', ');
  return csv([['Data', 'Ora', 'Campo', 'Formato', 'Stato', 'Squadra A', 'Giocatori A', 'Squadra B', 'Giocatori B', 'Gol A', 'Gol B', 'Marcatori', 'MVP'],
    ...ms.map(m => { const done = m.st === 'done', sc = score(m), w = mvp(m);
      return [ymd(m.dt), hm(m.dt), fd(m.fid)?.n || m.loc, `${m.fmt} contro ${m.fmt}`, done ? 'giocata' : 'in programma', colName(m.A.c), names(m.A.p), colName(m.B.c), names(m.B.p),
        done ? sc.a : '', done ? sc.b : '', m.goals.map(q => `${pl(q.p).n}${q.o ? ' (autogol)' : ''}${q.m ? ` ${q.m}'` : ''}`).join(', '), w ? pl(w).n : '']; })]);
}
async function expMake(kind) {
  const g = dataG(); if (!g) return;
  const day = ymd(Date.now()), base = `terzotempo-${fileSlug(g)}`;
  let name, text, type;
  try {
    if (kind === 'json') { name = `${base}-backup-${day}.json`; text = JSON.stringify(await backupOf(g.id), null, 1); type = 'application/json'; }
    else if (kind === 'gio') { name = `${base}-giocatori-${day}.csv`; text = playersCsv(g); type = 'text/csv'; }
    else { name = `${base}-partite-${day}.csv`; text = matchesCsv(g); type = 'text/csv'; }
  } catch (e) { toast(errMsg(e)); return; }
  const file = new File([text], name, {type});
  if (expF) URL.revokeObjectURL(expF.url);
  expF = {file, url: URL.createObjectURL(file)};
  const canSh = !!navigator.canShare?.({files: [file]});
  modal(`<h3 style="font-size:26px">File pronto</h3><p class="small" style="margin:6px 0 4px"><b>${esc(name)}</b></p>
    <p class="small mut">${kind === 'json' ? 'Tienilo da parte (per esempio su Drive o mandalo a te stesso su WhatsApp): con <b>Importa</b> rimetti i dati nel gruppo.' : 'Si apre con Excel, Fogli Google o Numbers.'}</p>
    <div class="row" style="margin-top:14px"><button class="btn ghost" data-act="cancel">Chiudi</button><a class="btn ${canSh ? 'ghost' : 'sp'}" href="${expF.url}" download="${esc(name)}">Scarica</a>${canSh ? '<button class="btn sp" data-act="expsh">Condividi</button>' : ''}</div>`);
}
function impRead(f) {
  const g = dataG(); if (!f || !g) return;
  if (f.size > 20e6) { toast('File troppo grande'); return; }
  const rd = new FileReader();
  rd.onload = () => {
    let d = null;
    try { d = JSON.parse(rd.result); } catch {}
    if (!d || d.app !== 'terzotempo' || !Array.isArray(d.players)) { toast('Questo file non è un backup di Terzo Tempo'); return; }
    const arr = k => Array.isArray(d[k]) ? d[k] : [];
    const low = s => String(s || '').trim().toLowerCase();
    const myP = P.filter(p => p.g === g.id), myF = F.filter(x => x.g === g.id), myM = M.filter(m => m.g === g.id);
    const nP = arr('players').filter(p => !myP.some(x => x.id === p.id || low(x.n) === low(p.name))).length;
    const nF = arr('fields').filter(f => !myF.some(x => x.id === f.id || low(x.n) === low(f.name))).length;
    const nM = arr('matches').filter(m => !myM.some(x => x.id === m.id || x.dt === Date.parse(m.starts_at))).length;
    const same = d.group?.id === g.id;
    imp = {g: g.id, d};
    const when = d.at ? fmtD(d.at, {day: 'numeric', month: 'long', year: 'numeric'}) : '';
    modal(`<h3 style="font-size:26px">Importa nel gruppo</h3>
      <p class="small" style="margin:6px 0 10px">Backup ${d.group?.name ? `di <b>${esc(d.group.name)}</b>` : ''}${when ? ` del ${when}` : ''}: ${arr('players').length} giocatori, ${arr('matches').length} partite, ${arr('fields').length} campi.</p>
      <div class="card" style="margin-bottom:10px"><p class="small">In <b>${esc(g.n)}</b> verranno aggiunti:</p>
        <p style="margin-top:6px"><b>${nP}</b> ${nP === 1 ? 'giocatore' : 'giocatori'} · <b>${nM}</b> ${nM === 1 ? 'partita' : 'partite'} · <b>${nF}</b> ${nF === 1 ? 'campo' : 'campi'}</p></div>
      <p class="small mut">Si aggiunge solo quello che manca: niente di quello che c'è già nel gruppo viene cambiato o cancellato. Giocatori e campi con lo stesso nome e partite con la stessa data e ora restano come sono. Nessuna notifica parte.${same ? '' : ' Il backup viene da un altro gruppo: i giocatori nuovi entrano senza account e possono prendersi il loro nome dal link d\'invito.'}</p>
      <div class="row" style="margin-top:16px"><button type="button" class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp" data-act="impok" ${nP + nM + nF ? '' : 'disabled'}>${nP + nM + nF ? 'Importa' : 'Niente da aggiungere'}</button></div>`);
  };
  rd.onerror = () => toast('Non riesco a leggere il file');
  rd.readAsText(f);
}

/* ---------- render ---------- */
function hd(html) { document.getElementById('hd').innerHTML = html; }
function render() {
  const r = route;
  let h, gid = null;
  const nav = document.getElementById('nav');
  if (!sb) h = vSetup();
  else if (!user) h = vAuth();
  else if (recovering || user.user_metadata?.must_change) h = vNewPass();
  else if (!loaded) { hd(''); h = '<div class="load">Caricamento…</div>'; }
  else if (r.startsWith('join-')) h = vJoin();
  else if (r.startsWith('m-')) { h = vMatch(r.slice(2)); gid = mt(r.slice(2))?.g; }
  else if (r.startsWith('pl-')) { h = vPlayer(r.slice(3)); gid = pl(r.slice(3)).g; }
  else if (r === 'giocatori') { h = vPlayers(); gid = curG()?.id; }
  else if (r === 'stats') { h = vStats(); gid = curG()?.id; }
  else if (r === 'campi') { h = vFields(); gid = curG()?.id; }
  else if (r === 'gruppo') { h = vGroup(); gid = curG()?.id; }
  else if (r.startsWith('f-')) { h = vField(r.slice(2)); gid = fd(r.slice(2))?.g; }
  else if (r === 'profilo') h = vProfile();
  else { h = vMatches(); gid = curG()?.id; }
  document.getElementById('app').innerHTML = h;
  if (!sb || (authKnown && (!user || loaded))) hideSplash();
  mountMaps();
  nav.hidden = !user;
  syncWake();
  const tb = document.querySelector('.tabs .on');
  if (tb && (tb.offsetLeft + tb.offsetWidth > tb.parentElement.scrollLeft + tb.parentElement.clientWidth || tb.offsetLeft < tb.parentElement.scrollLeft)) tb.parentElement.scrollLeft = tb.offsetLeft - 16;
  const top = r.startsWith('m-') ? '#home' : r.startsWith('pl-') ? (back || '#giocatori') : r.startsWith('f-') ? (back || '#campi') : null;
  document.getElementById('bk').innerHTML = user && top ? `<a class="back" href="${top}" aria-label="Indietro" style="display:grid;place-items:center;text-decoration:none">‹</a>` : '';
  document.getElementById('role').innerHTML = gid && isAdm(gid) ? 'Ruolo: <b>Admin</b>' : gid && isMis(gid) ? 'Ruolo: <b>Mister</b>' : gid ? 'Giocatore' : '';
  document.getElementById('role').style.display = gid ? '' : 'none';
  const sec = r.startsWith('m-') ? 'home' : r.startsWith('pl-') ? (back === '#stats' ? 'stats' : 'giocatori') : r.startsWith('f-') ? (back?.startsWith('#m-') ? 'home' : 'campi') : r;
  document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('on', a.dataset.n === sec));
}
function go() {
  let h = decodeURIComponent(location.hash.slice(1)) || 'home';
  // ritorno dal link della mail (Supabase): non è una pagina dell'app
  if (/(^|&)(access_token|error)=/.test(h)) {
    if (/error_code=otp_expired/.test(h)) setTimeout(() => toast('Il link è scaduto o già usato: chiedine uno nuovo'), 300);
    else if (/(^|&)error=/.test(h)) setTimeout(() => toast('Link non valido: chiedine uno nuovo'), 300);
    h = 'home';
  }
  // vecchi indirizzi: #g-<id> apre quel gruppo, #storico le partite
  if (h.startsWith('g-')) { setG(h.slice(2)); h = 'home'; history.replaceState(null, '', '#home'); }
  if (h === 'storico') { h = 'home'; history.replaceState(null, '', '#home'); }
  // link corto delle partite: #m-<primi 8 caratteri>
  if (/^m-[0-9a-f]{8}$/.test(h)) { const m = M.find(x => x.id.startsWith(h.slice(2))); if (m) { h = 'm-' + m.id; history.replaceState(null, '', '#' + h); } }
  if (h.startsWith('m-')) { const m = mt(h.slice(2)); if (m) setG(m.g); }
  if (h.startsWith('f-')) { const f = fd(h.slice(2)); if (f) setG(f.g); back = route.startsWith('m-') ? '#' + route : route.startsWith('f-') ? back : null; }
  if (h.startsWith('pl-')) { const p = P.find(x => x.id === h.slice(3)); if (p) setG(p.g); back = ['stats', 'giocatori', 'profilo'].includes(route) ? '#' + route : route.startsWith('pl-') ? back : null; }
  if (h !== route) { sel = null; dsel = null; lg = null; document.getElementById('ov').classList.remove('open'); window.scrollTo(0, 0); }
  route = h;
  if (h.startsWith('join-')) {
    joinCode = h.slice(5);
    localStorage.setItem('joinCode', joinCode);
    if (user) loadJoin();
  }
  render();
}
async function loadJoin() {
  joinInfo = null; render();
  const {data, error} = await sb.rpc('group_preview', {p_code: joinCode});
  if (error) { toast(errMsg(error)); joinInfo = {bad:true}; }
  else if (!data) joinInfo = {bad:true};
  else if (data.member) { localStorage.removeItem('joinCode'); joinCode = null; await reload(); location.hash = 'g-' + data.id; return; }
  else joinInfo = data;
  render();
}

/* ---------- azioni ---------- */
const saveTeams = m => db(sb.rpc('set_teams', {p_match: m.id, p_a: m.A, p_b: m.B}));
// può comporre le squadre: admin, mister, chi ha creato la partita, i capitani scelti dall'admin
const canT = m => isStaff(m.g) || (m.cb && m.cb === user?.id) || m.caps.includes(meIn(m.g));
const capB = (m, p) => m.caps.includes(p) ? ' <span class="capb" title="Capitano">C</span>' : '';
// una squadra non può avere più giocatori del formato (5, 7 o 8): quando è piena si fanno solo scambi
function moveP(m, p, z) {
  const from = sideOf(m, p);
  if (from === z || (!from && z === 'N')) { sel = null; render(); return; }
  if ((z === 'A' || z === 'B') && m[z].p.length >= m.fmt) {
    toast(`${colName(m[z].c)} è al completo (${m.fmt}): tocca ${pl(p).n} e poi un giocatore di ${colName(m[z].c)} per scambiarli`);
    sel = p; render(); return;
  }
  m.A.p = m.A.p.filter(x => x !== p); m.B.p = m.B.p.filter(x => x !== p);
  if (z === 'A' || z === 'B') m[z].p.push(p);
  sel = null; render(); saveTeams(m);
}
// scambio tra due giocatori di squadre diverse (o tra squadra e "Da assegnare"): ognuno prende il posto dell'altro
function swapP(m, p, q) {
  const sp = sideOf(m, p), sq = sideOf(m, q);
  if (sp === sq) { sel = q; render(); return; }
  if (sp) m[sp].p[m[sp].p.indexOf(p)] = q;
  if (sq) m[sq].p[m[sq].p.indexOf(q)] = p;
  sel = null; render(); saveTeams(m);
  toast(`Scambio fatto: ${pl(p).n} ${sq ? 'va con ' + colName(m[sq].c) : 'esce dalla squadra'}, ${pl(q).n} ${sp ? 'va con ' + colName(m[sp].c) : 'esce dalla squadra'}`);
}
function balance(m) {
  let pres = Object.keys(m.cu).filter(p => m.cu[p] === 'present').sort((a, b) => pl(b).r - pl(a).r);
  m.A.p = []; m.B.p = []; let sa = 0, sb_ = 0;
  // con almeno due portieri tra i presenti: uno per squadra, primo in lista (va in porta nella formazione)
  const gk = pres.filter(p => pl(p).pos === 'P').slice(0, 2);
  if (gk.length === 2) {
    m.A.p.push(gk[0]); sa += pl(gk[0]).r; m.B.p.push(gk[1]); sb_ += pl(gk[1]).r;
    pres = pres.filter(p => !gk.includes(p));
  }
  pres.forEach(p => {
    if (m.A.p.length >= m.fmt && m.B.p.length >= m.fmt) return; // squadre al completo: gli altri restano da assegnare
    const toA = m.B.p.length >= m.fmt || (m.A.p.length < m.fmt && (m.A.p.length < m.B.p.length || (m.A.p.length === m.B.p.length && sa <= sb_)));
    if (toA) { m.A.p.push(p); sa += pl(p).r; } else { m.B.p.push(p); sb_ += pl(p).r; }
  });
  render(); saveTeams(m); toast(`Squadre bilanciate: forza ${sa} contro ${sb_}${gk.length === 2 ? ', un portiere per parte' : ''}`);
}
// pulsanti di risposta: Presente (verde), Riserva (giallo, solo a partita piena), Assente (rosso)
function cuSeg(m, p, ed, long) {
  const v = m.cu[p];
  const b = (k, ab, l) => `<button class="${k} ${v === l ? 'on' : ''}" ${ed && (l !== 'reserve' || v === 'reserve' || full(m)) ? '' : 'disabled'} aria-pressed="${v === l}" aria-label="${ab[1]}" title="${ab[1]}" data-act="cu" data-m="${m.id}" data-p="${p}" data-v="${l}">${long ? ab[1] + (l === 'reserve' && v === 'reserve' ? ' ' + resN(m, p) : '') : ab[0]}</button>`;
  return `<div class="seg rsp${long ? ' big' : ''}" role="group" aria-label="Risposta di ${nm(p)}">${b('y', ['Pres.', 'Presente'], 'present')}${b('r', ['Ris.', 'Riserva'], 'reserve')}${b('n', ['Ass.', 'Assente'], 'absent')}</div>`;
}
const CU_TXT = {present: 'presente', absent: 'assente', reserve: 'in riserva', pending: 'assenza tolta, in attesa di risposta'};
let cuAt = 0; // ora dell'ultima risposta segnata
function cuAsk(m, p, v) {
  const self = p === meIn(m.g), nx = resQ(m).find(x => x !== p), when = `${day(m.dt)} alle ${hm(m.dt)}`;
  const who = nx ? `Il tuo posto passa a <b>${nm(nx)}</b>, prima riserva.` : 'Il posto resta libero: nessuno è in riserva.';
  modal(`<h3 style="font-size:26px">${self ? (v === 'absent' ? 'Stai uscendo dalla partita' : 'Passi in riserva') : `${nm(p)} ${v === 'absent' ? 'esce dalla partita' : 'passa in riserva'}`}</h3>
    <p style="margin-top:8px">${self ? `Rinunci al tuo posto per ${esc(when)}.` : `${nm(p)} perde il posto per ${esc(when)}.`} ${self ? who : who.replace('Il tuo posto', 'Il suo posto')}</p>
    ${v === 'reserve' ? '<p class="small mut" style="margin-top:6px">Rientri solo se si libera un altro posto, dopo le riserve che sono già in coda.</p>' : ''}
    <div class="row" style="margin-top:18px"><button type="button" class="btn ghost" data-act="cancel">Annulla</button><button class="btn ${v === 'absent' ? 'danger' : 'sp'}" data-act="cuok" data-m="${m.id}" data-p="${p}" data-v="${v}">${self ? (v === 'absent' ? 'Sì, esco' : 'Sì, vado in riserva') : 'Conferma'}</button></div>`);
}
async function setCu(m, p, v) {
  const was = m.cu[p];
  let want = v === 'present' && was !== 'present' && full(m) ? 'reserve' : v === 'reserve' && !full(m) ? 'present' : v;
  m.cu[p] = want; cuAt = Date.now(); m.ra[p] = want === 'pending' ? 0 : cuAt;
  if (want !== 'present') { m.A.p = m.A.p.filter(x => x !== p); m.B.p = m.B.p.filter(x => x !== p); }
  if (was === 'present') { const nx = resQ(m)[0]; if (nx && counts(m).y < m.fmt * 2) m.cu[nx] = 'present'; }
  render();
  const st = await db(sb.rpc('set_callup', {p_match: m.id, p_player: p, p_status: v}));
  if (st === null) return;
  const got = typeof st === 'string' ? st : want;
  const self = p === meIn(m.g);
  if (got !== want || got !== m.cu[p]) await reload();
  if (got === 'reserve' && v === 'present') toast(`Partita al completo: ${self ? 'sei' : pl(p).n + ' è'} la riserva n° ${resN(m, p) || 1}`);
  else toast(`${pl(p).n}: ${CU_TXT[got]}`);
  if (was === 'present') reloadSoon();
}

function modal(html) { const sh = document.getElementById('sheet'); sh.innerHTML = html; sh.scrollTop = 0; document.getElementById('ov').classList.add('open'); setTimeout(() => document.querySelector('#sheet input')?.focus(), 50); }
function closeModal() { document.getElementById('ov').classList.remove('open'); if (dirty) safeRender(); }

let suppress = false;
document.addEventListener('click', async e => {
  if (suppress) { suppress = false; e.preventDefault(); return; }
  if (e.target.closest('[data-act="kclose"]')) { const k = document.getElementById('kal'); clearInterval(k?._t); k?.remove(); return; }
  if (e.target.id === 'ov') return closeModal();
  const b = e.target.closest('[data-act]');
  const m = b && b.dataset.m ? mt(b.dataset.m) : null;
  if (!b) {
    const ch = e.target.closest('[data-drag]'), z = e.target.closest('[data-zone]');
    if (ch) {
      const q = ch.dataset.drag;
      if (sel && sel !== q) swapP(mt(route.slice(2)), sel, q);
      else { sel = sel === q ? null : q; render(); }
      return;
    }
    if (z && sel) { moveP(mt(route.slice(2)), sel, z.dataset.zone); return; }
    // tutto il riquadro della prossima partita apre la partita (non i pulsanti di risposta)
    const go = e.target.closest('[data-go]');
    if (go && !e.target.closest('button, a, .seg')) location.hash = go.dataset.go;
    return;
  }
  const a = b.dataset.act;
  if (a === 'amode') { authMode = b.dataset.v; authErr = ''; authInfo = ''; render(); }
  else if (a === 'tab') { goTab(m, b.dataset.t); }
  else if (a === 'wx') wxModal(m);
  else if (a === 'cu' || a === 'cuok') {
    const p = b.dataset.p, v = b.dataset.v;
    if (!p) return;
    if (m.cu[p] === v) {
      // ripremere "Assente" toglie l'assenza; un doppio tocco involontario non conta
      if (a === 'cu' && v === 'absent' && Date.now() - cuAt > 700) setCu(m, p, 'pending');
      return;
    }
    // chi rinuncia al posto deve confermare: lo dice chi prende il suo posto
    if (a === 'cu' && m.cu[p] === 'present' && v !== 'present') { cuAsk(m, p, v); return; }
    if (a === 'cuok') closeModal();
    setCu(m, p, v);
  }
  else if (a === 'bal') balance(m);
  else if (a === 'clr') { m.A.p = []; m.B.p = []; render(); saveTeams(m); toast('Squadre svuotate'); }
  else if (a === 'ft') { ft = b.dataset.t; dsel = null; render(); }
  else if (a === 'col') { m[ft].c = b.dataset.c; render(); saveTeams(m); }
  else if (a === 'dot') {
    const t = b.dataset.t, i = +b.dataset.i, mm = mt(route.slice(2));
    if (dsel && dsel.t === t && dsel.i !== i) {
      const arr = mm[t].p, j = dsel.i;
      if (arr[i] !== undefined && arr[j] !== undefined) { [arr[i], arr[j]] = [arr[j], arr[i]]; saveTeams(mm); }
      dsel = null;
    } else dsel = dsel && dsel.t === t && dsel.i === i ? null : (mm[t].p[i] ? {t, i} : null);
    if (dsel) ft = t;
    render();
  }
  else if (a === 'evk') { evk = b.dataset.k; render(); }
  else if (a === 'rks') { rks = b.dataset.v; render(); }
  else if (a === 'skills') {
    const x = pl(b.dataset.p), sk = x.sk || {};
    modal(`<h3 style="font-size:26px">Le capacità di ${esc(x.n)}</h3><p class="small mut" style="margin-top:4px">Da 1 a 10, con onestà: la valutazione complessiva è la media.</p>
      <form id="skf" data-p="${x.id}">${SK.map(([k, l]) => `<div class="skr"><label for="sk-${k}">${l}</label><input type="range" id="sk-${k}" min="1" max="10" step="1" value="${sk[k] || 5}"><output id="so-${k}">${sk[k] || 5}</output></div>`).join('')}
      <p class="ovrl">Valutazione: <b id="sko">${ovr(Object.fromEntries(SK.map(([k]) => [k, sk[k] || 5])))}</b></p>
      <div class="row"><button type="button" class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp">Salva</button></div></form>`);
  }
  else if (a === 'gsw') {
    modal(`<h3 style="font-size:26px">Cambia gruppo</h3><div class="stack" style="margin-top:12px">${G.map(g => `<button class="card grp" data-act="pickg" data-g="${g.id}" style="background:var(--soft)"><span class="gi" style="background:${g.c}">${esc(g.n[0])}</span>
      <span style="flex:1"><b>${esc(g.n)}</b><br><span class="mut small">${g.pl.length} giocatori</span></span>${g.id === curG()?.id ? '<span class="pill on">attivo</span>' : ''}</button>`).join('')}</div>
      <div class="row" style="margin-top:14px"><button class="btn ghost" data-act="cancel">Chiudi</button><button class="btn sp" data-act="newg">+ Nuovo gruppo</button></div>`);
  }
  else if (a === 'pickg') { setG(b.dataset.g); closeModal(); if (route === 'home') render(); else location.hash = 'home'; window.scrollTo(0, 0); }
  else if (a === 'mypos') {
    const v = b.dataset.v; P.forEach(p => { if (p.uid === user.id) p.pos = v; }); render();
    await db(sb.rpc('set_my_pos', {p_pos: v}), `Ruolo preferito: ${posName(v)}`);
  }
  else if (a === 'clk') {
    unlockAudio();
    if (m.cs) { m.ca = Math.round(el(m)); m.cs = null; document.getElementById('kcd')?.remove(); } else { m.cs = Date.now(); trill(1.1); buzz([400]); kwait = null; document.getElementById('kal')?.remove(); }
    render();
    await db(sb.from('matches').update({clock_start: m.cs ? new Date(m.cs).toISOString() : null, clock_acc: m.ca}).eq('id', m.id));
  }
  else if (a === 'clkr') {
    modal(`<h3 style="font-size:26px">Azzerare il cronometro?</h3><p class="small mut" style="margin-top:6px">Il tempo torna a 00:00. I gol già segnati restano.</p>
      <div class="row" style="margin-top:16px"><button class="btn ghost" data-act="cancel">Annulla</button><button class="btn danger sp" data-act="clkr2" data-m="${m.id}">Azzera</button></div>`);
  }
  else if (a === 'clkr2') {
    closeModal(); m.cs = null; m.ca = 0; delete kst[m.id]; render();
    await db(sb.from('matches').update({clock_start: null, clock_acc: 0}).eq('id', m.id), 'Cronometro azzerato');
  }
  else if (a === 'lgoal') {
    unlockAudio();
    const t = b.dataset.t;
    lg = {m: m.id, t, min: liveMin(m), p: null};
    modal(`<h3 style="font-size:26px">${tdot(m[t].c)} Gol ${colName(m[t].c)} · ${lg.min}'</h3><p class="small mut" style="margin:4px 0 12px">Chi ha segnato?</p>
      <div class="chips">${m[t].p.map(p => `<button class="chip btnlike" data-act="lsc" data-p="${p}">${av(p)}${nm(p)}</button>`).join('')}</div>
      <p class="small mut" style="margin:16px 0 8px">Oppure autogol di un avversario (${colName(m[t === 'A' ? 'B' : 'A'].c)}):</p>
      <div class="chips">${m[t === 'A' ? 'B' : 'A'].p.map(p => `<button class="chip btnlike og" data-act="log" data-p="${p}">${av(p)}${nm(p)}</button>`).join('')}</div>
      <div class="row" style="margin-top:16px"><button class="btn ghost" data-act="cancel">Annulla</button></div>`);
  }
  else if (a === 'lsc') {
    if (!lg) return;
    lg.p = b.dataset.p;
    const mm = mt(lg.m), mates = mm[lg.t].p.filter(p => p !== lg.p);
    modal(`<h3 style="font-size:26px">Gol di ${nm(lg.p)} · ${lg.min}'</h3><p class="small mut" style="margin:4px 0 12px">Chi ha fatto l'assist?</p>
      <div class="chips">${mates.map(p => `<button class="chip btnlike" data-act="las" data-a="${p}">${av(p)}${nm(p)}</button>`).join('')}</div>
      <div class="row" style="margin-top:16px"><button class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp" data-act="las" data-a="">Nessun assist</button></div>`);
  }
  else if (a === 'las') {
    if (!lg?.p) return;
    const g = lg, mm = mt(g.m); lg = null; closeModal();
    await addGoal(mm, {p: g.p, a: b.dataset.a || null, min: g.min});
  }
  else if (a === 'log') {
    if (!lg) return;
    const g = lg, mm = mt(g.m); lg = null; closeModal();
    await addGoal(mm, {p: b.dataset.p, o: true, min: g.min});
  }
  else if (a === 'voice') listen(m);
  else if (a === 'vok') {
    const vg = vpend; vpend = null; closeModal(); if (!vg) return;
    const mm = mt(vg.m);
    if (vg.undo) { const last = mm.goals.at(-1); if (last) { mm.goals = mm.goals.filter(x => x.id !== last.id); render(); await db(sb.from('events').delete().eq('id', last.id), `Annullato il gol di ${pl(last.p).n}`); } }
    else await addGoal(mm, vg);
  }
  else if (a === 'vagain') { const mm = mt(vpend?.m); vpend = null; closeModal(); if (mm) listen(mm); }
  else if (a === 'kgo') { kResume(mt(b.dataset.m), true); }
  else if (a === 'kstay') { const k = document.getElementById('kal'); clearInterval(k?._t); k?.remove(); kwait = null; }
  else if (a === 'undo') {
    const last = m.goals.at(-1); if (!last) return;
    m.goals = m.goals.filter(x => x.id !== last.id); render();
    await db(sb.from('events').delete().eq('id', last.id), `Annullato il gol di ${pl(last.p).n}`);
  }
  else if (a === 'shot') {
    b.disabled = true;
    const pk = b.dataset.k === 'pitch', name = shotName(m, pk);
    const url = pk ? pitchImage(m) : await resultImage(m);
    b.disabled = false;
    shot = {m: m.id, url, pk, file: new File([await (await fetch(url)).blob()], name, {type: 'image/png'})};
    modal(`<h3 style="font-size:26px">${pk ? 'Campetto da condividere' : 'Risultato da condividere'}</h3>
      <img class="shot" src="${url}" alt="Immagine del risultato">
      <div class="row" style="margin-top:12px"><button class="btn ghost" data-act="cancel">Chiudi</button><a class="btn ghost" href="${url}" download="${name}">Scarica</a><button class="btn sp" data-act="shot2">Condividi</button></div>`);
  }
  else if (a === 'shot2') {
    const mm = mt(shot?.m); if (!mm) return;
    const file = shot.file;
    if (navigator.canShare?.({files: [file]})) { try { await navigator.share({files: [file], text: shot.pk ? pitchText(mm) : shareText(mm)}); } catch {} }
    else { const l = document.createElement('a'); l.href = shot.url; l.download = file.name; l.click(); toast('Immagine scaricata: allegala nel gruppo WhatsApp'); }
  }
  else if (a === 'pos') { const w = document.getElementById('ppos'); w.dataset.v = b.dataset.v; w.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); }

  else if (a === 'del') {
    const id = b.dataset.id;
    m.goals = m.goals.filter(x => x.id !== id); m.cards = m.cards.filter(x => x.id !== id); render();
    await db(sb.from('events').delete().eq('id', id), 'Evento eliminato');
  }
  else if (a === 'scr') {
    // partita non conclusa: il punteggio scritto qui la chiude; senza gol segnati le caselle partono vuote
    const fin = m.st !== 'done', s = fin && !m.goals.length ? {a:'', b:''} : score(m), inp = (id, t, v) => `<div style="flex:1;text-align:center"><label for="${id}">${tdot(m[t].c)} ${colName(m[t].c)}</label><input id="${id}" type="number" min="0" max="99" inputmode="numeric" value="${v}" style="text-align:center;font-size:28px;font-weight:700"></div>`;
    modal(`<h3 style="font-size:26px">${fin ? 'Risultato finale' : 'Modifica risultato'}</h3>
      <p class="small mut">Scrivi il risultato finale: marcatori e assist non servono.${m.goals.length ? ` Dai gol del tabellino sarebbe ${gscore(m).a}–${gscore(m).b}.` : ''}</p>
      <div class="row" style="flex-wrap:nowrap;align-items:flex-end;margin-top:10px">${inp('sca', 'A', s.a)}<b style="font-size:28px;padding-bottom:8px">–</b>${inp('scb', 'B', s.b)}</div>
      <label class="row" style="flex-wrap:nowrap;gap:10px;margin-top:14px;font-weight:600"><input type="checkbox" id="sclk" style="width:22px;height:22px;flex:none"> Confermo il risultato e lo blocco</label>
      <p class="small mut" style="margin-top:4px">Bloccato, nessuno lo cambia più (né il tabellino) finché un admin non lo sblocca.</p>
      ${fin ? `<p class="small" style="margin-top:10px">${Date.now() < m.dt ? '<b>Questa partita non è ancora iniziata.</b> ' : ''}Salvando, la partita si conclude: si apre il voto MVP per 48 ore e parte la notifica con il risultato.</p>` : ''}
      <div class="row" style="margin-top:14px"><button class="btn ghost" data-act="cancel">Annulla</button>${m.sa != null ? `<button class="btn ghost" data-act="scrz" data-m="${m.id}">Usa i gol</button>` : ''}<button class="btn sp" data-act="scrok" data-m="${m.id}">${fin ? 'Salva e concludi' : 'Salva'}</button></div>`);
  }
  else if (a === 'scrok' || a === 'scrz') {
    const z = a === 'scrz', n = id => { const v = document.getElementById(id).value.trim(); return v === '' ? NaN : Math.trunc(+v); };
    const x = z ? null : n('sca'), y = z ? null : n('scb'), lk = !z && document.getElementById('sclk').checked;
    if (!z && !([x, y].every(k => Number.isInteger(k) && k >= 0 && k <= 99))) { toast('Scrivi due numeri da 0 a 99'); return; }
    closeModal();
    if (m.st !== 'done') {
      const ca = Math.min(36000, Math.round(el(m)));
      if (await db(sb.rpc('finish_match', {p_match: m.id, p_a: x, p_b: y, p_lock: lk}), `Partita conclusa ${x}–${y}: voto MVP aperto per 48 ore`)) {
        m.ca = ca; m.cs = null; m.st = 'done'; m.vd = Date.now() + 48 * H; m.sa = x; m.sb = y; m.lk = lk; mtab[m.id] = 'tab'; render();
      }
      return;
    }
    if (await db(sb.rpc('set_score', {p_match: m.id, p_a: x, p_b: y, p_lock: lk}), z ? 'Risultato di nuovo calcolato dai gol' : lk ? `Risultato ${x}–${y} confermato e bloccato` : `Risultato ${x}–${y} salvato`)) {
      m.sa = x; m.sb = y; m.lk = lk; render();
    }
  }
  else if (a === 'unlk') {
    modal(`<h3 style="font-size:26px">Sbloccare il risultato?</h3><p class="mut">Torna modificabile, e si possono di nuovo cambiare i gol del tabellino.</p>
      <div class="row" style="margin-top:14px"><button class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp" data-act="unlkok" data-m="${m.id}">Sblocca</button></div>`);
  }
  else if (a === 'unlkok') {
    closeModal();
    if (await db(sb.rpc('unlock_score', {p_match: m.id}), 'Risultato sbloccato')) { m.lk = false; render(); }
  }
  else if (a === 'close') {
    m.ca = Math.round(el(m)); m.cs = null;
    m.st = 'done'; m.vd = Date.now() + 48 * H; mtab[m.id] = 'mvp'; render();
    await db(sb.from('matches').update({status: 'done', vote_deadline: new Date(m.vd).toISOString(), clock_start: null, clock_acc: m.ca}).eq('id', m.id), 'Partita conclusa: voto MVP aperto per 48 ore');
  }
  else if (a === 'vote') {
    const me = meIn(m.g); m.votes[me] = b.dataset.p; render();
    await db(sb.rpc('cast_vote', {p_match: m.id, p_player: b.dataset.p}), `Hai votato ${pl(b.dataset.p).n}`);
  }
  else if (a === 'cancel') { lg = null; closeModal(); }
  else if (a === 'join') {
    const claim = b.dataset.p || null;
    b.disabled = true;
    const gid = await db(sb.rpc('join_group', {p_code: joinCode, p_claim: claim, p_name: myName()}));
    if (gid) { localStorage.removeItem('joinCode'); joinCode = null; await reload(); location.hash = 'g-' + gid; toast('Sei nel gruppo!'); }
  }
  else if (a === 'share') {
    const g = grp(b.dataset.g), url = inviteUrl(g), text = `Entra nel gruppo "${g.n}" su Terzo Tempo`;
    if (navigator.share) { try { await navigator.share({title: 'Terzo Tempo', text, url}); } catch {} }
    else { try { await navigator.clipboard.writeText(url); toast('Link copiato'); } catch { toast('Copia il link qui sopra'); } }
  }
  else if (a === 'install') { installEvt?.prompt(); installEvt = null; }
  else if (a === 'exp') modal(`<h3 style="font-size:26px">Esporta i dati</h3><p class="small mut" style="margin:6px 0 14px">${esc(dataG()?.n || '')}</p>
      <div class="stack"><button class="btn" style="width:100%" data-act="expgo" data-k="json">Backup completo (.json)</button><p class="small mut" style="margin:-4px 0 6px">Tutti i dati del gruppo: si può reimportare con Importa.</p>
      <button class="btn ghost" style="width:100%" data-act="expgo" data-k="gio">Giocatori e statistiche (.csv)</button><button class="btn ghost" style="width:100%" data-act="expgo" data-k="par">Elenco partite (.csv)</button>
      <p class="small mut" style="margin-top:-4px">I file .csv si aprono con Excel o Fogli Google, ma non si reimportano.</p></div>
      <button class="btn ghost" style="width:100%;margin-top:12px" data-act="cancel">Chiudi</button>`);
  else if (a === 'expgo') { b.disabled = true; b.textContent = 'Preparo il file…'; await expMake(b.dataset.k); }
  else if (a === 'sheet') sheetMake(m);
  else if (a === 'fogl') sheetEntry(m);
  else if (a === 'feadd') document.getElementById('fe-' + b.dataset.t)?.insertAdjacentHTML('beforeend', feRow(m, b.dataset.t));
  else if (a === 'fedel') b.closest('.fer')?.remove();
  else if (a === 'fesave') { b.disabled = true; await sheetSave(m); b.disabled = false; }
  else if (a === 'expsh') { try { await navigator.share({files: [expF.file]}); } catch {} }
  else if (a === 'imp') { const i = document.getElementById('impf'); i.value = ''; i.click(); }
  else if (a === 'impok') {
    if (!imp) return;
    b.disabled = true; b.textContent = 'Importo…';
    const {data, error} = await sb.rpc('import_group', {p_group: imp.g, p_data: imp.d});
    imp = null; closeModal();
    if (error) { toast(errMsg(error)); return; }
    await reload();
    toast(`Importati: ${data.players} giocatori, ${data.matches} partite, ${data.fields} campi`);
  }
  else if (a === 'delacc') {
    const gone = G.filter(g => !P.some(p => p.g === g.id && p.act && p.uid && p.uid !== user.id)); // gruppi dove nessun altro ha un account
    modal(`<h3 style="font-size:26px">Eliminare il tuo account?</h3><p class="small mut" style="margin-top:6px">Si cancellano per sempre email, password, nome, capacità e notifiche. Nei gruppi le partite già giocate restano, ma al posto del tuo nome compare "Ex giocatore".</p>
      ${gone.length ? `<p class="small" style="margin-top:8px"><b>Si cancella anche ${gone.map(g => esc(g.n)).join(', ')}</b> con tutte le partite, perché nessun altro ha un account.</p>` : ''}
      <form id="delf"><label for="dela" style="margin-top:12px">Per confermare scrivi ELIMINA</label><input id="dela" required autocomplete="off" autocapitalize="characters" pattern="\\s*[Ee][Ll][Ii][Mm][Ii][Nn][Aa]\\s*" title="Scrivi ELIMINA">
      <div class="row" style="margin-top:16px"><button type="button" class="btn ghost" data-act="cancel">Annulla</button><button class="btn danger sp">Elimina account</button></div></form>`);
  }
  else if (a === 'logout') { if (pushOn) await pushDisable(true); await sb.auth.signOut(); }
  else if (a === 'pushon') pushEnable();
  else if (a === 'wa') waModal(mt(b.dataset.m));
  else if (a === 'caps') {
    const m = mt(b.dataset.m), pres = byPres(Object.keys(m.cu).filter(p => m.cu[p] !== 'absent'), m.g);
    modal(`<h3 style="font-size:26px">Capitani</h3><p class="small mut" style="margin-top:4px">Fino a due. Possono comporre le squadre, scegliere colori e modulo di questa partita.</p>
      <form id="capf" data-m="${m.id}"><div class="capl">${pres.map(p => `<label class="check"><input type="checkbox" value="${p}" ${m.caps.includes(p) ? 'checked' : ''}> ${nm(p)}${pl(p).uid ? '' : ' <span class="small mut">(senza account)</span>'}</label>`).join('')}</div>
      <div class="row"><button type="button" class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp">Salva</button></div></form>`);
  }
  else if (a === 'inj') {
    const p = pl(b.dataset.p), val = !p.inj; p.inj = val; render();
    if (!await db(sb.rpc('set_injured', {p_player: p.id, p_val: val}), val ? `${p.n} segnato come infortunato` : `${p.n} di nuovo disponibile`)) { p.inj = !val; render(); }
  }
  else if (a === 'newf') fieldForm(null, b.dataset.g);
  else if (a === 'editf') { const f = fd(b.dataset.f); fieldForm(f, f.g); }
  else if (a === 'svt') { const on = !b.classList.contains('on'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  else if (a === 'geo') {
    const q = document.getElementById('fa').value.trim(), out = document.getElementById('fres');
    if (!q) { fmsg('Scrivi prima l\'indirizzo, oppure incolla un link di Google Maps.'); return; }
    const c = parseCoords(q);
    if (c) { setPin(c[0], c[1]); out.innerHTML = ''; return; }
    if (/goo\.gl|maps\.app/i.test(q)) { fmsg('I link brevi di Google Maps non contengono la posizione. In Google Maps tieni premuto sul campo, tocca le coordinate in alto per copiarle (es. 39.9036, 8.5869) e incollale qui.'); return; }
    b.disabled = true; b.textContent = '…'; out.innerHTML = '';
    const r = await geocode(q);
    b.disabled = false; b.textContent = 'Cerca';
    if (r === null) fmsg('Ricerca non riuscita (rete?). Tocca la mappa nel punto del campo.');
    else if (!r.length) fmsg('Indirizzo non trovato. Prova con via e città, incolla il link del campo da Google Maps, oppure tocca la mappa.');
    else if (r.length === 1) setPin(r[0].lat, r[0].lng);
    else { out.innerHTML = '<p class="small mut">Quale di questi?</p>' + r.map((x, i) => `<button type="button" class="geor" data-act="geopick" data-lat="${x.lat}" data-lng="${x.lng}">${esc(x.label)}</button>`).join(''); fmsg('Scegli il risultato giusto qui sotto.'); }
  }
  else if (a === 'geopick') { setPin(+b.dataset.lat, +b.dataset.lng); document.getElementById('fres').innerHTML = ''; }
  else if (a === 'geome') {
    if (!navigator.geolocation) { toast('Posizione non disponibile su questo telefono'); return; }
    b.disabled = true;
    navigator.geolocation.getCurrentPosition(p => { b.disabled = false; setPin(p.coords.latitude, p.coords.longitude); },
      () => { b.disabled = false; toast('Non riesco a leggere la posizione: controlla il permesso'); }, {enableHighAccuracy: true, timeout: 15000});
  }
  else if (a === 'delf0') {
    const f = fd(b.dataset.f), n = M.filter(m => m.fid === f.id).length;
    modal(`<h3 style="font-size:26px">Eliminare ${esc(f.n)}?</h3><p class="small mut" style="margin-top:6px">${n ? `Le ${n} partite giocate qui restano, con il nome del campo, ma senza mappa e servizi.` : 'Il campo sparisce dall\'elenco.'}</p>
      <div class="row" style="margin-top:16px"><button class="btn ghost" data-act="cancel">Annulla</button><button class="btn danger sp" data-act="delf" data-f="${f.id}">Elimina</button></div>`);
  }
  else if (a === 'delf') {
    closeModal(); const f = fd(b.dataset.f);
    if (await db(sb.from('fields').delete().eq('id', f.id), 'Campo eliminato')) { location.hash = 'campi'; await reload(); }
  }
  else if (a === 'nlater') { localStorage.setItem('nask', Date.now()); render(); }
  else if (a === 'pushoff') pushDisable();
  else if (a === 'npref') {
    const k = b.dataset.k; npref = {...npref, [k]: npref[k] === false}; render();
    const {error} = await sb.from('notify_prefs').upsert({user_id: user.id, prefs: npref});
    if (error) toast(errMsg(error));
  }
  else if (a === 'leave') {
    const g = grp(b.dataset.g);
    modal(`<h3 style="font-size:26px">Uscire da ${esc(g.n)}?</h3><p class="small mut" style="margin-top:6px">Le tue statistiche restano nel gruppo. Per rientrare ti serve di nuovo il link d'invito.</p>
      <div class="row" style="margin-top:16px"><button class="btn ghost" data-act="cancel">Annulla</button><button class="btn danger sp" data-act="leave2" data-g="${g.id}">Esci dal gruppo</button></div>`);
  }
  else if (a === 'leave2') {
    closeModal();
    if (await db(sb.rpc('leave_group', {p_group: b.dataset.g}), 'Sei uscito dal gruppo')) { location.hash = 'home'; await reload(); }
  }
  else if (a === 'delm') {
    modal(`<h3 style="font-size:26px">Eliminare la partita?</h3><p class="small mut" style="margin-top:6px">Si perdono convocazioni, tabellino e voti di questa partita.</p>
      <div class="row" style="margin-top:16px"><button class="btn ghost" data-act="cancel">Annulla</button><button class="btn danger sp" data-act="delm2" data-m="${m.id}">Elimina</button></div>`);
  }
  else if (a === 'delm2') {
    closeModal(); const gid = m.g; M = M.filter(x => x.id !== m.id); location.hash = 'g-' + gid;
    await db(sb.from('matches').delete().eq('id', m.id), 'Partita eliminata');
  }
  else if (a === 'editp') {
    const p = pl(b.dataset.p), g = grp(p.g), self = p.uid === user.id;
    modal(`<h3 style="font-size:26px">${esc(p.n)}</h3><form id="epf" data-p="${p.id}">
      <div><label for="pn">Nome</label><input id="pn" value="${esc(p.n)}" maxlength="40" required></div>
      <div><label>Ruolo preferito</label><div class="lvsel pos" id="ppos" data-v="${p.pos}">${POS.map(([k, n]) => `<button type="button" class="${k === p.pos ? 'on' : ''}" data-act="pos" data-v="${k}">${n}</button>`).join('')}</div></div>
      <div><label>Livello (per bilanciare le squadre)</label><div class="lvsel" id="plv" data-v="${p.r}">${[1,2,3,4,5].map(n => `<button type="button" class="${n === p.r ? 'on' : ''}" data-act="lv" data-v="${n}">${n}</button>`).join('')}</div></div>
      <label class="check"><input type="checkbox" id="padm" ${p.adm ? 'checked' : ''} ${self ? 'disabled' : ''}> Admin del gruppo</label>
      <label class="check"><input type="checkbox" id="pmis" ${p.mis ? 'checked' : ''}> Mister <span class="small mut">(aggiunge giocatori, crea partite e fa le squadre)</span></label>
      <div class="row"><button type="button" class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp">Salva</button></div>
      ${self ? '' : `<button type="button" class="btn ghost" style="width:100%" data-act="rmp" data-p="${p.id}">Togli dalla rosa di ${esc(g.n)}</button>`}</form>`);
  }
  else if (a === 'lv') { const w = document.getElementById('plv'); w.dataset.v = b.dataset.v; w.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); }
  else if (a === 'rmp0') {
    const p = pl(b.dataset.p);
    modal(`<h3 style="font-size:26px">Togliere ${esc(p.n)} dalla rosa?</h3><p class="small mut" style="margin-top:6px">Non verrà più convocato e sparisce dall'elenco dei giocatori. Gol, presenze e voti delle partite già giocate restano nello storico. Se ha un account e rientra con il link d'invito, ritrova tutto.</p>
      <div class="row" style="margin-top:16px"><button class="btn ghost" data-act="cancel">Annulla</button><button class="btn danger sp" data-act="rmp" data-p="${p.id}">Togli dalla rosa</button></div>`);
  }
  else if (a === 'tpw0') {
    const p = pl(b.dataset.p);
    modal(`<h3 style="font-size:26px">Password provvisoria per ${esc(p.n)}?</h3><p class="small mut" style="margin-top:6px">Serve se ha dimenticato la password. La sua password attuale smette di funzionare e viene disconnesso dai suoi dispositivi. Tu gli mandi quella provvisoria su WhatsApp: entra con la sua email e quella, poi l'app gli fa scegliere una password nuova.</p>
      <div class="row" style="margin-top:16px"><button class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp" data-act="tpw" data-p="${p.id}">Crea password</button></div>`);
  }
  else if (a === 'tpw') {
    const p = pl(b.dataset.p); b.disabled = true;
    const {data, error} = await sb.rpc('admin_temp_password', {p_player: p.id});
    if (error || !data) { closeModal(); toast(error ? errMsg(error) : 'Non è stato possibile'); return; }
    const url = location.origin + location.pathname, txt = `Ciao ${p.n}, password provvisoria per Terzo Tempo: ${data}\nEntra con la tua email e questa password, poi scegline una nuova 👉 ${url}`;
    modal(`<h3 style="font-size:26px">Password di ${esc(p.n)}</h3><p class="small mut" style="margin-top:6px">Mandala solo a questo giocatore. Al primo accesso dovrà sceglierne una nuova.</p>
      <div class="tpw" id="tpwv">${esc(data)}</div>
      <div class="row"><a class="btn sp" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(txt)}">Manda su WhatsApp</a><button class="btn ghost" data-act="tpwc" data-v="${esc(data)}">Copia</button></div>
      <button class="btn ghost" style="width:100%;margin-top:10px" data-act="cancel">Chiudi</button>`);
  }
  else if (a === 'tpwc') { try { await navigator.clipboard.writeText(b.dataset.v); toast('Password copiata'); } catch { toast('Copiala a mano'); } }
  else if (a === 'rmp') {
    closeModal(); const p = pl(b.dataset.p); p.act = false;
    await db(sb.from('players').update({active: false, is_admin: false, is_coach: false}).eq('id', p.id), `${p.n} tolto dalla rosa`);
    if (route.startsWith('pl-')) location.hash = 'giocatori';
    await reload();
  }
  else if (a === 'newm') {
    const nx = Date.now() + 7 * DAY, last = M.filter(x => x.g === b.dataset.g).sort((x, y) => x.dt - y.dt).at(-1);
    modal(`<h3 style="font-size:26px">Nuova partita</h3><p class="small mut" style="margin-top:4px">${esc(grp(b.dataset.g).n)}. Tutta la rosa riceve la convocazione.</p>
      <form id="nmf" data-g="${b.dataset.g}"><div class="fg"><div><label for="nd">Data</label><input id="nd" type="date" required value="${ymd(nx)}"></div><div><label for="nt">Ora</label><input id="nt" type="time" required value="${last ? hm(last.dt) : '21:00'}"></div></div>
      ${fieldSel(b.dataset.g, last?.fid, last?.loc)}
      <div><label for="nf">Formato</label><select id="nf">${[5,7,8].map(f => `<option value="${f}" ${last?.fmt === f ? 'selected' : ''}>${f === 5 ? 'Calcetto a 5' : 'Calcio a ' + f}</option>`).join('')}</select></div>
      <label class="check"><input type="checkbox" id="opc"> Attiva più tardi</label>
      <div id="opw" hidden>${opFields(Date.now() + DAY, '09:00')}</div>
      <p class="err" id="oper" hidden></p>
      <div class="row"><button type="button" class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp" id="nmb">Crea e convoca</button></div></form>`);
  }
  else if (a === 'editm') {
    modal(`<h3 style="font-size:26px">Modifica partita</h3>
      <form id="emf" data-m="${m.id}"><div class="fg"><div><label for="nd">Data</label><input id="nd" type="date" required value="${ymd(m.dt)}"></div><div><label for="nt">Ora</label><input id="nt" type="time" required value="${hm(m.dt)}"></div></div>
      ${fieldSel(m.g, m.fid, m.loc)}
      ${m.op ? opFields(m.op, hm(m.op)) + '<p class="err" id="oper" hidden></p>' : ''}
      <div class="row"><button type="button" class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp">Salva</button></div></form>`);
  }
  else if (a === 'opnow') {
    b.disabled = true;
    if (await db(sb.from('matches').update({opens_at: null}).eq('id', m.id), 'Partita attivata: convocazioni aperte')) {
      await reload(); const x = mt(m.id); if (x) waModal(x, 'Partita attivata. Vuoi avvisare il gruppo anche su WhatsApp? Si apre già scritto: scegli il gruppo e premi invio.');
    }
  }
  else if (a === 'newg') {
    modal(`<h3 style="font-size:26px">Nuovo gruppo</h3><form id="ngf"><div><label for="gn">Nome</label><input id="gn" required maxlength="60" placeholder="Es. Calcetto del lunedì"></div>
      <div><label for="gd">Descrizione</label><input id="gd" placeholder="Campo, orario, regole"></div>
      <div class="row"><button type="button" class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp">Crea gruppo</button></div></form>`);
  }
  else if (a === 'editg') {
    const g = grp(b.dataset.g);
    modal(`<h3 style="font-size:26px">Modifica gruppo</h3><form id="egf" data-g="${g.id}"><div><label for="gn">Nome</label><input id="gn" required maxlength="60" value="${esc(g.n)}"></div>
      <div><label for="gd">Descrizione</label><input id="gd" value="${esc(g.d)}"></div>
      <div><label>Colore</label><div class="sw" id="gcs" data-v="${g.c}">${COL.filter(c => !light(c.c)).map(c => `<button type="button" aria-label="${c.n}" class="${c.c === g.c ? 'on' : ''}" style="background:${c.c}" data-act="gcol" data-c="${c.c}"></button>`).join('')}</div></div>
      <div class="row"><button type="button" class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp">Salva</button></div></form>`);
  }
  else if (a === 'rules') {
    const g = grp(b.dataset.g);
    modal(`<h3 style="font-size:26px">Regole del gruppo</h3><form id="rgf" data-g="${g.id}"><div><label for="gru">Una regola per riga</label><textarea id="gru" rows="10" maxlength="3000">${esc(g.ru)}</textarea></div>
      ${g.ru ? '' : '<button type="button" class="btn ghost sm" data-act="rulex">Parti da un esempio</button>'}
      <div class="row"><button type="button" class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp">Salva</button></div></form>`);
  }
  else if (a === 'rulex') { document.getElementById('gru').value = RULES_EX; b.remove(); }
  else if (a === 'gcol') { const w = document.getElementById('gcs'); w.dataset.v = b.dataset.c; w.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); }
});

// giorno e ora di attivazione di una partita programmata
const opFields = (t, h) => `<div class="fg"><div><label for="od">Si attiva il</label><input id="od" type="date" value="${ymd(t)}"></div><div><label for="ot">Alle</label><input id="ot" type="time" value="${h}"></div></div>
  <p class="small mut" style="margin-top:6px">Fino ad allora la vedono solo admin e mister. Poi compare a tutti e parte la convocazione.</p>`;
function opRead(start) { // orario scelto, oppure null (con il motivo scritto nel modulo)
  const d = document.getElementById('od').value, t = document.getElementById('ot').value, at = d && t ? dtFrom(d, t) : null;
  const er = !at ? 'Scegli giorno e ora di attivazione.' : at <= Date.now() ? "L'orario di attivazione è già passato." : at >= start ? "L'attivazione deve essere prima dell'inizio della partita." : '';
  const e = document.getElementById('oper'); e.textContent = er; e.hidden = !er;
  return er ? null : at;
}
const dtFrom = (d, t) => { const [y, mo, dd] = d.split('-').map(Number), [hh, mi] = t.split(':').map(Number); return new Date(y, mo - 1, dd, hh, mi); };

document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, v = id => document.getElementById(id)?.value ?? '';
  const btn = f.querySelector('button:not([type=button])');
  if (f.id === 'authf') {
    const email = v('ae').trim(), password = v('ap'), name = v('an').trim();
    busy = true; authErr = ''; render();
    const keep = () => { const ae = document.getElementById('ae'), an = document.getElementById('an'); if (ae) ae.value = email; if (an) an.value = name; };
    keep();
    try {
      if (authMode === 'up') {
        const {data, error} = await sb.auth.signUp({email, password, options: {data: {name}, emailRedirectTo: location.origin + location.pathname}});
        if (error) throw error;
        if (!data.session) authErr = 'Ti abbiamo mandato una mail: conferma l\'indirizzo e poi accedi.';
      } else {
        const {error} = await sb.auth.signInWithPassword({email, password});
        if (error) throw error;
      }
    } catch (err) { authErr = errMsg(err); }
    busy = false; render(); keep();
    return;
  }
  if (f.id === 'resetf') {
    const email = v('re').trim();
    busy = true; authErr = ''; authInfo = ''; render();
    const {error} = await sb.auth.resetPasswordForEmail(email, {redirectTo: location.origin + location.pathname});
    busy = false;
    if (error) authErr = /rate limit/i.test(error.message) ? 'Troppe richieste in poco tempo: riprova tra un\'ora.' : errMsg(error);
    else authInfo = 'Fatto: se l\'email è registrata ti arriva un link. Aprilo da questo telefono.';
    render(); const re = document.getElementById('re'); if (re) re.value = email;
    return;
  }
  if (f.id === 'fdf') {
    const me = document.getElementById('fmap'), lat = parseFloat(me?.dataset.lat), lng = parseFloat(me?.dataset.lng);
    const row = {name: v('fn').trim(), address: v('fa').trim(), lat: isNaN(lat) ? null : lat, lng: isNaN(lng) ? null : lng,
      services: [...f.querySelectorAll('.sv.on')].map(x => x.dataset.k), phone: v('fp').trim(), notes: v('fno').trim()};
    if (!row.name) return;
    if (btn) btn.disabled = true;
    const id = f.dataset.f;
    const r = id ? await db(sb.from('fields').update(row).eq('id', id), 'Campo aggiornato')
      : await db(sb.from('fields').insert({...row, group_id: f.dataset.g}).select().single(), 'Campo aggiunto');
    if (!r) { if (btn) btn.disabled = false; return; }
    if (id) await sb.from('matches').update({location: row.name}).eq('field_id', id).eq('status', 'sched');
    closeModal(); await reload();
    if (!id && r.id) location.hash = 'f-' + r.id;
    return;
  }
  if (f.id === 'capf') {
    const ids = [...f.querySelectorAll('input:checked')].map(x => x.value);
    if (ids.length > 2) { toast('Al massimo due capitani'); return; }
    const m = mt(f.dataset.m); closeModal(); m.caps = ids; render();
    await db(sb.rpc('set_captains', {p_match: m.id, p_ids: ids}), ids.length ? `Capitani: ${ids.map(p => pl(p).n).join(' e ')}` : 'Nessun capitano');
    return;
  }
  if (f.id === 'joinf') {
    const t = v('jl').trim(), c = (t.match(/join-([a-z0-9]+)/i) || t.match(/^([a-z0-9]{6,32})$/i) || [])[1];
    if (!c) { toast('Link non valido: copia tutto il link che ti hanno mandato'); return; }
    document.activeElement?.blur(); location.hash = 'join-' + c.toLowerCase();
    return;
  }
  if (f.id === 'npf' || f.id === 'pwf') {
    const a1 = v(f.id === 'npf' ? 'np1' : 'pw1'), a2 = v(f.id === 'npf' ? 'np2' : 'pw2');
    if (a1 !== a2) { if (f.id === 'npf') { authErr = 'Le due password non coincidono.'; render(); } else toast('Le due password non coincidono'); return; }
    if (btn) btn.disabled = true;
    const {data: ud, error} = await sb.auth.updateUser({password: a1, data: {must_change: false}});
    if (error) { if (f.id === 'npf') { authErr = errMsg(error); render(); } else { toast(errMsg(error)); btn.disabled = false; } return; }
    if (ud?.user) user = ud.user;
    recovering = false; authErr = ''; document.activeElement?.blur(); render(); toast('Password aggiornata');
    return;
  }
  if (btn) btn.disabled = true;
  if (f.id === 'addp') {
    const n = v('np').trim(); if (!n) { btn.disabled = false; return; }
    const gid = f.dataset.g;
    if (await db(sb.from('players').insert({group_id: gid, name: n}), `${n} aggiunto alla rosa`)) await reload();
  } else if (f.id === 'evf') {
    const m = mt(f.dataset.m), p = v('ep'), min = Math.max(0, +v('em') || 0);
    if (!p) return;
    const row = evk === 'g' ? {match_id: m.id, kind: 'g', player_id: p, assist_id: v('ea') || null, minute: min} : evk === 'o' ? {match_id: m.id, kind: 'g', player_id: p, own: true, minute: min} : {match_id: m.id, kind: 'c', player_id: p, card: v('ek'), minute: min};
    const r = await db(sb.from('events').insert(row).select().single(), evk === 'g' ? `Gol di ${pl(p).n}` : evk === 'o' ? `Autogol di ${pl(p).n}` : `Cartellino a ${pl(p).n}`);
    if (r) { if (r.kind === 'g') { m.goals.push({id: r.id, p: r.player_id, a: r.assist_id, m: r.minute, o: !!r.own}); m.goals.sort((x, y) => x.m - y.m); } else m.cards.push({id: r.id, p: r.player_id, k: r.card, m: r.minute}); }
    document.activeElement?.blur(); render();
  } else if (f.id === 'nmf') {
    const fmt = +v('nf'), start = dtFrom(v('nd'), v('nt')), later = document.getElementById('opc').checked, op = later ? opRead(start) : null;
    if (later && !op) { btn.disabled = false; return; }
    const r = await db(sb.from('matches').insert({group_id: f.dataset.g, starts_at: start.toISOString(), ...fieldVal(), fmt, ...(op ? {opens_at: op.toISOString()} : {}),
      team_a: {c: '#ff5b14', f: MOD[fmt][0], p: []}, team_b: {c: '#2456e8', f: MOD[fmt][1], p: []}}).select().single());
    closeModal();
    if (r) { await reload(); location.hash = 'm-' + r.id; if (op) toast(`Partita programmata: si attiva ${opT(+op)}`); const nm2 = mt(r.id); if (nm2 && !op) setTimeout(() => waModal(nm2, 'Partita creata. Vuoi avvisare il gruppo anche su WhatsApp? Si apre già scritto: scegli il gruppo e premi invio.'), 300); }
  } else if (f.id === 'emf') {
    const m = mt(f.dataset.m), start = dtFrom(v('nd'), v('nt')), later = !!document.getElementById('od'), op = later ? opRead(start) : null;
    if (later && !op) { btn.disabled = false; return; }
    const row = {starts_at: start.toISOString(), ...fieldVal()};
    closeModal();
    // se intanto la partita si è attivata, l'orario di attivazione non si riscrive
    if (op && !await db(sb.from('matches').update({opens_at: op.toISOString()}).eq('id', m.id).not('opens_at', 'is', null))) return;
    if (await db(sb.from('matches').update(row).eq('id', m.id), 'Partita aggiornata')) await reload();
  } else if (f.id === 'ngf') {
    const gid = await db(sb.rpc('create_group', {p_name: v('gn').trim(), p_descr: v('gd').trim(), p_color: COL[[0, 1, 6, 7, 4][G.length % 5]].c, p_my_name: myName()}));
    closeModal();
    if (gid) { await reload(); location.hash = 'g-' + gid; toast('Gruppo creato: ora invita gli amici con il link'); }
  } else if (f.id === 'egf') {
    closeModal();
    if (await db(sb.from('groups').update({name: v('gn').trim(), descr: v('gd').trim(), color: document.getElementById('gcs')?.dataset.v}).eq('id', f.dataset.g), 'Gruppo aggiornato')) await reload();
  } else if (f.id === 'rgf') {
    closeModal();
    if (await db(sb.from('groups').update({rules: v('gru').trim()}).eq('id', f.dataset.g), 'Regole salvate')) await reload();
  } else if (f.id === 'epf') {
    const lv = +document.getElementById('plv').dataset.v, adm = document.getElementById('padm');
    const upd = {name: v('pn').trim(), level: lv, pos: document.getElementById('ppos').dataset.v};
    if (!adm.disabled) upd.is_admin = adm.checked;
    upd.is_coach = document.getElementById('pmis').checked;
    closeModal();
    if (await db(sb.from('players').update(upd).eq('id', f.dataset.p), 'Giocatore aggiornato')) await reload();
  } else if (f.id === 'skf') {
    const sk = Object.fromEntries(SK.map(([k]) => [k, +v('sk-' + k)])), x = pl(f.dataset.p);
    closeModal(); x.sk = sk; render();
    if (await db(sb.rpc('set_skills', {p_player: x.id, p_skills: sk}), `Valutazione di ${x.n}: ${ovr(sk)}`)) await reload();
  } else if (f.id === 'delf') {
    const {error} = await sb.rpc('delete_my_account');
    if (error) { closeModal(); toast(errMsg(error)); return; }
    closeModal(); if (pushOn) await pushDisable(true).catch(() => {});
    await sb.auth.signOut({scope: 'local'}).catch(() => {});
    location.hash = 'home'; toast('Account eliminato');
  } else if (f.id === 'namef') {
    const n = v('mn').trim(); if (!n) return;
    const {data, error} = await sb.auth.updateUser({data: {name: n}});
    if (error) { toast(errMsg(error)); btn.disabled = false; return; }
    user = data.user;
    await db(sb.rpc('set_my_name', {p_name: n}), 'Nome aggiornato');
    document.activeElement?.blur(); await reload();
  }
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'opc') { document.getElementById('opw').hidden = !t.checked; document.getElementById('oper').hidden = true; document.getElementById('nmb').textContent = t.checked ? 'Programma' : 'Crea e convoca'; }
  if (t.id === 'km') { const m = mt(t.dataset.m); m.km = +t.value; delete kst[m.id]; t.blur(); render(); db(sb.from('matches').update({keeper_min: m.km}).eq('id', m.id), m.km ? `Cambio portiere ogni ${m.km} minuti` : 'Avviso cambio portiere spento'); }
  else if (t.id === 'mod') { const m = mt(t.dataset.m); m[ft].f = t.value; t.blur(); render(); saveTeams(m); }
  else if (t.id === 'hg') { hf.g = t.value; t.blur(); render(); }
  else if (t.id === 'dg') { dgSel = t.value; t.blur(); render(); }
  else if (t.id === 'impf') { impRead(t.files?.[0]); }
});
document.addEventListener('input', e => {
  if (e.target.id?.startsWith('sk-')) {
    document.getElementById('so-' + e.target.id.slice(3)).textContent = e.target.value;
    document.getElementById('sko').textContent = ovr(Object.fromEntries(SK.map(([k]) => [k, +document.getElementById('sk-' + k).value])));
    return;
  }
  if (e.target.id === 'hq') { hf.q = e.target.value; const pos = e.target.selectionStart; render(); const i = document.getElementById('hq'); i.focus(); i.setSelectionRange(pos, pos); }
});
document.addEventListener('focusout', () => setTimeout(() => { if (dirty) safeRender(); }, 0));
document.addEventListener('keydown', e => { if (e.key === 'Escape') { lg = null; closeModal(); } });

/* ---------- drag & drop (pointer, funziona anche al tocco) ---------- */
let drag = null;
/* schede della partita: si passa dall'una all'altra anche scorrendo di lato */
function goTab(m, t, dir) {
  const ks = mTabs(m).map(x => x[0]), cur = ks.includes(mtab[m.id]) ? mtab[m.id] : defTab(m);
  if (!ks.includes(t) || t === cur) return;
  dir = dir || (ks.indexOf(t) > ks.indexOf(cur) ? 1 : -1);
  mtab[m.id] = t; sel = null; dsel = null; render();
  const a = document.getElementById('app');
  if (a.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) a.animate([{transform: `translateX(${dir * 40}px)`, opacity: .3}, {transform: 'none', opacity: 1}], {duration: 220, easing: 'ease-out'});
  const tb = document.querySelector('.tabs .on'); if (tb) tb.scrollIntoView({block: 'nearest', inline: 'center'});
}
let sw0 = null;
document.addEventListener('touchstart', e => {
  sw0 = null;
  if (!route.startsWith('m-') || e.touches.length !== 1 || document.querySelector('#ov.open')) return;
  if (e.target.closest('[data-drag], .pitch, input, textarea, select, .map, .tabs, .leaflet-container, [data-noswipe]')) return;
  sw0 = {x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now()};
}, {passive: true});
document.addEventListener('touchend', e => {
  if (!sw0) return;
  const dx = e.changedTouches[0].clientX - sw0.x, dy = e.changedTouches[0].clientY - sw0.y, dt = Date.now() - sw0.t; sw0 = null;
  if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6 || dt > 700) return;
  const m = mt(route.slice(2)); if (!m) return;
  const ks = mTabs(m).map(x => x[0]), cur = ks.includes(mtab[m.id]) ? mtab[m.id] : defTab(m), i = ks.indexOf(cur) + (dx < 0 ? 1 : -1);
  if (i >= 0 && i < ks.length) goTab(m, ks[i], dx < 0 ? 1 : -1);
}, {passive: true});

document.addEventListener('pointerdown', e => {
  const c = e.target.closest('[data-drag]');
  if (!c || e.button > 0) return;
  drag = {id:c.dataset.drag, el:c, x:e.clientX, y:e.clientY, on:false, g:null, hot:null};
});
document.addEventListener('pointermove', e => {
  if (!drag) return;
  if (!drag.on) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    drag.on = true;
    const r = drag.el.getBoundingClientRect();
    drag.ox = drag.x - r.left; drag.oy = drag.y - r.top;
    drag.g = drag.el.cloneNode(true); drag.g.classList.add('dghost'); drag.g.style.width = r.width + 'px';
    document.body.append(drag.g); drag.el.classList.add('lift');
  }
  e.preventDefault();
  drag.g.style.transform = `translate(${e.clientX - drag.ox}px,${e.clientY - drag.oy}px) scale(1.06)`;
  const under = document.elementFromPoint(e.clientX, e.clientY);
  const oc = under?.closest('[data-drag]'), tc = oc && oc.dataset.drag !== drag.id && !oc.classList.contains('dghost') ? oc : null;
  if (tc !== drag.hc) { drag.hc?.classList.remove('swp'); tc?.classList.add('swp'); drag.hc = tc; }
  const z = tc ? null : under?.closest('[data-zone]');
  if (z !== drag.hot) { drag.hot?.classList.remove('hot'); z?.classList.add('hot'); drag.hot = z; }
}, {passive:false});
function endDrag(e, ok) {
  if (!drag) return;
  const d = drag; drag = null;
  if (!d.on) return;
  d.g.remove(); d.el.classList.remove('lift'); d.hot?.classList.remove('hot'); d.hc?.classList.remove('swp');
  suppress = true; setTimeout(() => suppress = false, 50);
  if (ok && d.hc) swapP(mt(route.slice(2)), d.id, d.hc.dataset.drag);
  else if (ok && d.hot) moveP(mt(route.slice(2)), d.id, d.hot.dataset.zone);
  else if (dirty) safeRender();
}
document.addEventListener('pointerup', e => endDrag(e, true));
document.addEventListener('pointercancel', e => endDrag(e, false));

/* ---------- diretta: cronometro, cambio portiere, schermo acceso ---------- */
const kst = {}, KPAUSE = 30;
let actx = null, wake = null, kwait = null, vpend = null;
function unlockAudio() {
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch {}
}
function beep(at, f, d, vol = 0.5) {
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = 'square'; o.frequency.value = f; o.connect(g); g.connect(actx.destination);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + d);
  o.start(at); o.stop(at + d + 0.05);
}
// trillo tipo fischietto: nota acuta che vibra veloce, a volume pieno
function trill(d = 0.9, f = 2700) {
  try {
    unlockAudio(); if (!actx) return;
    const t = actx.currentTime, out = actx.createGain(), lfo = actx.createOscillator(), dep = actx.createGain();
    lfo.frequency.value = 26; dep.gain.value = 320; lfo.connect(dep);
    out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.9, t + 0.03);
    out.gain.setValueAtTime(0.9, t + d - 0.06); out.gain.exponentialRampToValueAtTime(0.0001, t + d);
    out.connect(actx.destination);
    [['sine', 1, 0.75], ['square', 0.5, 0.25]].forEach(([ty, mul, vol]) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = ty; o.frequency.value = f * mul; dep.connect(o.frequency); g.gain.value = vol; o.connect(g); g.connect(out);
      o.start(t); o.stop(t + d + 0.05);
    });
    lfo.start(t); lfo.stop(t + d + 0.05);
  } catch {}
}
const tick1 = (f = 1500, d = 0.12) => { try { unlockAudio(); if (actx) beep(actx.currentTime, f, d, 0.7); } catch {} };
const buzz = p => { try { navigator.vibrate?.(p); } catch {} };
function kBox(html) {
  const box = document.getElementById('kal') || Object.assign(document.createElement('div'), {id: 'kal', className: 'kal'});
  box.setAttribute('role', 'alert'); box.innerHTML = `<div>${html}</div>`;
  if (!box.isConnected) document.body.append(box);
  return box;
}
async function saveClock(m) { await db(sb.from('matches').update({clock_start: m.cs ? new Date(m.cs).toISOString() : null, clock_acc: m.ca}).eq('id', m.id)); }
// arrivati al cambio: fermo il cronometro, pausa di 30 secondi, poi riparte
async function kChange(m, k) {
  const per = m.km * 60;
  m.ca = k * per; m.cs = null; document.getElementById('kcd')?.remove();
  trill(1.6, 2900); buzz([700, 150, 700]);
  kwait = {m: m.id, at: Date.now() + KPAUSE * 1000, ca: m.ca};
  render(); kDraw();
  await saveClock(m);
}
function kDraw() {
  if (!kwait) return;
  const m = mt(kwait.m), n = Math.max(0, Math.ceil((kwait.at - Date.now()) / 1000));
  kBox(`<div style="font-size:54px;line-height:1">🧤</div><b>CAMBIO PORTIERE</b><p>Si riparte tra</p><div class="kn">${n}</div>
    <div class="row" style="justify-content:center"><button class="btn" data-act="kgo" data-m="${m.id}">Riparti subito</button><button class="btn ghost2" data-act="kstay">Resta in pausa</button></div>`);
}
async function kResume(m, now) {
  const w = kwait; kwait = null; document.getElementById('kal')?.remove();
  if (!m || !w || m.cs || m.ca !== w.ca || m.st === 'done') return;
  m.cs = Date.now(); trill(1.1); buzz([400]); render();
  await saveClock(m);
}
const liveOn = () => { const m = route.startsWith('m-') && mt(route.slice(2)); return m && m.st !== 'done' && document.getElementById('clk') ? m : null; };
async function syncWake() {
  const m = liveOn(), want = !!(m && (m.cs || kwait) && document.visibilityState === 'visible');
  try {
    if (want && !wake && navigator.wakeLock) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
    else if (!want && wake) { const w = wake; wake = null; await w.release(); }
  } catch {}
}
setInterval(() => {
  if (kwait) { if (Date.now() >= kwait.at) kResume(mt(kwait.m)); else kDraw(); }
  const m = liveOn(); if (!m) return;
  const e = el(m), kp = document.getElementById('kp');
  document.getElementById('clk').textContent = clock(e);
  if (kp && m.km) kp.innerHTML = keepTxt(m);
  if (!(m.km && m.cs && isAdm(m.g))) { if (kst[m.id]) kst[m.id].live = false; document.getElementById('kcd')?.remove(); return; }
  const per = m.km * 60, k = Math.floor(e / per), left = per - (e % per), sec = Math.ceil(left);
  let st = kst[m.id];
  if (!st || !st.live) st = kst[m.id] = {k, live: true, warned: left <= 30, cd: left <= 10 ? sec : 99};
  if (k > st.k) { st.k = k; st.warned = false; st.cd = 99; kChange(m, k); return; }
  if (!st.warned && left <= 30) { st.warned = true; trill(0.7); buzz([300]); toast('Cambio portiere tra 30 secondi'); }
  if (left <= 10 && sec < st.cd) {
    st.cd = sec; tick1(sec <= 3 ? 1900 : 1400, 0.15); buzz([80]);
    const cd = document.getElementById('kcd') || document.body.appendChild(Object.assign(document.createElement('div'), {id: 'kcd', className: 'kcd'}));
    cd.innerHTML = `<span>🧤 Cambio portiere tra</span><b>${sec}</b>`;
  }
}, 250);

/* ---------- gol (anche da comando vocale) ---------- */
async function addGoal(mm, g) {
  const row = {match_id: mm.id, kind: 'g', player_id: g.p, assist_id: g.o ? null : g.a || null, minute: g.min};
  if (g.o) row.own = true;
  const r = await db(sb.from('events').insert(row).select().single(), g.o ? `Autogol di ${pl(g.p).n}` : `Gol di ${pl(g.p).n}!`);
  if (r) { mm.goals.push({id: r.id, p: r.player_id, a: r.assist_id, m: r.minute, o: !!r.own}); mm.goals.sort((x, y) => x.m - y.m); buzz([120]); }
  render();
}
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const norm = t => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
function lev(a, b) {
  const d = Array.from({length: a.length + 1}, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// varianti di un nome: "MaxLocomotiva90" -> "maxlocomotiva90", "max locomotiva", "maxlocomotiva", "max", "locomotiva"
function nameKeys(n) {
  const split = String(n).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([a-zA-Z])(\d)/g, '$1 $2');
  const a = norm(n), b = norm(split), c = b.replace(/\d+/g, '').replace(/\s+/g, ' ').trim();
  const out = new Set([a, b, c, c.replace(/ /g, ''), ...c.split(' ').filter(x => x.length > 1)]);
  return [...out].filter(Boolean);
}
// quanto le parole dette somigliano a un nome (0 = uguale); null se troppo diverso
function nameScore(w, keys) {
  const ws = [w, w.replace(/ /g, ''), w.replace(/\d+/g, '').trim(), w.split(' ')[0]].filter(Boolean);
  let best = 99;
  for (const x of ws) for (const k of keys) {
    let d = x === k ? 0 : (k.startsWith(x) && x.length >= 3) || (x.startsWith(k) && k.length >= 3) ? 1 : lev(x, k) + 1;
    if (d > 1 && d - 1 > Math.max(1, Math.floor(Math.max(x.length, k.length) * 0.34))) d = 99; // troppo diverso
    if (d < best) best = d;
  }
  return best;
}
// trova il giocatore in campo più vicino alle parole dette
function findP(m, words, pool) {
  const w = norm(words).replace(/^(?:di|da|del|dello|della|il|lo|la|l) /, ''); if (!w) return null;
  let best = null, bs = 99, tie = false;
  (pool || [...m.A.p, ...m.B.p]).forEach(p => {
    const sc = nameScore(w, nameKeys(pl(p).n));
    if (sc < bs) { bs = sc; best = p; tie = false; } else if (sc === bs && sc < 99) tie = true;
  });
  return bs < 99 && !(tie && bs > 0) ? best : null;
}
const KW = '(?:gol|goal|gool|gold|col|rete|segna|segnato|ha segnato|a segno|marca|marcatore)';
const AS = '(?:assist\\w*|su assist|con assist|passaggio|su passaggio|servito da|assistenza|a sist)';
function parseCmd(m, t) {
  const s = ' ' + norm(t).replace(/\bauto ?rete\b|\bauto ?gol\b|\bauto ?goal\b|\bautogoal\b/g, 'autogol') + ' ';
  if (/\b(annulla|cancella|togli)\b/.test(s)) return {undo: true};
  let r = s.match(/\bautogol (?:di |del |della )?(.+?)\s*$/) || s.match(/^\s*(.+?) autogol\s*$/);
  if (r) { const p = findP(m, r[1]); return p ? {p, o: true} : {miss: r[1].trim()}; }
  let who = null, ast = null;
  r = s.match(new RegExp('\\b' + KW + ' (.+?)(?: ' + AS + ' (.+?))?\\s*$'));
  if (r) { who = r[1]; ast = r[2]; }
  else if ((r = s.match(new RegExp('^\\s*(.+?) ' + KW + '(?: ' + AS + ' (.+?))?\\s*$')))) { who = r[1]; ast = r[2]; }
  else if ((r = s.match(new RegExp('^\\s*(.+?) ' + AS + ' (.+?)\\s*$')))) { who = r[1]; ast = r[2]; }
  else who = s; // solo il nome: vale come gol
  who = who.replace(new RegExp('\\b' + KW + '\\b', 'g'), ' ').trim();
  const p = findP(m, who); if (!p) return {miss: who.replace(/^(?:di|da|del|dello|della|il|lo|la|l) /, '')};
  const a = ast ? findP(m, ast) : null;
  return {p, a: a && a !== p && sideOf(m, a) === sideOf(m, p) ? a : null, an: !!ast && !a};
}
function listen(m) {
  if (!SR) return toast('Il comando vocale non funziona su questo browser: usa Chrome su Android');
  const min = liveMin(m), rec = new SR();
  rec.lang = 'it-IT'; rec.interimResults = false; rec.maxAlternatives = 5;
  modal(`<div class="vlisten"><div class="vdot"></div><h3 style="font-size:26px">Ti ascolto…</h3><p class="small mut">Di' per esempio: <b>"gol Marco assist Luca"</b>, <b>"autogol Paolo"</b> oppure <b>"annulla"</b>.</p>
    <button class="btn ghost" style="margin-top:14px" data-act="cancel">Annulla</button></div>`);
  let done = false;
  rec.onresult = e => {
    done = true;
    const alts = Array.from(e.results[0]).map(r => r.transcript);
    let c = null, heard = alts[0], miss = null;
    for (const t of alts) { const x = parseCmd(m, t); if (x && !x.miss) { c = x; heard = t; break; } if (x?.miss && !miss) miss = x.miss; }
    if (!c) {
      const inField = [...m.A.p, ...m.B.p];
      modal(`<h3 style="font-size:26px">Non ho capito</h3><p class="small mut" style="margin-top:6px">Ho sentito: "<b>${esc(heard)}</b>".${miss ? ` Non trovo "<b>${esc(miss)}</b>" tra i giocatori in campo.` : ''}</p>
        ${inField.length ? `<p class="small" style="margin-top:8px">In campo: ${inField.map(p => esc(pl(p).n)).join(', ')}</p>` : '<p class="small" style="margin-top:8px">Prima componi le squadre: il comando vocale cerca i nomi tra i giocatori in campo.</p>'}
        <p class="small mut" style="margin-top:6px">Prova con "gol" e il nome, per esempio "gol ${esc(inField.length ? nameKeys(pl(inField[0]).n).at(-1) : 'Marco')}".</p>
        <div class="row" style="margin-top:16px"><button class="btn ghost" data-act="cancel">Chiudi</button><button class="btn sp" data-act="vagain">Riprova</button></div>`);
      vpend = {m: m.id}; return;
    }
    vpend = {...c, m: m.id, min};
    const team = c.p ? m[gs(m, {p: c.p, o: c.o})] : null;
    const what = c.undo ? (m.goals.at(-1) ? `Annullare l'ultimo gol (${nm(m.goals.at(-1).p)}, ${m.goals.at(-1).m}')?` : 'Non ci sono gol da annullare.')
      : c.o ? `Autogol di <b>${nm(c.p)}</b>: punto per ${tdot(team.c)} ${colName(team.c)} · ${min}'`
      : `Gol di <b>${nm(c.p)}</b> ${tdot(team.c)} ${colName(team.c)} · ${min}'${c.a ? `<br>assist <b>${nm(c.a)}</b>` : c.an ? '<br><span class="small mut">assist non riconosciuto: lo salvo senza</span>' : ''}`;
    modal(`<h3 style="font-size:26px">Confermi?</h3><p style="margin-top:8px;font-size:18px">${what}</p><p class="small mut" style="margin-top:6px">Ho sentito: "${esc(heard)}"</p>
      <div class="row" style="margin-top:16px"><button class="btn ghost" data-act="vagain">Riprova</button>${c.undo && !m.goals.length ? '' : '<button class="btn sp" data-act="vok">Conferma</button>'}</div>`);
  };
  rec.onerror = e => { done = true; vpend = {m: m.id}; modal(`<h3 style="font-size:26px">Microfono non disponibile</h3><p class="small mut" style="margin-top:6px">${e.error === 'not-allowed' ? 'Consenti l\'uso del microfono al browser e riprova.' : e.error === 'no-speech' ? 'Non ho sentito niente.' : 'Riprova tra un attimo.'}</p>
    <div class="row" style="margin-top:16px"><button class="btn ghost" data-act="cancel">Chiudi</button><button class="btn sp" data-act="vagain">Riprova</button></div>`); };
  rec.onend = () => { if (!done) { vpend = {m: m.id}; modal(`<h3 style="font-size:26px">Non ho sentito niente</h3><div class="row" style="margin-top:16px"><button class="btn ghost" data-act="cancel">Chiudi</button><button class="btn sp" data-act="vagain">Riprova</button></div>`); } };
  try { rec.start(); } catch { toast('Microfono occupato, riprova'); }
}

/* ---------- immagine del risultato ---------- */
/* ---------- foglio partita da stampare: PDF A4 fatto a mano (niente librerie), da compilare a penna al campo ---------- */
const PDFW = 841.89, PDFH = 595.28; // A4 orizzontale
// testo nei caratteri che i font standard del PDF sanno scrivere (WinAnsi): via emoji e simboli strani
const pdfClean = t => String(t ?? '').normalize('NFC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/[^\x20-\x7e\xa0-\xff]/g, '').replace(/\s+/g, ' ').trim();
const pdfEsc = t => t.replace(/[\\()]/g, '\\$&');
let pdfCx = null;
const pdfTW = (t, size, bold) => { pdfCx = pdfCx || document.createElement('canvas').getContext('2d'); pdfCx.font = `${bold ? 'bold ' : ''}100px Helvetica, Arial, sans-serif`; return pdfCx.measureText(t).width / 100 * size * 1.04; };
function pdfPage() {
  const o = [], f = v => +v.toFixed(2), Y = y => f(PDFH - y);
  const rgb = c => { const n = parseInt(c.slice(1), 16); return [n >> 16, n >> 8 & 255, n & 255].map(v => +(v / 255).toFixed(3)).join(' '); };
  return {
    o,
    rect(x, y, w, h, {fill, stroke, lw = 0.8} = {}) {
      if (fill) o.push(rgb(fill) + ' rg');
      if (stroke) o.push(rgb(stroke) + ' RG', lw + ' w');
      o.push(`${f(x)} ${Y(y + h)} ${f(w)} ${f(h)} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
    },
    line(x1, y1, x2, y2, c = '#000000', lw = 0.8, dash) {
      o.push(rgb(c) + ' RG', lw + ' w', dash ? `[${dash}] 0 d` : '[] 0 d', `${f(x1)} ${Y(y1)} m ${f(x2)} ${Y(y2)} l S`, '[] 0 d');
    },
    text(t, x, y, {size = 10, bold = false, color = '#14161b', align = 'left', max = 0} = {}) {
      t = pdfClean(t); if (!t) return 0;
      if (max && pdfTW(t, size, bold) > max) { while (t.length > 1 && pdfTW(t + '...', size, bold) > max) t = t.slice(0, -1); t = t.trimEnd() + '...'; }
      const w = pdfTW(t, size, bold), xx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
      o.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${f(xx)} ${Y(y)} Td (${pdfEsc(t)}) Tj ET`);
      return w;
    }
  };
}
function pdfFile(page, title) {
  const c = page.o.join('\n');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDFW} ${PDFH}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${c.length} >>\nstream\n${c}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Title (${pdfEsc(pdfClean(title))}) /Producer (Terzo Tempo) >>`];
  let s = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const off = objs.map((b, i) => { const at = s.length; s += `${i + 1} 0 obj\n${b}\nendobj\n`; return at; });
  const xr = s.length;
  s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xr}\n%%EOF\n`;
  return new Blob([Uint8Array.from(s, ch => ch.charCodeAt(0))], {type: 'application/pdf'});
}
const sheetBtn = m => `<button class="btn ghost" style="margin-top:12px;width:100%" data-act="sheet" data-m="${m.id}">🖨️ Foglio partita da stampare (PDF)</button>`;
// sigle del foglio: la prima squadra ha i numeri (1, 2, 3...), la seconda le lettere (A, B, C...)
const sheetKey = (t, i) => t === 'A' ? String(i + 1) : String.fromCharCode(65 + i % 26);
const sheetNums = m => {
  const n = {}; ['A','B'].forEach(t => m[t].p.forEach((p, i) => n[p] = sheetKey(t, i)));
  return {n, ra: m.A.p.length || m.fmt, rb: m.B.p.length || m.fmt};
};
// A4 orizzontale: per ogni squadra l'elenco numerato dei giocatori e, accanto, i gol uno per riga (numero di chi segna + numero di chi fa l'assist)
function sheetPdf(m) {
  const pg = pdfPage(), g = grp(m.g), L = 28, R = PDFW - 28, INK = '#14161b', MUT = '#6b7280', LINE = '#c9ccd3';
  const has = m.A.p.length + m.B.p.length > 0, S = sheetNums(m);
  // intestazione
  pg.rect(0, 0, PDFW, 50, {fill: INK});
  pg.rect(0, 0, PDFW, 4, {fill: '#ff5b14'});
  pg.text('TERZO TEMPO', L, 21, {size: 9, bold: true, color: '#ff5b14'});
  pg.text('FOGLIO PARTITA', L, 41, {size: 18, bold: true, color: '#ffffff'});
  const when = fmtD(m.dt, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
  pg.text(g?.n || 'Calcetto', R, 23, {size: 12, bold: true, color: '#ffffff', align: 'right', max: 300});
  pg.text(`${when.charAt(0).toUpperCase() + when.slice(1)} · ore ${hm(m.dt)}`, R, 40, {size: 9.5, color: '#c9ccd3', align: 'right', max: 320});
  // campo e risultato
  pg.text(`Campo: ${fd(m.fid)?.n || m.loc || '-'}`, L, 72, {size: 10, max: 220});
  pg.text(`Calcetto a ${m.fmt}`, L, 86, {size: 10, color: MUT});
  const cx = PDFW / 2, bw = 42, bh = 34, sy = 62;
  pg.text('RISULTATO FINALE', cx, sy + 2, {size: 7.5, bold: true, color: MUT, align: 'center'});
  pg.rect(cx - 12 - bw, sy + 7, bw, bh, {fill: '#ffffff', stroke: INK, lw: 1.2});
  pg.rect(cx + 12, sy + 7, bw, bh, {fill: '#ffffff', stroke: INK, lw: 1.2});
  pg.text('-', cx, sy + 30, {size: 18, bold: true, align: 'center'});
  ['A','B'].forEach(t => {
    const right = t === 'B', x = right ? cx + 12 + bw + 14 : cx - 12 - bw - 14, c = m[t].c;
    pg.rect(right ? x : x - 12, sy + 18, 12, 12, {fill: c, stroke: INK, lw: 0.6});
    pg.text(colName(c).toUpperCase(), right ? x + 18 : x - 18, sy + 28.5, {size: 13, bold: true, align: right ? 'left' : 'right', max: 140});
  });
  // due colonne, una per squadra
  const top = 110, foot = PDFH - 34, cw = (R - L - 22) / 2, HDR = 22, NG = 15;
  const rh = Math.floor((foot - 8 - (top + HDR + 18)) / NG * 10) / 10;
  ['A','B'].forEach((t, ti) => {
    const x0 = L + ti * (cw + 22), c = m[t].c, rows = t === 'A' ? S.ra : S.rb;
    pg.rect(x0, top, cw, HDR, {fill: INK});
    pg.rect(x0 + 8, top + 5, 12, 12, {fill: c, stroke: '#ffffff', lw: 0.6});
    pg.text(colName(c).toUpperCase(), x0 + 26, top + 15.5, {size: 11, bold: true, color: '#ffffff'});
    // elenco giocatori con il numero da usare nel foglio
    const rw = 138, y0 = top + HDR + 4;
    pg.text(t === 'A' ? 'N.' : 'LET.', x0 + 2, y0 + 10, {size: 7, bold: true, color: MUT});
    pg.text('GIOCATORE', x0 + 28, y0 + 10, {size: 7, bold: true, color: MUT});
    for (let i = 0; i < rows; i++) {
      const p = m[t].p[i], by = y0 + 14 + i * rh;
      pg.rect(x0, by + 3, 22, rh - 6, {fill: '#e5e7eb'});
      pg.text(sheetKey(t, i), x0 + 11, by + rh / 2 + 4.5, {size: 13, bold: true, align: 'center'});
      if (p) pg.text(pl(p).n + (m.caps.includes(p) ? ' (C)' : ''), x0 + 28, by + rh / 2 + 4, {size: 11, max: rw - 30});
      pg.line(x0 + 28, by + rh - 3, x0 + rw, by + rh - 3, LINE, 0.5, p ? null : '1 2');
    }
    // gol uno per riga: numero di chi segna, numero di chi fa l'assist, AG se è autogol
    const gx = x0 + rw + 12, gw = x0 + cw - gx, w1 = 18, wa = 30, wb = (gw - w1 - wa) / 2, u = t === 'A' ? 'numero' : 'lettera';
    const cols = [[gx, w1, '#'], [gx + w1, wb, `GOL (${u})`], [gx + w1 + wb, wb, `ASSIST (${u})`], [gx + w1 + 2 * wb, wa, 'AG']];
    cols.forEach(([x, w, l]) => pg.text(l, x + w / 2, y0 + 10, {size: 7, bold: true, color: MUT, align: 'center'}));
    for (let i = 0; i < NG; i++) {
      const by = y0 + 14 + i * rh;
      if (i % 2) pg.rect(gx, by, gw, rh, {fill: '#f5f6f8'});
      pg.text(String(i + 1), gx + w1 / 2, by + rh / 2 + 3, {size: 8, color: MUT, align: 'center'});
      pg.rect(gx + w1 + 3, by + 3, wb - 6, rh - 6, {fill: '#ffffff', stroke: '#4b5563', lw: 0.7});
      pg.rect(gx + w1 + wb + 3, by + 3, wb - 6, rh - 6, {fill: '#ffffff', stroke: '#4b5563', lw: 0.7});
      pg.rect(gx + w1 + 2 * wb + (wa - 15) / 2, by + (rh - 15) / 2, 15, 15, {fill: '#ffffff', stroke: '#4b5563', lw: 0.7});
    }
    if (!has) pg.text('Squadre da fare: nomi a penna.', x0, y0 + 14 + rows * rh + 14, {size: 7.5, color: MUT, max: rw + 6});
  });
  pg.text(`Per ogni gol scrivi il numero (${colName(m.A.c)}) o la lettera (${colName(m.B.c)}) di chi segna e, se c'è, di chi fa l'assist. Autogol: nella colonna della squadra che prende il punto scrivi chi l'ha fatto e fai una X in AG.`, L, foot + 10, {size: 7.5, color: MUT, max: R - L});
  pg.text("Finita la partita l'admin riporta tutto nell'app: Tabellino > Riporta dal foglio partita.", L, foot + 21, {size: 7.5, color: MUT, max: R - L});
  return pdfFile(pg, `Foglio partita ${g?.n || ''} ${ymd(m.dt)}`);
}
function sheetMake(m) {
  let file;
  try { file = new File([sheetPdf(m)], `foglio-partita-${ymd(m.dt)}.pdf`, {type: 'application/pdf'}); }
  catch (e) { console.error(e); toast('Non sono riuscito a creare il PDF'); return; }
  if (expF) URL.revokeObjectURL(expF.url);
  expF = {file, url: URL.createObjectURL(file)};
  const canSh = !!navigator.canShare?.({files: [file]}), has = m.A.p.length + m.B.p.length > 0;
  modal(`<h3 style="font-size:26px">Foglio partita pronto</h3><p class="small" style="margin:6px 0 4px"><b>${esc(file.name)}</b></p>
    <p class="small mut">Un foglio A4 in orizzontale: per ogni squadra ${has ? 'i giocatori con un numero (una squadra) o una lettera (l\'altra)' : 'numeri e lettere dei giocatori (le squadre non sono ancora fatte: i nomi si scrivono a penna)'} e 15 righe per i gol, dove si scrive chi segna e chi fa l'assist. Stampalo e portalo al campo: a fine partita l'admin lo riporta nel Tabellino con <b>Riporta dal foglio partita</b>.</p>
    <div class="row" style="margin-top:14px"><button class="btn ghost" data-act="cancel">Chiudi</button><a class="btn ${canSh ? 'ghost' : 'sp'}" href="${expF.url}" download="${esc(file.name)}">Scarica</a>${canSh ? '<button class="btn sp" data-act="expsh">Condividi</button>' : ''}</div>`);
}
// dal foglio al tabellino: un gol per riga, come sul foglio (scegliere un avversario come marcatore = autogol)
function feRow(m, t) {
  const N = sheetNums(m).n, o = t === 'A' ? 'B' : 'A', opt = p => `<option value="${p}">${N[p]} · ${nm(p)}</option>`;
  return `<div class="fer" data-t="${t}"><select data-k="p" aria-label="Chi ha segnato"><option value="">Gol di…</option>${m[t].p.map(opt).join('')}<optgroup label="Autogol di">${m[o].p.map(opt).join('')}</optgroup></select>
    <select data-k="a" aria-label="Assist"><option value="">Nessun assist</option>${m[t].p.map(opt).join('')}</select><button type="button" class="x" data-act="fedel" aria-label="Togli questo gol">×</button></div>`;
}
function sheetEntry(m) {
  if (!m.A.p.length && !m.B.p.length) { toast('Componi prima le squadre'); return; }
  const team = t => `<div class="feh">${tdot(m[t].c)}<b>Gol ${colName(m[t].c)}</b></div><div id="fe-${t}">${feRow(m, t)}</div>
    <button type="button" class="btn ghost sm" style="margin-top:6px" data-act="feadd" data-m="${m.id}" data-t="${t}">+ Gol ${colName(m[t].c)}</button>`;
  modal(`<h3 style="font-size:26px">Riporta dal foglio partita</h3>
    <p class="small mut" style="margin:6px 0 4px">Copia i gol dal foglio, una riga per gol: chi segna e chi fa l'assist (con il numero o la lettera del foglio). Per un autogol scegli il giocatore sotto "Autogol di". Le righe lasciate vuote non contano.${m.goals.length ? ` Nel tabellino ci sono già ${m.goals.length} gol: questi si aggiungono.` : ''}</p>
    ${team('A')}${team('B')}
    <p class="err" id="feerr" style="margin-top:10px"></p>
    <div class="row" style="margin-top:10px"><button class="btn ghost" data-act="cancel">Annulla</button><button class="btn sp" data-act="fesave" data-m="${m.id}">Salva nel tabellino</button></div>`);
}
async function sheetSave(m) {
  const err = document.getElementById('feerr'), rows = [];
  for (const r of document.querySelectorAll('.fer')) {
    const t = r.dataset.t, p = r.querySelector('[data-k="p"]').value, a = r.querySelector('[data-k="a"]').value;
    if (!p) { if (a) { err.textContent = `C'è un assist di ${pl(a).n} senza chi ha segnato.`; return; } continue; }
    const own = sideOf(m, p) !== t;
    if (!own && a === p) { err.textContent = `${pl(p).n} non può fare assist a se stesso.`; return; }
    rows.push(own ? {match_id: m.id, kind: 'g', player_id: p, own: true, minute: 0} : {match_id: m.id, kind: 'g', player_id: p, assist_id: a || null, minute: 0});
  }
  if (!rows.length) { err.textContent = 'Non hai inserito nessun gol.'; return; }
  const r = await db(sb.from('events').insert(rows).select(), `Riportati ${rows.length} gol nel tabellino`);
  if (!r) return;
  r.forEach(e => m.goals.push({id: e.id, p: e.player_id, a: e.assist_id, m: e.minute, o: !!e.own}));
  m.goals.sort((x, y) => x.m - y.m);
  closeModal(); render();
}
const shotName = (m, pk) => `${pk ? 'formazioni' : 'risultato'}-${ymd(m.dt)}.png`;
const pitchText = m => `${grp(m.g)?.n || 'Calcetto'}, ${fmtD(m.dt, {weekday:'long', day:'numeric', month:'long'})} alle ${hm(m.dt)}${m.loc ? ', ' + m.loc : ''}: ecco le squadre`;
function pitchImage(m) {
  const W = 1080, S = 2.4, PW = 300 * S, PH = 460 * S, top = 250, Hh = top + PH + 170;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
  const x = cv.getContext('2d'), g = grp(m.g), ox = (W - PW) / 2;
  const BC = (wt, px) => `${wt} ${px}px "Barlow Condensed", Barlow, sans-serif`, BA = (wt, px) => `${wt} ${px}px Barlow, sans-serif`;
  const fit = (t, max) => { t = String(t); if (x.measureText(t).width <= max) return t; while (t.length > 1 && x.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; };
  x.fillStyle = '#14161b'; x.fillRect(0, 0, W, Hh);
  x.fillStyle = '#ff5b14'; x.fillRect(0, 0, W, 16);
  x.textAlign = 'left'; x.font = BC(800, 40); x.fillText('TERZO TEMPO · FORMAZIONI', 80, 100);
  x.fillStyle = '#fff'; x.font = BC(800, 72); x.fillText(fit(g?.n || 'Calcetto', W - 160), 80, 175);
  const when = fmtD(m.dt, {weekday:'long', day:'numeric', month:'long'});
  x.fillStyle = '#a0a6b1'; x.font = BA(500, 32);
  x.fillText(fit(when.charAt(0).toUpperCase() + when.slice(1) + ' · ' + hm(m.dt) + (m.loc ? ' · ' + m.loc : ''), W - 160), 80, 225);
  // campo
  x.save(); x.translate(ox, top); x.scale(S, S);
  for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#1d8048' : '#22904f'; x.fillRect(0, i * 57.5, 300, 57.5); }
  x.strokeStyle = '#ffffffc0'; x.lineWidth = 2;
  x.strokeRect(12, 12, 276, 436); x.beginPath(); x.moveTo(12, 230); x.lineTo(288, 230); x.stroke();
  x.beginPath(); x.arc(150, 230, 38, 0, Math.PI * 2); x.stroke();
  x.beginPath(); x.moveTo(85, 12); x.lineTo(85, 38); x.arc(150, 38, 65, Math.PI, 0, true); x.lineTo(215, 12); x.stroke();
  x.beginPath(); x.moveTo(85, 448); x.lineTo(85, 422); x.arc(150, 422, 65, Math.PI, 0); x.lineTo(215, 448); x.stroke();
  x.strokeRect(125, 4, 50, 8); x.strokeRect(125, 448, 50, 8);
  x.restore();
  ['A','B'].forEach(t => {
    const tm = m[t], tc = light(tm.c) ? '#14161b' : '#fff';
    slots(tm.f, t).forEach(([sx, sy], i) => {
      const p = tm.p[i]; if (!p) return;
      const cx = ox + sx * S, cy = top + sy * S;
      x.beginPath(); x.arc(cx, cy, 38, 0, Math.PI * 2); x.fillStyle = tm.c; x.fill(); x.lineWidth = 5; x.strokeStyle = '#fff'; x.stroke();
      x.textAlign = 'center'; x.fillStyle = tc; x.font = BC(800, 32); x.fillText(i === 0 ? 'P' : ini(p), cx, cy + 13);
      x.font = BA(700, 26); const nmw = fit(pl(p).n, 220), w = x.measureText(nmw).width + 20;
      x.fillStyle = '#000000a0'; x.beginPath(); x.roundRect ? x.roundRect(cx - w / 2, cy + 42, w, 34, 9) : x.rect(cx - w / 2, cy + 42, w, 34); x.fill();
      x.fillStyle = '#fff'; x.fillText(nmw, cx, cy + 68);
    });
  });
  // squadre e panchine
  const line = (t, y) => {
    const tm = m[t], bench = tm.p.slice(m.fmt).map(p => pl(p).n).join(', ');
    x.textAlign = 'left';
    x.beginPath(); x.arc(96, y - 11, 14, 0, Math.PI * 2); x.fillStyle = tm.c; x.fill(); x.lineWidth = 3; x.strokeStyle = '#fff'; x.stroke();
    x.fillStyle = '#fff'; x.font = BC(700, 38); const lab = `${colName(tm.c).toUpperCase()} · ${tm.f}`; x.fillText(lab, 124, y);
    if (bench) { const lw = x.measureText(lab).width; x.fillStyle = '#a0a6b1'; x.font = BA(500, 28); x.fillText(fit('Panchina: ' + bench, W - 200 - lw), 150 + lw, y); }
  };
  line('B', top + PH + 70); line('A', top + PH + 130);
  return cv.toDataURL('image/png');
}
function shareText(m) {
  const s = score(m);
  return `${grp(m.g)?.n || 'Calcetto'}, ${fmtD(m.dt, {weekday:'long', day:'numeric', month:'long'})}: ${colName(m.A.c)} ${s.a}–${s.b} ${colName(m.B.c)}`;
}
async function resultImage(m) {
  try { await Promise.all(['800 100px "Barlow Condensed"', '700 40px "Barlow Condensed"', '600 30px Barlow', '500 30px Barlow'].map(f => document.fonts.load(f))); } catch {}
  const st = mStats(m), SR = [['a','Assist'],['y','Cartellini gialli'],['r','Cartellini rossi'],['n','Giocatori']].filter(([k]) => k !== 'r' || st.T.A.r + st.T.B.r);
  const nG = Math.min(7, Math.max(1, ...['A','B'].map(t => m.goals.filter(q => gs(m, q) === t).length + (m.goals.filter(q => gs(m, q) === t).length > 7 ? 1 : 0))));
  const yS = 840 + nG * 50 + 30, yM = yS + 110 + SR.length * 64 + 20;
  const W = 1080, Hh = Math.max(1350, yM + 150), cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
  const x = cv.getContext('2d'), s = score(m), g = grp(m.g), w = mvp(m);
  const BC = (wt, px) => `${wt} ${px}px "Barlow Condensed", Barlow, sans-serif`, BA = (wt, px) => `${wt} ${px}px Barlow, sans-serif`;
  const fit = (t, max) => { t = String(t); if (x.measureText(t).width <= max) return t; while (t.length > 1 && x.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; };
  x.fillStyle = '#14161b'; x.fillRect(0, 0, W, Hh);
  x.strokeStyle = '#ffffff10'; x.lineWidth = 6;
  x.beginPath(); x.arc(W / 2, 520, 250, 0, Math.PI * 2); x.stroke();
  x.fillStyle = '#ff5b14'; x.fillRect(0, 0, W, 16);
  x.textAlign = 'left'; x.font = BC(800, 40); x.fillText('TERZO TEMPO', 80, 110);
  x.fillStyle = '#fff'; x.font = BC(800, 76); x.fillText(fit(g?.n || 'Calcetto', W - 160), 80, 190);
  x.fillStyle = '#a0a6b1'; x.font = BA(500, 34);
  const when = fmtD(m.dt, {weekday:'long', day:'numeric', month:'long'});
  x.fillText(fit(when.charAt(0).toUpperCase() + when.slice(1) + (m.loc ? ' · ' + m.loc : ''), W - 160), 80, 245);
  x.textAlign = 'center'; x.fillStyle = '#ff5b14'; x.font = BC(700, 38); x.fillText('RISULTATO FINALE', W / 2, 360);
  const team = (t, cx) => {
    x.beginPath(); x.arc(cx, 460, 40, 0, Math.PI * 2); x.fillStyle = m[t].c; x.fill(); x.lineWidth = 5; x.strokeStyle = '#fff'; x.stroke();
    x.fillStyle = '#fff'; x.font = BC(700, 46); x.fillText(colName(m[t].c).toUpperCase(), cx, 560);
  };
  team('A', 190); team('B', W - 190);
  x.fillStyle = '#fff'; x.font = BC(800, 220); x.fillText(`${s.a}–${s.b}`, W / 2, 580);
  const res = s.a === s.b ? 'PAREGGIO' : `VINCE ${colName(s.a > s.b ? m.A.c : m.B.c).toUpperCase()}`;
  x.fillStyle = '#c9ccd3'; x.font = BC(700, 40); x.fillText(res, W / 2, 650);
  x.fillStyle = '#ffffff22'; x.fillRect(80, 710, W - 160, 2);
  x.fillStyle = '#a0a6b1'; x.font = BC(700, 34); x.fillText('MARCATORI', W / 2, 775);
  const col = (t, ax, al) => {
    const gl = m.goals.filter(q => gs(m, q) === t), max = 7;
    x.textAlign = al;
    gl.slice(0, max).forEach((q, i) => {
      x.fillStyle = '#fff'; x.font = BA(600, 34);
      const who = pl(q.p).n + (q.o ? ' (aut.)' : '');
      x.fillText(fit(!q.m ? who : al === 'left' ? `${q.m}'  ${who}` : `${who}  ${q.m}'`, 430), ax, 840 + i * 50);
    });
    if (gl.length > max) { x.fillStyle = '#a0a6b1'; x.font = BA(500, 30); x.fillText(`e altri ${gl.length - max}`, ax, 840 + max * 50); }
    if (!gl.length) { x.fillStyle = '#5b606a'; x.font = BA(500, 34); x.fillText('—', ax, 840); }
  };
  col('A', 80, 'left'); col('B', W - 80, 'right');
  // statistiche a confronto
  x.textAlign = 'center';
  x.fillStyle = '#ffffff22'; x.fillRect(80, yS, W - 160, 2);
  x.fillStyle = '#a0a6b1'; x.font = BC(700, 34); x.fillText('STATISTICHE', W / 2, yS + 65);
  SR.forEach(([k, l], i) => {
    const y = yS + 130 + i * 64, a = st.T.A[k], b = st.T.B[k], tot = a + b || 1, bw = 330;
    x.font = BC(800, 44); x.fillStyle = '#fff'; x.textAlign = 'left'; x.fillText(String(a), 80, y); x.textAlign = 'right'; x.fillText(String(b), W - 80, y);
    x.textAlign = 'center'; x.font = BA(500, 28); x.fillStyle = '#c9ccd3'; x.fillText(l, W / 2, y - 8);
    x.fillStyle = '#ffffff14'; x.fillRect(W / 2 - bw - 10, y + 6, bw, 10); x.fillRect(W / 2 + 10, y + 6, bw, 10);
    x.fillStyle = m.A.c; x.fillRect(W / 2 - 10 - bw * a / tot, y + 6, bw * a / tot, 10);
    x.fillStyle = m.B.c; x.fillRect(W / 2 + 10, y + 6, bw * b / tot, 10);
  });
  x.textAlign = 'center';
  if (w) {
    x.fillStyle = '#23262e'; x.beginPath(); x.roundRect ? x.roundRect(80, yM, W - 160, 96, 24) : x.rect(80, yM, W - 160, 96); x.fill();
    x.fillStyle = '#e8a800'; x.font = BC(800, 46); x.fillText(fit(`★ MVP  ${pl(w).n.toUpperCase()}`, W - 220), W / 2, yM + 64);
  } else if (!closed(m)) { x.fillStyle = '#a0a6b1'; x.font = BA(500, 30); x.fillText('Voto del migliore in campo in corso', W / 2, yM + 62); }
  return cv.toDataURL('image/png');
}

/* ---------- avvio ---------- */
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (route === 'profilo') safeRender(); });
window.addEventListener('hashchange', go);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reloadSoon(); syncWake(); });
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // quando esce una versione nuova la pagina si ricarica da sola (solo se c'era già una versione installata)
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !document.querySelector('#ov.open, .kal')) location.reload(); });
  navigator.serviceWorker.register('sw.js', {updateViaCache: 'none'}).then(r => document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') r.update(); }));
}

const configured = CFG.SUPABASE_URL && !CFG.SUPABASE_URL.startsWith('INSERISCI') && window.supabase;
if (configured) {
  sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  let channel = null;
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'PASSWORD_RECOVERY') { recovering = true; authErr = ''; history.replaceState(null, '', location.pathname + '#home'); }
    const prev = user?.id;
    authKnown = true;
    user = session?.user || null;
    if (user && user.id !== prev) {
      loaded = false;
      joinCode = joinCode || localStorage.getItem('joinCode');
      setTimeout(async () => {
        await reload();
        if (!channel) channel = sb.channel('db').on('postgres_changes', {event: '*', schema: 'public'}, reloadSoon).subscribe();
        if (joinCode) { if (!route.startsWith('join-')) location.hash = 'join-' + joinCode; else loadJoin(); }
      }, 0);
    } else if (!user) {
      P = []; G = []; M = []; loaded = false;
      if (channel) { sb.removeChannel(channel); channel = null; }
      if (!route.startsWith('join-')) history.replaceState(null, '', location.pathname);
      route = location.hash.slice(1) || 'home';
    }
    render();
  });
}
go();
}
