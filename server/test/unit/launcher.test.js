// Lançador do Flatpak (flatpak/matdeck.sh), rodado fora do sandbox. MATDECK_SERVER_DIR aponta para um servidor falso
// que segue um roteiro por execução (serve, crash, stop, restart); xdg-open, notify-send e flatpak-spawn falsos só
// registram as chamadas. Cobre o "abrir e às vezes não abre direito" no PC:
//   S1  clique com o servidor parado: sobe e abre o gerenciador quando ele responde
//   S2  segundo clique (ou o início automático) durante a subida: não morre com a porta ocupada
//   S3  "Abrir gerenciador" com o servidor parado: sobe antes de abrir (nada de página de conexão recusada)
//   S9  queda inesperada: sobe de novo, com limite, e a saída fica em <dados>/logs/server.log
//   S10 servidor que aceita a conexão e não responde: o lançador decide sozinho (tempo-limite)
// E o contrato do servidor de verdade: porta ocupada → mensagem amigável e código 76 (antes morria sem tratar o erro).
// Nunca usa a porta 8888 nem os dados reais: HOME, XDG_*, TMPDIR e MATDECK_DATA_DIR temporários. Uso: node launcher.test.js
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const fakeHelper = require('../fake-helper');

let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 5000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) return false; await sleep(25); } return true; };

const ROOT = path.join(__dirname, '..', '..', '..');
const LAUNCHER = path.join(ROOT, 'flatpak', 'matdeck.sh');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'matdeck-launcher-'));
const bin = path.join(tmp, 'bin');
const srvDir = path.join(tmp, 'fake-server');

const freePort = () => new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => (port === 8888 ? reject(new Error('porta real')) : resolve(port))); });
});
const listen = (srv, port, host) => new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(port, host, resolve); });
const readLines = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean) : []);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return false; } };

// --- ferramentas falsas (primeiro no PATH) e o servidor falso
fs.mkdirSync(bin);
// node registrado: cada chamada do lançador (sondas e servidor) deixa uma linha em $FAKE_DIR/node-calls
fs.writeFileSync(path.join(bin, 'node'), `#!/bin/sh\nprintf '%s\\n' "$1" >> "$FAKE_DIR/node-calls"\nexec "${process.execPath}" "$@"\n`, { mode: 0o755 });
fs.writeFileSync(path.join(bin, 'xdg-open'), `#!/bin/sh
code=$(node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/api/status').then((r) => console.log(r.status), () => console.log(0))")
echo "$1 $code" >> "$FAKE_DIR/xdg-open.log"
`, { mode: 0o755 });
fs.writeFileSync(path.join(bin, 'notify-send'), '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "$FAKE_DIR/notify.log"\n', { mode: 0o755 });
fs.writeFileSync(path.join(bin, 'flatpak-spawn'), '#!/bin/sh\nprintf \'%s\\n\' "$*" >> "$FAKE_DIR/flatpak-spawn.log"\nexit 1\n', { mode: 0o755 });
fs.mkdirSync(path.join(srvDir, 'src'), { recursive: true });
// Roteiro por execução (FAKE_PLAN, separado por vírgula; o último passo se repete):
//   serve   escuta em PORT depois de FAKE_DELAY_MS e responde /api/status; porta ocupada → sai com 76 (contrato do servidor)
//   crash   sai com 1        stop   sai com 0        restart   sai com 75        hang   fica vivo sem escutar
fs.writeFileSync(path.join(srvDir, 'src', 'index.js'), `
const fs = require('fs');
const http = require('http');
const path = require('path');
const runs = path.join(process.env.FAKE_DIR, 'runs');
fs.appendFileSync(runs, process.pid + '\\n');
const n = fs.readFileSync(runs, 'utf8').trim().split('\\n').length;
const plan = (process.env.FAKE_PLAN || 'serve').split(',');
const step = plan[Math.min(n, plan.length) - 1];
console.log('[fake] execução ' + n + ': ' + step);
if (step === 'crash') { console.error('[fake] boom'); process.exit(1); }
if (step === 'stop') process.exit(0);
if (step === 'restart') process.exit(75);
if (step === 'hang') { setInterval(() => {}, 1000); return; }
setTimeout(() => {
    const srv = http.createServer((req, res) => { res.writeHead(req.url === '/api/status' ? 200 : 404, { 'Content-Type': 'application/json' }); res.end('{}'); });
    srv.on('error', (e) => { if (e.code === 'EADDRINUSE') { console.error('[fake] porta em uso'); process.exit(76); } throw e; });
    srv.listen(Number(process.env.PORT), '127.0.0.1', () => console.log('[fake] no ar'));
}, Number(process.env.FAKE_DELAY_MS || 300));
`);

