// Faces da V2 no servidor: normalize (uid, prio, ajuste), faces.json, rotas, loadFace/pageVisible e o Contexto.
// Sem navegador: módulos puros e, da Tarefa 4 em diante, o servidor em processo (darwin + helper falso). Uso: node faces-server.test.js
'use strict';
const fs = require('fs'); const os = require('os'); const path = require('path');
const { isDeepStrictEqual: eq } = require('util');
let fails = 0; const out = console.log;
const check = (n, ok, extra) => { out((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'matdeck-faces-'));
const sections = []; const section = (name, fn) => sections.push([name, fn]);
let srv = null, port = 0, fake = null;   // Tarefa 4 (bootServer)

section('1 normalize: uid, prio, vista, ajuste', () => {
    const PresetManager = require('../../src/presetManager');
    const V1 = require('../fixtures/preset-normalize-v1');
    const GEN = /^b[0-9a-f]{8}$/;
    const file = path.join(tmp, 'p1', 'presets.json'); fs.mkdirSync(path.dirname(file), { recursive: true });
    const onDisk = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ p: { name: 'P', rows: 3, cols: 5, rev: 4, keys: [
        { index: 0, actionId: 'discord:toggle_mute', title: 'T1' }, { index: 1, icon: 'mic' }, { index: 2, badge: '3', uid: 'sobra' },
        { index: 3, isSlider: true, tall: true }, { index: 5, actionId: 'a', uid: 'dup' }, { index: 6, actionId: 'b', uid: 'dup' },
        { index: 7, actionId: 'c', uid: 'k7' }, { index: 8, actionId: 'd', uid: '' }, { index: 9, actionId: 'e', uid: 'meu-bloco' },
        { index: 10, actionId: 'f', prio: 70.4 }, { index: 11, actionId: 'g', prio: 101 }, { index: 12, actionId: 'h', prio: -5, uid: 'constructor' },
        { index: 13, actionId: 'i', prio: '70', vista: 'capa' }, { index: 14, actionId: 'j', prio: null, vista: 'xyz' } ] } }));
    const pm = new PresetManager(file, []);
    const k = pm.get('p').keys; const U = k[0].uid;
    check('ocupante sem uid ganha um uid gerado', GEN.test(U) && GEN.test(k[3].uid));
    check('tecla vazia (só ícone, só badge) fica sem uid: limpar descarta', !('uid' in k[1]) && !('uid' in k[2]) && !('uid' in k[4]));
    check('uid válido fica; repetido, k<n>, nome do Object.prototype e vazio viram gerados', k[9].uid === 'meu-bloco' && k[5].uid === 'dup' && [6, 7, 8, 12].every((i) => GEN.test(k[i].uid)));
    const uids = k.filter((x) => x.uid).map((x) => x.uid);
    check('uid único no documento', new Set(uids).size === uids.length);
    check('prio arredonda, limita e apaga o que não é número; sem prio continua sem', k[10].prio === 70 && k[11].prio === 100 && k[12].prio === 0 && !('prio' in k[13]) && !('prio' in k[14]) && !('prio' in k[0]));
    check('vista só capa|faixa', k[13].vista === 'capa' && !('vista' in k[14]));
    check('a partida grava os uid sem subir o rev', GEN.test(U) && onDisk().p.keys[0].uid === U && onDisk().p.rev === 4);
    const pm2 = new PresetManager(file, []);
    check('uid estável ao reiniciar', GEN.test(U) && eq(pm2.get('p').keys.map((x) => x.uid || null), k.map((x) => x.uid || null)));
    const moved = clone(pm2.get('p')); moved.keys[4] = { ...moved.keys[0], index: 4 }; moved.keys[0] = { index: 0, actionId: 'nova' };
    let r = pm2.savePreset('p', { ...moved, baseRev: 4 });
    check('mover leva o uid junto, e a tecla nova posta no lugar ganha outro', r.ok && GEN.test(U) && r.preset.keys[4].uid === U && GEN.test(r.preset.keys[0].uid) && r.preset.keys[0].uid !== U, r.preset && r.preset.keys.slice(0, 5));
    const noUid = clone(r.preset); delete noUid.keys[4].uid; noUid.keys[1] = { index: 1, actionId: 'novo' };
    r = pm2.savePreset('p', noUid); const first = r.preset.keys[1].uid;
    check('POST sem uid herda o uid gravado no mesmo índice', GEN.test(U) && r.preset.keys[4].uid === U);
    r = pm2.savePreset('p', noUid);
    check('tecla nova postada duas vezes sem uid fica com o mesmo uid', GEN.test(first) && r.preset.keys[1].uid === first);
    const doc = clone(pm2.get('p')); const u = doc.keys[4].uid;
    doc.ajuste = {
        'tablet-deitado': { blocos: { [u]: { c: 0 } } },
        'celular-empe': { blocos: { [u]: { c: 1, r: 2, w: 2, h: 1, pagina: 0 }, fantasma: { c: 0 }, 'meu-bloco': { c: -1, w: 0, h: 1.5, pagina: 1 } } },
        'celular-deitado': { blocos: {} }, 'tablet-largo': { blocos: { [u]: { c: 0 } } }, 'celular-baixo': { blocos: { [u]: { c: '1' } } } };
    r = pm2.savePreset('p', doc);
    check('ajuste: recusa tablet-deitado e classe desconhecida, descarta uid inexistente e valor inválido, classe vazia some',
        eq(r.preset.ajuste, { 'celular-empe': { blocos: { [u]: { c: 1, r: 2, w: 2, h: 1, pagina: 0 }, 'meu-bloco': { pagina: 1 } } } }), r.preset.ajuste);
    r = pm2.savePreset('p', { ...doc, ajuste: { 'celular-deitado': { blocos: {} } } });
    check('ajuste sem nada válido some do documento (nunca grava {})', r.ok && !('ajuste' in r.preset));
    const strip = (d) => { const o = clone(d); for (const f of ['rev', 'ajuste']) delete o[f]; o.keys.forEach((x) => { for (const f of ['uid', 'prio', 'vista']) delete x[f]; }); return o; };
    const input = { name: 'V', rows: 3, cols: 5, keys: [{ index: 0, actionId: 'stats:cpu', colSpan: 9 }, { index: 3, isSlider: true, tall: true }, { index: 6, badge: 'x', colSpan: 2 }, { index: 44, title: 'fora' }] };
    const v2out = pm2.normalize('v', clone(input));
    check('sem os campos novos, a saída da V2 é a da V1', eq(strip(v2out), strip(V1.normalize('v', clone(input)))));
    check('a V1 lendo o arquivo da V2 chega ao mesmo documento', eq(strip(V1.normalize('v', clone(v2out))), strip(V1.normalize('v', clone(input)))));
    // isValidUid é a mesma régua do motor: o que o blockIds trocaria por k<index> (em qualquer índice) nunca é guardado
    const { isValidUid } = require('../../src/docModel');
    check('isValidUid recusa k0 (o eco do índice 0), k<n>, nomes do Object.prototype, vazio, fora do padrão e longo demais',
        ['k0', 'k12', 'constructor', '__proto__', 'toString', '', 'com espaço', 'a'.repeat(33), 7, null].every((x) => !isValidUid(x))
        && ['b0123abcd', 'meu-bloco', 'K0', 'k', 'k0a', 'a'.repeat(32)].every(isValidUid));
    // fora (a prateleira "Fora da face", fase 4): só itens com ação (hasAction), até 40, sem index, spans de 1 a 8, uid livre
    const { normalizeFora } = require('../../src/docModel');
    const base = [{ index: 0, actionId: 'a:0', uid: 'em-uso' }, { index: 1, title: '' }];
    const out = normalizeFora([{ index: 7, actionId: 'a:1', title: 'Um', colSpan: 2, rowSpan: 9, uid: 'livre' }, { icon: 'mic' }, { title: '' }, 'texto', null, 7, [],
        { actionId: 'a:2', colSpan: 0, rowSpan: 1.5, uid: 'em-uso' }, { actionId: 'a:3', colSpan: '3', rowSpan: 8, uid: 'livre' }, { title: 'rótulo' }, { isSlider: true }, { actionId: 'a:4', uid: 'k5' }], base);
    check('normalizeFora: só itens objeto com ação, sem index (o rótulo e o fader contam como ocupantes)', Array.isArray(out) && out.length === 6 && out.every((k) => !('index' in k) && require('../../web/layout.js').hasAction(k)), out);
    check('normalizeFora: colSpan e rowSpan só inteiros de 1 a 8 (o resto sai), nada mais é mexido', out[0].colSpan === 2 && !('rowSpan' in out[0]) && out[0].title === 'Um' && !('colSpan' in out[1]) && !('rowSpan' in out[1]) && !('colSpan' in out[2]) && out[2].rowSpan === 8, out);
    check('normalizeFora: uid só se válido, livre nas teclas e ainda não visto na prateleira', out[0].uid === 'livre' && !('uid' in out[1]) && !('uid' in out[2]) && !('uid' in out[5]), out.map((k) => k.uid));
    check('normalizeFora: o limite é 40 itens, e o que não é lista, ou fica vazio, vira undefined',
        normalizeFora(Array.from({ length: 41 }, (_, i) => ({ actionId: 'a:' + i })), []).length === 40 && [undefined, null, 'x', {}, 3, [], [{ icon: 'x' }], [null, 1]].every((v) => normalizeFora(v, []) === undefined));
    check('normalizeFora: não mexe na entrada', (() => { const inp = [{ index: 3, actionId: 'a', colSpan: 99 }]; normalizeFora(inp, []); return eq(inp, [{ index: 3, actionId: 'a', colSpan: 99 }]); })());
    // Os dois gerenciadores chamam a mesma função (a face herda do PresetManager) quando o documento traz `fora`
    const fp = path.join(tmp, 'p1', 'fora.json'); fs.mkdirSync(path.dirname(fp), { recursive: true });
    const pmFora = new PresetManager(fp, []);
    const gravado = pmFora.normalize('x', { name: 'X', rows: 3, cols: 5, keys: [{ index: 0, actionId: 'a:0' }], fora: [{ index: 4, actionId: 'a:1', colSpan: 12 }, { title: '' }] });
    check('PresetManager.normalize: fora validado quando vem, e ausente continua ausente', eq(gravado.fora, [{ actionId: 'a:1' }]) && !('fora' in pmFora.normalize('x', { name: 'X', keys: [] })) && !('fora' in pmFora.normalize('x', { name: 'X', keys: [], fora: [{ icon: 'x' }] })), gravado.fora);
    const FaceManager = require('../../src/faceManager');
    const fmFora = new FaceManager(path.join(tmp, 'p1', 'faces-fora.json'));
    const face = fmFora.normalize('mesa', { ...clone(require('../../src/faceDefaults').DEFAULT_FACES.mesa), fora: [{ index: 2, actionId: 'a:1', rowSpan: 2, uid: 'mic' }, { actionId: 'plugin:com.x.y', title: 'P' }, { icon: 'x' }] });
    check('FaceManager.normalize: o mesmo (uid em uso na face sai) e plugin não fica na prateleira da face', eq(face.fora, [{ actionId: 'a:1', rowSpan: 2 }]), face.fora);
});

