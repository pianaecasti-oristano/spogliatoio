# Spogliatoio: come metterlo online

App web (PWA) per organizzare il calcetto: gruppi con link d'invito, convocazioni, squadre, formazione, tabellino, voto MVP per 48 ore, storico e statistiche. Nessun passaggio di build: sono file statici.

## File
- `index.html`, `style.css`, `app.js`: l'app
- `config.js`: indirizzo e chiave pubblica del progetto Supabase
- `supabase.sql`: tabelle, permessi e funzioni del database
- `manifest.webmanifest`, `sw.js`, `icons/`: installazione sul telefono
- `vendor/supabase.js`: libreria Supabase (v2.120.0)

## 1. Supabase (database e login)
1. Crea un progetto su supabase.com (regione Europa).
2. **SQL Editor** > incolla tutto `supabase.sql` > **Run**.
3. **Authentication > Sign In / Providers > Email**: spegni **Confirm email** (la mail gratuita di Supabase non arriva agli amici).
4. **Authentication > URL Configuration**: in **Site URL** metti l'indirizzo dell'app su GitHub Pages.
5. **Project Settings > API**: copia Project URL e chiave anon/publishable dentro `config.js`.

## 2. GitHub Pages (hosting)
Carica la cartella in un repository GitHub, poi **Settings > Pages > Deploy from branch > main / root**. Dopo un minuto l'app è su `https://<utente>.github.io/<repo>/`.

## Come si usa
- Chi crea un gruppo ne è admin; può nominare altri admin dalla rosa.
- L'admin manda il link d'invito su WhatsApp. Chi lo apre si registra e, se era già in rosa, tocca il suo nome.
- L'admin può aggiungere in rosa anche chi non ha l'app: convocazioni e gol si segnano lo stesso.

## Limiti noti
- Recupero password: serve configurare una mail (SMTP) in Supabase. Senza, l'admin del progetto può reimpostare la password dal pannello Supabase.
- Il progetto Supabase gratuito va in pausa dopo 7 giorni senza nessun uso: basta riattivarlo dal pannello.
- Niente notifiche push in questa versione.
- A ogni aggiornamento dei file, cambia `VERSION` in `sw.js` perché i telefoni scarichino la versione nuova.
