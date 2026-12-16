// Motor de layout da V2 (server/web/layout.js): a regressão do tablet deitado contra a fixture congelada do deck
// aprovado, as invariantes da prévia 2 (porte do teste-layout.js) em todas as telas, o retrato das classes derivadas,
// as correções 1 a 7 da seção 5 da spec (a 1 e a 7 também no deck-v1-literal.test.js), a paridade de hasAction e
// keySpan com o hasKeyAction e o spanOf do app.js, e o ES5 do arquivo.
// Uso: node deck-layout.test.js   (MATDECK_GRAVAR_RETRATO=1 regrava fixtures/layout-retrato.json e sai 0)
const fs = require('fs'); const path = require('path'); const vm = require('vm');
const L = require('../../web/layout.js');

const WEB = path.join(__dirname, '..', '..', 'web');
const FIX = path.join(__dirname, '..', 'fixtures');
const LEGACY_BUILD = path.join(__dirname, '..', '..', '..', 'scripts', 'legacy-build');
const RETRATO = path.join(FIX, 'layout-retrato.json');
const fx = JSON.parse(fs.readFileSync(path.join(FIX, 'layout-tablet-deitado.json'), 'utf8'));
const FACES_JSON = fs.readFileSync(path.join(FIX, 'layout-faces-previa.json'), 'utf8');
const faces = () => JSON.parse(FACES_JSON);   // cópia nova a cada uso: nenhum teste mexe na face de outro
const FACES = faces();
const NOMES_FACES = ['mesa', 'tocando', 'sistema'];
const SEM_SAFE = [0, 0, 0, 0];

