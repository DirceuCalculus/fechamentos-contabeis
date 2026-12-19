const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { abrir, vigiarTrava, resumir, reducoes, perdaGrave } = require('../store');
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'f-'));
const a = abrir(d, '1.0.0', 'PC1'); a.travar();
a.gravarAno(2026, '{"X":{}}'); assert.strictEqual(a.lerAno(2026), '{"X":{}}'); assert.deepStrictEqual(a.anos(), [2026]);
assert.throws(() => abrir(d, '1.0.0', 'PC2').gravarAno(2026, '{}'), /Em uso/);
fs.writeFileSync(path.join(d, 'dados', 'fechamentos_2026.json'), '{"empresas":{"Y":{}}}');
assert.throws(() => a.gravarAno(2026, '{"Z":{}}'), /alterados fora/);
assert.strictEqual(a.lerAno(2026), '{"Y":{}}');
a.putAnexo({ id: 'a1', dados: 'x' }); a.delAnexo('a1'); assert.strictEqual(a.getAnexo('a1').dados, 'x'); assert.deepStrictEqual(a.idsAnexos(), []);
a.liberar(); abrir(d, '1.1.0', 'PC2').aoAtualizar();
assert.throws(() => abrir(d, '1.0.0', 'PC1').gravarAno(2026, '{}'), /Atualize/);
fs.writeFileSync(path.join(d, 'dados', 'fechamentos_2026.json'), '{corrompido');
assert.throws(() => abrir(d, '1.1.0', 'PC1'));

// ---------- 1.3.4 ----------
const pasta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'f-'));
const lerJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const arqAno = (dir, ano) => path.join(dir, 'dados', `fechamentos_${ano}.json`);
const hist = (dir, ano) => fs.readdirSync(path.join(dir, 'anteriores')).filter(n => new RegExp(`^fechamentos_${ano}_\\d{4}-`).test(n)).sort();

// uma leitura comum não pode apagar a detecção de alteração feita por outro computador
{
  const d2 = pasta(), x = abrir(d2, '1.3.4', 'PC1'); x.travar();
  x.gravarAno(2026, '{"A":{}}');
  fs.writeFileSync(arqAno(d2, 2026), JSON.stringify({ versao: 2, ano: 2026, empresas: { DOUTRO: {} } }));
  x.lerAno(2026);
  assert.throws(() => x.gravarAno(2026, '{"A":{},"B":{}}'), /alterados fora/);
  assert.deepStrictEqual(Object.keys(lerJson(arqAno(d2, 2026)).empresas), ['DOUTRO']);   // o arquivo do outro computador ficou intacto
  assert.strictEqual(fs.readdirSync(path.join(d2, 'conflitos')).length, 1);                // e a sua versão foi guardada
  x.carregarAno(2026);                                                                     // carregar o exercício (troca de ano) passa a valer como versão aberta
  x.gravarAno(2026, '{"DOUTRO":{},"B":{}}');
  assert.deepStrictEqual(Object.keys(lerJson(arqAno(d2, 2026)).empresas).sort(), ['B', 'DOUTRO']);
}

// histórico de versões anteriores
{
  const d3 = pasta(), x = abrir(d3, '1.3.4', 'PC1', { intervaloHist: 0 }); x.travar();
  for (let i = 0; i < 25; i++) x.gravarAno(2026, JSON.stringify({ ['V' + i]: {} }));
  const h = hist(d3, 2026).filter(n => !n.includes('antes-'));
  assert.strictEqual(h.length, 20);   // 24 cópias criadas; ficam as 20 mais recentes
  assert.deepStrictEqual(Object.keys(lerJson(path.join(d3, 'anteriores', h[0])).empresas), ['V4']);
  assert.deepStrictEqual(Object.keys(lerJson(path.join(d3, 'anteriores', h[h.length - 1])).empresas), ['V23']);
  assert.deepStrictEqual(Object.keys(lerJson(path.join(d3, 'anteriores', 'fechamentos_2026.json')).empresas), ['V23']);   // a cópia imediata continua existindo
  x.gravarAno(2027, '{"A":{}}'); x.gravarAno(2027, '{"B":{}}');
  assert.strictEqual(hist(d3, 2027).filter(n => n !== 'fechamentos_2027.json').length, 1);   // cada exercício tem o seu histórico
  assert.strictEqual(hist(d3, 2026).filter(n => !n.includes('antes-')).length, 20);
  const d4 = pasta(), y = abrir(d4, '1.3.4', 'PC1'); y.travar();   // intervalo padrão (15 min): salvar várias vezes seguidas não enche a pasta
  for (let i = 0; i < 5; i++) y.gravarAno(2026, JSON.stringify({ ['V' + i]: {} }));
  assert.strictEqual(hist(d4, 2026).filter(n => n !== 'fechamentos_2026.json').length, 1);
}

