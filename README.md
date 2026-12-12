# Spogliatoio: come metterlo online

App web (PWA) per organizzare il calcetto: gruppi con link d'invito, convocazioni, squadre, formazione, diretta con cronometro, tabellino, voto MVP per 48 ore, storico, statistiche, notifiche push e messaggi WhatsApp pronti. Nessun passaggio di build: sono file statici.

## File
- `index.html`, `style.css`, `app.js`: l'app
- `config.js`: indirizzo e chiave pubblica del progetto Supabase
- `supabase.sql`: tabelle, permessi e funzioni del database (in fondo la parte delle notifiche push)
- `supabase/functions/push/index.ts`: funzione Supabase che spedisce le notifiche push
- `manifest.webmanifest`, `sw.js`, `icons/`: installazione sul telefono
- `vendor/supabase.js`: libreria Supabase (v2.120.0)

## 1. Supabase (database e login)
1. Crea un progetto su supabase.com (regione Europa).
2. **SQL Editor** > incolla tutto `supabase.sql` > **Run**.
3. **Authentication > Sign In / Providers > Email**: spegni **Confirm email** (la mail gratuita di Supabase non arriva agli amici).
4. **Authentication > URL Configuration**: in **Site URL** metti l'indirizzo dell'app su GitHub Pages.
5. **Project Settings > API**: copia Project URL e chiave anon/publishable dentro `config.js`.

### Notifiche push (facoltative)
1. **Edge Functions**: pubblica `supabase/functions/push` con il nome `push` e **senza verifica JWT** (la protegge la chiave segreta `push_key`).
2. **Database > Extensions**: attiva `pg_net` e `pg_cron` (lo fa anche `supabase.sql`).
3. **SQL Editor**: esegui una volta, con il tuo `<ref>` di progetto:
   ```sql
   select vault.create_secret('https://<ref>.supabase.co/functions/v1/push', 'push_url');
   select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'push_key');
   select public.push_send('{"t":"init"}');  -- crea da sola le chiavi VAPID
   ```
4. Il promemoria (circa 3 ore prima della partita) parte da un job `pg_cron` ogni 10 minuti, creato da `supabase.sql`.

Senza questi passi l'app funziona lo stesso: il pulsante "Attiva le notifiche" risponde che non sono ancora pronte.

## 2. GitHub Pages (hosting)
Carica la cartella in un repository GitHub, poi **Settings > Pages > Deploy from branch > main / root**. Dopo un minuto l'app è su `https://<utente>.github.io/<repo>/`.

## Come si usa
- Chi crea un gruppo ne è admin; può nominare altri admin dalla rosa.
- L'admin manda il link d'invito su WhatsApp. Chi lo apre si registra e, se era già in rosa, tocca il suo nome.
- L'admin può aggiungere in rosa anche chi non ha l'app: convocazioni e gol si segnano lo stesso.
- Chi ha già l'app può incollare il link d'invito (o solo il codice) nel campo "Hai un link d'invito?" in Partite o nel Profilo.
- In ogni partita "Avvisa su WhatsApp" prepara i messaggi già scritti (convocazione, chi c'è, cerchiamo giocatori, squadre, risultato).
- Ognuno attiva le notifiche dal proprio telefono (avviso in cima a Partite o Profilo > Notifiche) e sceglie quali ricevere. Su iPhone servono l'app sulla schermata Home e iOS 16.4 o successivo.
- Password dimenticata: l'admin crea una password provvisoria dalla scheda del giocatore e gliela manda su WhatsApp; al primo accesso l'app ne fa scegliere una nuova.
- Guida per i giocatori: documento "Spogliatoio: guida per i giocatori".

## Limiti noti
- Nessuna mail di recupero password: si usa la password provvisoria creata dall'admin del gruppo.
- Il progetto Supabase gratuito va in pausa dopo 7 giorni senza nessun uso: basta riattivarlo dal pannello.
- Il comando vocale della diretta funziona con Chrome su Android; su iPhone può non esserci.
- A ogni aggiornamento dei file cambia `VERSION` in `sw.js`: i telefoni scaricano la versione nuova e l'app si ricarica da sola alla riapertura.