section('2 catálogo e Contexto', () => {
    const { buildActionCatalog } = require('../../src/actionCatalog');
    const g = buildActionCatalog({}).groups.find((x) => x.id === 'faces');
    check('grupo faces com hora e contexto', !!g && g.actions.map((a) => a.id).join() === 'clock:big,context:auto', g);
    check('hora 2x1 e contexto 2x2, indicadores', !!g && eq(g.actions.map((a) => [a.kind, a.defaultSpan.cols, a.defaultSpan.rows]), [['indicator', 2, 1], ['indicator', 2, 2]]));
    check('grupo claude continua só com o resumo', buildActionCatalog({}).groups.find((x) => x.id === 'claude').actions.map((a) => a.id).join() === 'claude:summary');
    const C = require('../../src/contextBlock');
    const S = (id, state, extra) => ({ id, name: 'Sessão ' + id, state, activity: 'T1', since: 125, ...extra });
    const src = (P, Q, Sala) => C.sourcesOf({
        summary: { sessions: [P ? S('p', 'waiting', { notification_type: 'permission_prompt', tool: 'Bash' }) : null, S('w', 'working'), S('d', 'done')].filter(Boolean) },
        room: Sala ? { available: true, inVoice: true, channelName: 'Sala A', members: [{ name: 'Pessoa 1', me: true, mute: false }, { name: 'Pessoa 2', speaking: true }] } : { available: true, inVoice: false, members: [] },
        muted: false, hot: { cpu: !!Q, gpu: false, cpuUsage: true, ram: true } });
    const T = {
        mesa: ['sessao', 'pedido,sessao', 'cpuAlerta,sessao', 'pedido,cpuAlerta,sessao', 'sala,sessao', 'pedido,sala,sessao', 'cpuAlerta,sala,sessao', 'pedido,sala,sessao,cpuAlerta'],
        tocando: ['', 'pedido', 'cpuAlerta', 'pedido,cpuAlerta', 'mic,sala', 'pedido,sala,mic', 'cpuAlerta,sala,mic', 'pedido,sala,mic,cpuAlerta'],
        sistema: ['sessoes', 'pedido,sessoes', 'sessoes', 'pedido,sessoes', 'sala,sessoes,mic', 'pedido,sala,sessoes,mic', 'sala,sessoes,mic', 'pedido,sala,sessoes,mic'] };
    const combos = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
    for (const face of Object.keys(T)) combos.forEach(([P, Q, Sl], i) => {
        const s = src(P, Q, Sl);
        check(`partes ${face} P${P}Q${Q}S${Sl}`, C.contextParts(face, s).join() === T[face][i], C.contextParts(face, s));
        check(`estado ${face} P${P}Q${Q}S${Sl}`, C.contextState(face, s) === (P || Q ? 'alerta' : Sl ? 'chamada' : 'calmo'));
    });
    check('uso alto e RAM não alertam', C.contextState('mesa', src(0, 0, 0)) === 'calmo');
    check('perfil comum usa a tabela da Mesa', C.contextParts('meu-perfil', src(1, 0, 1)).join() === T.mesa[5]);
    const st = { cpu: { temp: 88, usage: 71 }, gpu: {}, history: { cpuTemp: [80, 88] } };
    const k = C.contextKeyState('mesa', src(1, 1, 1), st);
    check('V1: título da parte principal e aceso no alerta', k.title === 'Pede permissão' && k.active === true && k.ctx.estado === 'alerta');
    check('pedido traz a sessão e a ferramenta', eq(k.ctx.partes[0], { tipo: 'pedido', sessao: 'Sessão p', ferramenta: 'Bash', alvo: 'servidor' }), k.ctx.partes[0]);
    check('CPU quente leva à face Sistema, com limite 75', k.ctx.partes[3].rotulo === 'CPU' && k.ctx.partes[3].temp === 88 && k.ctx.partes[3].alvo === 'face:sistema' && k.ctx.partes[3].limite === 75);
    check('a sessão não repete a que fez o pedido; contagem vem da lista', k.ctx.partes[2].nome === 'Sessão w' && k.ctx.partes[2].prontas === 1);
    check('sala: o dono vira Você', k.ctx.partes[1].pessoas[0].nome === 'Você' && k.ctx.partes[1].total === 2);
    const mk = (since) => C.contextKeyState('mesa', C.sourcesOf({ summary: { sessions: [S('w', 'working', { since }), S('d', 'done')] }, room: { inVoice: false }, hot: {} }), st);
    check('mesmo minuto = mesmo conteúdo (sem updateKey a cada segundo)', eq(mk(125), mk(179)) && !eq(mk(125), mk(185)));
    check('sem sessão, a Mesa calma fica sem partes e com título Contexto', C.contextKeyState('mesa', C.sourcesOf({ summary: { sessions: [] }, room: {}, hot: {} }), st).title === 'Contexto');
    check('resolvePart: sem part age a principal', eq(C.resolvePart('mesa', src(0, 0, 1), undefined), { actionId: 'discord:open' }));
    check('resolvePart: pedido que já não existe = nada; parte desconhecida = nada; CPU = nada no servidor',
        C.resolvePart('mesa', src(0, 0, 0), 'pedido') === null && C.resolvePart('mesa', src(1, 0, 0), 'zzz') === null && C.resolvePart('mesa', src(0, 1, 0), 'cpuAlerta') === null);
    check('resolvePart: pedido foca a sessão que pede', C.resolvePart('mesa', src(1, 0, 0), 'pedido').focus.id === 'p');
    // Ramos do Contrato que a tabela acima não exercita: GPU, mic, sessoes (corte em 8), alvo e face com nome do Object.prototype
    const gpuHot = C.sourcesOf({ summary: { sessions: [] }, room: {}, hot: { gpu: true } });
    const g1 = C.contextKeyState('tocando', gpuHot, { cpu: {}, gpu: { temp: 77, usage: 40 }, history: { gpuTemp: [76, 77] } });
    check('GPU quente: rótulo GPU, série da GPU e título', eq(g1.ctx.partes, [{ tipo: 'cpuAlerta', rotulo: 'GPU', temp: 77, uso: 40, historico: [76, 77], limite: 75, alvo: 'face:sistema' }]) && g1.title === 'GPU 77°C', g1);
    const ten = { sessions: Array.from({ length: 10 }, (_, i) => S('s' + i, i ? 'done' : 'working')) };
    const t1 = C.contextKeyState('tocando', C.sourcesOf({ summary: ten, room: { inVoice: true, channelName: 'Sala A', members: [] }, muted: true, hot: {} }), {});
    check('Tocando em chamada: mic mudo à frente e título do mic', t1.ctx.estado === 'chamada' && eq(t1.ctx.partes[0], { tipo: 'mic', mudo: true, alvo: 'servidor' }) && t1.title === 'Mic mudo', t1);
    const s1 = C.contextKeyState('sistema', C.sourcesOf({ summary: ten, hot: {} }), {});
    const so = s1.ctx.partes[0];
    check('sessoes: até 8 na lista, total antes do corte, contagem e título Claude Code', so.tipo === 'sessoes' && so.lista.length === 8 && so.total === 10
        && eq(so.contagem, { trabalhando: 1, esperando: 0, prontas: 9 }) && eq(so.lista[0], { nome: 'Sessão s0', estado: 'working', atividade: 'T1', minutos: 2 }) && so.alvo === 'servidor' && s1.title === 'Claude Code', so);
    check('resolvePart: sessao foca a sessão, sessoes abre o resumo, mic muta no Discord',
        C.resolvePart('mesa', src(0, 0, 0), 'sessao').focus.id === 'w' && eq(C.resolvePart('sistema', src(0, 0, 0), 'sessoes'), { summary: true })
        && eq(C.resolvePart('tocando', src(0, 0, 1), 'mic'), { actionId: 'discord:toggle_mute' }));
    check('face com nome do Object.prototype usa a tabela da Mesa', ['constructor', '__proto__', 'toString'].every((f) => C.contextParts(f, src(1, 0, 1)).join() === T.mesa[5]));
    check('sem nada (antes da telemetria e do Discord) não lança', C.contextKeyState('mesa', C.sourcesOf({}), undefined).title === 'Contexto' && C.resolvePart('mesa', C.sourcesOf({}), undefined) === null);
});

