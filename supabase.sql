-- Spogliatoio: database, permessi e funzioni.
-- Incollalo tutto in Supabase > SQL Editor e premi "Run". Si può rieseguire senza danni.



-- ---------- tabelle ----------
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 60),
  descr text not null default '',
  color text not null default '#ff5b14',
  invite_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  name text not null check (length(name) between 1 and 40),
  level int not null default 3 check (level between 1 and 5),
  is_admin boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (group_id, user_id)
);
create index if not exists players_user_idx on public.players(user_id);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  starts_at timestamptz not null,
  location text not null default '',
  fmt int not null default 5 check (fmt in (5, 7, 8)),
  status text not null default 'sched' check (status in ('sched', 'done')),
  team_a jsonb not null default '{"c":"#ff5b14","f":"1-2-1","p":[]}',
  team_b jsonb not null default '{"c":"#2456e8","f":"2-2","p":[]}',
  vote_deadline timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists matches_group_idx on public.matches(group_id);

create table if not exists public.callups (
  match_id uuid not null references public.matches(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'present', 'absent')),
  responded_at timestamptz,
  primary key (match_id, player_id)
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.matches(id) on delete cascade,
  kind text not null check (kind in ('g', 'c')),
  player_id uuid not null references public.players(id) on delete cascade,
  assist_id uuid references public.players(id) on delete set null,
  card text check (card in ('y', 'r')),
  minute int not null default 1 check (minute between 0 and 200),
  created_at timestamptz not null default now()
);
create index if not exists events_match_idx on public.events(match_id);

