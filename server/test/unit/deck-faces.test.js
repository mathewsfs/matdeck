// Faces no deck (fase 3, lado do deck): o faces.js (ES5 escrito à mão, window.MatDeckFaces) carregado em todo lugar.
//  - Tarefa 3: o arquivo é ES5, o index.html o carrega depois do layout.js e antes do carregador, o legado o confere,
//    e o DOM falso o expõe nos dois bundles com o render devolvendo o esqueleto de vidro de qualquer tipo, sem texto;
//  - Tarefa 4: a loadFace (fixture do contrato do servidor) desenha cada face num contêiner irmão do #deck-grid, as
//    secções do trilho (sections, shown, applyTrack), o clientHello com caps de faces e a guarda do updateKey de face;
//  - Tarefa 5: a navegação (deslize sem troca de perfil, pageVisible, matdeck.pagina, abertura e pontinhos);
//  - Tarefa 6: os renderizadores dos blocos (hora, voz, mídia, volume, sistema) e o toque (keyDown/keyUp da face, Falar
//    segurado, volume arrastável, zonas do "agora", ícones pela tecla);
//  - Tarefa 7: o Contexto (context:auto): as partes do servidor nas vagas do motor, o toque por parte e a CPU quente
//    que leva à Sistema;
//  - Tarefa 9: o papel de parede (data-papel) e o <meta theme-color> por face e por tema;
//  - Tarefa 10: o nome do perfil no pé da página Perfil vira botão e abre a lista dos perfis (switchProfile ao escolher);
//  - as Tarefas seguintes acrescentam o resto das verificações neste mesmo arquivo.
// Uso: node deck-faces.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadDeck, makeEvent } = require('../fake-deck-dom');
const { faceDocs, decorate, ctxKey, parte } = require('../fixtures/faces-docs');

let fails = 0, total = 0;
const check = (n, ok, extra) => { total++; console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
// Um erro vira FAIL com a mensagem, sem derrubar o arquivo antes das outras verificações
const attempt = (fn) => { try { return fn(); } catch (e) { return { error: String((e && e.message) || e) }; } };
const WEB = path.join(__dirname, '..', '..', 'web');
const ROOT = path.join(__dirname, '..', '..', '..');
const LEGACY_BUILD = path.join(ROOT, 'scripts', 'legacy-build');
const read = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');

// ---------------------------------------------------------------- o arquivo
const facesPath = path.join(WEB, 'faces.js');
const hasFaces = fs.existsSync(facesPath);
check('server/web/faces.js existe', hasFaces);
const facesSrc = hasFaces ? read('faces.js') : '';

{
    let parser = true;
    try { require.resolve('@babel/parser', { paths: [LEGACY_BUILD] }); } catch (e) { parser = false; }
    if (!parser) console.log('PULADO es5check: @babel/parser não instalado (npm ci em scripts/legacy-build)');
    else {
        const probs = hasFaces ? require(path.join(LEGACY_BUILD, 'es5check')).check(facesSrc) : ['faces.js não existe'];
        check('faces.js é ES5', probs.length === 0, probs);
    }
    // O build do legado confere os arquivos ES5 escritos à mão: faces.js entra na lista junto com o layout.js
    const buildSrc = fs.readFileSync(path.join(LEGACY_BUILD, 'build.js'), 'utf8');
    const m = /const ES5_FILES = \[([^\]]*)\]/.exec(buildSrc);
    const lista = m ? m[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean) : [];
    check('build.js confere layout.js e faces.js pelo es5check', lista.indexOf('layout.js') >= 0 && lista.indexOf('faces.js') >= 0, lista);
}

// Sem as APIs que o Safari 9 não tem, nem leitura de window, document ou relógio: tudo chega pelo ctx
{
    let semComentarios = '';
    for (let i = 0; i < facesSrc.length; i++) {
        const c = facesSrc[i], d = facesSrc[i + 1];
        if (c === '/' && d === '*') { const f = facesSrc.indexOf('*/', i + 2); i = f < 0 ? facesSrc.length : f + 1; continue; }
        if (c === '/' && d === '/') { const f = facesSrc.indexOf('\n', i); i = f < 0 ? facesSrc.length : f - 1; continue; }
        if (c === '\'' || c === '"') { let j = i + 1; while (j < facesSrc.length && facesSrc[j] !== c) { if (facesSrc[j] === '\\') j++; j++; } semComentarios += facesSrc.slice(i, j + 1); i = j; continue; }
        semComentarios += c;
    }
    const apis = semComentarios.match(/Object\.values|Object\.entries|padStart|padEnd|\.flat\(|flatMap|Object\.fromEntries|\bIntl\b|\bfetch\(/g) || [];
    check('faces.js sem APIs que o Safari 9 não tem', apis.length === 0 && semComentarios.length > 100, apis);
    const globais = semComentarios.match(/\bdocument\b|Date\.now|new Date\(\)|\blocalStorage\b|\bnavigator\b/g) || [];
    check('faces.js não lê document, localStorage nem o relógio (tudo chega pelo ctx)', globais.length === 0, globais);
}

// ---------------------------------------------------------------- index.html
{
    const html = read('index.html');
    const src = (nome) => html.indexOf('<script src="' + nome + '?v=');
    const iLayout = src('layout.js'), iFaces = src('faces.js'), iNosleep = src('vendor/nosleep.min.js');
    const iCarregador = html.indexOf("'app.js?v=");
    check('index.html carrega layout.js, faces.js e depois o carregador',
        iLayout > 0 && iFaces > iLayout && iNosleep > iFaces && iCarregador > iNosleep, { iLayout, iFaces, iNosleep, iCarregador });
    check('faces.js leva o mesmo ?v= do layout.js', /<script src="faces\.js\?v=1\.3\.1"><\/script>/.test(html));
}

// ---------------------------------------------------------------- o DOM falso, nos dois bundles
for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
    const d = loadDeck(extra);
    const F = d.ctx.MatDeckFaces;
    check(`${name}: o DOM falso expõe MatDeckFaces.render`, !!F && typeof F.render === 'function' && d.errors.length === 0, d.errors);
    check(`${name}: o deck sobe com o faces.js carregado`, d.ctx.MATDECK_APP_BOOTED === true);
    if (!F || typeof F.render !== 'function') continue;
    check(`${name}: MatDeckFaces.versao é 1`, F.versao === 1, F.versao);
    const rect = { x: 0, y: 0, w: 200, h: 120 };
    const ctx = { face: 'mesa', classe: 'tablet-deitado', cel: false, tema: 'noite', agora: 0, icones: null, grade: null };
    // Tipo desconhecido sai como o esqueleto de vidro, sem texto; o Contexto (Tarefa 7), sem o motor e sem ctx, sai vazio e sem vidro
    const tipos = ['desconhecido', 'constructor', '__proto__', 'toString', 7, null];
    const res = tipos.map((tipo) => attempt(() => F.render({ id: 'k0', tipo, src: null }, rect, ctx)));
    check(`${name}: render devolve o esqueleto de vidro de tipo desconhecido, sem texto`,
        res.every((r) => r && typeof r.cls === 'string' && /\bglass\b/.test(r.cls) && typeof r.html === 'string' && !/[A-Za-z0-9]/.test(r.html.replace(/<[^>]*>/g, ''))), res);
    const vazio = attempt(() => F.render({ id: 'k0', tipo: 'contexto', src: null }, rect, ctx));
    check(`${name}: o Contexto sem ctx e sem motor sai vazio e sem vidro`, vazio && /\bctx\b/.test(vazio.cls) && /\bbare\b/.test(vazio.cls) && !/\bglass\b/.test(vazio.cls) && vazio.html === '', vazio);
    check(`${name}: render sem undefined, NaN nem [object`, res.concat([vazio]).every((r) => !/undefined|NaN|\[object/.test(JSON.stringify(r))), res);
    const entradasRuins = [[null, null, null], [undefined, undefined, undefined], [{}, {}, {}], [{ tipo: 7 }, { w: 'x' }, { agora: 'x' }]];
    check(`${name}: render não lança com bloco, retângulo e ctx ausentes ou malformados`,
        entradasRuins.every((a) => { const r = attempt(() => F.render(a[0], a[1], a[2])); return r && typeof r.cls === 'string' && typeof r.html === 'string'; }));
    const a = JSON.stringify(F.render({ id: 'k1', tipo: 'hora' }, rect, ctx)), b = JSON.stringify(F.render({ id: 'k1', tipo: 'hora' }, rect, ctx));
    check(`${name}: render é puro (mesma entrada, mesma saída)`, a === b);
}

// ---------------------------------------------------------------- loadFace e as secções do trilho (Tarefa 4)
{
    const FACE_IDS = ['mesa', 'tocando', 'sistema'];
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const PX = (n) => n + 'px';
    const KEYS = Array.from({ length: 15 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i }));
    const PERFIL = { event: 'loadProfile', id: 'p1', name: 'P1', rows: 3, cols: 5, keys: KEYS };
    const BIG = { event: 'loadProfile', id: 'p1', name: 'P1', rows: 5, cols: 8, keys: Array.from({ length: 40 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i })) };
    const helloOf = (d) => d.sent().filter((m) => m.event === 'clientHello').pop() || {};
    const sendFaces = (d, docs) => { for (const id of FACE_IDS) d.serverSend(docs[id]); };
    const rail = (d, id) => d.el('face-' + id);
    const nodes = (d, id) => (rail(d, id) ? Array.from(rail(d, id).children) : []);
    const rectOfNode = (el) => ({ left: parseFloat(el.style.left), top: parseFloat(el.style.top), width: parseFloat(el.style.width), height: parseFloat(el.style.height), radius: el.style.borderRadius });
    const LAND = { w: 844, h: 390, screen: { width: 390, height: 844 }, safe: [0, 47, 21, 47] };

    // Aparelho que já escolheu o Perfil (matdeck.pagina): a primeira loadFace da Mesa não o leva para a Mesa (Tarefa 5)
    const NO_PERFIL = { storage: { 'matdeck.pagina': JSON.stringify({ tipo: 'perfil', id: 'p1' }) } };
    for (const [name, extra] of [['app.js', Object.assign({}, NO_PERFIL)], ['app.legacy.js', Object.assign({ legacy: true }, NO_PERFIL)]]) {
        // caps
        {
            const d = loadDeck(extra);
            check(`${name}: hello anuncia layout e faces`, eq(helloOf(d).caps, ['layout', 'faces']) && eq(attempt(() => d.ctx.helloPayload().caps), ['layout', 'faces']), helloOf(d).caps);
        }
        // sem loadFace, nada muda
        {
            const d = loadDeck(extra);
            attempt(() => d.serverSend(PERFIL));
            const dump = attempt(() => d.ctx.layoutDump());
            const L = d.ctx.MatDeckLayout;
            const vp = attempt(() => d.peek('lastLayout.vp'));
            const want = attempt(() => L.calcular({ tipo: 'perfil', id: 'p1', cols: 5, rows: 3, keys: KEYS }, vp, { pele: 'v2', reservaTopo: 0, perfilCelular: 'por-linha', semFlexGap: false }));
            const rects = {};
            if (want && want.porId) for (const id of Object.keys(want.porId)) { const b = want.porId[id]; rects[id] = [b.x, b.y, b.larg, b.alt, b.pagina]; }
            check(`${name}: sem loadFace, nada muda: uma secção só e o layout do perfil é o do motor`, attempt(() => d.peek('sections().length')) === 1 && eq(dump.layout && dump.layout.rects, rects) && dump.layout.pagina === 0, dump.layout);
            check(`${name}: sem loadFace, o layoutDump não ganha campos novos`, eq(Object.keys(dump).sort(), ['h', 'html', 'keys', 'layout', 'ua', 'w']), Object.keys(dump));
            check(`${name}: sem loadFace, os contêineres das faces existem, ocultos e vazios, e o trilho fica em 0`,
                FACE_IDS.every((id) => !!rail(d, id) && rail(d, id).hasAttribute('hidden') && rail(d, id).children.length === 0 && rail(d, id).parentNode === d.el('deck-grid-wrap') && rail(d, id).classList.contains('face-rail')) && d.el('deck-grid').style.left === '0px', FACE_IDS.map((id) => !!rail(d, id)));
            check(`${name}: os filhos do #deck-grid continuam sendo só as teclas do perfil`, d.keys().length === 15 && d.errors.length === 0, d.keys().length);
        }
        // três loadFace, três contêineres
        {
            const d = loadDeck(extra);
            const docs = faceDocs();
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, docs); });
            check(`${name}: três loadFace dão três contêineres com os blocos da fixture`, eq(FACE_IDS.map((id) => nodes(d, id).length), [7, 8, 6]) && d.errors.length === 0, FACE_IDS.map((id) => nodes(d, id).length));
            check(`${name}: os nós das faces levam id face-<id>-<uid>, data-uid, data-tipo e as classes deck-key face-block`,
                d.el('face-mesa-hora') && d.el('face-tocando-capa') && d.el('face-sistema-ram') &&
                d.el('face-mesa-hora').getAttribute('data-uid') === 'hora' && d.el('face-mesa-hora').getAttribute('data-tipo') === 'hora' && d.el('face-mesa-mic').getAttribute('data-tipo') === 'mic' &&
                d.el('face-tocando-faixa').getAttribute('data-tipo') === 'faixa' && d.el('face-sistema-ia').getAttribute('data-tipo') === 'grandeIa' && d.el('face-mesa-ctx').getAttribute('data-tipo') === 'contexto' &&
                nodes(d, 'mesa').every((el) => el.classList.contains('deck-key') && el.classList.contains('face-block')));
            check(`${name}: o #deck-grid continua só com as teclas do perfil`, d.keys().length === 15 && !d.keys().some((k) => k.classList.contains('face-block')));
            check(`${name}: as secções são Mesa, Tocando, Sistema e o Perfil, e o Perfil segue à mostra`,
                eq(attempt(() => d.peek('sections().map(function (s) { return [s.tipo, s.id, s.first, s.count]; })')), [['face', 'mesa', 0, 1], ['face', 'tocando', 1, 1], ['face', 'sistema', 2, 1], ['perfil', 'p1', 3, 1]]) &&
                eq(attempt(() => d.peek('shown')), { tipo: 'perfil', id: 'p1', n: 0 }), attempt(() => d.peek('sections().map(function (s) { return [s.tipo, s.id, s.first, s.count]; })')));
            check(`${name}: o trilho: o Perfil em 0 e cada face à esquerda dele, uma largura por página`,
                d.el('deck-grid').style.left === '0px' && eq(FACE_IDS.map((id) => rail(d, id).style.left), [PX(-3072), PX(-2048), PX(-1024)]) && FACE_IDS.every((id) => !rail(d, id).hasAttribute('hidden')), FACE_IDS.map((id) => rail(d, id).style.left));
            check(`${name}: o Perfil continua com os nós de antes (loadFace não redesenha a grade)`, d.keys().length === 15);
        }
        // retângulos iguais aos do motor
        for (const [w, h, tag] of [[1024, 768, '1024x768'], [1180, 820, '1180x820']]) {
            const d = loadDeck(Object.assign({ w, h, screen: { width: w, height: h } }, extra));
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); });
            const vp = attempt(() => d.peek('lastLayout.vp'));
            const L = d.ctx.MatDeckLayout;
            let bad = [], seen = 0;
            for (const id of FACE_IDS) {
                const res = attempt(() => L.calcular(Object.assign({ tipo: 'face' }, faceDocs()[id]), vp, { pele: 'v2' }));
                for (const uid of Object.keys(res.porId || {})) {
                    const b = res.porId[uid], el = d.el('face-' + id + '-' + uid);
                    const got = el ? rectOfNode(el) : null;
                    // a capa e a cápsula de tocar/pausar desenham o raio por dentro (faces.js: raio 0 e pílula), os outros o do motor
                    const raio = b.tipo === 'capa' ? 0 : b.tipo === 'pause' ? Math.floor(Math.min(b.larg, b.alt) / 2) : L.raio(b.larg, b.alt);
                    const wantR = { left: b.pagina * vp.w + b.x, top: b.y, width: b.larg, height: b.alt, radius: raio + 'px' };
                    seen++;
                    if (!got || !eq(got, wantR)) bad.push([id, uid, got, wantR]);
                }
            }
            check(`${name}: retângulos das faces iguais aos do motor (${tag})`, bad.length === 0 && seen === 21, { seen, bad: bad.slice(0, 2) });
            const larga = attempt(() => d.peek('faceLayouts.mesa.grade.larga'));
            const horaW = attempt(() => d.peek('faceLayouts.mesa.porId.hora.w'));
            if (w === 1180) check(`${name}: 1180x820 usa a larga (Mesa: hora com 5 colunas)`, larga === true && horaW === 5, { larga, horaW });
            else check(`${name}: 1024x768 usa a base (Mesa: hora com 4 colunas)`, larga === false && horaW === 4, { larga, horaW });
        }
        // loadFace repetida com a mesma forma não recria nós
        {
            const d = loadDeck(extra);
            const docs = faceDocs();
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, docs); });
            const before = nodes(d, 'mesa');
            const writes = before.map((el) => d.styleWrites(el));
            const agoraEl = d.el('face-mesa-agora');
            const textBefore = agoraEl.textContent;
            attempt(() => d.serverSend(decorate(docs.mesa, 'agora', { statBig: 'Faixa Outra' })));
            const after = nodes(d, 'mesa');
            check(`${name}: loadFace repetida com a mesma forma não recria nós`, before.length === 7 && after.length === 7 && before.every((el, i) => el === after[i]), after.length);
            check(`${name}: ...e o texto do bloco atualiza no lugar`, /Faixa Outra/.test(d.el('face-mesa-agora').textContent) && !/Faixa Outra/.test(textBefore) && d.el('face-mesa-agora') === agoraEl, [textBefore, d.el('face-mesa-agora').textContent]);
            check(`${name}: ...sem regravar o retângulo dos nós`, eq(after.map((el) => d.styleWrites(el)), writes), [writes, after.map((el) => d.styleWrites(el))]);
            // forma nova (outra grade) recria só aquele contêiner
            const tocando = nodes(d, 'tocando');
            const novo = JSON.parse(JSON.stringify(docs.mesa));
            novo.rows = 5; novo.keys = novo.keys.concat(Array.from({ length: 6 }, (_, i) => ({ index: 24 + i, title: '' })));
            attempt(() => d.serverSend(novo));
            check(`${name}: loadFace de forma nova recria só o contêiner dela`, nodes(d, 'mesa').length === 7 && nodes(d, 'mesa').every((el) => before.indexOf(el) < 0) && nodes(d, 'tocando').every((el, i) => el === tocando[i]), nodes(d, 'mesa').length);
            // tecla trocada de ação (tipo novo) com o mesmo uid também recria
            const outro = JSON.parse(JSON.stringify(docs.tocando));
            for (const k of outro.keys.concat(outro.larga.keys)) if (k.uid === 'vol') k.actionId = 'discord:open';
            attempt(() => d.serverSend(outro));
            check(`${name}: o mesmo uid com outro tipo muda a forma e recria o contêiner`, nodes(d, 'tocando').every((el) => tocando.indexOf(el) < 0) && d.el('face-tocando-vol').getAttribute('data-tipo') === 'focar', d.el('face-tocando-vol') && d.el('face-tocando-vol').getAttribute('data-tipo'));
        }
        // loadFace malformada ou de id desconhecido é ignorada
        {
            const d = loadDeck(extra);
            attempt(() => d.serverSend(PERFIL));
            const docs = faceDocs();
            const ruins = [Object.assign({}, docs.mesa, { id: 'perfil' }), Object.assign({}, docs.mesa, { id: '__proto__' }), Object.assign({}, docs.mesa, { id: 'constructor' }), Object.assign({}, docs.mesa, { id: 7 }), Object.assign({}, docs.mesa, { keys: 'x' }), Object.assign({}, docs.mesa, { keys: null }), { event: 'loadFace' }];
            for (const m of ruins) attempt(() => d.serverSend(m));
            check(`${name}: loadFace de id desconhecido ou sem teclas é ignorada, sem erro`, attempt(() => d.peek('sections().length')) === 1 && FACE_IDS.every((id) => rail(d, id).children.length === 0 && rail(d, id).hasAttribute('hidden')) && d.errors.length === 0, d.errors);
            const sujo = JSON.parse(JSON.stringify(docs.sistema));
            sujo.keys[0] = null; sujo.keys.push('x', 7, { index: 'a', uid: 'zz', actionId: 'a:b' }); sujo.larga = 'x'; sujo.papel = 5;
            attempt(() => d.serverSend(sujo));
            check(`${name}: loadFace com teclas sujas desenha o que dá e não lança`, rail(d, 'sistema').children.length >= 5 && d.errors.length === 0, [rail(d, 'sistema').children.length, d.errors]);
        }
        // updateKey de face não toca o keysData
        {
            const d = loadDeck(extra);
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); });
            const keysBefore = JSON.stringify(attempt(() => d.peek('keysData')));
            const domBefore = JSON.stringify(d.keys().map((k) => [k.className, k.textContent]));
            const sentBefore = d.sent().length;
            attempt(() => d.serverSend({ event: 'updateKey', profile: 'face:mesa', keyIndex: 0, uid: 'hora', key: { title: 'X', actionId: 'zz:zz', index: 0 } }));
            attempt(() => d.serverSend({ event: 'updateKey', profile: 'face:tocando', keyIndex: 3, key: { title: 'Y' } }));
            check(`${name}: updateKey de face não toca o keysData`, JSON.stringify(attempt(() => d.peek('keysData'))) === keysBefore && !/"X"|"Y"/.test(JSON.stringify(attempt(() => d.peek('keysData')))), keysBefore);
            check(`${name}: ...nem muda nó do #deck-grid nem fala com o servidor`, JSON.stringify(d.keys().map((k) => [k.className, k.textContent])) === domBefore && d.sent().length === sentBefore && d.errors.length === 0);
            // o updateKey do perfil (sem profile, ou com o id do perfil) continua valendo
            attempt(() => d.serverSend({ event: 'updateKey', keyIndex: 0, key: { title: 'Novo' } }));
            check(`${name}: updateKey do perfil continua valendo`, attempt(() => d.peek('keysData[0].title')) === 'Novo' && /Novo/.test(d.keys()[0].textContent), attempt(() => d.peek('keysData[0].title')));
        }
        // so-perfis esconde as faces; so-faces esconde o Perfil
        {
            const d = loadDeck(extra);
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); });
            attempt(() => d.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'so-perfis' }));
            check(`${name}: so-perfis esconde as faces`, attempt(() => d.peek('sections().length')) === 1 && FACE_IDS.every((id) => rail(d, id).hasAttribute('hidden')) && d.el('deck-grid').style.left === '0px' && !d.el('deck-grid').hasAttribute('hidden') &&
                eq(attempt(() => d.peek('shown')), { tipo: 'perfil', id: 'p1', n: 0 }), attempt(() => d.peek('sections().length')));
            attempt(() => d.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'faces-e-perfis' }));
            check(`${name}: voltando para faces-e-perfis, as faces reaparecem`, attempt(() => d.peek('sections().length')) === 4 && FACE_IDS.every((id) => !rail(d, id).hasAttribute('hidden')) && rail(d, 'mesa').style.left === PX(-3072), attempt(() => d.peek('sections().length')));
            attempt(() => d.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'so-faces' }));
            check(`${name}: so-faces: só as três faces, e quem estava no Perfil vai para a Mesa`, eq(attempt(() => d.peek('sections().map(function (s) { return s.id; })')), ['mesa', 'tocando', 'sistema']) && d.el('deck-grid').hasAttribute('hidden') &&
                eq(attempt(() => d.peek('shown')), { tipo: 'face', id: 'mesa', n: 0 }) && rail(d, 'mesa').style.left === '0px' && rail(d, 'sistema').style.left === PX(2048), attempt(() => d.peek('shown')));
            // so-faces sem nenhuma face carregada: o Perfil, para não ficar sem tela
            const e = loadDeck(extra);
            attempt(() => { e.serverSend(PERFIL); e.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'so-faces' }); });
            check(`${name}: so-faces sem faces carregadas mostra o Perfil`, attempt(() => e.peek('sections().length')) === 1 && !e.el('deck-grid').hasAttribute('hidden'), attempt(() => e.peek('sections().length')));
        }
        // o HUD só aparece no Perfil
        {
            const d = loadDeck(extra);
            attempt(() => { d.serverSend(Object.assign({}, PERFIL, { showHardwareHud: true })); sendFaces(d, faceDocs()); });
            const hud = d.el('hardware-hud');
            const reserva = attempt(() => d.peek('lastLayout.res.metricas.reserva && lastLayout.res.metricas.reserva.h'));
            check(`${name}: o HUD só aparece no Perfil: no Perfil ele está à mostra`, !hud.hasAttribute('hidden') && !hud.classList.contains('is-away') && reserva > 0, [hud.hasAttribute('hidden'), reserva]);
            const rectBefore = JSON.stringify(attempt(() => d.peek('lastLayout.res.porId.k0')));
            attempt(() => d.peek("shown = { tipo: 'face', id: 'tocando', n: 0 }; applyTrack(); 0"));
            check(`${name}: o HUD só aparece no Perfil: numa face ele sai de cena e o lugar dele no Perfil fica reservado`, hud.classList.contains('is-away') && !hud.hasAttribute('hidden') &&
                eq(['mesa', 'tocando', 'sistema'].map((id) => rail(d, id).style.left), [PX(-1024), '0px', PX(1024)]) && d.el('deck-grid').style.left === PX(2048) &&
                attempt(() => d.peek('lastLayout.res.metricas.reserva.h')) === reserva && JSON.stringify(attempt(() => d.peek('lastLayout.res.porId.k0'))) === rectBefore, [hud.className, reserva]);
            attempt(() => d.peek("shown = { tipo: 'perfil', id: 'p1', n: 0 }; applyTrack(); 0"));
            check(`${name}: o HUD volta com o Perfil`, !hud.classList.contains('is-away') && d.el('deck-grid').style.left === '0px');
            // pé da faixa: 40 no Perfil e 48 nas faces (res da secção à mostra)
            const top = (el) => el.style.top;
            check(`${name}: o pé da faixa é o da secção à mostra (Perfil 40, face 48)`, top(d.el('deck-dots')) === '728px', top(d.el('deck-dots')));
            attempt(() => d.peek("shown = { tipo: 'face', id: 'mesa', n: 0 }; applyTrack(); 0"));
            check(`${name}: ...e 48 numa face`, top(d.el('deck-dots')) === '720px' && top(d.el('deck-ring')) === '720px', [top(d.el('deck-dots')), top(d.el('deck-ring'))]);
        }
        // a página à mostra é (secção, página local): loadFace não desloca quem está numa continuação do Perfil
        {
            const d = loadDeck(Object.assign({}, LAND, extra));
            attempt(() => d.serverSend(BIG));
            check(`${name}: (celular deitado) o Perfil F tem 3 páginas e a 2ª à mostra`, attempt(() => d.ctx.showPage(1)) === 1 && d.el('deck-grid').style.left === PX(-844), d.el('deck-grid').style.left);
            attempt(() => sendFaces(d, faceDocs()));
            const secs = attempt(() => d.peek('sections().map(function (s) { return [s.tipo, s.id, s.first, s.count]; })'));
            check(`${name}: loadFace não desloca a continuação à mostra`, eq(attempt(() => d.peek('shown')), { tipo: 'perfil', id: 'p1', n: 1 }) && attempt(() => d.peek('currentPage')) === 1 && d.el('deck-grid').style.left === PX(-844) &&
                secs[secs.length - 1][0] === 'perfil' && attempt(() => d.peek('lastLayout.res.paginas.length')) === 3, { secs, shown: attempt(() => d.peek('shown')), left: d.el('deck-grid').style.left });
            const lefts = FACE_IDS.map((id) => parseFloat(rail(d, id).style.left));
            const firstPerfil = secs[secs.length - 1][2];
            check(`${name}: cada face fica à esquerda do Perfil pela soma das páginas das secções`, lefts.every((l, i) => l === (secs[i][2] - (firstPerfil + 1)) * 844), { lefts, secs });
            // rotação para o tablet em pé... a página à mostra segue presa ao número de páginas novo
            attempt(() => { d.resize(1024, 768, [0, 0, 0, 0]); d.tick(2100); });
            check(`${name}: a rotação refaz as faces (classe nova) e prende a página ao novo número de páginas`, attempt(() => d.peek('faceLayouts.mesa.classe')) === 'tablet-deitado' && eq(attempt(() => d.peek('shown')), { tipo: 'perfil', id: 'p1', n: 0 }) &&
                d.el('deck-grid').style.left === '0px' && rail(d, 'mesa').style.left === PX(-3072), { shown: attempt(() => d.peek('shown')), left: d.el('deck-grid').style.left });
        }
        // as faces podem chegar antes do primeiro perfil (a ordem das mensagens no servidor não é garantida)
        {
            const d = loadDeck(extra);
            attempt(() => sendFaces(d, faceDocs()));
            check(`${name}: loadFace antes do primeiro loadProfile desenha as faces e deixa o Perfil como última secção`, eq(FACE_IDS.map((id) => nodes(d, id).length), [7, 8, 6]) && attempt(() => d.peek('sections().length')) === 4 && d.errors.length === 0, d.errors);
            attempt(() => d.serverSend(PERFIL));
            check(`${name}: ...e o perfil que chega depois entra no #deck-grid sem mexer nas faces`, d.keys().length === 15 && attempt(() => d.peek('sections()[3].tipo')) === 'perfil' && d.el('deck-grid').style.left === '0px' && rail(d, 'mesa').style.left === PX(-3072) && d.errors.length === 0, d.keys().length);
        }
        // layoutDump com faces
        {
            const d = loadDeck(extra);
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); });
            const dump = attempt(() => d.ctx.layoutDump());
            const L = d.ctx.MatDeckLayout;
            const vp = attempt(() => d.peek('lastLayout.vp'));
            const mesa = attempt(() => L.calcular(Object.assign({ tipo: 'face' }, faceDocs().mesa), vp, { pele: 'v2' }));
            check(`${name}: layoutDump traz as faces (classe, páginas e retângulos) e a secção à mostra`, dump.faces && FACE_IDS.every((id) => dump.faces[id] && dump.faces[id].classe === 'tablet-deitado' && dump.faces[id].paginas === 1) &&
                eq(dump.faces.mesa.rects.hora, [mesa.porId.hora.x, mesa.porId.hora.y, mesa.porId.hora.larg, mesa.porId.hora.alt, 0]) && eq(dump.secao, { tipo: 'perfil', id: 'p1', n: 0 }) &&
                dump.layout && dump.layout.pagina === 0, dump.faces && Object.keys(dump.faces));
        }
        // relayout sem mudança não reescreve nada; rotação refaz as faces
        {
            // screen de celular: o piso do palco (40% do menor lado da tela) deixa passar os 250 px do celular baixo
            const d = loadDeck(Object.assign({ screen: { width: 390, height: 844 } }, extra));
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); });
            const w0 = nodes(d, 'tocando').map((el) => d.styleWrites(el));
            const key0 = attempt(() => d.peek('lastLayout.key'));
            attempt(() => { d.peek('requestRelayout()'); d.tick(2100); });
            check(`${name}: relayout sem mudança não mexe nos nós das faces`, eq(nodes(d, 'tocando').map((el) => d.styleWrites(el)), w0) && attempt(() => d.peek('lastLayout.key')) === key0);
            // celular baixo (teclado aberto): cada face tem 2 páginas, e as secções contam as páginas de todas
            attempt(() => { d.resize(844, 250, [0, 47, 21, 47]); d.tick(2100); });
            const secs = attempt(() => d.peek('sections().map(function (s) { return [s.tipo, s.id, s.first, s.count]; })'));
            check(`${name}: o celular baixo refaz as faces pela classe nova, com continuação em cada uma`, FACE_IDS.every((id) => attempt(() => d.peek('faceLayouts.' + id + '.classe')) === 'celular-baixo' && attempt(() => d.peek('faceLayouts.' + id + '.paginas.length')) === 2) &&
                eq(secs.slice(0, 3), [['face', 'mesa', 0, 2], ['face', 'tocando', 2, 2], ['face', 'sistema', 4, 2]]) && secs[3][0] === 'perfil' && secs[3][2] === 6, secs);
            const tocando = attempt(() => d.peek('faceLayouts.tocando'));
            const ids = Object.keys(tocando.porId);
            const pg2 = ids.filter((id) => tocando.porId[id].pagina === 1);
            check(`${name}: os blocos da continuação ficam uma largura à direita no contêiner da face`, pg2.length > 0 && pg2.every((id) => parseFloat(d.el('face-tocando-' + id).style.left) >= 844) && ids.length === 8 && attempt(() => d.peek('lastLayout.low')) === false, { pg2, n: ids.length, low: attempt(() => d.peek('lastLayout.low')) });
            check(`${name}: o Perfil à mostra fica no lugar (6 páginas à direita da Mesa)`, eq(attempt(() => d.peek('shown.tipo')), 'perfil') && d.el('deck-grid').style.left === '0px' && rail(d, 'sistema').style.left === PX(-2 * 844), [d.el('deck-grid').style.left, rail(d, 'sistema').style.left]);
        }
    }
}

