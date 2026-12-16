// Palco do deck (server/web/app.js) no DOM falso (server/test/fake-deck-dom.js), sem navegador:
//  - o app.js e o app.legacy.js sobem inteiros, com o socket aberto e o clientHello enviado;
//  - a sonda das áreas seguras (readSafeInsets), com a regra dos 20 px do iOS 9 pela Tela de Início;
//  - as regras estáticas da viewport: viewport-fit=cover, manifest com orientação livre, sem lockLandscape, #safe-probe
//    no index.html e no style.css, layout.js antes do deck e do gerenciador;
//  - o palco por retângulos: teclas em px do motor, HUD reservado só no tablet, vazias ocultas nas classes derivadas,
//    relayout sem regravar estilo nem recriar nós, palco achatado fora do motor (mas a janela baixa do PC desenha pelo
//    palco medido), fader alto estreito e as áreas seguras da folha de opções e da barra de erro (nos dois bundles);
//  - as páginas de continuação (Tarefa 6): trilho, pontinhos na faixa de pé, deslize (página e, além dela, perfil) e
//    relayout só depois que o dedo sai da tela, de onde ele sair, e o perfil novo na página 0 mesmo quando chega pela
//    reconexão ou pelo pollStatus (nos dois bundles);
//  - o clientHello (Tarefa 7): caps, palco medido, classe e perfil à mostra; a classe nova manda outro, com o relayout
//    (nos dois bundles). O saneamento do lado do servidor fica no deck-hello.test.js;
//  - o deckConfig (Tarefa 8): os ajustes do deck que o servidor manda ficam no localStorage e valem desde o boot; o
//    perfilCelular 'em-fila' muda o refluxo no celular sem recriar nós e só depois que o dedo sai; inválido (na rede ou no
//    cache) vira o padrão sem lançar (nos dois bundles). O lado do servidor fica no deck-hello.test.js;
//  - a faixa de pé da pele v2 (Tarefa 11): o pé de 40 (32 com altura <= 600) que o motor reserva leva os pontinhos, o
//    nome do perfil e o anel de conexão, que abre a folha de opções no lugar do bloco do canto (nos dois bundles).
// Uso: node deck-stage.test.js
const fs = require('fs');
const path = require('path');
const { loadDeck } = require('../fake-deck-dom');

