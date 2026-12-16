// Estado do ícone da bandeja para o gerenciador. No Linux o ícone é um processo Python/PySide6 do sistema: quando ele
// não sobe (PySide6 ausente depois de uma atualização do sistema, sessão sem bandeja), a falha virava só uma linha de
// console que ninguém via. A bandeja guarda o motivo, GET /api/status expõe { tray: { enabled, running, error, closed } }
// e os Ajustes mostram o aviso, com "Reiniciar servidor" e "Parar servidor" para quem fica sem o menu do ícone.
// python3 falso (primeiro no PATH): nunca sobe a bandeja de verdade. Uso: node tray-status.test.js
const fs = require('fs');
const os = require('os');
const vm = require('vm');
const http = require('http');
const path = require('path');
const fakeHelper = require('../fake-helper');

let fails = 0;
const out = console.log;
const logged = [];
const check = (n, ok, extra) => { out((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 5000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) return false; await sleep(25); } return true; };
const ROOT = path.join(__dirname, '..', '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'matdeck-tray-'));
const bin = path.join(tmp, 'bin');
const modeFile = path.join(tmp, 'mode');
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, 'python3'), `#!/bin/sh\nmode=$(cat "${modeFile}")\n[ "$mode" = stay ] && exec sleep 30\necho "falha simulada $mode" >&2\nexit "$mode"\n`, { mode: 0o755 });
const setMode = (m) => fs.writeFileSync(modeFile, String(m));
const get = (port, p) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => { let json = null; try { json = JSON.parse(b); } catch (e) { /* texto */ } resolve({ status: res.statusCode, json }); }); }).on('error', reject);
});