section('3 faces.json e padrões', () => {
    const FaceManager = require('../../src/faceManager');
    const { FACE_IDS, DEFAULT_FACES, faceIdOf } = require('../../src/faceDefaults');
    const { buildActionCatalog } = require('../../src/actionCatalog');
    const dir = path.join(tmp, 'f3'); fs.mkdirSync(dir); const file = path.join(dir, 'faces.json');
    const fm = new FaceManager(file);
    check('três faces, na ordem', eq(FACE_IDS, ['mesa', 'tocando', 'sistema']) && FACE_IDS.every((id) => fm.resolve(id).id === id));
    check('grades 4x6, 5x7, 4x6 e larga com uma coluna a mais', eq(FACE_IDS.map((id) => [fm.resolve(id).rows, fm.resolve(id).cols, fm.resolve(id).larga.rows, fm.resolve(id).larga.cols]), [[4, 6, 4, 7], [5, 7, 5, 8], [4, 6, 4, 7]]));
    check('papel por face', eq(FACE_IDS.map((id) => fm.resolve(id).papel.fundo), ['indigo', 'capa', 'petroleo']));
    check('a partida não grava padrão', eq(JSON.parse(fs.readFileSync(file, 'utf8')), {}));
    check('padrão é canônico (normalize não muda nada)', FACE_IDS.every((id) => eq(fm.normalize(id, clone(DEFAULT_FACES[id])), DEFAULT_FACES[id])));
    const fx = require('../fixtures/layout-faces-previa.json');
    const rects = (doc) => Object.fromEntries(doc.keys.filter((k) => k.uid).map((k) => [k.uid, [k.index % doc.cols, Math.floor(k.index / doc.cols), k.colSpan || 1, k.rowSpan || 1]]));
    const prev = (b, v) => [b[v][0], b[v][1], b[v][2] || 1, b[v][3] || 1];
    for (const id of FACE_IDS) {
        const d = fm.resolve(id); const blocos = fx[id].blocos;
        check(`${id}: base e larga iguais às da prévia`, eq(rects(d), Object.fromEntries(blocos.map((b) => [b.id, prev(b, 'base')]))) && eq(rects(d.larga), Object.fromEntries(blocos.map((b) => [b.id, prev(b, 'larga')]))));
        check(`${id}: prio da prévia`, blocos.every((b) => d.keys.find((k) => k.uid === b.id).prio === b.prio));
    }
    const ids = new Set(buildActionCatalog({ audioApps: { master: { id: 'master', name: 'Master PC' } } }).groups.flatMap((g) => g.actions.map((a) => a.id)));
    const missing = FACE_IDS.flatMap((id) => fm.resolve(id).keys.filter((k) => k.actionId && !ids.has(k.actionId)).map((k) => k.actionId));
    check('toda ação das faces padrão existe no catálogo real', missing.length === 0, missing);
    let r = fm.savePreset('mesa', { ...fm.resolve('mesa'), name: 'Mesa 2', baseRev: 0 });
    check('salvar sobrescreve só aquela face, com rev 1', r.ok && fm.resolve('mesa').name === 'Mesa 2' && fm.resolve('mesa').rev === 1 && fm.resolve('tocando').name === 'Tocando' && fm.isOverridden('mesa'));
    r = fm.savePreset('mesa', { ...fm.resolve('mesa'), name: 'velha', baseRev: 0 });
    check('baseRev velho: 409 com o documento atual, nada gravado', !r.ok && r.conflict && r.preset.name === 'Mesa 2' && r.preset.rev === 1);
    check('sem baseRev (eco): aceito', fm.savePreset('mesa', { ...fm.resolve('mesa'), rev: 0 }).preset.rev === 2);
    r = fm.restoreDefault('mesa');
    check('restaurar o padrão grava lápide e o padrão volta com o rev dela', r.ok && r.preset.name === 'Mesa' && r.preset.rev === 3 && !fm.isOverridden('mesa') && fs.existsSync(path.join(dir, 'faces.revs.json')));
    r = fm.savePreset('mesa', { ...DEFAULT_FACES.mesa, baseRev: 2 });
    check('cópia de antes da restauração recebe 409 com o padrão', r.conflict === true && r.preset.rev === 3);
    check('restaurar o que já é padrão não sobe o rev', fm.restoreDefault('tocando').preset.rev === undefined);
    check('face desconhecida', fm.savePreset('perfil', {}).notFound === true && fm.resolve('x') === null && faceIdOf('face:x') === null && faceIdOf('face:mesa') === 'mesa');
    const d = clone(DEFAULT_FACES.sistema);
    d.rows = 9; d.showHardwareHud = true; d.keys[1] = { index: 1, actionId: 'plugin:com.x.y', title: 'P' };
    d.papel = { fundo: 'neon', imagem: 'data:image/png;base64,AAAA' };
    d.larga.keys[1] = { index: 1, uid: 'fantasma', actionId: 'x' }; d.larga.keys[0] = { ...d.larga.keys[0], title: 'some', actionId: 'stats:ram' };
    r = fm.savePreset('sistema', d);
    check('5x8 no máximo; sem HUD; plugin sai da face; papel inválido some', r.preset.rows === 5 && !('showHardwareHud' in r.preset) && eq(r.preset.keys[1], { index: 1, title: '' }) && !('papel' in r.preset));
    check('larga só posiciona: uid de fora da base vira vazio e o conteúdo sai', eq(r.preset.larga.keys[1], { index: 1, title: '' }) && eq(Object.keys(r.preset.larga.keys[0]).sort(), ['colSpan', 'index', 'rowSpan', 'uid']));
    r = fm.savePreset('sistema', { ...d, papel: { fundo: 'liso', imagem: '/media/0123456789abcdef.png' } });
    check('papel com imagem de /media fica', eq(r.preset.papel, { fundo: 'liso', imagem: '/media/0123456789abcdef.png' }));
    r = fm.savePreset('sistema', { ...d, papel: { fundo: 'liso', imagem: '/media/..' } });
    check('imagem fora do nome do /api/media sai e o fundo fica', eq(r.preset.papel, { fundo: 'liso' }));
    // Além do plano: a larga recusa uid repetido, span que não é inteiro >= 2 e larga que não é objeto; a primeira gravação
    // de uma face sem uid herda os uid do padrão pelo índice (o "gravado" de uma face sem sobrescrita é o padrão)
    const l = clone(DEFAULT_FACES.sistema);
    l.larga.keys[2] = { index: 2, uid: 'cpu', colSpan: 2 }; l.larga.keys[4] = { ...l.larga.keys[4], colSpan: 1, rowSpan: 2.5 };
    r = fm.savePreset('sistema', l);
    check('larga: uid repetido vira vazio; span 1 ou quebrado some', eq(r.preset.larga.keys[2], { index: 2, title: '' }) && eq(r.preset.larga.keys[4], { index: 4, uid: 'hora' }), r.preset.larga.keys.slice(0, 5));
    r = fm.savePreset('sistema', { ...l, larga: [1, 2] });
    check('larga que não é objeto sai', r.ok && !('larga' in r.preset));
    const noUid = clone(DEFAULT_FACES.tocando); noUid.keys.forEach((k) => delete k.uid);
    r = fm.savePreset('tocando', noUid);
    check('primeira gravação sem uid herda os uid do padrão', r.ok && eq(rects(r.preset), rects(DEFAULT_FACES.tocando)) && r.preset.larga.keys.filter((k) => k.uid).length === fx.tocando.blocos.length);
    fs.writeFileSync(file, '{ quebrado');
    const fm2 = new FaceManager(file);
    check('faces.json ilegível: guardado à parte e os padrões valem', fm2.resolve('mesa').name === 'Mesa' && fs.readdirSync(dir).some((f) => f.startsWith('faces.json.corrompido-')));
    fs.writeFileSync(file, JSON.stringify({ outra: { name: 'X' } }));
    check('id desconhecido no arquivo é ignorado', !new FaceManager(file).get('outra'));
});