// cópia de segurança antes de importar / apagar o ano
{
  const d5 = pasta(), x = abrir(d5, '1.3.4', 'PC1'); x.travar();
  assert.strictEqual(x.instantaneo(2026, 'importacao'), null);   // ainda não há arquivo: nada a guardar
  x.gravarAno(2026, '{"A":{}}');
  const nome = x.instantaneo(2026, 'importacao');
  assert.ok(/^fechamentos_2026_antes-importacao_/.test(nome));
  assert.deepStrictEqual(Object.keys(lerJson(path.join(d5, 'anteriores', nome)).empresas), ['A']);
  assert.throws(() => x.instantaneo(2026, 'qualquer'), /Motivo/);
  for (let i = 0; i < 12; i++) x.instantaneo(2026, i % 2 ? 'apagar' : 'importacao');
  assert.strictEqual(fs.readdirSync(path.join(d5, 'anteriores')).filter(n => n.includes('antes-')).length, 10);   // guarda só as 10 mais recentes
  const y = abrir(d5, '1.3.4', 'PC2'); y.somenteLeitura();
  assert.throws(() => y.instantaneo(2026, 'apagar'), /somente para leitura/);
}

// relógio da trava: sem avisos repetidos e com oferta de editar quando o outro computador sai
{
  const d6 = pasta(), a1 = abrir(d6, '1.3.4', 'PC1'); a1.travar();
  const b1 = abrir(d6, '1.3.4', 'PC2'); b1.somenteLeitura();
  const est = { porOutro: true, ofereceu: false };
  for (let i = 0; i < 3; i++) assert.strictEqual(vigiarTrava(b1, est), 'nada');   // outro computador em uso: nenhum aviso
  a1.liberar();
  assert.strictEqual(vigiarTrava(b1, est), 'oferecer');
  assert.strictEqual(vigiarTrava(b1, est), 'nada');                               // a oferta é feita uma vez só
  a1.travar();
  assert.strictEqual(vigiarTrava(b1, est), 'nada');
  a1.liberar();
  assert.strictEqual(vigiarTrava(b1, est), 'oferecer');                           // o outro voltou e saiu de novo: oferece outra vez

  const d7 = pasta(), a2 = abrir(d7, '1.3.4', 'PC1'); a2.travar();
  const est2 = { porOutro: false, ofereceu: false };
  assert.strictEqual(vigiarTrava(a2, est2), 'nada');                              // uso normal
  fs.writeFileSync(path.join(d7, 'trava.json'), JSON.stringify({ maquina: 'PC2', hora: Date.now() }));   // outro computador assumiu
  assert.strictEqual(vigiarTrava(a2, est2), 'avisar');
  assert.ok(a2.emLeitura());
  assert.strictEqual(vigiarTrava(a2, est2), 'nada');                              // avisa uma vez só
  fs.rmSync(path.join(d7, 'trava.json'));
  assert.strictEqual(vigiarTrava(a2, est2), 'oferecer');

  const d8 = pasta(); abrir(d8, '2.0.0', 'PC1');
  const velha = abrir(d8, '1.0.0', 'PC2');                                        // base de versão mais nova: só atualizando
  assert.strictEqual(vigiarTrava(velha, { porOutro: true, ofereceu: false }), 'nada');
}

// ---------- proteção contra perda de dados ----------
const emp = (nMarcas, concl = 0) => ({ E: { info: {}, meses: Array.from({ length: 12 }, (_, i) => ({ status: i < concl ? 'Concluído' : 'Em andamento', docsMarcadas: [], etapasMarcadas: Array.from({ length: i < 6 ? nMarcas : 0 }, (_, k) => 'e' + k) })) } });
{ const { detalhe, ...tot } = resumir(JSON.stringify(emp(5, 2))); assert.deepStrictEqual(tot, { empresas: 1, mesesConcluidos: 2, docsMarcados: 0, etapasMarcadas: 30, reunioes: 0 }); assert.deepStrictEqual(detalhe.E.marcas.slice(0, 7), [5, 5, 5, 5, 5, 5, 0]); }
// um aumento em um mês não pode esconder uma perda em outro
{ const antes = resumir(JSON.stringify(emp(5, 0))), dep = JSON.parse(JSON.stringify(emp(5, 0))); dep.E.meses[3].etapasMarcadas = []; dep.E.meses[8].etapasMarcadas = Array.from({ length: 9 }, (_, k) => 'n' + k);
  const r = reducoes(antes, resumir(dep)); assert.ok(r.some(x => /Abril \(marcações\)/.test(x.rotulo) && x.antes === 5 && x.depois === 0), JSON.stringify(r)); assert.ok(!r.some(x => x.campo === 'etapasMarcadas')); }