let fails = 0, total = 0;
const check = (n, ok, extra) => { total++; console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
// verificações em massa (invariantes e retrato): só as falhas aparecem, até um limite
let massa = 0, massaFalhas = 0;
const ok = (c, ...a) => { massa++; total++; if (c) return; fails++; massaFalhas++; if (massaFalhas <= 60) console.log('FAIL', ...a); };

// o filtro de tecla vazia do deck: uma definição só, a do hasKeyAction do app.js (paridade conferida abaixo)
const temAcao = (k) => L.hasAction(k);
// teclas que precisam aparecer num perfil: as das células não cobertas (semântica da V1) que têm ação
const teclasComAcao = (face) => L.literalCells(face).filter((c) => temAcao(c.key));
const blocoDaTecla = (res, index) => { for (const p of res.paginas) for (const b of p.blocos) if (b.src && b.src.index === index) return b; return null; };
const telas36 = [];
for (const ap of Object.keys(L.SIMULACAO)) for (const o of Object.keys(L.SIMULACAO[ap].telas)) for (const md of Object.keys(L.SIMULACAO[ap].telas[o])) telas36.push({ nome: `${ap}/${o}/${md}`, vp: L.simular(ap, o, md) });

// ---------- retrato das classes derivadas (TP, CP, CD, CB) das 3 faces nas 36 telas simuladas ----------
function retratoAtual() {
    const out = [];
    for (const t of telas36) for (const f of NOMES_FACES) {
        const r = L.calcular(faces()[f], t.vp);
        if (r.classe === 'tablet-deitado') continue;
        out.push({ tela: t.nome, face: f, classe: r.classe, recuo: !!r.recuo, paginas: r.paginas.map((p) => p.blocos.map((b) => [b.id, b.c, b.r, b.w, b.h])) });
    }
    return out;
}
if (process.env.MATDECK_GRAVAR_RETRATO === '1') {
    const atual = retratoAtual();
    fs.writeFileSync(RETRATO, '[\n' + atual.map((e) => JSON.stringify(e)).join(',\n') + '\n]\n');
    console.log(`retrato regravado: ${atual.length} faces derivadas em ${telas36.length} telas -> ${path.relative(process.cwd(), RETRATO)}`);
    process.exit(0);
}

// ---------- API e UMD ----------
const EXPORTS = ['calcular', 'CLASSES', 'NOMES', 'LIMIARES', 'FORMAS', 'FACES', 'SIMULACAO', 'EXEMPLOS', 'simular', 'classeDe', 'celular', 'metricas', 'gradeClasse', 'gradeDe', 'retangulo', 'raio', 'partesContexto', 'seguro'];
check('exports da prévia 2 presentes', EXPORTS.every((k) => L[k] !== undefined), EXPORTS.filter((k) => L[k] === undefined));
const EXPORTS_V1 = ['hasAction', 'keySpan', 'blockIds', 'literalCells'];
check('exports da semântica da V1 presentes', EXPORTS_V1.every((k) => typeof L[k] === 'function'), EXPORTS_V1.filter((k) => typeof L[k] !== 'function'));
{
    const janela = {};
    vm.runInNewContext(fs.readFileSync(path.join(WEB, 'layout.js'), 'utf8'), { window: janela, Math, Number, isFinite, Object, Array, JSON });
    check('no navegador (sem module): window.MatDeckLayout', !!janela.MatDeckLayout && typeof janela.MatDeckLayout.calcular === 'function');
}
check('raio: round(min·0,2) limitado a [20, 34]', L.raio(100, 100) === 20 && L.raio(200, 150) === 30 && L.raio(400, 400) === 34 && L.raio(50, 300) === 20,
    [L.raio(100, 100), L.raio(200, 150), L.raio(400, 400), L.raio(50, 300)]);

// ---------- 1. regressão do tablet deitado contra a fixture congelada do deck aprovado ----------
check('fixture: origem é o deck aprovado', fx.origem.md5 === '4703b40a77f1a53f85c36df2ea59a410', fx.origem);
let nFixture = 0;
for (const t of fx.telas) {
    const face = FACES[t.face];
    const res = L.calcular(face, { w: t.w, h: t.h, safe: SEM_SAFE });
    nFixture++;
    check(`${t.face} ${t.w}x${t.h}: tablet deitado numa página`, res.classe === 'tablet-deitado' && res.paginas.length === 1, [res.classe, res.paginas.length]);
    for (const bl of t.blocos) {
        const b = res.porId[bl.id];
        nFixture++;
        check(`${t.face} ${t.w}x${t.h} ${bl.id}`, !!b && b.x === bl.rect.x && b.y === bl.rect.y && b.larg === bl.rect.w && b.alt === bl.rect.h, b && [b.x, b.y, b.larg, b.alt]);
    }
    for (const chave of Object.keys(t.contexto)) {
        const [estado, tema] = chave.split('/');
        const partes = L.partesContexto({ face: t.face, estado, tema }, res.porId.ctx, res.grade);
        nFixture++;
        check(`${t.face} ${t.w}x${t.h} partes do Contexto ${chave}`, JSON.stringify(partes) === JSON.stringify(t.contexto[chave]), partes);
    }
}
check(`fixture: ${nFixture} conferências (102 na prova de conceito)`, nFixture === 102, nFixture);

// ---------- 2. invariantes em todas as telas simuladas e numa malha de tamanhos ----------
// Partes do Contexto que podem sair fora do tablet deitado (decididas; cada uma continua na face dona dela)
const px = (g, n) => n * g.cw + (n - 1) * g.gap;
const cel = (r) => r.classe.indexOf('celular') === 0;
const parte = (g) => g.folga ? 190 : 140;
const lado2 = (r, g) => { const w = r.porId.ctx.w; return w >= 3 && px(g, w - 2) >= parte(g) && px(g, 2) >= parte(g); };
const EXCECOES = {
    'tocando/chamada/sala': (r, g) => cel(r) || px(g, r.porId.ctx.w - 1) < 140,
    'tocando/alerta/cpuAlerta': (r, g) => px(g, r.porId.ctx.w - 1) < 140,
    'sistema/chamada/mic': (r, g) => r.porId.ctx.h < 2 || px(g, r.porId.ctx.w - 1) < 140,
    'mesa/chamada/sessaoCurta': (r, g) => r.porId.ctx.h < 2 && !lado2(r, g),
    'mesa/alerta/cpuAlerta': (r, g) => r.porId.ctx.h < 2 && !(px(g, r.porId.ctx.w - 1) >= 200 && g.cw >= r.metricas.toque),
    'sistema/chamada/sessoes': (r, g) => r.porId.ctx.h < 2 && !lado2(r, g),
    'sistema/alerta/sessoes': (r, g) => r.porId.ctx.h < 2 && !lado2(r, g)
};
const tdPorFace = {};
for (const f of NOMES_FACES) tdPorFace[f] = L.calcular(FACES[f], { w: 1024, h: 768, safe: SEM_SAFE });
function invariantes(face, vp, rotulo, op) {
    const congelada = JSON.stringify(face);
    const res = L.calcular(face, vp, op);
    ok(JSON.stringify(face) === congelada, 'a face foi alterada', rotulo);
    const m = res.metricas, g = res.grade, vistos = {}, teclasVistas = {};
    res.paginas.forEach((p, pi) => {
        const occ = {};
        let alvos = 0;
        ok(p.blocos.length > 0 || res.paginas.length === 1, 'página em branco', rotulo, 'p' + pi);
        p.blocos.forEach((b) => {
            ok(!vistos[b.id], 'bloco em duas páginas (ou id repetido)', rotulo, b.id); vistos[b.id] = true;
            if (face.tipo === 'perfil') teclasVistas[b.src.index] = true;
            ok(b.pagina === pi, 'pagina do bloco não é o índice 0-based da página', rotulo, b.id, b.pagina, pi);
            ok(b.c >= 0 && b.r >= 0 && b.c + b.w <= g.cols && b.r + b.h <= g.rows, 'fora da grade', rotulo, b.id);
            for (let r = b.r; r < b.r + b.h; r++) for (let c = b.c; c < b.c + b.w; c++) { ok(!occ[r + ',' + c], 'sobreposição', rotulo, b.id, occ[r + ',' + c]); occ[r + ',' + c] = b.id; }
            const s = m.safe;
            ok(b.x >= s.l && b.y >= s.t && b.x + b.larg <= vp.w - s.r && b.y + b.alt <= vp.h - s.b, 'fora da área segura', rotulo, b.id, b.x, b.y, b.larg, b.alt);
            if (b.alvos > 0) ok(Math.min(b.larg, b.alt) >= m.toque - 0.5, 'alvo abaixo do mínimo', rotulo, b.id, b.larg + 'x' + b.alt, 'mín ' + m.toque);
            alvos += b.alvos;
            if (b.tipo === 'contexto') for (const estado of ['calmo', 'chamada', 'alerta']) for (const tema of ['noite', 'madrugada']) {
                const partes = L.partesContexto({ face: face.id, estado, tema, cel: L.celular(res.classe) }, b, g), oc = {};
                partes.forEach((pt) => {
                    ok(pt.c >= 0 && pt.r >= 0 && pt.c + pt.w <= b.w && pt.r + pt.h <= b.h, 'parte fora do contexto', rotulo, estado, pt.tipo);
                    for (let r = pt.r; r < pt.r + pt.h; r++) for (let c = pt.c; c < pt.c + pt.w; c++) { ok(!oc[r + ',' + c], 'partes sobrepostas', rotulo, estado, pt.tipo); oc[r + ',' + c] = 1; }
                    const rr = L.retangulo(g, { c: b.c + pt.c, r: b.r + pt.r, w: pt.w, h: pt.h });
                    ok(Math.min(rr.w, rr.h) >= m.toque - 0.5, 'parte abaixo do toque', rotulo, estado, pt.tipo, rr.w + 'x' + rr.h);
                    if (L.celular(res.classe) && pt.tipo === 'sala') ok(rr.w >= 140, 'sala estreita demais no celular', rotulo, estado, rr.w);
                });
            }
        });
        // o teto de alvos vale para as faces V2; o perfil tem a densidade que o dono montou
        if (m.maxAlvos && face.tipo !== 'perfil') ok(alvos <= m.maxAlvos, 'alvos demais na página', rotulo, 'p' + pi, alvos);
    });
    if (m.reserva) res.paginas.forEach((p) => p.blocos.forEach((b) => ok(b.y >= m.reserva.y + m.reserva.h + m.gap - 0.5, 'bloco sobre a reserva do topo', rotulo, b.id, b.y)));
    if (face.tipo === 'perfil') teclasComAcao(face).forEach((c) => ok(teclasVistas[c.index], 'tecla sumiu', rotulo, c.index));
    else face.blocos.forEach((b) => ok(vistos[b.id], 'bloco sumiu', rotulo, b.id));
    ok(g.cw >= m.toque - 0.5 && g.ch >= m.toque - 0.5, 'célula abaixo do toque', rotulo, g.cw.toFixed(1) + 'x' + g.ch.toFixed(1));
    if (res.classe === 'celular-deitado' && face.tipo !== 'perfil') ok(g.rows >= 3 && g.ch >= 71.5, 'celular deitado sem 3 linhas de 72', rotulo, g.rows + 'x' + g.ch.toFixed(1));
    // partes do Contexto: o que o tablet deitado mostra no mesmo estado aparece aqui, salvo as exceções decididas
    if (face.tipo !== 'perfil' && res.porId.ctx) for (const estado of ['chamada', 'alerta']) {
        const td = tdPorFace[face.id];
        const cheio = L.partesContexto({ face: face.id, estado, tema: 'noite' }, td.porId.ctx, td.grade).map((p) => p.tipo);
        const tem = L.partesContexto({ face: face.id, estado, tema: 'noite', cel: L.celular(res.classe) }, res.porId.ctx, g).map((p) => p.tipo);
        cheio.filter((t) => tem.indexOf(t) < 0).forEach((t) => {
            const exc = EXCECOES[face.id + '/' + estado + '/' + t];
            ok(exc && exc(res, g), 'parte do Contexto sumiu', rotulo, estado, t, 'mostra ' + tem.join('+'));
        });
    }
    return res;
}
const TODAS = ['mesa', 'tocando', 'sistema', 'perfil'];
const t0 = Date.now(), massa0 = massa, falhas0 = fails;
let nTelas = 0;
for (const t of telas36) { nTelas++; TODAS.forEach((f) => invariantes(FACES[f], t.vp, `${t.nome}/${f}`)); }
for (let w = 300; w <= 1400; w += 37) for (let h = 260; h <= 1400; h += 41) { nTelas++; TODAS.forEach((f) => invariantes(FACES[f], { w, h, safe: SEM_SAFE }, `malha ${w}x${h}/${f}`)); }
const EXTRAS = [[1024, 657], [1024, 600], [900, 600], [700, 620], [600, 900], [600, 1024], [320, 460], [320, 568, [20, 0, 0, 0]],
    [568, 320], [568, 212], [1194, 834, [24, 0, 20, 0]], [834, 1194, [24, 0, 20, 0]], [412, 915, [24, 0, 24, 0]], [915, 332],
    [915, 412, [0, 0, 0, 32]], [360, 680], [932, 360, [0, 59, 21, 59]], [932, 430, [0, 59, 21, 59]], [430, 932, [59, 0, 34, 0]],
    [852, 340, [0, 59, 21, 59]], [667, 325], [667, 375], [640, 360], [592, 280], [640, 276], [640, 275], [740, 360], [800, 480], [480, 800]];
for (const [w, h, s] of EXTRAS) { nTelas++; TODAS.forEach((f) => invariantes(FACES[f], { w, h, safe: s || SEM_SAFE }, `extra ${w}x${h}/${f}`)); }
for (const s of [[59, 0, 34, 0], [0, 59, 21, 59], [20, 0, 0, 0], [0, 0, 0, 32]]) for (let w = 320; w <= 1000; w += 61) for (let h = 280; h <= 1000; h += 59) {
    nTelas++; TODAS.forEach((f) => invariantes(FACES[f], { w, h, safe: s }, `malha ${w}x${h} s${s}/${f}`));
}
check(`invariantes: ${telas36.length} simuladas + malha + ${EXTRAS.length} extras + malha com áreas seguras (${nTelas} telas × 4 faces), ${massa - massa0} verificações em ${Date.now() - t0} ms`,
    telas36.length === 36 && EXTRAS.length === 29 && fails === falhas0, { falhas: fails - falhas0 });

// ---------- 3. perfil 5x8 com spans (editor de grade no limite) ----------
{
    const grande = { id: 'estudio', nome: 'Estúdio', tipo: 'perfil', rows: 5, cols: 8, keys: [] };
    for (let i = 0; i < 40; i++) grande.keys.push({ index: i, title: 'T' + i, actionId: 'x:' + i });
    Object.assign(grande.keys[0], { colSpan: 2 });
    Object.assign(grande.keys[10], { colSpan: 3, rowSpan: 2 });
    Object.assign(grande.keys[32], { colSpan: 8 });
    const cobertos = new Set([1, 11, 12, 18, 19, 20, 33, 34, 35, 36, 37, 38, 39]);
    grande.keys = grande.keys.map((k) => cobertos.has(k.index) ? { index: k.index, title: '' } : k);
    const falhas0b = fails;
    for (const ap of ['iphone', 'android', 'ipad2']) for (const o of ['retrato', 'paisagem']) {
        const res = invariantes(grande, L.simular(ap, o), `estudio ${ap}/${o}`);
        const ordem = [].concat(...res.paginas.map((p) => p.blocos.slice().sort((a, b) => a.r - b.r || a.c - b.c).map((b) => b.src.index)));
        ok(ordem.every((v, i) => i === 0 || v > ordem[i - 1]), 'ordem de leitura quebrada', ap, o, ordem.join(','));
        const larga = blocoDaTecla(res, 32);
        ok(larga && larga.w === res.grade.cols, 'bloco largo não limitado à largura', ap, o, larga && larga.w);
    }
    check('perfil 5x8 com spans: invariantes, ordem de leitura e faixa limitada à largura (6 telas)', fails === falhas0b);
}

// ---------- 4. ajuste do dono por classe (opcoes.ajustes[classe], páginas 0-based) ----------
{
    const vp = L.simular('iphone', 'retrato', 'app');
    const aj = { c: 0, r: 0, w: 4, h: 1, pagina: 0 };
    const res = invariantes(faces().mesa, vp, 'ajuste', { ajustes: { 'celular-empe': { blocos: { agora: aj } } } });
    check('ajuste da classe usada fica onde o dono pôs', res.porId.agora.r === 0 && res.porId.agora.c === 0 && res.porId.agora.pagina === 0 && res.porId.agora.fixo, res.porId.agora);
    const cd = L.simular('iphone', 'paisagem', 'app');
    const res2 = invariantes(faces().mesa, cd, 'ajuste CD', { ajustes: { 'celular-deitado': { blocos: { agora: aj } } } });
    check('ajuste noutra classe (celular deitado)', res2.classe === 'celular-deitado' && res2.porId.agora.r === 0 && res2.porId.agora.fixo, res2.porId.agora);
    const res3 = L.calcular(faces().mesa, cd, { ajustes: { 'celular-empe': { blocos: { agora: aj } } } });
    check('ajuste de outra classe não vale aqui', !res3.porId.agora.fixo, res3.porId.agora);
    const res4 = L.calcular(faces().mesa, vp, { ajuste: { blocos: { agora: aj } } });
    check('opcoes.ajuste (singular, da prévia) não é mais lido', !res4.porId.agora.fixo, res4.porId.agora);
    const res5 = L.calcular(faces().mesa, { w: 1024, h: 768, safe: SEM_SAFE }, { classe: 'celular-deitado', ajustes: { 'celular-deitado': { blocos: { agora: aj } } } });
    check('classe forçada usa o ajuste dela', res5.classe === 'celular-deitado' && res5.porId.agora.fixo && res5.porId.agora.r === 0, res5.porId.agora);
}

// ---------- 5. classes nos limiares ----------
{
    const cls = (w, h, s) => L.classeDe({ w, h, safe: s || SEM_SAFE });
    check('limiar tablet', cls(1024, 768) === 'tablet-deitado' && cls(768, 1024) === 'tablet-empe' && cls(599, 900) === 'celular-empe' && cls(600, 900) === 'tablet-empe');
    check('limiar baixo', cls(852, 393, [0, 59, 21, 59]) === 'celular-deitado' && cls(852, 340, [0, 59, 21, 59]) === 'celular-deitado' && cls(592, 280) === 'celular-deitado' &&
        cls(640, 276) === 'celular-deitado' && cls(640, 275) === 'celular-baixo' && cls(568, 212) === 'celular-baixo');
    const cont = [];
    for (const [w, h, s] of [[852, 340, [0, 59, 21, 59]], [932, 360, [0, 59, 21, 59]], [915, 332], [667, 325], [592, 280], [640, 360], [852, 393, [0, 59, 21, 59]]]) {
        for (const f of NOMES_FACES) { const r = L.calcular(FACES[f], { w, h, safe: s || SEM_SAFE }); if (r.paginas.length !== 1) cont.push(`${w}x${h} ${f} ${r.paginas.length}`); }
    }
    check('celular deitado no navegador: uma página por face', cont.length === 0, cont);
    const a = L.calcular(FACES.mesa, { w: 600, h: 900, safe: SEM_SAFE }), b = L.calcular(FACES.sistema, { w: 600, h: 900, safe: SEM_SAFE });
    check('tablet em pé estreito: 4 colunas, agora na largura toda, blocos grandes em 2', a.grade.cols === 4 && a.porId.agora.w === 4 && b.porId.cpu.w === 2 && a.paginas.length === 1 && b.paginas.length === 1, [a.porId.agora.w, b.porId.cpu.w]);
    const salvo = [];
    for (const [w, h] of [[1024, 768], [1024, 690], [1024, 657], [1024, 600], [1180, 820], [1180, 746], [900, 600]]) for (const f of TODAS) {
        const r = L.calcular(FACES[f], { w, h, safe: SEM_SAFE }); if (!(r.classe === 'tablet-deitado' && !r.avisos.length)) salvo.push(`${w}x${h} ${f} ${r.classe}`);
    }
    check('arranjo salvo vale nas telas de tablet deitado', salvo.length === 0, salvo);
    const r = L.calcular(FACES.mesa, { w: 700, h: 620, safe: SEM_SAFE });
    check('mesa em 700x620 é derivada, com um aviso', r.classe === 'tablet-empe' && r.recuo && r.avisos.length === 1, [r.classe, r.recuo, r.avisos]);
    check('opcoes.classe força a classe', L.calcular(FACES.mesa, { w: 1024, h: 768, safe: SEM_SAFE }, { classe: 'celular-deitado' }).classe === 'celular-deitado');
}

// ---------- 6. perfil: grade literal quando as colunas cabem; por linha do dono ou em fila quando não cabem ----------
{
    const pf = FACES.perfil, salva = (k) => [k.index % pf.cols, Math.floor(k.index / pf.cols)];
    const falhas0c = fails;
    for (const [w, h, s] of [[852, 393, [0, 59, 21, 59]], [640, 360], [592, 280], [915, 332], [932, 430, [0, 59, 21, 59]]]) {
        const r = L.calcular(pf, { w, h, safe: s || SEM_SAFE });
        ok(r.refluxo === 'literal' && r.paginas.length === 1, 'perfil devia ficar literal', w + 'x' + h, r.refluxo, r.paginas.length);
        r.paginas[0].blocos.forEach((b) => { const p = salva(b.src); ok(b.c === p[0] && b.r === p[1], 'tecla fora do lugar salvo', w + 'x' + h, b.src.title, p.join(','), b.c + ',' + b.r); });
    }
    const linhaDe = (r, idx) => { const b = blocoDaTecla(r, idx); return b.pagina * 100 + b.r; };
    for (const [ap, o, md] of [['iphone', 'retrato', 'app'], ['android', 'retrato', 'navegador'], ['iphonese', 'retrato', 'navegador'], ['ipad2', 'retrato', 'app'], ['iphone5', 'retrato', 'navegador']]) {
        const r = L.calcular(pf, L.simular(ap, o, md));
        if (r.refluxo === 'por-linha') ok(linhaDe(r, 10) === linhaDe(r, 11), 'Volume + e Volume − em linhas diferentes', ap, o, md, r.refluxo);
        ok(r.refluxo === 'por-linha' || r.refluxo === 'em-fila', 'modo do perfil', ap, r.refluxo);
        if (r.refluxo === 'por-linha') {
            for (let lin = 0; lin < pf.rows; lin++) {
                const ks = pf.keys.filter((k) => k.actionId && Math.floor(k.index / pf.cols) === lin);
                if (ks.length) ok(blocoDaTecla(r, ks[0].index).c === 0, 'linha do dono não começa numa linha nova', ap, lin);
            }
        }
    }
    check('perfil: literal quando as colunas cabem; por linha ou em fila quando não', fails === falhas0c);
}

// ---------- retrato ----------
{
    let gravado = null;
    try { gravado = JSON.parse(fs.readFileSync(RETRATO, 'utf8')); } catch (e) { gravado = null; }
    check('retrato gravado (MATDECK_GRAVAR_RETRATO=1 para gravar)', Array.isArray(gravado));
    if (Array.isArray(gravado)) {
        const atual = retratoAtual(), chave = (e) => e.tela + ' ' + e.face, porChave = {};
        gravado.forEach((e) => { porChave[chave(e)] = e; });
        const falhas0d = fails;
        atual.forEach((e) => { const g = porChave[chave(e)]; ok(!!g && JSON.stringify(g) === JSON.stringify(e), 'retrato mudou', chave(e), JSON.stringify(e)); delete porChave[chave(e)]; });
        Object.keys(porChave).forEach((k) => ok(false, 'retrato: face derivada que deixou de ser', k));
        const classes = {}; atual.forEach((e) => { classes[e.classe] = true; });
        check(`retrato: ${atual.length} faces derivadas iguais às gravadas (classes ${Object.keys(classes).sort().join(', ')})`,
            fails === falhas0d && ['celular-baixo', 'celular-deitado', 'celular-empe', 'tablet-empe'].every((c) => classes[c]));
    }
}

// ---------- correção 2: páginas 0-based em todo lugar; página que não existe vai para a última + 1 ----------
const cp = { w: 390, h: 844, safe: [47, 0, 34, 0] };
{
    const r2 = L.calcular(faces().mesa, cp, { ajustes: { 'celular-empe': { blocos: { agora: { pagina: 5 } } } } });
    check('ajuste em página inexistente vai para a última + 1', r2.porId.agora.pagina === 1 && r2.paginas.length === 2, r2.paginas.map((p) => p.blocos.map((b) => b.id)));
    check('nenhuma página em branco', r2.paginas.every((p) => p.blocos.length > 0));
    check('bloco do ajuste sem c/r tem posição na página', [r2.porId.agora.c, r2.porId.agora.r, r2.porId.agora.x, r2.porId.agora.y].every(Number.isFinite), r2.porId.agora);
    const r0 = L.calcular(faces().mesa, { w: 700, h: 620, safe: SEM_SAFE }, { ajustes: { 'tablet-empe': { blocos: { agora: { pagina: 0 } } } } });
    check('pagina 0 do ajuste é respeitada (0-based, não falsy)', r0.porId.agora.pagina === 0, r0.porId.agora.pagina);
    const r1 = L.calcular(faces().mesa, cp, { ajustes: { 'celular-empe': { blocos: { agora: { c: 0, r: 0, w: 4, h: 1, pagina: 1 } } } } });
    check('ajuste na página 1 (0-based) com c/r fica na página 1', r1.porId.agora.pagina === 1 && r1.porId.agora.fixo && r1.porId.agora.r === 0, r1.porId.agora);
    let rg = null, erro = null;
    try { rg = L.calcular(faces().mesa, cp, { ajustes: { 'celular-empe': { blocos: { agora: { pagina: 1e9 } } } } }); } catch (e) { erro = e.message; }
    check('página enorme no ajuste não trava e vai para a última + 1', !!rg && rg.porId.agora.pagina === rg.paginas.length - 1 && rg.paginas.length === 2, erro || (rg && rg.paginas.length));
    const rn = L.calcular(faces().mesa, cp, { ajustes: { 'celular-empe': { blocos: { agora: { pagina: -3 } } } } });
    check('página negativa no ajuste vale como 0', rn.porId.agora.pagina === 0 && rn.paginas.every((p) => p.blocos.length > 0), rn.porId.agora.pagina);
    const r7 = invariantes(faces().mesa, cp, 'dois ajustes em páginas distantes', { ajustes: { 'celular-empe': { blocos: { agora: { pagina: 3 }, ctx: { pagina: 6 } } } } });
    check('dois ajustes em páginas que não existem: páginas seguidas, nenhuma em branco', r7.porId.agora.pagina === 1 && r7.porId.ctx.pagina === 2 && r7.paginas.length === 3, r7.paginas.map((p) => p.blocos.map((b) => b.id)));
}

// ---------- correção 3: o motor recebe os ajustes de todas as classes e usa o da classe que de fato usou ----------
{
    const vp = { w: 700, h: 620, safe: SEM_SAFE };
    const semAjuste = L.calcular(faces().mesa, vp);
    check('recuo para tablet em pé', semAjuste.classe === 'tablet-empe' && semAjuste.recuo === true && semAjuste.porId.hora.pagina === 0, [semAjuste.classe, semAjuste.recuo]);
    check('ajuste do tablet deitado não vale no recuo', L.calcular(faces().mesa, vp, { ajustes: { 'tablet-deitado': { blocos: { hora: { pagina: 1 } } } } }).porId.hora.pagina === 0);
    check('ajuste do tablet em pé vale no recuo', L.calcular(faces().mesa, vp, { ajustes: { 'tablet-empe': { blocos: { hora: { pagina: 1 } } } } }).porId.hora.pagina === 1);
    const td = L.calcular(faces().mesa, { w: 1024, h: 768, safe: SEM_SAFE }, { ajustes: { 'tablet-deitado': { blocos: { hora: { c: 2, r: 2, w: 1, h: 1, pagina: 1 } } } } });
    check('no tablet deitado vale a grade salva (ajuste dele é ignorado)', td.paginas.length === 1 && td.porId.hora.c === 0 && td.porId.hora.w === 4, td.porId.hora);
}

// ---------- correção 4: tipo desconhecido vira tecla comum, sem quebrar ----------
for (const tipo of ['zzz', 'constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    for (const [nome, vp] of [['celular em pé', cp], ['1024x768', { w: 1024, h: 768, safe: SEM_SAFE }]]) {
        const mesa = faces().mesa;
        mesa.blocos[4].tipo = tipo;   // focar
        let r = null, erro = null;
        try { r = L.calcular(mesa, vp); } catch (e) { erro = e.message; }
        const b = r && r.porId.focar;
        check(`tipo "${tipo}" vira tecla (${nome})`, !erro && !!b && b.w === 1 && b.h === 1 && b.papel === 'tecla' && b.alvos === 1 &&
            [b.x, b.y, b.larg, b.alt].every(Number.isFinite), erro || (b && { w: b.w, h: b.h, papel: b.papel, alvos: b.alvos, x: b.x, alt: b.alt }));
    }
}

// ---------- correção 5 (guarda): sem teto de alvos nos perfis ----------
{
    const pf = { tipo: 'perfil', rows: 3, cols: 5, keys: [] };
    for (let i = 0; i < 12; i++) pf.keys.push({ index: i, actionId: 'a:' + i, title: 'T' + i });
    const r = L.calcular(pf, cp);
    check('perfil 3x5 com 12 teclas no celular em pé: uma página, as 12', r.paginas.length === 1 && r.paginas[0].blocos.length === 12, [r.paginas.length, r.paginas.map((p) => p.blocos.length)]);
}

// ---------- correção 1: perfis com a semântica da V1 (células não cobertas, tall de fader, vazias do deck) ----------
const blocosDe = (res) => [].concat(...res.paginas.map((p) => p.blocos));
{
    const doc = { tipo: 'perfil', id: 'p', cols: 5, rows: 3, keys: [
        { index: 0, actionId: 'x', uid: 'u1' }, { index: 1, icon: 'mic' }, { index: 2, badge: '3' }, { index: 3, isSlider: true, tall: true }] };
    const cells = L.literalCells(doc);
    check('literal: 14 células (a 8 fica sob o fader 1x2)', cells.length === 14 && !cells.some((c) => c.index === 8), cells.map((c) => c.index));
    check('literal: ids por uid e k<index>', JSON.stringify(cells.slice(0, 4).map((c) => c.id)) === '["u1","k1","k2","k3"]', cells.slice(0, 4).map((c) => c.id));
    check('literal: tall de fader = 2 linhas', cells[3].w === 1 && cells[3].h === 2, cells[3]);
    check('literal: em ordem de índice, com a tecla do índice ou uma vazia no lugar',
        cells.every((c, i) => i === 0 || c.index > cells[i - 1].index) && cells[0].key === doc.keys[0] &&
        JSON.stringify(cells[4].key) === '{"index":4,"title":""}' && cells[4].c === 4 && cells[4].r === 0, cells[4]);
    const td = L.calcular(doc, { w: 1024, h: 768, safe: SEM_SAFE });
    check('tablet deitado desenha as 14, inclusive as vazias', td.paginas[0].blocos.length === 14, td.paginas[0].blocos.length);
    check('tablet deitado: vazia sem alvo, tecla com ação com 1', td.porId.k1.alvos === 0 && td.porId.k2.alvos === 0 && td.porId.u1.alvos === 1 && td.porId.k3.alvos === 1 && td.paginas[0].alvos === 2,
        [td.porId.k1.alvos, td.porId.u1.alvos, td.paginas[0].alvos]);
    check('celular só com as que têm ação', JSON.stringify(Object.keys(L.calcular(doc, { w: 390, h: 844, safe: [47, 0, 34, 0] }).porId).sort()) === '["k3","u1"]',
        Object.keys(L.calcular(doc, { w: 390, h: 844, safe: [47, 0, 34, 0] }).porId));
    check('bloco vazio com span cobre a vizinha', L.literalCells({ tipo: 'perfil', cols: 5, rows: 3, keys: [{ index: 0, colSpan: 2 }] }).length === 14);
    // keySpan vale em todas as classes: as derivadas partem do span da V1 (tall de fader, corte na borda salva)
    const cel = { w: 390, h: 844, safe: [47, 0, 34, 0] }, rc = L.calcular(doc, cel);
    const borda = L.calcular({ tipo: 'perfil', cols: 5, rows: 3, keys: [{ index: 0, title: 'T0', actionId: 'a:0' }, { index: 4, actionId: 'a', colSpan: 3 }, { index: 13, actionId: 'b', rowSpan: 3 }] }, cel);
    check('celular: fader tall continua 1x2 e o bloco que passa da borda salva continua cortado',
        rc.porId.k3.w === 1 && rc.porId.k3.h === 2 && borda.porId.k4.w === 1 && borda.porId.k4.h === 1 && borda.porId.k13.h === 1,
        [rc.porId.k3.w, rc.porId.k3.h, borda.porId.k4.w, borda.porId.k13.h]);
    // a tecla com ação sob o span de um bloco vazio: a V1 não desenha, e o motor também não, em nenhuma classe
    const sob = { tipo: 'perfil', cols: 5, rows: 3, keys: [{ index: 0, colSpan: 2, badge: 'x' }, { index: 1, title: 'T1', actionId: 'a:1' }, { index: 2, title: 'T2', actionId: 'a:2' }] };
    const vistasSob = [[1024, 768], [390, 844], [852, 393], [768, 1024], [568, 212]].map(([w, h]) => [blocosDe(L.calcular(sob, { w, h, safe: SEM_SAFE })).some((b) => b.src.index === 1), !!L.calcular(sob, { w, h, safe: SEM_SAFE }).porId.k2]);
    check('tecla coberta por bloco vazio não aparece em nenhuma classe (e a vizinha sim)', vistasSob.every(([coberta, vizinha]) => !coberta && vizinha), vistasSob);
    // a tecla do índice é a primeira com ele (o renderGrid usa keysData.find), e a repetida ainda cobre (coveredIndexes)
    const rep = L.literalCells({ tipo: 'perfil', cols: 5, rows: 3, keys: [{ index: 2, title: 'A' }, { index: 2, title: 'B', colSpan: 2 }] });
    check('índice repetido: vale a primeira tecla, e o span da outra cobre como na V1', rep.length === 14 && rep[2].key.title === 'A' && rep[2].w === 1 && !rep.some((c) => c.index === 3), rep.slice(0, 4));
    const lixo = L.literalCells({ tipo: 'perfil', cols: 5, rows: 3, keys: [null, 7, { index: '1', title: 'texto' }, { index: 99, title: 'fora' }, { index: 0, title: 'T0' }] });
    check('entradas que não são tecla ou com índice fora da grade não quebram nem aparecem', lixo.length === 15 && lixo[0].key.title === 'T0' && lixo[1].key.title === '', lixo.slice(0, 2));
}

// ---------- correção 6: o id do bloco é o uid da tecla (Review Focus 3) ----------
{
    const dup = [{ index: 0, uid: 'dup', actionId: 'a' }, { index: 1, uid: 'dup', actionId: 'b' }, { index: 2, uid: 'k7', actionId: 'c' }, { index: 3, uid: '', actionId: 'd' }];
    check('ids únicos com uid repetido, vazio ou k<n>', JSON.stringify(L.blockIds(dup)) === '["dup","k1","k2","k3"]', L.blockIds(dup));
    const estranhos = [{ index: 0, uid: '__proto__' }, { index: 1, uid: 'constructor' }, { index: 2, uid: 'toString' }, { index: 3, uid: 7 }, { index: 4, uid: 'k' }, { index: 5, uid: 'k05x' }];
    check('uid que é nome do Object.prototype ou não é texto vira k<index>', JSON.stringify(L.blockIds(estranhos)) === '["k0","k1","k2","k3","k","k05x"]', L.blockIds(estranhos));
    const pdup = { tipo: 'perfil', id: 'dup', cols: 5, rows: 3, keys: dup.concat([
        { index: 4, uid: '__proto__', actionId: 'e' }, { index: 5, uid: 'constructor', title: 'F' }, { index: 6, uid: 'k9', actionId: 'g' },
        { index: 7, uid: 'dup' }, { index: 9, actionId: 'i' }, { index: 10, uid: 'hasOwnProperty', title: 'K' }, { index: 11, uid: 'dup', title: 'L' }]) };
    const telasDup = [[1024, 768], [390, 844, [47, 0, 34, 0]], [852, 393, [0, 59, 21, 59]], [768, 1024], [568, 212], [700, 620]];
    const ruins = [];
    for (const [w, h, s] of telasDup) {
        const r = L.calcular(pdup, { w, h, safe: s || SEM_SAFE }), bl = blocosDe(r), ids = bl.map((b) => b.id);
        const porIdOk = Object.keys(r.porId).length === bl.length && bl.every((b) => Object.prototype.hasOwnProperty.call(r.porId, b.id) && r.porId[b.id] === b);
        const todas = teclasComAcao(pdup).every((c) => bl.some((b) => b.src.index === c.index));
        if (new Set(ids).size !== ids.length || !porIdOk || !todas) ruins.push(`${w}x${h} ${r.classe}: ${ids.join(',')}`);
    }
    check('uid repetido, vazio, k<n> ou do Object.prototype: ids únicos, porId com todos os blocos e nenhuma tecla some (tablet e celular)', ruins.length === 0, ruins);
    const ids1 = blocosDe(L.calcular(pdup, { w: 1024, h: 768, safe: SEM_SAFE })).map((b) => b.id);
    check('o mesmo id em todas as classes (o ajuste do dono acha a tecla)', telasDup.every(([w, h, s]) => blocosDe(L.calcular(pdup, { w, h, safe: s || SEM_SAFE })).every((b) => ids1.indexOf(b.id) >= 0)));
}

// ---------- paridade com o app.js: hasAction = hasKeyAction e keySpan = spanOf ----------
{
    const appSrc = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
    const grab = (name) => {
        const i = appSrc.indexOf(`function ${name}(`);
        if (i < 0) return null;
        let depth = 0;
        for (let k = appSrc.indexOf('{', i); k < appSrc.length; k++) {
            if (appSrc[k] === '{') depth++;
            else if (appSrc[k] === '}') { depth--; if (!depth) return appSrc.slice(i, k + 1); }
        }
        return null;
    };
    const fontes = ['isSliderKey', 'hasKeyAction', 'spanOf'].map(grab);
    check('app.js define isSliderKey, hasKeyAction e spanOf', fontes.every(Boolean));
    const v1 = vm.createContext({ gridCols: 5, gridRows: 3 });
    vm.runInContext(fontes.join('\n'), v1);
    const ACAO = [[{}, false], [{ title: 'A' }, true], [{ actionId: 'x' }, true], [{ isSlider: true }, true], [{ actionId: 'vol_slider:discord' }, true],
        [{ icon: 'mic' }, false], [{ imageFill: true, icon: 'data:x' }, true], [{ badge: '3' }, false], [{ imageFill: true }, false],
        [{ actionId: 'spotify:mixer' }, true], [{ title: '', actionId: '' }, false]];
    for (const [k, esperado] of ACAO) {
        const app = v1.hasKeyAction(k), motor = L.hasAction(k);
        check(`hasAction ${JSON.stringify(k)} = ${esperado}, igual ao hasKeyAction`, app === esperado && motor === esperado, { app, motor });
    }
    const SPAN = [[{ index: 3, isSlider: true, tall: true }, 1, 2], [{ index: 13, isSlider: true, tall: true }, 1, 1], [{ index: 4, colSpan: 3 }, 1, 1],
        [{ index: 0, colSpan: 2, rowSpan: 2 }, 2, 2], [{ index: 0, tall: true, title: 'x' }, 1, 1], [{ index: 0, rowSpan: '3', tall: true, isSlider: true }, 1, 3],
        [{ index: 0, colSpan: 0 }, 1, 1], [{ index: 3, actionId: 'vol_slider:x', tall: true }, 1, 2], [{ index: 7, actionId: 'spotify:mixer', tall: true }, 1, 2]];
    for (const [k, w, h] of SPAN) {
        const app = v1.spanOf(k, 5, 3), motor = L.keySpan(k, 5, 3);
        check(`keySpan ${JSON.stringify(k)} = ${w}x${h}, igual ao spanOf`, app.cols === w && app.rows === h && motor.w === w && motor.h === h, { app, motor });
    }
}

// ---------- correção 7: métricas próprias dos perfis no tablet (as da V1); faces e celular não mudam ----------
{
    const vp = { w: 1024, h: 768, safe: SEM_SAFE }, baixo = { w: 1024, h: 600, safe: SEM_SAFE };
    const sel = (m) => JSON.stringify([m.gap, m.esq, m.dir, m.topo, m.base, m.faixa, m.toque, m.maxAlvos]);
    check('perfil no tablet deitado: vão e margens de 8, sem faixa no pé', sel(L.metricas('tablet-deitado', vp, 'perfil')) === '[8,8,8,8,8,0,88,0]', sel(L.metricas('tablet-deitado', vp, 'perfil')));
    check('perfil no tablet com altura <= 600: 6', sel(L.metricas('tablet-deitado', baixo, 'perfil', 'v1')) === '[6,6,6,6,6,0,88,0]', sel(L.metricas('tablet-deitado', baixo, 'perfil', 'v1')));
    check('perfil no tablet em pé: as mesmas', sel(L.metricas('tablet-empe', { w: 768, h: 1024, safe: SEM_SAFE }, 'perfil')) === '[8,8,8,8,8,0,88,0]');
    check('área segura soma à margem (iOS 9 na tela de início: topo 28)', sel(L.metricas('tablet-deitado', { w: 1024, h: 768, safe: [20, 0, 0, 0] }, 'perfil')) === '[8,8,8,28,8,0,88,0]' &&
        sel(L.metricas('tablet-empe', { w: 834, h: 1194, safe: [24, 3, 20, 5] }, 'perfil')) === '[8,13,11,32,28,0,88,0]');
    check('pele v2: pé de 40 (32 com altura <= 600) mais a área segura', L.metricas('tablet-deitado', vp, 'perfil', 'v2').base === 40 &&
        L.metricas('tablet-deitado', baixo, 'perfil', 'v2').base === 32 && L.metricas('tablet-deitado', { w: 1194, h: 834, safe: [24, 0, 20, 0] }, 'perfil', 'v2').base === 60);
    check('pele desconhecida vale v1', L.metricas('tablet-deitado', vp, 'perfil', 'zzz').base === 8 && L.calcular(FACES.perfil, vp, { pele: 'zzz' }).metricas.base === 8);
    check('faces no tablet: as métricas da prévia (margem 24, vão 16, faixa 48)', sel(L.metricas('tablet-deitado', vp)) === '[16,24,24,24,48,48,88,0]', sel(L.metricas('tablet-deitado', vp)));
    const mudou = [];
    for (const v of [vp, baixo, cp, { w: 852, h: 393, safe: [0, 59, 21, 59] }, { w: 568, h: 212, safe: SEM_SAFE }]) for (const c of L.CLASSES) {
        const base = JSON.stringify(L.metricas(c, v));
        if (JSON.stringify(L.metricas(c, v, undefined, 'v2')) !== base || JSON.stringify(L.metricas(c, v, 'face', 'v2')) !== base) mudou.push(`face ${c} ${v.w}x${v.h}`);
        if (L.celular(c) && JSON.stringify(L.metricas(c, v, 'perfil', 'v2')) !== base) mudou.push(`perfil ${c} ${v.w}x${v.h}`);
    }
    check('faces (em toda classe) e perfis no celular não mudam com o tipo nem com a pele', mudou.length === 0, mudou);
    // portão do tablet deitado com as métricas do perfil: 5x8 em 800x640 tem células de 91 px de largura (com as
    // métricas das faces, 80: abaixo do toque e derivado como tablet em pé)
    const f58 = { tipo: 'perfil', cols: 8, rows: 5, keys: [] };
    for (let i = 0; i < 40; i++) f58.keys.push({ index: i, title: 'T' + i, actionId: 'a:' + i });
    const g800 = L.calcular(f58, { w: 800, h: 640, safe: SEM_SAFE });
    check('portão do tablet deitado usa as métricas do perfil', g800.classe === 'tablet-deitado' && !g800.recuo && g800.refluxo === 'salvo' && g800.paginas[0].blocos.length === 40,
        [g800.classe, g800.recuo, g800.avisos]);

    // reservaTopo: o HUD do perfil, só nas classes de tablet; a grade começa depois dele e de um vão
    const r39 = L.calcular(FACES.perfil, vp, { reservaTopo: 39 });
    check('reserva no topo do tablet: metricas.reserva = { x, y, w, h } e a grade em topo + reserva + vão',
        JSON.stringify(r39.metricas.reserva) === '{"x":8,"y":8,"w":1008,"h":39}' && r39.grade.oy === 55 && r39.porId.k0.y === 55 && r39.porId.k10.y + r39.porId.k10.alt === 760,
        [r39.metricas.reserva, r39.grade.oy, r39.porId.k10]);
    check('sem reserva: metricas.reserva ausente', !('reserva' in L.calcular(FACES.perfil, vp).metricas) && !('reserva' in L.calcular(FACES.perfil, vp, { reservaTopo: 0 }).metricas) &&
        !('reserva' in L.calcular(FACES.perfil, vp, { reservaTopo: -5 }).metricas) && !('reserva' in L.calcular(FACES.perfil, vp, { reservaTopo: 'x' }).metricas));
    const rc = L.calcular(FACES.perfil, cp, { reservaTopo: 39 });
    check('reserva ignorada no celular', !rc.metricas.reserva && JSON.stringify(blocosDe(rc).map((b) => [b.id, b.x, b.y])) === JSON.stringify(blocosDe(L.calcular(FACES.perfil, cp)).map((b) => [b.id, b.x, b.y])));
    const rr = L.calcular(f58, { w: 700, h: 620, safe: SEM_SAFE }, { reservaTopo: 39 });
    check('reserva também no recuo para tablet em pé', rr.recuo === true && rr.classe === 'tablet-empe' && JSON.stringify(rr.metricas.reserva) === '{"x":8,"y":8,"w":684,"h":39}' && rr.grade.oy === 55,
        [rr.classe, rr.recuo, rr.metricas.reserva, rr.grade.oy]);
    const rg = L.calcular(f58, { w: 1024, h: 768, safe: SEM_SAFE }, { reservaTopo: 300 });
    check('reserva que deixa a célula abaixo de 88 tira do arranjo salvo (o portão vê a grade depois da reserva)', rg.recuo === true && rg.classe === 'tablet-empe', [rg.classe, rg.recuo]);

    // semFlexGap: na V1 sem gap em flex (html.no-flex-gap: iPad 2, Chrome 81) o margin-top do `* + *` dá à grade o vão
    // do HUD mesmo com o HUD oculto; só no perfil, só nas classes de tablet e só sem reserva (com HUD o vão já existe)
    const json = (r) => JSON.stringify(r);
    const nf = L.calcular(FACES.perfil, vp, { semFlexGap: true });
    check('semFlexGap no perfil do tablet sem reserva: a grade começa em topo + vão e o pé não muda',
        nf.grade.oy === 16 && !('reserva' in nf.metricas) && nf.porId.k0.y === 16 && nf.porId.k10.y + nf.porId.k10.alt === 760, [nf.grade.oy, nf.porId.k0, nf.porId.k10]);
    const nf600 = L.calcular(FACES.perfil, baixo, { semFlexGap: true }), nfIos = L.calcular(FACES.perfil, { w: 1024, h: 768, safe: [20, 0, 0, 0] }, { semFlexGap: true });
    check('semFlexGap com altura <= 600: vão 6; na tela de início do iOS 9: 28 + 8', nf600.grade.oy === 12 && nfIos.grade.oy === 36, [nf600.grade.oy, nfIos.grade.oy]);
    check('semFlexGap com reserva: igual sem a opção', json(L.calcular(FACES.perfil, vp, { reservaTopo: 39, semFlexGap: true })) === json(r39));
    check('semFlexGap só com true', json(L.calcular(FACES.perfil, vp, { semFlexGap: 'sim' })) === json(L.calcular(FACES.perfil, vp)) &&
        json(L.calcular(FACES.perfil, vp, { semFlexGap: 1 })) === json(L.calcular(FACES.perfil, vp)));
    const nfMudou = [];
    for (const f of NOMES_FACES) for (const v of [vp, baixo, cp]) if (json(L.calcular(FACES[f], v, { semFlexGap: true })) !== json(L.calcular(FACES[f], v))) nfMudou.push(`${f} ${v.w}x${v.h}`);
    if (json(L.calcular(FACES.perfil, cp, { semFlexGap: true })) !== json(L.calcular(FACES.perfil, cp))) nfMudou.push('perfil no celular');
    check('semFlexGap não mexe nas faces nem no perfil no celular', nfMudou.length === 0, nfMudou);
    const nfr = L.calcular(f58, { w: 700, h: 620, safe: SEM_SAFE }, { semFlexGap: true });
    check('semFlexGap também no recuo para tablet em pé', nfr.recuo === true && nfr.classe === 'tablet-empe' && nfr.grade.oy === 16, [nfr.classe, nfr.recuo, nfr.grade.oy]);
    // o vão era da folha de estilo da V1: a pele v2 não o reproduz (a mesma grade em todo navegador)
    const v2Mudou = [];
    for (const v of [vp, baixo, { w: 1024, h: 768, safe: [20, 0, 0, 0] }, { w: 700, h: 620, safe: SEM_SAFE }]) for (const f of [FACES.perfil, f58]) {
        if (json(L.calcular(f, v, { pele: 'v2', semFlexGap: true })) !== json(L.calcular(f, v, { pele: 'v2' }))) v2Mudou.push(`${f === f58 ? '5x8' : 'perfil'} ${v.w}x${v.h}`);
    }
    check('semFlexGap só na pele v1: na v2 a grade é a mesma com ou sem a opção', v2Mudou.length === 0, v2Mudou);
}
// pele v2: o pé dos perfis de tablet é a faixa dos pontinhos e do anel, sempre (40, ou 32 com altura <= 600)
{
    const sel = (m) => JSON.stringify([m.gap, m.esq, m.dir, m.topo, m.base, m.faixa, m.toque, m.maxAlvos]);
    check('pele v2 no perfil do tablet: faixa de 40 no pé, o resto da v1', sel(L.metricas('tablet-deitado', { w: 1024, h: 768, safe: SEM_SAFE }, 'perfil', 'v2')) === '[8,8,8,8,40,40,88,0]' &&
        sel(L.metricas('tablet-empe', { w: 768, h: 1024, safe: SEM_SAFE }, 'perfil', 'v2')) === '[8,8,8,8,40,40,88,0]',
        sel(L.metricas('tablet-deitado', { w: 1024, h: 768, safe: SEM_SAFE }, 'perfil', 'v2')));
    check('pele v2 com altura <= 600: faixa de 32; a área segura de baixo soma ao pé, não à faixa', sel(L.metricas('tablet-deitado', { w: 1024, h: 600, safe: SEM_SAFE }, 'perfil', 'v2')) === '[6,6,6,6,32,32,88,0]' &&
        sel(L.metricas('tablet-empe', { w: 834, h: 1194, safe: [24, 3, 20, 5] }, 'perfil', 'v2')) === '[8,13,11,32,60,40,88,0]',
        sel(L.metricas('tablet-empe', { w: 834, h: 1194, safe: [24, 3, 20, 5] }, 'perfil', 'v2')));
}

// ---------- perfilCelular: 'por-linha' (padrão, a regra híbrida) ou 'em-fila' (força a fila) ----------
{
    const pf = FACES.perfil, cel = L.simular('iphone', 'retrato', 'app');
    const modo = (vp, op) => L.calcular(pf, vp, op).refluxo;
    check('padrão por-linha no celular em pé (valor desconhecido também)', modo(cel) === 'por-linha' && modo(cel, { perfilCelular: 'por-linha' }) === 'por-linha' && modo(cel, { perfilCelular: 'zzz' }) === 'por-linha',
        [modo(cel), modo(cel, { perfilCelular: 'zzz' })]);
    const fila = L.calcular(pf, cel, { perfilCelular: 'em-fila' });
    const pos = blocosDe(fila).sort((a, b) => a.src.index - b.src.index).map((b) => b.pagina * 1000 + b.r * fila.grade.cols + b.c);
    check('em-fila força a fila: ordem de leitura, sem buracos', fila.refluxo === 'em-fila' && pos.every((v, i) => v === i) && pos.length === teclasComAcao(pf).length, [fila.refluxo, pos]);
    check('em-fila não mexe na grade literal (as colunas do dono cabem)', modo({ w: 852, h: 393, safe: [0, 59, 21, 59] }, { perfilCelular: 'em-fila' }) === 'literal');
    const tp = { w: 768, h: 1024, safe: SEM_SAFE };
    check('em-fila vale só no celular (no tablet em pé fica a regra híbrida)', modo(tp) === 'por-linha' && modo(tp, { perfilCelular: 'em-fila' }) === 'por-linha', [modo(tp), modo(tp, { perfilCelular: 'em-fila' })]);
}

// ---------- por-linha (decisão 15): a linha seguinte do dono pode entrar no buraco entre a última linha onde a anterior
// pôs uma tecla sem pular célula livre e o topo do bloco empurrado (que pulou célula livre para caber), se couber ali
// inteira e sem ocupar mais linhas visuais do que numa página vazia; senão começa depois da tecla mais baixa (a regra
// antiga). Tudo empurrado: vale a mais baixa. Se a linha do dono mudou de página no meio, conta só a página nova ----------
{
    const perfilNomeado = (cols, rows, spec) => ({ tipo: 'perfil', id: 'p', cols, rows,
        keys: spec.map(([index, title, extra]) => Object.assign({ index, actionId: 'a:' + index, title }, extra || {})) });
    // 'página:c,r' de cada tecla pelo título; ordem de leitura (linha, coluna) de uma página
    const onde = (res) => { const m = {}; blocosDe(res).forEach((b) => { m[b.src.title] = b.pagina + ':' + b.c + ',' + b.r; }); return m; };
    const ordem = (res, p) => res.paginas[p].blocos.slice().sort((a, b) => a.r - b.r || a.c - b.c).map((b) => b.src.title).join(' ');
    // 4x7 no molde do principal: 2x2 em 0; teclas em 2 e 3; 3x2 em 4; teclas em 9 e 10; 2x1 em 14; 3x1 em 18;
    // teclas em 21, 22; 2x1 em 23; teclas em 25, 26, 27
    const molde = perfilNomeado(7, 4, [[0, 'B0', { colSpan: 2, rowSpan: 2 }], [2, 'T2'], [3, 'T3'], [4, 'B4', { colSpan: 3, rowSpan: 2 }],
        [9, 'T9'], [10, 'T10'], [14, 'B14', { colSpan: 2 }], [18, 'B18', { colSpan: 3 }],
        [21, 'T21'], [22, 'T22'], [23, 'B23', { colSpan: 2 }], [25, 'T25'], [26, 'T26'], [27, 'T27']]);
    const tp = { w: 768, h: 1024, safe: SEM_SAFE }, celEmPe = { w: 390, h: 844, safe: [47, 0, 34, 0] };
    for (const [pele, op] of [['pele v1', undefined], ['pele v2', { pele: 'v2' }]]) {
        const res = L.calcular(molde, tp, op), at = onde(res);
        const grade = [res.classe, res.refluxo, res.grade.cols, res.grade.rows, res.paginas.length];
        check(`por-linha (${pele}): tablet em pé 768x1024 é 4 colunas por 6 linhas, por linha`, JSON.stringify(grade) === '["tablet-empe","por-linha",4,6,2]', grade);
        // B0 2x2 em 0,0; T2 e T3 ao lado; o 3x2 não cabe na linha e é empurrado para 0,2, deixando 2,1 e 3,1 livres
        check(`por-linha (${pele}): tecla da linha seguinte entra no buraco sob a linha de cima`, at.T9 === '0:2,1' && at.T10 === '0:3,1', [at.T9, at.T10]);
        check(`por-linha (${pele}): o bloco empurrado fica abaixo`, at.B4 === '0:0,2', at.B4);
        check(`por-linha (${pele}): tablet em pé ainda em 2 páginas`, res.paginas.length === 2, res.paginas.length);
        // B14 e B18 (os dois empurrados) sobem para baixo do 3x2; a linha de transporte vai inteira para a página 1
        check(`por-linha (${pele}): tablet em pé, as outras linhas do dono`, at.B14 === '0:0,4' && at.B18 === '0:0,5' && ordem(res, 1) === 'T21 T22 B23 T25 T26 T27' &&
            at.T21 === '1:0,0' && at.B23 === '1:2,0' && at.T25 === '1:0,1', at);
        const cel = L.calcular(molde, celEmPe, op), ac = onde(cel);
        // celular em pé (3 colunas): a linha de transporte não se embaralha (nada muda em relação a hoje)
        check(`por-linha (${pele}): dentro da linha do dono a ordem segue`, cel.refluxo === 'por-linha' && cel.grade.cols === 3 && cel.paginas.length === 2 &&
            ordem(cel, 1) === 'T21 T22 B23 T25 T26 T27' && ac.T25 === '1:2,1' && ac.T26 === '1:0,2', [cel.refluxo, cel.grade.cols, ordem(cel, 1), ac.T25, ac.T26]);
        check(`por-linha (${pele}): celular em pé, a página 0 como antes`, ordem(cel, 0) === 'B0 T2 T3 B4 T9 T10 B14 B18' && ac.T3 === '0:2,1' && ac.B4 === '0:0,2' &&
            ac.T9 === '0:0,4' && ac.B14 === '0:0,5' && ac.B18 === '0:0,6', ac);
    }
    // 7 teclas 1x1 na linha 0 e 2 na linha 1, 3 colunas: a linha 1 começa na linha 3 (não mistura grupos)
    const cheia = perfilNomeado(7, 2, ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((s, i) => [i, 'L0' + s]).concat([[7, 'L1a'], [8, 'L1b']]));
    const rc = L.calcular(cheia, celEmPe), atc = onde(rc);
    check('por-linha: linha cheia não cede o fim para a seguinte', rc.refluxo === 'por-linha' && atc.L0g === '0:0,2' && atc.L1a === '0:0,3' && atc.L1b === '0:1,3', [rc.refluxo, atc]);
    // linha do dono só com teclas empurradas: o 3x1 da linha 1 não cabe em 0,1 (o 1x2 ocupa 1,1) e vai para 0,2;
    // a linha 2 começa depois dele (em 0,3), não no buraco de 0,1
    const empurrada = perfilNomeado(5, 3, [[0, 'T0'], [1, 'V1', { rowSpan: 2 }], [2, 'T2'], [7, 'B7', { colSpan: 3 }], [10, 'T10']]);
    const re = L.calcular(empurrada, celEmPe), ate = onde(re);
    check('por-linha: tudo empurrado mantém a regra antiga', re.refluxo === 'por-linha' && ate.V1 === '0:1,0' && ate.B7 === '0:0,2' && ate.T10 === '0:0,3', [re.refluxo, ate]);
    // linha do dono maior que uma página (23 teclas, 3x7 no celular em pé): 21 na página 0 e 2 na página 1; a linha
    // seguinte começa na linha 1 da página 1 (a linha 6 da página 0 não conta)
    const longa = perfilNomeado(24, 2, Array.from({ length: 23 }, (_, i) => [i, 'R' + i]).concat([[24, 'M0'], [25, 'M1']]));
    const rl = L.calcular(longa, celEmPe), atl = onde(rl);
    check('por-linha: linha que muda de página no meio conta só a página nova', rl.refluxo === 'por-linha' && rl.paginas.length === 2 && atl.R20 === '0:2,6' &&
        atl.R22 === '1:1,0' && atl.M0 === '1:0,1' && atl.M1 === '1:1,1', [rl.refluxo, rl.paginas.length, atl.R22, atl.M0, atl.M1]);

    // achado da revisão da Tarefa 12: o buraco é só o que fica acima do bloco empurrado. O 2x1 da linha 0 não cabe ao
    // lado de Surdo e desce para 0,1; a linha de transporte não começa ao lado dele (ficaria partida em duas linhas) e
    // vai inteira para a linha 2, como antes da decisão 15
    const transporte = perfilNomeado(5, 2, [[0, 'Mic'], [1, 'Surdo'], [2, 'Fader', { colSpan: 2 }], [5, 'Ant'], [6, 'Play'], [7, 'Prox']]);
    for (const [pele, op] of [['pele v1', undefined], ['pele v2', { pele: 'v2' }]]) {
        const rt = L.calcular(transporte, L.simular('iphone', 'retrato', 'app'), op), att = onde(rt);
        check(`por-linha (${pele}): celular em pé, a linha seguinte não entra ao lado do bloco empurrado`, rt.refluxo === 'por-linha' && rt.grade.cols === 3 &&
            att.Fader === '0:0,1' && att.Ant === '0:0,2' && att.Play === '0:1,2' && att.Prox === '0:2,2', [rt.refluxo, rt.grade.cols, att]);
    }
    const transporte6 = perfilNomeado(6, 2, [[0, 'Mic'], [1, 'Surdo'], [2, 'Fader', { colSpan: 3 }], [6, 'Ant'], [7, 'Play'], [8, 'Prox']]);
    const r6 = L.calcular(transporte6, L.simular('ipad2', 'retrato', 'app')), at6 = onde(r6);
    check('por-linha: tablet em pé, a linha seguinte não entra ao lado do 3x1 empurrado', r6.refluxo === 'por-linha' && r6.grade.cols === 4 &&
        at6.Fader === '0:0,1' && at6.Ant === '0:0,2' && at6.Play === '0:1,2' && at6.Prox === '0:2,2', [r6.refluxo, r6.grade.cols, at6]);
    // a linha que entrou no buraco não puxa a seguinte para o lado do bloco empurrado: 2x2 em 1 e 2x1 em 4; teclas em 9
    // e 11 (entram no buraco da linha 1); teclas em 12 e 14 e 2x1 em 16 (recomeçam depois do 2x1 empurrado)
    const cascata = perfilNomeado(6, 3, [[0, 'C0'], [1, 'Q1', { colSpan: 2, rowSpan: 2 }], [4, 'W4', { colSpan: 2 }], [9, 'C9'], [11, 'C11'],
        [12, 'C12'], [14, 'C14'], [16, 'W16', { colSpan: 2 }]]);
    const rq = L.calcular(cascata, tp), atq = onde(rq);
    check('por-linha: depois da linha que entrou no buraco, a seguinte recomeça abaixo do bloco empurrado', rq.refluxo === 'por-linha' &&
        atq.C9 === '0:0,1' && atq.C11 === '0:3,1' && atq.W4 === '0:0,2' && atq.C12 === '0:0,3' && atq.C14 === '0:1,3' && atq.W16 === '0:2,3', [rq.refluxo, atq]);
    // buraco de duas linhas (2x3 em 0, 3x1 empurrado para 0,3): as 3 teclas da linha 1 só caberiam nele partidas em duas
    // linhas; vão inteiras para depois do 3x1
    const alto = perfilNomeado(7, 3, [[0, 'A0', { colSpan: 2, rowSpan: 3 }], [2, 'A2'], [3, 'A3'], [4, 'A4', { colSpan: 3 }], [9, 'A9'], [10, 'A10'], [11, 'A11']]);
    const ra = L.calcular(alto, tp), ata = onde(ra);
    check('por-linha: a linha só entra no buraco se ficar tão inteira quanto numa página vazia', ra.refluxo === 'por-linha' && ata.A4 === '0:0,3' &&
        ata.A9 === '0:0,4' && ata.A10 === '0:1,4' && ata.A11 === '0:2,4', [ra.refluxo, ata]);
    // em massa (perfis sintéticos com spans, gerador fixo): no por-linha, nenhuma linha visual tem teclas começando em
    // duas linhas do dono
    let semente = 12345;
    const sorteio = () => { semente = (semente * 1103515245 + 12345) & 0x7fffffff; return semente / 0x7fffffff; };
    const sinteticos = [];
    for (let n = 0; n < 150; n++) {
        const cols = 4 + Math.floor(sorteio() * 5), rows = 3 + Math.floor(sorteio() * 3), keys = [];
        for (let i = 0; i < cols * rows; i++) {
            if (sorteio() >= 0.7) continue;
            const k = { index: i, actionId: 'a:' + i, title: 'S' + i }, q = sorteio();
            if (q < 0.12) k.colSpan = 2; else if (q < 0.18) k.colSpan = 3; else if (q < 0.24) { k.colSpan = 2; k.rowSpan = 2; }
            else if (q < 0.28) k.rowSpan = 2; else if (q < 0.31) { k.colSpan = 3; k.rowSpan = 2; }
            keys.push(k);
        }
        sinteticos.push({ tipo: 'perfil', id: 's' + n, cols, rows, keys });
    }
    const falhas0m = fails;
    let porLinhaMassa = 0;
    for (const vp of telas36.map((t) => t.vp).concat([tp, celEmPe])) for (const op of [undefined, { pele: 'v2' }]) for (const pf of sinteticos) {
        const r = L.calcular(pf, vp, op);
        if (r.refluxo !== 'por-linha') continue;
        porLinhaMassa++;
        const dono = {};
        let misturada = null;
        blocosDe(r).forEach((b) => { const v = b.pagina + ':' + b.r, lin = Math.floor(b.src.index / pf.cols); if (v in dono && dono[v] !== lin) misturada = v; dono[v] = lin; });
        ok(misturada === null, 'linha visual com teclas de duas linhas do dono', pf.id, vp.w + 'x' + vp.h, op ? 'v2' : 'v1', misturada);
    }
    check('por-linha: nenhuma linha visual mistura começos de duas linhas do dono (perfis sintéticos)', fails === falhas0m && porLinhaMassa > 1000, porLinhaMassa);
}

// ---------- faixa de pé dos perfis de tablet (pele v1): só com mais de uma página, em duas passadas ----------
// Os pontinhos das páginas de continuação ficam numa faixa de 24 px (mais a área segura de baixo). Com uma página só o
// perfil fica com as métricas da V1 (pé de 8); a pele v2 já tem o pé de 40; o celular tem a faixa da prévia.
{
    const full = (rows, cols) => ({ tipo: 'perfil', id: 'p', rows, cols, keys: Array.from({ length: rows * cols }, (_, i) => ({ index: i, actionId: 'a:' + i })) });
    const foraDaFaixa = (res, vp) => blocosDe(res).every((b) => b.y + b.alt <= vp.h - res.metricas.base);
    const em = (r) => [r.classe, r.paginas.length, r.metricas.base, r.metricas.faixa, r.grade.oy, r.grade.rows];
    const vpTp = { w: 768, h: 1024, safe: SEM_SAFE };
    const tp = L.calcular(full(4, 7), vpTp, { pele: 'v1' });
    check('tablet em pé com continuação ganha faixa de 24', tp.paginas.length > 1 && tp.metricas.base === 24, em(tp));
    check('tablet deitado de uma página fica sem faixa', L.calcular(full(4, 7), { w: 1024, h: 768, safe: SEM_SAFE }, { pele: 'v1' }).metricas.base === 8);
    check('com continuação: metricas.faixa = 24 e a grade termina onde a faixa começa', tp.metricas.faixa === 24 && foraDaFaixa(tp, vpTp) && Math.max(...blocosDe(tp).map((b) => b.y + b.alt)) === vpTp.h - 24,
        [tp.metricas.faixa, Math.max(...blocosDe(tp).map((b) => b.y + b.alt))]);
    const um = L.calcular(full(2, 3), vpTp, { pele: 'v1' });
    check('tablet em pé de uma página fica sem faixa', um.paginas.length === 1 && um.metricas.base === 8 && um.metricas.faixa === 0, em(um));
    const vpAir = { w: 834, h: 1194, safe: [24, 0, 20, 0] };
    const air = L.calcular(full(5, 8), vpAir, { pele: 'v1' });
    check('a área segura de baixo soma à faixa (24 + 20)', air.paginas.length > 1 && air.metricas.base === 44 && foraDaFaixa(air, vpAir), em(air));
    const vpRec = { w: 700, h: 620, safe: SEM_SAFE };
    const rec = L.calcular(full(5, 8), vpRec, { pele: 'v1' });
    check('recuo do tablet deitado com continuação também ganha a faixa (o aviso e o recuo ficam)', rec.recuo === true && rec.classe === 'tablet-empe' && rec.paginas.length > 1 &&
        rec.metricas.base === 24 && rec.avisos.length === 1 && foraDaFaixa(rec, vpRec), [em(rec), rec.avisos]);
    const hud = L.calcular(full(4, 7), vpTp, { pele: 'v1', reservaTopo: 39 });
    check('com o HUD: a reserva no topo e a faixa no pé', hud.metricas.base === 24 && !!hud.metricas.reserva && hud.grade.oy === 55 && foraDaFaixa(hud, vpTp), em(hud));
    const nf = L.calcular(full(4, 7), vpTp, { pele: 'v1', semFlexGap: true });
    check('sem gap em flex: o vão no topo e a faixa no pé', nf.metricas.base === 24 && nf.grade.oy === 16 && foraDaFaixa(nf, vpTp), em(nf));
    check('pele padrão (sem opção) é a v1: também ganha a faixa', L.calcular(full(4, 7), vpTp).metricas.base === 24);
    check('pele v2: o pé de 40, com ou sem continuação', L.calcular(full(4, 7), vpTp, { pele: 'v2' }).metricas.base === 40 && L.calcular(full(2, 3), vpTp, { pele: 'v2' }).metricas.base === 40);
    const cel = L.calcular(full(5, 8), { w: 844, h: 390, safe: [0, 47, 21, 47] }, { pele: 'v1' });
    check('celular deitado: 3 páginas (18, 18, 4) com a faixa da prévia (26 + 21)', JSON.stringify(cel.paginas.map((p) => p.blocos.length)) === '[18,18,4]' && cel.metricas.base === 47 && cel.metricas.faixa === 26, em(cel));
    check('celular: a faixa não depende do número de páginas', L.calcular(full(1, 2), { w: 844, h: 390, safe: [0, 47, 21, 47] }, { pele: 'v1' }).metricas.base === 47);
    check('a faixa não muda a função metricas (pura)', JSON.stringify(L.metricas('tablet-empe', vpTp, 'perfil', 'v1')) === JSON.stringify(L.metricas('tablet-empe', vpTp, 'perfil')) && L.metricas('tablet-empe', vpTp, 'perfil', 'v1').base === 8);
}

// ---------- invariantes dos perfis com reserva, pele v2 e em-fila ----------
{
    const comVazias = { tipo: 'perfil', id: 'vazias', cols: 5, rows: 3, keys: [{ index: 0, colSpan: 2, badge: 'x' }, { index: 1, title: 'T1', actionId: 'a:1' },
        { index: 3, actionId: 'vol_slider:master', tall: true }, { index: 4, icon: 'mic' }, { index: 6, title: 'T6', actionId: 'a:6', uid: 'u6' },
        { index: 9, title: 'T9', tall: true, uid: 'u6' }, { index: 10, title: 'T10', actionId: 'a:10', colSpan: 3 }, { index: 14, imageFill: true, icon: 'data:x' }] };
    const perfis = [FACES.perfil, comVazias];
    const ops = [{ reservaTopo: 39 }, { pele: 'v2', reservaTopo: 34 }, { perfilCelular: 'em-fila' }, { pele: 'v1' }];
    const telas = telas36.map((t) => [t.nome, t.vp]).concat(EXTRAS.map(([w, h, s]) => [`extra ${w}x${h}`, { w, h, safe: s || SEM_SAFE }]));
    const falhas0f = fails;
    for (const [nome, vp] of telas) for (const f of perfis) for (const op of ops) invariantes(f, vp, `${nome}/${f.id} ${JSON.stringify(op)}`, op);
    check(`perfis com reserva, pele v2 e em-fila: invariantes em ${telas.length} telas × ${perfis.length} perfis × ${ops.length} opções`, fails === falhas0f, { falhas: fails - falhas0f });
}

// ---------- perfil literal: linhas vazias seguidas que cobrem uma página inteira não deixam página em branco ----------
{
    const perfilCom = (cols, rows, indices, extra) => ({ tipo: 'perfil', rows, cols,
        keys: indices.map((i) => Object.assign({ index: i, actionId: 'a:' + i, title: 'T' + i }, (extra || {})[i] || {})) });
    const tamanhos = (r) => r.paginas.map((p) => p.blocos.length);
    const ondeEsta = (r, idx) => { const b = blocoDaTecla(r, idx); return b && [b.pagina, b.c, b.r, b.h]; };
    const baixo = { w: 568, h: 212, safe: SEM_SAFE };
    const PERFIS = {
        meio: perfilCom(5, 5, [0, 1, 2, 3, 4, 20, 21, 22, 23, 24]),        // linhas 1 a 3 vazias
        topo: perfilCom(5, 5, [20, 21, 22, 23, 24]),                       // linhas 0 a 3 vazias
        span: perfilCom(5, 5, [0, 21, 22, 23, 24], { 0: { rowSpan: 4 } }), // span de 4 linhas cortado em páginas de 2
        soltas: perfilCom(5, 5, [0, 15, 20]),                              // vazias que não cobrem uma página
        meio3: perfilCom(3, 5, [0, 1, 2, 12, 13, 14]),                     // 3 colunas: literal também em pé
        vazio: perfilCom(5, 5, [])
    };
    const rm = L.calcular(PERFIS.meio, baixo);
    check('linhas vazias no meio (568x212, literal): páginas 5 e 5, a linha 4 no topo da página 1',
        rm.refluxo === 'literal' && JSON.stringify(tamanhos(rm)) === '[5,5]' && JSON.stringify(ondeEsta(rm, 20)) === '[1,0,0,1]', [rm.refluxo, tamanhos(rm)]);
    const rt = L.calcular(PERFIS.topo, baixo);
    check('linhas vazias no topo: uma página só, sem páginas em branco antes', JSON.stringify(tamanhos(rt)) === '[5]' && JSON.stringify(ondeEsta(rt, 20)) === '[0,0,0,1]', tamanhos(rt));
    const rs = L.calcular(PERFIS.span, baixo);
    check('span de 4 linhas cortado não deixa página em branco', JSON.stringify(tamanhos(rs)) === '[1,4]' && JSON.stringify(ondeEsta(rs, 0)) === '[0,0,0,2]', tamanhos(rs));
    const ro = L.calcular(PERFIS.soltas, baixo);
    check('linha vazia que não cobre uma página fica (a tecla 15 segue na linha 1 da página dela)',
        JSON.stringify(tamanhos(ro)) === '[1,1,1]' && JSON.stringify(ondeEsta(ro, 15)) === '[1,0,1,1]', [tamanhos(ro), ondeEsta(ro, 15)]);
    const rv = L.calcular(PERFIS.vazio, baixo);
    check('perfil sem teclas: uma página, vazia', rv.paginas.length === 1 && rv.paginas[0].blocos.length === 0, tamanhos(rv));
    const falhas0e = fails;
    const telasVazias = telas36.map((t) => [t.nome, t.vp]).concat(EXTRAS.map(([w, h, s]) => [`extra ${w}x${h}`, { w, h, safe: s || SEM_SAFE }]));
    for (const w of [568, 640, 852]) for (let h = 200; h <= 420; h += 11) telasVazias.push([`baixa ${w}x${h}`, { w, h, safe: SEM_SAFE }]);
    for (const w of [320, 360, 390, 430]) for (let h = 460; h <= 940; h += 40) telasVazias.push([`em pé ${w}x${h}`, { w, h, safe: SEM_SAFE }]);
    for (const [nome, vp] of telasVazias) for (const f of Object.keys(PERFIS)) invariantes(PERFIS[f], vp, `vazias ${nome}/${f}`);
    check(`perfis com linhas vazias seguidas: invariantes (sem página em branco) em ${telasVazias.length} telas × ${Object.keys(PERFIS).length} perfis`, fails === falhas0e, { falhas: fails - falhas0e });
}

// ---------- ES5 ----------
{
    const src = fs.readFileSync(path.join(WEB, 'layout.js'), 'utf8');
    let parser = true;
    try { require.resolve('@babel/parser', { paths: [LEGACY_BUILD] }); } catch (e) { parser = false; }
    if (!parser) console.log('PULADO es5check: @babel/parser não instalado (npm ci em scripts/legacy-build)');
    else { const probs = require(path.join(LEGACY_BUILD, 'es5check')).check(src); check('layout.js passa no es5check (Safari 9)', probs.length === 0, probs); }
    // fonte sem comentários (aspas respeitadas; o layout.js não tem regex literal)
    let semComentarios = '';
    for (let i = 0; i < src.length; i++) {
        const c = src[i], d = src[i + 1];
        if (c === '/' && d === '*') { const f = src.indexOf('*/', i + 2); i = f < 0 ? src.length : f + 1; continue; }
        if (c === '/' && d === '/') { const f = src.indexOf('\n', i); i = f < 0 ? src.length : f - 1; continue; }
        if (c === '\'' || c === '"') { let j = i + 1; while (j < src.length && src[j] !== c) { if (src[j] === '\\') j++; j++; } semComentarios += src.slice(i, j + 1); i = j; continue; }
        semComentarios += c;
    }
    const apis = semComentarios.match(/Object\.values|Object\.entries|padStart|padEnd|\.flat\(|flatMap|Object\.fromEntries/g) || [];
    check('layout.js sem APIs que o Safari 9 não tem', apis.length === 0 && semComentarios.length > 1000, apis);
}

// ---------- faces pelo documento (fase 3): tipoDe, faceDeDoc, formas por face, larga pela área útil, partes do Contexto ----------
{
    const { faceDocs, decorate, ctxKey, parte } = require('../fixtures/faces-docs.js');
    const FACES_DOC = ['mesa', 'tocando', 'sistema'];
    // um check que lança (função ainda não existe) vira FAIL com a mensagem, e os seguintes continuam rodando
    const tenta = (nome, fn) => { let r, erro; try { r = fn(); } catch (e) { erro = String(e && e.message); } check(nome, r === true, erro === undefined ? r : erro); };
    const NOVOS = ['tipoDe', 'kDe', 'faceDeDoc', 'areaUtil', 'encaixarContexto'];
    check('exports novos da fase 3 presentes', NOVOS.every((k) => typeof L[k] === 'function') && !!L.FORMAS_FACE && typeof L.FORMAS_FACE === 'object', NOVOS.filter((k) => typeof L[k] !== 'function'));

    // ----- tipoDe e kDe: a tabela do contrato -----
    const TABELA = [
        [{ actionId: 'clock:big' }, 'hora'], [{ actionId: 'context:auto' }, 'contexto'],
        [{ actionId: 'discord:toggle_mute' }, 'mic'], [{ actionId: 'discord:toggle_deafen' }, 'surdo'], [{ actionId: 'discord:ptt' }, 'falar'], [{ actionId: 'discord:open' }, 'focar'],
        [{ actionId: 'player:now_playing' }, 'agora'], [{ actionId: 'spotify:now_playing' }, 'agora'],
        [{ actionId: 'player:now_playing', vista: 'capa' }, 'capa'], [{ actionId: 'spotify:now_playing', vista: 'capa' }, 'capa'],
        [{ actionId: 'player:now_playing', vista: 'faixa' }, 'faixa'], [{ actionId: 'spotify:now_playing', vista: 'faixa' }, 'faixa'],
        [{ actionId: 'player:now_playing', vista: 'xyz' }, 'agora'],
        [{ actionId: 'player:prev' }, 'prev'], [{ actionId: 'spotify:prev' }, 'prev'], [{ actionId: 'media:prev' }, 'prev'],
        [{ actionId: 'player:play_pause' }, 'pause'], [{ actionId: 'spotify:play_pause' }, 'pause'], [{ actionId: 'media:play_pause' }, 'pause'],
        [{ actionId: 'player:next' }, 'next'], [{ actionId: 'spotify:next' }, 'next'], [{ actionId: 'media:next' }, 'next'],
        [{ actionId: 'vol_slider:master' }, 'volume'], [{ actionId: 'vol_slider:spotify' }, 'volume'],
        [{ actionId: 'stats:cpu_temp' }, 'grande'], [{ actionId: 'stats:cpu' }, 'grande'], [{ actionId: 'stats:gpu_temp' }, 'grande'], [{ actionId: 'stats:gpu' }, 'grande'], [{ actionId: 'stats:ram' }, 'grande'],
        [{ actionId: 'ai:claude' }, 'grandeIa'], [{ actionId: 'claude:summary' }, 'sessoes'],
        [{ actionId: 'discord:quick_switcher' }, 'tecla'], [{ actionId: 'media:vol_up' }, 'tecla'], [{ actionId: 'stats:disk' }, 'tecla'], [{ actionId: 'ai:claude_5h' }, 'tecla'],
        [{ actionId: 'media:now_playing' }, 'tecla'], [{ actionId: 'constructor' }, 'tecla'], [{ actionId: '__proto__' }, 'tecla'], [{ actionId: 7 }, 'tecla'],
        [{}, 'tecla'], [{ title: 'Sem ação' }, 'tecla'], [null, 'tecla'], [undefined, 'tecla']
    ];
    tenta('tipoDe: tabela do contrato', () => {
        const erradas = TABELA.filter(([k, tipo]) => L.tipoDe(k) !== tipo).map(([k, tipo]) => [k, tipo, L.tipoDe(k)]);
        return erradas.length === 0 ? true : erradas;
    });
    tenta('kDe: cpu, gpu e ram só pelo actionId dos grande', () => {
        const casos = [['stats:cpu_temp', 'cpu'], ['stats:cpu', 'cpu'], ['stats:gpu_temp', 'gpu'], ['stats:gpu', 'gpu'], ['stats:ram', 'ram'], ['ai:claude', undefined], ['clock:big', undefined], ['stats:disk', undefined]];
        const erradas = casos.filter(([a, k]) => L.kDe({ actionId: a }) !== k).map(([a]) => a);
        return erradas.length === 0 && L.kDe({}) === undefined && L.kDe(null) === undefined ? true : erradas;
    });
    tenta('tipoDe da fixture bate com o tipo do bloco da prévia', () => {
        const falhas = [];
        for (const f of FACES_DOC) for (const k of faceDocs()[f].keys) {
            if (!k.uid) continue;
            const b = FACES[f].blocos.find((x) => x.id === k.uid);
            if (!b || L.tipoDe(k) !== b.tipo) falhas.push([f, k.uid, L.tipoDe(k), b && b.tipo]);
        }
        return falhas.length === 0 ? true : falhas;
    });

    // ----- FORMAS_FACE e o FACES que lê dela (C6) -----
    tenta('FORMAS_FACE: as formas da prévia por face e tipo, e o FACES lê delas', () => {
        const F = L.FORMAS_FACE, hora = L.FACES.tocando.blocos.find((b) => b.id === 'hora'), ctx = L.FACES.tocando.blocos.find((b) => b.id === 'ctx'), hs = L.FACES.sistema.blocos.find((b) => b.id === 'hora');
        return JSON.stringify(Object.keys(F)) === '["tocando","sistema"]' && JSON.stringify(Object.keys(F.tocando)) === '["hora","contexto"]' && JSON.stringify(Object.keys(F.sistema)) === '["hora"]'
            && hora.formas === F.tocando.hora && ctx.formas === F.tocando.contexto && hs.formas === F.sistema.hora
            && JSON.stringify(F.tocando.hora) === JSON.stringify(FACES.tocando.blocos.find((b) => b.id === 'hora').formas)
            && JSON.stringify(F.tocando.contexto) === JSON.stringify(FACES.tocando.blocos.find((b) => b.id === 'ctx').formas)
            && JSON.stringify(F.sistema.hora) === JSON.stringify(FACES.sistema.blocos.find((b) => b.id === 'hora').formas)
            && L.FACES.mesa.blocos.every((b) => b.formas === undefined);
    });

    // ----- faceDeDoc -----
    const proj = (b) => JSON.stringify({ id: b.id, tipo: b.tipo, k: b.k, prio: b.prio, base: b.base, larga: b.larga, formas: b.formas });
    const prevBloco = (b) => Object.assign({}, b, { base: [b.base[0], b.base[1], b.base[2] || 1, b.base[3] || 1], larga: [b.larga[0], b.larga[1], b.larga[2] || 1, b.larga[3] || 1] });
    tenta('faceDeDoc dá os blocos da prévia', () => {
        const falhas = [];
        for (const f of FACES_DOC) {
            const fd = L.faceDeDoc(faceDocs()[f]);
            const a = fd.blocos.slice().sort((x, y) => (x.id < y.id ? -1 : 1)).map(proj);
            const b = FACES[f].blocos.map(prevBloco).sort((x, y) => (x.id < y.id ? -1 : 1)).map(proj);
            if (JSON.stringify(a) !== JSON.stringify(b)) falhas.push([f, a, b]);
            if (fd.id !== f || fd.nome !== FACES[f].nome || JSON.stringify(fd.base) !== JSON.stringify(FACES[f].base) || JSON.stringify(fd.larga) !== JSON.stringify(FACES[f].larga)) falhas.push([f, 'cabeça', fd.id, fd.nome, fd.base, fd.larga]);
        }
        return falhas.length === 0 ? true : falhas;
    });
    // o mesmo documento no formato do disco: a larga só com { index, uid, colSpan?, rowSpan? } e as vazias
    const docDisco = (f) => {
        const d = faceDocs()[f];
        d.larga.keys = d.larga.keys.map((k) => (k.uid ? Object.assign({ index: k.index, uid: k.uid }, k.colSpan ? { colSpan: k.colSpan } : {}, k.rowSpan ? { rowSpan: k.rowSpan } : {}) : { index: k.index, title: '' }));
        return d;
    };
    tenta('faceDeDoc: a larga no formato do disco dá o mesmo que a da loadFace', () => FACES_DOC.every((f) => JSON.stringify(L.faceDeDoc(docDisco(f))) === JSON.stringify(L.faceDeDoc(faceDocs()[f]))));
    tenta('faceDeDoc: os spans da larga são os dela, sem herdar da base', () => {
        const d = faceDocs().mesa, ctx = d.larga.keys.find((k) => k.uid === 'ctx'), hora = d.larga.keys.find((k) => k.uid === 'hora');
        delete ctx.colSpan; delete ctx.rowSpan; hora.colSpan = 3;
        const fd = L.faceDeDoc(d), bl = (id) => fd.blocos.find((b) => b.id === id);
        return JSON.stringify(bl('ctx').larga) === '[3,2,1,1]' && JSON.stringify(bl('ctx').base) === '[3,2,3,2]' && JSON.stringify(bl('hora').larga) === '[0,0,3,2]';
    });
    tenta('faceDeDoc: larga ausente ou malformada dá face e blocos sem larga', () => {
        const ruins = [undefined, null, 7, 'x', [], {}, { rows: 4, cols: 7 }, { rows: 4, cols: 7, keys: 'x' }, { rows: 0, cols: 7, keys: [] }, { rows: 4, cols: 'x', keys: [] }, { rows: 4.5, cols: 7, keys: [] }];
        return ruins.every((l) => {
            const d = faceDocs().mesa; if (l === undefined) delete d.larga; else d.larga = l;
            const fd = L.faceDeDoc(d);
            return fd.larga === undefined && fd.blocos.length === 7 && fd.blocos.every((b) => b.larga === undefined);
        });
    });
    tenta('faceDeDoc: bloco sem par na larga, ou com a célula fora dela, fica sem larga', () => {
        const d = faceDocs().mesa;
        d.larga.keys = d.larga.keys.map((k) => (k.uid === 'focar' ? { index: k.index, title: '' } : k.uid === 'surdo' ? Object.assign({}, k, { index: 99 }) : k));
        const fd = L.faceDeDoc(d), bl = (id) => fd.blocos.find((b) => b.id === id);
        return bl('focar').larga === undefined && bl('surdo').larga === undefined && bl('mic').larga !== undefined && fd.larga && fd.larga.cols === 7;
    });
    tenta('faceDeDoc: só teclas com uid e com ação; uid inválido ou repetido não vira bloco; o documento fica intacto', () => {
        const d = faceDocs().mesa;
        d.keys[1] = { index: 1, uid: 'sem-acao', title: '' };                               // uid, mas sem ação nem rótulo
        d.keys[2] = { index: 2, actionId: 'discord:open', title: 'Sem uid' };               // ação, mas sem uid
        d.keys[3] = { index: 3, uid: '__proto__', actionId: 'discord:open', title: 'X' };   // nome do Object.prototype
        d.keys[6] = { index: 6, uid: 'k6', actionId: 'discord:open', title: 'X' };          // forma reservada ao recuo
        d.keys[7] = { index: 7, uid: 'mic', actionId: 'discord:open', title: 'repetido' };  // uid já usado
        d.keys[8] = null;
        const antes = JSON.stringify(d), fd = L.faceDeDoc(d), ids = fd.blocos.map((b) => b.id), intacto = JSON.stringify(d) === antes;
        const d2 = faceDocs().mesa, c0 = JSON.stringify(d2);
        L.calcular(Object.assign({ tipo: 'face' }, d2), { w: 1024, h: 768, safe: SEM_SAFE });
        return intacto && JSON.stringify(ids) === JSON.stringify(['hora', 'mic', 'surdo', 'falar', 'focar', 'agora', 'ctx']) && JSON.stringify(d2) === c0 ? true : [ids, intacto];
    });
    tenta('faceDeDoc: span que passa da grade é preso à borda dela', () => {
        const d = faceDocs().mesa;
        d.keys.find((k) => k.uid === 'mic').colSpan = 9; d.keys.find((k) => k.uid === 'falar').rowSpan = 9;
        const fd = L.faceDeDoc(d), bl = (id) => fd.blocos.find((b) => b.id === id);
        return JSON.stringify(bl('mic').base) === '[4,0,2,1]' && JSON.stringify(bl('falar').base) === '[4,1,1,3]';
    });
    tenta('faceDeDoc: documento sem teclas dá uma página vazia no calcular, sem lançar', () => {
        const vazios = [{ id: 'mesa', name: 'Mesa', rows: 4, cols: 6, keys: [] }, { id: 'mesa', name: 'Mesa', rows: 4, cols: 6 }, { id: 'tocando', rows: 5, cols: 7, keys: 'x' }];
        return vazios.every((d) => [[1024, 768], [1180, 820], [768, 1024], [390, 844], [844, 390]].every(([w, h]) => {
            const r = L.calcular(Object.assign({ tipo: 'face' }, d), { w, h, safe: SEM_SAFE });
            return r.paginas.length === 1 && r.paginas[0].blocos.length === 0;
        }));
    });

    // ----- calcular do documento = calcular da prévia -----
    const retsDe = (r) => JSON.stringify([r.classe, r.paginas.length, r.grade.larga === true, Object.keys(r.porId).sort().map((id) => { const b = r.porId[id]; return [id, b.x, b.y, b.larg, b.alt, b.pagina, b.c, b.r, b.w, b.h]; })]);
    const doc = (f) => Object.assign({ tipo: 'face' }, faceDocs()[f]);
    tenta(`calcular do documento = calcular da prévia, em ${telas36.length} telas simuladas`, () => {
        const falhas = [];
        for (const t of telas36) for (const f of FACES_DOC) if (retsDe(L.calcular(doc(f), t.vp)) !== retsDe(L.calcular(FACES[f], t.vp))) falhas.push([t.nome, f]);
        return falhas.length === 0 ? true : falhas.slice(0, 5);
    });
    tenta('calcular do documento = calcular da prévia, na malha w 300..1400 / h 260..1400 (e com áreas seguras)', () => {
        const falhas = []; let n = 0;
        const un = (vp, rot) => FACES_DOC.forEach((f) => { n++; if (retsDe(L.calcular(doc(f), vp)) !== retsDe(L.calcular(FACES[f], vp))) falhas.push([rot, f]); });
        for (let w = 300; w <= 1400; w += 37) for (let h = 260; h <= 1400; h += 41) un({ w, h, safe: SEM_SAFE }, `${w}x${h}`);
        for (const s of [[59, 0, 34, 0], [0, 59, 21, 59], [20, 0, 0, 0], [0, 0, 0, 32], [24, 24, 20, 24]]) for (let w = 320; w <= 1400; w += 83) for (let h = 280; h <= 1000; h += 97) un({ w, h, safe: s }, `${w}x${h} s${s}`);
        return falhas.length === 0 && n > 3000 ? true : falhas.slice(0, 5);
    });
    tenta('calcular do documento: opcoes (ajustes, classe) valem como na prévia, e a cópia do documento não é tocada', () => {
        const op = { ajustes: { 'tablet-empe': { blocos: { mic: { pagina: 1 } } } } };
        const vp = { w: 768, h: 1024, safe: SEM_SAFE }, a = L.calcular(doc('mesa'), vp, op), b = L.calcular(FACES.mesa, vp, op);
        const forca = L.calcular(doc('tocando'), { w: 1024, h: 768, safe: SEM_SAFE }, { classe: 'celular-empe' });
        return retsDe(a) === retsDe(b) && retsDe(a) !== retsDe(L.calcular(doc('mesa'), vp)) && a.porId.mic.pagina === 1 && forca.classe === 'celular-empe';
    });

    // ----- C7: a larga pela área útil -----
    tenta('C7: areaUtil é a largura menos as áreas seguras laterais', () => L.areaUtil({ w: 1100 }) === 1100 && L.areaUtil({ w: 1140, h: 800, safe: { t: 0, r: 24, b: 0, l: 24 } }) === 1092
        && L.areaUtil({ w: 1180, h: 820, safe: [24, 0, 20, 0] }) === 1180 && L.areaUtil({ w: 932, h: 430, safe: [0, 59, 21, 59] }) === 814);
    tenta('C7: usaLarga diz se a face do motor é desenhada na variante larga (a mesma regra do calcular)', () => {
        const f = L.faceDeDoc(doc('mesa'));
        const semPar = Object.assign({}, f, { blocos: f.blocos.map((b) => ({ id: b.id, tipo: b.tipo, base: b.base })) });
        const { larga, ...baseSo } = f;
        return typeof L.usaLarga === 'function' && L.usaLarga(f, { w: 1180, h: 820 }) === true && L.usaLarga(f, { w: 1112, h: 834 }) === true
            && L.usaLarga(f, { w: 1024, h: 768 }) === false && L.usaLarga(f, { w: 1140, h: 800, safe: { t: 0, r: 24, b: 0, l: 24 } }) === false
            && L.usaLarga(baseSo, { w: 1180, h: 820 }) === false && L.usaLarga(semPar, { w: 1180, h: 820 }) === false
            && L.usaLarga(f, { w: 1180, h: 820 }) === L.calcular(doc('mesa'), { w: 1180, h: 820 }).grade.larga;
    });
    tenta('C7: larga pela área útil', () => {
        const ligada = (vp) => L.calcular(doc('mesa'), vp).grade.larga;
        return ligada({ w: 1112, h: 834 }) === true                                              // iPad de 1112 sem área segura
            && ligada({ w: 1140, h: 800, safe: { t: 0, r: 24, b: 0, l: 24 } }) === false          // 1140 - 48 = 1092 < 1100
            && ligada({ w: 1100, h: 800 }) === true && ligada({ w: 1099, h: 800 }) === false
            && ligada({ w: 1148, h: 800, safe: [0, 24, 0, 24] }) === true;                         // 1148 - 48 = 1100
    });
    tenta('C7: sem área segura, a decisão é a de sempre (1100 medidos); com ela, a largura útil decide, também no gate da face', () => {
        const base = L.calcular(doc('mesa'), { w: 1140, h: 800, safe: { t: 0, r: 24, b: 0, l: 24 } });   // sem larga: grade da base (6 colunas)
        const larga = L.calcular(doc('mesa'), { w: 1180, h: 820, safe: SEM_SAFE });
        return base.grade.cols === 6 && larga.grade.cols === 7 && base.classe === 'tablet-deitado' && larga.classe === 'tablet-deitado' && larga.porId.hora.w === 5;
    });
    tenta('C7: ocupante sem par na larga vai para a continuação (1180x820) e nada some', () => {
        const d = doc('mesa'); d.larga.keys = d.larga.keys.map((k) => (k.uid === 'focar' ? { index: k.index, title: '' } : k));
        const r = L.calcular(d, { w: 1180, h: 820, safe: SEM_SAFE }), p0 = r.paginas[0].blocos.map((b) => b.id).sort();
        const focar = r.porId.focar;
        const sem = L.calcular(d, { w: 1024, h: 768, safe: SEM_SAFE });
        return r.paginas.length === 2 && focar.pagina === 1 && JSON.stringify(p0) === JSON.stringify(['agora', 'ctx', 'falar', 'hora', 'mic', 'surdo'])
            && focar.w === 1 && focar.h === 1 && focar.c === 0 && focar.r === 0 && r.paginas[1].alvos === 1 && r.paginas[0].blocos.every((b) => b.pagina === 0)
            && r.grade.larga === true && r.grade.cols === 7 && focar.larg > 0 && focar.alt > 0
            && sem.paginas.length === 1 && sem.porId.focar.pagina === 0 && sem.porId.focar.c === 5 && sem.porId.focar.r === 1;
    });
    tenta('C7: vários sem par vão para a continuação em ordem de leitura, com o span da base', () => {
        const d = doc('mesa'), semPar = ['mic', 'surdo', 'agora'];
        d.larga.keys = d.larga.keys.map((k) => (semPar.indexOf(k.uid) >= 0 ? { index: k.index, title: '' } : k));
        const r = L.calcular(d, { w: 1180, h: 820, safe: SEM_SAFE }), q = (id) => r.porId[id];
        return r.paginas.length === 2 && semPar.every((id) => q(id).pagina === 1)
            && JSON.stringify([q('mic').c, q('mic').r, q('mic').w, q('mic').h]) === '[0,0,1,1]' && JSON.stringify([q('surdo').c, q('surdo').r]) === '[1,0]'
            && JSON.stringify([q('agora').c, q('agora').r, q('agora').w, q('agora').h]) === '[2,0,3,2]'
            && r.paginas[1].alvos === 1 + 1 + 4 && r.paginas[0].blocos.length === 4;
    });
    tenta('C7: o aviso de cada bloco que foi para a continuação, e larga sem nenhum par vale a base (página 0 nunca em branco)', () => {
        const d = doc('mesa'); d.larga.keys = d.larga.keys.map((k) => (k.uid === 'focar' ? { index: k.index, title: '' } : k));
        const r = L.calcular(d, { w: 1180, h: 820, safe: SEM_SAFE });
        const nenhum = doc('mesa'); nenhum.larga.keys = nenhum.larga.keys.map((k) => ({ index: k.index, title: '' }));
        const b = L.calcular(nenhum, { w: 1180, h: 820, safe: SEM_SAFE });
        return r.avisos.length === 1 && r.avisos[0].indexOf('focar') === 0 && L.calcular(doc('mesa'), { w: 1180, h: 820, safe: SEM_SAFE }).avisos.length === 0
            && b.paginas.length === 1 && b.grade.larga === false && b.grade.cols === 6 && b.paginas[0].blocos.length === 7;
    });
    tenta('C7: face da prévia (com blocos) sem par na larga também vai para a continuação', () => {
        const f = JSON.parse(JSON.stringify(FACES.mesa)); delete f.blocos.find((b) => b.id === 'focar').larga;
        const r = L.calcular(f, { w: 1180, h: 820, safe: SEM_SAFE });
        return r.paginas.length === 2 && r.porId.focar.pagina === 1 && L.calcular(f, { w: 1024, h: 768, safe: SEM_SAFE }).paginas.length === 1;
    });
    tenta('C7: a grade da continuação é a mesma da página 0 e o bloco fica dentro dela', () => {
        const d = doc('tocando'); d.larga.keys = d.larga.keys.map((k) => (['prev', 'next'].indexOf(k.uid) >= 0 ? { index: k.index, title: '' } : k));
        const r = L.calcular(d, { w: 1194, h: 834, safe: [24, 0, 20, 0] }), g = r.grade;
        return r.paginas.length === 2 && r.paginas[1].blocos.every((b) => b.c + b.w <= g.cols && b.r + b.h <= g.rows && b.x >= 0 && b.x + b.larg <= 1194 && b.y + b.alt <= 834 - 20);
    });

    // ----- encaixarContexto -----
    const ESTADOS = ['calmo', 'chamada', 'alerta'], TEMAS = ['noite', 'dia', 'madrugada'];
    tenta('encaixarContexto reproduz a prévia (telas simuladas × face × estado × tema)', () => {
        const falhas = []; let n = 0;
        for (const t of telas36) for (const f of FACES_DOC) {
            const r = L.calcular(FACES[f], t.vp), b = r.porId.ctx, g = r.grade;
            for (const estado of ESTADOS) for (const tema of TEMAS) {
                const c = { face: f, estado, tema, cel: L.celular(r.classe) };
                const prev = L.partesContexto(c, b, g), tipos = prev.map((p) => (p.tipo === 'sessaoCurta' ? 'sessao' : p.tipo));
                const a = L.encaixarContexto(c, b, g, tipos).map((p) => [p.vaga, p.c, p.r, p.w, p.h]), e = prev.map((p) => [p.tipo, p.c, p.r, p.w, p.h]);
                n++;
                if (JSON.stringify(a) !== JSON.stringify(e)) falhas.push([t.nome, f, estado, tema, a, e]);
                const b2 = L.encaixarContexto(c, b, g, tipos).map((p) => p.tipo);
                if (JSON.stringify(b2) !== JSON.stringify(tipos)) falhas.push([t.nome, f, estado, tema, 'tipo', b2, tipos]);
            }
        }
        return falhas.length === 0 && n === telas36.length * 27 ? true : falhas.slice(0, 3);
    });
    {
        const vp = { w: 1024, h: 768, safe: SEM_SAFE };
        const ctxDe = (f, estado, tema) => { const r = L.calcular(FACES[f], vp), c = { face: f, estado, tema: tema || 'noite', cel: false }; return { r, c, b: r.porId.ctx, g: r.grade }; };
        const forma = (f, estado, tipos, tema) => { const x = ctxDe(f, estado, tema); return L.encaixarContexto(x.c, x.b, x.g, tipos.split(',').filter(Boolean)).map((p) => [p.tipo, p.c, p.r, p.w, p.h].join(' ')); };
        const par = (a) => JSON.stringify(a);
        tenta('encaixarContexto (1024x768): os blocos da base são Mesa 3x2, Tocando 3x1 e Sistema 2x3', () => {
            const d = (f) => { const b = ctxDe(f, 'alerta').b; return [b.w, b.h].join('x'); };
            return d('mesa') === '3x2' && d('tocando') === '3x1' && d('sistema') === '2x3';
        });
        const CASOS = [
            ['mesa', 'alerta', 'pedido,sessao', ['pedido 0 0 3 1', 'sessao 0 1 3 1']],
            ['mesa', 'alerta', 'cpuAlerta,sessao', ['sessao 0 0 3 1', 'cpuAlerta 0 1 3 1']],
            ['mesa', 'alerta', 'pedido,sala,sessao,cpuAlerta', ['pedido 0 0 3 1', 'sala 0 1 3 1']],
            ['mesa', 'calmo', 'sessao', [], 'madrugada'],
            ['tocando', 'alerta', 'pedido', ['pedido 0 0 3 1']],
            ['tocando', 'alerta', 'cpuAlerta', ['cpuAlerta 0 0 3 1']],
            ['tocando', 'alerta', 'pedido,sala,mic', ['sala 0 0 1 1', 'pedido 1 0 2 1']],
            ['sistema', 'alerta', 'sessoes', ['sessoes 0 0 2 3']],
            ['sistema', 'alerta', 'pedido,sala,sessoes,mic', ['pedido 0 0 2 1', 'sala 0 1 2 2']],
            ['mesa', 'alerta', 'xyz,pedido', ['pedido 0 0 3 2']],
            ['mesa', 'alerta', 'xyz', []],
            ['mesa', 'alerta', '', []]
        ];
        for (const [f, estado, tipos, esperado, tema] of CASOS) {
            tenta(`encaixarContexto (1024x768): ${f}, ${estado}${tema ? ', ' + tema : ''}, [${tipos}] -> ${esperado.length ? esperado.join(' · ') : '[]'}`, () => par(forma(f, estado, tipos, tema)) === par(esperado) || forma(f, estado, tipos, tema));
        }
        tenta('encaixarContexto: o xyz sai sem lançar e tipos fora de lista (nulo, texto, objeto) valem como vazio', () => {
            const x = ctxDe('mesa', 'alerta');
            const lista = L.encaixarContexto(x.c, x.b, x.g, ['xyz', 'pedido', 'constructor', '__proto__', 7, null]);
            return lista.every((p) => p.tipo === 'pedido') && lista.length === 1
                && [undefined, null, 'pedido', {}, 7].every((t) => L.encaixarContexto(x.c, x.b, x.g, t).length === 0);
        });
        tenta('encaixarContexto: a saída sai na ordem das vagas, com vaga, e as caixas ficam dentro do bloco e sem sobreposição', () => {
            const falhas = []; let n = 0;
            const todos = ['pedido', 'sessao', 'sessoes', 'sala', 'mic', 'cpuAlerta'];
            const subconjuntos = [[]];
            for (const t of todos) { subconjuntos.push([t]); for (const u of todos) if (u !== t) { subconjuntos.push([t, u]); for (const v of todos) if (v !== t && v !== u) subconjuntos.push([t, u, v]); } }
            for (const t of telas36) for (const f of FACES_DOC) {
                const r = L.calcular(FACES[f], t.vp), b = r.porId.ctx, g = r.grade;
                for (const estado of ESTADOS) for (const tema of TEMAS) for (const tipos of subconjuntos) {
                    const c = { face: f, estado, tema, cel: L.celular(r.classe) }, vagas = L.partesContexto(c, b, g), out = L.encaixarContexto(c, b, g, tipos);
                    n++;
                    const occ = {}; let ordemOk = true, ult = -1;
                    for (const p of out) {
                        const i = vagas.findIndex((v) => v.tipo === p.vaga);
                        if (i < 0 || i < ult) ordemOk = false; ult = i;
                        if (p.c < 0 || p.r < 0 || p.c + p.w > b.w || p.r + p.h > b.h || p.w < 1 || p.h < 1) falhas.push([t.nome, f, estado, tema, tipos, 'fora', p]);
                        for (let rr = p.r; rr < p.r + p.h; rr++) for (let cc = p.c; cc < p.c + p.w; cc++) { if (occ[rr + ',' + cc]) falhas.push([t.nome, f, estado, tema, tipos, 'sobrepõe', p]); occ[rr + ',' + cc] = 1; }
                    }
                    if (!ordemOk) falhas.push([t.nome, f, estado, tema, tipos, 'ordem']);
                    if (out.length > vagas.length || out.length > tipos.length) falhas.push([t.nome, f, estado, tema, tipos, 'mais partes que vagas ou tipos']);
                }
            }
            return falhas.length === 0 && n > 20000 ? true : falhas.slice(0, 3);
        });
        tenta('encaixarContexto: não altera o partesContexto nem os argumentos', () => {
            const x = ctxDe('mesa', 'alerta'), antes = JSON.stringify([x.c, x.b, x.g]), tipos = ['pedido', 'sessao'], t0 = JSON.stringify(tipos);
            const a = JSON.stringify(L.partesContexto(x.c, x.b, x.g));
            L.encaixarContexto(x.c, x.b, x.g, tipos);
            return JSON.stringify([x.c, x.b, x.g]) === antes && JSON.stringify(tipos) === t0 && JSON.stringify(L.partesContexto(x.c, x.b, x.g)) === a;
        });
    }

    // ----- a fixture serve ao contexto decorado (ctxKey, parte, decorate) -----
    tenta('fixture: decorate põe os campos na tecla da base e na da larga, ctxKey e parte seguem o contrato', () => {
        const d = decorate(faceDocs().mesa, 'ctx', ctxKey('alerta'));
        const base = d.keys.find((k) => k.uid === 'ctx'), larga = d.larga.keys.find((k) => k.uid === 'ctx');
        const sala = parte('sala'), cpu = parte('cpuAlerta');
        return base.ctx.estado === 'alerta' && larga.ctx.estado === 'alerta' && base.ctx.partes.length === 2 && base.ctx.partes[0].tipo === 'pedido' && base.active === true
            && sala.pessoas.length === 2 && cpu.limite === 75 && cpu.alvo === 'face:sistema' && ctxKey('calmo').ctx.partes[0].tipo === 'sessao'
            && JSON.stringify(faceDocs().mesa.keys.find((k) => k.uid === 'ctx')).indexOf('ctx":') < 0;
    });
    tenta('fixture: três faces densas, com 7, 8 e 6 ocupantes, base e larga do contrato', () => {
        const d = faceDocs(), n = (f) => d[f].keys.filter((k) => k.uid).length;
        return n('mesa') === 7 && n('tocando') === 8 && n('sistema') === 6 && d.mesa.keys.length === 24 && d.mesa.larga.keys.length === 28 && d.tocando.keys.length === 35 && d.tocando.larga.keys.length === 40
            && d.sistema.rows === 4 && d.sistema.cols === 6 && d.mesa.larga.keys[5].baseIndex === 4 && d.mesa.larga.keys[17].colSpan === 4 && d.mesa.keys[15].colSpan === 3 && d.mesa.profile === 'face:mesa';
    });

    // ----- contrato com o servidor real (só depois da junção) -----
    // projeção da geometria que o servidor e o deck precisam combinar: a base e a larga de cada face
    const geometria = (def) => {
        const key = (k) => ({ index: k.index, uid: k.uid, colSpan: k.colSpan || 1, rowSpan: k.rowSpan || 1 });
        const ocupantes = (keys) => keys.filter((k) => k && k.uid).map(key).sort((a, b) => (a.uid < b.uid ? -1 : 1));
        const base = (def.keys || []).filter((k) => k && k.uid).map((k) => Object.assign(key(k), { prio: k.prio, actionId: k.actionId, vista: k.vista })).sort((a, b) => (a.uid < b.uid ? -1 : 1));
        return JSON.stringify({ rows: def.rows, cols: def.cols, base, larga: { rows: def.larga && def.larga.rows, cols: def.larga && def.larga.cols, keys: ocupantes((def.larga && def.larga.keys) || []) } });
    };
    const diverge = (padroes) => {
        const falhas = [], docs = faceDocs();
        for (const f of FACES_DOC) {
            if (geometria(padroes[f]) !== geometria(docs[f])) falhas.push([f, 'geometria']);
            for (const k of padroes[f].keys) {
                if (!k.uid) continue;
                const b = FACES[f].blocos.find((x) => x.id === k.uid);
                if (!b || L.tipoDe(k) !== b.tipo) falhas.push([f, k.uid, 'tipo', b && b.tipo, L.tipoDe(k)]);
            }
        }
        return falhas;
    };
    tenta('contrato: a verificação acusa geometria ou tipo que diverge da fixture (autoteste da comparação)', () => {
        const ok0 = diverge(faceDocs()).length === 0;
        const mexida = faceDocs(); mexida.mesa.larga.keys.find((k) => k.uid === 'ctx').colSpan = 3;
        const trocada = faceDocs(); trocada.tocando.keys.find((k) => k.uid === 'vol').actionId = 'media:vol_up';
        const prio = faceDocs(); prio.sistema.keys.find((k) => k.uid === 'cpu').prio = 1;
        const tem = (lista, o) => lista.some((x) => x.indexOf(o) >= 0);
        return ok0 && tem(diverge(mexida), 'geometria') && tem(diverge(trocada), 'geometria') && tem(diverge(trocada), 'tipo') && tem(diverge(prio), 'geometria');
    });
    const DEFAULTS = path.join(__dirname, '../../src/faceDefaults.js');
    if (fs.existsSync(DEFAULTS)) {
        tenta('contrato com o servidor real: DEFAULT_FACES tem a geometria da fixture e o tipoDe dos blocos da prévia', () => {
            const { DEFAULT_FACES } = require(DEFAULTS);
            const f = diverge(DEFAULT_FACES);
            return f.length === 0 ? true : f;
        });
    } else {
        console.log('OK   contrato com o servidor real (pulado: sem faceDefaults)');
    }
}

console.log(`\n${total} verificações (${massa} em massa), ${fails} falha(s)`);
console.log(fails ? `${fails} falha(s)` : 'Tudo OK');
process.exit(fails ? 1 : 0);