let fails = 0, total = 0;
const check = (n, ok, extra) => { total++; console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
// Objetos que saem do contexto vm são de outro realm: compara pelo JSON
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Um erro vira FAIL com a mensagem, sem derrubar o arquivo antes das outras verificações
const attempt = (fn) => { try { return fn(); } catch (e) { return { error: String((e && e.message) || e) }; } };
const WEB = path.join(__dirname, '..', '..', 'web');
const read = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
const indexHtml = read('index.html');
const manageHtml = read('manage.html');
const manifest = read('manifest.webmanifest');
const appSrc = read('app.js');
const css = read('style.css');

// ---------------------------------------------------------------- boot nos dois bundles
const d = loadDeck({});
check('app.js inteiro sobe no DOM falso', d.ctx.MATDECK_APP_BOOTED === true);
const legacy = loadDeck({ legacy: true });
check('app.legacy.js também sobe', legacy.ctx.MATDECK_APP_BOOTED === true);
for (const [name, deck] of [['app.js', d], ['app.legacy.js', legacy]]) {
    const hello = deck.sent().filter((m) => m.event === 'clientHello');
    check(`${name}: o boot termina com o socket aberto e o clientHello enviado`, hello.length === 1 && hello[0].width === 1024 && hello[0].height === 768, deck.sent());
    check(`${name}: sem erro no console`, deck.errors.length === 0, deck.errors);
}
const ipad2 = loadDeck({ legacy: true, noGrid: true, noFlexGap: true, standalone: true, envSupported: false });
check('iPad 2 pela Tela de Início (legado, sem grid, sem gap em flex) sobe', ipad2.ctx.MATDECK_APP_BOOTED === true && ipad2.errors.length === 0, ipad2.errors);

// ---------------------------------------------------------------- o próprio DOM falso
const html = (deck) => deck.doc.documentElement.className;
check('DOM falso: árvore do index.html (grade dentro do palco, HUD oculto, id inexistente = null)',
    d.el('deck-grid').parentNode === d.el('deck-grid-wrap') && d.el('hardware-hud').hasAttribute('hidden') && d.el('nao-existe') === null);
check('DOM falso: moderno sem classes de compatibilidade no <html> (só a nova, do vidro com desfoque)', html(d) === 'nova', html(d));
check('DOM falso: noFlexGap, noGrid e standalone marcam o <html>', /\bno-flex-gap\b/.test(html(ipad2)) && /\bno-grid\b/.test(html(ipad2)) && /\bios-standalone\b/.test(html(ipad2)), html(ipad2));
check('DOM falso: palco mede w × h', d.el('deck-grid-wrap').clientWidth === 1024 && d.el('deck-grid-wrap').clientHeight === 768);
check('DOM falso: HUD mede hudHeight só sem hidden', d.el('hardware-hud').offsetHeight === 0 && (() => { const h = loadDeck({ hudHeight: 50 }); h.el('hardware-hud').removeAttribute('hidden'); return h.el('hardware-hud').offsetHeight === 50; })());
{
    const probe = d.el('safe-probe');
    const w0 = d.styleWrites(d.el('deck-grid'));
    d.el('deck-grid').style.left = '0px';
    d.el('deck-grid').style.left = '0px';
    check('DOM falso: styleWrites conta toda escrita, mesmo de valor igual', d.styleWrites(d.el('deck-grid')) === w0 + 2);
    d.el('deck-grid').style.left = '';
    check('DOM falso: #safe-probe fora do .deck-container', !!probe && probe.parentNode === d.doc.body);
}
for (const [name, deck] of [['app.js', d], ['app.legacy.js', legacy]]) {
    attempt(() => deck.serverSend({ event: 'loadProfile', id: 'p1', name: 'P1', rows: 2, cols: 2, keys: [{ index: 0, title: 'Mic', actionId: 'a:0' }, { index: 3, title: 'T1', actionId: 'a:3' }] }));
    const k0 = deck.el('deck-key-0');
    const n0 = deck.sent().length;
    if (k0) { deck.pointer('pointerdown', k0, { id: 2, x: 10, y: 10 }); deck.pointer('pointerup', k0, { id: 2, x: 10, y: 10 }); }
    const taps = deck.sent().slice(n0).map((m) => m.event + ':' + m.keyIndex);
    check(`${name}: loadProfile desenha as teclas e o toque sobe até a janela (keyDown e keyUp)`, deck.keys().length === 4 && eq(taps, ['keyDown:0', 'keyUp:0']), { keys: deck.keys().length, taps });
    const t0 = deck.peek('Date.now()');
    const polls = deck.fetches.filter((f) => f.path === '/api/status').length;
    deck.tick(10000);
    check(`${name}: tick anda o Date.now e roda o setInterval (pollStatus a cada 5 s)`, deck.peek('Date.now()') - t0 === 10000 && deck.fetches.filter((f) => f.path === '/api/status').length === polls + 2 && deck.peek('connectionState') === 'connected');
}

// ---------------------------------------------------------------- sonda das áreas seguras
const insets = (o) => attempt(() => loadDeck(o).ctx.readSafeInsets());
check('sonda: áreas seguras medidas', eq(insets({ safe: [47, 0, 34, 0] }), { t: 47, r: 0, b: 34, l: 0 }), insets({ safe: [47, 0, 34, 0] }));
check('sonda: celular deitado (laterais e base)', eq(insets({ w: 844, h: 390, screen: { width: 390, height: 844 }, safe: [0, 47, 21, 47] }), { t: 0, r: 47, b: 21, l: 47 }));
check('sonda: iOS 9 na tela de início ganha 20 no topo', eq(insets({ standalone: true, envSupported: false }), { t: 20, r: 0, b: 0, l: 0 }), insets({ standalone: true, envSupported: false }));
check('sonda: iPad 2 pelo app.legacy.js também ganha 20', eq(insets({ legacy: true, noGrid: true, noFlexGap: true, standalone: true, envSupported: false }), { t: 20, r: 0, b: 0, l: 0 }));
check('sonda: com env() e topo 0, fica 0', insets({ standalone: true, envSupported: true }).t === 0, insets({ standalone: true, envSupported: true }));
check('sonda: Safari 9 no navegador (sem Tela de Início), topo 0 fica 0', insets({ envSupported: false }).t === 0);

// ---------------------------------------------------------------- palco por retângulos
// Forma A da Parte B, Tarefa 2 (4x7 com blocos 2x2, 3x2, 3x1, 2x1 e um fader tall na última linha). Retângulos do motor
// na pele v2 (pé de 40 no tablet): os mesmos das âncoras v2 do deck-v1-literal.test.js.
const A = [{ index: 0, actionId: 'discord:voice_room', colSpan: 2, rowSpan: 2 }, { index: 2, actionId: 'claude:summary', colSpan: 3, rowSpan: 2 },
    { index: 14, actionId: 'ai:claude', colSpan: 3 }, { index: 17, actionId: 'stats:cpu', colSpan: 2 }, { index: 19, actionId: 'player:transport', colSpan: 2 },
    { index: 26, title: 'Fader', isSlider: true, tall: true }, { index: 5, title: 'Mic' }];
const loadA = { event: 'loadProfile', id: 'p1', name: 'P1', rows: 4, cols: 7, keys: A };
// A tecla 6 existe no perfil, vazia (como a cena do OBS que ainda não existe): o updateKey só mexe em tecla que existe
const loadA6 = Object.assign({}, loadA, { keys: A.concat([{ index: 6, actionId: '', title: '' }]) });
const n = (deck, i) => deck.el('deck-key-' + i).style;
const rectOf = (deck, i) => { const el = deck.el('deck-key-' + i); return el ? ['left', 'top', 'width', 'height'].map((p) => el.style[p]) : null; };
const px = (r) => r.map((v) => v + 'px');
const hiddenKeys = (deck) => deck.keys().filter((k) => k.hasAttribute('hidden')).length;
const appGrab = (name) => {
    const i = appSrc.indexOf(`function ${name}(`);
    if (i < 0) return '';
    let depth = 0;
    for (let k = appSrc.indexOf('{', i); k < appSrc.length; k++) {
        if (appSrc[k] === '{') depth++;
        else if (appSrc[k] === '}') { depth--; if (!depth) return appSrc.slice(i, k + 1); }
    }
    return '';
};
const CEL = { w: 390, h: 844, screen: { width: 390, height: 844 }, safe: [47, 0, 34, 0] };

// O pisca acontecia no iPad 2: o palco, o relayout e os mesmos nós valem nos dois bundles (decisão 7 do controlador)
for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
    const d = loadDeck(extra);
    attempt(() => d.serverSend(loadA));
    check(`${name}: tablet deitado: 1 nó por célula não coberta`, d.keys().length === 16, d.keys().length);
    check(`${name}: k0 em px do motor`, attempt(() => n(d, 0).left === '8px' && n(d, 0).top === '8px' && n(d, 0).width === '282px' && n(d, 0).height === '356px') === true, rectOf(d, 0));
    check(`${name}: k26`, attempt(() => n(d, 26).left === '734px' && n(d, 26).top === '554px') === true, rectOf(d, 26));
    check(`${name}: tecla vazia do tablet deitado também posicionada (k6, espaço vazio)`, eq(rectOf(d, 6), px([879, 8, 137, 174])) && !d.el('deck-key-6').hasAttribute('hidden'), rectOf(d, 6));
    check(`${name}: sem CSS Grid nas teclas (nada de grid-column/grid-row)`, d.keys().every((k) => !k.style.gridColumn && !k.style.gridRow));
    check(`${name}: key-span pelo bloco do motor`, d.el('deck-key-0').classList.contains('key-span') && !d.el('deck-key-5').classList.contains('key-span') && !d.el('deck-key-26').classList.contains('key-span'));

    const hud = loadDeck(Object.assign({ hudHeight: 39 }, extra));
    attempt(() => hud.serverSend(Object.assign({}, loadA, { showHardwareHud: true })));
    check(`${name}: HUD reservado no tablet`, attempt(() => n(hud, 0).top === '55px' && !hud.el('hardware-hud').hasAttribute('hidden')) === true, rectOf(hud, 0));
    const hs = hud.el('hardware-hud').style;
    check(`${name}: HUD absoluto nas margens do motor (left, top, right)`, hs.left === '8px' && hs.top === '8px' && hs.right === '8px', [hs.left, hs.top, hs.right]);
    check(`${name}: com HUD, a grade termina no mesmo pé (768 - 40)`, eq(rectOf(hud, 0), px([8, 55, 282, 333])) && parseInt(n(hud, 26).top, 10) + parseInt(n(hud, 26).height, 10) === 728, [rectOf(hud, 0), rectOf(hud, 26)]);
    const hudNodes = hud.keys().slice();
    attempt(() => hud.serverSend(Object.assign({}, loadA, { showHardwareHud: false })));
    check(`${name}: HUD que some devolve o topo às teclas (mesmo perfil, no lugar)`, hud.el('hardware-hud').hasAttribute('hidden') && n(hud, 0).top === '8px' &&
        hud.keys().every((k, i) => k === hudNodes[i]), rectOf(hud, 0));

    const cel = loadDeck(Object.assign({}, CEL, extra));
    attempt(() => cel.serverSend(Object.assign({}, loadA6, { showHardwareHud: true })));
    check(`${name}: HUD oculto no celular`, cel.el('hardware-hud').hasAttribute('hidden'));
    check(`${name}: celular: vazias ocultas, mesmos nós`, cel.keys().length === 16 && hiddenKeys(cel) === 9, { keys: cel.keys().length, hidden: hiddenKeys(cel) });
    const celNodes = cel.keys().slice();
    attempt(() => { cel.serverSend({ event: 'updateKey', keyIndex: 6, key: { index: 6, title: 'Nova' } }); cel.tick(1); });
    check(`${name}: celular: tecla vazia que ganhou ação pelo updateKey aparece, mesmos nós`, !cel.el('deck-key-6').hasAttribute('hidden') && cel.keys().length === 16 && cel.keys().every((k, i) => k === celNodes[i]) && hiddenKeys(cel) === 8, { hidden: hiddenKeys(cel) });

    const w0 = d.styleWrites(d.el('deck-key-0'));
    attempt(() => d.ctx.relayout(true));
    check(`${name}: relayout com o mesmo retângulo não regrava estilo`, d.styleWrites(d.el('deck-key-0')) === w0, d.styleWrites(d.el('deck-key-0')) - w0);
    // Review Focus 2
    const before = d.keys().map((k) => d.styleWrites(k));
    d.resize(1024, 120); d.tick(2100);
    check(`${name}: palco achatado não entra no motor`, d.keys().every((k, i) => d.styleWrites(k) === before[i]) && n(d, 0).height === '356px', rectOf(d, 0));
    d.resize(1024, 768); d.tick(2100);
    check(`${name}: volta ao normal depois do achatado`, n(d, 0).height === '356px');
    // o achatado só vale se o resize de fato refaz o layout
    const nodes = d.keys().slice();
    d.resize(1180, 820); d.tick(1);
    check(`${name}: resize refaz o layout, nos mesmos nós`, eq(rectOf(d, 0), px([8, 8, 327, 382])) && d.keys().every((k, i) => k === nodes[i]), rectOf(d, 0));
    d.resize(390, 844, [47, 0, 34, 0]); d.tick(2100);
    check(`${name}: rotação para celular em pé oculta as vazias sem recriar nós`, d.keys().every((k, i) => k === nodes[i]) && hiddenKeys(d) === 9, hiddenKeys(d));
    d.resize(1024, 768, [0, 0, 0, 0]); d.tick(2100);
    check(`${name}: e de volta ao tablet deitado, tudo à mostra no mesmo lugar`, hiddenKeys(d) === 0 && eq(rectOf(d, 0), px([8, 8, 282, 356])) && d.keys().every((k, i) => k === nodes[i]), rectOf(d, 0));

    const dump = attempt(() => d.ctx.layoutDump().layout) || {};
    check(`${name}: layoutDump traz o retângulo`, eq(dump.rects && dump.rects.k0, [8, 8, 282, 356, 0]) && dump.classe === 'tablet-deitado' && dump.pagina === 0 && dump.paginas === 1 && dump.vp && dump.vp.w === 1024, dump);
    attempt(() => d.serverSend({ event: 'updateKey', keyIndex: 0, key: { index: 0, title: 'Sala' } }));
    check(`${name}: updateKey na tecla de 2x2 mantém o key-span`, d.el('deck-key-0').classList.contains('key-span'));
}
// Sem gap em flex (Chrome 81, iPad 2) a V1 começava a grade um vão abaixo (Parte B, Tarefa 2). O deck continua passando
// semFlexGap, mas a pele v2 não reproduz esse vão da folha de estilo da V1: a grade é a dos outros navegadores
{
    const ng = loadDeck({ noFlexGap: true });
    attempt(() => ng.serverSend(loadA));
    check('sem gap em flex: na pele v2, o k0 dos outros navegadores (sem o vão da V1)', eq(rectOf(ng, 0), px([8, 8, 282, 356])), rectOf(ng, 0));
    const ipad = loadDeck({ legacy: true, noGrid: true, noFlexGap: true, standalone: true, envSupported: false });
    attempt(() => ipad.serverSend(loadA));
    check('iPad 2 pela Tela de Início (legado): k0 abaixo dos 20 px da barra (28 de topo)', eq(rectOf(ipad, 0), px([8, 28, 282, 346])) && ipad.errors.length === 0, rectOf(ipad, 0));
    const ipadHud = loadDeck({ legacy: true, noGrid: true, noFlexGap: true, standalone: true, envSupported: false, hudHeight: 39 });
    attempt(() => ipadHud.serverSend(Object.assign({}, loadA, { showHardwareHud: true })));
    check('iPad 2 pela Tela de Início com HUD: HUD em 28 e k0 depois dele', ipadHud.el('hardware-hud').style.top === '28px' && eq(rectOf(ipadHud, 0), px([8, 75, 282, 323])), [ipadHud.el('hardware-hud').style.top, rectOf(ipadHud, 0)]);
}
// Janela baixa do PC (palco abaixo do piso de 40% do menor lado da tela: 432 px num monitor 1080p). O piso só impede que
// o palco achatado (iPad 2 acordando) substitua o layout bom dos nós atuais; sem ele (primeira carga, perfil novo ou um
// layout que já veio de palco baixo), entra o palco medido, como a grade CSS da V1 com 100vh
{
    const PC = { screen: { width: 1920, height: 1080 } };
    const visibleRects = (deck) => deck.keys().filter((k) => !k.hasAttribute('hidden')).map((k) => ['left', 'top', 'width', 'height'].map((p) => k.style[p]));
    const allPlaced = (deck) => { const r = visibleRects(deck); return r.length > 0 && r.every((q) => q.every((v) => /^\d+px$/.test(v))); };
    for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
        const low = loadDeck(Object.assign({ w: 1280, h: 400 }, PC, extra));
        attempt(() => low.serverSend(loadA6));
        low.tick(2100);
        const lay = attempt(() => low.ctx.layoutDump().layout) || {};
        check(`${name}: deck aberto numa janela baixa do PC desenha as teclas pelo palco medido`, allPlaced(low) && !!lay.vp && lay.vp.h === 400, { rects: visibleRects(low).slice(0, 3), vp: lay.vp });
        attempt(() => { low.serverSend({ event: 'updateKey', keyIndex: 6, key: { index: 6, title: 'Nova' } }); low.tick(1); });
        check(`${name}: janela baixa do PC: tecla vazia que ganhou ação aparece posicionada`, !low.el('deck-key-6').hasAttribute('hidden') && /^\d+px$/.test(low.el('deck-key-6').style.width), rectOf(low, 6));
        const r0 = rectOf(low, 0);
        low.resize(1280, 420); low.tick(1);
        check(`${name}: janela baixa do PC: o resize ainda abaixo do piso refaz o layout`, (attempt(() => low.ctx.layoutDump().layout.vp.h)) === 420 && !eq(rectOf(low, 0), r0) && allPlaced(low), [r0, rectOf(low, 0)]);

        const shrink = loadDeck(Object.assign({ w: 1920, h: 1000 }, PC, extra));
        attempt(() => shrink.serverSend(loadA));
        const tall0 = rectOf(shrink, 0);
        const before = shrink.keys().map((k) => shrink.styleWrites(k));
        shrink.resize(1920, 400); shrink.tick(2100);
        check(`${name}: janela do PC encolhida abaixo do piso mantém o último layout (a V1 com o --app-h velho)`, shrink.keys().every((k, i) => shrink.styleWrites(k) === before[i]) && eq(rectOf(shrink, 0), tall0), rectOf(shrink, 0));
        attempt(() => shrink.serverSend({ event: 'loadProfile', id: 'p2', name: 'P2', rows: 2, cols: 4, keys: [{ index: 0, title: 'B' }, { index: 5, title: 'C' }] }));
        shrink.tick(2100);
        check(`${name}: e o perfil novo nessa janela aparece, pelo palco medido`, shrink.keys().length === 8 && allPlaced(shrink) && (attempt(() => shrink.ctx.layoutDump().layout.vp.h)) === 400, visibleRects(shrink).slice(0, 3));
    }
    // Palco ínfimo na primeira carga: o motor daria tamanhos negativos; nada se grava e o vigia tenta de novo
    const tiny = loadDeck({ w: 1024, h: 20 });
    attempt(() => tiny.serverSend(loadA));
    tiny.tick(2100);
    check('palco ínfimo (20 px) na primeira carga não grava tamanho negativo', tiny.keys().every((k) => !/-/.test(k.style.width + k.style.height)), rectOf(tiny, 0));
    tiny.resize(1024, 768); tiny.tick(2100);
    check('e o palco que volta ao normal desenha o perfil', eq(rectOf(tiny, 0), px([8, 8, 282, 356])), rectOf(tiny, 0));
}
// Fader alto (key-tall): na V1 era item de grade com `justify-self: center; width: 58%; min-width: 84px`, uma régua
// estreita centralizada na coluna. O motor dá o bloco inteiro (195 de largura); o placeRect estreita a caixa e o
// layoutDump continua com o bloco. Sem CSS Grid (iPad 2) o placeKey da V1 já gravava a largura inteira inline: fica
{
    const T = { event: 'loadProfile', id: 'pt', name: 'PT', rows: 3, cols: 5, keys: [{ index: 4, title: 'Fader', isSlider: true, tall: true }] };
    for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
        const t = loadDeck(extra);
        attempt(() => t.serverSend(T));
        const dump = attempt(() => t.ctx.layoutDump().layout) || {};
        check(`${name}: fader alto é a régua estreita da V1 (58% do bloco, centralizada) e o layoutDump fica com o bloco`,
            t.el('deck-key-4').classList.contains('key-tall') && eq(rectOf(t, 4), px([862, 8, 113, 477])) && eq(dump.rects && dump.rects.k4, [821, 8, 195, 477, 0]), rectOf(t, 4));
        // Coluna de 137 (4x7): 58% daria 79, vale o mínimo de 84
        const t7 = loadDeck(extra);
        attempt(() => t7.serverSend({ event: 'loadProfile', id: 'p7', name: 'P7', rows: 4, cols: 7, keys: [{ index: 6, title: 'Fader', isSlider: true, tall: true }] }));
        check(`${name}: fader alto numa coluna estreita fica com 84 px, centralizado`, eq(rectOf(t7, 6), px([906, 8, 84, 356])), rectOf(t7, 6));
        const w0 = t.styleWrites(t.el('deck-key-4'));
        attempt(() => t.ctx.relayout(true));
        check(`${name}: relayout do fader alto com o mesmo bloco não regrava estilo`, t.styleWrites(t.el('deck-key-4')) === w0, t.styleWrites(t.el('deck-key-4')) - w0);
    }
    const ipad = loadDeck({ legacy: true, noGrid: true, noFlexGap: true });
    attempt(() => ipad.serverSend(T));
    check('iPad 2 (legado, sem grid): fader alto com a largura inteira do bloco, como a V1', ipad.el('deck-key-4').classList.contains('key-tall') && eq(rectOf(ipad, 4), px([821, 8, 195, 477])), rectOf(ipad, 4));
}
// Esqueleto antes do perfil (boot): os mesmos nós do palco, sem CSS Grid
{
    const sk = loadDeck({ connect: false });
    const cells = sk.keys();
    check('esqueleto do boot: 15 teclas posicionadas pelo motor (3x5)', cells.length === 15 && cells.every((k) => k.classList.contains('deck-key-skeleton')) && eq(['left', 'top', 'width', 'height'].map((p) => cells[0].style[p]), px([8, 8, 195, 235])),
        ['left', 'top', 'width', 'height'].map((p) => cells[0] && cells[0].style[p]));
}
// Os blocos de estatística chegam várias vezes por segundo: o updateKey só mede o palco quando a tecla ganha ou perde ação
for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
    const c = loadDeck(extra);
    attempt(() => c.serverSend(loadA6));
    c.peek('var __relayouts = 0, __relayout = relayout; relayout = function (f) { __relayouts++; return __relayout(f); };');
    attempt(() => c.serverSend({ event: 'updateKey', keyIndex: 17, key: { index: 17, statBig: '42%', badge: '3' } }));
    const statOnly = c.peek('__relayouts');
    attempt(() => c.serverSend({ event: 'updateKey', keyIndex: 6, key: { index: 6, title: 'Nova' } }));
    check(`${name}: updateKey só pede relayout quando a tecla ganha ou perde ação`, statOnly === 0 && c.peek('__relayouts') === 1, { statOnly, total: c.peek('__relayouts') });
}
check('vigia lê a primeira tecla visível', /querySelector\('\.deck-key:not\(\[hidden\]\)'\)/.test(appGrab('checkLayoutHealth')));
check('posição só por left/top/width/height (sem transform)', !!appGrab('placeRect') && !/transform/.test(appGrab('placeRect')));
check('saem coveredIndexes, placeKey, gridGapPx e o grid-template das teclas', !/function (coveredIndexes|placeKey|gridGapPx)\(/.test(appSrc) && !/gridTemplate(Columns|Rows)/.test(appSrc));
check('updateKey pede relayout (a ocupação muda sem redesenho)', /requestRelayout\(\)/.test(appSrc.slice(appSrc.indexOf("case 'updateKey':"), appSrc.indexOf("case 'hardwareStats':"))));

// ---------------------------------------------------------------- páginas de continuação, pontinhos e deslize
// Forma F (5x8 cheia) no celular deitado (844x390, entalhe nas laterais): o motor dá 3 páginas (18, 18 e 4). O trilho
// (#deck-grid) anda uma largura do palco por página; além da primeira ou da última, o deslize troca de perfil. O
// relayout pedido com o dedo na tela (rotação, resize, vigia) espera o dedo sair, de onde ele sair (Review Focus 1).
// Nos dois bundles: o pisca acontecia no iPad 2 (decisão 7 do controlador).
{
    const { makeEvent } = require('../fake-deck-dom');
    const F = Array.from({ length: 40 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i }));
    const loadF = (id, keys = F) => ({ event: 'loadProfile', id, name: id.toUpperCase(), rows: 5, cols: 8, keys });
    const LAND = { w: 844, h: 390, screen: { width: 390, height: 844 }, safe: [0, 47, 21, 47] };
    const PROFILES = { event: 'profileList', profiles: [{ id: 'p1', name: 'P1' }, { id: 'p2', name: 'P2' }] };
    const last = (a) => a[a.length - 1] || {};
    const dotsEl = (deck) => deck.el('deck-dots');
    const dots = (deck) => (dotsEl(deck) ? dotsEl(deck).children : []);
    const lit = (deck) => dots(deck).map((x, i) => (x.classList.contains('is-current') ? i : -1)).filter((i) => i >= 0);
    const page = (deck) => attempt(() => deck.peek('currentPage'));
    const track = (deck) => deck.el('deck-grid').style.left;
    const writes = (deck) => deck.keys().map((k) => deck.styleWrites(k));
    const wrap = (deck) => deck.el('deck-grid-wrap');
    // Deslize de um dedo no palco: desce, anda metade (o eixo trava em x) e sobe
    const swipe = (deck, dx, dy = 5, id = 1) => attempt(() => {
        deck.pointer('pointerdown', wrap(deck), { id, x: 500, y: 200 });
        deck.pointer('pointermove', wrap(deck), { id, x: 500 + dx / 2, y: 200 });
        deck.pointer('pointerup', wrap(deck), { id, x: 500 + dx, y: 200 + dy });
        deck.tick(1);
    });
    for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
        const d = loadDeck(Object.assign({}, LAND, extra));
        attempt(() => { d.serverSend(PROFILES); d.serverSend(loadF('p1')); });
        const lay = attempt(() => d.ctx.layoutDump().layout) || {};
        check(`${name}: forma F no celular deitado: 3 páginas`, lay.paginas === 3 && lay.pagina === 0 && lay.classe === 'celular-deitado', lay.paginas);
        check(`${name}: 3 pontinhos, o primeiro aceso`, dots(d).length === 3 && eq(lit(d), [0]) && !!dotsEl(d) && !dotsEl(d).hasAttribute('hidden'), { dots: dots(d).length, lit: lit(d) });
        check(`${name}: pontinhos na faixa de pé do motor (entre as margens, do fim da grade à área segura)`,
            !!dotsEl(d) && eq(['left', 'top', 'width', 'height'].map((p) => dotsEl(d).style[p]), px([55, 343, 734, 26])), dotsEl(d) && ['left', 'top', 'width', 'height'].map((p) => dotsEl(d).style[p]));
        check(`${name}: #deck-dots fora do trilho (as teclas são os filhos do #deck-grid)`, !!dotsEl(d) && dotsEl(d).parentNode === wrap(d) && d.keys().length === 40);
        check(`${name}: trilho na página 0`, track(d) === '0px', track(d));
        const r18 = lay.rects && lay.rects.k18;
        check(`${name}: a tecla da página 1 fica uma largura do palco à direita`, !!r18 && r18[4] === 1 && n(d, 18).left === (844 + r18[0]) + 'px', [r18, rectOf(d, 18)]);
        check(`${name}: swipeBy na página do meio devolve 'page'`, attempt(() => d.ctx.swipeBy(1)) === 'page' && page(d) === 1 && attempt(() => d.ctx.showPage(0)) === 0 && page(d) === 0);

        const sent0 = d.sent().length;
        swipe(d, -120);
        check(`${name}: esquerda: página 1`, page(d) === 1 && track(d) === '-844px' && eq(lit(d), [1]), { page: page(d), track: track(d), lit: lit(d) });
        check(`${name}: virar a página não fala com o servidor`, d.sent().length === sent0, d.sent().slice(sent0));
        check(`${name}: layoutDump traz a página à mostra`, (attempt(() => d.ctx.layoutDump().layout.pagina)) === 1);
        swipe(d, -120);
        check(`${name}: esquerda de novo: a última página`, page(d) === 2 && track(d) === '-1688px' && eq(lit(d), [2]), { page: page(d), track: track(d) });
        swipe(d, -120);
        check(`${name}: depois da última: troca para o perfil seguinte`, last(d.sent()).event === 'switchProfile' && last(d.sent()).profile === 'p2' && page(d) === 2, last(d.sent()));
        const nodesP1 = d.keys().slice();
        attempt(() => d.serverSend(loadF('p2')));
        check(`${name}: perfil novo abre na página 0`, page(d) === 0 && track(d) === '0px' && eq(lit(d), [0]) && d.keys()[0] !== nodesP1[0], { page: page(d), track: track(d) });
        swipe(d, 120);
        check(`${name}: direita na página 0: perfil anterior`, last(d.sent()).event === 'switchProfile' && last(d.sent()).profile === 'p1' && page(d) === 0, last(d.sent()));
        const sent1 = d.sent().length;
        swipe(d, -60);
        check(`${name}: deslize curto não muda nada`, page(d) === 0 && d.sent().length === sent1);
        swipe(d, -120, 45);
        check(`${name}: deslize torto (dy >= 40) não muda nada`, page(d) === 0 && d.sent().length === sent1);
        attempt(() => {
            d.pointer('pointerdown', wrap(d), { id: 1, x: 500, y: 200 });
            d.pointer('pointerdown', wrap(d), { id: 2, x: 600, y: 200, isPrimary: false });
            d.pointer('pointermove', wrap(d), { id: 1, x: 440, y: 200 });
            d.pointer('pointerup', wrap(d), { id: 1, x: 380, y: 200 });
            d.pointer('pointerup', wrap(d), { id: 2, x: 480, y: 200 });
            d.tick(1);
        });
        check(`${name}: dois dedos não deslizam`, page(d) === 0 && d.sent().length === sent1 && d.peek('activePointers') === 0);

        // recarga do mesmo perfil: no lugar ou redesenhado, a página fica (presa ao limite novo)
        swipe(d, -120); swipe(d, -120);
        const nodesP2 = d.keys().slice();
        attempt(() => d.serverSend(loadF('p2')));
        check(`${name}: recarga do mesmo perfil no lugar mantém a página`, page(d) === 2 && track(d) === '-1688px' && d.keys().every((k, i) => k === nodesP2[i]), page(d));
        attempt(() => d.serverSend(loadF('p2', F.slice(0, 20))));
        check(`${name}: redesenho do mesmo perfil com menos páginas: a página fica presa à última`, page(d) === 1 && track(d) === '-844px' && dots(d).length === 2 && eq(lit(d), [1]), { page: page(d), dots: dots(d).length });
        attempt(() => d.serverSend(loadF('p2')));
        check(`${name}: e de volta com 3 páginas, continua na mesma`, page(d) === 1 && dots(d).length === 3 && eq(lit(d), [1]), page(d));

        // Review Focus 5: rotação no meio de uma página de continuação
        swipe(d, -120);
        const nodes = d.keys().slice();
        d.resize(390, 844, [47, 0, 34, 0]); d.tick(2100);
        check(`${name}: rotação prende a página e não recria nós`, page(d) === 1 && d.keys().every((k, i) => k === nodes[i]) && track(d) === '-390px' && dots(d).length === 2 && eq(lit(d), [1]),
            { page: page(d), track: track(d), dots: dots(d).length });

        // Review Focus 1: o dedo que sai fora do palco (em cima do HUD)
        const writesBeforeDown = writes(d);
        attempt(() => { d.pointer('pointerdown', wrap(d), { id: 7, x: 100, y: 100 }); d.resize(844, 390, [0, 47, 21, 47]); d.tick(2100); });
        const writesWhileDown = writes(d);
        check(`${name}: nada se move com o dedo na tela`, writesWhileDown.every((w, i) => w === writesBeforeDown[i]) && track(d) === '-390px' && attempt(() => d.ctx.layoutDump().layout.vp.w) === 390,
            { track: track(d) });
        attempt(() => { d.pointer('pointerup', d.el('hardware-hud'), { id: 7, x: 100, y: 100 }); d.tick(1); });
        check(`${name}: relayout pendente roda quando o dedo sai fora do palco`, d.keys().some((k, i) => d.styleWrites(k) > writesWhileDown[i]) && d.peek('activePointers') === 0 &&
            track(d) === '-844px' && page(d) === 1 && attempt(() => d.ctx.layoutDump().layout.vp.w) === 844, { active: d.peek('activePointers'), track: track(d), page: page(d) });
        swipe(d, -120);
        check(`${name}: e o deslize seguinte funciona`, page(d) === 2, page(d));

        // pointercancel do sistema, na janela
        const w1 = writes(d);
        attempt(() => { d.pointer('pointerdown', wrap(d), { id: 8, x: 100, y: 100 }); d.resize(390, 844, [47, 0, 34, 0]); d.tick(2100); });
        const w2 = writes(d);
        attempt(() => { d.pointer('pointercancel', 'window', { id: 8, x: 100, y: 100 }); d.tick(1); });
        check(`${name}: pointercancel na janela: o relayout espera o dedo e roda depois`, w2.every((w, i) => w === w1[i]) && d.keys().some((k, i) => d.styleWrites(k) > w2[i]) &&
            d.peek('activePointers') === 0 && page(d) === 1 && track(d) === '-390px', { active: d.peek('activePointers'), page: page(d), track: track(d) });

        // a janela perde o foco com o dedo na tela (troca de app): zera os dedos e roda o pendente
        const w3 = writes(d);
        attempt(() => { d.pointer('pointerdown', wrap(d), { id: 9, x: 100, y: 100 }); d.resize(844, 390, [0, 47, 21, 47]); d.tick(2100); });
        const w4 = writes(d);
        attempt(() => { d.win.dispatchEvent(makeEvent('blur', { bubbles: false, cancelable: false })); d.tick(1); });
        check(`${name}: blur zera os dedos e roda o relayout pendente`, w4.every((w, i) => w === w3[i]) && d.keys().some((k, i) => d.styleWrites(k) > w4[i]) && d.peek('activePointers') === 0,
            d.peek('activePointers'));
        swipe(d, 120);
        check(`${name}: e o deslize depois do blur funciona`, page(d) === 0, page(d));

        // o pointerup de um ponteiro que não desceu no palco (folha de opções, HUD) não solta o dedo que está no palco
        const w5 = writes(d);
        attempt(() => {
            d.pointer('pointerdown', wrap(d), { id: 11, x: 100, y: 100 });
            d.pointer('pointerdown', d.el('sheet'), { id: 12, x: 10, y: 10, isPrimary: false });
            d.pointer('pointerup', d.el('sheet'), { id: 12, x: 10, y: 10, isPrimary: false });
            d.resize(390, 844, [47, 0, 34, 0]); d.tick(2100);
        });
        check(`${name}: o pointerup de outro ponteiro (fora do palco) não solta o dedo do palco`, d.peek('activePointers') === 1 && writes(d).every((w, i) => w === w5[i]), d.peek('activePointers'));
        attempt(() => { d.pointer('pointerup', wrap(d), { id: 11, x: 100, y: 100 }); d.tick(1); });
        check(`${name}: e o dedo do palco solta o relayout`, d.peek('activePointers') === 0 && d.keys().some((k, i) => d.styleWrites(k) > w5[i]));

        // pointerup perdido (tecla redesenhada sob o dedo: o evento vai para um nó fora do documento) não trava o deslize
        attempt(() => { d.pointer('pointerdown', wrap(d), { id: 13, x: 100, y: 100 }); d.tick(1); });
        swipe(d, -120);
        check(`${name}: dedo com o pointerup perdido não trava o deslize seguinte`, page(d) === 1 && d.peek('activePointers') === 0, { page: page(d), active: d.peek('activePointers') });

        // dedo numa tecla que o perfil novo (Auto-Perfil) redesenhou: o pointerup vai para o nó fora do documento e não
        // chega à janela (o toque do iPad 2 fica preso ao alvo); a rotação seguinte não pode ficar esperando esse dedo
        const k1 = d.el('deck-key-1');
        attempt(() => { d.pointer('pointerdown', k1, { id: 16, x: 10, y: 10 }); d.serverSend(loadF('p1')); });
        const redrawn = d.keys().slice(), w9 = writes(d);
        attempt(() => { d.pointer('pointerup', k1, { id: 16, x: 10, y: 10 }); d.resize(844, 390, [0, 47, 21, 47]); d.tick(1); });
        check(`${name}: dedo numa tecla redesenhada (pointerup perdido) não segura o relayout`, !k1.isConnected && redrawn[1] !== k1 && d.keys().some((k, i) => d.styleWrites(k) > w9[i]) &&
            d.peek('activePointers') === 0 && d.keys().every((k, i) => k === redrawn[i]), d.peek('activePointers'));
        attempt(() => { d.resize(390, 844, [47, 0, 34, 0]); d.tick(2100); });

        // tecla apertada: o relayout espera o ouvinte da tecla tirar o is-pressed (o flush vem depois, num setTimeout 0)
        const k0 = d.el('deck-key-0');
        const w6 = writes(d);
        attempt(() => { d.pointer('pointerdown', k0, { id: 14, x: 10, y: 10 }); d.resize(844, 390, [0, 47, 21, 47]); d.tick(1); });
        check(`${name}: dedo numa tecla segura o relayout`, writes(d).every((w, i) => w === w6[i]) && k0.classList.contains('is-pressed'));
        const sentK = d.sent().length;
        attempt(() => { d.pointer('pointerup', k0, { id: 14, x: 10, y: 10 }); d.tick(1); });
        // a rotação (celular em pé -> deitado) muda a classe: o clientHello novo sai com o relayout, depois do toque (Tarefa 7)
        check(`${name}: ao soltar a tecla: o toque sai e o relayout roda (antes do vigia de 2 s)`, d.keys().some((k, i) => d.styleWrites(k) > w6[i]) && !k0.classList.contains('is-pressed') &&
            eq(d.sent().slice(sentK).map((m) => m.event), ['keyDown', 'keyUp', 'clientHello']) && d.sent().pop().classe === 'celular-deitado', d.sent().slice(sentK).map((m) => m.event + ':' + (m.classe || m.keyIndex)));
        const w7 = writes(d);
        attempt(() => { k0.classList.add('is-dragging'); d.resize(390, 844, [47, 0, 34, 0]); d.tick(2100); });
        check(`${name}: fader em arraste (is-dragging) também segura o relayout`, writes(d).every((w, i) => w === w7[i]));
        attempt(() => { k0.classList.remove('is-dragging'); d.tick(2100); });
        check(`${name}: e o vigia roda o pendente quando o arraste acaba`, d.keys().some((k, i) => d.styleWrites(k) > w7[i]));
        // blur com a tecla apertada: o ouvinte de blur do deslize (do boot) roda antes do onCancel da tecla; o pendente
        // roda depois dele, sem esperar o vigia
        const w8 = writes(d);
        attempt(() => { d.pointer('pointerdown', k0, { id: 15, x: 10, y: 10 }); d.resize(844, 390, [0, 47, 21, 47]); d.tick(1); });
        attempt(() => { d.win.dispatchEvent(makeEvent('blur', { bubbles: false, cancelable: false })); d.tick(1); });
        check(`${name}: blur com a tecla apertada: o relayout roda depois que a tecla solta`, d.keys().some((k, i) => d.styleWrites(k) > w8[i]) && !k0.classList.contains('is-pressed'));
        check(`${name}: sem erro no console`, d.errors.length === 0, d.errors);
    }

    // uma página só: sem pontinhos; perfil sozinho: o deslize além da página não faz nada
    for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
        const t = loadDeck(extra);
        attempt(() => { t.serverSend({ event: 'profileList', profiles: [{ id: 'p1', name: 'P1' }] }); t.serverSend(loadA); });
        check(`${name}: tablet deitado de uma página: pontinhos ocultos e trilho parado`, !!dotsEl(t) && dotsEl(t).hasAttribute('hidden') && dots(t).length === 0 && track(t) === '0px');
        // perfil recarregado no lugar com o dedo na tela (o HUD aparece): as teclas só descem quando o dedo sai
        // (o updateSingleKeyUI da recarga escreve estilo de conteúdo; o que conta aqui é o retângulo)
        const rects = (deck) => deck.keys().map((k) => ['left', 'top', 'width', 'height'].map((q) => k.style[q]).join());
        const nodesT = t.keys().slice(), t0 = rects(t);
        attempt(() => { t.pointer('pointerdown', wrap(t), { id: 3, x: 500, y: 300 }); t.serverSend(Object.assign({}, loadA, { showHardwareHud: true })); t.tick(1); });
        check(`${name}: recarga no lugar com o dedo na tela: nada se move`, eq(rects(t), t0) && n(t, 0).top === '8px' && t.el('hardware-hud').hasAttribute('hidden') && t.keys().every((k, i) => k === nodesT[i]), rectOf(t, 0));
        attempt(() => { t.pointer('pointerup', wrap(t), { id: 3, x: 500, y: 300 }); t.tick(1); });
        check(`${name}: e quando o dedo sai, o HUD entra e as teclas descem`, n(t, 0).top === '55px' && !t.el('hardware-hud').hasAttribute('hidden'), rectOf(t, 0));
        const s0 = t.sent().length;
        swipe(t, -120);
        check(`${name}: um perfil só: deslizar não muda nada`, page(t) === 0 && t.sent().length === s0 && attempt(() => t.ctx.swipeBy(1)) === false);
        // tablet em pé (iPad 2 em pé): 4x7 cheia dá 2 páginas, com os pontinhos no pé de 40 da pele v2
        const tp = loadDeck(Object.assign({ w: 768, h: 1024, screen: { width: 768, height: 1024 } }, extra));
        attempt(() => tp.serverSend({ event: 'loadProfile', id: 'p1', name: 'P1', rows: 4, cols: 7, keys: Array.from({ length: 28 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i })) }));
        check(`${name}: tablet em pé com continuação: 2 pontinhos no pé de 40`, dots(tp).length === 2 && !!dotsEl(tp) && !dotsEl(tp).hasAttribute('hidden') &&
            eq(['left', 'top', 'width', 'height'].map((p) => dotsEl(tp).style[p]), px([8, 984, 752, 40])), dotsEl(tp) && ['left', 'top', 'width', 'height'].map((p) => dotsEl(tp).style[p]));
        attempt(() => tp.serverSend({ event: 'loadProfile', id: 'p3', name: 'P3', rows: 2, cols: 3, keys: [{ index: 0, title: 'Mic', actionId: 'a:0' }] }));
        check(`${name}: perfil de uma página depois: pontinhos ocultos de novo`, !!dotsEl(tp) && dotsEl(tp).hasAttribute('hidden'));
    }
    // O dedo que desce no miolo de uma tecla (o gráfico de um bloco de estatística) fica contado pela tecla: o updateKey
    // troca o miolo (gráfico que vira barra) e o nó tocado sai do documento com o dedo ainda na tela
    for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
        const g = loadDeck(extra);
        attempt(() => g.serverSend({ event: 'loadProfile', id: 'pg', name: 'PG', rows: 3, cols: 5, keys: [{ index: 0, title: 'Mic', actionId: 'a:0' },
            { index: 3, actionId: 'stats:gpu', title: 'GPU', statMode: 'graph', statBig: '5%' }] }));
        const chart = attempt(() => g.el('deck-key-3').querySelector('.key-stat-chart-svg'));
        const r0 = rectOf(g, 0);
        attempt(() => {
            g.pointer('pointerdown', chart, { id: 21, x: 700, y: 20 });
            g.serverSend({ event: 'updateKey', keyIndex: 3, key: { index: 3, statMode: 'bar', statBig: '70%' } });
            g.resize(1180, 820); g.tick(1);
        });
        check(`${name}: dedo no miolo de uma tecla que o updateKey trocou continua contado`, !!chart && chart.isConnected === false && g.peek('activePointers') === 1 && eq(rectOf(g, 0), r0),
            { active: g.peek('activePointers'), r0: rectOf(g, 0) });
        attempt(() => { g.pointer('pointerup', g.el('deck-key-3'), { id: 21, x: 700, y: 20 }); g.tick(1); });
        check(`${name}: e o relayout roda quando ele sai`, g.peek('activePointers') === 0 && eq(rectOf(g, 0), px([8, 8, 226, 252])), rectOf(g, 0));
    }
    // Perfil novo que chega antes pelo currentProfile: na reconexão o servidor manda profileList{current} e depois o
    // loadProfile; o pollStatus grava o perfil do /api/status. Nos dois casos o perfil novo abre na página 0, mesmo com a
    // forma igual à do desenhado (que não pode entrar pelo caminho "no lugar", onde a página não seria reposta)
    for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
        const list = (current) => ({ event: 'profileList', profiles: [{ id: 'p1', name: 'P1' }, { id: 'p2', name: 'P2' }], current });
        const onLastPage = (deck) => { attempt(() => { deck.serverSend(list('p1')); deck.serverSend(loadF('p1')); deck.ctx.showPage(2); }); return page(deck) === 2 && track(deck) === '-1688px'; };
        const shot = (deck) => ({ page: page(deck), track: track(deck), lit: lit(deck), dots: dots(deck).length });
        const r = loadDeck(Object.assign({}, LAND, extra));
        const r0 = onLastPage(r);
        attempt(() => { r.serverSend(list('p2')); r.serverSend({ event: 'loadProfile', id: 'p2', name: 'P2', rows: 5, cols: 6, keys: F.slice(0, 30) }); });
        check(`${name}: reconexão com outro perfil (profileList{current} antes): abre na página 0`, r0 && page(r) === 0 && track(r) === '0px' && eq(lit(r), [0]) && dots(r).length === 2, shot(r));
        const s = loadDeck(Object.assign({}, LAND, extra));
        const s0 = onLastPage(s), nodesS = s.keys().slice();
        attempt(() => { s.serverSend(list('p2')); s.serverSend(loadF('p2')); });
        check(`${name}: reconexão com outro perfil de forma igual: redesenha e abre na página 0`, s0 && page(s) === 0 && track(s) === '0px' && eq(lit(s), [0]) && s.keys()[0] !== nodesS[0], shot(s));
        let statusProfile = 'p1';
        const p = loadDeck(Object.assign({}, LAND, extra, { api: { '/api/status': () => ({ success: true, profile: statusProfile }) } }));
        const p0 = onLastPage(p);
        statusProfile = 'p2';
        attempt(() => p.tick(5100));
        const viaPoll = attempt(() => p.peek('currentProfile')) === 'p2';
        attempt(() => p.serverSend(loadF('p2')));
        check(`${name}: perfil novo que o pollStatus gravou antes do loadProfile: abre na página 0`, p0 && viaPoll && page(p) === 0 && track(p) === '0px' && eq(lit(p), [0]), Object.assign({ viaPoll }, shot(p)));
        const g = loadDeck(Object.assign({}, LAND, extra));
        const g0 = onLastPage(g), nodesG = g.keys().slice();
        attempt(() => { g.serverSend(list('p1')); g.serverSend(loadF('p1')); });
        check(`${name}: reconexão com o mesmo perfil: fica na página, no lugar`, g0 && page(g) === 2 && track(g) === '-1688px' && eq(lit(g), [2]) && g.keys().every((k, i) => k === nodesG[i]), shot(g));
        check(`${name}: reconexão sem erro no console`, [r, s, p, g].every((x) => x.errors.length === 0), [r, s, p, g].map((x) => x.errors));
    }
    check('app.js: o deslize chama swipeBy (não troca de perfil direto)', /swipeBy\(dx < 0 \? 1 : -1\)/.test(appGrab('endSwipe')) && !/switchProfileBy/.test(appGrab('endSwipe')));
    check('app.js: pointerup e pointercancel do deslize na janela, em captura', /window\.addEventListener\('pointerup', \(e\) => endSwipe\(e, true\), true\)/.test(appSrc) &&
        /window\.addEventListener\('pointercancel', \(e\) => endSwipe\(e, false\), true\)/.test(appSrc) && !/gridWrap\.addEventListener\('pointer(up|cancel)'/.test(appSrc));
    check('index.html: #deck-dots oculto dentro do palco, depois do trilho', /<div class="deck-dots" id="deck-dots" hidden><\/div>/.test(indexHtml) &&
        indexHtml.indexOf('id="deck-dots"') > indexHtml.indexOf('id="deck-grid"') && indexHtml.indexOf('id="deck-dots"') < indexHtml.indexOf('id="deck-overlay"'));
    const rule = (sel) => { const m = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(css); return m ? m[1].replace(/\s+/g, ' ') : ''; };
    check('style.css: pontinhos de 8 px, centralizados, sem gap (margem lateral de 4 px) e sem toque', /width: 8px/.test(rule('.deck-dot')) && /height: 8px/.test(rule('.deck-dot')) && /margin: 0 4px/.test(rule('.deck-dot')) &&
        /position: absolute/.test(rule('.deck-dots')) && /justify-content: center/.test(rule('.deck-dots')) && /pointer-events: none/.test(rule('.deck-dots')) && !/gap/.test(rule('.deck-dots')), [rule('.deck-dots'), rule('.deck-dot')]);
}

