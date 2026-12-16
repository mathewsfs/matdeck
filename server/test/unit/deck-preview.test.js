// Deck no modo prévia (index.html?previa=1), o canvas do gerenciador (fase 4, Tarefa 3). O app.js de verdade, dentro de um
// iframe da mesma origem: sem WebSocket, sem fetch, sem ler nem gravar o localStorage (que é o do deck aberto no PC) e sem
// recarregar a página. Recebe documento, tema, página e áreas seguras por postMessage e devolve o layout que desenhou.
//  - boot sem rede: nenhum socket, nenhum fetch, nenhuma recarga e o storage intacto, mesmo depois de 15 s;
//  - desenha o que recebe (loadProfile) e devolve `layout` com a classe, a grade e um retângulo por bloco (sem `src`);
//  - recusa o que não é dela: outra origem, outra fonte, `reload`, `layoutDump` e `notify` do servidor;
//  - tema (deckConfig) e página por mensagem, sem tocar no storage; áreas seguras por mensagem;
//  - os vigias (checkLayoutHealth, reloadWhenServerUp, checkConnectionNow) e o NoSleep ficam quietos na prévia;
//  - faces (Tarefa 10): a loadFace passa; a mensagem `page` com { tipo: 'face', id } leva o deck à face e o layout devolvido é o dela
//    (com tipo e id); de volta ao Perfil, o layout é o do Perfil; face que não chegou ou id desconhecido não mudam nada;
//  - controle: sem ?previa=1, ou com ele mas sem pai (aberto direto), o deck é o normal;
//  - a pré-pintura do index.html não lê o localStorage na prévia e continua igual fora dela.
// Tudo nos dois bundles (app.js e app.legacy.js). Uso: node deck-preview.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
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
const appSrc = read('app.js');
const legacySrc = read('app.legacy.js');

// Hora local do relógio falso (o tema segue o relógio do aparelho)
const at = (h, m) => new Date(2026, 0, 5, h, m || 0, 0).getTime();
const temaOf = (deck) => deck.doc.documentElement.getAttribute('data-tema');
const last = (list) => (list.length ? list[list.length - 1] : null);
const layouts = (deck) => deck.posted().map((p) => p.m).filter((m) => m && m.type === 'layout');
const PV = (type, extra) => Object.assign({ matdeckPreview: 1, type }, extra);
const server = (msg) => PV('server', { msg });
// Variável de topo do deck por peek; erro (nome que ainda não existe) vira undefined e o check falha em vez de lançar
const pk = (deck, expr) => { try { return deck.peek(expr); } catch (e) { return undefined; } };
// Texto do nó da tecla (null se o nó não existe: o teste vira FAIL em vez de lançar)
const keyText = (deck, i) => { const el = deck.el('deck-key-' + i); return el ? el.textContent : null; };

// Perfil sintético 3x5 com 4 teclas com ação (índices 0, 1, 5 e 6)
const KEYS = [0, 1, 5, 6].map((i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i }));
const PROFILE = { event: 'loadProfile', id: 'pv', name: 'Prévia', rows: 3, cols: 5, keys: KEYS };
// Forma F (5x8 cheia) no celular deitado: o motor dá 3 páginas
const F = Array.from({ length: 40 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i }));
const PROFILE_F = { event: 'loadProfile', id: 'pf', name: 'F', rows: 5, cols: 8, keys: F };
const LAND = { w: 844, h: 390, screen: { width: 390, height: 844 }, safe: [0, 47, 21, 47] };

const START_STORAGE = { 'matdeck.tema': 'madrugada', 'matdeck.deckConfig': '{"perfilCelular":"em-fila"}', 'matdeck-awake': 'on', 'matdeck.font': 'l' };
const boot = (extra) => loadDeck(Object.assign({ search: '?previa=1', parent: true, storage: START_STORAGE, now: at(12) }, extra));

