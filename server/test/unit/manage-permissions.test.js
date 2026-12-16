// Permissão de gerenciar por aparelho (fase 4 do V2, Grupo 1).
//  Seção 1, registro e rota (Tarefa 1):
//  - DeviceRegistry: `gerenciar` no publicView, update({ name?, gerenciar? }) e canManage(id), lido do registro na hora;
//  - POST /api/devices/:id e GET /api/session com `gerenciar`; o hello `Manage` fora do `live`; o 4403 só no gerenciador;
//    `broadcastManagers` (o `devices` vai ao PC e ao gerenciador de um aparelho com permissão; o `pairing` só ao PC).
//  Seção 2, guarda e Ajustes (Tarefa 2):
//  - manageAccess.js (puro): MANAGE_PATHS e managerAllowed (lista explícita, regex ancorada), CONFIG_PC_ONLY, configForDevice e
//    forbiddenConfigPaths; as listas acompanham o manage.html (campos de senha) e os DEFAULTS (nomes de segredo, caminho e endereço);
//  - servidor em processo, com o papel do aparelho trocado por um cabeçalho de teste: /manage, /api/config filtrado, POST com chave
//    proibida recusado (403, sem gravar) e o aviso do /manage sem permissão.
//  Seção 7, prateleira (Tarefa 7): o campo aditivo doc.fora sobrevive ao POST /api/presets/:id e volta igual no GET. Desde a Tarefa 10 o servidor o valida (docModel.normalizeFora).
//  Seção 10, faces (Tarefa 10): as rotas /api/faces entram no MANAGE_PATHS (GET, POST e DELETE; nada além) e, em processo, o aparelho com
//  gerenciar lê, grava e restaura a face; sem gerenciar, 403.
// Cada tarefa seguinte acrescenta uma seção (`section(nome, fn)`); as seções do servidor dividem o mesmo processo.
// Servidor em processo (plataforma darwin com o helper falso) em pastas temporárias, como o deck-hello.test.js.
// Uso: node manage-permissions.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');
const fakeHelper = require('../fake-helper');
const auth = require('../../src/auth');

let fails = 0, total = 0;
const out = console.log;
const logged = [];
const check = (n, ok, extra) => { total++; out((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 5000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) return false; await sleep(25); } return true; };

const sections = [];
const section = (name, fn) => sections.push({ name, fn });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'matdeck-perm-'));
const sock = path.join(tmp, 'p.sock');
const port = 25000 + Math.floor(Math.random() * 1000);
const request = (method, p, obj, extraHeaders) => new Promise((resolve) => {
    const body = obj === undefined ? null : JSON.stringify(obj);
    const headers = Object.assign(body === null ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }, extraHeaders || {});
    const r = http.request({ host: '127.0.0.1', port, path: p, method, headers }, (rs) => {
        let b = '';
        rs.on('data', (c) => { b += c; });
        rs.on('end', () => { let data = null; try { data = JSON.parse(b); } catch (e) { /* corpo não JSON */ } resolve({ status: rs.statusCode, data, raw: b }); });
    });
    r.on('error', (e) => resolve({ status: 0, data: { error: e.message }, raw: '' }));
    r.end(body === null ? undefined : body);
});

// ---------------------------------------------------------------- seção 1: registro (puro)
section('1 registro (puro)', async () => {
    const f = path.join(tmp, 'reg', 'devices.json');
    const reg = new auth.DeviceRegistry(f);
    const { device, token } = reg.create({ name: 'Tablet de teste', ip: '192.168.0.20' });
    const changes = [];
    reg.on('change', () => changes.push(1));

    check('publicView traz gerenciar: false para um aparelho criado agora', device.gerenciar === false && reg.get(device.id).gerenciar === false && reg.list()[0].gerenciar === false, device);
    check('publicView não traz o tokenHash', !('tokenHash' in device) && !('tokenHash' in reg.list()[0]) && JSON.stringify(reg.list()).indexOf('tokenHash') < 0);
    check('canManage é falso de partida e para id desconhecido', reg.canManage(device.id) === false && reg.canManage('nada') === false && reg.canManage(undefined) === false);

    const r1 = reg.update(device.id, { gerenciar: true });
    check('update gerenciar: true devolve o publicView com gerenciar: true', !!r1 && r1.gerenciar === true && r1.id === device.id && !('tokenHash' in r1), r1);
    check('canManage(id) vira true', reg.canManage(device.id) === true);
    check('update grava e emite change uma vez', changes.length === 1, changes.length);
    check('findByToken devolve o publicView com gerenciar', (reg.findByToken(token) || {}).gerenciar === true);

    const n = changes.length;
    const r2 = reg.update(device.id, { gerenciar: 'sim' });
    check('gerenciar que não é booleano não muda nada', !!r2 && r2.gerenciar === true && reg.canManage(device.id) === true && changes.length === n, r2);
    for (const bad of [1, 0, null, 'true', [], {}]) reg.update(device.id, { gerenciar: bad });
    check('nenhum valor não booleano muda a permissão', reg.canManage(device.id) === true && changes.length === n);
    reg.update(device.id, { gerenciar: true });
    check('o mesmo valor não regrava nem emite change', changes.length === n);
    reg.update(device.id, {});
    check('corpo vazio não regrava', changes.length === n);

    const r3 = reg.update(device.id, { name: '  Tablet  ' });
    check('name é aparado', !!r3 && r3.name === 'Tablet' && reg.get(device.id).name === 'Tablet' && changes.length === n + 1, r3);
    const r4 = reg.update(device.id, { name: 'x'.repeat(100) });
    check('name é cortado em 60 caracteres', r4.name.length === 60, r4.name.length);
    const m = changes.length;
    reg.update(device.id, { name: '   ' });
    reg.update(device.id, { name: '' });
    reg.update(device.id, { name: 42 });
    check('name vazio ou que não é texto é ignorado', reg.get(device.id).name.length === 60 && changes.length === m, reg.get(device.id).name);
    const r5 = reg.update(device.id, { name: 'Sala', gerenciar: false });
    check('name e gerenciar no mesmo update', r5.name === 'Sala' && r5.gerenciar === false && reg.canManage(device.id) === false);
    check('update de id desconhecido devolve null', reg.update('nada', {}) === null && reg.update('nada', { gerenciar: true }) === null && reg.update(undefined, {}) === null);
    check('update ignora chaves de fora (tokenHash, id, ip)', (() => {
        const before = JSON.stringify(reg.devices[0]);
        reg.update(device.id, { tokenHash: 'x', id: 'y', ip: '1.1.1.1', createdAt: 1 });
        return JSON.stringify(reg.devices[0]) === before;
    })());

    check('o arquivo gravado tem modo 0600', (fs.statSync(f).mode & 0o777) === 0o600, (fs.statSync(f).mode & 0o777).toString(8));
    reg.update(device.id, { gerenciar: true });
    const again = new auth.DeviceRegistry(f);
    check('a permissão sobrevive a recarregar o arquivo', again.canManage(device.id) === true && again.get(device.id).gerenciar === true);
    check('canManage lê o registro na hora, nunca um cache', (() => {
        again.devices[0].gerenciar = false;
        const off = again.canManage(device.id) === false;
        again.devices[0].gerenciar = true;
        return off && again.canManage(device.id) === true;
    })());
    // O classifyRequest devolve o publicView: a guarda enxerga who.device.gerenciar sem mexer nela
    const fakeReq = { socket: { remoteAddress: '192.168.0.20' }, headers: { [auth.HEADER_NAME]: token } };
    const who = auth.classifyRequest(fakeReq, again);
    check('classifyRequest: o aparelho chega com gerenciar', who.role === 'device' && who.device.gerenciar === true && !('tokenHash' in who.device), who);
    again.update(device.id, { gerenciar: false });
    check('classifyRequest lê a permissão a cada pedido', auth.classifyRequest(fakeReq, again).device.gerenciar === false);
});

