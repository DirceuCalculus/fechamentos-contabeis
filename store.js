// Gravação na pasta: troca segura de arquivo, conferência de revisão, trava e lixeira
const fs = require('fs'), path = require('path'), os = require('os');
const FORMATO = 1, VENCE = 5 * 60 * 1000;
// fs.cpSync e fs.rmSync do Node falham no Windows em caminhos com acento (ex.: "Área de Trabalho"): cópia e exclusão próprias
function copiarPasta(de, para) {
  fs.mkdirSync(para, { recursive: true });
  for (const e of fs.readdirSync(de, { withFileTypes: true })) {
    const a = path.join(de, e.name), b = path.join(para, e.name);
    if (e.isDirectory()) copiarPasta(a, b); else fs.copyFileSync(a, b);
  }
}
function apagarPasta(alvo) {
  let st; try { st = fs.lstatSync(alvo); } catch (e) { return; }
  if (st.isDirectory()) { for (const n of fs.readdirSync(alvo)) apagarPasta(path.join(alvo, n)); fs.rmdirSync(alvo); }
  else { try { fs.chmodSync(alvo, 0o666); } catch (e) {} fs.unlinkSync(alvo); }   // tira o "somente leitura"
}
const cofre = require('./cofre');
let cripto = null;
function ativarCripto(c) { cripto = c && { ...c, raiz: path.resolve(c.raiz) + path.sep }; }
const texto = b => { if (b.subarray(0, 5).toString() !== 'FECH1') return b.toString('utf8'); if (!cripto) throw new Error('Arquivo criptografado: entre com sua senha.'); let d = b;
  try { while (d.subarray(0, 5).toString() === 'FECH1') d = cofre.decifrar(d, cripto.mestra); }
  catch (e) { throw new Error('Este arquivo foi criptografado com outra conta. Use uma cópia nova da pasta original.'); }
  return d.toString('utf8'); };
