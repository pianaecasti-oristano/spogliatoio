// Terzo Tempo per PC: una finestra che mostra la web app. L'app si aggiorna da sola insieme al sito.
const {app, BrowserWindow, Menu, shell, session, screen} = require('electron');
const fs = require('fs'), path = require('path');

const HOME = 'https://pianaecasti-oristano.github.io/spogliatoio/';
const mine = u => u.startsWith(HOME);
// fuori dall'app (WhatsApp, mappe, Ko-fi...) si apre il browser o il programma predefinito
const outside = u => { if (/^(https?|mailto|tel):/i.test(u)) shell.openExternal(u); };

app.setAppUserModelId('it.terzotempo.pc');
let win = null;

const stateFile = () => path.join(app.getPath('userData'), 'finestra.json');
function savedBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  const def = {width: Math.min(560, area.width), height: Math.min(900, area.height)};
  try {
    const b = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    if (![b.x, b.y, b.width, b.height].every(Number.isFinite)) return def;
    // se il monitor di prima non c'è più, si torna alla posizione di partenza
    const a = screen.getDisplayMatching(b).workArea;
    const seen = b.x + 80 < a.x + a.width && b.x + b.width > a.x + 80 && b.y >= a.y - 10 && b.y + 40 < a.y + a.height;
    return seen ? b : def;
  } catch { return def; }
}

function open() {
  win = new BrowserWindow({
    ...savedBounds(), minWidth: 360, minHeight: 560,
    title: 'Terzo Tempo', icon: path.join(__dirname, 'icon.png'), backgroundColor: '#14161b', autoHideMenuBar: true,
    webPreferences: {contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false}
  });
  const wc = win.webContents;
  wc.setUserAgent(wc.getUserAgent().replace(/\s(terzo-tempo-pc|TerzoTempo|Electron)\/\S+/g, '') + ' TerzoTempoPC/' + app.getVersion());
  wc.setWindowOpenHandler(({url}) => {
    if (mine(url)) win.loadURL(url); else outside(url);
    return {action: 'deny'};
  });
  wc.on('will-navigate', (e, url) => { if (!mine(url)) { e.preventDefault(); if (!url.startsWith('file:')) outside(url); } });
  // senza internet e senza copia salvata: pagina "Riprova"
  wc.on('did-fail-load', (e, code, desc, url, isMain) => { if (isMain && code !== -3 && mine(url)) win.loadFile('offline.html'); });
  win.on('close', () => { try { fs.writeFileSync(stateFile(), JSON.stringify(win.getNormalBounds())); } catch {} });
  win.on('closed', () => { win = null; });
  win.loadURL(HOME);
}

function menu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label: 'Terzo Tempo', submenu: [
      {label: 'Vai a Partite', accelerator: 'Alt+Home', click: () => win?.loadURL(HOME)},
      {label: 'Indietro', accelerator: 'Alt+Left', click: () => win?.webContents.navigationHistory.goBack()},
      {label: 'Aggiorna', accelerator: 'F5', click: () => mine(win?.webContents.getURL() || '') ? win.reload() : win?.loadURL(HOME)},
      {type: 'separator'}, {label: 'Esci', role: 'quit'}]},
    {label: 'Modifica', submenu: [{label: 'Annulla', role: 'undo'}, {label: 'Taglia', role: 'cut'}, {label: 'Copia', role: 'copy'}, {label: 'Incolla', role: 'paste'}, {label: 'Seleziona tutto', role: 'selectAll'}]},
    {label: 'Visualizza', submenu: [{label: 'Ingrandisci', role: 'zoomIn', accelerator: 'CmdOrCtrl+Plus'}, {label: 'Riduci', role: 'zoomOut'}, {label: 'Dimensione normale', role: 'resetZoom'}, {label: 'Schermo intero', role: 'togglefullscreen'}]}
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    const ok = ['clipboard-sanitized-write', 'screen-wake-lock', 'fullscreen'];
    session.defaultSession.setPermissionRequestHandler((wc, p, cb) => cb(ok.includes(p)));
    session.defaultSession.setPermissionCheckHandler((wc, p) => ok.includes(p));
    menu(); open();
  });
  app.on('window-all-closed', () => app.quit());
}