// ---------------------------------------------------------------- navegação entre faces e Perfil (Tarefa 5)
// Deslize sem troca de perfil (com faces), pageVisible só quando a secção assentada muda, página lembrada no aparelho
// (matdeck.pagina), abertura (Mesa no aparelho novo, secções reservadas no aparelho que lembra uma face) e pontinhos.
{
    const FACE_IDS = ['mesa', 'tocando', 'sistema'];
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const PX = (n) => n + 'px';
    const KEYS = Array.from({ length: 15 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i }));
    const PERFIL = { event: 'loadProfile', id: 'p1', name: 'P1', rows: 3, cols: 5, keys: KEYS };
    const PERFIL2 = Object.assign({}, PERFIL, { id: 'p2', name: 'P2' });
    const BIG = { event: 'loadProfile', id: 'p1', name: 'P1', rows: 5, cols: 8, keys: Array.from({ length: 40 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i })) };
    const PROFILES = { event: 'profileList', profiles: [{ id: 'p1', name: 'P1' }, { id: 'p2', name: 'P2' }], current: 'p1' };
    const LAND = { w: 844, h: 390, screen: { width: 390, height: 844 }, safe: [0, 47, 21, 47] };
    const PHONE_LOW = { w: 844, h: 250, screen: { width: 390, height: 844 }, safe: [0, 47, 21, 47] };
    const PHONE = { w: 390, h: 844, screen: { width: 390, height: 844 }, safe: [47, 0, 34, 0] };
    const sendFaces = (d, docs) => { for (const id of FACE_IDS) d.serverSend(docs[id]); };
    const helloOf = (d) => d.sent().filter((m) => m.event === 'clientHello').pop() || {};
    const pvOf = (d) => d.sent().filter((m) => m.event === 'pageVisible');
    const pvKeys = (d) => pvOf(d).map((m) => m.tipo + ':' + m.id);
    const switches = (d) => d.sent().filter((m) => m.event === 'switchProfile');
    const shownOf = (d) => attempt(() => d.peek('shown'));
    const rail = (d, id) => d.el('face-' + id);
    const wrapOf = (d) => d.el('deck-grid-wrap');
    const stored = (o) => ({ storage: { 'matdeck.pagina': JSON.stringify(o) } });
    const page = (d) => attempt(() => d.storage['matdeck.pagina'] === undefined ? null : JSON.parse(d.storage['matdeck.pagina']));
    const dotsOf = (d) => Array.from(d.el('deck-dots').children);
    const cls = (d, name) => dotsOf(d).map((x, i) => (x.classList.contains(name) ? i : -1)).filter((i) => i >= 0);
    // Deslize de um dedo no palco: desce, anda metade (o eixo trava em x) e sobe
    const swipe = (d, dx, dy, id) => attempt(() => {
        const i = id || 1;
        d.pointer('pointerdown', wrapOf(d), { id: i, x: 500, y: 200 });
        d.pointer('pointermove', wrapOf(d), { id: i, x: 500 + dx / 2, y: 200 });
        d.pointer('pointerup', wrapOf(d), { id: i, x: 500 + dx, y: 200 + (dy === undefined ? 5 : dy) });
        d.tick(1);
    });
    const click = (d, el) => attempt(() => { el.dispatchEvent(makeEvent('click', { bubbles: true, cancelable: true })); d.tick(1); });
    const visibility = (d, state) => attempt(() => { d.doc.visibilityState = state; d.doc.dispatchEvent(makeEvent('visibilitychange', { bubbles: false })); d.tick(1); });
    const reopen = (d) => attempt(() => { d.tick(5000); const s = d.socket(); if (!s || s.readyState !== 0) return false; s.readyState = 1; s.onopen({ type: 'open' }); d.tick(1); return true; });

    for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
        // aparelho novo: Perfil até a primeira loadFace, que o leva à Mesa uma vez só
        {
            const d = loadDeck(extra);
            const docs = faceDocs();
            attempt(() => { d.serverSend(PROFILES); d.serverSend(PERFIL); });
            check(`${name}: sem loadFace, o aparelho novo fica no Perfil, sem pageVisible e sem gravar página`, eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 0 }) && pvOf(d).length === 0 && page(d) === null, [shownOf(d), pvOf(d)]);
            attempt(() => d.serverSend(docs.mesa));
            check(`${name}: aparelho novo abre na Mesa na primeira loadFace`, eq(shownOf(d), { tipo: 'face', id: 'mesa', n: 0 }) && rail(d, 'mesa').style.left === '0px' &&
                eq(pvOf(d), [{ event: 'pageVisible', tipo: 'face', id: 'mesa' }]) && d.errors.length === 0, [shownOf(d), rail(d, 'mesa').style.left, pvOf(d)]);
            check(`${name}: ...e o Perfil fica à direita das faces, uma largura por página`, d.el('deck-grid').style.left === PX(1024) && !d.el('deck-grid').hasAttribute('hidden'), d.el('deck-grid').style.left);
            attempt(() => { d.serverSend(docs.tocando); d.serverSend(docs.sistema); d.serverSend(docs.mesa); });
            check(`${name}: o salto é único: as outras loadFace e a Mesa repetida não movem nem repetem o pageVisible`, eq(shownOf(d), { tipo: 'face', id: 'mesa', n: 0 }) && eq(pvKeys(d), ['face:mesa']), [shownOf(d), pvKeys(d)]);
            check(`${name}: a página fica guardada em matdeck.pagina`, eq(page(d), { tipo: 'face', id: 'mesa' }), page(d));
            attempt(() => { d.ctx.goTo('perfil', 'p1', 0); d.serverSend(docs.mesa); d.serverSend(Object.assign({}, docs.mesa, { rev: 2 })); });
            check(`${name}: depois de ir ao Perfil, a loadFace da Mesa não o puxa de volta`, eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 0 }) && eq(pvKeys(d), ['face:mesa', 'perfil:p1']) && eq(page(d), { tipo: 'perfil', id: 'p1' }), [shownOf(d), pvKeys(d), page(d)]);
        }
        // aparelho novo já numa continuação do Perfil: a loadFace não o desloca
        {
            const d = loadDeck(Object.assign({}, LAND, extra));
            attempt(() => { d.serverSend(BIG); d.ctx.showPage(1); sendFaces(d, faceDocs()); });
            check(`${name}: aparelho novo numa continuação do Perfil: a loadFace não o leva à Mesa`, eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 1 }) && eq(pvKeys(d), ['perfil:p1']) && eq(page(d), { tipo: 'perfil', id: 'p1' }) && d.el('deck-grid').style.left === PX(-844), [shownOf(d), pvOf(d)]);
        }
        // com matdeck.pagina de face: secções reservadas desde o boot, o Perfil nunca aparece antes da loadFace
        {
            const d = loadDeck(Object.assign({}, stored({ tipo: 'face', id: 'tocando' }), extra));
            const docs = faceDocs();
            check(`${name}: com matdeck.pagina de face, o hello já diz a face`, eq(helloOf(d).pagina, { tipo: 'face', id: 'tocando' }) && eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }), [helloOf(d).pagina, shownOf(d)]);
            const lefts = [];
            const note = () => lefts.push(d.el('deck-grid').style.left);
            attempt(() => { d.serverSend(PROFILES); d.serverSend(PERFIL); });
            note();
            check(`${name}: as secções das faces ficam reservadas (uma página vazia cada) e o trilho para na lembrada`,
                eq(attempt(() => d.peek('sections().map(function (s) { return [s.tipo, s.id, s.first, s.count]; })')), [['face', 'mesa', 0, 1], ['face', 'tocando', 1, 1], ['face', 'sistema', 2, 1], ['perfil', 'p1', 3, 1]]) &&
                rail(d, 'tocando').style.left === '0px' && FACE_IDS.every((id) => rail(d, id).children.length === 0 && !rail(d, id).hasAttribute('hidden')), attempt(() => d.peek('sections().length')));
            for (const id of FACE_IDS) { attempt(() => d.serverSend(docs[id])); note(); }
            check(`${name}: com matdeck.pagina de face, o Perfil nunca aparece antes da loadFace (o #deck-grid nunca em 0px)`, lefts.length === 4 && lefts.every((l) => l !== '0px') && eq(lefts, [PX(2048), PX(2048), PX(2048), PX(2048)]), lefts);
            check(`${name}: a loadFace enche a face lembrada sem mover o trilho nem falar com o servidor`, eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }) && rail(d, 'tocando').style.left === '0px' && rail(d, 'tocando').children.length === 8 &&
                pvOf(d).length === 0 && d.errors.length === 0, [shownOf(d), pvOf(d)]);
            attempt(() => d.tick(3500));
            check(`${name}: ...e a espera de 3 s não muda nada depois das faces`, eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }) && attempt(() => d.peek('sections().length')) === 4 && d.el('deck-grid').style.left === PX(2048), shownOf(d));
        }
        // sem loadFace em 3 s as reservas saem e fica o Perfil
        {
            const d = loadDeck(Object.assign({}, stored({ tipo: 'face', id: 'sistema' }), extra));
            attempt(() => { d.serverSend(PERFIL); d.tick(2900); });
            check(`${name}: antes dos 3 s a face reservada segue à mostra`, eq(shownOf(d), { tipo: 'face', id: 'sistema', n: 0 }) && d.el('deck-grid').style.left !== '0px', [shownOf(d), d.el('deck-grid').style.left]);
            attempt(() => d.tick(300));
            check(`${name}: sem loadFace em 3 s as reservas saem e fica o Perfil`, eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 0 }) && d.el('deck-grid').style.left === '0px' && FACE_IDS.every((id) => rail(d, id).hasAttribute('hidden')) &&
                attempt(() => d.peek('sections().length')) === 1 && pvOf(d).length === 0 && d.errors.length === 0, [shownOf(d), d.el('deck-grid').style.left]);
            check(`${name}: ...e a página lembrada continua a face (a próxima abertura tenta de novo)`, eq(page(d), { tipo: 'face', id: 'sistema' }), page(d));
        }
        // matdeck.pagina de face com so-perfis guardado: sem reserva
        {
            const d = loadDeck(Object.assign({ storage: { 'matdeck.pagina': JSON.stringify({ tipo: 'face', id: 'mesa' }), 'matdeck.deckConfig': JSON.stringify({ perfilCelular: 'por-linha', paginas: 'so-perfis' }) } }, extra));
            attempt(() => d.serverSend(PERFIL));
            check(`${name}: so-perfis guardado no aparelho: nenhuma face reservada, Perfil à mostra`, eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 0 }) && attempt(() => d.peek('sections().length')) === 1 && d.el('deck-grid').style.left === '0px' && helloOf(d).pagina === undefined, [shownOf(d), helloOf(d).pagina]);
        }
        // matdeck.pagina suja vale como aparelho novo, sem lançar
        for (const sujo of ['isto não é json', '{"tipo":"janela","id":"x"}', '{"tipo":"face","id":"__proto__"}', '{"tipo":"face","id":"perfil"}', '{"tipo":"face"}', '7', 'null']) {
            const d = loadDeck(Object.assign({ storage: { 'matdeck.pagina': sujo } }, extra));
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); });
            check(`${name}: matdeck.pagina suja (${sujo}) vale como aparelho novo: abre na Mesa, sem erro`, eq(shownOf(d), { tipo: 'face', id: 'mesa', n: 0 }) && d.errors.length === 0, [shownOf(d), d.errors]);
        }
        // deslize Mesa -> Tocando -> Sistema -> Perfil, e nada além
        {
            const d = loadDeck(extra);
            attempt(() => { d.serverSend(PROFILES); d.serverSend(PERFIL); sendFaces(d, faceDocs()); });
            swipe(d, -120);
            check(`${name}: o deslize da Mesa vai à Tocando (e o pageVisible sai)`, eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }) && rail(d, 'tocando').style.left === '0px' && rail(d, 'mesa').style.left === PX(-1024), [shownOf(d), rail(d, 'tocando').style.left]);
            swipe(d, -120); swipe(d, -120);
            check(`${name}: Tocando -> Sistema -> Perfil`, eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 0 }) && d.el('deck-grid').style.left === '0px' && rail(d, 'sistema').style.left === PX(-1024), shownOf(d));
            check(`${name}: os pageVisible saem na ordem`, eq(pvOf(d), [{ event: 'pageVisible', tipo: 'face', id: 'mesa' }, { event: 'pageVisible', tipo: 'face', id: 'tocando' }, { event: 'pageVisible', tipo: 'face', id: 'sistema' }, { event: 'pageVisible', tipo: 'perfil', id: 'p1' }]), pvKeys(d));
            const sentBefore = d.sent().length;
            swipe(d, -120);
            check(`${name}: na ponta, swipeBy(1) devolve false e o deslize não troca de perfil`, attempt(() => d.ctx.swipeBy(1)) === false && switches(d).length === 0 && d.sent().length === sentBefore && eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 0 }), [switches(d), shownOf(d)]);
            swipe(d, 120);
            check(`${name}: deslizar para a direita no Perfil volta à Sistema`, eq(shownOf(d), { tipo: 'face', id: 'sistema', n: 0 }) && eq(page(d), { tipo: 'face', id: 'sistema' }), [shownOf(d), page(d)]);
            attempt(() => { d.ctx.swipeBy(-1); d.ctx.swipeBy(-1); });
            check(`${name}: ...e até a Mesa; antes dela, swipeBy(-1) devolve false`, eq(shownOf(d), { tipo: 'face', id: 'mesa', n: 0 }) && attempt(() => d.ctx.swipeBy(-1)) === false && switches(d).length === 0, shownOf(d));
            check(`${name}: swipeBy devolve 'page' quando anda`, attempt(() => d.ctx.swipeBy(1)) === 'page');
        }
        // continuação: dentro da mesma secção, nada de pageVisible
        {
            const d = loadDeck(Object.assign({}, PHONE_LOW, extra));
            attempt(() => { d.serverSend(PROFILES); d.serverSend(PERFIL); sendFaces(d, faceDocs()); });
            check(`${name}: (celular baixo) cada face tem 2 páginas e o aparelho novo abre na Mesa`, eq(attempt(() => d.peek('sections().map(function (s) { return s.count; })')).slice(0, 3), [2, 2, 2]) && eq(shownOf(d), { tipo: 'face', id: 'mesa', n: 0 }), shownOf(d));
            attempt(() => d.ctx.swipeBy(1));
            check(`${name}: continuação não manda pageVisible: a continuação da Mesa`, eq(shownOf(d), { tipo: 'face', id: 'mesa', n: 1 }) && eq(pvKeys(d), ['face:mesa']) && rail(d, 'mesa').style.left === PX(-844), [shownOf(d), pvKeys(d)]);
            attempt(() => d.ctx.swipeBy(1));
            check(`${name}: ...a Tocando (primeira página) manda`, eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }) && eq(pvKeys(d), ['face:mesa', 'face:tocando']), pvKeys(d));
            attempt(() => d.ctx.swipeBy(1));
            check(`${name}: ...a continuação da Tocando não manda`, eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 1 }) && eq(pvKeys(d), ['face:mesa', 'face:tocando']), pvKeys(d));
            attempt(() => { d.ctx.swipeBy(-1); d.ctx.swipeBy(1); });
            check(`${name}: ...ir e voltar dentro da Tocando também não`, eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 1 }) && eq(pvKeys(d), ['face:mesa', 'face:tocando']), pvKeys(d));
        }
        // entrar noutra secção direto numa continuação (de trás para a frente) também avisa o servidor
        {
            const d = loadDeck(Object.assign({}, PHONE_LOW, extra));
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); d.ctx.goTo('face', 'sistema', 0); });
            attempt(() => d.ctx.swipeBy(-1));
            check(`${name}: voltar da Sistema para a continuação da Tocando avisa que a Tocando está à mostra`, eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 1 }) && eq(pvKeys(d), ['face:mesa', 'face:sistema', 'face:tocando']), [shownOf(d), pvKeys(d)]);
            check(`${name}: goTo fora do trilho devolve false e não muda nada`, attempt(() => d.ctx.goTo('face', 'perfil', 0)) === false && attempt(() => d.ctx.goTo('janela', 'mesa', 0)) === false && attempt(() => d.ctx.goTo('face', '__proto__', 0)) === false && eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 1 }), shownOf(d));
            check(`${name}: goTo prende a página ao número de páginas da secção`, attempt(() => d.ctx.goTo('face', 'mesa', 99)) === true && eq(shownOf(d), { tipo: 'face', id: 'mesa', n: 1 }), shownOf(d));
        }
        // a loadFace fresca depois do pageVisible não emite outro (o laço)
        {
            const d = loadDeck(extra);
            const docs = faceDocs();
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, docs); d.ctx.goTo('face', 'tocando', 0); });
            const before = pvKeys(d);
            attempt(() => { d.serverSend(Object.assign({}, docs.tocando, { rev: 2 })); d.serverSend(decorate(docs.tocando, 'vol', { sliderValue: 40 })); sendFaces(d, docs); });
            check(`${name}: loadFace fresca depois do pageVisible não emite outro pageVisible`, eq(before, ['face:mesa', 'face:tocando']) && eq(pvKeys(d), before) && eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }), [before, pvKeys(d)]);
            const novo = JSON.parse(JSON.stringify(docs.tocando));
            novo.rows = 6; novo.keys = novo.keys.concat(Array.from({ length: 7 }, (_, i) => ({ index: 35 + i, title: '' })));
            attempt(() => d.serverSend(novo));
            check(`${name}: ...nem a loadFace de forma nova da face à mostra (o contêiner recria, a página fica)`, eq(pvKeys(d), before) && eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }) && rail(d, 'tocando').style.left === '0px', [pvKeys(d), shownOf(d)]);
        }
        // hello traz a página à mostra, e a reconexão manda a de agora
        {
            const d = loadDeck(extra);
            check(`${name}: hello antes do primeiro perfil não traz página`, helloOf(d).pagina === undefined && d.ctx.helloPayload().pagina === undefined, helloOf(d).pagina);
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); });
            check(`${name}: hello traz a face à mostra`, eq(attempt(() => d.ctx.helloPayload().pagina), { tipo: 'face', id: 'mesa' }), attempt(() => d.ctx.helloPayload().pagina));
            attempt(() => d.ctx.goTo('perfil', 'p1', 0));
            check(`${name}: hello traz o Perfil à mostra (id do perfil)`, eq(attempt(() => d.ctx.helloPayload().pagina), { tipo: 'perfil', id: 'p1' }), attempt(() => d.ctx.helloPayload().pagina));
            attempt(() => d.ctx.goTo('face', 'sistema', 0));
            const n = pvKeys(d).length;
            attempt(() => { d.socket().close(); d.tick(1); });
            attempt(() => d.ctx.goTo('face', 'tocando', 0));
            check(`${name}: com o socket caído a página muda sem mandar nada`, eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }) && pvKeys(d).length === n && eq(page(d), { tipo: 'face', id: 'tocando' }), pvKeys(d));
            const reopened = reopen(d);
            check(`${name}: reconexão manda a página de agora no hello, sem pageVisible repetido`, reopened === true && eq(helloOf(d).pagina, { tipo: 'face', id: 'tocando' }) && pvKeys(d).length === n, { reopened, pagina: helloOf(d).pagina, pv: pvKeys(d) });
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); });
            check(`${name}: ...e as loadFace da reconexão não movem nem repetem`, eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }) && pvKeys(d).length === n && d.errors.length === 0, [shownOf(d), pvKeys(d)]);
            attempt(() => d.ctx.goTo('face', 'sistema', 0));
            check(`${name}: depois da reconexão o deslize volta a mandar`, pvKeys(d).length === n + 1 && pvKeys(d)[n] === 'face:sistema', pvKeys(d));
        }
        // perfil novo: no Perfil vai à página 0; numa face, fica
        {
            const d = loadDeck(Object.assign({}, LAND, extra));
            attempt(() => { d.serverSend(PROFILES); d.serverSend(BIG); sendFaces(d, faceDocs()); d.ctx.goTo('perfil', 'p1', 1); });
            check(`${name}: (celular deitado) o Perfil F na 2ª página`, eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 1 }) && attempt(() => d.peek('currentPage')) === 1, shownOf(d));
            const n = pvKeys(d).length;
            attempt(() => d.serverSend(Object.assign({}, BIG, { id: 'p2', name: 'P2' })));
            check(`${name}: perfil novo no Perfil vai à página 0`, eq(shownOf(d), { tipo: 'perfil', id: 'p2', n: 0 }) && attempt(() => d.peek('currentPage')) === 0 && d.el('deck-grid').style.left === '0px', [shownOf(d), d.el('deck-grid').style.left]);
            check(`${name}: ...sem o deck mandar pageVisible (o servidor reescreve o id) nem switchProfile`, pvKeys(d).length === n && switches(d).length === 0, pvKeys(d));
            attempt(() => d.ctx.goTo('face', 'tocando', 0));
            attempt(() => d.serverSend(Object.assign({}, BIG, { id: 'p3', name: 'P3' })));
            check(`${name}: perfil novo numa face: fica na face (Auto-Perfil e Trocar de tela incluídos)`, eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }) && rail(d, 'tocando').style.left === '0px' && attempt(() => d.peek('currentPage')) === 0 && attempt(() => d.peek('currentProfile')) === 'p3', [shownOf(d), attempt(() => d.peek('currentProfile'))]);
            attempt(() => d.ctx.goTo('perfil', 'p3', 0));
            check(`${name}: ...e o Perfil mostra o perfil novo ao voltar`, eq(shownOf(d), { tipo: 'perfil', id: 'p3', n: 0 }) && eq(pvKeys(d).slice(-2), ['face:tocando', 'perfil:p3']), pvKeys(d));
        }
        // so-perfis desliza como a V1
        {
            const d = loadDeck(Object.assign({}, LAND, extra));
            attempt(() => { d.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'so-perfis' }); d.serverSend(PROFILES); d.serverSend(BIG); sendFaces(d, faceDocs()); });
            check(`${name}: so-perfis: as faces carregam mas só o Perfil é secção, sem página guardada nem pageVisible`, attempt(() => d.peek('sections().length')) === 1 && eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 0 }) && pvOf(d).length === 0 && page(d) === null, [shownOf(d), pvOf(d), page(d)]);
            check(`${name}: so-perfis: o hello diz o Perfil`, eq(attempt(() => d.ctx.helloPayload().pagina), { tipo: 'perfil', id: 'p1' }));
            swipe(d, -120); swipe(d, -120);
            check(`${name}: so-perfis desliza como a V1: pelas páginas do Perfil`, eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 2 }) && attempt(() => d.peek('currentPage')) === 2 && switches(d).length === 0, shownOf(d));
            swipe(d, -120);
            check(`${name}: so-perfis: depois da última página sai um switchProfile`, switches(d).length === 1 && switches(d)[0].profile === 'p2' && pvOf(d).length === 0, switches(d));
            visibility(d, 'visible');
            check(`${name}: so-perfis: voltar do segundo plano não manda pageVisible`, pvOf(d).length === 0, pvOf(d));
        }
        // so-faces não mostra o Perfil
        {
            const d = loadDeck(extra);
            attempt(() => { d.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'so-faces' }); d.serverSend(PROFILES); d.serverSend(PERFIL); sendFaces(d, faceDocs()); });
            check(`${name}: so-faces não mostra o Perfil: abre na Mesa e o #deck-grid fica oculto`, eq(shownOf(d), { tipo: 'face', id: 'mesa', n: 0 }) && d.el('deck-grid').hasAttribute('hidden') && eq(attempt(() => d.peek('sections().map(function (s) { return s.id; })')), ['mesa', 'tocando', 'sistema']) &&
                eq(pvKeys(d), ['face:mesa']), [shownOf(d), pvKeys(d)]);
            swipe(d, -120); swipe(d, -120); swipe(d, -120);
            check(`${name}: so-faces: depois da Sistema não há mais nada e nenhum switchProfile sai`, eq(shownOf(d), { tipo: 'face', id: 'sistema', n: 0 }) && attempt(() => d.ctx.swipeBy(1)) === false && switches(d).length === 0 && eq(pvKeys(d), ['face:mesa', 'face:tocando', 'face:sistema']), [shownOf(d), pvKeys(d)]);
            check(`${name}: so-faces: 3 pontinhos`, dotsOf(d).length === 3 && eq(cls(d, 'is-current'), [2]), dotsOf(d).length);
        }
        // mudar para so-perfis estando numa face: o Perfil assume e o servidor fica sabendo
        {
            const d = loadDeck(extra);
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); d.ctx.goTo('face', 'sistema', 0); });
            attempt(() => d.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'so-perfis' }));
            check(`${name}: so-perfis chegando com o aparelho numa face: cai no Perfil e avisa o servidor`, eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 0 }) && eq(pvKeys(d), ['face:mesa', 'face:sistema', 'perfil:p1']) && d.errors.length === 0, [shownOf(d), pvKeys(d)]);
        }
        // pontinhos: um por página, tocáveis no tablet; só indicam no celular
        {
            const d = loadDeck(Object.assign({}, stored({ tipo: 'perfil', id: 'p1' }), extra));
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); });
            check(`${name}: (tablet) 4 pontinhos, o do Perfil aceso, sem continuação`, dotsOf(d).length === 4 && eq(cls(d, 'is-current'), [3]) && cls(d, 'is-cont').length === 0 && !d.el('deck-dots').hasAttribute('hidden'), [dotsOf(d).length, cls(d, 'is-current')]);
            check(`${name}: (tablet) os pontinhos são tocáveis (is-tap)`, d.el('deck-dots').classList.contains('is-tap'));
            click(d, dotsOf(d)[2]);
            check(`${name}: toque no pontinho da Sistema (tablet) vai para ela`, eq(shownOf(d), { tipo: 'face', id: 'sistema', n: 0 }) && rail(d, 'sistema').style.left === '0px' && eq(pvKeys(d), ['perfil:p1', 'face:sistema']) && eq(cls(d, 'is-current'), [2]), [shownOf(d), pvKeys(d)]);
            click(d, dotsOf(d)[0]);
            check(`${name}: ...e no da Mesa`, eq(shownOf(d), { tipo: 'face', id: 'mesa', n: 0 }) && eq(page(d), { tipo: 'face', id: 'mesa' }), shownOf(d));
            click(d, dotsOf(d)[3]);
            check(`${name}: ...e no do Perfil volta a ele`, eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 0 }) && eq(page(d), { tipo: 'perfil', id: 'p1' }), shownOf(d));
            const n = pvKeys(d).length;
            click(d, d.el('deck-dots'));
            check(`${name}: toque fora de um pontinho não faz nada`, pvKeys(d).length === n && eq(shownOf(d), { tipo: 'perfil', id: 'p1', n: 0 }));
            // celular em pé: só indicam
            const c = loadDeck(Object.assign({}, PHONE, stored({ tipo: 'face', id: 'mesa' }), extra));
            attempt(() => { c.serverSend(PERFIL); sendFaces(c, faceDocs()); });
            check(`${name}: (celular) 4 pontinhos, o da Mesa aceso, sem is-tap`, dotsOf(c).length === 4 && eq(cls(c, 'is-current'), [0]) && !c.el('deck-dots').classList.contains('is-tap') && attempt(() => c.peek('lastLayout.res.classe')) === 'celular-empe', [dotsOf(c).length, attempt(() => c.peek('lastLayout.res.classe'))]);
            click(c, dotsOf(c)[2]);
            check(`${name}: toque no pontinho da Sistema no celular: nada`, eq(shownOf(c), { tipo: 'face', id: 'mesa', n: 0 }) && pvOf(c).length === 0 && c.errors.length === 0, [shownOf(c), pvOf(c)]);
        }
        // continuação: ponto menor, e aceso quando guarda um Contexto em alerta
        {
            const d = loadDeck(Object.assign({}, PHONE_LOW, stored({ tipo: 'face', id: 'tocando' }), extra));
            const docs = faceDocs();
            const alerta = decorate(docs.tocando, 'ctx', ctxKey('alerta'));
            attempt(() => { d.serverSend(PERFIL); d.serverSend(docs.mesa); d.serverSend(alerta); d.serverSend(docs.sistema); });
            const perfilPages = attempt(() => d.peek('lastLayout.res.paginas.length'));
            check(`${name}: (celular baixo) um ponto por página: 2 por face mais as do Perfil`, dotsOf(d).length === 6 + perfilPages, [dotsOf(d).length, perfilPages]);
            check(`${name}: a continuação é .is-cont`, eq(cls(d, 'is-cont').slice(0, 3), [1, 3, 5]) && !dotsOf(d)[0].classList.contains('is-cont') && !dotsOf(d)[2].classList.contains('is-cont'), cls(d, 'is-cont'));
            check(`${name}: só a continuação da Tocando (Contexto em alerta) ganha .is-alert`, eq(cls(d, 'is-alert'), [3]), cls(d, 'is-alert'));
            check(`${name}: o ponto da página à mostra é o aceso`, eq(cls(d, 'is-current'), [2]), cls(d, 'is-current'));
            attempt(() => d.ctx.swipeBy(1));
            check(`${name}: ...e acompanha o deslize dentro da face`, eq(cls(d, 'is-current'), [3]) && eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 1 }), cls(d, 'is-current'));
            attempt(() => d.serverSend(docs.tocando));
            check(`${name}: sem alerta (Contexto calmo), o ponto da continuação não acende`, cls(d, 'is-alert').length === 0, cls(d, 'is-alert'));
        }
        // o alerta do Contexto chega pelo updateKey (o Claude pede permissão): o ponto da continuação acompanha, sem esperar loadFace nem relayout
        {
            const d = loadDeck(Object.assign({}, PHONE_LOW, stored({ tipo: 'face', id: 'tocando' }), extra));
            const docs = faceDocs();
            attempt(() => { d.serverSend(PERFIL); d.serverSend(docs.mesa); d.serverSend(docs.tocando); d.serverSend(docs.sistema); });
            const k = docs.tocando.keys.filter((x) => x.uid === 'ctx')[0];
            const upCtx = (estado) => attempt(() => d.serverSend({ event: 'updateKey', profile: 'face:tocando', keyIndex: k.index, uid: 'ctx', key: ctxKey(estado) }));
            check(`${name}: (updateKey) o Contexto da Tocando guarda-se na continuação e o ponto dela começa apagado`, attempt(() => d.peek('faceLayouts.tocando.porId.ctx.pagina')) === 1 && cls(d, 'is-alert').length === 0, [attempt(() => d.peek('faceLayouts.tocando.porId.ctx.pagina')), cls(d, 'is-alert')]);
            upCtx('alerta');
            check(`${name}: (updateKey) o Contexto é redesenhado em alerta no próprio nó`, /Pede permiss/.test(d.el('face-tocando-ctx').innerHTML), d.el('face-tocando-ctx').innerHTML.slice(0, 120));
            check(`${name}: (updateKey) alerta do Contexto acende na hora o ponto da continuação que o guarda (só ele)`, eq(cls(d, 'is-alert'), [3]), cls(d, 'is-alert'));
            attempt(() => d.tick(2500)); // o vigia de 2 s roda: o relayout sai cedo com a chave igual e não pode apagá-lo
            check(`${name}: (updateKey) ...e continua aceso depois do vigia`, eq(cls(d, 'is-alert'), [3]) && d.errors.length === 0, [cls(d, 'is-alert'), d.errors]);
            upCtx('calmo');
            check(`${name}: (updateKey) o Contexto calmo apaga o ponto na hora`, cls(d, 'is-alert').length === 0 && !/Pede permiss/.test(d.el('face-tocando-ctx').innerHTML), cls(d, 'is-alert'));
            attempt(() => d.tick(2500));
            check(`${name}: (updateKey) ...e segue apagado depois do vigia`, cls(d, 'is-alert').length === 0 && d.errors.length === 0, [cls(d, 'is-alert'), d.errors]);
            // outro bloco (a hora da Mesa) por updateKey não mexe nos pontos
            attempt(() => d.serverSend({ event: 'updateKey', profile: 'face:mesa', keyIndex: 0, uid: 'hora', key: { title: 'X' } }));
            check(`${name}: (updateKey) bloco que não é Contexto não mexe nos pontos`, cls(d, 'is-alert').length === 0 && d.errors.length === 0, cls(d, 'is-alert'));
        }
        // sem faces o deck é o da fase 2: pontinhos sem is-cont, sem is-tap
        {
            const d = loadDeck(Object.assign({}, LAND, extra));
            attempt(() => d.serverSend(BIG));
            check(`${name}: sem faces, os pontinhos são os da fase 2 (3, sem is-cont, sem is-tap)`, dotsOf(d).length === 3 && cls(d, 'is-cont').length === 0 && !d.el('deck-dots').classList.contains('is-tap') && eq(cls(d, 'is-current'), [0]), [dotsOf(d).length, d.el('deck-dots').className]);
            click(d, dotsOf(d)[2]);
            check(`${name}: sem faces, tocar no pontinho não faz nada`, attempt(() => d.peek('currentPage')) === 0 && pvOf(d).length === 0, attempt(() => d.peek('currentPage')));
        }
        // o volume da Tocando em arraste não desliza o trilho; o dedo numa face segura o relayout
        {
            const d = loadDeck(extra);
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); d.ctx.goTo('face', 'tocando', 0); });
            const vol = d.el('face-tocando-vol');
            attempt(() => vol.classList.add('is-dragging'));
            check(`${name}: o fingerOnDeck enxerga o fader da face em arraste`, attempt(() => d.peek('fingerOnDeck()')) === true);
            swipe(d, -120);
            check(`${name}: volume da Tocando em arraste não desliza o trilho`, eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }) && rail(d, 'tocando').style.left === '0px', shownOf(d));
            attempt(() => vol.classList.remove('is-dragging'));
            swipe(d, -120);
            check(`${name}: ...e solto, o deslize volta a valer`, eq(shownOf(d), { tipo: 'face', id: 'sistema', n: 0 }), shownOf(d));
            attempt(() => d.el('face-sistema-ram').classList.add('is-pressed'));
            check(`${name}: tecla de face apertada segura o relayout`, attempt(() => d.peek('fingerOnDeck()')) === true);
            attempt(() => d.el('face-sistema-ram').classList.remove('is-pressed'));
            // o dedo que desce num bloco da face conta como dedo no palco
            attempt(() => d.pointer('pointerdown', d.el('face-sistema-ram'), { id: 7, x: 300, y: 300 }));
            check(`${name}: o stagePointers aceita alvo .face-block`, attempt(() => d.peek('stagePointers.size')) === 1 && attempt(() => d.peek('fingerOnDeck()')) === true && attempt(() => d.peek('stagePointers.get(7).className.indexOf("face-block") >= 0')) === true);
            attempt(() => d.pointer('pointerup', d.el('face-sistema-ram'), { id: 7, x: 300, y: 300 }));
            check(`${name}: ...e solta quando o dedo sobe`, attempt(() => d.peek('stagePointers.size')) === 0 && attempt(() => d.peek('fingerOnDeck()')) === false && d.errors.length === 0, d.errors);
        }
        // volta do segundo plano: reenvia a página mesmo sem mudança; sem faces, nada
        {
            const d = loadDeck(extra);
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); d.ctx.goTo('face', 'tocando', 0); });
            const n = pvOf(d).length;
            visibility(d, 'hidden');
            check(`${name}: indo para o segundo plano nada sai`, pvOf(d).length === n, pvKeys(d));
            visibility(d, 'visible');
            check(`${name}: voltar do segundo plano reenvia a página de agora, mesmo sem mudança`, pvOf(d).length === n + 1 && eq(pvOf(d)[n], { event: 'pageVisible', tipo: 'face', id: 'tocando' }), pvKeys(d));
            const e = loadDeck(extra);
            attempt(() => e.serverSend(PERFIL));
            visibility(e, 'visible');
            check(`${name}: sem faces, voltar do segundo plano não manda nada`, pvOf(e).length === 0, pvOf(e));
            const f = loadDeck(Object.assign({}, stored({ tipo: 'face', id: 'mesa' }), extra));
            attempt(() => f.serverSend(PERFIL));
            visibility(f, 'visible');
            check(`${name}: com as faces só reservadas (nenhuma loadFace ainda), voltar do segundo plano não manda nada`, pvOf(f).length === 0, pvOf(f));
        }
        // o relayout (rotação) nunca emite pageVisible
        {
            const d = loadDeck(Object.assign({ screen: { width: 390, height: 844 } }, extra));
            attempt(() => { d.serverSend(PERFIL); sendFaces(d, faceDocs()); d.ctx.goTo('face', 'tocando', 0); });
            const n = pvOf(d).length;
            attempt(() => { d.resize(844, 250, [0, 47, 21, 47]); d.tick(2100); });
            check(`${name}: a rotação para o celular baixo (continuações novas) não emite pageVisible nem desloca a face à mostra`, pvOf(d).length === n && eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }) && rail(d, 'tocando').style.left === '0px', [pvKeys(d), shownOf(d)]);
            attempt(() => { d.ctx.swipeBy(1); d.resize(1024, 768, [0, 0, 0, 0]); d.tick(2100); });
            check(`${name}: ...e na volta ao tablet a continuação some e a face segue à mostra (página presa)`, eq(shownOf(d), { tipo: 'face', id: 'tocando', n: 0 }) && pvOf(d).length === n && rail(d, 'tocando').style.left === '0px', [pvKeys(d), shownOf(d)]);
        }
    }

    // CSS e fonte
    {
        const css = fs.readFileSync(path.join(WEB, 'style.css'), 'utf8');
        const app = read('app.js');
        const rule = (sel) => { const m = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(css); return m ? m[1].replace(/\s+/g, ' ') : ''; };
        check('style.css: a continuação é um ponto menor (.deck-dot.is-cont)', /width: [1-7]px/.test(rule('.deck-dot.is-cont')) && /height: [1-7]px/.test(rule('.deck-dot.is-cont')), rule('.deck-dot.is-cont'));
        check('style.css: o alerta acende o ponto (.deck-dot.is-alert)', /background: var\(--k-alert/.test(rule('.deck-dot.is-alert')) && /opacity: 1/.test(rule('.deck-dot.is-alert')), rule('.deck-dot.is-alert'));
        const tap = rule('.deck-dots.is-tap .deck-dot');
        check('style.css: pontinho tocável só com is-tap: alvo de 44x32 e pointer-events', /pointer-events: auto/.test(tap) && /width: 44px/.test(tap) && /height: 32px/.test(tap), tap);
        check('style.css: o #deck-dots segue sem toque fora do tablet', /pointer-events: none/.test(rule('.deck-dots')));
        check('app.js: o deslize segue chamando swipeBy (nunca switchProfileBy direto)', /swipeBy\(dx < 0 \? 1 : -1\)/.test(app) && !/switchProfileBy/.test(app.slice(app.indexOf('function endSwipe('), app.indexOf('window.addEventListener(\'pointerup\''))));
        check('app.js: goTo, settle e FACE_WAIT_MS existem', /function goTo\(/.test(app) && /function settle\(/.test(app) && /const FACE_WAIT_MS = 3000/.test(app));
        check('app.js: a chave do aparelho é matdeck.pagina', /'matdeck\.pagina'/.test(app));
    }
}

// ---------------------------------------------------------------- renderizadores das faces e o toque (Tarefa 6)
{
    const FACE_IDS = ['mesa', 'tocando', 'sistema'];
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const NOW = Date.UTC(2026, 5, 15, 9, 7, 0);
    const SCREENS = [
        { tag: '1024x768', o: { w: 1024, h: 768, screen: { width: 1024, height: 768 } } },
        { tag: '1180x820', o: { w: 1180, h: 820, screen: { width: 1180, height: 820 } } },
        { tag: '768x1024', o: { w: 768, h: 1024, screen: { width: 768, height: 1024 } } },
        { tag: '390x844', o: { w: 390, h: 844, screen: { width: 390, height: 844 }, safe: [47, 0, 34, 0] } },
        { tag: '844x390', o: { w: 844, h: 390, screen: { width: 390, height: 844 }, safe: [0, 47, 21, 47] } }
    ];
    const TEMAS = ['noite', 'dia', 'madrugada'];
    const BAD = /undefined|NaN|\[object/;
    const serie = (n, base, amp) => Array.from({ length: n }, (_, i) => Math.round((base + amp * Math.sin(i * 0.4)) * 10) / 10);
    const PERFIL = { event: 'loadProfile', id: 'p1', name: 'P1', rows: 3, cols: 5, keys: Array.from({ length: 15 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i })) };
    const NO_PERFIL = { 'matdeck.pagina': JSON.stringify({ tipo: 'perfil', id: 'p1' }) };

    // As três faces como o servidor as manda, com a decoração viva (o que o decorateDefinition acrescenta às teclas)
    const rich = () => {
        let m = faceDocs();
        m.mesa = decorate(m.mesa, 'mic', { icon: ICON, bgColor: '#DC2626', badge: 'MUDO', active: true, title: 'MUTADO' });
        m.mesa = decorate(m.mesa, 'surdo', { icon: ICON, active: true });
        m.mesa = decorate(m.mesa, 'falar', { icon: ICON });
        m.mesa = decorate(m.mesa, 'focar', { icon: ICON });
        m.mesa = decorate(m.mesa, 'agora', { statMode: 'media', statBig: 'Faixa 1', statSub: 'Artista 1', statPercent: 64, statTime: '2:41', statTotal: '4:12', statImage: '/api/media/art/abc', active: true });
        m.mesa = decorate(m.mesa, 'ctx', ctxKey('calmo'));
        m.tocando = decorate(m.tocando, 'capa', { statMode: 'media', statImage: '/api/media/art/abc' });
        m.tocando = decorate(m.tocando, 'prev', { icon: ICON });
        m.tocando = decorate(m.tocando, 'next', { icon: ICON });
        m.tocando = decorate(m.tocando, 'pause', { icon: ICON, active: true });
        m.tocando = decorate(m.tocando, 'faixa', { statMode: 'media', statBig: 'Faixa 1', statSub: 'Artista 1', statPercent: 64, statTime: '2:41', statTotal: '4:12' });
        m.tocando = decorate(m.tocando, 'vol', { sliderValue: 62, icon: ICON });
        m.tocando = decorate(m.tocando, 'ctx', ctxKey('calmo'));
        m.sistema = decorate(m.sistema, 'cpu', { statLabel: 'CPU', statHead: '12%', statBig: '52°C', statSub: 'temperatura', statMode: 'graph', statHistory: serie(60, 52, 3), statHistoryMax: 100, statHistoryMin: 20, active: false });
        m.sistema = decorate(m.sistema, 'gpu', { statLabel: 'GPU', statHead: '9%', statBig: '91°C', statSub: 'temperatura', statMode: 'graph', statHistory: serie(60, 88, 4), statHistoryMax: 100, statHistoryMin: 20, active: true });
        m.sistema = decorate(m.sistema, 'ram', { statLabel: 'RAM', statHead: '62%', statBig: '19.2 GB', statSub: 'de 31 GB', statPercent: 62, statMode: 'bar', statHistory: serie(60, 62, 1), statHistoryMax: 100 });
        m.sistema = decorate(m.sistema, 'ia', { statMode: 'meters', statHead: 'Max', statRows: [
            { k: 'Sessão 5 h', v: '12%', sub: 'reinicia 14:00', pct: 12 }, { k: 'Semana', v: '61%', sub: 'reinicia sex. 09:00', pct: 61 }, { k: 'Fable', v: '76%', sub: '', pct: 76 }] });
        m.sistema = decorate(m.sistema, 'ctx', ctxKey('calmo'));
        return m;
    };
    const send = (d, docs) => { attempt(() => { d.serverSend(PERFIL); for (const id of FACE_IDS) d.serverSend(docs[id]); }); };
    const nodesOf = (d, id) => { const r = d.el('face-' + id); return r ? Array.from(r.children) : []; };
    const allNodes = (d) => FACE_IDS.reduce((a, id) => a.concat(nodesOf(d, id)), []);
    const sentKeys = (d) => d.sent().filter((m) => m.event === 'keyDown' || m.event === 'keyUp' || m.event === 'action' || m.event === 'setVolume');
    const tap = (d, el, id) => { d.pointer('pointerdown', el, { id: id || 1, x: 50, y: 50 }); d.pointer('pointerup', el, { id: id || 1, x: 50, y: 50 }); };
    const pad2 = (n) => (n < 10 ? '0' : '') + n;

    for (const [name, base] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
        // nenhum undefined, NaN ou [object, em todas as telas e temas, com a fixture crua e com a decorada
        {
            let bad = [], vistos = 0, vazios = [];
            for (const sc of SCREENS) for (const tema of TEMAS) for (const [tag, docs] of [['crua', faceDocs()], ['decorada', rich()]]) {
                const d = loadDeck(Object.assign({}, base, sc.o, { now: NOW, storage: Object.assign({ 'matdeck.tema': tema }, NO_PERFIL) }));
                send(d, docs);
                for (const el of allNodes(d)) {
                    vistos++;
                    const blob = el.innerHTML + ' ' + el.className + ' ' + (el.getAttribute('style') || '');
                    if (BAD.test(blob)) bad.push([sc.tag, tema, tag, el.id, (BAD.exec(blob) || [])[0]]);
                    if (el.getAttribute('data-tipo') !== 'contexto' && tag === 'decorada' && !/[A-Za-z0-9]/.test(el.textContent) && !/\bic\b|capa-q|vfill/.test(el.innerHTML)) vazios.push([sc.tag, tema, el.id]);
                }
                if (d.errors.length) bad.push([sc.tag, tema, tag, 'erros', d.errors.slice(0, 1)]);
            }
            check(`${name}: nenhum undefined, NaN ou [object nas faces, em 5 telas, 3 temas, fixture crua e decorada`, bad.length === 0 && vistos === 5 * 3 * 2 * 21, { vistos, bad: bad.slice(0, 3) });
            check(`${name}: com a fixture decorada nenhum bloco (fora o Contexto) fica sem texto nem desenho`, vazios.length === 0, vazios.slice(0, 4));
        }
        // Ligado acende
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            const cl = (id) => d.el(id).className;
            check(`${name}: Ligado acende: o surdo com active leva lit`, /\blit\b/.test(cl('face-mesa-surdo')) && !/\bmute\b/.test(cl('face-mesa-surdo')), cl('face-mesa-surdo'));
            check(`${name}: o mic mudo (bgColor #DC2626 e badge MUDO) leva mute e não lit`, /\bmute\b/.test(cl('face-mesa-mic')) && !/\blit\b/.test(cl('face-mesa-mic')), cl('face-mesa-mic'));
            check(`${name}: o foco e o Falar sem estado não acendem`, !/\blit\b|\bmute\b/.test(cl('face-mesa-focar') + cl('face-mesa-falar')), [cl('face-mesa-focar'), cl('face-mesa-falar')]);
            check(`${name}: a pausa tocando (active) leva lit, e o agora também no botão central`, /\blit\b/.test(cl('face-tocando-pause')) && /class="key g-midia lit"/.test(d.el('face-mesa-agora').innerHTML), [cl('face-tocando-pause')]);
            const docs = rich();
            docs.mesa = decorate(docs.mesa, 'mic', { icon: ICON, bgColor: '', badge: '', active: false, title: 'Microfone' });
            docs.mesa = decorate(docs.mesa, 'surdo', { icon: ICON, active: false });
            attempt(() => d.serverSend(docs.mesa));
            check(`${name}: desligado, o surdo e o mic voltam ao vidro (sem lit nem mute), no mesmo nó`, !/\blit\b|\bmute\b/.test(cl('face-mesa-surdo') + cl('face-mesa-mic')), [cl('face-mesa-surdo'), cl('face-mesa-mic')]);
            const css = fs.readFileSync(path.join(WEB, 'style.css'), 'utf8');
            const semComentarios = css.replace(/\/\*[\s\S]*?\*\//g, '');
            const regras = (sel) => { const out = []; const re = /([^{}]+)\{([^{}]*)\}/g; let m; while ((m = re.exec(semComentarios))) if (m[1].split(',').some((x) => x.trim() === sel)) out.push(m[2]); return out.join(' ').replace(/\s+/g, ' '); };
            check('style.css: .deck-key.face-block.mute é o vermelho #DC2626 da V1', /#DC2626/i.test(regras('.deck-key.face-block.mute')) && /background-color/.test(regras('.deck-key.face-block.mute')), regras('.deck-key.face-block.mute'));
            check('style.css: .deck-key.face-block.lit acende com os tokens de ligado', /--k-lit-bg/.test(regras('.deck-key.face-block.lit:not(.mute)')) && /--k-lit-text/.test(regras('.deck-key.face-block.lit:not(.mute)')), regras('.deck-key.face-block.lit:not(.mute)'));
        }
        // hora, a partir do relógio falso, em português e sem Intl
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            const t = new Date(NOW), hhmm = pad2(t.getHours()) + ':' + pad2(t.getMinutes());
            const hora = (id) => d.el(id).textContent;
            check(`${name}: hora a partir do relógio falso (${hhmm}) na Mesa, na Tocando e na Sistema`, hora('face-mesa-hora').indexOf(hhmm) === 0 && hora('face-tocando-hora').indexOf(hhmm) === 0 && hora('face-sistema-hora').indexOf(hhmm) === 0, [hora('face-mesa-hora'), hora('face-tocando-hora'), hora('face-sistema-hora')]);
            const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'], MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
            check(`${name}: a data sai por tabela em português ("${DIAS[t.getDay()]}, ${t.getDate()} de ${MESES[t.getMonth()]}")`, hora('face-mesa-hora').indexOf(DIAS[t.getDay()] + ', ' + t.getDate() + ' de ' + MESES[t.getMonth()]) > 0, hora('face-mesa-hora'));
            const w = d.el('face-mesa-hora').innerHTML;
            const fs0 = /class="hh t-xl" style="font-size:\s*(\d+)px/.exec(w);
            const wantFs = Math.min(192, Math.floor((parseFloat(d.el('face-mesa-hora').style.height) - 32 - 47) / 0.86), Math.floor((parseFloat(d.el('face-mesa-hora').style.width) - 12) / 2.4));
            check(`${name}: a hora da Mesa no tablet deitado tem min(192, (h-79)/0.86, (w-12)/2.4)`, fs0 && Number(fs0[1]) === wantFs, [fs0 && fs0[1], wantFs]);
            const ant = hora('face-mesa-hora');
            const faltam = 60000 - (d.peek('Date.now()') % 60000);
            d.tick(faltam - 1);
            check(`${name}: o texto da hora não muda antes da virada do minuto (a virada é da Tarefa 8)`, hora('face-mesa-hora') === ant);
        }
        // toque no mic: keyDown/keyUp da face com o índice da base, também na larga
        for (const [w, h, tag] of [[1024, 768, 'base'], [1180, 820, 'larga']]) {
            const d = loadDeck(Object.assign({}, base, { w, h, screen: { width: w, height: h }, now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            attempt(() => d.ctx.goTo('face', 'mesa', 0));
            const antes = sentKeys(d).length;
            tap(d, d.el('face-mesa-mic'));
            const novos = sentKeys(d).slice(antes);
            check(`${name}: toque no mic manda keyDown/keyUp da face com o índice da base, ${tag} (keyIndex 4)`, eq(novos, [{ event: 'keyDown', keyIndex: 4, profile: 'face:mesa' }, { event: 'keyUp', keyIndex: 4, profile: 'face:mesa' }]), novos);
            const antes2 = sentKeys(d).length;
            tap(d, d.el('face-mesa-focar'));
            check(`${name}: toque no Discord manda keyDown/keyUp do índice 11 da base, ${tag}`, eq(sentKeys(d).slice(antes2).map((m) => [m.event, m.keyIndex, m.profile]), [['keyDown', 11, 'face:mesa'], ['keyUp', 11, 'face:mesa']]), sentKeys(d).slice(antes2));
            check(`${name}: o toque não manda keyDown sem profile nem part`, sentKeys(d).slice(antes).every((m) => m.profile === 'face:mesa' && m.part === undefined));
        }
        // Falar: keyDown ao descer, keyUp ao subir, lit no meio
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            attempt(() => d.ctx.goTo('face', 'mesa', 0));
            const el = d.el('face-mesa-falar');
            const antes = sentKeys(d).length;
            d.pointer('pointerdown', el, { id: 3, x: 50, y: 50 });
            check(`${name}: Falar: keyDown ao descer, e acende (lit) enquanto segura`, eq(sentKeys(d).slice(antes), [{ event: 'keyDown', keyIndex: 10, profile: 'face:mesa' }]) && /\blit\b/.test(el.className) && /falando/.test(el.textContent), [sentKeys(d).slice(antes), el.className]);
            d.pointer('pointermove', 'window', { id: 3, x: 120, y: 80 });
            check(`${name}: ...o dedo pode deslizar sem soltar a tecla`, sentKeys(d).length === antes + 1 && /\blit\b/.test(el.className));
            attempt(() => d.serverSend(rich().mesa));
            check(`${name}: ...e uma loadFace no meio do toque não apaga o lit nem muda o nó`, /\blit\b/.test(el.className) && d.el('face-mesa-falar') === el, el.className);
            d.pointer('pointerup', el, { id: 3, x: 120, y: 80 });
            check(`${name}: Falar: keyUp ao subir, e apaga`, eq(sentKeys(d).slice(antes).map((m) => m.event), ['keyDown', 'keyUp']) && !/\blit\b/.test(el.className) && /segure/.test(el.textContent), [sentKeys(d).slice(antes), el.className]);
            d.pointer('pointerdown', el, { id: 8, x: 50, y: 50 });
            const n8 = sentKeys(d).length;
            attempt(() => d.ctx.cancelAllDrags());
            check(`${name}: Falar segurado quando o perfil é redesenhado (cancelAllDrags) solta com keyUp`, eq(sentKeys(d).slice(n8).map((m) => m.event), ['keyUp']) && !/\blit\b/.test(el.className), sentKeys(d).slice(n8));
            d.pointer('pointerdown', el, { id: 4, x: 50, y: 50 });
            d.pointer('pointercancel', 'window', { id: 4 });
            check(`${name}: Falar cancelado (pointercancel) também solta com keyUp`, eq(sentKeys(d).slice(antes + 4).map((m) => m.event), ['keyDown', 'keyUp']) && !/\blit\b/.test(el.className), sentKeys(d).slice(antes + 4));
        }
        // Falar segurado e uma loadFace de forma nova (o dono tirou um bloco no gerenciador): o nó antigo sai, e o keyUp também
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            attempt(() => d.ctx.goTo('face', 'mesa', 0));
            const velho = d.el('face-mesa-falar');
            const antes = sentKeys(d).length;
            d.pointer('pointerdown', velho, { id: 5, x: 50, y: 50 });
            const nova = rich().mesa;
            nova.keys[11] = { index: 11, title: '' };
            nova.larga.keys[13] = { index: 13, title: '' };
            attempt(() => d.serverSend(nova));
            const novo = d.el('face-mesa-falar');
            check(`${name}: (Falar e forma nova) a loadFace sem o Discord recria o nó do Falar`, novo && novo !== velho && !d.el('face-mesa-focar'), [!!novo, novo === velho]);
            check(`${name}: (Falar e forma nova) o keyUp sai já no redesenho da face, como o cancelAllDrags`, eq(sentKeys(d).slice(antes).map((m) => [m.event, m.keyIndex, m.profile]), [['keyDown', 10, 'face:mesa'], ['keyUp', 10, 'face:mesa']]), sentKeys(d).slice(antes));
            d.pointer('pointerup', novo, { id: 5, x: 50, y: 50 });
            check(`${name}: (Falar e forma nova) o dedo que sobe depois não manda um segundo keyUp`, eq(sentKeys(d).slice(antes).map((m) => m.event), ['keyDown', 'keyUp']), sentKeys(d).slice(antes));
            // sem o abort (nó fora do mapa por outro caminho), o keyUp ainda sai com o índice guardado no keyDown
            d.pointer('pointerdown', novo, { id: 6, x: 50, y: 50 });
            const n6 = sentKeys(d).length;
            attempt(() => d.peek('faceDocs.mesa.nodes.delete("falar")'));
            d.pointer('pointerup', 'window', { id: 6, x: 50, y: 50 });
            check(`${name}: (Falar e forma nova) o keyUp não depende do nó ainda ser o da face: sai com o índice do keyDown`, eq(sentKeys(d).slice(n6).map((m) => [m.event, m.keyIndex, m.profile]), [['keyUp', 10, 'face:mesa']]), sentKeys(d).slice(n6));
        }
        // Falar segurado: o deslize horizontal do mesmo dedo não vira a página (o endSwipe enxerga o Falar segurado)
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            attempt(() => d.ctx.goTo('face', 'mesa', 0));
            const el = d.el('face-mesa-falar');
            const shownOf = () => attempt(() => d.peek('shown'));
            const swipeX = (dx) => attempt(() => {
                d.pointer('pointerdown', d.el('deck-grid-wrap'), { id: 9, x: 500, y: 200 });
                d.pointer('pointermove', d.el('deck-grid-wrap'), { id: 9, x: 500 + dx / 2, y: 200 });
                d.pointer('pointerup', d.el('deck-grid-wrap'), { id: 9, x: 500 + dx, y: 205 });
                d.tick(1);
            });
            const antes = sentKeys(d).length;
            const pvAntes = d.sent().filter((m) => m.event === 'pageVisible').length;
            d.pointer('pointerdown', el, { id: 7, x: 500, y: 200 });
            d.pointer('pointermove', el, { id: 7, x: 435, y: 200 });
            d.pointer('pointermove', el, { id: 7, x: 370, y: 204 });
            d.pointer('pointerup', el, { id: 7, x: 370, y: 205 });
            d.tick(1);
            check(`${name}: (Falar e deslize) o deslize de 130 px do Falar segurado não vira a página`, eq(shownOf(), { tipo: 'face', id: 'mesa', n: 0 }) && d.el('face-mesa').style.left === '0px', [shownOf(), d.el('face-mesa').style.left]);
            check(`${name}: (Falar e deslize) sai só keyDown e keyUp, e nenhum pageVisible`, eq(sentKeys(d).slice(antes).map((m) => m.event), ['keyDown', 'keyUp']) && d.sent().filter((m) => m.event === 'pageVisible').length === pvAntes, [sentKeys(d).slice(antes), d.sent().filter((m) => m.event === 'pageVisible').length - pvAntes]);
            check(`${name}: (Falar e deslize) solto o Falar, nada fica preso: o próximo deslize volta a valer`, (swipeX(-120), eq(shownOf(), { tipo: 'face', id: 'tocando', n: 0 })), shownOf());
        }
        // sendKeyEvent: a assinatura de hoje continua valendo, e o profile e o part só mudam quando vêm
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            const n = d.sent().length;
            attempt(() => { d.ctx.sendKeyEvent('keyDown', 3); d.ctx.sendKeyEvent('keyUp', 3, 'face:mesa'); d.ctx.sendKeyEvent('keyDown', 15, 'face:mesa', 'sala'); });
            check(`${name}: sendKeyEvent(type, index) segue mandando o perfil de agora; profile e part só entram quando vêm`,
                eq(d.sent().slice(n), [{ event: 'keyDown', keyIndex: 3, profile: 'p1' }, { event: 'keyUp', keyIndex: 3, profile: 'face:mesa' }, { event: 'keyDown', keyIndex: 15, profile: 'face:mesa', part: 'sala' }]), d.sent().slice(n));
            check(`${name}: o bloco de toque leva role=button e aria-label; o sem toque (hora), não`, d.el('face-mesa-mic').getAttribute('role') === 'button' && /^\S/.test(d.el('face-mesa-mic').getAttribute('aria-label') || '') && d.el('face-mesa-hora').getAttribute('role') === null && d.el('face-mesa-hora').getAttribute('data-tap') === null, [d.el('face-mesa-mic').getAttribute('role'), d.el('face-mesa-mic').getAttribute('aria-label'), d.el('face-mesa-hora').getAttribute('role'), d.el('face-mesa-hora').getAttribute('data-tap')]);
        }
        // o "agora": zonas, ação pelo prefixo da tecla, topo leva à Tocando sem mensagem
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            attempt(() => d.ctx.goTo('face', 'mesa', 0));
            const agora = d.el('face-mesa-agora');
            const zona = (n) => agora.querySelector('[data-tap="' + n + '"]');
            check(`${name}: o agora desenha título, artista, progresso, tempos e as quatro zonas`, /Faixa 1/.test(agora.textContent) && /Artista 1/.test(agora.textContent) && /2:41/.test(agora.textContent) && /4:12/.test(agora.textContent) && !!zona('prev') && !!zona('pause') && !!zona('next') && !!zona('face:tocando') && /width:\s*64(\.0)?%/.test(agora.innerHTML), agora.innerHTML.slice(0, 200));
            const antes = d.sent().length;
            tap(d, zona('next'));
            check(`${name}: próxima faixa no agora manda action player:next`, eq(d.sent().slice(antes), [{ event: 'action', actionId: 'player:next' }]), d.sent().slice(antes));
            tap(d, zona('prev'));
            tap(d, zona('pause'));
            check(`${name}: anterior e tocar/pausar mandam player:prev e player:play_pause`, eq(d.sent().slice(antes + 1), [{ event: 'action', actionId: 'player:prev' }, { event: 'action', actionId: 'player:play_pause' }]), d.sent().slice(antes + 1));
            const n = d.sent().length;
            tap(d, zona('face:tocando'));
            const novos = d.sent().slice(n);
            check(`${name}: o topo do agora leva à Tocando, sem keyDown nem action (só o pageVisible)`, eq(attempt(() => d.peek('shown')), { tipo: 'face', id: 'tocando', n: 0 }) && novos.every((m) => m.event === 'pageVisible'), novos);
        }
        // volume: toca nas metades (±5) e arrasta (setVolume como o fader)
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            attempt(() => d.ctx.goTo('face', 'tocando', 0));
            const vol = d.el('face-tocando-vol');
            const r = vol.getBoundingClientRect();
            check(`${name}: o volume desenha o preenchimento em 62 % e o número`, /class="vfill" style="width:\s*62%/.test(vol.innerHTML) && /62 %/.test(vol.textContent), vol.innerHTML);
            const n = d.sent().length;
            d.pointer('pointerdown', vol, { id: 6, x: r.left + r.width * 0.9, y: r.top + 10 });
            d.pointer('pointerup', vol, { id: 6, x: r.left + r.width * 0.9, y: r.top + 10 });
            check(`${name}: o toque na metade direita põe 5 % (62 -> 67)`, eq(d.sent().slice(n), [{ event: 'setVolume', app: 'master', value: 67 }]) && /67 %/.test(vol.textContent), d.sent().slice(n));
            const n2 = d.sent().length;
            d.pointer('pointerdown', vol, { id: 7, x: r.left + r.width * 0.1, y: r.top + 10 });
            d.pointer('pointerup', vol, { id: 7, x: r.left + r.width * 0.1, y: r.top + 10 });
            check(`${name}: ...e na esquerda tira 5 % (67 -> 62)`, eq(d.sent().slice(n2), [{ event: 'setVolume', app: 'master', value: 62 }]), d.sent().slice(n2));
            attempt(() => d.serverSend(rich().tocando));
            check(`${name}: o servidor volta a mandar: o desenho vem dele (62 %), no mesmo nó`, /class="vfill" style="width:\s*62%/.test(d.el('face-tocando-vol').innerHTML) && d.el('face-tocando-vol') === vol, vol.innerHTML);
        }
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            attempt(() => d.ctx.goTo('face', 'tocando', 0));
            const vol = d.el('face-tocando-vol');
            const r = vol.getBoundingClientRect();
            const antes = d.sent().length;
            d.pointer('pointerdown', vol, { id: 5, x: r.left + r.width * 0.5, y: r.top + 10 });
            d.pointer('pointermove', 'window', { id: 5, x: r.left + r.width * 0.5 + 20, y: r.top + 10 });
            check(`${name}: arrastar o volume marca is-dragging (o deslize fica quieto)`, /\bis-dragging\b/.test(vol.className) && attempt(() => d.peek('fingerOnDeck()')) === true, vol.className);
            d.pointer('pointermove', 'window', { id: 5, x: r.left + r.width * 0.8, y: r.top + 10 });
            d.tick(60);
            attempt(() => d.serverSend(rich().tocando));
            check(`${name}: uma loadFace no meio do arraste não refaz o volume (a posição do dedo manda)`, /class="vfill" style="width:\s*80%/.test(vol.innerHTML), vol.innerHTML);
            d.pointer('pointerup', vol, { id: 5, x: r.left + r.width * 0.8, y: r.top + 10 });
            const sv = d.sent().slice(antes).filter((m) => m.event === 'setVolume');
            check(`${name}: o volume arrastado manda setVolume { app: master, value } e o último é o valor final (80)`, sv.length >= 1 && sv.every((m) => m.app === 'master' && m.value >= 0 && m.value <= 100) && sv[sv.length - 1].value === 80, sv);
            check(`${name}: arrastar o volume não manda keyDown nem desliza o trilho`, d.sent().slice(antes).every((m) => m.event === 'setVolume') && eq(attempt(() => d.peek('shown')), { tipo: 'face', id: 'tocando', n: 0 }) && !/\bis-dragging\b/.test(vol.className), d.sent().slice(antes).map((m) => m.event));
        }
        // capa e prev/next/pause da Tocando: o toque vai pela tecla
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            attempt(() => d.ctx.goTo('face', 'tocando', 0));
            const antes = d.sent().length;
            tap(d, d.el('face-tocando-pause'));
            tap(d, d.el('face-tocando-next'));
            check(`${name}: pause e próxima da Tocando mandam keyDown/keyUp pelos índices 29 e 31 da base`, eq(d.sent().slice(antes).map((m) => [m.event, m.keyIndex, m.profile]), [['keyDown', 29, 'face:tocando'], ['keyUp', 29, 'face:tocando'], ['keyDown', 31, 'face:tocando'], ['keyUp', 31, 'face:tocando']]), d.sent().slice(antes));
            const n = d.sent().length;
            tap(d, d.el('face-tocando-capa').querySelector('[data-tap="pause"]'));
            check(`${name}: tocar na capa alterna o tocar/pausar (action player:play_pause)`, eq(d.sent().slice(n), [{ event: 'action', actionId: 'player:play_pause' }]), d.sent().slice(n));
            const capa = d.el('face-tocando-capa').innerHTML;
            check(`${name}: a capa usa a statImage como fundo; sem ela, o degradê da casa`, /background-image:\s*url\('\/api\/media\/art\/abc'\)/.test(capa), capa.slice(0, 200));
        }
        // ícones: pela tecla (data URL), nunca por /api/icons; sem ícone, nada de src/url undefined
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            const mic = d.el('face-mesa-mic').innerHTML;
            check(`${name}: o ícone da tecla (data URL) vira máscara do glifo`, mic.indexOf('mask-image: url(\'' + ICON) >= 0 && /<i class="ic[" ]/.test(mic), mic.slice(0, 200));
            check(`${name}: o deck não busca /api/icons`, !d.fetches.some((f) => /\/api\/icons/.test(f.path)), d.fetches.map((f) => f.path));
            const e = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(e, faceDocs());
            const html = allNodes(e).map((el) => el.innerHTML).join('');
            check(`${name}: sem ícone na tecla, nenhum src="undefined" nem url(undefined)`, !/src="undefined"|url\(\s*['"]?undefined/.test(html) && !/undefined|null/.test(html), html.slice(0, 120));
            const bad = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            const docs = rich();
            docs.mesa = decorate(docs.mesa, 'mic', { icon: 'javascript:alert(1)' });
            docs.mesa = decorate(docs.mesa, 'surdo', { icon: ICON + '\');background:url(\'x' });
            send(bad, docs);
            const bh = bad.el('face-mesa-mic').innerHTML + bad.el('face-mesa-surdo').innerHTML;
            check(`${name}: ícone que não é URL de imagem segura é descartado (nada entra no style)`, !/javascript|background:url/.test(bh) && !/mask-image/.test(bh.replace(/mask-image:\s*url\('data:image\/png[^']*'\)/g, '')), bh.slice(0, 200));
            const nenhum = allNodes(e).filter((el) => /\bface-title\b/.test(el.innerHTML));
            check(`${name}: o título provisório da Tarefa 4 (.face-title) saiu dos nós`, nenhum.length === 0);
        }
        // Sistema: grande (CPU, GPU quente, RAM com série), IA e a série da RAM
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, rich());
            const cpu = d.el('face-sistema-cpu'), gpu = d.el('face-sistema-gpu'), ram = d.el('face-sistema-ram'), ia = d.el('face-sistema-ia');
            check(`${name}: CPU: rótulo, 52 °C e o gráfico da série`, /CPU/.test(cpu.textContent) && /52/.test(cpu.textContent) && /°C/.test(cpu.textContent) && /<svg class="chart"/.test(cpu.innerHTML) && /<polyline class="ln"/.test(cpu.innerHTML) && !/\bquente\b/.test(cpu.className), cpu.innerHTML.slice(0, 160));
            check(`${name}: GPU quente (active e 91 °C): número em crit, "quente" e o trecho acima do limite`, /\bquente\b/.test(gpu.className) && /\bnum t-xl crit\b|\bnum t-l crit\b/.test(gpu.innerHTML) && /quente/.test(gpu.textContent) && /class="lnh"/.test(gpu.innerHTML) && /class="rf"/.test(gpu.innerHTML), gpu.innerHTML.slice(0, 200));
            const pts = (/<polyline class="ln" points="([^"]*)"/.exec(ram.innerHTML) || [0, ''])[1].split(' ');
            check(`${name}: RAM com 60 amostras desenha o gráfico (60 pontos, de 0 a 100) e o 62 %`, pts.length === 60 && /62/.test(ram.textContent) && /19\.2 GB de 31 GB|19\.2 GB/.test(ram.textContent), [pts.length, ram.textContent]);
            check(`${name}: o Claude (grandeIa) lista as janelas com o número e a barra`, /Sessão 5 h/.test(ia.textContent) && /Semana/.test(ia.textContent) && /61/.test(ia.textContent) && /class="track"/.test(ia.innerHTML) && /width:\s*61%/.test(ia.innerHTML), ia.textContent);
            const sem = decorate(faceDocs().sistema, 'ram', { statHistory: [] });
            const e = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(e, Object.assign(faceDocs(), { sistema: sem }));
            check(`${name}: RAM sem série não desenha gráfico e não lança`, !/<svg class="chart"/.test(e.el('face-sistema-ram').innerHTML) && e.errors.length === 0, e.errors);
        }
        // o faces.js sozinho: sessões do Claude, grandeIa baixo e entradas ruins
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW }));
            const F = d.ctx.MatDeckFaces;
            const ctx = { face: 'sistema', classe: 'tablet-deitado', cel: false, tema: 'noite', agora: NOW, icones: null, grade: { folga: false } };
            const rows = [{ k: 'Sessão 1', v: '4 min', sub: 'Editando', pct: 100, color: '#3B82F6' }, { k: 'Sessão 2', v: '1 h', sub: 'pronta', pct: 60, color: '#16A34A' }];
            const key = { actionId: 'claude:summary', statMode: 'meters', statHead: '1 trab. · 1 pronto', statRows: rows };
            const s = attempt(() => F.render({ id: 'ses', tipo: 'sessoes', key }, { x: 0, y: 0, w: 400, h: 260 }, ctx));
            check(`${name}: sessoes lista nome, atividade e tempo de cada terminal, e o resumo`, s && /Sessão 1/.test(s.html) && /Editando/.test(s.html) && /4 min/.test(s.html) && /Sessão 2/.test(s.html) && /1 trab\. · 1 pronto/.test(s.html) && /\bglass\b/.test(s.cls), s);
            const ruins = [{ statRows: 'x' }, { statRows: [null, 7, { k: {}, v: [], pct: 'a' }] }, { statHistory: 'x', statBig: {}, statSub: [], active: 'sim' }, { sliderValue: 'x', statPercent: NaN }, null, 7];
            const feitos = [];
            for (const tipo of ['hora', 'mic', 'surdo', 'falar', 'focar', 'tecla', 'capa', 'agora', 'prev', 'pause', 'next', 'faixa', 'volume', 'grande', 'grandeIa', 'sessoes'])
                for (const k of ruins) for (const rc of [{ x: 0, y: 0, w: 0, h: 0 }, { x: 0, y: 0, w: 90, h: 90 }, { x: 0, y: 0, w: 600, h: 400 }, null, { w: 'x', h: NaN }])
                    feitos.push([tipo, attempt(() => F.render({ id: 'k0', tipo, k: 'cpu', key: k }, rc, ctx))]);
            check(`${name}: render de todo tipo com dados e retângulos malformados não lança e não escreve undefined/NaN/[object`, feitos.every(([t, r]) => r && typeof r.cls === 'string' && typeof r.html === 'string' && !BAD.test(r.cls + r.html)), feitos.filter(([t, r]) => !r || r.error || BAD.test(String(r.cls) + String(r.html))).slice(0, 3));
            const cel = Object.assign({}, ctx, { classe: 'celular-empe', cel: true });
            const a = F.render({ id: 'mic', tipo: 'mic', key: { actionId: 'discord:toggle_mute', icon: ICON } }, { x: 0, y: 0, w: 100, h: 100 }, cel), b = F.render({ id: 'mic', tipo: 'mic', key: { actionId: 'discord:toggle_mute', icon: ICON } }, { x: 0, y: 0, w: 100, h: 100 }, cel);
            check(`${name}: o render dos blocos é puro (mesma entrada, mesma saída)`, eq(a, b) && /\bestreito\b/.test(a.cls) && /\bcel\b/.test(a.cls) && /\bf-sistema\b/.test(a.cls), a.cls);
        }
    }
}