// ---------------------------------------------------------------- área segura da folha de opções e da barra de erro
// Com viewport-fit=cover, a folha e a barra de erro passavam por baixo do entalhe (decisão 13 do controlador). O relayout
// grava as áreas seguras medidas pela sonda em --safe-t/-r/-b/-l no <html>, e as duas usam essas variáveis em bordas
// transparentes (sem var() dentro de calc(), que o Safari 9 anula).
{
    const cd = loadDeck({ w: 844, h: 390, screen: { width: 390, height: 844 }, safe: [0, 47, 21, 47] });
    const safeVars = (deck) => ['--safe-t', '--safe-r', '--safe-b', '--safe-l'].map((v) => deck.doc.documentElement.style.getPropertyValue(v));
    check('áreas seguras no <html> (celular deitado)', eq(safeVars(cd), ['0px', '47px', '21px', '47px']), safeVars(cd));
    cd.resize(390, 844, [47, 0, 34, 0]); cd.tick(2100);
    check('áreas seguras acompanham a rotação', eq(safeVars(cd), ['47px', '0px', '34px', '0px']), safeVars(cd));
    const ipad = loadDeck({ legacy: true, noGrid: true, noFlexGap: true, standalone: true, envSupported: false });
    check('áreas seguras no iPad 2 pela Tela de Início (legado): os 20 px da barra de status', eq(safeVars(ipad), ['20px', '0px', '0px', '0px']), safeVars(ipad));
    const m = /\.sheet-backdrop\s*\{([^}]*)\}/.exec(css);
    const body = m ? m[1].replace(/\s+/g, ' ') : '';
    check('style.css: a folha de opções recua pelas áreas seguras (bordas transparentes com --safe-*)',
        ['top', 'right', 'bottom', 'left'].every((s) => new RegExp(`border-${s}-width: var\\(--safe-${s[0]}, 0px\\)`).test(body)) && /border-style: solid/.test(body) && /border-color: transparent/.test(body), body);
    const bar = ((/bar\.style\.cssText = '([\s\S]*?)';\n/.exec(indexHtml) || [])[1] || '').replace(/'\s*\+\s*'/g, '');
    check('index.html: a barra de erro recua pelas áreas seguras (laterais e base)',
        ['right', 'bottom', 'left'].every((s) => bar.indexOf(`border-${s}-width:var(--safe-${s[0]},0px)`) >= 0) && /border:0 solid #7F1D1D/.test(bar), bar);
}

