// Gerenciador V2 (fase 4), uma seção por tarefa. Roda o manage.js e o manage.html inteiros em vm com o DOM falso de
// ../fake-manage-dom.js (opção html: true monta o <body> do manage.html). Sem navegador. Uso: node manage-v2.test.js
//   4 casca: barra lateral, barra de ferramentas, papel pela sessão, Aparelhos com permissão, 4403 e piso do navegador.
//   5 canvas: o deck de verdade num iframe (modo prévia) e a camada de alvos do tamanho do que ele desenhou.
//   6 inspetor em grupos (Tecla, Aparência, Ação, Tamanho e lugar, Testar), motivo do tamanho em texto e biblioteca em painel.
//   7 prateleira "Fora da face": crescer sobre tecla ocupada só com o clique em "Tirar X da face e crescer"; voltar arrastando ou pelo teclado.
//   8 desfazer: até 50 passos por documento (botão e Ctrl+Z), digitações juntas, pilha zerada ao adotar a versão do servidor.
//   9 iPad: folha abaixo de 1100 px, lateral recolhida abaixo de 900, botões de informação no lugar de data-tip e title, saída da página e Property Inspector só no PC.
//  10 faces no editor: Mesa, Tocando e Sistema na lateral e no canvas (loadFace e página ao deck), salvamento com rev e 409 como o do perfil,
//     uid adotado da resposta, biblioteca que esconde plugins e marca o que já está na face, restaurar o padrão e o perfil sem mudança.
//  11 vivas: o hello do gerenciador anuncia faces, o pageVisible acompanha o documento do canvas, o updateKey e o loadFace da face no canvas
//     chegam ao deck da prévia (o estado vivo nunca entra no documento) e a loadFace de outra edição não passa por cima da edição local.
//  12 ver em: "Ver a face em" com as cinco classes (aparelhos reais e telas de exemplo), a tela do canvas, os alvos das classes derivadas
//     (.dtarget por bloco, molduras de continuação, faixa do sistema), a linha da barra e o clique num aparelho da lateral.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WEB = path.join(__dirname, '..', '..', 'web');
const read = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');

let fails = 0;
const check = (name, ok, extra) => {
    console.log((ok ? 'OK  ' : 'FAIL') + ' ' + name + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra)));
    if (!ok) fails++;
};
const sections = [];
const section = (name, fn) => sections.push({ name, fn });

const PROFILE = (id, extra) => Object.assign({
    id, name: id, rows: 3, cols: 5, builtin: false, editable: true, showHardwareHud: false,
    keys: [{ index: 0, title: 'Mic', actionId: 'discord:toggle_mute' }, { index: 1, title: 'PTT', actionId: 'discord:ptt' }]
}, extra || {});
const PROFILES = () => ({
    default: PROFILE('default', { name: 'Principal', builtin: true }),
    jogos: PROFILE('jogos', { name: 'Jogos' }),
    discreto: PROFILE('discreto', { name: 'Discreto', hidden: true })
});
// Dois aparelhos pareados de demonstração: um com o deck aberto (tablet deitado) e outro sem prévia de tela
const DEVICES = () => ([
    { id: 'd1', name: 'Tablet da mesa', ip: '192.168.0.10', online: true, lastSeenAt: 1, gerenciar: false,
        live: { caps: ['layout'], viewport: { w: 1024, h: 768, safe: [0, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina: { tipo: 'perfil', id: 'jogos' } } },
    { id: 'd2', name: 'Celular', ip: '192.168.0.11', online: false, lastSeenAt: 1, gerenciar: false, live: null }
]);
const DEVICE_SESSION = { role: 'device', trusted: false, gerenciar: true, device: { id: 'd9', name: 'iPad' } };
const loadWith = (opts) => require('../fake-manage-dom').loadManage(Object.assign({ html: true, profiles: PROFILES(), current: 'default' }, opts || {}));
const rowOf = (m, id) => m.el(id).closest('.control-group');

// ============================================================ 4. casca
section('4 casca', async () => {
    const html = read('manage.html');
    const js = read('manage.js');
    const css = read('manage.css');
    const m = await loadWith({ devices: DEVICES() });
    const q = (sel) => m.doc.querySelector(sel);
    const all = (sel) => m.doc.querySelectorAll(sel);

    // ---- presença
    const sidebar = m.el('sidebar');
    const groups = ['sb-faces', 'sb-profiles', 'sb-devices', 'sb-settings'];
    check('#sidebar tem os 4 grupos', sidebar.tagName === 'NAV' && groups.every((id) => sidebar.contains(m.el(id))) && groups.every((id) => html.indexOf('id="' + id + '"') > 0), groups.map((id) => sidebar.contains(m.el(id))));
    check('#sb-faces nasce hidden (sem faces carregadas, nada a mostrar; as faces entram na Tarefa 10)', m.el('sb-faces').hidden === true || m.el('sb-faces').closest('[hidden]') !== null);
    const sections = all('section.settings-section');
    const items = m.el('sb-settings').querySelectorAll('.sb-item').filter((n) => n.getAttribute('data-section') !== null);
    check('#sb-settings tem um item por settings-section do HTML', sections.length >= 14 && items.length === sections.length, [sections.length, items.length]);
    check('cada seção de Ajustes tem id (set-<nome>, ou o id antigo no autostart e no servidor) e o item aponta para ele',
        sections.every((s) => /^(set-[a-z0-9-]+|autostart-section|server-section)$/.test(s.id)) && sections.every((s, i) => items.some((it) => it.getAttribute('data-section') === s.id)),
        sections.map((s) => s.id));
    check('#autostart-section e #server-section ganham pc-only e mantêm o id', ['autostart-section', 'server-section'].every((id) => m.el(id).tagName === 'SECTION' && m.el(id).classList.contains('pc-only')));
    check('#sb-plugins é um botão pc-only dentro de #sb-settings', m.el('sb-plugins').tagName === 'BUTTON' && m.el('sb-plugins').classList.contains('pc-only') && m.el('sb-settings').contains(m.el('sb-plugins')));
    check('rodapé da lateral #sb-foot guarda os quatro chips e o AUTO', m.el('sb-foot').contains(m.el('status-chips')) && m.el('sb-foot').contains(m.el('btn-auto'))
        && ['chip-obs', 'chip-ts', 'chip-discord', 'chip-keys'].every((id) => m.el('status-chips').contains(m.el(id))));
    const bar = m.el('btn-add').closest('header');
    check('barra de ferramentas: título, resumo, Ver a face em (visível com um documento no canvas), Desfazer (disabled), Adicionar, Abrir deck e Ajustes',
        !!bar && ['stage-title', 'stage-summary', 'save-state', 'btn-view-in', 'btn-undo', 'btn-add', 'btn-settings'].every((id) => bar.contains(m.el(id)))
        && m.el('btn-view-in').hidden === false && m.el('btn-undo').disabled === true && !!bar.querySelector('a.tbtn-primary'));
    check('o título e o resumo não ficam mais dentro do palco', !m.el('stage').contains(m.el('stage-title')) && !m.el('stage').contains(m.el('stage-summary')));
    check('ordem de Ajustes preservada: Dispositivos, recarga, perfil no celular e depois Tema do deck', (() => {
        const a = html.indexOf('<h3>Dispositivos (acesso ao deck)</h3>'), b = html.indexOf('data-path="ui.deckReloadMinutes"'), c = html.indexOf('id="cfg-ui-deck-perfil-celular"'), d = html.indexOf('<h3>Tema do deck</h3>');
        return a > 0 && b > a && c > b && d > c;
    })());

    // ---- ganchos de hoje
    const wanted = ['device-grid', 'grid-live', 'save-state', 'f-title', 'f-col-span', 'insp-preview', 'menu-form', 'menu-confirm-ok', 'settings-modal', 'plugins-modal', 'tray-status', 'cfg-autostart', 'claude-hook-snippet', 'pairing-cards', 'stage-hint', 'device-wrap', 'inspector', 'action-groups'];
    const missing = wanted.filter((id) => html.indexOf('id="' + id + '"') < 0);
    check('ganchos de hoje: a lista fixa de ids está no manage.html', missing.length === 0, missing);
    const used = new Set();
    for (const re of [/\$\('([\w-]+)'\)/g, /getElementById\('([\w-]+)'\)/g]) { let mm; while ((mm = re.exec(js))) used.add(mm[1]); }
    const lost = [...used].filter((id) => html.indexOf('id="' + id + '"') < 0);
    check('todo id que o manage.js busca por nome existe no manage.html (nenhum $() devolve null no navegador)', used.size > 100 && lost.length === 0, lost);
    const fnames = ['planMove', 'moveKey', 'selectKey', 'renderGrid', 'handleServerMessage', 'loadProfiles', 'describeTray', 'numberFieldError', 'loadPropertyInspector', 'renderPairingCards', 'installPluginFile', 'openSettings',
        'loadSession', 'applyRole', 'renderSidebar', 'renderSidebarProfiles', 'renderSidebarDevices', 'renameDevice', 'setDeviceManage'];
    const notFns = fnames.filter((n) => m.run('typeof ' + n) !== 'function');
    check('funções de hoje e as novas da casca continuam vivas', notFns.length === 0, notFns);
    check('o ponto de entrada do deck e os campos de Ajustes continuam estáticos com data-path', all('[data-path]').length >= 30 && m.el('cfg-autostart').getAttribute('data-path') === null);

    // ---- sessão e ordem do boot
    check('o boot pede /api/session antes das outras cargas', m.server.log[0] && m.server.log[0].path === '/api/session', m.server.log.slice(0, 3));
    const sess = m.state().session;
    check('state.session = { role, trusted, gerenciar } com a sessão padrão do PC', sess && sess.role === 'trusted' && sess.trusted === true && sess.gerenciar === true, sess);

    // ---- papel
    await m.run('openSettings()'); await m.settle();
    const pcOnly = ['autostart-section', 'server-section', 'sb-plugins'];
    check('papel PC: nada pc-only fica hidden e a linha de obs.password aparece', pcOnly.every((id) => !m.el(id).hidden) && !rowOf(m, 'cfg-obs-password').hidden && !m.el('set-obs').hidden);
    check('papel PC: abrir Ajustes sem seção não marca nenhuma como atual', all('.settings-section').every((s) => !s.classList.contains('is-current')));

    const d = await loadWith({ session: DEVICE_SESSION, config: { ui: { deckReloadMinutes: 5 } } });
    await d.run('openSettings()'); await d.settle();
    check('papel aparelho: state.session guarda { role: device, trusted: false, gerenciar: true }', d.state().session.trusted === false && d.state().session.role === 'device' && d.state().session.gerenciar === true, d.state().session);
    check('papel aparelho: #autostart-section, #server-section e #sb-plugins ficam hidden', pcOnly.every((id) => d.el(id).hidden), pcOnly.map((id) => d.el(id).hidden));
    check('papel aparelho: a linha de obs.password (que não veio no GET /api/config) fica hidden e a de ui.deckReloadMinutes não', rowOf(d, 'cfg-obs-password').hidden && !rowOf(d, 'cfg-ui-deck-reload').hidden);
    check('papel aparelho: a seção inteira de OBS some quando todas as linhas dela somem, e o item dela na lateral', d.el('set-obs').hidden && !d.el('set-dispositivos').hidden
        && d.el('sb-settings').querySelector('[data-section="set-obs"]').hidden && !d.el('sb-settings').querySelector('[data-section="set-dispositivos"]').hidden);
    const dt = await loadWith({ session: DEVICE_SESSION, config: { teamspeak: { mode: 'auto', pttMode: 'toggle' } } });
    await dt.run('openSettings()'); await dt.settle();
    check('papel aparelho: a linha de colunas que ficou sem campo (host e portas do TeamSpeak) some, e a seção continua com o que veio',
        dt.el('cfg-ts-host').closest('.settings-row').hidden && dt.el('cfg-ts-api-key').closest('.settings-row').hidden && !dt.el('set-teamspeak').hidden && !rowOf(dt, 'cfg-ts-mode').hidden && !rowOf(dt, 'cfg-ts-ptt').hidden);
    check('papel aparelho: os itens de Iniciar com o PC e Servidor também somem da lateral', ['autostart-section', 'server-section'].every((id) => d.el('sb-settings').querySelector('[data-section="' + id + '"]').hidden));
    check('papel aparelho: a lateral já esconde o que não veio, sem precisar abrir os Ajustes', (await loadWith({ session: DEVICE_SESSION, config: { ui: { deckReloadMinutes: 5 } } })).el('sb-settings').querySelector('[data-section="set-obs"]').hidden);
    check('papel aparelho: o showAutostart não reabre a seção do Iniciar com o PC', d.el('autostart-section').hidden && !d.server.log.some((r) => r.path === '/api/autostart' || r.path === '/api/claude'), d.server.log.map((r) => r.path));
    const dn = await loadWith({ session: { __status: 500, data: { error: 'x' } } });
    check('sem sessão (erro do servidor): fecha por padrão, { trusted: false }', dn.state().session.trusted === false && dn.state().session.gerenciar === false && dn.el('sb-plugins').hidden, dn.state().session);

    // ---- openSettings(sectionId)
    const s1 = await loadWith({});
    await s1.run("openSettings('set-obs')"); await s1.settle();
    check('openSettings(id) abre o modal e marca a seção como atual', s1.el('settings-modal').classList.contains('active') && s1.el('set-obs').classList.contains('is-current'));
    await s1.run('closeSettings()');
    await s1.run("openSettings('set-discord')"); await s1.settle();
    check('openSettings(outro id) move a marca', s1.el('set-discord').classList.contains('is-current') && !s1.el('set-obs').classList.contains('is-current'));
    await s1.run('closeSettings()');
    s1.fire(s1.el('sb-settings').querySelector('[data-section="set-obs"]'), 'click'); await s1.settle();
    check('clicar num item da lateral abre os Ajustes naquela seção', s1.el('settings-modal').classList.contains('active') && s1.el('set-obs').classList.contains('is-current'));
    await s1.run('closeSettings()');
    s1.fire(s1.el('btn-settings'), 'click'); await s1.settle();
    check('o botão de Ajustes da barra abre sem seção (o evento do clique não vira id)', s1.el('settings-modal').classList.contains('active') && s1.doc.querySelectorAll('.settings-section').every((s) => !s.classList.contains('is-current')));
    s1.fire(s1.el('sb-plugins'), 'click'); await s1.settle();
    check('o item Plugins da lateral abre o modal de plugins', s1.el('plugins-modal').classList.contains('active'));

    // ---- perfis na lateral
    const sp = m.el('sb-profiles');
    const pitems = sp.querySelectorAll('.sb-item');
    check('lateral: os perfis do picker, um item por perfil, com data-profile', pitems.length === 3 && ['default', 'jogos', 'discreto'].every((id) => pitems.some((n) => n.getAttribute('data-profile') === id)), pitems.map((n) => n.getAttribute('data-profile')));
    const textOf = (id) => (pitems.find((n) => n.getAttribute('data-profile') === id) || { textContent: '' }).textContent;
    const activeMark = (id) => pitems.find((n) => n.getAttribute('data-profile') === id).querySelector('.sb-active');
    check('lateral: as mesmas etiquetas do picker (embutido, oculto) e o ativo no tablet marcado, em texto também', /embutido/.test(textOf('default')) && /oculto/.test(textOf('discreto')) && !/embutido|oculto/.test(textOf('jogos'))
        && !!activeMark('default') && /ativo no tablet/.test(activeMark('default').textContent) && !activeMark('jogos') && !activeMark('discreto'), ['default', 'jogos', 'discreto'].map(textOf));
    const first = sp.querySelectorAll('.sb-item')[0];
    await m.run('renderAll({ quiet: true })');
    check('lateral: uma renderização sem mudança não refaz a lista (o foco não se perde)', sp.querySelectorAll('.sb-item')[0] === first);
    m.fire(pitems.find((n) => n.getAttribute('data-profile') === 'jogos'), 'click'); await m.settle();
    check('lateral: clicar num perfil o edita e o põe no tablet, como o picker', m.state().editingId === 'jogos' && m.server.switches.indexOf('jogos') >= 0 && m.el('stage-title').textContent === 'Jogos', [m.state().editingId, m.server.switches]);
    check('lateral: só o item em edição leva aria-current="page" (e o ativo no tablet passou para o mesmo)', m.el('sb-profiles').querySelectorAll('.sb-item').filter((n) => n.getAttribute('aria-current') === 'page').map((n) => n.getAttribute('data-profile')).join() === 'jogos'
        && !!m.el('sb-profiles').querySelectorAll('.sb-item').find((n) => n.getAttribute('data-profile') === 'jogos').querySelector('.sb-active'));
    check('resumo da barra: grade, teclas com conteúdo, de quem é o perfil e quem o vê na tela do canvas (o "ativo no tablet" é a pílula do título)', m.el('stage-summary').textContent === '3×5 · 2 teclas · meu perfil · ● ao vivo no Tablet da mesa' && m.el('stage-active-pill').hidden === false, [m.el('stage-summary').textContent, m.el('stage-active-pill').hidden]);

    // ---- Aparelhos
    const sd = m.el('sb-devices');
    check('Aparelhos: a lista mostra a classe e o tamanho de quem tem o deck aberto, e "sem prévia de tela" para quem não tem',
        /Tablet deitado/.test(sd.textContent) && /1024 × 768/.test(sd.textContent) && /sem prévia de tela/.test(sd.textContent), sd.textContent);
    check('Aparelhos: o que mostra agora (o nome do perfil, não o id) e o ponto verde só de quem está online',
        /Jogos/.test(sd.querySelector('[data-device="d1"]').textContent) && sd.querySelectorAll('.is-online').length === 1 && sd.querySelector('[data-device="d1"] .is-online') !== null);
    const sw = sd.querySelector('[data-device="d1"] input.dev-manage');
    check('Aparelhos no PC: cada um tem o interruptor "Pode gerenciar" e o botão de renomear', !!sw && /Pode gerenciar/.test(sd.querySelector('[data-device="d1"]').textContent) && sd.querySelectorAll('input.dev-manage').length === 2 && sd.querySelectorAll('.dev-rename').length === 2);
    sw.checked = true; m.fire(sw, 'change'); await m.settle();
    check('o interruptor do primeiro aparelho manda { gerenciar: true } ao servidor', JSON.stringify(m.server.devicePosts) === JSON.stringify([{ id: 'd1', body: { gerenciar: true } }]), m.server.devicePosts);
    check('o estado local acompanha a resposta', m.state().devices.find((x) => x.id === 'd1').gerenciar === true && sd.querySelector('[data-device="d1"] input.dev-manage').checked === true);
    const swOff = sd.querySelector('[data-device="d1"] input.dev-manage'); swOff.checked = false; m.fire(swOff, 'change'); await m.settle();
    check('desligar o interruptor manda { gerenciar: false }', JSON.stringify(m.server.devicePosts[1]) === JSON.stringify({ id: 'd1', body: { gerenciar: false } }) && m.state().devices.find((x) => x.id === 'd1').gerenciar === false, m.server.devicePosts);
    sd.querySelector('[data-device="d2"] .dev-rename').click();
    const nameIn = sd.querySelector('[data-device="d2"] input.dev-name-input');
    check('renomear abre um campo no lugar do nome', !!nameIn && nameIn.value === 'Celular');
    nameIn.value = '  Celular da sala '; m.key(nameIn, 'Enter'); await m.settle();
    check('Enter no campo manda { name } ao servidor', JSON.stringify(m.server.devicePosts[2]) === JSON.stringify({ id: 'd2', body: { name: 'Celular da sala' } }), m.server.devicePosts);
    check('e a lista mostra o nome novo', /Celular da sala/.test(sd.textContent) && !sd.querySelector('input.dev-name-input'), sd.textContent);
    sd.querySelector('[data-device="d1"] .dev-rename').click();
    const esc = sd.querySelector('[data-device="d1"] input.dev-name-input'); esc.value = 'outro'; m.key(esc, 'Escape'); await m.settle();
    check('Esc no campo cancela sem mandar nada', m.server.devicePosts.length === 3 && /Tablet da mesa/.test(sd.textContent));
    const dd = await loadWith({ session: DEVICE_SESSION, devices: DEVICES() });
    const dsd = dd.el('sb-devices');
    check('Aparelhos como aparelho: a lista aparece, sem interruptor nem renomear', /Tablet deitado/.test(dsd.textContent) && dsd.querySelectorAll('input.dev-manage').length === 0 && dsd.querySelectorAll('.dev-rename').length === 0);
    dd.sockets[0].onopen(); m.sockets[0].onopen(); await dd.settle(); await m.settle();
    check('Aparelhos como aparelho: ao abrir o WebSocket nem pede a lista de PINs, que é do PC', !dd.server.log.some((r) => r.path === '/api/pair/pending'), dd.server.log.map((r) => r.path));
    check('o PC pede a lista de PINs ao abrir o WebSocket', m.server.log.some((r) => r.path === '/api/pair/pending'));

    // ---- 4403
    const ws0 = dd.sockets[dd.sockets.length - 1];
    const before = dd.sockets.length;
    ws0.onclose({ code: 4403 });
    const t = dd.toasts.filter((x) => /permiss/i.test(x.msg));
    dd.advance(5000); await dd.settle();
    check('4403: aviso persistente (duration 0) sobre a permissão', t.length === 1 && t[0].duration === 0 && /permissão de gerenciar foi removida/i.test(t[0].msg), dd.toasts);
    check('4403: não reconecta', dd.sockets.length === before, [before, dd.sockets.length]);
    check('4403: o indicador de conexão fica sem conexão', dd.el('conn-text').textContent === 'Sem conexão');
    const wc = m.sockets[m.sockets.length - 1];
    const nBefore = m.sockets.length;
    wc.onclose({ code: 1006 }); m.advance(2600); await m.settle();
    check('controle: outro código de fechamento reconecta como sempre', m.sockets.length === nBefore + 1, [nBefore, m.sockets.length]);

    // ---- pele: claro e escuro
    const scripts = (html.match(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g) || []);
    check('manage.html tem um script inline no <head> que acompanha prefers-color-scheme', scripts.length === 1 && html.indexOf(scripts[0]) < html.indexOf('<body') && /color-scheme: dark/.test(scripts[0]));
    const runScheme = (dark) => {
        const classes = new Set(); const listeners = [];
        const mq = { matches: dark, addEventListener: (t, fn) => listeners.push(fn), addListener: (fn) => listeners.push(fn) };
        const ctx = vm.createContext({ window: { matchMedia: () => mq }, document: { documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } } } });
        vm.runInContext(scripts[0].replace(/^<script[^>]*>|<\/script>$/g, ''), ctx);
        return { classes, listeners, mq };
    };
    const lightRun = runScheme(false), darkRun = runScheme(true);
    check('sistema claro: html fica sem t-escuro', !lightRun.classes.has('t-escuro'));
    check('sistema escuro: html ganha t-escuro', darkRun.classes.has('t-escuro'));
    lightRun.mq.matches = true; lightRun.listeners.forEach((fn) => fn({ matches: true }));
    check('quando o sistema troca, a classe acompanha', lightRun.classes.has('t-escuro'));
    const rootBlock = (/:root\s*\{([\s\S]*?)\n\}/.exec(css) || [])[1] || '';
    const darkBlock = (/html\.t-escuro\s*\{([\s\S]*?)\n\}/.exec(css) || [])[1] || '';
    check('<meta name="color-scheme"> declara claro e escuro, e o CSS segue (light em :root, dark em html.t-escuro)', /<meta name="color-scheme" content="light dark">/.test(html) && /color-scheme:\s*light/.test(rootBlock) && /color-scheme:\s*dark/.test(darkBlock));
    const tokens = ['--accent', '--sb', '--tb', '--cv', '--ins', '--grp', '--line', '--amber', '--amber-bg'];
    check('tokens da prévia nos dois temas (claro em :root, escuro em html.t-escuro)', tokens.every((t) => rootBlock.indexOf(t + ':') >= 0 && darkBlock.indexOf(t + ':') >= 0), tokens.filter((t) => rootBlock.indexOf(t + ':') < 0 || darkBlock.indexOf(t + ':') < 0));
    check('os raios da prévia (6, 7, 10 e 14)', ['--radius-xs: 6px', '--radius-sm: 7px', '--radius: 10px', '--radius-lg: 14px'].every((r) => rootBlock.indexOf(r) >= 0));
    check('a pilha de fonte de hoje fica (--font-ui com -apple-system, sem fonte baixada)', /--font-ui:\s*-apple-system, BlinkMacSystemFont, system-ui/.test(css) && !/@font-face/.test(css));
    check('.pc-only[hidden] some mesmo com display próprio', /\.pc-only\[hidden\]\s*\{[^}]*display:\s*none/.test(css));

    // ---- sem marca e piso do navegador
    const brand = /macOS|SF Pro|SF Symbols|\bApple\b/;
    check('sem marca: manage.html e manage.js não citam macOS, SF Pro, SF Symbols nem Apple', !brand.test(html) && !brand.test(js), [brand.exec(html), brand.exec(js)]);
    check('sem marca: o manage.css só tem -apple-system na pilha de fonte', !brand.test(css.replace(/-apple-system/g, '')) && css.split('\n').filter((l) => /-apple-system/.test(l)).every((l) => /--font-ui:/.test(l)));
    check('a nota de plugins diz "outros sistemas"', /plugins nativos de outros sistemas/.test(html) && !/Windows\/macOS/.test(html));
    check('piso: sem color-mix() no manage.css nem no manage.html', css.indexOf('color-mix(') < 0 && html.indexOf('color-mix(') < 0);
    const blocks = css.match(/\{[^{}]*\}/g) || [];
    const badSelect = blocks.filter((b) => /(?:^|[^-])user-select\s*:/.test(b) && !/-webkit-user-select\s*:/.test(b));
    check('piso: cada user-select vem com -webkit-user-select na mesma regra', badSelect.length === 0, badSelect.slice(0, 3));
    check('piso: o user-select inline do manage.html também', (html.match(/style="[^"]*user-select[^"]*"/g) || []).every((s) => /-webkit-user-select/.test(s)));
    check('piso: o manage.js não ouve eventos de mouse (só Pointer Events)', !/addEventListener\(\s*['"]mouse/.test(js));
});

// ============================================================ 5. canvas
// Perfil do dono (4 linhas x 7 colunas) com um bloco 2x2 (Sala), um 2x1 (Foco) e duas teclas comuns; só estrutura
const MAIN47 = () => ({
    id: 'default', name: 'Principal', rows: 4, cols: 7, builtin: true, editable: true, showHardwareHud: false,
    keys: [
        { index: 0, title: 'Sala', actionId: 'discord:voice_room', colSpan: 2, rowSpan: 2 },
        { index: 2, title: 'Foco', actionId: 'discord:focus', colSpan: 2 },
        { index: 4, title: 'PTT', actionId: 'discord:ptt' },
        { index: 9, title: 'Mic', actionId: 'discord:toggle_mute' }
    ]
});
const tabletAt = (w, h, extra) => Object.assign({
    id: 'dt', name: 'Tablet', ip: '192.168.0.20', online: true, lastSeenAt: 1, gerenciar: false,
    live: { caps: ['layout'], viewport: { w, h, safe: [0, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina: { tipo: 'perfil', id: 'default' } }
}, extra || {});
const READY = { matdeckPreview: 1, type: 'ready' };
// A mensagem de layout que o deck da prévia manda (a forma do previewLayout() do app.js), calculada pelo layout.js do repositório
function deckLayout(profile, w, h, safe) {
    const L = require('../../web/layout.js');
    const sf = safe || [0, 0, 0, 0];
    const res = L.calcular({ tipo: 'perfil', id: profile.id, cols: profile.cols, rows: profile.rows, keys: profile.keys }, { w, h, safe: sf }, { pele: 'v2', reservaTopo: 39 });
    const g = res.grade;
    const porId = {};
    for (const id of Object.keys(res.porId)) { const b = res.porId[id]; porId[id] = { c: b.c, r: b.r, w: b.w, h: b.h, x: b.x, y: b.y, larg: b.larg, alt: b.alt, pagina: b.pagina }; }
    const msg = {
        matdeckPreview: 1, type: 'layout', classe: res.classe, vp: { w, h, safe: { t: sf[0], r: sf[1], b: sf[2], l: sf[3] } },
        grade: { cols: g.cols, rows: g.rows, cw: g.cw, ch: g.ch, gap: g.gap, ox: g.ox, oy: g.oy },
        paginas: res.paginas.map((pg) => ({ alvos: pg.alvos, blocos: pg.blocos.map((b) => b.id) })), porId, avisos: []
    };
    return { msg, res };
}
// "N / span M" do nó -> { c, r, w, h } em células
const cellsOf = (el) => {
    const c = /^(\d+) \/ span (\d+)$/.exec(el.style.gridColumn || ''), r = /^(\d+) \/ span (\d+)$/.exec(el.style.gridRow || '');
    return c && r ? { c: Number(c[1]) - 1, w: Number(c[2]), r: Number(r[1]) - 1, h: Number(r[2]) } : null;
};
const shapeOf = (p) => (p.keys || []).filter((k) => k.title || k.actionId).map((k) => `${k.index}:${k.title}:${k.colSpan || 1}x${k.rowSpan || 1}`).sort().join('|');

// ============================================================ 4. filtro dos ícones
// No tema claro o --icon-fx escurece os glifos brancos de icons.json (state.icons); foto enviada, ícone de app e imagem
// de plugin são coloridos e não podem sair cinza. O teste lê as regras do manage.css que aplicam o filtro e vê quais
// <img> do DOM elas alcançam, sem depender do nome da classe.
section('4 ícones: o filtro do tema claro só nos glifos de icons.json', async () => {
    const css = read('manage.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const filterSelectors = [];
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (/(^|[;\s])filter\s*:\s*var\(--icon-fx\)/.test(rule[2])) for (const sel of rule[1].split(',')) filterSelectors.push(sel.trim());
    }
    check('o manage.css aplica o --icon-fx em algum seletor', filterSelectors.length > 0, filterSelectors);
    const filtered = (img) => filterSelectors.some((sel) => { try { return img.matches(sel); } catch (e) { return false; } });

    const GLYPH = { grid: 'data:image/png;base64,R1JJRA==', mic: 'data:image/png;base64,TUlD', home: 'data:image/png;base64,SE9NRQ==', open: 'data:image/png;base64,T1BFTg==' };
    const PHOTO = '/media/foto-1234.jpg';
    const APPCOLOR = 'data:image/png;base64,QVBQQ09MT1I=';
    const PLUGIN = 'data:image/png;base64,UExVR0lO';
    const profiles = {
        default: PROFILE('default', { name: 'Principal', builtin: true }),
        foto: PROFILE('foto', { name: 'Foto', keys: [
            { index: 0, title: 'Foto', icon: PHOTO, actionId: 'discord:toggle_mute' },
            { index: 1, title: 'App', icon: APPCOLOR, actionId: 'launch:app:x' },
            { index: 2, title: 'Glifo', icon: GLYPH.mic, actionId: 'plugin:p:a' }] }),
        appico: PROFILE('appico', { name: 'AppIco', keys: [{ index: 0, title: 'A', icon: APPCOLOR }] }),
        glifo: PROFILE('glifo', { name: 'Glifo', keys: [{ index: 0, title: 'G', icon: GLYPH.mic }] }),
        vazio: PROFILE('vazio', { name: 'Vazio', keys: [{ index: 0, title: 'V' }] })
    };
    const catalog = { groups: [
        { id: 'voz', label: 'Voz', icon: 'mic', actions: [
            { id: 'discord:toggle_mute', label: 'Mutar', icon: 'mic' },
            { id: 'launch:app:x', label: 'Meu app', icon: 'open', iconUrl: '/api/apps/x/icon' }] },
        { id: 'plug', label: 'Plugin', iconData: PLUGIN, actions: [
            { id: 'plugin:p:a', label: 'Do plugin', icon: 'grid', iconData: PLUGIN }] }
    ] };
    const m = await loadWith({ profiles, catalog, icons: GLYPH, current: 'foto' });
    const imgOf = (root, sel) => { const n = root && root.querySelector(sel); return n && (n.tagName === 'IMG' ? n : n.querySelector('img')); };
    const src = (img) => (img ? img.getAttribute('src') : null);

    // ---- lateral: o ícone do perfil (profileIconUrl)
    const side = (id) => imgOf(m.el('sb-profiles').querySelector(`.sb-item[data-profile="${id}"]`), '.sb-ico');
    check('lateral: o perfil embutido (glifo home) leva o filtro', !!side('default') && src(side('default')) === GLYPH.home && filtered(side('default')), side('default') && src(side('default')));
    check('lateral: o perfil sem tecla com ícone cai no glifo grid e leva o filtro', !!side('vazio') && src(side('vazio')) === GLYPH.grid && filtered(side('vazio')));
    check('lateral: o perfil cuja primeira tecla tem um glifo de icons.json leva o filtro', !!side('glifo') && src(side('glifo')) === GLYPH.mic && filtered(side('glifo')));
    check('lateral: o perfil cuja primeira tecla tem foto enviada NÃO leva o filtro (não vira silhueta cinza)', !!side('foto') && src(side('foto')) === PHOTO && !filtered(side('foto')), side('foto') && src(side('foto')));
    check('lateral: o perfil cuja primeira tecla tem ícone de app NÃO leva o filtro', !!side('appico') && src(side('appico')) === APPCOLOR && !filtered(side('appico')), side('appico') && src(side('appico')));

    // ---- seletor de perfil da barra de ferramentas (mesma regra)
    m.fire(m.el('profile-btn'), 'click'); await m.settle();
    const pick = (id) => imgOf(m.el('profile-list').querySelector(`.picker-item[data-id="${id}"]`), '.picker-icon');
    check('seletor: glifo leva o filtro e foto não', !!pick('default') && filtered(pick('default')) && !!pick('foto') && !filtered(pick('foto')), [pick('default') && src(pick('default')), pick('foto') && src(pick('foto'))]);

    // ---- biblioteca de ações
    const groupHead = (id) => imgOf(m.el('action-groups').querySelector(`#agroup-${id}`).parentNode, '.agroup-icon');
    check('biblioteca: o ícone do grupo vindo de icons.json leva o filtro', !!groupHead('voz') && src(groupHead('voz')) === GLYPH.mic && filtered(groupHead('voz')), groupHead('voz') && src(groupHead('voz')));
    check('biblioteca: o ícone do grupo vindo do plugin (iconData) NÃO leva o filtro', !!groupHead('plug') && src(groupHead('plug')) === PLUGIN && !filtered(groupHead('plug')), groupHead('plug') && src(groupHead('plug')));
    const aitem = (id) => imgOf(m.actionItem(id), '.aitem-icon');
    check('biblioteca: a ação com glifo de icons.json leva o filtro', !!aitem('discord:toggle_mute') && src(aitem('discord:toggle_mute')) === GLYPH.mic && filtered(aitem('discord:toggle_mute')));
    check('biblioteca: o app com iconUrl colorido NÃO leva o filtro (os apps não viram um borrão cinza igual)', !!aitem('launch:app:x') && src(aitem('launch:app:x')) === '/api/apps/x/icon' && !filtered(aitem('launch:app:x')), aitem('launch:app:x') && src(aitem('launch:app:x')));
    check('biblioteca: a ação de plugin com iconData NÃO leva o filtro', !!aitem('plugin:p:a') && src(aitem('plugin:p:a')) === PLUGIN && !filtered(aitem('plugin:p:a')), aitem('plugin:p:a') && src(aitem('plugin:p:a')));

    // ---- inspetor: miniatura do ícone da tecla e caixa da ação
    const inspect = (i) => { m.run(`selectKey(${i})`); return { thumb: imgOf(m.el('f-icon-thumb'), 'img'), box: imgOf(m.el('action-box-icon'), 'img') }; };
    const k0 = inspect(0);
    check('inspetor: a miniatura de uma tecla com foto enviada NÃO leva o filtro', !!k0.thumb && src(k0.thumb) === PHOTO && !filtered(k0.thumb), k0.thumb && src(k0.thumb));
    check('inspetor: a caixa da ação com glifo leva o filtro', !!k0.box && src(k0.box) === GLYPH.mic && filtered(k0.box), k0.box && src(k0.box));
    const k1 = inspect(1);
    check('inspetor: a miniatura de uma tecla com ícone de app NÃO leva o filtro', !!k1.thumb && src(k1.thumb) === APPCOLOR && !filtered(k1.thumb), k1.thumb && src(k1.thumb));
    check('inspetor: a caixa de uma ação de app (iconUrl) NÃO leva o filtro', !!k1.box && src(k1.box) === '/api/apps/x/icon' && !filtered(k1.box), k1.box && src(k1.box));
    const k2 = inspect(2);
    check('inspetor: a miniatura de uma tecla com glifo de icons.json leva o filtro', !!k2.thumb && src(k2.thumb) === GLYPH.mic && filtered(k2.thumb), k2.thumb && src(k2.thumb));
    check('inspetor: a caixa de uma ação de plugin (iconData) NÃO leva o filtro', !!k2.box && src(k2.box) === PLUGIN && !filtered(k2.box), k2.box && src(k2.box));

    // ---- seletor de ícones: só glifos de icons.json, todos filtrados
    m.fire(m.el('f-icon-btn'), 'click'); await m.settle();
    const cells = m.el('icon-grid').querySelectorAll('.icon-cell img');
    check('seletor de ícones: tem uma célula por ícone de icons.json e todas levam o filtro', cells.length === Object.keys(GLYPH).length && cells.every(filtered), cells.map((c) => [src(c).slice(-6), filtered(c)]));
});

section('5 canvas', async () => {
    const html = read('manage.html');
    const js = read('manage.js');
    const css = read('manage.css');
    const ORIGIN = 'http://127.0.0.1:1';
    const loadFrame = (opts) => loadWith(Object.assign({ frame: true, profiles: { default: MAIN47() }, devices: [tabletAt(1024, 768)] }, opts || {}));

    // ---- o iframe e a folha de estilo
    const doc0 = (/<iframe[^>]*id="deck-frame"[^>]*>/.exec(html) || [''])[0];
    check('manage.html: #deck-frame aponta para o deck em modo prévia por caminho relativo, fora do foco e dos leitores de tela',
        /src="index\.html\?previa=1"/.test(doc0) && /title="Prévia do deck"/.test(doc0) && /tabindex="-1"/.test(doc0) && /aria-hidden="true"/.test(doc0), doc0);
    const bezelAt = html.indexOf('class="device-bezel"');
    check('o iframe fica dentro do .device-bezel, antes do #device-grid', bezelAt > 0 && html.indexOf('id="deck-frame"', bezelAt) > bezelAt && html.indexOf('id="deck-frame"') < html.indexOf('id="device-grid"'));
    check('manage.css: o iframe não recebe ponteiro e gira pela origem 0 0', /#deck-frame\s*\{[^}]*pointer-events:\s*none/.test(css) && /#deck-frame\s*\{[^}]*transform-origin:\s*0 0/.test(css) && /#deck-frame\s*\{[^}]*border:\s*0/.test(css));
    check('manage.css: a grade usa colunas, linhas e vão do deck (--key-size, --key-size-h, --key-gap)',
        /grid-template-columns:\s*repeat\(var\(--cols[^)]*\),\s*var\(--key-size\)\)/.test(css) && /grid-template-rows:\s*repeat\(var\(--rows[^)]*\),\s*var\(--key-size-h,\s*var\(--key-size\)\)\)/.test(css) && /gap:\s*var\(--key-gap/.test(css));
    check('manage.css: com .has-deck o conteúdo das teclas some, e a seleção, o alvo e a recusa continuam visíveis',
        /\.device-wrap\.has-deck \.mkey > \*:not\(\.mkey-clear\)\s*\{[^}]*opacity:\s*0/.test(css) && /\.device-wrap\.has-deck \.mkey\.is-selected\s*\{[^}]*border-color/.test(css) && !/\.pdrag-ghost[^{]*\{[^}]*opacity:\s*0(?![.\d])/.test(css));

    // ---- sem layout do deck: geometria de hoje
    const plain = await loadFrame({ devices: [] });
    check('sem mensagem do deck: nada de .has-deck, grade quadrada com vão 14 e sem --key-size-h',
        !plain.el('device-wrap').classList.contains('has-deck') && plain.grid.style.getPropertyValue('--key-size-h') === '' && plain.grid.style.getPropertyValue('--key-gap') === '' && plain.geom().gap === 14 && plain.geom().sizeH === plain.geom().size);
    check('state.canvas nasce { screen, ready: false, layout: null, scale } com a tela de exemplo do tablet deitado (sem aparelho em linha)',
        (() => { const c = plain.state().canvas; return !!c && c.ready === false && c.layout === null && c.screen.w === 1024 && c.screen.h === 768 && Array.isArray(c.screen.safe) && c.screen.safe.length === 4 && c.scale > 0; })(), plain.state().canvas);
    check('antes do deck estar pronto o gerenciador não manda nada (nem o documento)', plain.posted().length === 0);
    const sized = plain.el('deck-frame');
    check('o iframe já tem o tamanho da tela e a escala, para o deck medir um palco de verdade antes do layout',
        sized.style.width === '1024px' && sized.style.height === '768px' && /^scale\(0\.\d+\)$/.test(sized.style.transform), [sized.style.width, sized.style.height, sized.style.transform]);

    // ---- pronto -> documento
    const m = await loadFrame();
    m.deckSays(READY);
    const sent = m.posted();
    const load = sent.find((x) => x.type === 'server' && x.msg && x.msg.event === 'loadProfile');
    check('pronto → documento: o loadProfile do perfil em edição (mesmas teclas, mesmo id)', !!load && load.msg.id === 'default' && JSON.stringify(load.msg.keys) === JSON.stringify(m.run('editingProfile()').keys) && load.msg.rows === 4 && load.msg.cols === 7, load);
    check('pronto → áreas seguras: um safe com [topo, direita, baixo, esquerda]', sent.some((x) => x.type === 'safe' && Array.isArray(x.safe) && x.safe.length === 4 && x.safe.every((n) => n === 0)), sent.filter((x) => x.type === 'safe'));
    const cfgAt = sent.findIndex((x) => x.type === 'server' && x.msg && x.msg.event === 'deckConfig');
    check('o deckConfig vai antes do documento, com o perfil no celular e o tema do canvas (sistema claro = dia)',
        cfgAt >= 0 && cfgAt < sent.indexOf(load) && sent[cfgAt].msg.tema === 'dia' && sent[cfgAt].msg.perfilCelular === 'por-linha', sent[cfgAt]);
    check('toda mensagem leva matdeckPreview: 1 e vai com a origem exata do gerenciador (nunca *)', sent.every((x) => x.matdeckPreview === 1) && m.postedTo().every((o) => o === ORIGIN), m.postedTo());
    check('state.canvas.ready fica true', m.state().canvas.ready === true);
    const n0 = m.posted().length;
    m.deckSays(READY);
    check('um novo ready (o iframe recarregou) manda o documento de novo', m.posted().length > n0 && m.posted().slice(n0).some((x) => x.msg && x.msg.event === 'loadProfile'));

    // ---- alvo = bloco desenhado, em três telas
    for (const [w, h] of [[1024, 768], [1180, 820], [1366, 1024]]) {
        const t = await loadFrame({ devices: [tabletAt(w, h)] });
        const prof = t.run('editingProfile()');
        const { msg, res } = deckLayout(prof, w, h);
        check(`${w}×${h}: a tela do canvas é a do tablet deitado em linha`, t.state().canvas.screen.w === w && t.state().canvas.screen.h === h, t.state().canvas.screen);
        t.deckSays(READY);
        t.deckSays(msg);
        const cv = t.state().canvas;
        check(`${w}×${h}: o layout fica gravado e a escala cabe no palco`, cv.layout && cv.layout.classe === 'tablet-deitado' && cv.scale > 0.4 && cv.scale <= 2, cv.scale);
        check(`${w}×${h}: .has-deck ligado, grade com a célula não quadrada e o vão do deck vezes a escala`,
            t.el('device-wrap').classList.contains('has-deck') && Math.abs(parseFloat(t.grid.style.getPropertyValue('--key-size')) - res.grade.cw * cv.scale) < 0.01
            && Math.abs(parseFloat(t.grid.style.getPropertyValue('--key-size-h')) - res.grade.ch * cv.scale) < 0.01 && Math.abs(parseFloat(t.grid.style.getPropertyValue('--key-gap')) - res.grade.gap * cv.scale) < 0.01
            && Math.abs(parseFloat(t.grid.style.left) - res.grade.ox * cv.scale) < 0.01 && Math.abs(parseFloat(t.grid.style.top) - res.grade.oy * cv.scale) < 0.01,
            { cw: res.grade.cw, key: t.grid.style.getPropertyValue('--key-size'), h: t.grid.style.getPropertyValue('--key-size-h'), gap: t.grid.style.getPropertyValue('--key-gap'), left: t.grid.style.left });
        const fr = t.el('deck-frame');
        check(`${w}×${h}: o iframe tem o tamanho da tela e a escala; o aparelho tem o tamanho da tela escalada`,
            fr.style.width === `${w}px` && fr.style.height === `${h}px` && fr.style.transform === `scale(${cv.scale})`
            && Math.abs(parseFloat(fr.parentNode.style.width) - w * cv.scale) < 0.01 && Math.abs(parseFloat(fr.parentNode.style.height) - h * cv.scale) < 0.01, [fr.style.transform, fr.parentNode && fr.parentNode.style.width]);
        const g = t.geom();
        const originX = g.left - (parseFloat(t.grid.style.left) || 0), originY = g.top - (parseFloat(t.grid.style.top) || 0);
        let worst = 0, bad = null, count = 0;
        for (const node of t.nodes()) {
            const cells = cellsOf(node);
            const b = res.porId['k' + node.dataset.index];
            if (!cells || !b) { bad = bad || { index: node.dataset.index, cells, b }; continue; }
            const rect = { x: g.left + cells.c * g.pitchX, y: g.top + cells.r * g.pitchY, w: cells.w * g.pitchX - g.gap, h: cells.h * g.pitchY - g.gap };
            const got = { x: (rect.x - originX) / cv.scale, y: (rect.y - originY) / cv.scale, w: rect.w / cv.scale, h: rect.h / cv.scale };
            const d = Math.max(Math.abs(got.x - b.x), Math.abs(got.y - b.y), Math.abs(got.w - b.larg), Math.abs(got.h - b.alt));
            if (d > worst) { worst = d; if (d > 1) bad = { index: node.dataset.index, got, b }; }
            count++;
        }
        check(`${w}×${h}: cada alvo fica a até 1 px do bloco que o deck desenhou (${count} alvos, pior desvio ${worst.toFixed(2)} px)`, !bad && worst <= 1 && count === Object.keys(res.porId).length, bad);
        const mid = t.cellPoint(9, 0.5, 0.5);
        check(`${w}×${h}: o ponto central da célula 9 cai na célula 9 (cellFromPoint usa o vão e a célula do deck)`, t.run(`cellFromPoint(${mid.x}, ${mid.y})`) === 9, t.run(`cellFromPoint(${mid.x}, ${mid.y})`));
        const edge = t.cellPoint(9, 1, 1);
        check(`${w}×${h}: o vão entre células se divide ao meio (o pé da célula 9 ainda é a 9; a metade do vão seguinte é a 16)`,
            t.run(`cellFromPoint(${edge.x}, ${edge.y})`) === 9 && t.run(`cellFromPoint(${edge.x}, ${edge.y + g.gap * 0.6})`) === 16);
    }

    // ---- arrasto com célula não quadrada = o mesmo resultado da grade quadrada
    const sq = await loadWith({ profiles: { default: MAIN47() }, current: 'default' });
    sq.drag(sq.node(0), sq.cellPoint(0, 0.3, 0.4), [sq.cellPoint(9, 0.3, 0.4)]);
    const nq = await loadFrame();
    const lay = deckLayout(nq.run('editingProfile()'), 1024, 768);
    nq.deckSays(READY); nq.deckSays(lay.msg);
    const gq = nq.geom();
    nq.drag(nq.node(0), nq.cellPoint(0, 0.3, 0.4), [nq.cellPoint(9, 0.3, 0.4)]);
    check('arrasto: com a célula não quadrada (sizeH ≠ size) o bloco 0 solto na célula 9 deixa o mesmo arranjo que na grade quadrada',
        gq.sizeH !== gq.size && shapeOf(nq.profile()) === shapeOf(sq.profile()) && /(^|\|)9:Sala:2x2/.test(shapeOf(nq.profile())), [shapeOf(nq.profile()), shapeOf(sq.profile())]);
    check('arrasto: o fantasma e o destino saem no tamanho do deck (o bloco 2x2 vezes o passo e menos o vão)', (() => {
        const t = nq;
        t.drag(t.node(9) || t.node(0), t.cellPoint(9, 0.3, 0.4), [t.cellPoint(16, 0.3, 0.4)], { release: false });
        const gh = t.ghost();
        const w = gh && gh.children[0] && gh.children[0].style.width;
        t.key(t.doc.body, 'Escape');
        return !!gh && w === `${Math.round(2 * gq.pitchX - gq.gap)}px`;
    })());

    // ---- mensagem estranha: origem ou fonte erradas, e layouts sem sentido, não mudam nada
    const s = await loadFrame();
    const good = deckLayout(s.run('editingProfile()'), 1024, 768);
    s.deckSays(READY); s.deckSays(good.msg);
    const before = JSON.stringify(s.state().canvas.layout);
    const other = deckLayout(s.run('editingProfile()'), 1366, 1024).msg;
    const postedN = s.posted().length;
    s.deckSays(other, { origin: 'http://outro.test' });
    s.deckSays(other, { source: { posted: [] } });
    s.deckSays(other, { source: null });
    s.deckSays(Object.assign({}, other, { matdeckPreview: 2 }));
    s.deckSays('texto solto');
    s.deckSays(null);
    s.deckSays(Object.assign({}, other, { grade: { cols: 7, rows: 4, cw: 'x', ch: -1, gap: NaN, ox: 0, oy: 0 } }));
    s.deckSays(Object.assign({}, other, { grade: null }));
    s.deckSays(READY, { origin: 'http://outro.test' });
    check('mensagem estranha: origem diferente, fonte diferente, versão errada e layout sem números não mudam state.canvas.layout', JSON.stringify(s.state().canvas.layout) === before, s.state().canvas.layout);
    check('e um ready de fora não faz o gerenciador mandar o documento de novo', s.posted().length === postedN, s.posted().length - postedN);

    // ---- layout que não é do perfil em edição: cai na geometria de hoje, e volta quando o deck redesenha
    const r = await loadFrame();
    r.deckSays(READY); r.deckSays(deckLayout(r.run('editingProfile()'), 1024, 768).msg);
    check('controle: com o layout certo a grade usa o deck', r.el('device-wrap').classList.contains('has-deck'));
    r.run('state.profiles.default.rows = 5; renderGrid()');
    check('trocou a grade (4 → 5 linhas): sem layout igual, volta à grade quadrada com vão 14 e desliga o .has-deck',
        !r.el('device-wrap').classList.contains('has-deck') && r.grid.style.getPropertyValue('--key-size-h') === '' && r.grid.style.getPropertyValue('--key-gap') === '' && r.geom().gap === 14 && r.grid.style.left === '' && r.grid.style.top === '', [r.grid.style.left, r.grid.style.getPropertyValue('--key-gap')]);
    check('...e o fitKeys quadrado trabalha (tamanho da tecla vem do palco)', parseFloat(r.grid.style.getPropertyValue('--key-size')) > 40);
    r.deckSays(deckLayout(r.run('editingProfile()'), 1024, 768).msg);
    check('quando o deck manda o layout de 5 linhas a grade do deck volta', r.el('device-wrap').classList.contains('has-deck') && r.grid.style.getPropertyValue('--key-size-h') !== '');
    const phone = await loadFrame();
    phone.deckSays(READY);
    const pl = deckLayout(phone.run('editingProfile()'), 390, 844).msg;   // celular em pé: a classe não é a do canvas
    phone.deckSays(pl);
    check('layout de outra classe (celular em pé) não liga o .has-deck: o canvas é do tablet deitado até o "Ver a face em"', !phone.el('device-wrap').classList.contains('has-deck') && phone.grid.style.getPropertyValue('--key-size-h') === '');
    phone.deckSays(Object.assign({}, deckLayout(phone.run('editingProfile()'), 1024, 768).msg, { classe: 'tablet-empe' }));
    check('mesmo com a grade 4×7 igual, uma classe que não é a do canvas (tablet em pé) não liga o .has-deck', !phone.el('device-wrap').classList.contains('has-deck') && phone.state().canvas.layout.classe === 'tablet-empe');

    // ---- o documento acompanha a edição (um quadro de debounce), sem repetir à toa
    const e = await loadFrame();
    e.deckSays(READY); e.deckSays(deckLayout(e.run('editingProfile()'), 1024, 768).msg);
    const loads = () => e.posted().filter((x) => x.type === 'server' && x.msg && x.msg.event === 'loadProfile').length;
    const l0 = loads();
    e.run("state.profiles.default.keys.push({ index: 14, title: 'Novo', actionId: 'discord:focus' }); renderGrid(); renderGrid(); renderGrid()");
    check('uma edição renderizada várias vezes no mesmo quadro manda UM documento só depois do quadro', loads() === l0);
    e.advance(1);
    check('depois do quadro vai um loadProfile com a tecla nova', loads() === l0 + 1 && e.posted().filter((x) => x.msg && x.msg.event === 'loadProfile').pop().msg.keys.some((k) => k.index === 14), loads() - l0);
    e.run('selectKey(2)'); e.advance(1);
    check('só selecionar uma tecla não manda o documento de novo (a seleção não é do deck)', loads() === l0 + 1);
    e.run("state.profiles.default.keys.find(k => k.index === 4).title = 'PTT 2'; refreshKey(4)"); e.advance(1);
    check('mudar o título de uma tecla (refreshKey) também manda', loads() === l0 + 2);

    // ---- ao vivo
    const v = await loadFrame();
    v.deckSays(READY);
    const n1 = v.posted().length;
    const upd = { event: 'updateKey', profile: 'default', keyIndex: 2, key: { index: 2, title: 'Foco', badge: 'ON', bgColor: '#DC2626' } };
    await v.run(`handleServerMessage(${JSON.stringify(upd)})`);
    const got = v.posted().slice(n1).filter((x) => x.type === 'server' && x.msg && x.msg.event === 'updateKey');
    check('ao vivo: o updateKey do perfil em edição vai ao deck com o mesmo msg', got.length === 1 && JSON.stringify(got[0].msg) === JSON.stringify(upd), got);
    await v.run(`handleServerMessage(${JSON.stringify(Object.assign({}, upd, { profile: 'jogos' }))})`);
    check('ao vivo: o updateKey de outro perfil não vai', v.posted().slice(n1).filter((x) => x.msg && x.msg.event === 'updateKey').length === 1);
    await v.run(`handleServerMessage(${JSON.stringify({ event: 'hardwareStats', stats: { cpu: { usage: 12 } } })})`);
    check('ao vivo: o hardwareStats vai ao deck', v.posted().slice(n1).some((x) => x.msg && x.msg.event === 'hardwareStats' && x.msg.stats.cpu.usage === 12));
    await v.run(`handleServerMessage(${JSON.stringify({ event: 'reload', force: true })})`);
    await v.run(`handleServerMessage(${JSON.stringify({ event: 'notify', title: 'x' })})`);
    check('ao vivo: reload e notify do servidor nunca vão ao deck da prévia', !v.posted().some((x) => x.msg && (x.msg.event === 'reload' || x.msg.event === 'notify')));
    // O loadProfile do servidor (boot do WS, reconexão, tablet que recarregou) traz o estado vivo do perfil ativo: o canvas tem de recebê-lo
    const lp = await loadFrame();
    lp.deckSays(READY); lp.deckSays(deckLayout(lp.run('editingProfile()'), 1024, 768).msg);
    const docsOf = (x, from) => x.posted().slice(from).filter((y) => y.type === 'server' && y.msg && y.msg.event === 'loadProfile');
    const mic = (x) => (x.msg.keys.find((k) => k.index === 9) || {});
    const muted = { event: 'loadProfile', id: 'default', keys: [{ index: 9, title: 'MUTADO', badge: 'MUDO', bgColor: '#DC2626' }] };
    const p0 = lp.posted().length;
    await lp.run(`handleServerMessage(${JSON.stringify(muted)})`); lp.advance(1);
    const d1 = docsOf(lp, p0);
    check('loadProfile do servidor com o perfil em edição já ativo: o estado vivo (Mic mutado) chega ao deck da prévia, uma vez',
        d1.length === 1 && mic(d1[0]).bgColor === '#DC2626' && mic(d1[0]).badge === 'MUDO' && mic(d1[0]).title === 'MUTADO', d1.map((x) => mic(x)));
    const p1 = lp.posted().length;
    await lp.run(`handleServerMessage(${JSON.stringify(muted)})`); lp.advance(1);
    check('o mesmo loadProfile de novo (reconexão do WS sem mudança) não reenvia o documento', docsOf(lp, p1).length === 0, docsOf(lp, p1).length);
    const p2 = lp.posted().length;
    await lp.run(`handleServerMessage(${JSON.stringify({ event: 'loadProfile', id: 'default', keys: [] })})`); lp.advance(1);
    const d3 = docsOf(lp, p2);
    check('loadProfile sem estado vivo depois de um mutado: o deck volta à tecla de verdade (sem a cor do mudo)', d3.length === 1 && mic(d3[0]).bgColor === undefined && mic(d3[0]).badge === undefined && mic(d3[0]).title === 'Mic', d3.map((x) => mic(x)));
    const none = await loadWith({ profiles: { default: MAIN47() }, devices: [] });
    check('sem iframe pronto, as mensagens vivas não quebram nada', (await none.run(`handleServerMessage(${JSON.stringify(upd)})`), none.posted().length === 0));

    // ---- tema do canvas segue o gerenciador (claro = dia, escuro = noite)
    const dk = await loadFrame();
    dk.doc.documentElement.classList.add('t-escuro');
    dk.deckSays(READY);
    check('com o gerenciador escuro o deckConfig leva tema noite', dk.posted().find((x) => x.msg && x.msg.event === 'deckConfig').msg.tema === 'noite');
    check('o perfil no celular vem do ui.deck da config (em-fila)', (await (async () => {
        const c = await loadFrame({ config: { ui: { deck: { perfilCelular: 'em-fila' } } }, session: { role: 'device', trusted: false, gerenciar: true, device: { id: 'x', name: 'iPad' } } });
        c.deckSays(READY);
        return c.posted().find((x) => x.msg && x.msg.event === 'deckConfig').msg.perfilCelular;
    })()) === 'em-fila');

    // ---- tela do canvas: o primeiro tablet deitado em linha; o resto é ignorado
    const pick = async (devices) => (await loadFrame({ devices })).state().canvas.screen;
    const off = tabletAt(1366, 1024, { id: 'off', online: false });
    const cel = { id: 'ph', name: 'Celular', online: true, gerenciar: false, live: { caps: ['layout'], viewport: { w: 390, h: 844, safe: [47, 0, 34, 0], dpr: 3 }, classe: 'celular-empe', pagina: { tipo: 'perfil', id: 'default' } } };
    const v1 = await pick([off, cel, tabletAt(1180, 820, { id: 'a' }), tabletAt(1366, 1024, { id: 'b' })]);
    check('tela do canvas: pula o aparelho fora do ar e o celular, e fica com o primeiro tablet deitado em linha', v1.w === 1180 && v1.h === 820, v1);
    const v2 = await pick([off, cel]);
    check('tela do canvas: sem tablet deitado em linha vale o exemplo do motor (1024 × 768)', v2.w === 1024 && v2.h === 768, v2);
    const late = await loadFrame({ devices: [] });
    late.deckSays(READY); late.deckSays(deckLayout(late.run('editingProfile()'), 1024, 768).msg);
    await late.run(`handleServerMessage(${JSON.stringify({ event: 'devices', devices: [tabletAt(1180, 820)] })})`);
    check('um tablet que aparece depois muda a tela do canvas, manda o safe e esquece o layout velho (volta com o do deck)',
        late.state().canvas.screen.w === 1180 && late.state().canvas.layout === null && !late.el('device-wrap').classList.contains('has-deck') && late.posted().filter((x) => x.type === 'safe').length >= 2 && late.el('deck-frame').style.width === '1180px');

    // ---- o que o canvas não pode fazer
    check('o manage.js só ouve mensagens com origem e fonte (nenhum "*" no postMessage)', /ev\.origin !== location\.origin/.test(js) && /ev\.source !== /.test(js) && !/postMessage\([^)]*'\*'/.test(js));
    check('o iframe não tem sandbox nem src absoluto: o deck da prévia é o mesmo do PC (a mesma origem)', !/id="deck-frame"[^>]*(sandbox|src="https?:)/.test(html));
    check('o KEY_GAP continua declarado (o fake e o plano o citam)', /const KEY_GAP = 14;/.test(js));
});

// ============================================================ 6. inspetor e biblioteca
section('6 inspetor e biblioteca', async () => {
    const html = read('manage.html');
    const css = read('manage.css');
    const js = read('manage.js');
    const m = await loadWith({ devices: DEVICES() });
    await m.run('selectKey(0)');
    const groups = m.doc.querySelectorAll('#inspector-form fieldset.insp-group');
    const titleOf = (g) => (g && g.querySelector('legend') ? g.querySelector('legend').textContent.trim() : null);
    const NAMES = ['Tecla', 'Aparência', 'Ação', 'Tamanho e lugar', 'Testar'];
    check('os grupos existem na ordem certa: Tecla, Aparência, Ação, Tamanho e lugar, Testar', JSON.stringify(groups.map(titleOf)) === JSON.stringify(NAMES), groups.map(titleOf));
    check('os grupos são filhos diretos do formulário do inspetor, um depois do outro', groups.length === 5 && groups.every((g) => g.parentNode === m.el('inspector-form')) && groups.every((g, i) => g.tagName === 'FIELDSET' && (i === 0 || m.el('inspector-form').children.indexOf(g) > m.el('inspector-form').children.indexOf(groups[i - 1]))));
    const wherever = (id) => { const g = m.el(id).closest('.insp-group'); return g ? titleOf(g) : null; };
    const expect = {
        Tecla: ['f-title', 'f-badge', 'insp-preview'],
        'Aparência': ['f-icon-btn', 'f-icon-fill', 'f-icon-scale', 'f-bg', 'f-border', 'f-title-color', 'f-badge-color'],
        'Ação': ['action-box', 'param-switch', 'param-spotify', 'param-app', 'param-slider-dir', 'param-stat', 'param-step', 'param-plugin'],
        'Tamanho e lugar': ['param-span', 'f-col-span', 'f-row-span', 'span-hint', 'size-where'],
        Testar: ['btn-test-key', 'btn-clear-key']
    };
    for (const g of Object.keys(expect)) {
        const wrong = expect[g].filter((id) => wherever(id) !== g);
        check(`grupo "${g}": ${expect[g].join(', ')}`, wrong.length === 0, wrong.map((id) => [id, wherever(id)]));
    }
    check('os ids de hoje do inspetor continuam e os <select> de tamanho são <select>', m.el('f-col-span').tagName === 'SELECT' && m.el('f-row-span').tagName === 'SELECT' && m.el('f-title').tagName === 'INPUT');
    check('cada grupo tem um título visível (a legenda não é sr-only)', groups.every((g) => !g.querySelector('legend').classList.contains('sr-only')));

    // ---- Tamanho e lugar: onde a mudança vale
    check('#size-where diz que vale para o arranjo salvo do tablet deitado', /tablet deitado/.test(m.el('size-where').textContent) && /arranjo salvo/.test(m.el('size-where').textContent) && /Nas outras telas a tecla acompanha/.test(m.el('size-where').textContent), m.el('size-where').textContent);
    check('sizeWhereText(classe) é função de topo e devolve o texto exato do plano para o tablet deitado', m.run("typeof sizeWhereText") === 'function'
        && m.run("sizeWhereText('tablet-deitado')") === 'Vale para o arranjo salvo (tablet deitado). Nas outras telas a tecla acompanha.');
    const other = m.run("sizeWhereText('celular-empe')");
    check('sizeWhereText de outra classe não diz que vale para o arranjo salvo (o perfil só é visto ali)', typeof other === 'string' && other.length > 10 && !/^Vale para o arranjo salvo/.test(other) && /tablet deitado/.test(other), other);
    check('o texto aparece também depois de trocar de tecla', (await m.run('selectKey(1)'), /tablet deitado/.test(m.el('size-where').textContent)));
    await m.run('selectKey(7)');
    check('tecla vazia: o grupo "Tamanho e lugar" inteiro some (não há o que dizer)', m.el('param-span').hidden === true && m.el('grp-size').hidden === true, [m.el('param-span').hidden, m.el('grp-size').hidden]);
    await m.run('selectKey(0)');
    check('tecla com conteúdo: o grupo volta', m.el('grp-size').hidden === false && m.el('param-span').hidden === false);

    // ---- o motivo do tamanho em texto
    const opt2 = m.el('f-col-span').options.find((o) => o.value === '2');
    const why = opt2 ? opt2.getAttribute('title') : null;
    check('tecla 1 × 1 com a PTT ao lado: a opção 2 de colunas vem desativada, com o motivo no title (que fica)', !!opt2 && opt2.disabled === true && /PTT/.test(why || ''), [opt2 && opt2.disabled, why]);
    check('#span-hint mostra o mesmo texto do title da opção desativada', !!why && m.el('span-hint').textContent.indexOf(why) >= 0, [m.el('span-hint').textContent, why]);
    const rowOpts = m.el('f-row-span').options;
    check('as opções que cabem (linhas) seguem ativadas e sem title', rowOpts.length === 3 && rowOpts.every((o) => !o.disabled && !(o.getAttribute('title') || '')), rowOpts.map((o) => [o.value, o.disabled]));
    // o mesmo motivo de várias opções aparece uma vez só no texto
    const occurrences = m.el('span-hint').textContent.split(why).length - 1;
    check('o mesmo motivo (colunas 2, 3, 4 e 5 dependem da PTT) aparece uma vez só no #span-hint', occurrences === 1, m.el('span-hint').textContent);
    // sem opção desativada o texto de hoje fica: o bloco 2 × 2 sozinho no perfil 4 × 7
    const bigP = { id: 'default', name: 'Principal', rows: 4, cols: 7, builtin: false, editable: true, showHardwareHud: false, keys: [{ index: 0, title: 'Sala', actionId: 'discord:voice_room', colSpan: 2, rowSpan: 2 }] };
    const big = await loadWith({ profiles: { default: bigP } });
    await big.run('selectKey(0)');
    check('bloco 2 × 2 com espaço livre em volta: nada desativado e o #span-hint diz "Ocupa 4 blocos" (como hoje)', big.el('f-col-span').options.every((o) => !o.disabled) && big.el('f-row-span').options.every((o) => !o.disabled) && /Ocupa 4 blocos/.test(big.el('span-hint').textContent) && !/Não cabe/.test(big.el('span-hint').textContent), big.el('span-hint').textContent);
    // tecla ao lado de um bloco maior: o motivo nomeia o bloco
    const blkP = { id: 'default', name: 'Principal', rows: 4, cols: 7, builtin: false, editable: true, showHardwareHud: false, keys: [{ index: 0, title: 'A', actionId: 'discord:ptt' }, { index: 1, title: 'Bloco', actionId: 'discord:focus', colSpan: 2, rowSpan: 2 }] };
    const blk = await loadWith({ profiles: { default: blkP } });
    await blk.run('selectKey(0)');
    const bo = blk.el('f-col-span').options.find((x) => x.value === '2');
    check('tecla ao lado de um bloco maior: o motivo nomeia o bloco, no title e no #span-hint', !!bo && bo.disabled && /bloco “Bloco”/.test(bo.getAttribute('title')) && blk.el('span-hint').textContent.indexOf(bo.getAttribute('title')) >= 0, [bo && bo.getAttribute('title'), blk.el('span-hint').textContent]);
    // o cenário literal do plano: tecla 1x1 no índice 4 de um perfil 3×5, encostada à direita
    const edge = await loadWith({ profiles: { default: PROFILE('default', { keys: [{ index: 4, title: 'Borda', actionId: 'discord:ptt' }] }) } });
    await edge.run('selectKey(4)');
    check('tecla encostada à direita (índice 4 de 3×5): colunas só oferece 1 (o seletor nunca passa da borda) e o texto não inventa motivo', edge.el('f-col-span').options.length === 1 && edge.el('f-col-span').options[0].disabled !== true && !/Não cabe/.test(edge.el('span-hint').textContent) && edge.el('f-row-span').options.length === 3, edge.el('span-hint').textContent);
    // a explicação não vira o único meio: o título da opção continua sendo conferido pelo manage-reorder
    check('o title da <option> desativada continua sendo gerado no manage.js (o manage-reorder confere)', /title: problem \? problem\.message : ''/.test(js));
    await m.run('selectKey(1)');
    check('depois de trocar para uma tecla que cabe, o #span-hint acompanha (sem sobra do motivo da tecla anterior)', !/Não cabe/.test(m.el('span-hint').textContent), m.el('span-hint').textContent);

    // ---- biblioteca: painel não modal de 360 px
    const panel = m.doc.querySelector('aside.actions-panel');
    check('a biblioteca é um aside.actions-panel com a classe is-library, id e rótulo', !!panel && panel.classList.contains('is-library') && panel.id === 'actions-panel' && /Biblioteca|Ações/.test(panel.getAttribute('aria-label') || ''), panel && panel.className);
    check('nasce fechada: sem is-open e com aria-expanded="false" no botão Adicionar', panel.classList.contains('is-open') === false && m.el('btn-add').getAttribute('aria-expanded') === 'false' && m.el('btn-add').getAttribute('aria-controls') === 'actions-panel');
    m.fire(m.el('btn-add'), 'click');
    check('#btn-add abre: o painel ganha is-open, o botão aria-expanded="true" e o foco vai para a busca', panel.classList.contains('is-open') && m.el('btn-add').getAttribute('aria-expanded') === 'true' && m.doc.activeElement === m.el('action-search'));
    m.fire(m.el('btn-add'), 'click');
    check('#btn-add de novo fecha (alterna)', !panel.classList.contains('is-open') && m.el('btn-add').getAttribute('aria-expanded') === 'false');
    m.fire(m.el('btn-add'), 'click');
    m.key(m.el('action-search'), 'Escape');
    check('Esc fecha a biblioteca e devolve o foco ao botão Adicionar', !panel.classList.contains('is-open') && m.doc.activeElement === m.el('btn-add'), panel.className);
    m.fire(m.el('btn-add'), 'click');
    m.key(m.doc.body, 'Escape');
    check('Esc fecha também com o foco fora do painel', !panel.classList.contains('is-open'));
    m.key(m.doc.body, 'Escape');
    check('Esc com a biblioteca fechada não faz nada de estranho (continua fechada)', !panel.classList.contains('is-open'));
    // armada: o primeiro Esc só desarma (a barra "toque numa tecla" mora no painel), o segundo fecha
    const cat = { groups: [{ id: 'voz', label: 'Voz', icon: 'mic', actions: [
        { id: 'discord:toggle_mute', label: 'Mutar', icon: 'mic' },
        { id: 'spotify:transport', label: 'Controles (◀ ▶ ▶▶)', icon: 'play', defaultSpan: { cols: 2, rows: 1 } },
        { id: 'discord:voice_room', label: 'Sala de voz', icon: 'people', kind: 'indicator', defaultSpan: { cols: 2, rows: 2 } },
        { id: 'discord:focus', label: 'Foco', icon: 'eye', defaultSpan: { cols: 1, rows: 1 } }
    ] }] };
    const c = await loadWith({ catalog: cat });
    const cp = c.doc.querySelector('aside.actions-panel');
    c.fire(c.el('btn-add'), 'click');
    c.run('state.collapsed.clear(); renderActions()');
    c.fire(c.actionItem('discord:toggle_mute'), 'click');
    check('controle: tocar numa ação a arma (a barra "toque numa tecla" aparece)', !!c.state().armed && c.el('armed-bar').hidden === false);
    c.key(c.doc.body, 'Escape');
    check('armada: o primeiro Esc desarma e a biblioteca continua aberta', !c.state().armed && cp.classList.contains('is-open'));
    c.key(c.doc.body, 'Escape');
    check('o segundo Esc fecha a biblioteca', !cp.classList.contains('is-open'));
    // o modal de Ajustes tem a vez no Esc
    c.fire(c.el('btn-add'), 'click');
    await c.run('openSettings()'); await c.settle();
    c.key(c.doc.body, 'Escape');
    check('com os Ajustes abertos, o Esc fecha os Ajustes e não a biblioteca por baixo', cp.classList.contains('is-open') && !c.el('settings-modal').classList.contains('active'), c.el('settings-modal').classList.contains('active'));
    // o botão de fechar do painel (o iPad não tem Esc) e o Esc que a grade já tratou
    check('o botão #btn-close-library fecha e devolve o foco ao Adicionar', (() => {
        c.run('setLibraryOpen(false)');
        c.fire(c.el('btn-add'), 'click');
        const opened = cp.classList.contains('is-open');
        c.fire(c.el('btn-close-library'), 'click');
        return opened && !cp.classList.contains('is-open') && c.doc.activeElement === c.el('btn-add');
    })());
    c.run('setLibraryOpen(true)');
    await c.run('selectKey(0)');
    c.key(c.el('device-grid'), 'Escape');   // no alvo da própria grade: o fake só segue até o document se o alvo continua no documento
    check('Esc numa tecla da grade só tira a seleção: a biblioteca aberta continua aberta (o Esc já foi tratado)', c.state().selected === null && cp.classList.contains('is-open'), [c.state().selected, cp.className]);
    // fechar a biblioteca (X, segundo clique em Adicionar, arrastar a alça) desarma: a barra "toque numa tecla" mora no painel e
    // sumiria da tela com a ação ainda armada, e o próximo clique numa tecla trocaria a ação dela sem aviso
    const armedKeyActions = (x) => (x.profile().keys || []).filter((k) => k.index === 1).map((k) => k.actionId + '|' + k.title);
    const armedClean = (x) => x.state().armed === null && !x.doc.body.classList.contains('is-armed') && x.el('armed-bar').hidden === true;
    const reArm = (x) => { x.run('disarm()'); x.run('setLibraryOpen(true)'); x.run('state.collapsed.clear(); renderActions()'); x.fire(x.actionItem('discord:toggle_mute'), 'click'); return !!x.state().armed; };
    check('armada, fechar pelo X desarma (sem is-armed no body, sem barra, sem ação pendente)', (() => {
        const armed = reArm(c);
        c.fire(c.el('btn-close-library'), 'click');
        return armed && !cp.classList.contains('is-open') && armedClean(c);
    })(), [c.state().armed, c.doc.body.className]);
    check('armada, o segundo clique em Adicionar (fecha) também desarma', (() => {
        const armed = reArm(c);
        c.fire(c.el('btn-add'), 'click');
        return armed && !cp.classList.contains('is-open') && armedClean(c);
    })(), [c.state().armed, c.doc.body.className]);
    check('armada, arrastar a alça da biblioteca para baixo (fecha a folha) também desarma', (() => {
        const armed = reArm(c);
        c.fire(c.el('library-handle'), 'pointerdown', { pointerType: 'touch', button: 0, clientX: 600, clientY: 400, pointerId: 21 });
        c.fireWindow('pointermove', { pointerId: 21, clientX: 600, clientY: 560 });
        c.fireWindow('pointerup', { pointerId: 21, clientX: 600, clientY: 560 });
        return armed && !cp.classList.contains('is-open') && armedClean(c);
    })(), [c.state().armed, c.doc.body.className]);
    await c.run('selectKey(0)');
    c.fire(c.el('btn-add'), 'click');
    reArm(c);
    c.fire(c.el('btn-close-library'), 'click');
    const before = armedKeyActions(c);
    c.fire(c.node(1), 'click');
    check('fechada a biblioteca armada, tocar numa tecla só a seleciona: a ação e o título dela ficam como estavam', c.state().selected === 1 && armedKeyActions(c)[0] === before[0] && before[0] === 'discord:ptt|PTT', [before, armedKeyActions(c)]);
    c.run('setLibraryOpen(true)');
    reArm(c);
    check('controle: com a biblioteca aberta e armada, tocar numa tecla ainda atribui a ação (e desarma)', (() => {
        c.fire(c.node(1), 'click');
        return armedKeyActions(c)[0] === 'discord:toggle_mute|PTT' && armedClean(c);
    })(), armedKeyActions(c));
    c.run('setLibraryOpen(false)');
    // o tamanho padrão
    const size = (id) => { const it = c.actionItem(id); const n = it && it.querySelector('.aitem-size'); return n ? n.textContent : null; };
    check('.aitem de ação com defaultSpan 2 × 1 mostra .aitem-size com "2×1"', size('spotify:transport') === '2×1', size('spotify:transport'));
    check('defaultSpan 2 × 2 mostra "2×2"', size('discord:voice_room') === '2×2', size('discord:voice_room'));
    check('sem defaultSpan, ou 1 × 1, não mostra tamanho nenhum', size('discord:toggle_mute') === null && size('discord:focus') === null, [size('discord:toggle_mute'), size('discord:focus')]);
    check('o tamanho padrão também vai no aria-label do item (quem não vê a etiqueta ouve)', /Tamanho padrão 2×1/.test(c.actionItem('spotify:transport').getAttribute('aria-label')), c.actionItem('spotify:transport').getAttribute('aria-label'));
    check('o tamanho padrão não atrapalha o arrasto: o item continua um só role=button com data-action-id', c.actionItem('spotify:transport').getAttribute('role') === 'button' && c.actionItem('spotify:transport').dataset.actionId === 'spotify:transport');

    // ---- CSS: painel de 360 px, não modal, no lugar do inspetor; fechado não ocupa lugar, nem recebe foco ou toque
    const lib = (/\.actions-panel\.is-library\s*\{([^}]*)\}/.exec(css) || [])[1] || '';
    check('CSS: .actions-panel.is-library tem 360px de largura (--lib-w) e ocupa a coluna do inspetor (grid-area: inspect)', /width:\s*var\(--lib-w\)/.test(lib) && /--lib-w:\s*360px/.test(css) && /grid-area:\s*inspect/.test(lib), lib);
    check('CSS: fechada, a biblioteca sai do layout, do foco e do toque (display none)', /\.actions-panel\.is-library:not\(\.is-open\)\s*\{[^}]*display:\s*none/.test(css));
    check('CSS: aberta, o inspetor cede o lugar (o palco não fica por baixo de nenhum dos dois)', /\.actions-panel\.is-library\.is-open\s*~\s*\.inspector\s*\{[^}]*display:\s*none/.test(css) && !/\.actions-panel\.is-library\s*\{[^}]*position:\s*(absolute|fixed)/.test(css.replace(/@media[^{]*\{[\s\S]*?\n\}/g, '')));   // na coluna; abaixo de 1100 px (@media) ela é folha fixa, e a seção 9 confere
    check('CSS: não é modal (nenhuma sombra de fundo nem cobertura da tela atrás dela)', !/\.actions-panel\.is-library::backdrop|\.library-backdrop|\.lib-scrim/.test(css));
    check('CSS: o inspetor é a coluna da direita (auto: some com [hidden]) e rola; o seletor de ícones abre fixo para não ser recortado',
        /\.mg-main\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto/.test(css) && /\.inspector\s*\{[^}]*overflow-y:\s*auto/.test(css) && /\.icon-pop\s*\{[^}]*position:\s*fixed/.test(css));
    check('CSS: nenhuma regra solta esconde .switch-label (os rótulos do inspetor, "Imagem preenche a tecla" e "Inverter destaque", ficam em qualquer largura)', !/(^|[,}])[ \t]*\.switch-label\s*\{[^}]*display:\s*none/m.test(css) && /\.top-center \.switch-label\s*\{[^}]*display:\s*none/.test(css));
    check('CSS: .aitem-size existe', /\.aitem-size\s*\{/.test(css));
    check('CSS: o grupo do inspetor e a legenda existem (.insp-group, .insp-group > legend)', /\.insp-group\s*\{/.test(css) && /\.insp-group\s*>\s*legend/.test(css));
    check('sem marca e sem color-mix() nos textos novos', !/macOS|SF Pro|SF Symbols|\bApple\b/.test(html + js) && css.indexOf('color-mix(') < 0);
    check('HTML: os 5 fieldset.insp-group estão no manage.html na ordem (Tecla, Aparência, Ação, Tamanho e lugar, Testar)', (() => {
        const idx = NAMES.map((n) => html.indexOf('<legend>' + n + '</legend>'));
        return idx.every((i) => i > 0) && idx.every((i, j) => j === 0 || i > idx[j - 1]);
    })(), NAMES.map((n) => html.indexOf('<legend>' + n + '</legend>')));
});

// ============================================================ 7. prateleira "Fora da face"
section('7 prateleira', async () => {
    const html = read('manage.html');
    const css = read('manage.css');
    const js = read('manage.js');
    const KEYS = () => [
        { index: 0, title: 'Mic', actionId: 'discord:toggle_mute' },
        { index: 1, title: 'PTT', actionId: 'discord:ptt' },
        { index: 6, title: 'Foco', actionId: 'discord:focus' }
    ];
    const P7 = (extra) => Object.assign({ id: 'default', name: 'Principal', rows: 3, cols: 5, builtin: false, editable: true, showHardwareHud: false, keys: KEYS() }, extra || {});
    const boot = (extra) => loadWith({ profiles: { default: P7(extra) } });
    const pick = (m, id, v) => { m.el(id).value = String(v); m.fire(m.el(id), 'change'); };
    const keyAt = (m, i) => (m.profile().keys || []).find((k) => k && k.index === i) || null;
    const blank = (k) => !!k && !k.title && !k.actionId && !k.colSpan && !k.rowSpan;
    const lastPost = (m) => (m.server.posts[m.server.posts.length - 1] || {}).body;
    const shelfItems = (m) => m.el('shelf').querySelectorAll('.shelf-item');
    const live = (m) => m.el('grid-live').textContent;
    const larga = () => ({ title: 'Larga', actionId: 'discord:focus', colSpan: 2, uid: 'u-larga' });
    const reasonOf = (m) => m.doc.body.children.find((n) => n._classes.has('pdrag-reason'));

    // ---- HTML e CSS
    const stageHtml = html.slice(html.indexOf('id="stage"'), html.indexOf('id="actions-panel"'));
    check('HTML: #shelf fica no palco, depois do #device-wrap e antes da dica, e nasce escondida', (() => {
        const a = stageHtml.indexOf('id="device-wrap"'), b = stageHtml.indexOf('id="shelf"'), c = stageHtml.indexOf('id="stage-hint"');
        return a > 0 && b > a && c > b && /id="shelf"[^>]*\bhidden\b/.test(stageHtml);
    })());
    check('HTML: #grow-offer fica no grupo "Tamanho e lugar" (#grp-size), com um botão, e nasce escondido', (() => {
        const grp = html.slice(html.indexOf('id="grp-size"'), html.indexOf('insp-test'));
        return /id="grow-offer"[^>]*\bhidden\b/.test(grp) && /id="btn-grow-offer"/.test(grp) && grp.indexOf('id="grow-offer"') > grp.indexOf('id="size-where"');
    })());
    check('CSS: .shelf, .shelf-item e .grow-offer existem', /\.shelf\s*\{/.test(css) && /\.shelf-item\s*\{/.test(css) && /\.grow-offer\s*\{/.test(css));
    check('sem marca nos textos novos e sem addEventListener("mouse…") no manage.js', !/macOS|SF Pro|SF Symbols|\bApple\b/.test(html + js) && !/addEventListener\('mouse/.test(js));

    // ---- blockersFor: a mesma conta do spanProblem
    const m = await boot();
    const names = ['blockersFor', 'takeOutAndGrow', 'renderShelf', 'dropFromShelf'];
    check('blockersFor, takeOutAndGrow, renderShelf e dropFromShelf são funções de topo', names.every((n) => m.run('typeof ' + n) === 'function'), names.map((n) => m.run('typeof ' + n)));
    const J = (code) => JSON.stringify(m.run(code));
    check('blockersFor(0, 2, 1) = [1] (a PTT está no caminho)', J('blockersFor(0, 2, 1)') === '[1]', J('blockersFor(0, 2, 1)'));
    check('blockersFor(0, 2, 2) = [1, 6] (todos os que impedem, em ordem de leitura, sem repetir)', J('blockersFor(0, 2, 2)') === '[1,6]', J('blockersFor(0, 2, 2)'));
    check('blockersFor(0, 1, 2) = [] (a célula de baixo está livre) e blockersFor(0, 1, 1) = []', J('blockersFor(0, 1, 2)') === '[]' && J('blockersFor(0, 1, 1)') === '[]');
    check('blockersFor passando da borda = [] (tirar tecla não resolve: o oferecimento nunca aparece)', J('blockersFor(4, 2, 1)') === '[]' && J('blockersFor(10, 1, 2)') === '[]', [J('blockersFor(4, 2, 1)'), J('blockersFor(10, 1, 2)')]);
    check('a conta é a do spanProblem (a impedidora que ele cita é a primeira da lista)', m.run('spanProblem(keyRef(0), 2, 2).blocker') === 1 && m.run('spanProblem(keyRef(0), 2, 1).blocker') === 1);

    // ---- sem clique nada sai
    await m.run('selectKey(0)');
    check('antes de pedir: #grow-offer escondido e #shelf escondida (fora vazio)', m.el('grow-offer').hidden === true && m.el('shelf').hidden === true, [m.el('grow-offer').hidden, m.el('shelf').hidden]);
    const before = JSON.stringify(m.profile().keys);
    pick(m, 'f-col-span', 2);
    const pr = m.profile();
    check('sem clique nada sai: pedir 2×1 deixa fora sem mudança e as teclas como estavam', !(pr.fora && pr.fora.length) && JSON.stringify(pr.keys) === before && !keyAt(m, 0).colSpan, [pr.fora, keyAt(m, 0)]);
    check('#grow-offer aparece com o nome da tecla 1 e o texto "Tirar … da face e crescer"', m.el('grow-offer').hidden === false && /^Tirar “PTT” da face e crescer/.test(m.el('btn-grow-offer').textContent.trim()), m.el('btn-grow-offer').textContent);
    check('o seletor volta ao tamanho guardado (1) e a recusa continua dita em #span-hint', m.el('f-col-span').value === '1' && /PTT/.test(m.el('span-hint').textContent), [m.el('f-col-span').value, m.el('span-hint').textContent]);
    m.advance(2000); await m.settle();
    check('passado o tempo do salvamento, nenhum POST saiu (nada mudou)', m.server.posts.length === 0, m.server.posts.length);
    await m.run('selectKey(1)');
    const hiddenOther = m.el('grow-offer').hidden === true;
    await m.run('selectKey(0)');
    check('o oferecimento é do pedido: trocar de tecla e voltar não o traz de volta', hiddenOther && m.el('grow-offer').hidden === true);

    // ---- com clique
    pick(m, 'f-col-span', 2);
    check('pedir de novo faz o oferecimento voltar', m.el('grow-offer').hidden === false);
    m.toasts.length = 0;
    m.fire(m.el('btn-grow-offer'), 'click');
    const pc = m.profile();
    check('com clique: fora[0] é a PTT inteira (título, ação) e sem index', Array.isArray(pc.fora) && pc.fora.length === 1 && pc.fora[0].title === 'PTT' && pc.fora[0].actionId === 'discord:ptt' && !('index' in pc.fora[0]), pc.fora);
    check('com clique: a tecla 0 passa a 2×1 e a célula da PTT fica vazia', keyAt(m, 0).colSpan === 2 && !keyAt(m, 0).rowSpan && blank(keyAt(m, 1)), [keyAt(m, 0), keyAt(m, 1)]);
    check('o #grow-offer some e a #shelf aparece com um item', m.el('grow-offer').hidden === true && m.el('shelf').hidden === false && shelfItems(m).length === 1, [m.el('grow-offer').hidden, m.el('shelf').hidden, shelfItems(m).length]);
    check('toast de consequência: “PTT” foi para Fora da face', m.toasts.some((t) => /“PTT” foi para Fora da face/.test(t.msg)), m.toasts.map((t) => t.msg));
    m.advance(700); await m.settle();
    const body = lastPost(m);
    check('o próximo POST leva fora e baseRev', !!body && Array.isArray(body.fora) && body.fora.length === 1 && body.fora[0].title === 'PTT' && Number.isInteger(body.baseRev) && body.keys.find((k) => k.index === 0).colSpan === 2, body && { fora: body.fora, baseRev: body.baseRev });
    check('o servidor falso guardou o fora', !!m.server.profiles.default.fora && m.server.profiles.default.fora.length === 1);

    // ---- vários bloqueadores
    const mm = await boot();
    await mm.run('selectKey(0)');
    pick(mm, 'f-row-span', 2);
    check('crescer só nas linhas cabe (a célula de baixo está livre): grava direto', keyAt(mm, 0).rowSpan === 2 && mm.el('grow-offer').hidden === true);
    pick(mm, 'f-col-span', 2);
    check('pedir 2×2 com PTT e Foco no caminho: o oferecimento nomeia os dois', mm.el('grow-offer').hidden === false && /“PTT” e “Foco”/.test(mm.el('btn-grow-offer').textContent), mm.el('btn-grow-offer').textContent);
    mm.toasts.length = 0;
    mm.fire(mm.el('btn-grow-offer'), 'click');
    const pm = mm.profile();
    check('clique: os dois vão para fora, em ordem de leitura, e a tecla 0 vira 2×2', pm.fora.map((k) => k.title).join(',') === 'PTT,Foco' && keyAt(mm, 0).colSpan === 2 && keyAt(mm, 0).rowSpan === 2 && blank(keyAt(mm, 1)) && blank(keyAt(mm, 6)), [pm.fora, keyAt(mm, 0)]);
    check('toast no plural: “PTT” e “Foco” foram para Fora da face', mm.toasts.some((t) => /“PTT” e “Foco” foram para Fora da face/.test(t.msg)), mm.toasts.map((t) => t.msg));
    // o que sai depois fica à frente (unshift)
    await mm.run("assignAction(10, { id: 'discord:ptt', label: 'PTT 2' })");
    await mm.run("assignAction(11, { id: 'discord:focus', label: 'Foco 2' })");
    await mm.run('selectKey(10)');
    pick(mm, 'f-col-span', 2);
    mm.fire(mm.el('btn-grow-offer'), 'click');
    check('o item que sai por último fica primeiro na prateleira (unshift)', mm.profile().fora.map((k) => k.title).join(',') === 'Foco 2,PTT,Foco', mm.profile().fora.map((k) => k.title));

    // ---- estado vivo e seleção
    const lv = await boot();
    lv.run("state.current = 'default'; state.liveKeys[1] = { active: true, badge: 'VIVO' }");
    await lv.run('selectKey(0)');
    pick(lv, 'f-col-span', 2);
    lv.fire(lv.el('btn-grow-offer'), 'click');
    check('o estado vivo da tecla que saiu é descartado e a seleção continua na que cresceu', !lv.state().liveKeys[1] && lv.state().selected === 0, [lv.state().liveKeys, lv.state().selected]);
    check('o item da prateleira não guarda estado vivo (active)', !('active' in lv.profile().fora[0]));

    // ---- prateleira cheia: recusa em vez de perder item
    const full = await boot({ fora: Array.from({ length: 40 }, (_, i) => ({ title: 'F' + i, actionId: 'discord:ptt' })) });
    await full.run('selectKey(0)');
    pick(full, 'f-col-span', 2);
    full.toasts.length = 0;
    full.fire(full.el('btn-grow-offer'), 'click');
    check('prateleira com 40 itens: o clique recusa, avisa e não muda nada (nunca descarta item em silêncio)', full.profile().fora.length === 40 && full.profile().fora[0].title === 'F0' && !!keyAt(full, 1).title && !keyAt(full, 0).colSpan && full.toasts.some((t) => t.type === 'warning' && /cheia/.test(t.msg)), [full.profile().fora.length, full.toasts.map((t) => t.msg)]);

    // ---- tocar no seletor (a <option> desativada não dispara change) também mostra o oferecimento, sem refazer o inspetor
    const tp = await boot();
    await tp.run('selectKey(0)');
    const colOpts = tp.el('f-col-span').options.slice();
    tp.fire(tp.el('f-col-span'), 'pointerdown', { pointerType: 'touch', button: 0, clientX: 3, clientY: 3, pointerId: 5 });
    check('tocar no seletor de colunas, cujo próximo tamanho só a PTT recusa, mostra "Tirar “PTT” da face e crescer" sem mudar nada', tp.el('grow-offer').hidden === false && /^Tirar “PTT” da face e crescer/.test(tp.el('btn-grow-offer').textContent.trim()) && !(tp.profile().fora && tp.profile().fora.length) && !keyAt(tp, 0).colSpan, [tp.el('grow-offer').hidden, tp.el('btn-grow-offer').textContent]);
    check('e o seletor não foi refeito (as mesmas <option>, o popup nativo não é trocado por baixo do dedo)', tp.el('f-col-span').options.length === colOpts.length && tp.el('f-col-span').options.every((o, i) => o === colOpts[i]));
    tp.fire(tp.el('btn-grow-offer'), 'click');
    check('o clique faz a tecla 0 crescer para 2×1 e leva a PTT para fora', keyAt(tp, 0).colSpan === 2 && tp.profile().fora.length === 1 && tp.profile().fora[0].title === 'PTT');
    const tr = await boot();
    await tr.run('selectKey(0)');
    const touch = (id, n) => tr.fire(tr.el(id), 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 3, clientY: 3, pointerId: n });
    touch('f-row-span', 6);
    check('o seletor de linhas, cujo próximo tamanho cabe (a célula de baixo está livre), não oferece nada', tr.el('grow-offer').hidden === true);
    touch('f-col-span', 7);
    const shownCols = tr.el('grow-offer').hidden === false;
    touch('f-row-span', 8);
    check('o oferecimento é o do último seletor tocado (tocar nas linhas depois das colunas o tira)', shownCols && tr.el('grow-offer').hidden === true);
    const tq = await boot({ keys: [{ index: 4, title: 'Borda', actionId: 'discord:ptt' }] });
    await tq.run('selectKey(4)');
    tq.fire(tq.el('f-col-span'), 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 3, clientY: 3, pointerId: 7 });
    check('na borda da grade o seletor também não oferece nada', tq.el('grow-offer').hidden === true);
    // o pedido acompanha a tecla: se ela muda de lugar, o oferecimento não aparece para outra célula
    const mv = await boot();
    await mv.run('selectKey(0)');
    pick(mv, 'f-col-span', 2);
    mv.run('moveKey(0, 12)');
    check('depois de a tecla pedida mudar de lugar (a seleção acompanha) o oferecimento some', mv.state().selected === 12 && mv.el('grow-offer').hidden === true, [mv.state().selected, mv.el('grow-offer').hidden]);
    check('e nada foi para fora', !(mv.profile().fora && mv.profile().fora.length));
    // trocando de lugar com a vizinha, o índice do pedido passa a ser de outra tecla: o oferecimento não pode mirar nela
    const sw = await boot();
    await sw.run('selectKey(0)');
    pick(sw, 'f-col-span', 2);
    sw.run('moveKey(0, 1)');
    check('trocando de lugar com a vizinha (a seleção acompanha) o oferecimento não passa para a tecla que ficou no índice antigo', sw.state().selected === 1 && sw.el('grow-offer').hidden === true && keyAt(sw, 0).title === 'PTT' && !(sw.profile().fora && sw.profile().fora.length), [sw.state().selected, sw.el('grow-offer').hidden]);
    check('e selecionar de novo a tecla de antes não o traz de volta', (await sw.run('selectKey(0)'), sw.el('grow-offer').hidden === true));

    // o pedido é do documento: ir para outro perfil não o leva junto
    const two = await loadWith({ profiles: { default: P7(), jogos: P7({ id: 'jogos', name: 'Jogos' }) } });
    await two.run('selectKey(0)');
    pick(two, 'f-col-span', 2);
    two.run("state.editingId = 'jogos'; renderAll()");
    check('trocar de perfil com um pedido em aberto não mostra o oferecimento no outro perfil (mesma tecla, outro documento)', two.state().editingId === 'jogos' && two.state().selected === 0 && two.el('grow-offer').hidden === true);

    // ---- o Shift + seta também faz o pedido
    const kb = await boot();
    await kb.run('selectKey(0)');
    kb.key(kb.node(0), 'ArrowRight', { shiftKey: true });
    check('Shift + seta numa tecla que não cabe também oferece "Tirar … da face e crescer" (e nada sai sozinho)', kb.el('grow-offer').hidden === false && !(kb.profile().fora && kb.profile().fora.length) && !!keyAt(kb, 1).title, [kb.el('grow-offer').hidden, kb.profile().fora]);

    // ---- o que não é oferecimento
    const bd = await boot({ keys: [{ index: 4, title: 'Borda', actionId: 'discord:ptt' }] });
    await bd.run('selectKey(4)');
    bd.key(bd.node(4), 'ArrowRight', { shiftKey: true });
    check('na borda da grade não há oferecimento (só ocupantes o motivam)', bd.el('grow-offer').hidden === true);
    const ro = await boot({ builtin: true, editable: false, fora: [larga()] });
    await ro.run('selectKey(0)');
    check('perfil embutido: sem oferecimento, mas a prateleira mostra o que há', ro.el('grow-offer').hidden === true && ro.el('shelf').hidden === false && shelfItems(ro).length === 1);
    const lone = await boot({ keys: [{ index: 0, title: 'Mic', actionId: 'discord:toggle_mute' }] });
    await lone.run('selectKey(0)');
    pick(lone, 'f-col-span', 2);
    check('tamanho que cabe: o seletor grava direto e não há oferecimento', keyAt(lone, 0).colSpan === 2 && lone.el('grow-offer').hidden === true);

    // ---- a prateleira desenha com o buildKeyNode
    const sh = await boot({ fora: [larga(), { title: 'Solta', actionId: 'discord:ptt' }] });
    const its = shelfItems(sh);
    check('#shelf visível com um .shelf-item[data-fora] por item, cada um com um .mkey (sem iframe)', sh.el('shelf').hidden === false && its.length === 2 && its.every((n, i) => n.dataset.fora === String(i) && !!n.querySelector('.mkey')) && sh.el('shelf').querySelectorAll('iframe').length === 0, its.map((n) => n.dataset.fora));
    check('o item mostra o título, sem número de tecla, e é alcançável pelo Tab com um rótulo', its[0].textContent.indexOf('Larga') >= 0 && !its[0].querySelector('.mkey-num') && its[0].getAttribute('tabindex') === '0' && /Larga/.test(its[0].getAttribute('aria-label') || ''), [its[0].textContent, its[0].getAttribute('aria-label')]);
    check('o item guarda o tamanho (data-cols, data-rows) e o largo é desenhado mais largo que o 1×1', its[0].dataset.cols === '2' && its[0].dataset.rows === '1' && its[1].dataset.cols === '1' && /\* 2/.test(its[0].style.width || '') && !/\* 2/.test(its[1].style.width || ''), its.map((n) => [n.dataset.cols, n.style.width]));
    sh.run("state.editingId = 'jogos'; state.profiles.jogos = { id: 'jogos', name: 'Jogos', rows: 3, cols: 5, editable: true, keys: [] }; renderAll()");
    check('trocar de perfil troca a prateleira (cada documento tem a sua)', sh.el('shelf').hidden === true && shelfItems(sh).length === 0);
    const weird = await boot({ fora: 'não é lista' });
    check('fora que não é lista não quebra: prateleira escondida', weird.el('shelf').hidden === true && shelfItems(weird).length === 0);

    // ---- volta arrastando, com o mesmo tamanho
    const dr = await boot({ fora: [larga()] });
    dr.drag(shelfItems(dr)[0], { x: 5, y: 5 }, [{ x: 9, y: 9 }, dr.cellPoint(7)], { release: false });
    const pv = dr.preview();
    check('durante o arrasto a pré-visualização mostra um retângulo 2×1 livre na célula sob o ponteiro', !!pv && pv.state === 'move' && pv.rect.x === 2 && pv.rect.y === 1 && pv.rect.w === 2 && pv.rect.h === 1, pv);
    check('sem recusa enquanto cabe: nenhum .pdrag-reason visível', !reasonOf(dr) || reasonOf(dr).hidden === true);
    dr.fireWindow('pointerup', { pointerId: 1, clientX: dr.cellPoint(7).x, clientY: dr.cellPoint(7).y });
    const pd = dr.profile();
    check('arrastado até uma célula livre de 2×1: sai de fora e reaparece com colSpan 2, título, ação e uid', pd.fora.length === 0 && !!keyAt(dr, 7) && keyAt(dr, 7).colSpan === 2 && keyAt(dr, 7).title === 'Larga' && keyAt(dr, 7).actionId === 'discord:focus' && keyAt(dr, 7).uid === 'u-larga' && keyAt(dr, 7).index === 7, keyAt(dr, 7));
    check('a prateleira esvaziada some', dr.el('shelf').hidden === true && shelfItems(dr).length === 0);
    dr.advance(700); await dr.settle();
    check('o POST seguinte leva fora vazio, a tecla no lugar novo e baseRev', !!lastPost(dr) && Array.isArray(lastPost(dr).fora) && lastPost(dr).fora.length === 0 && lastPost(dr).keys.find((k) => k.index === 7).colSpan === 2 && Number.isInteger(lastPost(dr).baseRev), lastPost(dr) && lastPost(dr).fora);

    // ---- célula sem espaço: fica na prateleira e diz o motivo
    const row0 = [0, 1, 2, 3, 4].map((i) => ({ index: i, title: 'T' + i, actionId: 'discord:ptt' }));
    const rf = await boot({ keys: row0, fora: [larga()] });
    rf.drag(shelfItems(rf)[0], { x: 5, y: 5 }, [{ x: 9, y: 9 }, rf.cellPoint(2)], { release: false });
    const reason = reasonOf(rf);
    check('arrastado até uma célula sem espaço: .pdrag-reason diz o motivo (quem está no caminho)', !!reason && !reason.hidden && /Não cabe/.test(reason.textContent) && /T2/.test(reason.textContent), reason && reason.textContent);
    check('a pré-visualização é a de recusa', !!rf.preview() && rf.preview().state === 'refuse', rf.preview());
    rf.fireWindow('pointerup', { pointerId: 1, clientX: rf.cellPoint(2).x, clientY: rf.cellPoint(2).y });
    check('soltar na recusa: o item fica na prateleira e as teclas não mudam', rf.profile().fora.length === 1 && keyAt(rf, 2).title === 'T2' && keyAt(rf, 3).title === 'T3' && !keyAt(rf, 2).colSpan && shelfItems(rf).length === 1, rf.profile().fora);
    rf.advance(2000); await rf.settle();
    check('e nenhum POST sai por causa da recusa', rf.server.posts.length === 0, rf.server.posts.length);
    // item maior que a grade: recusa com o motivo
    const huge = await boot({ rows: 1, cols: 2, keys: [], fora: [{ title: 'Enorme', actionId: 'discord:ptt', colSpan: 3 }] });
    huge.drag(shelfItems(huge)[0], { x: 5, y: 5 }, [{ x: 9, y: 9 }, huge.cellPoint(0)], { release: false });
    check('item maior que a grade: recusa dizendo que não cabe nesta grade', !!reasonOf(huge) && /grade/.test(reasonOf(huge).textContent), reasonOf(huge) && reasonOf(huge).textContent);
    huge.fireWindow('pointerup', { pointerId: 1, clientX: huge.cellPoint(0).x, clientY: huge.cellPoint(0).y });
    check('e continua na prateleira', huge.profile().fora.length === 1);
    // encosta para dentro: soltar na última coluna põe o 2×1 em 3-4
    const rc = await boot({ fora: [larga()] });
    rc.drag(shelfItems(rc)[0], { x: 5, y: 5 }, [{ x: 9, y: 9 }, rc.cellPoint(9)]);
    check('soltar na última coluna encosta para dentro da grade (2×1 em 8-9)', rc.profile().fora.length === 0 && !!keyAt(rc, 8) && keyAt(rc, 8).colSpan === 2 && keyAt(rc, 8).title === 'Larga', keyAt(rc, 8));
    // Esc cancela o arrasto
    const ec = await boot({ fora: [larga()] });
    ec.drag(shelfItems(ec)[0], { x: 5, y: 5 }, [{ x: 9, y: 9 }, ec.cellPoint(7)], { release: false });
    ec.fireWindow('keydown', { key: 'Escape' });
    check('Esc no meio do arrasto cancela: o item continua na prateleira e a pré-visualização some', ec.profile().fora.length === 1 && ec.preview() === null && !ec.ghost());
    // toque: segurar 250 ms para arrastar (mexer antes é rolagem)
    const tc = await boot({ fora: [larga()] });
    tc.fire(shelfItems(tc)[0], 'pointerdown', { pointerType: 'touch', button: 0, clientX: 5, clientY: 5, pointerId: 3 });
    tc.fireWindow('pointermove', { pointerId: 3, clientX: 40, clientY: 40 });
    check('toque que se move antes de segurar é rolagem: nada é arrastado', !tc.ghost() && tc.profile().fora.length === 1);
    tc.fire(shelfItems(tc)[0], 'pointerdown', { pointerType: 'touch', button: 0, clientX: 5, clientY: 5, pointerId: 4 });
    tc.advance(260);
    check('toque seguro por 250 ms arrasta (o mesmo PDRAG_HOLD_MS)', !!tc.ghost());
    tc.fireWindow('pointermove', { pointerId: 4, clientX: tc.cellPoint(7).x, clientY: tc.cellPoint(7).y });
    tc.fireWindow('pointerup', { pointerId: 4, clientX: tc.cellPoint(7).x, clientY: tc.cellPoint(7).y });
    check('e soltar numa célula livre recoloca a tecla', tc.profile().fora.length === 0 && !!keyAt(tc, 7) && keyAt(tc, 7).colSpan === 2);
    // perfil embutido: arrastar não faz nada
    ro.drag(shelfItems(ro)[0], { x: 5, y: 5 }, [{ x: 9, y: 9 }, ro.cellPoint(7)]);
    check('perfil embutido: o item da prateleira não é arrastável', ro.profile().fora.length === 1 && !ro.ghost());
    check('dropFromShelf com índice que não existe não faz nada e não lança', (() => { try { const r = dr.run('dropFromShelf(9, 2)'); return !r || r.ok === false; } catch (e) { return false; } })());

    // ---- depois de a página recarregar o perfil (o servidor devolve objetos novos), o item desenhado antes ainda volta arrastando
    const reloadProfile = async (m) => {
        await m.run("handleServerMessage({ event: 'profileList', profiles: " + JSON.stringify(m.server.respond('/api/profiles/list').profiles) + ", current: 'default' })");
        m.advance(500); await m.settle();
    };
    const rl = await boot({ fora: [larga()] });
    const docBefore = rl.profile(), itemBefore = docBefore.fora[0];
    await reloadProfile(rl);
    check('(preparo) a recarga trocou o objeto do perfil e do item, e a prateleira não foi refeita', rl.profile() !== docBefore && rl.profile().fora[0] !== itemBefore && shelfItems(rl).length === 1, [rl.profile() === docBefore, rl.profile().fora[0] === itemBefore]);
    rl.drag(shelfItems(rl)[0], { x: 5, y: 5 }, [{ x: 9, y: 9 }, rl.cellPoint(7)], { release: false });
    check('depois da recarga a pré-visualização do arrasto continua verde', !!rl.preview() && rl.preview().state === 'move', rl.preview());
    rl.fireWindow('pointerup', { pointerId: 1, clientX: rl.cellPoint(7).x, clientY: rl.cellPoint(7).y });
    check('depois da recarga, soltar o item arrastado na grade o devolve (o mesmo conteúdo, outro objeto)', rl.profile().fora.length === 0 && !!keyAt(rl, 7) && keyAt(rl, 7).title === 'Larga' && keyAt(rl, 7).colSpan === 2 && keyAt(rl, 7).uid === 'u-larga' && shelfItems(rl).length === 0, [rl.profile().fora, keyAt(rl, 7)]);
    // o item mudou de verdade no meio do gesto (outra janela gravou): nada é movido e o aviso diz por quê
    const ch = await boot({ fora: [larga()] });
    ch.drag(shelfItems(ch)[0], { x: 5, y: 5 }, [{ x: 9, y: 9 }, ch.cellPoint(7)], { release: false });
    ch.run("state.profiles.default = Object.assign({}, state.profiles.default, { fora: [{ title: 'Outra', actionId: 'discord:ptt' }] })");
    ch.toasts.length = 0;
    ch.fireWindow('pointerup', { pointerId: 1, clientX: ch.cellPoint(7).x, clientY: ch.cellPoint(7).y });
    check('item que mudou durante o arrasto: nada é movido', ch.profile().fora.length === 1 && ch.profile().fora[0].title === 'Outra' && !keyAt(ch, 7), [ch.profile().fora, keyAt(ch, 7)]);
    check('e o aviso diz que o item mudou (toast e anúncio)', ch.toasts.some((t) => t.type === 'warning' && /mudou/.test(t.msg)) && /mudou/.test(live(ch)), [ch.toasts.map((t) => t.msg), live(ch)]);
    // o item sumiu da prateleira no meio do gesto (outra janela o devolveu): também avisa
    const gone = await boot({ fora: [larga()] });
    gone.drag(shelfItems(gone)[0], { x: 5, y: 5 }, [{ x: 9, y: 9 }, gone.cellPoint(7)], { release: false });
    gone.run("state.profiles.default = Object.assign({}, state.profiles.default, { fora: [] })");
    gone.toasts.length = 0;
    gone.fireWindow('pointerup', { pointerId: 1, clientX: gone.cellPoint(7).x, clientY: gone.cellPoint(7).y });
    check('item que saiu da prateleira durante o arrasto: nada é colocado e o aviso diz que mudou', !keyAt(gone, 7) && gone.toasts.some((t) => t.type === 'warning' && /mudou/.test(t.msg)), gone.toasts.map((t) => t.msg));
    // teclado: a recarga no meio do modo de pegar, com o mesmo conteúdo, não o cancela
    const kr = await boot({ fora: [larga()] });
    kr.key(shelfItems(kr)[0], 'Enter');
    await reloadProfile(kr);
    check('recarga com o mesmo conteúdo no meio do modo de pegar: continua pegando', !!kr.preview() && !/cancelado/i.test(live(kr)), [kr.preview(), live(kr)]);
    kr.key(shelfItems(kr)[0], 'Enter');
    check('e Enter solta o item na grade', kr.profile().fora.length === 0 && !!keyAt(kr, 2) && keyAt(kr, 2).title === 'Larga', [kr.profile().fora, live(kr)]);

    // ---- teclado
    const tk = await boot({ fora: [larga(), { title: 'Outra', actionId: 'discord:ptt' }] });
    const first = shelfItems(tk)[0];
    check('setas andam o foco entre os itens da prateleira (sem pegar nada)', (first.focus(), tk.key(first, 'ArrowRight'), tk.doc.activeElement === shelfItems(tk)[1]) && !tk.preview() && (tk.key(shelfItems(tk)[1], 'ArrowLeft'), tk.doc.activeElement === shelfItems(tk)[0]));
    tk.key(shelfItems(tk)[0], 'Enter');
    check('Enter num .shelf-item focado pega o item e #grid-live anuncia', /“Larga” pega/.test(live(tk)) && !!tk.preview(), [live(tk), tk.preview()]);
    const startRect = tk.preview() && tk.preview().rect;
    check('a pré-visualização começa na primeira célula onde o item cabe (célula 2, depois da Mic e da PTT)', !!startRect && startRect.x === 2 && startRect.y === 0 && startRect.w === 2 && tk.preview().state === 'move', startRect);
    const cur = () => shelfItems(tk)[0];
    tk.key(cur(), 'ArrowDown');
    check('seta para baixo escolhe outra célula (linha 2, coluna 3) e anuncia', !!tk.preview() && tk.preview().rect.y === 1 && tk.preview().rect.x === 2 && /linha 2, coluna 3/.test(live(tk)), [tk.preview(), live(tk)]);
    tk.key(cur(), 'ArrowLeft'); tk.key(cur(), 'ArrowLeft'); tk.key(cur(), 'ArrowLeft');
    check('as setas ficam dentro da grade e a célula com a Foco no caminho é recusa, com o motivo anunciado', tk.preview().rect.x === 0 && tk.preview().state === 'refuse' && /Foco/.test(live(tk)), [tk.preview(), live(tk)]);
    tk.key(cur(), 'Enter');
    check('Enter numa recusa não solta: continua pegando e o item segue na prateleira', tk.profile().fora.length === 2 && !!tk.preview());
    tk.key(cur(), 'ArrowDown');
    check('a linha 3 está livre: a pré-visualização volta a ser de mover', tk.preview().state === 'move' && tk.preview().rect.y === 2, tk.preview());
    tk.key(cur(), 'Enter');
    const pk = tk.profile();
    check('Enter numa célula livre solta: a tecla volta com colSpan 2 na linha 3, coluna 1, e a prateleira fica só com a outra', pk.fora.length === 1 && pk.fora[0].title === 'Outra' && !!keyAt(tk, 10) && keyAt(tk, 10).title === 'Larga' && keyAt(tk, 10).colSpan === 2, [pk.fora, keyAt(tk, 10)]);
    check('#grid-live anuncia o soltar (“Larga” foi para a linha 3, coluna 1) e o foco vai para a tecla', /“Larga” foi para a linha 3, coluna 1/.test(live(tk)) && tk.doc.activeElement === tk.node(10), [live(tk), tk.doc.activeElement && tk.doc.activeElement.className]);
    check('a pré-visualização some depois de soltar', tk.preview() === null);
    // Esc cancela e Tab também; nada muda
    const esc = shelfItems(tk)[0];
    tk.key(esc, 'Enter');
    check('pegar de novo (o item que sobrou) anuncia', /“Outra” pega/.test(live(tk)) && !!tk.preview());
    tk.key(esc, 'Escape');
    check('Esc cancela: nada muda, a pré-visualização some e #grid-live diz que o item ficou na prateleira', tk.profile().fora.length === 1 && tk.preview() === null && /cancelado/i.test(live(tk)) && /Outra/.test(live(tk)), [live(tk)]);
    tk.key(shelfItems(tk)[0], ' ');
    check('Espaço também pega', /“Outra” pega/.test(live(tk)) && !!tk.preview());
    tk.key(shelfItems(tk)[0], 'Tab');
    check('Tab cancela o modo de pegar (o foco segue para o próximo controle)', tk.preview() === null && /cancelado/i.test(live(tk)));
    // um clique do mouse fora cancela
    tk.key(shelfItems(tk)[0], 'Enter');
    tk.fire(tk.doc.body, 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 3, clientY: 3, pointerId: 9 });
    check('clicar fora da prateleira cancela o modo de pegar', tk.preview() === null);
    // a grade não é refeita por baixo da pré-visualização
    tk.key(shelfItems(tk)[0], 'Enter');
    tk.run('renderGrid()');
    check('durante o modo de pegar a grade espera: a pré-visualização não é apagada', !!tk.preview() && tk.run('gridRenderPending') === true);
    tk.key(shelfItems(tk)[0], 'Escape');
    check('e a grade se refaz ao terminar', tk.run('gridRenderPending') === false && tk.preview() === null);
});

// ============================================================ 8. desfazer (50 passos por documento)
section('8 desfazer', async () => {
    const html = read('manage.html');
    const css = read('manage.css');
    const js = read('manage.js');
    const clone = (o) => JSON.parse(JSON.stringify(o));
    const KEYS = () => [
        { index: 0, title: 'Mic', actionId: 'discord:toggle_mute' },
        { index: 1, title: 'PTT', actionId: 'discord:ptt' },
        { index: 6, title: 'Foco', actionId: 'discord:focus' }
    ];
    const P8 = (id, extra) => Object.assign({ id, name: id, rows: 3, cols: 5, builtin: false, editable: true, showHardwareHud: false, keys: KEYS(), rev: 1 }, extra || {});
    const boot = (extra) => loadWith({ profiles: { default: P8('default', extra) } });
    const stackOf = (m, id) => { const u = m.state().undo; return u && typeof u.get === 'function' ? (u.get(id || m.state().editingId) || []) : null; };
    const depth = (m, id) => { const s = stackOf(m, id); return s ? s.length : '(sem state.undo)'; };
    const blank = (k) => !k || (!k.title && !k.actionId && !k.colSpan && !k.rowSpan);
    // as teclas com conteúdo do perfil, em ordem de índice: "índice:título:colsxrows"
    const occupied = (m, id) => (m.profile(id).keys || []).filter((k) => k && !blank(k)).sort((a, b) => a.index - b.index).map((k) => k.index + ':' + k.title + ':' + (k.colSpan || 1) + 'x' + (k.rowSpan || 1)).join('|');
    const where = (m, title, id) => { const k = (m.profile(id).keys || []).find((x) => x && x.title === title); return k ? k.index : null; };
    const keyAt = (m, i) => (m.profile().keys || []).find((k) => k && k.index === i) || null;
    const pick = (m, id, v) => { m.el(id).value = String(v); m.fire(m.el(id), 'change'); };
    const type = (m, id, v) => { m.el(id).value = v; m.fire(m.el(id), 'input'); };
    const conflictIds = (m) => [...m.state().conflicts.keys()].sort().join(',');
    const shelfItems = (m) => m.el('shelf').querySelectorAll('.shelf-item');
    const larga = () => ({ title: 'Larga', actionId: 'discord:focus', colSpan: 2, uid: 'u-larga' });
    const reload = async (m) => {
        await m.run("handleServerMessage({ event: 'profileList', profiles: " + JSON.stringify(m.server.respond('/api/profiles/list').profiles) + ", current: 'default' })");
        m.advance(400); await m.settle();
    };

    // ---- 51 passos guardam 50 (o mais antigo sai)
    const m = await boot();
    check('UNDO_LIMIT vale 50 e pushUndo, undo e state.undo (um Map por documento) existem', m.run('typeof UNDO_LIMIT') === 'number' && m.run('UNDO_LIMIT') === 50 && m.run('typeof pushUndo') === 'function' && m.run('typeof undo') === 'function' && m.run('state.undo instanceof Map'), [m.run('typeof UNDO_LIMIT'), m.run('typeof pushUndo'), m.run('typeof undo'), m.run('typeof state.undo')]);
    check('antes de qualquer edição: pilha vazia e #btn-undo desabilitado', depth(m) === 0 && m.el('btn-undo').disabled === true, depth(m));
    const first = occupied(m);
    for (let i = 0; i < 51; i++) m.run(i % 2 === 0 ? 'moveKey(0, 2)' : 'swapKeys(2, 0)');
    check('51 passos guardam 50', depth(m) === 50, depth(m));
    check('com a pilha cheia o botão está habilitado', m.el('btn-undo').disabled === false);
    for (let i = 0; i < 50; i++) m.run('undo()');
    check('50 desfazeres esvaziam a pilha e param no estado do passo 1 (o retrato original foi descartado)', depth(m) === 0 && where(m, 'Mic') === 2 && occupied(m) !== first && m.el('btn-undo').disabled === true, [depth(m), where(m, 'Mic'), occupied(m)]);
    check('desfazer com a pilha vazia não muda nada e não lança', (() => { try { const before = occupied(m); m.run('undo()'); return occupied(m) === before; } catch (e) { return false; } })());

    // ---- desfaz e grava, com o rev adotado
    const d = await boot();
    const original = occupied(d);
    d.run('moveKey(0, 5)');
    check('um moveKey guarda um retrato e habilita o botão', depth(d) === 1 && d.el('btn-undo').disabled === false && where(d, 'Mic') === 5, [depth(d), where(d, 'Mic')]);
    d.advance(700); await d.settle();
    const rev1 = d.profile().rev;
    check('o salvamento do passo gravou e adotou o rev novo', d.server.posts.length === 1 && d.server.posts[0].status === 200 && rev1 === 2, [d.server.posts.length, rev1]);
    d.fire(d.el('btn-undo'), 'click');
    check('clicar em Desfazer devolve as teclas ao retrato anterior (por igualdade) e esvazia a pilha', occupied(d) === original && depth(d) === 0 && d.el('btn-undo').disabled === true, [occupied(d), original, depth(d)]);
    check('desfazer marca a alteração como pendente (o salvamento sai pelo caminho normal)', d.state().dirty === true && d.state().saveState === 'dirty', [d.state().dirty, d.state().saveState]);
    d.advance(700); await d.settle();
    const lastPost = d.server.posts[d.server.posts.length - 1];
    check('e grava: um POST com baseRev igual ao rev adotado e as teclas de antes', d.server.posts.length === 2 && lastPost.status === 200 && lastPost.body.baseRev === rev1 && lastPost.body.keys.find((k) => k.index === 0).title === 'Mic' && d.state().saveState === 'saved', { posts: d.server.posts.map((p) => p.status), baseRev: lastPost.body.baseRev, rev1 });

    // ---- Ctrl+Z / Cmd+Z
    const k = await boot();
    k.run('moveKey(0, 5)');
    await k.run('selectKey(1)');
    const inField = k.key(k.el('f-title'), 'z', { ctrlKey: true });
    check('Ctrl+Z com o foco em #f-title não desfaz (o campo cuida do dele) e não é bloqueado', depth(k) === 1 && where(k, 'Mic') === 5 && inField.defaultPrevented === false, [depth(k), where(k, 'Mic')]);
    const inSelect = k.key(k.el('f-col-span'), 'z', { ctrlKey: true });
    check('Ctrl+Z num <select> também fica com o campo', depth(k) === 1 && inSelect.defaultPrevented === false);
    const shifted = k.key(k.node(1), 'z', { ctrlKey: true, shiftKey: true });
    check('Ctrl+Shift+Z (refazer) não desfaz', depth(k) === 1 && shifted.defaultPrevented === false);
    const plain = k.key(k.node(1), 'z', {});
    check('"z" sozinho não desfaz', depth(k) === 1 && plain.defaultPrevented === false);
    const outside = k.key(k.node(1), 'z', { ctrlKey: true });
    check('Ctrl+Z fora de campo (na grade) desfaz e o navegador não faz o dele', depth(k) === 0 && where(k, 'Mic') === 0 && outside.defaultPrevented === true, [depth(k), where(k, 'Mic')]);
    k.run('moveKey(0, 5)');
    k.key(k.doc.body, 'Z', { metaKey: true });
    check('Cmd+Z (metaKey, também com Caps Lock) desfaz', depth(k) === 0 && where(k, 'Mic') === 0, [depth(k), where(k, 'Mic')]);
    k.run('moveKey(0, 5)');
    k.run('togglePopover(profilePop, profileBtn)');
    k.key(k.doc.body, 'z', { ctrlKey: true });
    check('com um menu aberto, Ctrl+Z não mexe na grade por trás', depth(k) === 1 && where(k, 'Mic') === 5, [depth(k), where(k, 'Mic')]);

    // ---- no meio de um gesto, o desfazer espera
    const gb = await boot();
    gb.run('moveKey(0, 5)');
    gb.key(gb.node(5), ' ');
    check('com uma tecla pega pelo teclado, Ctrl+Z e o botão não desfazem por baixo', gb.run('gridBusy()') === true && (gb.key(gb.node(5), 'z', { ctrlKey: true }), gb.run('undo()') === false) && depth(gb) === 1 && where(gb, 'Mic') === 5, [gb.run('gridBusy()'), depth(gb), where(gb, 'Mic')]);
    gb.key(gb.node(5), 'Escape');
    gb.key(gb.node(5), 'z', { ctrlKey: true });
    check('cancelado o gesto, Ctrl+Z volta a desfazer', depth(gb) === 0 && where(gb, 'Mic') === 0, [depth(gb), where(gb, 'Mic')]);
    // um pedido de "Tirar … da face e crescer" em aberto não sobrevive ao desfazer (os índices podem ter outras teclas)
    const gr = await boot();
    gr.run('moveKey(6, 7)');
    await gr.run('selectKey(0)');
    pick(gr, 'f-col-span', 2);
    check('o pedido de crescer sobre a PTT está em aberto', gr.el('grow-offer').hidden === false && gr.run('state.grow') !== null);
    gr.run('undo()');
    check('desfazer descarta o pedido de crescer em aberto (e o oferecimento some)', gr.run('state.grow') === null && gr.el('grow-offer').hidden === true, gr.run('state.grow'));

    // ---- conflito: a versão do servidor zera a pilha; a minha não
    const confl = async () => {
        const c = await loadWith({ profiles: { default: P8('default', { rev: 3 }) } });
        c.run('moveKey(0, 5)');
        c.server.profiles.default = { ...clone(c.server.profiles.default), rev: 4, keys: clone(c.server.profiles.default.keys).map((x) => (x.index === 1 ? { ...x, title: 'PTT de fora' } : x)) };
        c.advance(700); await c.settle();
        return c;
    };
    const c1 = await confl();
    const warn = c1.toasts.find((t) => t.type === 'warning' && /mudou em outro lugar/i.test(t.msg));
    check('o 409 deixa o perfil em conflito e a pilha intacta (a edição local continua desfazível)', c1.state().saveState === 'conflict' && conflictIds(c1) === 'default' && depth(c1) === 1 && !!warn, [c1.state().saveState, conflictIds(c1), depth(c1)]);
    check('o aviso do conflito oferece "Usar a do servidor"', !!warn && !!warn.action && /servidor/i.test(warn.action.label || '') && typeof warn.action.run === 'function', warn && warn.action);
    await warn.action.run(); await c1.settle();
    check('conflito zera: escolher a versão do servidor deixa a pilha vazia', depth(c1) === 0 && c1.el('btn-undo').disabled === true, depth(c1));
    check('e o perfil local passa a ser o do servidor, sem conflito, sem salvamento pendente e com o aviso fechado', where(c1, 'PTT de fora') === 1 && where(c1, 'Mic') === 0 && conflictIds(c1) === '' && c1.state().dirty === false && c1.state().saveState !== 'conflict' && warn.dismissed === true && c1.profile().rev === 4, { ptt: where(c1, 'PTT de fora'), mic: where(c1, 'Mic'), conflicts: conflictIds(c1), dirty: c1.state().dirty, rev: c1.profile().rev });
    c1.advance(2000); await c1.settle();
    check('nada foi gravado por cima (nenhum POST depois do 409)', c1.server.posts.length === 1 && c1.server.posts[0].status === 409, c1.server.posts.map((p) => p.status));
    const c2 = await confl();
    c2.fire(c2.el('save-state'), 'click');
    c2.advance(700); await c2.settle();
    check('escolher a minha versão (gravar por cima) mantém a pilha: dá para desfazer o que gravei', depth(c2) === 1 && conflictIds(c2) === '' && c2.server.posts[c2.server.posts.length - 1].status === 200, [depth(c2), conflictIds(c2)]);
    c2.run('undo()');
    check('e o desfazer devolve a tecla ao lugar de antes', where(c2, 'Mic') === 0, where(c2, 'Mic'));

    // ---- a versão do servidor que chega por recarga substitui o documento sem edição local
    const a = await boot();
    a.run('moveKey(0, 5)');
    a.advance(700); await a.settle();
    await reload(a);
    check('o eco do próprio salvamento (mesmo rev) não zera a pilha', depth(a) === 1 && where(a, 'Mic') === 5, [depth(a), where(a, 'Mic')]);
    a.server.profiles.default = { ...clone(a.server.profiles.default), rev: a.profile().rev + 1, keys: clone(a.server.profiles.default.keys).map((x) => (x.index === 1 ? { ...x, title: 'PTT de fora' } : x)) };
    await reload(a);
    check('outro gerenciador gravou (rev novo) e o documento sem edição local foi trocado: a pilha é zerada', where(a, 'PTT de fora') === 1 && depth(a) === 0 && a.el('btn-undo').disabled === true, [where(a, 'PTT de fora'), depth(a)]);

    // ---- documentos separados
    const two = await loadWith({ profiles: { default: P8('default'), jogos: P8('jogos') } });
    two.run('moveKey(0, 5)');
    await two.run("selectProfile('jogos')"); await two.settle();
    check('trocar de perfil mostra a pilha do outro (vazia) e desabilita o botão', depth(two, 'jogos') === 0 && depth(two, 'default') === 1 && two.el('btn-undo').disabled === true, [depth(two, 'jogos'), depth(two, 'default')]);
    two.run('moveKey(0, 2)'); two.run('moveKey(2, 3)');
    check('cada documento tem a sua pilha', depth(two, 'jogos') === 2 && depth(two, 'default') === 1, [depth(two, 'jogos'), depth(two, 'default')]);
    two.run('undo()');
    check('documentos separados: desfazer em jogos não mexe em default', where(two, 'Mic', 'jogos') === 2 && where(two, 'Mic', 'default') === 5 && depth(two, 'default') === 1 && depth(two, 'jogos') === 1, [where(two, 'Mic', 'jogos'), where(two, 'Mic', 'default')]);
    await two.run("selectProfile('default')"); await two.settle();
    check('voltar ao outro perfil reabilita o botão e o desfazer dele só mexe nele', two.el('btn-undo').disabled === false && (two.run('undo()'), where(two, 'Mic', 'default') === 0 && where(two, 'Mic', 'jogos') === 2), [two.el('btn-undo').disabled, where(two, 'Mic', 'default'), where(two, 'Mic', 'jogos')]);

    // ---- perfil embutido: somente leitura
    const ro = await boot({ builtin: true, editable: false });
    check('perfil embutido: #btn-undo desabilitado, undo() não faz nada e Ctrl+Z não faz nada', ro.el('btn-undo').disabled === true && (ro.run('undo()'), ro.key(ro.doc.body, 'z', { ctrlKey: true }), depth(ro) === 0 && where(ro, 'Mic') === 0));

    // ---- digitações seguidas no mesmo campo viram um passo
    const t = await boot();
    await t.run('selectKey(0)');
    type(t, 'f-title', 'M'); type(t, 'f-title', 'Mi'); type(t, 'f-title', 'Mic2');
    check('digitações seguidas no mesmo campo juntam-se num passo', depth(t) === 1, depth(t));
    t.advance(500); type(t, 'f-title', 'Mic22');
    check('e continuam juntas enquanto cada uma vem a menos de 800 ms da anterior', depth(t) === 1, depth(t));
    t.advance(900); type(t, 'f-title', 'Outro');
    check('parado por mais de 800 ms, o campo ganha um passo novo', depth(t) === 2, depth(t));
    type(t, 'f-badge', '3');
    check('outro campo é outro passo, mesmo logo em seguida', depth(t) === 3 && keyAt(t, 0).badge === '3', [depth(t), keyAt(t, 0).badge]);
    t.run('undo()');
    check('desfazer o selo mantém o título que veio antes', !keyAt(t, 0).badge && keyAt(t, 0).title === 'Outro', keyAt(t, 0));
    t.run('undo()');
    check('desfazer o segundo trecho de digitação volta ao fim do primeiro', keyAt(t, 0).title === 'Mic22', keyAt(t, 0).title);
    t.run('undo()');
    check('e o último desfazer volta ao título de antes de qualquer digitação', keyAt(t, 0).title === 'Mic' && depth(t) === 0, [keyAt(t, 0).title, depth(t)]);

    // desfazer fecha a digitação em curso: o que se digita logo depois é um passo novo, não parte do desfeito
    const tu = await boot();
    await tu.run('selectKey(0)');
    type(tu, 'f-title', 'Mic A');
    tu.run('undo()');
    type(tu, 'f-title', 'Mic B');
    check('digitar logo depois de desfazer abre um passo novo (não se junta ao que foi desfeito)', depth(tu) === 1 && keyAt(tu, 0).title === 'Mic B', [depth(tu), keyAt(tu, 0).title]);
    tu.run('undo()');
    check('e esse passo volta ao título de antes', keyAt(tu, 0).title === 'Mic' && depth(tu) === 0, keyAt(tu, 0).title);
    // a primeira digitação que não muda nada não deixa a digitação seguinte sem passo
    const tn = await boot();
    await tn.run('selectKey(0)');
    type(tn, 'f-title', 'Mic');
    type(tn, 'f-title', 'Mic 2');
    check('digitação nula seguida de uma que muda: a que muda tem o seu passo', depth(tn) === 1 && keyAt(tn, 0).title === 'Mic 2', [depth(tn), keyAt(tn, 0).title]);

    // ---- um passo por mudança de usuário; recusa e mudança nula não guardam nada
    const s = await boot();
    s.run('moveKey(0, 99)'); s.run('moveKey(3, 4)'); s.run('moveKey(0, 0)');
    check('mover recusado, tecla vazia e mover para onde já está não guardam passo', depth(s) === 0, depth(s));
    await s.run('selectKey(6)');
    pick(s, 'f-row-span', 2);
    check('setKeySpan (o seletor de tamanho): um passo', depth(s) === 1 && keyAt(s, 6).rowSpan === 2, [depth(s), keyAt(s, 6)]);
    s.run('undo()');
    check('e desfazer devolve o tamanho', depth(s) === 0 && !keyAt(s, 6).rowSpan, keyAt(s, 6));
    await s.run('selectKey(0)');
    pick(s, 'f-col-span', 2);
    check('tamanho recusado (a PTT está no caminho) não guarda passo', depth(s) === 0 && !keyAt(s, 0).colSpan, depth(s));
    s.run('clearKey(1)');
    check('clearKey: um passo, e desfazer devolve a tecla', depth(s) === 1 && blank(keyAt(s, 1)) && (s.run('undo()'), keyAt(s, 1).title === 'PTT' && keyAt(s, 1).actionId === 'discord:ptt'), [depth(s), keyAt(s, 1)]);
    s.run('clearKey(3)');
    check('clearKey numa tecla já vazia não guarda passo', depth(s) === 0, depth(s));
    s.run("assignAction(3, { id: 'discord:ptt', label: 'PTT 2' })");
    check('assignAction: um passo, e desfazer esvazia a tecla', depth(s) === 1 && keyAt(s, 3).actionId === 'discord:ptt' && (s.run('undo()'), blank(keyAt(s, 3))), [depth(s), keyAt(s, 3)]);
    await s.run('selectKey(3)');
    s.fire(s.el('f-bg-clear'), 'click');
    check('editSelected que não muda nada (limpar uma cor que não existe) não guarda passo', depth(s) === 0, depth(s));
    await s.run('selectKey(0)');
    s.fire(s.el('f-bg-clear'), 'click');
    check('limpar uma cor que também não existe em outra tecla segue sem passo', depth(s) === 0, depth(s));
    type(s, 'f-bg', '#112233');
    check('mudar a cor é um passo', depth(s) === 1 && keyAt(s, 0).bgColor === '#112233', [depth(s), keyAt(s, 0).bgColor]);
    s.run('undo()');
    check('e desfazer tira a cor', !keyAt(s, 0).bgColor, keyAt(s, 0));

    // ---- linhas e colunas
    const g = await boot();
    pick(g, 'sel-cols', 4);
    check('onGridChange: um passo (a grade passou a 4 colunas)', depth(g) === 1 && g.profile().cols === 4 && where(g, 'Foco') === 5, [depth(g), g.profile().cols, where(g, 'Foco')]);
    g.run('undo()');
    check('desfazer devolve as colunas, as teclas nos índices de antes e os seletores', g.profile().cols === 5 && where(g, 'Foco') === 6 && g.el('sel-cols').value === '5' && g.profile().keys.length === 15, [g.profile().cols, where(g, 'Foco'), g.el('sel-cols').value, g.profile().keys.length]);
    pick(g, 'sel-rows', 2); pick(g, 'sel-rows', 3);
    check('mudar linhas e voltar são dois passos', depth(g) === 2, depth(g));
    g.run('undo()'); g.run('undo()');
    check('e os dois desfazeres voltam às 3 × 5 originais', g.profile().rows === 3 && g.profile().cols === 5 && g.profile().keys.length === 15 && where(g, 'Foco') === 6, [g.profile().rows, g.profile().cols]);

    // ---- "Tirar … da face e crescer" e a prateleira
    const o = await boot();
    await o.run('selectKey(0)');
    pick(o, 'f-col-span', 2);
    o.toasts.length = 0;
    o.fire(o.el('btn-grow-offer'), 'click');
    check('takeOutAndGrow: um só passo (o crescer não conta à parte)', depth(o) === 1 && o.profile().fora.length === 1 && keyAt(o, 0).colSpan === 2, [depth(o), o.profile().fora]);
    const tt = o.toasts.find((x) => /foi para Fora da face/.test(x.msg));
    check('o toast de consequência ganha a ação "Desfazer"', !!tt && !!tt.action && tt.action.label === 'Desfazer' && typeof tt.action.run === 'function', tt && tt.action);
    tt.action.run();
    check('a ação do toast desfaz: a PTT volta, a prateleira esvazia e a tecla 0 volta a 1×1', depth(o) === 0 && keyAt(o, 1).title === 'PTT' && !(o.profile().fora && o.profile().fora.length) && !keyAt(o, 0).colSpan && o.el('shelf').hidden === true, { depth: depth(o), fora: o.profile().fora, k0: keyAt(o, 0) });
    // com outro passo depois, a ação do toast não desfaz o passo errado
    const o2 = await boot();
    await o2.run('selectKey(0)');
    pick(o2, 'f-col-span', 2);
    o2.toasts.length = 0;
    o2.fire(o2.el('btn-grow-offer'), 'click');
    const t2 = o2.toasts.find((x) => /foi para Fora da face/.test(x.msg));
    o2.run('moveKey(6, 7)');
    t2.action.run();
    check('se já houve outro passo depois, a ação do toast não desfaz o passo errado', depth(o2) === 2 && where(o2, 'Foco') === 7 && o2.profile().fora.length === 1, [depth(o2), where(o2, 'Foco'), o2.profile().fora]);
    o2.run('undo()'); o2.run('undo()');
    check('e os dois desfazeres da barra restauram tudo, na ordem', where(o2, 'Foco') === 6 && keyAt(o2, 1).title === 'PTT' && !(o2.profile().fora && o2.profile().fora.length), [where(o2, 'Foco'), o2.profile().fora]);
    const sh = await boot({ fora: [larga()] });
    sh.run('dropFromShelf(0, 7)');
    check('dropFromShelf: um passo', depth(sh) === 1 && !!keyAt(sh, 7) && keyAt(sh, 7).colSpan === 2 && sh.profile().fora.length === 0, [depth(sh), keyAt(sh, 7)]);
    sh.run('undo()');
    check('e desfazer devolve o item à prateleira, que volta a aparecer, e esvazia a célula', depth(sh) === 0 && sh.profile().fora.length === 1 && sh.profile().fora[0].title === 'Larga' && blank(keyAt(sh, 7)) && sh.el('shelf').hidden === false && shelfItems(sh).length === 1, [sh.profile().fora, keyAt(sh, 7)]);
    sh.run('dropFromShelf(0, 99)');
    check('soltar numa célula inexistente (recusa) não guarda passo', depth(sh) === 0, depth(sh));

    // ---- arrastar e o teclado passam pelo mesmo caminho
    const dg = await boot();
    dg.drag(dg.node(0), dg.cellPoint(0), [{ x: dg.cellPoint(0).x + 3, y: dg.cellPoint(0).y + 3 }, dg.cellPoint(4)]);
    check('arrastar uma tecla até uma célula livre: um passo', depth(dg) === 1 && where(dg, 'Mic') === 4, [depth(dg), where(dg, 'Mic')]);
    dg.run('undo()');
    check('e desfazer a devolve', where(dg, 'Mic') === 0 && depth(dg) === 0, where(dg, 'Mic'));

    // ---- toast de verdade: o botão de ação
    let ran = 0;
    m.realToast('Algo aconteceu.', { type: 'success', duration: 0, action: { label: 'Desfazer', run: () => { ran++; } } });
    const btns = m.el('toast-container').querySelectorAll('.toast-action');
    check('toast com ação desenha um botão .toast-action com o rótulo', btns.length === 1 && btns[0].textContent.trim() === 'Desfazer' && btns[0].tagName === 'BUTTON' && btns[0].getAttribute('type') === 'button', btns.map((b) => b.textContent));
    m.fire(btns[0], 'click');
    check('clicar roda a ação uma vez e fecha o aviso', ran === 1 && (m.advance(300), m.el('toast-container').querySelectorAll('.toast-action').length === 0), ran);
    m.realToast('Sem ação.', { type: 'info', duration: 0 });
    check('toast sem ação continua sem botão de ação', m.el('toast-container').querySelectorAll('.toast-action').length === 0);

    // ---- HTML, CSS e texto
    check('HTML: #btn-undo continua na barra de ferramentas, desabilitado de partida', /id="btn-undo"[^>]*\bdisabled\b/.test(html));
    check('CSS: .toast-action existe', /\.toast-action\s*\{/.test(css));
    check('JS: o atalho é um keydown no document que ignora campos e o manage.js não ouve "mouse…"', /document\.addEventListener\('keydown'/.test(js) && /isContentEditable|contenteditable/i.test(js) && !/addEventListener\('mouse/.test(js));
    check('sem marca nos textos novos', !/macOS|SF Pro|SF Symbols|\bApple\b/.test(html + js));
});

// ============================================================ 9. iPad (folha, lateral recolhida, botões de informação)
section('9 iPad', async () => {
    const html = read('manage.html');
    const css = read('manage.css');
    const js = read('manage.js');
    const cleanCss = css.replace(/\/\*[\s\S]*?\*\//g, '');
    /** O miolo do @media (query) { ... }, com as chaves balanceadas; null se não existe. */
    const mediaBlock = (query) => {
        const at = cleanCss.indexOf('@media (' + query + ')');
        if (at < 0) return null;
        const open = cleanCss.indexOf('{', at);
        let depth = 0;
        for (let i = open; i < cleanCss.length; i++) {
            if (cleanCss[i] === '{') depth++;
            else if (cleanCss[i] === '}' && --depth === 0) return cleanCss.slice(open + 1, i);
        }
        return null;
    };
    /** O corpo da primeira regra com esse seletor exato dentro de um texto de CSS. */
    const ruleBody = (text, selector) => {
        const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const hit = new RegExp('(?:^|[}\\s,])' + esc + '\\s*(?:,[^{}]*)?\\{([^}]*)\\}').exec(text || '');
        return hit ? hit[1] : null;
    };

    // ---- CSS: as duas quebras
    const sheet = mediaBlock('max-width: 1099px');
    check('CSS: há @media (max-width: 1099px) e nele o inspetor vira folha (fixa, embaixo, 70% da altura)', !!sheet && /\.inspector\b[^{}]*\{[^}]*position:\s*fixed/.test(sheet) && /\.inspector\b[^{}]*\{[^}]*bottom:\s*0/.test(sheet) && /\.inspector\b[^{}]*\{[^}]*height:\s*70%/.test(sheet), sheet && sheet.slice(0, 200));
    check('CSS: na folha a biblioteca aberta e o seletor de ícones também vão para baixo (não ficam atrás nem à direita)', !!sheet && /\.actions-panel\.is-library[^{}]*\{[^}]*position:\s*fixed/.test(sheet) && /\.icon-pop\b[^{}]*\{[^}]*(bottom|left|right)/.test(sheet), sheet && sheet.length);
    check('CSS: na folha o palco ocupa a largura toda (a coluna do inspetor some do grid)', !!sheet && /\.mg-main\b[^{}]*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/.test(sheet));
    check('CSS: na folha, sem tecla selecionada o inspetor some (.inspector.is-empty) e, com folha aberta, o palco deixa o vão dela (body.sheet-open .stage)', !!sheet && /\.inspector\.is-empty\s*\{[^}]*display:\s*none/.test(sheet) && /body\.sheet-open\s+\.stage\s*\{[^}]*padding-bottom:\s*70/.test(sheet));
    const narrow = mediaBlock('max-width: 899px');
    check('CSS: há @media (max-width: 899px) e nele a lateral recolhe atrás de #btn-sidebar (sai da tela, abre com body.sidebar-open)', !!narrow && /\.sidebar\b[^{}]*\{[^}]*(transform:\s*translateX\(-100%\)|left:\s*-)/.test(narrow) && /body\.sidebar-open\s+\.sidebar/.test(narrow) && /#btn-sidebar\b[^{}]*\{[^}]*display:\s*(inline-)?flex/.test(narrow), narrow && narrow.slice(0, 200));
    check('CSS: acima de 900 px o botão da lateral e o véu não aparecem', /#btn-sidebar\s*\{[^}]*display:\s*none/.test(cleanCss.replace(/@media[^{]*\{[\s\S]*?\n\}/g, '')) && /\.sb-scrim\s*\{[^}]*display:\s*none/.test(cleanCss.replace(/@media[^{]*\{[\s\S]*?\n\}/g, '')));
    check('CSS: .mkey com touch-action: none; .aitem com pan-y', /\.mkey\s*\{[^}]*touch-action:\s*none/.test(cleanCss) && /\.aitem\s*\{[^}]*touch-action:\s*pan-y/.test(cleanCss));
    // A prateleira rola na horizontal (nowrap + overflow-x) e cada item tem o tamanho próprio: com touch-action: none nenhum dedo
    // sobre um item rola a lista e os itens além da largura não voltam para a face pelo iPad. pan-x deixa o arrasto vertical ao canvas.
    check('CSS: a prateleira rola na horizontal (.shelf-list nowrap + overflow-x: auto) e o .shelf-item deixa o pan-x (não none: o dedo sobre um item rola a lista)', /\.shelf-list\s*\{[^}]*flex-wrap:\s*nowrap/.test(cleanCss) && /\.shelf-list\s*\{[^}]*overflow-x:\s*auto/.test(cleanCss) && /\.shelf-item\s*\{[^}]*touch-action:\s*pan-x/.test(cleanCss) && !/\.shelf-item\s*\{[^}]*touch-action:\s*none/.test(cleanCss) && !/\.shelf-item\s*\{[^}]*touch-action:\s*pan-y/.test(cleanCss));
    check('CSS: o botão de informação e o balão existem (.info-btn, .info-pop), o balão não pega o toque', /\.info-btn\b[^{}]*\{/.test(cleanCss) && /\.info-pop\s*\{[^}]*position:\s*fixed/.test(cleanCss) && /\.info-pop\s*\{[^}]*pointer-events:\s*none/.test(cleanCss));
    check('CSS: o alvo de toque do botão de informação tem ao menos 36 px (a área, mesmo com o ícone pequeno)', /\.info-btn\s*\{[^}]*(width|min-width):\s*(3[6-9]|[4-9]\d)px/.test(cleanCss) && /\.info-btn\s*\{[^}]*(height|min-height):\s*(3[6-9]|[4-9]\d)px/.test(cleanCss));
    check('CSS: nenhum [data-tip]:hover e nenhum color-mix', !/\[data-tip\]/.test(css) && !/color-mix\(/.test(css));
    check('HTML e JS: nenhum data-tip', !/data-tip/.test(html) && !/data-tip/.test(js), [(html.match(/data-tip=/g) || []).length, (js.match(/data-tip/g) || []).length]);
    check('HTML: #btn-sidebar na barra de ferramentas (aria-controls="sidebar", aria-expanded) e o véu #sb-scrim', /id="btn-sidebar"[^>]*aria-controls="sidebar"[^>]*aria-expanded="false"/.test(html) || /id="btn-sidebar"[^>]*aria-expanded="false"[^>]*aria-controls="sidebar"/.test(html));
    check('HTML: o atalho do Desfazer continua dito (aria-keyshortcuts)', /id="btn-undo"[^>]*aria-keyshortcuts="[^"]*Z/.test(html));
    check('HTML: o botão de informação dentro de um <label> não vira parte do nome do interruptor (aria-labelledby aponta para o rótulo)', /id="f-icon-fill"[^>]*aria-labelledby="f-icon-fill-label"/.test(html) && /id="f-icon-fill-label"/.test(html) && /id="f-stat-swap"[^>]*aria-labelledby="f-stat-swap-label"/.test(html) && /id="f-stat-swap-label"/.test(html));
    check('sem marca nos textos novos', !/macOS|SF Pro|SF Symbols|\bApple\b/.test(html + js));

    // ---- JS: os title gerados ficam numa lista fixa (explicação vai para o botão de informação, nome para o aria-label)
    const hCallsWithTitle = [];
    const re = /\bh\('([a-z0-9]+)',\s*\{/g;
    let hit;
    while ((hit = re.exec(js))) {
        let depth = 1, i = re.lastIndex, top = '';
        for (; i < js.length && depth > 0; i++) {
            const c = js[i];
            if (c === '{') depth++;
            else if (c === '}') { depth--; if (depth === 0) break; }
            else if (depth === 1) top += c;
        }
        if (/(?:^|[\s,])title\s*:/.test(top)) hCallsWithTitle.push(hit[1]);
    }
    const assigned = (js.match(/(?:\$\([^)]*\)|\b(?:vis|btn|chip|el|node|label|item|row))\.title\s*=[^=]/g) || []);
    const viaAttr = (js.match(/setAttribute\(\s*'title'/g) || []);
    check('os title gerados: só a <option> de tamanho (2), o iframe do plugin (nome para leitor de tela) e o nome do ícone no seletor', JSON.stringify(hCallsWithTitle.slice().sort()) === JSON.stringify(['button', 'iframe', 'option', 'option']) && assigned.length === 0 && viaAttr.length === 0, { hCallsWithTitle, assigned, viaAttr });

    // ---- botões de informação
    const cat = { groups: [{ id: 'voz', label: 'Voz', icon: 'mic', actions: [
        { id: 'discord:toggle_mute', label: 'Mutar', icon: 'mic', hint: 'Liga e desliga o microfone no Discord.' },
        { id: 'discord:voice_room', label: 'Sala de voz', icon: 'people', kind: 'indicator' },
        { id: 'discord:focus', label: 'Foco', icon: 'eye' }
    ] }] };
    const m = await loadWith({ devices: DEVICES(), catalog: cat });
    m.run('state.collapsed.clear(); renderActions()');
    const infos = () => m.doc.querySelectorAll('.info-btn');
    check('depois do renderAll há ao menos 10 .info-btn (HTML, aparelhos e biblioteca)', infos().length >= 10, infos().length);
    check('todo .info-btn é <button type="button"> com aria-label "Mais informação" e aria-expanded="false"', infos().every((b) => b.tagName === 'BUTTON' && b.getAttribute('type') === 'button' && b.getAttribute('aria-label') === 'Mais informação' && b.getAttribute('aria-expanded') === 'false'), infos().map((b) => [b.tagName, b.getAttribute('aria-label')]));
    check('infoButton(texto) existe e devolve um botão', m.run('typeof infoButton') === 'function' && m.run("infoButton('x').tagName") === 'BUTTON' && m.run("infoButton('x').className.indexOf('info-btn') >= 0"));
    check('o "Pode gerenciar" de cada aparelho ganha o seu botão, fora do <label> (o clique não troca o interruptor)', m.el('sb-devices').querySelectorAll('.info-btn').length === 2 && m.el('sb-devices').querySelectorAll('.info-btn').every((b) => !b.closest('label')));
    check('a ação com dica e o indicador da biblioteca ganham um botão (o indicador diz o que é); a ação simples não', (() => {
        const has = (id) => !!m.actionItem(id).querySelector('.info-btn');
        return has('discord:toggle_mute') && has('discord:voice_room') && !has('discord:focus');
    })());
    check('a etiqueta "info" do indicador ficou sem title', !m.actionItem('discord:voice_room').querySelectorAll('[title]').length);

    const popEl = () => m.doc.querySelector('.info-pop');
    let hint = m.actionItem('discord:toggle_mute').querySelector('.info-btn');
    const openInfoBtnGone = (mm) => mm.run('openInfo') === null;
    m.fire(hint, 'click');
    check('o toque abre o balão .info-pop com o texto e marca aria-expanded="true"', !!popEl() && !popEl().hidden && /Liga e desliga o microfone/.test(popEl().textContent) && hint.getAttribute('aria-expanded') === 'true', popEl() && popEl().textContent);
    check('o toque no botão não arma nem arrasta a ação por baixo', m.state().armed === null && m.run('pdrag') === null);
    m.fire(hint, 'pointerdown', { pointerType: 'touch', button: 0, clientX: 10, clientY: 10, pointerId: 3 });
    check('o dedo que começa no botão não começa o arrasto da ação (pointerdown)', m.run('pdrag') === null);
    m.fireWindow('pointerup', { pointerId: 3, clientX: 10, clientY: 10 });
    m.fire(hint, 'click');
    m.fire(hint, 'click');
    m.fire(hint, 'click');
    check('um segundo toque fecha o balão', popEl().hidden === true && hint.getAttribute('aria-expanded') === 'false');
    // posição: embaixo do botão e dentro da janela (1600 x 1000 no DOM falso); sem espaço embaixo, em cima
    const at = (el, r) => { el._rect = () => ({ left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height }); };
    const openAt = (r) => { m.run('closeInfo()'); at(hint, r); m.fire(hint, 'click'); };
    m.fire(hint, 'click'); at(popEl(), { left: 0, top: 0, width: 200, height: 40 }); m.run('closeInfo()');
    openAt({ left: 300, top: 100, width: 36, height: 36 });
    check('o balão abre embaixo do botão, centrado nele', popEl().hidden === false && popEl().style.left === '218px' && popEl().style.top === '142px', [popEl().style.left, popEl().style.top]);
    openAt({ left: 4, top: 100, width: 36, height: 36 });
    check('na borda esquerda o balão não sai da janela (8 px de folga)', popEl().style.left === '8px', popEl().style.left);
    openAt({ left: 1580, top: 100, width: 36, height: 36 });
    check('na borda direita também não', popEl().style.left === '1392px', popEl().style.left);
    openAt({ left: 300, top: 960, width: 36, height: 36 });
    check('sem espaço embaixo, o balão vai para cima do botão', popEl().style.top === '914px', popEl().style.top);
    openAt({ left: 0, top: 0, width: 0, height: 0 });
    check('(o balão está aberto antes de rolar)', popEl().hidden === false && hint.getAttribute('aria-expanded') === 'true');
    m.fireWindow('scroll', {});
    check('rolar a tela fecha o balão (ele é fixo e o botão andaria)', popEl().hidden === true && hint.getAttribute('aria-expanded') === 'false');
    openAt({ left: 0, top: 0, width: 0, height: 0 });
    m.fireWindow('resize', {});
    check('redimensionar também fecha', popEl().hidden === true && hint.getAttribute('aria-expanded') === 'false');
    m.fire(hint, 'click');
    m.run('renderActions()');   // a lista é refeita por baixo (o botão sai da tela): o balão não fica solto
    check('redesenhar a lista tira o balão do botão que saiu da tela', popEl().hidden === true && openInfoBtnGone(m));
    hint = m.actionItem('discord:toggle_mute').querySelector('.info-btn');
    m.fire(hint, 'click');
    m.key(m.doc.body, 'Escape');
    check('Esc fecha o balão e devolve o foco ao botão', popEl().hidden === true && hint.getAttribute('aria-expanded') === 'false' && m.doc.activeElement === hint);
    m.fire(hint, 'click');
    const other = m.actionItem('discord:voice_room').querySelector('.info-btn');
    m.fire(other, 'click');
    check('abrir outro botão fecha o primeiro (um balão por vez)', hint.getAttribute('aria-expanded') === 'false' && other.getAttribute('aria-expanded') === 'true' && /só mostra estado/.test(popEl().textContent), popEl().textContent);
    m.fire(m.el('stage-title'), 'pointerdown', { pointerType: 'touch', button: 0 });
    check('tocar fora fecha o balão', popEl().hidden === true && other.getAttribute('aria-expanded') === 'false');
    const enter = m.key(hint, 'Enter');
    check('Enter no botão dentro da ação não atribui nem arma a ação (o teclado é do botão)', m.state().armed === null && enter.defaultPrevented === false);
    const hudInfo = m.el('chk-hud').closest('.top-center').querySelector('.info-btn');
    m.fire(hudInfo, 'click');
    check('o balão do HUD diz o que o interruptor faz', !!hudInfo && /HUD/.test(popEl().textContent) && /CPU/.test(popEl().textContent), popEl() && popEl().textContent);
    m.fire(hudInfo, 'click');
    // as explicações de antes (title e data-tip) continuam ditas, só que no balão
    const said = ['Troca automática de perfil', 'GIFs e fotos', 'Tamanho dos textos', 'número grande', 'até 20 MB', 'autorização no Discord', 'abrir o gerenciador e gravar perfis'];
    const slotsText = m.doc.querySelectorAll('.info-slot').map((n) => n.getAttribute('data-info') || '').join(' | ') + ' ' + m.el('sb-devices').textContent + ' ' + js;
    check('as explicações dos antigos data-tip e title estão no balão (nada se perdeu)', said.every((t) => slotsText.indexOf(t) >= 0), said.filter((t) => slotsText.indexOf(t) < 0));

    // chips de estado: o detalhe de cada integração vem do /api/status (sem integração nenhuma, "desconectado")
    const chipsBtn = m.el('status-chips').closest('.sb-foot').querySelector('.info-btn.chips-info');
    m.fire(chipsBtn, 'click');
    check('o botão dos chips diz o estado de cada integração por escrito, uma frase cada (termina em ponto)', /^OBS desconectado\. TeamSpeak desconectado\. /.test(popEl().textContent) && /\.$/.test(popEl().textContent) && !/\) [A-Z]/.test(popEl().textContent), popEl().textContent);
    m.fire(chipsBtn, 'click');
    // plugins: o motivo do estado (antes só no title) abre num botão de informação
    const realFetch = m.sandbox.fetch;
    m.sandbox.fetch = (url, o) => (String(url) === '/api/plugins'
        ? Promise.resolve({ ok: true, status: 200, text: async () => JSON.stringify({ dir: '/p', node: 'v22', plugins: [
            { uuid: 'a.b', name: 'Plugin A', version: '1', author: 'x', status: 'unsupported', reason: 'Só funciona no Windows.', supported: false, actions: [] },
            { uuid: 'c.d', name: 'Plugin B', version: '1', author: 'x', status: 'running', supported: true, actions: [] }] }) })
        : realFetch(url, o));
    await m.run('renderPlugins()'); await m.settle();
    const rowA = m.el('plugin-list').querySelector('[data-uuid="a.b"]'), rowB = m.el('plugin-list').querySelector('[data-uuid="c.d"]');
    m.sandbox.fetch = realFetch;
    check('plugin com motivo ganha o botão com o motivo; sem motivo, não; e o estado não tem title', !!rowA && rowA.querySelectorAll('.info-btn').length === 1 && !!rowB && rowB.querySelectorAll('.info-btn').length === 0 && rowA.querySelectorAll('[title]').length === 0);
    m.fire(rowA.querySelector('.info-btn'), 'click');
    check('e o balão do plugin traz o motivo', /Só funciona no Windows/.test(popEl().textContent), popEl().textContent);
    m.fire(rowA.querySelector('.info-btn'), 'click');

    // as razões dos itens desativados do menu do perfil ficam visíveis (sem title) e o chip do estado tem um botão só
    m.run("selectProfile('default', { switchTablet: false })");
    await m.settle();
    m.fire(m.el('profile-menu-btn'), 'click');
    const reasons = m.el('menu-reasons');
    check('o menu do perfil Principal mostra por escrito por que "Ocultar" e "Excluir" estão desativados', !!reasons && reasons.hidden === false && /Principal não pode ser ocultado/.test(reasons.textContent) && /Principal não pode ser excluído/.test(reasons.textContent), reasons && reasons.textContent);
    m.fire(m.el('profile-menu-btn'), 'click');
    await m.run("selectProfile('jogos', { switchTablet: false })"); await m.settle();
    m.run('resetMenu()');
    check('e o menu de um perfil seu não mostra razão nenhuma', m.state().editingId === 'jogos' && m.el('menu-reasons').hidden === true && m.el('menu-reasons').textContent === '', [m.state().editingId, m.el('menu-reasons').textContent]);
    const chipInfo = m.el('status-chips').closest('.sb-foot').querySelector('.info-btn.chips-info');
    check('os chips de estado têm um único botão que diz o detalhe de cada integração', !!chipInfo && m.el('chip-obs').getAttribute('title') === null);

    // ---- saída da página
    const e = await loadWith({ profiles: { default: PROFILE('default', { rev: 1 }) } });
    await e.run('selectKey(0)');
    e.el('f-title').value = 'Mic 2'; e.fire(e.el('f-title'), 'input');
    check('edição pendente: o POST ainda não saiu (o salvamento espera os 600 ms)', e.server.posts.length === 0 && e.state().dirty === true);
    e.fireWindow('pagehide', {});
    await e.settle();
    check('pagehide com edição pendente grava na hora, sem esperar os 600 ms', e.server.posts.length === 1 && e.server.posts[0].status === 200 && e.server.posts[0].body.keys.find((k) => k.index === 0).title === 'Mic 2', e.server.posts.map((p) => p.status));
    e.el('f-title').value = 'Mic 3'; e.fire(e.el('f-title'), 'input');
    e.doc.hidden = false;
    e.doc._fire(e.doc.body, 'visibilitychange', {});
    await e.settle();
    check('visibilitychange com a página visível não grava', e.server.posts.length === 1 && e.state().dirty === true, e.server.posts.length);
    e.doc.hidden = true;
    e.doc._fire(e.doc.body, 'visibilitychange', {});
    await e.settle();
    check('visibilitychange com document.hidden grava a edição pendente na hora', e.server.posts.length === 2 && e.server.posts[1].body.keys.find((k) => k.index === 0).title === 'Mic 3' && e.state().dirty === false, e.server.posts.length);
    e.fireWindow('pagehide', {});
    e.doc._fire(e.doc.body, 'visibilitychange', {});
    await e.settle();
    check('sem edição pendente, sair da página não grava nada', e.server.posts.length === 2);

    // ---- Property Inspector: só no PC (o socket do Elgato escuta em 127.0.0.1)
    const PLUG = () => ({ default: PROFILE('default', { keys: [{ index: 0, title: 'Plugin', actionId: 'plugin:com.exemplo.acao' }] }) });
    const pc = await loadWith({ profiles: PLUG() });
    pc.win.location.hostname = '192.168.0.50';   // o PC aberto pelo IP da LAN continua sendo o PC (vale a sessão, não o nome do host)
    await pc.run('selectKey(0)');
    pc.advance(200); await pc.settle();
    check('PC (trusted) aberto pelo IP da LAN: o Property Inspector carrega o iframe', pc.el('pi-frame-wrap').querySelectorAll('iframe').length === 1 && pc.el('pi-note').textContent.indexOf('abrem só no computador') < 0, [pc.el('pi-frame-wrap').children.length, pc.el('pi-note').textContent]);
    check('e o PC não recebe a nota de "só no computador"', !/só no computador|127\.0\.0\.1/.test(pc.el('pi-note').textContent));
    const dv = await loadWith({ profiles: PLUG(), session: DEVICE_SESSION });
    dv.win.location.hostname = 'localhost';       // nem o nome "localhost" faz de um aparelho o PC
    await dv.run('selectKey(0)');
    dv.advance(200); await dv.settle();
    check('aparelho com permissão: nenhum iframe do plugin', dv.el('pi-frame-wrap').querySelectorAll('iframe').length === 0 && dv.el('pi-frame-wrap').children.length === 0, dv.el('pi-frame-wrap').children.length);
    check('aparelho: #pi-note aparece com "Os ajustes deste plugin abrem só no computador."', dv.el('pi-note').hidden === false && dv.el('pi-note').textContent === 'Os ajustes deste plugin abrem só no computador.', [dv.el('pi-note').hidden, dv.el('pi-note').textContent]);
    check('aparelho: nem pede /api/plugins/pi (a rota é do PC)', !dv.server.log.some((r) => r.path === '/api/plugins/pi'), dv.server.log.map((r) => r.path));
    check('o texto antigo ("só funciona com o gerenciador aberto no próprio PC") saiu', !/no próprio PC/.test(js));
    check('o manage.js não decide mais por location.hostname', !/location\.hostname/.test(js) && !/\bisLocal\b/.test(js));

    // ---- lateral recolhida (abaixo de 900 px)
    const sb = await loadWith({ devices: DEVICES() });
    const body = sb.doc.body;
    check('a lateral nasce fechada: sem body.sidebar-open e com #btn-sidebar aria-expanded="false"', !body.classList.contains('sidebar-open') && sb.el('btn-sidebar').getAttribute('aria-expanded') === 'false');
    sb.fire(sb.el('btn-sidebar'), 'click');
    check('o botão abre a lateral (body.sidebar-open, aria-expanded="true")', body.classList.contains('sidebar-open') && sb.el('btn-sidebar').getAttribute('aria-expanded') === 'true');
    sb.fire(sb.el('btn-sidebar'), 'click');
    check('e o segundo clique a fecha', !body.classList.contains('sidebar-open') && sb.el('btn-sidebar').getAttribute('aria-expanded') === 'false');
    sb.fire(sb.el('btn-sidebar'), 'click');
    sb.fire(sb.el('sb-scrim'), 'click');
    check('o véu fecha a lateral', !body.classList.contains('sidebar-open'));
    sb.fire(sb.el('btn-sidebar'), 'click');
    sb.key(sb.doc.body, 'Escape');
    check('Esc fecha a lateral e devolve o foco ao botão', !body.classList.contains('sidebar-open') && sb.doc.activeElement === sb.el('btn-sidebar'));
    sb.fire(sb.el('btn-sidebar'), 'click');
    sb.fire(sb.el('sb-profiles').querySelector('[data-profile="jogos"]'), 'click');
    await sb.settle();
    check('escolher um perfil na lateral aberta a fecha e troca o perfil em edição', !body.classList.contains('sidebar-open') && sb.state().editingId === 'jogos', [body.classList.contains('sidebar-open'), sb.state().editingId]);
    sb.fire(sb.el('btn-sidebar'), 'click');
    sb.fire(sb.el('sb-devices').querySelector('[data-device="d1"]'), 'click');
    check('mexer num aparelho (o interruptor, o nome) não fecha a lateral', body.classList.contains('sidebar-open'));
    sb.fire(sb.el('sb-settings').querySelector('.sb-item[data-section]'), 'click');
    check('abrir uma seção de Ajustes fecha a lateral (os Ajustes ficam por cima)', !body.classList.contains('sidebar-open'));

    // ---- folha do inspetor: arrastar a alça para baixo fecha
    const sh = await loadWith({});
    await sh.run('selectKey(0)');
    const handle = sh.el('sheet-handle');
    const insp = sh.el('inspector');
    check('o inspetor tem a alça #sheet-handle (só aparece na folha) e começa visível com a tecla selecionada', !!handle && handle.getAttribute('aria-hidden') === 'true' && insp.hidden === false && sh.state().selected === 0);
    check('com uma tecla selecionada o body leva sheet-open (o palco deixa o vão da folha) e o inspetor não é .is-empty', sh.doc.body.classList.contains('sheet-open') && !insp.classList.contains('is-empty'));
    sh.fire(handle, 'pointerdown', { pointerType: 'touch', button: 0, clientX: 600, clientY: 400, pointerId: 7 });
    sh.fireWindow('pointermove', { pointerId: 7, clientX: 600, clientY: 440 });
    check('arrastando a alça, o inspetor acompanha o dedo para baixo (translateY)', /translateY\(40px\)/.test(insp.style.transform || ''), insp.style.transform);
    sh.fireWindow('pointermove', { pointerId: 7, clientX: 600, clientY: 340 });
    check('e nunca sobe acima do lugar de repouso', /translateY\(0(px)?\)/.test(insp.style.transform || ''), insp.style.transform);
    sh.fireWindow('pointerup', { pointerId: 7, clientX: 600, clientY: 340 });
    check('soltar perto do lugar de origem devolve a folha e mantém a tecla selecionada', sh.state().selected === 0 && insp.hidden === false && !insp.style.transform, [sh.state().selected, insp.style.transform]);
    sh.fire(handle, 'pointerdown', { pointerType: 'touch', button: 0, clientX: 600, clientY: 400, pointerId: 8 });
    sh.fireWindow('pointermove', { pointerId: 8, clientX: 600, clientY: 520 });
    sh.fireWindow('pointerup', { pointerId: 8, clientX: 600, clientY: 520 });
    check('arrastar mais de 80 px para baixo fecha a folha (tira a seleção, como o X)', sh.state().selected === null && insp.hidden === true && !insp.style.transform, [sh.state().selected, insp.hidden, insp.style.transform]);
    check('fechada a folha, o body perde sheet-open (o aparelho volta a ocupar o palco) e o inspetor fica .is-empty', !sh.doc.body.classList.contains('sheet-open') && insp.classList.contains('is-empty'));
    await sh.run('selectKey(1)');
    check('e uma tecla tocada depois abre a folha de novo', sh.state().selected === 1 && insp.hidden === false && sh.doc.body.classList.contains('sheet-open'));
    sh.fire(handle, 'pointerdown', { pointerType: 'touch', button: 0, clientX: 600, clientY: 400, pointerId: 9 });
    sh.fireWindow('pointermove', { pointerId: 9, clientX: 600, clientY: 520 });
    sh.fireWindow('pointercancel', { pointerId: 9 });
    check('um gesto cancelado (pointercancel) devolve a folha sem fechar', sh.state().selected === 1 && insp.hidden === false && !insp.style.transform);
    sh.fireWindow('pointermove', { pointerId: 9, clientX: 600, clientY: 700 });
    check('depois do cancelamento, o movimento solto não arrasta mais nada', !insp.style.transform);
    sh.fire(handle, 'pointerdown', { pointerType: 'touch', button: 0, clientX: 600, clientY: 400, pointerId: 10 });
    sh.fireWindow('pointermove', { pointerId: 11, clientX: 600, clientY: 520 });
    check('o movimento de outro dedo (outro pointerId) não conta', !insp.style.transform);
    sh.fireWindow('pointerup', { pointerId: 10, clientX: 600, clientY: 400 });
    check('o mesmo gesto serve à biblioteca: ela tem a alça #library-handle e fecha ao arrastar', (() => {
        sh.fire(sh.el('btn-add'), 'click');
        const lh = sh.el('library-handle');
        if (!lh || !sh.run('isLibraryOpen()')) return false;
        sh.fire(lh, 'pointerdown', { pointerType: 'touch', button: 0, clientX: 600, clientY: 400, pointerId: 12 });
        sh.fireWindow('pointermove', { pointerId: 12, clientX: 600, clientY: 560 });
        sh.fireWindow('pointerup', { pointerId: 12, clientX: 600, clientY: 560 });
        return !sh.run('isLibraryOpen()');
    })());
    sh.fire(sh.el('btn-close-inspector'), 'click');
    check('biblioteca aberta sem tecla selecionada também deixa o vão (sheet-open); fechada, tira', (() => {
        if (sh.doc.body.classList.contains('sheet-open')) return false;
        sh.fire(sh.el('btn-add'), 'click');
        const opened = sh.doc.body.classList.contains('sheet-open');
        sh.fire(sh.el('btn-close-library'), 'click');
        return opened && !sh.doc.body.classList.contains('sheet-open');
    })());

    // ---- arrastar com o dedo na folha: o navegador não pode tomar o gesto como rolagem da lista (pointercancel desfaria o arrasto)
    {
        const fora = { title: 'Larga', actionId: 'discord:focus', colSpan: 2, uid: 'u-larga' };
        const cat = { groups: [{ id: 'voz', label: 'Voz', icon: 'mic', actions: [{ id: 'discord:toggle_mute', label: 'Mutar', icon: 'mic' }] }] };
        const tm = await loadWith({ catalog: cat, profiles: { default: PROFILE('default', { name: 'Principal', fora: [fora] }) } });
        const moves = tm.doc._listenerOpts.filter((l) => l.type === 'touchmove');
        check('há um touchmove no document registrado com { passive: false } (o Chrome trata o do document como passivo se não disser)', moves.length >= 1 && moves.every((l) => l.opts && l.opts.passive === false), moves.map((l) => l.opts));
        const tmove = (el, init) => tm.fire(el, 'touchmove', Object.assign({ cancelable: true, touches: [{ clientX: 300, clientY: 200 }] }, init || {}));
        tm.run('setLibraryOpen(true)');
        tm.run('state.collapsed.clear(); renderActions()');
        const item = tm.actionItem('discord:toggle_mute');
        check('sem arrasto nenhum, o touchmove não é barrado (a lista da biblioteca rola)', tmove(item).defaultPrevented === false);
        tm.fire(item, 'pointerdown', { pointerType: 'touch', button: 0, clientX: 40, clientY: 600, pointerId: 31 });
        check('dedo apoiado antes dos 250 ms: o touchmove ainda é rolagem (não é barrado)', tm.run('pdrag') !== null && tm.run('pdrag.active') === false && tmove(item).defaultPrevented === false);
        tm.advance(260);
        check('segurou 250 ms: o arrasto da ação começou', tm.run('pdrag.active') === true && !!tm.ghost());
        check('arrastando a ação com o dedo, o touchmove é barrado (a lista #action-groups não rouba o gesto vertical para cima)', tmove(item).defaultPrevented === true);
        check('um touchmove que o navegador não deixa cancelar não é cancelado (sem aviso no console)', tmove(item, { cancelable: false }).defaultPrevented === false);
        const dest = tm.cellPoint(7);
        tm.fireWindow('pointermove', { pointerId: 31, clientX: dest.x, clientY: dest.y });
        tm.fireWindow('pointerup', { pointerId: 31, clientX: dest.x, clientY: dest.y });
        check('e soltar na célula atribui a ação (o gesto chegou inteiro à tecla)', (tm.profile().keys || []).some((k) => k && k.index === 7 && k.actionId === 'discord:toggle_mute'));
        check('acabado o arrasto, o touchmove volta a ser livre', tm.run('pdrag') === null && tmove(item).defaultPrevented === false);
        // cancelado pelo navegador de qualquer jeito: também volta a ser livre
        tm.fire(item, 'pointerdown', { pointerType: 'touch', button: 0, clientX: 40, clientY: 600, pointerId: 32 });
        tm.advance(260);
        tm.fireWindow('pointercancel', { pointerId: 32 });
        check('depois de um pointercancel o touchmove volta a ser livre', tmove(item).defaultPrevented === false);
        // item da prateleira: o mesmo
        const shelfEl = () => tm.el('shelf').querySelectorAll('.shelf-item')[0];
        tm.fire(shelfEl(), 'pointerdown', { pointerType: 'touch', button: 0, clientX: 5, clientY: 5, pointerId: 33 });
        check('item da prateleira com o dedo apoiado antes dos 250 ms: touchmove livre', tmove(shelfEl()).defaultPrevented === false);
        tm.advance(260);
        check('item da prateleira segurado por 250 ms: o touchmove é barrado (nem a lista horizontal nem a página tomam o gesto)', tm.run('pdrag.active') === true && tmove(shelfEl()).defaultPrevented === true);
        tm.fireWindow('pointerup', { pointerId: 33, clientX: 5, clientY: 5 });
        // tecla do aparelho
        tm.fire(tm.node(0), 'pointerdown', { pointerType: 'touch', button: 0, clientX: 5, clientY: 5, pointerId: 34 });
        tm.advance(260);
        check('tecla do aparelho segurada por 250 ms: o touchmove é barrado', tm.run('pdrag.active') === true && tmove(tm.node(0)).defaultPrevented === true);
        tm.fireWindow('pointerup', { pointerId: 34, clientX: 5, clientY: 5 });
        // mouse: o touchmove não existe, e não deve haver efeito sobre ele
        tm.fire(item, 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 40, clientY: 600, pointerId: 35 });
        tm.fireWindow('pointermove', { pointerId: 35, clientX: 200, clientY: 400 });
        check('arrasto com o mouse não depende do touchmove (continua funcionando)', tm.run('pdrag.active') === true);
        tm.fireWindow('pointerup', { pointerId: 35, clientX: 200, clientY: 400 });
    }
});

// ============================================================ 10. faces no editor
section('10 faces', async () => {
    const { DEFAULT_FACES } = require('../../src/faceDefaults');
    const L = require('../../web/layout.js');
    const clone = (o) => JSON.parse(JSON.stringify(o));
    const FACES = () => Object.fromEntries(['mesa', 'tocando', 'sistema'].map((id) => [id, Object.assign(clone(DEFAULT_FACES[id]), { overridden: false })]));
    const CATALOG = { groups: [
        { id: 'discord', label: 'Discord', icon: 'discord', actions: [
            { id: 'discord:toggle_mute', label: 'Mutar microfone', icon: 'mic', kind: 'action' }, { id: 'discord:ptt', label: 'Falar', icon: 'mic', kind: 'action' },
            { id: 'discord:toggle_deafen', label: 'Ensurdecer', icon: 'mic', kind: 'action' }, { id: 'discord:focus', label: 'Abrir o Discord', icon: 'mic', kind: 'action' }] },
        { id: 'player', label: 'Player', icon: 'grid', actions: [
            { id: 'player:now_playing', label: 'Tocando agora', icon: 'grid', kind: 'indicator' }, { id: 'player:prev', label: 'Anterior', icon: 'grid', kind: 'action' }, { id: 'clock:big', label: 'Hora', icon: 'grid', kind: 'indicator' }] },
        { id: 'plugin:com.x', label: 'Plugin X', icon: 'grid', plugin: true, actions: [{ id: 'plugin:com.x.a', label: 'Ação do plugin', icon: 'grid', kind: 'action', plugin: 'com.x' }] }
    ] };
    const LIVE = (pagina) => ({ caps: ['layout', 'faces'], viewport: { w: 1024, h: 768, safe: [0, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina });
    const DEVS = () => ([
        { id: 'd1', name: 'Tablet da mesa', ip: '192.168.0.10', online: true, lastSeenAt: 1, gerenciar: false, live: LIVE({ tipo: 'face', id: 'tocando' }) },
        { id: 'd2', name: 'Celular', ip: '192.168.0.11', online: true, lastSeenAt: 1, gerenciar: false, live: LIVE({ tipo: 'face', id: 'tocando' }) },
        { id: 'd3', name: 'Tablet velho', ip: '192.168.0.12', online: false, lastSeenAt: 1, gerenciar: false, live: LIVE({ tipo: 'face', id: 'sistema' }) }
    ]);
    const load = (extra) => loadWith(Object.assign({ faces: FACES(), catalog: CATALOG, frame: true, devices: DEVS() }, extra || {}));
    const keyOf = (m, i) => (m.editingDoc().keys || []).find((k) => k && k.index === i) || null;
    const facePosts = (m) => m.server.posts.filter((x) => x.kind === 'face');
    const save = async (m) => { m.advance(700); await m.settle(); };
    const sendDoc = async (m) => { m.advance(10); await m.settle(); };
    const faceLayoutMsg = (doc, id, w, h) => {
        const res = L.calcular(Object.assign({}, doc, { tipo: 'face' }), { w, h, safe: [0, 0, 0, 0] }, { pele: 'v2' });
        const g = res.grade;
        const porId = {};
        for (const k of Object.keys(res.porId)) { const b = res.porId[k]; porId[k] = { c: b.c, r: b.r, w: b.w, h: b.h, x: b.x, y: b.y, larg: b.larg, alt: b.alt, pagina: b.pagina }; }
        return { res, msg: { matdeckPreview: 1, type: 'layout', tipo: 'face', id, classe: res.classe, vp: { w, h, safe: { t: 0, r: 0, b: 0, l: 0 } },
            grade: { cols: g.cols, rows: g.rows, cw: g.cw, ch: g.ch, gap: g.gap, ox: g.ox, oy: g.oy }, paginas: res.paginas.map((pg) => ({ alvos: pg.alvos, blocos: pg.blocos.map((b) => b.id) })), porId, avisos: [] } };
    };

    // ---- a lateral
    const m = await load();
    const list = () => m.el('sb-faces-list').children;
    check('o boot lê as faces (GET /api/faces) e a lateral as mostra: #sb-faces sem hidden', m.server.log.some((e) => e.method === 'GET' && e.path === '/api/faces') && !m.el('sb-faces').hidden, m.server.log.map((e) => e.path));
    check('as três faces aparecem na lateral, na ordem mesa, tocando, sistema, com o nome de cada uma',
        list().map((n) => n.dataset.face).join() === 'mesa,tocando,sistema' && list().map((n) => n.querySelector('.sb-name').textContent).join() === 'Mesa,Tocando,Sistema', list().map((n) => n.dataset.face));
    const meta = (i) => list()[i].querySelector('.sb-dev-meta').textContent;
    check('subtítulo: "N blocos" sem aparelho na face; "● no X e Y" com os aparelhos em linha (o desligado não conta)', meta(0) === '7 blocos' && meta(1) === '● no Tablet da mesa e Celular' && meta(2) === '6 blocos', [meta(0), meta(1), meta(2)]);
    check('nenhuma face está marcada antes de escolher uma', list().every((n) => n.getAttribute('aria-current') === null) && m.state().docKind === 'profile');
    check('state.faces é um mapa id curto → documento, com o id interno face:<id>', Object.keys(m.state().faces).join() === 'mesa,tocando,sistema' && m.state().faces.tocando.id === 'face:tocando' && m.state().faces.tocando.rows === 5, Object.keys(m.state().faces));
    const noFaces = await loadWith({});
    check('sem faces no servidor (resposta vazia), o grupo continua escondido', noFaces.el('sb-faces').hidden === true);
    const dev = await load({ session: DEVICE_SESSION });
    check('o gerenciador de um aparelho com permissão também mostra as faces', !dev.el('sb-faces').hidden && dev.el('sb-faces-list').children.length === 3);

    // ---- escolher uma face: canvas, título, resumo e o deck
    m.deckSays(READY);
    await m.run("selectFace('tocando')"); await sendDoc(m);
    const st = m.state();
    check('selectFace(tocando): editingId face:tocando, docKind face, e o editingProfile() é o mesmo objeto do editingDoc()',
        st.editingId === 'face:tocando' && st.docKind === 'face' && m.run('editingDoc() === editingProfile()') === true && m.editingDoc().name === 'Tocando' && m.editingDoc().id === 'face:tocando', [st.editingId, st.docKind]);
    const sent = m.posted();
    const lf = sent.filter((x) => x.type === 'server' && x.msg && x.msg.event === 'loadFace').pop();
    check('selectFace(tocando) posta ao iframe um server com event loadFace, id tocando e profile face:tocando (35 teclas, papel e larga)',
        !!lf && lf.msg.id === 'tocando' && lf.msg.profile === 'face:tocando' && lf.msg.rows === 5 && lf.msg.cols === 7 && lf.msg.keys.length === 35 && lf.msg.papel.fundo === 'capa' && lf.msg.larga && lf.msg.larga.cols === 8 && !('overridden' in lf.msg), lf && Object.keys(lf.msg));
    check('o iframe não recebe loadProfile com o id da face', !sent.some((x) => x.type === 'server' && x.msg && x.msg.event === 'loadProfile' && /face/.test(String(x.msg.id))));
    const pg = sent.filter((x) => x.type === 'page').pop();
    check('e a face vai à mostra no deck: page { tipo: face, id: tocando } depois da loadFace', !!pg && pg.tipo === 'face' && pg.id === 'tocando' && sent.indexOf(pg) > sent.indexOf(lf), pg);
    check('a lateral marca a Tocando (aria-current), o título e o resumo são os dela, e a face não tem HUD nem pílula de ativo',
        list()[1].getAttribute('aria-current') === 'page' && list()[0].getAttribute('aria-current') === null && m.el('stage-title').textContent === 'Tocando' && m.el('stage-summary').textContent === '5×7 · 8 blocos · face · ● ao vivo no Tablet da mesa e Celular'
        && m.el('stage-active-pill').hidden === true && m.el('chk-hud').closest('.switch').hidden === true && m.el('stage-readonly').hidden === true, [m.el('stage-summary').textContent]);
    check('o cabeçalho da grade e a dica falam de face, não de perfil', /face/i.test(m.el('device-grid').getAttribute('aria-label')) && /face/i.test(m.el('stage-hint').textContent) && /face/.test(m.el('profile-btn-meta').textContent), [m.el('device-grid').getAttribute('aria-label'), m.el('profile-btn-meta').textContent]);

    // ---- a camada de alvos se alinha com a face (e só com ela)
    const { msg: tocLayout, res: tocRes } = faceLayoutMsg(m.editingDoc(), 'tocando', 1024, 768);
    check('o layout do motor para a Tocando é 5×7 no tablet deitado', tocRes.classe === 'tablet-deitado' && tocRes.grade.cols === 7 && tocRes.grade.rows === 5, tocRes.grade);
    m.deckSays(Object.assign({}, tocLayout, { tipo: undefined, id: undefined }));
    check('um layout do Perfil (sem tipo) com a mesma grade 5×7 não liga a camada de alvos da face', !m.el('device-wrap').classList.contains('has-deck'));
    m.deckSays(Object.assign({}, tocLayout, { id: 'mesa' }));
    check('um layout de outra face (id mesa) também não', !m.el('device-wrap').classList.contains('has-deck'));
    m.deckSays(tocLayout);
    check('o layout da própria face liga a camada: .has-deck e state.canvas.layout com tipo e id', m.el('device-wrap').classList.contains('has-deck') && m.state().canvas.layout.tipo === 'face' && m.state().canvas.layout.id === 'tocando', m.state().canvas.layout);
    let worst = 0, aligned = 0;
    for (const node of m.nodes()) {
        const key = keyOf(m, Number(node.dataset.index));
        const b = key && key.uid ? tocRes.porId[key.uid] : null;
        const cells = cellsOf(node);
        if (!b || !cells) continue;
        aligned++;
        worst = Math.max(worst, Math.abs(cells.c - b.c), Math.abs(cells.r - b.r), Math.abs(cells.w - b.w), Math.abs(cells.h - b.h));
    }
    check('cada alvo cai na célula e no tamanho do bloco que o deck desenhou (8 blocos da Tocando)', aligned === 8 && worst === 0, [aligned, worst]);

    // ---- mover um bloco: POST em /api/faces/tocando com baseRev
    const plan = await m.run('moveKey(28, 31)');
    await save(m);
    const post1 = facePosts(m)[0];
    check('mover o Anterior para o lugar da Próxima troca os dois (com o uid que viaja)', plan.ok === true && keyOf(m, 31).uid === 'prev' && keyOf(m, 28).uid === 'next', plan && plan.reason);
    check('mover um bloco gera POST em /api/faces/tocando com baseRev 0, id curto e sem o que é só leitura',
        !!post1 && post1.id === 'tocando' && post1.status === 200 && post1.body.baseRev === 0 && post1.body.id === 'tocando' && !('overridden' in post1.body) && post1.body.keys.length === 35, post1 && Object.keys(post1.body));
    check('o corpo leva o que o gerenciador não edita (papel, larga) e os uid dos blocos', post1.body.papel.fundo === 'capa' && post1.body.larga.rows === 5 && post1.body.larga.cols === 8 && post1.body.keys[31].uid === 'prev' && post1.body.keys[28].uid === 'next', post1.body.papel);
    check('nada foi gravado como perfil (nenhum POST em /api/presets) e o log tem o POST certo', m.server.posts.every((x) => x.kind === 'face') && m.server.log.some((e) => e.method === 'POST' && e.path === '/api/faces/tocando') && !m.server.log.some((e) => e.method === 'POST' && /\/api\/presets/.test(e.path)), m.server.log.filter((e) => e.method === 'POST'));
    check('o rev do servidor é adotado (1) e a face passa a ser sobrescrita', m.editingDoc().rev === 1 && m.editingDoc().overridden === true && m.el('save-state').dataset.state === 'saved', [m.editingDoc().rev, m.editingDoc().overridden]);
    check('o Desfazer da face tem o passo, com pilha própria (face:tocando)', m.el('btn-undo').disabled === false && m.state().undo.get('face:tocando').length === 1 && !m.state().undo.has('default'));
    check('o iframe recebe a face editada (loadFace nova com o Anterior no 31)', (() => { const l = m.posted().filter((x) => x.type === 'server' && x.msg && x.msg.event === 'loadFace').pop(); return l && l.msg.keys[31].uid === 'prev'; })());

    // ---- 409 numa face: aviso persistente, edição local fica
    m.server.faces.tocando.rev = 5;
    await m.run('moveKey(31, 28)');
    await save(m);
    const post2 = facePosts(m)[1];
    check('com o servidor adiantado o POST da face dá 409', !!post2 && post2.status === 409 && post2.body.baseRev === 1, post2 && post2.status);
    check('state.conflicts tem a chave face:tocando (a de nenhum perfil) e o salvamento fica suspenso', m.state().conflicts.has('face:tocando') && m.state().conflicts.size === 1 && m.state().conflicts.get('face:tocando').rev === 5 && m.el('save-state').dataset.state === 'conflict', [...m.state().conflicts.keys()]);
    const warn = m.toasts.filter((t) => t.duration === 0 && t.type === 'warning' && /Tocando/.test(t.msg)).pop();
    check('o aviso persistente aparece, fala da face e oferece "Usar a do servidor"', !!warn && !warn.dismissed && !!warn.action && /servidor/.test(warn.action.label), m.toasts.map((t) => t.msg));
    check('a edição local fica (o Anterior de volta no 28)', keyOf(m, 28).uid === 'prev' && m.editingDoc().rev === 1);
    const n409 = facePosts(m).length;
    m.advance(2000); await m.settle();
    check('suspenso: nenhum POST novo até o dono decidir', facePosts(m).length === n409);
    m.fire(m.el('save-state'), 'click', {}); await m.settle();
    const post3 = facePosts(m)[2];
    check('"Mudou em outro lugar" grava a versão local por cima com o rev do servidor (baseRev 5) e limpa o conflito',
        !!post3 && post3.status === 200 && post3.body.baseRev === 5 && !m.state().conflicts.has('face:tocando') && warn.dismissed === true && m.editingDoc().rev === 6, post3 && [post3.status, post3.body.baseRev]);

    // ---- "Usar a do servidor"
    const w2 = await load();
    w2.deckSays(READY);
    await w2.run("selectFace('tocando')"); await sendDoc(w2);
    await w2.run('moveKey(28, 31)'); await save(w2);
    w2.server.faces.tocando.rev = 9;
    await w2.run('moveKey(31, 28)'); await save(w2);
    const warn2 = w2.toasts.filter((t) => t.duration === 0 && /Tocando/.test(t.msg)).pop();
    check('segundo cenário: 409 na Tocando', w2.state().conflicts.has('face:tocando') && !!warn2);
    await warn2.action.run(); await w2.settle();
    check('"Usar a do servidor" lê GET /api/faces/tocando, troca o documento, limpa o conflito e o aviso, e zera o Desfazer da face',
        w2.server.log.some((e) => e.method === 'GET' && e.path === '/api/faces/tocando') && !w2.state().conflicts.has('face:tocando') && warn2.dismissed === true && w2.editingDoc().rev === 9 && keyOf(w2, 31).uid === 'prev'
        && !w2.state().undo.has('face:tocando') && w2.el('btn-undo').disabled === true && w2.state().faces.tocando === w2.editingDoc(), [w2.editingDoc().rev, keyOf(w2, 31) && keyOf(w2, 31).uid]);

    // ---- uid adotado da resposta
    const u = await load();
    u.deckSays(READY);
    await u.run("selectFace('mesa')"); await sendDoc(u);
    u.server.afterFacePost = (doc) => { doc.keys[5].uid = 'b1a2b3c4'; return doc; };
    await u.run('clearKey(5)');
    check('limpar o bloco descarta o uid (a tecla volta a ser vazia)', keyOf(u, 5).uid === undefined && !keyOf(u, 5).actionId);
    await u.run("assignAction(5, { id: 'discord:ptt', label: 'Falar', icon: 'mic', kind: 'action' })");
    check('o bloco novo nasce sem uid (quem dá é o servidor)', keyOf(u, 5).actionId === 'discord:ptt' && keyOf(u, 5).uid === undefined);
    await save(u);
    check('depois do 200, o uid que o servidor deu à tecla 5 passa a ser o da tecla local (e o dos outros blocos não muda)', keyOf(u, 5).uid === 'b1a2b3c4' && keyOf(u, 4).uid === 'mic' && keyOf(u, 0).uid === 'hora' && facePosts(u)[0].body.keys[5].uid === undefined, keyOf(u, 5));
    check('o uid adotado não conta como edição nova (nenhum POST a mais)', (await save(u), facePosts(u).length === 1));
    // a tecla mudou enquanto o POST estava no ar: o uid do outro bloco não é posto nela
    const race = await load();
    race.deckSays(READY);
    await race.run("selectFace('mesa')"); await sendDoc(race);
    race.server.afterFacePost = (doc) => { doc.keys[5].uid = 'b1a2b3c4'; return doc; };
    await race.run('clearKey(5)');
    await race.run("assignAction(5, { id: 'discord:ptt', label: 'Falar', icon: 'mic', kind: 'action' })");
    const gate = race.server.hold('/api/faces/mesa');
    race.advance(700); await race.settle();
    await race.run("assignAction(5, { id: 'discord:toggle_deafen', label: 'Ensurdecer', icon: 'mic', kind: 'action' })");
    gate.release(); await race.settle();
    check('se a tecla trocou de ação durante o POST, o uid da resposta não é copiado para ela', keyOf(race, 5).actionId === 'discord:toggle_deafen' && keyOf(race, 5).uid === undefined, keyOf(race, 5));

    // ---- o bloco novo ainda sem uid aparece na prévia na hora (uid provisório só na mensagem ao deck)
    const lastLoadFace = (mm) => mm.posted().filter((x) => x.type === 'server' && x.msg && x.msg.event === 'loadFace').pop();
    const previewBlocks = (mm) => { const lfm = lastLoadFace(mm); return lfm ? L.faceDeDoc(lfm.msg).blocos : []; };
    const fresh = await load();
    fresh.deckSays(READY);
    await fresh.run("selectFace('mesa')"); await sendDoc(fresh);
    const before = previewBlocks(fresh).length;
    await fresh.run('clearKey(5)'); await sendDoc(fresh);
    await fresh.run("assignAction(5, { id: 'discord:ptt', label: 'Falar', icon: 'mic', kind: 'action' })"); await sendDoc(fresh);
    check('a Mesa tem 7 blocos na prévia antes de soltar o novo', before === 7, before);
    check('o bloco novo (ação solta numa célula vazia, sem uid) já está nos blocos que o deck desenha, sem esperar o servidor',
        previewBlocks(fresh).length === 7 && previewBlocks(fresh).some((b) => b.base[0] === 5 && b.base[1] === 0), previewBlocks(fresh).map((b) => [b.id, b.base]));
    const provisional = lastLoadFace(fresh).msg.keys.find((k) => k && k.index === 5);
    check('o uid provisório é válido no motor e fora da forma k<n>, e não colide com o de outro bloco',
        typeof provisional.uid === 'string' && L.blockIds([provisional])[0] === provisional.uid && !/^k[0-9]+$/.test(provisional.uid) && lastLoadFace(fresh).msg.keys.filter((k) => k && k.uid === provisional.uid).length === 1, provisional);
    check('o uid provisório vive só na mensagem à prévia: a tecla do documento continua sem uid e o POST não o leva',
        keyOf(fresh, 5).uid === undefined && fresh.state().faces.mesa.keys.every((k) => !k || k.uid !== provisional.uid), keyOf(fresh, 5));
    fresh.advance(700); await fresh.settle();
    check('o POST da face segue sem o uid provisório', facePosts(fresh).length === 1 && facePosts(fresh)[0].body.keys[5].uid === undefined && !JSON.stringify(facePosts(fresh)[0].body).includes(provisional.uid), facePosts(fresh)[0] && facePosts(fresh)[0].body.keys[5]);
    // salvamento suspenso por conflito (409): o bloco continua na prévia, enquanto o dono decide
    const susp = await load();
    susp.deckSays(READY);
    await susp.run("selectFace('mesa')"); await sendDoc(susp);
    susp.server.faces.mesa.rev = 7;
    await susp.run('clearKey(5)'); await save(susp);
    check('cenário do conflito: o POST deu 409 e o salvamento está suspenso', susp.state().conflicts.has('face:mesa') && facePosts(susp).length === 1 && facePosts(susp)[0].status === 409, facePosts(susp).map((x) => x.status));
    await susp.run("assignAction(5, { id: 'discord:ptt', label: 'Falar', icon: 'mic', kind: 'action' })"); await sendDoc(susp);
    check('com o salvamento suspenso (409), o bloco novo continua aparecendo na prévia', facePosts(susp).length === 1 && previewBlocks(susp).some((b) => b.base[0] === 5 && b.base[1] === 0) && keyOf(susp, 5).uid === undefined, previewBlocks(susp).map((b) => b.id));
    // o 200 traz o uid de verdade: a prévia passa a usá-lo e o provisório some
    const adopt = await load();
    adopt.deckSays(READY);
    await adopt.run("selectFace('mesa')"); await sendDoc(adopt);
    adopt.server.afterFacePost = (doc) => { doc.keys[5].uid = 'b1a2b3c4'; return doc; };
    await adopt.run('clearKey(5)');
    await adopt.run("assignAction(5, { id: 'discord:ptt', label: 'Falar', icon: 'mic', kind: 'action' })"); await sendDoc(adopt);
    await save(adopt); await sendDoc(adopt);
    check('depois do 200, a prévia troca o uid provisório pelo que o servidor deu (um bloco só, sem repetir)',
        keyOf(adopt, 5).uid === 'b1a2b3c4' && previewBlocks(adopt).filter((b) => b.base[0] === 5 && b.base[1] === 0).map((b) => b.id).join() === 'b1a2b3c4' && previewBlocks(adopt).length === 7, previewBlocks(adopt).map((b) => b.id));
    // um perfil não muda: o recuo k<index> continua valendo e nenhum uid provisório é posto
    const prof = await load();
    prof.deckSays(READY);
    await prof.run("selectProfile('jogos')"); await sendDoc(prof);
    const lp = prof.posted().filter((x) => x.type === 'server' && x.msg && x.msg.event === 'loadProfile').pop();
    check('no perfil, a mensagem à prévia não ganha uid provisório', !!lp && lp.msg.keys.every((k) => !k || !k.uid || !/^novo/.test(k.uid)) && JSON.stringify(lp.msg).indexOf('"uid":"novo') < 0);

    // ---- biblioteca
    const lib = await load();
    await lib.run("selectFace('mesa')"); await lib.settle();
    const item = (id) => lib.actionItem(id);
    const pluginGroup = () => lib.el('action-groups').children.find((g) => g.dataset.plugin === '1');
    check('biblioteca na face: o grupo de plugins não aparece (nem a ação dele)', !pluginGroup() && !item('plugin:com.x.a') && !!item('discord:ptt'), !!pluginGroup());
    check('o .aitem de discord:toggle_mute na Mesa padrão tem is-on-face, com o texto "já está na face"', item('discord:toggle_mute').classList.contains('is-on-face') && /já está na face/.test(item('discord:toggle_mute').textContent) && item('discord:toggle_mute').querySelector('.aitem-onface').hidden === false);
    check('o que a face não tem (discord:focus) não leva a marca', !item('discord:focus').classList.contains('is-on-face') && item('discord:focus').querySelector('.aitem-onface').hidden === true);
    check('as outras ações da Mesa também (ptt, deafen, now_playing, hora)', ['discord:ptt', 'discord:toggle_deafen', 'player:now_playing', 'clock:big'].every((id) => item(id).classList.contains('is-on-face')) && !item('player:prev').classList.contains('is-on-face'));
    await lib.run('clearKey(4)'); await lib.settle();
    check('tirar o bloco da face tira a marca da biblioteca', !item('discord:toggle_mute').classList.contains('is-on-face') && item('discord:ptt').classList.contains('is-on-face'));
    await lib.run("selectFace('tocando')"); await lib.settle();
    check('na Tocando, o "agora" de capa e de faixa conta como o mesmo tipo da ação, e o Anterior também está lá', item('player:now_playing').classList.contains('is-on-face') && item('player:prev').classList.contains('is-on-face') && !item('discord:toggle_mute').classList.contains('is-on-face'));
    await lib.run("selectProfile('jogos')"); await lib.settle();
    check('no perfil, o grupo de plugins volta e nada leva a marca (mesmo discord:toggle_mute, que o Jogos tem)', !!pluginGroup() && !!item('plugin:com.x.a') && lib.el('action-groups').querySelectorAll('.aitem').every((n) => !n.classList.contains('is-on-face')));
    await lib.run("selectFace('sistema')"); await lib.settle();
    check('de volta a uma face, os plugins somem de novo', !pluginGroup() && !item('plugin:com.x.a'));
    lib.el('action-search').value = 'plugin'; lib.fire(lib.el('action-search'), 'input', {}); await lib.settle();
    check('buscar "plugin" na face não traz o grupo de volta', !pluginGroup() && !item('plugin:com.x.a'));

    // ---- restaurar o padrão da face
    const rs = await load();
    rs.deckSays(READY);
    await rs.run("selectFace('mesa')"); await sendDoc(rs);
    await rs.run('resetMenu()');
    const visible = (id) => rs.el(id).hidden !== true;
    check('menu de uma face padrão: sem Novo/Duplicar/Renomear/Ocultar/Excluir e sem "Restaurar" (ainda é o padrão)', !visible('menu-rename') && !visible('menu-delete') && !visible('menu-visibility') && !visible('menu-restore-layout') && rs.doc.querySelector('[data-act="duplicate"]').hidden === true);
    await rs.run('moveKey(4, 5)'); await save(rs);
    await rs.run('resetMenu()');
    check('depois de gravar, "Restaurar o padrão da face" aparece', visible('menu-restore-layout') && /padrão da face/i.test(rs.el('menu-restore-layout').textContent), rs.el('menu-restore-layout').textContent);
    rs.fire(rs.el('menu-restore-layout'), 'click', {});
    check('o clique pede confirmação, com o nome da face', rs.el('menu-confirm').hidden !== true && /Mesa/.test(rs.el('menu-confirm-text').textContent) && /padrão/.test(rs.el('menu-confirm-text').textContent), rs.el('menu-confirm-text').textContent);
    rs.fire(rs.el('menu-confirm-ok'), 'click', {}); await rs.settle();
    check('confirmar chama DELETE /api/faces/mesa e adota a resposta: o padrão de volta, o rev da lápide e continua na Mesa',
        rs.server.log.some((e) => e.method === 'DELETE' && e.path === '/api/faces/mesa') && rs.state().editingId === 'face:mesa' && keyOf(rs, 4).uid === 'mic' && keyOf(rs, 5).uid === 'surdo' && rs.editingDoc().rev === 2 && rs.editingDoc().overridden === false && rs.state().faces.mesa === rs.editingDoc(), [rs.editingDoc().rev, keyOf(rs, 4)]);
    check('a restauração zera o Desfazer da face, o conflito e o aviso de salvamento, e mostra o resultado', !rs.state().undo.has('face:mesa') && rs.state().conflicts.size === 0 && rs.state().dirty === false && rs.toasts.some((t) => t.type === 'success' && /padrão/i.test(t.msg) && /Mesa/.test(t.msg)), rs.toasts.map((t) => t.msg));
    const nP = facePosts(rs).length;
    rs.advance(2000); await rs.settle();
    check('e nada é gravado de novo depois (o padrão restaurado não vira edição)', facePosts(rs).length === nP && rs.state().dirty === false);

    // ---- trocar de documento e as mensagens do servidor
    const sw = await load();
    sw.deckSays(READY);
    await sw.run("selectFace('tocando')"); await sendDoc(sw);
    await sw.run('moveKey(28, 31)');
    await sw.run("selectProfile('jogos')"); await sw.settle(); await sendDoc(sw);
    check('trocar da face para um perfil grava a edição pendente da face antes (POST em /api/faces/tocando)', facePosts(sw).length === 1 && facePosts(sw)[0].body.keys[31].uid === 'prev' && sw.state().editingId === 'jogos' && sw.state().docKind === 'profile', facePosts(sw).length);
    const back = sw.posted().filter((x) => x.type === 'page').pop();
    check('o deck volta ao Perfil: page sem tipo (n 0) e o loadProfile do perfil', !!back && back.tipo === undefined && back.n === 0 && sw.posted().filter((x) => x.type === 'server' && x.msg && x.msg.event === 'loadProfile').pop().msg.id === 'jogos', back);
    const nPost = sw.server.posts.length;
    await sw.run('moveKey(0, 2)'); await save(sw);
    check('depois, o perfil grava em /api/presets como sempre (sem kind) e o POST do perfil leva baseRev do perfil', sw.server.posts.length === nPost + 1 && sw.server.posts[nPost].kind === undefined && sw.server.posts[nPost].id === 'jogos', sw.server.posts.slice(nPost));
    await sw.run("selectFace('sistema')"); await sw.settle();
    await sw.run(`handleServerMessage(${JSON.stringify({ event: 'profileList', current: 'default', profiles: [{ id: 'default', name: 'Principal' }, { id: 'jogos', name: 'Jogos' }] })})`);
    sw.advance(1000); await sw.settle();
    check('um profileList (recarga dos perfis) não tira o dono da face', sw.state().editingId === 'face:sistema' && sw.state().docKind === 'face');
    await sw.run(`handleServerMessage(${JSON.stringify({ event: 'loadProfile', id: 'default', name: 'Principal', rows: 3, cols: 5, keys: [] })})`); await sw.settle();
    check('um loadProfile (o tablet trocou de perfil) atualiza o ativo mas não tira o dono da face', sw.state().editingId === 'face:sistema' && sw.state().current === 'default');

    // ---- a prateleira "Fora da face" numa face, e o resto da edição
    const foraTitles = (mm) => (mm.editingDoc().fora || []).map((x) => x.title).join();
    const sh = await load();
    sh.deckSays(READY);
    await sh.run("selectFace('mesa')"); await sendDoc(sh);
    await sh.run("editingDoc().fora = [{ title: 'Guardado', actionId: 'discord:focus' }]; renderAll()"); await sh.settle();
    check('a prateleira aparece na face com o item', sh.el('shelf').hidden !== true && sh.el('shelf-list').querySelectorAll('.shelf-item').length === 1);
    await sh.run('markDirty()'); await save(sh);
    check('e o POST da face leva o fora (o servidor valida)', facePosts(sh).length === 1 && Array.isArray(facePosts(sh)[0].body.fora) && facePosts(sh)[0].body.fora[0].actionId === 'discord:focus');
    await sh.run('moveKey(4, 5)'); await save(sh);
    check('mover na Mesa troca o microfone e o surdo e grava (2o POST da face)', keyOf(sh, 5).uid === 'mic' && keyOf(sh, 4).uid === 'surdo' && facePosts(sh).length === 2 && sh.el('btn-undo').disabled === false, [keyOf(sh, 5).uid, facePosts(sh).length]);
    check('o Desfazer funciona numa face: volta os dois blocos e a prateleira, grava pelo mesmo caminho e a pilha é da face',
        sh.run('undo()') === true && keyOf(sh, 4).uid === 'mic' && keyOf(sh, 5).uid === 'surdo' && foraTitles(sh) === 'Guardado' && (await save(sh), facePosts(sh).length === 3) && facePosts(sh)[2].body.keys[4].uid === 'mic' && !sh.state().undo.has('default'), [keyOf(sh, 4).uid, facePosts(sh).length]);
    const g = await load();
    await g.run("selectFace('mesa')"); await g.settle();
    g.el('sel-rows').value = '5'; g.fire(g.el('sel-rows'), 'change', {}); await save(g);
    check('a grade da face muda como a do perfil e o POST leva as 5 linhas (30 teclas)', g.editingDoc().rows === 5 && facePosts(g).length === 1 && facePosts(g)[0].body.rows === 5 && facePosts(g)[0].body.keys.length === 30, facePosts(g).length && facePosts(g)[0].body.keys.length);

    // ---- helpers do contrato
    check('docUrl(kind, id): /api/presets/<id> ou /api/faces/<id> (com ou sem o prefixo face:), com o id escapado',
        m.run("docUrl('profile', 'a b')") === '/api/presets/a%20b' && m.run("docUrl('face', 'tocando')") === '/api/faces/tocando' && m.run("docUrl('face', 'face:mesa')") === '/api/faces/mesa');
    check('saveBody(p, kind): o do perfil não muda; o da face leva o id curto e tira o que é só leitura',
        m.run("saveBody(editingDoc(), 'face').id") === 'tocando' && m.run("'overridden' in saveBody(editingDoc(), 'face')") === false && m.run("saveBody(profileOf('jogos')).id") === 'jogos' && m.run("saveBody(profileOf('jogos'), 'profile').baseRev") === 0);
    check('perfis sem mudança: profileOf() de um id de perfil é o de sempre, de face: o da face, e id estranho é nulo',
        m.run("profileOf('jogos') === state.profiles.jogos") === true && m.run("profileOf('face:sistema') === state.faces.sistema") === true && m.run("profileOf('face:__proto__')") === null && m.run("profileOf('face:xyz')") === null);
    const js = read('manage.js');
    check('o manage.js nunca escreve Apple, macOS, SF Pro ou SF Symbols na interface', !/\b(Apple|macOS|SF Pro|SF Symbols)\b/.test(js));
});

// ============================================================ 11. atualizações vivas das faces
section('11 vivas', async () => {
    const { DEFAULT_FACES } = require('../../src/faceDefaults');
    const clone = (o) => JSON.parse(JSON.stringify(o));
    const FACES = () => Object.fromEntries(['mesa', 'tocando', 'sistema'].map((id) => [id, Object.assign(clone(DEFAULT_FACES[id]), { overridden: false })]));
    const load = (extra) => loadWith(Object.assign({ faces: FACES(), frame: true }, extra || {}));
    const lastSocket = (m) => m.sockets[m.sockets.length - 1];
    const connect = async (m) => { const ws = lastSocket(m); ws.readyState = 1; ws.onopen(); await m.settle(); return ws; };
    const sent = (ws) => ws.sent.map((d) => JSON.parse(d));
    const pages = (ws) => sent(ws).filter((x) => x.event === 'pageVisible');
    const say = async (m, msg) => { await m.run(`handleServerMessage(${JSON.stringify(msg)})`); await m.settle(); };
    const toDeck = (m, ev) => m.posted().filter((x) => x.type === 'server' && x.msg && x.msg.event === ev);
    const faceGets = (m, id) => m.server.log.filter((e) => e.method === 'GET' && e.path === '/api/faces/' + id);
    const keyOf = (m, i) => (m.editingDoc().keys || []).find((k) => k && k.index === i) || null;
    const upd = (profile, keyIndex, key, uid) => Object.assign({ event: 'updateKey', profile, keyIndex, key }, uid ? { uid } : {});
    // A loadFace do servidor: o documento decorado (estado vivo nas teclas) com id, profile e rev
    const loadFaceMsg = (m, id, over, patchByUid) => {
        const doc = clone(m.server.faces[id]);
        delete doc.overridden;
        for (const k of doc.keys) if (k.uid && patchByUid && patchByUid[k.uid]) Object.assign(k, patchByUid[k.uid]);
        return Object.assign(doc, { event: 'loadFace', id, profile: 'face:' + id }, over || {});
    };
    const save = async (m) => { m.advance(700); await m.settle(); };
    const sendDoc = async (m) => { m.advance(10); await m.settle(); };

    // ---- o hello e o pageVisible
    const m = await load();
    const ws = await connect(m);
    const hello = sent(ws)[0];
    check('o hello do gerenciador anuncia caps ["faces"] (e só isso: não é deck que desenha pelo motor)', !!hello && hello.event === 'clientHello' && hello.device === 'Manage' && JSON.stringify(hello.caps) === '["faces"]', hello);
    check('com um perfil no canvas, o hello não vem seguido de pageVisible (o servidor já não vê face nenhuma)', pages(ws).length === 0, sent(ws).map((x) => x.event));
    m.deckSays(READY);
    await m.run("selectFace('mesa')"); await sendDoc(m);
    check('selectFace(mesa) manda pageVisible { tipo: face, id: mesa }', pages(ws).length === 1 && pages(ws)[0].tipo === 'face' && pages(ws)[0].id === 'mesa', pages(ws));
    await m.run("selectFace('mesa')"); await m.settle();
    check('escolher a mesma face de novo não repete o pageVisible', pages(ws).length === 1);
    await m.run("selectFace('tocando')"); await m.settle();
    check('trocar de face manda o pageVisible da nova', pages(ws).length === 2 && pages(ws)[1].tipo === 'face' && pages(ws)[1].id === 'tocando', pages(ws));
    await m.run("selectProfile('jogos')"); await m.settle();
    check('voltar a um perfil manda pageVisible { tipo: perfil, id }', pages(ws).length === 3 && pages(ws)[2].tipo === 'perfil' && pages(ws)[2].id === 'jogos', pages(ws));
    await m.run("selectProfile('default')"); await m.settle();
    check('de um perfil para outro não manda nada (o servidor só se importa com a face)', pages(ws).length === 3);
    await m.run("selectFace('sistema')"); await m.settle();
    // reconexão: o soquete novo ainda não sabe em que página o canvas está
    ws.onclose({ code: 1006 }); m.advance(2600); await m.settle();
    const ws2 = await connect(m);
    check('um soquete novo (reconexão) manda o hello e depois o pageVisible da face que está no canvas', ws2 !== ws && sent(ws2)[0].event === 'clientHello' && pages(ws2).length === 1 && pages(ws2)[0].id === 'sistema' && sent(ws2).findIndex((x) => x.event === 'pageVisible') > 0, sent(ws2).map((x) => x.event + ':' + (x.id || '')));
    const pageOnly = await load();
    const wsP = await connect(pageOnly);
    await pageOnly.run("selectFace('mesa')"); await pageOnly.settle();
    wsP.readyState = 3;
    await pageOnly.run("selectFace('tocando')"); await pageOnly.settle();
    const wsP2Before = pageOnly.sockets.length;
    wsP.onclose({ code: 1006 }); pageOnly.advance(2600); await pageOnly.settle();
    const wsP2 = await connect(pageOnly);
    check('o pageVisible que não saiu (soquete fechado) não conta como enviado: o soquete novo manda o da Tocando', pageOnly.sockets.length === wsP2Before + 1 && pages(wsP2).length === 1 && pages(wsP2)[0].id === 'tocando', pages(wsP2));

    // ---- updateKey da face
    const v = await load();
    const wsV = await connect(v);
    v.deckSays(READY);
    await v.run("selectFace('mesa')"); await sendDoc(v);
    const n0 = toDeck(v, 'updateKey').length;
    await say(v, upd('face:mesa', 4, { active: true, badge: 'MUDO' }, 'mic'));
    const ups = toDeck(v, 'updateKey');
    check('um updateKey de face:mesa com a Mesa no canvas chega ao iframe, inteiro', ups.length === n0 + 1 && ups[n0].msg.profile === 'face:mesa' && ups[n0].msg.uid === 'mic' && ups[n0].msg.key.active === true, ups.slice(n0));
    await say(v, upd('face:tocando', 28, { badge: 'OUTRA' }, 'prev'));
    check('o de face:tocando (outra face) é ignorado', toDeck(v, 'updateKey').length === n0 + 1 && !JSON.stringify(v.state().faceLive).includes('OUTRA'));
    await say(v, upd('face:sistema', 0, { badge: 'OUTRA2' }, 'cpu'));
    check('o de face:sistema também', toDeck(v, 'updateKey').length === n0 + 1);
    await say(v, upd('default', 0, { badge: 'PERFIL' }));
    check('o do perfil ativo no tablet não vai ao iframe com uma face no canvas e não entra no estado vivo da face', toDeck(v, 'updateKey').length === n0 + 1 && !JSON.stringify(v.state().faceLive).includes('PERFIL'));
    check('o estado vivo do perfil (liveKeys) não é tocado pelo da face', Object.keys(v.state().liveKeys).length === 0 || !v.state().liveKeys[4], v.state().liveKeys);
    check('o estado vivo da face fica guardado por uid (state.faceLive) e não entra no documento', v.state().faceLive.id === 'mesa' && v.state().faceLive.byUid.mic.active === true && v.state().faceLive.byUid.mic.badge === 'MUDO' && keyOf(v, 4).active === undefined && keyOf(v, 4).badge === undefined, v.state().faceLive);
    await say(v, upd('face:mesa', 4, { actionId: 'discord:focus', colSpan: 3, rowSpan: 2, uid: 'outro', index: 9, baseIndex: 7, title: 'Mic ao vivo' }, 'mic'));
    const keep = v.state().faceLive.byUid.mic;
    check('o updateKey não troca quem o bloco é nem onde ele fica: uid, índice, ação e vãos ficam de fora do estado vivo', keep.title === 'Mic ao vivo' && keep.actionId === undefined && keep.colSpan === undefined && keep.rowSpan === undefined && keep.uid === undefined && keep.index === undefined && keep.baseIndex === undefined, keep);
    await say(v, upd('face:mesa', 5, { badge: 'SEM UID' }));
    check('sem uid na mensagem, a tecla da base de mesmo índice dá o uid (surdo)', v.state().faceLive.byUid.surdo && v.state().faceLive.byUid.surdo.badge === 'SEM UID', v.state().faceLive);
    await say(v, upd('face:mesa', 6, { badge: 'VAZIA' }, 'fantasma'));
    check('uid que o documento não tem não entra (nada cresce com o que vem da rede)', !('fantasma' in v.state().faceLive.byUid), Object.keys(v.state().faceLive.byUid));
    await say(v, { event: 'updateKey', profile: 'face:mesa', keyIndex: 4 });
    await say(v, { event: 'updateKey', profile: 'face:mesa', keyIndex: 'x', key: { badge: 'z' } });
    check('updateKey malformado de face não lança nem muda nada', v.state().faceLive.byUid.mic.title === 'Mic ao vivo');
    // o nó da tecla acompanha (a prévia do inspetor e o desenho de reserva)
    check('a tecla mostrada pelo gerenciador (displayKey) ganha o estado vivo da face', v.run('displayKey(4)').badge === 'MUDO' && v.run('displayKey(4)').active === true && v.run('displayKey(0)').badge === undefined, v.run('displayKey(4)'));
    // editar o documento reenvia a face ao deck com o estado vivo por cima, e o POST não o leva
    await v.run('moveKey(4, 5)'); await save(v);
    const lfs = toDeck(v, 'loadFace');
    const lastLf = lfs[lfs.length - 1].msg;
    const micInLf = lastLf.keys.find((k) => k.uid === 'mic');
    check('depois de mover o mic, a loadFace ao deck leva o estado vivo dele (badge MUDO, active) e o mic no novo lugar', !!micInLf && micInLf.index === 5 && micInLf.badge === 'MUDO' && micInLf.active === true && micInLf.title === 'Mic ao vivo', micInLf);
    const post = v.server.posts.filter((x) => x.kind === 'face').pop();
    const micPosted = post.body.keys.find((k) => k.uid === 'mic');
    check('o POST da face não leva o estado vivo (nenhum badge, active ou título vivo no corpo)', !!micPosted && micPosted.badge === undefined && micPosted.active === undefined && micPosted.title !== 'Mic ao vivo' && JSON.stringify(post.body).indexOf('SEM UID') < 0 && JSON.stringify(post.body).indexOf('MUDO') < 0, micPosted);
    check('e o documento local continua sem ele', keyOf(v, 5).uid === 'mic' && keyOf(v, 5).badge === undefined && keyOf(v, 5).active === undefined);
    // sair da face apaga o estado vivo dela
    await v.run("selectProfile('jogos')"); await v.settle();
    check('trocar de documento apaga o estado vivo da face', v.state().faceLive.id === null && Object.keys(v.state().faceLive.byUid).length === 0, v.state().faceLive);
    await v.run("selectFace('mesa')"); await sendDoc(v);
    const back = toDeck(v, 'loadFace').pop().msg.keys.find((k) => k.uid === 'mic');
    check('e voltar à face não traz o estado de antes (a loadFace do servidor traz o de agora)', back.badge === undefined && back.active === undefined, back);

    // ---- loadFace do servidor
    const f = await load();
    const wsF = await connect(f);
    f.deckSays(READY);
    await f.run("selectFace('mesa')"); await sendDoc(f);
    // O mic decorado também traz campos de lugar e de quem ele é (a larga os muda): nada disso é estado vivo
    const liveMic = { mic: { active: true, badge: 'MUDO', statBig: 'x', index: 9, baseIndex: 4, colSpan: 3, rowSpan: 2, actionId: 'discord:focus' }, ctx: { ctx: { estado: 'alerta', itens: [{ t: 'a' }] } } };
    const nLf = toDeck(f, 'loadFace').length;
    await say(f, loadFaceMsg(f, 'mesa', {}, liveMic));
    f.advance(10); await f.settle();
    const afterLf = toDeck(f, 'loadFace');
    const liveKeys = afterLf.length ? afterLf[afterLf.length - 1].msg.keys : [];
    check('a loadFace da face no canvas põe o que veio vivo (campos que a base não tem) no estado vivo e reenvia a face ao deck',
        afterLf.length === nLf + 1 && f.state().faceLive.id === 'mesa' && f.state().faceLive.byUid.mic.active === true && f.state().faceLive.byUid.mic.badge === 'MUDO' && !!f.state().faceLive.byUid.ctx.ctx && liveKeys.find((k) => k.uid === 'mic').badge === 'MUDO' && liveKeys.find((k) => k.uid === 'ctx').ctx.estado === 'alerta', f.state().faceLive);
    check('o que a loadFace repete igual à base não vira estado vivo (só o que difere)', Object.keys(f.state().faceLive.byUid).sort().join() === 'ctx,mic' && ['index', 'baseIndex', 'colSpan', 'rowSpan', 'actionId', 'uid', 'title'].every((k) => f.state().faceLive.byUid.mic[k] === undefined), f.state().faceLive);
    check('e o documento local continua sem o estado vivo', keyOf(f, 4).badge === undefined && keyOf(f, 4).active === undefined && keyOf(f, 15).ctx === undefined);
    await say(f, loadFaceMsg(f, 'mesa', {}, liveMic));
    f.advance(10); await f.settle();
    check('a mesma loadFace de novo não reenvia a face ao deck (nada mudou)', toDeck(f, 'loadFace').length === nLf + 1);
    check('nenhum POST nem GET saiu por causa dela (mesmo rev)', f.server.posts.length === 0 && faceGets(f, 'mesa').length === 0, f.server.log.map((e) => e.path));
    // a loadFace de outra face (fora do canvas) só olha o rev
    await say(f, loadFaceMsg(f, 'tocando', {}, { capa: { badge: 'DE OUTRA' } }));
    check('a loadFace de uma face que não está no canvas não vira estado vivo nem vai ao deck', !JSON.stringify(f.state().faceLive).includes('DE OUTRA') && toDeck(f, 'loadFace').length === nLf + 1);
    // lixo
    await say(f, Object.assign(loadFaceMsg(f, 'mesa', {}, liveMic), { keys: loadFaceMsg(f, 'mesa', {}, liveMic).keys.concat([{ index: 20, uid: 'novo', actionId: 'x', badge: 'z' }, null, 'x', { index: 21 }]) }));
    check('uma loadFace com um bloco que o documento não tem (uid desconhecido, nulo, sem uid) não lança nem o guarda', !('novo' in f.state().faceLive.byUid) && f.state().faceLive.byUid.mic.badge === 'MUDO', Object.keys(f.state().faceLive.byUid));
    for (const bad of [{ event: 'loadFace' }, { event: 'loadFace', id: 'nada', keys: [] }, { event: 'loadFace', id: '__proto__', keys: [] }, { event: 'loadFace', id: 'mesa' }, { event: 'loadFace', id: 'mesa', keys: 'x' }, { event: 'loadFace', profile: 'face:xyz', keys: [] }]) await say(f, bad);
    check('loadFace malformada ou de id estranho é ignorada, sem lançar', f.editingDoc().id === 'face:mesa' && f.state().faceLive.byUid.mic.badge === 'MUDO' && Object.keys(f.state().faces).join() === 'mesa,tocando,sistema');
    await f.run("selectProfile('jogos')"); await f.settle();
    const posts0 = f.server.posts.length;
    await say(f, loadFaceMsg(f, 'mesa', {}, liveMic));
    check('com um perfil no canvas, a loadFace de uma face não mexe no perfil nem no estado vivo dele', f.state().editingId === 'jogos' && Object.keys(f.state().liveKeys).length === 0 && f.state().faceLive.id === null && f.server.posts.length === posts0);

    // ---- a face mudou em outro lugar
    const c = await load();
    const wsC = await connect(c);
    c.deckSays(READY);
    await c.run("selectFace('mesa')"); await sendDoc(c);
    await c.run('moveKey(4, 5)'); await save(c);
    await c.run('moveKey(5, 4)');   // pendente (ainda não gravou)
    const dirtyName = c.editingDoc().name;
    c.server.faces.mesa = Object.assign(clone(c.server.faces.mesa), { rev: 4, name: 'Mesa do outro', overridden: true });
    await say(c, loadFaceMsg(c, 'mesa', { rev: 4, name: 'Mesa do outro' }));
    check('com edição local pendente, a loadFace de outro rev não troca o documento nem o nome', c.editingDoc().name === dirtyName && c.editingDoc().rev === 1 && c.state().dirty === true && keyOf(c, 4).uid === 'mic', [c.editingDoc().name, c.editingDoc().rev]);
    check('e não lê o servidor (o 409 do próximo salvamento é quem avisa)', faceGets(c, 'mesa').length === 0, c.server.log.map((e) => e.path));
    await save(c);
    check('o salvamento seguinte dá 409 com a versão do servidor, como sempre (a edição local fica)', c.state().conflicts.has('face:mesa') && c.state().conflicts.get('face:mesa').rev === 4 && keyOf(c, 4).uid === 'mic' && c.editingDoc().name === dirtyName);
    await say(c, loadFaceMsg(c, 'mesa', { rev: 6, name: 'Mesa do outro 6' }));
    check('em conflito (409 aberto), a loadFace de outro rev também não troca o documento', c.editingDoc().name === dirtyName && faceGets(c, 'mesa').length === 0 && c.state().conflicts.has('face:mesa'));

    // edição pendente no meio do salvamento: o eco do próprio POST não conta como "mudou em outro lugar"
    const e = await load();
    const wsE = await connect(e);
    e.deckSays(READY);
    await e.run("selectFace('mesa')"); await sendDoc(e);
    await e.run('moveKey(4, 5)');
    const gate = e.server.hold('/api/faces/mesa');
    e.advance(700); await e.settle();
    check('(preparo) o POST da face está no ar', e.state().saving === true && e.state().savingId === 'face:mesa');
    await say(e, loadFaceMsg(e, 'mesa', { rev: 1 }));
    check('a loadFace que chega antes da resposta do próprio POST (rev 1) não lê o servidor nem troca o documento', faceGets(e, 'mesa').length === 0 && keyOf(e, 5).uid === 'mic', e.server.log.map((x) => x.path));
    gate.release(); await e.settle();
    check('a resposta adota o rev 1 e fica por isso', e.editingDoc().rev === 1 && e.state().conflicts.size === 0 && e.editingDoc().overridden === true);
    await say(e, loadFaceMsg(e, 'mesa', { rev: 1 }));
    await say(e, loadFaceMsg(e, 'mesa', { rev: 0 }));
    check('o eco com o mesmo rev (ou um rev velho) não lê o servidor', faceGets(e, 'mesa').length === 0);

    // sem edição local: outro gerenciador gravou (ou o padrão foi restaurado)
    const o = await load();
    const wsO = await connect(o);
    o.deckSays(READY);
    await o.run("selectFace('mesa')"); await sendDoc(o);
    await o.run('moveKey(4, 5)'); await save(o);
    await o.run('moveKey(5, 4)'); await save(o);   // dois passos de Desfazer, rev 2 e sem edição pendente
    check('(preparo) a Mesa tem dois passos no Desfazer e nada pendente', o.state().undo.get('face:mesa').length === 2 && o.editingDoc().rev === 2 && o.state().dirty === false);
    const theirs = Object.assign(clone(o.server.faces.mesa), { rev: 5, name: 'Mesa do iPad' });
    theirs.keys = theirs.keys.map((k) => (k.uid === 'falar' ? Object.assign({}, k, { index: 16 }) : k));
    theirs.rows = 3; theirs.keys = theirs.keys.filter((k) => k.index < 18);   // a grade encolheu: a tecla 20 selecionada deixa de existir
    theirs.keys.sort((a, b) => a.index - b.index);
    o.server.faces.mesa = Object.assign(theirs, { overridden: true });
    await o.run('state.selected = 20');
    const nLf2 = toDeck(o, 'loadFace').length;
    await say(o, loadFaceMsg(o, 'mesa', { rev: 5, name: 'Mesa do iPad' }));
    o.advance(10); await o.settle();
    check('a loadFace com rev maior (face gravada em outro lugar) lê GET /api/faces/mesa', faceGets(o, 'mesa').length === 1, o.server.log.map((x) => x.path));
    check('adota o documento do servidor (nome e rev), como o mesmo objeto de state.faces e do editingDoc', o.state().faces.mesa.name === 'Mesa do iPad' && o.state().faces.mesa.rev === 5 && o.run('editingDoc() === state.faces.mesa') === true && o.state().faces.mesa.id === 'face:mesa', [o.state().faces.mesa.name, o.state().faces.mesa.rev]);
    check('zera o Desfazer da face (os retratos eram de outra versão) e não deixa nada pendente nem conflito', !o.state().undo.has('face:mesa') && o.el('btn-undo').disabled === true && o.state().dirty === false && o.state().conflicts.size === 0);
    check('a tela mostra o nome novo e o deck da prévia recebe a face nova', o.el('stage-title').textContent === 'Mesa do iPad' && toDeck(o, 'loadFace').length > nLf2 && toDeck(o, 'loadFace').pop().msg.name === 'Mesa do iPad', o.el('stage-title').textContent);
    check('a seleção que ficou fora da grade nova é desfeita', o.state().selected === null && o.editingDoc().rows === 3, [o.state().selected, o.editingDoc().rows]);
    check('o dono é avisado', o.toasts.some((t) => /Mesa do iPad|Mesa/.test(t.msg) && /outro lugar/.test(t.msg)), o.toasts.map((t) => t.msg));
    await save(o);
    check('e nada é gravado por causa disso', o.server.posts.length === 2, o.server.posts.length);
    // face de outro canvas: só atualiza
    const t = await load();
    const wsT = await connect(t);
    await t.run("selectProfile('jogos')"); await t.settle();
    t.server.faces.tocando = Object.assign(clone(t.server.faces.tocando), { rev: 3, name: 'Tocando novo', overridden: true });
    await say(t, loadFaceMsg(t, 'tocando', { rev: 3, name: 'Tocando novo' }));
    check('a face que não está no canvas também é atualizada (a lateral mostra o nome novo), sem aviso', t.state().faces.tocando.name === 'Tocando novo' && t.state().faces.tocando.rev === 3 && t.state().editingId === 'jogos' && t.el('sb-faces-list').children[1].querySelector('.sb-name').textContent === 'Tocando novo' && !t.toasts.some((x) => /outro lugar/.test(x.msg)), t.el('sb-faces-list').children.map((n) => n.querySelector('.sb-name').textContent));
    // a leitura que volta com a face em edição no meio do GET
    const r = await load();
    const wsR = await connect(r);
    r.deckSays(READY);
    await r.run("selectFace('mesa')"); await sendDoc(r);
    r.server.faces.mesa = Object.assign(clone(r.server.faces.mesa), { rev: 7, name: 'Mesa 7', overridden: true });
    const hold = r.server.hold('/api/faces/mesa');
    await say(r, loadFaceMsg(r, 'mesa', { rev: 7, name: 'Mesa 7' }));
    await r.run('moveKey(4, 5)');   // o dono edita enquanto o GET está no ar
    hold.release(); await r.settle();
    check('se o dono editou enquanto o GET estava no ar, a versão lida é descartada (a edição local ganha)', r.editingDoc().name !== 'Mesa 7' && keyOf(r, 5).uid === 'mic' && r.state().dirty === true, [r.editingDoc().name, r.editingDoc().rev]);

    // ---- a loadFace só diz o estado vivo quando a face local é a que o servidor decorou (sem edição local e no mesmo rev)
    const lastLfKey = (m, uid) => { const l = toDeck(m, 'loadFace').pop(); return l ? l.msg.keys.find((k) => k.uid === uid) : null; };
    const titleEdit = (m, text) => m.run(`selectKey(4); editSelected(k => { k.title = ${JSON.stringify(text)}; }, 'title')`);
    // (1) conflito: o outro gravou a Mesa (rev 4, outro título e outra cor) e a loadFace dele chega com a edição do dono pendente
    const cf = await load();
    const wsCf = await connect(cf);
    cf.deckSays(READY);
    await cf.run("selectFace('mesa')"); await sendDoc(cf);
    await titleEdit(cf, 'Microfone do iPad');
    check('(preparo) o título editado está pendente no documento', cf.state().dirty === true && keyOf(cf, 4).title === 'Microfone do iPad', keyOf(cf, 4));
    cf.server.faces.mesa = Object.assign(clone(cf.server.faces.mesa), { rev: 4, overridden: true, keys: cf.server.faces.mesa.keys.map((k) => (k.uid === 'mic' ? Object.assign({}, k, { title: 'Mic do PC', bgColor: '#FF0000' }) : k)) });
    await say(cf, loadFaceMsg(cf, 'mesa', { rev: 4 }, { mic: { badge: 'MUDO' } }));
    cf.advance(10); await cf.settle();
    check('com edição pendente, a loadFace de outro rev não vira estado vivo (nem título, nem cor, nem o que veio vivo junto)', !cf.state().faceLive.byUid.mic, cf.state().faceLive);
    check('e o canvas segue mostrando a edição do dono (displayKey e a loadFace que vai ao iframe), não a versão do outro', cf.run('displayKey(4)').title === 'Microfone do iPad' && cf.run('displayKey(4)').bgColor === undefined && lastLfKey(cf, 'mic').title === 'Microfone do iPad' && lastLfKey(cf, 'mic').bgColor === undefined, [cf.run('displayKey(4)'), lastLfKey(cf, 'mic')]);
    await save(cf);
    check('o 409 vem em seguida, e a prévia continua com a edição do dono durante o conflito', cf.state().conflicts.has('face:mesa') && cf.state().faceLive.byUid.mic === undefined && lastLfKey(cf, 'mic').title === 'Microfone do iPad', cf.state().faceLive);
    await say(cf, loadFaceMsg(cf, 'mesa', { rev: 4 }, { mic: { badge: 'MUDO' } }));
    check('em conflito, outra loadFace também não vira estado vivo', cf.state().faceLive.byUid.mic === undefined, cf.state().faceLive);
    await cf.run("useServerVersion('face:mesa')"); await cf.settle(); cf.advance(10); await cf.settle();
    check('escolhida a versão do servidor (rev 4), o estado vivo da loadFace guardada entra, só o que a decoração põe', cf.editingDoc().rev === 4 && keyOf(cf, 4).title === 'Mic do PC' && JSON.stringify(cf.state().faceLive.byUid.mic) === '{"badge":"MUDO"}' && lastLfKey(cf, 'mic').badge === 'MUDO', [cf.state().faceLive, cf.editingDoc().rev]);

    // (2) o POST do próprio gerenciador no ar: a loadFace dele chega antes da resposta, e o dono segue digitando
    const sv = await load();
    const wsSv = await connect(sv);
    sv.deckSays(READY);
    await sv.run("selectFace('mesa')"); await sendDoc(sv);
    await titleEdit(sv, 'Micro');
    const gateSv = sv.server.hold('/api/faces/mesa');
    sv.advance(700); await sv.settle();
    check('(preparo) o POST com o título "Micro" está no ar', sv.state().saving === true && sv.state().savingId === 'face:mesa');
    await titleEdit(sv, 'Microfone X');
    sv.server.faces.mesa = Object.assign(clone(sv.server.faces.mesa), { rev: 1, overridden: true, keys: sv.server.faces.mesa.keys.map((k) => (k.uid === 'mic' ? Object.assign({}, k, { title: 'Micro' }) : k)) });
    await say(sv, loadFaceMsg(sv, 'mesa', { rev: 1 }, { mic: { badge: 'MUDO', active: true } }));
    sv.advance(10); await sv.settle();
    check('o eco do próprio POST não fixa o título "Micro" como estado vivo enquanto o dono digita', !sv.state().faceLive.byUid.mic || sv.state().faceLive.byUid.mic.title === undefined, sv.state().faceLive);
    check('o canvas mostra o que o dono digitou (Microfone X) e não o do POST', sv.run('displayKey(4)').title === 'Microfone X' && lastLfKey(sv, 'mic').title === 'Microfone X', [sv.run('displayKey(4)').title, lastLfKey(sv, 'mic').title]);
    gateSv.release(); await sv.settle();
    check('depois da resposta, com o dono ainda editando (segundo salvamento), o título vivo continua fora', sv.editingDoc().rev === 1 && keyOf(sv, 4).title === 'Microfone X' && (!sv.state().faceLive.byUid.mic || sv.state().faceLive.byUid.mic.title === undefined) && sv.run('displayKey(4)').title === 'Microfone X', [sv.state().faceLive, sv.editingDoc().rev]);
    await save(sv);
    await say(sv, loadFaceMsg(sv, 'mesa', { rev: 2 }, { mic: { badge: 'MUDO', active: true } }));
    sv.advance(10); await sv.settle();
    check('o eco do último salvamento (documento igual ao local) traz só o estado vivo: badge e active, sem título', sv.editingDoc().rev === 2 && JSON.stringify(sv.state().faceLive.byUid.mic) === '{"badge":"MUDO","active":true}' && lastLfKey(sv, 'mic').badge === 'MUDO' && lastLfKey(sv, 'mic').title === 'Microfone X', [sv.state().faceLive, lastLfKey(sv, 'mic')]);

    // (3) o eco chega no meio do POST e o dono não edita mais: o estado vivo guardado entra quando a resposta fecha o salvamento
    const rp = await load();
    const wsRp = await connect(rp);
    rp.deckSays(READY);
    await rp.run("selectFace('mesa')"); await sendDoc(rp);
    await rp.run('moveKey(4, 5)');
    const gateRp = rp.server.hold('/api/faces/mesa');
    rp.advance(700); await rp.settle();
    rp.server.faces.mesa = Object.assign(clone(rp.server.faces.mesa), { rev: 1, overridden: true });
    await say(rp, loadFaceMsg(rp, 'mesa', { rev: 1 }, { mic: { badge: 'MUDO', active: true } }));
    check('(preparo) com o POST no ar, o eco ainda não entrou no estado vivo', !rp.state().faceLive.byUid.mic, rp.state().faceLive);
    await say(rp, upd('face:mesa', 5, { badge: 'NOVO' }, 'mic'));
    gateRp.release(); await rp.settle(); rp.advance(10); await rp.settle();
    check('resposta do POST sem mais edição: o eco guardado dá o estado vivo que faltava (active) e a loadFace ao iframe o leva', rp.state().faceLive.byUid.mic.active === true && lastLfKey(rp, 'mic').active === true && lastLfKey(rp, 'mic').index === 5, [rp.state().faceLive, lastLfKey(rp, 'mic')]);
    check('mas não passa por cima do que o updateKey trouxe depois dele (badge NOVO fica)', rp.state().faceLive.byUid.mic.badge === 'NOVO' && lastLfKey(rp, 'mic').badge === 'NOVO', rp.state().faceLive.byUid.mic);

    // (4) outra versão adotada pela leitura (rev maior, sem edição local): o estado vivo é só o da decoração, e a edição seguinte aparece
    const ad = await load();
    const wsAd = await connect(ad);
    ad.deckSays(READY);
    await ad.run("selectFace('mesa')"); await sendDoc(ad);
    ad.server.faces.mesa = Object.assign(clone(ad.server.faces.mesa), { rev: 5, overridden: true, keys: ad.server.faces.mesa.keys.map((k) => (k.uid === 'mic' ? Object.assign({}, k, { title: 'Mic do iPad', bgColor: '#00AA00' }) : k)) });
    await say(ad, loadFaceMsg(ad, 'mesa', { rev: 5 }, { mic: { badge: 'MUDO' } }));
    ad.advance(10); await ad.settle();
    check('a face lida de outro lugar vira o documento e o estado vivo é só a decoração (badge), sem o título e a cor do documento novo', keyOf(ad, 4).title === 'Mic do iPad' && ad.editingDoc().rev === 5 && JSON.stringify(ad.state().faceLive.byUid.mic) === '{"badge":"MUDO"}', [ad.state().faceLive, keyOf(ad, 4).title]);
    await titleEdit(ad, 'Meu mic');
    check('e o título que o dono edita depois aparece no canvas (nada ficou preso do documento do outro)', ad.run('displayKey(4)').title === 'Meu mic' && ad.run('displayKey(4)').bgColor === '#00AA00', ad.run('displayKey(4)'));
    ad.advance(10); await ad.settle();
    check('e vai ao iframe com o título dele', lastLfKey(ad, 'mic').title === 'Meu mic' && lastLfKey(ad, 'mic').badge === 'MUDO', lastLfKey(ad, 'mic'));

    // (5) edição pendente com a loadFace do mesmo rev (o hello ou a página que o servidor reenvia): a edição do dono também não é estado vivo
    const sm = await load();
    const wsSm = await connect(sm);
    sm.deckSays(READY);
    await sm.run("selectFace('mesa')"); await sendDoc(sm);
    await titleEdit(sm, 'Meu mic');
    await say(sm, loadFaceMsg(sm, 'mesa', {}, { mic: { badge: 'MUDO', title: 'Microfone' } }));
    sm.advance(10); await sm.settle();
    check('com edição pendente e a loadFace do mesmo rev, o título do servidor não vira vivo por cima do que o dono digitou', !sm.state().faceLive.byUid.mic && sm.run('displayKey(4)').title === 'Meu mic' && lastLfKey(sm, 'mic').title === 'Meu mic', [sm.state().faceLive, sm.run('displayKey(4)').title]);
    // a loadFace guardada não atravessa para outro documento: voltar à face e escolher a versão do servidor não traz o vivo de antes
    const sw = await load();
    const wsSw = await connect(sw);
    sw.deckSays(READY);
    await sw.run("selectFace('mesa')"); await sendDoc(sw);
    await titleEdit(sw, 'Meu mic');
    sw.server.faces.mesa = Object.assign(clone(sw.server.faces.mesa), { rev: 4, overridden: true });
    await say(sw, loadFaceMsg(sw, 'mesa', { rev: 4 }, { mic: { badge: 'MUDO' } }));
    await save(sw);
    await sw.run("selectProfile('jogos')"); await sw.settle();
    await sw.run("selectFace('mesa')"); await sendDoc(sw);
    await sw.run("useServerVersion('face:mesa')"); await sw.settle(); sw.advance(10); await sw.settle();
    check('trocar de documento esquece a loadFace guardada: a versão do servidor lida depois não traz o vivo de antes', sw.editingDoc().rev === 4 && !sw.state().faceLive.byUid.mic, [sw.state().faceLive, sw.editingDoc().rev]);

    // (6) o dono troca a ação de um bloco que tem estado vivo: o estado da ação antiga não passa para a nova (canvas, prévia e eco do salvamento)
    const SWAP_CATALOG = { groups: [
        { id: 'discord', label: 'Discord', icon: 'discord', actions: [{ id: 'discord:toggle_mute', label: 'Mutar microfone', icon: 'mic', kind: 'action' }] },
        { id: 'player', label: 'Player', icon: 'grid', actions: [{ id: 'player:prev', label: 'Anterior', icon: 'grid', kind: 'action' }] }
    ] };
    const MUTED = { bgColor: '#DC2626', borderColor: '#F87171', active: true, badge: 'MUDO', icon: 'ICONE-VIVO' };
    const SWAP_FIELDS = ['bgColor', 'borderColor', 'active', 'badge', 'icon'];
    const swapped = (k) => !!k && k.actionId === 'player:prev' && SWAP_FIELDS.every((f) => k[f] === undefined || (f === 'icon' && k[f] !== 'ICONE-VIVO'));
    const swapOpen = async () => {
        const w = await load({ catalog: SWAP_CATALOG });
        await connect(w);
        w.deckSays(READY);
        await w.run("selectFace('mesa')"); await sendDoc(w);
        return w;
    };
    const swapAction = async (w) => { await w.run("assignAction(4, state.actionById.get('player:prev'))"); await sendDoc(w); };
    // (6a) o estado vivo veio na loadFace do servidor
    const sa = await swapOpen();
    await say(sa, loadFaceMsg(sa, 'mesa', {}, { mic: MUTED }));
    sa.advance(10); await sa.settle();
    check('(preparo) o microfone mutado aparece vermelho com MUDO no canvas e na prévia', sa.run('displayKey(4)').bgColor === '#DC2626' && sa.run('displayKey(4)').badge === 'MUDO' && lastLfKey(sa, 'mic').badge === 'MUDO', [sa.run('displayKey(4)'), lastLfKey(sa, 'mic')]);
    await swapAction(sa);
    check('trocar a ação do bloco: o canvas não mostra o estado vivo da ação antiga (cor, borda, active, selo e ícone vivos)', swapped(sa.run('displayKey(4)')), sa.run('displayKey(4)'));
    check('e a loadFace à prévia também não o leva', swapped(lastLfKey(sa, 'mic')), lastLfKey(sa, 'mic'));
    const gateSa = sa.server.hold('/api/faces/mesa');
    sa.advance(700); await sa.settle();
    // o eco do servidor chega antes da resposta do POST: a ação nova (Anterior) não tem aquele estado
    await say(sa, loadFaceMsg(sa, 'mesa', { rev: 1 }, {}));
    gateSa.release(); await sa.settle(); sa.advance(10); await sa.settle();
    check('depois do salvamento e do eco: a ação nova gravada, e o estado vivo da antiga não volta (canvas e prévia)', sa.server.posts.filter((x) => x.kind === 'face').length === 1 && keyOf(sa, 4).actionId === 'player:prev' && swapped(sa.run('displayKey(4)')) && swapped(lastLfKey(sa, 'mic')), [sa.run('displayKey(4)'), lastLfKey(sa, 'mic')]);
    check('e o estado vivo da ação antiga sai do que o gerenciador guarda', !sa.state().faceLive.byUid.mic, sa.state().faceLive);
    await say(sa, upd('face:mesa', 4, { badge: 'TOCANDO', active: true }, 'mic'));
    sa.advance(10); await sa.settle();
    check('o estado vivo da ação nova, quando chega, vale (selo e active no canvas, e o updateKey segue ao deck, sem a cor da antiga)', sa.run('displayKey(4)').badge === 'TOCANDO' && sa.run('displayKey(4)').active === true && sa.run('displayKey(4)').bgColor === undefined && toDeck(sa, 'updateKey').pop().msg.key.badge === 'TOCANDO', [sa.run('displayKey(4)'), toDeck(sa, 'updateKey').pop()]);
    // (6b) o estado vivo veio por updateKey, inclusive o que chega com a troca ainda sem gravar (o servidor ainda tem a ação antiga)
    const sb = await swapOpen();
    await say(sb, loadFaceMsg(sb, 'mesa', {}, {}));
    await say(sb, upd('face:mesa', 4, MUTED, 'mic'));
    check('(preparo) o updateKey do microfone mutado aparece no canvas', sb.run('displayKey(4)').badge === 'MUDO' && sb.run('displayKey(4)').bgColor === '#DC2626', sb.run('displayKey(4)'));
    await swapAction(sb);
    check('trocar a ação: o updateKey de antes não fica no bloco novo (canvas e prévia)', swapped(sb.run('displayKey(4)')) && swapped(lastLfKey(sb, 'mic')), [sb.run('displayKey(4)'), lastLfKey(sb, 'mic')]);
    const nUpSb = toDeck(sb, 'updateKey').length;
    await say(sb, upd('face:mesa', 4, { badge: 'MUDO', active: true, bgColor: '#DC2626' }, 'mic'));
    sb.advance(10); await sb.settle();
    check('o updateKey que o servidor ainda manda da ação antiga, com a troca sem gravar, não vai para o bloco novo (canvas e prévia)', swapped(sb.run('displayKey(4)')) && swapped(lastLfKey(sb, 'mic')) && toDeck(sb, 'updateKey').length === nUpSb, [sb.run('displayKey(4)'), lastLfKey(sb, 'mic'), toDeck(sb, 'updateKey').length - nUpSb]);
    const gateSb = sb.server.hold('/api/faces/mesa');
    await save(sb);
    await say(sb, loadFaceMsg(sb, 'mesa', { rev: 1 }, {}));
    gateSb.release(); await sb.settle(); sb.advance(10); await sb.settle();
    check('gravada a troca e chegado o eco, o bloco novo segue limpo e o estado da antiga não fica guardado', swapped(sb.run('displayKey(4)')) && swapped(lastLfKey(sb, 'mic')) && !sb.state().faceLive.byUid.mic, [sb.run('displayKey(4)'), sb.state().faceLive]);
    await say(sb, upd('face:mesa', 4, { badge: 'NOVO' }, 'mic'));
    check('e o updateKey da ação nova vale', sb.run('displayKey(4)').badge === 'NOVO', sb.run('displayKey(4)'));
    // (6c) desfazer a troca antes de gravar devolve o bloco antigo com o estado vivo dele (o servidor ainda tem aquela ação)
    const sc = await swapOpen();
    await say(sc, loadFaceMsg(sc, 'mesa', {}, { mic: MUTED }));
    await swapAction(sc);
    await sc.run('undo()'); await sendDoc(sc);
    check('desfazer a troca antes de gravar: o bloco antigo volta com o estado vivo dele', sc.run('displayKey(4)').actionId === 'discord:toggle_mute' && sc.run('displayKey(4)').badge === 'MUDO' && lastLfKey(sc, 'mic').badge === 'MUDO', [sc.run('displayKey(4)'), lastLfKey(sc, 'mic')]);
    // (6d) esvaziar o bloco também tira o estado vivo (a tecla vazia nem tem uid)
    const sd = await swapOpen();
    await say(sd, loadFaceMsg(sd, 'mesa', {}, { mic: MUTED }));
    await sd.run('clearKey(4)'); await sendDoc(sd);
    check('esvaziar o bloco: nada do estado vivo fica no canvas nem na prévia', sd.run('displayKey(4)').badge === undefined && sd.run('displayKey(4)').bgColor === undefined && !toDeck(sd, 'loadFace').pop().msg.keys.some((k) => k.badge === 'MUDO' && k.index === 4), [sd.run('displayKey(4)')]);

    // ---- o manage.js
    const js = read('manage.js');
    check('o manage.js manda o hello com caps ["faces"] e o pageVisible', /caps: \['faces'\]/.test(js) && /event: 'pageVisible'/.test(js));
    check('o manage.js nunca escreve Apple, macOS, SF Pro ou SF Symbols na interface', !/\b(Apple|macOS|SF Pro|SF Symbols)\b/.test(js));
});

// ============================================================ 12. ver em
section('12 ver em', async () => {
    const L = require('../../web/layout.js');
    const { DEFAULT_FACES } = require('../../src/faceDefaults');
    const clone = (o) => JSON.parse(JSON.stringify(o));
    const html = read('manage.html');
    const css = read('manage.css');
    const js = read('manage.js');
    const FACES = () => Object.fromEntries(['mesa', 'tocando', 'sistema'].map((id) => [id, Object.assign(clone(DEFAULT_FACES[id]), { overridden: false })]));
    const phoneAt = (w, h, safe, extra) => Object.assign({
        id: 'ph', name: 'Celular', ip: '192.168.0.21', online: true, lastSeenAt: 1, gerenciar: false,
        live: { caps: ['layout', 'faces'], viewport: { w, h, safe: safe || [0, 0, 0, 0], dpr: 3 }, classe: 'celular-empe', pagina: { tipo: 'face', id: 'mesa' } }
    }, extra || {});
    const PHONE = () => phoneAt(390, 844, [47, 0, 34, 0]);
    const DEVS = () => [tabletAt(1024, 768), PHONE()];
    const load = (extra) => loadWith(Object.assign({ frame: true, profiles: { default: MAIN47() }, faces: FACES(), devices: DEVS() }, extra || {}));
    const settle = async (m) => { m.advance(10); await m.settle(); };
    const menu = (m) => m.el('view-in-menu');
    const group = (m, classe) => menu(m).querySelectorAll('.vi-class').find((n) => n.dataset.classe === classe) || null;
    const items = (m, classe) => (group(m, classe) ? group(m, classe).querySelectorAll('.vi-screen') : []);
    const openMenu = (m) => { if (menu(m).hidden) m.fire(m.el('btn-view-in'), 'click'); };
    const pick = (m, classe, i = 0) => { openMenu(m); const it = items(m, classe)[i]; m.fire(it, 'click'); return it; };
    const targets = (m) => m.el('derived-targets').querySelectorAll('.dtarget');
    const frames = (m) => m.el('derived-targets').querySelectorAll('.page-frame');
    const px = (v) => parseFloat(v);
    const layoutFor = (doc, tipo, id, w, h, safe) => {
        const sf = safe || [0, 0, 0, 0];
        const res = L.calcular(tipo === 'face' ? Object.assign({}, doc, { tipo: 'face' }) : { tipo: 'perfil', id: doc.id, cols: doc.cols, rows: doc.rows, keys: doc.keys }, { w, h, safe: sf }, { pele: 'v2', reservaTopo: tipo === 'face' ? 0 : 39 });
        const g = res.grade;
        const porId = {};
        for (const k of Object.keys(res.porId)) { const b = res.porId[k]; porId[k] = { c: b.c, r: b.r, w: b.w, h: b.h, x: b.x, y: b.y, larg: b.larg, alt: b.alt, pagina: b.pagina }; }
        return { res, msg: { matdeckPreview: 1, type: 'layout', tipo, id, classe: res.classe, vp: { w, h, safe: { t: sf[0], r: sf[1], b: sf[2], l: sf[3] } },
            grade: { cols: g.cols, rows: g.rows, cw: g.cw, ch: g.ch, gap: g.gap, ox: g.ox, oy: g.oy }, paginas: res.paginas.map((pg) => ({ alvos: pg.alvos, blocos: pg.blocos.map((b) => b.id) })), porId, avisos: [] } };
    };

    // ---- o HTML e o CSS
    check('manage.html: o menu #view-in-menu, a camada #derived-targets dentro do aparelho e o #page-pager existem',
        /id="view-in-menu"/.test(html) && /id="page-pager"/.test(html) && html.indexOf('id="derived-targets"') > html.indexOf('id="deck-frame"') && html.indexOf('id="derived-targets"') < html.indexOf('class="device-bezel"') + 2500 && /id="btn-view-in"[^>]*aria-expanded="false"/.test(html));
    check('manage.css: .dtarget, .page-frame e .sys-band (hachurada, sem ponteiro) existem; o #derived-targets não recebe ponteiro fora dos alvos',
        /\.dtarget\s*\{/.test(css) && /\.page-frame\s*\{/.test(css) && /\.sys-band\s*\{[^}]*(repeating-linear-gradient|pointer-events:\s*none)/.test(css) && /#derived-targets\s*\{[^}]*pointer-events:\s*none/.test(css) && /\.dtarget\s*\{[^}]*pointer-events:\s*auto/.test(css));

    // ---- viewInOptions: as cinco classes, cada aparelho na sua (pela tela medida), exemplos sem repetir
    const m = await load();
    const opts = m.run('viewInOptions()');
    check('viewInOptions() devolve as 5 classes do motor, na ordem, com o nome do motor', opts.map((o) => o.classe).join() === L.CLASSES.join() && opts.every((o) => o.nome === L.NOMES[o.classe]), opts.map((o) => o.classe));
    const by = Object.fromEntries(opts.map((o) => [o.classe, o]));
    const sig = (sc) => `${sc.w}x${sc.h}`;
    check('o tablet 1024×768 fica no tablet deitado e o exemplo da mesma tela não se repete (sobra o largo 1180×820)',
        by['tablet-deitado'].screens.map((x) => `${x.kind}:${sig(x)}`).join() === 'device:1024x768,example:1180x820', by['tablet-deitado'].screens.map((x) => `${x.kind}:${sig(x)}`));
    check('o celular 390×844 (áreas seguras 47/34) fica no celular em pé, antes do exemplo do motor (393×852)',
        by['celular-empe'].screens.map((x) => `${x.kind}:${sig(x)}`).join() === 'device:390x844,example:393x852', by['celular-empe'].screens.map((x) => `${x.kind}:${sig(x)}`));
    check('as outras classes (tablet em pé, celular deitado e baixo) só têm o exemplo do motor, e cada uma traz uma tela', ['tablet-empe', 'celular-deitado', 'celular-baixo'].every((c) => by[c].screens.length === 1 && by[c].screens[0].kind === 'example'), ['tablet-empe', 'celular-deitado', 'celular-baixo'].map((c) => by[c].screens.length));
    check('toda tela tem rótulo, w e h numéricos e safe de 4 números; só o aparelho tem deviceId (o id dele)',
        opts.every((o) => o.screens.every((x) => typeof x.label === 'string' && x.label.length > 0 && typeof x.w === 'number' && typeof x.h === 'number' && x.safe.length === 4 && x.safe.every((n) => typeof n === 'number') && (x.kind === 'device' ? typeof x.deviceId === 'string' : x.deviceId === undefined || x.deviceId === null))), opts);
    check('o aparelho aparece com o nome dele', by['tablet-deitado'].screens[0].label === 'Tablet' && by['tablet-deitado'].screens[0].deviceId === 'dt' && by['celular-empe'].screens[0].label === 'Celular' && by['celular-empe'].screens[0].deviceId === 'ph');
    const odd = await load({ devices: [
        phoneAt(1180, 820, [0, 0, 0, 0], { id: 'liar', name: 'Disfarçado', live: { caps: ['layout'], viewport: { w: 1180, h: 820, safe: [0, 0, 0, 0], dpr: 1 }, classe: 'celular-empe', pagina: null } }),
        tabletAt(1024, 768, { id: 'off', name: 'Desligado', online: false }),
        phoneAt(0, 0, null, { id: 'v1', name: 'Deck antigo', live: { caps: [], viewport: null, classe: null, pagina: null } }),
        phoneAt(0, 0, null, { id: 'nul', name: 'Sem live', live: null })
    ] });
    const oby = Object.fromEntries(odd.run('viewInOptions()').map((o) => [o.classe, o]));
    check('a classe vem da tela medida (classeDe), nunca do nome que o aparelho anunciou; offline, deck antigo e sem live ficam de fora',
        oby['tablet-deitado'].screens.some((x) => x.deviceId === 'liar') && !oby['celular-empe'].screens.some((x) => x.deviceId === 'liar')
        && ['liar', 'off', 'v1', 'nul'].filter((id) => odd.run('viewInOptions()').some((o) => o.screens.some((x) => x.deviceId === id))).join() === 'liar', oby['tablet-deitado'].screens.map((x) => x.deviceId));
    check('o largo 1180×820 do tablet deitado não repete quando um aparelho já tem essa tela', oby['tablet-deitado'].screens.filter((x) => sig(x) === '1180x820').length === 1, oby['tablet-deitado'].screens.map(sig));

    // ---- o botão e o menu
    check('#btn-view-in aparece com um documento no canvas e diz a classe da tela atual', m.el('btn-view-in').hidden === false && /Tablet deitado/.test(m.el('btn-view-in').textContent) && /Ver a face em/.test(m.el('btn-view-in').textContent), m.el('btn-view-in').textContent);
    check('o menu nasce fechado', menu(m).hidden === true && m.el('btn-view-in').getAttribute('aria-expanded') === 'false');
    m.fire(m.el('btn-view-in'), 'click');
    check('clicar abre o menu (aria-expanded) com um grupo por classe, na ordem do motor', menu(m).hidden === false && m.el('btn-view-in').getAttribute('aria-expanded') === 'true' && menu(m).querySelectorAll('.vi-class').map((n) => n.dataset.classe).join() === L.CLASSES.join(), menu(m).querySelectorAll('.vi-class').map((n) => n.dataset.classe));
    const tag = (cls) => group(m, cls).querySelector('.vi-tag').textContent;
    check('perfil: o tablet deitado é "arranjo salvo" e as outras telas "automático" (o perfil não tem ajuste)', tag('tablet-deitado') === 'arranjo salvo' && ['tablet-empe', 'celular-empe', 'celular-deitado', 'celular-baixo'].every((c) => tag(c) === 'automático'), L.CLASSES.map(tag));
    check('o ponto verde só nos aparelhos ao vivo (2), e a tela atual vem marcada (aria-checked)',
        menu(m).querySelectorAll('.vi-dot.is-live').length === 2 && items(m, 'tablet-deitado')[0].querySelector('.vi-dot').classList.contains('is-live') && !items(m, 'tablet-deitado')[1].querySelector('.vi-dot').classList.contains('is-live')
        && menu(m).querySelectorAll('.vi-screen').filter((n) => n.getAttribute('aria-checked') === 'true').length === 1 && items(m, 'tablet-deitado')[0].getAttribute('aria-checked') === 'true');
    check('nenhum texto do menu tem undefined, NaN ou [object', !/undefined|NaN|\[object/.test(menu(m).textContent) && menu(m).textContent.length > 40, menu(m).textContent);
    // o teclado anda pelo menu: querySelectorAll devolve NodeList no navegador (sem indexOf), e o fake o trata assim para o manage.js
    const vis = menu(m).querySelectorAll('.vi-screen');
    const at0 = vis.indexOf(m.run('document.activeElement'));
    check('abrir o menu põe o foco na tela atual (a marcada)', at0 >= 0 && m.run('document.activeElement').getAttribute('aria-checked') === 'true', at0);
    m.fire(m.run('document.activeElement'), 'keydown', { key: 'ArrowDown' });
    check('seta para baixo no menu vai ao item seguinte', vis.indexOf(m.run('document.activeElement')) === (at0 + 1) % vis.length, vis.indexOf(m.run('document.activeElement')));
    m.fire(m.run('document.activeElement'), 'keydown', { key: 'ArrowUp' });
    m.fire(m.run('document.activeElement'), 'keydown', { key: 'ArrowUp' });
    check('seta para cima volta e, no primeiro item, dá a volta ao último', vis.indexOf(m.run('document.activeElement')) === (at0 === 0 ? vis.length - 1 : at0 - 1), vis.indexOf(m.run('document.activeElement')));
    m.fire(m.el('btn-view-in'), 'click');
    check('clicar de novo fecha o menu', menu(m).hidden === true && m.el('btn-view-in').getAttribute('aria-expanded') === 'false');
    await m.run("selectFace('tocando')"); await settle(m);
    m.run("state.faces.tocando.ajuste = { 'celular-empe': { blocos: { prev: { c: 0, r: 0 } } }, 'tablet-empe': { blocos: { capa: { c: 0, r: 0 } } }, 'celular-deitado': { blocos: {} } }; renderViewInButton()");
    m.fire(m.el('btn-view-in'), 'click');
    check('face: a classe com ajuste é "ajustado", as outras "automático" e o tablet deitado segue "arranjo salvo"',
        tag('celular-empe') === 'ajustado' && tag('tablet-empe') === 'ajustado' && tag('celular-baixo') === 'automático' && tag('tablet-deitado') === 'arranjo salvo', L.CLASSES.map(tag));
    check('face: a classe sem nenhum bloco ajustado (blocos vazio) é "automático"', tag('celular-deitado') === 'automático', tag('celular-deitado'));
    m.fire(m.el('btn-view-in'), 'click');
    await m.run("selectProfile('default')"); await settle(m);

    // ---- escolher uma classe derivada
    m.deckSays(READY);
    const n0 = m.posted().length;
    pick(m, 'celular-empe', 1);
    const after = m.posted().slice(n0);
    const iSafe = after.findIndex((x) => x.type === 'safe'), iRel = after.findIndex((x) => x.type === 'relayout');
    check('escolher "Celular em pé" manda ao iframe o safe da tela e o relayout (nessa ordem)', iSafe >= 0 && iRel > iSafe && after[iSafe].safe.join() === '59,0,34,0', after.map((x) => x.type));
    const cv = m.state().canvas;
    check('state.canvas.screen vira a tela escolhida, e o iframe e a escala a seguem', cv.screen.w === 393 && cv.screen.h === 852 && cv.screen.kind === 'example' && m.el('deck-frame').style.width === '393px' && m.el('deck-frame').style.height === '852px' && m.el('deck-frame').style.transform === `scale(${cv.scale})` && cv.scale > 0, [cv.screen, m.el('deck-frame').style.transform]);
    check('a grade do tablet fica escondida (hidden), a camada de alvos aparece e o aparelho vira a tela escalada',
        m.el('device-grid').hidden === true && m.el('derived-targets').hidden === false && m.el('device-wrap').classList.contains('has-deck') && m.el('device-wrap').classList.contains('is-derived')
        && Math.abs(px(m.el('deck-frame').parentNode.style.width) - 393 * cv.scale) < 0.01 && Math.abs(px(m.el('deck-frame').parentNode.style.height) - 852 * cv.scale) < 0.01, [m.el('deck-frame').parentNode.style.width]);
    check('o menu fecha ao escolher, e o botão diz "Celular em pé"', menu(m).hidden === true && /Celular em pé/.test(m.el('btn-view-in').textContent), m.el('btn-view-in').textContent);
    check('a tela do canvas também vale para o gerenciador do teclado: gridMetrics e cellFromPoint não acham célula numa grade escondida', m.run('gridMetrics()') === null && m.run('cellFromPoint(100, 100)') === null);
    check('antes do layout do deck não há alvo nenhum (e a faixa do sistema já está lá)', targets(m).length === 0 && m.el('derived-targets').querySelectorAll('.sys-band').length >= 1);

    // ---- o layout do deck vira alvos, cada um a até 1 px do bloco desenhado
    const prof = m.run('editingProfile()');
    const lay = layoutFor(prof, 'perfil', 'default', 393, 852, [59, 0, 34, 0]);
    check('controle: o motor põe o perfil 4×7 no celular em pé', lay.res.classe === 'celular-empe' && Object.keys(lay.res.porId).length === 4, lay.res.classe);
    m.deckSays(lay.msg);
    const k = m.state().canvas.scale;
    const ts = targets(m);
    check('um .dtarget por bloco, com o id do bloco em data-uid e o índice da tecla em data-index', ts.length === 4 && ts.map((n) => n.dataset.uid).sort().join() === Object.keys(lay.res.porId).sort().join() && ts.every((n) => n.dataset.index !== undefined), ts.map((n) => n.dataset.uid));
    let worst = 0, bad = null;
    for (const n of ts) {
        const b = lay.res.porId[n.dataset.uid];
        const d = Math.max(Math.abs(px(n.style.left) - b.x * k), Math.abs(px(n.style.top) - b.y * k), Math.abs(px(n.style.width) - b.larg * k), Math.abs(px(n.style.height) - b.alt * k));
        if (d > worst) worst = d;
        if (d > 1) bad = { uid: n.dataset.uid, left: n.style.left, b, k };
    }
    check(`cada .dtarget fica a até 1 px do porId × escala (pior desvio ${worst.toFixed(3)} px)`, !bad && worst <= 1, bad);
    check('o .dtarget leva o nome da tecla (aria-label), é botão e é alcançável pelo teclado', ts.every((n) => n.getAttribute('aria-label') && n.getAttribute('role') === 'button' && n.tabIndex >= -1) && ts.find((n) => n.dataset.uid === 'k0').getAttribute('aria-label') === 'Sala', ts.map((n) => n.getAttribute('aria-label')));
    const bands = m.el('derived-targets').querySelectorAll('.sys-band');
    const band = (side) => bands.find((n) => n.dataset.side === side);
    check('faixa do sistema hachurada nas áreas seguras: topo 59 e pé 34 vezes a escala; sem faixa onde a área segura é 0',
        !!band('t') && !!band('b') && !band('l') && !band('r') && Math.abs(px(band('t').style.height) - 59 * k) < 0.01 && Math.abs(px(band('b').style.height) - 34 * k) < 0.01 && Math.abs(px(band('b').style.top) - (852 - 34) * k) < 0.01 && px(band('t').style.top) === 0, bands.map((n) => [n.dataset.side, n.style.height]));
    m.fire(ts.find((n) => n.dataset.uid === 'k0'), 'click'); await settle(m);
    check('clicar num .dtarget seleciona a tecla (inspetor aberto) e o alvo fica .is-selected', m.state().selected === 0 && targets(m).find((n) => n.dataset.uid === 'k0').classList.contains('is-selected') && !targets(m).find((n) => n.dataset.uid === 'k2').classList.contains('is-selected'), m.state().selected);
    // no navegador o mousedown põe o foco no alvo antes do clique: refazer a camada o reencontra numa NodeList (sem find)
    const kfoc = targets(m).find((n) => n.dataset.uid !== 'k0' && n.dataset.uid !== 'k2');
    kfoc.focus();
    m.fire(kfoc, 'click'); await settle(m);
    const aek = m.run('document.activeElement');
    check('clicar num .dtarget que tem o foco seleciona a tecla e o foco volta ao alvo do mesmo bloco', m.state().selected === Number(kfoc.dataset.index) && !!aek && aek.classList.contains('dtarget') && aek.dataset.uid === kfoc.dataset.uid, [m.state().selected, kfoc.dataset.index, aek && aek.dataset && aek.dataset.uid]);
    check('só uma página: uma moldura sem rótulo de continuação e o seletor de páginas escondido', frames(m).length === 1 && !frames(m)[0].querySelector('.page-label') && m.el('page-pager').hidden === true, frames(m).length);
    const f0 = targets(m).find((n) => n.dataset.uid === 'k2');
    f0.focus();
    m.run('fitKeys()');
    const ae = m.run('document.activeElement');
    check('o foco num alvo sobrevive a refazer a camada (mesmo bloco, nó novo)', ae !== f0 && ae.classList.contains('dtarget') && ae.dataset.uid === 'k2' && targets(m).indexOf(ae) >= 0, [ae && ae.dataset && ae.dataset.uid]);

    // ---- layout que não é deste documento ou desta classe não liga os alvos
    const mm = await load();
    mm.deckSays(READY);
    pick(mm, 'celular-empe', 1);
    mm.deckSays(layoutFor(mm.run('editingProfile()'), 'perfil', 'default', 1024, 768).msg);
    check('um layout de outra classe (tablet deitado) não vira alvo no celular em pé', targets(mm).length === 0);
    mm.deckSays(Object.assign({}, layoutFor(mm.run('editingProfile()'), 'perfil', 'default', 393, 852, [59, 0, 34, 0]).msg, { tipo: 'face', id: 'mesa' }));
    check('o layout de uma face não liga os alvos do perfil', targets(mm).length === 0);
    mm.deckSays(layoutFor(mm.run('editingProfile()'), 'perfil', 'default', 393, 852, [59, 0, 34, 0]).msg);
    check('e o do perfil liga', targets(mm).length === 4);

    // ---- perfil em classe derivada: só para ver
    check('perfil no celular em pé: os seletores de tamanho da tecla ficam desligados e o texto manda mudar no tablet deitado', m.el('f-col-span').disabled === true && m.el('f-row-span').disabled === true && /O tamanho se muda no tablet deitado\./.test(m.el('size-where').textContent), [m.el('size-where').textContent]);
    check('perfil no celular em pé: nenhuma alça de tamanho nos alvos (o perfil só muda no tablet deitado) e a dica diz isso',
        m.el('derived-targets').querySelectorAll('.dhandle, [data-handle]').length === 0 && /tablet deitado/.test(m.el('stage-hint').textContent), m.el('stage-hint').textContent);
    check('o perfil não é gravado por ver outra tela: nenhum POST', m.server.posts.length === 0, m.server.posts.length);

    // ---- a prateleira "Fora da face" é do arranjo salvo: some numa classe derivada e volta no tablet deitado
    const sh = await load({ profiles: { default: Object.assign(MAIN47(), { fora: [{ title: 'Sobra', actionId: 'discord:ptt' }] }) } });
    sh.deckSays(READY);
    check('controle: a prateleira com um item aparece no tablet deitado', sh.el('shelf').hidden === false);
    pick(sh, 'celular-empe', 1);
    check('no celular em pé a prateleira some (não há célula para onde voltar)', sh.el('shelf').hidden === true);
    pick(sh, 'tablet-deitado', 0);
    check('de volta ao tablet deitado a prateleira volta', sh.el('shelf').hidden === false);

    // ---- a linha da barra
    const sum = (x) => x.el('stage-summary').textContent;
    const s1 = await load();
    check('resumo: tela do tablet (auto) com o perfil que ele mostra → "● ao vivo no Tablet"', sum(s1) === '4×7 · 4 teclas · embutido · ● ao vivo no Tablet', sum(s1));
    pick(s1, 'celular-empe', 0);
    check('resumo: o celular nesta tela mostrando outro documento → "Celular usa esta tela, com Mesa"', sum(s1) === '4×7 · 4 teclas · embutido · Celular usa esta tela, com Mesa', sum(s1));
    await s1.run("selectFace('mesa')"); await settle(s1);
    check('resumo: o mesmo aparelho, agora com a face que ele mostra no canvas → "● ao vivo no Celular"', /^\d+×\d+ · 7 blocos · face · ● ao vivo no Celular$/.test(sum(s1)), sum(s1));
    pick(s1, 'celular-empe', 1);
    check('resumo: nenhum aparelho nesta tela → "exemplo de 393 × 852"', /· exemplo de 393 × 852$/.test(sum(s1)), sum(s1));
    pick(s1, 'celular-baixo', 0);
    check('resumo: o exemplo do celular deitado baixo traz a medida da tela de exemplo do motor', sum(s1).endsWith(`· exemplo de ${s1.state().canvas.screen.w} × ${s1.state().canvas.screen.h}`) && s1.state().canvas.screen.h < 276 + 100, sum(s1));
    check('nenhum texto da barra tem undefined, NaN ou [object', !/undefined|NaN|\[object/.test(sum(s1) + m.el('btn-view-in').textContent));

    // ---- molduras de continuação e o seletor de páginas (a Tocando no celular deitado baixo tem 2)
    const pf = await load();
    pf.deckSays(READY);
    await pf.run("selectFace('tocando')"); await settle(pf);
    pick(pf, 'celular-baixo', 0);
    const tocando = pf.run('editingProfile()');
    const fl = layoutFor(tocando, 'face', 'tocando', pf.state().canvas.screen.w, pf.state().canvas.screen.h, pf.state().canvas.screen.safe);
    check('controle: o motor dá 2 páginas à Tocando nesta tela', fl.res.classe === 'celular-baixo' && fl.res.paginas.length === 2, [fl.res.classe, fl.res.paginas.length]);
    pf.deckSays(fl.msg);
    const kf = pf.state().canvas.scale;
    check('uma moldura por página: a 1 sem rótulo, a 2 com "Página 2 · continuação", cada uma com os alvos dos blocos dela',
        frames(pf).length === 2 && frames(pf).map((n) => n.dataset.page).join() === '0,1' && !frames(pf)[0].querySelector('.page-label') && frames(pf)[1].querySelector('.page-label').textContent === 'Página 2 · continuação'
        && frames(pf).every((f, i) => f.querySelectorAll('.dtarget').length === Object.values(fl.res.porId).filter((b) => b.pagina === i).length), frames(pf).map((n) => n.querySelectorAll('.dtarget').length));
    check('só a página à mostra fica visível (a 1); o seletor tem um botão por página, com a 1 marcada', frames(pf)[0].hidden === false && frames(pf)[1].hidden === true && pf.el('page-pager').hidden === false
        && pf.el('page-pager').querySelectorAll('.pager-btn').map((n) => n.textContent).join() === 'Página 1,Página 2' && pf.el('page-pager').querySelectorAll('.pager-btn')[0].getAttribute('aria-pressed') === 'true');
    let worstF = 0;
    for (const n of targets(pf)) { const b = fl.res.porId[n.dataset.uid]; worstF = Math.max(worstF, Math.abs(px(n.style.left) - b.x * kf), Math.abs(px(n.style.top) - b.y * kf), Math.abs(px(n.style.width) - b.larg * kf), Math.abs(px(n.style.height) - b.alt * kf)); }
    check(`os alvos de todas as páginas ficam a até 1 px do porId × escala (pior ${worstF.toFixed(3)} px)`, targets(pf).length === 8 && worstF <= 1, worstF);
    const np = pf.posted().length;
    pf.fire(pf.el('page-pager').querySelectorAll('.pager-btn')[1], 'click');
    const pg = pf.posted().slice(np).filter((x) => x.type === 'page').pop();
    check('o botão da página 2 manda ao deck page { tipo: face, id: tocando, n: 1 } e troca a moldura à mostra', !!pg && pg.tipo === 'face' && pg.id === 'tocando' && pg.n === 1 && frames(pf)[1].hidden === false && frames(pf)[0].hidden === true && pf.state().canvas.page === 1, pg);
    pick(pf, 'tablet-deitado', 0);
    check('voltar ao tablet deitado: seletor escondido, página 0 e a grade do tablet de volta', pf.el('page-pager').hidden === true && pf.state().canvas.page === 0 && pf.el('device-grid').hidden === false && !pf.el('device-wrap').classList.contains('is-derived') && pf.el('derived-targets').hidden === true);

    // ---- face em classe derivada: o inspetor ainda muda o arranjo salvo
    await pf.run("selectFace('mesa')"); await settle(pf);
    pick(pf, 'celular-empe', 0);
    pf.run('selectKey(0)'); await settle(pf);
    check('face no celular em pé: os seletores de tamanho seguem ligados (mudam o arranjo salvo) e o texto diz que vale para o arranjo salvo', pf.el('f-col-span').disabled === false && /arranjo salvo/.test(pf.el('size-where').textContent), [pf.el('f-col-span').disabled, pf.el('size-where').textContent]);
    check('face no celular em pé: a dica fala da face se arranjar sozinha', /face/.test(pf.el('stage-hint').textContent) && /sozinha|automático|arranjo salvo/.test(pf.el('stage-hint').textContent), pf.el('stage-hint').textContent);

    // ---- voltar ao tablet deitado desfaz o modo derivado, e o inspetor volta ao normal
    pick(m, 'tablet-deitado', 0);
    check('voltar ao tablet deitado: grade visível, .is-derived fora, alvos limpos e a tela do aparelho de novo', m.el('device-grid').hidden === false && !m.el('device-wrap').classList.contains('is-derived') && m.el('derived-targets').hidden === true && targets(m).length === 0 && m.state().canvas.screen.deviceId === 'dt' && m.state().canvas.layout === null);
    check('...e o perfil volta a poder mudar o tamanho (seletores ligados, texto do arranjo salvo)', m.el('f-col-span').disabled === false && /^Vale para o arranjo salvo/.test(m.el('size-where').textContent), m.el('size-where').textContent);

    // ---- a tela escolhida sobrevive aos aparelhos que chegam, e o aparelho escolhido acompanha a rotação
    const sv = await load();
    sv.deckSays(READY);
    pick(sv, 'celular-empe', 1);
    await sv.run(`handleServerMessage(${JSON.stringify({ event: 'devices', devices: [tabletAt(1180, 820), PHONE()] })})`);
    check('um evento de aparelhos não tira a tela escolhida (o exemplo 393×852 continua)', sv.state().canvas.screen.w === 393 && sv.state().canvas.screen.kind === 'example', sv.state().canvas.screen);
    pick(sv, 'celular-empe', 0);
    check('escolhido o celular (aparelho), a tela é a dele', sv.state().canvas.screen.deviceId === 'ph' && sv.state().canvas.screen.w === 390, sv.state().canvas.screen);
    const nr = sv.posted().length;
    await sv.run(`handleServerMessage(${JSON.stringify({ event: 'devices', devices: [tabletAt(1180, 820), phoneAt(844, 390, [0, 47, 21, 47])] })})`);
    check('o celular girou (844×390): a tela do canvas o acompanha, esquece o layout velho e manda o safe novo', sv.state().canvas.screen.w === 844 && sv.state().canvas.screen.h === 390 && sv.state().canvas.layout === null && sv.posted().slice(nr).some((x) => x.type === 'safe' && x.safe.join() === '0,47,21,47')
        && /Celular deitado/.test(sv.el('btn-view-in').textContent), [sv.state().canvas.screen, sv.el('btn-view-in').textContent]);
    await sv.run(`handleServerMessage(${JSON.stringify({ event: 'devices', devices: [tabletAt(1180, 820)] })})`);
    check('o aparelho escolhido saiu do ar: a tela fica como estava (não pula para outra)', sv.state().canvas.screen.w === 844 && sv.state().canvas.screen.h === 390, sv.state().canvas.screen);

    // ---- clicar num aparelho da lateral
    const sd = await load({ devices: [tabletAt(1024, 768), PHONE(), phoneAt(0, 0, null, { id: 'off', name: 'Desligado', online: false, live: null })] });
    const row = (id) => sd.el('sb-devices').querySelectorAll('.sb-device').find((n) => n.dataset.device === id);
    sd.deckSays(READY);
    check('lateral: a linha do aparelho em uso no canvas vem realçada (.is-viewed) e só ela', row('dt').classList.contains('is-viewed') && !row('ph').classList.contains('is-viewed') && !row('off').classList.contains('is-viewed'));
    sd.fire(row('ph'), 'click');
    check('lateral: clicar no celular põe a tela dele no canvas e realça a linha dele', sd.state().canvas.screen.deviceId === 'ph' && sd.state().canvas.screen.w === 390 && row('ph').classList.contains('is-viewed') && !row('dt').classList.contains('is-viewed'), sd.state().canvas.screen);
    sd.fire(row('dt').querySelector('.dev-manage'), 'click');
    check('lateral: clicar no interruptor "Pode gerenciar" não muda a tela do canvas', sd.state().canvas.screen.deviceId === 'ph');
    sd.fire(row('off'), 'click');
    check('lateral: o aparelho sem tela medida (desligado) não muda a tela do canvas', sd.state().canvas.screen.deviceId === 'ph');
    sd.fire(row('dt'), 'keydown', { key: 'Enter', target: row('dt') });
    check('lateral: Enter na linha também escolhe a tela do aparelho', sd.state().canvas.screen.deviceId === 'dt' && row('dt').classList.contains('is-viewed'), sd.state().canvas.screen);
    row('ph').focus();
    sd.fire(row('ph'), 'click');
    const aer = sd.run('document.activeElement');
    check('lateral: clicar na linha que tem o foco refaz a lista, troca a tela e devolve o foco à linha do mesmo aparelho (NodeList sem find)',
        sd.state().canvas.screen.deviceId === 'ph' && !!aer && aer.classList.contains('sb-device') && aer.dataset.device === 'ph' && sd.el('sb-devices').contains(aer), [sd.state().canvas.screen.deviceId, aer && aer.dataset && aer.dataset.device]);
    check('...e o inspetor de tamanho acompanha a nova tela (a face segue no canvas, os seletores do perfil ligados)', sd.el('f-col-span').disabled === false, sd.el('f-col-span').disabled);

    // ---- o perfil no celular da config chega ao deck da prévia quando o canvas mostra o celular
    const cfg = await load({ config: { ui: { deck: { perfilCelular: 'em-fila' } } } });
    cfg.deckSays(READY);
    const cfgGets = () => cfg.server.log.filter((e) => e.method === 'GET' && e.path === '/api/config').length;
    check('controle: o PC não lê a config só para abrir o gerenciador', cfgGets() === 0, cfgGets());
    const nc = cfg.posted().length;
    pick(cfg, 'celular-empe', 1); await settle(cfg);
    check('escolher o celular em pé lê a config uma vez e manda ao deck o deckConfig com perfilCelular em-fila',
        cfgGets() === 1 && cfg.posted().slice(nc).some((x) => x.msg && x.msg.event === 'deckConfig' && x.msg.perfilCelular === 'em-fila'), [cfgGets(), cfg.posted().slice(nc).map((x) => x.type)]);
    pick(cfg, 'celular-baixo', 0); await settle(cfg);
    check('e não lê de novo na próxima tela', cfgGets() === 1, cfgGets());
    const quick = await load({ config: { ui: { deck: { perfilCelular: 'em-fila' } } } });
    pick(quick, 'celular-empe', 1); pick(quick, 'celular-baixo', 0); pick(quick, 'celular-deitado', 0); await settle(quick);
    check('três telas derivadas escolhidas antes de a config chegar leem a config uma vez só', quick.server.log.filter((e) => e.method === 'GET' && e.path === '/api/config').length === 1);
    const plain = await load({ config: { ui: { deck: { perfilCelular: 'em-fila' } } } });
    pick(plain, 'tablet-deitado', 1); await settle(plain);
    check('uma tela do tablet deitado (o largo) não precisa do perfil no celular: a config não é lida', plain.server.log.filter((e) => e.method === 'GET' && e.path === '/api/config').length === 0 && plain.state().canvas.screen.w === 1180);

    // ---- o aparelho (iPad com permissão) também escolhe a tela
    const ipad = await load({ session: DEVICE_SESSION, config: { ui: { deck: { perfilCelular: 'por-linha' } } } });
    check('o gerenciador de um aparelho com permissão também tem o "Ver a face em"', ipad.el('btn-view-in').hidden === false && ipad.run('viewInOptions()').length === 5);

    // ---- o largo 1180×820 de uma face: o deck desenha a variante larga (Mesa 7×4), que não é a grade 6×4 que o gerenciador edita
    const wd = await load();
    wd.deckSays(READY);
    await wd.run("selectFace('mesa')"); await settle(wd);
    pick(wd, 'tablet-deitado', 1);
    const wscreen = wd.state().canvas.screen;
    const mesa = wd.run('editingProfile()');
    const wl = layoutFor(mesa, 'face', 'mesa', wscreen.w, wscreen.h, wscreen.safe);
    check('controle: a 1180×820 o motor desenha a Mesa na variante larga (7×4), e o arranjo salvo é 6×4', wscreen.w === 1180 && wl.res.classe === 'tablet-deitado' && wl.res.grade.larga === true && wl.msg.grade.cols === 7 && mesa.cols === 6, [wscreen.w, wl.res.grade.cols, mesa.cols]);
    wd.deckSays(wl.msg);
    const wk = wd.state().canvas.scale;
    const wt = targets(wd);
    let wworst = 0;
    for (const n of wt) { const b = wl.res.porId[n.dataset.uid]; wworst = b ? Math.max(wworst, Math.abs(px(n.style.left) - b.x * wk), Math.abs(px(n.style.top) - b.y * wk), Math.abs(px(n.style.width) - b.larg * wk), Math.abs(px(n.style.height) - b.alt * wk)) : 99; }
    check(`a face na tela larga mostra o deck e um alvo por bloco na posição da variante larga (pior ${wworst.toFixed(3)} px), e a grade 6×4 fica escondida`,
        wd.el('device-wrap').classList.contains('has-deck') && wd.el('device-wrap').classList.contains('is-derived') && wd.el('device-grid').hidden === true && wd.el('derived-targets').hidden === false
        && wt.length === Object.keys(wl.res.porId).length && wt.length > 0 && wworst <= 1, [wd.el('device-wrap')._classes, wd.el('device-grid').hidden, wt.length, wworst]);
    check('na variante larga só se vê: nenhum bloco tem alça de tamanho, e a dica diz que é a variante larga e onde mudar o arranjo',
        wd.el('derived-targets').querySelectorAll('.dhandle').length === 0 && /variante larga/.test(wd.el('stage-hint').textContent) && /1100/.test(wd.el('stage-hint').textContent), wd.el('stage-hint').textContent);
    wd.fire(wt[0], 'click'); await settle(wd);
    check('clicar num bloco da larga seleciona a tecla do documento, e os seletores de tamanho (que mudariam a base, não a larga) ficam desligados com o motivo',
        wd.state().selected === Number(wt[0].dataset.index) && wd.el('f-col-span').disabled === true && wd.el('f-row-span').disabled === true && /variante larga/.test(wd.el('size-where').textContent), [wd.state().selected, wd.el('f-col-span').disabled, wd.el('size-where').textContent]);
    pick(wd, 'tablet-deitado', 0);
    check('voltar ao tablet de 1024×768: a grade 6×4 volta, sem alvos derivados, e os seletores de tamanho voltam a ligar',
        wd.el('device-grid').hidden === false && !wd.el('device-wrap').classList.contains('is-derived') && wd.el('derived-targets').hidden === true && wd.el('f-col-span').disabled === false && /^Vale para o arranjo salvo/.test(wd.el('size-where').textContent), wd.el('size-where').textContent);
    await wd.run("selectProfile('default')"); await settle(wd);
    pick(wd, 'tablet-deitado', 1);
    const wp = wd.run('editingProfile()');
    const wpl = layoutFor(wp, 'perfil', 'default', 1180, 820, [0, 0, 0, 0]);
    wd.deckSays(wpl.msg);
    check('controle: o perfil não tem variante larga, então a 1180×820 segue na grade dele, em cima do deck', wpl.msg.grade.cols === wp.cols && wd.el('device-wrap').classList.contains('has-deck') && !wd.el('device-wrap').classList.contains('is-derived') && wd.el('device-grid').hidden === false && targets(wd).length === 0);

    // ---- o manage.js
    check('o manage.js não escreve Apple, macOS, SF Pro ou SF Symbols na interface', !/\b(Apple|macOS|SF Pro|SF Symbols)\b/.test(js) && !/\b(Apple|macOS|SF Pro|SF Symbols)\b/.test(html.replace(/<style[\s\S]*?<\/style>/g, '')));
});

section('13 ajuste', async () => {
    const L = require('../../web/layout.js');
    const { DEFAULT_FACES } = require('../../src/faceDefaults');
    const { normalizeAjuste } = require('../../src/docModel');
    const clone = (o) => JSON.parse(JSON.stringify(o));
    const html = read('manage.html');
    const css = read('manage.css');
    const js = read('manage.js');
    const FACES = () => Object.fromEntries(['mesa', 'tocando', 'sistema'].map((id) => [id, Object.assign(clone(DEFAULT_FACES[id]), { overridden: false })]));
    const CE = 'celular-empe';
    const SAFE = [59, 0, 34, 0];
    const LEFT = 300, TOP = 120;
    const load = (extra) => loadWith(Object.assign({ frame: true, profiles: { default: MAIN47() }, faces: FACES(), devices: [tabletAt(1024, 768)] }, extra || {}));
    const settle = async (m) => { m.advance(10); await m.settle(); };
    const menu = (m) => m.el('view-in-menu');
    const pick = (m, classe, i = 0) => {
        if (menu(m).hidden) m.fire(m.el('btn-view-in'), 'click');
        const g = menu(m).querySelectorAll('.vi-class').find((n) => n.dataset.classe === classe);
        m.fire(g.querySelectorAll('.vi-screen')[i], 'click');
    };
    const targets = (m) => m.el('derived-targets').querySelectorAll('.dtarget');
    const target = (m, uid) => targets(m).find((n) => n.dataset.uid === uid) || null;
    const layoutFor = (doc, tipo, w, h, safe, ajustes) => {
        const res = L.calcular(tipo === 'face' ? Object.assign({}, doc, { tipo: 'face', id: String(doc.id).replace(/^face:/, '') }) : { tipo: 'perfil', id: doc.id, cols: doc.cols, rows: doc.rows, keys: doc.keys }, { w, h, safe }, { pele: 'v2', reservaTopo: tipo === 'face' ? 0 : 39, ajustes });
        const g = res.grade;
        const porId = {};
        for (const k of Object.keys(res.porId)) { const b = res.porId[k]; porId[k] = { c: b.c, r: b.r, w: b.w, h: b.h, x: b.x, y: b.y, larg: b.larg, alt: b.alt, pagina: b.pagina }; }
        return { res, grade: g, msg: { matdeckPreview: 1, type: 'layout', tipo, id: tipo === 'face' ? String(doc.id).replace(/^face:/, '') : doc.id, classe: res.classe, vp: { w, h, safe: { t: safe[0], r: safe[1], b: safe[2], l: safe[3] } },
            grade: { cols: g.cols, rows: g.rows, cw: g.cw, ch: g.ch, gap: g.gap, ox: g.ox, oy: g.oy }, paginas: res.paginas.map((pg) => ({ alvos: pg.alvos, blocos: pg.blocos.map((b) => b.id) })), porId, avisos: [] } };
    };
    // O que o deck da prévia faria: calcula o layout do documento (com o ajuste dele) e o entrega ao gerenciador
    const deckLay = (m) => {
        const p = m.run('editingProfile()');
        const face = /^face:/.test(p.id);
        const sc = m.state().canvas.screen;
        const lay = layoutFor(p, face ? 'face' : 'perfil', sc.w, sc.h, sc.safe, face ? p.ajuste : undefined);
        m.deckSays(lay.msg);
        return lay;
    };
    const rect = (m) => { const k = m.state().canvas.scale, sc = m.state().canvas.screen; return { left: LEFT, top: TOP, width: sc.w * k, height: sc.h * k, right: LEFT + sc.w * k, bottom: TOP + sc.h * k }; };
    // Abre a face no celular em pé (tela de exemplo 393×852), com o layout do deck já entregue e o retângulo da camada na tela
    const open = async (extra, faceId = 'tocando') => {
        const m = await load(extra);
        m.deckSays(READY);
        await m.run(`selectFace('${faceId}')`); await settle(m);
        pick(m, CE, 0);
        m.el('derived-targets')._rect = () => rect(m);
        const lay = deckLay(m);
        return { m, lay };
    };
    const centerOf = (m, b) => { const k = m.state().canvas.scale; return { x: LEFT + (b.x + b.larg / 2) * k, y: TOP + (b.y + b.alt / 2) * k }; };
    const cellPt = (m, g, c, r) => { const k = m.state().canvas.scale; return { x: LEFT + (g.ox + c * (g.cw + g.gap) + g.cw / 2) * k, y: TOP + (g.oy + r * (g.ch + g.gap) + g.ch / 2) * k }; };
    const cornerPt = (m, b) => { const k = m.state().canvas.scale; return { x: LEFT + (b.x + b.larg - 4) * k, y: TOP + (b.y + b.alt - 4) * k }; };
    const adjustMsgs = (m) => m.posted().filter((x) => x.type === 'adjust');
    const faceDoc = (m) => m.run('editingProfile()');
    const lastToast = (m) => m.toasts[m.toasts.length - 1] || null;
    const posts = (m) => m.server.posts.filter((x) => x.kind === 'face');
    const entry = (m, uid, cls = CE) => { const a = faceDoc(m).ajuste; return a && a[cls] && a[cls].blocos ? a[cls].blocos[uid] : undefined; };

    // ---- o HTML e o CSS
    check('manage.html: a faixa #adjust-bar com o botão #btn-back-auto e o símbolo do alfinete existem', /id="adjust-bar"/.test(html) && /id="btn-back-auto"/.test(html) && /id="i-pin"/.test(html) && /id="adjust-bar"[^>]*hidden/.test(html));
    check('manage.css: .dhandle, .bpin, .cedeu, .cbadge, .adj-drop e a faixa #adjust-bar existem; o alvo ajustado não perde o toque (touch-action: none)',
        /\.dhandle\s*\{/.test(css) && /\.bpin\s*\{/.test(css) && /\.dtarget\.cedeu\s*\{/.test(css) && /\.cbadge\s*\{/.test(css) && /\.adj-drop\s*\{/.test(css) && /\.adjust-bar\s*\{/.test(css) && /\.dtarget\s*\{[^}]*touch-action:\s*none/.test(css));

    // ---- a face no celular em pé: cada bloco tem a alça de tamanho, nada está ajustado ainda
    const { m, lay } = await open();
    check('controle: o motor põe a Tocando no celular em pé com a Anterior na linha 7 (célula 0, 6), sem ajuste', lay.res.classe === CE && lay.msg.porId.prev.c === 0 && lay.msg.porId.prev.r === 6 && faceDoc(m).ajuste === undefined, lay.msg.porId.prev);
    check('face no celular em pé: um .dtarget por bloco e cada um com a alça de tamanho (.dhandle)', targets(m).length === 8 && targets(m).every((n) => n.querySelectorAll('.dhandle').length === 1), targets(m).map((n) => n.querySelectorAll('.dhandle').length));
    check('sem ajuste: nenhum alfinete, ninguém cedeu e a faixa #adjust-bar fica escondida', m.el('derived-targets').querySelectorAll('.bpin').length === 0 && m.el('derived-targets').querySelectorAll('.cedeu').length === 0 && m.el('adjust-bar').hidden === true);
    check('as funções do ajuste existem: adjustBlock, backToAuto e AJUSTE_CLASSES (sem o tablet deitado)', m.run('typeof adjustBlock') === 'function' && m.run('typeof backToAuto') === 'function' && m.run('AJUSTE_CLASSES').join() === 'tablet-empe,celular-empe,celular-deitado,celular-baixo');

    // ---- o bloco novo ainda sem uid (o provisório só da prévia) tem alvo na tela derivada: clicável, sem alça, sem gravar nada
    {
        const { m: nb } = await open(undefined, 'mesa');
        await nb.run('clearKey(5)'); await settle(nb);
        await nb.run("assignAction(5, { id: 'discord:ptt', label: 'Falar', icon: 'mic', kind: 'action' })"); await settle(nb);
        const sentLf = nb.posted().filter((x) => x.type === 'server' && x.msg && x.msg.event === 'loadFace').pop().msg;
        const sc = nb.state().canvas.screen;
        nb.deckSays(layoutFor(sentLf, 'face', sc.w, sc.h, sc.safe).msg);
        const novo = targets(nb).find((n) => /^novo/.test(n.dataset.uid));
        check('o bloco novo sem uid tem um alvo no celular em pé, ligado à tecla 5, com o nome dela e sem alça de ajuste (só depois do 1º salvamento)',
            !!novo && novo.dataset.index === '5' && novo.getAttribute('aria-label') === 'Falar' && novo.querySelectorAll('.dhandle').length === 0 && targets(nb).filter((n) => n.dataset.index === undefined).length === 0, targets(nb).map((n) => [n.dataset.uid, n.dataset.index]));
        check('o automático para comparar (quem cedeu) também conhece o bloco novo, com o mesmo id do deck', Object.keys(nb.run('faceLayoutFor(editingProfile(), state.canvas.layout, undefined)').porId).indexOf(novo.dataset.uid) >= 0, novo.dataset.uid);
        nb.fire(novo, 'click'); await settle(nb);
        check('clicar no alvo do bloco novo seleciona a tecla 5, e o documento segue sem uid nem ajuste', nb.state().selected === 5 && faceDoc(nb).keys.find((k) => k.index === 5).uid === undefined && faceDoc(nb).ajuste === undefined, nb.state().selected);
    }

    // ---- arrastar um bloco: o ajuste da classe, inteiro e válido, e nada mais muda
    const keys0 = clone(faceDoc(m).keys);
    const prevB = lay.msg.porId.prev, g0 = lay.msg.grade;
    const from = centerOf(m, prevB), to = cellPt(m, g0, 0, 0);
    const nPosted = m.posted().length;
    m.drag(target(m, 'prev'), from, [{ x: from.x + 3, y: from.y - 3 }, { x: from.x - 4, y: from.y - 60 }], { release: false });
    const drop = m.el('derived-targets').querySelectorAll('.adj-drop');
    check('durante o arrasto uma moldura mostra para onde o bloco vai (a célula de baixo do ponteiro) e nada foi gravado', drop.length === 1 && faceDoc(m).ajuste === undefined && m.server.posts.length === 0, drop.length);
    m.fireWindow('pointermove', { pointerId: 1, clientX: to.x, clientY: to.y });
    const drop2 = m.el('derived-targets').querySelectorAll('.adj-drop')[0];
    check('a moldura acompanha o ponteiro até a célula 0, 0 (data-c, data-r e o tamanho do bloco)', !!drop2 && drop2.dataset.c === '0' && drop2.dataset.r === '0' && drop2.dataset.w === '1' && drop2.dataset.h === '1', drop2 && drop2.dataset);
    m.fireWindow('pointerup', { pointerId: 1, clientX: to.x, clientY: to.y });
    check('soltar grava doc.ajuste[celular-empe].blocos.prev = { c: 0, r: 0, w: 1, h: 1, pagina: 0 } (os cinco campos, inteiros)', JSON.stringify(entry(m, 'prev')) === JSON.stringify({ c: 0, r: 0, w: 1, h: 1, pagina: 0 }), faceDoc(m).ajuste);
    check('a moldura some e o arrasto acaba', m.el('derived-targets').querySelectorAll('.adj-drop').length === 0 && m.run('adrag') === null);
    check('o gesto abriu um passo do Desfazer e a barra de salvamento marca pendente', m.state().undo.get('face:tocando').length === 1 && m.state().saveState === 'dirty' && m.el('btn-undo').disabled === false, m.state().saveState);
    const adj = adjustMsgs(m);
    check('o iframe recebeu adjust com o valor gravado (as ajustes de todas as classes da face)', adj.length >= 1 && JSON.stringify(adj[adj.length - 1].ajustes) === JSON.stringify(faceDoc(m).ajuste), adj.map((x) => x.ajustes));
    await settle(m);
    const afterDoc = m.posted().slice(nPosted).filter((x) => x.msg && x.msg.event === 'loadFace').pop();
    check('o documento que o deck recebe de novo (loadFace) leva o ajuste', !!afterDoc && JSON.stringify(afterDoc.msg.ajuste) === JSON.stringify(faceDoc(m).ajuste), afterDoc && afterDoc.msg.ajuste);
    check('o adjust sai antes da loadFace (o deck já tem o valor quando o documento chega)', (() => { const t = m.posted().slice(nPosted).map((x) => (x.type === 'adjust' ? 'a' : (x.msg && x.msg.event === 'loadFace' ? 'f' : ''))).join(''); return t.indexOf('a') >= 0 && t.indexOf('f') > t.indexOf('a'); })(), m.posted().slice(nPosted).map((x) => x.type));
    const t1 = lastToast(m);
    check('o 1º gesto avisa "Criado um ajuste só no celular em pé: …" e que o tablet deitado não mudou, com Desfazer', !!t1 && /^Criado um ajuste só no celular em pé: Anterior /.test(t1.msg) && /O tablet deitado não mudou\.$/.test(t1.msg) && !!t1.action && t1.action.label === 'Desfazer', t1 && t1.msg);
    check('o aviso fala de quem cedeu espaço (a capa perde uma linha) e não tem undefined, NaN nem [object', /Cederam espaço: Capa −1 linha/.test(t1.msg) && !/undefined|NaN|\[object/.test(t1.msg), t1.msg);
    m.advance(700); await m.settle();
    const post = posts(m)[0];
    check('o salvamento automático grava em /api/faces/tocando com baseRev, o ajuste só da classe usada e as teclas intactas (o tablet deitado não muda)',
        posts(m).length === 1 && post.id === 'tocando' && post.status === 200 && Number.isInteger(post.body.baseRev) && Object.keys(post.body.ajuste).join() === CE && JSON.stringify(post.body.keys) === JSON.stringify(keys0), posts(m).map((x) => [x.id, x.status, x.body.ajuste]));
    check('o ajuste do POST passa na validação do servidor sem perder nada (normalizeAjuste devolve o mesmo)', JSON.stringify(normalizeAjuste(post.body.ajuste, post.body.keys)) === JSON.stringify(post.body.ajuste), normalizeAjuste(post.body.ajuste, post.body.keys));
    check('o servidor falso guardou o ajuste e a face passou a ser do dono', JSON.stringify(m.server.faces.tocando.ajuste) === JSON.stringify(post.body.ajuste));

    // ---- o deck responde com o layout novo: alfinete, quem cedeu, a faixa
    const lay1 = deckLay(m);
    const pinned = m.el('derived-targets').querySelectorAll('.bpin');
    check('com o layout novo: um alfinete (.bpin) só no bloco ajustado, dentro do alvo dele', pinned.length === 1 && target(m, 'prev').querySelectorAll('.bpin').length === 1 && target(m, 'prev').classList.contains('is-pinned'), pinned.length);
    const ced = m.el('derived-targets').querySelectorAll('.cedeu');
    check('quem cedeu espaço (.cedeu) é só a capa, com o selo .cbadge "−1 linha"; o layout do deck e o automático calculado aqui concordam',
        lay1.msg.porId.capa.h === 3 && ced.length === 1 && ced[0].dataset.uid === 'capa' && ced[0].querySelectorAll('.cbadge').length === 1 && ced[0].querySelector('.cbadge').textContent === '−1 linha', ced.map((n) => [n.dataset.uid, n.textContent]));
    const bar = m.el('adjust-bar');
    check('a faixa diz "ajustado nesta tela: Anterior. O resto segue o automático." e oferece Voltar ao automático', bar.hidden === false && /ajustado nesta tela: Anterior\. O resto segue o automático\./.test(bar.textContent) && /Voltar ao automático/.test(m.el('btn-back-auto').textContent) && !/undefined|NaN|\[object/.test(bar.textContent), bar.textContent);
    check('o alvo ajustado continua alinhado com o layout (a até 1 px do porId × escala) e o alvo de quem cedeu também', (() => {
        const k = m.state().canvas.scale; let worst = 0;
        for (const n of targets(m)) { const b = lay1.res.porId[n.dataset.uid]; worst = Math.max(worst, Math.abs(parseFloat(n.style.left) - b.x * k), Math.abs(parseFloat(n.style.top) - b.y * k), Math.abs(parseFloat(n.style.width) - b.larg * k), Math.abs(parseFloat(n.style.height) - b.alt * k)); }
        return worst <= 1;
    })());
    m.fire(m.el('btn-view-in'), 'click');
    check('o menu "Ver a face em" marca o celular em pé como "ajustado" e o tablet deitado segue "arranjo salvo"', menu(m).querySelectorAll('.vi-class').find((n) => n.dataset.classe === CE).querySelector('.vi-tag').textContent === 'ajustado' && menu(m).querySelectorAll('.vi-class').find((n) => n.dataset.classe === 'tablet-deitado').querySelector('.vi-tag').textContent === 'arranjo salvo');
    m.fire(m.el('btn-view-in'), 'click');
    m.fire(target(m, 'hora'), 'click');
    check('o clique que o navegador manda logo depois de soltar o arrasto não seleciona o bloco', m.state().selected === null, m.state().selected);

    // ---- redimensionar pela alça: o 2º gesto não repete o aviso do 1º
    const nT = m.toasts.length;
    const lb = lay1.msg.porId.prev;
    const hStart = cornerPt(m, lb), hEnd = cellPt(m, lay1.msg.grade, 1, 1);
    m.drag(target(m, 'prev').querySelector('.dhandle'), hStart, [{ x: hStart.x + 8, y: hStart.y + 8 }, hEnd], { pointerId: 2 });
    check('arrastar a alça até a célula 1, 1 grava o tamanho 2 × 2 e deixa o lugar (0, 0)', JSON.stringify(entry(m, 'prev')) === JSON.stringify({ c: 0, r: 0, w: 2, h: 2, pagina: 0 }), entry(m, 'prev'));
    check('o 2º gesto não diz "Criado um ajuste" (o ajuste da classe já existia) e fala do tamanho novo', m.toasts.length > nT && !/Criado um ajuste/.test(lastToast(m).msg) && /Anterior passou a 2×2 só no celular em pé\./.test(lastToast(m).msg), lastToast(m).msg);

    // ---- o Desfazer volta ao automático
    check('o Desfazer do aviso volta um passo (a Anterior vai a 1 × 1 de novo) e o botão da barra o segue', (() => { const t = lastToast(m); return t.action.run() !== false && JSON.stringify(entry(m, 'prev')) === JSON.stringify({ c: 0, r: 0, w: 1, h: 1, pagina: 0 }); })(), entry(m, 'prev'));
    m.run('undo()'); await settle(m);
    check('mais um Desfazer tira o ajuste da face (a chave ajuste sai do documento) e o adjust do deck volta a ir sem ajuste', faceDoc(m).ajuste === undefined && (() => { const a = adjustMsgs(m); return JSON.stringify(a[a.length - 1].ajustes) === '{}'; })(), faceDoc(m).ajuste);
    m.advance(700); await m.settle();
    check('o POST depois do Desfazer vai sem a chave ajuste', posts(m).length >= 2 && !('ajuste' in posts(m)[posts(m).length - 1].body), posts(m).map((x) => 'ajuste' in x.body));
    deckLay(m);
    check('sem ajuste de novo: nenhum alfinete, ninguém cedeu, a faixa some e o menu volta a "automático"', m.el('derived-targets').querySelectorAll('.bpin').length === 0 && m.el('derived-targets').querySelectorAll('.cedeu').length === 0 && m.el('adjust-bar').hidden === true);

    // ---- sempre dentro da grade da tela (4 × 8 no celular em pé)
    const cl = await open();
    check('um lugar fora da grade é preso à borda: coluna 9 vira a 3 (a Anterior tem 1 de largura)', cl.m.run("adjustBlock('celular-empe', 'prev', { c: 9, r: 0, w: 1, h: 1, pagina: 0 })") === true && entry(cl.m, 'prev').c === 3, entry(cl.m, 'prev'));
    check('um tamanho maior que a grade é preso a ela: 9 colunas viram 4 e o lugar sobe para a coluna 0', cl.m.run("adjustBlock('celular-empe', 'prev', { c: 3, r: 0, w: 9, h: 20, pagina: 0 })") === true && JSON.stringify(entry(cl.m, 'prev')) === JSON.stringify({ c: 0, r: 0, w: 4, h: 8, pagina: 0 }), entry(cl.m, 'prev'));
    check('o ajuste preso à grade passa na validação do servidor', JSON.stringify(normalizeAjuste(faceDoc(cl.m).ajuste, faceDoc(cl.m).keys)) === JSON.stringify(faceDoc(cl.m).ajuste));

    // ---- o que a faixa, o alfinete e quem cedeu dizem quando o motor devolve o ajuste ao automático
    const nf = await open();
    nf.m.run(`(() => { const p = editingProfile(); p.ajuste = { 'celular-empe': { blocos: { capa: { c: 0, r: 5, w: 4, h: 6, pagina: 0 } } } }; })()`);
    nf.m.run('renderAll()'); await settle(nf.m); deckLay(nf.m);
    check('ajuste que não cabe nesta tela (o motor o devolve ao automático): sem alfinete e a faixa diz que ficou automático', nf.m.el('derived-targets').querySelectorAll('.bpin').length === 0 && nf.m.el('derived-targets').querySelectorAll('.is-pinned').length === 0 && nf.m.el('adjust-bar').hidden === false && /o ajuste não cabe nesta tela e ficou automático\./.test(nf.m.el('adjust-bar').textContent) && !/ajustado nesta tela/.test(nf.m.el('adjust-bar').textContent), nf.m.el('adjust-bar').textContent);
    nf.m.run(`(() => { const p = editingProfile(); p.ajuste['celular-empe'].blocos.prev = { c: 0, r: 0, w: 1, h: 1, pagina: 0 }; })()`);
    nf.m.run('renderAll()'); await settle(nf.m); deckLay(nf.m);
    check('com um ajuste que cabe e outro que não: a faixa fala dos dois', /ajustado nesta tela: Anterior\. O resto segue o automático\./.test(nf.m.el('adjust-bar').textContent) && /Capa não coube e ficou automático\./.test(nf.m.el('adjust-bar').textContent) && nf.m.el('derived-targets').querySelectorAll('.bpin').length === 1, nf.m.el('adjust-bar').textContent);
    const sm = await open();
    sm.m.run(`(() => { const p = editingProfile(); p.ajuste = { 'celular-empe': { blocos: { capa: { c: 0, r: 0, w: 4, h: 2, pagina: 0 } } } }; })()`);
    sm.m.run('renderAll()'); await settle(sm.m); const sl = deckLay(sm.m);
    check('controle: o ajuste que encolhe a capa (4 × 2) cabe e o motor o respeita', sl.msg.porId.capa.h === 2 && sl.msg.porId.capa.r === 0, sl.msg.porId.capa);
    check('o bloco ajustado que ficou menor que no automático tem o alfinete e NÃO é "quem cedeu" (o tamanho foi escolha do dono)', target(sm.m, 'capa').classList.contains('is-pinned') && !target(sm.m, 'capa').classList.contains('cedeu') && target(sm.m, 'capa').querySelectorAll('.cbadge').length === 0 && sm.m.el('derived-targets').querySelectorAll('.cedeu').length === 0, sm.m.el('derived-targets').querySelectorAll('.cedeu').map((n) => n.dataset.uid));
    sm.m.run(`(() => { const p = editingProfile(); p.ajuste = { 'celular-empe': { blocos: { prev: { c: 0, r: 0, w: 1, h: 1, pagina: 0 } } } }; })()`);
    sm.m.run('renderAll()'); await settle(sm.m);
    const crafted = layoutFor(sm.m.run('editingProfile()'), 'face', 393, 852, SAFE, faceDoc(sm.m).ajuste);
    crafted.msg.porId.hora = Object.assign({}, crafted.msg.porId.hora, { w: crafted.msg.porId.hora.w - 1 });
    crafted.msg.porId.capa = Object.assign({}, crafted.msg.porId.capa, { w: 3, h: 2 });
    sm.m.deckSays(crafted.msg);
    const cd = (uid) => (target(sm.m, uid).querySelector('.cbadge') || { textContent: null }).textContent;
    check('quem cedeu só na largura diz "−1 coluna"; quem cedeu nos dois eixos diz as duas coisas', cd('hora') === '−1 coluna' && cd('capa') === '−2 linhas −1 coluna', [cd('hora'), cd('capa')]);
    check('quem cedeu espaço tem isso no nome do alvo para o leitor de tela (e o alfinete, ajustado)', /cedeu espaço/.test(target(sm.m, 'hora').getAttribute('aria-label')) && /ajustado nesta tela/.test(target(sm.m, 'prev').getAttribute('aria-label')) && !/ajustado|cedeu/.test(target(sm.m, 'vol').getAttribute('aria-label')), target(sm.m, 'hora').getAttribute('aria-label'));

    // ---- Voltar ao automático: tira só a chave da classe
    const bk = await open();
    bk.m.run(`(() => { const p = editingProfile(); p.ajuste = { 'celular-empe': { blocos: { prev: { c: 0, r: 0, w: 1, h: 1, pagina: 0 } } }, 'tablet-empe': { blocos: { vol: { c: 0, r: 0, w: 3, h: 1, pagina: 0 } } } }; })()`);
    bk.m.run('renderAll()'); await settle(bk.m);
    deckLay(bk.m);
    check('com dois ajustes (celular em pé e tablet em pé), a faixa desta tela só fala dos blocos desta tela', bk.m.el('adjust-bar').hidden === false && /Anterior/.test(bk.m.el('adjust-bar').textContent) && !/Volume/.test(bk.m.el('adjust-bar').textContent), bk.m.el('adjust-bar').textContent);
    bk.m.fire(bk.m.el('btn-back-auto'), 'click'); await settle(bk.m);
    check('Voltar ao automático apaga só a classe desta tela e o outro ajuste fica', JSON.stringify(Object.keys(faceDoc(bk.m).ajuste)) === '["tablet-empe"]' && bk.m.state().undo.get('face:tocando').length === 1, faceDoc(bk.m).ajuste);
    check('o adjust ao deck leva o que sobrou e a faixa some', JSON.stringify(adjustMsgs(bk.m).pop().ajustes) === JSON.stringify(faceDoc(bk.m).ajuste) && bk.m.el('adjust-bar').hidden === true);
    check('sem nada a desfazer, backToAuto não faz nada nem abre passo (devolve false)', bk.m.run("backToAuto('celular-baixo')") === false && bk.m.state().undo.get('face:tocando').length === 1);
    bk.m.run("backToAuto('tablet-empe')");
    check('quando o ajuste fica vazio ele sai do documento (a chave ajuste some)', faceDoc(bk.m).ajuste === undefined && !('ajuste' in JSON.parse(JSON.stringify(faceDoc(bk.m)))));
    bk.m.advance(700); await bk.m.settle();
    check('o POST do Voltar ao automático vai sem ajuste', posts(bk.m).length >= 1 && !('ajuste' in posts(bk.m)[posts(bk.m).length - 1].body), posts(bk.m).map((x) => 'ajuste' in x.body));
    check('Voltar ao automático é um passo do Desfazer: um Desfazer traz o ajuste de volta', (() => { bk.m.run('undo()'); return !!faceDoc(bk.m).ajuste && !!faceDoc(bk.m).ajuste['tablet-empe']; })(), faceDoc(bk.m).ajuste);

    // ---- o botão da faixa
    const bb = await open();
    bb.m.run(`(() => { const p = editingProfile(); p.ajuste = { 'celular-empe': { blocos: { prev: { c: 0, r: 0, w: 1, h: 1, pagina: 0 } } } }; })()`);
    bb.m.run('renderAll()'); await settle(bb.m); deckLay(bb.m);
    bb.m.fire(bb.m.el('btn-back-auto'), 'click'); await settle(bb.m);
    check('o botão #btn-back-auto da faixa volta ao automático (a chave ajuste sai e o iframe recebe adjust vazio)', faceDoc(bb.m).ajuste === undefined && JSON.stringify(adjustMsgs(bb.m).pop().ajustes) === '{}');

    // ---- o ajuste acompanha a face que está no canvas e o deck que recarrega
    const lv = await open();
    lv.m.run(`(() => { const p = editingProfile(); p.ajuste = { 'celular-empe': { blocos: { prev: { c: 0, r: 0, w: 1, h: 1, pagina: 0 } } } }; })()`);
    lv.m.run('renderAll()'); await settle(lv.m);
    check('com ajuste na face, o deck da prévia o recebe junto do documento', JSON.stringify(adjustMsgs(lv.m).pop().ajustes) === JSON.stringify(faceDoc(lv.m).ajuste), adjustMsgs(lv.m).length);
    const nAdj = adjustMsgs(lv.m).length;
    lv.m.run('renderAll()'); await settle(lv.m);
    check('o mesmo ajuste não é mandado de novo a cada envio do documento', adjustMsgs(lv.m).length === nAdj, [adjustMsgs(lv.m).length, nAdj]);
    await lv.m.run("selectFace('mesa')"); await settle(lv.m);
    check('trocar para uma face sem ajuste manda o adjust vazio (o deck não leva o ajuste da outra face)', JSON.stringify(adjustMsgs(lv.m).pop().ajustes) === '{}' && lv.m.el('adjust-bar').hidden === true, adjustMsgs(lv.m).pop());
    await lv.m.run("selectFace('tocando')"); await settle(lv.m);
    check('e de volta à face ajustada o adjust volta com o ajuste dela', JSON.stringify(adjustMsgs(lv.m).pop().ajustes) === JSON.stringify(faceDoc(lv.m).ajuste));
    const nBefore = adjustMsgs(lv.m).length;
    lv.m.deckSays(READY); await settle(lv.m);
    check('o deck que recarrega (ready de novo) recebe o ajuste outra vez', adjustMsgs(lv.m).length === nBefore + 1 && JSON.stringify(adjustMsgs(lv.m).pop().ajustes) === JSON.stringify(faceDoc(lv.m).ajuste), [adjustMsgs(lv.m).length, nBefore]);

    // ---- a página do bloco se mantém: a continuação do celular deitado baixo (a Tocando tem 2 páginas)
    const pg = await load();
    pg.deckSays(READY);
    await pg.run("selectFace('tocando')"); await settle(pg);
    pick(pg, 'celular-baixo', 0);
    pg.el('derived-targets')._rect = () => rect(pg);
    const pl = deckLay(pg);
    pg.run('setCanvasPage(1)');
    const second = Object.keys(pl.msg.porId).filter((id) => pl.msg.porId[id].pagina === 1);
    check('controle: a Tocando no celular deitado baixo tem blocos na página 2', pl.res.classe === 'celular-baixo' && second.length > 0, [pl.res.classe, second]);
    const uid2 = second[0], b2 = pl.msg.porId[uid2], c2 = centerOf(pg, b2);
    const kp = pg.state().canvas.scale, pitch = (pl.msg.grade.cw + pl.msg.grade.gap) * kp;
    pg.drag(target(pg, uid2), c2, [{ x: c2.x + 10, y: c2.y }, { x: c2.x + pitch, y: c2.y }], { release: false });
    const dropEl = pg.el('derived-targets').querySelectorAll('.adj-drop')[0];
    check('a moldura do destino fica na página do bloco (a 2ª), não na primeira', !!dropEl && dropEl.parentNode.dataset.page === '1', dropEl && dropEl.parentNode.dataset);
    pg.fireWindow('pointerup', { pointerId: 1, clientX: c2.x + pitch, clientY: c2.y });
    check('arrastar um bloco da página 2 uma célula para a direita grava a página dele (pagina 1) e o lugar novo', !!entry(pg, uid2, 'celular-baixo') && entry(pg, uid2, 'celular-baixo').pagina === 1 && entry(pg, uid2, 'celular-baixo').c === b2.c + 1 && entry(pg, uid2, 'celular-baixo').r === b2.r, entry(pg, uid2, 'celular-baixo') || faceDoc(pg).ajuste);

    // ---- o tablet deitado e as classes que não aceitam ajuste
    const td = await open();
    check('adjustBlock no tablet deitado não cria nada (devolve false)', td.m.run("adjustBlock('tablet-deitado', 'prev', { c: 0, r: 0, w: 1, h: 1, pagina: 0 })") === false && faceDoc(td.m).ajuste === undefined && td.m.state().undo.get('face:tocando') === undefined);
    check('adjustBlock com classe inventada, uid inexistente ou campo inválido também devolve false', ['ninguem', '__proto__'].every((c) => td.m.run(`adjustBlock(${JSON.stringify(c)}, 'prev', { c: 0, r: 0, w: 1, h: 1, pagina: 0 })`) === false)
        && td.m.run("adjustBlock('celular-empe', 'fantasma', { c: 0, r: 0, w: 1, h: 1, pagina: 0 })") === false
        && td.m.run("adjustBlock('celular-empe', 'prev', { c: -1, r: 0, w: 1, h: 1, pagina: 0 })") === false
        && td.m.run("adjustBlock('celular-empe', 'prev', { c: 0.5, r: 0, w: 1, h: 1, pagina: 0 })") === false
        && td.m.run("adjustBlock('celular-empe', 'prev', { c: 0, r: 0, w: 0, h: 1, pagina: 0 })") === false
        && td.m.run("adjustBlock('celular-empe', 'prev', { c: 0, r: 0, w: 1, h: 1, pagina: 'x' })") === false && faceDoc(td.m).ajuste === undefined);
    pick(td.m, 'tablet-deitado', 0);
    check('no tablet deitado a camada dos alvos some e não há alça (o arranjo salvo é o da grade)', td.m.el('derived-targets').hidden === true && targets(td.m).length === 0 && td.m.el('adjust-bar').hidden === true);
    td.m.run('moveKey(28, 31)'); await settle(td.m);
    check('mover um bloco no tablet deitado muda o arranjo salvo (as teclas) e nunca cria ajuste', faceDoc(td.m).ajuste === undefined && faceDoc(td.m).keys.find((k) => k.uid === 'prev').index === 31, faceDoc(td.m).keys.find((k) => k.uid === 'prev'));
    td.m.advance(700); await td.m.settle();
    check('o POST do tablet deitado vai sem ajuste', posts(td.m).length === 1 && !('ajuste' in posts(td.m)[0].body));

    // ---- outros gestos: mesma célula, Esc, toque e teclado
    const og = await open();
    const ob = og.lay.msg.porId.prev, oc = centerOf(og.m, ob);
    og.m.drag(target(og.m, 'prev'), oc, [{ x: oc.x + 12, y: oc.y }, oc]);
    check('soltar na mesma célula não cria ajuste, passo, aviso nem POST', faceDoc(og.m).ajuste === undefined && og.m.state().undo.get('face:tocando') === undefined && og.m.server.posts.length === 0 && og.m.toasts.length === 0 && adjustMsgs(og.m).length === 0, [faceDoc(og.m).ajuste, og.m.toasts.length]);
    og.m.drag(target(og.m, 'prev'), oc, [{ x: oc.x + 12, y: oc.y }, cellPt(og.m, og.lay.msg.grade, 0, 0)], { release: false, pointerId: 3 });
    og.m.fireWindow('keydown', { key: 'Escape' });
    og.m.fireWindow('pointerup', { pointerId: 3, clientX: cellPt(og.m, og.lay.msg.grade, 0, 0).x, clientY: cellPt(og.m, og.lay.msg.grade, 0, 0).y });
    check('Esc no meio do arrasto cancela: nada é gravado e a moldura some', faceDoc(og.m).ajuste === undefined && og.m.el('derived-targets').querySelectorAll('.adj-drop').length === 0 && og.m.run('adrag') === null);
    og.m.fire(target(og.m, 'prev'), 'pointerdown', { pointerType: 'touch', button: 0, clientX: oc.x, clientY: oc.y, pointerId: 4 });
    og.m.fireWindow('pointermove', { pointerId: 4, clientX: oc.x, clientY: oc.y - 90 });
    og.m.fireWindow('pointerup', { pointerId: 4, clientX: oc.x, clientY: oc.y - 90 });
    check('no toque, mover antes de segurar não é arrasto (é rolagem): nada é gravado', faceDoc(og.m).ajuste === undefined && og.m.run('adrag') === null);
    const tg = cellPt(og.m, og.lay.msg.grade, 0, 3);
    og.m.fire(target(og.m, 'prev'), 'pointerdown', { pointerType: 'touch', button: 0, clientX: oc.x, clientY: oc.y, pointerId: 5 });
    og.m.advance(260);
    og.m.fireWindow('pointermove', { pointerId: 5, clientX: tg.x, clientY: tg.y });
    og.m.fireWindow('pointerup', { pointerId: 5, clientX: tg.x, clientY: tg.y });
    check('no toque, segurar 250 ms e arrastar até a célula 0, 3 grava o lugar novo', JSON.stringify(entry(og.m, 'prev')) === JSON.stringify({ c: 0, r: 3, w: 1, h: 1, pagina: 0 }), entry(og.m, 'prev'));
    check('o touchmove é barrado durante o arrasto do bloco (a página não rola) e solto depois', (() => {
        const l = og.m.doc._listenerOpts.filter((x) => x.type === 'touchmove');
        return l.length >= 1 && l.every((x) => x.opts && x.opts.passive === false);
    })());

    const kb = await open();
    kb.m.fire(target(kb.m, 'hora'), 'click');
    check('um clique comum num bloco o seleciona (sem arrasto antes)', kb.m.state().selected === faceDoc(kb.m).keys.find((k) => k.uid === 'hora').index, kb.m.state().selected);
    const kt = target(kb.m, 'prev');
    kt.focus();
    const toastsBefore = kb.m.toasts.length;
    kb.m.key(kt, 'ArrowUp');
    check('seta para cima num bloco o sobe uma linha (grava o lugar novo, inteiro)', JSON.stringify(entry(kb.m, 'prev')) === JSON.stringify({ c: 0, r: 5, w: 1, h: 1, pagina: 0 }), entry(kb.m, 'prev'));
    deckLay(kb.m);
    check('o 1º gesto pelo teclado avisa (Criado um ajuste…) e os seguintes ficam só na região viva, sem aviso novo', kb.m.toasts.length === toastsBefore + 1 && /^Criado um ajuste/.test(lastToast(kb.m).msg), kb.m.toasts.length - toastsBefore);
    kb.m.key(target(kb.m, 'prev'), 'ArrowRight', { shiftKey: true });
    check('Shift + seta para a direita cresce uma coluna e o lugar fica (sem aviso novo)', JSON.stringify(entry(kb.m, 'prev')) === JSON.stringify({ c: 0, r: 5, w: 2, h: 1, pagina: 0 }) && kb.m.toasts.length === toastsBefore + 1, entry(kb.m, 'prev'));
    deckLay(kb.m);
    kb.m.key(target(kb.m, 'prev'), 'ArrowLeft');
    check('seta para a esquerda na borda não anda nem grava passo', JSON.stringify(entry(kb.m, 'prev')) === JSON.stringify({ c: 0, r: 5, w: 2, h: 1, pagina: 0 }) && kb.m.state().undo.get('face:tocando').length === 2, kb.m.state().undo.get('face:tocando').length);
    kb.m.key(target(kb.m, 'prev'), 'ArrowLeft', { shiftKey: true }); deckLay(kb.m);
    kb.m.key(target(kb.m, 'prev'), 'ArrowLeft', { shiftKey: true });
    check('Shift + seta para a esquerda encolhe até 1 coluna e para (nunca zero)', entry(kb.m, 'prev').w === 1 && kb.m.state().undo.get('face:tocando').length === 3, entry(kb.m, 'prev'));
    check('o foco do teclado continua no bloco depois de refazer a camada', (() => { deckLay(kb.m); const a = kb.m.run('document.activeElement'); return !!a && a.dataset && a.dataset.uid === 'prev'; })());
    check('o gesto de teclado é anunciado na região viva', /Anterior/.test(kb.m.el('grid-live').textContent) && !/undefined|NaN/.test(kb.m.el('grid-live').textContent), kb.m.el('grid-live').textContent);

    // ---- a faixa não julga o ajuste contra o layout velho: entre gravar e o deck devolver o layout novo ela conta o bloco como posto
    {
        const wt = await open();
        const sc = wt.m.state().canvas.screen;
        const bar = wt.m.el('adjust-bar');
        wt.m.run("adjustBlock('celular-empe', 'prev', { c: 0, r: 0, w: 1, h: 1, pagina: 0 })");
        check('logo depois de gravar, com o layout velho ainda em mãos, a faixa diz "ajustado nesta tela: Anterior" (não "não cabe", que a região viva leria em voz alta)',
            bar.hidden === false && /ajustado nesta tela: Anterior\. O resto segue o automático\./.test(bar.textContent) && !/não cabe|não coube/.test(bar.textContent), bar.textContent);
        deckLay(wt.m);
        check('com o layout novo (o motor respeitou o ajuste) a faixa segue dizendo o mesmo, e o alfinete aparece', /ajustado nesta tela: Anterior\./.test(bar.textContent) && !/não cabe/.test(bar.textContent) && wt.m.el('derived-targets').querySelectorAll('.bpin').length === 1, bar.textContent);
        wt.m.run("adjustBlock('celular-empe', 'prev', { c: 2, r: 3, w: 1, h: 1, pagina: 0 })");
        check('um 2º ajuste também espera: até o layout novo chegar a faixa não diz que não coube', /ajustado nesta tela: Anterior\./.test(bar.textContent) && !/não cabe|não coube/.test(bar.textContent), bar.textContent);
        wt.m.deckSays(layoutFor(faceDoc(wt.m), 'face', sc.w, sc.h, sc.safe, undefined).msg); // o motor não respeitou o ajuste: o layout volta ao automático
        check('quando o layout novo chega e o bloco não está onde o dono o pôs, a faixa corrige: o ajuste não cabe e ficou automático', /o ajuste não cabe nesta tela e ficou automático\./.test(bar.textContent) && !/ajustado nesta tela/.test(bar.textContent) && wt.m.el('derived-targets').querySelectorAll('.bpin').length === 0, bar.textContent);
        wt.m.run("nudgeBlock('prev', GRID_ARROWS.ArrowRight, false)");
        check('as setas seguem a mesma regra: a faixa espera o layout novo', /ajustado nesta tela: Anterior\./.test(bar.textContent) && !/não cabe|não coube/.test(bar.textContent), bar.textContent);
    }

    // ---- durante o arrasto: a página não rola, a grade não se refaz, e soltar fora da tela cancela
    const du = await open();
    const dp = du.lay.msg.porId.prev, dc = centerOf(du.m, dp);
    du.m.drag(target(du.m, 'prev'), dc, [{ x: dc.x + 12, y: dc.y - 30 }], { release: false, pointerId: 7 });
    const tm = (m2) => { const ev = { type: 'touchmove', cancelable: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; m2.doc._dispatch(ev); return ev.defaultPrevented; };
    check('com o arrasto ativo o touchmove é barrado e a grade fica ocupada (não se refaz debaixo do gesto)', tm(du.m) === true && du.m.run('gridBusy()') === true && du.m.run('adrag').active === true);
    du.m.run('cancelGridGestures()');
    check('cancelGridGestures (trocar de documento ou de tela) desfaz o gesto: moldura some, touchmove livre', du.m.run('adrag') === null && du.m.el('derived-targets').querySelectorAll('.adj-drop').length === 0 && tm(du.m) === false && du.m.run('gridBusy()') === false);
    du.m.fireWindow('pointerup', { pointerId: 7, clientX: dc.x, clientY: dc.y - 200 });
    check('e o pointerup que vem depois não grava nada', faceDoc(du.m).ajuste === undefined && du.m.server.posts.length === 0);
    du.m.drag(target(du.m, 'prev'), dc, [{ x: dc.x + 12, y: dc.y - 30 }, { x: LEFT - 40, y: dc.y - 200 }], { pointerId: 8 });
    check('soltar fora da tela do canvas cancela (nada é gravado, nem preso à borda)', faceDoc(du.m).ajuste === undefined && du.m.run('adrag') === null && du.m.toasts.length === 0, faceDoc(du.m).ajuste);
    du.m.fire(target(du.m, 'prev'), 'pointerdown', { pointerType: 'mouse', button: 2, clientX: dc.x, clientY: dc.y, pointerId: 9 });
    check('o botão da direita não começa o arrasto', du.m.run('adrag') === null);
    du.m.fire(target(du.m, 'prev'), 'pointerdown', { pointerType: 'mouse', button: 0, clientX: dc.x, clientY: dc.y, pointerId: 10 });
    du.m.fire(target(du.m, 'prev'), 'pointerdown', { pointerType: 'mouse', button: 0, clientX: dc.x + 5, clientY: dc.y, pointerId: 11 });
    check('um 2º pointerdown com o gesto aberto não abre outro gesto (fica o primeiro)', du.m.run('adrag').pointerId === 10);
    du.m.fireWindow('pointerup', { pointerId: 10, clientX: dc.x, clientY: dc.y });
    check('soltar sem ter movido não é arrasto: nada é gravado', du.m.run('adrag') === null && faceDoc(du.m).ajuste === undefined && du.m.server.posts.length === 0);
    const armed = await open();
    armed.m.run("state.armed = { id: 'discord:ptt', label: 'PTT' }");
    const ac = centerOf(armed.m, armed.lay.msg.porId.prev);
    armed.m.drag(target(armed.m, 'prev'), ac, [{ x: ac.x + 12, y: ac.y - 60 }, cellPt(armed.m, armed.lay.msg.grade, 0, 0)], { pointerId: 12 });
    check('com uma ação da biblioteca armada o alvo não é arrastado (o toque é para atribuir)', armed.m.run('adrag') === null && faceDoc(armed.m).ajuste === undefined);

    // ---- o perfil em classe derivada só é visto: nada é gravado (decisão 6 do controlador)
    const UIDS = ['sala', 'foco', 'ptt', 'mic'];
    const withUid = Object.assign(MAIN47(), { keys: MAIN47().keys.map((k, i) => Object.assign({ uid: UIDS[i] }, k)) });
    const pr = await load({ profiles: { default: withUid } });
    pr.deckSays(READY);
    pick(pr, CE, 0);
    pr.el('derived-targets')._rect = () => rect(pr);
    const play = deckLay(pr);
    const pt0 = targets(pr)[0];
    check('controle: o perfil no celular em pé tem os alvos (com uid) e nenhuma alça', targets(pr).length === 4 && targets(pr).every((n) => UIDS.indexOf(n.dataset.uid) >= 0) && pr.el('derived-targets').querySelectorAll('.dhandle').length === 0 && pr.el('adjust-bar').hidden === true);
    const pb = play.msg.porId[pt0.dataset.uid], pc = centerOf(pr, pb);
    pr.drag(pt0, pc, [{ x: pc.x + 10, y: pc.y }, cellPt(pr, play.msg.grade, 2, 4)]);
    check('arrastar um alvo do perfil não grava ajuste, não cria passo e não manda POST', faceDoc(pr).ajuste === undefined && pr.state().undo.get('default') === undefined && pr.server.posts.length === 0 && adjustMsgs(pr).every((x) => JSON.stringify(x.ajustes) === '{}'), faceDoc(pr).ajuste);
    check('adjustBlock num perfil (mesmo com uid) devolve false (o perfil só muda de lugar no tablet deitado)', pr.run("adjustBlock('celular-empe', 'sala', { c: 0, r: 0, w: 1, h: 1, pagina: 0 })") === false && faceDoc(pr).ajuste === undefined && pr.run('canAdjust(editingProfile(), "celular-empe")') === false);
    pr.key(pt0, 'ArrowDown');
    check('as setas num alvo de perfil também não gravam (só selecionam ou nada)', faceDoc(pr).ajuste === undefined && pr.server.posts.length === 0);
    check('o perfil não é "ajustado" no menu: a etiqueta fica "automático"', (() => { pr.fire(pr.el('btn-view-in'), 'click'); const t = menu(pr).querySelectorAll('.vi-class').find((n) => n.dataset.classe === CE).querySelector('.vi-tag').textContent; pr.fire(pr.el('btn-view-in'), 'click'); return t === 'automático'; })());

    // ---- face editada em outro lugar enquanto se arrasta, e documento trocado no meio do gesto
    const sw = await open();
    const sb = sw.lay.msg.porId.prev, sc = centerOf(sw.m, sb);
    sw.m.drag(target(sw.m, 'prev'), sc, [{ x: sc.x + 12, y: sc.y - 40 }], { release: false, pointerId: 6 });
    await sw.m.run("selectFace('mesa')"); await settle(sw.m);
    sw.m.fireWindow('pointerup', { pointerId: 6, clientX: sc.x, clientY: sc.y - 200 });
    check('trocar de face no meio do arrasto cancela o gesto: nada é gravado em nenhuma das duas', sw.m.run('adrag') === null && sw.m.state().faces.tocando.ajuste === undefined && sw.m.state().faces.mesa.ajuste === undefined && sw.m.server.posts.length === 0);

    // ---- o bloco ajustado vai para a prateleira "Fora da face": o ajuste fica no documento (volta com o bloco), mas já não conta na faixa nem no menu
    const orf = await open();
    await orf.m.run("adjustBlock('celular-empe', 'prev', { c: 0, r: 0, w: 2, h: 1, pagina: 0 })");
    deckLay(orf.m);
    check('(preparo) com o bloco Anterior ajustado, a faixa fala dele e o menu marca o celular em pé como "ajustado"', orf.m.el('adjust-bar').hidden === false && /ajustado nesta tela: Anterior/.test(orf.m.el('adjust-text').textContent) && orf.m.run("viewInTag('celular-empe', editingProfile())") === 'ajustado', [orf.m.el('adjust-text').textContent, orf.m.run("viewInTag('celular-empe', editingProfile())")]);
    await orf.m.run("(() => { const p = editingProfile(); const i = p.keys.findIndex(k => k && k.uid === 'prev'); p.fora = [shelfCopy(p.keys[i])].concat(foraOf(p)); p.keys[i] = { index: p.keys[i].index, title: '' }; markDirty(); renderAll(); })()");
    check('o bloco ajustado foi para Fora da face: a faixa some e não fala de "Bloco"', orf.m.el('adjust-bar').hidden === true && !/Bloco/.test(orf.m.el('adjust-text').textContent), [orf.m.el('adjust-bar').hidden, orf.m.el('adjust-text').textContent]);
    check('e o menu "Ver a face em" volta a "automático" (nenhum bloco da face tem ajuste)', orf.m.run("viewInTag('celular-empe', editingProfile())") === 'automático', orf.m.run("viewInTag('celular-empe', editingProfile())"));
    check('o ajuste não é apagado do documento: ele volta com o bloco', !!entry(orf.m, 'prev') && entry(orf.m, 'prev').w === 2, faceDoc(orf.m).ajuste);
    await orf.m.run("(() => { const p = editingProfile(); const i = p.keys.findIndex(k => k && k.index === 0); const item = p.fora[0]; p.fora = []; p.keys[i] = Object.assign({}, item, { index: p.keys[i].index }); markDirty(); renderAll(); })()");
    check('o bloco que volta da prateleira recupera o ajuste: a faixa e o menu o contam de novo', orf.m.el('adjust-bar').hidden === false && /ajustado nesta tela: Anterior/.test(orf.m.el('adjust-text').textContent) && orf.m.run("viewInTag('celular-empe', editingProfile())") === 'ajustado', [orf.m.el('adjust-text').textContent, orf.m.run("viewInTag('celular-empe', editingProfile())")]);

    // ---- o motor, o servidor e o texto
    check('a dica da face numa classe derivada ensina a arrastar o bloco e a alça, e diz que o tablet deitado não muda', (() => { const hint = m.el('stage-hint').textContent; return /arraste/i.test(hint) && /alça/.test(hint) && /tablet deitado/.test(hint) && /sozinha|automático/.test(hint); })(), m.el('stage-hint').textContent);
    check('o manage.js não escreve Apple, macOS, SF Pro ou SF Symbols na interface (ajuste)', !/\b(Apple|macOS|SF Pro|SF Symbols)\b/.test(js) && !/\b(Apple|macOS|SF Pro|SF Symbols)\b/.test(html.replace(/<style[\s\S]*?<\/style>/g, '')));
    check('nenhum texto novo da interface tem undefined, NaN ou [object', !/undefined|NaN|\[object/.test(m.el('adjust-bar').textContent + m.el('stage-hint').textContent + m.toasts.map((t) => t.msg).join(' ')), m.toasts.map((t) => t.msg));
});

(async () => {
    for (const s of sections) {
        try { await s.fn(); } catch (e) { check(s.name + ': sem exceção', false, String(e && e.stack || e).split('\n').slice(0, 4).join(' | ')); }
    }
    console.log(fails ? `\n${fails} check(s) falharam` : '\nTodos os checks passaram');
    process.exit(fails ? 1 : 0);
})();