// ---------------------------------------------------------------- servidor em processo (Tarefa 4 em diante)
const logged = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 5000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) return false; await sleep(25); } return true; };
const postJson = (p0, p, obj, headers = {}) => new Promise((resolve) => {
    const http = require('http'); const body = JSON.stringify(obj);
    const r = http.request({ host: '127.0.0.1', port: p0, path: p, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...headers } }, (rs) => {
        let b = ''; rs.on('data', (d) => b += d);
        rs.on('end', () => { let data = null; try { data = JSON.parse(b); } catch (e) { /* corpo não JSON */ } resolve({ status: rs.statusCode, data }); });
    });
    r.on('error', (e) => resolve({ status: 0, data: { error: e.message } })); r.end(body);
});
const open = async () => {
    const WebSocket = require('ws');
    const ws = new WebSocket(`ws://127.0.0.1:${port}/deck`); const msgs = [];
    ws.on('message', (m) => { try { msgs.push(JSON.parse(m)); } catch (e) { /* ignora */ } });
    await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
    return { ws, msgs };
};
const hello = (c, extra) => c.ws.send(JSON.stringify(Object.assign({ event: 'clientHello', device: 'Web Client', version: '0.0.0', build: srv.assetBuild, width: 1024, height: 768 }, extra)));
const got = (c, ev) => c.msgs.filter((m) => m.event === ev);
// O socket do servidor que corresponde ao cliente (pela porta local do cliente)
const serverSide = (c) => [...srv.clients].find((s) => s._socket && c.ws._socket && s._socket.remotePort === c.ws._socket.localPort) || null;