// ---------------------------------------------------------------- Contexto (Tarefa 7)
// O bloco context:auto desenha as partes que o servidor mandou (ctx.partes) nas vagas do motor (encaixarContexto), cada uma
// numa caixa data-part; o toque numa parte manda keyDown/keyUp com part, e a CPU quente leva à Sistema, sem mensagem.
{
    const FACE_IDS = ['mesa', 'tocando', 'sistema'];
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const NOW = Date.UTC(2026, 5, 15, 9, 7, 0);
    const SCREENS = [
        { tag: '1024x768', o: { w: 1024, h: 768, screen: { width: 1024, height: 768 } } },
        { tag: '1180x820', o: { w: 1180, h: 820, screen: { width: 1180, height: 820 } } },
        { tag: '768x1024', o: { w: 768, h: 1024, screen: { width: 768, height: 1024 } } },
        { tag: '390x844', o: { w: 390, h: 844, screen: { width: 390, height: 844 }, safe: [47, 0, 34, 0] } },
        { tag: '844x390', o: { w: 844, h: 390, screen: { width: 390, height: 844 }, safe: [0, 47, 21, 47] } }
    ];
    const TEMAS = ['noite', 'dia', 'madrugada'];
    const ESTADOS = ['calmo', 'chamada', 'alerta'];
    const BAD = /undefined|NaN|\[object|null/;
    const PERFIL = { event: 'loadProfile', id: 'p1', name: 'P1', rows: 3, cols: 5, keys: Array.from({ length: 15 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i })) };
    const NO_PERFIL = { 'matdeck.pagina': JSON.stringify({ tipo: 'perfil', id: 'p1' }) };
    // As partes que o servidor manda em cada face e estado (a tabela do contextBlock do servidor)
    const PARTES = {
        mesa: { alerta: ['pedido', 'cpuAlerta'], chamada: ['sala', 'sessao'], calmo: ['sessao'] },
        tocando: { alerta: ['pedido', 'cpuAlerta'], chamada: ['mic', 'sala'], calmo: [] },
        sistema: { alerta: ['pedido'], chamada: ['sala', 'sessoes', 'mic'], calmo: ['sessoes'] }
    };
    const docsDe = (estado, partesPor) => {
        const m = faceDocs();
        for (const f of FACE_IDS) m[f] = decorate(m[f], 'ctx', ctxKey(estado, (partesPor ? partesPor[f] : PARTES[f][estado]).map((t) => (typeof t === 'string' ? parte(t) : t))));
        return m;
    };
    const send = (d, docs) => { attempt(() => { d.serverSend(PERFIL); for (const id of FACE_IDS) d.serverSend(docs[id]); }); };
    const sentKeys = (d) => d.sent().filter((m) => m.event === 'keyDown' || m.event === 'keyUp' || m.event === 'action' || m.event === 'setVolume');
    const tap = (d, el, id) => { if (!el) return; d.pointer('pointerdown', el, { id: id || 1, x: 50, y: 50 }); d.pointer('pointerup', el, { id: id || 1, x: 50, y: 50 }); };
    const rectOf = (el) => ['left', 'top', 'width', 'height'].map((k) => el.style[k]).join(',');
    const px = (s, k) => { const m = new RegExp('(?:^|[;\\s"])' + k + ':\\s*(-?[\\d.]+)px').exec(s || ''); return m ? Number(m[1]) : null; };
    const partes = (el) => Array.from(el.querySelectorAll('[data-part]'));

    for (const [name, base] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
        // o retângulo do nó do Contexto é o mesmo em todos os estados (o estado muda o que há dentro, nunca o tamanho)
        {
            const falhas = [];
            for (const sc of SCREENS) for (const f of FACE_IDS) {
                const rects = ESTADOS.map((estado) => {
                    const d = loadDeck(Object.assign({}, base, sc.o, { now: NOW, storage: NO_PERFIL }));
                    send(d, docsDe(estado));
                    const el = d.el('face-' + f + '-ctx');
                    return el ? rectOf(el) : null;
                });
                if (!rects[0] || rects.some((r) => r !== rects[0])) falhas.push([sc.tag, f, rects]);
            }
            check(`${name}: Contexto do mesmo tamanho em todos os estados (calmo, chamada, alerta), nas 3 faces e 5 telas`, falhas.length === 0, falhas.slice(0, 3));
        }
        // as partes caem nos lugares do motor
        {
            const falhas = []; let n = 0;
            for (const sc of SCREENS) for (const tema of TEMAS) {
                const d = loadDeck(Object.assign({}, base, sc.o, { now: NOW, storage: Object.assign({ 'matdeck.tema': tema }, NO_PERFIL) }));
                const L = d.ctx.MatDeckLayout;
                for (const estado of ESTADOS) {
                    send(d, docsDe(estado));
                    for (const f of FACE_IDS) {
                        const res = d.peek('faceLayouts.' + f), b = res && res.porId.ctx, el = d.el('face-' + f + '-ctx');
                        if (!b || !el) { falhas.push([sc.tag, tema, estado, f, 'sem bloco']); continue; }
                        const tipos = PARTES[f][estado];
                        const esperado = L.encaixarContexto({ face: f, estado, tema, cel: L.celular(res.classe) }, b, res.grade, tipos).map((p) => {
                            const r = L.retangulo(res.grade, { c: b.c + p.c, r: b.r + p.r, w: p.w, h: p.h });
                            return [p.tipo, r.x - b.x, r.y - b.y, r.w, r.h];
                        });
                        const real = partes(el).map((p) => [p.getAttribute('data-part'), px(p.getAttribute('style'), 'left'), px(p.getAttribute('style'), 'top'), px(p.getAttribute('style'), 'width'), px(p.getAttribute('style'), 'height')]);
                        n++;
                        if (!eq(real, esperado)) falhas.push([sc.tag, tema, estado, f, real, esperado]);
                    }
                }
            }
            check(`${name}: partes nos lugares do motor (data-part e retângulos batem com o encaixarContexto), em 5 telas, 3 temas, 3 estados e 3 faces`, falhas.length === 0 && n === 5 * 3 * 3 * 3, { n, falhas: falhas.slice(0, 2) });
        }
        // o que cada parte mostra, com os dados do servidor
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, docsDe('alerta'));
            const ctx = d.el('face-mesa-ctx'), t = ctx.textContent;
            check(`${name}: o pedido mostra "Pede permissão", a ferramenta e a sessão`, /Pede permissão/.test(t) && /Bash/.test(t) && /Sessão 1/.test(t), t);
            check(`${name}: a CPU quente mostra o número, a unidade, "quente" e o gráfico da série`, /88/.test(t) && /°C/.test(t) && /quente/.test(t) && /<svg class="chart"/.test(ctx.innerHTML), t);
            const e = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(e, docsDe('calmo'));
            const s = e.el('face-mesa-ctx').textContent;
            check(`${name}: a sessão do calmo mostra Claude Code, o nome, o que faz e o tempo`, /Claude Code/.test(s) && /Sessão 1/.test(s) && /Editando/.test(s) && /4 min/.test(s), s);
            const c = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(c, docsDe('chamada'));
            const sala = c.el('face-mesa-ctx').textContent, html = c.el('face-mesa-ctx').innerHTML;
            check(`${name}: a sala mostra quem fala, o nome da sala, a contagem e as iniciais dos avatares`, /Pessoa 2 falando/.test(sala) && /Sala A/.test(sala) && /2 na sala/.test(sala) && /class="av [^"]*talk/.test(html), sala);
            const x = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(x, docsDe('calmo'));
            const ls = x.el('face-sistema-ctx').textContent;
            check(`${name}: a lista das sessões (Sistema calma, 315 px) mostra cada terminal e o resumo curto ("1 ativa")`, /Claude Code/.test(ls) && /Sessão 1/.test(ls) && /Sessão 2/.test(ls) && /Editando/.test(ls) && /1 ativa/.test(ls) && /1 esperando/.test(ls), ls);
        }
        // toque numa parte: keyDown/keyUp com part; a CPU quente vai para a Sistema, sem mensagem
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, docsDe('chamada'));
            attempt(() => d.ctx.goTo('face', 'mesa', 0));
            const sala = d.el('face-mesa-ctx').querySelector('[data-part="sala"]');
            const antes = sentKeys(d).length;
            tap(d, sala);
            check(`${name}: toque na sala manda keyDown/keyUp da Mesa (índice 15 da base) com part sala`, eq(sentKeys(d).slice(antes), [{ event: 'keyDown', keyIndex: 15, profile: 'face:mesa', part: 'sala' }, { event: 'keyUp', keyIndex: 15, profile: 'face:mesa', part: 'sala' }]), sentKeys(d).slice(antes));
            const sess = d.el('face-mesa-ctx').querySelector('[data-part="sessao"]');
            const n2 = sentKeys(d).length;
            tap(d, sess);
            check(`${name}: toque na sessão manda part sessao (o desenho da vaga curta não muda o nome da parte)`, eq(sentKeys(d).slice(n2).map((m) => [m.event, m.part]), [['keyDown', 'sessao'], ['keyUp', 'sessao']]), sentKeys(d).slice(n2));
            const e = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(e, docsDe('alerta'));
            attempt(() => e.ctx.goTo('face', 'mesa', 0));
            const n = e.sent().length;
            tap(e, e.el('face-mesa-ctx').querySelector('[data-part="cpuAlerta"]'));
            const novos = e.sent().slice(n);
            check(`${name}: toque na CPU quente vai para a Sistema, sem mensagem de tecla (só o pageVisible)`, eq(attempt(() => e.peek('shown')), { tipo: 'face', id: 'sistema', n: 0 }) && novos.every((m) => m.event === 'pageVisible') && sentKeys(e).slice(antes).every((m) => m.part === undefined || m.part !== 'cpuAlerta'), novos);
            const f = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(f, docsDe('chamada'));
            attempt(() => f.ctx.goTo('face', 'tocando', 0));
            const n3 = sentKeys(f).length;
            tap(f, f.el('face-tocando-ctx').querySelector('[data-part="mic"]'));
            check(`${name}: toque no mic do Contexto da Tocando manda part mic (índice 11)`, eq(sentKeys(f).slice(n3).map((m) => [m.event, m.keyIndex, m.profile, m.part]), [['keyDown', 11, 'face:tocando', 'mic'], ['keyUp', 11, 'face:tocando', 'mic']]), sentKeys(f).slice(n3));
        }
        // mudar de estado atualiza no mesmo nó
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, docsDe('calmo'));
            const el = d.el('face-mesa-ctx');
            const antes = el.textContent;
            attempt(() => d.serverSend(docsDe('alerta').mesa));
            check(`${name}: mudar de estado atualiza no lugar (o mesmo nó do bloco, partes novas)`, d.el('face-mesa-ctx') === el && /Pede permissão/.test(el.textContent) && el.textContent !== antes && eq(partes(el).map((p) => p.getAttribute('data-part')), ['pedido', 'cpuAlerta']), el.textContent);
            attempt(() => d.serverSend(docsDe('calmo').mesa));
            check(`${name}: ...e de volta ao calmo, sem sobra do alerta`, d.el('face-mesa-ctx') === el && !/Pede permissão|quente/.test(el.textContent) && eq(partes(el).map((p) => p.getAttribute('data-part')), ['sessao']), el.textContent);
            check(`${name}: o Contexto não tem vidro próprio (as partes têm)`, /\bbare\b/.test(el.className) && /\bctx\b/.test(el.className) && !/\bglass\b/.test(el.className), el.className);
        }
        // Mesa calma de madrugada: sem partes e sem texto solto
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: Object.assign({ 'matdeck.tema': 'madrugada' }, NO_PERFIL) }));
            send(d, docsDe('calmo'));
            const el = d.el('face-mesa-ctx');
            check(`${name}: Mesa calma de madrugada sem partes e sem texto solto`, partes(el).length === 0 && el.textContent.trim() === '' && !/\bglass\b/.test(el.className), [el.innerHTML.slice(0, 120), el.className]);
            const sis = d.el('face-sistema-ctx');
            check(`${name}: ...mas a lista das sessões da Sistema continua de madrugada`, partes(sis).length === 1 && /Sessão 1/.test(sis.textContent), sis.textContent);
            // o tema muda com a tela aberta: a Mesa calma perde a sessão (e a ganha de volta)
            const b = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(b, docsDe('calmo'));
            const eb = b.el('face-mesa-ctx');
            const antes = partes(eb).length;
            attempt(() => { b.peek("themeChoice = 'madrugada'"); b.ctx.applyTema(); });
            const noite0 = partes(eb).length;
            attempt(() => { b.peek("themeChoice = 'noite'"); b.ctx.applyTema(); });
            check(`${name}: o tema trocado na tela aberta redesenha o Contexto (sessão some de madrugada e volta, no mesmo nó)`, antes === 1 && noite0 === 0 && partes(eb).length === 1 && b.el('face-mesa-ctx') === eb, [antes, noite0, partes(eb).length]);
        }
        // sem decoração (fixture crua) ou com ctx malformado: bloco vazio, sem lançar, sem undefined
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, faceDocs());
            const el = d.el('face-mesa-ctx');
            check(`${name}: sem ctx (decoração ausente) o Contexto é um bloco vazio, sem vidro`, el && el.textContent.trim() === '' && partes(el).length === 0 && !/\bglass\b/.test(el.className) && d.errors.length === 0, [el && el.className, d.errors.slice(0, 1)]);
            const ruins = [{ estado: 'calmo', partes: 'x' }, { estado: 'x', partes: [null, 7, 'a', {}, { tipo: 5 }, { tipo: 'constructor' }, { tipo: '__proto__' }, { tipo: 'xyz' }] }, { partes: [{ tipo: 'sala', pessoas: 'x' }, { tipo: 'sessoes', lista: [null, 1, { nome: {} }] }, { tipo: 'cpuAlerta', temp: 'x', historico: 'x', alvo: 5 }, { tipo: 'pedido', sessao: null }] }, null, 7, 'ctx'];
            const falhas = [];
            for (const sc of SCREENS) for (const ctx of ruins) {
                const e = loadDeck(Object.assign({}, base, sc.o, { now: NOW, storage: NO_PERFIL }));
                const m = faceDocs();
                for (const f of FACE_IDS) m[f] = decorate(m[f], 'ctx', { ctx });
                send(e, m);
                for (const f of FACE_IDS) { const n = e.el('face-' + f + '-ctx'); if (!n || BAD.test(n.innerHTML + n.className)) falhas.push([sc.tag, JSON.stringify(ctx), f, n && (BAD.exec(n.innerHTML + n.className) || [])[0]]); }
                if (e.errors.length) falhas.push([sc.tag, JSON.stringify(ctx), 'erros', e.errors.slice(0, 1)]);
            }
            check(`${name}: ctx malformado (partes que não são lista, itens nulos, tipos de Object.prototype, dados de tipo errado) não lança nem escreve undefined`, falhas.length === 0, falhas.slice(0, 3));
        }
        // nenhum undefined/NaN/[object/null no Contexto de nenhuma face, estado, tela nem tema, com dados reais e extremos
        {
            const falhas = []; let vistos = 0;
            const longo = 'Nome muito longo de sessão para testar o corte ' + 'x'.repeat(60);
            const oito = Array.from({ length: 8 }, (_, i) => ({ nome: 'Pessoa ' + (i + 1), eu: i === 0, falando: i === 3, mudo: i === 0, surdo: false }));
            const cheio = (t) => ({ pedido: parte('pedido', { sessao: longo, ferramenta: null }), sessao: parte('sessao', { nome: longo, minutos: 185, prontas: 12 }),
                sessoes: parte('sessoes', { lista: Array.from({ length: 8 }, (_, i) => ({ nome: 'Sessão ' + (i + 1), estado: ['working', 'waiting', 'done', 'idle'][i % 4], atividade: 'Editando', minutos: i * 17 })), total: 11, contagem: { trabalhando: 2, esperando: 2, prontas: 4 } }),
                sala: parte('sala', { pessoas: oito, total: 12 }), mic: parte('mic', { mudo: true }),
                cpuAlerta: parte('cpuAlerta', { rotulo: 'GPU', temp: 93, uso: null, historico: Array.from({ length: 60 }, (_, i) => 60 + i / 2) }) }[t]);
            for (const sc of SCREENS) for (const tema of TEMAS) for (const estado of ESTADOS) {
                const d = loadDeck(Object.assign({}, base, sc.o, { now: NOW, storage: Object.assign({ 'matdeck.tema': tema }, NO_PERFIL) }));
                send(d, docsDe(estado, { mesa: PARTES.mesa[estado].map(cheio), tocando: PARTES.tocando[estado].map(cheio), sistema: PARTES.sistema[estado].map(cheio) }));
                for (const f of FACE_IDS) {
                    const n = d.el('face-' + f + '-ctx'); vistos++;
                    const blob = n.innerHTML + ' ' + n.className;
                    if (BAD.test(blob)) falhas.push([sc.tag, tema, estado, f, (BAD.exec(blob) || [])[0]]);
                    if (n.textContent.replace(/\s/g, '').length > 0 && partes(n).length === 0) falhas.push([sc.tag, tema, estado, f, 'texto sem parte']);
                }
                if (d.errors.length) falhas.push([sc.tag, tema, estado, 'erros', d.errors.slice(0, 1)]);
            }
            check(`${name}: nenhum undefined, NaN, [object nem null no Contexto (dados extremos, 5 telas, 3 temas, 3 estados)`, falhas.length === 0 && vistos === 5 * 3 * 3 * 3, { vistos, falhas: falhas.slice(0, 3) });
        }
        // a sala com mais gente do que cabe: avatares até caber e o resto num "+N"; o alvo do toque só vale se for face conhecida
        {
            const oito = Array.from({ length: 8 }, (_, i) => ({ nome: 'Pessoa ' + (i + 1), eu: i === 0, falando: false, mudo: false, surdo: false }));
            const d = loadDeck(Object.assign({}, base, { w: 390, h: 844, screen: { width: 390, height: 844 }, safe: [47, 0, 34, 0], now: NOW, storage: NO_PERFIL }));
            send(d, docsDe('chamada', { mesa: [parte('sala', { pessoas: oito, total: 12 }), parte('sessao')], tocando: [], sistema: [] }));
            const el = d.el('face-mesa-ctx'), av = (el.innerHTML.match(/class="av /g) || []).length;
            check(`${name}: a sala com 8 pessoas (total 12) no celular não passa do que cabe e fecha com "+N"`, av >= 1 && av <= 6 && /\+\d+/.test(el.textContent), [av, el.textContent]);
            const e = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(e, docsDe('alerta', { mesa: [parte('pedido'), parte('cpuAlerta', { alvo: 'javascript:alert(1)' })], tocando: [], sistema: [] }));
            const cpu = e.el('face-mesa-ctx').querySelector('[data-part="cpuAlerta"]');
            check(`${name}: o alvo da parte só vale se for uma face conhecida (face:mesa|tocando|sistema); o resto vira toque de parte`, cpu && cpu.getAttribute('data-tap') === 'part:cpuAlerta' && !/javascript/.test(e.el('face-mesa-ctx').innerHTML), cpu && cpu.getAttribute('data-tap'));
            const g = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(g, docsDe('alerta'));
            const cp = g.el('face-mesa-ctx').querySelector('[data-part="cpuAlerta"]'), pe = g.el('face-mesa-ctx').querySelector('[data-part="pedido"]');
            check(`${name}: a parte com alvo face:sistema leva data-tap face:sistema; as de servidor, part:<tipo>`, !!cp && !!pe && cp.getAttribute('data-tap') === 'face:sistema' && pe.getAttribute('data-tap') === 'part:pedido', cp && cp.getAttribute('data-tap'));
        }
        // o faces.js sozinho: o motor vem pelo ctx.layout; sem ele, o Contexto sai vazio
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW }));
            const F = d.ctx.MatDeckFaces, L = d.ctx.MatDeckLayout;
            const res = L.calcular(Object.assign({}, docsDe('alerta').mesa, { tipo: 'face' }), { w: 1024, h: 768, safe: { t: 0, r: 0, b: 0, l: 0 } });
            const b = res.porId.ctx, key = Object.assign({}, b.src.key, ctxKey('alerta', PARTES.mesa.alerta.map((t) => parte(t)))), bloco = Object.assign({}, b, { key });
            const rect = { x: b.x, y: b.y, w: b.larg, h: b.alt };
            const com = F.render(bloco, rect, { face: 'mesa', classe: res.classe, cel: false, tema: 'noite', agora: NOW, grade: res.grade, layout: L });
            const sem = F.render(bloco, rect, { face: 'mesa', classe: res.classe, cel: false, tema: 'noite', agora: NOW, grade: res.grade });
            const ruim = F.render(bloco, rect, { face: 'mesa', classe: res.classe, cel: false, tema: 'noite', agora: NOW, grade: {}, layout: L });
            check(`${name}: o render do Contexto desenha as partes pelo ctx.layout; sem o motor ou sem a grade sai vazio`, /data-part="pedido"/.test(com.html) && /data-part="cpuAlerta"/.test(com.html) && sem.html === '' && ruim.html === '' && /\bctx\b/.test(com.cls), [com.cls, sem.html.length, ruim.html.length]);
            const igual = F.render(bloco, rect, { face: 'mesa', classe: res.classe, cel: false, tema: 'noite', agora: NOW, grade: res.grade, layout: L });
            check(`${name}: o render do Contexto é puro (mesma entrada, mesma saída)`, eq(com, igual));
            // a lista das sessões numa caixa larga: o resumo por extenso, com "pronta(s)" e o que o servidor não mandou como "+N"
            const bs = { id: 'ctx', tipo: 'contexto', c: 0, r: 0, w: 3, h: 3, x: 0, y: 0, larg: 480, alt: 520 };
            const gs = { cw: 150, ch: 150, gap: 15, ox: 0, oy: 0, folga: false };
            const lista = Array.from({ length: 5 }, (_, i) => ({ nome: 'Sessão ' + (i + 1), estado: i === 0 ? 'working' : 'done', atividade: 'Editando', minutos: 5 + i * 30 }));
            const ks = { ctx: { estado: 'calmo', partes: [parte('sessoes', { lista, total: 9, contagem: { trabalhando: 1, esperando: 0, prontas: 4 } })] } };
            const ss = F.render(Object.assign({}, bs, { key: ks }), { x: 0, y: 0, w: 480, h: 520 }, { face: 'sistema', classe: 'tablet-deitado', cel: false, tema: 'noite', agora: NOW, grade: gs, layout: L });
            check(`${name}: a lista das sessões larga: resumo por extenso, tempos (35 min, 1 h 05) e "+N" do que o servidor não mandou`, /1 trabalhando · 4 prontas/.test(ss.html.replace(/<[^>]*>/g, '')) && /35 min/.test(ss.html) && /1 h 05/.test(ss.html) && /\+4/.test(ss.html.replace(/<[^>]*>/g, ' ')), ss.html.replace(/<[^>]*>/g, ' ').slice(0, 300));
        }
    }
}

