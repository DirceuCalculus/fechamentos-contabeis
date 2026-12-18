const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const fs = require('fs'), path = require('path');
const { abrir, gravar, ler } = require('./store');
let win, base, local = {}, erro = '';
const cfgArq = () => path.join(app.getPath('userData'), 'local.json');
const salvarLocal = () => gravar(cfgArq(), JSON.stringify(local));
const perguntar = (message, buttons, cancelId = buttons.length - 1) => dialog.showMessageBoxSync(win, { type: 'question', title: app.getName(), message, buttons, defaultId: 0, cancelId, noLink: true });
const escolher = title => (dialog.showOpenDialogSync(win, { title, properties: ['openDirectory', 'createDirectory'] }) || [])[0];

function abrirBase() {
  for (;;) {
    let dir = local.pasta;
    if (!dir) {
      dir = escolher('Escolha onde ficarão os dados (ex.: uma pasta do Google Drive)');
      if (!dir) return false;
      if (!fs.existsSync(path.join(dir, 'identificacao.json'))) {
        if (path.basename(dir) !== 'Fechamentos') dir = path.join(dir, 'Fechamentos');
        if (!fs.existsSync(path.join(dir, 'identificacao.json')) && perguntar(`Criar uma base NOVA e vazia em:\n${dir}\n\nSe já existe uma base em outro computador, aguarde a sincronização e escolha a pasta dela.`, ['Criar', 'Cancelar']) !== 0) continue;
        fs.mkdirSync(dir, { recursive: true });
      }
    } else if (!fs.existsSync(path.join(dir, 'identificacao.json'))) {
      const r = perguntar(`Não encontrei os dados em:\n${dir}\n\nVerifique se o Google Drive está aberto e sincronizado.`, ['Tentar de novo', 'Escolher outra pasta', 'Sair']);
      if (r === 2) return false;
      if (r === 1) delete local.pasta;
      continue;
    }
    try {
      base = abrir(dir, app.getVersion());
      if (base.antiga) perguntar('Esta base foi usada por uma versão mais nova. Atualize o app. Por enquanto, somente leitura.', ['OK']);
      else if (base.outro()) {
        if (perguntar(`A base está aberta no computador ${base.outro()}.`, ['Abrir somente para leitura', 'Sair']) !== 0) return false;
        base.somenteLeitura();
      }
      base.travar(); base.aoAtualizar();
      local.pasta = dir; salvarLocal();
      return true;
    } catch (e) {
      if (perguntar(`Não foi possível abrir os dados:\n${e.message}`, ['Tentar de novo', 'Sair']) !== 0) return false;
    }
  }
}
const bkpDir = () => local.backup === null ? null : local.backup || path.join(base.dir, 'backups');
const bkpArq = n => { if (path.basename(n) !== n) throw new Error('Nome inválido'); return path.join(bkpDir(), n); };
const ops = {
  get(k) {
    const m = /^fechamentos_v2_(\d{4})$/.exec(k);
    if (m) return base.lerAno(m[1]);
    if (k === 'fechamentos_anos') return JSON.stringify(base.anos());
    if (k === 'fechamentos_migrado') return '1';
    if (k === 'anoAtual') return local.anoAtual || null;
    return base.config()[k] ?? null;
  },
  set(k, v) {
    const m = /^fechamentos_v2_(\d{4})$/.exec(k);
    if (m) base.gravarAno(m[1], v);
    else if (k === 'anoAtual') { local.anoAtual = v; salvarLocal(); }
    else if (k !== 'fechamentos_anos' && k !== 'fechamentos_migrado') base.setConfig(k, v);
    return true;
  },
  putAnexo: r => base.putAnexo(r), getAnexo: i => base.getAnexo(i), delAnexo: i => base.delAnexo(i), idsAnexos: () => base.idsAnexos(),
  alert: m => { perguntar(String(m), ['OK']); },
  confirm: m => perguntar(String(m), ['OK', 'Cancelar']) === 0,
  salvarComo(nome, txt) { const f = dialog.showSaveDialogSync(win, { defaultPath: nome, filters: [{ name: 'JSON', extensions: ['json'] }] }); if (!f) return false; gravar(f, txt); return true; },
  abrirArquivo(nome, url) {
    const n = path.basename(String(nome)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    if (!/\.(pdf|xlsx|xls|csv|doc|docx|ppt|pptx|txt|rtf|odt|ods|odp|png|jpg|jpeg|gif|webp|bmp)$/i.test(n)) throw new Error('Tipo de arquivo não permitido.');
    const f = path.join(fs.mkdtempSync(path.join(app.getPath('temp'), 'anexo-')), n);
    fs.writeFileSync(f, Buffer.from(String(url).split(',')[1] || '', 'base64'));
    shell.openPath(f).then(x => { if (x) perguntar(x, ['OK']); });
  },
  salvarAnexo(nome, url) {
    const n = path.basename(String(nome)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    const f = dialog.showSaveDialogSync(win, { defaultPath: n });
    if (!f) return false;
    gravar(f, Buffer.from(String(url).split(',')[1] || '', 'base64')); return true;
  },
  bkpNome: () => bkpDir(),
  bkpEscolher() { const d = escolher('Pasta dos backups'); if (!d) return null; local.backup = d; salvarLocal(); return d; },
  bkpDesativar() { local.backup = null; salvarLocal(); },
  bkpListar: () => fs.existsSync(bkpDir()) ? fs.readdirSync(bkpDir()) : [],
  bkpGravar: (n, t) => gravar(bkpArq(n), t),
  bkpApagar: n => fs.rmSync(bkpArq(n))
};
ipcMain.on('op', (e, nome, args) => {
  try { e.returnValue = { v: ops[nome](...args) }; }
  catch (x) { erro = x.message; e.returnValue = { e: x.message }; }
});
ipcMain.on('erro', e => { e.returnValue = erro; });
ipcMain.handle('pdf', async (e, nome) => {
  try {
    const n = path.basename(String(nome || 'relatorio.pdf')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    const f = dialog.showSaveDialogSync(win, { defaultPath: n, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!f) return { cancelado: true };
    const buf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
    gravar(f, buf); shell.showItemInFolder(f);
    return { ok: true, caminho: f };
  } catch (x) { return { erro: x.message }; }
});

function atualizar() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.on('update-downloaded', i => { if (perguntar(`A versão ${i.version} está pronta.`, ['Reiniciar e atualizar', 'Depois']) === 0) autoUpdater.quitAndInstall(); });
  autoUpdater.on('error', e => console.warn('Atualização:', e.message));
  autoUpdater.checkForUpdates().catch(() => {});
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    try { local = JSON.parse(ler(cfgArq()) || '{}'); } catch (e) { local = {}; }
    win = new BrowserWindow({ width: 1280, height: 850, show: false, autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.js') } });
    if (!abrirBase()) return app.quit();
    const externo = u => { if (u.startsWith('mailto:')) shell.openExternal(u); };
    win.webContents.on('will-navigate', (e, u) => { e.preventDefault(); externo(u); });
    win.webContents.setWindowOpenHandler(({ url }) => { externo(url); return { action: 'deny' }; });
    win.loadFile('app/index.html'); win.maximize(); win.show();
    setInterval(() => { try { if (!base.travar() && base.outro()) { base.somenteLeitura(); perguntar(`A base foi aberta em ${base.outro()}. Este computador passou para somente leitura.`, ['OK']); } } catch (e) { console.warn(e.message); } }, 60000);
    atualizar();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { try { if (base) base.liberar(); } catch (e) {} });
}
