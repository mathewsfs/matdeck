/* MatDeck · motor de layout (ES5 puro, roda no Safari 9 do iPad 2 e no Node).
   Usado pelo deck (app.js) e pelo gerenciador: os dois pedem a geometria aqui e ninguém copia a grade.
   Veio da prévia 2 com as correções 1 a 7 da seção 5 da spec. Fica fora do Babel: o es5check do
   scripts/legacy-build/build.js confere a sintaxe.

   No navegador: <script src="layout.js"></script> antes do app.js  ->  window.MatDeckLayout
   No Node:      var L = require('./layout.js');

   API
   - L.calcular(face, vp, opcoes) -> resultado
       face   : uma das L.FACES (face V2 com blocos tipados), o documento de uma face do servidor ({ tipo: 'face', id,
                name, rows, cols, keys, larga? }: a loadFace, que o faceDeDoc converte; o id do bloco é o uid da tecla) ou
                um perfil comum ({ tipo: 'perfil', id, rows, cols, keys }), que segue a semântica da V1 (literalCells,
                hasAction, keySpan) e tem o id do bloco pelo uid (blockIds)
       vp     : { w, h, safe: [t, r, b, l] | { t, r, b, l } }  em CSS px, medidos (nunca o nome do aparelho)
       opcoes : { classe?, ajustes?: { <classe>: { blocos: { <id>: { c?, r?, w?, h?, pagina? } } } },
                  pele?: 'v1' | 'v2', reservaTopo?: px, semFlexGap?: boolean, perfilCelular?: 'por-linha' | 'em-fila' }
                - classe força a classe (o gerenciador desenha uma classe numa tela de exemplo);
                - pele (padrão 'v1'): no perfil do tablet, a 'v2' reserva o pé para os pontinhos e o anel (a faixa de
                  40, ou 32 com altura <= 600, sempre);
                - reservaTopo (padrão 0): altura do HUD do perfil, só nas classes de tablet; a grade começa depois dele
                  e de um vão, e metricas.reserva traz a caixa { x, y, w, h };
                - semFlexGap (só com true, só na pele 'v1'): o deck num navegador sem gap em flex (html.no-flex-gap:
                  Safari 9 do iPad 2, Chrome 81). Lá a V1 troca o gap pelo margin-top do `.deck-container > * + *`, que
                  casa com a grade mesmo com o HUD oculto: no perfil do tablet sem reserva, a grade começa um vão mais
                  abaixo (com reserva o vão já existe). A pele 'v2' não reproduz esse vão da folha de estilo da V1;
                - perfilCelular (padrão 'por-linha', a regra híbrida): 'em-fila' põe o perfil em fila no celular quando
                  as colunas do dono não cabem;
                - ajustes traz o ajuste do dono de todas as classes e o motor usa o da classe que de fato usou: no
                  recuo do tablet deitado, o do tablet em pé. O do tablet deitado nunca vale (lá vale a grade salva);
                - pagina conta de 0. Página que não existe vai para a última + 1, sem página em branco no meio;
                  sem c e r válidos, o bloco vai para a página pedida e o motor escolhe o lugar dentro dela.
       resultado: { classe, nome, metricas, grade, paginas: [ { alvos, blocos: [bloco...] } ], porId, avisos }
                  + refluxo ('salvo' | 'literal' | 'por-linha' | 'em-fila', só nos perfis), recuo (tablet deitado
                  derivado como tablet em pé) e grade.folga (celular deitado com colunas de 76 px ou mais)
       Tipo de bloco desconhecido vira tecla comum.
   - L.EXEMPLOS[classe]          [aparelho, orient, modo] de uma tela simulada de cada classe
       bloco  : { id, tipo, papel, k, pagina, c, r, w, h, x, y, larg, alt, alvos, encolhido, fixo, src }
   - L.classeDe(vp)              classe da tela (veja CLASSES e LIMIARES)
   - L.metricas(classe, vp, tipoDoc?, pele?)  margens, vão, faixa dos pontinhos, toque mínimo e teto de alvos da
                                 classe; tipoDoc 'perfil' no tablet: as métricas da V1 (vão e margem de 8; 6 com
                                 altura <= 600)
   - L.hasAction(tecla)          tecla com ação, rótulo, fader ou imagem com ícone (o hasKeyAction do deck)
   - L.keySpan(tecla, cols, rows)  { w, h } em células: o spanOf da V1 (tall de fader = 2 linhas, cortado na borda)
   - L.blockIds(teclas)          id do bloco de cada tecla: o uid, ou 'k' + index quando falta, repete ou é inválido
   - L.literalCells(perfil)      [{ index, key, id, c, r, w, h }]: uma por célula não coberta, como o renderGrid da V1
   - L.retangulo(grade, celula)  { x, y, w, h } em px de uma célula ou span ({ c, r, w, h })
   - L.partesContexto(c, b, g)   partes do bloco Contexto ({ tipo, c, r, w, h } relativas ao bloco)
   - L.encaixarContexto(c, b, g, tipos)  as partes que o servidor mandou ({ tipo, vaga, c, r, w, h }): cada tipo na vaga
                                 do partesContexto que o casa, o resto nas vagas livres, e a vaga que sobra é absorvida
   - L.raio(w, h)                raio do bloco
   - L.tipoDe(tecla) / L.kDe(tecla)  o tipo do bloco (hora, mic, agora...) e o k dos blocos grandes (cpu, gpu, ram) pela
                                 ação da tecla: a tabela tipo <-> ação do contrato com o servidor
   - L.faceDeDoc(doc)            a face do motor ({ id, nome, base, larga?, blocos }) a partir do documento que o servidor
                                 manda na loadFace; calcular() aceita o documento direto, com tipo: 'face'
   - L.areaUtil(vp)              largura medida menos as áreas seguras laterais: é ela que liga a variante larga
   - L.usaLarga(face, vp)        a face do motor (faceDeDoc) é desenhada na variante larga nesta tela? (área útil de 1100 px ou mais,
                                 face com larga e ao menos um bloco com par nela)
   - L.FORMAS_FACE               as formas por classe de cada bloco da prévia, por face e tipo (o FACES lê daqui)
   O arranjo salvo (o do tablet deitado) entra e sai intacto: calcular() nunca escreve na face. */
