// Perfis da V1 no motor (server/web/layout.js), fase 1: no tablet deitado cada tecla sai no mesmo retângulo da V1,
// com 1 px de tolerância de arredondamento (seção 5, correções 1 e 7, da spec). Fase 2 (pele v2, com o pé dos
// pontinhos e do anel): as mesmas células, e cada uma perde no máximo 6% por eixo em relação à V1.
// - A V1 é uma réplica, aqui, da conta do placeKey e do CSS Grid de hoje: padding e vão de 8 px (6 com altura <= 600),
//   o HUD e o app da tela de início do iOS 9 (28 px no topo) empurram a grade para baixo.
// - Sem gap em flex (html.no-flex-gap: Safari 9 do iPad 2, Chrome 81) a V1 troca o gap do .deck-container pelo
//   margin-top do `* + *`, que casa com o #deck-grid-wrap mesmo com o HUD oculto (<section hidden> continua irmão):
//   sem HUD, a grade começa um vão mais abaixo. O motor reproduz com opcoes.semFlexGap.
// - A réplica é conferida contra o caminho no-grid da cópia congelada da V1 (fixtures/deck-v1-grade.js) rodando em vm:
//   o conjunto de células que a V1 desenha e as strings calc() avaliadas. A cópia congelada é conferida contra o app.js
//   enquanto ele tiver o placeKey (a Tarefa 5 da Parte B o tira).
// Formas sintéticas com o jeito dos perfis reais (títulos genéricos). Uso: node deck-v1-literal.test.js
const fs = require('fs'); const path = require('path'); const vm = require('vm');
const L = require('../../web/layout.js');

const root = path.join(__dirname, '..', '..', '..');
const appSrc = fs.readFileSync(path.join(root, 'server', 'web', 'app.js'), 'utf8');
const gradeSrc = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'deck-v1-grade.js'), 'utf8');

