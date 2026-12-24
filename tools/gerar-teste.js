// Gera a VERSÃO DE TESTE em arquivo único (abre no navegador, sem instalar nada).
// Usa o mesmo app/index.html do aplicativo; só troca a gravação em pasta pela gravação no navegador.
// Uso:  node tools/gerar-teste.js "rótulo da versão" saida.html
const fs = require('fs'), path = require('path');
const raiz = path.join(__dirname, '..'), rotulo = process.argv[2] || 'teste', saida = process.argv[3] || 'controle_fechamentos_TESTE.html';
const lerTxt = f => fs.readFileSync(path.join(raiz, f), 'utf8');
let html = lerTxt('app/index.html');

// 1) fontes e gráficos embutidos (só o conjunto latino, que cobre o português)
const fonte = (fam, pasta, peso) => {
  const b64 = fs.readFileSync(path.join(raiz, `node_modules/@fontsource/${pasta}/files/${pasta}-latin-${peso}-normal.woff2`)).toString('base64');
  return `@font-face{font-family:'${fam}';font-style:normal;font-weight:${peso};font-display:swap;src:url(data:font/woff2;base64,${b64}) format('woff2');}`;
};
const css = [300, 400, 500, 600, 700].map(p => fonte('Space Grotesk', 'space-grotesk', p)).concat([400, 500].map(p => fonte('JetBrains Mono', 'jetbrains-mono', p))).join('\n');
html = html.replace(/<link rel="stylesheet" href="\.\.\/node_modules\/@fontsource[^>]*>\s*/g, '');
html = html.replace(/<script src="\.\.\/node_modules\/chart\.js\/dist\/chart\.umd\.js"><\/script>/, () => `<style>${css}</style>\n<script>${lerTxt('node_modules/chart.js/dist/chart.umd.js').replace(/<\/script/gi, '<\\/script')}</script>`);

// 2) gravação no navegador no lugar da pasta do aplicativo
const shim = `<script>
(function () {
  // Armazenamento da versão de teste: IndexedDB (sem o limite de 5 MB do localStorage, que é compartilhado entre todos os arquivos locais do navegador).
  // Os dados ficam em memória e são gravados em segundo plano; o aplicativo só inicia depois de carregá-los.
  var mem = {}, pend = {}, ultimoErro = '', bd = null, falhou = false, timer = null;
  var _alert = window.alert.bind(window), _confirm = window.confirm.bind(window);
  function g(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; }
  function agendar() { if (!timer) timer = setTimeout(persistir, 120); }
  function s(k, v) { mem[k] = String(v); pend[k] = String(v); agendar(); }
  function d(k) { delete mem[k]; pend[k] = null; agendar(); }
  function avisarFalha(e) { if (falhou) return; falhou = true; _alert('Não foi possível guardar os dados no navegador (' + ((e && e.message) || 'erro') + '). Exporte um backup para não perder o que foi feito.'); }
  function persistir() {
    timer = null; if (!bd) return;
    var chaves = Object.keys(pend); if (!chaves.length) return;
    var lote = pend; pend = {};
    try {
      var tx = bd.transaction('kv', 'readwrite'), st = tx.objectStore('kv');
      chaves.forEach(function (k) { if (lote[k] === null) st.delete(k); else st.put(lote[k], k); });
      tx.onerror = tx.onabort = function () { avisarFalha(tx.error); };
    } catch (e) { avisarFalha(e); }
  }
  window.addEventListener('pagehide', persistir);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') persistir(); });
  function baixar(nome, blob) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000); }
  function dataUrlParaBlob(u) { var p = String(u).split(','), mime = (/data:([^;]+)/.exec(p[0]) || [])[1] || 'application/octet-stream', bin = atob(p[1] || ''), b = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return new Blob([b], { type: mime }); }
  var ops = {
    get: function (k) { return g(k); },
    set: function (k, v) { s(k, v); return true; },
    carregarAno: function (a) { return g('fechamentos_v2_' + a); },
    autorizarReducao: function () { return true; }, emLeitura: function () { return false; },
    instantaneo: function () { return null; }, conferir: function () { return { ok: true }; },
    versoes: function () { return []; }, restaurarVersao: function () { throw new Error('Indisponível na versão de teste.'); },
    alert: function (m) { _alert(m); return null; }, confirm: function (m) { return _confirm(m); },
    putAnexo: function (r) { s('anx:' + r.id, JSON.stringify(r)); return true; },
    getAnexo: function (id) { var v = g('anx:' + id); return v ? JSON.parse(v) : null; },
    delAnexo: function (id) { d('anx:' + id); return true; },
    idsAnexos: function () { return Object.keys(mem).filter(function (k) { return k.indexOf('anx:') === 0; }).map(function (k) { return k.slice(4); }); },
    salvarComo: function (nome, texto) { baixar(nome, new Blob([texto], { type: 'application/json' })); return true; },
    salvarAnexo: function (nome, u) { baixar(nome, dataUrlParaBlob(u)); return true; },
    abrirArquivo: function (nome, u) { window.open(URL.createObjectURL(dataUrlParaBlob(u)), '_blank'); return true; },
    bkpNome: function () { return null; }, bkpEscolher: function () { return null; }, bkpListar: function () { return []; },
    bkpGravar: function () { throw new Error('Backup em pasta não existe na versão de teste.'); }, bkpApagar: function () { return true; }, bkpDesativar: function () { return true; }
  };
  window.desk = {
    erro: function () { return ultimoErro; },
    op: function (n) { var a = Array.prototype.slice.call(arguments, 1); try { if (!ops[n]) throw new Error('Operação indisponível na versão de teste: ' + n); return ops[n].apply(null, a); } catch (e) { ultimoErro = e.message; throw e; } }
  };
  function iniciarApp() { var el = document.createElement('script'); el.text = document.getElementById('appMain').textContent; document.body.appendChild(el); }
  function migrarAntigos() {   // versões de teste anteriores guardavam no localStorage
    try { for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (k && k.indexOf('fcTeste:') === 0) { var c = k.slice(8); if (!(c in mem)) s(c, localStorage.getItem(k)); localStorage.removeItem(k); } } } catch (e) {}
  }
  function carregar() {
    var b = document.createElement('div');
    b.style.cssText = 'background:#f59e0b;color:#1a1204;font:600 13px/1.4 Space Grotesk,sans-serif;text-align:center;padding:7px 12px;position:relative;z-index:1000';
    b.textContent = 'VERSÃO DE TESTE ${rotulo.replace(/'/g, '')} · arquivo único · os dados ficam só neste navegador e NÃO afetam o aplicativo. Para testar com os seus dados: Menu → Importar dados.';
    document.body.insertBefore(b, document.body.firstChild);
    if (!window.indexedDB) { _alert('Este navegador não permite guardar dados na versão de teste. O que você fizer vale só até fechar a página.'); return iniciarApp(); }
    var r; try { r = indexedDB.open('fcTesteBD', 1); } catch (e) { avisarFalha(e); return iniciarApp(); }
    r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
    r.onerror = function () { avisarFalha(r.error); iniciarApp(); };
    r.onsuccess = function () {
      bd = r.result;
      var tx = bd.transaction('kv'), c = tx.objectStore('kv').openCursor();
      c.onsuccess = function (e) { var cur = e.target.result; if (cur) { mem[cur.key] = cur.value; cur.continue(); } };
      tx.oncomplete = function () { migrarAntigos(); iniciarApp(); };
      tx.onerror = tx.onabort = function () { avisarFalha(tx.error); iniciarApp(); };
    };
  }
  document.title = 'TESTE — Controle de Fechamentos Contábeis';
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', carregar); else carregar();
})();
</script>`;
const marca = '<script>\nconst MESES = [';
if (html.split(marca).length !== 2) throw new Error('Não achei o script do aplicativo.');
html = html.replace(marca, () => '<script type="text/x-app" id="appMain">\nconst MESES = [');
html = html.replace('<style>', () => shim + '\n<style>');   // antes do aplicativo, para capturar alert/confirm originais
fs.writeFileSync(saida, html);
console.log(`Gerado ${saida} (${Math.round(html.length / 1024)} KB)`);