// ---------------------------------------------------------------- clientHello (Tarefa 7)
// O hello da conexão anuncia o que o motor desenha: caps, palco medido (áreas seguras em [t, r, b, l] no fio), classe da
// tela e o perfil à mostra. Só a classe nova (rotação) manda outro, junto com o relayout (que espera o dedo sair); a
// reconexão manda o de hoje. Nos dois bundles.
for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
    const pick = (o, keys) => { const r = {}; for (const k of keys) r[k] = o[k]; return r; };
    const hellos = (deck) => deck.sent().filter((m) => m.event === 'clientHello');
    const helloOf = (deck) => hellos(deck).pop() || {};
    const P1 = { tipo: 'perfil', id: 'p1' };
    const d = loadDeck(extra);
    check(`${name}: hello do deck traz caps, viewport e classe`, eq(pick(helloOf(d), ['caps', 'classe']), { caps: ['layout', 'faces'], classe: 'tablet-deitado' }) && attempt(() => helloOf(d).viewport.w) === 1024 && helloOf(d).width === 1024, helloOf(d));
    check(`${name}: hello com os campos da V1, o palco medido e sem página antes do primeiro perfil`, helloOf(d).device === 'Web Client' && typeof helloOf(d).version === 'string' && typeof helloOf(d).build === 'string' &&
        helloOf(d).height === 768 && eq(helloOf(d).viewport, { w: 1024, h: 768, safe: [0, 0, 0, 0], dpr: 1 }) && !('pagina' in helloOf(d)), helloOf(d));
    attempt(() => d.serverSend(loadA));
    check(`${name}: perfil carregado na mesma classe não manda outro hello`, hellos(d).length === 1, hellos(d).length);
    check(`${name}: helloPayload traz o perfil à mostra depois do primeiro perfil`, eq(attempt(() => d.ctx.helloPayload().pagina), P1), attempt(() => d.ctx.helloPayload()));
    attempt(() => { d.resize(1180, 820); d.tick(2100); });
    check(`${name}: resize na mesma classe refaz o layout e não reenvia o clientHello`, eq(rectOf(d, 0), px([8, 8, 327, 382])) && hellos(d).length === 1, { rect: rectOf(d, 0), hellos: hellos(d).length });
    // Review Focus 5
    attempt(() => { d.resize(390, 844, [47, 0, 34, 0]); d.tick(2100); });
    check(`${name}: classe nova reenvia o clientHello`, d.sent().filter((m) => m.event === 'clientHello').pop().classe === 'celular-empe');
    check(`${name}: o hello da rotação traz o palco novo e o perfil, uma vez só`, hellos(d).length === 2 && eq(helloOf(d).viewport, { w: 390, h: 844, safe: [47, 0, 34, 0], dpr: 1 }) && eq(helloOf(d).pagina, P1) &&
        helloOf(d).width === 390 && helloOf(d).height === 844, hellos(d));
    attempt(() => d.tick(4100));
    check(`${name}: o vigia de 2 s não repete o hello`, hellos(d).length === 2, hellos(d).length);
    // Com o dedo na tela o relayout espera, e o hello vai com ele
    attempt(() => { d.pointer('pointerdown', d.el('deck-grid-wrap'), { id: 31, x: 100, y: 100 }); d.resize(1024, 768, [0, 0, 0, 0]); d.tick(2100); });
    check(`${name}: rotação com o dedo na tela: o hello espera o relayout`, hellos(d).length === 2 && helloOf(d).classe === 'celular-empe', hellos(d).length);
    attempt(() => { d.pointer('pointerup', d.el('deck-grid-wrap'), { id: 31, x: 100, y: 100 }); d.tick(1); });
    check(`${name}: e sai quando o dedo sai, com a classe nova`, hellos(d).length === 3 && helloOf(d).classe === 'tablet-deitado' && eq(helloOf(d).viewport, { w: 1024, h: 768, safe: [0, 0, 0, 0], dpr: 1 }), helloOf(d));
    // Rotação com o socket caído: nada sai; a reconexão manda o hello com a classe de agora, e o relayout seguinte não repete
    attempt(() => { d.socket().close(); d.tick(1); d.resize(390, 844, [47, 0, 34, 0]); d.tick(2100); });
    const reopened = attempt(() => { const s = d.socket(); if (!s || s === d.sockets[0] || s.readyState !== 0) return false; s.readyState = 1; s.onopen({ type: 'open' }); d.tick(1); return true; });
    check(`${name}: reconexão manda o hello com a classe e o perfil de agora`, reopened === true && hellos(d).length === 4 && helloOf(d).classe === 'celular-empe' && eq(helloOf(d).pagina, P1) &&
        eq(helloOf(d).viewport, { w: 390, h: 844, safe: [47, 0, 34, 0], dpr: 1 }), { reopened, hello: helloOf(d), n: hellos(d).length });
    attempt(() => { d.resize(392, 846, [47, 0, 34, 0]); d.tick(2100); });
    check(`${name}: depois da reconexão, o relayout na mesma classe não repete o hello`, hellos(d).length === 4, hellos(d).length);
    attempt(() => { d.ctx.devicePixelRatio = 2.625; });
    check(`${name}: dpr vem do devicePixelRatio`, attempt(() => d.ctx.helloPayload().viewport.dpr) === 2.625);
    attempt(() => { d.ctx.devicePixelRatio = undefined; });
    check(`${name}: sem devicePixelRatio, dpr 1`, attempt(() => d.ctx.helloPayload().viewport.dpr) === 1);
    check(`${name}: hello sem erro no console`, d.errors.length === 0, d.errors);
}
check('app.js: helloPayload fica depois do layoutDump (o deck-network corta o initWebSocket até ele)', appSrc.indexOf('function helloPayload(') > appSrc.indexOf('function layoutDump(') && appSrc.indexOf('function layoutDump(') > appSrc.indexOf('function initWebSocket('));
check('app.js: o onopen manda o helloPayload', /wsSend\(hello\)/.test(appSrc.slice(appSrc.indexOf('ws.onopen'), appSrc.indexOf('ws.onmessage'))) && /helloPayload\(\)/.test(appSrc.slice(appSrc.indexOf('ws.onopen'), appSrc.indexOf('ws.onmessage'))));