function converterBase(origem, cab, mestra) {   // copia para <pasta>/criptografado, uma única vez; originais não mudam
  const destino = path.join(origem, 'criptografado'), marca = path.join(destino, 'convertido.ok');
  if (fs.existsSync(marca)) return destino;
  const r = cofre.converterPasta(cab, mestra, origem, destino);
  if (r.falhas.length) throw new Error(`Conversão incompleta (${r.falhas.length} arquivo(s)). Os originais continuam como estavam.`);
  fs.writeFileSync(marca, new Date().toISOString()); return destino;
}
const ler = f => { try { return texto(fs.readFileSync(f)); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
function gravar(f, txt, aberto) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`, fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, cripto && !aberto && path.resolve(f).startsWith(cripto.raiz) ? cofre.cifrar(cripto.cab, cripto.mestra, Buffer.from(txt)) : txt); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, f);
}
const maior = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }) > 0;
let ultimoCarimbo = 0;
const carimbo = () => { let t = Date.now(); if (t <= ultimoCarimbo) t = ultimoCarimbo + 1; ultimoCarimbo = t; return new Date(t).toISOString().replace(/[:.]/g, '-'); };
// Histórico de versões anteriores de cada exercício (pasta anteriores/)
const HIST_RECENTES = 20, HIST_DIAS = 30, HIST_INTERVALO = 15 * 60 * 1000, ANTES_MAX = 10;
const tempoDoNome = n => { const m = /_(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.json$/.exec(n); return m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) : 0; };

// Resumo do que há em um exercício (texto JSON das empresas ou objeto): usado para conferir perdas
function resumir(dados) {
  const e = typeof dados === 'string' ? JSON.parse(dados) : dados, r = { empresas: 0, mesesConcluidos: 0, docsMarcados: 0, etapasMarcadas: 0, reunioes: 0, detalhe: {} };
  Object.entries(e || {}).forEach(([nome, emp]) => {
    r.empresas++; r.reunioes += Array.isArray(emp.reunioes) ? emp.reunioes.length : 0;
    const det = r.detalhe[nome] = { marcas: [], concl: [] };   // por mês: quantas marcações e se está concluído (um aumento em um mês não pode esconder uma perda em outro)
    (Array.isArray(emp.meses) ? emp.meses : []).forEach(m => {
      const d = m && Array.isArray(m.docsMarcadas) ? m.docsMarcadas.length : 0, t = m && Array.isArray(m.etapasMarcadas) ? m.etapasMarcadas.length : 0;
      if (m && m.status === 'Concluído') r.mesesConcluidos++;
      r.docsMarcados += d; r.etapasMarcadas += t;
      det.marcas.push(d + t); det.concl.push(m && m.status === 'Concluído' ? 1 : 0);
    });
  });
  return r;
}
const ROTULOS = { empresas: 'empresas', mesesConcluidos: 'meses concluídos', docsMarcados: 'documentos recebidos', etapasMarcadas: 'etapas cumpridas', reunioes: 'reuniões' };
// Campos que diminuíram de "antes" para "depois"
const NOMES_MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
function reducoes(antes, depois) {
  const out = Object.keys(ROTULOS).filter(k => (depois[k] || 0) < (antes[k] || 0)).map(k => ({ campo: k, rotulo: ROTULOS[k], antes: antes[k] || 0, depois: depois[k] || 0 }));
  Object.entries(antes.detalhe || {}).forEach(([nome, a]) => {
    const b = (depois.detalhe || {})[nome];
    if (!b) return;   // empresa que sumiu já aparece no total de empresas
    a.marcas.forEach((n, i) => {
      if ((b.marcas[i] || 0) < n) out.push({ campo: 'mes', rotulo: `${nome} — ${NOMES_MESES[i] || 'mês ' + (i + 1)} (marcações)`, antes: n, depois: b.marcas[i] || 0 });
      if (a.concl[i] && !b.concl[i]) out.push({ campo: 'mes', rotulo: `${nome} — ${NOMES_MESES[i] || 'mês ' + (i + 1)} (deixou de estar concluído)`, antes: 1, depois: 0 });
    });
  });
  return out;
}
// Perda grande de uma só vez (empresa sumindo, 2+ meses concluídos a menos, ou 20+ marcações e 25% ou mais)
function perdaGrave(antes, depois) {
  const marcas = x => (x.docsMarcados || 0) + (x.etapasMarcadas || 0), perda = marcas(antes) - marcas(depois);
  const t = [];
  if (depois.empresas < antes.empresas) t.push(`${antes.empresas - depois.empresas} empresa(s) a menos`);
  if (antes.mesesConcluidos - depois.mesesConcluidos >= 2) t.push(`${antes.mesesConcluidos - depois.mesesConcluidos} meses concluídos a menos`);
  if (perda >= 20 && perda >= marcas(antes) * 0.25) t.push(`${perda} marcações de documentos e etapas a menos`);
  return t.join('; ');
}

function abrir(dir, versao, maquina = os.hostname(), opcoes = {}) {
  const intervaloHist = opcoes.intervaloHist ?? HIST_INTERVALO;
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
  // Só a leitura "marcada" (abertura do programa ou troca de exercício) atualiza a versão que o programa considera
  // atual; uma leitura comum não pode apagar a detecção de alteração feita por outro computador.
  function lerAno(ano, marcar = false) {
    const txt = ler(arq(ano));
    if (txt === null) return null;
    const j = JSON.parse(txt);
    if (!j.empresas) throw new Error(`Arquivo do exercício ${ano} inválido.`);
    if (marcar) visto[ano] = txt;
    return JSON.stringify(j.empresas);
  }
  anos().forEach(a => lerAno(a, true));   // arquivo corrompido impede a abertura

  // Guarda a versão que está para ser substituída (no máximo uma a cada 15 min) e apaga as mais velhas
  function historico(ano, atual) {
    try {
      const pasta = p('anteriores'), rx = new RegExp(`^fechamentos_${+ano}_(\\d{4}-\\d{2}-\\d{2})T[\\d-]+Z\\.json$`);
      const lista = fs.existsSync(pasta) ? fs.readdirSync(pasta).filter(n => rx.test(n)).sort().reverse() : [];
      if (lista.length && Math.max(0, Date.now() - tempoDoNome(lista[0])) < intervaloHist) return;
      const novo = `fechamentos_${+ano}_${carimbo()}.json`;
      gravar(p('anteriores', novo), atual);
      const dias = new Set();
      [novo, ...lista].forEach((n, i) => {
        const dia = rx.exec(n)[1];
        if (i < HIST_RECENTES || (!dias.has(dia) && dias.size < HIST_DIAS)) dias.add(dia);
        else apagarPasta(p('anteriores', n));
      });
    } catch (e) { console.warn('Histórico não gravado:', e.message); }   // nunca impede o salvamento
  }

  const travaAtual = () => { try { return JSON.parse(ler(p('trava.json'))); } catch (e) { return null; } };
  const outro = () => { const t = travaAtual(); return t && t.maquina !== maquina && Date.now() - t.hora < VENCE ? t.maquina : null; };
  let leitura = antiga;
  const marcar = () => gravar(p('trava.json'), JSON.stringify({ maquina, hora: Date.now() }));
  const podeGravar = () => { if (leitura) throw new Error(antiga ? 'Atualize o aplicativo para poder gravar.' : 'Aberto somente para leitura.'); const o = outro(); if (o) throw new Error(`Em uso no computador ${o}.`); };
  const idOk = i => { if (!/^[\w-]+$/.test(i)) throw new Error('Id de anexo inválido'); return i + '.json'; };

  return {
    dir, anos, lerAno, outro, antiga,
    carregarAno: ano => lerAno(ano, true),   // lê o exercício para usá-lo no programa
    emLeitura: () => leitura,
    somenteLeitura: () => { leitura = true; },
    travar() { if (!leitura && !outro()) { marcar(); return true; } return false; },
    liberar() { const t = travaAtual(); if (!leitura && t && t.maquina === maquina) apagarPasta(p('trava.json')); },
    // copia os dados antes de uma versão nova mexer neles
    // Na primeira abertura de uma versão nova: copia os dados e devolve o resumo de cada exercício (para conferir depois)
    aoAtualizar() {
      if (leitura || id.versaoApp === versao) return null;
      const manifesto = {};
      anos().forEach(a => { try { manifesto[a] = resumir(JSON.parse(ler(arq(a))).empresas); } catch (e) {} });
      const pasta = `antes_${versao}_${carimbo()}`;
      copiarPasta(p('dados'), p('backups', pasta));
      const de = id.versaoApp;
      id.versaoApp = versao; gravar(p('identificacao.json'), JSON.stringify(id));
      return { pasta, de, para: versao, anos: manifesto };
    },
    // Cópia completa (dados + anexos) quando uma atualização termina de baixar, antes de instalar; confere o resultado
    copiaCompleta(versaoNova) {
      const raiz = p('backups'), nome = `antes_atualizar_${String(versaoNova).replace(/[^\w.-]/g, '_')}_${carimbo()}`, dest = path.join(raiz, nome);
      const contar = d => { let n = 0, t = 0; const ir = x => fs.readdirSync(x, { withFileTypes: true }).forEach(e => { const f = path.join(x, e.name); if (e.isDirectory()) ir(f); else { n++; t += fs.statSync(f).size; } }); if (fs.existsSync(d)) ir(d); return { n, t }; };
      try {
        copiarPasta(p('dados'), path.join(dest, 'dados'));
        if (fs.existsSync(p('anexos'))) copiarPasta(p('anexos'), path.join(dest, 'anexos'));
        for (const sub of ['dados', 'anexos']) {
          if (!fs.existsSync(p(sub))) continue;
          const a = contar(p(sub)), b = contar(path.join(dest, sub));
          if (a.n !== b.n || a.t !== b.t) throw new Error(`A cópia de "${sub}" não confere (${b.n}/${a.n} arquivos).`);
        }
        const manifesto = {}; anos().forEach(a => { try { manifesto[a] = resumir(JSON.parse(ler(arq(a))).empresas); } catch (e) {} });
        gravar(path.join(dest, 'conferencia.json'), JSON.stringify({ feitoEm: new Date().toISOString(), paraVersao: versaoNova, anos: manifesto }));
      } catch (e) { apagarPasta(dest); throw e; }
      // guarda só as 3 cópias mais recentes deste tipo
      const quando = n => n.replace(/^.*_(?=\d{4}-\d{2}-\d{2}T)/, '');   // pela data: pelo nome, "1.3.10" parecia mais antiga que "1.3.9"
      fs.readdirSync(raiz).filter(n => /^antes_atualizar_/.test(n)).sort((x, y) => quando(y).localeCompare(quando(x))).slice(3)
        .forEach(n => { try { apagarPasta(path.join(raiz, n)); } catch (e) { console.warn('Cópia antiga não apagada:', e.message); } });   // limpeza nunca bloqueia a atualização
      return { pasta: nome, arquivos: contar(dest).n };
    },
    gravarAno(ano, texto, opcoes = {}) {
      const atual = ler(arq(ano));
      if (atual !== null && JSON.stringify(JSON.parse(atual).empresas) === texto && atual === visto[ano]) return;
      podeGravar();
      const novo = JSON.stringify({ versao: 2, ano: +ano, salvoEm: new Date().toISOString(), empresas: JSON.parse(texto) });
      if (atual !== (visto[ano] ?? null)) {
        gravar(p('conflitos', `fechamentos_${+ano}_${maquina}_${carimbo()}.json`), novo);
        throw new Error('Os dados foram alterados fora deste programa. Sua versão foi salva na pasta "conflitos". Feche e abra o aplicativo.');
      }
      if (atual !== null && !opcoes.permitirReducao) {
        let motivo = '';
        try { motivo = perdaGrave(resumir(JSON.parse(atual).empresas), resumir(texto)); } catch (e) {}
        if (motivo) throw new Error(`PERDA: esta gravação reduz muito os dados do exercício ${ano}: ${motivo}.`);
      }
      if (atual !== null) { gravar(p('anteriores', `fechamentos_${+ano}.json`), atual); historico(ano, atual); }
      gravar(arq(ano), novo); visto[ano] = novo;
    },
    // Cópia do exercício antes de uma substituição grande (importar backup, apagar o ano); guarda as 10 mais recentes
    instantaneo(ano, motivo) {
      if (!['importacao', 'apagar', 'restauracao'].includes(motivo)) throw new Error('Motivo inválido.');
      podeGravar();
      const atual = ler(arq(ano));
      if (atual === null) return null;
      const nome = `fechamentos_${+ano}_antes-${motivo}_${carimbo()}.json`;
      gravar(p('anteriores', nome), atual);
      const rx = new RegExp(`^fechamentos_${+ano}_antes-[a-z]+_.+\\.json$`), sel = n => n.slice(n.lastIndexOf('_') + 1);
      fs.readdirSync(p('anteriores')).filter(n => rx.test(n)).sort((a, b) => sel(b).localeCompare(sel(a)))
        .slice(ANTES_MAX).forEach(n => apagarPasta(p('anteriores', n)));
      return nome;
    },
    // Versões que dá para restaurar de um exercício (histórico, cópias de segurança e cópias de antes de atualizar)
    versoes(ano) {
      const out = [], add = (id, rotulo, quando, arquivo) => { try { const t = ler(arquivo); if (t === null) return; const j = JSON.parse(t); if (!j.empresas) return; out.push({ id, rotulo, quando, resumo: resumir(j.empresas) }); } catch (e) {} };
      const ant = p('anteriores'), A = +ano;
      if (fs.existsSync(ant)) fs.readdirSync(ant).forEach(n => {
        let m;
        if (n === `fechamentos_${A}.json`) add('a:' + n, 'Versão salva imediatamente antes da última gravação', fs.statSync(p('anteriores', n)).mtimeMs, p('anteriores', n));
        else if ((m = new RegExp(`^fechamentos_${A}_antes-([a-z]+)_`).exec(n))) add('a:' + n, { importacao: 'Antes de importar um backup', apagar: 'Antes de apagar o exercício', restauracao: 'Antes de restaurar uma versão' }[m[1]] || 'Cópia de segurança', tempoDoNome(n), p('anteriores', n));
        else if (new RegExp(`^fechamentos_${A}_\\d{4}-`).test(n)) add('a:' + n, 'Histórico automático', tempoDoNome(n), p('anteriores', n));
      });
      if (fs.existsSync(p('backups'))) fs.readdirSync(p('backups')).filter(n => /^antes_/.test(n)).forEach(n => {
        const f = [path.join(p('backups'), n, 'dados', `fechamentos_${A}.json`), path.join(p('backups'), n, `fechamentos_${A}.json`)].find(x => fs.existsSync(x));
        if (f) add('b:' + n, `Cópia feita ${/antes_atualizar_/.test(n) ? 'antes de baixar' : 'ao abrir'} a atualização (${n.replace(/^antes_(atualizar_)?/, '').replace(/_\d{4}-.*$/, '')})`, tempoDoNome(n) || fs.statSync(f).mtimeMs, f);
      });
      return out.sort((a, b) => b.quando - a.quando);
    },
    // Volta o exercício para uma versão da lista (guarda antes uma cópia do estado atual)
    restaurarVersao(ano, id) {
      podeGravar();
      const v = this.versoes(ano).find(x => x.id === id);
      if (!v) throw new Error('Versão não encontrada.');
      const arquivo = v.id.startsWith('a:') ? p('anteriores', v.id.slice(2)) : [path.join(p('backups'), v.id.slice(2), 'dados', `fechamentos_${+ano}.json`), path.join(p('backups'), v.id.slice(2), `fechamentos_${+ano}.json`)].find(x => fs.existsSync(x));
      const txt = ler(arquivo);
      if (txt === null || !JSON.parse(txt).empresas) throw new Error('Arquivo da versão inválido.');
      this.instantaneo(ano, 'restauracao');
      gravar(arq(ano), txt); visto[ano] = txt;
      return true;
    },
    // Arquivos em dados/ que o programa não reconhece (por exemplo, cópias de conflito criadas pelo Google Drive)
    suspeitos: () => fs.readdirSync(p('dados')).filter(n => !/^fechamentos_\d{4}\.json$/.test(n) && !/\.tmp$/.test(n)),
    config: () => JSON.parse(ler(p('config.json')) || '{}'),
    setConfig(k, v) { podeGravar(); gravar(p('config.json'), JSON.stringify({ ...this.config(), [k]: v })); },
    putAnexo(r) { podeGravar(); gravar(p('anexos', idOk(r.id)), JSON.stringify(r)); },
    getAnexo(i) { const t = ler(p('anexos', idOk(i))) ?? ler(p('lixeira', idOk(i))); return t === null ? undefined : JSON.parse(t); },
    delAnexo(i) { podeGravar(); fs.mkdirSync(p('lixeira'), { recursive: true }); fs.renameSync(p('anexos', idOk(i)), p('lixeira', idOk(i))); },
    idsAnexos: () => fs.existsSync(p('anexos')) ? fs.readdirSync(p('anexos')).filter(n => n.endsWith('.json')).map(n => n.slice(0, -5)) : []
  };
}
// O que o relógio da trava deve fazer a cada minuto: 'nada', 'avisar' (outro computador assumiu) ou 'oferecer' (o outro saiu; dá para editar aqui)
// est = { porOutro, ofereceu } — guarda se o modo leitura é por causa de outro computador e se a oferta já foi feita
function vigiarTrava(base, est) {
  if (base.emLeitura()) {
    if (base.antiga || !est.porOutro) return 'nada';
    if (base.outro()) { est.ofereceu = false; return 'nada'; }
    if (est.ofereceu) return 'nada';
    est.ofereceu = true; return 'oferecer';
  }
  if (!base.travar() && base.outro()) { base.somenteLeitura(); est.porOutro = true; est.ofereceu = false; return 'avisar'; }
  return 'nada';
}
module.exports = { ativarCripto, converterBase, abrir, gravar, ler, vigiarTrava, resumir, reducoes, perdaGrave };
