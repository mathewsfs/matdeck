// Recarga por versão do deck: o tablet só deve recarregar quando os arquivos que ele tem forem mesmo diferentes dos do
// servidor. A comparação usa a impressão digital dos arquivos (build); a versão só vale para cliente antigo sem build.
// Antes, CLIENT_VERSION fixo no app.js ('1.3.1') divergia do package.json e todo deck carregava duas vezes ao abrir.
// Sobe o servidor em processo (plataforma darwin com helper falso) em pastas temporárias. Uso: node deck-version.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const vm = require('vm');
const WebSocket = require('ws');
const fakeHelper = require('../fake-helper');

let fails = 0;
const out = console.log;
const logged = [];
const check = (n, ok, extra) => { out((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 5000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) return false; await sleep(25); } return true; };
const root = path.join(__dirname, '..', '..', '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const VERSION = require('../../package.json').version;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'matdeck-version-'));
const sock = path.join(tmp, 'h.sock');
const port = 23000 + Math.floor(Math.random() * 1000);

// O servidor lê PORT e as pastas ao carregar o módulo: o ambiente precisa estar pronto ANTES do require
// (senão ele sobe na porta padrão 8888, a do app de verdade).
Object.assign(process.env, { MATDECK_PLATFORM: 'darwin', MATDECK_HELPER_SOCKET: sock, MATDECK_DATA_DIR: path.join(tmp, 'data'), PORT: String(port), MATDECK_TRAY: '0', MATDECK_ELGATO: '0', MATDECK_CLAUDE_STATE_DIR: path.join(tmp, 'sessions'), MATDECK_CLAUDE_HOOK_DIR: path.join(tmp, 'hook') });
delete process.env.MATDECK_HELPER_APP;
const MatDeckServerClass = require('../../src/index.js');

const get = (p) => new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port, path: p }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); })
        .on('error', (e) => resolve({ status: 0, body: e.message }));
});