assert.deepStrictEqual(reducoes({ empresas: 2, mesesConcluidos: 5 }, { empresas: 2, mesesConcluidos: 3 }).map(x => x.campo), ['mesesConcluidos']);
assert.strictEqual(perdaGrave(resumir(emp(5, 0)), resumir(emp(5, 0))), '');            // nada mudou
assert.strictEqual(perdaGrave(resumir(emp(5, 0)), resumir(emp(4, 0))), '');            // pequena (6 marcações)
assert.ok(perdaGrave(resumir(emp(5, 0)), resumir(emp(0, 0))));                          // 30 marcações a menos
assert.ok(perdaGrave(resumir(emp(5, 4)), resumir(emp(5, 1))));                          // 3 meses concluídos a menos
assert.ok(perdaGrave(resumir(emp(5, 0)), {}));                                          // empresa sumiu
{
  const d9 = pasta(), x = abrir(d9, '1.3.4', 'PC1'); x.travar();
  x.gravarAno(2026, JSON.stringify(emp(5, 0)));
  assert.throws(() => x.gravarAno(2026, JSON.stringify(emp(0, 0))), /^Error: PERDA:/);                 // bloqueado
  assert.deepStrictEqual(resumir(lerJson(arqAno(d9, 2026)).empresas).etapasMarcadas, 30);                // disco intacto
  x.gravarAno(2026, JSON.stringify(emp(0, 0)), { permitirReducao: true });                             // autorizado (importar, apagar, excluir)
  assert.strictEqual(resumir(lerJson(arqAno(d9, 2026)).empresas).etapasMarcadas, 0);
}

// copia completa antes de atualizar (dados + anexos) e conferência
{
  const d10 = pasta(), x = abrir(d10, '1.3.3', 'PC1'); x.travar();
  x.gravarAno(2026, JSON.stringify(emp(5, 1)));
  x.putAnexo({ id: 'a1', nome: 'x.pdf', tipo: 'application/pdf', tam: 3, dados: 'data:application/pdf;base64,QUJD' });
  const c = x.copiaCompleta('1.3.4');
  assert.ok(/^antes_atualizar_1\.3\.4_/.test(c.pasta) && c.arquivos >= 3);
  const dest = path.join(d10, 'backups', c.pasta);
  assert.ok(fs.existsSync(path.join(dest, 'dados', 'fechamentos_2026.json')) && fs.existsSync(path.join(dest, 'anexos', 'a1.json')));
  assert.strictEqual(lerJson(path.join(dest, 'conferencia.json')).anos[2026].mesesConcluidos, 1);
  for (let i = 0; i < 4; i++) x.copiaCompleta('1.3.4');
  assert.strictEqual(fs.readdirSync(path.join(d10, 'backups')).filter(n => /^antes_atualizar_/.test(n)).length, 3);   // guarda só as 3 mais recentes
  x.liberar();
  const novo = abrir(d10, '1.3.4', 'PC1'); novo.travar();
  const at = novo.aoAtualizar();                                                   // primeira abertura da versão nova
  assert.strictEqual(at.de, '1.3.3'); assert.strictEqual(at.anos[2026].etapasMarcadas, 30);
  assert.strictEqual(novo.aoAtualizar(), null);                                    // só uma vez
}

// restaurar versão
{
  const d11 = pasta(), x = abrir(d11, '1.3.4', 'PC1', { intervaloHist: 0 }); x.travar();
  x.gravarAno(2026, JSON.stringify(emp(2, 0))); x.gravarAno(2026, JSON.stringify(emp(3, 0))); x.gravarAno(2026, JSON.stringify(emp(4, 0)));
  const v = x.versoes(2026);
  assert.ok(v.length >= 3 && v.every(i => i.resumo && i.rotulo));
  const alvo = v.find(i => i.resumo.etapasMarcadas === 12);                          // a versão com 2 marcações por mês
  x.restaurarVersao(2026, alvo.id);
  assert.strictEqual(resumir(lerJson(arqAno(d11, 2026)).empresas).etapasMarcadas, 12);
  assert.ok(x.versoes(2026).some(i => /Antes de restaurar/.test(i.rotulo)));         // o estado anterior foi guardado
  x.gravarAno(2026, JSON.stringify(emp(5, 0)));                                      // continua gravando normalmente (sem falso conflito)
  assert.throws(() => x.restaurarVersao(2026, 'a:../../x.json'), /não encontrada/);   // nome fora da lista é recusado
  x.liberar(); const y = abrir(d11, '1.3.4', 'PC2'); y.somenteLeitura();
  assert.throws(() => y.restaurarVersao(2026, alvo.id), /somente para leitura/);
}

// arquivos estranhos em dados/ (cópia de conflito do Drive)
{
  const d12 = pasta(), x = abrir(d12, '1.3.4', 'PC1'); x.travar();
  x.gravarAno(2026, '{"A":{}}');
  assert.deepStrictEqual(x.suspeitos(), []);
  fs.writeFileSync(path.join(d12, 'dados', 'fechamentos_2026 (1).json'), '{}');
  assert.deepStrictEqual(x.suspeitos(), ['fechamentos_2026 (1).json']);
}
console.log('store: ok');
