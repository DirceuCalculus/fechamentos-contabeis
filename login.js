// Login do app: cada usuário com sua pasta. Originais ficam 30 dias.
const fs = require('fs'), path = require('path'), cofre = require('./cofre'), store = require('./store');
// Arquivos sem criptografia que ainda estão na pasta (fora de "criptografado")
function originais(dir, raiz = dir, lista = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if ((dir === raiz && e.name === 'criptografado') || e.name === 'trava.json' || e.name.endsWith('.tmp')) continue;
    if (e.isDirectory()) originais(f, raiz, lista); else lista.push(f);
  }
  return lista;
}
// 1º cifra e confere TODOS num backup; só se nenhum falhar, apaga os originais
function substituir(pasta, cab, mestra) {
  const lista = originais(pasta), bk = path.join(pasta, 'criptografado', 'originais_cifrados_' + new Date().toISOString().replace(/[:.]/g, '-'));
  for (const f of lista) cofre.converterArquivo(cab, mestra, f, path.join(bk, path.relative(pasta, f)));
  let apagados = 0, presos = 0;
  for (const f of lista) { try { try { fs.chmodSync(f, 0o666); } catch (e) {} fs.unlinkSync(f); apagados++; } catch (e) { presos++; } }
  return { apagados, presos, bk };
}
module.exports = ({ app, BrowserWindow, ipcMain, dialog, shell, atual, sessao }) => new Promise(pronto => {
  const contas = require('./contas')(path.join(app.getPath('userData'), 'contas.json'));
  const chaveArq = pasta => path.join(pasta, 'criptografado', 'chave.json');
  const salvarChave = (pasta, cab) => { fs.mkdirSync(path.join(pasta, 'criptografado'), { recursive: true }); fs.writeFileSync(chaveArq(pasta), JSON.stringify(cab)); };
  const j = new BrowserWindow({ width: 440, height: 600, autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'login-preload.js') } });
  const acoes = {
    criar(d) {
      let pasta = atual && fs.existsSync(path.join(atual, 'identificacao.json')) && !contas.listar().length
        && dialog.showMessageBoxSync(j, { buttons: ['Sim, são meus dados', 'Escolher outra pasta'], cancelId: 1, message: `Usar os dados desta pasta?\n${atual}` }) === 0 ? atual : null;
      if (!pasta) { const r = dialog.showOpenDialogSync(j, { title: 'Pasta dos seus dados', properties: ['openDirectory'] }); if (!r) throw new Error('Nenhuma pasta escolhida.'); pasta = r[0]; }
      if (path.basename(pasta) === 'criptografado') pasta = path.dirname(pasta);
      if (!fs.readdirSync(pasta).length) store.abrir(pasta, app.getVersion());
      if (!fs.existsSync(path.join(pasta, 'identificacao.json')) && !fs.existsSync(chaveArq(pasta))) throw new Error('Essa não é uma pasta de dados do Fechamentos.');
      if (fs.existsSync(chaveArq(pasta))) { contas.adotar({ ...d, pasta, cab: JSON.parse(fs.readFileSync(chaveArq(pasta), 'utf8')) }); return ''; }
      return contas.criar({ ...d, pasta });
    },
    confirmarChave: (n, k) => contas.confirmarChave(n, k),
    recuperar(n, k, s) { contas.recuperar(n, k, s); const u = contas.cabecalho(n); salvarChave(u.pasta, u.cab); },
    email: (para, k) => shell.openExternal(`mailto:${encodeURIComponent(para)}?subject=${encodeURIComponent('Chave de recuperação - Fechamentos')}&body=${encodeURIComponent(k)}`),
    entrar(n, s) {
      const u = contas.entrar(n, s);
      if (!u.chaveConfirmada) throw new Error('Chave não confirmada. Crie outro usuário usando uma nova cópia da pasta.');
      // a pasta da conta sumiu, mudou de lugar ou está incompleta: escolher outra, sem criar nada antes de validar
      const valida = p => fs.existsSync(path.join(p, 'identificacao.json')) || fs.existsSync(path.join(p, 'criptografado', 'identificacao.json'));
      if (!valida(u.pasta)) {
        const r = dialog.showOpenDialogSync(j, { title: 'A pasta da sua conta não foi encontrada. Escolha a pasta', properties: ['openDirectory'] });
        if (!r) throw new Error('Pasta não encontrada: ' + u.pasta);
        if (!valida(r[0])) throw new Error('Essa não é uma pasta de dados completa.');
        if (fs.existsSync(chaveArq(r[0]))) {
          const cab = JSON.parse(fs.readFileSync(chaveArq(r[0]), 'utf8'));
          try { u.mestra = cofre.abrir(cab, { senha: String(s) }); } catch (e) { throw new Error('Essa pasta foi criptografada com outra senha.'); }
          u.cab = cab;
        }
        u.pasta = r[0]; contas.mudarPasta(u.nome, u.pasta, u.cab);
      }
      if (!fs.existsSync(path.join(u.pasta, 'criptografado', 'identificacao.json'))) fs.rmSync(path.join(u.pasta, 'criptografado', 'convertido.ok'), { force: true });
      salvarChave(u.pasta, u.cab);
      store.ativarCripto({ cab: u.cab, mestra: u.mestra, raiz: u.pasta });
      const dados = store.converterBase(u.pasta, u.cab, u.mestra);
      const idade = Date.now() - Date.parse(fs.readFileSync(path.join(dados, 'convertido.ok'), 'utf8'));
      const n2 = idade >= 30 * 86400000 ? originais(u.pasta).length : 0;   // originais ficam 30 dias
      if (n2 && dialog.showMessageBoxSync(j, { type: 'warning', buttons: ['Manter os originais', 'Substituir pelos criptografados'], defaultId: 0, cancelId: 0,
        message: `Há ${n2} arquivo(s) sem criptografia em:\n${u.pasta}`, detail: 'Antes de apagar, será criado um backup criptografado de todos eles, conferido arquivo por arquivo. A exclusão não pode ser desfeita pelo app.' }) === 1) {
        try { const r = substituir(u.pasta, u.cab, u.mestra); dialog.showMessageBoxSync(j, { message: `${r.apagados} original(is) apagado(s).${r.presos ? `\n${r.presos} não puderam ser apagados e continuam na pasta.` : ''}\n\nBackup criptografado em:\n${r.bk}` }); }
        catch (e) { dialog.showMessageBoxSync(j, { type: 'error', message: 'Nada foi apagado: ' + e.message }); }
      }
      Object.assign(sessao, { usuario: u.nome, senha: String(s),
        trocar(atualS, nova) { contas.trocarSenha(u.nome, atualS, nova); salvarChave(u.pasta, contas.cabecalho(u.nome).cab); sessao.senha = nova; },
        decifrar: b64 => cofre.decifrar(Buffer.from(b64, 'base64'), u.mestra).toString('utf8') });
      j.hide(); pronto({ dados, fechar: () => { j.removeAllListeners('closed'); j.destroy(); } });   // fechar o login não pode encerrar o app
    },
  };
  ipcMain.handle('conta', (e, a, ...x) => acoes[a](...x));
  j.on('closed', () => app.quit());
  j.loadFile('app/login.html');
});