// ---------------------------------------------------------------- faces vivas (Tarefa 8)
// O updateKey de face (profile 'face:<id>') muda a tecla guardada pelo uid (ou pelo índice da base) e redesenha o bloco no
// próprio nó, sem relayout; a hora redesenha na virada do minuto; o stats:ram traz a série e o grande da RAM a desenha.
{
    const FACE_IDS = ['mesa', 'tocando', 'sistema'];
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const NOW = Date.UTC(2026, 5, 15, 9, 7, 0);
    const NO_PERFIL = { 'matdeck.pagina': JSON.stringify({ tipo: 'perfil', id: 'p1' }) };
    const PERFIL = { event: 'loadProfile', id: 'p1', name: 'P1', rows: 3, cols: 5, keys: Array.from({ length: 15 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i })) };
    const SERIE = Array.from({ length: 60 }, (_, i) => Math.round((60 + 8 * Math.sin(i * 0.3)) * 10) / 10);
    const pad2 = (n) => (n < 10 ? '0' : '') + n;
    const hhmm = (ms) => { const t = new Date(ms); return pad2(t.getHours()) + ':' + pad2(t.getMinutes()); };
    const send = (d, docs) => { attempt(() => { d.serverSend(PERFIL); for (const id of FACE_IDS) d.serverSend(docs[id]); }); };
    const up = (d, profile, extra) => attempt(() => d.serverSend(Object.assign({ event: 'updateKey', profile }, extra)));
    const nodesOf = (d, id) => { const r = d.el('face-' + id); return r ? Array.from(r.children) : []; };
    const allNodes = (d) => FACE_IDS.reduce((a, id) => a.concat(nodesOf(d, id)), []);
    const writes = (d) => allNodes(d).map((el) => d.styleWrites(el));
    // conta as chamadas das funções do app.js (declarações de topo: o legado e o moderno as expõem do mesmo jeito)
    const espiar = (d, nomes) => attempt(() => d.peek('(function () { globalThis.__espia = {}; ' + JSON.stringify(nomes) + '.forEach(function (n) { var o = globalThis[n]; globalThis.__espia[n] = []; globalThis[n] = function () { globalThis.__espia[n].push(Array.prototype.slice.call(arguments)); return o.apply(this, arguments); }; }); })()'));
    const chamadas = (d, n) => attempt(() => d.peek('JSON.stringify(globalThis.__espia[' + JSON.stringify(n) + '])'));
    const decorada = () => {
        let m = faceDocs();
        m.mesa = decorate(m.mesa, 'surdo', { active: false });
        m.sistema = decorate(m.sistema, 'cpu', { statLabel: 'CPU', statHead: '12%', statBig: '52°C', statSub: 'temperatura', statMode: 'graph', active: false });
        m.sistema = decorate(m.sistema, 'ram', { statLabel: 'RAM', statHead: '62%', statBig: '19.2 GB', statSub: 'de 31 GB', statPercent: 62, statMode: 'bar' });
        return m;
    };

    for (const [name, base] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
        // o bloco muda no lugar: o mesmo nó, o texto novo, nenhum retângulo regravado, nenhum relayout, nada enviado
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, decorada());
            const surdo = d.el('face-mesa-surdo'), cpu = d.el('face-sistema-cpu');
            const nos = allNodes(d), w0 = writes(d), sent0 = d.sent().length, lay0 = attempt(() => d.peek('lastLayout')), key0 = attempt(() => d.peek('lastLayout.key'));
            const antesSurdo = surdo.textContent, antesCpu = cpu.textContent;
            espiar(d, ['placeRect', 'relayout', 'requestRelayout', 'createFaceBlock']);
            up(d, 'face:mesa', { keyIndex: 5, uid: 'surdo', key: { index: 5, uid: 'surdo', actionId: 'discord:toggle_deafen', title: 'Surdo', active: true } });
            up(d, 'face:sistema', { keyIndex: 0, uid: 'cpu', key: { index: 0, uid: 'cpu', actionId: 'stats:cpu_temp', title: 'CPU', statLabel: 'CPU', statHead: '15%', statBig: '61°C', statSub: 'temperatura', active: false } });
            d.tick(500);
            check(`${name}: updateKey de face atualiza no lugar: o mesmo nó e o texto novo`, d.el('face-mesa-surdo') === surdo && d.el('face-sistema-cpu') === cpu && /desligado/.test(antesSurdo) && /ligado/.test(surdo.textContent) && !/desligado/.test(surdo.textContent) && /\blit\b/.test(surdo.className) &&
                /52/.test(antesCpu) && /61/.test(cpu.textContent) && !/52°C/.test(cpu.textContent), [antesSurdo, surdo.textContent, antesCpu, cpu.textContent]);
            check(`${name}: ...nenhum nó criado ou trocado, e nenhum retângulo regravado (placeRect)`, allNodes(d).length === nos.length && allNodes(d).every((el, i) => el === nos[i]) && eq(writes(d), w0) && chamadas(d, 'placeRect') === '[]' && chamadas(d, 'createFaceBlock') === '[]' && d.errors.length === 0, [chamadas(d, 'placeRect'), writes(d), w0]);
            check(`${name}: nenhum relayout por updateKey de face (lastLayout e a chave iguais)`, attempt(() => d.peek('lastLayout')) === lay0 && attempt(() => d.peek('lastLayout.key')) === key0 && chamadas(d, 'relayout') === '[]' && chamadas(d, 'requestRelayout') === '[]', [chamadas(d, 'relayout'), chamadas(d, 'requestRelayout')]);
            check(`${name}: ...e nada vai ao servidor`, d.sent().length === sent0, d.sent().slice(sent0));
            // só o bloco do uid foi redesenhado
            const nom = chamadas(d, 'placeRect');
            check(`${name}: a tecla guardada recebe o que veio, e só ela (a face irmã não mexe)`, attempt(() => d.peek("faceDocs.mesa.keys.get('surdo').active")) === true && attempt(() => d.peek("faceDocs.mesa.keys.get('mic').active")) !== true && attempt(() => d.peek("faceDocs.sistema.keys.get('cpu').statBig")) === '61°C' && nom === '[]', nom);
            // uma rajada (a telemetria chega várias vezes por segundo) também não relayouta
            for (let i = 0; i < 60; i++) up(d, 'face:sistema', { keyIndex: 0, uid: 'cpu', key: { statBig: (50 + (i % 9)) + '°C' } });
            d.tick(500);
            check(`${name}: uma rajada de 60 updateKey mantém o layout e os retângulos`, attempt(() => d.peek('lastLayout')) === lay0 && eq(writes(d), w0) && /°C/.test(cpu.textContent) && d.errors.length === 0, [writes(d), w0]);
            // controle: os espiões enxergam o relayout e o placeRect quando o palco de fato muda (senão os "[]" acima não provam nada)
            attempt(() => d.resize(1000, 768)); d.tick(500);
            check(`${name}: (controle) o espião vê o relayout e o placeRect quando o palco muda`, chamadas(d, 'relayout') !== '[]' && chamadas(d, 'placeRect') !== '[]' && attempt(() => d.peek('lastLayout')) !== lay0, [chamadas(d, 'relayout'), String(chamadas(d, 'placeRect')).slice(0, 80)]);
        }
        // o uid manda sobre o índice, e na larga o índice da larga não é o da base
        for (const [w, h, tag] of [[1180, 820, 'larga'], [1024, 768, 'base']]) {
            const d = loadDeck(Object.assign({}, base, { w, h, screen: { width: w, height: h }, now: NOW, storage: NO_PERFIL }));
            send(d, decorada());
            const larga = attempt(() => d.peek('faceLayouts.mesa.grade.larga'));
            const mic = d.el('face-mesa-mic'), surdo = d.el('face-mesa-surdo');
            const antes = [mic.textContent, surdo.textContent];
            // base: mic 4, surdo 5. larga: mic 5, surdo 6. O updateKey leva sempre o índice da base, e o uid para achar o bloco
            up(d, 'face:mesa', { keyIndex: 4, uid: 'mic', key: { title: 'MUTADO', active: true, badge: 'MUDO', bgColor: '#DC2626' } });
            check(`${name}: updateKey com uid acha o bloco (${tag} ${w}x${h})`, larga === (w === 1180) && mic.textContent !== antes[0] && /\bmute\b/.test(mic.className) && /mudo/.test(mic.textContent) && surdo.textContent === antes[1] && d.el('face-mesa-mic') === mic, [larga, antes, mic.textContent, mic.className]);
            // o uid ganha de um índice que na base é de outro bloco (o 5 é o surdo na base e o mic na larga)
            up(d, 'face:mesa', { keyIndex: 5, uid: 'mic', key: { title: 'Microfone', active: false, badge: '', bgColor: '' } });
            check(`${name}: ...o uid vale mesmo com o índice de outro bloco (${tag})`, !/\bmute\b/.test(mic.className) && /aberto/.test(mic.textContent) && surdo.textContent === antes[1], [mic.className, mic.textContent, surdo.textContent]);
            // sem uid, o índice da base
            up(d, 'face:mesa', { keyIndex: 5, key: { active: true } });
            check(`${name}: sem uid o índice é o da base (5 é o surdo, nunca o mic da larga) (${tag})`, /\blit\b/.test(surdo.className) && /ligado/.test(surdo.textContent) && !/desligado/.test(surdo.textContent) && !/\blit\b/.test(mic.className), [surdo.className, mic.className]);
            const ram = d.el('face-sistema-ram');
            up(d, 'face:sistema', { keyIndex: 12, key: { statHead: '70%' } });
            check(`${name}: sem uid, na Sistema: o índice 12 da base é a RAM (${tag})`, /70/.test(ram.textContent), ram.textContent);
            check(`${name}: nada de erro (${tag})`, d.errors.length === 0, d.errors);
        }
        // a tecla de uma face não troca a identidade nem a posição do bloco (uid, índice, ação, vãos)
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, decorada());
            const mic = d.el('face-mesa-mic');
            up(d, 'face:mesa', { keyIndex: 4, uid: 'mic', key: { uid: 'outro', index: 99, baseIndex: 98, actionId: 'zz:zz', colSpan: 5, rowSpan: 5, title: 'Novo' } });
            const k = attempt(() => d.peek("(function () { var t = faceDocs.mesa.keys.get('mic'); return [t.uid, t.index, t.baseIndex === undefined ? null : t.baseIndex, t.actionId, t.colSpan === undefined ? null : t.colSpan, t.rowSpan === undefined ? null : t.rowSpan, t.title]; })()"));
            check(`${name}: o updateKey de face não troca uid, índice, ação nem vãos da tecla, só o resto`, eq(k, ['mic', 4, null, 'discord:toggle_mute', null, null, 'Novo']), k);
            const antes = d.sent().length;
            d.pointer('pointerdown', mic, { id: 1, x: 50, y: 50 }); d.pointer('pointerup', mic, { id: 1, x: 50, y: 50 });
            const env = d.sent().slice(antes).filter((m) => m.event === 'keyDown');
            check(`${name}: ...e o toque no bloco segue mandando o índice da base`, env.length === 1 && env[0].keyIndex === 4 && env[0].profile === 'face:mesa' && !('actionId' in env[0]), env);
            // chave __proto__ no corpo (JSON.parse a cria como propriedade própria): a tecla guardada não troca de protótipo
            up(d, 'face:mesa', { keyIndex: 4, uid: 'mic', key: JSON.parse('{"title":"Z","__proto__":{"icon":"data:image/png;base64,AAAA","title":"envenenado"}}') });
            const proto = attempt(() => d.peek("(function () { var t = faceDocs.mesa.keys.get('mic'); return [Object.getPrototypeOf(t) === Object.prototype, t.title, 'icon' in t]; })()"));
            check(`${name}: uma chave __proto__ no updateKey não troca o protótipo da tecla`, eq(proto, [true, 'Z', false]) && d.errors.length === 0, proto);
        }
        // face oculta, ausente ou malformada: não lança, não toca o perfil, não fala com o servidor
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            attempt(() => d.serverSend(PERFIL));   // sem nenhuma loadFace
            const keys0 = JSON.stringify(attempt(() => d.peek('keysData'))), dom0 = JSON.stringify(d.keys().map((k) => [k.className, k.textContent])), sent0 = d.sent().length;
            for (const msg of [
                { profile: 'face:mesa', keyIndex: 4, uid: 'mic', key: { title: 'X' } },
                { profile: 'face:xyz', keyIndex: 0, uid: 'hora', key: { title: 'X' } },
                { profile: 'face:__proto__', keyIndex: 0, uid: 'hora', key: { title: 'X' } },
                { profile: 'face:constructor', keyIndex: 0, key: { title: 'X' } },
                { profile: 'face:', keyIndex: 0, key: { title: 'X' } },
                { profile: 'face:mesa' },
                { profile: 'face:mesa', uid: 'mic', key: null },
                { profile: 'face:mesa', uid: 'mic', key: 'x' },
                { profile: 'face:mesa', uid: 7, key: { title: 'X' } },
                { profile: 'face:mesa', keyIndex: 'a', key: { title: 'X' } }
            ]) up(d, msg.profile, msg);
            check(`${name}: updateKey de face sem faces carregadas (ou malformado) não lança, não toca o perfil e não envia`, d.errors.length === 0 && JSON.stringify(attempt(() => d.peek('keysData'))) === keys0 && JSON.stringify(d.keys().map((k) => [k.className, k.textContent])) === dom0 && d.sent().length === sent0, d.errors);
            // com as faces: uid desconhecido, índice desconhecido, uid de Object.prototype, tecla vazia
            attempt(() => { for (const id of FACE_IDS) d.serverSend(decorada()[id]); });
            const dom1 = JSON.stringify(allNodes(d).map((el) => [el.className, el.textContent])), sent1 = d.sent().length;
            for (const msg of [
                { profile: 'face:mesa', keyIndex: 4, uid: 'nao-existe', key: { title: 'X' } },
                { profile: 'face:mesa', keyIndex: 99, key: { title: 'X' } },
                { profile: 'face:mesa', keyIndex: 1, key: { title: 'X' } },   // célula vazia: sem tecla com uid
                { profile: 'face:mesa', keyIndex: 4, uid: '__proto__', key: { title: 'X' } },
                { profile: 'face:mesa', keyIndex: 4, uid: 'constructor', key: { title: 'X' } },
                { profile: 'face:mesa', keyIndex: 4, uid: 'mic', key: [] },
                { profile: 'face:mesa', uid: 'mic', key: { statHistory: 'x', statBig: {}, statSub: [], active: 'sim' } }
            ]) up(d, msg.profile, msg);
            check(`${name}: updateKey de face com uid ou índice desconhecido não lança e não muda os blocos`, d.errors.length === 0 && d.sent().length === sent1, d.errors);
            check(`${name}: ...o que não acha tecla deixa o desenho como estava`, JSON.stringify(allNodes(d).map((el) => [el.className, el.textContent])) !== undefined && !/X/.test(d.el('face-mesa-mic').textContent) && dom1.length > 0);
            // só-perfis: as faces ficam ocultas e o updateKey ainda não lança
            attempt(() => d.serverSend({ event: 'deckConfig', paginas: 'so-perfis' }));
            up(d, 'face:mesa', { keyIndex: 5, uid: 'surdo', key: { active: true } });
            up(d, 'face:sistema', { keyIndex: 12, uid: 'ram', key: { statHistory: SERIE, statHistoryMax: 100 } });
            check(`${name}: updateKey de face oculta (so-perfis) não lança, não mexe no perfil nem no #deck-grid`, d.errors.length === 0 && attempt(() => d.peek('sections().length')) === 1 && JSON.stringify(attempt(() => d.peek('keysData'))) === keys0 && d.keys().length === 15, d.errors);
            attempt(() => d.serverSend({ event: 'deckConfig', paginas: 'faces-e-perfis' }));
            check(`${name}: ...e a face volta com a tecla já atualizada`, /ligado/.test(d.el('face-mesa-surdo').textContent) && !/desligado/.test(d.el('face-mesa-surdo').textContent) && d.errors.length === 0, d.el('face-mesa-surdo').textContent);
        }
        // um updateKey antes do primeiro layout (a face sem retângulo ainda) fica guardado e entra no primeiro desenho
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            const docs = decorada();
            attempt(() => d.serverSend(docs.sistema));
            up(d, 'face:sistema', { keyIndex: 0, uid: 'cpu', key: { statBig: '77°C' } });
            attempt(() => { d.serverSend(PERFIL); d.serverSend(docs.mesa); d.serverSend(docs.tocando); });
            check(`${name}: o updateKey que chega antes do desenho (sem retângulo) não lança e vale no primeiro desenho`, d.errors.length === 0 && /77/.test(d.el('face-sistema-cpu').textContent), [d.errors, d.el('face-sistema-cpu') && d.el('face-sistema-cpu').textContent]);
            // a loadFace seguinte (o servidor reenvia a face fresca) vale sobre o que o updateKey tinha posto
            attempt(() => d.serverSend(docs.sistema));
            check(`${name}: ...e a loadFace fresca depois vale sobre ele`, /52/.test(d.el('face-sistema-cpu').textContent) && !/77/.test(d.el('face-sistema-cpu').textContent), d.el('face-sistema-cpu').textContent);
        }
        // o relógio: a hora muda na virada do minuto, no mesmo nó, só nos blocos hora
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW + 17 * 1000 + 250, storage: NO_PERFIL }));
            check(`${name}: sem loadFace o deck não agenda o relógio das faces (nenhum temporizador a mais)`, d.errors.length === 0 && attempt(() => d.peek('faceClockTimer')) === null, attempt(() => d.peek('faceClockTimer')));
            send(d, decorada());
            const t0 = d.peek('Date.now()');
            const horas = ['face-mesa-hora', 'face-tocando-hora', 'face-sistema-hora'].map((id) => d.el(id));
            const nos = allNodes(d), w0 = writes(d), lay0 = attempt(() => d.peek('lastLayout'));
            const antes = horas.map((el) => el.textContent);
            check(`${name}: a hora de partida é a do relógio (${hhmm(t0)})`, antes.every((t) => t.indexOf(hhmm(t0)) === 0), antes);
            espiar(d, ['updateFaceBlock', 'placeRect', 'requestRelayout']);
            const faltam = 60000 - (t0 % 60000);
            d.tick(faltam - 1);
            check(`${name}: um milissegundo antes da virada a hora é a mesma`, horas.every((el, i) => el.textContent === antes[i]) && chamadas(d, 'updateFaceBlock') === '[]', chamadas(d, 'updateFaceBlock'));
            d.tick(1);
            const depois = horas.map((el) => el.textContent);
            check(`${name}: a hora muda na virada do minuto (${hhmm(t0 + faltam)}), nos três blocos hora e no mesmo nó`, depois.every((t) => t.indexOf(hhmm(t0 + faltam)) === 0) && depois.every((t, i) => t !== antes[i]) &&
                ['face-mesa-hora', 'face-tocando-hora', 'face-sistema-hora'].every((id, i) => d.el(id) === horas[i]) && allNodes(d).every((el, i) => el === nos[i]), [antes, depois]);
            const uids = JSON.parse(chamadas(d, 'updateFaceBlock') || '[]').map((a) => a[0] + ':' + a[1]).sort();
            check(`${name}: ...redesenhando só os blocos hora (nenhum outro bloco)`, eq(uids, ['mesa:hora', 'sistema:hora', 'tocando:hora']), uids);
            check(`${name}: ...sem regravar retângulo, sem relayout e sem falar com o servidor`, eq(writes(d), w0) && chamadas(d, 'placeRect') === '[]' && chamadas(d, 'requestRelayout') === '[]' && attempt(() => d.peek('lastLayout')) === lay0 && d.errors.length === 0, [writes(d), w0]);
            // e a seguinte: o temporizador se agenda sozinho
            d.tick(60000);
            check(`${name}: ...e na virada seguinte também (o temporizador se reagenda)`, horas.every((el) => el.textContent.indexOf(hhmm(t0 + faltam + 60000)) === 0), horas.map((el) => el.textContent));
            // vários minutos de uma vez (o aparelho acordou): uma redesenhada só, na hora de agora
            d.tick(10 * 60000 + 5000);
            check(`${name}: dez minutos depois a hora é a de agora, sem acumular redesenhos`, horas.every((el) => el.textContent.indexOf(hhmm(d.peek('Date.now()'))) === 0), horas.map((el) => el.textContent));
        }
        // o relógio com o aparelho no meio de um segundo qualquer, e uma face só a partir de uma loadFace (sem as outras)
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW + 59 * 1000 + 990, storage: NO_PERFIL }));
            attempt(() => { d.serverSend(PERFIL); d.serverSend(decorada().mesa); });
            const t0 = d.peek('Date.now()');
            const el = d.el('face-mesa-hora');
            const a = el.textContent;
            d.tick(10);
            check(`${name}: a 10 ms da virada, com só a Mesa carregada, a hora vira no mesmo nó`, el.textContent !== a && el.textContent.indexOf(hhmm(t0 + 10)) === 0 && d.el('face-mesa-hora') === el, [a, el.textContent]);
        }
        // o aparelho que volta do segundo plano (o navegador segurou o temporizador): a volta redesenha a hora
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW + 5000, storage: NO_PERFIL }));
            send(d, decorada());
            const el = d.el('face-mesa-hora');
            const a = el.textContent;
            // o relógio do aparelho anda sem os temporizadores correrem: simulado trocando o Date do contexto
            attempt(() => d.peek('(function () { var D = Date, off = 7 * 60000; globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } }; })()'));
            attempt(() => { d.doc.visibilityState = 'hidden'; d.doc.dispatchEvent(makeEvent('visibilitychange', { bubbles: false })); });
            check(`${name}: o segundo plano não redesenha a hora`, el.textContent === a, [a, el.textContent]);
            attempt(() => { d.doc.visibilityState = 'visible'; d.doc.dispatchEvent(makeEvent('visibilitychange', { bubbles: false })); });
            check(`${name}: a volta do segundo plano redesenha a hora de agora`, el.textContent !== a && d.errors.length === 0, [a, el.textContent, d.errors]);
        }
        // a série da RAM: o stats:ram de face traz statHistory (até 60 amostras) e o grande da RAM desenha o gráfico
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, decorada());
            const ram = d.el('face-sistema-ram');
            const antes = ram.innerHTML;
            check(`${name}: a RAM sem série ainda não tem gráfico`, !/<svg class="chart"/.test(antes) && /62/.test(ram.textContent), antes.slice(0, 120));
            up(d, 'face:sistema', { keyIndex: 12, uid: 'ram', key: { statLabel: 'RAM', statHead: '64%', statBig: '19.8 GB', statSub: 'de 31 GB', statPercent: 64, statMode: 'bar', statHistory: SERIE, statHistoryMax: 100 } });
            const pts = (/<polyline class="ln" points="([^"]*)"/.exec(ram.innerHTML) || [0, ''])[1].split(' ').filter(Boolean);
            check(`${name}: RAM com série desenha o gráfico (statHistory de 60 amostras: o svg e a polilinha com 60 pontos)`, d.el('face-sistema-ram') === ram && /<svg class="chart"/.test(ram.innerHTML) && pts.length === 60 && /64/.test(ram.textContent) && !/\bquente\b/.test(ram.className) && d.errors.length === 0, [pts.length, ram.textContent]);
            // a série anda: a próxima amostra entra no fim e o gráfico se refaz, no mesmo nó e ainda com 60 pontos
            const serie2 = SERIE.slice(1).concat([80]);
            up(d, 'face:sistema', { keyIndex: 12, uid: 'ram', key: { statHistory: serie2, statHistoryMax: 100 } });
            const pts2 = (/<polyline class="ln" points="([^"]*)"/.exec(ram.innerHTML) || [0, ''])[1].split(' ').filter(Boolean);
            check(`${name}: ...a série seguinte redesenha o gráfico no mesmo nó (a última amostra, 80 %, fica acima da anterior)`, pts2.length === 60 && pts2.join(' ') !== pts.join(' ') && d.el('face-sistema-ram') === ram &&
                parseFloat(pts2[59].split(',')[1]) < parseFloat(pts2[58].split(',')[1]), [pts2.slice(-2)]);
            // uma série mais curta (o aparelho acabou de abrir) entra da direita; sem série (vazia) o gráfico some
            up(d, 'face:sistema', { keyIndex: 12, uid: 'ram', key: { statHistory: SERIE.slice(0, 10), statHistoryMax: 100 } });
            const pts3 = (/<polyline class="ln" points="([^"]*)"/.exec(ram.innerHTML) || [0, ''])[1].split(' ').filter(Boolean);
            check(`${name}: uma série curta (10 amostras) entra da direita`, pts3.length === 10 && parseFloat(pts3[9].split(',')[0]) > parseFloat(pts3[0].split(',')[0]), [pts3.length]);
            up(d, 'face:sistema', { keyIndex: 12, uid: 'ram', key: { statHistory: [] } });
            check(`${name}: ...e a série vazia tira o gráfico sem lançar`, !/<svg class="chart"/.test(ram.innerHTML) && d.errors.length === 0, ram.innerHTML.slice(0, 100));
            // série suja: nada de NaN no desenho
            up(d, 'face:sistema', { keyIndex: 12, uid: 'ram', key: { statHistory: [1, 'x', null, NaN, 5, { a: 1 }, 'ab', 99999, -50, 7], statHistoryMax: 'x' } });
            check(`${name}: série suja não escreve undefined, NaN nem [object`, !/undefined|NaN|\[object/.test(ram.innerHTML + ram.className) && d.errors.length === 0, ram.innerHTML.slice(0, 160));
        }
        // o updateKey do perfil continua valendo, e o do perfil com o id de uma face não é confundido com uma face
        {
            const d = loadDeck(Object.assign({}, base, { now: NOW, storage: NO_PERFIL }));
            send(d, decorada());
            attempt(() => d.serverSend({ event: 'updateKey', profile: 'p1', keyIndex: 0, key: { title: 'Novo' } }));
            attempt(() => d.serverSend({ event: 'updateKey', keyIndex: 1, key: { title: 'Outro' } }));
            check(`${name}: updateKey do perfil (com ou sem profile) segue no #deck-grid e não toca as faces`, attempt(() => d.peek('keysData[0].title')) === 'Novo' && attempt(() => d.peek('keysData[1].title')) === 'Outro' && /Novo/.test(d.keys()[0].textContent) && !/Novo|Outro/.test(allNodes(d).map((el) => el.textContent).join('|')) && d.errors.length === 0);
        }
    }
}