for (const [name, extra] of [['moderno', {}], ['legado', { legacy: true }]]) {
    const tag = `[${name}]`;

    // ------------------------------------------------------------ boot sem rede
    {
        const d = boot(extra);
        check(`${tag} boot sem rede: nenhum socket e nenhum fetch`, d.sockets.length === 0 && d.fetches.length === 0, { sockets: d.sockets.length, fetches: d.fetches.map((f) => f.url) });
        check(`${tag} boot sem rede: o app inteiro subiu, sem erro`, d.ctx.MATDECK_APP_BOOTED === true && d.errors.length === 0, d.errors);
        d.tick(15000);
        check(`${tag} boot sem rede: 15 s depois, nenhuma recarga, nenhum socket, nenhum fetch`, d.reloads === 0 && d.sockets.length === 0 && d.fetches.length === 0, { reloads: d.reloads, fetches: d.fetches.map((f) => f.url) });
        check(`${tag} boot sem rede: o localStorage fica como estava (nem leu a escolha, nem gravou a cópia)`, eq(d.storage, START_STORAGE), d.storage);
        check(`${tag} boot sem rede: o sessionStorage nem é tocado`, pk(d, 'sessionStorage.length') === 0);
        check(`${tag} boot sem rede: a primeira mensagem ao pai é o ready, no formato fixo`, eq(d.posted()[0] && d.posted()[0].m, { matdeckPreview: 1, type: 'ready' }), d.posted()[0]);
        check(`${tag} boot sem rede: o ready vai à origem da página`, d.posted()[0] && d.posted()[0].o === 'http://deck.test', d.posted()[0]);
        // O tema salvo no aparelho (madrugada), o deckConfig guardado (em-fila) e o "tela acesa" não valem aqui
        check(`${tag} boot sem rede: o tema do aparelho não vale (12h = dia, não a madrugada do storage)`, temaOf(d) === 'dia', temaOf(d));
        check(`${tag} boot sem rede: o deckConfig do storage não vale`, pk(d, 'deckConfig.perfilCelular') === 'por-linha');
        check(`${tag} boot sem rede: a fonte do aparelho não vale`, d.doc.documentElement.getAttribute('data-font') === null, d.doc.documentElement.getAttribute('data-font'));
        check(`${tag} boot sem rede: a prévia não pede a tela acesa`, pk(d, 'awakeWanted') === false);
        check(`${tag} boot sem rede: o véu de "sem conexão" não aparece`, pk(d, 'connectionState') === 'connected' && !d.doc.body.classList.contains('is-offline'), pk(d, 'connectionState'));
        check(`${tag} boot sem rede: nenhum layout vai ao pai antes do ready`, layouts(d).length === 0 || d.posted().findIndex((p) => p.m.type === 'ready') < d.posted().findIndex((p) => p.m.type === 'layout'));
    }

    // ------------------------------------------------------------ desenha o que recebe
    {
        const d = boot(extra);
        attempt(() => d.message(server(PROFILE)));
        check(`${tag} desenha: as 4 teclas aparecem, com o título`, [0, 1, 5, 6].every((i) => { const el = d.el('deck-key-' + i); return el && !el.hasAttribute('hidden') && /T\d/.test(el.textContent); }), d.keys().length);
        const lay = last(layouts(d));
        check(`${tag} desenha: a última mensagem ao pai é um layout`, !!lay && d.posted()[d.posted().length - 1].m.type === 'layout', d.posted().map((p) => p.m.type));
        check(`${tag} desenha: classe tablet-deitado e a grade com número positivo`, !!lay && lay.classe === 'tablet-deitado' && lay.grade.cw > 0 && lay.grade.ch > 0 && lay.grade.cols === 5 && lay.grade.rows === 3, lay && lay.grade);
        check(`${tag} desenha: a grade traz gap, ox e oy finitos`, !!lay && ['gap', 'ox', 'oy'].every((k) => Number.isFinite(lay.grade[k])), lay && lay.grade);
        const ids = lay ? Object.keys(lay.porId) : [];
        check(`${tag} desenha: porId com as 4 teclas, cada uma com x, y, larg e alt finitos`, !!lay && ['k0', 'k1', 'k5', 'k6'].every((id) => {
            const b = lay.porId[id];
            return b && ['x', 'y', 'larg', 'alt', 'c', 'r', 'w', 'h', 'pagina'].every((k) => Number.isFinite(b[k])) && b.larg > 0 && b.alt > 0;
        }), ids);
        check(`${tag} desenha: o bloco do porId bate com o retângulo que o deck pôs no nó`, !!lay && ['k0', 'k6'].every((id) => {
            const b = lay.porId[id], el = d.el('deck-key-' + id.slice(1));
            return b && el && el.style.left === b.x + 'px' && el.style.top === b.y + 'px' && el.style.width === b.larg + 'px' && el.style.height === b.alt + 'px';
        }));
        check(`${tag} desenha: o vp traz a janela, as áreas seguras e o resto são só números e textos`, !!lay && lay.vp.w === 1024 && lay.vp.h === 768 && eq(lay.vp.safe, { t: 0, r: 0, b: 0, l: 0 }) && Array.isArray(lay.paginas) && Array.isArray(lay.avisos), lay && lay.vp);
        const text = JSON.stringify(d.posted());
        check(`${tag} desenha: nada de undefined, NaN, [object nem src no que vai ao pai`, !/undefined|NaN|\[object/.test(text) && !/"src"/.test(text), text.slice(0, 300));
        check(`${tag} desenha: nenhum valor nulo onde devia haver número (NaN vira null no clone)`, !!lay && ['cw', 'ch', 'gap', 'ox', 'oy'].every((k) => typeof lay.grade[k] === 'number') && Object.keys(lay.porId).every((id) => ['x', 'y', 'larg', 'alt'].every((k) => typeof lay.porId[id][k] === 'number')));
        check(`${tag} desenha: sem rede nenhuma, mesmo depois de desenhar`, d.sockets.length === 0 && d.fetches.length === 0 && eq(d.storage, START_STORAGE));
        // updateKey, hardwareStats e profileList também passam
        attempt(() => d.message(server({ event: 'updateKey', keyIndex: 0, key: { title: 'Novo' } })));
        check(`${tag} desenha: updateKey muda a tecla`, /Novo/.test(keyText(d, 0)), keyText(d, 0));
        attempt(() => d.message(server({ event: 'profileList', current: 'pv', profiles: [{ id: 'pv', name: 'Prévia' }] })));
        check(`${tag} desenha: profileList passa`, pk(d, 'profileList.length') === 1);
        attempt(() => d.message(server({ event: 'hardwareStats', stats: { cpu: { usage: 10 } } })));
        check(`${tag} desenha: hardwareStats passa e não quebra`, d.errors.length === 0, d.errors);
    }

    // ------------------------------------------------------------ recusa o que não é dela
    {
        const d = boot(extra);
        attempt(() => d.message(server(PROFILE)));
        const before = { keys: d.keys().length, posted: d.posted().length, title: keyText(d, 0) };
        const other = { postMessage() {} };
        const CHANGE = server(Object.assign({}, PROFILE, { id: 'outro', rows: 2, cols: 2, keys: [{ index: 0, title: 'Intruso', actionId: 'a:x' }] }));
        attempt(() => d.message(CHANGE, { origin: 'http://outro.test' }));
        attempt(() => d.message(CHANGE, { source: other }));
        attempt(() => d.message(CHANGE, { source: d.win }));
        attempt(() => d.message(CHANGE, { source: null }));
        attempt(() => d.message(CHANGE, { origin: 'null' }));
        attempt(() => d.message(Object.assign({}, CHANGE, { matdeckPreview: 2 })));
        attempt(() => d.message({ type: 'server', msg: CHANGE.msg }));
        attempt(() => d.message(CHANGE.msg));
        check(`${tag} recusa: origem errada, fonte errada e sem a marca não mudam nada`, d.keys().length === before.keys && keyText(d, 0) === before.title && !/Intruso/.test(d.doc.body.textContent), d.keys().length);
        attempt(() => d.message(server({ event: 'reload', force: true })));
        attempt(() => d.message(server({ event: 'reload', version: '9.9.9' })));
        attempt(() => d.message(server({ event: 'layoutDump' })));
        attempt(() => d.message(server({ event: 'notify', title: 'oi', message: 'oi' })));
        attempt(() => d.message(server({ event: 'clientHello' })));
        attempt(() => d.tick(1000));
        check(`${tag} recusa: reload, layoutDump e notify do servidor são ignorados`, d.reloads === 0 && d.fetches.length === 0 && d.sockets.length === 0 && d.el('toast-container').children.length === 0, { reloads: d.reloads, fetches: d.fetches.length, toasts: d.el('toast-container').children.length });
        check(`${tag} recusa: nada novo foi ao pai`, d.posted().length === before.posted, d.posted().slice(before.posted).map((p) => p.m));
        // Lixo no lugar certo não derruba o deck
        for (const junk of [null, 'texto', 7, [], PV('server'), PV('server', { msg: null }), PV('server', { msg: 'x' }), PV('page', { n: 'abc' }), PV('safe', { safe: 'x' }), PV('safe', { safe: [1, 2] }), PV('safe', { safe: [NaN, -5, 'a', null] }), PV('desconhecido'), PV('adjust', { x: 1 })]) {
            attempt(() => d.message(junk));
        }
        check(`${tag} recusa: lixo com a marca certa não lança nem desenha`, d.errors.length === 0 && d.keys().length === before.keys, d.errors);
    }

    // ------------------------------------------------------------ tema e página por mensagem
    {
        const d = boot(extra);
        check(`${tag} tema: 12h abre no dia`, temaOf(d) === 'dia', temaOf(d));
        attempt(() => d.message(server({ event: 'deckConfig', perfilCelular: 'por-linha', tema: 'noite', temaHorarios: { dia: '06:00', noite: '18:00', madrugada: '00:00' } })));
        check(`${tag} tema: o deckConfig com tema fixo aplica o tema`, temaOf(d) === 'noite', temaOf(d));
        check(`${tag} tema: o storage continua igual (a cópia do deckConfig não é gravada)`, eq(d.storage, START_STORAGE), d.storage);
        attempt(() => d.message(server({ event: 'deckConfig', tema: 'madrugada' })));
        check(`${tag} tema: outro deckConfig troca de novo`, temaOf(d) === 'madrugada', temaOf(d));
        attempt(() => d.message(server({ event: 'deckConfig', tema: 'auto', temaHorarios: { dia: '06:00', noite: '18:00', madrugada: '00:00' } })));
        check(`${tag} tema: 'auto' volta ao relógio do aparelho (12h = dia)`, temaOf(d) === 'dia', temaOf(d));
        check(`${tag} tema: nunca gravou nada`, eq(d.storage, START_STORAGE) && d.sockets.length === 0 && d.fetches.length === 0);

        const p = boot(Object.assign({}, LAND, extra));
        attempt(() => p.message(server(PROFILE_F)));
        const lay = last(layouts(p));
        check(`${tag} página: o perfil em celular deitado tem 3 páginas`, !!lay && lay.classe === 'celular-deitado' && lay.paginas.length === 3, lay && lay.paginas);
        const track = () => p.el('deck-grid').style.left;
        check(`${tag} página: começa na página 0`, track() === '0px' && pk(p, 'currentPage') === 0, track());
        attempt(() => p.message(PV('page', { n: 1 })));
        check(`${tag} página: { type: 'page', n: 1 } move o trilho uma largura do palco`, track() === '-844px' && pk(p, 'currentPage') === 1, track());
        attempt(() => p.message(PV('page', { n: 2 })));
        check(`${tag} página: a página 2`, track() === '-1688px' && pk(p, 'currentPage') === 2, track());
        attempt(() => p.message(PV('page', { n: 99 })));
        check(`${tag} página: página além da última fica presa na última`, pk(p, 'currentPage') === 2, pk(p, 'currentPage'));
        attempt(() => p.message(PV('page', { n: -3 })));
        check(`${tag} página: página negativa fica na primeira`, pk(p, 'currentPage') === 0 && track() === '0px', track());
        check(`${tag} página: o storage e a rede continuam intactos`, eq(p.storage, START_STORAGE) && p.sockets.length === 0 && p.fetches.length === 0);
    }

    // ------------------------------------------------------------ faces na prévia (Tarefa 10 da fase 4)
    // O gerenciador edita a face no canvas: manda a loadFace (o que o servidor mandaria) e, para ver a face, a página { tipo: 'face', id }.
    // O layout devolvido é o da secção à mostra, com tipo e id, para a camada de alvos só alinhar com a face que está sendo editada
    {
        const { faceDocs } = require('../fixtures/faces-docs');
        const d = boot(extra);
        attempt(() => d.message(server(PROFILE)));
        const perfil0 = last(layouts(d));
        check(`${tag} faces: o layout do Perfil traz tipo 'perfil' e o id do perfil`, !!perfil0 && perfil0.tipo === 'perfil' && perfil0.id === 'pv', perfil0 && [perfil0.tipo, perfil0.id]);
        const docs = faceDocs();
        attempt(() => d.message(server(docs.tocando)));
        const rail = d.el('face-tocando');
        check(`${tag} faces: a loadFace passa e desenha os 8 blocos da Tocando no contêiner dela`, !!rail && rail.children.length === 8 && !rail.hasAttribute('hidden') && d.errors.length === 0, rail && rail.children.length);
        check(`${tag} faces: as outras faces não foram desenhadas`, d.el('face-mesa').children.length === 0 && d.el('face-sistema').children.length === 0);
        check(`${tag} faces: o Perfil continua à mostra e o layout devolvido ainda é o dele`, eq(pk(d, 'shown'), { tipo: 'perfil', id: 'pv', n: 0 }) && last(layouts(d)).tipo === 'perfil', pk(d, 'shown'));
        attempt(() => d.message(PV('page', { tipo: 'face', id: 'tocando', n: 0 })));
        check(`${tag} faces: { type: 'page', tipo: 'face', id } leva o deck à face`, eq(pk(d, 'shown'), { tipo: 'face', id: 'tocando', n: 0 }) && d.el('deck-grid').style.left === '1024px', [pk(d, 'shown'), d.el('deck-grid').style.left]);
        const lay = last(layouts(d));
        check(`${tag} faces: o layout seguinte é o da face (tipo, id, grade 5x7 e um bloco por uid)`, !!lay && lay.tipo === 'face' && lay.id === 'tocando' && lay.classe === 'tablet-deitado' && lay.grade.cols === 7 && lay.grade.rows === 5
            && ['capa', 'prev', 'pause', 'next', 'hora', 'ctx', 'faixa', 'vol'].every((u) => lay.porId[u] && lay.porId[u].larg > 0 && lay.porId[u].alt > 0), lay && [lay.tipo, lay.id, lay.grade, Object.keys(lay.porId)]);
        const node = d.el('face-tocando-capa'), box = lay && lay.porId.capa;
        check(`${tag} faces: o retângulo do bloco no layout bate com o nó desenhado`, !!node && !!box && node.style.left === (box.pagina * 1024 + box.x) + 'px' && node.style.top === box.y + 'px' && node.style.width === box.larg + 'px' && node.style.height === box.alt + 'px', [node && node.style.left, box]);
        check(`${tag} faces: o layout da face não vaza o src dos blocos nem valor nulo`, !/undefined|NaN|\[object/.test(JSON.stringify(lay)) && !/"src"/.test(JSON.stringify(lay)));
        // O documento editado chega de novo: a geometria nova vai ao pai com a face ainda à mostra
        const moved = faceDocs().tocando;
        const pause = moved.keys.find((k) => k.uid === 'pause');
        const from = pause.index;
        moved.keys[from] = { index: from, title: '' };
        moved.keys[from - 1] = Object.assign({}, pause, { index: from - 1, title: 'Play' });
        attempt(() => d.message(server(moved)));
        const lay2 = last(layouts(d));
        check(`${tag} faces: a face editada (bloco movido uma célula) devolve o layout novo, ainda da face`, !!lay2 && lay2.tipo === 'face' && lay2.id === 'tocando' && lay.porId.pause && lay2.porId.pause && lay2.porId.pause.c === lay.porId.pause.c - 1, [lay && lay.porId.pause, lay2 && lay2.porId.pause]);
        check(`${tag} faces: a face continua à mostra depois da loadFace`, eq(pk(d, 'shown'), { tipo: 'face', id: 'tocando', n: 0 }), pk(d, 'shown'));
        // De volta ao Perfil
        attempt(() => d.message(PV('page', { n: 0 })));
        const back = last(layouts(d));
        check(`${tag} faces: { type: 'page', n: 0 } volta ao Perfil, e o layout devolvido é o dele`, eq(pk(d, 'shown'), { tipo: 'perfil', id: 'pv', n: 0 }) && !!back && back.tipo === 'perfil' && back.id === 'pv' && back.grade.cols === 5 && d.el('deck-grid').style.left === '0px', [pk(d, 'shown'), back && [back.tipo, back.grade]]);
        // O que não vale não muda nada
        const n0 = layouts(d).length;
        attempt(() => d.message(PV('page', { tipo: 'face', id: 'mesa', n: 0 })));
        check(`${tag} faces: face que não chegou (Mesa) fica ignorada: o Perfil segue à mostra`, eq(pk(d, 'shown'), { tipo: 'perfil', id: 'pv', n: 0 }), pk(d, 'shown'));
        for (const junk of [PV('page', { tipo: 'face', id: 'xyz' }), PV('page', { tipo: 'face', id: 7 }), PV('page', { tipo: 'face' }), PV('page', { tipo: 'perfil', id: 'outro', n: 0 }), PV('page', { tipo: 'face', id: '__proto__' }), PV('page', { tipo: 'face', id: 'constructor' })]) attempt(() => d.message(junk));
        check(`${tag} faces: id desconhecido ou malformado não muda nada, não lança`, eq(pk(d, 'shown'), { tipo: 'perfil', id: 'pv', n: 0 }) && d.errors.length === 0, [pk(d, 'shown'), d.errors]);
        attempt(() => d.message(server(Object.assign({}, docs.sistema, { id: 'perfil-x' }))));
        attempt(() => d.message(server({ event: 'loadFace', id: 'tocando', keys: 'x' })));
        check(`${tag} faces: loadFace de id fora das faces ou sem teclas é ignorada pelo deck`, d.el('face-sistema').children.length === 0 && d.errors.length === 0, d.errors);
        check(`${tag} faces: nada novo no storage nem na rede`, eq(d.storage, START_STORAGE) && d.sockets.length === 0 && d.fetches.length === 0 && d.reloads === 0, d.storage);
        // Segunda face: a Mesa, e a página volta ao Perfil sem sobrar a Tocando
        attempt(() => d.message(server(docs.mesa)));
        attempt(() => d.message(PV('page', { tipo: 'face', id: 'mesa', n: 0 })));
        const mesa = last(layouts(d));
        check(`${tag} faces: a Mesa à mostra devolve o layout dela (grade 4x6, o bloco hora com 4x2)`, !!mesa && mesa.tipo === 'face' && mesa.id === 'mesa' && mesa.grade.cols === 6 && mesa.grade.rows === 4 && mesa.porId.hora && mesa.porId.hora.w === 4 && mesa.porId.hora.h === 2, mesa && [mesa.tipo, mesa.id, mesa.grade]);
    }

    // ------------------------------------------------------------ ajuste por classe das faces (Tarefa 13 da fase 4)
    // O gerenciador manda { type: 'adjust', ajustes } com o ajuste de todas as classes da face que ele edita: o deck da prévia o usa no lugar do
    // `ajuste` da loadFace (o mesmo caminho do motor, só o valor troca) e devolve o layout novo. null volta ao da loadFace; lixo é ignorado
    {
        const { faceDocs } = require('../fixtures/faces-docs');
        const PHONE = { w: 393, h: 852, screen: { width: 393, height: 852 }, safe: [59, 0, 34, 0] };
        const AJ = { 'celular-empe': { blocos: { prev: { c: 0, r: 0, w: 1, h: 1, pagina: 0 } } } };
        const d = boot(Object.assign({}, PHONE, extra));
        attempt(() => d.message(server(faceDocs().tocando)));
        attempt(() => d.message(PV('page', { tipo: 'face', id: 'tocando', n: 0 })));
        const auto = last(layouts(d));
        check(`${tag} ajuste: o celular em pé mostra a Tocando no automático (a Anterior fora do canto de cima)`, !!auto && auto.tipo === 'face' && auto.classe === 'celular-empe' && !!auto.porId.prev && !(auto.porId.prev.c === 0 && auto.porId.prev.r === 0), auto && [auto.classe, auto.porId.prev]);
        const n0 = layouts(d).length;
        attempt(() => d.message(PV('adjust', { ajustes: AJ })));
        const ajd = last(layouts(d));
        check(`${tag} ajuste: { type: 'adjust', ajustes } devolve o layout novo, com o bloco ajustado onde o dono o pôs`, layouts(d).length > n0 && !!ajd && ajd.tipo === 'face' && ajd.id === 'tocando' && ajd.porId.prev.c === 0 && ajd.porId.prev.r === 0 && ajd.porId.prev.w === 1 && ajd.porId.prev.h === 1, ajd && ajd.porId.prev);
        check(`${tag} ajuste: o que mudou de lugar foi só quem cedeu (a capa perde uma linha) e o bloco ajustado muda de lugar`, !!ajd && ajd.porId.capa.h === auto.porId.capa.h - 1 && Object.keys(ajd.porId).join() === Object.keys(auto.porId).join(), ajd && [ajd.porId.capa, auto.porId.capa]);
        check(`${tag} ajuste: o valor vai para previewAdjust e o documento da loadFace não muda`, eq(pk(d, 'previewAdjust'), AJ) && pk(d, 'faceDocs.tocando.msg.ajuste') === undefined, [pk(d, 'previewAdjust'), pk(d, 'faceDocs.tocando.msg.ajuste')]);
        const nAgain = layouts(d).length;
        attempt(() => d.message(PV('adjust', { ajustes: JSON.parse(JSON.stringify(AJ)) })));
        check(`${tag} ajuste: o mesmo ajuste de novo não refaz o layout à toa`, layouts(d).length === nAgain, [layouts(d).length, nAgain]);
        attempt(() => d.message(PV('adjust', { ajustes: {} })));
        const back = last(layouts(d));
        check(`${tag} ajuste: ajustes vazio volta ao automático (o layout é o de antes)`, !!back && eq(back.porId, auto.porId), back && back.porId.prev);
        for (const junk of [PV('adjust', { ajustes: 'x' }), PV('adjust', { ajustes: [1, 2] }), PV('adjust', { ajustes: 7 }), PV('adjust')]) attempt(() => d.message(junk));
        check(`${tag} ajuste: valor que não é objeto é ignorado (o ajuste de antes fica) e não lança`, eq(pk(d, 'previewAdjust'), {}) && d.errors.length === 0, [pk(d, 'previewAdjust'), d.errors]);
        // Sem a mensagem, vale o `ajuste` que vem na loadFace (o caminho do deck pareado)
        const own = faceDocs().tocando;
        own.ajuste = AJ;
        const o = boot(Object.assign({}, PHONE, extra));
        attempt(() => o.message(server(own)));
        attempt(() => o.message(PV('page', { tipo: 'face', id: 'tocando', n: 0 })));
        check(`${tag} ajuste: sem a mensagem o deck usa o ajuste da própria loadFace`, !!last(layouts(o)) && last(layouts(o)).porId.prev.c === 0 && last(layouts(o)).porId.prev.r === 0 && pk(o, 'previewAdjust') === null, last(layouts(o)) && last(layouts(o)).porId.prev);
        attempt(() => o.message(PV('adjust', { ajustes: {} })));
        check(`${tag} ajuste: a mensagem manda mais que a loadFace (ajustes vazio tira o ajuste dela)`, eq(last(layouts(o)).porId, auto.porId), last(layouts(o)).porId.prev);
        attempt(() => o.message(PV('adjust', { ajustes: null })));
        check(`${tag} ajuste: ajustes null devolve ao da loadFace`, last(layouts(o)).porId.prev.c === 0 && last(layouts(o)).porId.prev.r === 0 && pk(o, 'previewAdjust') === null, last(layouts(o)).porId.prev);
        check(`${tag} ajuste: storage, rede e recarga intactos`, eq(d.storage, START_STORAGE) && d.sockets.length === 0 && d.fetches.length === 0 && d.reloads === 0 && eq(o.storage, START_STORAGE), d.storage);
        // Fora da prévia a mensagem não existe: o deck pareado só usa o ajuste da loadFace
        const normal = loadDeck(Object.assign({ storage: START_STORAGE, now: at(12) }, PHONE, extra));
        attempt(() => normal.serverSend(faceDocs().tocando));
        const before = pk(normal, 'faceLayouts.tocando && faceLayouts.tocando.porId.prev');
        attempt(() => normal.message(PV('adjust', { ajustes: AJ })));
        check(`${tag} ajuste: controle: o deck normal não escuta a mensagem (previewAdjust fica null e o layout não muda)`, pk(normal, 'previewAdjust') === null && !!before && eq(pk(normal, 'faceLayouts.tocando.porId.prev'), before), [pk(normal, 'previewAdjust'), before]);
        attempt(() => normal.peek('previewAdjust = ' + JSON.stringify(AJ)));
        attempt(() => normal.message(PV('relayout')));
        check(`${tag} ajuste: controle: mesmo com previewAdjust à força, fora da prévia o motor das faces só lê o ajuste da loadFace`, eq(pk(normal, 'faceLayouts.tocando.porId.prev'), before), pk(normal, 'faceLayouts.tocando.porId.prev'));
        attempt(() => normal.peek('previewAdjust = null'));
        const withOwn = loadDeck(Object.assign({ storage: START_STORAGE, now: at(12) }, PHONE, extra));
        attempt(() => withOwn.serverSend(own));
        check(`${tag} ajuste: controle: o deck normal segue usando o ajuste da loadFace`, pk(withOwn, 'faceLayouts.tocando.porId.prev.c') === 0 && pk(withOwn, 'faceLayouts.tocando.porId.prev.r') === 0, pk(withOwn, 'faceLayouts.tocando.porId.prev'));
    }

    // ------------------------------------------------------------ o piso de altura é do frame, não do monitor
    // Dentro do iframe, `screen` é o monitor do gerenciador: o piso de 40% do lado menor dele (432 px num 1080p, 864 num
    // 4K) engoliria o celular deitado (390 de altura) e o celular baixo. Na prévia o piso é o fixo de 200 px
    {
        const MON = { screen: { width: 1920, height: 1080 } };
        const d = boot(Object.assign({}, MON, extra));
        attempt(() => d.message(server(PROFILE)));
        check(`${tag} frame: no monitor 1920x1080 o frame de 1024x768 é tablet-deitado`, last(layouts(d)).classe === 'tablet-deitado', last(layouts(d)).classe);
        check(`${tag} frame: --app-h acompanha o frame (768)`, pk(d, 'viewportApplied') === 768, pk(d, 'viewportApplied'));
        attempt(() => d.resize(844, 390, [0, 47, 21, 47]));
        attempt(() => d.tick(5000));
        check(`${tag} frame: o frame encolhido para o celular deitado (390 de altura) vira --app-h 390, mesmo sob o piso do monitor`, pk(d, 'viewportApplied') === 390, pk(d, 'viewportApplied'));
        // O próprio resize pede o relayout: sem tocar no documento, o gerenciador tem de receber a classe nova
        const afterResize = last(layouts(d));
        check(`${tag} frame: o resize sozinho leva ao pai o layout celular-deitado, não o tablet-deitado velho`, !!afterResize && afterResize.classe === 'celular-deitado' && afterResize.vp.h === 390, afterResize && { classe: afterResize.classe, vp: afterResize.vp });
        attempt(() => d.message(server(Object.assign({}, PROFILE, { id: 'pv2' }))));
        attempt(() => d.message(PV('relayout')));
        const lay = last(layouts(d));
        check(`${tag} frame: com outro documento e o relayout forçado continua celular-deitado`, !!lay && lay.classe === 'celular-deitado' && lay.vp.h === 390, lay && { classe: lay.classe, vp: lay.vp });
        check(`${tag} frame: o palco de 390 de altura não é tratado como achatado`, pk(d, 'stageViewport()') !== null && pk(d, 'lastLayout.low') === false, pk(d, 'lastLayout.low'));
        // Celular baixo (altura < 276): ainda acima do piso fixo de 200
        attempt(() => d.resize(844, 260, [0, 0, 0, 0]));
        attempt(() => d.tick(5000));
        attempt(() => d.message(PV('relayout')));
        check(`${tag} frame: o celular baixo (260 de altura) também segue o frame`, pk(d, 'viewportApplied') === 260 && last(layouts(d)).vp.h === 260, { applied: pk(d, 'viewportApplied'), vp: last(layouts(d)).vp });
        // Volta a tablet: o layout acompanha
        attempt(() => d.resize(1024, 768, [0, 0, 0, 0]));
        attempt(() => d.tick(5000));
        attempt(() => d.message(PV('relayout')));
        check(`${tag} frame: de volta a 1024x768 o layout volta a tablet-deitado`, last(layouts(d)).classe === 'tablet-deitado' && pk(d, 'viewportApplied') === 768, last(layouts(d)).classe);
        // Num monitor 4K a 100% (piso de 864 pelo screen) o frame de 768 também seria "achatado"
        const k = boot(Object.assign({ screen: { width: 3840, height: 2160 } }, extra));
        attempt(() => k.message(server(PROFILE)));
        check(`${tag} frame: num monitor 4K o frame de 1024x768 continua sendo layout bom, não palco achatado`, pk(k, 'lastLayout.low') === false && last(layouts(k)).classe === 'tablet-deitado', pk(k, 'lastLayout.low'));
        // Controle: fora da prévia o piso continua sendo o da tela do aparelho (o iPad 2 acordando com innerHeight quase zero)
        const normal = loadDeck(Object.assign({ screen: { width: 3840, height: 2160 }, storage: START_STORAGE, now: at(12) }, extra));
        check(`${tag} frame: controle: fora da prévia o piso é 40% da tela (864 no 4K: o palco de 768 é achatado)`, pk(normal, 'stageViewport()') === null && pk(normal, 'PREVIEW') === false);
        check(`${tag} frame: o storage e a rede continuam intactos`, eq(d.storage, START_STORAGE) && d.sockets.length === 0 && d.fetches.length === 0);
    }

    // ------------------------------------------------------------ áreas seguras e relayout por mensagem
    {
        const d = boot(extra);
        attempt(() => d.message(server(PROFILE)));
        check(`${tag} seguras: sem a mensagem, vp.safe é o da janela (zero)`, eq(last(layouts(d)).vp.safe, { t: 0, r: 0, b: 0, l: 0 }), last(layouts(d)).vp.safe);
        const h0 = last(layouts(d)).grade.ch;
        attempt(() => d.message(PV('safe', { safe: [20, 0, 0, 0] })));
        const lay = last(layouts(d));
        check(`${tag} seguras: { type: 'safe', safe: [20,0,0,0] } resulta num layout com vp.safe.t === 20`, !!lay && lay.vp.safe.t === 20 && lay.vp.safe.r === 0 && lay.vp.safe.b === 0 && lay.vp.safe.l === 0, lay && lay.vp);
        check(`${tag} seguras: a grade desce com a margem de cima (o oy cresce, a célula não passa do que cabe)`, !!lay && lay.grade.oy >= 20 && lay.grade.ch <= h0, [lay && lay.grade, h0]);
        attempt(() => d.message(PV('safe', { safe: [0, 47, 21, 47] })));
        check(`${tag} seguras: as quatro bordas vêm na ordem topo, direita, baixo, esquerda`, eq(last(layouts(d)).vp.safe, { t: 0, r: 47, b: 21, l: 47 }), last(layouts(d)).vp.safe);
        attempt(() => d.message(PV('safe', { safe: [NaN, -4, 'x', 9.6] })));
        check(`${tag} seguras: valor inválido vira 0 e fracionário arredonda`, eq(last(layouts(d)).vp.safe, { t: 0, r: 0, b: 0, l: 10 }), last(layouts(d)).vp.safe);
        const n = layouts(d).length;
        attempt(() => d.message(PV('relayout')));
        check(`${tag} relayout: { type: 'relayout' } força um layout novo`, layouts(d).length === n + 1, [layouts(d).length, n]);
        check(`${tag} seguras: o storage e a rede continuam intactos`, eq(d.storage, START_STORAGE) && d.sockets.length === 0 && d.fetches.length === 0);
    }

    // ------------------------------------------------------------ vigias quietos
    {
        const d = boot(extra);
        attempt(() => d.message(server(PROFILE)));
        // Tecla com 10 px de altura numa janela de 768: o vigia de layout quebrado acusaria e recarregaria
        d.keys()[0].style.height = '10px';
        attempt(() => d.ctx.checkLayoutHealth());
        check(`${tag} vigias: o vigia de layout nem conta a tecla baixa (nenhuma leitura ruim)`, pk(d, 'layoutStrikes') === 0, pk(d, 'layoutStrikes'));
        for (let i = 0; i < 3; i++) attempt(() => d.ctx.checkLayoutHealth());
        check(`${tag} vigias: layout "quebrado" não recarrega nem consulta o servidor`, d.reloads === 0 && d.fetches.length === 0, { reloads: d.reloads, fetches: d.fetches.map((f) => f.url) });
        // A promessa se resolve dentro do contexto (o peek drena as microtarefas): a resposta fica numa variável global
        pk(d, "globalThis.__rw = 'pendente'; reloadWhenServerUp().then(function (v) { globalThis.__rw = v; }); 0");
        const r = pk(d, 'globalThis.__rw');
        check(`${tag} vigias: reloadWhenServerUp devolve falso sem tocar na rede nem recarregar`, r === false && d.reloads === 0 && d.fetches.length === 0, { r, fetches: d.fetches.length });
        attempt(() => d.ctx.checkConnectionNow());
        check(`${tag} vigias: checkConnectionNow não consulta o servidor nem abre sessão`, d.fetches.length === 0 && d.sockets.length === 0, d.fetches.map((f) => f.url));
        d.tick(60000);
        check(`${tag} vigias: um minuto depois, nada de rede, recarga ou storage`, d.fetches.length === 0 && d.sockets.length === 0 && d.reloads === 0 && eq(d.storage, START_STORAGE) && d.errors.length === 0, { fetches: d.fetches.length, errors: d.errors });
    }

    // ------------------------------------------------------------ controle: sem prévia, o deck é o normal
    {
        const normal = loadDeck(Object.assign({ storage: START_STORAGE, now: at(12) }, extra));
        check(`${tag} controle: sem ?previa=1 há 1 socket e o /api/session é buscado`, normal.sockets.length === 1 && normal.fetches.some((f) => f.path === '/api/session'), { sockets: normal.sockets.length, fetches: normal.fetches.map((f) => f.path) });
        check(`${tag} controle: o deck normal lê o tema do aparelho e não manda postMessage`, temaOf(normal) === 'madrugada' && normal.posted().length === 0, temaOf(normal));
        attempt(() => normal.message(server(PROFILE)));
        check(`${tag} controle: o deck normal ignora mensagem de prévia (continua no esqueleto)`, normal.keys().length === 15 && /deck-key-skeleton/.test(normal.keys()[0].className) && normal.posted().length === 0, normal.keys().length);
        const direct = loadDeck(Object.assign({ search: '?previa=1', storage: START_STORAGE, now: at(12) }, extra));
        check(`${tag} controle: ?previa=1 sem pai (aberto direto) é o deck normal, com 1 socket`, direct.sockets.length === 1 && direct.fetches.some((f) => f.path === '/api/session') && pk(direct, 'PREVIEW') === false, { sockets: direct.sockets.length });
        check(`${tag} controle: aberto direto, ele lê o storage e não manda ready`, temaOf(direct) === 'madrugada' && direct.posted().length === 0, temaOf(direct));
        // O vigia de layout quebrado do deck normal continua agindo (a guarda da prévia não o desligou)
        normal.serverSend({ event: 'loadProfile', id: 'n1', name: 'N', rows: 3, cols: 5, keys: KEYS });
        normal.keys()[0].style.height = '10px';
        const status0 = normal.fetches.filter((f) => f.path === '/api/status').length;
        for (let i = 0; i < 2; i++) attempt(() => normal.ctx.checkLayoutHealth());
        check(`${tag} controle: o vigia do deck normal ainda consulta o servidor antes de recarregar`, normal.fetches.filter((f) => f.path === '/api/status').length > status0, normal.fetches.map((f) => f.path));
        const status1 = normal.fetches.filter((f) => f.path === '/api/status').length;
        attempt(() => normal.ctx.checkConnectionNow());
        check(`${tag} controle: o deck normal conectado confere o /api/status ao voltar ao primeiro plano`, normal.fetches.filter((f) => f.path === '/api/status').length > status1, normal.fetches.map((f) => f.path));
    }
}

// ---------------------------------------------------------------- fontes: o que o texto do app precisa ter
check('app.js: PREVIEW pede ?previa=1 e um pai (aberto direto, o ?previa=1 é ignorado)', /const PREVIEW = [^;\n]*previa=1[^;\n]*window\.parent !== window;/.test(appSrc));
check('app.js: o deckConfig continua lido na linha de sempre (o deck-hello e o deck-theme dependem dela)', appSrc.includes("let deckConfig = sanitizeDeckConfig(storageGet('matdeck.deckConfig'));"));
check('app.js: o fim do arquivo escolhe entre prévia e sessão', /if \(PREVIEW\) startPreview\(\); else startSession\(\);\s*\nwindow\.MATDECK_APP_BOOTED = true;/.test(appSrc));
check('app.js: onPreviewMessage confere origem, fonte e a marca', /ev\.origin !== location\.origin|ev\.origin === location\.origin/.test(appSrc) && /ev\.source !== window\.parent|ev\.source === window\.parent/.test(appSrc) && /matdeckPreview/.test(appSrc));
check('app.js: a mensagem adjust só existe no modo prévia (o case fica no onPreviewMessage, que só a prévia registra) e o motor das faces lê o previewAdjust só em PREVIEW', /case 'adjust'/.test(appSrc) && /PREVIEW && previewAdjust/.test(appSrc) && appSrc.indexOf("case 'adjust'") > appSrc.indexOf('function onPreviewMessage'));
check('app.js: PREVIEW_EVENTS é a lista fixa de seis eventos (a loadFace entra na Tarefa 10)', /PREVIEW_EVENTS = \['loadProfile', 'loadFace', 'updateKey', 'hardwareStats', 'profileList', 'deckConfig'\]/.test(appSrc));
check('app.legacy.js regenerado com o modo prévia', /PREVIEW/.test(legacySrc) && /startPreview/.test(legacySrc) && /onPreviewMessage/.test(legacySrc));
check('o postMessage da prévia vai sempre à origem da página, nunca "*"', !/postMessage\([^;]*['"]\*['"]\)/.test(appSrc) && /window\.parent\.postMessage\([^;]*, location\.origin\)/.test(appSrc));

// ---------------------------------------------------------------- pré-pintura do index.html
{
    const head = indexHtml.slice(0, indexHtml.indexOf('</head>'));
    const inline = /<script>([\s\S]*?)<\/script>/.exec(head);
    const src = inline ? inline[1] : '';
    const script = attempt(() => new vm.Script(src, { filename: 'index.html#pre-pintura' }));
    // Roda a pré-pintura com um localStorage que anota o que lê e o que grava. search/parent: a janela do teste
    function prepaint({ search, parent, storage }) {
        const attrs = {};
        const log = { reads: [], writes: [] };
        const root = { setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: (k) => (k in attrs ? attrs[k] : null), removeAttribute: (k) => { delete attrs[k]; } };
        const sandbox = {
            document: { documentElement: root },
            location: { search },
            localStorage: {
                getItem: (k) => { log.reads.push(k); return Object.prototype.hasOwnProperty.call(storage, k) ? storage[k] : null; },
                setItem: (k) => { log.writes.push(k); },
                removeItem: (k) => { log.writes.push(k); }
            }
        };
        const ctx = vm.createContext(sandbox);
        vm.runInContext(`globalThis.window = globalThis; globalThis.parent = ${parent ? '{}' : 'globalThis'};
            (function (m) { class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(2026, 0, 5, 12, 0, 0); } } globalThis.Date = FakeDate; })()`, ctx);
        const ran = script.error ? script : attempt(() => { script.runInContext(ctx); });
        return { attrs, log, error: ran && ran.error };
    }
    const stored = { 'matdeck.tema': 'madrugada', 'matdeck.font': 'l', 'matdeck.deckConfig': '{"tema":"noite"}' };
    const pv = prepaint({ search: '?previa=1', parent: true, storage: stored });
    check('pré-pintura: na prévia (com pai) não lê nem grava o localStorage', pv.log.reads.length === 0 && pv.log.writes.length === 0 && !pv.error, pv);
    check('pré-pintura: na prévia fica no tema padrão pelo relógio (12h = dia) e sem fonte do aparelho', pv.attrs['data-tema'] === 'dia' && pv.attrs['data-font'] === undefined, pv.attrs);
    const pv2 = prepaint({ search: '?x=1&previa=1&y=2', parent: true, storage: stored });
    check('pré-pintura: previa=1 no meio da query também vale', pv2.log.reads.length === 0 && pv2.attrs['data-tema'] === 'dia', pv2);
    const no = prepaint({ search: '', parent: false, storage: stored });
    check('pré-pintura: fora da prévia lê o storage como sempre (tema do aparelho e fonte)', no.attrs['data-tema'] === 'madrugada' && no.attrs['data-font'] === 'l' && no.log.reads.length > 0 && !no.error, no);
    const direct = prepaint({ search: '?previa=1', parent: false, storage: stored });
    check('pré-pintura: ?previa=1 sem pai (aberto direto) é o deck normal e lê o storage', direct.attrs['data-tema'] === 'madrugada' && direct.log.reads.length > 0, direct);
    const other = prepaint({ search: '?previa=10', parent: true, storage: stored });
    check('pré-pintura: previa=10 não é previa=1', other.attrs['data-tema'] === 'madrugada', other);
    // Sem location (o vm do deck-theme.test.js) a pré-pintura não lança
    const sandbox2 = { document: { documentElement: { setAttribute() {}, getAttribute() { return null; }, removeAttribute() {} } }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
    const ctx2 = vm.createContext(sandbox2);
    vm.runInContext('globalThis.window = globalThis;', ctx2);
    check('pré-pintura: sem window.location (vm sem navegador) não lança', !(attempt(() => { script.runInContext(ctx2); }) || {}).error);
}

console.log(fails ? `\n${fails} check(s) falharam de ${total}` : `\nTodos os checks passaram (${total} verificações)`);
process.exit(fails ? 1 : 0);