let fails = 0, total = 0;
const check = (n, ok, extra) => { total++; console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
// cada seção roda sozinha: uma função que falta no motor vira FAIL da seção, e as outras seções ainda rodam
const secao = (nome, fn) => { try { fn(); } catch (e) { check(`${nome}: lançou`, false, e.message); } };

function grabFrom(src, name) {
    const i = src.indexOf(`function ${name}(`);
    if (i < 0) return null;
    let depth = 0;
    for (let k = src.indexOf('{', i); k < src.length; k++) {
        if (src[k] === '{') depth++;
        else if (src[k] === '}') { depth--; if (!depth) return src.slice(i, k + 1); }
    }
    return null;
}

// ---------- formas sintéticas ----------
const teclas = (indices, extra) => indices.map((i) => Object.assign({ index: i, title: 'T' + i, actionId: 'a:' + i }, (extra || {})[i] || {}));
const FORMAS = {
    // 4x7 com blocos 2x2, 3x2, 3x1 e 2x1, e um fader tall na última linha (cortado em 1x1 pela borda)
    A: { rows: 4, cols: 7, keys: [{ index: 0, actionId: 'discord:voice_room', colSpan: 2, rowSpan: 2 },
        { index: 2, actionId: 'claude:summary', colSpan: 3, rowSpan: 2 }, { index: 14, actionId: 'ai:claude', colSpan: 3 },
        { index: 17, actionId: 'stats:cpu', colSpan: 2 }, { index: 19, actionId: 'player:transport', colSpan: 2 },
        { index: 26, title: 'Fader', isSlider: true, tall: true }, { index: 5, title: 'Mic' }] },
    // 3x5 com um fader 1x3
    B: { rows: 3, cols: 5, keys: teclas([0, 1, 2, 5, 6, 12]).concat([{ index: 4, actionId: 'vol_slider:master', rowSpan: 3 }]) },
    // 3x5 com faders tall sem rowSpan (2 e 3) e um tall que não é fader (9: fica 1x1)
    C: { rows: 3, cols: 5, keys: teclas([0, 1, 5]).concat([{ index: 2, title: 'Fader', isSlider: true, tall: true },
        { index: 3, actionId: 'vol_slider:discord', tall: true }, { index: 9, title: 'T9', actionId: 'a:9', tall: true }]) },
    // 3x5 com vazias com badge; a 6 tem span e cobre a 7, que tem ação e a V1 não desenha
    D: { rows: 3, cols: 5, keys: teclas([0, 7, 10, 14]).concat([{ index: 1, badge: '3' }, { index: 6, colSpan: 2, badge: 'x' }]) },
    // 3x5 com blocos que passam da borda (a V1 corta na borda)
    E: { rows: 3, cols: 5, keys: teclas([0, 5]).concat([{ index: 4, actionId: 'a', colSpan: 3 }, { index: 13, actionId: 'b', rowSpan: 3 }]) },
    // 5x8 cheia de teclas 1x1
    F: { rows: 5, cols: 8, keys: teclas(Array.from({ length: 40 }, (_, i) => i)) }
};
for (const nome of Object.keys(FORMAS)) Object.assign(FORMAS[nome], { tipo: 'perfil', id: 'forma-' + nome });

// ---------- telas (seção 5, item 7, da spec) ----------
const TELAS = [];
for (const [w, h] of [[1024, 748], [1024, 768], [1180, 820], [1280, 800]]) for (const hud of [0, 39]) TELAS.push({ w, h, hud });
TELAS.push({ w: 1024, h: 768, safe: [20, 0, 0, 0] });              // iPad 2 pela tela de início (iOS 9, .ios-standalone)
TELAS.push({ w: 1024, h: 768, safe: [20, 0, 0, 0], hud: 39 });
TELAS.push({ w: 1024, h: 690, hud: 39 });                          // Safari com as barras
TELAS.push({ w: 1024, h: 600, hud: 34 });                          // tablet Android 1024x600: caminho do Grid, vão 6
TELAS.push({ w: 1024, h: 600 });
// cada tela também sem gap em flex (html.no-flex-gap: o iPad 2 sempre; o Chrome 81 do Android)
for (const t of TELAS.slice()) TELAS.push(Object.assign({ nfg: true }, t));
const nomeTela = (t) => `${t.w}x${t.h}${t.hud ? ' HUD ' + t.hud : ''}${t.safe ? ' tela de início' : ''}${t.nfg ? ' no-flex-gap' : ''}`;

// ---------- réplica da V1 ----------
// .deck-container: padding p e gap p (6 com altura <= 600); .ios-standalone: padding-top 28; HUD (quando o perfil pede)
// antes da grade, com um vão; .deck-grid-wrap e .deck-grid sem padding. Coordenadas sem arredondar.
// noFlexGap: `.no-flex-gap .deck-container > * + * { margin-top: p }` dá o vão ao #deck-grid-wrap com ou sem HUD.
function v1Rects(doc, W, H, { hud = 0, standalone = false, noFlexGap = false } = {}) {
    const p = H <= 600 ? 6 : 8, g = p, top = standalone ? 28 : p, gy = top + (hud ? hud + g : (noFlexGap ? g : 0));
    const gw = W - 2 * p, gh = H - gy - p;
    const cw = (gw - (doc.cols - 1) * g) / doc.cols, ch = (gh - (doc.rows - 1) * g) / doc.rows;
    const rects = new Map();
    for (const c of L.literalCells(doc)) {
        rects.set(c.index, { x: p + c.c * (cw + g), y: gy + c.r * (ch + g), w: c.w * cw + (c.w - 1) * g, h: c.h * ch + (c.h - 1) * g });
    }
    return { rects, grade: { x: p, y: gy, w: gw, h: gh } };
}
const optsV1 = (t) => ({ hud: t.hud || 0, standalone: !!t.safe, noFlexGap: !!t.nfg });
const optsMotor = (t) => ({ pele: 'v1', reservaTopo: t.hud || 0, semFlexGap: !!t.nfg });

// ---------- caminho no-grid da V1 (cópia congelada) em vm ----------
function v1NoGrid(doc) {
    const desenhadas = [];
    const ctx = vm.createContext({
        NO_GRID: true, gridGapPx: () => 8, keysData: doc.keys, gridRows: 3, gridCols: 5,
        cancelAllDrags() {}, requestAnimationFrame() {}, fitAllIcons() {},
        gridEl: { set innerHTML(v) { desenhadas.length = 0; }, appendChild(el) { desenhadas.push(el); } },
        createKeyElement: (cfg) => ({ index: cfg.index, cfg, style: {}, classList: { add() {} } })
    });
    vm.runInContext(gradeSrc, ctx);
    vm.runInContext(`renderGrid(${doc.rows}, ${doc.cols})`, ctx);
    return desenhadas;
}
// calc((100% - 48px) / 7 * 2 + 16px), com 100% = o lado da grade
const calc = (s, lado) => {
    const expr = String(s).replace(/^calc/, '').replace(/100%/g, '(' + lado + ')').replace(/px/g, '');
    if (!/^[\d\s.()+\-*/]+$/.test(expr)) throw new Error('calc() inesperado: ' + s);
    return Function(`"use strict"; return (${expr});`)();
};

// ---------- 1. a cópia congelada é a do app.js ----------
secao('cópia congelada', () => {
    const NOMES = ['isSliderKey', 'spanOf', 'coveredIndexes', 'placeKey', 'renderGrid'];
    check('cópia congelada: cabeçalho com o sha de origem', /^\/\/ Cópia congelada de server\/web\/app\.js \([0-9a-f]{7,40}\): não editar; é a referência do deck-v1-literal\.test\.js\n/.test(gradeSrc));
    check('cópia congelada: as 5 funções da grade da V1', NOMES.every((n) => !!grabFrom(gradeSrc, n)), NOMES.filter((n) => !grabFrom(gradeSrc, n)));
    if (appSrc.indexOf('function placeKey(') >= 0) {
        for (const n of NOMES) check(`cópia congelada igual ao app.js: ${n}`, grabFrom(gradeSrc, n) === grabFrom(appSrc, n));
    } else {
        console.log('app.js sem placeKey: vale a cópia congelada');
    }
});

// ---------- 2. réplica contra o caminho no-grid da V1 (telas acima de 600 de altura: lá o no-grid usa vão 8) ----------
secao('réplica contra o no-grid', () => {
    let pior = 0, n = 0;
    for (const nome of Object.keys(FORMAS)) {
        const doc = FORMAS[nome], desenhadas = v1NoGrid(doc);
        const indicesV1 = desenhadas.map((el) => el.index).join(','), indicesMotor = L.literalCells(doc).map((c) => c.index).join(',');
        check(`${nome}: as células que a V1 desenha são as do literalCells`, indicesV1 === indicesMotor, { v1: indicesV1, motor: indicesMotor });
        const spansV1 = desenhadas.map((el) => el.cfg), cells = L.literalCells(doc);
        check(`${nome}: a tecla de cada célula é a da V1`, cells.every((c, i) => spansV1[i] && (spansV1[i] === c.key || (!doc.keys.includes(spansV1[i]) && !doc.keys.includes(c.key)))));
        for (const t of TELAS.filter((x) => x.h > 600)) {
            const { rects, grade } = v1Rects(doc, t.w, t.h, optsV1(t));
            let maior = 0, faltou = 0;
            for (const el of desenhadas) {
                const r = rects.get(el.index);
                if (!r) { faltou++; continue; }
                const v1 = { x: grade.x + calc(el.style.left, grade.w), y: grade.y + calc(el.style.top, grade.h), w: calc(el.style.width, grade.w), h: calc(el.style.height, grade.h) };
                for (const k of ['x', 'y', 'w', 'h']) maior = Math.max(maior, Math.abs(v1[k] - r[k]));
                n++;
            }
            pior = Math.max(pior, maior);
            check(`${nome} ${nomeTela(t)}: réplica = no-grid da V1 (|Δ| < 1e-9)`, !faltou && maior < 1e-9, { faltou, maior });
        }
    }
    console.log(`     réplica × no-grid: ${n} teclas, maior diferença ${pior}`);
});

// ---------- 3. igualdade da fase 1: o motor dá o retângulo da réplica, com 1 px de tolerância ----------
secao('igualdade da fase 1', () => {
    let pior = 0;
    for (const nome of Object.keys(FORMAS)) for (const t of TELAS) {
        const doc = FORMAS[nome], vp = { w: t.w, h: t.h, safe: t.safe || [0, 0, 0, 0] };
        const res = L.calcular(doc, vp, optsMotor(t));
        const { rects } = v1Rects(doc, t.w, t.h, optsV1(t)), cells = L.literalCells(doc), blocos = res.paginas[0] ? res.paginas[0].blocos : [];
        let maior = 0;
        const erros = [];
        for (const c of cells) {
            const b = res.porId[c.id], r = rects.get(c.index);
            if (!b) { erros.push('sem bloco ' + c.id); continue; }
            const d = Math.max(Math.abs(b.x - r.x), Math.abs(b.y - r.y), Math.abs(b.larg - r.w), Math.abs(b.alt - r.h));
            maior = Math.max(maior, d);
            if (d > 1) erros.push(`${c.id} motor [${b.x},${b.y},${b.larg},${b.alt}] V1 [${[r.x, r.y, r.w, r.h].map((v) => v.toFixed(2))}]`);
        }
        pior = Math.max(pior, maior);
        check(`${nome} ${nomeTela(t)}: tablet deitado, sem recuo, um bloco por célula, |Δ| <= 1 (maior ${maior.toFixed(3)})`,
            res.classe === 'tablet-deitado' && !res.recuo && res.paginas.length === 1 && blocos.length === cells.length && erros.length === 0,
            { classe: res.classe, recuo: res.recuo, blocos: blocos.length, celulas: cells.length, erros: erros.slice(0, 4) });
    }
    console.log(`     motor × réplica: maior diferença ${pior.toFixed(3)} px`);
});

// ---------- 4. âncoras exatas ([x, y, larg, alt]) ----------
secao('âncoras', () => {
    const rect = (forma, w, h, { hud = 0, safe = [0, 0, 0, 0], nfg = false }, id, pele = 'v1') => {
        const b = L.calcular(FORMAS[forma], { w, h, safe }, { pele, reservaTopo: hud, semFlexGap: nfg }).porId[id];
        return b ? [b.x, b.y, b.larg, b.alt] : null;
    };
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const ancora = (nome, got, want) => check(nome, eq(got, want), got);
    ancora('A 1024x768 k0', rect('A', 1024, 768, {}, 'k0'), [8, 8, 282, 372]);
    ancora('A 1024x768 k2', rect('A', 1024, 768, {}, 'k2'), [298, 8, 428, 372]);
    ancora('A 1024x768 k26', rect('A', 1024, 768, {}, 'k26'), [734, 578, 137, 182]);
    ancora('A 1024x768 HUD 39 k0', rect('A', 1024, 768, { hud: 39 }, 'k0'), [8, 55, 282, 349]);
    ancora('A 1024x768 iOS 9 na tela de início k0', rect('A', 1024, 768, { safe: [20, 0, 0, 0] }, 'k0'), [8, 28, 282, 362]);
    ancora('B 1024x748 fader 1x3', rect('B', 1024, 748, {}, 'k4'), [821, 8, 195, 732]);
    ancora('F 1024x600 HUD 34 k0 (vão 6)', rect('F', 1024, 600, { hud: 34 }, 'k0'), [6, 46, 121, 105]);
    // sem gap em flex (iPad 2, Chrome 81): sem HUD a grade desce um vão; com HUD fica igual
    ancora('A 1024x768 no-flex-gap k0', rect('A', 1024, 768, { nfg: true }, 'k0'), [8, 16, 282, 368]);
    ancora('A 1024x768 no-flex-gap k26', rect('A', 1024, 768, { nfg: true }, 'k26'), [734, 580, 137, 180]);
    ancora('A 1024x768 iOS 9 na tela de início no-flex-gap k0', rect('A', 1024, 768, { safe: [20, 0, 0, 0], nfg: true }, 'k0'), [8, 36, 282, 358]);
    ancora('A 1024x768 HUD 39 no-flex-gap k0 (igual sem a opção)', rect('A', 1024, 768, { hud: 39, nfg: true }, 'k0'), [8, 55, 282, 349]);
    ancora('B 1024x748 no-flex-gap fader 1x3', rect('B', 1024, 748, { nfg: true }, 'k4'), [821, 16, 195, 724]);
    ancora('F 1024x600 no-flex-gap k0 (vão 6)', rect('F', 1024, 600, { nfg: true }, 'k0'), [6, 12, 121, 112]);
    // fase 2 (pele v2): pé de 40 (32 com altura <= 600) para os pontinhos e o anel; o resto como na v1
    ancora('v2 A 1024x768 k0', rect('A', 1024, 768, {}, 'k0', 'v2'), [8, 8, 282, 356]);
    ancora('v2 A 1024x768 k26', rect('A', 1024, 768, {}, 'k26', 'v2'), [734, 554, 137, 174]);
    ancora('v2 A 1024x768 HUD 39 k0', rect('A', 1024, 768, { hud: 39 }, 'k0', 'v2'), [8, 55, 282, 333]);
    ancora('v2 A 1024x768 iOS 9 na tela de início k0', rect('A', 1024, 768, { safe: [20, 0, 0, 0] }, 'k0', 'v2'), [8, 28, 282, 346]);
    ancora('v2 F 1024x600 HUD 34 k0 (vão 6, pé 32)', rect('F', 1024, 600, { hud: 34 }, 'k0', 'v2'), [6, 46, 121, 100]);
    // o vão do `* + *` sem gap em flex era da folha de estilo da V1 (a Tarefa 5 o tirou): na pele v2 o iPad 2 e o
    // Chrome 81 ficam com a grade dos outros navegadores
    ancora('v2 A 1024x768 no-flex-gap k0 (sem o vão da V1)', rect('A', 1024, 768, { nfg: true }, 'k0', 'v2'), [8, 8, 282, 356]);
    ancora('v2 A 1024x768 iOS 9 na tela de início no-flex-gap k0', rect('A', 1024, 768, { safe: [20, 0, 0, 0], nfg: true }, 'k0', 'v2'), [8, 28, 282, 346]);
});

// ---------- 5. fase 2 (pele v2): mesmas células, perda de no máximo 6% por eixo em relação à V1 ----------
// Mesmas opções que o deck passa ao motor (pele, HUD e semFlexGap); a V1 é a réplica, com o vão do no-flex-gap.
const optsV2 = (t) => ({ pele: 'v2', reservaTopo: t.hud || 0, semFlexGap: !!t.nfg });
secao('fase 2', () => {
    const PERDA = 0.06;
    let pior = { v: 0, onde: '' };
    const celulas = (res) => (res.paginas[0] ? res.paginas[0].blocos.map((b) => [b.id, b.c, b.r, b.w, b.h].join()) : []);
    for (const nome of Object.keys(FORMAS)) for (const t of TELAS) {
        const doc = FORMAS[nome], vp = { w: t.w, h: t.h, safe: t.safe || [0, 0, 0, 0] };
        const v1 = L.calcular(doc, vp, optsMotor(t)), v2 = L.calcular(doc, vp, optsV2(t));
        const cells = L.literalCells(doc), ids = cells.map((c) => c.id).join();
        const ordemV2 = v2.paginas[0] ? v2.paginas[0].blocos.map((b) => b.id).join() : '';
        check(`${nome} ${nomeTela(t)}: v2 no tablet deitado, sem recuo, uma página, as células da v1 (c, r, w, h) na ordem do literalCells`,
            v2.classe === 'tablet-deitado' && !v2.recuo && v2.paginas.length === 1 && v1.paginas.length === 1 && ordemV2 === ids &&
            JSON.stringify(celulas(v2)) === JSON.stringify(celulas(v1)),
            { classe: v2.classe, recuo: v2.recuo, paginas: v2.paginas.length, ordem: ordemV2 === ids });
        const { rects } = v1Rects(doc, t.w, t.h, optsV1(t));
        let larg = 0, alt = 0;
        const acima = [];
        for (const c of cells) {
            const b = v2.porId[c.id], r = rects.get(c.index);
            if (!b || !r) { acima.push('sem ' + c.id); continue; }
            const pl = 1 - b.larg / r.w, pa = 1 - b.alt / r.h;
            larg = Math.max(larg, pl); alt = Math.max(alt, pa);
            if (pl > PERDA || pa > PERDA) acima.push(`${c.id} v2 ${b.larg}x${b.alt} V1 ${r.w.toFixed(2)}x${r.h.toFixed(2)}`);
            if (Math.max(pl, pa) > pior.v) pior = { v: Math.max(pl, pa), onde: `${nome} ${nomeTela(t)} ${c.id}` };
        }
        check(`${nome} ${nomeTela(t)}: v2 perde no máximo 6% por eixo (larg ${(larg * 100).toFixed(2)}%, alt ${(alt * 100).toFixed(2)}%)`, acima.length === 0, acima.slice(0, 4));
    }
    console.log(`     v2 × V1: maior perda ${(pior.v * 100).toFixed(2)}% (${pior.onde})`);
});

console.log(`\n${total} verificações, ${fails} falha(s)`);
console.log(fails ? `${fails} falha(s)` : 'Tudo OK');
process.exit(fails ? 1 : 0);