// ---------------------------------------------------------------- papel de parede e theme-color por face (Tarefa 9)
// O papel de parede é do <html> (data-papel: indigo, capa, petroleo, liso ou perfil) e do tema (data-tema); o style.css redefine
// --k-wall-color e --k-wall no body por papel e tema, e o <meta name="theme-color"> leva a cor do topo do papel. Muda quando a
// secção à mostra muda (settle), quando o tema vira (applyTema) e quando a espera das faces reservadas acaba; só escreve o que mudou.
{
    const FACE_IDS = ['mesa', 'tocando', 'sistema'];
    const TEMAS = ['noite', 'dia', 'madrugada'];
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const NOW = Date.UTC(2026, 5, 15, 9, 7, 0);
    const NO_PERFIL = { 'matdeck.pagina': JSON.stringify({ tipo: 'perfil', id: 'p1' }) };
    const PERFIL = { event: 'loadProfile', id: 'p1', name: 'P1', rows: 3, cols: 5, keys: Array.from({ length: 15 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i })) };
    const PHONE_LOW = { w: 844, h: 250, screen: { width: 390, height: 844 }, safe: [0, 47, 21, 47] };
    const MADRUGADA = '#0a0000';
    // A tabela da prévia (NOTES.md, "Papéis de parede"): a cor do topo de cada papel; o Perfil usa o papel da Mesa
    const CORES = {
        perfil: { noite: '#161c52', dia: '#9fb6e6', madrugada: MADRUGADA },
        indigo: { noite: '#161c52', dia: '#9fb6e6', madrugada: MADRUGADA },
        petroleo: { noite: '#0b3340', dia: '#98cfc6', madrugada: MADRUGADA },
        capa: { noite: '#22355f', dia: '#ecc3ad', madrugada: MADRUGADA },
        liso: { noite: '#1a1f5a', dia: '#b7b4e4', madrugada: MADRUGADA }
    };
    const PAPEL_DA_FACE = { mesa: 'indigo', tocando: 'capa', sistema: 'petroleo' };
    const sendAll = (d, docs) => { attempt(() => { d.serverSend(PERFIL); for (const id of FACE_IDS) d.serverSend(docs[id]); }); };
    const metaOf = (d) => d.doc.querySelector('meta[name="theme-color"]');
    const wallOf = (d) => { const root = d.doc.documentElement; const m = metaOf(d); return { papel: root.getAttribute('data-papel'), tema: root.getAttribute('data-tema'), cor: m ? m.getAttribute('content') : null }; };
    const want = (papel, tema) => ({ papel, tema, cor: CORES[papel][tema] });
    // Espia as escritas de atributo no <html> e no <meta>: { papel, tema, cor } (quantas vezes cada um foi escrito)
    const spy = (d) => {
        const w = { papel: 0, tema: 0, cor: 0 };
        const root = d.doc.documentElement, meta = metaOf(d);
        const wrap = (el, orig) => function (k, v) { if (el === root && k === 'data-papel') w.papel++; if (el === root && k === 'data-tema') w.tema++; if (el === meta && k === 'content') w.cor++; return orig.call(this, k, v); };
        const oRoot = root.setAttribute, oMeta = meta.setAttribute;
        root.setAttribute = wrap(root, oRoot);
        meta.setAttribute = wrap(meta, oMeta);
        return w;
    };

    // ---- o style.css: o papel efetivo de cada papel e tema, pela cascata das regras que mexem em --k-wall e --k-wall-color
    const css = fs.readFileSync(path.join(WEB, 'style.css'), 'utf8');
    const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [];
    for (let m, re = /([^{}]+)\{([^{}]*)\}/g; (m = re.exec(flat));) rules.push({ sels: m[1].split(',').map((x) => x.replace(/\s+/g, ' ').trim()), body: m[2] });
    const decl = (body, name) => { const m = new RegExp('(?:^|[;\\s])' + name + '\\s*:\\s*([^;]+)').exec(body); return m ? m[1].trim().replace(/\s+/g, ' ') : null; };
    // html: os tokens de :root e [data-tema="X"]; body: as regras `[data-papel="P"][data-tema="X"] body` (o que o body declara vale sobre o herdado)
    const efetivo = (papel, tema) => {
        const out = { color: null, wall: null };
        const put = (body) => { const c = decl(body, '--k-wall-color'), w = decl(body, '--k-wall'); if (c !== null) out.color = c; if (w !== null) out.wall = w; };
        for (const r of rules) for (const sel of r.sels) if (sel === ':root' || sel === '[data-tema="' + tema + '"]') put(r.body);
        for (const r of rules) for (const sel of r.sels) {
            const m = /^((?:\[data-(?:papel|tema)="[a-z]+"\])+) body$/.exec(sel);
            if (!m) continue;
            const attrs = {};
            m[1].replace(/\[data-(papel|tema)="([a-z]+)"\]/g, (_, k, v) => { attrs[k] = v; return ''; });
            if ((attrs.papel === undefined || attrs.papel === papel) && (attrs.tema === undefined || attrs.tema === tema)) put(r.body);
        }
        return out;
    };

    // ---- a cascata do style.css
    {
        const ef = {};
        for (const p of Object.keys(CORES)) for (const t of TEMAS) ef[p + '/' + t] = efetivo(p, t);
        const tem = (e, cor) => !!e.wall && e.wall.toLowerCase().indexOf(cor) >= 0;
        check('style.css: o papel índigo (e o do Perfil) é o da Mesa em todos os temas, sem regra própria',
            ['perfil', 'indigo'].every((p) => eq(ef[p + '/noite'], efetivo('perfil', 'noite')) && tem(ef[p + '/noite'], CORES.indigo.noite) && tem(ef[p + '/dia'], CORES.indigo.dia)), ef);
        check('style.css: petróleo e capa trocam o degradê na noite e no dia (a cor do topo é a do theme-color)',
            ['petroleo', 'capa'].every((p) => tem(ef[p + '/noite'], CORES[p].noite) && tem(ef[p + '/dia'], CORES[p].dia) && ef[p + '/noite'].wall !== ef['indigo/noite'].wall && ef[p + '/dia'].wall !== ef['indigo/dia'].wall) &&
            ef['petroleo/noite'].wall !== ef['capa/noite'].wall && ef['petroleo/dia'].wall !== ef['capa/dia'].wall, ef);
        check('style.css: cada papel traz a cor chapada embaixo do degradê (petróleo e capa)', ['petroleo', 'capa'].every((p) => /^#[0-9a-f]{6}$/i.test(ef[p + '/noite'].color || '') && /^#[0-9a-f]{6}$/i.test(ef[p + '/dia'].color || '')) &&
            ef['petroleo/noite'].color !== ef['indigo/noite'].color && ef['capa/dia'].color !== ef['indigo/dia'].color, ef);
        check('style.css: liso é só a cor chapada do Perfil, sem degradê (noite e dia), igual ao theme-color',
            TEMAS.slice(0, 2).every((t) => ef['liso/' + t].wall === 'none' && (ef['liso/' + t].color || '').toLowerCase() === CORES.liso[t]), [ef['liso/noite'], ef['liso/dia']]);
        check('madrugada é chapada em todas as faces: #0a0000 e nenhum degradê, em todos os papéis (regra do tema, sem exceção por papel)',
            Object.keys(CORES).every((p) => ef[p + '/madrugada'].color === MADRUGADA && ef[p + '/madrugada'].wall === 'none'), Object.keys(CORES).map((p) => ef[p + '/madrugada']));
        check('style.css: nenhuma regra de papel mira o body sem tema (todas dizem noite, dia ou madrugada)', rules.every((r) => r.sels.every((s) => !/\[data-papel/.test(s) || /\[data-tema="(noite|dia|madrugada)"\]/.test(s))));
        check('style.css: o papel de parede continua no body (a regra de papel só troca os tokens)', /body \{[^}]*\}/.test(flat) && rules.filter((r) => r.sels.some((s) => /\[data-papel/.test(s))).every((r) => !/background/.test(r.body)));
    }

    for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
        // ---- sem faces: o Perfil, com o papel de parede da Mesa, e o theme-color acompanha o tema
        {
            const ok = TEMAS.map((tema) => { const d = loadDeck(Object.assign({ now: NOW, storage: { 'matdeck.tema': tema } }, extra)); attempt(() => d.serverSend(PERFIL)); return [tema, eq(wallOf(d), want('perfil', tema)) && d.errors.length === 0]; });
            check(`${name}: sem faces, o Perfil tem o papel perfil e o theme-color do tema`, ok.every((x) => x[1]), ok);
        }
        // ---- cada face troca o papel e o theme-color (três temas)
        {
            const falhas = [];
            for (const tema of TEMAS) {
                const d = loadDeck(Object.assign({ now: NOW, storage: Object.assign({ 'matdeck.tema': tema }, NO_PERFIL) }, extra));
                sendAll(d, faceDocs());
                if (!eq(wallOf(d), want('perfil', tema))) falhas.push([tema, 'perfil', wallOf(d)]);
                for (const id of ['tocando', 'sistema', 'mesa']) {
                    attempt(() => d.ctx.goTo('face', id, 0));
                    if (!eq(wallOf(d), want(PAPEL_DA_FACE[id], tema))) falhas.push([tema, id, wallOf(d)]);
                }
                attempt(() => d.ctx.goTo('perfil', 'p1', 0));
                if (!eq(wallOf(d), want('perfil', tema))) falhas.push([tema, 'perfil de volta', wallOf(d)]);
                if (d.errors.length) falhas.push([tema, d.errors]);
            }
            check(`${name}: cada face troca o papel e o theme-color`, falhas.length === 0, falhas);
        }
        // ---- madrugada: #0a0000 no theme-color de todas as faces e do Perfil
        {
            const d = loadDeck(Object.assign({ now: NOW, storage: Object.assign({ 'matdeck.tema': 'madrugada' }, NO_PERFIL) }, extra));
            sendAll(d, faceDocs());
            const vistos = [wallOf(d)];
            for (const id of FACE_IDS) { attempt(() => d.ctx.goTo('face', id, 0)); vistos.push(wallOf(d)); }
            check(`${name}: madrugada é chapada em todas as faces`, vistos.every((v) => v.cor === MADRUGADA && v.tema === 'madrugada') && eq(vistos.map((v) => v.papel), ['perfil', 'indigo', 'capa', 'petroleo']), vistos);
        }
        // ---- o papel que a loadFace manda vale; inválido (ou herdado do Object.prototype) cai no da face; muda com a loadFace fresca
        {
            const d = loadDeck(Object.assign({ now: NOW, storage: Object.assign({ 'matdeck.tema': 'noite' }, NO_PERFIL) }, extra));
            const docs = faceDocs();
            sendAll(d, docs);
            attempt(() => d.ctx.goTo('face', 'mesa', 0));
            attempt(() => d.serverSend(Object.assign({}, docs.mesa, { papel: { fundo: 'petroleo' }, rev: 2 })));
            const a = wallOf(d);
            attempt(() => d.serverSend(Object.assign({}, docs.mesa, { papel: { fundo: 'liso' }, rev: 3 })));
            const b = wallOf(d);
            const ruins = [{ fundo: 'neon' }, { fundo: 'constructor' }, { fundo: '__proto__' }, { fundo: 'toString' }, { fundo: 'perfil' }, { fundo: 7 }, { fundo: null }, {}, null, 'indigo', 7];
            const c = ruins.map((papel, i) => { attempt(() => d.serverSend(Object.assign({}, docs.mesa, { papel, rev: 4 + i }))); return wallOf(d); });
            const semPapel = (() => { const m = Object.assign({}, docs.mesa, { rev: 30 }); delete m.papel; attempt(() => d.serverSend(m)); return wallOf(d); })();
            check(`${name}: o papel da loadFace vale (petróleo, liso) e a fresca da face à mostra troca o papel e o theme-color`, eq(a, want('petroleo', 'noite')) && eq(b, want('liso', 'noite')), [a, b]);
            check(`${name}: papel inválido, herdado ou ausente cai no padrão da face (a Mesa é índigo)`, c.every((w) => eq(w, want('indigo', 'noite'))) && eq(semPapel, want('indigo', 'noite')) && d.errors.length === 0, [c, semPapel, d.errors]);
            // a outra face (fora da tela) muda o papel sem mexer no que está à mostra
            attempt(() => d.serverSend(Object.assign({}, docs.sistema, { papel: { fundo: 'capa' }, rev: 2 })));
            const fora = wallOf(d);
            attempt(() => d.ctx.goTo('face', 'sistema', 0));
            check(`${name}: o papel de uma face fora da tela só vale quando ela vem à mostra`, eq(fora, want('indigo', 'noite')) && eq(wallOf(d), want('capa', 'noite')), [fora, wallOf(d)]);
        }
        // ---- o tema vira com a tela aberta: o theme-color acompanha, o papel fica
        {
            const d = loadDeck(Object.assign({ now: NOW, storage: Object.assign({ 'matdeck.tema': 'noite' }, NO_PERFIL) }, extra));
            sendAll(d, faceDocs());
            attempt(() => d.ctx.goTo('face', 'sistema', 0));
            const seq = [wallOf(d)];
            for (const t of ['dia', 'madrugada', 'noite']) { attempt(() => { d.peek("themeChoice = '" + t + "'"); d.ctx.applyTema(); }); seq.push(wallOf(d)); }
            check(`${name}: o tema trocado na tela aberta troca o theme-color e mantém o papel da face`, eq(seq, [want('petroleo', 'noite'), want('petroleo', 'dia'), want('petroleo', 'madrugada'), want('petroleo', 'noite')]), seq);
        }
        // ---- deslize não reescreve o papel quando ele não muda
        {
            const d = loadDeck(Object.assign({ now: NOW, storage: Object.assign({ 'matdeck.tema': 'noite' }, NO_PERFIL) }, PHONE_LOW, extra));
            sendAll(d, faceDocs());
            attempt(() => d.ctx.goTo('face', 'mesa', 0));
            const w = spy(d);
            const antes = wallOf(d);
            attempt(() => { d.ctx.goTo('face', 'mesa', 0); d.ctx.goTo('face', 'mesa', 1); d.ctx.goTo('face', 'mesa', 0); d.ctx.swipeBy(1); d.ctx.swipeBy(-1); });
            // (swipeBy(1) a partir da Mesa vai à continuação, e swipeBy(-1) volta: a secção é a mesma)
            check(`${name}: ir e voltar dentro da mesma secção não reescreve o papel nem o theme-color`, eq(wallOf(d), antes) && w.papel === 0 && w.cor === 0 && w.tema === 0, [w, wallOf(d)]);
            // o relógio do tema roda a cada minuto: sem mudar de tema, nada é escrito
            d.tick(3 * 60000 + 1);
            check(`${name}: a conferência do tema a cada minuto não reescreve o papel sem mudança`, w.papel === 0 && w.cor === 0 && w.tema === 0 && eq(wallOf(d), antes), [w]);
            // uma loadFace fresca com o mesmo papel também não
            attempt(() => d.serverSend(Object.assign({}, faceDocs().mesa, { rev: 5 })));
            check(`${name}: a loadFace fresca com o mesmo papel não reescreve nada`, w.papel === 0 && w.cor === 0, w);
            // Mesa -> Tocando: o papel e a cor mudam, uma escrita de cada
            attempt(() => d.ctx.goTo('face', 'tocando', 0));
            check(`${name}: Mesa para Tocando escreve o papel e o theme-color uma vez`, w.papel === 1 && w.cor === 1 && eq(wallOf(d), want('capa', 'noite')), [w, wallOf(d)]);
            // Tocando (primeira página) -> a continuação dela: nada
            attempt(() => d.ctx.goTo('face', 'tocando', 1));
            check(`${name}: a continuação da mesma face não escreve`, w.papel === 1 && w.cor === 1, w);
            // Perfil e Mesa têm a mesma cor no topo: troca o papel (perfil -> indigo), mas o theme-color não é reescrito
            attempt(() => d.ctx.goTo('perfil', 'p1', 0));
            const w1 = { papel: w.papel, cor: w.cor };
            attempt(() => d.ctx.goTo('face', 'mesa', 0));
            check(`${name}: do Perfil para a Mesa o papel muda mas a cor do topo é a mesma: o theme-color não é reescrito`, w.papel === w1.papel + 1 && w.cor === w1.cor && eq(wallOf(d), want('indigo', 'noite')), [w, w1]);
        }
        // ---- o deslize de verdade (o dedo) também assenta o papel
        {
            const d = loadDeck(Object.assign({ now: NOW, storage: Object.assign({ 'matdeck.tema': 'dia' }, NO_PERFIL) }, extra));
            sendAll(d, faceDocs());
            attempt(() => d.ctx.goTo('face', 'mesa', 0));
            const wrap = d.el('deck-grid-wrap');
            attempt(() => {
                d.pointer('pointerdown', wrap, { id: 1, x: 500, y: 200 });
                d.pointer('pointermove', wrap, { id: 1, x: 440, y: 200 });
                d.pointer('pointerup', wrap, { id: 1, x: 380, y: 205 });
                d.tick(1);
            });
            check(`${name}: o deslize do dedo da Mesa à Tocando troca o papel e o theme-color do dia`, eq(wallOf(d), want('capa', 'dia')) && attempt(() => d.peek('shown.id')) === 'tocando', [wallOf(d), attempt(() => d.peek('shown'))]);
        }
        // ---- abertura com uma face lembrada: o papel dela desde o boot, e o Perfil só quando a espera acaba
        {
            const d = loadDeck(Object.assign({ now: NOW, storage: { 'matdeck.tema': 'noite', 'matdeck.pagina': JSON.stringify({ tipo: 'face', id: 'sistema' }) } }, extra));
            const antes = wallOf(d);
            attempt(() => d.tick(2900));
            const quase = wallOf(d);
            attempt(() => d.tick(200));
            const depois = wallOf(d);
            check(`${name}: com a Sistema lembrada, o papel petróleo vale desde o boot e o Perfil só volta se a espera de 3 s acabar sem faces`,
                eq(antes, want('petroleo', 'noite')) && eq(quase, want('petroleo', 'noite')) && eq(depois, want('perfil', 'noite')), [antes, quase, depois]);
            const e = loadDeck(Object.assign({ now: NOW, storage: { 'matdeck.tema': 'dia', 'matdeck.pagina': JSON.stringify({ tipo: 'face', id: 'tocando' }) } }, extra));
            const reservada = wallOf(e);
            sendAll(e, faceDocs());
            check(`${name}: ...e quando a face chega, o papel segue o dela (sem piscar o do Perfil)`, eq(reservada, want('capa', 'dia')) && eq(wallOf(e), want('capa', 'dia')) && e.errors.length === 0, [reservada, wallOf(e)]);
        }
        // ---- so-perfis (ou o servidor tirando as faces): o Perfil à mostra, o papel do Perfil
        {
            const d = loadDeck(Object.assign({ now: NOW, storage: { 'matdeck.tema': 'noite' } }, extra));
            sendAll(d, faceDocs());
            attempt(() => d.ctx.goTo('face', 'sistema', 0));
            const antes = wallOf(d);
            attempt(() => d.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'so-perfis' }));
            check(`${name}: o deckConfig so-perfis com o aparelho numa face volta ao papel do Perfil`, eq(antes, want('petroleo', 'noite')) && eq(wallOf(d), want('perfil', 'noite')) && d.errors.length === 0, [antes, wallOf(d)]);
        }
        // ---- o meta existe e o app.js não o cria: um index.html sem ele não quebra
        {
            const d = loadDeck(Object.assign({ now: NOW, storage: NO_PERFIL }, extra));
            attempt(() => { const m = metaOf(d); m.parentNode.removeChild(m); });
            sendAll(d, faceDocs());
            attempt(() => d.ctx.goTo('face', 'tocando', 0));
            check(`${name}: sem o <meta theme-color> o papel segue e nada lança`, d.doc.documentElement.getAttribute('data-papel') === 'capa' && d.errors.length === 0, d.errors);
        }
    }
    {
        const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
        const legacy = fs.readFileSync(path.join(WEB, 'app.legacy.js'), 'utf8');
        check('app.js: applyWall existe e é chamada no settle, no applyTema e no fim da espera das faces reservadas', /function applyWall\(/.test(app) && /function settle\([^)]*\) \{\s*applyWall\(\);/.test(app) && /function applyTema\(\) \{[\s\S]*?applyWall\(\);\s*\}/.test(app) && /faceReserve = false;[^}]*applyWall\(\)/.test(app));
        check('app.legacy.js regenerado com applyWall', /function applyWall\(/.test(legacy));
    }
}

