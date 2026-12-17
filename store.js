// Gravação na pasta: troca segura de arquivo, conferência de revisão, trava e lixeira
const fs = require('fs'), path = require('path'), os = require('os');
const FORMATO = 1, VENCE = 5 * 60 * 1000;
const ler = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
function gravar(f, txt) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`, fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, txt); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, f);
}
const maior = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }) > 0;
const carimbo = () => new Date().toISOString().replace(/[:.]/g, '-');

function abrir(dir, versao, maquina = os.hostname()) {
  const p = (...x) => path.join(dir, ...x), visto = {};
  const idTxt = ler(p('identificacao.json'));
  let id = idTxt ? JSON.parse(idTxt) : null;
  if (!id) {
    if (fs.existsSync(p('dados'))) throw new Error('A pasta tem dados, mas falta o arquivo identificacao.json. Aguarde a sincronização.');
    id = { app: 'fechamentos', formato: FORMATO, versaoApp: versao };
    fs.mkdirSync(p('dados'), { recursive: true });
    gravar(p('identificacao.json'), JSON.stringify(id));
  }
  if (id.app !== 'fechamentos' || !fs.existsSync(p('dados'))) throw new Error('Pasta não reconhecida ou incompleta. Aguarde a sincronização.');
  const antiga = id.formato > FORMATO || maior(id.versaoApp, versao);
  const anos = () => fs.readdirSync(p('dados')).map(n => /^fechamentos_(\d{4})\.json$/.exec(n)).filter(Boolean).map(m => +m[1]).sort();
  const arq = ano => p('dados', `fechamentos_${+ano}.json`);
  function lerAno(ano) {
    const txt = ler(arq(ano));
    if (txt === null) return null;
    const j = JSON.parse(txt);
    if (!j.empresas) throw new Error(`Arquivo do exercício ${ano} inválido.`);
    visto[ano] = txt;
    return JSON.stringify(j.empresas);
  }
  anos().forEach(lerAno);   // arquivo corrompido impede a abertura

  const travaAtual = () => { try { return JSON.parse(ler(p('trava.json'))); } catch (e) { return null; } };
  const outro = () => { const t = travaAtual(); return t && t.maquina !== maquina && Date.now() - t.hora < VENCE ? t.maquina : null; };
  let leitura = antiga;
  const marcar = () => gravar(p('trava.json'), JSON.stringify({ maquina, hora: Date.now() }));
  const podeGravar = () => { if (leitura) throw new Error(antiga ? 'Atualize o aplicativo para poder gravar.' : 'Aberto somente para leitura.'); const o = outro(); if (o) throw new Error(`Em uso no computador ${o}.`); };
  const idOk = i => { if (!/^[\w-]+$/.test(i)) throw new Error('Id de anexo inválido'); return i + '.json'; };

  return {
    dir, anos, lerAno, outro, antiga,
    somenteLeitura: () => { leitura = true; },
    travar() { if (!leitura && !outro()) { marcar(); return true; } return false; },
    liberar() { const t = travaAtual(); if (!leitura && t && t.maquina === maquina) fs.rmSync(p('trava.json'), { force: true }); },
    // copia os dados antes de uma versão nova mexer neles
    aoAtualizar() {
      if (leitura || id.versaoApp === versao) return;
      fs.cpSync(p('dados'), p('backups', `antes_${versao}_${carimbo()}`), { recursive: true });
      id.versaoApp = versao; gravar(p('identificacao.json'), JSON.stringify(id));
    },
    gravarAno(ano, texto) {
      const atual = ler(arq(ano));
      if (atual !== null && JSON.stringify(JSON.parse(atual).empresas) === texto && atual === visto[ano]) return;
      podeGravar();
      const novo = JSON.stringify({ versao: 2, ano: +ano, salvoEm: new Date().toISOString(), empresas: JSON.parse(texto) });
      if (atual !== (visto[ano] ?? null)) {
        gravar(p('conflitos', `fechamentos_${+ano}_${maquina}_${carimbo()}.json`), novo);
        throw new Error('Os dados foram alterados fora deste programa. Sua versão foi salva na pasta "conflitos". Feche e abra o aplicativo.');
      }
      if (atual !== null) gravar(p('anteriores', `fechamentos_${+ano}.json`), atual);
      gravar(arq(ano), novo); visto[ano] = novo;
    },
    config: () => JSON.parse(ler(p('config.json')) || '{}'),
    setConfig(k, v) { podeGravar(); gravar(p('config.json'), JSON.stringify({ ...this.config(), [k]: v })); },
    putAnexo(r) { podeGravar(); gravar(p('anexos', idOk(r.id)), JSON.stringify(r)); },
    getAnexo(i) { const t = ler(p('anexos', idOk(i))) ?? ler(p('lixeira', idOk(i))); return t === null ? undefined : JSON.parse(t); },
    delAnexo(i) { podeGravar(); fs.mkdirSync(p('lixeira'), { recursive: true }); fs.renameSync(p('anexos', idOk(i)), p('lixeira', idOk(i))); },
    idsAnexos: () => fs.existsSync(p('anexos')) ? fs.readdirSync(p('anexos')).filter(n => n.endsWith('.json')).map(n => n.slice(0, -5)) : []
  };
}
module.exports = { abrir, gravar, ler };
