// Ajustes do gerenciador: campos numéricos e a lista do Auto-Perfil.
// 1) A validação exigia 1 a 65535 de qualquer campo numérico. O padrão de "Recarregar o deck a cada (min)" é 0
//    (desligado) e o de "piso do fader" pode ser 0: numa instalação nova os Ajustes não salvavam nada. Agora cada
//    campo valida pelos próprios min/max do HTML, e todo valor padrão do servidor precisa caber neles.
// 2) GET /api/autodetect respondia 500 (WindowDetector sem import no index.js): a lista do Auto-Perfil vinha vazia.
// Uso: node settings-fields.test.js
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'matdeck-settings-'));
const get = (port, p) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => { let json = null; try { json = JSON.parse(b); } catch (e) { /* texto */ } resolve({ status: res.statusCode, json }); }); }).on('error', reject);
});

(async () => {
    const manageSrc = fs.readFileSync(path.join(ROOT, 'server', 'web', 'manage.js'), 'utf8');
    const manageHtml = fs.readFileSync(path.join(ROOT, 'server', 'web', 'manage.html'), 'utf8');

    // --- validação pura de um campo numérico
    const grab = (src, name) => { const i = src.indexOf(`function ${name}(`); if (i < 0) return ''; let depth = 0; const j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') depth++; else if (src[k] === '}') { depth--; if (!depth) return src.slice(i, k + 1); } } return ''; };
    const fnSrc = grab(manageSrc, 'numberFieldError');
    check('manage.js tem numberFieldError(valor, min, max)', !!fnSrc);
    const ctx = {};
    vm.createContext(ctx);
    if (fnSrc) vm.runInContext(fnSrc + '\nthis.f = numberFieldError;', ctx);
    const f = (...a) => (ctx.f ? ctx.f(...a) : 'sem função');
    check('0 vale quando o mínimo é 0 (recarga desligada)', f('0', 0, 1440) === null, f('0', 0, 1440));
    check('acima do máximo do campo é recusado, com os limites na mensagem', /0 e 1440/.test(String(f('1441', 0, 1440))), f('1441', 0, 1440));
    check('abaixo do mínimo é recusado', /15 e 3600/.test(String(f('5', 15, 3600))), f('5', 15, 3600));
    check('texto que não é número é recusado', typeof f('abc', 0, 100) === 'string' && f('abc', 0, 100) !== 'sem função');
    check('número quebrado é recusado', typeof f('1.5', 0, 100) === 'string' && f('1.5', 0, 100) !== 'sem função', f('1.5', 0, 100));
    check('vazio não é erro (fica o padrão)', f('', 1, 12) === null);
    check('sem máximo: só o mínimo vale', f('600', 1, Infinity) === null && /maior ou igual a 1/.test(String(f('0', 1, Infinity))), [f('600', 1, Infinity), f('0', 1, Infinity)]);
    check('validateConfigFields usa numberFieldError com o min/max do próprio campo', /numberFieldError\(\s*el\.value/.test(grab(manageSrc, 'validateConfigFields')));

    // --- todo campo numérico tem limites no HTML e o padrão do servidor cabe neles
    process.env.MATDECK_DATA_DIR = path.join(tmp, 'defaults');
    const ConfigStore = require('../../src/config');
    const defaults = new ConfigStore(path.join(tmp, 'defaults', 'config.json'));
    const fields = [];
    for (const tag of manageHtml.match(/<input\b[^>]*data-type="number"[^>]*>/g) || []) {
        const attr = (n) => { const m = tag.match(new RegExp(`\\b${n}="([^"]*)"`)); return m ? m[1] : null; };
        fields.push({ path: attr('data-path'), min: attr('min'), max: attr('max') });
    }
    check('há campos numéricos nos Ajustes', fields.length >= 8, fields.length);
    for (const fl of fields) {
        const [section, key] = fl.path.split('.');
        const def = (defaults.get(section) || {})[key];
        const min = fl.min === null ? null : Number(fl.min);
        const max = fl.max === null ? Infinity : Number(fl.max);
        check(`${fl.path}: tem min no HTML e o padrão (${def}) cabe nos limites`, min !== null && typeof def === 'number' && def >= min && def <= max, { fl, def });
        if (ctx.f && min !== null) check(`${fl.path}: o padrão passa na validação`, ctx.f(String(def), min, max) === null, ctx.f(String(def), min, max));
    }

    // --- GET /api/autodetect (servidor no modo macOS com helper falso, dados temporários)
    for (const d of ['home', 'xdg-config', 'xdg-state', 'run', 'tmp']) fs.mkdirSync(path.join(tmp, d));
    const sock = path.join(tmp, 'h.sock');
    const port = 24000 + Math.floor(Math.random() * 1000);
    const fake = await fakeHelper.start({ socketPath: sock, hello: { version: '1.5.0', pid: 1, platform: { version: '15.8.1', arch: 'arm64' }, permissions: { accessibility: true } } });
    for (const op of ['permissions.status', 'window.subscribe', 'audio.master.subscribe']) fake.setHandler(op, () => ({ accessibility: true, subscribed: true }));
    fake.setHandler('window.active', () => ({ app: 'Finder', bundleId: 'com.apple.finder', pid: 1, title: '' }));
    fake.setHandler('audio.master.get', () => ({ volume: 30, muted: false }));
    fake.setHandler('apps.list', () => ({ apps: [] }));
    fake.setHandler('tray.set', () => ({}));
    Object.assign(process.env, {
        HOME: path.join(tmp, 'home'), XDG_CONFIG_HOME: path.join(tmp, 'xdg-config'), XDG_STATE_HOME: path.join(tmp, 'xdg-state'), XDG_RUNTIME_DIR: path.join(tmp, 'run'), TMPDIR: path.join(tmp, 'tmp'),
        MATDECK_PLATFORM: 'darwin', MATDECK_HELPER_SOCKET: sock, MATDECK_DATA_DIR: path.join(tmp, 'data'), PORT: String(port), MATDECK_TRAY: '0', MATDECK_ELGATO: '0',
        MATDECK_CLAUDE_STATE_DIR: path.join(tmp, 'sessions'), MATDECK_CLAUDE_HOOK_DIR: path.join(tmp, 'hook')
    });
    delete process.env.MATDECK_HELPER_APP;
    console.log = (...x) => logged.push(x.join(' '));
    console.warn = console.log;
    console.error = console.log;
    const MatDeckServer = require('../../src/index.js');
    // eslint-disable-next-line no-new
    new MatDeckServer();
    check('servidor de teste sobe (porta de teste, não a 8888)', port !== 8888 && await waitFor(() => logged.some((l) => /Sessão: macOS/.test(l)), 15000), logged.slice(-5));
    const r = await get(port, '/api/autodetect');
    const apps = (r.json && r.json.apps) || [];
    check('GET /api/autodetect responde 200 com a lista de apps', r.status === 200 && Array.isArray(apps) && apps.length >= 4, { status: r.status, json: r.json });
    check('cada app traz id, nome, escolha e perfil resolvido', apps.length > 0 && apps.every((a) => a.id && a.label && typeof a.choice === 'string' && 'resolved' in a), apps.slice(0, 2));
    check('Discord está na lista', apps.some((a) => a.id === 'discord'), apps.map((a) => a.id));

    await fake.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exitCode = fails ? 1 : 0;
    out(fails ? `\n${fails} check(s) falharam` : '\nTodos os checks passaram');
    process.kill(process.pid, 'SIGTERM');
})().catch((e) => { out('ERRO', e); process.exitCode = 1; fs.rmSync(tmp, { recursive: true, force: true }); process.kill(process.pid, 'SIGTERM'); });
