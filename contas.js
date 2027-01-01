// Contas deste computador: cada usuário com sua senha, sua chave de recuperação e sua própria pasta.
const fs = require('fs'), path = require('path'), cofre = require('./cofre');
module.exports = function contas(arquivo, agora = Date.now) {
  const falhas = {};
  const ler = () => fs.existsSync(arquivo) ? JSON.parse(fs.readFileSync(arquivo, 'utf8')) : [];   // corrompido dá erro e nunca é sobrescrito
  const gravar = l => { const t = arquivo + '.tmp', fd = fs.openSync(t, 'w'); try { fs.writeFileSync(fd, JSON.stringify(l)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } fs.renameSync(t, arquivo); };
  const igual = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const achar = (l, nome) => { const u = l.find(x => igual(x.nome, nome)); if (!u) throw new Error('Usuário ou senha incorretos.'); return u; };
  const mesmaPasta = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
  function tentar(nome, fn) {   // depois de 5 erros, espera 30 segundos
    const k = nome.trim().toLowerCase(), f = falhas[k] || { n: 0, ate: 0 };
    if (agora() < f.ate) throw new Error('Muitas tentativas. Aguarde 30 segundos.');
    try { const r = fn(); delete falhas[k]; return r; }
    catch (e) { f.n++; if (f.n >= 5) { f.n = 0; f.ate = agora() + 30000; } falhas[k] = f; throw e; }
  }
  return {
    listar: () => ler().map(u => u.nome),
    criar({ nome, email, senha, pasta }) {
      const l = ler(); nome = String(nome || '').trim();
      if (!nome || l.some(x => igual(x.nome, nome))) throw new Error('Informe um nome de usuário que ainda não exista.');
      if (!/^\S+@\S+\.\S+$/.test(email || '')) throw new Error('Informe um e-mail válido.');
      if (!pasta || l.some(x => mesmaPasta(x.pasta, pasta))) throw new Error('Essa pasta já pertence a outro usuário.');
      const c = cofre.criar(senha);
      gravar([...l, { nome, email, pasta, cab: c.cab, chaveConfirmada: false }]);
      return c.recuperacao;
    },
    adotar({ nome, email, senha, pasta, cab }) {   // outro computador: a pasta já tem a chave
      const l = ler(); if (!String(nome || '').trim() || l.some(x => igual(x.nome, nome) || mesmaPasta(x.pasta, pasta))) throw new Error('Usuário ou pasta já cadastrados neste computador.');
      cofre.abrir(cab, { senha: String(senha) }); gravar([...l, { nome: nome.trim(), email, pasta, cab, chaveConfirmada: true }]);
    },
    cabecalho: nome => achar(ler(), nome),
    mudarPasta(nome, pasta, cab) { const l = ler(), u = achar(l, nome); u.pasta = pasta; if (cab) u.cab = cab; gravar(l); },
    confirmarChave(nome, recuperacao) { const l = ler(), u = achar(l, nome); tentar(nome, () => cofre.abrir(u.cab, { recuperacao })); u.chaveConfirmada = true; gravar(l); },
    entrar(nome, senha) { const u = achar(ler(), nome), mestra = tentar(nome, () => cofre.abrir(u.cab, { senha: String(senha) })); return { nome: u.nome, pasta: u.pasta, cab: u.cab, mestra, chaveConfirmada: u.chaveConfirmada }; },
    recuperar(nome, recuperacao, nova) { const l = ler(), u = achar(l, nome), m = tentar(nome, () => cofre.abrir(u.cab, { recuperacao })); u.cab = cofre.trocarSenha(u.cab, m, nova); u.chaveConfirmada = true; gravar(l); },
    trocarSenha(nome, atual, nova) { const l = ler(), u = achar(l, nome), m = tentar(nome, () => cofre.abrir(u.cab, { senha: String(atual) })); u.cab = cofre.trocarSenha(u.cab, m, nova); gravar(l); },
  };
};