async function bootServer() {
    if (srv) return;
    const sock = path.join(tmp, 'h.sock');
    port = 21000 + Math.floor(Math.random() * 1000);
    fake = await require('../fake-helper').start({ socketPath: sock, hello: { version: '1.5.0', pid: 1, platform: { version: '15.8.1', arch: 'arm64' }, permissions: { accessibility: true } } });
    for (const op of ['permissions.status', 'window.subscribe', 'audio.master.subscribe']) fake.setHandler(op, () => ({ accessibility: true, subscribed: true }));
    fake.setHandler('window.active', () => ({ app: 'Finder', bundleId: 'com.apple.finder', pid: 1, title: '' }));
    fake.setHandler('audio.master.get', () => ({ volume: 30, muted: false }));
    fake.setHandler('apps.list', () => ({ apps: [] }));
    Object.assign(process.env, { MATDECK_PLATFORM: 'darwin', MATDECK_HELPER_SOCKET: sock, MATDECK_DATA_DIR: path.join(tmp, 'data'), PORT: String(port), MATDECK_TRAY: '0', MATDECK_ELGATO: '0', MATDECK_CLAUDE_STATE_DIR: path.join(tmp, 'sessions'), MATDECK_CLAUDE_HOOK_DIR: path.join(tmp, 'hook') });
    delete process.env.MATDECK_HELPER_APP;
    console.log = (...x) => logged.push(x.join(' '));
    console.warn = console.log;
    const MatDeckServer = require('../../src/index.js');
    srv = new MatDeckServer();
    if (!await waitFor(() => logged.some((l) => /Sessão: macOS/.test(l)), 15000)) throw new Error('servidor não subiu: ' + JSON.stringify(logged.slice(-5)));
}

section('4 endereço face: no servidor', async () => {
    await bootServer();
    const fakeSum = { sessions: [{ id: 'p', name: 'Sessão p', state: 'waiting', notification_type: 'permission_prompt', tool: 'Bash', since: 30 }] };
    srv.claudeSessions.sessionsSummary = () => fakeSum;
    srv.discordRpc.roomSnapshot = () => ({ available: true, inVoice: true, channelName: 'Sala A', members: [{ name: 'Pessoa 1', me: true }] });
    const def = srv.getProfileDefinition('face:mesa');
    check('face:mesa resolve com id interno face:mesa', !!def && def.id === 'face:mesa' && def.rows === 4 && def.cols === 6);
    const st = srv.getActionState('discord:toggle_mute');
    check('mic da face espelha o estado do Discord (hub)', !!st && def.keys[4].active === st.active && def.keys[4].icon === st.icon);
    check('Contexto decorado na face, sem mudar o tamanho', def.keys[15].ctx.estado === 'alerta' && def.keys[15].colSpan === 3 && def.keys[15].rowSpan === 2 && def.keys[15].title === 'Pede permissão');
    check('larga mesclada pela base, com baseIndex', def.larga.keys[5].actionId === 'discord:toggle_mute' && def.larga.keys[5].baseIndex === 4 && def.larga.keys[17].colSpan === 4);
    check('":" continua proibido em preset do dono', srv.presetManager.savePreset('face:mesa', {}).ok === false);
    // Review Focus 1
    const v1 = await open(); hello(v1, {}); await waitFor(() => got(v1, 'loadProfile').length > 0);
    const before = srv.currentProfileId;
    check('switchProfile recusa face', srv.switchProfile('face:mesa') === false && srv.currentProfileId === before);
    v1.ws.send(JSON.stringify({ event: 'switchProfile', profile: 'face:mesa' }));
    const sw = await postJson(port, '/api/profile/switch', { profile: 'face:mesa' });
    const ap = await postJson(port, '/api/presets/face:mesa/apply', {});
    const vis = await postJson(port, '/api/profiles/face:mesa/visibility', { hidden: true });
    srv.config.set('ui', { autoProfiles: { discord: 'face:mesa' } });
    const auto = srv.resolveAutoProfile('discord');
    srv.config.set('ui', { autoProfiles: { discord: '' } });
    check('rotas e Auto-Perfil recusam face', sw.status === 404 && ap.status === 404 && vis.status === 404 && auto === null, [sw.status, ap.status, vis.status, auto]);
    await sleep(150);
    check('o deck V1 nunca recebe uma face em loadProfile', !got(v1, 'loadProfile').some((m) => String(m.id).startsWith('face:')) && srv.currentProfileId === before);
    const calls = [];
    srv.profiles.get('discord').handleAction = (a, e) => { calls.push(a + '/' + e); };
    srv.claudeSessions.focusSession = async (s) => { calls.push('foco:' + s.id); return true; };
    srv.dispatchAction('face:mesa', 4, 'keyDown');
    check('tecla comum de face despacha pela rota de sempre', calls.pop() === 'discord:toggle_mute/keyDown');
    srv.dispatchAction('face:mesa', 15, 'keyDown', 'pedido'); check('parte pedido foca a sessão que pede', calls.pop() === 'foco:p');
    srv.dispatchAction('face:mesa', 15, 'keyDown', 'sala'); check('parte sala abre o Discord', calls.pop() === 'discord:open/keyDown');
    srv.dispatchAction('face:mesa', 15, 'keyDown'); check('sem part (V1): a parte principal', calls.pop() === 'foco:p');
    // Review Focus 5
    fakeSum.sessions = [];
    const n = calls.length; let threw = null;
    try { srv.dispatchAction('face:mesa', 15, 'keyDown', 'pedido'); srv.dispatchAction('face:mesa', 15, 'keyDown', 'zzz'); srv.dispatchAction('face:mesa', 5, 'keyDown', 'sala'); } catch (e) { threw = e.message; }
    check('parte que sumiu ou desconhecida não faz nada; part em tecla comum é ignorado', !threw && calls.length === n + 1 && calls[n] === 'discord:toggle_deafen/keyDown', [threw, calls.slice(n)]);
    srv.dispatchAction('face:mesa', 0, 'keyDown');
    check('hora não cai em "Nenhum handler"', !logged.some((l) => /Nenhum handler para a ação: clock:big/.test(l)));
    v1.ws.close(); await waitFor(() => srv.clients.size === 0);
});

