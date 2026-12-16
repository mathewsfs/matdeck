// Rede do deck (server/web/app.js e o prelúdio do legado), sem navegador:
//  N1  o fetch do legado (prelude.js) rejeita no abort e no prazo; apiFetch tem prazo; a sessão volta sozinha
//  S6  o vigia da tela achatada só recarrega com o deck conectado e com o servidor respondendo
//  S8  conexão morta que parece viva (socket "aberto" sem tráfego) é detectada só no cliente
// Extrai funções do app.js pelo nome e roda em vm com DOM, fetch e relógio falsos. Uso: node deck-network.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const root = path.join(__dirname, '..', '..', '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const appSrc = read('server/web/app.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

/** Texto de uma função do app.js (inclui o `async` da frente); null se não existir. */
function grab(name) {
    const i = appSrc.indexOf(`function ${name}(`);
    if (i < 0) return null;
    const start = appSrc.slice(Math.max(0, i - 6), i) === 'async ' ? i - 6 : i;
    let depth = 0;
    for (let k = appSrc.indexOf('{', i); k < appSrc.length; k++) {
        if (appSrc[k] === '{') depth++;
        else if (appSrc[k] === '}') { depth--; if (!depth) return appSrc.slice(start, k + 1); }
    }
    return null;
}
/** Valor de uma constante de topo do app.js (const NOME = número;). */
function constValue(name) {
    const m = new RegExp(`const ${name} = (\\d+);`).exec(appSrc);
    return m ? Number(m[1]) : null;
}
function need(names) {
    const missing = names.filter((n) => !grab(n));
    if (missing.length) { check(`app.js define ${missing.join(', ')}`, false); return null; }
    return names.map(grab).join('\n');
}