// ---------------------------------------------------------------- seção 1: rota, sessão, hello e fechamento (servidor)
section('1 rota, sessão, hello Manage e 4403 (servidor em processo)', async (ctx) => {
    const { server, open, serverSide, hello } = ctx;
    const dev = server.devices.create({ name: 'Tablet', ip: '192.168.0.20' }).device;
    const dev2 = server.devices.create({ name: 'Celular', ip: '192.168.0.21' }).device;
    const listed = async (id) => (((await request('GET', '/api/devices')).data || {}).devices || []).find((d) => d.id === id) || {};

    check('GET /api/devices traz gerenciar: false', (await listed(dev.id)).gerenciar === false);
    const bad = await request('POST', `/api/devices/${dev.id}`, [1]);
    check('POST com corpo que é lista dá 400', bad.status === 400, bad);
    check('POST com corpo sem name texto nem gerenciar booleano dá 400', (await Promise.all([{}, { name: 5 }, { gerenciar: 'sim' }, { gerenciar: 1 }, { x: true }]
        .map((b) => request('POST', `/api/devices/${dev.id}`, b)))).every((r) => r.status === 400));
    check('POST sem corpo dá 400', (await request('POST', `/api/devices/${dev.id}`)).status === 400);
    const nf = await request('POST', '/api/devices/nada', { gerenciar: true });
    check('id desconhecido dá 404 com a mensagem', nf.status === 404 && nf.data && nf.data.success === false && nf.data.error === 'Dispositivo não encontrado', nf);
    check('nada mudou com os pedidos ruins', (await listed(dev.id)).gerenciar === false);

    const ok = await request('POST', `/api/devices/${dev.id}`, { gerenciar: true });
    check('POST { gerenciar: true } dá 200 com o aparelho', ok.status === 200 && ok.data.success === true && ok.data.device.id === dev.id && ok.data.device.gerenciar === true && !('tokenHash' in ok.data.device), ok);
    check('GET /api/devices mostra gerenciar: true', (await listed(dev.id)).gerenciar === true);
    check('o outro aparelho não mudou', (await listed(dev2.id)).gerenciar === false);
    const ren = await request('POST', `/api/devices/${dev.id}`, { name: ' Tablet da sala ' });
    check('POST { name } renomeia e mantém a permissão', ren.status === 200 && ren.data.device.name === 'Tablet da sala' && ren.data.device.gerenciar === true, ren);

    const ses = await request('GET', '/api/session');
    check('GET /api/session no loopback: role, trusted e gerenciar', ses.status === 200 && ses.data.role === 'trusted' && ses.data.trusted === true && ses.data.gerenciar === true && ses.data.device === null, ses);

    // Segunda camada e sessão de aparelho: o handler direto, com o papel trocado (pelo HTTP a guarda já barra o aparelho)
    const handler = (method, p) => { const l = server.app._router.stack.find((x) => x.route && x.route.path === p && x.route.methods[method]); return l && l.route.stack.find((s) => s.method === method).handle; };
    const call = (h, req) => new Promise((resolve) => {
        const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b }); return this; } };
        try { h(req, res); } catch (e) { resolve({ status: 500, body: { error: e.message } }); }
    });
    const postDev = handler('post', '/api/devices/:id');
    const sessionH = handler('get', '/api/session');
    check('as rotas existem', typeof postDev === 'function' && typeof sessionH === 'function');
    if (typeof postDev === 'function') {
        const asDevice = await call(postDev, { params: { id: dev2.id }, body: { gerenciar: true }, matdeck: { role: 'device', ip: '192.168.0.21', device: server.devices.get(dev.id) } });
        check('aparelho (mesmo com permissão) não dá permissão: 403 e nada gravado', asDevice.status === 403 && server.devices.canManage(dev2.id) === false, asDevice);
        const asGuest = await call(postDev, { params: { id: dev2.id }, body: { gerenciar: true }, matdeck: { role: 'guest', ip: '192.168.0.99', device: null } });
        check('visitante não dá permissão: 403', asGuest.status === 403 && server.devices.canManage(dev2.id) === false, asGuest);
        const asPc = await call(postDev, { params: { id: dev2.id }, body: { name: 'Celular 2' }, matdeck: { role: 'trusted', ip: '127.0.0.1', device: null } });
        check('o PC passa pela segunda camada', asPc.status === 200 && asPc.body.device.name === 'Celular 2', asPc);
    }
    if (typeof sessionH === 'function') {
        const s1 = await call(sessionH, { matdeck: { role: 'device', ip: '192.168.0.20', device: server.devices.get(dev.id) } });
        check('sessão de aparelho com permissão', eq(s1.body, { role: 'device', trusted: false, gerenciar: true, device: { id: dev.id, name: 'Tablet da sala' } }), s1.body);
        const s2 = await call(sessionH, { matdeck: { role: 'device', ip: '192.168.0.21', device: server.devices.get(dev2.id) } });
        check('sessão de aparelho sem permissão', s2.body.gerenciar === false && s2.body.role === 'device' && s2.body.trusted === false, s2.body);
        const s3 = await call(sessionH, { matdeck: { role: 'guest', ip: '192.168.0.99', device: null } });
        check('sessão de visitante: gerenciar falso e sem aparelho', s3.body.gerenciar === false && s3.body.device === null && s3.body.role === 'guest', s3.body);
    }

    // B7: o hello do gerenciador não entra no live, não vira deck e não recebe deckConfig
    const mgr = await open();
    const srvMgr = serverSide(mgr);
    check('socket do gerenciador achado no servidor', !!srvMgr);
    hello(mgr, { device: 'Manage', caps: ['layout'], viewport: { w: 1024, h: 768, safe: [0, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina: { tipo: 'perfil', id: 'default' } });
    check('o hello Manage marca _isManager', await waitFor(() => !!srvMgr && srvMgr._isManager === true, 3000));
    mgr.ws.send(JSON.stringify({ event: 'switchProfile', profile: 'default' }));
    check('uma mensagem posterior no mesmo soquete gera loadProfile', await waitFor(() => mgr.msgs.filter((m) => m.event === 'loadProfile').length >= 2, 3000), mgr.msgs.map((m) => m.event));
    await sleep(150);
    check('o gerenciador não recebe deckConfig, nem com caps no hello', !mgr.msgs.some((m) => m.event === 'deckConfig'), mgr.msgs.map((m) => m.event));
    check('o soquete do gerenciador não tem _isDeck nem _deck', !!srvMgr && srvMgr._isDeck === undefined && srvMgr._deck === undefined, srvMgr && { d: srvMgr._isDeck, k: srvMgr._deck });
    check('o gerenciador está em server.clients com _isManager', [...server.clients].some((c) => c._isManager === true));
    check('o hello Manage não entra no live de um aparelho', (() => {
        srvMgr._deviceId = dev.id;
        const l = server.listDevices().find((d) => d.id === dev.id);
        srvMgr._deviceId = null;
        return l.live === null;
    })());
    const deckHello = await open();
    hello(deckHello, { caps: ['layout'], viewport: { w: 1024, h: 768, safe: [0, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina: null });
    const srvDeck0 = serverSide(deckHello);
    check('um deck de verdade continua virando _isDeck, _deck e recebendo deckConfig', await waitFor(() => !!srvDeck0 && srvDeck0._isDeck === true && !!srvDeck0._deck, 3000) && await waitFor(() => deckHello.msgs.some((m) => m.event === 'deckConfig'), 3000));
    deckHello.ws.close();
    mgr.ws.close();

    // A recarga periódica (ui.deckReloadMinutes) continua só para decks: o gerenciador não a recebe (cobertura em deck-reload.test.js)

    // broadcastManagers: o `devices` vai ao PC e ao gerenciador de um aparelho com permissão; o `pairing` só ao PC
    const evs = (c, ev) => c.msgs.filter((m) => m.event === ev);
    const asDevice = async (id, helloExtra) => {
        const c = await open();
        const s = serverSide(c);
        s._role = 'device';
        s._deviceId = id;
        hello(c, helloExtra);
        await waitFor(() => s._isManager === true || s._isDeck === true, 3000);
        return { c, s };
    };
    const pc = await open();                                            // gerenciador no PC (trusted)
    const mgrOk = await asDevice(dev.id, { device: 'Manage' });         // aparelho com permissão, no gerenciador
    const mgrNo = await asDevice(dev2.id, { device: 'Manage' });        // aparelho sem permissão, no gerenciador
    const deckOk = await asDevice(dev.id, { caps: ['layout'] });        // o deck do aparelho com permissão
    await sleep(200);
    const base = { pc: evs(pc, 'devices').length, ok: evs(mgrOk.c, 'devices').length, no: evs(mgrNo.c, 'devices').length, deck: evs(deckOk.c, 'devices').length };
    check('um deck de aparelho (sem _isManager) não recebe devices nem na partida', base.deck === 0, base);
    await request('POST', `/api/devices/${dev.id}`, { name: 'Tablet 2' });
    check('o PC recebe devices', await waitFor(() => evs(pc, 'devices').length > base.pc, 3000));
    check('o gerenciador de aparelho com permissão recebe devices', await waitFor(() => evs(mgrOk.c, 'devices').length > base.ok, 3000));
    const lastDevices = evs(mgrOk.c, 'devices').pop() || {};
    check('o devices traz gerenciar por aparelho', ((lastDevices.devices || []).find((d) => d.id === dev.id) || {}).gerenciar === true, lastDevices);
    await sleep(200);
    check('o gerenciador de aparelho sem permissão não recebe devices', evs(mgrNo.c, 'devices').length === base.no, evs(mgrNo.c, 'devices').slice(base.no));
    check('o deck do aparelho com permissão não recebe devices', evs(deckOk.c, 'devices').length === base.deck);
    const pairBase = { pc: evs(pc, 'pairing').length, ok: evs(mgrOk.c, 'pairing').length };
    server.pairing.emit('change');
    check('o pairing (PINs) vai ao PC', await waitFor(() => evs(pc, 'pairing').length > pairBase.pc, 3000));
    await sleep(200);
    check('o pairing (PINs) nunca vai ao gerenciador do aparelho', evs(mgrOk.c, 'pairing').length === pairBase.ok && evs(mgrNo.c, 'pairing').length === 0 && evs(deckOk.c, 'pairing').length === 0);
    // O hello de um deck com aparelho manda devices (live) ao gerenciador com permissão, e não ao sem permissão
    const b2 = { ok: evs(mgrOk.c, 'devices').length, no: evs(mgrNo.c, 'devices').length };
    hello(deckOk.c, { caps: ['layout'], viewport: { w: 1024, h: 768, safe: [0, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina: null });
    check('o hello de um deck chega ao gerenciador com permissão, com o live', await waitFor(() => evs(mgrOk.c, 'devices').length > b2.ok && (((evs(mgrOk.c, 'devices').pop().devices || []).find((d) => d.id === dev.id) || {}).live || {}).classe === 'tablet-deitado', 3000));
    await sleep(200);
    check('e não chega ao sem permissão', evs(mgrNo.c, 'devices').length === b2.no);

    // 4403: tirar a permissão fecha só o soquete do gerenciador daquele aparelho; o deck dele fica
    const closes = {};
    const watch = (name, c) => c.ws.on('close', (code, reason) => { closes[name] = { code, reason: String(reason) }; });
    watch('mgr', mgrOk.c); watch('deck', deckOk.c); watch('no', mgrNo.c);
    await request('POST', `/api/devices/${dev.id}`, { name: 'Tablet 3' });
    await request('POST', `/api/devices/${dev.id}`, { gerenciar: true });
    await sleep(300);
    check('renomear ou repetir a permissão não fecha nada', !closes.mgr && !closes.deck && mgrOk.c.ws.readyState === 1 && deckOk.c.ws.readyState === 1, closes);
    const rm = await request('POST', `/api/devices/${dev.id}`, { gerenciar: false });
    check('POST { gerenciar: false } dá 200', rm.status === 200 && rm.data.device.gerenciar === false, rm);
    check('o soquete do gerenciador fecha com 4403 e o motivo', await waitFor(() => !!closes.mgr, 3000) && closes.mgr.code === 4403 && closes.mgr.reason === 'Permissão de gerenciar removida', closes);
    await sleep(300);
    check('o soquete do deck do mesmo aparelho fica aberto', !closes.deck && deckOk.c.ws.readyState === 1, closes);
    check('o gerenciador de outro aparelho fica aberto', !closes.no && mgrNo.c.ws.readyState === 1, closes);
    check('o PC fica aberto', pc.ws.readyState === 1);
    check('canManage fecha na hora', server.devices.canManage(dev.id) === false);
    // Sem permissão, o gerenciador do aparelho que reabrir continua sem receber o devices
    const b3 = evs(mgrNo.c, 'devices').length;
    await request('POST', `/api/devices/${dev2.id}`, { name: 'Celular 3' });
    await sleep(200);
    check('sem permissão, o gerenciador do aparelho segue sem receber devices', evs(mgrNo.c, 'devices').length === b3);
    // E tirar a permissão de quem já está false não fecha nada
    await request('POST', `/api/devices/${dev2.id}`, { gerenciar: false });
    await sleep(200);
    check('gerenciar: false em quem já estava false não fecha o gerenciador dele', !closes.no && mgrNo.c.ws.readyState === 1, closes);

    for (const c of [pc, mgrOk.c, mgrNo.c, deckOk.c]) { try { c.ws.close(); } catch (e) { /* já fechado */ } }
});

// ---------------------------------------------------------------- seção 2: guarda e Ajustes (puro)
section('2 guarda e Ajustes (puro)', async () => {
    const access = require('../../src/manageAccess');
    const ConfigStore = require('../../src/config');
    const { managerAllowed, configForDevice, forbiddenConfigPaths, CONFIG_PC_ONLY, MANAGE_PATHS } = access;

    const withPerm = { role: 'device', ip: '192.168.0.20', device: { id: 'd1', name: 'Tablet', gerenciar: true } };
    const noPerm = { role: 'device', ip: '192.168.0.20', device: { id: 'd1', name: 'Tablet', gerenciar: false } };
    const trusted = { role: 'trusted', ip: '127.0.0.1', device: null };
    const guest = { role: 'guest', ip: '192.168.0.99', device: null };
    check('exporta as listas e as funções', Array.isArray(MANAGE_PATHS) && MANAGE_PATHS.every((e) => typeof e.method === 'string' && e.re instanceof RegExp) && Array.isArray(CONFIG_PC_ONLY) && typeof managerAllowed === 'function' && typeof configForDevice === 'function' && typeof forbiddenConfigPaths === 'function');
    check('toda regex do MANAGE_PATHS é ancorada em ^…$', MANAGE_PATHS.every((e) => e.re.source.startsWith('^') && e.re.source.endsWith('$')), MANAGE_PATHS.filter((e) => !(e.re.source.startsWith('^') && e.re.source.endsWith('$'))).map((e) => String(e.re)));

    const open = [
        ['GET', '/manage'], ['GET', '/manage.html'], ['GET', '/manage.js'], ['GET', '/manage.css'], ['HEAD', '/manage'],
        ['GET', '/api/actions'], ['GET', '/api/icons'], ['GET', '/api/profiles'], ['GET', '/api/profiles/list'], ['GET', '/api/profiles/removed'],
        ['GET', '/api/presets'], ['GET', '/api/presets/x'], ['GET', '/api/config'], ['GET', '/api/devices'], ['GET', '/api/spotify/resolve'], ['GET', '/api/autodetect'],
        ['HEAD', '/api/presets'],
        ['POST', '/api/presets/x'], ['POST', '/api/profiles/restore-all'], ['POST', '/api/profiles/x/restore'], ['POST', '/api/profiles/x/visibility'],
        ['POST', '/api/profile/switch'], ['POST', '/api/media'], ['POST', '/api/config'], ['POST', '/api/autodetect'],
        ['DELETE', '/api/presets/x'], ['DELETE', '/api/profiles/x']
    ];
    const closedWith = [
        ['POST', '/api/plugins/install'], ['POST', '/api/plugins/install-url'], ['POST', '/api/plugins/reload'], ['GET', '/api/plugins'], ['GET', '/api/plugins/pi'],
        ['DELETE', '/api/plugins/abc'], ['POST', '/api/plugins/abc/restart'], ['GET', '/api/plugins/abc/log'],
        ['GET', '/api/pair/pending'], ['POST', '/api/pair/start'], ['POST', '/api/pair/verify'], ['DELETE', '/api/pair/abc'],
        ['POST', '/api/devices/d1'], ['DELETE', '/api/devices/d1'],
        ['POST', '/api/autostart'], ['GET', '/api/autostart'], ['POST', '/api/restart'], ['POST', '/api/shutdown'],
        ['GET', '/api/claude'], ['POST', '/api/claude/refresh'], ['POST', '/api/discord/authorize'], ['POST', '/api/presets/x/apply'],
        ['GET', '/elgato/anything'], ['POST', '/elgato/anything'], ['POST', '/api/notify'], ['POST', '/api/fans'], ['POST', '/api/fans/auto'], ['POST', '/api/ai/refresh'],
        ['GET', '/api/presets/x/../../config'], ['GET', '/api/presets/x/y'], ['GET', '/api/config/x'], ['GET', '/api/configx'], ['GET', '/api/config/'],
        ['POST', '/api/config/x'], ['POST', '/api/presets'], ['POST', '/api/profiles/x'], ['DELETE', '/api/profiles'], ['DELETE', '/api/profiles/x/restore'],
        ['PUT', '/api/config'], ['PATCH', '/api/config'], ['POST', '/manage'], ['DELETE', '/manage.js'], ['GET', '/manage.js/../api/plugins'], ['GET', '/manage./../api/plugins'],
        ['GET', '/api/profiles/x'], ['GET', '/api/profiles/x/restore'], ['GET', '/manager'], ['GET', '/managex'], ['GET', '/'], ['GET', '/api/status']
    ];
    check('com gerenciar, as rotas do MANAGE_PATHS e do /manage passam', open.every(([m, p]) => managerAllowed(withPerm, m, p) === true), open.filter(([m, p]) => managerAllowed(withPerm, m, p) !== true));
    check('mesmo com gerenciar, plugins, PINs, aparelhos, autostart, reinício, claude, discord, apply e elgato ficam fechados', closedWith.every(([m, p]) => managerAllowed(withPerm, m, p) === false), closedWith.filter(([m, p]) => managerAllowed(withPerm, m, p) !== false));
    check('sem gerenciar, tudo fica fechado', [...open, ...closedWith].every(([m, p]) => managerAllowed(noPerm, m, p) === false));
    check('visitante nunca passa', [...open, ...closedWith].every(([m, p]) => managerAllowed(guest, m, p) === false));
    check('o trusted não passa por aqui (a guarda libera o PC antes)', managerAllowed(trusted, 'GET', '/manage') === false);
    check('who malformado ou gerenciar que não é booleano true fecha', [null, undefined, {}, { role: 'device' }, { role: 'device', device: null }, { role: 'device', device: {} },
        { role: 'device', device: { gerenciar: 'true' } }, { role: 'device', device: { gerenciar: 1 } }, { role: 'device', device: { gerenciar: false } }, { role: 'guest', device: { gerenciar: true } }]
        .every((w) => managerAllowed(w, 'GET', '/manage') === false));
    check('método minúsculo passa, método estranho ou ausente não abre nada', managerAllowed(withPerm, 'get', '/api/config') === true && managerAllowed(withPerm, 'TRACE', '/api/config') === false && managerAllowed(withPerm, undefined, '/api/config') === false && managerAllowed(withPerm, 'GET', undefined) === false && managerAllowed(withPerm, 'GET', 42) === false);

    // configForDevice sobre os DEFAULTS (o ConfigStore sem arquivo devolve os DEFAULTS copiados)
    const cfgFile = path.join(tmp, 'defaults', 'config.json');
    const DEFAULTS = new ConfigStore(cfgFile).all();
    const get = (o, dotted) => dotted.split('.').reduce((a, k) => (a && typeof a === 'object' ? a[k] : undefined), o);
    const visible = configForDevice(DEFAULTS);
    check('configForDevice tira todo caminho do CONFIG_PC_ONLY', CONFIG_PC_ONLY.every((c) => get(visible, c) === undefined), CONFIG_PC_ONLY.filter((c) => get(visible, c) !== undefined));
    check('configForDevice tira a seção server inteira', !('server' in visible));
    check('e deixa o que o iPad edita (deckReloadMinutes, perfilCelular, teamspeak.mode, claude.slots)', visible.ui.deckReloadMinutes === 0 && visible.ui.deck.perfilCelular === 'por-linha' && visible.teamspeak.mode === 'auto' && visible.claude.slots === 4, visible.ui);
    check('e o resto do tema, do Auto-Perfil e do que não é segredo', visible.ui.tema === 'auto' && eq(visible.ui.temaHorarios, DEFAULTS.ui.temaHorarios) && visible.ui.autoDetect === false && visible.obs && !('url' in visible.obs) && !('password' in visible.obs) && visible.discord.clientId === '' && visible.discord.pttKey === 'ctrl+shift+p' && visible.meet.allowCloseTab === false);
    check('configForDevice copia: o original fica inteiro', DEFAULTS.obs.password === '' && 'server' in DEFAULTS && DEFAULTS.fans.token === '' && 'restore' in DEFAULTS.fans);
    check('configForDevice tolera objeto sem as seções', eq(configForDevice({}), {}) && eq(configForDevice({ ui: { tema: 'dia' } }), { ui: { tema: 'dia' } }) && eq(configForDevice({ obs: 5 }), { obs: 5 }));

    // Lista em dia com o HTML: todo campo de senha do gerenciador é só do PC
    const html = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'manage.html'), 'utf8');
    const passwordPaths = [...html.matchAll(/<input\b[^>]*\btype="password"[^>]*>/g)].map((m) => (m[0].match(/\bdata-path="([^"]+)"/) || [])[1]).filter(Boolean);
    check('o manage.html tem campos de senha com data-path', passwordPaths.length >= 5, passwordPaths);
    const covered = (p) => CONFIG_PC_ONLY.some((c) => p === c || p.startsWith(c + '.'));
    check('todo data-path de input password do manage.html está no CONFIG_PC_ONLY', passwordPaths.every(covered), passwordPaths.filter((p) => !covered(p)));

    // Lista em dia com os DEFAULTS: toda folha com nome de segredo, caminho ou endereço está coberta
    const leaves = [];
    const walk = (o, prefix) => { for (const k of Object.keys(o)) { const p = prefix ? prefix + '.' + k : k; if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) && Object.keys(o[k]).length) walk(o[k], p); else leaves.push(p); } };
    walk(DEFAULTS, '');
    // Só folhas de texto ou número guardam segredo, caminho ou endereço; um booleano como ai.refreshClaudeToken é só um interruptor
    const sensitive = leaves.filter((p) => /(password|secret|token|apikey|path|dir|url|host|port)$/i.test(p.split('.').pop()) && ['string', 'number'].includes(typeof get(DEFAULTS, p)));
    check('os DEFAULTS têm folhas de segredo, caminho e endereço para conferir', sensitive.length >= 15, sensitive);
    check('toda folha dos DEFAULTS com nome de segredo, caminho ou endereço está coberta', sensitive.every(covered), sensitive.filter((p) => !covered(p)));
    check('teamspeak.serverAddress (o endereço do servidor de TeamSpeak) também é só do PC', covered('teamspeak.serverAddress'));
    check('o CONFIG_PC_ONLY só tem caminhos que existem nos DEFAULTS', CONFIG_PC_ONLY.every((c) => get(DEFAULTS, c) !== undefined), CONFIG_PC_ONLY.filter((c) => get(DEFAULTS, c) === undefined));
    check('o CONFIG_PC_ONLY traz a fronteira e o estado (server, tokenExpiresAt, fans.restore, ui.tray)', ['server', 'discord.tokenExpiresAt', 'fans.restore', 'ui.tray'].every((c) => CONFIG_PC_ONLY.includes(c)));

    // forbiddenConfigPaths
    check('forbiddenConfigPaths: obs.password', eq(forbiddenConfigPaths({ obs: { password: 'x' } }), ['obs.password']));
    check('forbiddenConfigPaths: ui.deckReloadMinutes não é proibido', eq(forbiddenConfigPaths({ ui: { deckReloadMinutes: 5 } }), []));
    check('forbiddenConfigPaths: seção inteira (server) vale pelo prefixo', eq(forbiddenConfigPaths({ server: {} }), ['server']) && eq(forbiddenConfigPaths({ server: { allowedHosts: ['evil.example'] } }), ['server']));
    check('forbiddenConfigPaths: vários, sem repetir, na ordem do corpo', eq(forbiddenConfigPaths({ ui: { tema: 'dia', tray: false }, obs: { password: 'a', url: 'ws://x' }, discord: { clientId: '1', accessToken: 'z' } }), ['ui.tray', 'obs.password', 'obs.url', 'discord.accessToken']));
    check('forbiddenConfigPaths: valor nulo também conta (o config gravaria o null)', eq(forbiddenConfigPaths({ obs: { password: null } }), ['obs.password']) && eq(forbiddenConfigPaths({ fans: { restore: {} } }), ['fans.restore']));
    check('forbiddenConfigPaths: valor undefined não conta (o config ignora)', eq(forbiddenConfigPaths({ obs: { password: undefined } }), []));
    check('forbiddenConfigPaths: corpo vazio, chave de topo fora dos DEFAULTS, lista e texto não são proibidos', [{}, { nada: { password: 'x' } }, [], 'texto', null, undefined, 5, { obs: null }, { obs: 'x' }, { ui: [] }].every((b) => eq(forbiddenConfigPaths(b), [])));
    check('forbiddenConfigPaths: chave com ponto é lida como caminho (recusa por garantia, mesmo que o config a ignore)', eq(forbiddenConfigPaths({ 'obs.password': 'x' }), ['obs.password']) && eq(forbiddenConfigPaths({ obs: { 'password.x': 1 } }), ['obs.password']));
    check('forbiddenConfigPaths: o que o gerenciador do iPad manda (campos visíveis) passa', eq(forbiddenConfigPaths({ ui: { deckReloadMinutes: 3, deck: { perfilCelular: 'em-fila' }, tema: 'noite', temaHorarios: { dia: '07:00' } }, teamspeak: { mode: 'remote', pttMode: 'hold' }, claude: { slots: 6, mascotMode: 'both' }, discord: { clientId: '1', pttKey: 'f9' }, meet: { allowCloseTab: true }, ai: { pollSeconds: 30, refreshClaudeToken: false } }), []));
    // O piso das ventoinhas e o filtro que protege a bomba/AIO são trava de segurança do hardware: só o PC muda
    check('o CONFIG_PC_ONLY traz o piso das ventoinhas e o filtro da bomba (fans.minPercent, fans.excludePattern)', ['fans.minPercent', 'fans.excludePattern'].every((c) => CONFIG_PC_ONLY.includes(c)));
    check('forbiddenConfigPaths: fans.minPercent e fans.excludePattern são proibidos para o aparelho', eq(forbiddenConfigPaths({ fans: { minPercent: 0 } }), ['fans.minPercent']) && eq(forbiddenConfigPaths({ fans: { excludePattern: '(' } }), ['fans.excludePattern']) && eq(forbiddenConfigPaths({ fans: { excludePattern: '', minPercent: 0 } }), ['fans.excludePattern', 'fans.minPercent']));
    check('configForDevice tira fans.minPercent e fans.excludePattern (a linha some do gerenciador do aparelho)', eq(configForDevice({ fans: { minPercent: 20, excludePattern: 'pump', enabled: true } }), { fans: { enabled: true } }));
});

// ---------------------------------------------------------------- seção 2: guarda e Ajustes (servidor em processo)
section('2 guarda e Ajustes (servidor em processo)', async (ctx) => {
    const { server } = ctx;
    const orig = auth.classifyRequest;
    // O papel do aparelho vem de um cabeçalho de teste; sem ele vale o classifyRequest de verdade (loopback = trusted)
    auth.classifyRequest = (req, reg) => {
        const t = req.headers['x-teste-papel'];
        if (t === 'com') return { role: 'device', ip: '192.0.2.9', device: { id: 'd1', name: 'Aparelho 1', gerenciar: true } };
        if (t === 'sem') return { role: 'device', ip: '192.0.2.9', device: { id: 'd2', name: 'Aparelho 2', gerenciar: false } };
        if (t === 'visitante') return { role: 'guest', ip: '192.0.2.10', device: null };
        return orig(req, reg);
    };
    try {
        const com = { 'x-teste-papel': 'com' }, sem = { 'x-teste-papel': 'sem' }, visitante = { 'x-teste-papel': 'visitante' };
        const cfg = () => server.config.all();

        // Controle: /api/status passa nos dois
        check('controle: /api/status dá 200 com e sem permissão', (await request('GET', '/api/status', undefined, com)).status === 200 && (await request('GET', '/api/status', undefined, sem)).status === 200);

        // /manage
        const pageCom = await request('GET', '/manage', undefined, com);
        check('com gerenciar: GET /manage dá 200 com a página do gerenciador', pageCom.status === 200 && /manage\.js/.test(pageCom.raw), pageCom.status);
        check('com gerenciar: GET /manage.js e /manage.css dão 200', (await request('GET', '/manage.js', undefined, com)).status === 200 && (await request('GET', '/manage.css', undefined, com)).status === 200);
        const pageNo = await request('GET', '/manage', undefined, sem);
        check('sem gerenciar: GET /manage dá 403 em HTML que fala do computador', pageNo.status === 403 && /computador/i.test(pageNo.raw) && /<html/i.test(pageNo.raw), pageNo.status);
        check('o aviso diz que o dono libera o aparelho em Aparelhos, no gerenciador do computador', /liberar este aparelho em Aparelhos/.test(pageNo.raw) && /gerenciador do computador/.test(pageNo.raw), pageNo.raw.replace(/<[^>]+>/g, ' ').slice(0, 400));
        check('sem gerenciar: /manage.js também dá 403', (await request('GET', '/manage.js', undefined, sem)).status === 403);
        check('visitante: GET /manage dá 403', (await request('GET', '/manage', undefined, visitante)).status === 403);

        // GET /api/config filtrado
        const full = await request('GET', '/api/config');
        check('o PC lê o /api/config inteiro (com obs.password e server)', full.status === 200 && full.data && full.data.obs && 'password' in full.data.obs && 'server' in full.data, full.data && Object.keys(full.data));
        const getCom = await request('GET', '/api/config', undefined, com);
        check('com gerenciar: GET /api/config dá 200 sem obs.password e sem server', getCom.status === 200 && getCom.data && !('password' in (getCom.data.obs || {})) && !('server' in getCom.data), getCom.status);
        check('e sem nenhum outro caminho do CONFIG_PC_ONLY', (require('../../src/manageAccess').CONFIG_PC_ONLY || []).every((c) => c.split('.').reduce((a, k) => (a && typeof a === 'object' ? a[k] : undefined), getCom.data) === undefined));
        check('e com o que o iPad edita', getCom.data.ui.deckReloadMinutes === full.data.ui.deckReloadMinutes && getCom.data.ui.deck.perfilCelular === full.data.ui.deck.perfilCelular && getCom.data.teamspeak.mode === full.data.teamspeak.mode && getCom.data.claude.slots === full.data.claude.slots, getCom.data.ui);
        check('sem gerenciar: GET /api/config dá 403', (await request('GET', '/api/config', undefined, sem)).status === 403);
        check('visitante: GET /api/config dá 401', (await request('GET', '/api/config', undefined, visitante)).status === 401);
        // Um segredo posto de verdade no config não vaza pela leitura do aparelho
        server.config.set('obs', { password: 'segredo-do-obs' });
        server.config.set('fans', { token: 'cc_segredo' });
        const leak = await request('GET', '/api/config', undefined, com);
        check('segredo gravado não vaza pelo GET do aparelho, e o PC o lê', !/segredo-do-obs|cc_segredo/.test(leak.raw) && /segredo-do-obs/.test((await request('GET', '/api/config')).raw));
        server.config.set('obs', { password: '' });
        server.config.set('fans', { token: '' });

        // POST /api/config
        const bad = await request('POST', '/api/config', { obs: { password: 'x' } }, com);
        check('com gerenciar: POST com obs.password dá 403 com forbidden', bad.status === 403 && bad.data && bad.data.success === false && eq(bad.data.forbidden, ['obs.password']) && typeof bad.data.error === 'string', bad);
        check('e nada é gravado', cfg().obs.password === '');
        const mixed = await request('POST', '/api/config', { ui: { deckReloadMinutes: 9 }, server: { allowedHosts: ['evil.example'] } }, com);
        check('chave proibida junto com permitida: 403 inteiro, sem gravar o resto', mixed.status === 403 && eq(mixed.data.forbidden, ['server']) && cfg().ui.deckReloadMinutes === 0 && eq(cfg().server.allowedHosts, []), mixed.data);
        // O piso do fader e o filtro que protege a bomba/AIO: um aparelho com gerenciar não os muda nem os lê (só o PC)
        const fansBefore = { minPercent: cfg().fans.minPercent, excludePattern: cfg().fans.excludePattern };
        const floor = await request('POST', '/api/config', { fans: { minPercent: 0 } }, com);
        check('com gerenciar: POST fans.minPercent dá 403 com forbidden e não grava (o piso do fader é só do PC)', floor.status === 403 && eq(floor.data.forbidden, ['fans.minPercent']) && cfg().fans.minPercent === fansBefore.minPercent, floor);
        const filt = await request('POST', '/api/config', { fans: { excludePattern: '' } }, com);
        check('com gerenciar: POST fans.excludePattern dá 403 e não grava (o filtro da bomba/AIO é só do PC)', filt.status === 403 && eq(filt.data.forbidden, ['fans.excludePattern']) && cfg().fans.excludePattern === fansBefore.excludePattern, filt);
        const bothFans = await request('POST', '/api/config', { fans: { minPercent: 0, excludePattern: '(' } }, com);
        check('os dois juntos (o que a sonda da revisão mandava): 403 e nada gravado', bothFans.status === 403 && eq(bothFans.data.forbidden, ['fans.minPercent', 'fans.excludePattern']) && cfg().fans.minPercent === fansBefore.minPercent && cfg().fans.excludePattern === fansBefore.excludePattern, bothFans);
        const getFans = await request('GET', '/api/config', undefined, com);
        check('com gerenciar: GET /api/config não traz fans.minPercent nem fans.excludePattern, e o PC os lê', getFans.status === 200 && !('minPercent' in (getFans.data.fans || {})) && !('excludePattern' in (getFans.data.fans || {})) && 'minPercent' in (await request('GET', '/api/config')).data.fans && 'excludePattern' in (await request('GET', '/api/config')).data.fans, getFans.data && getFans.data.fans);
        const pcFans = await request('POST', '/api/config', { fans: { minPercent: 25 } });
        check('o PC continua gravando fans.minPercent', pcFans.status === 200 && cfg().fans.minPercent === 25);
        server.config.set('fans', { minPercent: fansBefore.minPercent });
        const ok = await request('POST', '/api/config', { ui: { deckReloadMinutes: 7 } }, com);
        check('com gerenciar: POST ui.deckReloadMinutes dá 200 e grava', ok.status === 200 && ok.data.success === true && cfg().ui.deckReloadMinutes === 7, ok);
        check('a resposta do POST também vem filtrada', ok.data.config && ok.data.config.ui.deckReloadMinutes === 7 && !('server' in ok.data.config) && !('password' in (ok.data.config.obs || {})) && !('token' in (ok.data.config.fans || {})), ok.data.config && Object.keys(ok.data.config));
        check('sem gerenciar: POST /api/config dá 403 e não grava', (await request('POST', '/api/config', { ui: { deckReloadMinutes: 8 } }, sem)).status === 403 && cfg().ui.deckReloadMinutes === 7);
        check('visitante: POST /api/config dá 401', (await request('POST', '/api/config', { ui: { deckReloadMinutes: 8 } }, visitante)).status === 401);
        check('corpo que não é objeto continua dando 400 para o aparelho com permissão', (await request('POST', '/api/config', 'texto', com)).status === 400);
        const trustedPost = await request('POST', '/api/config', { ui: { deckReloadMinutes: 0 } });
        check('o PC grava e recebe a configuração inteira de volta', trustedPost.status === 200 && cfg().ui.deckReloadMinutes === 0 && 'server' in trustedPost.data.config && 'password' in trustedPost.data.config.obs, trustedPost.status);
        const pcSecret = await request('POST', '/api/config', { obs: { password: 'do-pc' } });
        check('o PC continua gravando segredo', pcSecret.status === 200 && cfg().obs.password === 'do-pc' && pcSecret.data.config.obs.password === 'do-pc');
        server.config.set('obs', { password: '' });

        // O resto do que a guarda fecha para o aparelho com permissão
        check('com gerenciar: GET /api/plugins dá 403', (await request('GET', '/api/plugins', undefined, com)).status === 403);
        check('com gerenciar: GET /api/pair/pending dá 403', (await request('GET', '/api/pair/pending', undefined, com)).status === 403);
        check('com gerenciar: POST /api/devices/d1 dá 403', (await request('POST', '/api/devices/d1', { gerenciar: true }, com)).status === 403);
        check('com gerenciar: GET /api/autostart dá 403', (await request('GET', '/api/autostart', undefined, com)).status === 403);
        check('com gerenciar: GET /api/claude dá 403', (await request('GET', '/api/claude', undefined, com)).status === 403);
        check('com gerenciar: o que o gerenciador lê abre (presets, perfis, ícones, ações, aparelhos, auto-perfil)',
            (await Promise.all(['/api/presets', '/api/profiles', '/api/profiles/list', '/api/profiles/removed', '/api/icons', '/api/actions', '/api/devices', '/api/autodetect'].map((p) => request('GET', p, undefined, com)))).every((r) => r.status === 200));
        check('sem gerenciar: nada disso abre', (await Promise.all(['/api/presets', '/api/profiles', '/api/icons', '/api/devices', '/api/autodetect'].map((p) => request('GET', p, undefined, sem)))).every((r) => r.status === 403));
        // Privacidade: o título da janela em foco no PC é só do PC (do aparelho com gerenciar e do sem permissão, nem pelo /api/status)
        const realLast = server.windowDetector.lastDetected;
        server.windowDetector.lastDetected = { title: 'Janela secreta do banco', app: 'Firefox', profile: null };
        try {
            const adPc = await request('GET', '/api/autodetect');
            check('o PC lê o /api/autodetect com lastDetectedWindow (título e app da janela em foco)', adPc.status === 200 && adPc.data.lastDetectedWindow && adPc.data.lastDetectedWindow.title === 'Janela secreta do banco' && adPc.data.lastDetectedWindow.app === 'Firefox', adPc.data);
            const adCom = await request('GET', '/api/autodetect', undefined, com);
            check('com gerenciar: o /api/autodetect abre (enabled e apps) mas sem lastDetectedWindow, e o título não aparece em lugar nenhum', adCom.status === 200 && typeof adCom.data.enabled === 'boolean' && Array.isArray(adCom.data.apps) && !('lastDetectedWindow' in adCom.data) && !/Janela secreta/.test(adCom.raw), adCom.data);
            const stPc = await request('GET', '/api/status');
            check('o PC lê o /api/status com lastDetectedWindow', stPc.status === 200 && stPc.data.lastDetectedWindow && stPc.data.lastDetectedWindow.title === 'Janela secreta do banco', stPc.data);
            const stCom = await request('GET', '/api/status', undefined, com), stSem = await request('GET', '/api/status', undefined, sem);
            check('o /api/status de um aparelho (com ou sem gerenciar) também não traz lastDetectedWindow', stCom.status === 200 && stSem.status === 200 && !('lastDetectedWindow' in stCom.data) && !('lastDetectedWindow' in stSem.data) && !/Janela secreta/.test(stCom.raw + stSem.raw), [stCom.data, stSem.data].map((d) => Object.keys(d)));
        } finally { server.windowDetector.lastDetected = realLast; }
        // Troca de perfil pelo aparelho com permissão
        const sw = await request('POST', '/api/profile/switch', { profile: 'default' }, com);
        check('com gerenciar: POST /api/profile/switch dá 200', sw.status === 200 && sw.data && sw.data.success !== false, sw);
        check('sem gerenciar: POST /api/profile/switch dá 403', (await request('POST', '/api/profile/switch', { profile: 'default' }, sem)).status === 403);
        // Os que já eram do aparelho continuam
        check('o que já era do aparelho (/api/session, /api/hardware) segue abrindo sem permissão', (await request('GET', '/api/session', undefined, sem)).status === 200 && (await request('GET', '/api/hardware', undefined, sem)).status === 200);
        // Maiúsculas, barra final e %2e não contornam a guarda: o Express casa as rotas sem diferenciar maiúsculas e o static decodifica
        const up = await Promise.all([['GET', '/API/config', visitante], ['GET', '/API/config', sem], ['GET', '/API/plugins', com], ['GET', '/Manage', sem], ['GET', '/MANAGE', visitante], ['POST', '/API/devices/d1', com],
            ['GET', '/manage/', visitante], ['GET', '/manage/', sem], ['GET', '/manage%2ejs', sem], ['GET', '/manage%2Ejs', visitante], ['GET', '/Manage.JS', sem], ['GET', '/API/CONFIG', com], ['GET', '/MANAGE', com]]
            .map(([m, p, h]) => request(m, p, m === 'POST' ? { gerenciar: true } : undefined, h).then((r) => [m, p, h['x-teste-papel'], r.status])));
        check('caminho com maiúsculas, barra final ou %2e não contorna a guarda (e o aparelho com permissão que erra a caixa fica de fora)', up.every(([, , , s]) => s === 401 || s === 403), up);
    } finally {
        auth.classifyRequest = orig;
    }
});

// ---------------------------------------------------------------- seção 7: a prateleira "Fora da face" (Tarefa 7 da fase 4)
// O doc.fora é um campo opcional e aditivo do preset. Na Tarefa 7 o servidor só o copiava (decisão 5 do controlador); na Tarefa 10
// ele passa pelo docModel.normalizeFora: o que tem ação sobrevive ao POST e volta igual no GET, e o vazio some.
section('7 fora sobrevive ao POST (servidor em processo)', async () => {
    const fora = [{ title: 'X', actionId: 'discord:toggle_mute', colSpan: 2, rowSpan: 1 }, { title: 'Y', actionId: 'discord:ptt' }];
    const body = { name: 'Teste da prateleira', rows: 3, cols: 5, keys: [{ index: 0, title: 'A', actionId: 'discord:focus' }], fora, baseRev: 0 };
    const post = await request('POST', '/api/presets/teste', body);
    check('POST /api/presets/teste com fora dá 200 e devolve o fora igual', post.status === 200 && post.data && post.data.success === true && eq(post.data.preset.fora, fora), post);
    const got = await request('GET', '/api/presets/teste');
    check('GET /api/presets/teste devolve o fora igual (o normalize copia por espalhamento)', got.status === 200 && eq(got.data.fora, fora), got.data && got.data.fora);
    const rev = got.data && got.data.rev;
    const again = await request('POST', '/api/presets/teste', { ...got.data, fora: [fora[1]], baseRev: rev });
    check('um segundo POST troca o fora (a prateleira esvaziada pelo gerenciador chega ao disco)', again.status === 200 && eq(again.data.preset.fora, [fora[1]]), again);
    const empty = await request('POST', '/api/presets/teste', { ...again.data.preset, fora: [], baseRev: again.data.preset.rev });
    check('fora vazio esvazia a prateleira no disco: o campo some (nunca grava [])', empty.status === 200 && !('fora' in (await request('GET', '/api/presets/teste')).data), empty);
    await request('DELETE', '/api/presets/teste');
});

// ---------------------------------------------------------------- seção 10: faces no editor (Tarefa 10 da fase 4)
section('10 faces (puro)', async () => {
    const { managerAllowed, MANAGE_PATHS } = require('../../src/manageAccess');
    const withPerm = { role: 'device', ip: '192.168.0.20', device: { id: 'd1', name: 'Tablet', gerenciar: true } };
    const noPerm = { role: 'device', ip: '192.168.0.20', device: { id: 'd1', name: 'Tablet', gerenciar: false } };
    const guest = { role: 'guest', ip: '192.168.0.99', device: null };
    const open = [['GET', '/api/faces'], ['GET', '/api/faces/mesa'], ['GET', '/api/faces/tocando'], ['HEAD', '/api/faces'], ['HEAD', '/api/faces/mesa'],
        ['POST', '/api/faces/mesa'], ['POST', '/api/faces/sistema'], ['DELETE', '/api/faces/mesa'], ['DELETE', '/api/faces/tocando']];
    const closed = [['POST', '/api/faces'], ['DELETE', '/api/faces'], ['PUT', '/api/faces/mesa'], ['PATCH', '/api/faces/mesa'], ['GET', '/api/faces/'], ['GET', '/api/faces/mesa/x'],
        ['POST', '/api/faces/mesa/apply'], ['POST', '/api/faces/mesa/restore'], ['GET', '/api/faces/mesa/../../plugins'], ['GET', '/api/faces/../plugins'], ['GET', '/api/facesx'], ['GET', '/api/face/mesa'],
        ['GET', '/API/faces'], ['DELETE', '/api/faces/mesa/'], ['GET', '/api/faces/mesa?x=1/../..']];
    check('com gerenciar: GET, HEAD, POST e DELETE de /api/faces e /api/faces/:id passam', open.every(([m, p]) => managerAllowed(withPerm, m, p) === true), open.filter(([m, p]) => managerAllowed(withPerm, m, p) !== true));
    check('e nada além: POST/DELETE da coleção, PUT, PATCH, subcaminhos, barra final, caixa e .. ficam fechados', closed.every(([m, p]) => managerAllowed(withPerm, m, p) === false), closed.filter(([m, p]) => managerAllowed(withPerm, m, p) !== false));
    check('sem gerenciar e visitante: tudo das faces fechado', [...open, ...closed].every(([m, p]) => managerAllowed(noPerm, m, p) === false && managerAllowed(guest, m, p) === false));
    check('as quatro regras novas são ancoradas e só de /api/faces', MANAGE_PATHS.filter((e) => /faces/.test(e.re.source)).length === 4 && MANAGE_PATHS.filter((e) => /faces/.test(e.re.source)).every((e) => e.re.source.startsWith('^') && e.re.source.endsWith('$')), MANAGE_PATHS.filter((e) => /faces/.test(e.re.source)).map((e) => String(e.re)));
    check('o resto do MANAGE_PATHS segue como estava (nada de plugin, PIN, aparelho)', MANAGE_PATHS.length === 25 && !MANAGE_PATHS.some((e) => /plugins|pair|devices\/|autostart|restart/.test(e.re.source) && e.method !== 'GET') , MANAGE_PATHS.length);
});

section('10 faces (servidor em processo)', async (ctx) => {
    const { server } = ctx;
    const orig = auth.classifyRequest;
    auth.classifyRequest = (req, reg) => {
        const t = req.headers['x-teste-papel'];
        if (t === 'com') return { role: 'device', ip: '192.0.2.9', device: { id: 'd1', name: 'Aparelho 1', gerenciar: true } };
        if (t === 'sem') return { role: 'device', ip: '192.0.2.9', device: { id: 'd2', name: 'Aparelho 2', gerenciar: false } };
        return orig(req, reg);
    };
    try {
        const com = { 'x-teste-papel': 'com' }, sem = { 'x-teste-papel': 'sem' };
        const list = await request('GET', '/api/faces', undefined, com);
        check('com gerenciar: GET /api/faces dá 200 com as três faces, na ordem', list.status === 200 && list.data && Object.keys(list.data).join() === 'mesa,tocando,sistema', list.status);
        const one = await request('GET', '/api/faces/mesa', undefined, com);
        check('com gerenciar: GET /api/faces/mesa dá 200 com o documento cru (uid em cada bloco)', one.status === 200 && one.data.id === 'mesa' && one.data.keys.some((k) => k.uid === 'mic'), one.status);
        check('sem gerenciar: 403 em GET, POST e DELETE (o check da fase 3 continua valendo)', (await request('GET', '/api/faces', undefined, sem)).status === 403 && (await request('POST', '/api/faces/mesa', {}, sem)).status === 403 && (await request('DELETE', '/api/faces/mesa', undefined, sem)).status === 403);
        const post = await request('POST', '/api/faces/mesa', { ...one.data, name: 'Mesa do iPad', baseRev: 0 }, com);
        check('com gerenciar: POST /api/faces/mesa grava (rev 1) e devolve o documento', post.status === 200 && post.data.success === true && post.data.preset.name === 'Mesa do iPad' && post.data.preset.rev === 1, post);
        const stale = await request('POST', '/api/faces/mesa', { ...one.data, name: 'velha', baseRev: 0 }, com);
        check('com gerenciar: baseRev velho dá 409 com o documento atual', stale.status === 409 && stale.data.conflict === true && stale.data.preset.name === 'Mesa do iPad', stale.status);
        const back = await request('DELETE', '/api/faces/mesa', undefined, com);
        check('com gerenciar: DELETE /api/faces/mesa restaura o padrão', back.status === 200 && back.data.restored === true && back.data.preset.name === 'Mesa', back);
        check('com gerenciar, a coleção e subcaminhos seguem fechados (403)', (await request('POST', '/api/faces', {}, com)).status === 403 && (await request('POST', '/api/faces/mesa/apply', {}, com)).status === 403 && (await request('DELETE', '/api/faces', undefined, com)).status === 403);
        check('o PC (loopback) segue lendo e gravando sem a permissão', (await request('GET', '/api/faces')).status === 200);
    } finally {
        auth.classifyRequest = orig;
    }
});

// ---------------------------------------------------------------- seção 11: faces vivas no gerenciador (Tarefa 11 da fase 4)
// O hello Manage com caps ['faces'] cria o ws._manageView (caps + pagina, sem _deck): o soquete recebe as loadFace, o pageVisible
// dele põe uma face à mostra e o updateKey dela só vai a quem a vê. Continua fora do live (liveDevices olha _deck) e da recarga (_isDeck).
section('11 faces vivas no gerenciador (servidor em processo)', async (ctx) => {
    const { server, open, serverSide, hello } = ctx;
    const got = (c, ev) => c.msgs.filter((m) => m.event === ev);
    const faceUpd = (c, pid) => got(c, 'updateKey').filter((m) => m.profile === pid);
    const send = (c, o) => c.ws.send(JSON.stringify(o));
    const hw = server.hardwareMonitor; hw.stop(); hw.start = () => {};
    const stats = (t) => ({ cpu: { usage: 10, temp: t, cores: [] }, gpu: { available: false }, ram: { percent: 40, usedGB: '4', totalGB: '16', freeGB: '12' }, net: {}, disk: {}, history: { cpuTemp: [t], ramPercent: [39, 40] } });
    const push = (t) => { hw.currentStats = stats(t); hw.emit('stats', hw.currentStats); };
    const cpuTemp = (c) => faceUpd(c, 'face:sistema').filter((m) => m.keyIndex === 0).map((m) => m.key.statBig);

    // Sem caps (o hello de antes): nada muda
    const old = await open(); const oldSrv = serverSide(old);
    hello(old, { device: 'Manage' });
    check('hello Manage sem caps: _manageView sem faces e nenhuma loadFace', await waitFor(() => !!oldSrv && oldSrv._isManager === true && !!oldSrv._manageView, 3000) && eq(oldSrv._manageView.caps, []) && oldSrv._manageView.pagina === null);
    send(old, { event: 'pageVisible', tipo: 'face', id: 'mesa' });
    await sleep(200);
    check('sem caps faces o pageVisible de face é ignorado (nada de loadFace, página fica nula)', !got(old, 'loadFace').length && oldSrv._manageView.pagina === null && server.visibleFaceOf(oldSrv) === null);

    // Com caps ['faces']
    const m = await open(); const srv = serverSide(m);
    hello(m, { device: 'Manage', caps: ['faces'] });
    check('hello Manage com caps faces: as três loadFace, na ordem', await waitFor(() => got(m, 'loadFace').length === 3, 3000) && got(m, 'loadFace').map((x) => x.id + '|' + x.profile).join() === 'mesa|face:mesa,tocando|face:tocando,sistema|face:sistema', got(m, 'loadFace').map((x) => x.id));
    await sleep(150);
    check('e nenhum deckConfig', !got(m, 'deckConfig').length, m.msgs.map((x) => x.event));
    check('_manageView guarda as caps e nenhuma página; _isDeck e _deck seguem indefinidos', eq(srv._manageView, { caps: ['faces'], pagina: null }) && srv._isDeck === undefined && srv._deck === undefined && srv._isManager === true, srv._manageView);
    check('sem página à mostra, nenhuma face é vista e o live é só o perfil atual', server.visibleFaceOf(srv) === null && eq(server.liveProfileIds(), [server.currentProfileId]));
    hello(m, { device: 'Manage', caps: ['faces'] });
    await sleep(150);
    check('um segundo hello não repete as três loadFace', got(m, 'loadFace').length === 3);

    // pageVisible: face à mostra
    const devBase = got(m, 'devices').length;
    send(m, { event: 'pageVisible', tipo: 'face', id: 'sistema' });
    check('pageVisible numa face: loadFace fresca dela', await waitFor(() => got(m, 'loadFace').length === 4 && got(m, 'loadFace')[3].id === 'sistema', 3000));
    check('o gerenciador passa a ver a face (visibleFaceOf) e ela entra no liveProfileIds', server.visibleFaceOf(srv) === 'face:sistema' && eq(server.liveProfileIds(), [server.currentProfileId, 'face:sistema']), server.liveProfileIds());
    push(55);
    check('o updateKey da face à mostra chega ao gerenciador (telemetria)', await waitFor(() => cpuTemp(m).includes('55°C'), 3000), cpuTemp(m));
    check('e o da perfil ativo não vira updateKey de face', faceUpd(m, 'face:mesa').length === 0 && faceUpd(m, 'face:tocando').length === 0);
    send(m, { event: 'pageVisible', tipo: 'face', id: 'sistema' });
    await sleep(100);
    check('o mesmo pageVisible de novo não manda outra loadFace', got(m, 'loadFace').length === 4);
    hello(m, { device: 'Manage', caps: ['faces'] });
    await sleep(150);
    check('um hello Manage depois do pageVisible não apaga a face à mostra nem repete as loadFace', server.visibleFaceOf(srv) === 'face:sistema' && got(m, 'loadFace').length === 4, srv._manageView);
    for (const bad of [{ tipo: 'face', id: 'perfil' }, { tipo: 'janela', id: 'mesa' }, { tipo: 'face' }, {}]) send(m, { event: 'pageVisible', ...bad });
    await sleep(150);
    check('pageVisible malformado é ignorado: a face continua a mesma', got(m, 'loadFace').length === 4 && server.visibleFaceOf(srv) === 'face:sistema');
    // Troca para outra face e para o perfil
    send(m, { event: 'pageVisible', tipo: 'face', id: 'mesa' });
    check('trocar de face manda a loadFace fresca da nova', await waitFor(() => got(m, 'loadFace').length === 5 && got(m, 'loadFace')[4].id === 'mesa', 3000));
    const before = cpuTemp(m).length;
    push(66);
    await sleep(200);
    check('a face que saiu da vista não recebe mais a telemetria', cpuTemp(m).length === before && !server.liveProfileIds().includes('face:sistema'), cpuTemp(m));
    send(m, { event: 'pageVisible', tipo: 'perfil', id: 'default' });
    await sleep(150);
    check('pageVisible de perfil: nenhuma face à mostra, sem loadFace nova', server.visibleFaceOf(srv) === null && got(m, 'loadFace').length === 5 && eq(srv._manageView.pagina, { tipo: 'perfil', id: 'default' }), srv._manageView);
    check('o pageVisible do gerenciador não manda devices (nada do aparelho mudou)', got(m, 'devices').length === devBase);

    // Face gravada em outro lugar: a loadFace dela vai a quem anunciou faces (e só)
    const lf = got(m, 'loadFace').length, lfOld = got(old, 'loadFace').length;
    const one = await request('GET', '/api/faces/tocando');
    const posted = await request('POST', '/api/faces/tocando', { ...one.data, name: 'Tocando do gerenciador', baseRev: one.data.rev || 0 });
    check('(preparo) a gravação da face deu certo', posted.status === 200, posted);
    check('a loadFace da face gravada vai ao gerenciador com caps faces', await waitFor(() => got(m, 'loadFace').length === lf + 1 && got(m, 'loadFace')[lf].id === 'tocando' && got(m, 'loadFace')[lf].name === 'Tocando do gerenciador', 3000), got(m, 'loadFace').map((x) => x.id));
    check('e não ao gerenciador sem caps', got(old, 'loadFace').length === lfOld);
    await request('DELETE', '/api/faces/tocando');

    // O live do aparelho continua o do deck: gerenciador e deck no mesmo _deviceId
    const dev = server.devices.create({ name: 'Mesa do teste', ip: '192.168.0.30' }).device;
    const deckC = await open(); const deckS = serverSide(deckC);
    deckS._role = 'device'; deckS._deviceId = dev.id;
    hello(deckC, { caps: ['layout', 'faces'], viewport: { w: 1024, h: 768, safe: [0, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina: { tipo: 'perfil', id: 'default' } });
    await waitFor(() => !!deckS._deck, 3000);
    const mgrC = await open(); const mgrS = serverSide(mgrC);
    mgrS._role = 'device'; mgrS._deviceId = dev.id;
    hello(mgrC, { device: 'Manage', caps: ['faces'] });
    await waitFor(() => !!mgrS._manageView, 3000);
    const watcher = await open(); hello(watcher, { device: 'Manage' });   // o PC no gerenciador: recebe o devices de quem mexe no live
    await waitFor(() => !!serverSide(watcher) && serverSide(watcher)._isManager === true, 3000);
    await sleep(100);
    const devsBefore = got(watcher, 'devices').length;
    send(mgrC, { event: 'pageVisible', tipo: 'face', id: 'mesa' });
    await waitFor(() => server.visibleFaceOf(mgrS) === 'face:mesa', 3000);
    await sleep(150);
    check('o pageVisible do gerenciador de um aparelho também não manda devices', got(watcher, 'devices').length === devsBefore);
    const live = () => (server.listDevices().find((d) => d.id === dev.id) || {}).live;
    check('listDevices()[aparelho].live continua o do deck (classe e página dele)', !!live() && live().classe === 'tablet-deitado' && eq(live().pagina, { tipo: 'perfil', id: 'default' }) && eq(live().caps, ['layout', 'faces']), live());
    check('o deck do mesmo aparelho segue com _isDeck e o gerenciador sem', deckS._isDeck === true && mgrS._isDeck === undefined && mgrS._deck === undefined);
    // O deck e o gerenciador veem a mesma face: os dois recebem o updateKey
    send(deckC, { event: 'pageVisible', tipo: 'face', id: 'mesa' });
    await waitFor(() => server.visibleFaceOf(deckS) === 'face:mesa', 3000);
    check('o pageVisible do deck do aparelho continua mandando devices, com a página nova no live', await waitFor(() => got(watcher, 'devices').length > devsBefore && eq(live().pagina, { tipo: 'face', id: 'mesa' }), 3000), live());
    check('liveProfileIds não repete a face que o deck e o gerenciador veem', eq(server.liveProfileIds(), [server.currentProfileId, 'face:mesa']), server.liveProfileIds());
    const disc = server.profiles.get('discord'); disc.isMuted = true; disc.refreshKeys();
    check('o updateKey do mic na Mesa chega ao deck e ao gerenciador que a veem', await waitFor(() => faceUpd(deckC, 'face:mesa').some((x) => x.keyIndex === 4 && x.key.active === true) && faceUpd(mgrC, 'face:mesa').some((x) => x.keyIndex === 4 && x.key.active === true), 3000));
    disc.isMuted = false; disc.refreshKeys();
    // Fechar o soquete tira a face do live
    mgrC.ws.close();
    check('o soquete do gerenciador que fecha não deixa a face no liveProfileIds', await waitFor(() => !server.clients.has(mgrS) || mgrS.readyState !== 1, 3000) && server.visibleFaceOf(mgrS) === null);
    for (const c of [old, m, deckC, mgrC, watcher]) { try { c.ws.close(); } catch (e) { /* já fechado */ } }
});

// ---------------------------------------------------------------- seção 12: a prateleira fica fora do tráfego dos decks
// O doc.fora (até 40 itens, com ícone) só o gerenciador usa, e ele o lê por GET (/api/profiles, /api/presets, /api/faces): o loadProfile e a
// loadFace que vão a todo deck (iPad 2, Chrome 81, V1, APK) não o levam. O gerenciador lê dos eventos só id, keys, profile e rev.
section('12 fora fora do loadProfile e da loadFace (servidor em processo)', async (ctx) => {
    const { server, open, hello } = ctx;
    const item = (i) => ({ uid: 'f' + i, title: 'F' + i, actionId: 'media:next', icon: 'x'.repeat(300) });
    const fora3 = [item(0), item(1), item(2)];
    const post = await request('POST', '/api/presets/prat', { name: 'Com prateleira', rows: 3, cols: 5, keys: [{ index: 0, title: 'A', actionId: 'discord:focus' }], fora: fora3, baseRev: 0 });
    check('(preparo) o preset com fora de 3 itens foi gravado', post.status === 200 && post.data.preset.fora.length === 3, post.status);

    // getProfileDefinition é o que alimenta o loadProfile (broadcast, sendProfileToClient) e a loadFace (sendFace)
    const def = server.getProfileDefinition('prat');
    check('getProfileDefinition (o que vai no loadProfile) traz as teclas e não traz o fora', !!def && Array.isArray(def.keys) && def.keys.length > 0 && !('fora' in def), def && Object.keys(def));
    const sent = [];
    server.sendProfileToClient({ readyState: 1, send: (m) => sent.push(JSON.parse(m)) }, 'prat');
    check('sendProfileToClient: o loadProfile traz id, grade e teclas, sem o fora', sent.length === 1 && sent[0].event === 'loadProfile' && sent[0].id === 'prat' && sent[0].rows === 3 && Array.isArray(sent[0].keys) && !('fora' in sent[0]), sent[0] && Object.keys(sent[0]));

    // Pelo soquete: o broadcast do switchProfile e o loadProfile da conexão nova chegam sem fora
    const c = await open();
    hello(c, { caps: ['layout', 'faces'], viewport: { w: 1024, h: 768, safe: [0, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina: { tipo: 'perfil', id: 'default' } });
    await waitFor(() => c.msgs.some((m) => m.event === 'loadProfile'), 3000);
    const before = c.msgs.length;
    server.switchProfile('prat');
    await waitFor(() => c.msgs.slice(before).some((m) => m.event === 'loadProfile' && m.id === 'prat'), 3000);
    const lp = c.msgs.slice(before).filter((m) => m.event === 'loadProfile' && m.id === 'prat');
    check('o switchProfile manda o loadProfile do perfil com prateleira a todo deck, sem o fora', lp.length >= 1 && lp.every((m) => !('fora' in m) && m.keys.length > 0), lp.map((m) => Object.keys(m)));
    server.switchProfile('default');

    // O gerenciador continua lendo o fora inteiro pelos GET
    const one = await request('GET', '/api/presets/prat');
    const all = await request('GET', '/api/profiles');
    const allPresets = await request('GET', '/api/presets');
    check('GET /api/presets/:id, /api/presets e /api/profiles continuam devolvendo o fora inteiro', eq(one.data.fora, fora3) && eq(all.data.prat.fora, fora3) && eq(allPresets.data.prat.fora, fora3), [one.data.fora && one.data.fora.length, all.data.prat && all.data.prat.fora && all.data.prat.fora.length]);

    // O servidor corta a prateleira em 40 itens (normalizeFora), e é esse o teto do que o GET devolve
    const big = Array.from({ length: 5000 }, (_, i) => item(i));
    const huge = await request('POST', '/api/presets/prat', { ...one.data, fora: big, baseRev: one.data.rev });
    check('um fora de 5000 itens é cortado em 40 na gravação', huge.status === 200 && huge.data.preset.fora.length === 40 && (await request('GET', '/api/presets/prat')).data.fora.length === 40, huge.status);
    await request('DELETE', '/api/presets/prat');

    // A mesma regra para a face: a loadFace vai sem fora, o GET /api/faces/:id com
    const face = (await request('GET', '/api/faces/tocando')).data;
    const savedFace = await request('POST', '/api/faces/tocando', { ...face, fora: fora3, baseRev: face.rev || 0 });
    check('(preparo) a face Tocando com fora de 3 itens foi gravada', savedFace.status === 200 && savedFace.data.preset.fora.length === 3, savedFace.status);
    const faceDef = server.getProfileDefinition('face:tocando');
    check('a definição da face (a loadFace) não traz o fora', !!faceDef && Array.isArray(faceDef.keys) && !('fora' in faceDef), faceDef && Object.keys(faceDef));
    const faceSent = [];
    server.sendFace({ readyState: 1, send: (m) => faceSent.push(JSON.parse(m)) }, 'tocando');
    check('sendFace: a loadFace traz as teclas, o id e o rev, sem o fora', faceSent.length === 1 && faceSent[0].event === 'loadFace' && faceSent[0].id === 'tocando' && Array.isArray(faceSent[0].keys) && Number.isInteger(faceSent[0].rev) && !('fora' in faceSent[0]), faceSent[0] && Object.keys(faceSent[0]));
    check('GET /api/faces/tocando (o que o gerenciador lê) e /api/faces continuam com o fora', eq((await request('GET', '/api/faces/tocando')).data.fora, fora3) && eq((await request('GET', '/api/faces')).data.tocando.fora, fora3));
    await request('DELETE', '/api/faces/tocando');
    try { c.ws.close(); } catch (e) { /* já fechado */ }
});

(async () => {
    const runSection = async (s, ctx) => { out(`\n--- seção ${s.name}`); try { await s.fn(ctx); } catch (e) { check(`${s.name}: sem exceção`, false, e.stack); } };
    for (const s of sections.filter((x) => /\(puro\)$/.test(x.name))) await runSection(s);

    const fake = await fakeHelper.start({ socketPath: sock, hello: { version: '1.5.0', pid: 1, platform: { version: '15.8.1', arch: 'arm64' }, permissions: { accessibility: true } } });
    for (const op of ['permissions.status', 'window.subscribe', 'audio.master.subscribe']) fake.setHandler(op, () => ({ accessibility: true, subscribed: true }));
    fake.setHandler('window.active', () => ({ app: 'Finder', bundleId: 'com.apple.finder', pid: 1, title: '' }));
    fake.setHandler('audio.master.get', () => ({ volume: 30, muted: false }));
    fake.setHandler('apps.list', () => ({ apps: [] }));
    Object.assign(process.env, { MATDECK_PLATFORM: 'darwin', MATDECK_HELPER_SOCKET: sock, MATDECK_DATA_DIR: path.join(tmp, 'data'), PORT: String(port), MATDECK_TRAY: '0', MATDECK_ELGATO: '0', MATDECK_CLAUDE_STATE_DIR: path.join(tmp, 'sessions'), MATDECK_CLAUDE_HOOK_DIR: path.join(tmp, 'hook') });
    delete process.env.MATDECK_HELPER_APP;
    console.log = (...x) => logged.push(x.join(' '));
    console.warn = console.log;
    const MatDeckServer = require('../../src/index.js');
    const server = new MatDeckServer();
    check('servidor sobe', await waitFor(() => logged.some((l) => /Sessão: macOS/.test(l)), 15000), logged.slice(-5));

    const open = async () => { const ws = new WebSocket(`ws://127.0.0.1:${port}/deck`); const msgs = []; ws.on('message', (m) => { try { msgs.push(JSON.parse(m)); } catch (e) { /* ignora */ } }); await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); }); return { ws, msgs }; };
    // O socket do servidor que corresponde ao cliente (pela porta local do cliente)
    const serverSide = (c) => [...server.clients].find((s) => s._socket && c.ws._socket && s._socket.remotePort === c.ws._socket.localPort) || null;
    const hello = (c, extra) => c.ws.send(JSON.stringify(Object.assign({ event: 'clientHello', device: 'Web Client', version: '0.0.0', build: server.assetBuild, width: 1024, height: 768 }, extra)));
    const ctx = { server, open, serverSide, hello };

    for (const s of sections.filter((x) => !/\(puro\)$/.test(x.name))) await runSection(s, ctx);

    await fake.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exitCode = fails ? 1 : 0;
    out(`\n${total} verificações, ${fails} falha(s)`);
    out(fails ? `${fails} check(s) falharam` : 'Todos os checks passaram');
    process.kill(process.pid, 'SIGTERM');
})().catch((e) => { out('ERRO', e); process.exitCode = 1; process.kill(process.pid, 'SIGTERM'); });