(function (raiz, fabrica) {
  var api = fabrica();
  if (typeof module === 'object' && module && module.exports) { module.exports = api; }
  if (raiz) { raiz.MatDeckLayout = api; }
}(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  /* ================= classes de tela =================
     Tudo sai da área ÚTIL medida: viewport menos as áreas seguras.
     - menor lado útil >= 600            -> tablet (deitado se largura >= altura, senão em pé)
     - menor lado útil <  600, em pé     -> celular em pé
     - deitado, altura útil >= 276       -> celular deitado (sempre 3 linhas de pelo menos 72 px)
     - deitado, altura útil <  276       -> celular deitado baixo (teclado aberto, tela dividida, celular pequeno
                                            no navegador: 2 linhas, o resto da face vai para a continuação)
     600 é o "sw600dp" do Android (onde começa tablet). 276 é a menor altura útil em que 3 linhas de 72 px cabem com
     a margem de cima (10) e a faixa dos pontinhos (26) do celular deitado: 3 x 72 + 2 x 12 + 36 = 276. 72 px é o
     toque do celular (56) com folga para o símbolo e o nome; o toque do tablet (88) não entra nesta conta.
     O tablet deitado só usa o arranjo salvo se as células dele tiverem pelo menos 104 px de largura e o toque do
     tablet (88) de altura; abaixo disso a face é derivada como tablet em pé, com aviso. 104 é o que os desenhos
     pedem: o nome do controle tem 104 − 30 = 74 px ("Discord" e "desligado" cabem) e as três zonas do "agora" de
     3 colunas ficam com (3 x 104 + 32 − 36) / 3 = 102 px, acima de 88. Perfis comuns (teclas simples) só pedem o
     toque (88). */
  var TD = 'tablet-deitado', TP = 'tablet-empe', CP = 'celular-empe', CD = 'celular-deitado', CB = 'celular-baixo';
  var CLASSES = [TD, TP, CP, CD, CB];
  var NOMES = {};
  NOMES[TD] = 'Tablet deitado'; NOMES[TP] = 'Tablet em pé'; NOMES[CP] = 'Celular em pé';
  NOMES[CD] = 'Celular deitado'; NOMES[CB] = 'Celular deitado baixo';
  var LIMIARES = { tablet: 600, baixo: 276, larga: 1100, celulaSalva: 104, linhaDeitado: 72, colunaPerfil: 96, colunaEmPe: 150, folga: 76 };

  function num(v) { v = Number(v); return isFinite(v) && v > 0 ? v : 0; }
  /* chave própria: um tipo ou id vindo dos dados ('constructor', '__proto__') nunca acha o protótipo */
  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function isCount(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && Math.floor(v) === v; }
  function seguro(s) {
    if (!s) { return { t: 0, r: 0, b: 0, l: 0 }; }
    if (s.length === 4) { return { t: num(s[0]), r: num(s[1]), b: num(s[2]), l: num(s[3]) }; }
    return { t: num(s.t), r: num(s.r), b: num(s.b), l: num(s.l) };
  }
  function classeDe(vp) {
    var s = seguro(vp.safe), w = vp.w - s.l - s.r, h = vp.h - s.t - s.b, deitado = w >= h;
    if (Math.min(w, h) >= LIMIARES.tablet) { return deitado ? TD : TP; }
    if (!deitado) { return CP; }
    return h >= LIMIARES.baixo ? CD : CB;
  }
  function celular(classe) { return classe === CP || classe === CD || classe === CB; }
  /* largura útil: a medida menos as áreas seguras laterais (C7). A variante larga liga por ela, não pela largura bruta
     nem pela largura entre margens (m.w): com m.w o iPad de 1112 px perderia a larga que a prévia aprovou */
  function areaUtil(vp) { var s = seguro(vp.safe); return vp.w - s.l - s.r; }
  /* a variante larga vale com a área útil de 1100 px ou mais, se a face a tem e se ao menos um bloco tem par nela
     (uma larga sem nenhum par deixaria a página 0 em branco) */
  function usaLarga(face, vp) {
    var i;
    if (!face.larga || areaUtil(vp) < LIMIARES.larga) { return false; }
    if (!face.blocos.length) { return true; }
    for (i = 0; i < face.blocos.length; i++) { if (face.blocos[i].larga) { return true; } }
    return false;
  }

  /* margens (já somadas às áreas seguras), vão, altura da faixa dos pontinhos, toque mínimo e teto de alvos.
     Perfil no tablet (tipoDoc 'perfil'; correção 7 da spec): as métricas da V1, para as teclas não encolherem no iPad 2:
     vão e margem de 8 px (6 com altura <= 600), sem faixa no pé; na pele 'v2' o pé é sempre a faixa de 40 px (32 com
     altura <= 600) dos pontinhos e do anel. As faces e o celular não mudam com o tipo do documento nem com a pele. */
  function metricas(classe, vp, tipoDoc, pele) {
    var s = seguro(vp.safe), m, p, strip;
    if ((classe === TD || classe === TP) && tipoDoc === 'perfil') {
      p = vp.h <= 600 ? 6 : 8;
      strip = pele === 'v2' ? (vp.h <= 600 ? 32 : 40) : 0;
      m = { gap: p, faixa: strip, toque: 88, maxAlvos: 0, esq: p + s.l, dir: p + s.r, topo: p + s.t,
        base: (strip || p) + s.b };
    } else if (classe === TD || classe === TP) {
      m = { gap: 16, faixa: 48, toque: 88, maxAlvos: 0,
        esq: Math.max(24, s.l + 16), dir: Math.max(24, s.r + 16), topo: Math.max(24, s.t + 16), base: 48 + s.b };
    } else if (classe === CP) {
      m = { gap: 12, faixa: 28, toque: 56, maxAlvos: 8,
        esq: Math.max(16, s.l + 8), dir: Math.max(16, s.r + 8), topo: Math.max(12, s.t + 8), base: 28 + s.b };
    } else if (classe === CD) {
      m = { gap: 12, faixa: 26, toque: 56, maxAlvos: 0,
        esq: Math.max(16, s.l + 8), dir: Math.max(16, s.r + 8), topo: Math.max(10, s.t + 8), base: 26 + s.b };
    } else {
      m = { gap: 10, faixa: 24, toque: 56, maxAlvos: 0,
        esq: Math.max(12, s.l + 8), dir: Math.max(12, s.r + 8), topo: Math.max(8, s.t + 6), base: 24 + s.b };
    }
    m.classe = classe; m.safe = s; m.vw = vp.w; m.vh = vp.h;
    m.x = m.esq; m.y = m.topo; m.w = vp.w - m.esq - m.dir; m.h = vp.h - m.topo - m.base;
    return m;
  }
  /* reserva no topo (o HUD de hardware que o perfil pede), só nas classes de tablet: metricas.reserva é a caixa dela e
     a grade começa depois dela e de um vão. gapWithoutHud (opcoes.semFlexGap, só no perfil): sem reserva, a grade
     começa depois de um vão, como a V1 sem gap em flex (o margin-top do `* + *` casa com o HUD oculto) */
  function reserveTop(m, px, gapWithoutHud) {
    if (m.classe !== TD && m.classe !== TP) { return m; }
    if (px > 0) {
      m.reserva = { x: m.esq, y: m.topo, w: m.w, h: px };
      m.y = m.topo + px + m.gap; m.h = m.vh - m.y - m.base;
    } else if (gapWithoutHud) {
      m.y = m.topo + m.gap; m.h = m.vh - m.y - m.base;
    }
    return m;
  }

  /* ================= grade ================= */
  function gradeDe(m, cols, rows) {
    return { cols: cols, rows: rows, gap: m.gap, ox: m.x, oy: m.y,
      cw: (m.w - (cols - 1) * m.gap) / cols, ch: (m.h - (rows - 1) * m.gap) / rows };
  }
  /* mesma conta do deck aprovado (arredonda as bordas, não o tamanho) */
  function retangulo(g, b) {
    var x = g.ox + b.c * (g.cw + g.gap), y = g.oy + b.r * (g.ch + g.gap);
    var x2 = g.ox + (b.c + b.w) * (g.cw + g.gap) - g.gap, y2 = g.oy + (b.r + b.h) * (g.ch + g.gap) - g.gap;
    x = Math.round(x); y = Math.round(y);
    return { x: x, y: y, w: Math.round(x2) - x, h: Math.round(y2) - y };
  }
  function raio(w, h) {
    var r = Math.round(Math.min(w, h) * 0.2);
    if (r < 20) { r = 20; }
    if (r > 34) { r = 34; }
    return r;
  }
  /* Grade das classes derivadas: colunas por classe, linhas pela altura (célula perto do alvo, nunca abaixo do
     toque mínimo). Tela estreita demais perde colunas antes de desenhar algo menor que o toque.
     - tablet em pé: 4 colunas (os 4 controles da Mesa numa fileira); com colunas de menos de 150 px (tablet de
       600 px em pé), o "agora", o Contexto e os blocos grandes do sistema ficam mais largos (FORMAS_TP_ESTREITO);
     - celular deitado: 3 linhas sempre que cada uma tiver 72 px (o 592x280 dá 73), mesmo abaixo do alvo de 96;
     - celular deitado baixo: 2 linhas sempre que cada uma tiver 64 px. */
  var COLS = {}, LINHA = {};
  COLS[TP] = 4; COLS[CP] = 4; COLS[CD] = 8; COLS[CB] = 6;
  LINHA[TP] = 150; LINHA[CP] = 72; LINHA[CD] = 96; LINHA[CB] = 96;
  function linhasPara(m, alvo) {
    var rows = Math.max(1, Math.floor((m.h + m.gap) / (alvo + m.gap)));
    while (rows > 1 && (m.h - (rows - 1) * m.gap) / rows < m.toque) { rows--; }
    return rows;
  }
  function linhasMinimas(m, alvo, minimo, piso) {
    var rows = linhasPara(m, alvo);
    return rows < minimo && (m.h - (minimo - 1) * m.gap) / minimo >= piso ? minimo : rows;
  }
  function linhasClasse(classe, m, alvo) {
    if (classe === CD) { return linhasMinimas(m, alvo, 3, LIMIARES.linhaDeitado); }
    if (classe === CB) { return linhasMinimas(m, alvo, 2, 64); }
    return linhasPara(m, alvo);
  }
  /* folga: celular deitado com colunas de 76 px ou mais (o 852x393 dá 79). É a classe que vai para o suporte, a 50 ou
     60 cm: o deck usa a escala de leitura do tablet (15 e 18 px) e as partes do Contexto pedem 190 px cada. */
  function marcarFolga(g, classe) { g.folga = classe === CD && g.cw >= LIMIARES.folga; return g; }
  function gradeClasse(classe, m) {
    var cols = COLS[classe];
    while (cols > 1 && (m.w - (cols - 1) * m.gap) / cols < m.toque) { cols--; }
    return marcarFolga(gradeDe(m, cols, linhasClasse(classe, m, LINHA[classe])), classe);
  }

  /* ================= formas por classe =================
     Cada bloco tem um papel (tipo + tamanho salvo) e, por classe, uma forma: largura e altura preferidas e mínimas
     (em células; 'all' = a largura toda), zona (topo: de cima para baixo; polegar: de baixo para cima, ao alcance
     do dedo; meio: o que sobra), ordem dentro da zona, lado (dir = encosta à direita), peso para crescer e alvos
     de toque. A face pode sobrepor qualquer campo por classe em bloco.formas[classe]. */
  function F(w, h, extra) {
    var o = { w: w, h: h }, k;
    for (k in extra) { if (extra.hasOwnProperty(k)) { o[k] = extra[k]; } }
    return o;
  }
  var FORMAS = {};
  FORMAS[TP] = {
    'hora-grande': F('all', 2, { hmin: 1, zona: 'topo', cresce: 2 }),
    hora: F('all', 1, { zona: 'topo' }),
    controle: F(1, 1, { zona: 'topo', ordem: 1 }),
    tecla: F(1, 1, { zona: 'topo', ordem: 2 }),
    agora: F(2, 2, { zona: 'meio', ordem: 1 }),
    'contexto-grande': F(2, 2, { zona: 'meio', ordem: 2 }),
    'contexto-faixa': F(2, 1, { zona: 'topo', ordem: 1 }),
    'contexto-coluna': F('all', 2, { zona: 'meio', ordem: 3, cresce: 1 }),
    capa: F(2, 2, { zona: 'meio', ordem: 1, cresce: 1 }),
    faixa: F(2, 2, { zona: 'meio', ordem: 2 }),
    prev: F(1, 1, { zona: 'meio', ordem: 3 }),
    pause: F(2, 1, { zona: 'meio', ordem: 3 }),
    next: F(1, 1, { zona: 'meio', ordem: 3 }),
    volume: F('all', 1, { zona: 'meio', ordem: 4 }),
    grande: F(1, 2, { zona: 'meio', ordem: 1 }),
    grandeIa: F(1, 2, { zona: 'meio', ordem: 1 })
  };
  FORMAS[CP] = {
    'hora-grande': F('all', 2, { hmin: 1, zona: 'topo', cresce: 2 }),
    hora: F('all', 1, { zona: 'topo' }),
    controle: F(1, 1, { zona: 'polegar', ordem: 1 }),
    tecla: F(1, 1, { zona: 'polegar', ordem: 2 }),
    agora: F('all', 1, { zona: 'polegar', ordem: 3, alvos: 2 }),
    'contexto-grande': F('all', 2, { zona: 'meio', ordem: 1, cresce: 1 }),
    'contexto-faixa': F('all', 1, { zona: 'topo', ordem: 1 }),
    'contexto-coluna': F('all', 2, { zona: 'polegar', ordem: 1, cresce: 1 }),
    capa: F('all', 3, { hmin: 2, zona: 'meio', ordem: 1, cresce: 3 }),
    faixa: F('all', 1, { zona: 'meio', ordem: 2 }),
    prev: F(1, 1, { zona: 'polegar', ordem: 2 }),
    pause: F(2, 1, { zona: 'polegar', ordem: 2 }),
    next: F(1, 1, { zona: 'polegar', ordem: 2 }),
    volume: F('all', 1, { zona: 'polegar', ordem: 1 }),
    grande: F(2, 2, { hmin: 1, zona: 'meio', ordem: 1 }),
    grandeIa: F(2, 2, { hmin: 1, zona: 'meio', ordem: 1 })
  };
  FORMAS[CD] = {
    'hora-grande': F(4, 2, { zona: 'topo', cresce: 1 }),
    hora: F(4, 1, { zona: 'topo' }),
    controle: F(2, 1, { zona: 'topo', ordem: 1 }),
    tecla: F(2, 1, { zona: 'topo', ordem: 2 }),
    agora: F(4, 1, { zona: 'polegar', ordem: 1, alvos: 2 }),
    'contexto-grande': F(4, 1, { zona: 'polegar', ordem: 2 }),
    'contexto-faixa': F(3, 1, { zona: 'topo', ordem: 2 }),
    'contexto-coluna': F(4, 2, { zona: 'meio', ordem: 0, lado: 'dir' }),
    capa: F(3, 3, { hmin: 2, zona: 'topo', ordem: 0 }),
    faixa: F(5, 1, { zona: 'meio', ordem: 1 }),
    prev: F(1, 1, { zona: 'polegar', ordem: 1 }),
    pause: F(1, 1, { zona: 'polegar', ordem: 1 }),
    next: F(1, 1, { zona: 'polegar', ordem: 1 }),
    volume: F(2, 1, { zona: 'polegar', ordem: 2 }),
    grande: F(2, 2, { hmin: 1, zona: 'meio', ordem: 1 }),
    grandeIa: F(2, 2, { hmin: 1, zona: 'meio', ordem: 1 })
  };
  FORMAS[CB] = {
    'hora-grande': F(2, 1, { zona: 'topo' }),
    hora: F(2, 1, { zona: 'topo' }),
    controle: F(1, 1, { zona: 'topo', ordem: 1 }),
    tecla: F(1, 1, { zona: 'topo', ordem: 2 }),
    agora: F('all', 2, { hmin: 1, zona: 'meio', ordem: 3 }),
    'contexto-grande': F('all', 1, { zona: 'meio', ordem: 1 }),
    'contexto-faixa': F(4, 1, { zona: 'topo', ordem: 2 }),
    'contexto-coluna': F(4, 1, { zona: 'topo', ordem: 1, lado: 'dir' }),
    capa: F(2, 2, { zona: 'topo', ordem: 0 }),
    faixa: F(4, 1, { zona: 'topo', ordem: 1 }),
    prev: F(1, 1, { zona: 'polegar', ordem: 1 }),
    pause: F(2, 1, { zona: 'polegar', ordem: 1 }),
    next: F(1, 1, { zona: 'polegar', ordem: 1 }),
    volume: F(4, 1, { zona: 'meio', ordem: 2 }),
    grande: F(2, 1, { zona: 'meio', ordem: 1 }),
    grandeIa: F(2, 1, { zona: 'meio', ordem: 1 })
  };
  /* tablet em pé estreito (colunas de menos de 150 px, o tablet de 600 px em pé): 2 colunas não dão as três zonas de
     88 px do "agora" nem o número de 72 px dos blocos grandes; eles ganham a largura toda ou 2 colunas */
  var FORMAS_TP_ESTREITO = {
    agora: F('all', 2, { zona: 'meio', ordem: 1 }),
    'contexto-grande': F('all', 2, { hmin: 1, zona: 'meio', ordem: 2 }),
    grande: F(2, 2, { hmin: 1, zona: 'meio', ordem: 1 }),
    grandeIa: F(2, 2, { hmin: 1, zona: 'meio', ordem: 1 })
  };
  /* alvos de toque por papel (o teto do celular em pé conta as zonas internas) */
  var ALVOS = { hora: 0, 'hora-grande': 0, controle: 1, tecla: 1, agora: 4, 'contexto-grande': 2, 'contexto-faixa': 2,
    'contexto-coluna': 2, capa: 1, faixa: 0, prev: 1, pause: 1, next: 1, volume: 1, grande: 0, grandeIa: 0 };

  function papelDe(b) {
    var s = b.base;
    if (b.tipo === 'hora') { return s.h >= 2 ? 'hora-grande' : 'hora'; }
    if (b.tipo === 'contexto') { return s.h >= 3 ? 'contexto-coluna' : (s.w * s.h >= 6 ? 'contexto-grande' : 'contexto-faixa'); }
    if (b.tipo === 'mic' || b.tipo === 'surdo' || b.tipo === 'falar' || b.tipo === 'focar') { return 'controle'; }
    if (typeof b.tipo === 'string' && own(FORMAS[CP], b.tipo)) { return b.tipo; }
    return 'tecla';   /* tipo desconhecido: tecla comum */
  }
  function largura(v, g, padrao) {
    if (v === 'all') { return g.cols; }
    if (v === undefined || v === null) { return padrao; }
    return Math.max(1, Math.min(v, g.cols));
  }
  function formaDe(b, classe, g) {
    var papel = papelDe(b), base = own(FORMAS[classe], papel) ? FORMAS[classe][papel] : FORMAS[classe].tecla, o = {}, k,
      ex = own(b.formas, classe) ? b.formas[classe] : null;
    if (classe === TP && g.cw < LIMIARES.colunaEmPe && own(FORMAS_TP_ESTREITO, papel)) { base = FORMAS_TP_ESTREITO[papel]; }
    for (k in base) { if (base.hasOwnProperty(k)) { o[k] = base[k]; } }
    if (ex) { for (k in ex) { if (ex.hasOwnProperty(k)) { o[k] = ex[k]; } } }
    if (papel === 'tecla') { /* tecla simples posta pelo dono: o span salvo, limitado à grade */
      o.w = Math.min(b.base.w, o.w === 'all' ? g.cols : Math.max(o.w, b.base.w));
      o.h = Math.min(b.base.h, 2);
    }
    var w = largura(o.w, g, 1), h = Math.max(1, Math.min(o.h, g.rows));
    return { papel: papel, w: w, h: h, wmin: Math.min(largura(o.wmin, g, w), w), hmin: Math.max(1, Math.min(o.hmin || h, h)),
      zona: o.zona || 'meio', ordem: o.ordem || 0, lado: o.lado || 'esq', cresce: o.cresce || 0,
      alvos: o.alvos !== undefined ? o.alvos : targetsOf(papel) };
  }
  function targetsOf(papel) { return own(ALVOS, papel) ? ALVOS[papel] : 1; }

  /* ================= empacotamento ================= */
  function ocupacao(g) {
    var o = [], r, c;
    for (r = 0; r < g.rows; r++) { o.push([]); for (c = 0; c < g.cols; c++) { o[r].push(null); } }
    return o;
  }
  function livre(o, c, r, w, h) {
    var i, j;
    if (r < 0 || c < 0 || r + h > o.length || c + w > o[0].length) { return false; }
    for (i = r; i < r + h; i++) { for (j = c; j < c + w; j++) { if (o[i][j]) { return false; } } }
    return true;
  }
  function marcar(o, it) {
    var i, j;
    for (i = it.r; i < it.r + it.h; i++) { for (j = it.c; j < it.c + it.w; j++) { o[i][j] = it; } }
  }
  function procurar(o, it, baixoParaCima) {
    var rows = o.length, cols = o[0].length, ri, ci, r, c;
    if (it.forma.lado === 'dir') { /* encosta à direita: coluna a coluna, da direita para a esquerda */
      for (ci = 0; ci <= cols - it.w; ci++) {
        c = cols - it.w - ci;
        for (ri = 0; ri <= rows - it.h; ri++) {
          r = baixoParaCima ? rows - it.h - ri : ri;
          if (livre(o, c, r, it.w, it.h)) { it.c = c; it.r = r; marcar(o, it); return true; }
        }
      }
      return false;
    }
    for (ri = 0; ri <= rows - it.h; ri++) {
      r = baixoParaCima ? rows - it.h - ri : ri;
      for (ci = 0; ci <= cols - it.w; ci++) {
        if (livre(o, ci, r, it.w, it.h)) { it.c = ci; it.r = r; marcar(o, it); return true; }
      }
    }
    return false;
  }
  function porOrdem(a, b) { return (a.forma.ordem - b.forma.ordem) || (a.leitura - b.leitura); }
  /* topo de cima para baixo, depois o polegar de baixo para cima, depois o meio no que sobrou */
  function empacotar(itens, g) {
    var o = ocupacao(g), topo = [], meio = [], pol = [], i, it;
    for (i = 0; i < itens.length; i++) {
      it = itens[i];
      if (it.fixo) { if (!livre(o, it.c, it.r, it.w, it.h)) { return false; } marcar(o, it); continue; }
      if (it.forma.zona === 'topo') { topo.push(it); } else if (it.forma.zona === 'polegar') { pol.push(it); } else { meio.push(it); }
    }
    topo.sort(porOrdem); meio.sort(porOrdem); pol.sort(porOrdem);
    for (i = 0; i < topo.length; i++) { if (!procurar(o, topo[i], false)) { return false; } }
    for (i = 0; i < pol.length; i++) { if (!procurar(o, pol[i], true)) { return false; } }
    for (i = 0; i < meio.length; i++) { if (!procurar(o, meio[i], false)) { return false; } }
    return true;
  }
  function somaAlvos(itens) { var s = 0, i; for (i = 0; i < itens.length; i++) { s += itens[i].forma.alvos; } return s; }
  /* Tenta pôr o item na página: no tamanho preferido; depois ele no mínimo; depois encolhendo, do menos
     importante para o mais, quem já está lá (nunca abaixo do mínimo de cada um). */
  function tentar(pg, it, g, m) {
    var cand = pg.itens.concat([it]), guard = [], i, o, j, ordem;
    if (m.maxAlvos && somaAlvos(pg.itens) + it.forma.alvos > m.maxAlvos) { return false; }
    it.w = it.forma.w; it.h = it.forma.h;
    if (empacotar(cand, g)) { pg.itens = cand; return true; }
    if (it.forma.hmin < it.h || it.forma.wmin < it.w) {
      it.w = it.forma.wmin; it.h = it.forma.hmin;
      if (empacotar(cand, g)) { pg.itens = cand; return true; }
    }
    ordem = pg.itens.slice().sort(function (a, b) { return (a.prio - b.prio) || (b.leitura - a.leitura); });
    for (i = 0; i < ordem.length; i++) {
      o = ordem[i];
      if (o.fixo || (o.h <= o.forma.hmin && o.w <= o.forma.wmin)) { continue; }
      guard.push([o, o.w, o.h]);
      o.w = o.forma.wmin; o.h = o.forma.hmin;
      if (empacotar(cand, g)) { pg.itens = cand; return true; }
    }
    for (j = 0; j < guard.length; j++) { guard[j][0].w = guard[j][1]; guard[j][0].h = guard[j][2]; }
    empacotar(pg.itens, g);
    return false;
  }
  /* Linha inteira vazia: o bloco elástico de maior peso cresce uma linha em direção ao vão. A faixa inteira estica
     junto (todo bloco com a mesma borda), quem está entre a faixa e o vão anda uma linha, e nada atravessa a borda. */
  function vaziaLinha(itens, rr) {
    var k;
    for (k = 0; k < itens.length; k++) { if (itens[k].r <= rr && itens[k].r + itens[k].h > rr) { return false; } }
    return true;
  }
  function cruza(itens, borda) {
    var k;
    for (k = 0; k < itens.length; k++) { if (itens[k].r < borda && itens[k].r + itens[k].h > borda) { return true; } }
    return false;
  }
  function crescer(pg, g) {
    var guarda = 0, e, r, i, it, borda, melhor, nota, cresceu = {}, desce, n;
    while (guarda++ < 40) {
      e = -1;
      for (r = 0; r < g.rows; r++) { if (vaziaLinha(pg.itens, r)) { e = r; break; } }
      if (e < 0) { return; }
      melhor = null;
      for (i = 0; i < pg.itens.length; i++) {
        it = pg.itens[i];
        if (!it.forma.cresce || it.fixo) { continue; }
        desce = it.r + it.h <= e;
        borda = desce ? it.r + it.h : it.r;
        if (cruza(pg.itens, borda)) { continue; }
        n = cresceu[it.id] || 0;
        nota = it.forma.cresce / (1 + n);
        if (!melhor || nota > melhor.nota || (nota === melhor.nota && n < (cresceu[melhor.it.id] || 0))) {
          melhor = { it: it, nota: nota, desce: desce, borda: borda };
        }
      }
      if (!melhor) { return; }
      borda = melhor.borda;
      for (i = 0; i < pg.itens.length; i++) {
        it = pg.itens[i];
        if (melhor.desce) {
          if (it.r >= borda && it.r < e) { it.r++; } else if (it.r + it.h === borda) { it.h++; }
        } else if (it.r + it.h <= borda && it.r > e) { it.r--; } else if (it.r === borda) { it.r--; it.h++; }
      }
      cresceu[melhor.it.id] = (cresceu[melhor.it.id] || 0) + 1;
    }
  }
  /* Página de continuação: o que foi para lá ocupa a tela (estica para a direita no que está livre e a última faixa
     desce até o fim), para a página não ficar com um bloco perdido num canto. */
  function esticar(pg, g) {
    var o = ocupacao(g), i, it, ok, a, ult = 0, ordem = pg.itens.slice().sort(function (x, y) { return (x.r - y.r) || (x.c - y.c); });
    for (i = 0; i < ordem.length; i++) { marcar(o, ordem[i]); }
    for (i = 0; i < ordem.length; i++) {
      it = ordem[i];
      ok = true;
      while (ok && it.c + it.w < g.cols) {
        for (a = it.r; a < it.r + it.h; a++) { if (o[a][it.c + it.w]) { ok = false; } }
        if (ok) { for (a = it.r; a < it.r + it.h; a++) { o[a][it.c + it.w] = it; } it.w++; }
      }
    }
    for (i = 0; i < ordem.length; i++) { if (ordem[i].r + ordem[i].h > ult) { ult = ordem[i].r + ordem[i].h; } }
    if (ult < g.rows) { for (i = 0; i < ordem.length; i++) { if (ordem[i].r + ordem[i].h === ult) { ordem[i].h += g.rows - ult; } } }
  }

  /* ================= faces V2 ================= */
  function celulas(a) { return { c: a[0], r: a[1], w: a[2] || 1, h: a[3] || 1 }; }
  function blocoFonte(b, larga) { return celulas(larga && b.larga ? b.larga : b.base); }
  function normalizarFace(face) {
    var out = [], i, b;
    for (i = 0; i < face.blocos.length; i++) {
      b = face.blocos[i];
      out.push({ src: b, id: b.id, tipo: b.tipo, k: b.k, prio: b.prio === undefined ? 50 : b.prio,
        base: celulas(b.base), formas: b.formas });
    }
    return out;
  }
  function saida(it, g, pagina) {
    var r = retangulo(g, it);
    return { id: it.id, tipo: it.tipo, papel: it.papel, k: it.k, pagina: pagina, c: it.c, r: it.r, w: it.w, h: it.h,
      x: r.x, y: r.y, larg: r.w, alt: r.h, alvos: it.alvos, encolhido: !!it.encolhido, fixo: !!it.fixo, src: it.src };
  }
  function resultado(classe, m, g, paginas, avisos) {
    var porId = {}, i, j, b;
    for (i = 0; i < paginas.length; i++) {
      for (j = 0; j < paginas[i].blocos.length; j++) { b = paginas[i].blocos[j]; porId[b.id] = b; }
    }
    return { classe: classe, nome: NOMES[classe], metricas: m, grade: g, paginas: paginas, porId: porId, avisos: avisos };
  }
  /* Continuação do tablet deitado com a larga ligada: o bloco que não tem par na larga (a face do dono não o pôs lá) vai
     para a página 1 com o span da base, em ordem de leitura, no lugar livre mais ao alto e à esquerda. Nada some. */
  function continuacao(semPar, g) {
    var ordem = semPar.slice().sort(function (a, b) { return (celulas(a.base).r * 100 + celulas(a.base).c) - (celulas(b.base).r * 100 + celulas(b.base).c); }),
      paginas = [], i, j, b, cel, it, pos;
    for (i = 0; i < ordem.length; i++) {
      b = ordem[i]; cel = celulas(b.base);
      it = { id: b.id, tipo: b.tipo, k: b.k, src: b, w: Math.min(cel.w, g.cols), h: Math.min(cel.h, g.rows), forma: {},
        papel: papelDe({ tipo: b.tipo, base: cel }) };
      it.alvos = targetsOf(it.papel);
      pos = null;
      for (j = 0; j < paginas.length && !pos; j++) { if (procurar(paginas[j].o, it, false)) { pos = paginas[j]; } }
      if (!pos) { pos = { o: ocupacao(g), itens: [] }; paginas.push(pos); procurar(pos.o, it, false); }
      pos.itens.push(it);
    }
    return paginas;
  }
  /* tablet deitado: o arranjo salvo, literal (variante larga a partir de 1100 px de área útil) */
  function tabletDeitado(face, vp, m) {
    var larga = usaLarga(face, vp), spec = larga ? face.larga : face.base;
    var g = gradeDe(m, spec.cols, spec.rows), blocos = [], semPar = [], avisos = [], i, j, b, cel, it, soma = 0, paginas, pg, alvos;
    for (i = 0; i < face.blocos.length; i++) {
      b = face.blocos[i];
      if (larga && !b.larga) { semPar.push(b); continue; }
      cel = blocoFonte(b, larga);
      it = { id: b.id, tipo: b.tipo, k: b.k, src: b, c: cel.c, r: cel.r, w: cel.w, h: cel.h,
        papel: papelDe({ tipo: b.tipo, base: celulas(b.base) }) };
      it.alvos = targetsOf(it.papel);
      blocos.push(saida(it, g, 0));
    }
    g.larga = larga;
    for (i = 0; i < blocos.length; i++) { soma += blocos[i].alvos; }
    paginas = [{ alvos: soma, blocos: blocos }];
    pg = continuacao(semPar, g);
    for (i = 0; i < pg.length; i++) {
      var bl = [];
      alvos = 0;
      for (j = 0; j < pg[i].itens.length; j++) {
        it = pg[i].itens[j]; alvos += it.alvos; bl.push(saida(it, g, i + 1));
        avisos.push(it.id + ' não tem lugar na variante larga; foi para a página ' + (i + 2));
      }
      paginas.push({ alvos: alvos, blocos: bl });
    }
    return resultado(TD, m, g, paginas, avisos);
  }
  function derivar(face, classe, vp, m, op) {
    var g = gradeClasse(classe, m), itens = normalizarFace(face), paginas = [], avisos = [], i, j, it, p, ok, aj, pin, pg;
    aj = adjustFor(op, classe);
    for (i = 0; i < itens.length; i++) {
      it = itens[i];
      it.forma = formaDe(it, classe, g);
      it.papel = it.forma.papel;
      it.leitura = it.base.r * 100 + it.base.c;
      it.w = it.forma.w; it.h = it.forma.h;
    }
    function pagina(n) { while (paginas.length <= n) { paginas.push({ itens: [] }); } return paginas[n]; }
    /* ajuste do dono para a classe usada: com c e r, o bloco fica onde ele pôs; só com a página, ele entra nela e o
       motor escolhe o lugar. O resto deriva em volta. Páginas contam de 0; a pedida é limitada ao número de blocos (não
       há mais páginas com blocos do que isso) e as que ficarem vazias saem no fim: página que não existe vira a
       última + 1, sem página em branco no meio */
    if (aj) {
      for (i = 0; i < itens.length; i++) {
        it = itens[i]; pin = own(aj, it.id) ? aj[it.id] : null;
        if (!pin || typeof pin !== 'object') { continue; }
        pg = pagina(Math.min(pinPage(pin.pagina), itens.length));
        if (isCount(pin.c) && isCount(pin.r)) {
          it.fixo = true; it.c = pin.c; it.r = pin.r;
          it.w = Math.min(isCount(pin.w) && pin.w > 0 ? pin.w : it.w, g.cols); it.h = Math.min(isCount(pin.h) && pin.h > 0 ? pin.h : it.h, g.rows);
          if (!empacotar(pg.itens.concat([it]), g)) { it.fixo = false; avisos.push('ajuste de ' + it.id + ' não cabe nesta tela; voltou a ser derivado'); continue; }
          pg.itens.push(it);
          continue;
        }
        if (isCount(pin.w) && pin.w > 0) { it.forma.w = Math.min(pin.w, g.cols); it.forma.wmin = Math.min(it.forma.wmin, it.forma.w); }
        if (isCount(pin.h) && pin.h > 0) { it.forma.h = Math.min(pin.h, g.rows); it.forma.hmin = Math.min(it.forma.hmin, it.forma.h); }
        if (!tentar(pg, it, g, m)) { avisos.push('ajuste de ' + it.id + ' não cabe nesta página; voltou a ser derivado'); continue; }
        it.pinned = true;
      }
    }
    itens.sort(function (a, b) { return (b.prio - a.prio) || (a.leitura - b.leitura); });
    for (i = 0; i < itens.length; i++) {
      it = itens[i];
      if (it.fixo || it.pinned) { continue; }
      ok = false;
      for (p = 0; p < paginas.length && !ok; p++) { ok = tentar(paginas[p], it, g, m); }
      if (!ok) {
        pg = pagina(paginas.length);
        if (!tentar(pg, it, g, m)) {
          /* nem sozinho cabe (alvos acima do teto): entra assim mesmo, no mínimo, e fica o aviso */
          it.w = it.forma.wmin; it.h = it.forma.hmin; pg.itens.push(it); empacotar(pg.itens, g);
          avisos.push(it.id + ' não cabe numa página desta tela');
        }
      }
    }
    for (p = paginas.length - 1; p >= 0; p--) { if (!paginas[p].itens.length) { paginas.splice(p, 1); } }
    for (p = 0; p < paginas.length; p++) {
      empacotar(paginas[p].itens, g);
      var temFixo = false;
      for (j = 0; j < paginas[p].itens.length; j++) { if (paginas[p].itens[j].fixo) { temFixo = true; } }
      if (!temFixo) { crescer(paginas[p], g); if (p > 0) { esticar(paginas[p], g); } }
    }
    var out = [];
    for (p = 0; p < paginas.length; p++) {
      var bl = [], soma = 0;
      /* volta à ordem da face (a ordem do DOM não depende da prioridade) */
      paginas[p].itens.sort(function (a, b) { return indice(face, a.id) - indice(face, b.id); });
      for (j = 0; j < paginas[p].itens.length; j++) {
        it = paginas[p].itens[j];
        it.encolhido = it.h < it.forma.h || it.w < it.forma.w;
        it.alvos = it.forma.alvos;
        if (it.papel === 'agora' && it.h >= 2 && classe !== CP) { it.alvos = 4; }
        soma += it.alvos;
        bl.push(saida(it, g, p));
      }
      out.push({ alvos: soma, blocos: bl });
    }
    if (!out.length) { out.push({ alvos: 0, blocos: [] }); }   /* face sem nenhum bloco: uma página vazia */
    return resultado(classe, m, g, out, avisos);
  }
  function adjustFor(op, classe) {
    var a = op && op.ajustes, c = own(a, classe) ? a[classe] : null;
    return c && typeof c === 'object' && c.blocos && typeof c.blocos === 'object' ? c.blocos : null;
  }
  function pinPage(v) { return typeof v === 'number' && isFinite(v) && v >= 0 ? Math.floor(v) : 0; }
  function indice(face, id) {
    var i;
    for (i = 0; i < face.blocos.length; i++) { if (face.blocos[i].id === id) { return i; } }
    return 999;
  }

  /* ================= perfis comuns (editor de grade, até 5x8, teclas simples e blocos com span) =================
     Tablet deitado: a grade salva. Nas outras classes, numa frase: "se as colunas do dono cabem, a grade dele, com
     os buracos; se não cabem, cada linha dele vira uma ou mais linhas de N teclas, a menos que isso custe uma página
     a mais do que pôr as teclas em fila". Em detalhe:
     1. Colunas que a classe comporta: celular em pé 3 (se cada uma tiver 96 px; senão 2); tablet em pé até 4;
        celular deitado e baixo, quantas tiverem 96 px.
     2. 'literal': comporta as colunas salvas. A grade salva como está (buracos, spans e linhas vazias do meio),
        paginada por linhas salvas inteiras; um grupo de linhas ligado por um span de altura não fica partido se
        couber numa página. Página que ficaria sem tecla (linhas vazias que cobrem uma página inteira) sai.
     3. Não comporta: 'por-linha' (cada linha salva começa numa linha nova e quebra em grupos de N colunas, sem as
        teclas vazias; uma linha do dono fica inteira numa página, a menos que isso custe uma página a mais, e aí
        ela continua na página seguinte) ou 'em-fila' (as teclas em ordem de leitura, com um cursor que nunca
        volta). Vale 'por-linha', a menos que 'em-fila' use menos páginas; no celular, opcoes.perfilCelular 'em-fila'
        força a fila.
     4. Span: o keySpan da grade salva (o spanOf da V1), com a largura limitada às N colunas e a altura às linhas da
        página. Tecla sob o span de outra (vazia ou não) não aparece em nenhuma classe, como na V1.
     5. Linhas: o alvo da classe (88 px no celular, 150 no tablet em pé); quando tudo cabe numa página, as linhas
        encolhem até as usadas, sem a tecla passar de 1,3 vez a própria largura.
     6. Sem teto de alvos: a densidade do perfil é a que o dono montou (o teto de 8 do celular em pé vale para as
        faces V2, que a prévia desenhou calmas). Tecla vazia (!hasAction: sem ação, rótulo nem fader; badge ou ícone
        sozinhos não contam) vira bloco só no tablet deitado, sem alvo, e fora dele só deixa o buraco da grade literal. */
  function isSlider(k) {
    var a = k.actionId;
    return !!(k.isSlider || (a && (String(a).indexOf('vol_slider:') === 0 || a === 'spotify:mixer')));
  }
  /* tecla com algo para fazer ou mostrar: a regra do hasKeyAction do deck, a única definição de "vazia" (badge e ícone
     sozinhos não contam; imagem de fundo com ícone conta) */
  function hasAction(k) {
    return !!(k && typeof k === 'object' && (k.actionId || k.title || isSlider(k) || (k.imageFill && k.icon)));
  }
  /* tamanho em células, o spanOf da V1: tall (legado) num fader vale 2 linhas; limitado pela borda da grade salva a
     partir da célula da tecla. Vale em todas as classes (as derivadas ainda limitam à grade delas) */
  function keySpan(k, cols, rows) {
    var c, r;
    if (!k || typeof k !== 'object') { return { w: 1, h: 1 }; }
    c = Math.max(1, parseInt(k.colSpan, 10) || 1);
    r = Math.max(1, parseInt(k.rowSpan, 10) || (k.tall && isSlider(k) ? 2 : 1));
    return { w: Math.min(c, cols - k.index % cols), h: Math.min(r, rows - Math.floor(k.index / cols)) };
  }
  /* id do bloco de cada tecla, na ordem de keys: o uid quando é texto não vazio, não tem a forma k<n> (reservada ao
     recuo), não é nome do Object.prototype (porId é um objeto comum: '__proto__' sumiria com o bloco) e ainda não foi
     usado; senão 'k' + index */
  var INDEX_ID = new RegExp('^k[0-9]+$');
  function blockIds(keys) {
    var usados = {}, out = [], i, k, u;
    for (i = 0; i < keys.length; i++) {
      k = keys[i] && typeof keys[i] === 'object' ? keys[i] : null;
      u = k ? k.uid : null;
      if (typeof u === 'string' && u && !INDEX_ID.test(u) && !(u in Object.prototype) && !own(usados, '$' + u)) {
        usados['$' + u] = true; out.push(u);
      } else {
        out.push('k' + (k ? k.index : i));
      }
    }
    return out;
  }
  /* as células da grade salva como o renderGrid da V1 as desenha: uma por célula não coberta, em ordem de índice, com a
     tecla do índice (a primeira com ele) ou uma tecla vazia no lugar. Coberta é a célula sob o span de qualquer tecla,
     vazia ou não, mesmo de uma tecla coberta (o coveredIndexes da V1) */
  function literalCells(doc) {
    var cols = doc.cols, rows = doc.rows, keys = Array.isArray(doc.keys) ? doc.keys : [], coberta = {}, primeira = {},
      out = [], chaves = [], ids, i, k, sp, col, row, a, b;
    for (i = 0; i < keys.length; i++) {
      k = keys[i];
      if (!k || typeof k !== 'object') { continue; }
      if (typeof k.index === 'number' && !own(primeira, k.index)) { primeira[k.index] = k; }
      sp = keySpan(k, cols, rows);
      if (sp.w === 1 && sp.h === 1) { continue; }
      col = k.index % cols; row = Math.floor(k.index / cols);
      for (a = 0; a < sp.h; a++) { for (b = 0; b < sp.w; b++) { if (a || b) { coberta[(row + a) * cols + col + b] = true; } } }
    }
    for (i = 0; i < cols * rows; i++) {
      if (coberta[i]) { continue; }
      k = own(primeira, i) ? primeira[i] : { index: i, title: '' };
      sp = keySpan(k, cols, rows);
      out.push({ index: i, key: k, id: '', c: i % cols, r: Math.floor(i / cols), w: sp.w, h: sp.h });
      chaves.push(k);
    }
    ids = blockIds(chaves);
    for (i = 0; i < out.length; i++) { out[i].id = ids[i]; }
    return out;
  }
  /* tablet deitado: um bloco por célula de literalCells, inclusive as vazias (o deck as desenha como espaço vazio; não
     são alvo de toque) */
  function perfilTabletDeitado(face, m) {
    var g = gradeDe(m, face.cols, face.rows), cells = literalCells(face), blocos = [], soma = 0, i, cl, alvos;
    for (i = 0; i < cells.length; i++) {
      cl = cells[i]; alvos = hasAction(cl.key) ? 1 : 0; soma += alvos;
      blocos.push(saida({ id: cl.id, tipo: 'tecla', papel: 'tecla', src: cl.key, c: cl.c, r: cl.r, w: cl.w, h: cl.h, alvos: alvos }, g, 0));
    }
    var res = resultado(TD, m, g, [{ alvos: soma, blocos: blocos }], []);
    res.refluxo = 'salvo';
    return res;
  }
  /* células com ação de cada linha salva, em ordem de índice (sem as vazias e sem as cobertas, como no tablet deitado) */
  function linhasDoDono(face) {
    var linhas = [], cells = literalCells(face), i, r;
    for (r = 0; r < face.rows; r++) { linhas.push([]); }
    for (i = 0; i < cells.length; i++) { if (hasAction(cells[i].key)) { linhas[cells[i].r].push(cells[i]); } }
    return linhas;
  }
  /* span da célula (keySpan na grade salva) limitado à grade derivada */
  function spanIn(cl, cols, rows) { return { w: Math.min(cl.w, cols), h: Math.min(cl.h, rows) }; }
  function copiaOcupacao(o) { var c = [], i; for (i = 0; i < o.length; i++) { c.push(o[i].slice()); } return c; }
  function lugarLivre(o, cols, rows, desde, sp) {
    var p;
    for (p = desde; p < cols * rows; p++) { if (livre(o, p % cols, Math.floor(p / cols), sp.w, sp.h)) { return p; } }
    return -1;
  }
  /* alguma célula livre nas posições [from, to) da ocupação? (a tecla posta em to pulou um buraco para caber) */
  function skipsFreeCell(o, cols, from, to) {
    var p;
    for (p = from; p < to; p++) { if (!o[Math.floor(p / cols)][p % cols]) { return true; } }
    return false;
  }
  /* em cols x rows; devolve as páginas com { k: célula, c, r, w, h }. porLinha: cada linha do dono começa numa linha
     nova, depois da tecla mais baixa da anterior (na página onde ela terminou), ou no buraco que a anterior deixou: as
     linhas entre a última onde ela pôs uma tecla sem pular célula livre e o topo do primeiro bloco empurrado (que pulou
     célula livre para caber) que desce abaixo dela. A linha só entra no buraco inteira, sem encostar no bloco empurrado
     e sem ocupar mais linhas visuais do que numa página vazia; a seguinte volta para depois da tecla mais baixa (ou para
     o que sobrou do buraco). junta: e fica inteira numa página quando cabe numa página vazia */
  function fluxoPerfil(face, cols, rows, porLinha, junta) {
    var paginas = [], linhas = linhasDoDono(face), o = null, pg = null, cur = 0, r, j, k, sp, pos, it, bandRow, lowestRow,
      pushed, next, holeFrom, holeTo, inHole, limit, q;
    function nova() { o = ocupacao({ cols: cols, rows: rows }); pg = []; paginas.push(pg); cur = 0; next = 0; holeFrom = -1; }
    /* quantas linhas visuais o grupo ocupa posto a partir de desde, sem passar da linha ate (exclusiva); -1 se não cabe */
    function linhasUsadas(grupo, oc, desde, ate) {
      var t = copiaOcupacao(oc), c = desde, vistas = {}, n = 0, q2, s2, p2, r2;
      for (q2 = 0; q2 < grupo.length; q2++) {
        s2 = spanIn(grupo[q2], cols, rows); p2 = lugarLivre(t, cols, rows, c, s2);
        if (p2 < 0) { return -1; }
        r2 = Math.floor(p2 / cols);
        if (r2 + s2.h > ate) { return -1; }
        if (!vistas[r2]) { vistas[r2] = true; n++; }
        marcar(t, { c: p2 % cols, r: r2, w: s2.w, h: s2.h }); c = p2 + s2.w;
      }
      return n;
    }
    function cabe(grupo, oc, desde) { return linhasUsadas(grupo, oc, desde, rows) >= 0; }
    function cabeNoBuraco(grupo) {
      var n = linhasUsadas(grupo, o, holeFrom * cols, holeTo);
      return n >= 0 && n <= linhasUsadas(grupo, ocupacao({ cols: cols, rows: rows }), 0, rows);
    }
    nova();
    for (r = 0; r < linhas.length; r++) {
      if (!linhas[r].length) { continue; }
      inHole = false;
      if (porLinha) {
        if (cur % cols) { cur += cols - cur % cols; }
        if (holeFrom >= 0 && cabeNoBuraco(linhas[r])) {
          cur = holeFrom * cols; inHole = true;
        } else if (junta && pg.length && !cabe(linhas[r], o, cur) && cabe(linhas[r], ocupacao({ cols: cols, rows: rows }), 0)) {
          nova();
        }
      }
      bandRow = -1; lowestRow = -1; pushed = [];
      for (j = 0; j < linhas[r].length; j++) {
        k = linhas[r][j]; sp = spanIn(k, cols, rows);
        pos = lugarLivre(o, cols, rows, cur, sp);
        if (pos < 0) { nova(); bandRow = -1; lowestRow = -1; pushed = []; pos = lugarLivre(o, cols, rows, 0, sp); }
        it = { k: k, c: pos % cols, r: Math.floor(pos / cols), w: sp.w, h: sp.h };
        if (skipsFreeCell(o, cols, cur, pos)) { pushed.push(it); } else if (it.r > bandRow) { bandRow = it.r; }
        if (it.r > lowestRow) { lowestRow = it.r; }
        marcar(o, it); pg.push(it); cur = pos + sp.w;
      }
      if (porLinha) {
        if (bandRow < 0) { bandRow = lowestRow; }
        limit = inHole ? holeTo : rows;
        for (q = 0; q < pushed.length; q++) {
          if (pushed[q].r + pushed[q].h - 1 > bandRow) { limit = Math.min(limit, Math.max(pushed[q].r, bandRow + 1)); }
        }
        if (!inHole) { next = lowestRow + 1; }
        holeTo = Math.min(limit, next);
        holeFrom = bandRow + 1 < holeTo ? bandRow + 1 : -1;
        cur = next * cols;
      }
    }
    return paginas;
  }
  /* 'literal': a grade salva, paginada por linhas salvas inteiras */
  function literalPerfil(face, rows) {
    var linhas = linhasDoDono(face), n = linhas.length, paginas = [], pg = null, usado = 0, r = 0, fim, a, j, k;
    while (n > 0 && !linhas[n - 1].length) { n--; }
    function nova() { pg = []; paginas.push(pg); usado = 0; }
    while (r < n) {
      fim = r;
      for (a = r; a <= fim && a < n; a++) {
        for (j = 0; j < linhas[a].length; j++) {
          k = linhas[a][j];
          if (a + k.h - 1 > fim) { fim = a + k.h - 1; }
        }
      }
      if (fim > n - 1) { fim = n - 1; }
      if (!pg || (usado > 0 && usado + (fim - r + 1) > rows && fim - r + 1 <= rows)) { nova(); }
      for (a = r; a <= fim; a++) {
        if (usado >= rows) { nova(); }
        for (j = 0; j < linhas[a].length; j++) {
          k = linhas[a][j];
          pg.push({ k: k, c: k.c, r: usado, w: k.w, h: Math.min(k.h, rows - usado) });
        }
        usado++;
      }
      r = fim + 1;
    }
    /* linhas vazias seguidas (ou um span cortado) que cobrem uma página inteira não viram página em branco */
    for (a = paginas.length - 1; a >= 0; a--) { if (!paginas[a].length) { paginas.splice(a, 1); } }
    if (!paginas.length) { nova(); }
    return paginas;
  }
  function perfilRefluxo(face, classe, m, op) {
    var maxCols, rows, alvo, cols, paginas, modo, porLinha, emFila, usadas = 0, i, j, it, g, out = [], teto, rg;
    if (classe === CP) {
      maxCols = (m.w - 2 * m.gap) / 3 >= LIMIARES.colunaPerfil ? 3 : 2; alvo = 88;
    } else if (classe === TP) {
      maxCols = 4; alvo = 150;
    } else {
      maxCols = Math.max(1, Math.floor((m.w + m.gap) / (LIMIARES.colunaPerfil + m.gap))); alvo = classe === CD ? 88 : 96;
    }
    while (maxCols > 1 && (m.w - (maxCols - 1) * m.gap) / maxCols < m.toque) { maxCols--; }
    rows = linhasClasse(classe, m, alvo);
    if (maxCols >= face.cols) {
      cols = face.cols; modo = 'literal'; paginas = literalPerfil(face, rows);
    } else {
      cols = maxCols;
      emFila = fluxoPerfil(face, cols, rows, false, false);
      if (celular(classe) && op && op.perfilCelular === 'em-fila') {
        /* o dono escolheu a fila no celular (ui.deck.perfilCelular) */
        modo = 'em-fila'; paginas = emFila;
      } else {
        porLinha = fluxoPerfil(face, cols, rows, true, true);
        if (porLinha.length > emFila.length) { porLinha = fluxoPerfil(face, cols, rows, true, false); }
        if (emFila.length < porLinha.length) { modo = 'em-fila'; paginas = emFila; } else { modo = 'por-linha'; paginas = porLinha; }
      }
    }
    rg = rows;
    if (paginas.length === 1) {
      for (j = 0; j < paginas[0].length; j++) { it = paginas[0][j]; if (it.r + it.h > usadas) { usadas = it.r + it.h; } }
      teto = Math.max(1.3 * (m.w - (cols - 1) * m.gap) / cols, alvo);
      rg = Math.max(1, usadas);
      while (rg < rows && (m.h - (rg - 1) * m.gap) / rg > teto) { rg++; }
    }
    g = marcarFolga(gradeDe(m, cols, rg), classe);
    for (i = 0; i < paginas.length; i++) {
      var bl = [];
      for (j = 0; j < paginas[i].length; j++) {
        it = paginas[i][j];
        bl.push(saida({ id: it.k.id, tipo: 'tecla', papel: 'tecla', src: it.k.key, c: it.c, r: it.r, w: it.w, h: it.h, alvos: 1 }, g, i));
      }
      out.push({ alvos: bl.length, blocos: bl });
    }
    var res = resultado(classe, m, g, out, []);
    res.refluxo = modo;
    return res;
  }

  /* perfil no tablet em pé (direto ou no recuo do tablet deitado): com a pele v1 não há faixa no pé, como na V1; se
     a primeira passada der mais de uma página, os pontinhos precisam de lugar e o motor refaz a conta com a faixa de
     24 px (mais a área segura de baixo). A pele v2 já tem o pé de 40 (32) */
  var PROFILE_STRIP = 24;
  function tabletProfile(face, classe, m, vp, op, pele, reserva, noFlexGap) {
    var res = perfilRefluxo(face, classe, m, op), mf;
    if (pele !== 'v1' || res.paginas.length < 2) { return res; }
    mf = metricas(classe, vp, 'perfil', pele);
    mf.faixa = PROFILE_STRIP; mf.base = PROFILE_STRIP + mf.safe.b; mf.h = mf.vh - mf.y - mf.base;
    return perfilRefluxo(face, classe, reserveTop(mf, reserva, noFlexGap), op);
  }

  /* opcoes.classe (opcional): força a classe (o deck usa para conferir; o padrão é a classe da tela medida) */
  function calcular(face, vp, op) {
    if (face.tipo === 'face') { face = faceDeDoc(face); }   /* o documento do servidor (loadFace) vira a face do motor */
    var perfil = face.tipo === 'perfil', tipo = perfil ? 'perfil' : 'face', pele = op && op.pele === 'v2' ? 'v2' : 'v1',
      reserva = op ? num(op.reservaTopo) : 0, noFlexGap = perfil && pele === 'v1' && !!op && op.semFlexGap === true,
      classe = op && op.classe && indice2(CLASSES, op.classe) >= 0 ? op.classe : classeDe(vp),
      m = reserveTop(metricas(classe, vp, tipo, pele), reserva, noFlexGap), res, g, mt, spec, minW;
    if (classe === TD) {
      /* o arranjo salvo só vale se as células dele (depois da reserva do topo) têm a largura que os desenhos pedem (104 px
         nas faces V2; o toque de 88 nos perfis, que são teclas simples, com as métricas do perfil) e o toque de altura;
         senão (janela do PC, tablet deitado estreito, tela dividida) a face é derivada como no tablet em pé, e fica o
         aviso */
      spec = perfil ? { cols: face.cols, rows: face.rows } : (usaLarga(face, vp) ? face.larga : face.base);
      g = gradeDe(m, spec.cols, spec.rows);
      minW = perfil ? m.toque : LIMIARES.celulaSalva;
      if (g.cw >= minW && g.ch >= m.toque) {
        return perfil ? perfilTabletDeitado(face, m) : tabletDeitado(face, vp, m);
      }
      mt = reserveTop(metricas(TP, vp, tipo, pele), reserva, noFlexGap);
      res = perfil ? tabletProfile(face, TP, mt, vp, op, pele, reserva, noFlexGap) : derivar(face, TP, vp, mt, op);
      res.avisos.push((face.nome || face.id) + ': o arranjo salvo não cabe nesta tela (células de ' + Math.floor(g.cw) + ' × ' +
        Math.floor(g.ch) + ' px; o mínimo é ' + minW + ' × ' + m.toque + '); derivado como tablet em pé');
      res.recuo = true;
      return res;
    }
    if (perfil) { return classe === TP ? tabletProfile(face, TP, m, vp, op, pele, reserva, noFlexGap) : perfilRefluxo(face, classe, m, op); }
    return derivar(face, classe, vp, m, op);
  }
  function indice2(arr, v) { var i; for (i = 0; i < arr.length; i++) { if (arr[i] === v) { return i; } } return -1; }

  /* ================= partes do Contexto =================
     O Contexto tem lugar e tamanho fixos na face; por dentro ele mostra o que importa no estado. As partes são
     medidas em células do próprio bloco. Quando falta altura, as partes ficam lado a lado; quando falta largura,
     fica só a primeira (a mais importante: a sala na chamada, o pedido no alerta). No tablet deitado o resultado é
     o mesmo da prévia aprovada. */
  function P(tipo, c, r, w, h) { return { tipo: tipo, c: c, r: r, w: w, h: h }; }
  function partesContexto(c, b, g) {
    var es = c.estado, w = b.w, h = b.h, cw = g ? g.cw : 150, gap = g ? g.gap : 16, cima, baixo, toque = c.cel ? 56 : 88;
    function px(n) { return n * cw + (n - 1) * gap; }
    var cabeMic = w >= 2 && px(w - 1) >= 140;
    /* duas partes numa linha: a principal com w-2 colunas e a outra com 2, cada uma com pelo menos 140 px (190 com
       a escala maior do celular deitado com folga) */
    var parte = g && g.folga ? 190 : 140, lado2 = w >= 3 && px(w - 2) >= parte && px(2) >= parte;
    if (c.face === 'mesa') {
      if (es === 'calmo') {
        if (c.tema === 'madrugada') { return []; }
        return [P(h >= 2 ? 'sessao' : 'sessaoCurta', 0, 0, w, h)];
      }
      if (h >= 2) {
        cima = Math.ceil(h / 2); baixo = h - cima;
        return es === 'chamada' ? [P('sala', 0, 0, w, cima), P('sessaoCurta', 0, cima, w, baixo)]
          : [P('pedido', 0, 0, w, cima), P('cpuAlerta', 0, cima, w, baixo)];
      }
      /* uma linha: a sala com a sessão ao lado, cada uma com 140 px (190 com folga): a sala baixa e a sessão curta cabem */
      if (es === 'chamada') { return lado2 ? [P('sala', 0, 0, w - 2, 1), P('sessaoCurta', w - 2, 0, 2, 1)] : [P('sala', 0, 0, w, 1)]; }
      /* alerta: o pedido e a CPU quente; sem 320 px, a CPU estreita numa coluna (65 px bastam: CPU, 88 °C, quente) */
      if (px(w) >= 320 && w >= 3) { return [P('pedido', 0, 0, w - 2, 1), P('cpuAlerta', w - 2, 0, 2, 1)]; }
      if (w >= 2 && px(w - 1) >= 200 && px(1) >= toque) { return [P('pedido', 0, 0, w - 1, 1), P('cpuAlerta', w - 1, 0, 1, 1)]; }
      return [P('pedido', 0, 0, w, 1)];
    }
    if (c.face === 'tocando') {
      if (es === 'calmo') { return []; }
      if (es === 'chamada') {
        /* a sala precisa de uns 150 px no celular (140 no tablet); sem lugar para os dois, fica o microfone (a ação
           da chamada) e a sala fica na Mesa */
        if (!(w >= 2 && px(w - 1) >= (c.cel ? 150 : 140))) { return [P('mic', 0, 0, w, 1)]; }
        return cabeMic ? [P('mic', 0, 0, 1, 1), P('sala', 1, 0, w - 1, 1)] : [P('sala', 0, 0, w, 1)];
      }
      return cabeMic ? [P('cpuAlerta', 0, 0, 1, 1), P('pedido', 1, 0, w - 1, 1)] : [P('pedido', 0, 0, w, 1)];
    }
    if (es === 'calmo') { return [P('sessoes', 0, 0, w, h)]; }
    /* uma linha (celular deitado baixo): a sala ou o pedido, e a lista das sessões ao lado (ela é do sistema) */
    if (h < 2) { return lado2 ? [P(es === 'chamada' ? 'sala' : 'pedido', 0, 0, w - 2, 1), P('sessoes', w - 2, 0, 2, 1)] : [P(es === 'chamada' ? 'sala' : 'pedido', 0, 0, w, 1)]; }
    if (es === 'chamada') {
      return cabeMic ? [P('mic', 0, 0, 1, 1), P('sala', 1, 0, w - 1, 1), P('sessoes', 0, 1, w, h - 1)]
        : [P('sala', 0, 0, w, 1), P('sessoes', 0, 1, w, h - 1)];
    }
    return [P('pedido', 0, 0, w, 1), P('sessoes', 0, 1, w, h - 1)];
  }

  /* ================= as partes que o servidor mandou =================
     O servidor decora o Contexto com a lista das partes (ctx.partes) em ordem de prioridade. O lugar de cada uma sai das
     vagas do partesContexto, que não muda:
       1. os tipos desconhecidos saem;
       2. corta-se no número de vagas, descartando do fim;
       3. cada tipo vai para a vaga do mesmo tipo (a 'sessao' casa com a vaga 'sessaoCurta');
       4. os que sobraram ocupam as vagas livres, na ordem das vagas;
       5. a vaga que continua livre é absorvida pela parte vizinha que divide com ela uma aresta inteira (a anterior
          primeiro), até parar.
     A saída vem na ordem das vagas; vaga é o tipo da prévia (o desenho que o lugar pede). */
  var PARTES_SERVIDOR = { pedido: true, sessao: true, sessoes: true, sala: true, mic: true, cpuAlerta: true };
  function mesmaVaga(tipo, vaga) { return vaga === tipo || (tipo === 'sessao' && vaga === 'sessaoCurta'); }
  /* a e b se tocam por uma aresta inteira (os dois lados iguais): a união dos dois ainda é um retângulo */
  function arestaInteira(a, b) {
    if (a.r === b.r && a.h === b.h) { return a.c + a.w === b.c || b.c + b.w === a.c; }
    if (a.c === b.c && a.w === b.w) { return a.r + a.h === b.r || b.r + b.h === a.r; }
    return false;
  }
  function uniaoCaixas(a, b) {
    var c = Math.min(a.c, b.c), r = Math.min(a.r, b.r);
    return { c: c, r: r, w: Math.max(a.c + a.w, b.c + b.w) - c, h: Math.max(a.r + a.h, b.r + b.h) - r };
  }
  function encaixarContexto(c, b, g, tipos) {
    var vagas = partesContexto(c, b, g), lista = [], atrib = [], caixa = [], sobra = [], saidaPartes = [], i, j, k, achou, mudou, ordem;
    if (Array.isArray(tipos)) {
      for (i = 0; i < tipos.length; i++) { if (typeof tipos[i] === 'string' && own(PARTES_SERVIDOR, tipos[i])) { lista.push(tipos[i]); } }
    }
    lista = lista.slice(0, vagas.length);
    for (j = 0; j < vagas.length; j++) { atrib.push(null); caixa.push({ c: vagas[j].c, r: vagas[j].r, w: vagas[j].w, h: vagas[j].h }); }
    for (i = 0; i < lista.length; i++) {
      achou = false;
      for (j = 0; j < vagas.length && !achou; j++) {
        if (atrib[j] === null && mesmaVaga(lista[i], vagas[j].tipo)) { atrib[j] = lista[i]; achou = true; }
      }
      if (!achou) { sobra.push(lista[i]); }
    }
    for (i = 0; i < sobra.length; i++) {
      achou = false;
      for (j = 0; j < vagas.length && !achou; j++) { if (atrib[j] === null) { atrib[j] = sobra[i]; achou = true; } }
    }
    mudou = true;
    while (mudou) {
      mudou = false;
      for (j = 0; j < vagas.length && !mudou; j++) {
        if (atrib[j] !== null || caixa[j] === null) { continue; }
        ordem = [];
        for (k = j - 1; k >= 0; k--) { ordem.push(k); }
        for (k = j + 1; k < vagas.length; k++) { ordem.push(k); }
        for (k = 0; k < ordem.length && !mudou; k++) {
          if (atrib[ordem[k]] !== null && arestaInteira(caixa[ordem[k]], caixa[j])) {
            caixa[ordem[k]] = uniaoCaixas(caixa[ordem[k]], caixa[j]); caixa[j] = null; mudou = true;
          }
        }
      }
    }
    for (j = 0; j < vagas.length; j++) {
      if (atrib[j] !== null) { saidaPartes.push({ tipo: atrib[j], vaga: vagas[j].tipo, c: caixa[j].c, r: caixa[j].r, w: caixa[j].w, h: caixa[j].h }); }
    }
    return saidaPartes;
  }

  /* ================= tipo do bloco pela ação da tecla =================
     A tabela tipo <-> ação do contrato com o servidor. O servidor decora e despacha pela ação; o deck e o motor escolhem
     o desenho e a forma pelo tipo. O tipo 'agora' vira 'capa' ou 'faixa' pela vista da tecla. Qualquer outra ação, e a
     tecla sem ação, é uma tecla comum. */
  var TIPO_POR_ACAO = {
    'clock:big': 'hora', 'context:auto': 'contexto',
    'discord:toggle_mute': 'mic', 'discord:toggle_deafen': 'surdo', 'discord:ptt': 'falar', 'discord:open': 'focar',
    'stats:cpu_temp': 'grande', 'stats:cpu': 'grande', 'stats:gpu_temp': 'grande', 'stats:gpu': 'grande', 'stats:ram': 'grande',
    'ai:claude': 'grandeIa', 'claude:summary': 'sessoes'
  };
  var K_POR_ACAO = { 'stats:cpu_temp': 'cpu', 'stats:cpu': 'cpu', 'stats:gpu_temp': 'gpu', 'stats:gpu': 'gpu', 'stats:ram': 'ram' };
  var TIPO_MIDIA = { prev: 'prev', play_pause: 'pause', next: 'next' };
  function tipoDe(key) {
    var a = key && typeof key === 'object' ? key.actionId : null, i, prefixo, cmd;
    if (typeof a !== 'string') { return 'tecla'; }
    if (own(TIPO_POR_ACAO, a)) { return TIPO_POR_ACAO[a]; }
    i = a.indexOf(':');
    if (i < 0) { return 'tecla'; }
    prefixo = a.slice(0, i); cmd = a.slice(i + 1);
    if (prefixo === 'vol_slider') { return 'volume'; }
    if (prefixo !== 'player' && prefixo !== 'spotify' && prefixo !== 'media') { return 'tecla'; }
    if (cmd === 'now_playing' && prefixo !== 'media') { return key.vista === 'capa' ? 'capa' : (key.vista === 'faixa' ? 'faixa' : 'agora'); }
    return own(TIPO_MIDIA, cmd) ? TIPO_MIDIA[cmd] : 'tecla';
  }
  function kDe(key) {
    var a = key && typeof key === 'object' ? key.actionId : null;
    return typeof a === 'string' && own(K_POR_ACAO, a) ? K_POR_ACAO[a] : undefined;
  }

  /* ================= a face a partir do documento do servidor =================
     doc = { id, name, rows, cols, keys, larga?: { rows, cols, keys } } (a loadFace; keys na ordem do índice, as da base
     densas). Um bloco por tecla da base com uid e com ação (hasAction), com o uid como id do bloco e a célula pelo índice.
     A larga só posiciona: a tecla de mesmo uid em larga.keys dá a célula da variante larga, no formato do disco
     ({ index, uid, colSpan?, rowSpan? }) ou no da loadFace (mesclada, com baseIndex); os spans são os dela. Larga ausente,
     malformada, ou tecla sem par nela: o bloco fica sem larga. O documento nunca é alterado. */
  function dimensao(v) { return isCount(v) && v > 0 ? v : 0; }
  function spanMais(v) { v = parseInt(v, 10); return v > 1 ? v : 1; }
  /* a célula [coluna, linha, largura, altura] de uma tecla numa grade de cols x rows, ou null se cair fora dela */
  function celulaDe(k, cols, rows) {
    var c, r;
    if (!isCount(k.index)) { return null; }
    c = k.index % cols; r = Math.floor(k.index / cols);
    if (r >= rows) { return null; }
    return [c, r, Math.min(spanMais(k.colSpan), cols - c), Math.min(spanMais(k.rowSpan), rows - r)];
  }
  function faceDeDoc(doc) {
    var cols = dimensao(doc.cols) || 1, rows = dimensao(doc.rows) || 1, keys = Array.isArray(doc.keys) ? doc.keys : [], cand = [], ids,
      lg = doc.larga, lc = 0, lr = 0, larga = null, porUid = {}, blocos = [], face, i, k, c, tipo, bloco, kl, cl, fm;
    for (i = 0; i < keys.length; i++) {
      k = keys[i];
      if (k && typeof k === 'object' && typeof k.uid === 'string' && k.uid && hasAction(k)) { cand.push(k); }
    }
    /* a mesma definição de uid válido do blockIds (texto, fora da forma k<n> e do Object.prototype, único); o índice -1
       faz o recuo ('k-1') nunca igualar um uid recusado */
    ids = blockIds(cand.map(function (x) { return { index: -1, uid: x.uid }; }));
    if (lg && typeof lg === 'object' && !Array.isArray(lg) && Array.isArray(lg.keys) && dimensao(lg.cols) && dimensao(lg.rows)) {
      lc = lg.cols; lr = lg.rows; larga = { cols: lc, rows: lr };
      for (i = 0; i < lg.keys.length; i++) {
        kl = lg.keys[i];
        if (kl && typeof kl === 'object' && typeof kl.uid === 'string' && !own(porUid, '$' + kl.uid)) { porUid['$' + kl.uid] = kl; }
      }
    }
    for (i = 0; i < cand.length; i++) {
      k = cand[i];
      if (ids[i] !== k.uid) { continue; }
      c = celulaDe(k, cols, rows);
      if (!c) { continue; }
      tipo = tipoDe(k);
      bloco = { id: k.uid, tipo: tipo, k: kDe(k), prio: k.prio, base: c };
      if (larga && own(porUid, '$' + k.uid)) {
        cl = celulaDe(porUid['$' + k.uid], lc, lr);
        if (cl) { bloco.larga = cl; }
      }
      fm = own(FORMAS_FACE, doc.id) && own(FORMAS_FACE[doc.id], tipo) ? FORMAS_FACE[doc.id][tipo] : undefined;
      bloco.formas = fm;
      blocos.push(bloco);
    }
    face = { id: doc.id, nome: doc.name, base: { cols: cols, rows: rows }, blocos: blocos };
    if (larga) { face.larga = larga; }
    return face;
  }

  /* ================= faces de demonstração (o arranjo salvo, editado no gerenciador para o tablet deitado) =================
     base/larga: [coluna, linha, largura, altura]. prio: o que fica na 1ª página quando falta lugar.
     formas: sobreposições por classe (o tamanho preferido e mínimo do bloco naquela classe). */
  /* formas da prévia por classe, por face e tipo de bloco (C6): regra do motor, não dado do ajuste. O faceDeDoc as põe nos
     blocos do documento e o FACES (a face de demonstração) lê daqui, então os dois desenham igual */
  var FORMAS_FACE = {
    tocando: {
      hora: { 'tablet-empe': { w: 2 }, 'celular-empe': { w: 2 }, 'celular-deitado': { w: 2, ordem: 1 } },
      contexto: { 'celular-empe': { w: 2 } }
    },
    sistema: { hora: { 'celular-deitado': { lado: 'dir' } } }
  };
  var FACES = {
    mesa: { id: 'mesa', nome: 'Mesa', base: { cols: 6, rows: 4 }, larga: { cols: 7, rows: 4 }, blocos: [
      { id: 'hora', tipo: 'hora', prio: 100, base: [0, 0, 4, 2], larga: [0, 0, 5, 2] },
      { id: 'mic', tipo: 'mic', prio: 95, base: [4, 0], larga: [5, 0] },
      { id: 'surdo', tipo: 'surdo', prio: 90, base: [5, 0], larga: [6, 0] },
      { id: 'falar', tipo: 'falar', prio: 85, base: [4, 1], larga: [5, 1] },
      { id: 'focar', tipo: 'focar', prio: 65, base: [5, 1], larga: [6, 1] },
      { id: 'agora', tipo: 'agora', prio: 70, base: [0, 2, 3, 2], larga: [0, 2, 3, 2] },
      { id: 'ctx', tipo: 'contexto', prio: 80, base: [3, 2, 3, 2], larga: [3, 2, 4, 2] }
    ] },
    tocando: { id: 'tocando', nome: 'Tocando', base: { cols: 7, rows: 5 }, larga: { cols: 8, rows: 5 }, blocos: [
      { id: 'capa', tipo: 'capa', prio: 90, base: [0, 0, 4, 4], larga: [0, 0, 4, 4] },
      { id: 'prev', tipo: 'prev', prio: 96, base: [0, 4], larga: [0, 4] },
      { id: 'pause', tipo: 'pause', prio: 100, base: [1, 4, 2, 1], larga: [1, 4, 2, 1] },
      { id: 'next', tipo: 'next', prio: 95, base: [3, 4], larga: [3, 4] },
      { id: 'hora', tipo: 'hora', prio: 80, base: [4, 0, 3, 1], larga: [4, 0, 4, 1], formas: FORMAS_FACE.tocando.hora },
      { id: 'ctx', tipo: 'contexto', prio: 65, base: [4, 1, 3, 1], larga: [4, 1, 4, 1], formas: FORMAS_FACE.tocando.contexto },
      { id: 'faixa', tipo: 'faixa', prio: 85, base: [4, 2, 3, 2], larga: [4, 2, 4, 2] },
      { id: 'vol', tipo: 'volume', prio: 70, base: [4, 4, 3, 1], larga: [4, 4, 4, 1] }
    ] },
    sistema: { id: 'sistema', nome: 'Sistema', base: { cols: 6, rows: 4 }, larga: { cols: 7, rows: 4 }, blocos: [
      { id: 'cpu', tipo: 'grande', k: 'cpu', prio: 85, base: [0, 0, 2, 2], larga: [0, 0, 2, 2] },
      { id: 'gpu', tipo: 'grande', k: 'gpu', prio: 80, base: [2, 0, 2, 2], larga: [2, 0, 2, 2] },
      { id: 'ram', tipo: 'grande', k: 'ram', prio: 75, base: [0, 2, 2, 2], larga: [0, 2, 2, 2] },
      { id: 'ia', tipo: 'grandeIa', prio: 70, base: [2, 2, 2, 2], larga: [2, 2, 2, 2] },
      { id: 'hora', tipo: 'hora', prio: 100, base: [4, 0, 2, 1], larga: [4, 0, 3, 1], formas: FORMAS_FACE.sistema.hora },
      { id: 'ctx', tipo: 'contexto', prio: 90, base: [4, 1, 2, 3], larga: [4, 1, 3, 3] }
    ] },
    /* perfil comum feito no editor de grade: o "Discord" de 3x5 do servidor, com rótulos e ícones de demonstração */
    /* o perfil "Discord" do servidor (server/src/profiles/discord.js), com os nomes no tom da V2 */
    perfil: { id: 'perfil', nome: 'Discord', tipo: 'perfil', rows: 3, cols: 5, keys: [
      { index: 0, title: 'Microfone', icon: 'mic_on', actionId: 'discord:toggle_mute', sw: 'mic' },
      { index: 1, title: 'Surdo', icon: 'headphone', actionId: 'discord:toggle_deafen', sw: 'surdo' },
      { index: 2, title: 'Falar', icon: 'ptt', actionId: 'discord:ptt', sw: 'falar' },
      { index: 3, title: 'Discord', icon: 'discord', actionId: 'discord:open' },
      { index: 4, title: '' }, /* vazia, como no server/src/profiles/discord.js: o refluxo pula */
      { index: 5, title: 'Busca rápida', icon: 'grid', actionId: 'discord:quick_switcher' },
      { index: 6, title: 'Caixa de entrada', icon: 'bell', actionId: 'discord:inbox' },
      { index: 7, title: 'Canal anterior', icon: 'prev', actionId: 'discord:prev_channel' },
      { index: 8, title: 'Próximo canal', icon: 'next', actionId: 'discord:next_channel' },
      { index: 9, title: 'Marcar lido', icon: 'chat', actionId: 'discord:mark_read' },
      { index: 10, title: 'Volume +', icon: 'vol_up', actionId: 'media:vol_up' },
      { index: 11, title: 'Volume −', icon: 'vol_down', actionId: 'media:vol_down' },
      { index: 12, title: 'Mudo do PC', icon: 'volume_mute', actionId: 'media:mute' },
      { index: 13, title: 'Tocar / pausar', icon: 'pause', actionId: 'media:play_pause', sw: 'pause' },
      { index: 14, title: 'Principal', icon: 'home', actionId: 'switch:default' }
    ] }
  };

  /* ================= telas simuladas (SÓ para a prévia, a galeria e os testes) =================
     calcular() nunca lê esta tabela: ela só fornece um viewport medido de exemplo. [largura, altura, [topo, direita,
     baixo, esquerda]] em CSS px, aproximados. Sem "modo" no hash o tablet usa "cheia", o palco da prévia aprovada. */
  var SIMULACAO = {
    ipad2: { nome: 'Tablet da mesa', tablet: true, orient: 'paisagem', modo: 'cheia', telas: {
      paisagem: { cheia: [1024, 768, [0, 0, 0, 0]], app: [1024, 768, [20, 0, 0, 0]], navegador: [1024, 690, [0, 0, 0, 0]] },
      retrato: { cheia: [768, 1024, [0, 0, 0, 0]], app: [768, 1024, [20, 0, 0, 0]], navegador: [768, 946, [0, 0, 0, 0]] } } },
    ipadair: { nome: 'Tablet novo', tablet: true, orient: 'paisagem', modo: 'cheia', telas: {
      paisagem: { cheia: [1180, 820, [0, 0, 0, 0]], app: [1180, 820, [24, 0, 20, 0]], navegador: [1180, 746, [0, 0, 0, 0]] },
      retrato: { cheia: [820, 1180, [0, 0, 0, 0]], app: [820, 1180, [24, 0, 20, 0]], navegador: [820, 1106, [0, 0, 0, 0]] } } },
    iphone: { nome: 'Celular', orient: 'retrato', modo: 'app', telas: {
      retrato: { app: [393, 852, [59, 0, 34, 0]], navegador: [393, 659, [0, 0, 0, 0]] },
      paisagem: { app: [852, 393, [0, 59, 21, 59]], navegador: [852, 340, [0, 59, 21, 59]] } } },
    iphonese: { nome: 'Celular compacto', orient: 'retrato', modo: 'app', telas: {
      retrato: { app: [375, 667, [20, 0, 0, 0]], navegador: [375, 548, [0, 0, 0, 0]] },
      paisagem: { app: [667, 375, [0, 0, 0, 0]], navegador: [667, 325, [0, 0, 0, 0]] } } },
    android: { nome: 'Android pequeno', orient: 'retrato', modo: 'navegador', telas: {
      retrato: { navegador: [360, 560, [0, 0, 0, 0]], cheia: [360, 640, [0, 0, 0, 0]] },
      paisagem: { navegador: [592, 280, [0, 0, 0, 0]], cheia: [640, 360, [0, 0, 0, 0]] } } },
    /* telas comuns que a 1ª versão não simulava (pedidas pela crítica): celular grande, Android grande (com o recorte
       da câmera na lateral quando deitado em tela cheia) e um celular pequeno de 4 polegadas, o único que, deitado no
       navegador, cai no celular deitado baixo */
    iphonemax: { nome: 'Celular grande', orient: 'retrato', modo: 'app', telas: {
      retrato: { app: [430, 932, [59, 0, 34, 0]], navegador: [430, 739, [0, 0, 0, 0]] },
      paisagem: { app: [932, 430, [0, 59, 21, 59]], navegador: [932, 360, [0, 59, 21, 59]] } } },
    androidg: { nome: 'Android grande', orient: 'retrato', modo: 'navegador', telas: {
      retrato: { navegador: [412, 780, [0, 0, 0, 0]], cheia: [412, 915, [24, 0, 24, 0]] },
      paisagem: { navegador: [915, 332, [0, 0, 0, 0]], cheia: [915, 412, [0, 0, 0, 32]] } } },
    iphone5: { nome: 'Celular pequeno', orient: 'retrato', modo: 'navegador', telas: {
      retrato: { app: [320, 568, [20, 0, 0, 0]], navegador: [320, 460, [0, 0, 0, 0]] },
      paisagem: { app: [568, 320, [0, 0, 0, 0]], navegador: [568, 212, [0, 0, 0, 0]] } } }
  };
  /* um viewport de exemplo por classe (para o gerenciador desenhar cada classe): [aparelho, orientação, modo] */
  var EXEMPLOS = {};
  EXEMPLOS[TD] = ['ipad2', 'paisagem', 'cheia']; EXEMPLOS[TP] = ['ipad2', 'retrato', 'cheia'];
  EXEMPLOS[CP] = ['iphone', 'retrato', 'app']; EXEMPLOS[CD] = ['iphone', 'paisagem', 'app'];
  EXEMPLOS[CB] = ['iphone5', 'paisagem', 'navegador'];
  /* devolve { w, h, safe, aparelho, orient, modo } ou null; orient e modo caem no padrão do aparelho */
  function simular(aparelho, orient, modo) {
    var a = SIMULACAO[aparelho], t, o, md;
    if (!a) { return null; }
    o = a.telas[orient] ? orient : a.orient;
    t = a.telas[o];
    md = t[modo] ? modo : (t[a.modo] ? a.modo : (function () { var k; for (k in t) { if (t.hasOwnProperty(k)) { return k; } } return null; }()));
    return { w: t[md][0], h: t[md][1], safe: seguro(t[md][2]), aparelho: aparelho, orient: o, modo: md };
  }

  return {
    SIMULACAO: SIMULACAO, simular: simular, EXEMPLOS: EXEMPLOS,
    CLASSES: CLASSES, NOMES: NOMES, LIMIARES: LIMIARES, FORMAS: FORMAS, FACES: FACES,
    classeDe: classeDe, celular: celular, metricas: metricas, gradeClasse: gradeClasse, gradeDe: gradeDe,
    retangulo: retangulo, raio: raio, calcular: calcular, partesContexto: partesContexto, seguro: seguro,
    hasAction: hasAction, keySpan: keySpan, blockIds: blockIds, literalCells: literalCells,
    tipoDe: tipoDe, kDe: kDe, FORMAS_FACE: FORMAS_FACE, faceDeDoc: faceDeDoc, areaUtil: areaUtil, usaLarga: usaLarga,
    encaixarContexto: encaixarContexto
  };
}));