section('5 rotas /api/faces', async () => {
    await bootServer();
    const http = require('http');
    const call = (method, p, headers = {}) => new Promise((res) => { const q = http.request({ host: '127.0.0.1', port, path: p, method, headers }, (rs) => { let b = ''; rs.on('data', (d) => b += d); rs.on('end', () => res({ status: rs.statusCode, data: (() => { try { return JSON.parse(b); } catch (e) { return null; } })() })); }); q.end(); });
    let r = await call('GET', '/api/faces');
    check('GET lista as três faces na ordem, cruas', r.status === 200 && Object.keys(r.data).join() === 'mesa,tocando,sistema' && r.data.mesa.overridden === false && !('ctx' in r.data.mesa.keys[15]));
    const one = await call('GET', '/api/faces/sistema');
    const none = await call('GET', '/api/faces/perfil');
    check('GET de uma face: o mesmo documento; desconhecida: 404', one.status === 200 && eq(one.data, r.data.sistema) && none.status === 404 && none.data.error === 'Face não encontrada', [one.status, none.status, none.data]);
    const switches = []; const sw0 = srv.switchProfile; srv.switchProfile = (...a) => { switches.push(a[0]); return sw0.apply(srv, a); };
    r = await postJson(port, '/api/faces/tocando', { ...r.data.tocando, name: 'Tocando 2', baseRev: 0 });
    check('POST grava e devolve o rev do servidor', r.status === 200 && r.data.success === true && r.data.preset.rev === 1 && r.data.preset.name === 'Tocando 2' && !('overridden' in r.data.preset) && !('baseRev' in r.data.preset));
    const after = await call('GET', '/api/faces/tocando');
    check('GET depois do POST: sobrescrita, com o rev novo', after.data.overridden === true && after.data.rev === 1 && after.data.name === 'Tocando 2');
    const stale = await postJson(port, '/api/faces/tocando', { ...r.data.preset, name: 'velha', baseRev: 0 });
    check('POST com baseRev velho: 409 com o documento atual', stale.status === 409 && stale.data.success === false && stale.data.conflict === true && stale.data.preset.name === 'Tocando 2' && stale.data.preset.rev === 1);
    check('POST de face desconhecida: 404; corpo que não é objeto: 400', (await postJson(port, '/api/faces/perfil', {})).status === 404 && (await postJson(port, '/api/faces/mesa', [1])).status === 400);
    const del = await call('DELETE', '/api/faces/tocando');
    check('DELETE restaura o padrão com o rev da lápide', del.status === 200 && del.data.success === true && del.data.restored === true && del.data.preset.name === 'Tocando' && del.data.preset.rev === 2);
    const del2 = await call('DELETE', '/api/faces/tocando');
    const delNone = await call('DELETE', '/api/faces/perfil');
    check('DELETE é idempotente; face desconhecida: 404', del2.status === 200 && del2.data.preset.rev === 2 && delNone.status === 404, [del2.status, del2.data, delNone.status]);
    const back = await postJson(port, '/api/faces/tocando', { ...after.data, baseRev: 1 });
    check('cópia lida antes de restaurar dá 409 com o padrão', back.status === 409 && back.data.preset.name === 'Tocando' && back.data.preset.rev === 2);
    // fora pelas rotas: POST de face e de preset passam pelo mesmo normalize
    const sis = (await call('GET', '/api/faces/sistema')).data;
    const lots = Array.from({ length: 41 }, (_, i) => ({ actionId: 'a:' + i, title: 'F' + i, index: 90 + i }));
    const foraFace = await postJson(port, '/api/faces/sistema', { ...sis, baseRev: 0, fora: [{ index: 7, actionId: 'discord:toggle_mute', title: 'Mic', colSpan: 2, uid: 'livre-1' }, { icon: 'mic' }, { title: '' }, ...lots] });
    check('POST /api/faces/sistema com fora: só os itens com ação, até 40, sem index', foraFace.status === 200 && Array.isArray(foraFace.data.preset.fora) && foraFace.data.preset.fora.length === 40 && foraFace.data.preset.fora.every((k) => !('index' in k) && (k.actionId || k.title)) && foraFace.data.preset.fora[0].colSpan === 2 && foraFace.data.preset.fora[0].uid === 'livre-1', foraFace.data && foraFace.data.preset && foraFace.data.preset.fora && foraFace.data.preset.fora.slice(0, 2));
    check('e o GET devolve a mesma prateleira', eq((await call('GET', '/api/faces/sistema')).data.fora, foraFace.data.preset.fora));
    const foraPreset = await postJson(port, '/api/presets/fora-x', { name: 'Fora X', rows: 3, cols: 5, keys: [{ index: 0, actionId: 'a:0' }], fora: [{ actionId: 'a:1', colSpan: 0, rowSpan: 3 }, { icon: 'x' }, 7, null, { title: 'B', uid: 'k9' }] });
    check('POST /api/presets/x com fora inválido descarta os itens ruins e os campos ruins', foraPreset.status === 200 && eq(foraPreset.data.preset.fora, [{ actionId: 'a:1', rowSpan: 3 }, { title: 'B' }]), foraPreset.data && foraPreset.data.preset && foraPreset.data.preset.fora);
    await call('DELETE', '/api/presets/fora-x');
    check('restaurar a face tira a prateleira dela', (await call('DELETE', '/api/faces/sistema')).data.preset.fora === undefined);
    srv.switchProfile = sw0;
    check('as rotas de face nunca chamam switchProfile', switches.length === 0, switches);
    const auth = require('../../src/auth'); const orig = auth.classifyRequest;
    auth.classifyRequest = (req, reg) => (req.headers['x-teste-papel'] === 'aparelho' ? { role: 'device', ip: '192.0.2.9', device: { id: 'd1', name: 'Aparelho 1' } } : orig(req, reg));
    const dev = await call('GET', '/api/faces', { 'x-teste-papel': 'aparelho' });
    const devPost = await postJson(port, '/api/faces/mesa', {}, { 'x-teste-papel': 'aparelho' });
    const ctrl = await call('GET', '/api/status', { 'x-teste-papel': 'aparelho' });
    auth.classifyRequest = orig;
    check('aparelho pareado: 403 em GET e POST, como nos presets (controle: /api/status passa)', ctrl.status === 200 && dev.status === 403 && devPost.status === 403, [ctrl.status, dev.status, devPost.status]);
});

