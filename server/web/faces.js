/* MatDeck · renderizadores das faces (ES5 puro, roda no Safari 9 do iPad 2 e no Node).
   Fica fora do app.js e do Babel, como o layout.js: o es5check do scripts/legacy-build/build.js confere a sintaxe.
   O deck pede a geometria ao layout.js e o desenho de cada bloco aqui.

   No navegador: <script src="faces.js"></script> depois do layout.js e antes do app.js  ->  window.MatDeckFaces
   No Node:      var F = require('./faces.js');

   Este arquivo não lê window, document nem o relógio: tudo que precisa chega pelo ctx (o que o torna testável no Node
   sem DOM e faz o mesmo bloco, com a mesma entrada, devolver sempre o mesmo desenho).

   API
   - F.versao                          1
   - F.render(bloco, rect, ctx)        -> { cls, html, tap?, raio? }
       bloco : um bloco do motor ({ id, tipo, k, ... }) com a tecla decorada do servidor em bloco.key (e bloco.held, só o
               Falar segurado neste aparelho)
       rect  : { x, y, w, h } em px, o retângulo do bloco na tela
       ctx   : { face, classe, cel, tema, agora (ms), icones, grade, layout }
       cls   : as classes do nó do bloco (sem o deck-key face-block, que o app.js põe); html: o miolo; tap: o que o toque
               da tecla dispara; raio: raio em px, se não for o padrão do motor
       Tipo desconhecido sai como o esqueleto de vidro, sem texto. O Contexto (tipo contexto) desenha as partes do servidor
       (key.ctx.partes) nas vagas que o motor dá (ctx.layout: o MatDeckLayout, com a grade em ctx.grade); sem o motor, sem a
       grade ou sem ctx, sai vazio e sem vidro.

   Os ícones vêm da tecla (key.icon, a data URL que o servidor já manda, como nos perfis): máscara tingida pela cor do
   texto. Sem ícone o bloco sai sem glifo; só os da mídia (anterior, tocar, pausar, próxima, volume) têm um glifo
   embutido no style.css (.i-prev etc.). ctx.icones fica reservado e não é lido. */