// ---------------------------------------------------------------- deckConfig (Tarefa 8)
// O servidor manda { event: 'deckConfig', perfilCelular } a quem anunciou caps ['layout']; o deck guarda uma cópia em
// localStorage ('matdeck.deckConfig') e pede o relayout. Forma A no celular em pé: por-linha põe a k14 na página 1, em fila
// ela sobe para a página 0. Nos dois bundles.
for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
    // Desde a Tarefa 9 o deckConfig também leva o tema (padrão: automático com os inícios padrão; deck-theme.test.js)
    const THEME_DEFAULT = { tema: 'auto', temaHorarios: { dia: '06:00', noite: '18:00', madrugada: '00:00' } };
    // Desde a Fase 3 (Tarefa 1) o deckConfig também leva paginas (padrão: faces e perfis; deck-theme.test.js)
    const PAGINAS_DEFAULT = { paginas: 'faces-e-perfis' };
    const DEFAULT = Object.assign({ perfilCelular: 'por-linha' }, THEME_DEFAULT, PAGINAS_DEFAULT), FILA = Object.assign({ perfilCelular: 'em-fila' }, THEME_DEFAULT, PAGINAS_DEFAULT);
    const cfgOf = (deck) => attempt(() => deck.peek('deckConfig'));
    const refluxo = (deck) => attempt(() => deck.peek('lastLayout').res.refluxo);
    const stored = (deck) => attempt(() => JSON.parse(deck.storage['matdeck.deckConfig']));
    // Review Focus 4: cache corrompido no localStorage. O boot não lança e o perfil no celular volta ao padrão
    const bad = ['{quebrado', '', 'null', '42', '"em-fila"', '[]', '{}', '{"perfilCelular":"xyz"}', '{"perfilCelular":"constructor"}', '{"perfilCelular":["em-fila"]}', '{"__proto__":{"perfilCelular":"em-fila"}}'];
    const badOut = bad.map((raw) => {
        const b = attempt(() => loadDeck(Object.assign({}, CEL, extra, { storage: { 'matdeck.deckConfig': raw } })));
        if (b.error) return { raw, error: b.error };
        attempt(() => b.serverSend(loadA));
        return { raw, booted: b.ctx.MATDECK_APP_BOOTED === true, errors: b.errors.length, cfg: cfgOf(b), refluxo: refluxo(b), k14: rectOf(b, 14) };
    });
    check(`${name}: deckConfig inválido no cache vira o padrão, sem lançar`, badOut.every((o) => o.booted && o.errors === 0 && eq(o.cfg, DEFAULT) && o.refluxo === 'por-linha' && eq(o.k14, px([406, 55, 358, 94]))),
        badOut.filter((o) => !(o.booted && o.errors === 0 && eq(o.cfg, DEFAULT) && o.refluxo === 'por-linha')));
    // Cache válido: a primeira carga já sai em fila, antes de qualquer mensagem do servidor
    const c = loadDeck(Object.assign({}, CEL, extra, { storage: { 'matdeck.deckConfig': JSON.stringify(FILA) } }));
    attempt(() => c.serverSend(loadA));
    check(`${name}: cache em-fila vale desde o boot`, eq(cfgOf(c), FILA) && refluxo(c) === 'em-fila' && eq(rectOf(c, 14), px([16, 583, 358, 93])) && c.errors.length === 0, { cfg: cfgOf(c), refluxo: refluxo(c), k14: rectOf(c, 14) });

    // A mensagem do servidor: guarda, grava o cache e refaz o layout nos mesmos nós
    const d = loadDeck(Object.assign({}, CEL, extra));
    attempt(() => d.serverSend(loadA));
    const nodes = d.keys().slice();
    const before = { cfg: cfgOf(d), refluxo: refluxo(d), k14: rectOf(d, 14), storage: d.storage['matdeck.deckConfig'] };
    const w0 = d.styleWrites(d.el('deck-key-0'));
    attempt(() => { d.serverSend({ event: 'deckConfig', perfilCelular: 'em-fila' }); d.tick(1); });
    check(`${name}: antes do deckConfig, o padrão e nada no cache`, eq(before.cfg, DEFAULT) && before.refluxo === 'por-linha' && eq(before.k14, px([406, 55, 358, 94])) && before.storage === undefined, before);
    check(`${name}: deck guarda e aplica`, attempt(() => d.peek('lastLayout').res.refluxo === 'em-fila' && JSON.parse(d.storage['matdeck.deckConfig']).perfilCelular === 'em-fila') === true, { refluxo: refluxo(d), storage: d.storage['matdeck.deckConfig'] });
    check(`${name}: o cache guarda só os ajustes (sem o event)`, eq(stored(d), FILA), d.storage['matdeck.deckConfig']);
    check(`${name}: em-fila muda o refluxo sem recriar nós (a k14 sobe para a página 0; a k0 não é regravada)`, d.keys().length === nodes.length && d.keys().every((k, i) => k === nodes[i]) &&
        eq(rectOf(d, 14), px([16, 583, 358, 93])) && d.styleWrites(d.el('deck-key-0')) === w0, { k14: rectOf(d, 14), writes: d.styleWrites(d.el('deck-key-0')) - w0 });
    // Inválido na rede: volta ao padrão, no deck e no cache
    attempt(() => { d.serverSend({ event: 'deckConfig', perfilCelular: 'xyz' }); d.tick(1); });
    check(`${name}: deckConfig inválido na rede vira o padrão (deck, cache e layout)`, eq(cfgOf(d), DEFAULT) && eq(stored(d), DEFAULT) && refluxo(d) === 'por-linha' && eq(rectOf(d, 14), px([406, 55, 358, 94])),
        { cfg: cfgOf(d), stored: stored(d), refluxo: refluxo(d), k14: rectOf(d, 14) });
    // Com o dedo na tela: guarda na hora, e o relayout espera o dedo sair
    attempt(() => { d.pointer('pointerdown', d.el('deck-grid-wrap'), { id: 41, x: 100, y: 100 }); d.serverSend({ event: 'deckConfig', perfilCelular: 'em-fila' }); d.tick(2100); });
    check(`${name}: com o dedo na tela, o deckConfig fica guardado e nada se move`, eq(cfgOf(d), FILA) && eq(stored(d), FILA) && refluxo(d) === 'por-linha' && eq(rectOf(d, 14), px([406, 55, 358, 94])), { cfg: cfgOf(d), refluxo: refluxo(d) });
    attempt(() => { d.pointer('pointerup', d.el('deck-grid-wrap'), { id: 41, x: 100, y: 100 }); d.tick(1); });
    check(`${name}: e o em-fila entra quando o dedo sai`, refluxo(d) === 'em-fila' && eq(rectOf(d, 14), px([16, 583, 358, 93])) && d.keys().every((k, i) => k === nodes[i]), { refluxo: refluxo(d), k14: rectOf(d, 14) });
    check(`${name}: deckConfig sem erro no console`, d.errors.length === 0, d.errors);

    // No tablet deitado vale a grade salva: o em-fila não regrava nenhuma tecla
    const t = loadDeck(extra);
    attempt(() => t.serverSend(loadA));
    const tw = t.keys().map((k) => t.styleWrites(k));
    attempt(() => { t.serverSend({ event: 'deckConfig', perfilCelular: 'em-fila' }); t.tick(1); });
    check(`${name}: no tablet deitado o em-fila guarda e não mexe em nenhuma tecla`, eq(cfgOf(t), FILA) && refluxo(t) === 'salvo' && eq(t.keys().map((k) => t.styleWrites(k)), tw) && t.errors.length === 0,
        { cfg: cfgOf(t), refluxo: refluxo(t) });
}
check('app.js: deckConfig nasce do cache pelo sanitizeDeckConfig', /let deckConfig = sanitizeDeckConfig\(storageGet\('matdeck\.deckConfig'\)\);/.test(appSrc));
check('app.js: nada novo entre o initWebSocket e o layoutDump (o deck-network corta esse trecho)',
    !/deckConfig/.test(appSrc.slice(appSrc.indexOf('function initWebSocket('), appSrc.indexOf('function layoutDump('))));