(async () => {
    // --- clientes: a versão vem do servidor (meta injetada na página), nunca de um literal no código
    const appSrc = read('server/web/app.js');
    const legacySrc = read('server/web/app.legacy.js');
    const manageSrc = read('server/web/manage.js');
    check('app.js não fixa a versão num literal', !/CLIENT_VERSION\s*=\s*['"]\d/.test(appSrc), (appSrc.match(/CLIENT_VERSION\s*=.*/) || [])[0]);
    check('app.js lê a versão da meta matdeck-version', /meta\[name="matdeck-version"\]/.test(appSrc));
    check('app.legacy.js regenerado sem a versão fixa', /matdeck-version/.test(legacySrc) && !/CLIENT_VERSION\s*=\s*['"]\d/.test(legacySrc));
    check('manage.js não fixa a versão no clientHello', !/clientHello[^}]*version:\s*['"]\d/.test(manageSrc), (manageSrc.match(/clientHello[^}]*/) || [])[0]);

    // --- deck: só recarrega se a marca da sessão ficou gravada (sem armazenamento, recarregar viraria laço)
    const grab = (src, name) => { const i = src.indexOf(`function ${name}(`); if (i < 0) throw new Error(`function ${name} não encontrada`); let depth = 0; const j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') depth++; else if (src[k] === '}') { depth--; if (!depth) return src.slice(i, k + 1); } } return ''; };
    let markReloadedFor = null;
    try { markReloadedFor = vm.runInNewContext(grab(appSrc, 'markReloadedFor') + '; markReloadedFor', {}); } catch (e) { check('app.js tem markReloadedFor', false, e.message); }
    if (markReloadedFor) {
        const memory = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };
        const s = memory();
        check('marca nova: recarrega uma vez', markReloadedFor('2.0.0+abc', s) === true);
        check('mesma versão de novo na sessão: não recarrega', markReloadedFor('2.0.0+abc', s) === false);
        check('versão diferente na mesma sessão: recarrega', markReloadedFor('2.0.0+def', s) === true);
        check('setItem lança (Safari antigo em navegação privada): não recarrega', markReloadedFor('x', { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } }) === false);
        check('setItem não grava nada: não recarrega', markReloadedFor('x', { getItem: () => null, setItem: () => {} }) === false);
        check('sem armazenamento: não recarrega', markReloadedFor('x', null) === false);
    }

    // --- impressão digital pelo conteúdo: no Flatpak o mtime é 0, então tamanho+mtime não enxerga troca de mesmo tamanho
    const mkWeb = (name, files) => { const d = path.join(tmp, name); for (const [f, c] of Object.entries(files)) { const p = path.join(d, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c); fs.utimesSync(p, 0, 0); } return d; };
    const a = mkWeb('web-a', { 'style.css': 'a{color:#111111}', 'vendor/x.js': 'var a=1;' });
    const b = mkWeb('web-b', { 'style.css': 'a{color:#222222}', 'vendor/x.js': 'var a=1;' });
    const c = mkWeb('web-c', { 'style.css': 'a{color:#111111}', 'vendor/x.js': 'var a=2;' });
    const a2 = mkWeb('web-a2', { 'style.css': 'a{color:#111111}', 'vendor/x.js': 'var a=1;' });
    let builds = {};
    try { builds = { a: MatDeckServerClass.computeAssetBuild(a), b: MatDeckServerClass.computeAssetBuild(b), c: MatDeckServerClass.computeAssetBuild(c), a2: MatDeckServerClass.computeAssetBuild(a2) }; } catch (e) { builds = { erro: e.message }; }
    check('build muda com troca de conteúdo de mesmo tamanho e mtime 0', !!builds.a && builds.a !== builds.b, builds);
    check('build enxerga arquivos em subpastas (vendor/)', !!builds.a && builds.a !== builds.c, builds);
    check('build é estável para o mesmo conteúdo', !!builds.a && builds.a === builds.a2, builds);

    // --- servidor
    const fake = await fakeHelper.start({ socketPath: sock, hello: { version: '1.5.0', pid: 1, platform: { version: '15.8.1', arch: 'arm64' }, permissions: { accessibility: true } } });
    for (const op of ['permissions.status', 'window.subscribe', 'audio.master.subscribe']) fake.setHandler(op, () => ({ accessibility: true, subscribed: true }));
    fake.setHandler('window.active', () => ({ app: 'Finder', bundleId: 'com.apple.finder', pid: 1, title: '' }));
    fake.setHandler('audio.master.get', () => ({ volume: 30, muted: false }));
    fake.setHandler('apps.list', () => ({ apps: [] }));
    console.log = (...x) => logged.push(x.join(' '));
    console.warn = console.log;
    const server = new MatDeckServerClass();
    check('servidor sobe', await waitFor(() => logged.some((l) => /Sessão: macOS/.test(l)), 15000), logged.slice(-5));
    check('servidor de teste escuta na porta de teste (não na 8888)', (await get('/api/status')).status !== 0, port);

    for (const page of ['/', '/manage']) {
        const res = await get(page);
        check(`${page}: meta matdeck-version com a versão do package.json`, res.status === 200 && res.body.includes(`<meta name="matdeck-version" content="${VERSION}">`), res.status);
        check(`${page}: meta matdeck-build com a impressão do servidor`, res.body.includes(`<meta name="matdeck-build" content="${server.assetBuild}">`));
    }

    const hello = async (payload) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/deck`);
        const msgs = [];
        ws.on('message', (m) => { try { msgs.push(JSON.parse(m)); } catch (e) { /* ignora */ } });
        await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
        ws.send(JSON.stringify(Object.assign({ event: 'clientHello', device: 'Web Client', width: 1024, height: 768 }, payload)));
        await sleep(400);
        ws.close();
        return msgs.filter((m) => m.event === 'reload');
    };
    const same = await hello({ version: '0.0.1-qualquer', build: server.assetBuild });
    check('build igual ao do servidor: não recarrega, mesmo com versão diferente', same.length === 0, same);
    const staleBuild = await hello({ version: VERSION, build: 'deadbeef' });
    check('build diferente: recarrega', staleBuild.length === 1 && !staleBuild[0].force && String(staleBuild[0].version).includes(server.assetBuild), staleBuild);
    const oldClient = await hello({ version: '1.3.1' });
    check('cliente antigo sem build e com outra versão: recarrega', oldClient.length === 1, oldClient);
    const oldSame = await hello({ version: VERSION });
    check('cliente sem build e com a mesma versão: não recarrega', oldSame.length === 0, oldSame);

    await fake.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exitCode = fails ? 1 : 0;
    out(fails ? `\n${fails} check(s) falharam` : '\nTodos os checks passaram');
    process.kill(process.pid, 'SIGTERM');
})().catch((e) => { out('ERRO', e); process.exitCode = 1; process.kill(process.pid, 'SIGTERM'); });