const scenarios = [];
async function scenario(name, { plan = 'serve', delay = 300, readyTimeout = 4 } = {}) {
    const dir = path.join(tmp, name);
    for (const d of ['home', 'xdg-data', 'xdg-config', 'xdg-state', 'run', 'tmp']) fs.mkdirSync(path.join(dir, d), { recursive: true });
    const sc = { name, dir, port: await freePort(), data: path.join(dir, 'data'), launched: [], extra: [] };
    sc.env = {
        PATH: `${bin}:${process.env.PATH}`, LANG: 'C.UTF-8',
        HOME: path.join(dir, 'home'), XDG_DATA_HOME: path.join(dir, 'xdg-data'), XDG_CONFIG_HOME: path.join(dir, 'xdg-config'),
        XDG_STATE_HOME: path.join(dir, 'xdg-state'), XDG_RUNTIME_DIR: path.join(dir, 'run'), TMPDIR: path.join(dir, 'tmp'),
        MATDECK_DATA_DIR: sc.data, MATDECK_SERVER_DIR: srvDir, PORT: String(sc.port), MATDECK_READY_TIMEOUT: String(readyTimeout),
        FAKE_DIR: dir, FAKE_PLAN: plan, FAKE_DELAY_MS: String(delay)
    };
    scenarios.push(sc);
    return sc;
}
function launch(sc, args) {
    // bash, como diz o shebang do lançador: na CI (Ubuntu) o sh é o dash, que não tem BASH_SOURCE
    const child = spawn('bash', [LAUNCHER, ...args], { cwd: sc.dir, env: sc.env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const r = { child, out: '', exit: null, t0: Date.now(), took: null };
    child.stdout.on('data', (d) => { r.out += d; });
    child.stderr.on('data', (d) => { r.out += d; });
    child.on('exit', (code, signal) => { r.exit = code === null ? signal : code; r.took = Date.now() - r.t0; });
    sc.launched.push(r);
    return r;
}
const runsOf = (sc) => readLines(path.join(sc.dir, 'runs')).map(Number);
const opens = (sc) => readLines(path.join(sc.dir, 'xdg-open.log'));
const notes = (sc) => readLines(path.join(sc.dir, 'notify.log'));
const logOf = (sc) => { const f = path.join(sc.data, 'logs', 'server.log'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''; };
async function cleanup(sc) {
    // o grupo inteiro de cada lançador, mesmo dos que já saíram (sonda órfã esperando o prazo)
    for (const r of sc.launched) { try { process.kill(-r.child.pid, 'SIGKILL'); } catch (e) { /* já saiu */ } }
    for (const pid of runsOf(sc)) if (alive(pid)) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* já saiu */ } }
    for (const close of sc.extra) { try { await close(); } catch (e) { /* ignore */ } }
    await sleep(100);
}

(async () => {
    // um command -v por nome: no dash (sh da CI) o command -v só resolve o primeiro
    const which = require('child_process').spawnSync('sh', ['-c', 'for t in xdg-open notify-send flatpak-spawn node; do command -v "$t"; done'], { env: { PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8' });
    const resolved = which.stdout.trim().split('\n');
    if (resolved.length !== 4 || !resolved.every((p) => p.startsWith(bin + path.sep))) {
        console.log('FAIL ferramentas falsas não ficaram na frente do PATH (abortado para não abrir navegador nem notificar de verdade) -> ' + JSON.stringify(resolved));
        process.exit(1);
    }

    // --- servidor de verdade: porta ocupada → mensagem e código 76 (o WebSocketServer reemitia o erro sem ouvinte)
    {
        const dir = path.join(tmp, 'servidor-real');
        for (const d of ['home', 'xdg-config', 'xdg-state', 'run', 'tmp', 'data']) fs.mkdirSync(path.join(dir, d), { recursive: true });
        const port = await freePort();
        const blocker = net.createServer();
        await listen(blocker, port, '0.0.0.0');
        const sock = path.join(dir, 'h.sock');
        const fake = await fakeHelper.start({ socketPath: sock, hello: { version: '1.5.0', pid: 1, platform: { version: '15.8.1', arch: 'arm64' }, permissions: { accessibility: true } } });
        for (const op of ['permissions.status', 'window.subscribe', 'audio.master.subscribe', 'apps.list']) fake.setHandler(op, () => ({ accessibility: true, subscribed: true, apps: [] }));
        fake.setHandler('audio.master.get', () => ({ volume: 30, muted: false }));
        const env = {
            PATH: process.env.PATH, LANG: 'C.UTF-8', HOME: path.join(dir, 'home'), XDG_CONFIG_HOME: path.join(dir, 'xdg-config'), XDG_STATE_HOME: path.join(dir, 'xdg-state'),
            XDG_RUNTIME_DIR: path.join(dir, 'run'), TMPDIR: path.join(dir, 'tmp'), TMP: path.join(dir, 'tmp'), TEMP: path.join(dir, 'tmp'),
            MATDECK_PLATFORM: 'darwin', MATDECK_HELPER_SOCKET: sock, MATDECK_DATA_DIR: path.join(dir, 'data'), MATDECK_CLAUDE_STATE_DIR: path.join(dir, 'claude-sessions'),
            MATDECK_CLAUDE_HOOK_DIR: path.join(dir, 'claude-hook'), PORT: String(port), MATDECK_TRAY: '0', MATDECK_ELGATO: '0'
        };
        const srv = spawn(process.execPath, [path.join(ROOT, 'server', 'src', 'index.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = ''; srv.stdout.on('data', (d) => { out += d; }); srv.stderr.on('data', (d) => { out += d; });
        let exit = null; srv.on('exit', (code) => { exit = code; });
        await waitFor(() => exit !== null, 15000);
        if (exit === null) srv.kill('SIGKILL');
        check('servidor: porta ocupada → avisa "já está em uso" e sai com 76', exit === 76 && /já está em uso/.test(out), { exit, out: out.slice(-300) });
        check('servidor: o erro da porta não chega sem tratamento ao WebSocketServer', !/Unhandled 'error' event/.test(out), out.slice(-300));
        blocker.close();
        await fake.close();
    }

    // --- S1: clique no ícone com o servidor parado
    {
        const sc = await scenario('s1-clique-servidor-parado');
        const r = launch(sc, []);
        const opened = await waitFor(() => opens(sc).length >= 1, 8000);
        await sleep(800);
        const o = opens(sc);
        check('S1: clique com o servidor parado abre o gerenciador uma vez, já respondendo', opened && o.length === 1 && /\/manage 200$/.test(o[0]), { o, exit: r.exit, log: logOf(sc).slice(-300) });
        check('S1: o lançador segue rodando o servidor', r.exit === null && runsOf(sc).length === 1, { exit: r.exit, runs: runsOf(sc).length });
        await cleanup(sc);
    }

    // --- S3: "Abrir gerenciador" com o servidor parado
    {
        const sc = await scenario('s3-abrir-servidor-parado');
        const r = launch(sc, ['open']);
        await waitFor(() => opens(sc).length >= 1, 8000);
        await sleep(500);
        const o = opens(sc);
        check('S3: "Abrir gerenciador" sobe o servidor e só abre quando ele responde', o.length === 1 && /\/manage 200$/.test(o[0]) && runsOf(sc).length === 1, { o, runs: runsOf(sc).length, exit: r.exit });
        await cleanup(sc);
    }

    // --- servidor já no ar: o clique só abre o gerenciador
    {
        const sc = await scenario('servidor-ja-no-ar');
        const up = http.createServer((req, res) => { res.writeHead(200); res.end('{}'); });
        await listen(up, sc.port, '127.0.0.1');
        sc.extra.push(() => new Promise((r) => up.close(r)));
        const r = launch(sc, []);
        await waitFor(() => r.exit !== null && opens(sc).length >= 1, 6000);
        check('servidor no ar: o clique abre o gerenciador e sai com 0, sem subir outro', r.exit === 0 && opens(sc).length === 1 && runsOf(sc).length === 0, { exit: r.exit, o: opens(sc), runs: runsOf(sc).length });
        await cleanup(sc);
    }

    // --- S2: segundo clique 100 ms depois do primeiro, durante a subida
    {
        const sc = await scenario('s2-clique-duplo', { delay: 500 });
        launch(sc, []);
        await sleep(100);
        launch(sc, []);
        await waitFor(() => sc.launched.some((l) => l.exit !== null), 10000);
        await sleep(400);
        const exits = sc.launched.map((l) => l.exit);
        const live = runsOf(sc).filter(alive);
        check('S2: o clique que perdeu a corrida sai com 0', exits.filter((e) => e === 0).length === 1 && exits.filter((e) => e === null).length === 1, { exits, log: logOf(sc).slice(-400) });
        check('S2: fica exatamente um servidor no ar', live.length === 1, { runs: runsOf(sc), live });
        check('S2: o gerenciador abre com o servidor respondendo', opens(sc).length >= 1 && opens(sc).every((l) => / 200$/.test(l)), opens(sc));
        await cleanup(sc);
    }

    // --- S2: início automático 100 ms depois de um clique
    {
        const sc = await scenario('s2-autostart-durante-subida', { delay: 500 });
        launch(sc, []);
        await sleep(100);
        const auto = launch(sc, ['autostart']);
        await waitFor(() => auto.exit !== null, 10000);
        await waitFor(() => opens(sc).length >= 1, 5000);
        await sleep(500);
        check('S2: início automático durante a subida sai com 0', auto.exit === 0, { exit: auto.exit, log: logOf(sc).slice(-400) });
        check('S2: só o clique abre o gerenciador (o início automático continua mudo)', opens(sc).length === 1, opens(sc));
        await cleanup(sc);
    }

    // --- S10: algo na porta aceita a conexão e nunca responde
    {
        const sc = await scenario('s10-porta-congelada', { readyTimeout: 2 });
        const sockets = new Set();
        const frozen = net.createServer((s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
        await listen(frozen, sc.port, '127.0.0.1');
        sc.extra.push(() => new Promise((r) => { for (const s of sockets) s.destroy(); frozen.close(r); }));
        const r = launch(sc, ['autostart']);
        const done = await waitFor(() => r.exit !== null, 9000);
        check('S10: com a porta congelada o lançador decide sozinho, sem ficar pendurado', done, { took: r.took, log: logOf(sc).slice(-300) });
        check('S10: sai com 76 e avisa na área de trabalho que a porta está ocupada', r.exit === 76 && notes(sc).some((n) => n.includes(String(sc.port))), { exit: r.exit, notes: notes(sc) });
        await cleanup(sc);
    }

    // --- S9: queda inesperada volta sozinha e deixa registro
    {
        const sc = await scenario('s9-queda-volta', { plan: 'crash,serve' });
        const r = launch(sc, []);
        await waitFor(() => opens(sc).length >= 1, 10000);
        await sleep(300);
        const log = logOf(sc);
        check('S9: depois de uma queda o servidor sobe de novo', runsOf(sc).length === 2 && r.exit === null, { runs: runsOf(sc).length, exit: r.exit });
        check('S9: a saída do servidor e o motivo ficam em <dados>/logs/server.log', /\[fake\] boom/.test(log) && /código 1\b/.test(log), log.slice(-500));
        check('S9: o gerenciador abre quando o servidor volta', opens(sc).length === 1 && / 200$/.test(opens(sc)[0]), opens(sc));
        await cleanup(sc);
    }

    // --- S9: caindo sem parar, desiste com aviso
    {
        const sc = await scenario('s9-desiste', { plan: 'crash' });
        const r = launch(sc, ['server']);
        await waitFor(() => r.exit !== null, 15000);
        check('S9: caindo sem parar desiste depois de 4 execuções e sai com o código da queda', runsOf(sc).length === 4 && r.exit === 1, { runs: runsOf(sc).length, exit: r.exit });
        check('S9: ao desistir avisa na área de trabalho', notes(sc).length === 1, notes(sc));
        await cleanup(sc);
    }

    // --- espera num processo só: subida lenta (2,5 s) não vira uma rajada de node -e
    {
        const sc = await scenario('espera-num-processo', { delay: 2500, readyTimeout: 10 });
        launch(sc, []);
        await waitFor(() => opens(sc).length >= 1, 12000);
        const probes = readLines(path.join(sc.dir, 'node-calls')).filter((l) => l === '-e').length;
        check('a espera pelo servidor roda num processo só (no máximo 3 node -e no clique)', opens(sc).length === 1 && probes <= 3, { probes, o: opens(sc) });
        await cleanup(sc);
    }

    // --- servidor vivo que nunca responde: avisa no prazo, sem abrir página morta
    {
        const sc = await scenario('servidor-mudo', { plan: 'hang', readyTimeout: 2 });
        const r = launch(sc, []);
        await waitFor(() => notes(sc).length >= 1, 9000);
        await sleep(500);
        check('servidor que não responde no prazo: uma notificação com a porta, nenhuma aba aberta', notes(sc).length === 1 && notes(sc)[0].includes(String(sc.port)) && opens(sc).length === 0 && r.exit === null, { notes: notes(sc), o: opens(sc), exit: r.exit });
        await cleanup(sc);
    }

    // --- clique com a porta presa por outro programa: um aviso só
    {
        const sc = await scenario('clique-porta-presa', { readyTimeout: 2 });
        const sockets = new Set();
        const foreign = net.createServer((s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); s.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'); });
        await listen(foreign, sc.port, '127.0.0.1');
        sc.extra.push(() => new Promise((r) => { for (const s of sockets) s.destroy(); foreign.close(r); }));
        const r = launch(sc, []);
        await waitFor(() => r.exit !== null, 12000);
        await sleep(500);
        check('clique com a porta presa por outro programa: sai com 76 e avisa uma vez só', r.exit === 76 && notes(sc).length === 1 && notes(sc)[0].includes(String(sc.port)) && opens(sc).length === 0, { exit: r.exit, notes: notes(sc), o: opens(sc) });
        await cleanup(sc);
    }

    // --- caindo sem parar depois de um clique: só o aviso de queda (a espera é cancelada)
    {
        const sc = await scenario('clique-desiste', { plan: 'crash', readyTimeout: 10 });
        const r = launch(sc, []);
        await waitFor(() => r.exit !== null, 15000);
        await sleep(1500);
        check('clique com o servidor caindo sem parar: um aviso só, o de queda', r.exit === 1 && notes(sc).length === 1 && /parou/.test(notes(sc)[0] || ''), { exit: r.exit, notes: notes(sc) });
        await cleanup(sc);
    }

    // --- regressão: 75 (Reiniciar) sobe de novo; 0 (Parar servidor) encerra sem relançar
    {
        const sc = await scenario('reiniciar-e-parar', { plan: 'restart,stop' });
        const r = launch(sc, ['server']);
        await waitFor(() => r.exit !== null, 8000);
        check('código 75 sobe de novo e código 0 encerra sem relançar nem avisar', runsOf(sc).length === 2 && r.exit === 0 && notes(sc).length === 0, { runs: runsOf(sc).length, exit: r.exit, notes: notes(sc) });
        await cleanup(sc);
    }

    const spawned = scenarios.filter((sc) => readLines(path.join(sc.dir, 'flatpak-spawn.log')).length).map((sc) => sc.name);
    check('o lançador avisa pelo notify-send do próprio sandbox (sem flatpak-spawn)', spawned.length === 0, spawned);
    console.log(fails ? `\n${fails} check(s) falharam` : '\nTodos os checks passaram');
    process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.log('ERRO', e); process.exitCode = 1; })
    .finally(async () => { for (const sc of scenarios) await cleanup(sc); });