// ---------------------------------------------------------------- faixa de pé da pele v2 (Tarefa 11)
// O motor reserva o pé (40 no tablet, 32 com altura <= 600; a faixa da prévia no celular), do fim da grade até a área
// segura de baixo. Nele: os pontinhos centralizados, o nome do perfil ao lado (no centro, sem pontinhos) e o anel de
// conexão no canto esquerdo, que abre a folha de opções no lugar do bloco do canto (88 de toque; 56 no celular), com
// o círculo de 8 px na margem da grade (borda esquerda transparente). Nos dois bundles.
const boxOf = (el, extra) => (el ? ['left', 'top', 'width', 'height'].concat(extra || []).map((p) => el.style[p]) : null);
const ok = (fn) => attempt(fn) === true;
const bottomOf = (deck, i) => attempt(() => parseInt(n(deck, i).top, 10) + parseInt(n(deck, i).height, 10));
for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
    const ring = (deck) => deck.el('deck-ring');
    const nameEl = (deck) => deck.el('deck-profile-name');
    const ringState = (deck) => attempt(() => ({ state: ring(deck).dataset.state, offline: deck.doc.body.classList.contains('is-offline') }));
    const d = loadDeck(extra);
    attempt(() => { d.serverSend({ event: 'profileList', profiles: [{ id: 'p1', name: 'P1' }] }); d.serverSend(loadA); });
    check(`${name}: sem canto`, !d.el('deck-corner') && !d.el('corner-hotzone') && !d.el('conn-dot') && !d.el('btn-fullscreen-corner') && !/corner-hotzone|key-corner|deck-corner/.test(indexHtml + css) &&
        d.keys().every((k) => !k.classList.contains('key-corner')) && !d.doc.body.classList.contains('corner-hidden'));
    check(`${name}: anel na faixa de pé`, ok(() => ring(d).style.top === (768 - 40) + 'px' && ring(d).style.width === '88px' && ring(d).style.height === '40px'), boxOf(ring(d)));
    check(`${name}: anel no canto esquerdo, com o círculo na margem da grade (borda de 8)`, eq(boxOf(ring(d), ['borderLeftWidth']), px([0, 728, 88, 40, 8])), boxOf(ring(d), ['borderLeftWidth']));
    check(`${name}: a faixa começa onde a grade termina (k26 vai até 728)`, bottomOf(d, 26) === 728, rectOf(d, 26));
    check(`${name}: anel abre a folha`, ok(() => (d.pointer('click', ring(d), {}), !d.el('sheet').hasAttribute('hidden') && ring(d).getAttribute('aria-expanded') === 'true')));
    check(`${name}: e o segundo toque fecha`, ok(() => (d.pointer('click', ring(d), {}), d.tick(50), d.el('sheet').hasAttribute('hidden') && ring(d).getAttribute('aria-expanded') === 'false')));
    check(`${name}: a tela cheia fica na folha`, ok(() => !!d.el('btn-fullscreen') && d.el('sheet').contains(d.el('btn-fullscreen'))));
    check(`${name}: nome do perfil no pé (uma página: no centro, entre as áreas do anel)`, ok(() => nameEl(d).textContent === 'P1' && !nameEl(d).hasAttribute('hidden') &&
        eq(boxOf(nameEl(d), ['lineHeight']), px([88, 728, 848, 40, 40])) && !nameEl(d).classList.contains('is-beside')), attempt(() => [nameEl(d).textContent, boxOf(nameEl(d), ['lineHeight'])]));
    check(`${name}: anel com o estado da conexão`, ok(() => ring(d).dataset.state === 'connected' && /Toque para opções/.test(ring(d).getAttribute('aria-label'))), attempt(() => [ring(d).dataset.state, ring(d).getAttribute('aria-label')]));
    // relayout com o mesmo palco não regrava a faixa
    const strip = (deck) => attempt(() => [ring(deck), nameEl(deck), deck.el('deck-dots')].map((el) => deck.styleWrites(el)));
    const fw = strip(d);
    attempt(() => d.ctx.relayout(true));
    check(`${name}: relayout com o mesmo palco não regrava a faixa`, !fw.error && eq(strip(d), fw), [fw, strip(d)]);
    attempt(() => d.serverSend({ event: 'loadProfile', id: 'p2', name: 'Outro', rows: 2, cols: 3, keys: [{ index: 0, title: 'Mic', actionId: 'a:0' }] }));
    check(`${name}: o nome acompanha o perfil`, ok(() => nameEl(d).textContent === 'Outro'), attempt(() => nameEl(d).textContent));
    // queda: dentro da carência de 2 s o anel fica em "reconectando" (o CSS pinta com --k-alert); depois, fora do ar
    // (body.is-offline: --k-alert-crit), estável entre as tentativas
    attempt(() => { d.socket().close(); d.tick(1); });
    const during = ringState(d);
    attempt(() => d.tick(2100));
    const after = ringState(d);
    attempt(() => d.tick(5000));
    const later = ringState(d);
    check(`${name}: queda: reconectando na carência, fora do ar depois, sem piscar`, eq(during, { state: 'offline', offline: false }) && eq(after, { state: 'offline', offline: true }) && eq(later, after), { during, after, later });
    // rotação: o anel vai para o pé do celular
    attempt(() => { d.resize(390, 844, [47, 0, 34, 0]); d.tick(2100); });
    check(`${name}: rotação leva o anel ao pé do celular`, eq(boxOf(ring(d), ['borderLeftWidth']), px([0, 782, 56, 28, 16])), boxOf(ring(d), ['borderLeftWidth']));
    check(`${name}: sem erro no console`, d.errors.length === 0, d.errors);

    const cel = loadDeck(Object.assign({}, CEL, extra));
    attempt(() => cel.serverSend(loadA));
    check(`${name}: celular: toque de 56`, ok(() => cel.el('deck-ring').style.width === '56px'), boxOf(ring(cel)));
    check(`${name}: celular em pé: anel no pé da prévia (28, acima dos 34 da área segura) e círculo na margem de 16`, eq(boxOf(ring(cel), ['borderLeftWidth']), px([0, 782, 56, 28, 16])), boxOf(ring(cel), ['borderLeftWidth']));
    const land = loadDeck(Object.assign({ w: 844, h: 390, screen: { width: 390, height: 844 }, safe: [0, 47, 21, 47] }, extra));
    attempt(() => land.serverSend({ event: 'loadProfile', id: 'p1', name: 'P1', rows: 5, cols: 8, keys: Array.from({ length: 40 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i })) }));
    check(`${name}: celular deitado: o anel começa depois do entalhe e o círculo fica na margem (55)`, eq(boxOf(ring(land), ['borderLeftWidth']), px([47, 343, 56, 26, 8])), boxOf(ring(land), ['borderLeftWidth']));
    check(`${name}: com pontinhos, o nome fica à direita deles`, ok(() => nameEl(land).classList.contains('is-beside') && eq(boxOf(nameEl(land)), px([454, 343, 335, 26]))), boxOf(nameEl(land)));
    const low = loadDeck(Object.assign({ w: 1024, h: 600, screen: { width: 1024, height: 600 } }, extra));
    attempt(() => low.serverSend(loadA));
    check(`${name}: tablet com altura <= 600: pé de 32`, eq(boxOf(ring(low)), px([0, 568, 88, 32])), boxOf(ring(low)));
    // antes do primeiro perfil (esqueleto do boot, sem conexão): o anel já está no pé, e sem nome
    const sk = loadDeck(Object.assign({ connect: false }, extra));
    check(`${name}: antes do primeiro perfil: anel no pé e sem nome`, ok(() => eq(boxOf(ring(sk)), px([0, 728, 88, 40])) && nameEl(sk).hasAttribute('hidden') && ring(sk).dataset.state === 'connecting'),
        attempt(() => [boxOf(ring(sk)), nameEl(sk).hasAttribute('hidden'), ring(sk).dataset.state]));
}
{
    const ipad = loadDeck({ legacy: true, noGrid: true, noFlexGap: true, standalone: true, envSupported: false });
    attempt(() => ipad.serverSend(loadA));
    check('iPad 2 pela Tela de Início: anel no pé de 40 e a grade termina nele', eq(boxOf(ipad.el('deck-ring')), px([0, 728, 88, 40])) && bottomOf(ipad, 26) === 728,
        [boxOf(ipad.el('deck-ring')), rectOf(ipad, 26)]);
    const rule = (sel) => { const m = new RegExp('(?:^|\\n)' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(css); return m ? m[1].replace(/\s+/g, ' ') : ''; };
    check('HUD sem a margem do canto', !/\.hardware-hud\s*\{[^}]*margin-left:\s*88px/.test(css));
    check('style.css: anel de 8 px com borda de 2, desenhado no ::after do botão', /width: 8px/.test(rule('.deck-ring::after')) && /height: 8px/.test(rule('.deck-ring::after')) &&
        /border: 2px solid currentColor/.test(rule('.deck-ring::after')) && /border-radius: 50%/.test(rule('.deck-ring::after')), rule('.deck-ring::after'));
    check('style.css: cor do anel pelo estado (conectado, reconectando, fora do ar)', /color: var\(--k-text-2\)/.test(rule('.deck-ring')) &&
        /color: var\(--k-alert\)/.test(rule('.deck-ring[data-state="connecting"],\n.deck-ring[data-state="offline"]')) && /color: var\(--k-alert-crit\)/.test(rule('body.is-offline .deck-ring[data-state="offline"]')),
        [rule('.deck-ring'), rule('body.is-offline .deck-ring[data-state="offline"]')]);
    check('style.css: o pontinho da página atual opaco, os outros a 40%', /opacity: 0\.4/.test(rule('.deck-dot')) && /opacity: 1/.test(rule('.deck-dot.is-current')), [rule('.deck-dot'), rule('.deck-dot.is-current')]);
    check('index.html: #deck-ring e #deck-profile-name no palco, depois do trilho e dos pontinhos, antes do overlay',
        /<button type="button" class="deck-ring" id="deck-ring" aria-label="Conexão e opções"[^>]*><\/button>/.test(indexHtml) &&
        indexHtml.indexOf('id="deck-dots"') < indexHtml.indexOf('id="deck-profile-name"') && indexHtml.indexOf('id="deck-profile-name"') < indexHtml.indexOf('id="deck-ring"') &&
        indexHtml.indexOf('id="deck-ring"') < indexHtml.indexOf('id="deck-overlay"'));
    check('app.js: pele v2, anel no connDot e a faixa posta no fim do relayout (pelo res da secção à mostra, no applyTrack)', /const DECK_SKIN = 'v2';/.test(appSrc) && /const connDot = \$\('deck-ring'\);/.test(appSrc) &&
        /applyTrack\(\);/.test(appGrab('relayout')) && /placeFootStrip\(cur\.res, lastLayout\.vp\);/.test(appGrab('applyTrack')) && !!appGrab('placeFootStrip'));
    check('app.js: sem o bloco do canto', !/updateCornerKey|showCorner|CORNER_HIDE_MS|cornerHideTimer|btnFullscreenCorner|key-corner|corner-hotzone|sheetOpen\(/.test(appSrc));
    check('app.js: o marcador // TELA CHEIA uma vez só (o deck-awake corta o trecho até ele)', appSrc.split('// TELA CHEIA').length === 2 && appSrc.indexOf('// TELA CHEIA') > appSrc.indexOf('// MANTER A TELA ACESA'));
}

// ---------------------------------------------------------------- regras estáticas
check('viewport-fit=cover',/<meta name="viewport" content="[^"]*viewport-fit=cover/.test(indexHtml));
check('manifest com orientação livre', JSON.parse(manifest).orientation === 'any');
check('sem lockLandscape', !/lockLandscape|screen\.orientation\.lock/.test(appSrc));
check('layout.js antes do carregador do deck', indexHtml.indexOf('src="layout.js') > 0 && indexHtml.indexOf('src="layout.js') < indexHtml.indexOf("'app.js?v="));
check('layout.js antes do manage.js', manageHtml.indexOf('src="layout.js') > 0 && manageHtml.indexOf('src="layout.js') < manageHtml.indexOf('src="manage.js'));
check('index.html: #safe-probe antes dos toasts', /<div id="safe-probe" aria-hidden="true"><\/div>/.test(indexHtml) && indexHtml.indexOf('id="safe-probe"') < indexHtml.indexOf('id="toast-container"'));
{
    const m = /#safe-probe\s*\{([^}]*)\}/.exec(css);
    const body = m ? m[1].replace(/\s+/g, ' ') : '';
    const sides = ['top', 'right', 'bottom', 'left'];
    const order = sides.every((s) => { const c = body.indexOf(`constant(safe-area-inset-${s})`); const e = body.indexOf(`env(safe-area-inset-${s}`); return c >= 0 && e > c; });
    check('style.css: #safe-probe fixa, invisível, sem toque e sem tamanho', /position: fixed/.test(body) && /visibility: hidden/.test(body) && /pointer-events: none/.test(body) && /width: 0/.test(body) && /height: 0/.test(body), body);
    check('style.css: #safe-probe com constant() antes de env() nos quatro lados', order, body);
}

console.log(`\n${total} verificações, ${fails} falha(s)`);
console.log(fails ? `${fails} falha(s)` : 'Tudo OK');
process.exit(fails ? 1 : 0);