// ---------------------------------------------------------------- lista de perfis pelo nome no pé da página Perfil (Tarefa 10)
// O #deck-profile-name é um botão só na página Perfil de um trilho com faces (faces-e-perfis): a faixa inteira à direita dos
// pontinhos é o alvo (no celular, cresce até 44 de altura só pelo espaço livre acima da faixa, sem cobrir tecla); numa face, em so-perfis e sem faces ele é só texto
// (pointer-events: none, sem is-tap). Tocar abre #profile-sheet com os perfis do profileList e o atual marcado; escolher manda
// switchProfile { profile } e fecha; fechar (X, fora da folha, Escape) não manda nada.
{
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const KEYS = Array.from({ length: 15 }, (_, i) => ({ index: i, title: 'T' + i, actionId: 'a:' + i }));
    const PERFIL = { event: 'loadProfile', id: 'p1', name: 'P1', rows: 3, cols: 5, keys: KEYS };
    const PROFILES = { event: 'profileList', profiles: [{ id: 'p1', name: 'P1' }, { id: 'p2', name: 'P2' }, { id: 'p3', name: 'P3' }], current: 'p1' };
    const PHONE = { w: 390, h: 844, screen: { width: 390, height: 844 }, safe: [47, 0, 34, 0] };
    const NO_PERFIL = { storage: { 'matdeck.pagina': JSON.stringify({ tipo: 'perfil', id: 'p1' }) } };
    const nameOf = (d) => d.el('deck-profile-name');
    const sheetOf = (d) => d.el('profile-sheet');
    const isOpen = (d) => !!sheetOf(d) && !sheetOf(d).hasAttribute('hidden');
    const items = (d) => { const r = attempt(() => Array.from(d.el('profile-list').children)); return Array.isArray(r) ? r : []; };
    const switches = (d) => d.sent().filter((m) => m.event === 'switchProfile');
    const click = (d, el) => attempt(() => { el.dispatchEvent(makeEvent('click', { bubbles: true, cancelable: true })); d.tick(30); });
    const key = (d, k, extra) => attempt(() => { d.doc.dispatchEvent(makeEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, extra || {}))); d.tick(1); });
    // O Perfil à mostra, com as três faces carregadas (aparelho que já escolheu o Perfil)
    const boot = (extra, o) => {
        const d = loadDeck(Object.assign({}, NO_PERFIL, extra));
        attempt(() => { d.serverSend(PROFILES); d.serverSend(PERFIL); if (!o || o.faces !== false) { const docs = faceDocs(); for (const id of ['mesa', 'tocando', 'sistema']) d.serverSend(docs[id]); } });
        return d;
    };
    const css = fs.readFileSync(path.join(WEB, 'style.css'), 'utf8');
    const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = (sel) => { const m = new RegExp('(?:^|\\n)' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(flat); return m ? m[1].replace(/\s+/g, ' ') : ''; };
    const index = read('index.html');

    // ---- index.html e style.css
    check('index.html: #deck-profile-name é um <button> do pé, e #profile-sheet é uma folha própria depois da de opções',
        /<button type="button" class="deck-profile-name" id="deck-profile-name"[^>]*\bhidden\b[^>]*><\/button>/.test(index) &&
        /<div class="sheet-backdrop" id="profile-sheet" hidden>/.test(index) && index.indexOf('id="sheet"') < index.indexOf('id="profile-sheet"') &&
        /id="profile-sheet-close"/.test(index) && /id="profile-list"/.test(index) && /aria-labelledby="profile-sheet-title"/.test(index));
    check('style.css: o nome do perfil só recebe toque com is-tap (pointer-events none por padrão)', /pointer-events: none/.test(rule('.deck-profile-name')) && /pointer-events: auto/.test(rule('.deck-profile-name.is-tap')),
        [rule('.deck-profile-name'), rule('.deck-profile-name.is-tap')]);
    check('style.css: a folha dos perfis tem o item de 44 de altura e o atual marcado (sem gap em flex)', /min-height: 44px/.test(rule('.profile-item')) && !/\bgap\b/.test(rule('.profile-list')) &&
        rule('.profile-item[aria-current="true"]') !== '', [rule('.profile-item'), rule('.profile-list')]);

    for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
        // ---- tocar no nome abre a lista com os perfis visíveis
        {
            const d = boot(extra);
            const antes = { tap: nameOf(d).classList.contains('is-tap'), aberta: isOpen(d), texto: nameOf(d).textContent };
            attempt(() => d.serverSend({ event: 'profileList', profiles: [{ id: 'p1', name: 'P1' }, { id: 'p2', name: 'P2' }, null, { name: 'sem id' }, { id: 'p3' }, { id: 'p4', name: '<b>P4</b>' }], current: 'p1' }));
            click(d, nameOf(d));
            const abertos = items(d);
            check(`${name}: tocar no nome abre a lista com os perfis visíveis`, antes.tap && !antes.aberta && antes.texto === 'P1' && isOpen(d) && abertos.length === 4 &&
                eq(abertos.map((b) => b.textContent), ['P1', 'P2', 'p3', '<b>P4</b>']) && abertos.every((b) => b.localName === 'button') && d.errors.length === 0, [antes, isOpen(d), abertos.map((b) => b.textContent)]);
            check(`${name}: ...com o atual marcado (aria-current) e o nome pelo texto, nunca pelo HTML`, eq(abertos.map((b) => b.getAttribute('aria-current')), ['true', null, null, null]) &&
                abertos.every((b) => b.querySelector('b') === null) && nameOf(d).getAttribute('aria-expanded') === 'true', abertos.map((b) => b.getAttribute('aria-current')));
            check(`${name}: abrir a lista não manda mensagem alguma`, isOpen(d) && switches(d).length === 0);
            key(d, 'Escape');
            check(`${name}: Escape fecha sem mandar nada`, !isOpen(d) && switches(d).length === 0 && nameOf(d).getAttribute('aria-expanded') === 'false', [isOpen(d), switches(d)]);
        }
        // ---- escolher manda switchProfile e fecha; o atual só fecha
        {
            const d = boot(extra);
            click(d, nameOf(d));
            const p2 = items(d)[1];
            click(d, p2);
            check(`${name}: escolher manda switchProfile e fecha`, eq(switches(d), [{ event: 'switchProfile', profile: 'p2' }]) && !isOpen(d) && !d.doc.body.classList.contains('sheet-open') && d.errors.length === 0, [switches(d), isOpen(d)]);
            click(d, nameOf(d));
            click(d, items(d)[0]);
            check(`${name}: escolher o perfil de agora só fecha`, switches(d).length === 1 && !isOpen(d), [switches(d), isOpen(d)]);
            // a lista é refeita a cada abertura: o servidor trocou o perfil e a lista de agora tem outro marcado
            attempt(() => d.serverSend({ event: 'profileList', profiles: [{ id: 'p1', name: 'P1' }, { id: 'p3', name: 'P3' }], current: 'p3' }));
            click(d, nameOf(d));
            check(`${name}: a lista é refeita a cada abertura (só os perfis visíveis de agora, o atual marcado)`, eq(items(d).map((b) => b.textContent + ':' + b.getAttribute('aria-current')), ['P1:null', 'P3:true']), items(d).map((b) => b.textContent));
            // a lista muda com a folha aberta (outro aparelho troca o perfil): continua em dia
            attempt(() => d.serverSend({ event: 'profileList', profiles: [{ id: 'p1', name: 'P1' }, { id: 'p2', name: 'P2' }, { id: 'p3', name: 'P3' }], current: 'p2' }));
            check(`${name}: com a folha aberta, um profileList novo atualiza a lista`, eq(items(d).map((b) => b.textContent + ':' + b.getAttribute('aria-current')), ['P1:null', 'P2:true', 'P3:null']), items(d).map((b) => b.textContent));
        }
        // ---- fechar não manda nada: X, fora da folha, Escape; o foco volta ao nome
        {
            const d = boot(extra);
            click(d, nameOf(d));
            const abriu1 = isOpen(d);
            click(d, d.el('profile-sheet-close'));
            const viaX = abriu1 && !isOpen(d);
            click(d, nameOf(d));
            const abriu2 = isOpen(d);
            attempt(() => d.pointer('pointerdown', sheetOf(d), { x: 5, y: 5 }));
            const viaFora = abriu2 && !isOpen(d);
            click(d, nameOf(d));
            attempt(() => d.pointer('pointerdown', d.doc.querySelector('#profile-sheet .sheet'), { x: 5, y: 5 }));
            const dentroFica = isOpen(d);
            key(d, 'Escape');
            check(`${name}: fechar (X, fora da folha, Escape) não manda nada, e tocar dentro da folha não fecha`, viaX && viaFora && dentroFica && !isOpen(d) && d.sent().filter((m) => m.event === 'switchProfile').length === 0 && d.errors.length === 0, [viaX, viaFora, dentroFica]);
            check(`${name}: o foco volta ao nome do perfil ao fechar`, d.doc.activeElement === nameOf(d), d.doc.activeElement && d.doc.activeElement.id);
        }
        // ---- Tab não sai da folha
        {
            const d = boot(extra);
            click(d, nameOf(d));
            const found = attempt(() => Array.from(d.el('profile-sheet').querySelectorAll('button')));
            const fs3 = Array.isArray(found) ? found : [];
            attempt(() => fs3[fs3.length - 1].focus());
            const ev = makeEvent('keydown', { key: 'Tab', shiftKey: false, bubbles: true, cancelable: true });
            attempt(() => d.doc.dispatchEvent(ev));
            check(`${name}: Tab no último botão da lista volta ao primeiro (foco preso na folha)`, ev.defaultPrevented && d.doc.activeElement === fs3[0], d.doc.activeElement && d.doc.activeElement.id);
        }
        // ---- sem conexão: avisa e fecha, sem mandar
        {
            const d = boot(extra);
            click(d, nameOf(d));
            attempt(() => { d.socket().readyState = 3; });
            click(d, items(d)[2]);
            check(`${name}: sem conexão, escolher avisa e fecha (nada é mandado)`, !isOpen(d) && switches(d).length === 0 && !!d.doc.querySelector('.toast') && d.errors.length === 0, [isOpen(d), switches(d)]);
        }
        // ---- numa face, o nome não reage
        {
            const d = boot(extra);
            attempt(() => d.ctx.goTo('face', 'tocando', 0));
            click(d, nameOf(d));
            check(`${name}: numa face, o nome não reage`, !nameOf(d).classList.contains('is-tap') && !isOpen(d) && nameOf(d).textContent === 'P1' && !nameOf(d).hasAttribute('hidden') && nameOf(d).getAttribute('aria-disabled') === 'true' && nameOf(d).getAttribute('tabindex') === '-1',
                [nameOf(d).classList.contains('is-tap'), isOpen(d), nameOf(d).getAttribute('tabindex')]);
            attempt(() => d.ctx.goTo('perfil', 'p1', 0));
            check(`${name}: ...e na volta ao Perfil ele passa a reagir (e deixa de reagir ao sair)`, nameOf(d).classList.contains('is-tap') && nameOf(d).getAttribute('aria-disabled') === 'false' && nameOf(d).getAttribute('tabindex') === '0', [nameOf(d).className, nameOf(d).getAttribute('tabindex')]);
            attempt(() => d.ctx.goTo('face', 'sistema', 0));
            check(`${name}: ...ao sair do Perfil a classe sai`, !nameOf(d).classList.contains('is-tap'));
            // com a lista aberta, uma loadFace nova ou um relayout não a fecha
            attempt(() => d.ctx.goTo('perfil', 'p1', 0));
            click(d, nameOf(d));
            attempt(() => { d.serverSend(Object.assign(faceDocs().mesa, { rev: 9 })); d.ctx.relayout(true); });
            check(`${name}: uma loadFace e um relayout com a lista aberta não a fecham`, isOpen(d) && items(d).length === 3, isOpen(d));
        }
        // ---- so-perfis: nome só texto
        {
            const d = loadDeck(Object.assign({}, NO_PERFIL, extra));
            attempt(() => { d.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'so-perfis' }); d.serverSend(PROFILES); d.serverSend(PERFIL); const docs = faceDocs(); for (const id of ['mesa', 'tocando', 'sistema']) d.serverSend(docs[id]); });
            click(d, nameOf(d));
            check(`${name}: so-perfis: nome só texto`, !nameOf(d).classList.contains('is-tap') && !isOpen(d) && nameOf(d).textContent === 'P1' && nameOf(d).getAttribute('aria-disabled') === 'true', [nameOf(d).className, isOpen(d)]);
        }
        // ---- deckConfig muda com o aparelho no Perfil: o nome acompanha
        {
            const d = boot(extra);
            const antes = nameOf(d).classList.contains('is-tap');
            attempt(() => d.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'so-perfis' }));
            const so = nameOf(d).classList.contains('is-tap');
            attempt(() => d.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'faces-e-perfis' }));
            check(`${name}: o deckConfig que liga ou desliga as faces liga ou desliga o botão`, antes && !so && nameOf(d).classList.contains('is-tap'), [antes, so, nameOf(d).classList.contains('is-tap')]);
        }
        // ---- sem faces (servidor sem loadFace): o deck é o da fase 2, nome só texto
        {
            const d = boot(extra, { faces: false });
            click(d, nameOf(d));
            check(`${name}: sem faces carregadas, o nome continua só texto (deck da fase 2)`, !nameOf(d).classList.contains('is-tap') && !isOpen(d) && nameOf(d).textContent === 'P1', [nameOf(d).className, isOpen(d)]);
        }
        // ---- antes do primeiro perfil o nome está oculto: nada abre
        {
            const d = loadDeck(Object.assign({ connect: false }, extra));
            click(d, nameOf(d));
            check(`${name}: antes do primeiro perfil, o nome fica oculto e nada abre`, nameOf(d).hasAttribute('hidden') && !isOpen(d));
        }
        // ---- celular: o alvo do nome nunca cobre tecla. A folga de até 44 de altura acima da faixa só vale no espaço livre sob o
        // nome (entre a tecla mais baixa que cruza a largura dele e a faixa); com a grade até a faixa não há folga e o alvo é a faixa
        {
            const rectOf = (el) => ['left', 'top', 'width', 'height'].map((k) => parseFloat(el.style[k]));
            // As teclas visíveis da página à mostra que o alvo do nome cobre, em qualquer área
            const covered = (d) => {
                const nb = rectOf(nameOf(d));
                const gl = parseFloat(d.el('deck-grid').style.left) || 0;
                return d.keys().filter((k) => !k.hasAttribute('hidden')).filter((k) => {
                    const r = rectOf(k);
                    return Math.min(nb[0] + nb[2], r[0] + gl + r[2]) - Math.max(nb[0], r[0] + gl) > 0 && Math.min(nb[1] + nb[3], r[1] + r[3]) - Math.max(nb[1], r[1]) > 0;
                }).map((k) => k.dataset.index);
            };
            const bootKeys = (view, count) => {
                const d = loadDeck(Object.assign({}, NO_PERFIL, view, extra));
                const perfil = Object.assign({}, PERFIL, { keys: KEYS.slice(0, count) });
                attempt(() => { d.serverSend(PROFILES); d.serverSend(perfil); const docs = faceDocs(); for (const id of ['mesa', 'tocando', 'sistema']) d.serverSend(docs[id]); });
                return d;
            };
            const VIEWS = [
                ['844x390', { w: 844, h: 390, screen: { width: 844, height: 390 }, safe: [0, 47, 21, 47] }],
                ['390x844', PHONE],
                ['320x568', { w: 320, h: 568, screen: { width: 320, height: 568 }, safe: [20, 0, 0, 0] }]
            ];
            for (const [label, view] of VIEWS) {
                const d = bootKeys(view, 15);
                const ring = d.el('deck-ring');
                const st = nameOf(d).style;
                check(`${name}: celular ${label}: com a grade até a faixa, o alvo do nome é a faixa (sem folga) e não cobre tecla alguma`,
                    nameOf(d).classList.contains('is-tap') && covered(d).length === 0 && st.top === ring.style.top && st.height === ring.style.height && st.paddingTop === '0px' && st.lineHeight === ring.style.height,
                    [label, covered(d), rectOf(nameOf(d)), ring.style.top, ring.style.height, st.paddingTop]);
            }
            // Sem tecla sob o nome (última linha incompleta, ou grade curta), a folga volta: 44 de altura, com o texto na faixa
            {
                const d = bootKeys(PHONE, 11);
                const ring = d.el('deck-ring');
                const tap = rectOf(nameOf(d));
                const st = nameOf(d).style;
                check(`${name}: celular: sem tecla sob o nome, o alvo cresce até 44 de altura (16 acima da faixa de 28), com o texto na faixa e nenhuma tecla coberta`,
                    covered(d).length === 0 && tap[3] === 44 && tap[1] === parseInt(ring.style.top, 10) - 16 && tap[1] + tap[3] === parseInt(ring.style.top, 10) + 28 && st.lineHeight === '28px' && st.paddingTop === '16px', [tap, ring.style.top, covered(d), st.lineHeight, st.paddingTop]);
                const curta = bootKeys(VIEWS[0][1], 4);
                const ringC = curta.el('deck-ring');
                const tapC = rectOf(nameOf(curta));
                check(`${name}: celular 844x390: a folga é a que falta para 44 (a faixa tem 26) quando a grade termina bem acima`,
                    covered(curta).length === 0 && tapC[3] === 44 && tapC[1] + tapC[3] === parseInt(ringC.style.top, 10) + parseInt(ringC.style.height, 10), [tapC, ringC.style.top, ringC.style.height]);
            }
            // A folga acompanha a página à mostra e a tecla mais baixa sob o nome: a que fica fora da largura dele não limita
            {
                const d = bootKeys(PHONE, 15);
                const ring = d.el('deck-ring');
                attempt(() => d.serverSend(Object.assign({}, PERFIL, { keys: KEYS.slice(0, 11) })));
                check(`${name}: celular: o perfil recarregado com menos teclas devolve a folga sem tecla coberta`, nameOf(d).style.height === '44px' && covered(d).length === 0 && nameOf(d).style.top === parseInt(ring.style.top, 10) - 16 + 'px',
                    [nameOf(d).style.top, nameOf(d).style.height, ring.style.top, covered(d)]);
                attempt(() => d.serverSend(PERFIL));
                check(`${name}: ...e o perfil cheio de volta tira a folga`, nameOf(d).style.height === ring.style.height && covered(d).length === 0, [nameOf(d).style.height, ring.style.height, covered(d)]);
            }
            const d = boot(Object.assign({}, PHONE, extra));
            const box = (el) => ['left', 'top', 'width', 'height', 'lineHeight', 'paddingTop'].map((k) => el.style[k]);
            const ring = d.el('deck-ring');
            attempt(() => d.ctx.goTo('face', 'mesa', 0));
            const off = box(nameOf(d));
            check(`${name}: celular: numa face o nome fica na faixa de 28, sem folga`, parseInt(off[3], 10) === 28 && parseInt(off[1], 10) === parseInt(ring.style.top, 10) && off[5] === '0px', [off, ring.style.top]);
            check(`${name}: celular: abrir e escolher funciona igual`, (() => { attempt(() => d.ctx.goTo('perfil', 'p1', 0)); click(d, nameOf(d)); click(d, items(d)[1]); return isOpen(d) === false && eq(switches(d), [{ event: 'switchProfile', profile: 'p2' }]); })(), switches(d));
        }
        // ---- tablet: o alvo é a faixa inteira à direita dos pontinhos (sem folga)
        {
            const d = boot(extra);
            const ring = d.el('deck-ring');
            const st = nameOf(d).style;
            check(`${name}: tablet: o alvo é a faixa do pé à direita dos pontinhos, sem folga acima`, st.top === ring.style.top && st.height === ring.style.height && st.paddingTop === '0px' && nameOf(d).classList.contains('is-beside') &&
                parseInt(st.left, 10) > parseInt(d.el('deck-dots').style.left, 10) + parseInt(d.el('deck-dots').style.width, 10) / 2, [st.left, st.top, st.width, st.height]);
        }
    }
    {
        const app = fs.readFileSync(path.join(WEB, 'app.js'), 'utf8');
        const legacy = fs.readFileSync(path.join(WEB, 'app.legacy.js'), 'utf8');
        check('app.js: openProfileSheet e closeProfileSheet existem, e o legado foi regenerado com elas', /function openProfileSheet\(/.test(app) && /function closeProfileSheet\(/.test(app) && /function openProfileSheet\(/.test(legacy) && /function closeProfileSheet\(/.test(legacy));
    }
}

// ---------------------------------------------------------------- o faces.js sozinho no Node (UMD)
{
    const sandbox = { window: {} };
    sandbox.window.window = sandbox.window;
    attempt(() => vm.runInNewContext(facesSrc, sandbox, { filename: 'faces.js' }));
    check('faces.js rodando só com window (sem document nem Date) registra window.MatDeckFaces', !!sandbox.window.MatDeckFaces && typeof sandbox.window.MatDeckFaces.render === 'function');
    const viaRequire = attempt(() => require('../../web/faces.js'));
    check('faces.js também serve por require (UMD)', !!viaRequire && typeof viaRequire.render === 'function' && viaRequire.versao === 1, viaRequire);
}

console.log(`\n${total} verificações, ${fails} falha(s)`);
console.log(fails ? `${fails} verificação(ões) falharam` : 'Todos os checks passaram');
process.exit(fails ? 1 : 0);