(function (raiz, fabrica) {
  var api = fabrica();
  if (typeof module === 'object' && module && module.exports) { module.exports = api; }
  if (raiz) { raiz.MatDeckFaces = api; }
}(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  var VERSAO = 1;
  var FACES = { mesa: 1, tocando: 1, sistema: 1 };
  var AVISO = 75, CRITICO = 90;   /* °C: quente a partir do limite que o servidor liga (75), vermelho a partir de 90 */
  var T_MIN = 30, T_MAX = 100;    /* escala fixa dos gráficos de temperatura */
  var JANELA = 60;                /* amostras do gráfico: a série entra da direita */
  var DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  var DIAS_CURTOS = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var MESES_CURTOS = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
  var ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' };
  /* a única URL que entra num style: imagem em data URL, ou um caminho/endereço http sem aspas, parênteses nem espaços */
  var URL_DATA = /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+\/=]+$/;
  var URL_CAMINHO = /^(\/|https?:\/\/)[A-Za-z0-9_.~%:\/@+-]*(\?[A-Za-z0-9_.~%:\/@+=&-]*)?$/;

  /* ================= pecas ================= */
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function obj(v) { return v && typeof v === 'object' ? v : {}; }
  function num(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function px(v) { return Math.round(num(v, 0)); }
  function tam(v, min) { return Math.max(min, px(v)); }
  function esc(s) { return String(s).replace(/[&<>\x22\x27]/g, function (ch) { return ENT[ch]; }); }
  /* texto de dado do servidor: só string ou número finito; o resto vira vazio (nunca "undefined" nem "[object Object]") */
  function txt(v) {
    if (typeof v === 'string') { return v; }
    if (typeof v === 'number' && isFinite(v)) { return String(v); }
    return '';
  }
  function T(v) { return esc(txt(v)); }
  function pct(v) { return Math.max(0, Math.min(100, num(v, 0))); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function urlSegura(u) { return typeof u === 'string' && (URL_DATA.test(u) || URL_CAMINHO.test(u)) ? u : ''; }
  function idSeguro(s) { return txt(s).replace(/[^A-Za-z0-9_-]/g, ''); }
  function numeros(a) {
    var out = [], i;
    if (!Array.isArray(a)) { return out; }
    for (i = 0; i < a.length; i++) { if (typeof a[i] === 'number' && isFinite(a[i])) { out.push(a[i]); } }
    return out;
  }
  /* "62%", "52°C", "19.2 GB" -> { n: '62', u: '%' }; o que não começa por número fica inteiro em n */
  function partes(v) {
    var s = txt(v), m = /^\s*(-?\d+(?:[.,]\d+)?)\s*(.*)$/.exec(s);
    return m ? { n: m[1], u: m[2] } : { n: s, u: '' };
  }
  function linhas(key) {
    var a = Array.isArray(key.statRows) ? key.statRows : [], out = [], i, x;
    for (i = 0; i < a.length; i++) {
      x = a[i];
      if (x && typeof x === 'object') { out.push({ k: txt(x.k), v: txt(x.v), sub: txt(x.sub), pct: pct(x.pct) }); }
    }
    return out;
  }

  /* hora e data do aparelho, por tabelas em português (o Safari 9 não tem Intl) */
  function quando(agora) {
    var t, d = null;
    if (typeof agora === 'number' && isFinite(agora)) { t = new Date(agora); if (isFinite(t.getTime())) { d = t; } }
    if (!d) { return { hora: '--:--', data: '', curta: '' }; }
    return { hora: pad2(d.getHours()) + ':' + pad2(d.getMinutes()),
      data: DIAS[d.getDay()] + ', ' + d.getDate() + ' de ' + MESES[d.getMonth()],
      curta: DIAS_CURTOS[d.getDay()] + ', ' + d.getDate() + ' de ' + MESES_CURTOS[d.getMonth()] };
  }

  /* mudo, como o isKeyMuted do app.js: o vermelho do dono, o selo MUDO/MUTADO ou MUTADO no título */
  function mudoDe(key) {
    var cor = txt(key.bgColor).toUpperCase(), selo = txt(key.badge).toUpperCase();
    return cor === '#DC2626' || selo === 'MUDO' || selo === 'MUTADO' || txt(key.title).toUpperCase().indexOf('MUTADO') >= 0;
  }

  /* ícone da tecla como máscara (tinge com a cor do texto); glifo embutido (.i-<nome>) só quando a tecla não traz o dela */
  function ic(url, cls) {
    var u = urlSegura(url), e;
    if (!u) { return ''; }
    e = esc(u);
    return '<i class="ic' + (cls ? ' ' + cls : '') + '" style="-webkit-mask-image:url(\'' + e + '\');mask-image:url(\'' + e + '\')"></i>';
  }
  function glifo(nome, cls, estilo) { return '<i class="ic i-' + nome + (cls ? ' ' + cls : '') + '"' + (estilo ? ' style="' + estilo + '"' : '') + '></i>'; }
  function icone(key, nome, cls) { return ic(key.icon, cls) || (nome ? glifo(nome, cls) : ''); }

  function prog(p) { return '<div class="prog track"><i class="fill" style="width:' + pct(p).toFixed(1) + '%"></i></div>'; }
  function tempos(key) {
    var a = txt(key.statTime), z = txt(key.statTotal);
    if (!a && !z) { return ''; }
    return '<div class="fx times t-s sec tn opt"><div class="grow">' + esc(a) + '</div><div class="nos">' + esc(z) + '</div></div>';
  }
  /* capa: a imagem do player, ou o degradê abstrato da casa (nunca uma capa real) */
  function capa(key) {
    var u = urlSegura(key.statImage);
    if (u) { return '<div class="cover" style="background-image:url(\'' + esc(u) + '\')"></div>'; }
    return '<div class="cover"><div class="sun"></div><div class="wv w1"></div><div class="wv w2"></div><div class="wv w3"></div></div>';
  }
  function rotulo(nome, estado, opt) {
    return '<div class="lb"><div class="t-m w6">' + nome + '</div>' +
      (estado ? '<div class="t-s sec est' + (opt ? ' opt' : '') + '">' + estado + '</div>' : '') + '</div>';
  }
  /* controle no celular: estreito (símbolo e nome centrados; apertado abaixo de 70 px) ou largo (símbolo à esquerda, nome ao
     lado). Tecla de perfil: larga só com 170 px e baixa (símbolo de 22 px) abaixo de 96 px de altura. */
  function formaCtl(r, c, tecla) {
    var f = '';
    if (!c.cel) { return tecla && r.w < 130 ? ' apertado' : ''; }
    if (r.w < 110 || (r.w < 148 && r.w >= 1.45 * r.h)) { f = ' estreito' + (r.w < 70 ? ' apertado' : ''); }
    else if (r.w >= 1.45 * r.h && (!tecla || r.w >= 170)) { f = ' largo'; }
    if (tecla && r.h < 96 && f !== ' largo') { f += ' baixa'; }
    return f;
  }

  /* Gráfico de 60 s: só a linha, neutra; a série entra da direita. Com referência, o trecho acima dela fica colorido
     (linha e área). O id do recorte sai do bloco, para o mesmo bloco desenhar sempre o mesmo HTML. */
  function grafico(id, vals, w, h, lo, hi, ref) {
    var n = vals.length, step, x0, pts = [], i, linha, area, s, ry, cl;
    if (n < 2 || w < 4 || h < 4) { return { svg: '', refY: null }; }
    function y(v) { var t = (v - lo) / (hi - lo); if (!isFinite(t)) { t = 0; } if (t < 0) { t = 0; } if (t > 1) { t = 1; } return (h - 2) - t * (h - 4); }
    step = w / (JANELA - 1); x0 = w - (n - 1) * step;
    if (x0 < 0) { x0 = 0; step = w / (n - 1); }
    for (i = 0; i < n; i++) { pts.push((x0 + i * step).toFixed(1) + ',' + y(vals[i]).toFixed(1)); }
    linha = pts.join(' ');
    s = '<svg class="chart" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '"><polyline class="ln" points="' + linha + '"/>';
    if (typeof ref === 'number' && isFinite(ref)) {
      area = x0.toFixed(1) + ',' + h + ' ' + linha + ' ' + w + ',' + h;
      ry = y(ref).toFixed(1); cl = 'cl-' + id;
      s += '<defs><clipPath id="' + cl + '"><rect x="-4" y="-4" width="' + (w + 8) + '" height="' + (Number(ry) + 4) + '"/></clipPath></defs>';
      s += '<line class="rf" x1="0" x2="' + w + '" y1="' + ry + '" y2="' + ry + '"/>';
      s += '<polygon class="arh" clip-path="url(#' + cl + ')" points="' + area + '"/>';
      s += '<polyline class="lnh" clip-path="url(#' + cl + ')" points="' + linha + '"/>';
    }
    return { svg: s + '</svg>', refY: ry === undefined ? null : Number(ry) };
  }

  /* ================= blocos ================= */
  /* Cada renderizador devolve { cls, tap, raio, html }. data-tap = o que o toque faz (o app.js lê): 'mic', 'surdo',
     'falar', 'focar', 'k' e o resto das teclas vão por keyDown/keyUp; 'prev', 'pause' e 'next' dentro do "agora" e da capa
     vão como action da mídia; 'vol' é o volume; 'face:<id>' leva a outra face. */
  var R = {};

  R.hora = function (b, r, c) {
    var q = quando(c.agora), fs, h, curta = r.w < 300, ls;
    if (c.face === 'mesa') {
      if (c.classe === 'tablet-deitado') {
        /* a hora sai do tamanho do bloco: com a barra do Safari (viewport mais baixo) ela encolhe em vez de cortar */
        fs = tam(Math.min(192, Math.floor((r.h - 32 - 47) / 0.86), Math.floor((r.w - 12) / 2.4)), 24);
        h = '<div class="hh t-xl" style="font-size:' + fs + 'px">' + q.hora + '</div><div class="hd t-l sec">' + q.data + '</div>';
      } else {
        fs = tam(Math.min(192, Math.floor((r.w - 12) / 2.4), Math.floor((r.h - (c.cel ? 55 : 82)) / 0.86)), 24);
        ls = -Math.round(fs / 48 * 10) / 10;
        h = '<div class="hh t-xl" style="font-size:' + fs + 'px;letter-spacing:' + ls + 'px">' + q.hora + '</div>' +
          '<div class="hd ' + (curta ? 't-m' : 't-l') + ' sec">' + (curta ? q.curta : q.data) + '</div>';
      }
    } else if (!c.cel) {
      /* tablet de 600 px (bloco de 93 px): a hora encolhe para caber com a data; acima disso, o tamanho da escala */
      ls = c.face === 'tocando' ? 1.05 : 0.95; fs = Math.floor((r.h - 32 - 25) / ls);
      h = '<div class="hh t-xl"' + (fs < (c.face === 'tocando' ? 46 : 72) ? ' style="font-size:' + tam(fs, 24) + 'px"' : '') + '>' + q.hora + '</div><div class="hd t-s sec">' + q.data + '</div>';
    } else if (r.w >= 3.6 * r.h) {
      /* faixa larga e baixa: hora e data na mesma linha */
      fs = tam(Math.min(56, Math.floor(r.h - 22)), 20);
      h = '<div class="fx-b"><div class="hh t-xl" style="font-size:' + fs + 'px">' + q.hora + '</div>' +
        '<div class="hd t-m sec ell" style="margin-left:14px">' + (r.w < 360 ? q.curta : q.data) + '</div></div>';
    } else {
      fs = tam(Math.min(56, Math.floor(r.h - 20 - 22), Math.floor((r.w - 12) / 2.5)), 20);
      h = '<div class="hh t-xl" style="font-size:' + fs + 'px">' + q.hora + '</div><div class="hd t-s sec">' + (curta ? q.curta : q.data) + '</div>';
    }
    /* celular em pé: a hora fica no alto do bloco, como na tela bloqueada; o ar vai para baixo da data */
    return { cls: 'hora', html: '<div class="in fx' + (c.face === 'mesa' && c.classe === 'celular-empe' ? ' alto' : '') + '"><div>' + h + '</div></div>' };
  };
  R.mic = function (b, r, c, key) {
    var mudo = mudoDe(key);
    return { cls: 'glass ctl g-discord' + formaCtl(r, c) + (mudo ? ' mute' : ''), tap: 'mic',
      html: icone(key) + rotulo(r.w < 140 ? 'Mic' : 'Microfone', mudo ? 'mudo' : 'aberto', !mudo) };
  };
  R.surdo = function (b, r, c, key) {
    var lig = key.active === true;
    return { cls: 'glass ctl g-discord' + formaCtl(r, c) + (lig ? ' lit' : ''), tap: 'surdo',
      html: icone(key) + rotulo('Surdo', lig ? 'ligado' : 'desligado', !lig) };
  };
  R.falar = function (b, r, c, key) {
    var lig = b.held === true || key.active === true;
    return { cls: 'glass ctl g-discord' + formaCtl(r, c) + (lig ? ' lit' : ''), tap: 'falar',
      html: icone(key) + rotulo('Falar', lig ? 'falando' : 'segure', !lig) };
  };
  R.focar = function (b, r, c, key) {
    return { cls: 'glass ctl g-discord' + formaCtl(r, c), tap: 'focar', html: icone(key) + rotulo('Discord', 'mostrar', true) };
  };
  /* tecla comum (um bloco de ação que não é de nenhum dos tipos acima): símbolo e título; acende como os controles */
  R.tecla = function (b, r, c, key) {
    var mudo = mudoDe(key), lig = key.active === true && !mudo;
    return { cls: 'glass ctl tecla' + formaCtl(r, c, true) + (lig ? ' lit' : '') + (mudo ? ' mute' : ''), tap: 'k',
      html: icone(key) + rotulo(T(key.title), '', true) };
  };

  /* MESA · "agora": um módulo só, como o "tocando agora" da Central de Controle */
  function zona(x, y, w, h, tap, dentro) {
    return '<div class="zona" data-tap="' + tap + '" style="left:' + px(x) + 'px;top:' + px(y) + 'px;width:' + px(w) + 'px;height:' + px(h) + 'px">' + dentro + '</div>';
  }
  function botaoCentral(key, extra, estilo) {
    var lig = key.active === true;
    return '<div class="key g-midia' + (lig ? ' lit' : '') + (extra ? ' ' + extra : '') + '"' + (estilo ? ' style="' + estilo + '"' : '') + '>' + glifo(lig ? 'pause' : 'play') + '</div>';
  }
  R.agora = function (b, r, c, key) {
    var pad, zonaH, zw, zy, cv, h, titulo = T(key.statBig), artista = T(key.statSub), p = key.statPercent;
    if (r.h < 150) { return agoraMini(r, c, key); }
    /* o médio (capa grande ao lado, zonas mais baixas) é do celular; no tablet a forma é sempre a do aprovado, que só
       encolhe a capa quando o bloco fica baixo (barra do navegador, tablet deitado de 600 px) */
    if (c.cel && r.h < 300) { return agoraMedio(r, c, key); }
    pad = 18; zonaH = r.h >= 330 ? 120 : 104; zw = Math.floor((r.w - 2 * pad) / 3);
    zy = r.h - 10 - zonaH; cv = Math.min(r.h >= 360 ? 124 : 112, zy - pad - 18 - 35);
    if (cv < 44) { cv = -16; } /* sem lugar para a capa: o título encosta na margem */
    h = '<div class="zona topo" data-tap="face:tocando" style="left:0;top:0;width:' + px(r.w) + 'px;height:' + px(zy - 2) + 'px">' +
      (cv > 0 ? '<div class="cv" style="left:' + pad + 'px;top:' + pad + 'px;width:' + cv + 'px;height:' + cv + 'px">' + capa(key) + '</div>' : '') +
      '<div class="tx fx" style="left:' + (pad + cv + 16) + 'px;right:' + pad + 'px;top:' + pad + 'px;height:' + Math.max(cv, 47) + 'px"><div class="grow">' +
      '<div class="t-m w6 ell">' + titulo + '</div><div class="t-s sec ell">' + artista + '</div></div></div>' +
      '<div class="pg" style="left:' + pad + 'px;right:' + pad + 'px;top:' + (pad + Math.max(cv, 47) + 18) + 'px">' + prog(p) + tempos(key) + '</div></div>';
    h += zona(pad, zy, zw, zonaH, 'prev', glifo('prev', 'solto')) +
      zona(pad + zw, zy, zw, zonaH, 'pause', botaoCentral(key)) +
      zona(pad + 2 * zw, zy, zw, zonaH, 'next', glifo('next', 'solto'));
    return { cls: 'glass agora', html: h };
  };
  /* "agora" de uma linha (celular): capa, título e artista levam ao tocando; tocar/pausar à direita, no polegar */
  function agoraMini(r, c, key) {
    var pad = c.cel ? 10 : 14, kk = Math.max(56, Math.min(64, r.h - 2 * pad)), cv = Math.min(72, r.h - 2 * pad), kz = kk + 2 * pad, tx = pad + cv + 12, h;
    h = '<div class="zona topo" data-tap="face:tocando" style="left:0;top:0;width:' + px(r.w - kz + pad) + 'px;height:' + px(r.h) + 'px">' +
      '<div class="cv" style="left:' + pad + 'px;top:' + Math.round((r.h - cv) / 2) + 'px;width:' + px(cv) + 'px;height:' + px(cv) + 'px">' + capa(key) + '</div>' +
      '<div class="tx" style="left:' + tx + 'px;right:' + (pad + 2) + 'px;top:' + Math.round((r.h - 47) / 2) + 'px">' +
      '<div class="t-m w6 ell">' + T(key.statBig) + '</div><div class="t-s sec ell">' + T(key.statSub) + '</div>' +
      '<div style="margin-top:7px">' + prog(key.statPercent) + '</div></div></div>' +
      '<div class="zona" data-tap="pause" style="left:' + px(r.w - kz) + 'px;top:0;width:' + px(kz) + 'px;height:' + px(r.h) + 'px">' +
      botaoCentral(key, 'mini', 'width:' + kk + 'px;height:' + kk + 'px;margin:' + (-kk / 2) + 'px 0 0 ' + (-kk / 2) + 'px') + '</div>';
    return { cls: 'glass agora', html: h };
  }
  /* "agora" baixo e largo (celular deitado baixo, na continuação): capa à esquerda, título e controles ao lado */
  function agoraMedio(r, c, key) {
    var pad = c.cel ? 12 : 18, cv = Math.min(220, r.h - 2 * pad), x0 = pad + cv + 16, wr = r.w - x0 - pad;
    var zonaH = Math.min(100, Math.floor(r.h * 0.42)), zy = r.h - pad - zonaH, zw = Math.floor(wr / 3), kk = Math.min(80, zonaH - 8), h;
    h = '<div class="zona topo" data-tap="face:tocando" style="left:0;top:0;width:' + px(r.w) + 'px;height:' + px(r.h) + 'px">' +
      '<div class="cv" style="left:' + pad + 'px;top:' + pad + 'px;width:' + px(cv) + 'px;height:' + px(cv) + 'px">' + capa(key) + '</div>' +
      '<div class="tx" style="left:' + x0 + 'px;right:' + pad + 'px;top:' + pad + 'px">' +
      '<div class="t-l w6 ell">' + T(key.statBig) + '</div><div class="t-m sec ell">' + T(key.statSub) + '</div>' +
      '<div style="margin-top:12px">' + prog(key.statPercent) + '</div>' + tempos(key) + '</div></div>';
    h += zona(x0, zy, zw, zonaH, 'prev', glifo('prev', 'solto')) +
      zona(x0 + zw, zy, zw, zonaH, 'pause', botaoCentral(key, '', 'width:' + px(kk) + 'px;height:' + px(kk) + 'px;margin:' + (-kk / 2) + 'px 0 0 ' + (-kk / 2) + 'px')) +
      zona(x0 + 2 * zw, zy, zw, zonaH, 'next', glifo('next', 'solto'));
    return { cls: 'glass agora', html: h };
  }

  /* TOCANDO */
  R.capa = function (b, r, c, key) {
    /* bloco alto (tablet em pé): a capa desce e fica na mesma linha de base da faixa, junto dos controles */
    var s = Math.min(r.w, r.h), x = Math.round((r.w - s) / 2), y = r.h > r.w * 1.15 ? r.h - s : Math.round((r.h - s) / 2);
    return { cls: 'capa', raio: 0, html: '<div class="capa-q" data-tap="pause" style="left:' + px(x) + 'px;top:' + px(y) + 'px;width:' + px(s) + 'px;height:' + px(s) + 'px">' + capa(key) + '</div>' };
  };
  R.prev = function (b, r, c, key) { return { cls: 'solto g-midia', tap: 'k', html: icone(key, 'prev') }; };
  R.next = function (b, r, c, key) { return { cls: 'solto g-midia', tap: 'k', html: icone(key, 'next') }; };
  R.pause = function (b, r, c, key) {
    var d, lig = key.active === true, nome = lig ? 'pause' : 'play';
    if (c.cel && r.w < 1.5 * r.h) {
      /* tecla 1x1 do celular: um círculo no meio do bloco (uma pílula em pé destoaria da cápsula deitada); a área de
         toque continua sendo o bloco inteiro */
      d = Math.min(r.w, r.h);
      return { cls: 'pausa-c', tap: 'k', raio: 0, html: '<div class="glass cap g-midia' + (lig ? ' lit' : '') + '" style="left:' +
        Math.round((r.w - d) / 2) + 'px;top:' + Math.round((r.h - d) / 2) + 'px;width:' + px(d) + 'px;height:' + px(d) + 'px;border-radius:' + Math.floor(d / 2) + 'px">' + icone(key, nome) + '</div>' };
    }
    return { cls: 'glass cap g-midia' + (lig ? ' lit' : ''), tap: 'k', raio: Math.floor(Math.min(r.w, r.h) / 2), html: icone(key, nome) };
  };
  R.faixa = function (b, r, c, key) {
    var titulo = T(key.statBig), artista = T(key.statSub);
    if (c.cel) {
      return { cls: 'faixa', html: '<div class="in"><div class="pe">' +
        '<div class="t-xl w6 ell">' + titulo + '</div>' +
        '<div class="t-m sec ell">' + artista + '</div>' +
        '<div style="margin-top:' + (r.h >= 100 ? 12 : 8) + 'px">' + prog(key.statPercent) + '</div>' + (r.h >= 100 ? tempos(key) : '') + '</div></div>' };
    }
    return { cls: 'faixa', html: '<div class="in"><div class="pe">' +
      '<div class="t-xl w6 ell">' + titulo + '</div>' +
      '<div class="t-l sec ell" style="margin-top:2px">' + artista + '</div>' +
      '<div style="margin-top:22px">' + prog(key.statPercent) + '</div>' + tempos(key) + '</div></div>' };
  };
  R.volume = function (b, r, c, key) {
    var v = typeof key.sliderValue === 'number' && isFinite(key.sliderValue) ? Math.round(pct(key.sliderValue)) : null;
    /* volume curto (celular): o número sairia em cima da borda do preenchimento; o nível fica só na barra */
    return { cls: 'glass vol' + (r.w < 220 ? ' curto' : ''), tap: 'vol',
      html: '<div class="vfill" style="width:' + (v === null ? 0 : v) + '%"></div>' +
        icone(key, 'volume', v !== null && v >= 15 ? 'sobre' : '') + (v === null ? '' : '<div class="vnum t-m tn' + (v > 80 ? ' sobre' : '') + '">' + v + ' %</div>') };
  };

  /* SISTEMA · Modular: quatro blocos grandes */
  function dadosGrande(b, key) {
    var k = b.k, a = txt(key.actionId), temp = /_temp$/.test(a), big = partes(k === 'ram' ? key.statHead : (key.statBig !== undefined && key.statBig !== null ? key.statBig : key.statValue));
    var valor = parseFloat(big.n.replace(',', '.')), hot = '', dir, rot = txt(key.statLabel) || (k === 'ram' ? 'RAM' : k === 'gpu' ? 'GPU' : 'CPU');
    var uso = txt(key.statHead);
    if (key.active === true) { hot = temp && isFinite(valor) && valor >= CRITICO ? ' crit' : ' hot'; }
    if (k === 'ram') { dir = txt(key.statBig) + (key.statSub ? ' ' + txt(key.statSub) : ''); }
    else if (temp) { dir = uso ? uso + ' de uso' : ''; }
    else { dir = uso; }
    return { rot: rot, num: big.n, uni: big.u, hot: hot, dir: dir, ser: numeros(key.statHistory), lo: temp ? T_MIN : 0, hi: temp ? T_MAX : Math.max(1, num(key.statHistoryMax, 100)),
      ref: hot && temp ? AVISO : null };
  }
  R.grande = function (b, r, c, key) {
    var g = dadosGrande(b, key), padH = c.cel ? 24 : 36, w = Math.max(10, r.w - padH), chH = Math.round(r.h * 0.40), alto = r.h >= 360, hot = g.hot, ser = g.ser;
    var icone0 = ic(key.icon, 'sm'), gr, extra = '', i, mn = 999, mx = -999, refLb = '', estreito = r.w < 200, dir = g.dir, cab, frac, livre, id = 'g-' + idSeguro(c.face) + '-' + idSeguro(b.id);
    /* tablet: o gráfico nunca sobe por cima do número (bloco 2x2 do tablet em pé estreito, 150 px de altura); se sobrarem
       menos de 40 px embaixo do texto, o bloco usa a forma baixa (gráfico à direita do número) */
    livre = c.cel ? 999 : r.h - 32 - (22 + 16 + 68 + (hot ? 26 : 0) + (estreito ? 20 : 0) + (alto && !hot ? 26 : 0)) - 6;
    if (r.h < 130 || livre < 40) {
      /* bloco baixo (celular): rótulo em cima, número embaixo, o gráfico na metade direita; quente e estreito: "quente"
         sobe para o cabeçalho e o gráfico fica com 35 %, para não bater no número */
      cab = hot && r.w < 260; frac = cab ? 0.35 : 0.45;
      chH = Math.max(0, r.h - (c.cel ? 54 : 70)); gr = grafico(id, ser, Math.round(w * frac), chH, g.lo, g.hi, g.ref);
      return { cls: 'glass big' + (hot ? ' quente' : ''), html: '<div class="in"><div class="hd fx t-s sec">' + icone0 + '<div class="grow">' + T(g.rot) +
        (cab ? ' · <span class="w6' + hot + '">quente</span>' : '') + '</div>' +
        (r.w >= 230 && !cab && dir ? '<div class="nos tn">' + esc(dir) + '</div>' : '') + '</div>' +
        '<div class="pe fx-b"' + (c.cel ? '' : ' style="bottom:2px"') + '>' + '<span class="num t-l' + hot + '">' + esc(g.num) + '</span><span class="unit t-s' + (hot || ' sec') + '">' + esc(g.uni) + '</span>' +
        (hot && !cab ? '<span class="t-s w6' + hot + '" style="margin-left:8px">quente</span>' : '') + '</div>' +
        '<div class="ch" style="left:auto;width:' + Math.round(w * frac) + 'px;height:' + chH + 'px;bottom:2px">' + gr.svg + '</div></div>' };
    }
    if (c.cel) {
      /* celular: o gráfico fica com a altura que sobra embaixo do texto (nunca por cima dele); quente e estreito dispensa a
         linha do uso, e a referência fica só no tracejado */
      if (estreito && hot) { estreito = false; dir = ''; }
      chH = Math.min(chH, r.h - 20 - (20 + 10 + 42 + (estreito ? 17 : 0) + (hot ? 23 : 0)) - 10);
    }
    if (!c.cel) { chH = Math.min(chH, livre); }
    chH = Math.max(0, chH);
    gr = grafico(id, ser, w, chH, g.lo, g.hi, g.ref);
    if (hot) {
      extra = '<div class="t-s w6' + hot + '" style="margin-top:6px">quente' + (g.ref !== null && r.w >= 220 ? ' · acima de ' + AVISO + ' °C' : '') + '</div>';
      refLb = c.cel || gr.refY === null ? '' : '<div class="t-s' + hot + '" style="position:absolute;left:0;top:' + Math.round(gr.refY - 22) + 'px">' + (r.w >= 220 ? 'limite ' : '') + AVISO + ' °C</div>';
    } else if (alto && ser.length) {
      for (i = 0; i < ser.length; i++) { if (ser[i] < mn) { mn = ser[i]; } if (ser[i] > mx) { mx = ser[i]; } }
      extra = '<div class="t-s sec tn opt" style="margin-top:6px">mín ' + Math.round(mn) + ' · máx ' + Math.round(mx) + ' em 60 s</div>';
    }
    if (estreito && dir) { extra = '<div class="t-s sec tn">' + esc(dir) + '</div>' + extra; }
    return { cls: 'glass big' + (hot ? ' quente' : ''), html: '<div class="in"><div class="hd fx t-s sec">' + icone0 + '<div class="grow">' + T(g.rot) + '</div>' +
      (estreito || !dir ? '' : '<div class="nos tn">' + esc(dir) + '</div>') + '</div>' +
      '<div class="fx-b" style="margin-top:' + (c.cel ? 10 : 16) + 'px"><span class="num t-xl' + hot + '">' + esc(g.num) + '</span><span class="unit t-m' + (hot || ' sec') + '">' + esc(g.uni) + '</span></div>' + extra +
      (gr.svg ? '<div class="ch" style="height:' + chH + 'px">' + gr.svg + refLb + '</div>' : '') + '</div>' };
  };

  /* um número com a unidade: "61%" -> 61 e %; o que não é número vai inteiro, sem unidade */
  function numeroUnidade(v, grande) {
    var p = partes(v);
    return '<span class="num ' + (grande ? 't-l' : 't-m tn') + '">' + esc(p.n) + '</span>' + (p.u ? '<span class="unit t-s sec">' + esc(p.u) + '</span>' : '');
  }
  /* Claude (ai:claude): as janelas de uso, uma barra por linha; quantas cabem depende da altura */
  R.grandeIa = function (b, r, c, key) {
    var rows = linhas(key), cap, i, h = '', cab, alta = !c.cel && r.h >= 300;
    cab = '<div class="hd fx t-s sec">' + ic(key.icon, 'sm') + '<div class="grow ell">' + (T(key.statLabel) || 'Claude') + '</div>' + (r.w >= 230 ? '<div class="nos">uso do plano</div>' : '') + '</div>';
    function linha(x, sub) {
      return '<div class="fx-b"><div class="grow t-s sec ell">' + esc(x.k) + '</div>' + numeroUnidade(x.v, true) + '</div>' +
        '<div class="bars"><i class="track"><b class="fill" style="width:' + x.pct + '%"></b></i></div>' +
        (sub && x.sub ? '<div class="t-s sec ell" style="margin-top:8px">' + esc(x.sub) + '</div>' : '');
    }
    function curta(x) {
      return '<div class="fx" style="height:22px"><div class="nos t-s sec ell" style="width:58px">' + esc(x.k) + '</div>' +
        '<div class="grow bars" style="margin:0"><i class="track" style="margin-top:0"><b class="fill" style="width:' + x.pct + '%"></b></i></div>' +
        '<div class="nos t-m tn" style="width:46px;text-align:right">' + esc(partes(x.v).n + (partes(x.v).u ? ' ' + partes(x.v).u : '')) + '</div></div>';
    }
    if (c.cel && r.h < 100) {
      /* muito baixo: as duas primeiras medidas lado a lado, só o nome e o número */
      for (i = 0; i < Math.min(2, rows.length); i++) { h += '<div class="grow"><div class="t-s sec ell">' + esc(rows[i].k) + '</div><div class="fx-b">' + numeroUnidade(rows[i].v, false) + '</div></div>'; }
      return { cls: 'glass big ia', html: '<div class="in">' + cab + '<div class="pe fx">' + h + '</div></div>' };
    }
    if (c.cel && r.h < 130) {
      /* baixo: uma linha por medida (rótulo, barra e número) */
      for (i = 0; i < Math.min(2, rows.length); i++) { h += (i ? '<div style="height:6px"></div>' : '') + curta(rows[i]); }
      return { cls: 'glass big ia', html: '<div class="in">' + cab + '<div class="pe">' + h + '</div></div>' };
    }
    cap = alta ? 3 : (r.h >= 250 ? 3 : 2);
    rows = rows.slice(0, cap);
    for (i = 0; i < rows.length; i++) {
      h += (i ? (alta ? '<div class="rule"></div>' : '<div style="height:' + (r.h >= 200 ? 18 : 10) + 'px"></div>') : '') + '<div class="medida">' + linha(rows[i], alta) + '</div>';
    }
    return { cls: 'glass big ia', html: '<div class="in">' + cab + '<div class="lista' + (alta ? ' alta' : '') + '">' + h + '</div></div>' };
  };

  /* A lista dos terminais do Claude Code, na Sistema (claude:summary) e no Contexto (a parte sessoes). Cada item é
     { t: nome, s: o que faz, v: o texto à direita (estado), d: o tempo (opcional), on: aceso }; `extra` é quantos o servidor
     não mandou. Quem precisa de você vem primeiro; o que não cabe vira "+N" na última linha. */
  function listaSessoes(itens, resumo, icone, r, c, extra) {
    var lista = itens, topo = c.cel ? 30 : 34, util = r.h - 2 - (c.cel ? 20 : 32) - topo, duas, rowH, total, resto, i, s, h;
    if (!lista.length) { lista = [{ t: '', s: '', v: '', d: '', on: false }]; }
    duas = util >= lista.length * 58;
    rowH = Math.max(1, Math.min(duas ? 70 : 46, Math.floor(util / lista.length)));
    total = lista.length + Math.max(0, extra);
    if (rowH < 30) { lista = lista.slice(0, Math.max(1, Math.floor(util / 30))); rowH = Math.max(1, Math.min(46, Math.floor(util / lista.length))); }
    resto = total - lista.length; /* o que não coube aparece como "+N" na última linha */
    if (r.w < 200) { resumo = ''; } /* estreito: só o nome */
    h = '<div class="in"><div class="hd fx t-s sec">' + icone + '<div class="grow ell">Claude Code</div>' + (resumo ? '<div class="nos ell" style="margin-left:8px;max-width:60%">' + esc(resumo) + '</div>' : '') + '</div>';
    h += '<div style="position:absolute;left:0;right:0;top:' + topo + 'px;bottom:0">';
    for (i = 0; i < lista.length; i++) {
      s = lista[i];
      h += '<div class="r" style="height:' + rowH + 'px">' + (i ? '<div class="rule" style="height:1px;margin-left:18px"></div>' : '');
      if (duas) {
        h += '<div class="fx" style="padding-top:' + (i ? 10 : 6) + 'px"><div class="dot nos ' + (s.on ? 'on' : 'off') + '"></div><div class="grow t-m w6 ell">' + esc(s.t) + '</div></div>' +
          '<div class="fx t-s sec" style="margin-left:18px"><div class="grow ell">' + esc(s.s) + '</div><div class="nos tn' + (i === lista.length - 1 && resto ? '' : ' opt') + '" style="margin-left:10px">' + (i === lista.length - 1 && resto ? '+' + resto + ' · ' : '') + esc(s.d || s.v) + '</div></div>';
      } else {
        h += '<div class="fx" style="height:' + (rowH - (i ? 1 : 0)) + 'px"><div class="dot nos ' + (s.on ? 'on' : 'off') + '"></div><div class="grow t-m w6 ell">' + esc(s.t) + '</div>' +
          (i === lista.length - 1 && resto ? '<div class="nos t-s sec tn" style="margin-left:10px">+' + resto + '</div>'
            : (r.w < 300 || !(s.v || s.d) ? '' : '<div class="nos t-s sec tn" style="margin-left:12px">' + esc(s.v) + (s.d && r.w >= 340 ? '<span class="opt">' + (s.v ? ' · ' : '') + esc(s.d) + '</span>' : '') + '</div>')) + '</div>';
      }
      h += '</div>';
    }
    h += '</div></div>';
    return { cls: 'glass ses', html: h };
  }
  /* SISTEMA · sessões do Claude Code (claude:summary): a lista dos terminais, quem precisa de você primeiro */
  R.sessoes = function (b, r, c, key) {
    var rows = linhas(key), itens = [], i;
    for (i = 0; i < rows.length; i++) { itens.push({ t: rows[i].k, s: rows[i].sub, v: rows[i].v, d: '', on: rows[i].pct >= 100 }); }
    return listaSessoes(itens, txt(key.statHead), ic(key.icon, 'sm'), r, c, 0);
  };

  /* ================= CONTEXTO (context:auto) =================
     O bloco tem lugar e tamanho fixos na face; por dentro ele desenha as partes que o servidor mandou (ctx.partes, em ordem
     de prioridade), cada uma numa caixa data-part. O lugar de cada parte sai do motor (layout.js, encaixarContexto), que
     chega pelo ctx.layout: este arquivo não carrega o motor. Cada parte lê os dados dela, no formato do contrato:
       pedido    { sessao, ferramenta }
       sessao    { nome, estado, atividade, minutos, prontas }
       sessoes   { lista: [{ nome, estado, atividade, minutos }], total, contagem: { trabalhando, esperando, prontas } }
       sala      { nome, pessoas: [{ nome, eu, falando, mudo, surdo }], total }
       mic       { mudo }
       cpuAlerta { rotulo, temp, uso, historico, limite, alvo }
     O desenho de cada uma vem da prévia aprovada; a forma (curta, larga, alta) sai do retângulo da caixa. O ícone é um glifo
     embutido (.i-claude, .i-sala, .i-cpu, .i-mic, .i-mic-off), nunca um arquivo. */
  var PARTES = { pedido: 1, sessao: 1, sessoes: 1, sala: 1, mic: 1, cpuAlerta: 1 };
  var ALVO_FACE = /^face:(mesa|tocando|sistema)$/;
  var P = {};

  /* 4 min, 59 min, 1 h 05, 2 h; menos de um minuto é "agora" */
  function dur(m) {
    var n, h;
    if (typeof m !== 'number' || !isFinite(m) || m < 0) { return ''; }
    n = Math.floor(m);
    if (n < 1) { return 'agora'; }
    if (n < 60) { return n + ' min'; }
    h = Math.floor(n / 60);
    return h + ' h' + (n % 60 ? ' ' + pad2(n % 60) : '');
  }
  /* o estado de uma sessão como o servidor o manda (working, waiting, done, idle), com os nomes em português também */
  function estadoSessao(e) {
    var v = txt(e).toLowerCase();
    if (v === 'working' || v === 'trabalhando') { return { on: true, palavra: 'trabalhando' }; }
    if (v === 'waiting' || v === 'esperando') { return { on: true, palavra: 'esperando' }; }
    if (v === 'done' || v === 'pronta' || v === 'pronto') { return { on: false, palavra: 'pronta' }; }
    if (v === 'idle' || v === 'livre') { return { on: false, palavra: 'livre' }; }
    return { on: false, palavra: '' };
  }
  function nPlural(n, um, varios) { return n + ' ' + (n === 1 ? um : varios); }
  function contagem(p) { return Math.max(0, Math.floor(num(p, 0))); }

  /* A sessão ativa do calmo da Mesa, como um widget (sem lista) */
  P.sessao = function (b, r, c, p, vaga) {
    var e = estadoSessao(p.estado), pr = contagem(p.prontas), min = dur(p.minutos), quando = e.palavra + (e.palavra && min ? ' · ' : '') + min;
    var curta = vaga === 'sessaoCurta' || (vaga !== 'sessao' && r.h < 150), cab;
    cab = '<div class="fx t-s sec">' + glifo('claude', 'sm') + '<div class="grow ell">Claude Code</div>' + (pr && (!curta || r.w >= 200) ? '<div class="nos">' + nPlural(pr, 'pronta', 'prontas') + '</div>' : '') + '</div>';
    if (curta) {
      /* a sessão ativa em meia altura: o nome e o que faz */
      return { cls: 'glass ses1', html: '<div class="in">' + cab + '<div class="pe"><div class="t-m w6 ell">' + T(p.nome) + '</div>' +
        '<div class="fx t-s sec"><div class="dot ' + (e.on ? 'on' : 'off') + ' nos"></div><div class="grow ell">' + T(p.atividade || e.palavra) + (r.w < 240 || !min ? '' : ' · ' + esc(min)) + '</div></div></div></div>' };
    }
    return { cls: 'glass ses1', html: '<div class="in">' + cab + '<div class="pe"><div class="fx t-s sec"><div class="dot ' + (e.on ? 'on' : 'off') + ' nos"></div>' + esc(quando) + '</div>' +
      '<div class="t-l w5 ell" style="margin-top:6px">' + T(p.nome) + '</div><div class="t-m sec ell" style="margin-top:4px">' + T(p.atividade) + '</div></div></div>' };
  };

  /* A lista das sessões (a Sistema calma); o que o servidor tirou da lista (o pedido) entra no resumo como "esperando" */
  P.sessoes = function (b, r, c, p) {
    var lista = Array.isArray(p.lista) ? p.lista : [], itens = [], i, x, e, n = obj(p.contagem), pecas = [], resumo;
    for (i = 0; i < lista.length; i++) {
      x = lista[i];
      if (x && typeof x === 'object') { e = estadoSessao(x.estado); itens.push({ t: txt(x.nome), s: txt(x.atividade), v: e.palavra, d: dur(x.minutos), on: e.on }); }
    }
    if (contagem(n.trabalhando)) { pecas.push(r.w >= 400 ? contagem(n.trabalhando) + ' trabalhando' : nPlural(contagem(n.trabalhando), 'ativa', 'ativas')); }
    if (contagem(n.esperando)) { pecas.push(contagem(n.esperando) + ' esperando'); }
    if (contagem(n.prontas)) { pecas.push(nPlural(contagem(n.prontas), 'pronta', 'prontas')); }
    resumo = r.w < 300 ? (pecas[0] || '') : pecas.join(' · ');
    return listaSessoes(itens, resumo, glifo('claude', 'sm'), r, c, contagem(p.total) - itens.length);
  };

  /* Sala de voz: o vivo (quem fala) em cima, o fixo (nome da sala) embaixo */
  function avatar(p, tam, nome, slot) {
    var ini = p.chip ? txt(p.nome) : txt(p.nome).charAt(0).toUpperCase();
    var h = '<div class="av t-m' + (p.falando ? ' talk' : '') + '" style="width:' + tam + 'px;height:' + tam + 'px;line-height:' + (tam - 2) + 'px">' + esc(ini) +
      (p.mudo ? '<span class="bdg">' + glifo('mic-off') + '</span>' : '') + '</div>';
    if (!nome) { return h; }
    return '<div class="nos" style="width:' + slot + 'px;text-align:center"><div style="display:inline-block">' + h + '</div>' +
      '<div class="t-s ' + (p.falando ? 'w6' : 'sec') + ' ell" style="margin-top:6px">' + (p.chip ? '' : T(p.nome)) + '</div></div>';
  }
  /* as pessoas que cabem em n lugares; o que passa vira um avatar "+N" no último */
  function visiveis(pessoas, total, n) {
    var out = [], i;
    n = Math.max(1, Math.floor(n));
    if (pessoas.length <= n && total <= pessoas.length) { return pessoas.slice(); }
    if (n < 2) { return pessoas.slice(0, 1); }
    for (i = 0; i < n - 1 && i < pessoas.length; i++) { out.push(pessoas[i]); }
    out.push({ nome: '+' + Math.max(1, total - out.length), chip: true });
    return out;
  }
  function pessoasDe(p) {
    var a = Array.isArray(p.pessoas) ? p.pessoas : [], out = [], i, x;
    for (i = 0; i < a.length; i++) {
      x = a[i];
      if (x && typeof x === 'object') { out.push({ nome: txt(x.nome), eu: x.eu === true, falando: x.falando === true, mudo: x.mudo === true, surdo: x.surdo === true }); }
    }
    return out;
  }
  function espalhar(avs) { return '<div class="grow fx" style="-webkit-justify-content:space-between;justify-content:space-between">' + avs + '</div>'; }
  P.sala = function (b, r, c, p) {
    var pessoas = pessoasDe(p), total = Math.max(contagem(p.total), pessoas.length), sala = txt(p.nome), quem = null, i, ps, h = '', av, col, fatia, folga = c.grade.folga === true;
    var disc = glifo('sala', 'sm');
    for (i = 0; i < pessoas.length; i++) { if (pessoas[i].falando && (!quem || quem.eu)) { quem = pessoas[i]; } }
    var fala = quem ? quem.nome + ' falando' : (sala || 'Sala de voz');
    var contaSala = (quem && sala ? sala + ' · ' : '') + total + ' na sala', conta = total + ' na sala', um = quem || pessoas[0];
    if (!pessoas.length) {
      h = '<div class="in fx"><div class="grow"><div class="t-m w6 ell">' + esc(fala) + '</div><div class="fx t-s sec" style="margin-top:2px">' + disc + '<div class="ell">' + esc(conta) + '</div></div></div></div>';
    } else if (r.h < 120 && r.w >= 280) {
      /* faixa baixa (celular): nome da sala à esquerda, avatares sem nome à direita */
      col = folga ? (r.w >= 360 ? 164 : 150) : (r.w >= 340 ? 136 : 126);
      ps = visiveis(pessoas, total, Math.floor((r.w - 24 - col) / 38));
      av = Math.max(30, Math.min(40, Math.floor((r.w - 24 - col) / ps.length) - 8));
      for (i = 0; i < ps.length; i++) { h += avatar(ps[i], av, false); }
      h = '<div class="in fx"><div class="nos" style="width:' + col + 'px"><div class="t-m w6 ell">' + esc(fala) + '</div>' +
        '<div class="fx t-s sec" style="margin-top:2px">' + disc + '<div class="ell">' + esc(contaSala) + '</div></div></div>' + espalhar(h) + '</div>';
    } else if (c.cel && r.w >= 300 && r.w < 470 && r.h >= 124) {
      /* celular, sala alta: quem fala em cima, os avatares com nome embaixo */
      ps = visiveis(pessoas, total, Math.floor((r.w - 24) / 52));
      fatia = Math.floor((r.w - 24) / ps.length);
      for (i = 0; i < ps.length; i++) { h += avatar(ps[i], 44, true, Math.min(64, fatia)); }
      h = '<div class="in"><div class="t-m w6 ell">' + esc(fala) + '</div><div class="fx t-s sec" style="margin-top:2px">' + disc + '<div class="ell">' + esc(contaSala) + '</div></div>' +
        '<div class="fx pe" style="-webkit-justify-content:space-between;justify-content:space-between">' + h + '</div></div>';
    } else if (r.h < 120 && r.w < (folga ? 200 : 170)) {
      /* bem estreito (ou estreito com a escala maior do celular deitado): sem avatar; quem fala e a sala */
      h = '<div class="in fx"><div class="grow"><div class="t-m w6 ell">' + esc(fala) + '</div><div class="fx t-s sec" style="margin-top:2px">' + disc + '<div class="ell">' + esc(conta) + '</div></div></div></div>';
    } else if (r.h < 120) {
      h = '<div class="in fx">' + avatar(um, r.w < 200 ? 34 : 40, false) +
        '<div class="grow" style="margin-left:' + (r.w < 200 ? 8 : 10) + 'px"><div class="t-m w6 ell">' + esc(fala) + '</div><div class="t-s sec ell">' + esc(conta) + '</div></div></div>';
    } else if (r.w >= 400) {
      /* os avatares dividem o que sobra ao lado do nome (de 400 a 560 px eles encolhem em vez de sair do bloco) */
      col = r.w >= 560 ? 210 : 172;
      ps = visiveis(pessoas, total, Math.floor((r.w - 36 - col) / 48));
      fatia = Math.min(64, Math.floor((r.w - 36 - col) / ps.length));
      for (i = 0; i < ps.length; i++) { h += avatar(ps[i], Math.max(24, Math.min(50, fatia - 8)), true, fatia); }
      h = '<div class="in fx"><div class="nos" style="width:' + col + 'px"><div class="t-m w6 ell">' + esc(fala) + '</div>' +
        '<div class="fx t-s sec" style="margin-top:3px">' + disc + '<div class="ell">' + esc(contaSala) + '</div></div></div>' + espalhar(h) + '</div>';
    } else if (r.w >= 240) {
      ps = visiveis(pessoas, total, Math.floor((r.w - 36) / 48));
      fatia = Math.floor((r.w - 36) / ps.length);
      for (i = 0; i < ps.length; i++) { h += '<div class="nos" style="width:' + fatia + 'px">' + avatar(ps[i], 40, false) + '</div>'; }
      h = '<div class="in"><div class="t-m w6 ell">' + esc(fala) + '</div>' + (r.h >= 150 ? '<div class="t-s sec ell">' + esc(contaSala) + '</div>' : '') +
        '<div class="fx pe" style="bottom:4px">' + h + '</div></div>';
    } else {
      h = '<div class="in">' + avatar(um, 44, false) + '<div class="pe"><div class="t-m w6 ell">' + esc(fala) + '</div><div class="t-s sec ell">' + esc(conta) + '</div></div></div>';
    }
    return { cls: 'glass sala', html: h };
  };

  /* Pedido do Claude: o fato ("pede permissão") é a 1ª linha, na cor de alerta; a sessão vem depois */
  P.pedido = function (b, r, c, p) {
    var sessao = T(p.sessao), ferr = T(p.ferramenta), h;
    if (r.w < 260 && r.h < 150) {
      /* estreito e baixo: o fato numa linha; o Claude vira o símbolo pequeno da 2ª linha */
      h = '<div class="in fx"' + (r.h < 80 ? ' style="top:6px;bottom:6px"' : '') + '><div class="grow"><div class="t-m w6 al ell">Pede permissão</div>' +
        '<div class="fx t-s sec">' + glifo('claude', 'sm al') + '<div class="ell">' + (ferr || sessao) + '</div></div></div></div>';
    } else if (r.w < 200) {
      h = '<div class="in">' + glifo('claude', 'big al') +
        '<div class="pe"><div class="t-m w6 al" style="white-space:normal">Pede permissão</div><div class="t-s ell">' + (ferr || sessao) + '</div></div></div>';
    } else if (r.h >= 150) {
      h = '<div class="in">' + glifo('claude', 'big al') +
        (r.w >= 560 ? '<div class="t-s sec" style="position:absolute;right:0;top:4px">toque para abrir</div>' : '') +
        '<div class="pe">' +
        (r.w >= 400 ? '<div class="t-m w6 al ell">Pede permissão' + (ferr ? ' para usar o ' + ferr : '') + '</div><div class="t-s sec ell">' + sessao + '</div>'
          : '<div class="t-m w6 al ell">Pede permissão</div>' + (ferr ? '<div class="t-s ell">' + ferr + '</div>' : '') + '<div class="t-s sec ell">' + sessao + '</div>') +
        '</div></div>';
    } else {
      h = '<div class="in fx">' + glifo('claude', 'big al nos', 'margin-right:' + (r.w < 200 ? 10 : 14) + 'px') +
        '<div class="grow"><div class="t-m w6 al ell">' + (r.w >= 400 && ferr ? 'Pede permissão · ' + ferr : 'Pede permissão') + '</div>' +
        '<div class="t-s sec ell">' + (r.w >= 400 || !ferr ? '' : ferr + ' · ') + sessao + '</div></div></div>';
    }
    return { cls: 'glass lit ped', html: h };
  };

  /* O microfone como parte (a Tocando em chamada): o toque liga e desliga o mudo, pelo servidor */
  P.mic = function (b, r, c, p) {
    var mudo = p.mudo === true;
    return { cls: 'glass ctl g-discord' + formaCtl(r, c) + (mudo ? ' mute' : ''),
      html: glifo(mudo ? 'mic-off' : 'mic') + rotulo(r.w < 140 ? 'Mic' : 'Microfone', mudo ? 'mudo' : 'aberto', !mudo) };
  };

  /* CPU (ou GPU) quente: número, a palavra "quente" e o gráfico com a linha do limite; o toque leva à Sistema */
  P.cpuAlerta = function (b, r, c, p, vaga, id) {
    var t = typeof p.temp === 'number' && isFinite(p.temp) ? Math.round(p.temp) : null, rot = T(p.rotulo) || 'CPU', lim = num(p.limite, AVISO), uso = typeof p.uso === 'number' && isFinite(p.uso) ? Math.round(p.uso) : null;
    var hot = t !== null && t >= CRITICO ? ' crit' : ' hot', num0 = t === null ? '--' : String(t), ser = numeros(p.historico), chW, chH, g, h, acima = 'quente · acima de ' + Math.round(lim) + ' °C';
    if (r.w < 240 && r.h < 110 && r.w >= 100) {
      /* 1x1 baixo (tablet deitado de 600 px): três linhas em fluxo, sem nada absoluto por cima */
      h = '<div class="in" style="top:8px;bottom:8px;left:14px;right:8px"><div class="t-s sec">' + rot + '</div>' +
        '<div class="fx-b"><span class="num t-l' + hot + '">' + num0 + '</span><span class="unit t-s' + hot + '">°C</span></div>' +
        '<div class="t-s w6' + hot + '">quente</div></div>';
    } else if (r.w < 240) {
      h = '<div class="in"' + (r.w < 70 ? ' style="left:4px;right:4px"' : r.w < 90 ? ' style="left:8px;right:8px"' : '') + '><div class="t-s sec">' + rot + '</div>' +
        '<div class="fx-b"><span class="num t-l' + hot + '">' + num0 + '</span><span class="unit t-s' + hot + '">°C</span></div>' +
        '<div class="pe t-s w6' + hot + '">quente</div></div>';
    } else if (r.h < 110) {
      /* faixa baixa: número e "quente" à esquerda, o gráfico à direita */
      chW = Math.max(0, Math.min(170, r.w - 24 - 170)); chH = Math.max(0, r.h - 30);
      g = grafico(id, ser, chW, chH, T_MIN, T_MAX, lim);
      h = '<div class="in fx"><div class="nos"><div class="fx-b"><span class="num t-l' + hot + '">' + num0 + '</span><span class="unit t-s' + hot + '">°C</span>' +
        '<span class="t-s sec" style="margin-left:8px">' + rot + '</span></div><div class="t-s w6' + hot + '">' + acima + '</div></div>' +
        '<div class="grow"></div><div class="nos" style="position:relative;width:' + chW + 'px;height:' + chH + 'px;margin-top:6px">' + g.svg + '</div></div>';
    } else {
      chW = Math.max(0, Math.min(280, r.w - 36 - 210)); chH = r.h >= 170 ? 84 : 72;
      g = grafico(id, ser, chW, chH, T_MIN, T_MAX, lim);
      h = '<div class="in"><div class="fx t-s sec">' + glifo('cpu', 'sm') + rot + (r.w >= 560 && uso !== null ? ' · ' + uso + ' % de uso' : '') + '</div>' +
        '<div class="pe"><div class="fx-b"><span class="num t-l' + hot + '">' + num0 + '</span><span class="unit t-m' + hot + '">°C</span></div>' +
        '<div class="t-s w6' + hot + '" style="margin-top:2px">' + acima + '</div></div>' +
        '<div style="position:absolute;right:0;bottom:2px;width:' + chW + 'px;height:' + chH + 'px">' + g.svg +
        (g.refY === null ? '' : '<div class="t-s' + hot + '" style="position:absolute;left:0;top:' + Math.round(g.refY - 22) + 'px">' + Math.round(lim) + '°</div>') + '</div></div>';
    }
    return { cls: 'glass cpual quente', html: h };
  };

  var ROTULO_PARTE = { pedido: 'Pede permissão', sessoes: 'Claude Code', mic: 'Microfone' };
  function nomeDaParte(tipo, p) {
    if (tipo === 'sessao') { return txt(p.nome); }
    if (tipo === 'sala') { return txt(p.nome) || 'Sala de voz'; }
    if (tipo === 'cpuAlerta') { return txt(p.rotulo) || 'CPU'; }
    return ROTULO_PARTE[tipo] || '';
  }
  /* o motor serve se der o que o Contexto precisa: encaixarContexto, retangulo e raio, e uma grade medida */
  function motorDe(c) {
    var L = c.layout, g = c.grade;
    if (!L || typeof L.encaixarContexto !== 'function' || typeof L.retangulo !== 'function' || typeof L.raio !== 'function') { return null; }
    if (typeof g.cw !== 'number' || typeof g.ch !== 'number' || typeof g.gap !== 'number' || typeof g.ox !== 'number' || typeof g.oy !== 'number') { return null; }
    return L;
  }
  /* O Contexto: um bloco sem vidro de tamanho fixo que desenha as próprias partes, cada uma no vidro dela */
  R.contexto = function (b, r, c, key) {
    var cx = obj(key.ctx), lista = Array.isArray(cx.partes) ? cx.partes : [], L = motorDe(c), tipos = [], porTipo = {}, i, p, vagas, v, rr, o, h = '', tap, estado;
    if (!L || num(b.c, null) === null || num(b.r, null) === null || num(b.w, null) === null || num(b.h, null) === null) { return { cls: 'ctx', html: '' }; }
    for (i = 0; i < lista.length; i++) {
      p = lista[i];
      if (p && typeof p === 'object' && typeof p.tipo === 'string' && own(PARTES, p.tipo) && !own(porTipo, p.tipo)) { porTipo[p.tipo] = p; tipos.push(p.tipo); }
    }
    estado = cx.estado === 'alerta' || cx.estado === 'chamada' ? cx.estado : 'calmo';
    vagas = L.encaixarContexto({ face: c.face, estado: estado, tema: c.tema, cel: c.cel }, b, c.grade, tipos);
    for (i = 0; i < vagas.length; i++) {
      v = vagas[i]; p = porTipo[v.tipo];
      rr = L.retangulo(c.grade, { c: b.c + v.c, r: b.r + v.r, w: v.w, h: v.h });
      o = P[v.tipo]({ id: b.id }, { w: rr.w, h: rr.h }, c, p, v.vaga, 'c-' + idSeguro(c.face) + '-' + idSeguro(b.id) + '-' + v.tipo);
      /* a parte que leva a outra face (alvo face:sistema) é navegação do aparelho; as outras vão ao servidor pelo keyDown/keyUp com part */
      tap = typeof p.alvo === 'string' && ALVO_FACE.test(p.alvo) ? p.alvo : 'part:' + v.tipo;
      h += '<div class="blk ' + o.cls + '" data-part="' + v.tipo + '" data-tap="' + tap + '" role="button" aria-label="' + esc(nomeDaParte(v.tipo, p)) + '" style="left:' + px(rr.x - num(r.x, 0)) +
        'px;top:' + px(rr.y - num(r.y, 0)) + 'px;width:' + px(rr.w) + 'px;height:' + px(rr.h) + 'px;border-radius:' + px(L.raio(rr.w, rr.h)) + 'px">' + o.html + '</div>';
    }
    return { cls: 'ctx', html: h };
  };

  /* o esqueleto de vidro: o nó do bloco com um miolo vazio. Nada do bloco, do retângulo nem do ctx entra no desenho, então
     nenhum valor estranho (null, NaN, tipo como 'constructor') chega ao HTML */
  function esqueleto() {
    return { cls: 'glass', html: '<div class="in"></div>' };
  }

  /* ================= entrada ================= */
  function rectDe(rect) {
    var r = obj(rect);
    return { x: num(r.x, 0), y: num(r.y, 0), w: Math.max(0, num(r.w, 0)), h: Math.max(0, num(r.h, 0)) };
  }
  function ctxDe(ctx) {
    var c = obj(ctx);
    return { face: own(FACES, c.face) ? c.face : '', classe: txt(c.classe), cel: c.cel === true, tema: txt(c.tema), agora: c.agora, grade: obj(c.grade), layout: c.layout };
  }

  function render(bloco, rect, ctx) {
    var b = obj(bloco), r = rectDe(rect), c = ctxDe(ctx), key = obj(b.key), tipo = typeof b.tipo === 'string' && own(R, b.tipo) ? b.tipo : '';
    var o = tipo ? R[tipo](b, r, c, key) : esqueleto(), cls = o.cls, out;
    /* o escopo das regras de tamanho de texto (o CSS lê .f-<face>, .cel e .folga) */
    cls += (c.face ? ' f-' + c.face : '') + (c.cel ? ' cel' : '') + (c.grade.folga ? ' folga' : '');
    /* o que não é vidro fica sem o vidro do .deck-key */
    if (!/(^| )glass( |$)/.test(o.cls)) { cls += ' bare'; }
    out = { cls: cls, html: o.html };
    if (o.tap !== undefined) { out.tap = o.tap; }
    if (o.raio !== undefined) { out.raio = o.raio; }
    return out;
  }

  return { versao: VERSAO, render: render };
}));
