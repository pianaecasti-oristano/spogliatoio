// Prova dell'app installata su Windows (la usa il workflow pc.yml): si apre, carica il sito vero e salva una schermata.
const {_electron} = require('playwright-core');
(async () => {
  const app = await _electron.launch({executablePath: process.argv[2]});
  const p = await app.firstWindow();
  await p.waitForSelector('text=Registrati', {timeout: 45000});
  await p.waitForTimeout(3000);
  console.log('indirizzo', p.url(), '| titolo', await p.title(), '| UA', await p.evaluate(() => navigator.userAgent));
  await p.screenshot({path: 'dist/prova-windows.png'});
  if (!p.url().startsWith('https://pianaecasti-oristano.github.io/spogliatoio/')) throw new Error('pagina sbagliata');
  await app.close();
})().catch(e => { console.error(e); process.exit(1); });
