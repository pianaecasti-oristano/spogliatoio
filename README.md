# Terzo Tempo: come metterlo online

App web (PWA) per organizzare il calcetto: gruppi con link d'invito e regole, convocazioni, squadre con capitani, formazione, diretta con cronometro, tabellino, voto MVP per 48 ore, storico, statistiche, campi con mappa, notifiche push e messaggi WhatsApp pronti. Prima si chiamava Spogliatoio: l'indirizzo è rimasto https://pianaecasti-oristano.github.io/spogliatoio/. Nessun passaggio di build: sono file statici.

## File
- `index.html`, `style.css`, `app.js`: l'app
- `config.js`: indirizzo e chiave pubblica del progetto Supabase, e `DONATE_URL` per il banner "Offrimi una birra" (oggi https://ko-fi.com/terzotempo; vuoto = banner nascosto)
- `supabase.sql`: tabelle, permessi e funzioni del database (in fondo la parte delle notifiche push)
- `supabase/functions/push/index.ts`: funzione Supabase che spedisce le notifiche push
- `manifest.webmanifest`, `sw.js`, `icons/`: installazione sul telefono, logo, icone e schermata di avvio (`icons/splash-bg.jpg`, `icons/logo-text.png`)
- `vendor/supabase.js`: libreria Supabase (v2.120.0)
- `vendor/leaflet/`: mappe della scheda Campi (Leaflet + OpenStreetMap)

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

## 3. App Android (APK)
L'APK `TerzoTempo.apk` (pacchetto `it.terzotempo.app`) è un contenitore della web app (Trusted Web Activity): mostra il sito, quindi si aggiorna insieme a lui e non va ricompilato per ogni modifica. Si installa a mano (consentendo le app da fonti sconosciute) finché non è su Google Play. La barra dell'indirizzo sparisce solo quando c'è `https://pianaecasti-oristano.github.io/.well-known/assetlinks.json`. Se l'app cambia indirizzo serve un APK nuovo, firmato con la stessa chiave.

## 4. App per PC (Windows)
Nella cartella `pc/` c'è un contenitore Electron della web app per Windows 10 e 11 a 64 bit: mostra il sito, quindi stesso account, stessi dati e aggiornamenti automatici. Va ricompilato solo se cambia qualcosa in `pc/` (alza `version` in `pc/package.json`), se l'app cambia indirizzo o per aggiornare Electron. Lo compila e lo prova GitHub Actions (`.github/workflows/pc.yml`), che mette `TerzoTempo-Setup.exe` in una bozza di release. Non è firmato: al primo avvio Windows può mostrare l'avviso SmartScreen. Nell'app per PC non ci sono notifiche push né comando vocale (`PC` in `app.js`).

## Come si usa
- Sei schede in basso: Partite, Giocatori, Statistiche, Campi, Gruppo, Profilo.
- Chi crea un gruppo ne è admin; può nominare altri admin dalla rosa. Nella scheda Gruppo scrive le regole.
- L'admin manda il link d'invito su WhatsApp. Chi lo apre si registra e, se era già in rosa, tocca il suo nome.
- L'admin può aggiungere in rosa anche chi non ha l'app: convocazioni e gol si segnano lo stesso. Chi è tolto dalla rosa può rientrare dal link d'invito ("Rientra come…").
- Campi: l'admin li aggiunge con indirizzo (ricerca, link o coordinate di Google Maps, posizione attuale), servizi, telefono e note. Nella partita il nome del campo apre mappa e indicazioni (Google Maps, Waze, Mappe su iPhone).
- Ripremendo "Assente" si toglie l'assenza e il giocatore torna in attesa di risposta (l'admin può farlo per tutti).
- La partita ha le schede Convocati, Squadre, Formazione, Diretta, Tabellino, MVP, che si cambiano anche scorrendo di lato. Squadre, modulo e colori li fanno l'admin, chi ha creato la partita e fino a due capitani scelti dall'admin.
- Ogni giocatore (o l'admin) può segnarsi infortunato dalla sua scheda: compare una croce rossa accanto al nome.
- Chi ha già l'app può incollare il link d'invito (o solo il codice) nel campo "Hai un link d'invito?" in Partite o nel Profilo.
- Attivazione programmata: creando una partita, admin e mister possono spuntare "Attiva più tardi" e scegliere giorno e ora. Fino ad allora la vedono solo loro; poi (entro un minuto, job `pg_cron` ogni minuto) compare a tutti e parte la notifica di convocazione. "Attiva ora" la apre subito.
- Risultato senza marcatori: nel Tabellino l'admin scrive solo il punteggio. Se la partita non è ancora conclusa ("Scrivi il risultato finale") la chiude nello stesso passaggio; se è già conclusa usa "Modifica risultato".
- In ogni partita "Avvisa su WhatsApp" prepara i messaggi già scritti (convocazione, chi c'è, cerchiamo giocatori, squadre, risultato).
- Ognuno attiva le notifiche dal proprio telefono (avviso in cima a Partite o Profilo > Notifiche) e sceglie quali ricevere. Su iPhone servono l'app sulla schermata Home e iOS 16.4 o successivo.
- Dati del gruppo (solo admin, nel Profilo): **Esporta** scarica un backup completo del gruppo in un file `.json` (giocatori, campi, partite, convocazioni, tabellino, voti MVP) oppure due tabelle `.csv` per Excel o Fogli Google (giocatori con statistiche, elenco partite). **Importa** ricarica un backup `.json` nel gruppo scelto: aggiunge solo quello che manca (giocatori e campi con lo stesso nome e partite con la stessa data e ora restano come sono), non cambia né cancella nulla e non fa partire notifiche. Nello stesso gruppo i giocatori ritrovano il loro account; in un altro gruppo entrano senza account e si prendono il nome dal link d'invito.
- Password dimenticata: l'admin crea una password provvisoria dalla scheda del giocatore e gliela manda su WhatsApp; al primo accesso l'app ne fa scegliere una nuova.
- Guida per i giocatori: documento "Terzo Tempo: guida per i giocatori" (anche in PDF).

## Limiti noti
- Nessuna mail di recupero password: si usa la password provvisoria creata dall'admin del gruppo.
- Il progetto Supabase gratuito va in pausa dopo 7 giorni senza nessun uso: basta riattivarlo dal pannello.
- Il comando vocale della diretta funziona con Chrome su Android; su iPhone può non esserci.
- Le mappe e la ricerca degli indirizzi usano servizi gratuiti di OpenStreetMap (Nominatim, Photon): senza rete la mappa non compare.
- I file `.csv` servono solo da leggere: si reimporta soltanto il backup `.json`.
- A ogni aggiornamento dei file cambia `VERSION` in `sw.js`: i telefoni scaricano la versione nuova e l'app si ricarica da sola alla riapertura.