(async () => {
    for (const d of ['home', 'xdg-config', 'xdg-state', 'run', 'tmp']) fs.mkdirSync(path.join(tmp, d));
    Object.assign(process.env, { PATH: `${bin}:${process.env.PATH}`, WAYLAND_DISPLAY: 'wayland-teste', HOME: path.join(tmp, 'home'), XDG_CONFIG_HOME: path.join(tmp, 'xdg-config'), XDG_STATE_HOME: path.join(tmp, 'xdg-state'), XDG_RUNTIME_DIR: path.join(tmp, 'run'), TMPDIR: path.join(tmp, 'tmp') });
    delete process.env.MATDECK_TRAY;
    delete process.env.FLATPAK_ID;
    const TrayIndicator = require('../../src/tray');
    console.log = (...x) => logged.push(x.join(' '));
    console.warn = console.log;

    // --- bandeja do Linux
    setMode(3);
    let tray = new TrayIndicator({ port: 1, lanIp: '127.0.0.1', enabled: true });
    tray.start();
    await waitFor(() => tray.status && tray.status().error, 5000);
    let st = tray.status ? tray.status() : null;
    check('PySide6 ausente (código 3): running false e o motivo cita o PySide6', !!st && st.enabled === true && st.running === false && /PySide6/.test(st.error || ''), st);

    setMode(4);
    tray = new TrayIndicator({ port: 1, enabled: true });
    tray.start();
    await waitFor(() => tray.status && tray.status().error, 5000);
    st = tray.status ? tray.status() : null;
    check('sessão sem bandeja (código 4): motivo próprio', !!st && st.running === false && /StatusNotifier/.test(st.error || ''), st);

    setMode(9);
    tray = new TrayIndicator({ port: 1, enabled: true });
    tray.start();
    await waitFor(() => tray.status && tray.status().error, 5000);
    st = tray.status ? tray.status() : null;
    check('código desconhecido: motivo com o código e o fim do stderr', !!st && st.running === false && /9/.test(st.error || '') && /falha simulada/.test(st.error || ''), st);

    setMode('stay');
    tray = new TrayIndicator({ port: 1, enabled: true });
    tray.start();
    await sleep(300);
    st = tray.status ? tray.status() : null;
    check('python no ar: running true, sem erro', !!st && st.enabled === true && st.running === true && !st.error, st);
    await tray.stop();
    st = tray.status ? tray.status() : null;
    check('depois de parar: running false, sem erro', !!st && st.running === false && !st.error, st);

    setMode(0);
    tray = new TrayIndicator({ port: 1, enabled: true });
    tray.start();
    await waitFor(() => tray.status && tray.status().closed, 5000);
    st = tray.status ? tray.status() : null;
    check('fechado pelo menu do ícone (código 0): closed true, sem erro', !!st && st.running === false && st.closed === true && !st.error, st);

    tray = new TrayIndicator({ port: 1, enabled: false });
    tray.start();
    st = tray.status ? tray.status() : null;
    check('ui.tray = false: enabled false', !!st && st.enabled === false && st.running === false, st);

    process.env.MATDECK_TRAY = '0';
    tray = new TrayIndicator({ port: 1, enabled: true });
    tray.start();
    st = tray.status ? tray.status() : null;
    check('MATDECK_TRAY=0: enabled false', !!st && st.enabled === false && st.running === false, st);
    delete process.env.MATDECK_TRAY;

    delete process.env.WAYLAND_DISPLAY;
    delete process.env.DISPLAY;
    tray = new TrayIndicator({ port: 1, enabled: true });
    tray.start();
    st = tray.status ? tray.status() : null;
    check('sem sessão gráfica: running false com o motivo', !!st && st.running === false && /sessão gráfica/.test(st.error || ''), st);
    process.env.WAYLAND_DISPLAY = 'wayland-teste';

    // --- texto dos Ajustes (manage.js) e os botões
    const manageSrc = fs.readFileSync(path.join(ROOT, 'server', 'web', 'manage.js'), 'utf8');
    const manageHtml = fs.readFileSync(path.join(ROOT, 'server', 'web', 'manage.html'), 'utf8');
    const grab = (src, name) => { const i = src.indexOf(`function ${name}(`); if (i < 0) return ''; let depth = 0; const j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') depth++; else if (src[k] === '}') { depth--; if (!depth) return src.slice(i, k + 1); } } return ''; };
    const fnSrc = grab(manageSrc, 'describeTray');
    check('manage.js tem describeTray(tray, platform)', !!fnSrc);
    if (fnSrc) {
        const ctx = {};
        vm.createContext(ctx);
        vm.runInContext(fnSrc + '\nthis.describeTray = describeTray;', ctx);
        const d = (t, p = 'linux') => ctx.describeTray(t, p);
        check('texto: ícone ativo', /ativo/i.test(d({ enabled: true, running: true, error: null })), d({ enabled: true, running: true, error: null }));
        const miss = d({ enabled: true, running: false, error: 'PySide6 não encontrado. Instale com: x' });
        check('texto: indisponível com o motivo', /indisponível/i.test(miss) && /PySide6/.test(miss), miss);
        check('texto: desligado', /desligad/i.test(d({ enabled: false, running: false, error: null })), d({ enabled: false, running: false, error: null }));
        check('texto: fechado pelo menu dele', /fechad/i.test(d({ enabled: true, running: false, error: null, closed: true })), d({ enabled: true, running: false, error: null, closed: true }));
        check('texto: sem informação (servidor antigo) não quebra', typeof d(undefined) === 'string');
        check('texto no macOS fala da barra de menus', /barra de menus/i.test(d({ enabled: true, running: true, error: null }, 'darwin')), d({ enabled: true, running: true, error: null }, 'darwin'));
    }
    check('Ajustes têm a seção Servidor com o estado da bandeja e os dois botões', /id="server-section"/.test(manageHtml) && /id="tray-status"/.test(manageHtml) && /id="btn-server-restart"/.test(manageHtml) && /id="btn-server-stop"/.test(manageHtml));
    check('os botões chamam /api/restart e /api/shutdown', /'\/api\/restart'/.test(manageSrc) && /'\/api\/shutdown'/.test(manageSrc));

    // --- GET /api/status traz o estado da bandeja (servidor no modo macOS com helper falso, dados temporários)
    const sock = path.join(tmp, 'h.sock');
    const port = 23000 + Math.floor(Math.random() * 1000);
    const fake = await fakeHelper.start({ socketPath: sock, hello: { version: '1.5.0', pid: 1, platform: { version: '15.8.1', arch: 'arm64' }, permissions: { accessibility: true } } });
    for (const op of ['permissions.status', 'window.subscribe', 'audio.master.subscribe']) fake.setHandler(op, () => ({ accessibility: true, subscribed: true }));
    fake.setHandler('window.active', () => ({ app: 'Finder', bundleId: 'com.apple.finder', pid: 1, title: '' }));
    fake.setHandler('audio.master.get', () => ({ volume: 30, muted: false }));
    fake.setHandler('apps.list', () => ({ apps: [] }));
    fake.setHandler('tray.set', () => ({}));
    Object.assign(process.env, { MATDECK_PLATFORM: 'darwin', MATDECK_HELPER_SOCKET: sock, MATDECK_DATA_DIR: path.join(tmp, 'data'), PORT: String(port), MATDECK_ELGATO: '0', MATDECK_CLAUDE_STATE_DIR: path.join(tmp, 'sessions'), MATDECK_CLAUDE_HOOK_DIR: path.join(tmp, 'hook') });
    delete process.env.MATDECK_HELPER_APP;
    const MatDeckServer = require('../../src/index.js');
    // eslint-disable-next-line no-new
    new MatDeckServer();
    check('servidor de teste sobe (porta de teste, não a 8888)', port !== 8888 && await waitFor(() => logged.some((l) => /Sessão: macOS/.test(l)), 15000), logged.slice(-5));
    await waitFor(() => fake.requests.some((r) => r.op === 'tray.set'), 5000);
    const r = await get(port, '/api/status');
    const t = r.json && r.json.tray;
    check('GET /api/status traz tray { enabled, running, error }', r.status === 200 && !!t && typeof t.enabled === 'boolean' && typeof t.running === 'boolean' && 'error' in t, r.json && r.json.tray);
    check('macOS com o helper no ar: barra de menus ativa', !!t && t.enabled === true && t.running === true, t);

    await fake.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exitCode = fails ? 1 : 0;
    out(fails ? `\n${fails} check(s) falharam` : '\nTodos os checks passaram');
    process.kill(process.pid, 'SIGTERM');
})().catch((e) => { out('ERRO', e); process.exitCode = 1; fs.rmSync(tmp, { recursive: true, force: true }); process.kill(process.pid, 'SIGTERM'); });