create table if not exists public.votes (
  match_id uuid not null references public.matches(id) on delete cascade,
  voter_id uuid not null references public.players(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (match_id, voter_id)
);

-- ---------- funzioni di controllo ----------
create or replace function public.is_member(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from players where group_id = gid and user_id = auth.uid() and active);
$$;

create or replace function public.is_admin(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from players where group_id = gid and user_id = auth.uid() and active and is_admin);
$$;

create or replace function public.match_group(mid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select group_id from matches where id = mid;
$$;

-- ---------- permessi (Row Level Security) ----------
alter table public.groups enable row level security;
alter table public.players enable row level security;
alter table public.matches enable row level security;
alter table public.callups enable row level security;
alter table public.events enable row level security;
alter table public.votes enable row level security;

drop policy if exists g_sel on public.groups;
drop policy if exists g_upd on public.groups;
drop policy if exists g_del on public.groups;
create policy g_sel on public.groups for select to authenticated using (is_member(id));
create policy g_upd on public.groups for update to authenticated using (is_admin(id)) with check (is_admin(id));
create policy g_del on public.groups for delete to authenticated using (is_admin(id));

drop policy if exists p_sel on public.players;
drop policy if exists p_ins on public.players;
drop policy if exists p_upd on public.players;
drop policy if exists p_del on public.players;
create policy p_sel on public.players for select to authenticated using (is_member(group_id));
create policy p_ins on public.players for insert to authenticated with check (is_admin(group_id));
create policy p_upd on public.players for update to authenticated using (is_admin(group_id)) with check (is_admin(group_id));
create policy p_del on public.players for delete to authenticated using (is_admin(group_id));

drop policy if exists m_sel on public.matches;
drop policy if exists m_ins on public.matches;
drop policy if exists m_upd on public.matches;
drop policy if exists m_del on public.matches;
create policy m_sel on public.matches for select to authenticated using (is_member(group_id));
create policy m_ins on public.matches for insert to authenticated with check (is_admin(group_id));
create policy m_upd on public.matches for update to authenticated using (is_admin(group_id)) with check (is_admin(group_id));
create policy m_del on public.matches for delete to authenticated using (is_admin(group_id));

drop policy if exists c_sel on public.callups;
drop policy if exists c_all on public.callups;
create policy c_sel on public.callups for select to authenticated using (is_member(match_group(match_id)));
create policy c_all on public.callups for all to authenticated using (is_admin(match_group(match_id))) with check (is_admin(match_group(match_id)));

drop policy if exists e_sel on public.events;
drop policy if exists e_all on public.events;
create policy e_sel on public.events for select to authenticated using (is_member(match_group(match_id)));
create policy e_all on public.events for all to authenticated using (is_admin(match_group(match_id))) with check (is_admin(match_group(match_id)));

drop policy if exists v_sel on public.votes;
create policy v_sel on public.votes for select to authenticated using (is_member(match_group(match_id)));
-- i voti si scrivono solo con la funzione cast_vote

-- ---------- automatismi ----------
-- nuova partita: convoca tutta la rosa attiva
create or replace function public.tg_match_callups() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into callups(match_id, player_id)
  select new.id, p.id from players p where p.group_id = new.group_id and p.active
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists match_callups on public.matches;
create trigger match_callups after insert on public.matches for each row execute function public.tg_match_callups();

-- nuovo giocatore (o riattivato): convocato alle partite in programma
create or replace function public.tg_player_callups() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.active then
    insert into callups(match_id, player_id)
    select m.id, new.id from matches m where m.group_id = new.group_id and m.status = 'sched'
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists player_callups on public.players;
create trigger player_callups after insert or update of active on public.players for each row execute function public.tg_player_callups();

-- ---------- funzioni chiamate dall'app ----------
create or replace function public.create_group(p_name text, p_descr text, p_color text, p_my_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  if auth.uid() is null then raise exception 'Accesso richiesto'; end if;
  insert into groups(name, descr, color, created_by) values (trim(p_name), coalesce(trim(p_descr), ''), coalesce(p_color, '#ff5b14'), auth.uid())
  returning id into gid;
  insert into players(group_id, user_id, name, is_admin) values (gid, auth.uid(), trim(p_my_name), true);
  return gid;
end $$;

create or replace function public.group_preview(p_code text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'id', g.id, 'name', g.name, 'descr', g.descr, 'color', g.color,
    'member', exists (select 1 from players where group_id = g.id and user_id = auth.uid()),
    'free', coalesce((select json_agg(json_build_object('id', p.id, 'name', p.name) order by p.name)
                      from players p where p.group_id = g.id and p.user_id is null and p.active), '[]'::json))
  from groups g where g.invite_code = p_code;
$$;

create or replace function public.join_group(p_code text, p_claim uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare gid uuid; done int;
begin
  if auth.uid() is null then raise exception 'Accesso richiesto'; end if;
  select id into gid from groups where invite_code = p_code;
  if gid is null then raise exception 'Invito non valido'; end if;
  if exists (select 1 from players where group_id = gid and user_id = auth.uid()) then
    update players set active = true where group_id = gid and user_id = auth.uid();
    return gid;
  end if;
  if p_claim is not null then
    update players set user_id = auth.uid() where id = p_claim and group_id = gid and user_id is null;
    get diagnostics done = row_count;
    if done = 1 then return gid; end if;
  end if;
  insert into players(group_id, user_id, name) values (gid, auth.uid(), trim(p_name));
  return gid;
end $$;

create or replace function public.set_callup(p_match uuid, p_player uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_match;
  if m.id is null then raise exception 'Partita non trovata'; end if;
  if m.status <> 'sched' then raise exception 'Convocazioni chiuse'; end if;
  if p_status not in ('present', 'absent') then raise exception 'Risposta non valida'; end if;
  if not (is_admin(m.group_id) or exists (select 1 from players where id = p_player and group_id = m.group_id and user_id = auth.uid())) then
    raise exception 'Non puoi cambiare questa risposta';
  end if;
  insert into callups(match_id, player_id, status, responded_at) values (p_match, p_player, p_status, now())
  on conflict (match_id, player_id) do update set status = excluded.status, responded_at = now();
  if p_status = 'absent' then
    update matches set
      team_a = jsonb_set(team_a, '{p}', coalesce((select jsonb_agg(x) from jsonb_array_elements(team_a->'p') x where x <> to_jsonb(p_player::text)), '[]')),
      team_b = jsonb_set(team_b, '{p}', coalesce((select jsonb_agg(x) from jsonb_array_elements(team_b->'p') x where x <> to_jsonb(p_player::text)), '[]'))
    where id = p_match;
  end if;
end $$;

create or replace function public.cast_vote(p_match uuid, p_player uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; me uuid; ids jsonb;
begin
  select * into m from matches where id = p_match;
  if m.id is null or m.status <> 'done' or now() > m.vote_deadline then raise exception 'Votazione chiusa'; end if;
  select id into me from players where group_id = m.group_id and user_id = auth.uid();
  ids := (m.team_a->'p') || (m.team_b->'p');
  if me is null or not ids ? me::text then raise exception 'Vota solo chi ha giocato'; end if;
  if not ids ? p_player::text then raise exception 'Giocatore non in campo'; end if;
  if me = p_player then raise exception 'Non puoi votare te stesso'; end if;
  insert into votes(match_id, voter_id, player_id) values (p_match, me, p_player)
  on conflict (match_id, voter_id) do update set player_id = excluded.player_id, created_at = now();
end $$;

create or replace function public.set_my_name(p_name text) returns void
language sql security definer set search_path = public as $$
  update players set name = trim(p_name) where user_id = auth.uid() and length(trim(p_name)) between 1 and 40;
$$;

create or replace function public.leave_group(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if is_admin(p_group) and not exists (select 1 from players where group_id = p_group and is_admin and active and user_id <> auth.uid()) then
    raise exception 'Prima nomina un altro admin';
  end if;
  update players set active = false, is_admin = false where group_id = p_group and user_id = auth.uid();
end $$;

revoke all on function public.create_group, public.group_preview, public.join_group, public.set_callup,
  public.cast_vote, public.set_my_name, public.leave_group from public, anon;
grant execute on function public.create_group, public.group_preview, public.join_group, public.set_callup,
  public.cast_vote, public.set_my_name, public.leave_group to authenticated;

-- ---------- aggiornamenti in tempo reale ----------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['groups','players','matches','callups','events','votes'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ---------- aggiornamento: diretta, cambio portiere, ruoli (dicembre 2026) ----------
alter table public.players add column if not exists pos text not null default 'J' check (pos in ('P', 'D', 'C', 'A', 'J'));
alter table public.matches add column if not exists clock_start timestamptz;
alter table public.matches add column if not exists clock_acc int not null default 0 check (clock_acc between 0 and 36000);
alter table public.matches add column if not exists keeper_min int not null default 6 check (keeper_min between 0 and 30);

create or replace function public.set_my_pos(p_pos text) returns void
language sql security definer set search_path = public as $$
  update players set pos = p_pos where user_id = auth.uid() and p_pos in ('P', 'D', 'C', 'A', 'J');
$$;
revoke all on function public.set_my_pos from public, anon;
grant execute on function public.set_my_pos to authenticated;

-- ---------- aggiornamento: carta del giocatore (dicembre 2026) ----------
alter table public.players add column if not exists skills jsonb;

-- ognuno imposta le proprie capacità; l'admin anche quelle degli altri giocatori del gruppo
create or replace function public.set_skills(p_player uuid, p_skills jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare pr players; k text;
begin
  select * into pr from players where id = p_player;
  if pr.id is null then raise exception 'Giocatore non trovato'; end if;
  if not (pr.user_id = auth.uid() or is_admin(pr.group_id)) then raise exception 'Puoi cambiare solo le tue capacità'; end if;
  foreach k in array array['vel','tir','pas','dri','dif','fis'] loop
    if coalesce(jsonb_typeof(p_skills->k), '') <> 'number' or (p_skills->>k)::numeric not between 1 and 10 then raise exception 'Valori da 1 a 10'; end if;
  end loop;
  update players set skills = jsonb_build_object('vel', (p_skills->>'vel')::int, 'tir', (p_skills->>'tir')::int, 'pas', (p_skills->>'pas')::int,
    'dri', (p_skills->>'dri')::int, 'dif', (p_skills->>'dif')::int, 'fis', (p_skills->>'fis')::int) where id = p_player;
end $$;
revoke all on function public.set_skills from public, anon;
grant execute on function public.set_skills to authenticated;

-- ---------- aggiornamento: autogol (dicembre 2026) ----------
-- autogol: player_id è chi l'ha fatto, il punto va alla squadra avversaria
alter table public.events add column if not exists own boolean not null default false;

-- ---------- aggiornamento: password provvisoria data dall'admin (dicembre 2026) ----------
-- L'admin genera una password provvisoria per un giocatore del suo gruppo che l'ha dimenticata.
-- Il giocatore entra con quella e l'app gli chiede subito di sceglierne una nuova.
create or replace function public.admin_temp_password(p_player uuid) returns text
language plpgsql security definer set search_path = public as $$
declare pr players; abc text := 'abcdefghjkmnpqrstuvwxyz23456789'; pw text := ''; b bytea; i int;
begin
  select * into pr from players where id = p_player;
  if pr.id is null then raise exception 'Giocatore non trovato'; end if;
  if not is_admin(pr.group_id) then raise exception 'Solo l''admin del gruppo può farlo'; end if;
  if pr.user_id is null then raise exception 'Questo giocatore non ha un account'; end if;
  if not pr.active then raise exception 'Il giocatore non è nella rosa'; end if;
  if pr.user_id = auth.uid() then raise exception 'La tua password la cambi dal Profilo'; end if;
  if exists (select 1 from players where user_id = pr.user_id and active and is_admin) then
    raise exception 'Non si può fare per un altro admin'; end if;
  b := extensions.gen_random_bytes(8);
  for i in 0..7 loop pw := pw || substr(abc, 1 + get_byte(b, i) % length(abc), 1); end loop;
  update auth.users set encrypted_password = extensions.crypt(pw, extensions.gen_salt('bf')),
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"must_change": true}'::jsonb,
    updated_at = now()
  where id = pr.user_id;
  delete from auth.sessions where user_id = pr.user_id;
  return pw;
end $$;
revoke all on function public.admin_temp_password from public, anon;
grant execute on function public.admin_temp_password to authenticated;

-- ---------- aggiornamento: notifiche push (dicembre 2026) ----------
-- Servono le estensioni pg_net e pg_cron e la funzione "push" (supabase/functions/push), pubblicata senza verifica JWT.
-- Dopo aver eseguito questa parte, cambia <ref> qui sotto ed esegui una volta (crea indirizzo e chiave segreta nel Vault):
--   select vault.create_secret('https://<ref>.supabase.co/functions/v1/push', 'push_url');
--   select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'push_key');
--   select public.push_send('{"t":"init"}');   -- la funzione crea da sola le chiavi VAPID
create extension if not exists pg_net;
create extension if not exists pg_cron;

-- i telefoni su cui un utente ha attivato le notifiche
create table if not exists public.push_subs (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user_idx on public.push_subs(user_id);
alter table public.push_subs enable row level security;
drop policy if exists push_subs_own on public.push_subs;
create policy push_subs_own on public.push_subs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- quali notifiche vuole ricevere (chiave assente = attiva): conv, rem, full, drop, live, mvp
create table if not exists public.notify_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  prefs jsonb not null default '{}'
);
alter table public.notify_prefs enable row level security;
drop policy if exists notify_prefs_own on public.notify_prefs;
create policy notify_prefs_own on public.notify_prefs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table public.matches add column if not exists reminded_at timestamptz;

-- manda un avviso alla funzione "push", che sceglie a chi spedirlo
create or replace function public.push_send(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare u text; k text;
begin
  select decrypted_secret into u from vault.decrypted_secrets where name = 'push_url';
  select decrypted_secret into k from vault.decrypted_secrets where name = 'push_key';
  if u is null or k is null then return; end if;
  perform net.http_post(url := u, body := p || jsonb_build_object('by', auth.uid()),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-key', k), timeout_milliseconds := 10000);
exception when others then null; -- una notifica persa non deve mai bloccare l'app
end $$;
revoke all on function public.push_send from public, anon, authenticated;

-- la funzione "push" legge da qui le sue chiavi (solo con la service role)
create or replace function public.push_cfg() returns json
language sql stable security definer set search_path = public as $$
  select json_object_agg(name, decrypted_secret) from vault.decrypted_secrets where name in ('push_key', 'vapid_public', 'vapid_private');
$$;
revoke all on function public.push_cfg from public, anon, authenticated;
grant execute on function public.push_cfg to service_role;
create or replace function public.push_cfg_init(p_public text, p_private text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from vault.secrets where name = 'vapid_private') then
    perform vault.create_secret(p_public, 'vapid_public'); perform vault.create_secret(p_private, 'vapid_private');
  end if;
end $$;
revoke all on function public.push_cfg_init from public, anon, authenticated;
grant execute on function public.push_cfg_init to service_role;
-- la chiave pubblica serve all'app per iscrivere il telefono
create or replace function public.push_public_key() returns text
language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public';
$$;
revoke all on function public.push_public_key from public, anon;
grant execute on function public.push_public_key to authenticated;

create or replace function public.tg_push_match() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then perform push_send(jsonb_build_object('t', 'conv', 'm', new.id));
  elsif old.status = 'sched' and new.status = 'done' then perform push_send(jsonb_build_object('t', 'end', 'm', new.id));
  elsif old.clock_start is null and new.clock_start is not null and new.clock_acc = 0 then perform push_send(jsonb_build_object('t', 'kick', 'm', new.id));
  end if;
  return null;
end $$;
drop trigger if exists push_match on public.matches;
create trigger push_match after insert or update of status, clock_start on public.matches for each row execute function public.tg_push_match();

create or replace function public.tg_push_callup() returns trigger
language plpgsql security definer set search_path = public as $$
declare was text := case when tg_op = 'UPDATE' then old.status else 'pending' end; n int; mx int;
begin
  if new.status = was then return null; end if;
  if was = 'present' and new.status = 'absent' then
    perform push_send(jsonb_build_object('t', 'drop', 'm', new.match_id, 'p', new.player_id));
  elsif new.status = 'present' then
    select count(*) into n from callups where match_id = new.match_id and status = 'present';
    select fmt * 2 into mx from matches where id = new.match_id and status = 'sched';
    if n = mx then perform push_send(jsonb_build_object('t', 'full', 'm', new.match_id)); end if;
  end if;
  return null;
end $$;
drop trigger if exists push_callup on public.callups;
create trigger push_callup after insert or update of status on public.callups for each row execute function public.tg_push_callup();

create or replace function public.tg_push_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'g' then perform push_send(jsonb_build_object('t', 'goal', 'm', new.match_id, 'e', new.id)); end if;
  return null;
end $$;
drop trigger if exists push_event on public.events;
create trigger push_event after insert on public.events for each row execute function public.tg_push_event();

-- promemoria: circa 3 ore prima della partita
create or replace function public.push_reminders() returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in update matches set reminded_at = now()
    where status = 'sched' and reminded_at is null and starts_at between now() and now() + interval '3 hours' returning id loop
    perform push_send(jsonb_build_object('t', 'rem', 'm', r.id));
  end loop;
end $$;
revoke all on function public.push_reminders from public, anon, authenticated;
select cron.schedule('spogliatoio-promemoria', '*/10 * * * *', 'select public.push_reminders()');

-- ---------- aggiornamento: campi con posizione e servizi (dicembre 2026) ----------
create table if not exists public.fields (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  address text not null default '' check (length(address) <= 200),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  services text[] not null default '{}',
  phone text not null default '' check (length(phone) <= 30),
  notes text not null default '' check (length(notes) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists fields_group_idx on public.fields(group_id);
alter table public.fields enable row level security;
drop policy if exists fields_read on public.fields;
create policy fields_read on public.fields for select to authenticated using (is_member(group_id));
drop policy if exists fields_admin on public.fields;
create policy fields_admin on public.fields for all to authenticated using (is_admin(group_id)) with check (is_admin(group_id));
alter table public.matches add column if not exists field_id uuid references public.fields(id) on delete set null;
-- i campi già scritti nelle partite diventano campi da completare con la posizione
insert into public.fields(group_id, name)
select distinct m.group_id, trim(m.location) from public.matches m
where trim(m.location) <> '' and not exists (select 1 from public.fields f where f.group_id = m.group_id and lower(f.name) = lower(trim(m.location)));
update public.matches m set field_id = f.id from public.fields f
where m.field_id is null and f.group_id = m.group_id and lower(f.name) = lower(trim(m.location));

-- ---------- aggiornamento: giocatore infortunato (dicembre 2026) ----------
alter table public.players add column if not exists injured boolean not null default false;
create or replace function public.set_injured(p_player uuid, p_val boolean) returns void
language plpgsql security definer set search_path = public as $$
declare pr players;
begin
  select * into pr from players where id = p_player;
  if pr.id is null then raise exception 'Giocatore non trovato'; end if;
  if not (pr.user_id = auth.uid() or is_admin(pr.group_id)) then raise exception 'Puoi cambiarlo solo per te'; end if;
  update players set injured = coalesce(p_val, false) where id = p_player;
end $$;
revoke all on function public.set_injured from public, anon;
grant execute on function public.set_injured to authenticated;

-- ---------- aggiornamento: capitani e chi crea la partita possono comporre le squadre (dicembre 2026) ----------
alter table public.matches add column if not exists created_by uuid default auth.uid() references auth.users(id) on delete set null;
alter table public.matches add column if not exists captains uuid[] not null default '{}';
create or replace function public.can_teams(mid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from matches m where m.id = mid and (is_admin(m.group_id) or m.created_by = auth.uid()
    or exists (select 1 from players p where p.group_id = m.group_id and p.user_id = auth.uid() and p.active and p.id = any(m.captains))));
$$;
-- squadre, colori e modulo: admin, chi ha creato la partita, capitani
create or replace function public.set_teams(p_match uuid, p_a jsonb, p_b jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_match;
  if m.id is null then raise exception 'Partita non trovata'; end if;
  if not can_teams(p_match) then raise exception 'Solo l''admin e i capitani possono comporre le squadre'; end if;
  if m.status <> 'sched' then raise exception 'La partita è già conclusa'; end if;
  if jsonb_typeof(p_a->'p') <> 'array' or jsonb_typeof(p_b->'p') <> 'array' or jsonb_typeof(p_a->'c') <> 'string' or jsonb_typeof(p_b->'c') <> 'string' then
    raise exception 'Squadre non valide'; end if;
  if exists (select 1 from jsonb_array_elements_text((p_a->'p') || (p_b->'p')) x
             where not exists (select 1 from players p where p.id::text = x and p.group_id = m.group_id)) then
    raise exception 'Giocatore non del gruppo'; end if;
  update matches set team_a = jsonb_build_object('c', p_a->'c', 'f', coalesce(p_a->'f', team_a->'f'), 'p', p_a->'p'),
                     team_b = jsonb_build_object('c', p_b->'c', 'f', coalesce(p_b->'f', team_b->'f'), 'p', p_b->'p')
  where id = p_match;
end $$;
revoke all on function public.set_teams from public, anon;
grant execute on function public.set_teams to authenticated;
-- l'admin sceglie fino a 2 capitani per la partita
create or replace function public.set_captains(p_match uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_match;
  if m.id is null then raise exception 'Partita non trovata'; end if;
  if not is_admin(m.group_id) then raise exception 'Solo l''admin sceglie i capitani'; end if;
  if coalesce(array_length(p_ids, 1), 0) > 2 then raise exception 'Al massimo due capitani'; end if;
  if exists (select 1 from unnest(coalesce(p_ids, '{}')) x where not exists (select 1 from players p where p.id = x and p.group_id = m.group_id)) then
    raise exception 'Giocatore non del gruppo'; end if;
  update matches set captains = coalesce(p_ids, '{}') where id = p_match;
end $$;
revoke all on function public.set_captains from public, anon;
grant execute on function public.set_captains to authenticated;

-- ---------- rientro in rosa (dicembre 2026) ----------
-- chi viene tolto dalla rosa esce dalle convocazioni delle partite in programma
create or replace function public.tg_player_callups() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.active then
    insert into callups(match_id, player_id)
    select m.id, new.id from matches m where m.group_id = new.group_id and m.status = 'sched'
    on conflict do nothing;
  elsif tg_op = 'UPDATE' and old.active then
    delete from callups c using matches m
    where c.player_id = new.id and m.id = c.match_id and m.status = 'sched';
  end if;
  return new;
end $$;

delete from callups c using matches m, players p
where m.id = c.match_id and m.status = 'sched' and p.id = c.player_id and not p.active;

-- "member" vale solo per chi è ancora in rosa; "back" è il nome di chi era stato tolto e può rientrare
create or replace function public.group_preview(p_code text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'id', g.id, 'name', g.name, 'descr', g.descr, 'color', g.color,
    'member', exists (select 1 from players where group_id = g.id and user_id = auth.uid() and active),
    'back', (select name from players where group_id = g.id and user_id = auth.uid() and not active limit 1),
    'free', coalesce((select json_agg(json_build_object('id', p.id, 'name', p.name) order by p.name)
                      from players p where p.group_id = g.id and p.user_id is null and p.active), '[]'::json))
  from groups g where g.invite_code = p_code;
$$;

-- ---------- regole del gruppo (dicembre 2026) ----------
alter table public.groups add column if not exists rules text not null default '' check (length(rules) <= 3000);

-- ---------- riserve (dicembre 2026) ----------
-- a partita piena chi dice "ci sono" entra in riserva; se un presente rinuncia, la prima riserva (in ordine di risposta) prende il suo posto
alter table public.callups drop constraint if exists callups_status_check;
alter table public.callups add constraint callups_status_check check (status in ('pending', 'present', 'absent', 'reserve'));

-- porta tra i presenti le riserve, in ordine di risposta, finché ci sono posti liberi
create or replace function public.fill_reserves(p_match uuid) returns void
language plpgsql security definer set search_path = public as $$
declare need int; n int; r uuid;
begin
  select fmt * 2 into need from matches where id = p_match and status = 'sched';
  if need is null then return; end if;
  loop
    select count(*) into n from callups where match_id = p_match and status = 'present';
    exit when n >= need;
    select player_id into r from callups where match_id = p_match and status = 'reserve' order by responded_at nulls last, player_id limit 1;
    exit when r is null;
    update callups set status = 'present' where match_id = p_match and player_id = r;
  end loop;
end $$;
revoke all on function public.fill_reserves from public, anon, authenticated;

drop function if exists public.set_callup(uuid, uuid, text);
create function public.set_callup(p_match uuid, p_player uuid, p_status text) returns text
language plpgsql security definer set search_path = public as $$
declare m matches; was text; st text := p_status; n int;
begin
  select * into m from matches where id = p_match for update;
  if m.id is null then raise exception 'Partita non trovata'; end if;
  if m.status <> 'sched' then raise exception 'Convocazioni chiuse'; end if;
  if p_status not in ('present', 'absent', 'reserve') then raise exception 'Risposta non valida'; end if;
  if not (is_admin(m.group_id) or exists (select 1 from players where id = p_player and group_id = m.group_id and user_id = auth.uid())) then
    raise exception 'Non puoi cambiare questa risposta';
  end if;
  select status into was from callups where match_id = p_match and player_id = p_player;
  if was = st then return st; end if;
  -- a partita piena "ci sono" diventa riserva; la riserva esiste solo a partita piena
  select count(*) into n from callups where match_id = p_match and status = 'present';
  if st = 'present' and n >= m.fmt * 2 then st := 'reserve'; end if;
  if st = 'reserve' and n < m.fmt * 2 then st := 'present'; end if;
  if was = st then return st; end if;
  insert into callups(match_id, player_id, status, responded_at) values (p_match, p_player, st, now())
  on conflict (match_id, player_id) do update set status = excluded.status, responded_at = now();
  if st <> 'present' then
    update matches set
      team_a = jsonb_set(team_a, '{p}', coalesce((select jsonb_agg(x) from jsonb_array_elements(team_a->'p') x where x <> to_jsonb(p_player::text)), '[]')),
      team_b = jsonb_set(team_b, '{p}', coalesce((select jsonb_agg(x) from jsonb_array_elements(team_b->'p') x where x <> to_jsonb(p_player::text)), '[]'))
    where id = p_match;
  end if;
  if was = 'present' then perform fill_reserves(p_match); end if;
  return st;
end $$;
revoke all on function public.set_callup from public, anon;
grant execute on function public.set_callup to authenticated;

-- chi esce dalla rosa libera il posto: entra la prima riserva
create or replace function public.tg_callup_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'present' then perform fill_reserves(old.match_id); end if;
  return null;
end $$;
drop trigger if exists callup_gone on public.callups;
create trigger callup_gone after delete on public.callups for each row execute function public.tg_callup_gone();

-- notifiche: alla riserva che entra arriva "Sei dentro"; niente "partita al completo" per un semplice cambio
create or replace function public.tg_push_callup() returns trigger
language plpgsql security definer set search_path = public as $$
declare was text := case when tg_op = 'UPDATE' then old.status else 'pending' end; n int; mx int;
begin
  if new.status = was then return null; end if;
  if was = 'present' and new.status = 'absent' then
    perform push_send(jsonb_build_object('t', 'drop', 'm', new.match_id, 'p', new.player_id));
  elsif was = 'reserve' and new.status = 'present' then
    perform push_send(jsonb_build_object('t', 'promo', 'm', new.match_id, 'p', new.player_id));
  elsif new.status = 'present' then
    select count(*) into n from callups where match_id = new.match_id and status = 'present';
    select fmt * 2 into mx from matches where id = new.match_id and status = 'sched';
    if n = mx then perform push_send(jsonb_build_object('t', 'full', 'm', new.match_id)); end if;
  end if;
  return null;
end $$;

-- ---------- aggiornamento: ruolo mister (dicembre 2026) ----------
-- Il mister, scelto dall'admin, può aggiungere giocatori alla rosa, creare partite (e modificare o eliminare quelle che ha creato lui)
-- e comporre le squadre di tutte le partite. Tutto il resto resta all'admin.
alter table public.players add column if not exists is_coach boolean not null default false;

create or replace function public.is_mister(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from players where group_id = gid and user_id = auth.uid() and active and is_coach);
$$;

-- rosa: il mister aggiunge giocatori semplici (senza account, non admin, non mister)
drop policy if exists p_ins on public.players;
create policy p_ins on public.players for insert to authenticated with check (
  is_admin(group_id) or (is_mister(group_id) and user_id is null and not is_admin and not is_coach and active));

-- partite: il mister le crea a nome suo, e modifica o elimina solo quelle create da lui ancora da giocare
drop policy if exists m_ins on public.matches;
create policy m_ins on public.matches for insert to authenticated with check (
  is_admin(group_id) or (is_mister(group_id) and created_by = auth.uid() and status = 'sched'));
drop policy if exists m_upd_mister on public.matches;
create policy m_upd_mister on public.matches for update to authenticated
  using (is_mister(group_id) and created_by = auth.uid() and status = 'sched')
  with check (is_mister(group_id) and created_by = auth.uid() and status = 'sched');
drop policy if exists m_del_mister on public.matches;
create policy m_del_mister on public.matches for delete to authenticated
  using (is_mister(group_id) and created_by = auth.uid() and status = 'sched');

-- squadre: admin, mister, chi ha creato la partita, capitani
create or replace function public.can_teams(mid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from matches m where m.id = mid and (is_admin(m.group_id) or is_mister(m.group_id) or m.created_by = auth.uid()
    or exists (select 1 from players p where p.group_id = m.group_id and p.user_id = auth.uid() and p.active and p.id = any(m.captains))));
$$;
-- ---------- aggiornamento: risultato a mano e risultato bloccato (dicembre 2026) ----------
-- L'admin può scrivere il risultato di una partita conclusa senza segnare marcatori e assist,
-- e confermarlo: un risultato bloccato non cambia più (né il numero né i gol del tabellino) finché l'admin non lo sblocca.
alter table public.matches add column if not exists score_a int check (score_a between 0 and 99);
alter table public.matches add column if not exists score_b int check (score_b between 0 and 99);
alter table public.matches add column if not exists score_locked boolean not null default false;

-- i campi del risultato si cambiano solo con le funzioni qui sotto
create or replace function public.tg_score_guard() returns trigger
language plpgsql as $$
begin
  if (new.score_a, new.score_b, new.score_locked) is distinct from (old.score_a, old.score_b, old.score_locked)
     and coalesce(current_setting('app.score_rpc', true), '') <> '1' then
    raise exception 'Il risultato si cambia da "Modifica risultato"';
  end if;
  if old.score_locked and new.status <> old.status then raise exception 'Risultato bloccato: sbloccalo prima'; end if;
  return new;
end $$;
drop trigger if exists score_guard on public.matches;
create trigger score_guard before update on public.matches for each row execute function public.tg_score_guard();

-- tabellino fermo quando il risultato è bloccato
create or replace function public.tg_events_lock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from matches where id = coalesce(new.match_id, old.match_id) and score_locked) then
    raise exception 'Risultato bloccato: sbloccalo prima di cambiare il tabellino';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists events_lock on public.events;
create trigger events_lock before insert or update or delete on public.events for each row execute function public.tg_events_lock();

-- p_a/p_b null = risultato calcolato dai gol; p_lock true = conferma e blocca (fissa i numeri)
create or replace function public.set_score(p_match uuid, p_a int, p_b int, p_lock boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_match;
  if m.id is null or not is_admin(m.group_id) then raise exception 'Solo l''admin cambia il risultato'; end if;
  if m.status <> 'done' then raise exception 'Prima concludi la partita'; end if;
  if m.score_locked then raise exception 'Risultato bloccato: sbloccalo prima'; end if;
  if (p_a is null) <> (p_b is null) then raise exception 'Scrivi i gol di tutte e due le squadre'; end if;
  if p_lock and p_a is null then raise exception 'Per bloccarlo scrivi il risultato'; end if;
  perform set_config('app.score_rpc', '1', true);
  update matches set score_a = p_a, score_b = p_b, score_locked = coalesce(p_lock, false) where id = p_match;
  perform set_config('app.score_rpc', '', true);
end $$;

create or replace function public.unlock_score(p_match uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_match;
  if m.id is null or not is_admin(m.group_id) then raise exception 'Solo l''admin sblocca il risultato'; end if;
  perform set_config('app.score_rpc', '1', true);
  update matches set score_locked = false where id = p_match;
  perform set_config('app.score_rpc', '', true);
end $$;
grant execute on function public.set_score(uuid, int, int, boolean), public.unlock_score(uuid) to authenticated;

-- ---------- aggiornamento: esporta e importa i dati del gruppo (dicembre 2026) ----------
-- L'admin scarica dal Profilo un backup del gruppo (file .json) e può reimportarlo nello stesso gruppo o in un altro.
-- L'importazione aggiunge solo quello che manca e non cambia né cancella i dati che ci sono già:
-- giocatori e campi già presenti (stesso codice o stesso nome) e partite già presenti (stesso codice o stessa data e ora) restano come sono.

-- durante un'importazione non parte nessuna notifica
create or replace function public.push_send(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare u text; k text;
begin
  if coalesce(current_setting('app.import', true), '') = '1' then return; end if;
  select decrypted_secret into u from vault.decrypted_secrets where name = 'push_url';
  select decrypted_secret into k from vault.decrypted_secrets where name = 'push_key';
  if u is null or k is null then return; end if;
  perform net.http_post(url := u, body := p || jsonb_build_object('by', auth.uid()),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-key', k), timeout_milliseconds := 10000);
exception when others then null; -- una notifica persa non deve mai bloccare l'app
end $$;
revoke all on function public.push_send from public, anon, authenticated;

-- un elenco del file (se manca o non è un elenco, vale vuoto)
create or replace function public.jarr(j jsonb) returns jsonb language sql immutable as $$
  select case when jsonb_typeof(j) = 'array' then j else '[]'::jsonb end;
$$;

create or replace function public.import_group(p_group uuid, p_data jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; x uuid; nid uuid; uid uuid;
  pm jsonb := '{}'; fm jsonb := '{}'; mm jsonb := '{}';  -- vecchio codice -> codice nel gruppo
  newm uuid[] := '{}'; lockm uuid[] := '{}';
  np int := 0; nf int := 0; nm int := 0; nc int := 0; ne int := 0; nv int := 0; sp int := 0; sm int := 0;
  ta jsonb; tb jsonb;
  same boolean := (p_data->'group'->>'id') = p_group::text;  -- ripristino nello stesso gruppo: gli account restano collegati
begin
  if not is_admin(p_group) then raise exception 'Solo l''admin del gruppo può importare i dati'; end if;
  if coalesce(p_data->>'app', '') <> 'terzotempo' then raise exception 'Questo file non è un backup di Terzo Tempo'; end if;
  if coalesce((p_data->>'v')::int, 0) > 1 then raise exception 'Backup fatto con una versione più nuova dell''app: aggiorna l''app e riprova'; end if;
  perform set_config('app.import', '1', true);

  -- giocatori: stesso codice o stesso nome = già presente
  for r in select * from jsonb_array_elements(jarr(p_data->'players')) loop
    x := nullif(r->>'id', '')::uuid;
    if x is null or coalesce(trim(r->>'name'), '') = '' then continue; end if;
    select id into nid from players where group_id = p_group and id = x;
    if nid is null then
      select id into nid from players where group_id = p_group and lower(trim(name)) = lower(trim(r->>'name')) order by active desc, created_at limit 1;
    end if;
    if nid is not null then sp := sp + 1;
    else
      nid := case when exists (select 1 from players where id = x) then gen_random_uuid() else x end;
      uid := nullif(r->>'user_id', '')::uuid;
      if not same then uid := null; end if;
      if uid is not null and (not exists (select 1 from auth.users where id = uid) or exists (select 1 from players where group_id = p_group and user_id = uid)) then uid := null; end if;
      insert into players(id, group_id, user_id, name, level, pos, skills, is_admin, is_coach, active, injured, created_at)
      values (nid, p_group, uid, left(trim(r->>'name'), 40), coalesce((r->>'level')::int, 3), coalesce(nullif(r->>'pos', ''), 'J'),
        case when jsonb_typeof(r->'skills') = 'object' then r->'skills' end,
        uid is not null and coalesce((r->>'is_admin')::boolean, false), uid is not null and coalesce((r->>'is_coach')::boolean, false),
        coalesce((r->>'active')::boolean, true), coalesce((r->>'injured')::boolean, false), coalesce((r->>'created_at')::timestamptz, now()));
      np := np + 1;
    end if;
    pm := pm || jsonb_build_object(x::text, nid::text);
  end loop;

  -- campi: stesso codice o stesso nome = già presente
  for r in select * from jsonb_array_elements(jarr(p_data->'fields')) loop
    x := nullif(r->>'id', '')::uuid;
    if x is null or coalesce(trim(r->>'name'), '') = '' then continue; end if;
    select id into nid from fields where group_id = p_group and (id = x or lower(trim(name)) = lower(trim(r->>'name'))) order by (id = x) desc limit 1;
    if nid is null then
      nid := case when exists (select 1 from fields where id = x) then gen_random_uuid() else x end;
      insert into fields(id, group_id, name, address, lat, lng, services, phone, notes, created_at)
      values (nid, p_group, left(trim(r->>'name'), 60), left(coalesce(r->>'address', ''), 200), (r->>'lat')::float8, (r->>'lng')::float8,
        coalesce(array(select jsonb_array_elements_text(jarr(r->'services'))), '{}'), left(coalesce(r->>'phone', ''), 30), left(coalesce(r->>'notes', ''), 500),
        coalesce((r->>'created_at')::timestamptz, now()));
      nf := nf + 1;
    end if;
    fm := fm || jsonb_build_object(x::text, nid::text);
  end loop;

  -- partite: stesso codice o stessa data e ora = già presente (e non si tocca)
  for r in select * from jsonb_array_elements(jarr(p_data->'matches')) loop
    x := nullif(r->>'id', '')::uuid;
    if x is null or r->>'starts_at' is null then continue; end if;
    select id into nid from matches where group_id = p_group and (id = x or starts_at = (r->>'starts_at')::timestamptz) order by (id = x) desc limit 1;
    if nid is not null then sm := sm + 1; mm := mm || jsonb_build_object(x::text, nid::text); continue; end if;
    nid := case when exists (select 1 from matches where id = x) then gen_random_uuid() else x end;
    ta := case when jsonb_typeof(r->'team_a') = 'object' then r->'team_a' else '{"c":"#ff5b14","f":"1-2-1","p":[]}' end;
    tb := case when jsonb_typeof(r->'team_b') = 'object' then r->'team_b' else '{"c":"#2456e8","f":"2-2","p":[]}' end;
    ta := jsonb_set(ta, '{p}', coalesce((select jsonb_agg(pm->>e) from jsonb_array_elements_text(jarr(ta->'p')) e where pm ? e), '[]'));
    tb := jsonb_set(tb, '{p}', coalesce((select jsonb_agg(pm->>e) from jsonb_array_elements_text(jarr(tb->'p')) e where pm ? e), '[]'));
    uid := nullif(r->>'created_by', '')::uuid;
    if not same or (uid is not null and not exists (select 1 from auth.users where id = uid)) then uid := null; end if;
    insert into matches(id, group_id, starts_at, location, fmt, status, team_a, team_b, vote_deadline, created_at, clock_start, clock_acc, keeper_min,
      reminded_at, field_id, created_by, captains, score_a, score_b, score_locked, opens_at)
    values (nid, p_group, (r->>'starts_at')::timestamptz, coalesce(r->>'location', ''), coalesce((r->>'fmt')::int, 5), coalesce(r->>'status', 'sched'), ta, tb,
      (r->>'vote_deadline')::timestamptz, coalesce((r->>'created_at')::timestamptz, now()), (r->>'clock_start')::timestamptz, coalesce((r->>'clock_acc')::int, 0),
      coalesce((r->>'keeper_min')::int, 6), (r->>'reminded_at')::timestamptz, (fm->>(r->>'field_id'))::uuid, uid,
      coalesce(array(select (pm->>e)::uuid from jsonb_array_elements_text(jarr(r->'captains')) e where pm ? e), '{}'),
      (r->>'score_a')::int, (r->>'score_b')::int, false,
      -- una partita programmata resta tale solo se l'orario di attivazione deve ancora arrivare
      case when (r->>'opens_at')::timestamptz > now() then (r->>'opens_at')::timestamptz end);
    -- la partita nuova convoca da sola la rosa di oggi: al suo posto vanno le convocazioni del backup
    delete from callups where match_id = nid;
    newm := newm || nid; nm := nm + 1;
    if coalesce((r->>'score_locked')::boolean, false) then lockm := lockm || nid; end if;
    mm := mm || jsonb_build_object(x::text, nid::text);
  end loop;

  -- convocazioni, tabellino e voti: solo per le partite appena aggiunte
  for r in select * from jsonb_array_elements(jarr(p_data->'callups')) loop
    if not (mm ? (r->>'match_id') and pm ? (r->>'player_id')) or not ((mm->>(r->>'match_id'))::uuid = any(newm)) then continue; end if;
    insert into callups(match_id, player_id, status, responded_at)
    values ((mm->>(r->>'match_id'))::uuid, (pm->>(r->>'player_id'))::uuid, coalesce(r->>'status', 'pending'), (r->>'responded_at')::timestamptz)
    on conflict (match_id, player_id) do nothing;
    if found then nc := nc + 1; end if;
  end loop;
  for r in select * from jsonb_array_elements(jarr(p_data->'events')) loop
    if not (mm ? (r->>'match_id') and pm ? (r->>'player_id')) or not ((mm->>(r->>'match_id'))::uuid = any(newm)) then continue; end if;
    x := nullif(r->>'id', '')::uuid;
    insert into events(id, match_id, kind, player_id, assist_id, card, minute, own, created_at)
    values (case when x is null or exists (select 1 from events where id = x) then gen_random_uuid() else x end,
      (mm->>(r->>'match_id'))::uuid, r->>'kind', (pm->>(r->>'player_id'))::uuid, (pm->>(r->>'assist_id'))::uuid, nullif(r->>'card', ''),
      coalesce((r->>'minute')::int, 1), coalesce((r->>'own')::boolean, false), coalesce((r->>'created_at')::timestamptz, now()));
    ne := ne + 1;
  end loop;
  for r in select * from jsonb_array_elements(jarr(p_data->'votes')) loop
    if not (mm ? (r->>'match_id') and pm ? (r->>'voter_id') and pm ? (r->>'player_id')) or not ((mm->>(r->>'match_id'))::uuid = any(newm)) then continue; end if;
    insert into votes(match_id, voter_id, player_id, created_at)
    values ((mm->>(r->>'match_id'))::uuid, (pm->>(r->>'voter_id'))::uuid, (pm->>(r->>'player_id'))::uuid, coalesce((r->>'created_at')::timestamptz, now()))
    on conflict do nothing;
    if found then nv := nv + 1; end if;
  end loop;

  -- alle partite ancora da giocare è convocato anche chi nel backup non c'era
  insert into callups(match_id, player_id)
  select m.id, p.id from matches m join players p on p.group_id = m.group_id and p.active
  where m.id = any(newm) and m.status = 'sched'
  on conflict do nothing;

  -- i risultati confermati nel backup tornano bloccati
  if array_length(lockm, 1) > 0 then
    perform set_config('app.score_rpc', '1', true);
    update matches set score_locked = true where id = any(lockm);
    perform set_config('app.score_rpc', '', true);
  end if;
  perform set_config('app.import', '', true);
  return json_build_object('players', np, 'fields', nf, 'matches', nm, 'callups', nc, 'events', ne, 'votes', nv, 'same_players', sp, 'same_matches', sm);
end $$;
revoke all on function public.import_group(uuid, jsonb) from public, anon;
grant execute on function public.import_group(uuid, jsonb) to authenticated;

-- ---------- aggiornamento: risultato finale senza marcatori e fine partita in un passaggio (dicembre 2026) ----------
-- L'admin scrive il punteggio di una partita non ancora conclusa: risultato e chiusura si salvano insieme,
-- così la notifica di fine partita parte già con il punteggio giusto.
create or replace function public.finish_match(p_match uuid, p_a int, p_b int, p_lock boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_match for update;
  if m.id is null or not is_admin(m.group_id) then raise exception 'Solo l''admin conclude la partita'; end if;
  if m.status <> 'sched' then raise exception 'La partita è già conclusa'; end if;
  if p_a is null or p_b is null then raise exception 'Scrivi i gol di tutte e due le squadre'; end if;
  perform set_config('app.score_rpc', '1', true);
  update matches set score_a = p_a, score_b = p_b, score_locked = coalesce(p_lock, false),
    status = 'done', vote_deadline = now() + interval '48 hours',
    clock_acc = least(36000, round(m.clock_acc + coalesce(greatest(0, extract(epoch from now() - m.clock_start)), 0))), clock_start = null
  where id = p_match;
  perform set_config('app.score_rpc', '', true);
end $$;
revoke all on function public.finish_match(uuid, int, int, boolean) from public, anon;
grant execute on function public.finish_match(uuid, int, int, boolean) to authenticated;

-- ---------- aggiornamento: attivazione programmata delle partite (dicembre 2026) ----------
-- opens_at pieno = partita programmata: la vedono solo admin e mister e non parte nessuna notifica.
-- All'orario scelto open_matches() svuota opens_at: la partita diventa visibile a tutti e parte la convocazione.
alter table public.matches add column if not exists opens_at timestamptz;

create or replace function public.can_see_match(mid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from matches m where m.id = mid and is_member(m.group_id)
    and (m.opens_at is null or is_admin(m.group_id) or is_mister(m.group_id)));
$$;
drop policy if exists m_sel on public.matches;
create policy m_sel on public.matches for select to authenticated using (
  is_member(group_id) and (opens_at is null or is_admin(group_id) or is_mister(group_id)));
drop policy if exists c_sel on public.callups;
create policy c_sel on public.callups for select to authenticated using (can_see_match(match_id));
drop policy if exists e_sel on public.events;
create policy e_sel on public.events for select to authenticated using (can_see_match(match_id));
drop policy if exists v_sel on public.votes;
create policy v_sel on public.votes for select to authenticated using (can_see_match(match_id));

-- se una partita programmata comincia o si conclude, si attiva comunque
create or replace function public.tg_match_opens() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'done' or new.clock_start is not null then new.opens_at := null; end if;
  return new;
end $$;
drop trigger if exists match_opens on public.matches;
create trigger match_opens before insert or update on public.matches for each row execute function public.tg_match_opens();

-- nessuna notifica per una partita ancora programmata (né durante un'importazione)
create or replace function public.push_send(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare u text; k text;
begin
  if coalesce(current_setting('app.import', true), '') = '1' then return; end if;
  if exists (select 1 from matches where id = (p->>'m')::uuid and opens_at is not null) then return; end if;
  select decrypted_secret into u from vault.decrypted_secrets where name = 'push_url';
  select decrypted_secret into k from vault.decrypted_secrets where name = 'push_key';
  if u is null or k is null then return; end if;
  perform net.http_post(url := u, body := p || jsonb_build_object('by', auth.uid()),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-key', k), timeout_milliseconds := 10000);
exception when others then null; -- una notifica persa non deve mai bloccare l'app
end $$;
revoke all on function public.push_send from public, anon, authenticated;

create or replace function public.tg_push_match() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then perform push_send(jsonb_build_object('t', 'conv', 'm', new.id));
  elsif old.status = 'sched' and new.status = 'done' then perform push_send(jsonb_build_object('t', 'end', 'm', new.id));
  elsif old.clock_start is null and new.clock_start is not null and new.clock_acc = 0 then perform push_send(jsonb_build_object('t', 'kick', 'm', new.id));
  elsif old.opens_at is not null and new.opens_at is null and new.starts_at > now() then perform push_send(jsonb_build_object('t', 'conv', 'm', new.id));
  end if;
  return null;
end $$;
drop trigger if exists push_match on public.matches;
create trigger push_match after insert or update of status, clock_start, opens_at on public.matches for each row execute function public.tg_push_match();

-- il promemoria aspetta che la partita sia attiva
create or replace function public.push_reminders() returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in update matches set reminded_at = now()
    where status = 'sched' and opens_at is null and reminded_at is null and starts_at between now() and now() + interval '3 hours' returning id loop
    perform push_send(jsonb_build_object('t', 'rem', 'm', r.id));
  end loop;
end $$;
revoke all on function public.push_reminders from public, anon, authenticated;

-- ogni minuto attiva le partite arrivate al loro orario
create or replace function public.open_matches() returns void
language sql security definer set search_path = public as $$
  update matches set opens_at = null where opens_at <= now();
$$;
revoke all on function public.open_matches from public, anon, authenticated;
select cron.schedule('spogliatoio-attiva-partite', '* * * * *', 'select public.open_matches()');
-- il registro dei job conserva solo l'ultima settimana
select cron.schedule('spogliatoio-pulizia-registro', '15 4 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);

-- ---------- aggiornamento: togliere l'assenza (dicembre 2026) ----------
-- Ripremendo "Assente" il giocatore torna in attesa di risposta (vale per la propria risposta e, per l'admin, per quella di tutti).
create or replace function public.set_callup(p_match uuid, p_player uuid, p_status text) returns text
language plpgsql security definer set search_path = public as $$
declare m matches; was text; st text := p_status; n int;
begin
  select * into m from matches where id = p_match for update;
  if m.id is null then raise exception 'Partita non trovata'; end if;
  if m.status <> 'sched' then raise exception 'Convocazioni chiuse'; end if;
  if p_status not in ('present', 'absent', 'reserve', 'pending') then raise exception 'Risposta non valida'; end if;
  if not (is_admin(m.group_id) or exists (select 1 from players where id = p_player and group_id = m.group_id and user_id = auth.uid())) then
    raise exception 'Non puoi cambiare questa risposta';
  end if;
  select status into was from callups where match_id = p_match and player_id = p_player;
  if was = st then return st; end if;
  -- togliere l'assenza: si torna in attesa di risposta, solo da assente
  if st = 'pending' then
    if was is distinct from 'absent' then raise exception 'Si può togliere solo un''assenza'; end if;
    update callups set status = 'pending', responded_at = null where match_id = p_match and player_id = p_player;
    return st;
  end if;
  -- a partita piena "ci sono" diventa riserva; la riserva esiste solo a partita piena
  select count(*) into n from callups where match_id = p_match and status = 'present';
  if st = 'present' and n >= m.fmt * 2 then st := 'reserve'; end if;
  if st = 'reserve' and n < m.fmt * 2 then st := 'present'; end if;
  if was = st then return st; end if;
  insert into callups(match_id, player_id, status, responded_at) values (p_match, p_player, st, now())
  on conflict (match_id, player_id) do update set status = excluded.status, responded_at = now();
  if st <> 'present' then
    update matches set
      team_a = jsonb_set(team_a, '{p}', coalesce((select jsonb_agg(x) from jsonb_array_elements(team_a->'p') x where x <> to_jsonb(p_player::text)), '[]')),
      team_b = jsonb_set(team_b, '{p}', coalesce((select jsonb_agg(x) from jsonb_array_elements(team_b->'p') x where x <> to_jsonb(p_player::text)), '[]'))
    where id = p_match;
  end if;
  if was = 'present' then perform fill_reserves(p_match); end if;
  return st;
end $$;

-- ---------- eliminazione dell'account dal Profilo (dicembre 2026) ----------
-- Richiesta da Google Play. Cancella l'utente; nei gruppi dove ci sono altri account le partite restano e il giocatore
-- diventa "Ex giocatore". I gruppi senza altri account si cancellano del tutto. L'unico admin deve prima nominarne un altro.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r record;
begin
  if me is null then raise exception 'Devi prima accedere'; end if;
  for r in select g.id, g.name, p.is_admin,
      exists (select 1 from players o where o.group_id = g.id and o.active and o.user_id is not null and o.user_id <> me) as others,
      exists (select 1 from players o where o.group_id = g.id and o.active and o.is_admin and o.user_id is not null and o.user_id <> me) as other_admin
    from groups g join players p on p.group_id = g.id and p.user_id = me and p.active
    for update of g
  loop
    if r.others and r.is_admin and not r.other_admin then
      raise exception 'Prima nomina un altro admin nel gruppo "%"', r.name;
    end if;
    if not r.others then
      perform set_config('app.score_rpc', '1', true); -- i risultati bloccati impedirebbero la cancellazione
      update matches set score_locked = false where group_id = r.id and score_locked;
      perform set_config('app.score_rpc', '', true);
      delete from groups where id = r.id;
    end if;
  end loop;
  update players set name = 'Ex giocatore', skills = null, injured = false, pos = 'J', level = 3,
    active = false, is_admin = false, is_coach = false, user_id = null
  where user_id = me;
  delete from auth.users where id = me;
end $$;
revoke all on function public.delete_my_account from public, anon;
grant execute on function public.delete_my_account to authenticated;
