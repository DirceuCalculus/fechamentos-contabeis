const { app, BrowserWindow, ipcMain, dialog, shell, Notification } = require('electron');
const fs = require('fs'), path = require('path');
const { abrir, gravar, ler, vigiarTrava, resumir, reducoes } = require('./store');
let win, base, local = {}, erro = '';
const sessao = {};   // usuário logado (só na memória)
const cfgArq = () => path.join(app.getPath('userData'), 'local.json');
const salvarLocal = () => gravar(cfgArq(), JSON.stringify(local));
const perguntar = (message, buttons, cancelId = buttons.length - 1) => dialog.showMessageBoxSync(win, { type: 'question', title: app.getName(), message, buttons, defaultId: 0, cancelId, noLink: true });
const autorizados = new Set();   // exercícios cuja próxima gravação pode reduzir dados (importar, apagar, excluir empresa)
const estTrava = { porOutro: false, ofereceu: false };   // modo leitura por causa de outro computador? a oferta de editar já foi feita?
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
        base.somenteLeitura(); estTrava.porOutro = true;
      }
      base.travar();
      const atu = base.aoAtualizar();   // primeira abertura de uma versão nova: cópia dos dados + resumo para conferir depois
      if (atu) local.conferir = { pasta: atu.pasta, de: atu.de, para: atu.para, anos: atu.anos };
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
  carregarAno(a) { if (!/^\d{4}$/.test(String(a))) throw new Error('Ano inválido'); return base.carregarAno(+a); },
  instantaneo(a, motivo) { if (!/^\d{4}$/.test(String(a))) throw new Error('Ano inválido'); return base.instantaneo(+a, motivo); },
  notificar(titulo, corpo) { if (Notification.isSupported()) new Notification({ title: String(titulo), body: String(corpo) }).show(); return true; },
  abrirComWindows(v) { if (v === undefined) return !!app.getLoginItemSettings().openAtLogin; app.setLoginItemSettings({ openAtLogin: !!v }); return !!v; },
  autorizarReducao(a) { if (!/^\d{4}$/.test(String(a))) throw new Error('Ano inválido'); autorizados.add(String(a)); return true; },
  emLeitura: () => base.emLeitura(),
  versoes(a) { if (!/^\d{4}$/.test(String(a))) throw new Error('Ano inválido'); return base.versoes(+a); },
  restaurarVersao(a, id) { if (!/^\d{4}$/.test(String(a))) throw new Error('Ano inválido'); return base.restaurarVersao(+a, String(id)); },
  // Confere um exercício já carregado (depois da migração) com o que havia antes da atualização
  conferir(a, txt) {
    const c = local.conferir;
    if (!c || !c.anos || !c.anos[a]) return { ok: true };
    const r = reducoes(c.anos[a], resumir(txt)), pasta = c.pasta;
    delete c.anos[a]; if (!Object.keys(c.anos).length) delete local.conferir;
    salvarLocal();
    return r.length ? { ok: false, diffs: r, pasta: 'b:' + pasta } : { ok: true };
  },
  get(k) {
    const m = /^fechamentos_v2_(\d{4})$/.exec(k);
    if (m) return base.lerAno(m[1]);   // leitura comum: não altera a conferência de alterações feitas por fora
    if (k === 'fechamentos_anos') return JSON.stringify(base.anos());
    if (k === 'fechamentos_migrado') return '1';
    if (k === 'anoAtual') return local.anoAtual || null;
    if (k === 'ultimoBackup') return local.ultimoBackup || null;   // por computador: cada PC tem o seu backup
    return base.config()[k] ?? null;
  },
  set(k, v) {
    const m = /^fechamentos_v2_(\d{4})$/.exec(k);
    if (m) base.gravarAno(m[1], v, { permitirReducao: autorizados.delete(m[1]) });
    else if (k === 'anoAtual') { local.anoAtual = v; salvarLocal(); }
    else if (k === 'ultimoBackup') { local.ultimoBackup = v; salvarLocal(); }
    else if (k !== 'fechamentos_anos' && k !== 'fechamentos_migrado') base.setConfig(k, v);
    return true;
  },
  putAnexo: r => base.putAnexo(r), getAnexo: i => base.getAnexo(i), delAnexo: i => base.delAnexo(i), idsAnexos: () => base.idsAnexos(),
  alert: m => { perguntar(String(m), ['OK']); },
  confirm: m => perguntar(String(m), ['OK', 'Cancelar']) === 0,
  salvarComo(nome, txt) { const f = dialog.showSaveDialogSync(win, { defaultPath: nome, filters: [{ name: 'JSON', extensions: ['json'] }] }); if (!f) return false; gravar(f, txt, true); return true; },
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
    gravar(f, Buffer.from(String(url).split(',')[1] || '', 'base64'), true); return true;
  },
  bkpNome: () => bkpDir(),
  bkpEscolher() { const d = escolher('Pasta dos backups'); if (!d) return null; local.backup = d; salvarLocal(); return d; },
  bkpDesativar() { local.backup = null; salvarLocal(); },
  bkpListar: () => fs.existsSync(bkpDir()) ? fs.readdirSync(bkpDir()) : [],
  bkpGravar: (n, t) => gravar(bkpArq(n), t),
  bkpApagar: n => fs.unlinkSync(bkpArq(n))
};
ipcMain.on('sessao', (e, acao, ...x) => {
  try { e.returnValue = { v: acao === 'trocar' ? (sessao.trocar(...x), true) : acao === 'decifrar' ? sessao.decifrar(x[0]) : sessao[acao] || '' }; }
  catch (err) { e.returnValue = { erro: err.message }; }
});
ipcMain.on('op', (e, nome, args) => {
  try { e.returnValue = { v: ops[nome](...args) }; }
  catch (x) { erro = x.message; e.returnValue = { e: x.message }; }
});
ipcMain.on('erro', e => { e.returnValue = erro; });
ipcMain.handle('pdf', async (e, nome, rodape) => {
  try {
    const n = path.basename(String(nome || 'relatorio.pdf')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    const f = dialog.showSaveDialogSync(win, { defaultPath: n, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!f) return { cancelado: true };
    const buf = await win.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;font:8px Arial;color:#475569;padding:0 11mm;display:flex;justify-content:space-between"><span>${String(rodape || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])}</span><span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>` });
    gravar(f, buf, true); shell.showItemInFolder(f);
    return { ok: true, caminho: f };
  } catch (x) { return { erro: x.message }; }
});

function atualizar() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.on('update-downloaded', i => {
    let cop;
    try { cop = base.copiaCompleta(i.version); }
    catch (e) { perguntar(`A versão ${i.version} foi baixada, mas não consegui fazer a cópia de segurança dos dados antes de atualizar:\n${e.message}\n\nA atualização não será oferecida agora. Seus dados não foram alterados.`, ['OK']); return; }
    if (perguntar(`A versão ${i.version} está pronta.\nCópia de segurança dos dados feita (${cop.arquivos} arquivos) em:\nbackups\\${cop.pasta}`, ['Reiniciar e atualizar', 'Depois']) === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater.on('error', e => console.warn('Atualização:', e.message));
  autoUpdater.checkForUpdates().catch(() => {});
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    try { local = JSON.parse(ler(cfgArq()) || '{}'); } catch (e) { local = {}; }
    const entrada = await require('./login')({ app, BrowserWindow, ipcMain, dialog, shell, atual: local.pasta, sessao });
    local.pasta = entrada.dados; salvarLocal();
    win = new BrowserWindow({ width: 1280, height: 850, show: false, autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.js') } });
    const pastaAntes = local.pasta;
    if (!abrirBase()) return app.quit();
    // pasta recém-escolhida: a janela podia abrir em branco, só normalizando ao reabrir; o app reinicia sozinho
    if (local.pasta !== pastaAntes) { base.liberar(); app.relaunch(); return app.exit(0); }
    const externo = u => { if (u.startsWith('mailto:')) shell.openExternal(u); };
    win.webContents.on('will-navigate', (e, u) => { e.preventDefault(); externo(u); });
    win.webContents.setWindowOpenHandler(({ url }) => { externo(url); return { action: 'deny' }; });
    win.loadFile('app/index.html'); win.maximize(); win.show(); entrada.fechar();
    setInterval(() => {
      try {
        const acao = vigiarTrava(base, estTrava);
        if (acao === 'avisar') perguntar(`A base foi aberta em ${base.outro()}. Este computador passou para somente leitura.`, ['OK']);
        else if (acao === 'oferecer' && perguntar('O outro computador deixou de usar a base. Reiniciar o aplicativo para poder editar aqui?', ['Reiniciar e editar', 'Continuar somente leitura']) === 0) { app.relaunch(); app.exit(0); }
      } catch (e) { console.warn(e.message); }
    }, 60000);
    try {
      const novos = base.suspeitos().filter(n => !(local.suspeitosVistos || []).includes(n));
      if (novos.length) { perguntar(`Na pasta "dados" há arquivo(s) que o aplicativo não reconhece (pode ser uma cópia de conflito do Google Drive):\n\n${novos.join('\n')}\n\nConfira se não há alterações importantes neles. Este aviso não se repete para os mesmos arquivos.`, ['OK']); local.suspeitosVistos = [...(local.suspeitosVistos || []), ...novos]; salvarLocal(); }
    } catch (e) { console.warn(e.message); }
    atualizar();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { try { if (base) base.liberar(); } catch (e) {} });
}