section('6 loadFace, pageVisible, updateKey de face e live', async () => {
    await bootServer();
    const faceUpd = (c, pid) => got(c, 'updateKey').filter((m) => m.profile === pid);
    const manageHello = (c) => c.ws.send(JSON.stringify({ event: 'clientHello', device: 'Manage', version: '', width: 1280, height: 800 }));
    // hello do onopen: o deck ainda não fez o primeiro layout e não manda pagina
    const v2 = await open(); hello(v2, { caps: ['layout', 'faces'], classe: 'tablet-deitado' });
    const v1 = await open(); hello(v1, {});
    const mgr = await open(); manageHello(mgr);
    check('controle: quem anuncia faces recebe as três loadFace, na ordem', await waitFor(() => got(v2, 'loadFace').length === 3) && got(v2, 'loadFace').map((m) => m.id + '|' + m.profile).join() === 'mesa|face:mesa,tocando|face:tocando,sistema|face:sistema');
    check('as três loadFace saem depois do deckConfig', v2.msgs.findIndex((m) => m.event === 'deckConfig') >= 0 && v2.msgs.findIndex((m) => m.event === 'deckConfig') < v2.msgs.findIndex((m) => m.event === 'loadFace'));
    check('V1 e gerenciador não recebem loadFace', !got(v1, 'loadFace').length && !got(mgr, 'loadFace').length);
    // Review Focus 3: sem pagina no hello e sem pageVisible, nenhuma face está visível
    srv.broadcastKeyUpdate('face:mesa', 4, { active: true });
    srv.broadcastKeyUpdate(srv.currentProfileId, 0, { title: 'T1' });
    await waitFor(() => got(v2, 'updateKey').some((m) => m.profile === srv.currentProfileId && m.keyIndex === 0));
    check('sem página visível, o updateKey de face não chega', !faceUpd(v2, 'face:mesa').length);
    check('V1 e gerenciador seguem com o updateKey do perfil e nunca recebem o de face', await waitFor(() => got(v1, 'updateKey').some((m) => m.profile === srv.currentProfileId)) && [v1, mgr].every((c) => got(c, 'updateKey').every((m) => !String(m.profile).startsWith('face:'))));
    v2.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'mesa' }));
    check('primeiro pageVisible numa face: loadFace fresca dela', await waitFor(() => got(v2, 'loadFace').length === 4 && got(v2, 'loadFace')[3].id === 'mesa'));
    srv.broadcastKeyUpdate('face:mesa', 4, { active: true });
    check('controle: updateKey da face chega a quem a vê, com o uid', await waitFor(() => faceUpd(v2, 'face:mesa').some((m) => m.keyIndex === 4 && m.uid === 'mic')));
    v2.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'tocando' }));
    check('pageVisible noutra face: loadFace fresca dela', await waitFor(() => got(v2, 'loadFace').length === 5 && got(v2, 'loadFace')[4].id === 'tocando'));
    const n = got(v2, 'updateKey').length;
    srv.broadcastKeyUpdate('face:mesa', 4, { active: false }); srv.broadcastKeyUpdate('face:tocando', 29, { active: true });
    await waitFor(() => got(v2, 'updateKey').slice(n).some((m) => m.profile === 'face:tocando' && m.keyIndex === 29));
    check('só a face visível recebe updateKey', !got(v2, 'updateKey').slice(n).some((m) => m.profile === 'face:mesa'));
    // Review Focus 3: hello reenviado (rotação)
    let dc = got(v2, 'deckConfig').length;
    hello(v2, { caps: ['layout', 'faces'], classe: 'tablet-empe' });   // sem pagina: a do pageVisible fica
    await waitFor(() => got(v2, 'deckConfig').length > dc);            // o servidor já tratou o hello
    srv.broadcastKeyUpdate('face:tocando', 29, { active: false });
    check('hello reenviado sem pagina: nenhuma loadFace e a face visível continua', await waitFor(() => faceUpd(v2, 'face:tocando').some((m) => m.keyIndex === 29 && m.key.active === false)) && got(v2, 'loadFace').length === 5);
    hello(v2, { caps: ['layout', 'faces'], classe: 'tablet-deitado', pagina: { tipo: 'face', id: 'sistema' } });
    check('hello reenviado com pagina de outra face: só a loadFace dela', await waitFor(() => got(v2, 'loadFace').length === 6) && got(v2, 'loadFace')[5].id === 'sistema');
    srv.broadcastKeyUpdate('face:sistema', 0, { title: 'X' });
    check('o pagina do hello conta como página visível', await waitFor(() => faceUpd(v2, 'face:sistema').some((m) => m.keyIndex === 0)));
    // Review Focus 7: live por aparelho
    const dev = srv.devices.create({ name: 'Aparelho 1', ip: '192.0.2.10' }).device;
    serverSide(v2)._deviceId = dev.id;
    const live = () => (srv.listDevices().find((d) => d.id === dev.id) || {}).live || null;
    v2.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'perfil', id: srv.currentProfileId }));
    check('pageVisible atualiza a página do live', await waitFor(() => !!live() && eq(live().pagina, { tipo: 'perfil', id: srv.currentProfileId })), live());
    srv.broadcastKeyUpdate('face:sistema', 0, { title: 'Y' }); srv.broadcastKeyUpdate(srv.currentProfileId, 0, { title: 'T2' });
    await waitFor(() => got(v2, 'updateKey').some((m) => m.profile === srv.currentProfileId && m.key.title === 'T2'));
    check('na página Perfil nenhuma face recebe updateKey', !faceUpd(v2, 'face:sistema').some((m) => m.key.title === 'Y'));
    srv.presetManager.savePreset('outro', { name: 'Outro', rows: 1, cols: 1, keys: [] }); srv.switchProfile('outro');
    check('trocar de perfil com o aparelho na página Perfil leva o id novo ao live', await waitFor(() => !!live() && live().pagina.id === 'outro'), live());
    const mdev = await open(); serverSide(mdev)._deviceId = dev.id; manageHello(mdev);
    await waitFor(() => !!serverSide(mdev)._deck);
    check('o gerenciador do mesmo aparelho, aberto depois do deck, não troca o live', !!live() && eq(live().caps, ['layout', 'faces']), live());
    // Review Focus 4
    const lf = got(v2, 'loadFace').length;
    for (const bad of [{ tipo: 'face', id: 'perfil' }, { tipo: 'janela', id: 'mesa' }, { tipo: 'face' }, {}]) v2.ws.send(JSON.stringify({ event: 'pageVisible', ...bad }));
    for (const c of [v1, mgr]) c.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'mesa' }));
    const naked = await open(); naked.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'mesa' }));   // sem hello
    await sleep(200);
    check('pageVisible malformado, sem hello ou sem caps faces: ignorado, sem lançar', got(v2, 'loadFace').length === lf && [v1, mgr, naked].every((c) => !got(c, 'loadFace').length) && !logged.some((l) => /Erro ao interpretar/.test(l)) && eq(live().pagina, { tipo: 'perfil', id: 'outro' }));
    await postJson(port, '/api/faces/mesa', { ...srv.faceManager.resolve('mesa'), name: 'Mesa 3' });
    check('salvar uma face manda a loadFace dela a quem tem caps faces (mesmo sem vê-la), não à V1 nem ao gerenciador', await waitFor(() => got(v2, 'loadFace').some((m) => m.name === 'Mesa 3')) && !got(v1, 'loadFace').length && !got(mgr, 'loadFace').length);
    // Review Focus 4: soquete que fecha vendo uma face
    const gone = await open(); hello(gone, { caps: ['layout', 'faces'], pagina: { tipo: 'face', id: 'mesa' } });
    await waitFor(() => got(gone, 'loadFace').length === 3);
    const goneSrv = serverSide(gone); let threwGone = null;
    gone.ws.close();
    try { srv.broadcastKeyUpdate('face:mesa', 4, { title: 'Z1' }); } catch (e) { threwGone = e.message; }
    await waitFor(() => !srv.clients.has(goneSrv));
    try { srv.broadcastKeyUpdate('face:mesa', 4, { title: 'Z2' }); } catch (e) { threwGone = e.message; }
    check('soquete que fecha vendo uma face: o updateKey dela não lança e não vai a ninguém', !threwGone && !!goneSrv && srv.visibleFaceOf(goneSrv) === null && !faceUpd(v2, 'face:mesa').some((m) => /^Z/.test(m.key.title || '')), threwGone);
    for (const c of [v2, v1, mgr, mdev, naked]) c.ws.close();
    await waitFor(() => srv.clients.size === 0);
});

