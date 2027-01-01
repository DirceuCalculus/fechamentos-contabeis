// Criptografia dos arquivos (AES-256-GCM). Cada arquivo leva o próprio cabeçalho: abre em qualquer PC com a senha ou a chave de recuperação.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const MARCA = Buffer.from('FECH1');
const derivar = (segredo, sal) => crypto.scryptSync(segredo, sal, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
function selar(chave, dados, aad) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', chave, iv); c.setAAD(aad);
  const x = Buffer.concat([c.update(dados), c.final()]); return Buffer.concat([iv, c.getAuthTag(), x]);
}
function soltar(chave, b, aad) {
  const d = crypto.createDecipheriv('aes-256-gcm', chave, b.subarray(0, 12)); d.setAAD(aad); d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}
function envelope(segredo, mestra) { const sal = crypto.randomBytes(16); return { sal: sal.toString('base64'), x: selar(derivar(segredo, sal), mestra, MARCA).toString('base64') }; }
const limparRec = r => String(r).replace(/[^0-9a-f]/gi, '').toLowerCase();
function exigirSenha(s) { if (String(s || '').length < 8) throw new Error('A senha precisa ter pelo menos 8 caracteres.'); }
function criar(senha) {
  exigirSenha(senha);
  const mestra = crypto.randomBytes(32), recuperacao = crypto.randomBytes(20).toString('hex').match(/.{5}/g).join('-').toUpperCase();
  return { mestra, recuperacao, cab: { senha: envelope(senha, mestra), rec: envelope(limparRec(recuperacao), mestra) } };
}
function abrir(cab, { senha, recuperacao }) {
  const [e, s] = senha !== undefined ? [cab.senha, senha] : [cab.rec, limparRec(recuperacao)];
  try { return soltar(derivar(s, Buffer.from(e.sal, 'base64')), Buffer.from(e.x, 'base64'), MARCA); }
  catch (_) { throw new Error('Senha ou chave de recuperação incorreta.'); }
}
function trocarSenha(cab, mestra, nova) { exigirSenha(nova); return { ...cab, senha: envelope(nova, mestra) }; }
function cifrar(cab, mestra, dados) {
  const h = Buffer.from(JSON.stringify(cab)), n = Buffer.alloc(4); n.writeUInt32BE(h.length);
  const topo = Buffer.concat([MARCA, n, h]); return Buffer.concat([topo, selar(mestra, dados, topo)]);
}
function partes(b) {
  if (!b.subarray(0, 5).equals(MARCA)) throw new Error('Não é um arquivo criptografado do sistema.');
  const fim = 9 + b.readUInt32BE(5); return { cab: JSON.parse(b.subarray(9, fim)), topo: b.subarray(0, fim), corpo: b.subarray(fim) };
}
function decifrar(b, chaveOuSegredo) {
  const p = partes(b), k = Buffer.isBuffer(chaveOuSegredo) ? chaveOuSegredo : abrir(p.cab, chaveOuSegredo);
  return soltar(k, p.corpo, p.topo);
}
function confere(arquivo, mestra, original) { try { return decifrar(fs.readFileSync(arquivo), mestra).equals(original); } catch (_) { return false; } }
// Nunca apaga nem altera o original. Grava em .tmp, confere e só então renomeia.
function converterArquivo(cab, mestra, origem, destino) {
  let original = fs.readFileSync(origem);
  try { while (original.subarray(0, 5).equals(MARCA)) original = decifrar(original, mestra); } catch (_) { /* de outra conta: fica como está */ }
  if (fs.existsSync(destino) && confere(destino, mestra, original)) return false;
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const tmp = destino + '.tmp', fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, cifrar(cab, mestra, original)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  if (!confere(tmp, mestra, original)) { fs.rmSync(tmp, { force: true }); throw new Error('Conferência falhou: ' + origem); }
  fs.renameSync(tmp, destino); return true;
}
// Pode ser interrompida e rodada de novo. O destino pode ficar dentro da origem.
function converterPasta(cab, mestra, origem, destino) {
  const r = { convertidos: 0, jaProntos: 0, falhas: [] }, alvo = path.resolve(destino);
  (function andar(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const de = path.join(dir, e.name);
      if (path.resolve(de) === alvo || e.name === 'trava.json' || e.name.endsWith('.tmp')) continue;
      if (e.isDirectory()) { fs.mkdirSync(path.join(destino, path.relative(origem, de)), { recursive: true }); andar(de); }
      else try { r[converterArquivo(cab, mestra, de, path.join(destino, path.relative(origem, de))) ? 'convertidos' : 'jaProntos']++; }
      catch (err) { r.falhas.push({ arquivo: de, erro: err.message }); }
    }
  })(origem);
  return r;
}
module.exports = { criar, abrir, trocarSenha, cifrar, decifrar, converterArquivo, converterPasta };