(async () => {
    // ------------------------------------------------------------------
    // N1a: o fetch do prelúdio rejeita quando o XHR é abortado (o window.stop() do Safari 9 aborta pedidos)
    // ------------------------------------------------------------------
    {
        const xhrs = [];
        function FakeXHR() { xhrs.push(this); this.headers = {}; }
        FakeXHR.prototype.open = function (m, u) { this.method = m; this.url = u; };
        FakeXHR.prototype.setRequestHeader = function (k, v) { this.headers[k] = v; };
        FakeXHR.prototype.send = function () {};
        const win = { XMLHttpRequest: FakeXHR, Promise, Object, Array, Symbol };
        win.window = win;
        vm.createContext(win);
        vm.runInContext(read('scripts/legacy-build/prelude.js'), win);
        check('prelúdio instala o fetch quando falta', typeof win.fetch === 'function');
        const settle = (p) => Promise.race([p.then(() => 'resolveu', () => 'rejeitou'), sleep(80).then(() => 'pendente')]);

        const pAbort = win.fetch('/api/session');
        const x1 = xhrs[xhrs.length - 1];
        if (typeof x1.onabort === 'function') x1.onabort(); else if (typeof x1.onloadend === 'function') x1.onloadend();
        check('fetch do legado rejeita quando o pedido é abortado', (await settle(pAbort)) === 'rejeitou');

        // Firefox (medido): o window.stop() encerra o XHR disparando só loadend, sem abort nem error
        const pLoadend = win.fetch('/api/session');
        const xl = xhrs[xhrs.length - 1];
        xl.readyState = 0; xl.status = 0;
        if (typeof xl.onloadend === 'function') xl.onloadend();
        if (typeof xl.dispatch === 'function') xl.dispatch('loadend');
        check('fetch do legado rejeita quando o pedido termina só com loadend (stop() no Firefox)', (await settle(pLoadend)) === 'rejeitou');

        const pTimeout = win.fetch('/api/status');
        const x2 = xhrs[xhrs.length - 1];
        if (typeof x2.ontimeout === 'function') x2.ontimeout();
        check('fetch do legado rejeita no tempo esgotado', (await settle(pTimeout)) === 'rejeitou');

        const pOk = win.fetch('/api/status');
        const x3 = xhrs[xhrs.length - 1];
        x3.status = 200; x3.responseText = '{"ok":true}'; x3.onload();
        const r = await pOk;
        check('fetch do legado continua resolvendo a resposta normal', r.ok === true && r.status === 200 && (await r.text()) === '{"ok":true}');
    }

    // ------------------------------------------------------------------
    // N1b: apiFetch com prazo: um pedido que nunca responde vira { ok:false, status:0 } no prazo
    // ------------------------------------------------------------------
    {
        const src = need(['apiFetch']);
        if (src) {
            let aborted = 0;
            class FakeAbortController { constructor() { this.signal = { aborted: false }; } abort() { this.signal.aborted = true; aborted++; } }
            const ctx = { setTimeout, clearTimeout, Promise, JSON, AbortController: FakeAbortController, fetch: () => new Promise(() => {}), API_TIMEOUT_MS: constValue('API_TIMEOUT_MS') };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
            const t0 = Date.now();
            const res = await Promise.race([ctx.apiFetch('/api/session', undefined, 60), sleep(1000).then(() => 'pendente')]);
            check('apiFetch desiste no prazo pedido', res !== 'pendente' && res.ok === false && res.status === 0 && Date.now() - t0 < 900, res);
            check('apiFetch cancela o pedido atrasado quando o navegador tem AbortController', aborted === 1);

            ctx.AbortController = undefined; // Safari 9: sem AbortController, o prazo vale do mesmo jeito
            const res2 = await Promise.race([ctx.apiFetch('/api/status', undefined, 40), sleep(1000).then(() => 'pendente')]);
            check('apiFetch tem prazo mesmo sem AbortController (iPad 2)', res2 !== 'pendente' && res2.ok === false && res2.status === 0, res2);

            ctx.fetch = () => new Promise(() => {});
            const res3 = await Promise.race([ctx.apiFetch('/api/status'), sleep(constValue('API_TIMEOUT_MS') + 2000).then(() => 'pendente')]);
            check('apiFetch tem um prazo padrão (API_TIMEOUT_MS) quando ninguém pede outro', constValue('API_TIMEOUT_MS') > 0 && constValue('API_TIMEOUT_MS') <= 15000 && res3 !== 'pendente', { API_TIMEOUT_MS: constValue('API_TIMEOUT_MS') });

            ctx.fetch = async () => ({ ok: true, status: 200, text: async () => '{"role":"trusted"}' });
            const ok = await ctx.apiFetch('/api/session', undefined, 500);
            check('apiFetch continua devolvendo os dados de uma resposta normal', ok.ok === true && ok.status === 200 && ok.data && ok.data.role === 'trusted');
        }
    }

    // ------------------------------------------------------------------
    // S8: decisão pura sobre a conexão a cada leitura do /api/status
    // ------------------------------------------------------------------
    {
        const src = need(['connectionVerdict']);
        if (src) {
            const STALE = constValue('WS_STALE_MS');
            check('WS_STALE_MS definido (silêncio que exige conferência)', STALE >= 10000 && STALE <= 60000, STALE);
            const v = vm.runInNewContext(src + '; connectionVerdict', { WS_STALE_MS: STALE || 20000, STATUS_FAILS_TO_RECONNECT: constValue('STATUS_FAILS_TO_RECONNECT') || 2, WS_CONNECT_GRACE_MS: constValue('WS_CONNECT_GRACE_MS') || 4000 });
            const base = { state: 'connected', statusOk: true, failures: 0, wsStamp: 1000, httpStamp: 1500, silentMs: 1000, busy: false };
            check('conectado e servidor respondendo: nada a fazer', v(base) === 'none');
            check('conectado, /api/status falhou 1 vez: ainda espera', v({ ...base, statusOk: false, failures: 1 }) === 'none');
            check('conectado, /api/status falhou 2 vezes seguidas: reconecta (servidor sumiu sem fechar o socket)', v({ ...base, statusOk: false, failures: 2 }) === 'reconnect');
            check('conectado, servidor produz estatísticas que não chegam pelo socket e o socket está mudo: reconecta',
                v({ ...base, wsStamp: 1000, httpStamp: 1000 + (STALE || 20000) + 5000, silentMs: (STALE || 20000) + 1000 }) === 'reconnect');
            check('socket mudo, mas o servidor também não produziu nada novo (coleta parada): não reconecta (sem laço)',
                v({ ...base, wsStamp: 1000, httpStamp: 1000, silentMs: 600000 }) === 'none');
            check('estatísticas novas no HTTP, mas o socket teve tráfego recente: não reconecta',
                v({ ...base, wsStamp: 1000, httpStamp: 900000, silentMs: 2000 }) === 'none');
            check('sem carimbo de estatísticas (nunca chegou nenhuma): não reconecta pelo silêncio',
                v({ ...base, wsStamp: 0, httpStamp: 0, silentMs: 600000 }) === 'none' && v({ ...base, wsStamp: null, httpStamp: 5000, silentMs: 600000 }) === 'none');
            check('desconectado e o servidor respondeu: retoma a sessão', v({ ...base, state: 'offline' }) === 'resume');
            check('desconectado, mas já há sessão ou reconexão em andamento: não duplica', v({ ...base, state: 'offline', busy: true }) === 'none');
            check('desconectado e o servidor não respondeu: nada a fazer (a reconexão normal segue)', v({ ...base, state: 'offline', statusOk: false, failures: 3 }) === 'none');
            check('conectando há pouco: nada a fazer', v({ ...base, state: 'connecting' }) === 'none' && v({ ...base, state: 'connecting', connectingMs: 1500 }) === 'none' && v({ ...base, state: 'connecting', statusOk: false, failures: 5, connectingMs: 60000 }) === 'none');
            const GRACE = constValue('WS_CONNECT_GRACE_MS');
            check('WS_CONNECT_GRACE_MS definido e menor que o prazo do socket', GRACE > 0 && GRACE < (constValue('WS_CONNECT_TIMEOUT_MS') || 0), GRACE);
            check('socket "conectando" além da tolerância com o servidor respondendo por HTTP: recomeça já', v({ ...base, state: 'connecting', connectingMs: (GRACE || 4000) + 1000 }) === 'reconnect');
            check('socket "conectando" além da tolerância, mas com sessão em andamento: não duplica', v({ ...base, state: 'connecting', connectingMs: (GRACE || 4000) + 1000, busy: true }) === 'none');
        }
    }

    // ------------------------------------------------------------------
    // S6 + recarga segura: o vigia só age conectado; a recarga só acontece com o servidor respondendo
    // ------------------------------------------------------------------
    {
        const src = need(['layoutLooksBroken', 'checkLayoutHealth', 'reloadWhenServerUp']);
        if (src) {
            const st = { reloads: 0, calls: [], statusOk: true };
            const storage = { v: {}, getItem(k) { return k in this.v ? this.v[k] : null; }, setItem(k, val) { this.v[k] = String(val); } };
            const key = { offsetHeight: 8 };
            const ctx = {
                Number, isFinite, Date, String, Promise,
                LAYOUT_STRIKES: 2, LAYOUT_RELOAD_COOLDOWN_MS: 60000, RELOAD_CHECK_MS: 3000, layoutStrikes: 0,
                connectionState: 'offline',
                document: { visibilityState: 'visible' },
                window: { innerHeight: 672 },
                sessionStorage: storage,
                gridEl: { querySelector: () => key },
                location: { reload() { st.reloads++; } },
                apiFetch: async (url, opts, ms) => { st.calls.push({ url, ms }); return st.statusOk ? { ok: true, status: 200, data: {} } : { ok: false, status: 0, data: null }; }
            };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);

            for (let i = 0; i < 4; i++) { ctx.checkLayoutHealth(); await flush(); }
            check('vigia: deck desconectado com tela achatada não recarrega (evita a página de erro do navegador)', st.reloads === 0 && st.calls.length === 0, st);

            ctx.connectionState = 'connecting';
            for (let i = 0; i < 4; i++) { ctx.checkLayoutHealth(); await flush(); }
            check('vigia: deck conectando não recarrega', st.reloads === 0, st);

            ctx.connectionState = 'connected';
            st.statusOk = false;
            for (let i = 0; i < 2; i++) { ctx.checkLayoutHealth(); await flush(); }
            check('vigia: conectado, mas o servidor não responde à conferência: não recarrega', st.reloads === 0 && st.calls.some((c) => c.url === '/api/status'), st);

            storage.v = {};
            st.statusOk = true;
            for (let i = 0; i < 2; i++) { ctx.checkLayoutHealth(); await flush(); }
            check('vigia: conectado e o servidor respondendo: recarrega depois de 2 leituras', st.reloads === 1, st);

            st.reloads = 0; st.calls = [];
            st.statusOk = true;
            const did = await ctx.reloadWhenServerUp();
            check('reloadWhenServerUp confere o /api/status com prazo e recarrega', did === true && st.reloads === 1 && st.calls[0].url === '/api/status' && st.calls[0].ms > 0, st);
            st.reloads = 0; st.statusOk = false;
            const did2 = await ctx.reloadWhenServerUp();
            check('reloadWhenServerUp não recarrega com o servidor fora', did2 === false && st.reloads === 0);
            st.statusOk = true;
            let marked = 0;
            const did3 = await ctx.reloadWhenServerUp(() => { marked++; return false; });
            check('reloadWhenServerUp respeita a guarda antes de recarregar (marca de versão não gravou)', did3 === false && st.reloads === 0 && marked === 1);
        }
    }

    // ------------------------------------------------------------------
    // N1c + S8: pollStatus retoma a sessão e derruba o socket morto
    // ------------------------------------------------------------------
    {
        const src = need(['connectionVerdict', 'pollStatus', 'noteServerMessage']);
        if (src) {
            const st = { sessions: 0, drops: 0, http: { ok: true, status: 200, data: { ip: '10.0.0.2', port: 8888, profile: 'default', hardware: { timestamp: 50000 } } } };
            let now = 100000;
            const ctx = {
                Date: { now: () => now }, Number, isFinite, Math, String, Promise,
                WS_STALE_MS: constValue('WS_STALE_MS') || 20000, STATUS_FAILS_TO_RECONNECT: constValue('STATUS_FAILS_TO_RECONNECT') || 2,
                WS_CONNECT_GRACE_MS: constValue('WS_CONNECT_GRACE_MS') || 4000,
                connectionState: 'offline', statusFailures: 0, lastWsMessageAt: 0, lastWsStatsStamp: 0, wsAttemptAt: 0,
                sessionBusy: false, wsReconnectTimer: null, pairingShown: false,
                serverAddress: '', currentProfile: 'default',
                hardwareHud: { hasAttribute: () => true },
                renderConnectionUI() {}, updateHardwareHud() {},
                apiFetch: async () => st.http,
                startSession: () => { st.sessions++; },
                dropDeadSocket: () => { st.drops++; }
            };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);

            await ctx.pollStatus();
            check('pollStatus: deck desconectado e servidor de volta → retoma a sessão (N1)', st.sessions === 1 && st.drops === 0, st);

            st.sessions = 0; ctx.sessionBusy = true;
            await ctx.pollStatus();
            check('pollStatus: com a sessão já em andamento, não dispara outra', st.sessions === 0);
            ctx.sessionBusy = false;

            ctx.pairingShown = true;
            await ctx.pollStatus();
            check('pollStatus: com a tela de PIN aberta, não reabre a sessão (não pede outro PIN)', st.sessions === 0);
            ctx.pairingShown = false;

            ctx.wsReconnectTimer = 123;
            await ctx.pollStatus();
            check('pollStatus: com uma reconexão já agendada, espera por ela', st.sessions === 0);
            ctx.wsReconnectTimer = null;

            // conectado: socket "aberto" com o servidor sumido
            ctx.connectionState = 'connected'; ctx.noteServerMessage({ event: 'hardwareStats', stats: { timestamp: 50000 } });
            st.http = { ok: false, status: 0, data: null };
            await ctx.pollStatus();
            check('pollStatus: 1 falha com o socket aberto ainda não derruba', st.drops === 0 && ctx.statusFailures === 1, { drops: st.drops, f: ctx.statusFailures });
            await ctx.pollStatus();
            check('pollStatus: 2 falhas seguidas com o socket aberto derrubam e reconectam (S8)', st.drops === 1, { drops: st.drops, f: ctx.statusFailures });

            // conectado: servidor responde, mas as estatísticas não chegam pelo socket (socket congelado)
            st.drops = 0; ctx.statusFailures = 0;
            now = 100000; ctx.noteServerMessage({ event: 'hardwareStats', stats: { timestamp: 50000 } });
            now += (ctx.WS_STALE_MS + 2000);
            st.http = { ok: true, status: 200, data: { hardware: { timestamp: 50000 + ctx.WS_STALE_MS + 5000 } } };
            await ctx.pollStatus();
            check('pollStatus: estatísticas novas só pelo HTTP e socket mudo → derruba e reconecta (S8)', st.drops === 1, st);

            st.drops = 0;
            now = 500000; ctx.noteServerMessage({ event: 'updateKey' });
            st.http = { ok: true, status: 200, data: { hardware: { timestamp: 9000000 } } };
            await ctx.pollStatus();
            check('pollStatus: socket com tráfego recente não é derrubado', st.drops === 0);
            check('pollStatus: sucesso zera a contagem de falhas', ctx.statusFailures === 0);

            // conectando há muito tempo, com o servidor respondendo por HTTP (socket preso depois que a rede voltou)
            st.drops = 0;
            ctx.connectionState = 'connecting'; ctx.wsAttemptAt = now - (ctx.WS_CONNECT_GRACE_MS + 3000);
            await ctx.pollStatus();
            check('pollStatus: socket preso em "conectando" com o servidor respondendo → recomeça (sem esperar o prazo do socket)', st.drops === 1, st);
            st.drops = 0; ctx.wsAttemptAt = now - 500;
            await ctx.pollStatus();
            check('pollStatus: socket abrindo agora não é derrubado', st.drops === 0);
        }
    }

    // ------------------------------------------------------------------
    // S8b: /api/status que vence o prazo com o socket dando sinal de vida depois que o pedido saiu não é sinal de
    // servidor sumido. No iPad 2 (sem AbortController) os pedidos presos enquanto o PC dormia ocupam as 6 conexões
    // do navegador; o PC acorda, o socket novo abre e recebe estatísticas, mas o /api/status espera na fila até o
    // prazo. Contar essas falhas derrubava o socket saudável recém-aberto e a tela escurecia de novo.
    // ------------------------------------------------------------------
    {
        const src = need(['connectionVerdict', 'pollStatus', 'noteServerMessage']);
        if (src) {
            const st = { drops: 0, pending: [] };
            let now = 1000000;
            const ctx = {
                Date: { now: () => now }, Number, isFinite, Math, String, Promise,
                WS_STALE_MS: constValue('WS_STALE_MS') || 20000, STATUS_FAILS_TO_RECONNECT: constValue('STATUS_FAILS_TO_RECONNECT') || 2,
                WS_CONNECT_GRACE_MS: constValue('WS_CONNECT_GRACE_MS') || 4000,
                connectionState: 'connected', statusFailures: 0, lastWsMessageAt: 0, lastWsStatsStamp: 0, wsAttemptAt: 0,
                sessionBusy: false, wsReconnectTimer: null, pairingShown: false,
                serverAddress: '', currentProfile: 'default',
                hardwareHud: { hasAttribute: () => true },
                renderConnectionUI() {}, updateHardwareHud() {},
                apiFetch: () => new Promise((resolve) => st.pending.push(resolve)),
                startSession() {},
                dropDeadSocket: () => { st.drops++; ctx.statusFailures = 0; }
            };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
            const FAIL = { ok: false, status: 0, data: null };
            const stats = () => ctx.noteServerMessage({ event: 'hardwareStats', stats: { timestamp: now } });
            const opened = () => ctx.noteServerMessage(null); // o que o onopen registra
            /** Um /api/status que sai agora e vence o prazo 8 s depois; com `signalAfterMs`, o socket dá sinal de vida
             *  (`signal`, estatísticas por padrão) esse tempo depois de o pedido sair, antes do prazo. */
            const timedOutPoll = async (signalAfterMs, signal) => {
                const p = ctx.pollStatus();
                let waited = 0;
                if (signalAfterMs !== undefined) { now += signalAfterMs; waited = signalAfterMs; (signal || stats)(); }
                now += 8000 - waited;
                st.pending.shift()(FAIL);
                await p;
            };
            const reset = () => { st.drops = 0; st.pending = []; ctx.statusFailures = 0; ctx.connectionState = 'connected'; };

            // socket recém-aberto e saudável (estatísticas a cada segundo), /api/status preso na fila do navegador
            reset();
            opened();
            for (let i = 0; i < 3; i++) await timedOutPoll(1000);
            check('pollStatus: /api/status vencido com estatísticas chegando pelo socket durante a espera não derruba o socket (iPad 2 acordando)',
                st.drops === 0 && ctx.statusFailures === 0, { drops: st.drops, f: ctx.statusFailures });

            // pedido que saiu antes do socket abrir: a abertura prova que o servidor responde
            reset();
            now += 60000;
            await timedOutPoll(500, opened);
            check('pollStatus: /api/status que saiu antes do socket abrir e venceu depois não conta como falha', ctx.statusFailures === 0, { f: ctx.statusFailures });

            // tráfego só antes do pedido sair: o socket morreu e o detector continua valendo
            reset();
            now += 60000; stats(); now += 1000;
            await timedOutPoll();
            await timedOutPoll();
            check('pollStatus: socket mudo desde antes do pedido sair: 2 falhas seguidas ainda derrubam (S8)', st.drops === 1, { drops: st.drops, f: ctx.statusFailures });

            // socket que morre no meio de um pedido lento: essa falha não conta, as duas seguintes derrubam (no máximo um
            // ciclo do /api/status a mais para perceber a conexão morta)
            reset();
            now += 60000;
            await timedOutPoll(500);
            const afterFirst = { drops: st.drops, f: ctx.statusFailures };
            await timedOutPoll();
            const afterSecond = { drops: st.drops, f: ctx.statusFailures };
            await timedOutPoll();
            check('pollStatus: socket que morre durante o pedido: a falha com tráfego não conta e as duas seguintes derrubam',
                afterFirst.drops === 0 && afterFirst.f === 0 && afterSecond.drops === 0 && afterSecond.f === 1 && st.drops === 1, { afterFirst, afterSecond, drops: st.drops });

            // um sinal de vida do socket depois de uma falha já contada zera a sequência: a falha contada perdeu a razão
            reset();
            now += 60000;
            await timedOutPoll();
            const counted = ctx.statusFailures;
            await timedOutPoll(500);
            await timedOutPoll();
            check('pollStatus: falha com tráfego do socket no meio zera a sequência (não junta com a falha anterior)',
                counted === 1 && st.drops === 0 && ctx.statusFailures === 1, { counted, drops: st.drops, f: ctx.statusFailures });
        }
    }

    // ------------------------------------------------------------------
    // Ligações no app.js e no legado
    // ------------------------------------------------------------------
    {
        const ws = appSrc.slice(appSrc.indexOf('function initWebSocket('), appSrc.indexOf('function layoutDump('));
        check('onmessage registra o tráfego do socket (noteServerMessage)', /noteServerMessage\(/.test(ws));
        check('initWebSocket tem prazo para abrir o socket (WS_CONNECT_TIMEOUT_MS)', /WS_CONNECT_TIMEOUT_MS/.test(ws) && constValue('WS_CONNECT_TIMEOUT_MS') > 0);
        const sess = grab('startSession') || '';
        check('startSession não roda duas vezes ao mesmo tempo (sessionBusy)', /sessionBusy/.test(sess));
        check('voltar ao primeiro plano confere a conexão na hora (checkConnectionNow)', /visibilitychange[\s\S]{0,200}checkConnectionNow|checkConnectionNow[\s\S]{0,200}visibilitychange/.test(appSrc) && /pageshow[\s\S]{0,200}checkConnectionNow|checkConnectionNow[\s\S]{0,200}pageshow/.test(appSrc));
        const reloadCase = appSrc.slice(appSrc.indexOf("case 'reload':"), appSrc.indexOf("case 'notify':"));
        check("recarga pedida pelo servidor passa pela conferência (reloadWhenServerUp)", /reloadWhenServerUp/.test(reloadCase) && /msg\.force/.test(reloadCase));
        const legacy = read('server/web/app.legacy.js');
        check('app.legacy.js regenerado com a rede nova', /connectionVerdict/.test(legacy) && /reloadWhenServerUp/.test(legacy) && /onabort/.test(legacy));
        check('app.legacy.js regenerado sem contar a falha do /api/status que viu o socket vivo', /socketAlive = lastWsMessageAt > sentAt/.test(legacy));
    }

    console.log(fails ? `\n${fails} falha(s)` : '\nTudo OK');
    process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