section('7 telemetria e Contexto nas faces visíveis', async () => {
    await bootServer();
    const hw = srv.hardwareMonitor; hw.stop(); hw.start = () => {};
    const stats = (t) => ({ cpu: { usage: 10, temp: t, cores: [] }, gpu: { available: false }, ram: { percent: 40, usedGB: '4', totalGB: '16', freeGB: '12' }, net: {}, disk: {}, history: { cpuTemp: [t], ramPercent: [39, 40] } });
    const push = (t) => { hw.currentStats = stats(t); hw.emit('stats', hw.currentStats); };
    // Review Focus 8: a série da RAM só nas faces
    check('stats:ram de face traz a série de 60 s; o de perfil fica como hoje', eq(srv.statUpdateFor('stats:ram', stats(50), true).statHistory, [39, 40]) && srv.statUpdateFor('stats:ram', stats(50), true).statMode === 'bar' && srv.statUpdateFor('stats:ram', stats(50)).statHistory === null);
    check('o monitor do darwin também tem a série ramPercent', Array.isArray(hw.history.ramPercent));
    const d = await open(); hello(d, { caps: ['layout', 'faces'], pagina: { tipo: 'face', id: 'sistema' } });
    const v1 = await open(); hello(v1, {});
    await waitFor(() => got(d, 'loadFace').length === 3);
    const cpuUpd = () => got(d, 'updateKey').filter((m) => m.profile === 'face:sistema' && m.keyIndex === 0).map((m) => m.key.statBig);
    push(50);
    check('controle: stats:cpu_temp da Sistema visível recebe a telemetria', await waitFor(() => cpuUpd().includes('50°C')));
    check('liveProfileIds = perfil atual + faces visíveis', eq(srv.liveProfileIds(), [srv.currentProfileId, 'face:sistema']));
    // Review Focus 2
    d.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'mesa' })); await waitFor(() => got(d, 'loadFace').length === 4);
    push(60);
    check('face invisível sai do liveProfileIds', !srv.liveProfileIds().includes('face:sistema'));
    d.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'sistema' }));
    check('ao voltar, a loadFace traz o valor atual', await waitFor(() => got(d, 'loadFace').length === 5 && got(d, 'loadFace')[4].keys[0].statBig === '60°C'));
    check('face invisível não recebeu a telemetria (o que viesse chegaria antes da loadFace)', !cpuUpd().includes('60°C'));
    const before = cpuUpd().length;
    push(50);
    check('valor igual ao de antes de sumir ainda chega (cache esquecido)', await waitFor(() => cpuUpd().length > before && cpuUpd()[cpuUpd().length - 1] === '50°C'));
    d.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'mesa' })); await waitFor(() => got(d, 'loadFace').length === 6);
    const disc = srv.profiles.get('discord'); disc.isMuted = true; disc.refreshKeys();
    check('mic do Discord espelhado na Mesa visível', await waitFor(() => got(d, 'updateKey').some((m) => m.profile === 'face:mesa' && m.keyIndex === 4 && m.key.active === true)));
    check('a V1 segue recebendo só o updateKey do perfil', got(v1, 'updateKey').every((m) => !String(m.profile).startsWith('face:')));
    // Review Focus 6: Principal sobrescrito com stats:cpu no índice 5 (no embutido, o 5 é o mic do Discord)
    srv.presetManager.savePreset('default', { name: 'Principal', rows: 3, cols: 5, keys: [{ index: 5, actionId: 'stats:cpu', title: 'CPU' }, { index: 6, actionId: 'stats:ram', title: 'RAM' }] });
    srv.switchProfile('default');
    const m0 = got(d, 'updateKey').length;
    push(61); push(62);
    check('controle: a V1 recebe a CPU do Principal (statHead 62°C)', await waitFor(() => got(v1, 'updateKey').some((m) => m.profile === 'default' && m.keyIndex === 5 && m.key.statHead === '62°C')));
    check('a telemetria do perfil atual não é espelhada nas faces', !got(d, 'updateKey').slice(m0).some((m) => m.profile === 'face:mesa' && m.keyIndex === 4), got(d, 'updateKey').slice(m0).filter((m) => m.profile === 'face:mesa'));
    const v1ram = got(v1, 'updateKey').filter((m) => m.profile === 'default' && m.keyIndex === 6);
    check('a V1 recebe o stats:ram do perfil sem série, como hoje', v1ram.length > 0 && v1ram.every((m) => m.key.statHistory === null), v1ram.slice(-1));
    // Contexto
    const summary = { sessions: [] }; srv.claudeSessions.sessionsSummary = () => summary;
    let room = { available: true, inVoice: false, members: [] }; srv.discordRpc.roomSnapshot = () => room;
    const ctx = () => got(d, 'updateKey').filter((m) => m.profile === 'face:mesa' && m.keyIndex === 15).map((m) => m.key);
    srv.pushContextKeys();
    room = { available: true, inVoice: true, channelName: 'Sala A', members: [{ name: 'Pessoa 1', me: true }] }; srv.discordRpc.emit('channel');
    check('chamada: Contexto muda por updateKey', await waitFor(() => ctx().some((k) => k.ctx.estado === 'chamada' && k.ctx.partes[0].tipo === 'sala')));
    summary.sessions = [{ id: 'p', name: 'Sessão p', state: 'waiting', notification_type: 'permission_prompt', tool: 'Bash', since: 5 }];
    srv.claudeSessions.emit('change');
    check('alerta com chamada: pedido e a sala como secundária', await waitFor(() => ctx().some((k) => k.ctx.estado === 'alerta' && k.ctx.partes.map((p) => p.tipo).slice(0, 2).join() === 'pedido,sala')));
    check('o Contexto nunca muda de tamanho', ctx().length > 0 && ctx().every((k) => !('colSpan' in k) && !('rowSpan' in k) && !('index' in k)));
    // Review Focus 4 (soquete que fecha vendo uma face)
    const e = await open(); hello(e, { caps: ['faces'], pagina: { tipo: 'face', id: 'tocando' } });
    await waitFor(() => srv.liveProfileIds().includes('face:tocando'));
    e.ws.close();
    check('soquete fechado tira a face dos visíveis', await waitFor(() => !srv.liveProfileIds().includes('face:tocando')));
    srv.presetManager.savePreset('ctx-teste', { name: 'P', rows: 3, cols: 5, keys: [{ index: 0, actionId: 'context:auto', title: 'Meu' }] });
    srv.switchProfile('ctx-teste'); await waitFor(() => got(v1, 'loadProfile').some((m) => m.id === 'ctx-teste'));
    check('V1: Contexto num perfil aparece como tecla comum com título', got(v1, 'loadProfile').filter((m) => m.id === 'ctx-teste').pop().keys[0].title === 'Pede permissão');
    for (const c of [d, v1]) c.ws.close();
    await waitFor(() => srv.clients.size === 0);
});

(async () => {
    for (const [name, fn] of sections) { try { await fn(); } catch (e) { check(`${name}: sem exceção`, false, e.stack); } }
    out(fails ? `\n${fails} check(s) falharam` : '\nTodos os checks passaram');
    process.exitCode = fails ? 1 : 0;
    if (fake) await fake.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    if (srv) process.kill(process.pid, 'SIGTERM');   // encerra pelo shutdown do servidor, como o deck-reload.test.js
})();
