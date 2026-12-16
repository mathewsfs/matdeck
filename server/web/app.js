'use strict';
window.MATDECK_APP_LOADED = true; // o carregador do index.html mostra "navegador antigo" se isto não rodar
const CLIENT_VERSION = (document.querySelector('meta[name="matdeck-version"]') || {}).content || ''; // versão do servidor que entregou a página (meta injetada)
const CLIENT_BUILD = (document.querySelector('meta[name="matdeck-build"]') || {}).content || ''; // impressão digital dos assets, injetada pelo servidor

// Chrome 81 (tablet) ignora `gap` em flexbox: marca o <html> e o CSS usa margens no lugar (fim do style.css)
(function detectFlexGap() {
    try {
        const box = document.createElement('div');
        box.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute;visibility:hidden';
        box.appendChild(document.createElement('div'));
        box.appendChild(document.createElement('div'));
        document.documentElement.appendChild(box);
        const supported = box.scrollHeight === 1;
        document.documentElement.removeChild(box);
        if (!supported) document.documentElement.classList.add('no-flex-gap');
    } catch (e) { /* sem detecção, fica o gap */ }
})();
// Sem gap em flex a V1 começava a grade um vão abaixo (margin-top do `.deck-container > * + *`): o motor reproduz na
// pele v1; a v2 (DECK_SKIN) não tem esse vão
const NO_FLEX_GAP = document.documentElement.classList.contains('no-flex-gap');

// Safari 9 (iPad 2) não tem CSS Grid: html.no-grid põe o HUD em flexbox (as teclas vêm do motor em px).
// ?compat=1 força o modo (e o app.legacy.js) para conferir no PC.
const NO_GRID = (function detectGrid() {
    try {
        if (/[?&]compat=1\b/.test(location.search)) return true;
        return !(window.CSS && typeof CSS.supports === 'function' && CSS.supports('display', 'grid'));
    } catch (e) { return false; }
})();
if (NO_GRID) document.documentElement.classList.add('no-grid');
// Modo prévia (index.html?previa=1): o deck dentro do iframe do canvas do gerenciador, na mesma origem. Não abre
// WebSocket, não faz fetch, não lê nem grava storage (o localStorage é o do deck aberto no PC) e não recarrega a página:
// recebe o que desenhar por postMessage (startPreview) e devolve o layout que o motor calculou. Aberto direto, sem
// janela-pai, o ?previa=1 é ignorado e o deck é o normal.
const PREVIEW = /(?:^|[?&])previa=1(?:&|$)/.test(location.search) && window.parent !== window;
let previewSafe = null;     // áreas seguras mandadas pelo gerenciador ({ t, r, b, l }); null = as da janela
let previewReady = false;   // o 'ready' já foi ao pai: só depois dele o layout vai junto (o esqueleto do boot não conta)
let previewAdjust = null;   // ajuste por classe das faces ({ <classe>: { blocos } }) mandado pelo gerenciador, no lugar do `ajuste` da loadFace; null = o da loadFace
// Vidro com desfoque (backdrop-filter, no style.css atrás de html.nova) só nos navegadores novos: o Safari 9 do iPad 2
// aceita o -webkit-backdrop-filter, e o Chrome 81 (sem gap em flex) fica de fora junto
if (!NO_GRID && !NO_FLEX_GAP) document.documentElement.classList.add('nova');
const NO_OBJECT_FIT = !('objectFit' in document.documentElement.style); // Safari 9: <img> esticaria a capa
// iOS aberto pela Tela de Início: a barra de status fica por cima da página (status-bar-style translúcido)
if (navigator.standalone === true) document.documentElement.classList.add('ios-standalone');

// ----------------------------------------------------
// ESTADO GLOBAL
// ----------------------------------------------------
let ws = null;
let wsReconnectTimer = null;
let wsConnectTimer = null;
let lastWsMessageAt = 0;        // hora (relógio do aparelho) da última mensagem recebida pelo socket
let lastWsStatsStamp = 0;       // carimbo (relógio do servidor) das últimas estatísticas recebidas pelo socket
let statusFailures = 0;         // leituras seguidas do /api/status sem resposta e sem sinal de vida do socket enquanto esperavam
let currentProfile = 'default';
let currentProfileName = '';
let drawnProfile = null;        // perfil desenhado na grade (só o applyProfile grava; o profileList e o pollStatus mudam o currentProfile antes)
let keysData = [];
let profileList = null;         // [{id,name}] visíveis no tablet (evento WS `profileList`)
let hasLoadedProfile = false;
let connectionState = 'connecting';
let serverAddress = '';

// Limpezas de arraste ativas (garante que nada fique em `window` após remover teclas)
const activeDragCleanups = new Set();

const VOLUME_THROTTLE_MS = 50;
const DRAG_THRESHOLD_PX = 6;
const SWIPE_MIN_X = 80;
const SWIPE_MAX_Y = 40;
const SWIPE_LABEL_MS = 900;

const FONT_KEY = 'matdeck.font';
// Tema do deck (dia, noite, madrugada): o do PC vem no deckConfig (tema 'auto' pelo relógio do aparelho, com o início de
// cada tema em temaHorarios, ou um tema fixo); a folha de opções guarda em THEME_CHOICE_KEY um tema fixo só deste
// aparelho (sem ele, "Igual ao PC"). A pré-pintura do index.html repete a conta do pickTheme antes do app.js carregar.
const THEME_CHOICE_KEY = 'matdeck.tema';
const THEMES = ['dia', 'noite', 'madrugada'];
const THEME_HOURS_DEFAULT = { dia: '06:00', noite: '18:00', madrugada: '00:00' };
const THEME_HOUR_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DECK_PAGINAS = ['faces-e-perfis', 'so-perfis', 'so-faces'];   // deckConfig.paginas: o que o deck mostra (o primeiro é o padrão)
const THEME_TICK_MS = 60000;

// ----------------------------------------------------
// ELEMENTOS DO DOM
// ----------------------------------------------------
const $ = (id) => document.getElementById(id);

const gridWrap = $('deck-grid-wrap');
const gridEl = $('deck-grid');
const dotsEl = $('deck-dots');
const profileNameEl = $('deck-profile-name');
const deckOverlay = $('deck-overlay');
const deckOverlayTitle = $('deck-overlay-title');
const deckOverlaySub = $('deck-overlay-sub');
const deckOverlayMain = $('deck-overlay-main');
const pairCard = $('pair-card');
const pairForm = $('pair-form');
const pairPin = $('pair-pin');
const pairSubmit = $('pair-submit');
const pairStatus = $('pair-status');
const swipeLabel = $('swipe-label');
const hardwareHud = $('hardware-hud');

const connDot = $('deck-ring');  // anel de conexão na faixa de pé: abre a folha de opções
const sheetBackdrop = $('sheet');
const sheetClose = $('sheet-close');
const sheetTitle = $('sheet-title');
const sheetStatusDot = $('sheet-status-dot');
const sheetProfile = $('sheet-profile');
const sheetIp = $('sheet-ip');
const profileSheet = $('profile-sheet');           // lista de perfis (toque no nome do perfil, na página Perfil)
const profileSheetClose = $('profile-sheet-close');
const profileListEl = $('profile-list');
const themeSeg = $('tema-seg');
const fontSeg = $('font-seg');
const btnFullscreen = $('btn-fullscreen');
const btnFullscreenLabel = $('btn-fullscreen-label');

// HUD
const hudCpuVal = $('hud-cpu-val');
const hudCpuTemp = $('hud-cpu-temp');
const hudCpuBar = $('hud-cpu-bar');
const hudGpuVal = $('hud-gpu-val');
const hudGpuTemp = $('hud-gpu-temp');
const hudGpuBar = $('hud-gpu-bar');
const hudVramVal = $('hud-vram-val');
const hudVramPct = $('hud-vram-pct');
const hudVramBar = $('hud-vram-bar');
const hudRamVal = $('hud-ram-val');
const hudRamPct = $('hud-ram-pct');
const hudRamBar = $('hud-ram-bar');
const hudGpuCard = $('hud-gpu');
const hudVramCard = $('hud-vram');
const hudRamCard = $('hud-ram');

const toastContainer = $('toast-container');

// ----------------------------------------------------
// UTILITÁRIOS
// ----------------------------------------------------

// Nenhum pedido ao servidor fica pendurado mais que isso: no iOS 9 um window.stop() aborta pedidos sem aviso,
// e uma rede que some deixa o pedido sem resposta; pendurado, ele travaria a sessão e o deck não voltaria sozinho
const API_TIMEOUT_MS = 8000;

/** fetch que nunca lança nem fica pendurado: devolve { ok, status, data } ou { ok:false, status:0, error } no prazo. */
async function apiFetch(url, options, timeoutMs) {
    const ms = timeoutMs > 0 ? timeoutMs : API_TIMEOUT_MS;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = null;
    const deadline = new Promise((resolve) => {
        timer = setTimeout(() => {
            if (ctrl) { try { ctrl.abort(); } catch (e) { /* ignore */ } }
            resolve({ ok: false, status: 0, data: null, error: new Error('Tempo esgotado') });
        }, ms);
    });
    const request = (async () => {
        try {
            const res = await fetch(url, ctrl ? Object.assign({}, options, { signal: ctrl.signal }) : options);
            let data = null;
            const text = await res.text();
            if (text) {
                try { data = JSON.parse(text); } catch (e) { data = null; }
            }
            return { ok: res.ok, status: res.status, data };
        } catch (error) {
            return { ok: false, status: 0, data: null, error };
        }
    })();
    try {
        return await Promise.race([request, deadline]);
    } finally {
        clearTimeout(timer);
    }
}

function wsSend(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
        return true;
    }
    return false;
}

function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
}

function setHidden(el, hidden) {
    if (!el) return;
    if (hidden) el.setAttribute('hidden', '');
    else el.removeAttribute('hidden');
}

function fmtTemp(temp) {
    return (temp === null || temp === undefined || Number.isNaN(Number(temp))) ? '--°C' : `${Math.round(temp)}°C`;
}

function fmtPct(v) {
    return (v === null || v === undefined || Number.isNaN(Number(v))) ? '--%' : `${Math.round(v)}%`;
}

function fmtGb(v) {
    return (v === null || v === undefined || Number.isNaN(Number(v))) ? '-- GB' : `${Number(v).toFixed(1)} GB`;
}

// Na prévia o storage não existe: nada se lê (tudo cai no padrão) e nada se grava
function storageGet(key) {
    if (PREVIEW) return null;
    try { return localStorage.getItem(key); } catch (e) { return null; }
}

function storageSet(key, value) {
    if (PREVIEW) return;
    try { localStorage.setItem(key, value); } catch (e) { /* ignore */ }
}

function storageRemove(key) {
    if (PREVIEW) return;
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
}

// ----------------------------------------------------
// TOASTS
// ----------------------------------------------------
/**
 * Toast/banner no topo. `type`: info | success | warning | error | poke.
 * `title` (opcional) vira a primeira linha; `onClose` é chamado uma única vez ao sumir.
 */
function toast(message, opts = {}) {
    const { type = 'info', duration = 4000, title = '', onClose = null } = opts;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.setAttribute('role', (type === 'error' || type === 'poke') ? 'alert' : 'status');

    const body = document.createElement('div');
    body.className = 'toast-body';
    if (title) {
        const titleEl = document.createElement('span');
        titleEl.className = 'toast-title';
        titleEl.textContent = title;
        body.appendChild(titleEl);
    }
    if (message) {
        const text = document.createElement('span');
        text.className = 'toast-text';
        text.textContent = message;
        body.appendChild(text);
    }

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'toast-close';
    close.setAttribute('aria-label', 'Fechar aviso');
    close.innerHTML = '<svg class="ico" aria-hidden="true"><use xlink:href="#i-close" href="#i-close"/></svg>';

    el.appendChild(body);
    el.appendChild(close);
    toastContainer.appendChild(el);

    let timer = null;
    let closed = false;
    const dismiss = () => {
        if (closed) return;
        closed = true;
        if (timer) clearTimeout(timer);
        el.classList.add('toast-leaving');
        setTimeout(() => el.remove(), 180);
        if (typeof onClose === 'function') onClose();
    };
    close.addEventListener('click', dismiss);
    if (duration > 0) timer = setTimeout(dismiss, duration);

    // Mantém no máximo 4 toasts visíveis
    while (toastContainer.children.length > 4) toastContainer.firstElementChild.remove();
    return dismiss;
}

// ----------------------------------------------------
// NOTIFICAÇÕES DO SERVIDOR (evento WS `notify`)
// ----------------------------------------------------
const NOTIFY_TYPE_BY_LEVEL = { info: 'info', success: 'success', warn: 'warning', poke: 'poke' };
const NOTIFY_TTL_MIN = 1500;
const NOTIFY_TTL_MAX = 30000;
const notifyDismissers = new Map(); // id -> dismiss (um notify com o mesmo id substitui o anterior)

function showServerNotification(n) {
    const title = typeof n.title === 'string' ? n.title.trim() : '';
    const text = typeof n.text === 'string' ? n.text.trim() : '';
    if (!title && !text) return;

    const level = NOTIFY_TYPE_BY_LEVEL[n.level] ? n.level : 'info';
    const ttl = Number(n.ttlMs);
    const duration = clamp(Number.isFinite(ttl) && ttl > 0 ? ttl : 5000, NOTIFY_TTL_MIN, NOTIFY_TTL_MAX);
    const id = (typeof n.id === 'string' || typeof n.id === 'number') ? String(n.id) : null;

    if (id && notifyDismissers.has(id)) notifyDismissers.get(id)();

    const dismiss = toast(text || title, {
        type: NOTIFY_TYPE_BY_LEVEL[level],
        title: text ? title : '',
        duration,
        onClose: () => { if (id && notifyDismissers.get(id) === dismiss) notifyDismissers.delete(id); }
    });
    if (id) notifyDismissers.set(id, dismiss);

    if (level === 'poke') pokeAttention();
}

/** Vibração + beep curto; ambos opcionais e silenciosos se o navegador bloquear. */
function pokeAttention() {
    try {
        if (typeof navigator.vibrate === 'function') navigator.vibrate([120, 60, 120]);
    } catch (e) { /* ignore */ }
    playBeep();
}

let beepCtx = null;

function playBeep() {
    try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        if (!beepCtx) beepCtx = new Ctx();
        if (beepCtx.state === 'suspended') {
            // Sem gesto do usuário o resume pode ficar pendente: nesse caso o beep simplesmente não toca.
            beepCtx.resume().catch(() => {});
        }
        const t = beepCtx.currentTime;
        const osc = beepCtx.createOscillator();
        const gain = beepCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, t);
        osc.frequency.setValueAtTime(1175, t + 0.09);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
        osc.connect(gain);
        gain.connect(beepCtx.destination);
        osc.start(t);
        osc.stop(t + 0.22);
    } catch (e) { /* ignore */ }
}

// ----------------------------------------------------
// WEBSOCKET
// ----------------------------------------------------
// Queda breve (servidor reiniciando, Wi-Fi piscando) não escurece a tela: com as teclas desenhadas, só o ponto de
// status muda até OFFLINE_GRACE_MS. O cartão não alterna de texto a cada tentativa; depois de OFFLINE_LONG_MS sem
// conexão ele passa a dizer que o servidor está indisponível.
const OFFLINE_GRACE_MS = 2000;
const OFFLINE_LONG_MS = 15000;
let connectionLostAt = 0;       // início do período atual sem conexão (0 = conectado)
let everConnected = false;
let offlineUiTimer = null;

/** Texto do cartão de conexão pelo tempo sem conexão (estável entre uma tentativa e outra). */
function offlineCopy(elapsedMs, hasProfile) {
    if (elapsedMs >= OFFLINE_LONG_MS) return { title: 'Servidor indisponível', sub: 'Verifique se o MatDeck está em execução neste PC. Tentando reconectar...' };
    if (hasProfile) return { title: 'Reconectando...', sub: 'As teclas voltam a responder assim que a conexão for restabelecida.' };
    return { title: 'Conectando ao servidor...', sub: 'As teclas aparecem assim que o MatDeck responder.' };
}

/** Espera até a próxima tentativa: curta logo depois de uma conexão aberta cair (reinício do servidor), normal depois. */
function reconnectDelay(justLost) {
    return justLost ? 300 : 2500;
}

function setConnectionState(state) {
    // state: 'connecting' | 'connected' | 'offline'
    connectionState = state;
    if (state === 'connected') {
        connectionLostAt = 0;
        everConnected = true;
        if (offlineUiTimer) { clearTimeout(offlineUiTimer); offlineUiTimer = null; }
        document.body.classList.remove('is-offline');
        renderConnectionUI();
        if (hasLoadedProfile) hideDeckOverlay();
        else showDeckOverlay('Carregando perfil...', 'Aguardando o servidor enviar as teclas.', true);
        return;
    }
    if (!connectionLostAt) connectionLostAt = Date.now();
    renderConnectionUI();
    if (hasLoadedProfile && !document.body.classList.contains('is-offline')) {
        if (!offlineUiTimer) offlineUiTimer = setTimeout(() => { offlineUiTimer = null; if (connectionState !== 'connected') showOfflineUi(); }, OFFLINE_GRACE_MS);
        return;
    }
    showOfflineUi();
}

function showOfflineUi() {
    const copy = offlineCopy(Date.now() - connectionLostAt, hasLoadedProfile);
    document.body.classList.add('is-offline');
    showDeckOverlay(copy.title, copy.sub, true);
}

function showDeckOverlay(title, sub, busy) {
    // Cada tentativa de reconexão passa por aqui: reescrever o mesmo texto refaz o layout à toa no iPad 2
    if (deckOverlayTitle.textContent !== title) deckOverlayTitle.textContent = title;
    if (deckOverlaySub.textContent !== (sub || '')) deckOverlaySub.textContent = sub || '';
    setHidden(deckOverlay, false);
    gridEl.setAttribute('aria-busy', busy ? 'true' : 'false');
}

function hideDeckOverlay() {
    setHidden(deckOverlay, true);
    gridEl.setAttribute('aria-busy', 'false');
}

// Conexão morta que parece viva (PC suspenso, Wi-Fi que caiu sem fechar o socket): o servidor detecta pelo ping do
// protocolo, que o navegador responde sozinho e o JavaScript não vê. Sem mudar o protocolo, o deck confere pelo
// /api/status (pollStatus) e decide com connectionVerdict.
const WS_CONNECT_TIMEOUT_MS = 10000;   // socket que não abre nesse prazo é descartado e tentado de novo
const WS_CONNECT_GRACE_MS = 4000;      // socket ainda abrindo depois disso, com o servidor respondendo por HTTP = preso
const WS_STALE_MS = 20000;             // socket mudo há mais que isso enquanto o servidor produz estatísticas novas = morto
const STATUS_FAILS_TO_RECONNECT = 2;   // leituras seguidas do /api/status sem resposta com o socket "aberto" = servidor sumiu
let wsAttemptAt = 0;                   // quando o socket atual começou a abrir
let lastHelloClasse = null;            // classe da tela no último clientHello enviado: o relayout manda outro quando ela muda

/** Registra o tráfego do socket: hora da última mensagem e carimbo das últimas estatísticas. */
function noteServerMessage(msg) {
    lastWsMessageAt = Date.now();
    if (msg && msg.event === 'hardwareStats' && msg.stats && msg.stats.timestamp) lastWsStatsStamp = Number(msg.stats.timestamp) || lastWsStatsStamp;
}

/**
 * O que fazer com a conexão a cada leitura do /api/status, só com dados do cliente:
 *  conectado e o /api/status sem resposta STATUS_FAILS_TO_RECONNECT vezes seguidas → 'reconnect' (pollStatus não conta
 *  a falha de um pedido que viu o socket abrir ou receber mensagem depois de sair);
 *  conectado, socket mudo há WS_STALE_MS e o servidor com estatísticas mais novas que as do socket → 'reconnect';
 *  conectando há mais de WS_CONNECT_GRACE_MS com o servidor respondendo por HTTP (socket preso) → 'reconnect';
 *  desconectado, servidor respondendo e nada em andamento (sessão, reconexão agendada, tela de PIN) → 'resume';
 *  senão 'none'. O silêncio sozinho nunca reconecta: com a coleta parada o socket fica mudo e continua vivo.
 * s = { state, statusOk, failures, wsStamp, httpStamp, silentMs, connectingMs, busy }
 */
function connectionVerdict(s) {
    if (s.state === 'connected') {
        if (!s.statusOk) return s.failures >= STATUS_FAILS_TO_RECONNECT ? 'reconnect' : 'none';
        const wsStamp = Number(s.wsStamp) || 0;
        const httpStamp = Number(s.httpStamp) || 0;
        if (wsStamp > 0 && httpStamp - wsStamp > WS_STALE_MS && s.silentMs > WS_STALE_MS) return 'reconnect';
        return 'none';
    }
    if (s.state === 'connecting') return s.statusOk && !s.busy && s.connectingMs > WS_CONNECT_GRACE_MS ? 'reconnect' : 'none';
    if (s.state === 'offline' && s.statusOk && !s.busy) return 'resume';
    return 'none';
}

/** Solta um socket: sem ouvintes (um onclose atrasado não mexe no estado do socket novo) e fechado. */
function detachSocket(sock) {
    if (!sock) return;
    sock.onopen = sock.onmessage = sock.onclose = sock.onerror = null;
    try { sock.close(); } catch (e) { /* ignore */ }
}

/** Conexão morta que parecia viva, ou socket que não abriu no prazo: solta o socket e retoma pela sessão na hora. */
function dropDeadSocket() {
    if (wsConnectTimer) { clearTimeout(wsConnectTimer); wsConnectTimer = null; }
    detachSocket(ws);
    ws = null;
    statusFailures = 0;
    setConnectionState('offline');
    cancelAllDrags();
    startSession();
}

function initWebSocket() {
    if (wsReconnectTimer) { clearTimeout(wsReconnectTimer); wsReconnectTimer = null; }
    if (wsConnectTimer) { clearTimeout(wsConnectTimer); wsConnectTimer = null; }
    detachSocket(ws); // nunca dois sockets vivos
    ws = null;
    const loc = window.location;
    const wsUrl = (loc.protocol === 'https:' ? 'wss://' : 'ws://') + loc.host + '/deck';

    setConnectionState('connecting');

    try {
        ws = new WebSocket(wsUrl);
    } catch (e) {
        setConnectionState('offline');
        wsReconnectTimer = setTimeout(() => { wsReconnectTimer = null; initWebSocket(); }, 2500);
        return;
    }

    const sock = ws;
    wsAttemptAt = Date.now();
    wsConnectTimer = setTimeout(() => {
        wsConnectTimer = null;
        if (ws === sock && sock.readyState === 0) dropDeadSocket();
    }, WS_CONNECT_TIMEOUT_MS);

    let opened = false;
    ws.onopen = () => {
        opened = true;
        if (wsConnectTimer) { clearTimeout(wsConnectTimer); wsConnectTimer = null; }
        statusFailures = 0;
        noteServerMessage(null);
        setConnectionState('connected');
        const hello = helloPayload();
        if (wsSend(hello)) { lastHelloClasse = hello.classe || null; noteHelloSent(hello); }
    };

    ws.onmessage = (event) => {
        try {
            const msg = JSON.parse(event.data);
            noteServerMessage(msg);
            handleServerMessage(msg);
        } catch (e) {
            console.error('Erro ao ler WebSocket:', e);
            toast('Erro ao processar mensagem do servidor: ' + ((e && e.message) || e), { type: 'error', duration: 8000 });
        }
    };

    ws.onclose = () => {
        if (wsConnectTimer) { clearTimeout(wsConnectTimer); wsConnectTimer = null; }
        setConnectionState('offline');
        cancelAllDrags();
        // Volta pela sessão: se o acesso deste aparelho foi removido no gerenciador, a tela de PIN reaparece
        if (!wsReconnectTimer) wsReconnectTimer = setTimeout(() => { wsReconnectTimer = null; startSession(); }, reconnectDelay(opened));
    };

    ws.onerror = () => {
        try { sock.close(); } catch (e) { /* ignore */ }
    };
}

/** Diagnóstico remoto (POST /api/debug/layout): geometria e estilos das teclas, para navegadores sem console (iPad). */
function layoutDump() {
    const props = ['display', 'position', 'flexDirection', 'justifyContent', 'alignItems', 'flex', 'width', 'height', 'fontSize', 'padding', 'textAlign', 'objectFit', 'objectPosition', 'transform', 'marginLeft'];
    const node = (el, depth) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const out = { c: (el.getAttribute('class') || el.tagName).slice(0, 70), r: [r.left, r.top, r.width, r.height].map(Math.round), sw: el.scrollWidth, cw: el.clientWidth, t: (el.children.length ? '' : (el.textContent || '').slice(0, 30)) };
        for (const p of props) out[p] = cs[p];
        if (depth > 0 && el.children.length) out.ch = Array.from(el.children).slice(0, 10).map(c => node(c, depth - 1));
        return out;
    };
    // Layout do motor: classe, página, palco medido e o retângulo de cada bloco ([x, y, larg, alt, página])
    let layout = null;
    if (lastLayout) {
        const rects = {};
        for (const id of Object.keys(lastLayout.res.porId)) { const b = lastLayout.res.porId[id]; rects[id] = [b.x, b.y, b.larg, b.alt, b.pagina]; }
        layout = { classe: lastLayout.res.classe, pagina: currentPage, paginas: lastLayout.res.paginas.length, vp: lastLayout.vp, rects };
    }
    const dump = { ua: navigator.userAgent, w: window.innerWidth, h: window.innerHeight, html: document.documentElement.className, keys: Array.from(gridEl.children).map(k => node(k, 3)), layout };
    // Com faces carregadas: o layout de cada uma e a secção à mostra (sem faces o dump é o de antes)
    const faceIds = FACE_IDS.filter((id) => faceLayouts[id]);
    if (faceIds.length) {
        dump.faces = {};
        for (const id of faceIds) {
            const res = faceLayouts[id];
            const rects = {};
            for (const uid of Object.keys(res.porId)) { const b = res.porId[uid]; rects[uid] = [b.x, b.y, b.larg, b.alt, b.pagina]; }
            dump.faces[id] = { classe: res.classe, paginas: res.paginas.length, rects };
        }
        dump.secao = { tipo: shown.tipo, id: shown.id, n: shown.tipo === 'perfil' ? currentPage : shown.n };
    }
    return dump;
}

/**
 * clientHello: os campos da V1 (o servidor confere o build por eles) e o que o motor desenha, que o servidor guarda por
 * aparelho: caps, o palco do último layout (áreas seguras em [t, r, b, l]), a classe da tela e o perfil à mostra.
 * Sem layout ainda (palco sem tamanho), vão só as caps; sem perfil carregado, sem página.
 */
function helloPayload() {
    const hello = {
        event: 'clientHello',
        device: 'Web Client',
        version: CLIENT_VERSION,
        build: CLIENT_BUILD,
        width: window.innerWidth,
        height: window.innerHeight,
        caps: ['layout', 'faces']
    };
    if (lastLayout) {
        const vp = lastLayout.vp;
        hello.viewport = { w: vp.w, h: vp.h, safe: [vp.safe.t, vp.safe.r, vp.safe.b, vp.safe.l], dpr: window.devicePixelRatio || 1 };
        hello.classe = lastLayout.res.classe;
    }
    // A página à mostra: a face, ou o Perfil depois do primeiro perfil; antes disso, nenhuma
    const cur = locate(sections()).cur;
    if (cur.tipo === 'face') hello.pagina = { tipo: 'face', id: cur.id };
    else if (hasLoadedProfile) hello.pagina = { tipo: 'perfil', id: currentProfile };
    return hello;
}

/** O hello saiu: o servidor passa a saber a página dele (e só ela), então o pageVisible seguinte só sai se a página mudar. */
function noteHelloSent(hello) {
    lastSentPage = hello.pagina ? pageKey(hello.pagina.tipo, hello.pagina.id) : '';
}

// Marca, por sessão do navegador, a versão para a qual o deck já recarregou. Só devolve true se a marca ficou
// gravada: sem armazenamento (navegação privada no Safari antigo) recarregar a cada conexão viraria um laço.
function markReloadedFor(version, storage) {
    try {
        if (!storage || storage.getItem('matdeck-reloaded-for') === version) return false;
        storage.setItem('matdeck-reloaded-for', version);
        return storage.getItem('matdeck-reloaded-for') === version;
    } catch (e) {
        return false;
    }
}

function sessionStorageOrNull() {
    try { return window.sessionStorage || null; } catch (e) { return null; }
}

/**
 * Perfil recebido do servidor. O mesmo perfil com a mesma estrutura (reconexão, salvamento no gerenciador) atualiza
 * as teclas no lugar: redesenhar a grade inteira faz a tela toda sumir e voltar no iPad.
 */
function applyProfile(msg) {
    const rows = msg.rows || 3;
    const cols = msg.cols || 5;
    const nextKeys = Array.isArray(msg.keys) ? msg.keys : [];
    // O "n/d" do fader vale como foi desenhado (key-unavailable): o updateKey muda keysData sem refazer a ligação do toque
    const drawnShape = k => { const el = document.getElementById(`deck-key-${k.index}`); return keyShape(k, el ? el.classList.contains('key-unavailable') : undefined); };
    // Comparado com o desenhado, não com o currentProfile: a reconexão manda o profileList{current} antes do loadProfile
    const inPlace = hasLoadedProfile && msg.id === drawnProfile && rows === gridRows && cols === gridCols && sameKeyShapes(keysData, nextKeys, drawnShape);
    // Perfil novo abre na página 0; o mesmo perfil (no lugar ou redesenhado) fica na página, presa ao limite novo
    if (msg.id !== drawnProfile) currentPage = 0;
    drawnProfile = msg.id;
    currentProfile = msg.id;
    currentProfileName = msg.name || msg.id || '';
    // HUD só quando o perfil pede explicitamente (embutidos não definem -> oculto); o relayout decide pela classe da tela
    hudWanted = msg.showHardwareHud === true;
    hasLoadedProfile = true;
    hideDeckOverlay();
    if (inPlace) {
        syncKeysInPlace(nextKeys);
        requestRelayout();
    } else {
        keysData = nextKeys;
        renderGrid(rows, cols);
    }
    renderConnectionUI();
}

function handleServerMessage(msg) {
    if (!msg || typeof msg !== 'object') return;

    switch (msg.event) {
        case 'loadProfile':
            applyProfile(msg);
            break;
        case 'loadFace':
            applyFace(msg);
            break;
        case 'updateKey': {
            // A tecla de uma face (profile 'face:<id>') nunca é do perfil: o keysData não a conhece. O desenho dela no lugar é do applyFaceUpdate
            if (typeof msg.profile === 'string' && msg.profile.slice(0, 5) === 'face:') { applyFaceUpdate(msg); break; }
            // Sempre pelo campo index: perfis embutidos têm buracos (Spotify: 0, 2, 4, 7...), a posição no array não bate
            const idx = msg.keyIndex;
            if (msg.key && typeof idx === 'number') {
                const existing = keysData.find(k => k && k.index === idx);
                if (existing) {
                    const hadAction = MatDeckLayout.hasAction(existing);
                    Object.assign(existing, msg.key);
                    updateSingleKeyUI(idx);
                    // Tecla que ganhou ou perdeu ação aparece ou some nas classes derivadas, sem redesenho. Só então:
                    // os blocos de estatística chegam várias vezes por segundo e medir o palco a cada um forçaria layout
                    if (MatDeckLayout.hasAction(existing) !== hadAction) requestRelayout();
                }
            }
            break;
        }
        case 'hardwareStats':
            updateHardwareHud(msg.stats);
            break;
        case 'layoutDump':
            wsSend({ event: 'layoutDump', dump: layoutDump() });
            break;
        case 'reload':
            // Recarga periódica pedida pelo servidor (Ajustes → Dispositivos): sempre recarrega, se o servidor responder
            if (msg.force) { setTimeout(() => reloadWhenServerUp(), 300); break; }
            // Servidor atualizado: recarrega para pegar o app.js/style.css novos (uma vez por versão e por sessão)
            if (msg.version) setTimeout(() => reloadWhenServerUp(() => markReloadedFor(msg.version, sessionStorageOrNull())), 300);
            break;
        case 'notify':
            showServerNotification(msg);
            break;
        case 'profileList':
            if (Array.isArray(msg.profiles)) {
                profileList = msg.profiles.filter(p => p && p.id);
                if (msg.current) currentProfile = msg.current;
                const entry = profileList.find(p => p.id === currentProfile);
                if (entry && entry.name) currentProfileName = entry.name;
                renderConnectionUI();
            }
            break;
        case 'deckConfig':
            // Ajustes do deck (só para quem anunciou caps): guardados para a próxima carga, e o layout se refaz quando
            // nenhum dedo estiver na tela
            deckConfig = sanitizeDeckConfig(msg);
            storageSet('matdeck.deckConfig', JSON.stringify(deckConfig));
            applyTema();
            requestRelayout();
            settle();
            break;
        default:
            break;
    }
}

// ----------------------------------------------------
// HUD DE HARDWARE
// ----------------------------------------------------
const TEMP_HOT = 75;

function setBar(bar, pct, isHot) {
    const v = (pct === null || pct === undefined || Number.isNaN(Number(pct))) ? 0 : clamp(Number(pct), 0, 100);
    bar.style.width = `${v}%`;
    bar.classList.toggle('is-hot', !!isHot);
}

function updateHardwareHud(stats) {
    if (!stats) return;
    // Marcas com histerese do servidor (stats.hot), as mesmas da tecla; sem elas (servidor antigo), o limite cru
    const hotMarks = stats.hot || {};

    if (stats.cpu) {
        const hot = typeof hotMarks.cpu === 'boolean' ? hotMarks.cpu : (typeof stats.cpu.temp === 'number' && stats.cpu.temp >= TEMP_HOT);
        hudCpuVal.textContent = fmtPct(stats.cpu.usage);
        hudCpuTemp.textContent = fmtTemp(stats.cpu.temp);
        hudCpuTemp.classList.toggle('is-hot', hot);
        hudCpuTemp.classList.toggle('is-unknown', stats.cpu.temp === null || stats.cpu.temp === undefined);
        setBar(hudCpuBar, stats.cpu.usage, hot);
    }

    if (stats.gpu) {
        const gpuAvailable = stats.gpu.available !== false;
        hudGpuCard.classList.toggle('is-unavailable', !gpuAvailable);
        hudVramCard.classList.toggle('is-unavailable', !gpuAvailable);
        hudGpuCard.title = gpuAvailable ? '' : 'Nenhuma GPU monitorada neste PC';
        hudVramCard.title = gpuAvailable ? '' : 'Nenhuma GPU monitorada neste PC';

        if (gpuAvailable) {
            const hot = typeof hotMarks.gpu === 'boolean' ? hotMarks.gpu : (typeof stats.gpu.temp === 'number' && stats.gpu.temp >= TEMP_HOT);
            hudGpuVal.textContent = fmtPct(stats.gpu.usage);
            hudGpuTemp.textContent = fmtTemp(stats.gpu.temp);
            hudGpuTemp.classList.toggle('is-hot', hot);
            hudGpuTemp.classList.toggle('is-unknown', stats.gpu.temp === null || stats.gpu.temp === undefined);
            setBar(hudGpuBar, stats.gpu.usage, hot);

            hudVramVal.textContent = fmtGb(stats.gpu.vramUsedGB);
            hudVramPct.textContent = fmtPct(stats.gpu.vramPercent);
            setBar(hudVramBar, stats.gpu.vramPercent);
        } else {
            hudGpuVal.textContent = '--%';
            hudGpuTemp.textContent = '--°C';
            hudGpuTemp.classList.remove('is-hot');
            setBar(hudGpuBar, 0);
            hudVramVal.textContent = '-- GB';
            hudVramPct.textContent = '--%';
            setBar(hudVramBar, 0);
        }
    }

    if (stats.ram) {
        hudRamVal.textContent = fmtGb(stats.ram.usedGB);
        hudRamPct.textContent = fmtPct(stats.ram.percent);
        setBar(hudRamBar, stats.ram.percent);
        if (typeof stats.ram.freeGB === 'number') {
            hudRamCard.title = `${stats.ram.freeGB.toFixed(1)} GB livres`;
        }
    }
}

// ----------------------------------------------------
// GRADE DE TECLAS
// ----------------------------------------------------
function cancelAllDrags() {
    for (const cleanup of [...activeDragCleanups]) cleanup();
    activeDragCleanups.clear();
}

let gridRows = 3;
let gridCols = 5;

/** Tamanho da tecla em células {cols, rows}, limitado à grade. `tall` (legado) = fader de 1x2. */
function spanOf(cfg, cols = gridCols, rows = gridRows) {
    if (!cfg) return { cols: 1, rows: 1 };
    let c = Math.max(1, parseInt(cfg.colSpan, 10) || 1);
    let r = Math.max(1, parseInt(cfg.rowSpan, 10) || (cfg.tall && isSliderKey(cfg) ? 2 : 1));
    const col = cfg.index % cols;
    const row = Math.floor(cfg.index / cols);
    c = Math.min(c, cols - col);
    r = Math.min(r, rows - row);
    return { cols: c, rows: r };
}

/** Fader alto e estreito: 1 coluna por 2+ linhas. */
function isTallKey(cfg) {
    if (!cfg || !isSliderKey(cfg) || isWideKey(cfg)) return false;
    const sp = spanOf(cfg);
    return sp.rows > 1 && sp.cols === 1;
}

// ----------------------------------------------------
// PALCO: as teclas ficam em position:absolute, com o retângulo que o motor (layout.js) calcula para o #deck-grid-wrap
// medido. Um nó por célula da grade salva (literalCells), sempre os mesmos: o relayout (rotação, resize, HUD, tecla
// que ganha ou perde ação) só regrava o estilo de quem mudou e oculta o que a classe da tela não desenha.
// ----------------------------------------------------
const DECK_SKIN = 'v2';          // pele do motor nos perfis: as métricas da V1 com o pé da faixa (pontinhos, nome e anel)
let keyNodes = new Map();        // id do bloco (uid ou k<index>) -> nó da tecla
let layoutRev = 0;               // muda a cada conjunto novo de nós (renderGrid, esqueleto)
let lastLayout = null;           // { res, vp, key, rev, low } do último layout aplicado (low: palco abaixo do piso)
let hudWanted = false;           // o perfil pede o HUD (só aparece nas classes de tablet)
let currentPage = 0;             // página de continuação do Perfil à mostra (0 = a primeira); o trilho anda uma largura por página
const FACE_IDS = ['mesa', 'tocando', 'sistema'];   // as faces que o servidor manda (loadFace), na ordem das secções
let faceDocs = {};               // id da face -> { msg, nodes: Map(uid -> nó), keys: Map(uid -> tecla), shape, geo, epoch }
let faceLayouts = {};            // id da face -> resultado do motor, do último relayout
let facesEpoch = 0;              // muda a cada conjunto novo de nós de uma face
let shown = { tipo: 'perfil', id: '', n: 0 };   // a página à mostra: (secção, página local), nunca o índice global
let relayoutPending = false;     // relayout pedido com um dedo na tela: roda quando ele sair (flushRelayout)
/**
 * Ajustes do deck (mensagem deckConfig do servidor, ou a cópia dela no localStorage), como objeto ou texto JSON:
 * { perfilCelular, tema, temaHorarios: { dia, noite, madrugada }, paginas }. O que não for válido (cache corrompido, valor
 * desconhecido, horário fora de HH:MM) vira o padrão, campo a campo, sem lançar.
 */
function sanitizeDeckConfig(raw) {
    let value = raw;
    if (typeof value === 'string') { try { value = JSON.parse(value); } catch (e) { value = null; } }
    const v = value && typeof value === 'object' ? value : {};
    const hours = v.temaHorarios && typeof v.temaHorarios === 'object' ? v.temaHorarios : {};
    const temaHorarios = {};
    for (const t of THEMES) temaHorarios[t] = typeof hours[t] === 'string' && THEME_HOUR_RE.test(hours[t]) ? hours[t] : THEME_HOURS_DEFAULT[t];
    return {
        perfilCelular: v.perfilCelular === 'em-fila' ? 'em-fila' : 'por-linha',
        tema: v.tema === 'auto' || THEMES.indexOf(v.tema) >= 0 ? v.tema : 'auto',
        temaHorarios,
        paginas: DECK_PAGINAS.indexOf(v.paginas) >= 0 ? v.paginas : DECK_PAGINAS[0]
    };
}
// Ajustes do deck vindos do servidor (deckConfig); até chegarem, os da última conexão, guardados no aparelho
let deckConfig = sanitizeDeckConfig(storageGet('matdeck.deckConfig'));

// ----------------------------------------------------
// PÁGINA LEMBRADA E ABERTURA. Cada aparelho guarda a última página (secção e id, não o índice) em matdeck.pagina:
//  - com uma face lembrada, as secções das faces ficam reservadas (uma página vazia cada) desde o boot e o trilho já para
//    nela: a loadFace enche sem mover, e o Perfil nunca pisca. Sem loadFace em FACE_WAIT_MS, as reservas saem e fica o Perfil;
//  - sem página lembrada (aparelho novo), abre no Perfil e a primeira loadFace da Mesa leva para a Mesa, uma vez só.
// ----------------------------------------------------
const FACE_WAIT_MS = 3000;
const DOT_W = 16;                // largura de um pontinho na faixa: 8 e 4 de margem de cada lado
const DOT_TAP_W = 44;            // ...e a do pontinho tocável (tablet com faces): o alvo de 44 por 32
const NAME_TAP_H = 44;           // altura que o alvo do nome do perfil no celular busca (a faixa de pé tem 28), só pelo espaço livre sob ele
const PAGE_KEY = 'matdeck.pagina';
let lastSentPage = '';           // 'tipo:id' da página que o servidor sabe deste socket (hello ou pageVisible)

/** A página lembrada ({ tipo, id }) ou null: JSON sujo, tipo desconhecido e face fora de FACE_IDS valem como aparelho novo. */
function sanitizePage(raw) {
    let v = raw;
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = null; } }
    if (!v || typeof v !== 'object' || typeof v.id !== 'string') return null;
    if (v.tipo === 'face' && FACE_IDS.indexOf(v.id) >= 0) return { tipo: 'face', id: v.id };
    if (v.tipo === 'perfil' && v.id) return { tipo: 'perfil', id: v.id };
    return null;
}

function pageKey(tipo, id) {
    return tipo + ':' + id;
}

const rememberedPage = sanitizePage(storageGet(PAGE_KEY));
let faceReserve = !!rememberedPage && rememberedPage.tipo === 'face' && deckConfig.paginas !== 'so-perfis';
let firstJump = !rememberedPage && deckConfig.paginas !== 'so-perfis';
if (faceReserve) {
    shown = { tipo: 'face', id: rememberedPage.id, n: 0 };
    setTimeout(() => { faceReserve = false; applyTrack(); renderDots(); applyWall(); }, FACE_WAIT_MS);
}

/** Palco medido: { w, h, safe }; null sem largura ou sem altura. */
function measureStage() {
    const w = gridWrap.clientWidth;
    const h = gridWrap.clientHeight;
    return w > 0 && h > 0 ? { w, h, safe: previewSafe || readSafeInsets() } : null;
}

/** Área útil do palco: { w, h, safe } medidos; null com o palco achatado (iPad 2 acordando), que não entra no motor. */
function stageViewport() {
    const vp = measureStage();
    if (!vp || pickViewportHeight({ innerHeight: vp.h }, typeof screen !== 'undefined' ? screen : null) === null) return null;
    return vp;
}

/** O perfil carregado como documento do motor. */
function layoutDoc() {
    return { tipo: 'perfil', id: currentProfile, cols: gridCols, rows: gridRows, keys: keysData };
}

/**
 * Grava o retângulo do bloco no nó (px; a página N fica N larguras à direita), com o raio da pele nova: 20% do menor
 * lado do bloco, entre 20 e 34 px (MatDeckLayout.raio). Só escreve se mudou; devolve se escreveu.
 * O fader alto (key-tall) da V1 é uma régua estreita centralizada no bloco: 58% da largura, no mínimo 84 px (era o
 * `justify-self: center; width: 58%` do item de grade). Sem CSS Grid (iPad 2) a V1 já gravava a largura inteira: fica.
 * O raio dele é o da caixa desenhada (a régua ou o bloco inteiro), e a tampa do AUTO o herda no CSS.
 */
function placeRect(el, b, vpW) {
    const span = b.w > 1 || b.h > 1;
    if (el.classList.contains('key-span') !== span) el.classList.toggle('key-span', span);
    let x = b.x, larg = b.larg;
    if (!NO_GRID && el.classList.contains('key-tall')) {
        const narrow = Math.max(84, Math.round(larg * 0.58));
        x += Math.round((larg - narrow) / 2);
        larg = narrow;
    }
    const left = b.pagina * vpW + x;
    const radius = el._raio !== undefined ? el._raio + 'px' : MatDeckLayout.raio(larg, b.alt) + 'px';   // _raio: o bloco de face que desenha o raio por dentro; o fader alto usa a caixa estreita
    const rect = left + ',' + b.y + ',' + larg + ',' + b.alt + ',' + radius;
    if (el._rect === rect) return false;
    el._rect = rect;
    el.style.left = left + 'px';
    el.style.top = b.y + 'px';
    el.style.width = larg + 'px';
    el.style.height = b.alt + 'px';
    el.style.borderRadius = radius;
    return true;
}

/**
 * Pede ao motor o layout do perfil no palco medido e aplica. Sem `force`, não faz nada se nada que entra no motor
 * mudou (palco, áreas seguras, HUD, conjunto de nós, teclas com ação). Devolve se aplicou.
 */
function relayout(force) {
    // Abaixo do piso, o palco achatado (iPad 2 acordando) não substitui o layout bom dos nós atuais. Sem ele (primeira
    // carga, nós novos, ou o último layout já veio de um palco baixo: janela baixa do PC), entra o palco medido, como
    // a grade CSS da V1 com 100vh
    let vp = stageViewport();
    const low = !vp;
    if (low) {
        if (lastLayout && lastLayout.rev === layoutRev && !lastLayout.low) return false;
        vp = measureStage();
        if (!vp) return false;
    }
    // HUD só nas classes de tablet: posto nas margens do motor e medido antes, porque a grade começa depois dele. Ele
    // continua no layout (e a altura dele reservada no Perfil) quando uma face está à mostra: o applyTrack só o tira de cena
    const classe = MatDeckLayout.classeDe(vp);
    const hudOn = hudWanted && /^tablet/.test(classe);
    if (hudOn) {
        const m = MatDeckLayout.metricas(classe, vp, 'perfil', DECK_SKIN);
        const hudRect = m.esq + ',' + m.topo + ',' + m.dir;
        if (hardwareHud._rect !== hudRect) {
            hardwareHud._rect = hudRect;
            hardwareHud.style.left = m.esq + 'px';
            hardwareHud.style.top = m.topo + 'px';
            hardwareHud.style.right = m.dir + 'px';
        }
    }
    if (hardwareHud.hasAttribute('hidden') === hudOn) setHidden(hardwareHud, !hudOn);
    const opts = { pele: DECK_SKIN, reservaTopo: hudOn ? hardwareHud.offsetHeight : 0, perfilCelular: deckConfig.perfilCelular, semFlexGap: NO_FLEX_GAP };
    // A ocupação muda sem redesenho: um updateKey pode dar ou tirar a ação de uma tecla
    const occupancy = [];
    for (const k of keysData) if (k && MatDeckLayout.hasAction(k)) occupancy.push(k.index);
    const key = JSON.stringify([vp, opts, layoutRev, occupancy, facesKey()]);
    if (!force && lastLayout && lastLayout.key === key) return false;
    const res = MatDeckLayout.calcular(layoutDoc(), vp, opts);
    const faceRes = computeFaces(vp);
    // Palco baixo demais para o motor (tamanho zero ou negativo): nada se grava e o vigia tenta de novo
    if (low && (hasBadRect(res) || FACE_IDS.some((id) => faceRes[id] && hasBadRect(faceRes[id])))) return false;
    let resized = false;
    for (const [id, el] of keyNodes) {
        const b = Object.prototype.hasOwnProperty.call(res.porId, id) ? res.porId[id] : null;
        if (!b) { if (!el.hasAttribute('hidden')) setHidden(el, true); continue; }
        if (el.hasAttribute('hidden')) { setHidden(el, false); resized = true; }
        const before = el._rect || '';
        if (placeRect(el, b, vp.w) && before.split(',').slice(2).join() !== el._rect.split(',').slice(2).join()) resized = true;
    }
    lastLayout = { res, vp, key, rev: layoutRev, low };
    if (placeFaces(faceRes, vp)) resized = true;
    applySafeInsets(vp.safe);
    // A página à mostra fica, presa ao número de páginas novo; o trilho anda pela largura nova (rotação), com os
    // pontinhos e o pé da secção à mostra
    applyTrack();
    renderDots();
    // Classe nova (rotação, janela): o servidor fica sabendo pelo mesmo clientHello da conexão. Com o socket caído, a
    // reconexão manda o de agora
    if (res.classe !== lastHelloClasse) {
        const hello = helloPayload();
        if (wsSend(hello)) { lastHelloClasse = res.classe; noteHelloSent(hello); }
    }
    if (resized) requestAnimationFrame(fitAllIcons);
    if (PREVIEW && previewReady) postPreview('layout', previewLayout());
    return true;
}

/**
 * Relayout pedido por um gatilho (resize, rotação, volta do segundo plano, vigia, tecla que ganhou ou perdeu ação,
 * perfil recarregado no lugar). Com um dedo na tela, nada se move debaixo dele: fica pendente e roda quando o dedo
 * sair (flushRelayout, chamado pelo fim do toque e pelo blur; o vigia de 2 s também pede de novo).
 */
function requestRelayout() {
    relayoutPending = true;
    flushRelayout();
}

/** Roda o relayout pendente, se nenhum dedo estiver na tela. */
function flushRelayout() {
    if (!relayoutPending || fingerOnDeck()) return;
    relayoutPending = false;
    relayout(false);
}

/** Dedo no palco (que ainda não subiu), tecla apertada ou fader em arraste. */
function fingerOnDeck() {
    // Dedo que desceu num nó que saiu do palco (tecla redesenhada debaixo dele): no iPad 2 o pointerup vai para esse nó,
    // fora do documento, e nunca chega à janela. Ele não segura o relayout
    for (const [id, target] of stagePointers) if (!gridWrap.contains(target)) stagePointers.delete(id);
    activePointers = stagePointers.size;
    if (activePointers > 0) return true;
    for (const el of keyNodes.values()) if (el.classList.contains('is-pressed') || el.classList.contains('is-dragging')) return true;
    for (const id of FACE_IDS) {
        const entry = faceDocs[id];
        if (!entry) continue;
        for (const el of entry.nodes.values()) if (el.classList.contains('is-pressed') || el.classList.contains('is-dragging')) return true;
    }
    return false;
}

/** Um Falar segurado neste aparelho: o dedo dele pode deslizar sem soltar a tecla, e esse deslize não é de página. */
function faceHeld() {
    for (const id of FACE_IDS) {
        const entry = faceDocs[id];
        if (!entry) continue;
        for (const el of entry.nodes.values()) if (el._held) return true;
    }
    return false;
}

/** Mostra a página n do Perfil, presa entre a primeira e a última: o trilho anda até ela. Devolve a página aplicada. */
function showPage(n) {
    const pages = lastLayout ? lastLayout.res.paginas.length : 1;
    const page = Math.max(0, Math.min(pages - 1, Math.floor(Number(n)) || 0));
    currentPage = page;
    shown = { tipo: 'perfil', id: currentProfile, n: page };
    applyTrack();
    renderDots();
    settle();
    return page;
}

/**
 * Vai para a página n (local) da secção (tipo, id): posiciona o trilho, acende os pontinhos e assenta a página (guarda e
 * avisa o servidor). Devolve false, sem mudar nada, se a secção não existe no trilho. No Perfil o id vale o do perfil à mostra.
 */
function goTo(tipo, id, n) {
    const sec = sections().filter((s) => s.tipo === tipo && (tipo === 'perfil' || s.id === id))[0];
    if (!sec) return false;
    const page = Math.max(0, Math.min(sec.count - 1, Math.floor(Number(n)) || 0));
    if (sec.tipo === 'perfil') currentPage = page;
    shown = { tipo: sec.tipo, id: sec.id, n: page };
    applyTrack();
    renderDots();
    settle();
    return true;
}

/**
 * As secções do trilho, na ordem: as faces carregadas (faces-e-perfis, so-faces) e depois o Perfil (faces-e-perfis, so-perfis,
 * ou nenhuma face carregada). Cada uma: { tipo, id, first (índice da primeira página no trilho), count, res (do motor) }.
 * Com uma face lembrada e a espera de FACE_WAIT_MS aberta, a face que ainda não chegou fica reservada: uma página vazia
 * (res nulo), para o trilho já parar nela.
 */
function sections() {
    const mode = deckConfig.paginas;
    const faces = mode === 'so-perfis' ? [] : FACE_IDS.filter((id) => (faceDocs[id] && faceLayouts[id]) || (faceReserve && !faceDocs[id]));
    const out = [];
    let first = 0;
    for (const id of faces) {
        const res = faceDocs[id] && faceLayouts[id] ? faceLayouts[id] : null;
        const count = res ? Math.max(1, res.paginas.length) : 1;
        // A reserva (face que ainda não chegou) usa o pé do Perfil até a face existir
        out.push({ tipo: 'face', id, first, count, res: res || (lastLayout ? lastLayout.res : null) });
        first += count;
    }
    if (mode !== 'so-faces' || !faces.length) {
        out.push({ tipo: 'perfil', id: currentProfile, first, count: lastLayout ? Math.max(1, lastLayout.res.paginas.length) : 1, res: lastLayout ? lastLayout.res : null });
    }
    return out;
}

/** O contêiner do trilho de uma secção: o #deck-grid no Perfil, o #face-<id> nas faces. */
function railOf(sec) {
    return sec.tipo === 'perfil' ? gridEl : document.getElementById('face-' + sec.id);
}

/**
 * A secção à mostra e a página local dela, sem gravar nada: `shown`, ou o Perfil (ou a primeira secção) quando a de
 * `shown` não existe mais; a página presa ao número de páginas da secção.
 */
function locate(secs) {
    let cur = null;
    for (const s of secs) if (s.tipo === shown.tipo && (s.tipo === 'perfil' || s.id === shown.id)) cur = s;
    if (!cur) cur = secs.filter((s) => s.tipo === 'perfil')[0] || secs[0];
    const raw = cur.tipo === 'perfil' ? currentPage : shown.n;
    return { cur, n: Math.max(0, Math.min(cur.count - 1, Math.floor(Number(raw)) || 0)) };
}

/** Todas as páginas do trilho, em ordem de leitura: [{ tipo, id, n }], n a página local da secção. */
function pageList(secs) {
    const out = [];
    for (const s of secs) for (let n = 0; n < s.count; n++) out.push({ tipo: s.tipo, id: s.id, n });
    return out;
}

/** Pontinhos tocáveis: só com faces no trilho e nas classes de tablet (no celular só indicam; o caminho é o deslize). */
function dotsTappable(secs) {
    return !!lastLayout && secs.some((s) => s.tipo === 'face') && !MatDeckLayout.celular(lastLayout.res.classe);
}

/**
 * Põe o trilho na página à mostra (`shown`, sempre secção + página local): cada contêiner fica a (primeira página dele −
 * a que está à mostra) larguras do palco. O índice global sai de `shown` a cada chamada e nunca é guardado, então
 * rotação, loadFace e mudança de continuação não deslocam o que está à mostra. A secção que sumiu (modo de páginas) cai
 * no Perfil, ou na primeira; a página é presa ao número de páginas dela. Também tira o HUD de cena fora do Perfil e põe
 * a faixa de pé pelo `res` da secção à mostra (pé de 48 nas faces, 40 ou 32 no Perfil).
 */
function applyTrack() {
    const secs = sections();
    const perfilCount = lastLayout ? Math.max(1, lastLayout.res.paginas.length) : 1;
    currentPage = Math.max(0, Math.min(perfilCount - 1, Math.floor(Number(currentPage)) || 0));
    const loc = locate(secs);
    const cur = loc.cur;
    const n = loc.n;
    if (shown.tipo !== cur.tipo || shown.id !== cur.id || shown.n !== n) shown = { tipo: cur.tipo, id: cur.id, n };
    const w = lastLayout ? lastLayout.vp.w : 0;
    const at = cur.first + n;
    let hasPerfil = false;
    for (const s of secs) {
        const el = railOf(s);
        if (!el) continue;
        const left = (s.first - at) * w + 'px';
        if (el.style.left !== left) el.style.left = left;
        if (el.hasAttribute('hidden')) setHidden(el, false);
        if (s.tipo === 'perfil') hasPerfil = true;
    }
    if (!hasPerfil && !gridEl.hasAttribute('hidden')) setHidden(gridEl, true);
    for (const id of FACE_IDS) {
        const el = document.getElementById('face-' + id);
        if (el && !secs.some((s) => s.tipo === 'face' && s.id === id) && !el.hasAttribute('hidden')) setHidden(el, true);
    }
    const away = cur.tipo !== 'perfil';
    if (hardwareHud.classList.contains('is-away') !== away) hardwareHud.classList.toggle('is-away', away);
    if (lastLayout && cur.res) placeFootStrip(cur.res, lastLayout.vp);
    return cur;
}

/**
 * Um pontinho por página do trilho (as faces e o Perfil, em ordem), o da página à mostra aceso; ocultos com uma página só.
 * Com faces, a continuação (página local > 0) é um ponto menor (.is-cont) e acende (.is-alert) se guarda um Contexto em
 * alerta; no tablet os pontos são tocáveis (.is-tap na faixa). Sem faces, os da fase 2: um por página do Perfil.
 */
function renderDots() {
    const secs = sections();
    const list = pageList(secs);
    const faces = secs.some((s) => s.tipo === 'face');
    const show = list.length > 1;
    if (dotsEl.hasAttribute('hidden') === show) setHidden(dotsEl, !show);
    const tap = faces && dotsTappable(secs);
    if (dotsEl.classList.contains('is-tap') !== tap) dotsEl.classList.toggle('is-tap', tap);
    if (!show) return;
    const loc = locate(secs);
    const dots = dotsEl.childNodes;
    while (dots.length > list.length) dots[dots.length - 1].remove();
    while (dots.length < list.length) {
        const dot = document.createElement('span');
        dot.className = 'deck-dot';
        dotsEl.appendChild(dot);
    }
    for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const dot = dots[i];
        const on = p.tipo === loc.cur.tipo && p.id === loc.cur.id && p.n === loc.n;
        const cont = faces && p.n > 0;
        const alert = cont && p.tipo === 'face' && faceAlert(p.id, p.n);
        if (dot.classList.contains('is-current') !== on) dot.classList.toggle('is-current', on);
        if (dot.classList.contains('is-cont') !== cont) dot.classList.toggle('is-cont', cont);
        if (dot.classList.contains('is-alert') !== alert) dot.classList.toggle('is-alert', alert);
        dot._to = p;
    }
}

/** A página n da face guarda um Contexto em alerta (o ponto da continuação acende). */
function faceAlert(faceId, n) {
    const entry = faceDocs[faceId];
    const res = faceLayouts[faceId];
    if (!entry || !res) return false;
    for (const uid of Object.keys(res.porId)) {
        const bloco = entry.blocos.get(uid);
        const key = entry.keys.get(uid);
        if (res.porId[uid].pagina === n && bloco && bloco.tipo === 'contexto' && key && key.ctx && key.ctx.estado === 'alerta') return true;
    }
    return false;
}

// Toque no pontinho (tablet): vai para a página dele. No celular a faixa não tem is-tap e os pontos só indicam
dotsEl.addEventListener('click', (e) => {
    if (!dotsEl.classList.contains('is-tap')) return;
    const dot = e.target && e.target.closest && e.target.closest('.deck-dot');
    if (dot && dot._to) goTo(dot._to.tipo, dot._to.id, dot._to.n);
});

/**
 * A página à mostra assentou (deslize, pontinho, volta do segundo plano, primeiro layout depois da primeira loadFace):
 * guarda em matdeck.pagina e, se a (secção, id) mudou desde o último envio, manda pageVisible. A continuação dentro da
 * mesma secção não manda. Sem faces carregadas (servidor antigo, ou ainda sem elas) é o deck da fase 2: nada guarda nem
 * manda; em so-perfis só corrige o servidor que ficou sabendo de uma face. `resend` (volta do segundo plano) manda mesmo
 * sem mudança: o servidor ignora a página igual. Sem socket, o envio falha e o hello da reconexão leva a página de agora.
 */
function settle(resend) {
    applyWall();
    if (!FACE_IDS.some((id) => faceDocs[id])) return;
    const secs = sections();
    const cur = locate(secs).cur;
    if (cur.tipo === 'perfil' && !cur.id) return;
    const live = secs.some((s) => s.tipo === 'face');
    if (live) storageSet(PAGE_KEY, JSON.stringify({ tipo: cur.tipo, id: cur.id }));
    else if (resend || lastSentPage.indexOf('face:') !== 0) return;
    const key = pageKey(cur.tipo, cur.id);
    if (!resend && key === lastSentPage) return;
    if (wsSend({ event: 'pageVisible', tipo: cur.tipo, id: cur.id })) lastSentPage = key;
}

/**
 * Faixa de pé: do fim da grade (a altura menos o pé do motor) até a área segura de baixo. Nela ficam os pontinhos,
 * centralizados entre as margens; o nome do perfil, à direita deles (sem pontinhos, no centro, entre as áreas do anel);
 * e o anel de conexão, no canto esquerdo: área de toque de 88 (56 no celular) desde a borda segura, com o círculo de
 * 8 px na margem da grade pela borda esquerda transparente. Só escreve o que mudou. Os pontinhos são um por página do
 * trilho (as faces e o Perfil), cada um com 16 de largura (8 mais 4 de margem de cada lado) ou 44 (tocável).
 */
function placeFootStrip(res, vp) {
    const m = res.metricas;
    const top = vp.h - m.base;
    const h = m.base - m.safe.b;
    placeBox(dotsEl, m.esq, top, m.w, h);
    const ringW = MatDeckLayout.celular(res.classe) ? 56 : 88;
    placeBox(connDot, m.safe.l, top, ringW, h, { borderLeftWidth: (m.esq - m.safe.l) + 'px' });
    const secs = sections();
    const pages = pageList(secs).length;
    const beside = pages > 1;
    // Com pontinhos, o nome começa 8 px depois do último
    const left = beside ? Math.round(m.esq + m.w / 2 + pages * (dotsTappable(secs) ? DOT_TAP_W : DOT_W) / 2 + 8) : m.safe.l + ringW;
    const right = beside ? m.esq + m.w : vp.w - m.safe.r - ringW;
    // O nome é um botão só na página Perfil de um trilho com faces. No celular o alvo sobe até 44 de altura acima da faixa
    // (padding-top), com o texto na faixa, mas só pelo espaço livre sob o nome: nunca cobre tecla (o toque na beira de baixo de
    // uma tecla é da tecla). A grade costuma ir até a faixa, e então o alvo é a faixa
    const tap = profileNameTappable(secs);
    const grow = tap && MatDeckLayout.celular(res.classe)
        ? Math.max(0, Math.min(NAME_TAP_H - h, top - lowestKeyBottom(res, locate(secs).n, left, right)))
        : 0;
    placeBox(profileNameEl, left, top - grow, Math.max(0, right - left), h + grow, { lineHeight: h + 'px', paddingTop: grow + 'px' });
    if (profileNameEl.classList.contains('is-beside') !== beside) profileNameEl.classList.toggle('is-beside', beside);
    if (profileNameEl.classList.contains('is-tap') !== tap) profileNameEl.classList.toggle('is-tap', tap);
    if (profileNameEl.getAttribute('aria-disabled') !== (tap ? 'false' : 'true')) profileNameEl.setAttribute('aria-disabled', tap ? 'false' : 'true');
    if (profileNameEl.getAttribute('tabindex') !== (tap ? '0' : '-1')) profileNameEl.setAttribute('tabindex', tap ? '0' : '-1');
}

/** O fundo (y + altura) da tecla mais baixa da página n do Perfil que cruza a largura [left, right]; 0 sem nenhuma. */
function lowestKeyBottom(res, n, left, right) {
    let bottom = 0;
    for (const id of Object.keys(res.porId)) {
        const b = res.porId[id];
        if (b.pagina === n && b.x < right && b.x + b.larg > left) bottom = Math.max(bottom, b.y + b.alt);
    }
    return bottom;
}

/**
 * O nome do perfil abre a lista de perfis só na página Perfil de um trilho com faces (faces-e-perfis). Numa face, em
 * so-perfis (o trilho não tem faces), em so-faces (o Perfil só entra no trilho sem faces carregadas) e sem faces
 * (servidor antigo, o deck da fase 2) ele é só texto.
 */
function profileNameTappable(secs) {
    return secs.some((s) => s.tipo === 'face') && locate(secs).cur.tipo === 'perfil';
}

/** Grava left/top/width/height em px (e as propriedades de `extra`) num nó da faixa de pé, só quando mudam. */
function placeBox(el, left, top, width, height, extra) {
    const rect = left + ',' + top + ',' + width + ',' + height + (extra ? ',' + JSON.stringify(extra) : '');
    if (el._rect === rect) return;
    el._rect = rect;
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.style.width = width + 'px';
    el.style.height = height + 'px';
    if (extra) for (const k of Object.keys(extra)) el.style[k] = extra[k];
}

// ----------------------------------------------------
// FACES (loadFace): Mesa, Tocando e Sistema, cada uma uma secção do trilho ao lado do Perfil. Caminho próprio, irmão do
// das teclas (createKeyElement, updateSingleKeyUI, syncKeysInPlace): o desenho de cada bloco é do faces.js, e os nós
// ficam nos contêineres #face-<id>, nunca no #deck-grid
// ----------------------------------------------------

/** O que muda o relayout das faces: o conjunto de nós, a geometria de cada documento e o modo de páginas. */
function facesKey() {
    return FACE_IDS.map((id) => (faceDocs[id] ? faceDocs[id].epoch + ':' + faceDocs[id].geo : '-')).join('|') + '|' + deckConfig.paginas + (PREVIEW && previewAdjust ? '|' + JSON.stringify(previewAdjust) : '');
}

/** Algum bloco com tamanho zero ou negativo: o palco baixo demais para o motor. */
function hasBadRect(res) {
    return Object.keys(res.porId).some((id) => !(res.porId[id].larg > 0 && res.porId[id].alt > 0));
}

/** O motor para cada face carregada no palco medido: { id: res }. O HUD (reservaTopo) é do Perfil, as faces não o levam. */
function computeFaces(vp) {
    const out = {};
    for (const id of FACE_IDS) {
        const entry = faceDocs[id];
        if (!entry) continue;
        try {
            out[id] = MatDeckLayout.calcular(Object.assign({}, entry.msg, { tipo: 'face' }), vp, { pele: DECK_SKIN, ajustes: PREVIEW && previewAdjust ? previewAdjust : entry.msg.ajuste });
        } catch (e) {
            console.error('Face ' + id + ' sem layout:', e);
        }
    }
    return out;
}

/** Grava o retângulo de cada bloco das faces (a página local dentro do contêiner); devolve se algum nó mudou de tamanho. */
function placeFaces(faceRes, vp) {
    faceLayouts = faceRes;
    let resized = false;
    for (const id of FACE_IDS) {
        const entry = faceDocs[id];
        const res = faceRes[id];
        if (!entry || !res) continue;
        for (const [uid, el] of entry.nodes) {
            const b = Object.prototype.hasOwnProperty.call(res.porId, uid) ? res.porId[uid] : null;
            if (!b) { if (!el.hasAttribute('hidden')) setHidden(el, true); continue; }
            if (el.hasAttribute('hidden')) { setHidden(el, false); resized = true; }
            const before = el._rect || '';
            if (placeRect(el, b, vp.w) && before.split(',').slice(2).join() !== el._rect.split(',').slice(2).join()) resized = true;
            // O desenho do bloco depende do tamanho dele e da classe da tela: refaz quando algum muda (o primeiro, depois do layout)
            const drawn = b.larg + 'x' + b.alt + '|' + res.classe + '|' + (res.grade && res.grade.folga ? 'f' : '');
            if (el._drawn !== drawn) { el._drawn = drawn; updateFaceBlock(id, uid); }
        }
    }
    return resized;
}

/**
 * A face recebida do servidor. A mesma forma (linhas, colunas e o uid e tipo de cada bloco) atualiza os nós no lugar; a
 * forma nova recria só o contêiner dela. Id fora de FACE_IDS ou sem lista de teclas é ignorado.
 */
function applyFace(msg) {
    if (!msg || typeof msg !== 'object' || FACE_IDS.indexOf(msg.id) < 0 || !Array.isArray(msg.keys)) return;
    const id = msg.id;
    let face;
    try { face = MatDeckLayout.faceDeDoc(Object.assign({}, msg, { tipo: 'face' })); } catch (e) { return; }
    if (faceClockTimer === null) scheduleFaceClock();
    const blocos = new Map();
    for (const b of face.blocos) blocos.set(b.id, b);
    const keys = new Map();
    for (const k of msg.keys) if (k && typeof k === 'object' && typeof k.uid === 'string' && !keys.has(k.uid)) keys.set(k.uid, k);
    const shape = [msg.rows, msg.cols].concat(face.blocos.map((b) => b.id + ':' + b.tipo)).join('|');
    const geo = JSON.stringify([face, msg.ajuste === undefined ? null : msg.ajuste]);
    const rail = document.getElementById('face-' + id);
    const prev = faceDocs[id];
    if (prev && rail && prev.shape === shape) {
        const moved = prev.geo !== geo;
        prev.msg = msg; prev.keys = keys; prev.blocos = blocos; prev.geo = geo;
        for (const uid of prev.nodes.keys()) updateFaceBlock(id, uid);
        if (moved) requestRelayout();
        afterFace(id);
        return;
    }
    // Os nós da forma antiga saem: o toque em andamento neles termina agora (o Falar segurado manda o keyUp, senão o
    // push-to-talk ficaria ligado no servidor até alguém tocar no Falar de novo)
    if (prev) for (const old of prev.nodes.values()) if (old._abort) old._abort();
    const nodes = new Map();
    facesEpoch++;
    faceDocs[id] = { msg, nodes, keys, blocos, shape, geo, epoch: facesEpoch };
    if (rail) {
        rail.innerHTML = '';
        for (const b of face.blocos) {
            const el = createFaceBlock(id, b);
            rail.appendChild(el);
            nodes.set(b.id, el);
        }
    }
    for (const uid of nodes.keys()) updateFaceBlock(id, uid);
    relayout(true);
    afterFace(id);
}

/**
 * Depois de uma loadFace desenhada: o aparelho novo (sem página lembrada) que ainda está na página 0 do Perfil vai para a
 * Mesa na primeira loadFace dela, um salto só (quem já andou pelas continuações do Perfil não é puxado); o resto só assenta,
 * o que não manda nada se a página não mudou (a loadFace fresca que o servidor devolve ao pageVisible não faz laço).
 */
function afterFace(id) {
    if (firstJump && id === 'mesa') {
        firstJump = false;
        const secs = sections();
        const loc = locate(secs);
        if (loc.cur.tipo === 'perfil' && loc.n === 0 && secs.some((s) => s.tipo === 'face' && s.id === 'mesa') && goTo('face', 'mesa', 0)) return;
    }
    renderDots();
    settle();
}

/** O nó de um bloco da face: o vidro de uma tecla (.deck-key), com o id face-<id>-<uid> e o tipo do bloco. */
function createFaceBlock(faceId, bloco) {
    const el = document.createElement('div');
    el.className = 'deck-key face-block';
    el.id = 'face-' + faceId + '-' + bloco.id;
    el.setAttribute('data-uid', bloco.id);
    el.setAttribute('data-tipo', bloco.tipo);
    attachFaceInteraction(el, faceId, bloco.id);
    return el;
}

/**
 * O que o faces.js recebe além do bloco: a face, a classe da tela, o tema, a hora do aparelho e a grade. Os ícones vêm da
 * própria tecla (key.icon, a data URL que o servidor manda como nos perfis): o deck não busca /api/icons (um aparelho
 * emparelhado pela LAN levaria 403, e o iPad 2 não tem fetch).
 */
function faceCtx(faceId) {
    const res = faceLayouts[faceId];
    return {
        face: faceId,
        classe: res ? res.classe : '',
        cel: res ? MatDeckLayout.celular(res.classe) : false,
        tema: document.documentElement.getAttribute('data-tema') || 'noite',
        agora: Date.now(),
        icones: null,
        grade: res ? res.grade : null,
        layout: MatDeckLayout   // o Contexto pede ao motor o lugar de cada parte
    };
}

/**
 * Desenha de novo o bloco (faceId, uid) no próprio nó, pelo faces.js e sem recriar nada: as classes, o data-tap e o miolo
 * (patchHtml, que só mexe no que mudou). O Falar segurado neste aparelho (el._held) acende mesmo sem o estado do servidor,
 * e um fader em arraste local não é redesenhado (a posição do dedo manda).
 */
function updateFaceBlock(faceId, uid) {
    const entry = faceDocs[faceId];
    const el = entry && entry.nodes.get(uid);
    const key = entry && entry.keys.get(uid);
    if (!el || !key) return;
    if (el.classList.contains('is-dragging')) return;
    const res = faceLayouts[faceId];
    const placed = res && Object.prototype.hasOwnProperty.call(res.porId, uid) ? res.porId[uid] : null;
    if (!placed) return;   // sem retângulo do motor ainda: o placeFaces desenha o bloco assim que o layout sai
    const b = placed;
    const r = MatDeckFaces.render(Object.assign({}, b, { key: key, held: !!el._held }), { x: b.x, y: b.y, w: b.larg, h: b.alt }, faceCtx(faceId));
    const cls = 'deck-key face-block ' + r.cls + (el.classList.contains('is-pressed') ? ' is-pressed' : '') + (el.classList.contains('key-span') ? ' key-span' : '');
    if (el._cls !== cls) { el._cls = cls; el.className = cls; }
    const tap = r.tap || '';
    if (el._tap !== tap) {
        el._tap = tap;
        if (tap) { el.setAttribute('data-tap', tap); el.setAttribute('role', 'button'); } else { el.removeAttribute('data-tap'); el.removeAttribute('role'); }
    }
    const label = typeof key.title === 'string' ? key.title : '';
    if (el._label !== label) {
        el._label = label;
        if (label) el.setAttribute('aria-label', label); else el.removeAttribute('aria-label');
    }
    // O raio do bloco que desenha o dele por dentro (capa, cápsula): o placeRect o respeita
    if (el._raio !== r.raio) {
        el._raio = r.raio;
        if (lastLayout) { el._rect = null; placeRect(el, placed, lastLayout.vp.w); }
    }
    el._volShown = undefined;
    patchHtml(el, r.html);
}

// O updateKey de face não troca quem o bloco é nem onde ele fica: uid, índice e vãos são do documento (loadFace), e a ação
// decide o tipo do bloco. '__proto__' fica de fora (JSON.parse o cria como propriedade própria e o Object.assign o gravaria)
const FACE_KEY_FIXED = ['uid', 'index', 'baseIndex', 'actionId', 'colSpan', 'rowSpan', '__proto__'];

/**
 * O updateKey de uma face ({ profile: 'face:<id>', keyIndex (da base), uid, key }): muda a tecla guardada e redesenha o bloco
 * no próprio nó. Acha a tecla pelo uid (que vale também na larga, onde o índice é outro) ou, sem uid, pelo índice da base.
 * Nunca recria o nó nem pede relayout: a ocupação da face é fixa no documento, só o que a tecla mostra muda (só o Contexto
 * repinta os pontinhos, porque o alerta dele acende o ponto da continuação). Face que não chegou, id ou uid desconhecido e
 * corpo malformado são ignorados.
 */
function applyFaceUpdate(msg) {
    const id = msg.profile.slice(5);
    const entry = FACE_IDS.indexOf(id) >= 0 ? faceDocs[id] : null;
    const fields = msg.key;
    if (!entry || !fields || typeof fields !== 'object' || Array.isArray(fields)) return;
    let uid = null;
    if (typeof msg.uid === 'string') uid = msg.uid;
    else if (typeof msg.keyIndex === 'number') for (const [u, k] of entry.keys) if (k.index === msg.keyIndex) { uid = u; break; }
    const key = uid === null ? null : entry.keys.get(uid);
    if (!key) return;
    for (const f of Object.keys(fields)) if (FACE_KEY_FIXED.indexOf(f) < 0) key[f] = fields[f];
    updateFaceBlock(id, uid);
    // O alerta do Contexto acende o ponto da continuação que o guarda (faceAlert): sem relayout (a chave do layout é a mesma), o ponto é daqui
    const bloco = entry.blocos.get(uid);
    if (bloco && bloco.tipo === 'contexto') renderDots();
}

let faceClockTimer = null;       // o setTimeout da próxima virada de minuto (null até a primeira face chegar)

/** Redesenha só os blocos `hora` das faces carregadas, cada um no seu nó (updateFaceBlock lê a hora do aparelho). */
function redrawFaceClocks() {
    for (const id of FACE_IDS) {
        const entry = faceDocs[id];
        if (!entry) continue;
        for (const [uid, el] of entry.nodes) if (el.getAttribute('data-tipo') === 'hora') updateFaceBlock(id, uid);
    }
}

/** Agenda a próxima virada de minuto do aparelho (de 1 ms a 60 s): um setTimeout, nunca um intervalo que se desalinha. */
function scheduleFaceClock() {
    clearTimeout(faceClockTimer);
    const t = new Date();
    faceClockTimer = setTimeout(tickFaceClock, Math.max(1, 60000 - t.getSeconds() * 1000 - t.getMilliseconds()));
}

function tickFaceClock() {
    redrawFaceClocks();
    scheduleFaceClock();
}

const FACE_TAP_ACTIONS = { prev: 'prev', pause: 'play_pause', next: 'next' };   // as zonas do "agora" e a capa -> o comando da mídia

/**
 * O toque num bloco da face (Pointer Events, como o attachKeyInteraction das teclas do perfil, mas pelo data-tap que o
 * faces.js põe no bloco ou numa zona dele):
 *  - 'falar' segura: keyDown ao descer e keyUp no fim do próprio dedo (subir, cancelar, perder o foco ou a face ser
 *    redesenhada), aceso enquanto segura;
 *  - 'vol': arrastar na largura manda setVolume (como o fader: a cada 50 ms e o valor final garantido); o toque curto tira
 *    5 % na metade esquerda e põe 5 % na direita;
 *  - 'prev', 'pause' e 'next' (zonas do "agora", capa): action <prefixo da tecla>:<comando>, a mensagem que já existe;
 *  - 'face:<id>': vai para essa face, só local, sem mensagem (também a parte do Contexto que leva à Sistema);
 *  - 'part:<tipo>' (uma parte do Contexto): keyDown/keyUp da tecla do Contexto com part '<tipo>';
 *  - o resto (mic, surdo, focar, k): keyDown/keyUp com o índice da base (baseIndex ou index) e profile 'face:<id>'.
 * Arrasto que não é de volume só cancela o toque: o deslize de página é da grade (endSwipe).
 */
function attachFaceInteraction(el, faceId, uid) {
    let tapName = '';
    let pointerDown = false;
    let holdActive = false;
    let heldIndex = null;   // o índice da base do keyDown do Falar: o keyUp sai com ele, mesmo que a face tenha trocado de nós
    let dragging = false;
    let dragAxis = null;
    let activePointerId = null;
    let startX = 0;
    let startY = 0;
    let lastSentAt = 0;
    let pendingValue = null;
    let throttleTimer = null;
    let lastShown = 0;
    let painted = false;

    const keyOf = () => { const e = faceDocs[faceId]; return e && e.nodes.get(uid) === el ? e.keys.get(uid) : null; };
    const baseIndex = (key) => (key.baseIndex !== undefined ? key.baseIndex : key.index);
    const noConnection = () => toast('Sem conexão com o servidor.', { type: 'error', duration: 2500 });
    const setHeld = (on) => {
        if (!!el._held === on) return;
        el._held = on;
        updateFaceBlock(faceId, uid);
    };

    const flushVolume = () => {
        throttleTimer = null;
        if (pendingValue === null) return;
        const key = keyOf();
        lastSentAt = Date.now();
        if (key) wsSend({ event: 'setVolume', app: sliderAppOf(key), value: pendingValue });
        pendingValue = null;
    };
    const sendVolume = (percent, force) => {
        pendingValue = percent;
        const elapsed = Date.now() - lastSentAt;
        if (force || elapsed >= VOLUME_THROTTLE_MS) {
            if (throttleTimer) { clearTimeout(throttleTimer); throttleTimer = null; }
            flushVolume();
        } else if (!throttleTimer) {
            throttleTimer = setTimeout(flushVolume, VOLUME_THROTTLE_MS - elapsed);
        }
    };
    // O nível na tela é o do dedo até o servidor responder; o html guardado é descartado para o próximo desenho vir do servidor
    const paintVolume = (percent) => {
        lastShown = percent;
        el._volShown = percent;
        painted = true;
        const fill = el.querySelector('.vfill');
        const num = el.querySelector('.vnum');
        if (fill) fill.style.width = percent + '%';
        if (num) num.textContent = percent + ' %';
    };
    const percentFromX = (clientX) => {
        const rect = el.getBoundingClientRect();
        if (!rect.width) return lastShown;
        return clamp(Math.round(((clientX - rect.left) / rect.width) * 100), 0, 100);
    };

    const releaseHold = () => {
        if (!holdActive) return;
        holdActive = false;
        if (heldIndex !== null) sendKeyEvent('keyUp', heldIndex, 'face:' + faceId);
        heldIndex = null;
        setHeld(false);
    };

    const cleanup = () => {
        pointerDown = false;
        activePointerId = null;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('blur', onCancel);
        el.classList.remove('is-pressed', 'is-dragging');
        activeDragCleanups.delete(abort);
        el._abort = null;
        if (painted) { painted = false; el._html = null; }
    };
    // Redesenho do perfil no meio do toque (cancelAllDrags): solta o Falar, senão o servidor ficaria com ele segurado
    const abort = () => { releaseHold(); cleanup(); };

    const isVolumeDrag = () => tapName === 'vol' && dragAxis === 'x';

    const onMove = (e) => {
        if (!pointerDown || e.pointerId !== activePointerId) return;
        if (holdActive) { e.preventDefault(); return; } // segurando: o dedo pode deslizar sem soltar a tecla
        const dx = Math.abs(e.clientX - startX);
        const dy = Math.abs(e.clientY - startY);
        if (!dragging) {
            if (Math.max(dx, dy) <= DRAG_THRESHOLD_PX) return;
            dragging = true;
            dragAxis = dx > dy ? 'x' : 'y';
        }
        if (!isVolumeDrag()) return; // bloco comum ou deslize: só cancela o toque
        el.classList.add('is-dragging');
        const percent = percentFromX(e.clientX);
        paintVolume(percent);
        sendVolume(percent, false);
        e.preventDefault();
    };

    const tapVolume = (clientX, key) => {
        const rect = el.getBoundingClientRect();
        const current = el._volShown !== undefined ? el._volShown : (typeof key.sliderValue === 'number' ? key.sliderValue : 80);
        const next = clamp(Math.round(current) + (clientX < rect.left + rect.width / 2 ? -5 : 5), 0, 100);
        lastShown = next;
        paintVolume(next);
        sendVolume(next, true);
    };

    const dispatchTap = (e) => {
        const key = keyOf();
        if (!key || !tapName) return;
        if (tapName.indexOf('face:') === 0) { goTo('face', tapName.slice(5), 0); return; }
        if (tapName === 'vol') { tapVolume(e.clientX, key); return; }
        if (Object.prototype.hasOwnProperty.call(FACE_TAP_ACTIONS, tapName)) {
            const prefix = String(key.actionId || '').split(':')[0];
            if (/^[a-z]+$/.test(prefix) && !wsSend({ event: 'action', actionId: prefix + ':' + FACE_TAP_ACTIONS[tapName] })) noConnection();
            return;
        }
        const part = /^part:[A-Za-z]+$/.test(tapName) ? tapName.slice(5) : undefined;
        if (!sendKeyEvent('keyDown', baseIndex(key), 'face:' + faceId, part)) { noConnection(); return; }
        sendKeyEvent('keyUp', baseIndex(key), 'face:' + faceId, part);
    };

    const onUp = (e) => {
        if (!pointerDown || e.pointerId !== activePointerId) return;
        const wasDragging = dragging;
        const wasVolume = isVolumeDrag();
        cleanup();
        if (holdActive) { releaseHold(); return; }
        if (wasDragging) {
            if (wasVolume) sendVolume(lastShown, true); // garante o valor final
            return;
        }
        dispatchTap(e);
    };

    const onCancel = () => {
        if (!pointerDown) return;
        const wasVolume = dragging && isVolumeDrag();
        cleanup();
        releaseHold();
        if (wasVolume) sendVolume(lastShown, true);
    };

    el.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (pointerDown) return;
        // A zona tocada (data-tap de um filho, como as do "agora") ou o do próprio bloco; sem nenhum, o bloco não é de toque
        let hit = null;
        for (let n = e.target; n && n !== el; n = n.parentNode) {
            if (n.nodeType === 1 && n.hasAttribute('data-tap')) { hit = n; break; }
        }
        tapName = hit ? hit.getAttribute('data-tap') : (el.getAttribute('data-tap') || '');
        if (!tapName || !keyOf()) return;
        pointerDown = true;
        dragging = false;
        dragAxis = null;
        startX = e.clientX;
        startY = e.clientY;
        activePointerId = e.pointerId;
        const key = keyOf();
        lastShown = el._volShown !== undefined ? el._volShown : (typeof key.sliderValue === 'number' ? Math.round(key.sliderValue) : 80);
        el.classList.add('is-pressed');
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
        window.addEventListener('blur', onCancel);
        activeDragCleanups.add(abort);
        el._abort = abort;   // o applyFace solta o toque dos nós que descarta
        e.preventDefault();
        if (tapName === 'falar') {
            // Push-to-talk: o keyDown vai na hora e o bloco acende; o keyUp sai ao fim do dedo
            if (sendKeyEvent('keyDown', baseIndex(key), 'face:' + faceId)) { holdActive = true; heldIndex = baseIndex(key); setHeld(true); }
            else noConnection();
        }
    });

    // Evita menu de contexto em toque longo (segurar o Falar no Android abria o menu e cancelava o toque)
    el.addEventListener('contextmenu', (e) => e.preventDefault());
}

/** Áreas seguras medidas em --safe-t/-r/-b/-l no <html>: a folha de opções e a barra de erro recuam por elas. */
function applySafeInsets(s) {
    const st = document.documentElement.style;
    for (const [name, v] of [['--safe-t', s.t], ['--safe-r', s.r], ['--safe-b', s.b], ['--safe-l', s.l]]) {
        if (st.getPropertyValue(name) !== v + 'px') st.setProperty(name, v + 'px');
    }
}

/** Um nó por célula não coberta da grade salva (inclusive as vazias), todos no #deck-grid; o motor posiciona. */
function renderGrid(rows = 3, cols = 5) {
    cancelAllDrags();
    gridEl.innerHTML = '';
    gridRows = rows;
    gridCols = cols;
    keyNodes = new Map();
    for (const cell of MatDeckLayout.literalCells(layoutDoc())) {
        const el = createKeyElement(cell.key);
        gridEl.appendChild(el);
        keyNodes.set(cell.id, el);
    }
    layoutRev++;
    relayout(true);
}

/**
 * O que a atualização de uma tecla (updateSingleKeyUI) não consegue mudar no lugar: posição, tamanho, ação (o toque e
 * os ouvintes dependem dela), tipo de fader e modo do bloco de estatística. Igual = dá para atualizar sem redesenhar.
 * `unavailable`: fader desenhado sem controle (key-unavailable); sem ele, vale o "n/d" do próprio cfg.
 */
function keyShape(cfg, unavailable) {
    const sp = spanOf(cfg);
    const nd = unavailable === undefined ? cfg.badge === 'n/d' : unavailable;
    // Fader: o tipo, o app e o "n/d" ficam presos na ligação do toque (attachKeyInteraction)
    const slider = isSliderKey(cfg) ? (isWideKey(cfg) ? 'w' : (isTallKey(cfg) ? 't' : 's')) + ':' + sliderAppOf(cfg) + (nd ? ':nd' : '') : '';
    return [cfg.index, sp.cols, sp.rows, cfg.actionId || '', slider, isStatKey(cfg) ? (cfg.statMode || '-') : ''].join('|');
}

/** oldShapeOf: forma de cada tecla antiga (o applyProfile passa a da tecla desenhada); sem ela, keyShape. */
function sameKeyShapes(oldKeys, newKeys, oldShapeOf) {
    const shapes = (keys, shapeOf) => keys.filter(Boolean).map(k => shapeOf(k)).sort().join('\n');
    return shapes(oldKeys, oldShapeOf || keyShape) === shapes(newKeys, keyShape);
}

/** Copia o perfil novo para os mesmos objetos de tecla (os ouvintes guardam a referência) e atualiza cada uma. */
function syncKeysInPlace(nextKeys) {
    const byIndex = new Map();
    for (const k of keysData) if (k) byIndex.set(k.index, k);
    for (const nk of nextKeys) {
        if (!nk) continue;
        const cur = byIndex.get(nk.index);
        if (!cur) continue;
        for (const f of Object.keys(cur)) if (!(f in nk)) delete cur[f];
        Object.assign(cur, nk);
        updateSingleKeyUI(nk.index);
    }
}

/** Esqueleto antes do primeiro perfil: as células de uma grade vazia, pelo mesmo palco (o motor só as desenha no tablet deitado). */
function renderSkeletonGrid(rows = 3, cols = 5) {
    gridEl.innerHTML = '';
    gridRows = rows;
    gridCols = cols;
    keyNodes = new Map();
    for (const cell of MatDeckLayout.literalCells({ tipo: 'perfil', cols, rows, keys: [] })) {
        const el = document.createElement('div');
        el.className = 'deck-key deck-key-skeleton';
        el.setAttribute('aria-hidden', 'true');
        gridEl.appendChild(el);
        keyNodes.set(cell.id, el);
    }
    layoutRev++;
    relayout(true);
}

function isKeyMuted(cfg) {
    return cfg.bgColor === '#DC2626' ||
           cfg.badge === 'MUDO' ||
           cfg.badge === 'MUTADO' ||
           (cfg.title && cfg.title.toUpperCase().includes('MUTADO'));
}

/**
 * Cores do dono que viram estilo inline na tecla ('' = vale o tema): { bg, border, title }. Nenhuma no mudo nem na tecla
 * ligada (o vermelho e o preenchimento aceso são do tema), e nenhuma igual ao neutro da V1 que os perfis embutidos mandam
 * na tecla desligada (fundo #1C1D25, borda #2D303E, título #FFFFFF): na pele nova o neutro é o vidro do tema. Os cinzas
 * de título da V1 (#9CA3AF, #4B5563: tecla apagada do TeamSpeak) foram feitos para o fundo escuro: sem fundo próprio
 * viram o texto secundário do tema, que se lê no vidro do dia e segue a madrugada.
 */
function keyColors(cfg) {
    const free = !isKeyMuted(cfg) && !cfg.active;
    const own = (value, neutral) => (free && value && String(value).toUpperCase() !== neutral ? String(value) : '');
    const bg = own(cfg.bgColor, '#1C1D25');
    let title = own(cfg.titleColor, '#FFFFFF');
    if (!bg && ['#9CA3AF', '#4B5563'].indexOf(title.toUpperCase()) !== -1) title = 'var(--k-text-2)';
    return { bg: bg, border: own(cfg.borderColor, '#2D303E'), title: title };
}

/** Teclas de "segurar": keyDown na hora do toque e keyUp ao soltar (push-to-talk), em vez do par no soltar. */
function isHoldKey(cfg) {
    return /^(discord:ptt|ts:ptt|ts:whisper|data:talk)$/.test(String((cfg && cfg.actionId) || ''));
}

function isSliderKey(cfg) {
    return !!(cfg.isSlider || (cfg.actionId && (cfg.actionId.startsWith('vol_slider:') || cfg.actionId === 'spotify:mixer')));
}

/** Fader deitado (arrasta para o lado); o bloco Spotify "controles + volume" é sempre deitado. */
function isWideKey(cfg) {
    return !!cfg && isSliderKey(cfg) && (cfg.sliderDir === 'h' || cfg.actionId === 'spotify:mixer');
}

/** Cor escura (luminância < 0.5)? Usado para manter título/ícone legíveis sobre fundos personalizados no tema claro. */
function isDarkColor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return false;
    const n = parseInt(m[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.5;
}

function isStatKey(cfg) {
    return !!(cfg && ((cfg.actionId && (cfg.actionId.startsWith('stats:') || cfg.actionId.startsWith('ai:') || cfg.actionId.startsWith('claude:'))) || cfg.statValue !== undefined || cfg.statMode === 'media' || cfg.statMode === 'meters' || cfg.actionId === 'spotify:now_playing' || cfg.actionId === 'player:now_playing' || cfg.actionId === 'player:panel' || cfg.actionId === 'discord:voice_room'));
}


/** Escapa texto para innerHTML. */
function escHtml(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Gráfico de área (histórico de 60 s) como SVG; `hist2` desenha uma segunda série. */
function statChartSvg(cfg, prefix) {
    const W = 100, H = 40, N = 60;
    const h1 = Array.isArray(cfg.statHistory) ? cfg.statHistory : [];
    const h2 = Array.isArray(cfg.statHistory2) ? cfg.statHistory2 : [];
    const max = cfg.statHistoryMax || Math.max(1, ...h1, ...h2);
    const min = cfg.statHistoryMin || 0;
    const span = Math.max(1, max - min);
    const line = (hist) => {
        const n = hist.length;
        if (!n) return null;
        const step = W / (N - 1);
        const x0 = W - (n - 1) * step;
        const pts = hist.map((v, i) => `${(x0 + i * step).toFixed(1)},${(H - Math.min(H, Math.max(0, (v - min) / span) * H)).toFixed(1)}`);
        return { pts: pts.join(' '), xStart: x0.toFixed(1) };
    };
    const c1 = cfg.statColor || '#3B82F6';
    const c2 = cfg.statColor2 || '#EC4899';
    let out = `<svg class="${prefix}-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">`;
    const kind = cfg.statChart === 'line' || cfg.statChart === 'bars' ? cfg.statChart : 'area';
    if (kind === 'bars') {
        // Colunas: uma por amostra, da direita para a esquerda
        const bars = (hist, color, opacity) => {
            const n = hist.length;
            if (!n) return '';
            const step = W / N;
            const bw = Math.max(0.6, step * 0.7);
            return hist.map((v, i) => {
                const bh = Math.min(H, Math.max(0, (v - min) / span) * H);
                return `<rect x="${(W - (n - i) * step + (step - bw) / 2).toFixed(2)}" y="${(H - bh).toFixed(2)}" width="${bw.toFixed(2)}" height="${Math.max(0.5, bh).toFixed(2)}" fill="${color}" fill-opacity="${opacity}"/>`;
            }).join('');
        };
        return out + bars(h1, c1, h2.length ? 0.9 : 1) + bars(h2, c2, 0.75) + '</svg>';
    }
    const l1 = line(h1);
    if (l1) out += (kind === 'area' ? `<polygon points="${l1.xStart},${H} ${l1.pts} ${W},${H}" fill="${c1}" fill-opacity="0.28"/>` : '') + `<polyline points="${l1.pts}" fill="none" stroke="${c1}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
    const l2 = line(h2);
    if (l2) out += `<polyline points="${l2.pts}" fill="none" stroke="${c2}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
    return out + '</svg>';
}

/** Barras por núcleo, coloridas pela carga. */
function statBarsSvg(cfg, prefix) {
    const bars = Array.isArray(cfg.statBars) ? cfg.statBars : [];
    const W = 100, H = 40;
    if (!bars.length) return '';
    const two = bars.length > 16;
    const rows = two ? 2 : 1;
    const perRow = Math.ceil(bars.length / rows);
    const rowH = H / rows;
    const slot = W / perRow;
    const bw = Math.max(0.8, slot * 0.68);
    let out = `<svg class="${prefix}-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">`;
    bars.forEach((v, i) => {
        const r = Math.floor(i / perRow), c = i % perRow;
        const bh = Math.max(1, (Math.min(100, Math.max(0, v)) / 100) * (rowH - 3));
        const color = v >= 75 ? '#EF4444' : v >= 40 ? '#F59E0B' : (cfg.statColor || '#3B82F6');
        out += `<rect x="${(c * slot + (slot - bw) / 2).toFixed(2)}" y="${((r + 1) * rowH - 1 - bh).toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="0.6" fill="${color}"/>`;
        out += `<rect x="${(c * slot + (slot - bw) / 2).toFixed(2)}" y="${(r * rowH + 2).toFixed(2)}" width="${bw.toFixed(2)}" height="${(rowH - 3 - bh).toFixed(2)}" fill="currentColor" fill-opacity="0.12"/>`;
    });
    return out + '</svg>';
}

/** HTML do conteúdo de uma tecla de telemetria (estilo painel: cabeçalho, número grande, gráfico ou barra). */
function statInnerHtml(cfg, prefix) {
    const mode = cfg.statMode || (Array.isArray(cfg.statHistory) ? 'graph' : 'bar');
    const color = cfg.statColor || cfg.badgeColor || '';
    // Destaque invertido: o valor do cabeçalho vira o número grande e vice-versa (ex.: temperatura grande, uso pequeno)
    if (cfg.statSwap && cfg.statBig !== undefined && cfg.statBig !== null && cfg.statHead) cfg = { ...cfg, statBig: cfg.statHead, statHead: cfg.statBig };
    let html = `<div class="${prefix}-head"><span class="${prefix}-label">${escHtml(cfg.statLabel || cfg.title || '')}</span><span class="${prefix}-headval">${escHtml(cfg.statHead !== undefined ? cfg.statHead : (cfg.statSub || ''))}</span></div>`;
    if (mode === 'meters' && Array.isArray(cfg.statRows)) {
        // r.img (mascote por linha, Claude Code): a imagem fica à esquerda e o texto + barra ocupam o resto
        const meterHtml = (r) => `<div class="${prefix}-meter-row"><span class="${prefix}-meter-k">${escHtml(r.k)}</span><span class="${prefix}-meter-sub">${escHtml(r.sub || '')}</span><span class="${prefix}-meter-v">${escHtml(r.v)}</span></div><div class="${prefix}-bar"><i style="width:${Math.max(0, Math.min(100, Number(r.pct) || 0))}%;background:${escHtml(r.color || color)}"></i></div>`;
        html += `<div class="${prefix}-meters">` + cfg.statRows.map(r => (r.img
            ? `<div class="${prefix}-meter has-img"><img class="${prefix}-meter-img" src="${escHtml(r.img)}" alt="" draggable="false"><div class="${prefix}-meter-body">${meterHtml(r)}</div></div>`
            : `<div class="${prefix}-meter">${meterHtml(r)}</div>`)).join('') + '</div>';
        return html;
    }
    if (mode === 'dual' && Array.isArray(cfg.statRows)) {
        html += `<div class="${prefix}-rows">` + cfg.statRows.map(r => `<div class="${prefix}-row"><span class="${prefix}-rowk" style="color:${escHtml(r.color || color)}">${escHtml(r.k)}</span><span class="${prefix}-rowv">${escHtml(r.v)}</span></div>`).join('') + '</div>';
    } else if (cfg.statBig !== undefined && cfg.statBig !== null) {
        html += `<div class="${prefix}-big">${escHtml(cfg.statBig)}</div>`;
    } else if (cfg.statValue !== undefined && mode !== 'cores') {
        html += `<div class="${prefix}-big">${escHtml(cfg.statValue)}</div>`;
    }
    if (cfg.statSub && mode !== 'dual') html += `<div class="${prefix}-sub" style="color:${escHtml(color)}">${escHtml(cfg.statSub)}</div>`;
    if ((mode === 'graph' || mode === 'dual') && cfg.statChart !== 'none') html += `<div class="${prefix}-chart">${statChartSvg(cfg, prefix)}</div>`;
    else if (mode === 'cores') html += `<div class="${prefix}-chart ${prefix}-chart-tall">${statBarsSvg(cfg, prefix)}</div>`;
    else if (cfg.statPercent !== undefined && cfg.statPercent !== null) html += `<div class="${prefix}-bar"><i style="width:${Math.max(0, Math.min(100, Number(cfg.statPercent) || 0))}%;background:${escHtml(color)}"></i></div>`;
    return html;
}

// ----------------------------------------------------
// ATUALIZAÇÃO NO LUGAR
// Os blocos de estatística chegam várias vezes por segundo. Trocar o innerHTML recriava tudo a cada vez, inclusive as
// imagens (GIFs de mascote grandes, decodificados de novo a cada atualização: no iPad 2, de 512 MB, isso pode derrubar
// a página, que o Safari recarrega). Aqui só muda o que mudou: texto e atributos no mesmo nó.
// ----------------------------------------------------
let fontEpoch = 0; // muda quando o tamanho base das fontes pode ter mudado (janela, tamanho de fonte do deck)

/** Fragmento inerte com o HTML: num <template> as imagens não carregam nem decodificam. */
function parseInert(html) {
    const tpl = document.createElement('template');
    if ('content' in tpl) { tpl.innerHTML = html; return tpl.content; }
    const div = document.createElement('div');
    div.innerHTML = html;
    return div;
}

/** Deixa os filhos de `live` iguais aos de `next`; um nó só é recriado quando muda de tipo (img com o mesmo src fica). */
function morphChildren(live, next) {
    const liveKids = Array.prototype.slice.call(live.childNodes);
    const nextKids = Array.prototype.slice.call(next.childNodes);
    for (let i = 0; i < nextKids.length; i++) {
        const n = nextKids[i];
        const l = liveKids[i];
        if (!l) { live.appendChild(document.importNode(n, true)); continue; }
        if (l.nodeType !== n.nodeType || l.nodeName !== n.nodeName) { live.replaceChild(document.importNode(n, true), l); continue; }
        if (n.nodeType === 1) { morphAttributes(l, n); morphChildren(l, n); } else if (l.nodeValue !== n.nodeValue) l.nodeValue = n.nodeValue;
    }
    for (let i = liveKids.length - 1; i >= nextKids.length; i--) live.removeChild(liveKids[i]);
}

/** Atributos de `l` iguais aos de `n`. O style é comparado com o que veio do HTML (_styleSrc), não com o font-size que o legado acrescenta. */
function morphAttributes(l, n) {
    for (let i = l.attributes.length - 1; i >= 0; i--) {
        const name = l.attributes[i].name;
        if (name !== 'style' && !n.hasAttribute(name)) l.removeAttribute(name);
    }
    for (let i = 0; i < n.attributes.length; i++) {
        const a = n.attributes[i];
        if (a.name !== 'style' && l.getAttribute(a.name) !== a.value) l.setAttribute(a.name, a.value);
    }
    const want = n.getAttribute('style');
    const had = Object.prototype.hasOwnProperty.call(l, '_styleSrc') ? l._styleSrc : l.getAttribute('style');
    if (want !== had) {
        if (want === null) l.removeAttribute('style'); else l.setAttribute('style', want);
        l._styleSrc = want;
        l._fs = null; // o font-size do legado saiu junto: refazer
    }
}

/** HTML igual ao último aplicado não toca no DOM (a RAM repete o mesmo conteúdo várias vezes seguidas). */
function patchHtml(box, html) {
    if (box._html === html) return;
    morphChildren(box, parseInert(html));
    box._html = html;
}

/**
 * Navegador sem var() dentro de calc() (iPad 2): escala cada texto em px a partir do tamanho que o CSS deu. Mede só o
 * texto novo ou mudado (getComputedStyle a cada atualização pesa no iPad 2); com a escala 1, tira o px que ficou.
 */
function scaleLegacyStatFonts(box, scale) {
    const texts = box.querySelectorAll('.key-stat-label, .key-stat-headval, .key-stat-big, .key-stat-sub, .key-stat-rowk, .key-stat-rowv, .key-stat-meter-k, .key-stat-meter-v, .key-stat-meter-sub');
    const stamp = scale + '|' + fontEpoch + '|' + box.className; // o CSS tem tamanho por modo (mode-media)
    for (let i = 0; i < texts.length; i++) {
        const t = texts[i];
        if (scale === 1) { if (t._fs) { t.style.fontSize = ''; t._fs = null; } continue; }
        if (t._fs === stamp && t.style.fontSize) continue;
        if (!Object.prototype.hasOwnProperty.call(t, '_styleSrc')) t._styleSrc = t.getAttribute('style');
        t.style.fontSize = '';
        const px = parseFloat(window.getComputedStyle(t).fontSize);
        if (px) { t.style.fontSize = `${Math.round(px * scale * 10) / 10}px`; t._fs = stamp; }
    }
}

function renderStatContent(el, cfg) {
    let box = el.querySelector('.key-stat');
    if (!box) {
        box = document.createElement('div');
        box.className = 'key-stat';
        el.appendChild(box);
    }
    const mode = cfg.statMode || 'bar';
    box.className = `key-stat mode-${mode}`;
    const fontScale = statFontScale(cfg);
    box.style.setProperty('--stat-font', fontScale === 1 ? '' : String(fontScale));
    // Cor do texto escolhida no gerenciador (titleColor) vale para o bloco inteiro (no mudo e na tecla ligada, o tema)
    const customText = keyColors(cfg).title;
    box.style.color = customText;
    if (customText) box.classList.add('has-text-color');
    if (mode === 'media') { box._html = null; renderMediaContent(box, cfg); return; }
    patchHtml(box, statInnerHtml(cfg, 'key-stat'));
    // Mascote (GIF) no canto: vive fora do innerHTML para a animação não reiniciar a cada atualização
    let mascot = el.querySelector('.key-stat-mascot');
    if (cfg.statMascot) {
        if (!mascot) { mascot = document.createElement('img'); mascot.className = 'key-stat-mascot'; mascot.alt = ''; mascot.draggable = false; el.appendChild(mascot); }
        if (mascot.getAttribute('src') !== cfg.statMascot) mascot.setAttribute('src', cfg.statMascot);
        box.classList.add('has-mascot');
    } else {
        if (mascot) mascot.remove();
        box.classList.remove('has-mascot');
    }
    if (NO_GRID) scaleLegacyStatFonts(box, fontScale);
}

/** Escala de fonte do bloco de telemetria: número (0.5 a 2.5); 's'/'l' são o formato antigo. */
function statFontScale(cfg) {
    const v = cfg && cfg.statFont;
    if (v === 's') return 0.8;
    if (v === 'l') return 1.25;
    const n = Number(v);
    return n > 0 ? Math.min(2.5, Math.max(0.5, n)) : 1;
}

/**
 * Bloco "tocando agora" (Spotify): capa ao fundo, título/artista e barra de progresso.
 * Atualiza só o que mudou (chega 1x por segundo) para a capa não piscar.
 */
function renderMediaContent(box, cfg) {
    if (!box.querySelector('.key-stat-media-title')) {
        box.innerHTML = '<div class="key-stat-cover"></div><div class="key-stat-media-shade"></div>' +
            '<div class="key-stat-head"><span class="key-stat-label"></span><span class="key-stat-headval"></span></div>' +
            '<div class="key-stat-media-spacer"></div><div class="key-stat-media-title"></div><div class="key-stat-media-artist"></div>' +
            '<div class="key-stat-media-time"><span class="key-stat-media-pos"></span><span class="key-stat-media-len"></span></div>' +
            '<div class="key-stat-bar"><i></i></div>';
    }
    const setText = (sel, v) => { const n = box.querySelector(sel); const t = v === null || v === undefined ? '' : String(v); if (n && n.textContent !== t) n.textContent = t; };
    setText('.key-stat-label', cfg.statLabel || 'Spotify');
    setText('.key-stat-headval', cfg.statHead);
    setText('.key-stat-media-title', cfg.statBig);
    setText('.key-stat-media-artist', cfg.statSub);
    setText('.key-stat-media-pos', cfg.statTime);
    setText('.key-stat-media-len', cfg.statTotal);
    const cover = box.querySelector('.key-stat-cover');
    let img = cover.querySelector('img');
    if (cfg.statImage && NO_OBJECT_FIT) {
        if (cover.dataset.src !== cfg.statImage) { cover.style.backgroundImage = `url("${cfg.statImage}")`; cover.dataset.src = cfg.statImage; }
        box.classList.add('has-cover');
    } else if (cfg.statImage) {
        if (!img) { img = document.createElement('img'); img.alt = ''; img.draggable = false; cover.appendChild(img); }
        if (img.getAttribute('src') !== cfg.statImage) img.setAttribute('src', cfg.statImage);
        box.classList.add('has-cover');
    } else {
        if (img) img.remove();
        if (cover.dataset.src) { cover.style.backgroundImage = ''; delete cover.dataset.src; }
        box.classList.remove('has-cover');
    }
    const bar = box.querySelector('.key-stat-bar i');
    bar.style.width = `${Math.max(0, Math.min(100, Number(cfg.statPercent) || 0))}%`;
    bar.style.background = cfg.statColor || '#1DB954';
    if (cfg.active) box.classList.add('is-playing'); else box.classList.remove('is-playing');
    syncMediaPanel(box, cfg);
}

/**
 * Botões do painel de mídia (player:panel) dentro do bloco: −10 s, play/pause, +10 s e mudo.
 * Cada botão envia a ação direto ao servidor (evento "action"); o toque na tecla em si não faz nada.
 */
function syncMediaPanel(box, cfg) {
    let bar = box.querySelector('.key-media-panel');
    if (!cfg.panel) { if (bar) bar.remove(); box.classList.remove('has-panel'); return; }
    box.classList.add('has-panel');
    const ic = cfg.panelIcons || box._panelIcons || {};
    if (cfg.panelIcons) box._panelIcons = cfg.panelIcons;
    const prefix = String(cfg.actionId || 'player:').split(':')[0];
    if (!bar) {
        bar = document.createElement('div');
        bar.className = 'key-media-panel';
        const labels = { seek_back: 'Voltar 10 s', play_pause: 'Play / Pause', seek_fwd: 'Avançar 10 s', mute: 'Mudo' };
        for (const cmd of ['seek_back', 'play_pause', 'seek_fwd', 'mute']) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `key-media-btn key-media-${cmd}`;
            b.setAttribute('aria-label', labels[cmd]);
            const img = document.createElement('img');
            img.alt = '';
            img.draggable = false;
            b.appendChild(img);
            const stop = (e) => { e.stopPropagation(); };
            b.addEventListener('pointerdown', stop);
            b.addEventListener('pointerup', stop);
            b.addEventListener('touchstart', stop, { passive: true });
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                b.classList.add('is-pressed');
                setTimeout(() => b.classList.remove('is-pressed'), 180);
                wsSend({ event: 'action', actionId: `${prefix}:${cmd}` });
            });
            bar.appendChild(b);
        }
        box.appendChild(bar);
    }
    const setIcon = (cmd, src) => { const img = bar.querySelector(`.key-media-${cmd} img`); if (img && src && img.getAttribute('src') !== src) img.setAttribute('src', src); };
    setIcon('seek_back', ic.seek_back);
    setIcon('seek_fwd', ic.seek_fwd);
    setIcon('play_pause', cfg.panelPlaying ? ic.pause : ic.play);
    setIcon('mute', cfg.panelMuted ? ic.mute : ic.unmute);
    bar.classList.toggle('is-playing', !!cfg.panelPlaying);
    bar.classList.toggle('is-muted', !!cfg.panelMuted);
}

/**
 * Tamanho do ícone em px, calculado aqui (o navegador do tablet pode não suportar var()/cqmin no CSS).
 * Base: 36 px numa tecla comum; 22% do menor lado numa tecla grande; 40% da largura num fader estreito.
 */
function applyIconScale(el, cfg) {
    const scale = Number(cfg.iconScale) || 1;
    const img = el.querySelector('.key-icon');
    if (!img || isStatKey(cfg)) return;
    if (cfg.imageFill) {
        // A imagem ocupa a tecla pelo CSS (.key-image-fill); o px de antes (atualização no lugar) venceria o 100%
        if (img.style.width || img.style.height || img.style.maxWidth) { img.style.width = ''; img.style.height = ''; img.style.maxWidth = ''; }
        return;
    }
    const sp = spanOf(cfg);
    const tall = isTallKey(cfg);
    let base = 36;
    if (tall) {
        base = Math.min(40, el.clientWidth * 0.4 || 40);
    } else if (sp.cols > 1 || sp.rows > 1) {
        const m = Math.min(el.clientWidth, el.clientHeight);
        base = m ? Math.max(36, Math.min(160, m * 0.22)) : 36;
    }
    if (el.classList.contains('has-auto-btn')) base = tall ? 30 : 26;   // ícone dentro do botão AUTO
    if (isWideKey(cfg)) base = 26;                                        // fader deitado: ícone pequeno no canto
    const px = Math.round(base * scale);
    img.style.width = `${px}px`;
    img.style.height = `${px}px`;
    if (tall) img.style.maxWidth = `${px}px`;
}

/** Recalcula o tamanho dos ícones (depois do layout e ao redimensionar). */
function fitAllIcons() {
    for (const k of keysData) {
        const el = document.getElementById(`deck-key-${k.index}`);
        if (el) applyIconScale(el, k);
    }
}
window.addEventListener('resize', () => requestAnimationFrame(fitAllIcons));

function sliderAppOf(cfg) {
    if (cfg.sliderApp) return cfg.sliderApp;
    if (cfg.actionId && cfg.actionId.startsWith('spotify:')) return 'spotify';
    return cfg.actionId ? cfg.actionId.replace('vol_slider:', '') : 'master';
}

/** Tecla com algo para fazer ou mostrar; sem isso ela aparece como espaço vazio (key-empty). */
function hasKeyAction(cfg) {
    return !!(cfg.actionId || cfg.title || isSliderKey(cfg) || (cfg.imageFill && cfg.icon));   // imagem/GIF decorativa não é tecla vazia
}

function createKeyElement(cfg) {
    const el = document.createElement('div');
    const muted = isKeyMuted(cfg);
    const colors = keyColors(cfg);
    const isSlider = isSliderKey(cfg);
    const hasAction = hasKeyAction(cfg);

    el.className = 'deck-key' + (cfg.active ? ' active-toggle' : '') + (cfg.pulse ? ' key-pulse' : '') + (muted ? ' key-muted' : '') + (isSlider ? ' key-slider' : '') + (hasAction ? '' : ' key-empty') +
        (isTallKey(cfg) ? ' key-tall' : '') + (isWideKey(cfg) ? ' key-wide' : '') + (cfg.actionId === 'spotify:mixer' ? ' key-mixer' : '') + (cfg.imageFill && cfg.icon ? ' key-image-fill' : '') + (isStatKey(cfg) ? ' key-stat-tile' : '') + (colors.bg && isDarkColor(colors.bg) ? ' has-dark-bg' : '');
    el.id = `deck-key-${cfg.index}`;
    el.setAttribute('role', isSlider ? 'slider' : 'button');
    el.tabIndex = 0;
    el.dataset.index = String(cfg.index);
    applyKeyAccessibleName(el, cfg);

    if (colors.border) el.style.borderColor = colors.border;
    if (colors.bg) el.style.backgroundColor = colors.bg;

    if (isSlider) {
        const fill = document.createElement('div');
        fill.className = 'key-slider-fill';
        const val = cfg.sliderValue !== undefined ? cfg.sliderValue : 80;
        if (isWideKey(cfg)) {
            // Fader deitado: trilho atravessado na parte de baixo, preenchimento da esquerda para a direita
            fill.style.height = '100%';
            fill.style.width = `${val}%`;
            const track = document.createElement('div');
            track.className = 'key-slider-track key-slider-track-h';
            track.appendChild(fill);
            el.appendChild(track);
        } else if (isTallKey(cfg)) {
            // Fader alto: trilho estreito centralizado, com o preenchimento dentro dele
            fill.style.height = `${val}%`;
            const track = document.createElement('div');
            track.className = 'key-slider-track';
            track.appendChild(fill);
            el.appendChild(track);
        } else {
            fill.style.height = `${val}%`;
            el.appendChild(fill);
        }
        el.setAttribute('aria-valuemin', '0');
        el.setAttribute('aria-valuemax', '100');
        el.setAttribute('aria-valuenow', String(val));
        el.setAttribute('aria-orientation', isWideKey(cfg) ? 'horizontal' : 'vertical');
    }

    if (isStatKey(cfg)) {
        renderStatContent(el, cfg);
        attachKeyInteraction(el, cfg);
        return el;
    }

    if (cfg.badge) {
        const badge = document.createElement('span');
        badge.className = 'key-badge';
        badge.textContent = cfg.badge;
        if (cfg.badgeColor && !muted) badge.style.backgroundColor = cfg.badgeColor;
        el.appendChild(badge);
    }

    if (cfg.icon) {
        const img = document.createElement('img');
        img.className = 'key-icon';
        img.src = cfg.icon;
        img.alt = '';
        img.draggable = false;
        el.appendChild(img);
    }

    const title = document.createElement('span');
    title.className = 'key-title';
    title.textContent = cfg.title || '';
    if (colors.title) title.style.color = colors.title;
    el.appendChild(title);

    syncAutoButton(el, cfg);
    syncTransport(el, cfg);
    applyIconScale(el, cfg);
    attachKeyInteraction(el, cfg);
    return el;
}

/**
 * Bloco de controles do Spotify: três botões (anterior, play/pause, próxima) dentro de uma tecla.
 * Cada botão envia a ação direto ao servidor (evento "action"), sem passar pelo toque da tecla.
 */
function syncTransport(el, cfg) {
    const wants = !!cfg.transport || cfg.actionId === 'spotify:transport' || cfg.actionId === 'player:transport' || cfg.actionId === 'spotify:mixer';
    let bar = el.querySelector('.key-transport-bar');
    // Prefixo da ação dos botões: spotify:* ou player:* (mídia do sistema)
    if (cfg.actionId) el.dataset.transportPrefix = String(cfg.actionId).split(':')[0];
    el.classList.toggle('key-transport', wants);
    if (!wants) { if (bar) bar.remove(); return; }
    const ic = cfg.transportIcons || el._transportIcons || {};
    if (cfg.transportIcons) el._transportIcons = cfg.transportIcons;
    if (!bar) {
        bar = document.createElement('div');
        bar.className = 'key-transport-bar';
        for (const cmd of ['prev', 'play_pause', 'next']) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `key-transport-btn key-transport-${cmd}`;
            b.dataset.cmd = cmd;
            b.setAttribute('aria-label', { prev: 'Faixa anterior', play_pause: 'Play / Pause', next: 'Próxima faixa' }[cmd]);
            const img = document.createElement('img');
            img.alt = '';
            img.draggable = false;
            b.appendChild(img);
            const stop = (e) => { e.stopPropagation(); };
            b.addEventListener('pointerdown', stop);
            b.addEventListener('pointerup', stop);
            b.addEventListener('touchstart', stop, { passive: true });
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                b.classList.add('is-pressed');
                setTimeout(() => b.classList.remove('is-pressed'), 180);
                wsSend({ event: 'action', actionId: `${el.dataset.transportPrefix || 'spotify'}:${cmd}` });
            });
            bar.appendChild(b);
        }
        const title = el.querySelector('.key-title');
        el.insertBefore(bar, title || null);
    }
    const setIcon = (cmd, src) => { const img = bar.querySelector(`.key-transport-${cmd} img`); if (img && src && img.getAttribute('src') !== src) img.setAttribute('src', src); };
    setIcon('prev', ic.prev);
    setIcon('next', ic.next);
    setIcon('play_pause', cfg.transportPlaying ? ic.pause : ic.play);
    el.classList.toggle('is-playing', !!cfg.transportPlaying);
}

/**
 * Fader de ventoinhas: botão AUTO próprio (liga/desliga o controle automático do CoolerControl),
 * separado do arraste. O toque nele não vira keyDown nem arraste da tecla.
 */
function syncAutoButton(el, cfg) {
    const wants = isSliderKey(cfg) && sliderAppOf(cfg) === 'fans';
    let btn = el.querySelector('.key-auto-btn');
    el.classList.toggle('has-auto-btn', wants);
    if (!wants) { if (btn) btn.remove(); return; }
    if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'key-auto-btn';
        btn.innerHTML = '<span class="key-auto-label"><i></i>AUTO</span>';
        const stop = (e) => { e.stopPropagation(); };
        btn.addEventListener('pointerdown', stop);
        btn.addEventListener('pointerup', stop);
        btn.addEventListener('touchstart', stop, { passive: true });
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (btn.classList.contains('is-unavailable')) return;
            btn.classList.add('is-busy');
            setTimeout(() => btn.classList.remove('is-busy'), 600);
            wsSend({ event: 'toggleMute', app: 'fans' });
        });
        el.appendChild(btn);
    }
    // O ícone da tecla (ventoinha) vive dentro do botão: tocar no símbolo alterna o automático
    const icon = el.querySelector('.key-icon');
    if (icon && icon.parentNode !== btn) btn.insertBefore(icon, btn.firstChild);
    const available = cfg.autoAvailable !== false;
    btn.classList.toggle('is-on', !!cfg.autoMode && available);
    btn.classList.toggle('is-unavailable', !available);
    btn.setAttribute('aria-pressed', cfg.autoMode ? 'true' : 'false');
    btn.setAttribute('aria-label', cfg.autoMode ? 'Controle automático ligado (toque para manual)' : 'Controle automático desligado (toque para ligar)');
    btn.title = available ? (cfg.autoMode ? 'Automático: curvas do CoolerControl' : 'Manual: velocidade fixa do fader') : 'CoolerControl indisponível';
}

function applyKeyAccessibleName(el, cfg) {
    const base = cfg.title || `Tecla ${cfg.index + 1}`;
    el.setAttribute('aria-label', isSliderKey(cfg) ? `${base} (volume)` : base);
}

/**
 * Interação da tecla via Pointer Events:
 *  - listeners em `window` só existem enquanto o ponteiro está pressionado;
 *  - toque simples -> keyDown/keyUp; arraste vertical em fader -> setVolume (throttle 50 ms, valor final garantido);
 *  - arraste horizontal (em qualquer tecla) só cancela o toque: o deslize de perfil é tratado pela grade;
 *  - teclado: Enter/Espaço aciona; setas ajustam volume em faders.
 */
function attachKeyInteraction(el, cfg) {
    const isSlider = isSliderKey(cfg);
    if (isSlider && cfg.badge === 'n/d') {
        // Fader sem controle nesta plataforma (macOS): não arrasta nem alterna mudo
        el.classList.add('key-unavailable');
        el.setAttribute('aria-disabled', 'true');
        return;
    }
    const wide = isWideKey(cfg);
    const hold = isHoldKey(cfg);
    const appId = sliderAppOf(cfg);

    let pointerDown = false;
    let holdActive = false; // keyDown já enviado (tecla de segurar); garante o keyUp ao soltar/cancelar
    let dragging = false;
    let dragAxis = null; // 'x' | 'y' (travado no primeiro movimento acima do limiar)
    let startX = 0;
    let startY = 0;
    let activePointerId = null;
    let lastSentAt = 0;
    let pendingValue = null;
    let throttleTimer = null;
    let lastShownValue = cfg.sliderValue !== undefined ? cfg.sliderValue : 80;

    const paintPercent = (percent) => {
        lastShownValue = percent;
        const fill = el.querySelector('.key-slider-fill');
        if (fill) { if (wide) fill.style.width = `${percent}%`; else fill.style.height = `${percent}%`; }
        const badge = el.querySelector('.key-badge');
        if (badge) badge.textContent = `${percent}%`;
        el.setAttribute('aria-valuenow', String(percent));
    };

    const flushVolume = () => {
        throttleTimer = null;
        if (pendingValue === null) return;
        lastSentAt = Date.now();
        wsSend({ event: 'setVolume', app: appId, value: pendingValue });
        pendingValue = null;
    };

    const sendVolume = (percent, force) => {
        pendingValue = percent;
        const elapsed = Date.now() - lastSentAt;
        if (force || elapsed >= VOLUME_THROTTLE_MS) {
            if (throttleTimer) { clearTimeout(throttleTimer); throttleTimer = null; }
            flushVolume();
        } else if (!throttleTimer) {
            throttleTimer = setTimeout(flushVolume, VOLUME_THROTTLE_MS - elapsed);
        }
    };

    const percentFromY = (clientY) => {
        const rect = (el.querySelector('.key-slider-track') || el).getBoundingClientRect();
        if (!rect.height) return lastShownValue;
        return clamp(Math.round((1 - (clientY - rect.top) / rect.height) * 100), 0, 100);
    };
    const percentFromX = (clientX) => {
        const rect = (el.querySelector('.key-slider-track') || el).getBoundingClientRect();
        if (!rect.width) return lastShownValue;
        return clamp(Math.round(((clientX - rect.left) / rect.width) * 100), 0, 100);
    };

    const releaseHold = () => {
        if (!holdActive) return;
        holdActive = false;
        sendKeyEvent('keyUp', cfg.index);
    };

    const cleanup = () => {
        pointerDown = false;
        activePointerId = null;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('blur', onCancel);
        el.classList.remove('is-pressed', 'is-dragging');
        activeDragCleanups.delete(cleanup);
    };

    const isVolumeDrag = () => isSlider && dragAxis === (wide ? 'x' : 'y');

    const onMove = (e) => {
        if (!pointerDown || e.pointerId !== activePointerId) return;
        if (hold) { e.preventDefault(); return; } // segurando: o dedo pode deslizar sem soltar a tecla
        const dx = Math.abs(e.clientX - startX);
        const dy = Math.abs(e.clientY - startY);
        if (!dragging) {
            if (Math.max(dx, dy) <= DRAG_THRESHOLD_PX) return;
            dragging = true;
            dragAxis = dx > dy ? 'x' : 'y';
        }
        if (!isVolumeDrag()) return; // tecla comum ou deslize horizontal: só cancela o toque
        el.classList.add('is-dragging');
        const percent = wide ? percentFromX(e.clientX) : percentFromY(e.clientY);
        paintPercent(percent);
        sendVolume(percent, false);
        e.preventDefault();
    };

    const onUp = (e) => {
        if (!pointerDown || e.pointerId !== activePointerId) return;
        const wasDragging = dragging;
        const wasVolume = isVolumeDrag();
        cleanup();
        if (hold) { releaseHold(); return; }
        if (wasDragging) {
            if (wasVolume) sendVolume(lastShownValue, true); // garante o valor final
            return;
        }
        // Toque simples: só dispara se o down ocorreu nesta tecla e não houve arraste.
        if (!sendKeyEvent('keyDown', cfg.index)) {
            toast('Sem conexão com o servidor.', { type: 'error', duration: 2500 });
            return;
        }
        sendKeyEvent('keyUp', cfg.index);
    };

    const onCancel = () => {
        if (!pointerDown) return;
        const wasVolume = dragging && isVolumeDrag();
        cleanup();
        releaseHold();
        if (wasVolume) sendVolume(lastShownValue, true);
    };

    el.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (pointerDown) return;
        pointerDown = true;
        dragging = false;
        dragAxis = null;
        startX = e.clientX;
        startY = e.clientY;
        activePointerId = e.pointerId;
        el.classList.add('is-pressed');
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
        window.addEventListener('blur', onCancel);
        activeDragCleanups.add(cleanup);
        e.preventDefault();
        if (hold) {
            // Push-to-talk: o keyDown vai na hora; o keyUp sai em onUp/onCancel
            if (sendKeyEvent('keyDown', cfg.index)) holdActive = true;
            else toast('Sem conexão com o servidor.', { type: 'error', duration: 2500 });
        }
    });

    // Evita menu de contexto em toque longo no tablet
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (hold) {
                if (e.repeat || holdActive) return;
                if (sendKeyEvent('keyDown', cfg.index)) holdActive = true;
                else toast('Sem conexão com o servidor.', { type: 'error', duration: 2500 });
                return;
            }
            if (sendKeyEvent('keyDown', cfg.index)) sendKeyEvent('keyUp', cfg.index);
            else toast('Sem conexão com o servidor.', { type: 'error', duration: 2500 });
            return;
        }
        if (!isSlider) return;
        let delta = 0;
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') delta = 5;
        else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') delta = -5;
        else if (e.key === 'PageUp') delta = 20;
        else if (e.key === 'PageDown') delta = -20;
        else if (e.key === 'Home') delta = -100;
        else if (e.key === 'End') delta = 100;
        if (!delta) return;
        e.preventDefault();
        const next = clamp(lastShownValue + delta, 0, 100);
        paintPercent(next);
        sendVolume(next, true);
    });
    el.addEventListener('keyup', (e) => {
        if (hold && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); releaseHold(); }
    });
}

function updateSingleKeyUI(index) {
    const el = document.getElementById(`deck-key-${index}`);
    const cfg = keysData.find(k => k.index === index);
    if (!el || !cfg) return;

    const muted = isKeyMuted(cfg);
    const colors = keyColors(cfg);
    const isSlider = isSliderKey(cfg);
    const pressed = el.classList.contains('is-pressed');
    const draggingNow = el.classList.contains('is-dragging');
    el.className = 'deck-key' + (cfg.active ? ' active-toggle' : '') + (cfg.pulse ? ' key-pulse' : '') + (muted ? ' key-muted' : '') + (isSlider ? ' key-slider' : '') +
        (pressed ? ' is-pressed' : '') + (draggingNow ? ' is-dragging' : '') + (el.querySelector('.key-slider-track:not(.key-slider-track-h)') ? ' key-tall' : '') +
        (el.querySelector('.key-slider-track-h') ? ' key-wide' : '') + (cfg.actionId === 'spotify:mixer' ? ' key-mixer' : '') +
        (cfg.imageFill && cfg.icon ? ' key-image-fill' : '') + (isStatKey(cfg) ? ' key-stat-tile' : '') + (colors.bg && isDarkColor(colors.bg) ? ' has-dark-bg' : '') +
        (el.classList.contains('key-span') ? ' key-span' : '') + (hasKeyAction(cfg) ? '' : ' key-empty') +   // key-span: o bloco do motor (placeRect)
        (el.classList.contains('key-unavailable') ? ' key-unavailable' : '');   // posta na ligação do toque (fader sem controle)
    applyKeyAccessibleName(el, cfg);

    // Mudo e tecla ligada: sem fundo/borda próprios, como no redesenho (vale o tema: o vermelho ou o preenchimento aceso)
    el.style.borderColor = colors.border;
    el.style.backgroundColor = colors.bg;
    if (isStatKey(cfg)) {
        renderStatContent(el, cfg);
        return;
    }

    let fill = el.querySelector('.key-slider-fill');
    if (isSlider) {
        if (!fill) {
            fill = document.createElement('div');
            fill.className = 'key-slider-fill';
            el.insertBefore(fill, el.firstChild);
        }
        // Durante o arraste local, a posição do dedo manda; fora dele, o servidor manda.
        if (!draggingNow) {
            const val = cfg.sliderValue !== undefined ? cfg.sliderValue : 80;
            if (isWideKey(cfg)) fill.style.width = `${val}%`; else fill.style.height = `${val}%`;
            el.setAttribute('aria-valuenow', String(val));
        }
    } else if (fill) {
        fill.remove();
    }

    let badge = el.querySelector('.key-badge');
    if (cfg.badge) {
        if (!badge) {
            badge = document.createElement('span');
            badge.className = 'key-badge';
            el.appendChild(badge);
        }
        badge.textContent = cfg.badge;
        badge.style.backgroundColor = (cfg.badgeColor && !muted) ? cfg.badgeColor : '';
    } else if (badge) {
        badge.remove();
    }

    let img = el.querySelector('.key-icon');
    if (cfg.icon) {
        if (!img) {
            img = document.createElement('img');
            img.className = 'key-icon';
            img.alt = '';
            img.draggable = false;
            const titleEl = el.querySelector('.key-title');
            el.insertBefore(img, titleEl || null);
        }
        if (img.getAttribute('src') !== cfg.icon) img.setAttribute('src', cfg.icon); // img.src devolve a URL absoluta: comparar recarregaria a imagem
    } else if (img) {
        img.remove();
    }

    const title = el.querySelector('.key-title');
    if (title) {
        title.textContent = cfg.title || '';
        title.style.color = colors.title;
    }
    syncAutoButton(el, cfg);
    syncTransport(el, cfg);
    applyIconScale(el, cfg);
}

/** keyDown/keyUp de uma tecla. `profile` ausente vale o perfil de agora; 'face:<id>' é o bloco de uma face; `part` (o toque numa parte do Contexto) só entra quando vem. */
function sendKeyEvent(type, index, profile, part) {
    const msg = { event: type, keyIndex: index, profile: profile === undefined ? currentProfile : profile };
    if (part !== undefined) msg.part = part;
    return wsSend(msg);
}

// ----------------------------------------------------
// DESLIZE HORIZONTAL: página de continuação anterior / seguinte; além da primeira ou da última, perfil anterior / seguinte
// ----------------------------------------------------
let swipe = null;          // { id, x, y, axis } do gesto em andamento
let activePointers = 0;    // dedos que desceram no palco e não subiram: com mais de um não desliza; com algum, o relayout espera
const stagePointers = new Map(); // pointerId -> tecla (ou o palco) onde cada um desses dedos desceu
let swipeLabelTimer = null;

function showSwipeLabel(text) {
    swipeLabel.textContent = text;
    setHidden(swipeLabel, false);
    swipeLabel.classList.add('is-visible');
    if (swipeLabelTimer) clearTimeout(swipeLabelTimer);
    swipeLabelTimer = setTimeout(() => {
        swipeLabel.classList.remove('is-visible');
        setTimeout(() => setHidden(swipeLabel, true), 200);
    }, SWIPE_LABEL_MS);
}

/** Pede ao servidor o perfil `id`; sem socket, avisa e devolve false. */
function requestSwitchProfile(id) {
    if (wsSend({ event: 'switchProfile', profile: id })) return true;
    toast('Sem conexão com o servidor para trocar o perfil.', { type: 'error', duration: 2500 });
    return false;
}

function switchProfileBy(step) {
    const list = (profileList || []).filter(p => p && p.id);
    if (list.length < 2) return false;
    let idx = list.findIndex(p => p.id === currentProfile);
    if (idx < 0) idx = 0;
    const next = list[(idx + step + list.length) % list.length];
    if (!requestSwitchProfile(next.id)) return false;
    showSwipeLabel(next.name || next.id);
    return true;
}

/**
 * step +1 (deslize para a esquerda) ou -1. Com faces no trilho: a página vizinha da lista global (faces, continuações e
 * Perfil), 'page'; nas pontas, false, sem trocar de perfil. Sem faces (servidor antigo, so-perfis): a página vizinha do
 * Perfil e, além dela, o perfil vizinho, como na V1.
 */
function swipeBy(step) {
    const secs = sections();
    if (secs.some((s) => s.tipo === 'face')) {
        const list = pageList(secs);
        const loc = locate(secs);
        let at = -1;
        for (let i = 0; i < list.length; i++) if (list[i].tipo === loc.cur.tipo && list[i].id === loc.cur.id && list[i].n === loc.n) at = i;
        const next = list[at + step];
        if (at < 0 || !next) return false;
        return goTo(next.tipo, next.id, next.n) ? 'page' : false;
    }
    const pages = lastLayout ? lastLayout.res.paginas.length : 1;
    const target = currentPage + step;
    if (target >= 0 && target < pages) {
        showPage(target);
        return 'page';
    }
    return switchProfileBy(step) ? 'profile' : false;
}

gridWrap.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Ponteiro primário = nenhum outro na tela: um pointerup que se perdeu (tecla redesenhada debaixo do dedo, fora do
    // documento) não deixa o contador preso, o que travaria o deslize e o relayout
    if (e.isPrimary) stagePointers.clear();
    // Guarda a tecla (ou o palco), não o filho tocado: o updateKey troca o miolo da tecla (gráfico que vira barra)
    stagePointers.set(e.pointerId, (e.target && e.target.closest && e.target.closest('.deck-key')) || gridWrap);
    activePointers = stagePointers.size;
    if (activePointers > 1) { swipe = null; return; }
    swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null };
});

gridWrap.addEventListener('pointermove', (e) => {
    if (!swipe || e.pointerId !== swipe.id) return;
    if (swipe.axis) return;
    const dx = Math.abs(e.clientX - swipe.x);
    const dy = Math.abs(e.clientY - swipe.y);
    if (Math.max(dx, dy) > DRAG_THRESHOLD_PX) swipe.axis = dx > dy ? 'x' : 'y';
});

function endSwipe(e, allowSwitch) {
    if (stagePointers.delete(e.pointerId)) activePointers = stagePointers.size;
    // O relayout pedido com o dedo na tela roda depois dos ouvintes da tecla, que tiram o is-pressed
    if (relayoutPending && activePointers === 0) setTimeout(flushRelayout, 0);
    if (!swipe || e.pointerId !== swipe.id) return;
    const s = swipe;
    swipe = null;
    if (!allowSwitch || s.axis !== 'x') return;
    if (activePointers > 0) return;
    if (gridWrap.querySelector('.deck-key.is-dragging')) return; // fader em arraste vertical (do Perfil ou de uma face)
    if (faceHeld()) return; // o Falar segurado: o deslize do dedo dele não vira a página (o endSwipe roda antes do onUp que solta)
    const dx = e.clientX - s.x;
    const dy = Math.abs(e.clientY - s.y);
    if (Math.abs(dx) < SWIPE_MIN_X || dy >= SWIPE_MAX_Y) return;
    swipeBy(dx < 0 ? 1 : -1);
}

// Na janela e em captura: o dedo pode subir fora do palco (em cima do HUD, fora da janela) ou num botão que para a
// propagação; o cancelamento do sistema também conta
window.addEventListener('pointerup', (e) => endSwipe(e, true), true);
window.addEventListener('pointercancel', (e) => endSwipe(e, false), true);
// Janela sem foco (outro app, tela apagada): nenhum dedo fica contado; o pendente roda depois do onCancel das teclas
window.addEventListener('blur', () => {
    swipe = null;
    stagePointers.clear();
    activePointers = 0;
    setTimeout(flushRelayout, 0);
});

// ----------------------------------------------------
// ANEL DE CONEXÃO + FOLHA DE OPÇÕES
// ----------------------------------------------------
function renderConnectionUI() {
    // Depois de uma queda o ponto fica em "desconectado" até voltar: não pisca entre as tentativas
    const shown = connectionState === 'connected' ? 'connected' : (everConnected ? 'offline' : 'connecting');
    const label = shown === 'connected' ? 'Conectado' : shown === 'connecting' ? 'Conectando...' : 'Desconectado';
    const addr = serverAddress ? ` · ${serverAddress}` : '';
    connDot.dataset.state = shown;
    connDot.setAttribute('aria-label', `${label}${addr}. Toque para opções`);
    connDot.title = `${label}${addr}`;
    sheetStatusDot.dataset.state = shown;
    sheetTitle.textContent = label;
    sheetProfile.textContent = currentProfileName || currentProfile || '—';
    sheetIp.textContent = serverAddress || '—';
    // Nome do perfil na faixa de pé (botão da lista de perfis na página Perfil, ver profileNameTappable). Antes do primeiro perfil, nada
    const name = hasLoadedProfile ? (currentProfileName || currentProfile || '') : '';
    if (profileNameEl.textContent !== name) profileNameEl.textContent = name;
    if (profileNameEl.hasAttribute('hidden') === !!name) setHidden(profileNameEl, !name);
    if (!profileSheet.hasAttribute('hidden')) renderProfileList();
}

let sheetFocusReturn = null;

function openSheet() {
    renderConnectionUI();
    sheetFocusReturn = document.activeElement;
    setHidden(sheetBackdrop, false);
    connDot.setAttribute('aria-expanded', 'true');
    document.body.classList.add('sheet-open');
    setTimeout(() => sheetClose.focus(), 20);
}

function closeSheet() {
    if (sheetBackdrop.hasAttribute('hidden')) return;
    setHidden(sheetBackdrop, true);
    connDot.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('sheet-open');
    if (sheetFocusReturn && typeof sheetFocusReturn.focus === 'function') sheetFocusReturn.focus();
    sheetFocusReturn = null;
}

connDot.addEventListener('click', () => {
    if (sheetBackdrop.hasAttribute('hidden')) openSheet(); else closeSheet();
});
sheetClose.addEventListener('click', closeSheet);
sheetBackdrop.addEventListener('pointerdown', (e) => { if (e.target === sheetBackdrop) closeSheet(); });
document.addEventListener('keydown', (e) => {
    const open = !sheetBackdrop.hasAttribute('hidden') ? sheetBackdrop : (!profileSheet.hasAttribute('hidden') ? profileSheet : null);
    if (!open) return;
    if (e.key === 'Escape') { if (open === sheetBackdrop) closeSheet(); else closeProfileSheet(); }
    if (e.key === 'Tab') {
        const focusables = [...open.querySelectorAll('button:not([disabled]), a[href]')].filter(el => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
});

// Lista de perfis: o toque no nome do perfil (página Perfil, com faces) abre; escolher um manda switchProfile e fecha; fechar
// (X, fora da folha, Escape) não manda nada
function renderProfileList() {
    let list = (profileList || []).filter(p => p && p.id);
    if (!list.length && currentProfile) list = [{ id: currentProfile, name: currentProfileName }];
    const focused = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.profile-item') : null;
    const focusedId = focused && profileListEl.contains(focused) ? focused.getAttribute('data-profile') : null;
    profileListEl.textContent = '';
    for (const p of list) {
        const item = document.createElement('button');
        item.setAttribute('type', 'button');
        item.className = 'profile-item';
        item.setAttribute('data-profile', p.id);
        item.textContent = p.name || p.id;
        if (p.id === currentProfile) item.setAttribute('aria-current', 'true');
        profileListEl.appendChild(item);
        if (p.id === focusedId) item.focus();
    }
}

function openProfileSheet() {
    if (!profileSheet.hasAttribute('hidden')) return;
    renderProfileList();
    setHidden(profileSheet, false);
    profileNameEl.setAttribute('aria-expanded', 'true');
    document.body.classList.add('sheet-open');
    setTimeout(() => (profileListEl.querySelector('[aria-current="true"]') || profileSheetClose).focus(), 20);
}

function closeProfileSheet() {
    if (profileSheet.hasAttribute('hidden')) return;
    setHidden(profileSheet, true);
    profileNameEl.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('sheet-open');
    profileNameEl.focus();
}

profileNameEl.addEventListener('click', () => {
    if (profileNameEl.classList.contains('is-tap')) openProfileSheet();
});
profileSheetClose.addEventListener('click', closeProfileSheet);
profileSheet.addEventListener('pointerdown', (e) => { if (e.target === profileSheet) closeProfileSheet(); });
profileListEl.addEventListener('click', (e) => {
    const item = e.target && e.target.closest ? e.target.closest('.profile-item') : null;
    if (!item) return;
    const id = item.getAttribute('data-profile');
    closeProfileSheet();
    if (id && id !== currentProfile) requestSwitchProfile(id);
});

// Tema (dia, noite, madrugada) e tamanho da fonte das teclas (P/M/G); as escolhas deste aparelho ficam em localStorage
/**
 * Tema de agora: com cfg.tema fixo ('dia' | 'noite' | 'madrugada'), ele mesmo; no 'auto', o tema cujo início
 * (cfg.temaHorarios, HH:MM; inválido = o padrão) é o último até minutesOfDay, numa conta cíclica: antes do primeiro
 * início do dia vale o último. Inícios iguais: o primeiro de THEMES ganha. A pré-pintura do index.html faz a mesma conta.
 */
function pickTheme(minutesOfDay, cfg) {
    const c = cfg && typeof cfg === 'object' ? cfg : {};
    if (THEMES.indexOf(c.tema) >= 0) return c.tema;
    const hours = c.temaHorarios && typeof c.temaHorarios === 'object' ? c.temaHorarios : {};
    let best = THEMES[0];
    let bestAgo = Infinity;
    for (const t of THEMES) {
        const v = typeof hours[t] === 'string' && THEME_HOUR_RE.test(hours[t]) ? hours[t] : THEME_HOURS_DEFAULT[t];
        const ago = ((minutesOfDay - (Number(v.slice(0, 2)) * 60 + Number(v.slice(3)))) % 1440 + 1440) % 1440;
        if (ago < bestAgo) { best = t; bestAgo = ago; }
    }
    return best;
}

/** Tema fixo escolhido na folha de opções deste aparelho; null = "Igual ao PC" (valor desconhecido também). */
function sanitizeThemeChoice(value) {
    return THEMES.indexOf(value) >= 0 ? value : null;
}
// A escolha fica também na memória: sem localStorage gravável (aba anônima do Safari antigo), vale até recarregar
let themeChoice = sanitizeThemeChoice(storageGet(THEME_CHOICE_KEY));

/** Grava no <html> o data-tema de agora (escolha do aparelho, ou o do PC pelo relógio do aparelho), só se mudou. */
function applyTema() {
    const now = new Date();
    const t = pickTheme(now.getHours() * 60 + now.getMinutes(), themeChoice ? { tema: themeChoice } : deckConfig);
    const root = document.documentElement;
    if (root.getAttribute('data-tema') !== t) {
        root.setAttribute('data-tema', t);
        redrawFaceContexts();
    }
    applyWall();
}

// Papel de parede por face. O style.css troca o papel pelo data-papel do <html> (e o tema pelo data-tema); aqui ficam a cor da
// barra (<meta name="theme-color">), que é a do topo de cada papel, e o papel de cada face. Tabela da prévia (NOTES, "Papéis de
// parede"): o Perfil usa o papel da Mesa (índigo); o liso é a cor chapada dele; a madrugada é chapada #0a0000 em todos.
const WALL_THEME_COLOR = {
    perfil: { noite: '#161c52', dia: '#9fb6e6', madrugada: '#0a0000' },
    indigo: { noite: '#161c52', dia: '#9fb6e6', madrugada: '#0a0000' },
    petroleo: { noite: '#0b3340', dia: '#98cfc6', madrugada: '#0a0000' },
    capa: { noite: '#22355f', dia: '#ecc3ad', madrugada: '#0a0000' },
    liso: { noite: '#1a1f5a', dia: '#b7b4e4', madrugada: '#0a0000' }
};
const WALL_FACE_FUNDOS = ['indigo', 'petroleo', 'capa', 'liso'];                    // o `papel.fundo` que o servidor manda
const WALL_FACE_DEFAULT = { mesa: 'indigo', tocando: 'capa', sistema: 'petroleo' }; // o papel da face sem `papel` (ou inválido)
const themeColorMeta = document.querySelector('meta[name="theme-color"]');

/** O papel da secção à mostra: o `papel.fundo` da face (inválido ou ausente: o da face), ou 'perfil'. */
function wallOf(cur) {
    if (cur.tipo !== 'face') return 'perfil';
    const entry = faceDocs[cur.id];
    const papel = entry && entry.msg && entry.msg.papel;
    const fundo = papel && typeof papel === 'object' ? papel.fundo : null;
    return WALL_FACE_FUNDOS.indexOf(fundo) >= 0 ? fundo : WALL_FACE_DEFAULT[cur.id];
}

/**
 * Grava no <html> o data-papel da secção à mostra e põe no <meta theme-color> a cor do topo do papel no tema de agora. Só
 * escreve o que mudou (o deslize dentro da mesma secção, o relógio do tema e a loadFace fresca não escrevem nada). Vale na
 * noite, no dia e na madrugada; sem o <meta> só o papel muda.
 */
function applyWall() {
    const root = document.documentElement;
    const papel = wallOf(locate(sections()).cur);
    if (root.getAttribute('data-papel') !== papel) root.setAttribute('data-papel', papel);
    if (!themeColorMeta) return;
    const tema = root.getAttribute('data-tema');
    const cores = WALL_THEME_COLOR[papel];
    const cor = cores[THEMES.indexOf(tema) >= 0 ? tema : 'noite'];
    if (themeColorMeta.getAttribute('content') !== cor) themeColorMeta.setAttribute('content', cor);
}

/** O tema escolhe as partes do Contexto (a Mesa calma some de madrugada): refaz os Contextos já desenhados, cada um no seu nó. */
function redrawFaceContexts() {
    for (const id of FACE_IDS) {
        const entry = faceDocs[id];
        if (!entry) continue;
        for (const [uid, el] of entry.nodes) if (el.getAttribute('data-tipo') === 'contexto') updateFaceBlock(id, uid);
    }
}

/** Acende na folha a escolha de tema deste aparelho ("Igual ao PC" sem escolha). */
function renderThemeChoice() {
    const choice = themeChoice || 'pc';
    for (const b of themeSeg.querySelectorAll('button')) {
        b.setAttribute('aria-pressed', b.dataset.temaValue === choice ? 'true' : 'false');
    }
}

function applyFontSize(size) {
    fontEpoch++;
    const s = (size === 's' || size === 'l') ? size : 'm';
    if (s === 'm') document.documentElement.removeAttribute('data-font');
    else document.documentElement.setAttribute('data-font', s);
    for (const b of fontSeg.querySelectorAll('button')) {
        b.setAttribute('aria-pressed', b.dataset.fontValue === s ? 'true' : 'false');
    }
}

// "Igual ao PC" apaga a escolha; Dia, Noite e Madrugada fixam o tema só neste aparelho
themeSeg.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tema-value]');
    if (!btn) return;
    themeChoice = sanitizeThemeChoice(btn.dataset.temaValue);
    if (themeChoice) storageSet(THEME_CHOICE_KEY, themeChoice);
    else storageRemove(THEME_CHOICE_KEY);
    renderThemeChoice();
    applyTema();
});

fontSeg.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-font-value]');
    if (!btn) return;
    applyFontSize(btn.dataset.fontValue);
    storageSet(FONT_KEY, btn.dataset.fontValue);
});

// ----------------------------------------------------
// MANTER A TELA ACESA
// Wake Lock API quando existir (Chrome 84+); senão NoSleep.js (vídeo mudo em loop, invisível),
// que é o que funciona no Chrome 81 do tablet. O vídeo é silenciado de propósito: vídeo mudo
// pode tocar sem gesto do usuário, então a tela fica presa já ao abrir a página (e depois de
// um reload). Se o navegador recusar mesmo assim, o fim do próximo toque tenta de novo — no
// toque, só touchend/pointerup/click contam como ativação do usuário (touchstart não conta).
// ----------------------------------------------------
const AWAKE_KEY = 'matdeck-awake';
const AWAKE_WATCHDOG_MS = 20000;
// iOS < 10 (iPad 2): sem vídeo, o NoSleep "segura" a tela navegando para a própria página a cada 15 s e chamando
// window.stop() logo depois: a tela inteira pisca, requisições em andamento são interrompidas e a conexão pode cair.
// Nesses aparelhos o deck não usa o truque; a tela fica acesa pelo sistema (Bloqueio Automático: Nunca).
const AWAKE_BY_SYSTEM = isOldIOS(navigator.userAgent);
// A prévia do gerenciador não prende a tela acesa (typeof: o deck-awake.test.js recorta este trecho sem o PREVIEW)
let awakeWanted = !(typeof PREVIEW !== 'undefined' && PREVIEW) && storageGet(AWAKE_KEY) !== 'off';
let wakeLock = null;
let noSleep = null;
let awakeActive = false;

// Mesma detecção de "iOS antigo" do NoSleep.js (vendor/nosleep.min.js)
function isOldIOS(ua) {
    const m = /CPU.*OS ([0-9_]{3,4})[0-9_]{0,1}|(CPU like).*AppleWebKit.*Mobile/i.exec(ua || '') || [0, ''];
    return parseFloat(String(m[1]).replace('undefined', '3_2').replace('_', '.').replace('_', '')) < 10;
}

function noSleepVideoPlaying() {
    const v = noSleep && noSleep.noSleepVideo;
    return !!v && !v.paused && !v.ended && v.readyState > 0;
}

function awakeHeld() {
    return !!wakeLock || noSleepVideoPlaying();
}

function setAwakeActive(on) {
    awakeActive = !!on;
    if (!awakeStatus) return;
    if (AWAKE_BY_SYSTEM) awakeStatus.textContent = 'Neste iPad a tela fica acesa pelo sistema: Ajustes › Tela e Brilho › Bloqueio Automático › Nunca.';
    else if (!awakeWanted) awakeStatus.textContent = '';
    else awakeStatus.textContent = awakeActive ? 'Ativo: a tela não escurece.' : 'Aguardando um toque na tela para ativar…';
}

async function enableAwake() {
    if (AWAKE_BY_SYSTEM || !awakeWanted || document.visibilityState !== 'visible') return false;
    if ('wakeLock' in navigator && navigator.wakeLock && typeof navigator.wakeLock.request === 'function') {
        try {
            if (!wakeLock) {
                wakeLock = await navigator.wakeLock.request('screen');
                wakeLock.addEventListener('release', () => { wakeLock = null; setAwakeActive(awakeHeld()); });
            }
            setAwakeActive(true);
            return true;
        } catch (e) { /* cai no NoSleep */ }
    }
    if (typeof NoSleep !== 'function') { setAwakeActive(false); return false; }
    try {
        if (!noSleep) {
            noSleep = new NoSleep();
            const v = noSleep.noSleepVideo;
            if (v) {
                v.muted = true;
                v.setAttribute('muted', '');
                v.setAttribute('loop', '');
                v.addEventListener('pause', () => setAwakeActive(awakeHeld()));
                v.addEventListener('playing', () => setAwakeActive(true));
            }
        }
        if (!noSleepVideoPlaying()) await noSleep.enable();
        setAwakeActive(noSleep.noSleepVideo ? noSleepVideoPlaying() : !!noSleep.isEnabled);
    } catch (e) {
        // Normalmente NotAllowedError (sem gesto do usuário): o próximo toque tenta de novo
        setAwakeActive(false);
    }
    return awakeActive;
}

function disableAwake() {
    if (wakeLock) { try { wakeLock.release(); } catch (e) { /* ignore */ } wakeLock = null; }
    if (noSleep) { try { noSleep.disable(); } catch (e) { /* ignore */ } }
    setAwakeActive(false);
}

function applyAwakeUI() {
    setHidden(awakeSeg, AWAKE_BY_SYSTEM);
    for (const b of awakeSeg.querySelectorAll('[data-awake-value]')) {
        b.setAttribute('aria-pressed', (b.dataset.awakeValue === 'on') === awakeWanted ? 'true' : 'false');
    }
    setAwakeActive(awakeActive);
}

// Se o navegador recusou tocar sem gesto, qualquer gesto que conte como ativação tenta de novo
function armAwakeOnGesture() {
    const retry = () => { if (awakeWanted && !awakeHeld()) enableAwake(); };
    for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) {
        document.addEventListener(ev, retry, { passive: true });
    }
}

// Ao voltar para a aba, o Wake Lock é liberado pelo navegador (e o vídeo pode ter pausado): pede de novo
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && awakeWanted) enableAwake();
});

// Vigia: se o vídeo parou (fim da faixa, pausa pelo sistema, reload) tenta retomar sem precisar de toque
setInterval(() => {
    if (awakeWanted && document.visibilityState === 'visible' && !awakeHeld()) enableAwake();
}, AWAKE_WATCHDOG_MS);

const awakeSeg = $('awake-seg');
const awakeStatus = $('awake-status');
awakeSeg.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-awake-value]');
    if (!btn) return;
    awakeWanted = btn.dataset.awakeValue === 'on';
    storageSet(AWAKE_KEY, awakeWanted ? 'on' : 'off');
    applyAwakeUI();
    if (awakeWanted) enableAwake(); else disableAwake();
    toast(awakeWanted ? 'A tela vai ficar acesa enquanto o deck estiver aberto.' : 'O tablet volta a apagar a tela normalmente.', { type: 'info', duration: 2500 });
});
applyAwakeUI();
armAwakeOnGesture();
if (awakeWanted) enableAwake();

// ----------------------------------------------------
// TELA CHEIA (botão na folha de opções)
// ----------------------------------------------------
// Tela cheia com e sem prefixo: iPadOS 12+ só tem webkitRequestFullscreen (sem promise); iOS 9 não tem nada
function fsElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function fsSupported() {
    const el = document.documentElement;
    return typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function';
}

function requestFs() {
    const el = document.documentElement;
    if (typeof el.requestFullscreen === 'function') return el.requestFullscreen();
    try { el.webkitRequestFullscreen(); return Promise.resolve(); } catch (e) { return Promise.reject(e); }
}

function exitFs() {
    if (typeof document.exitFullscreen === 'function') return document.exitFullscreen().catch(() => {});
    try { if (typeof document.webkitExitFullscreen === 'function') document.webkitExitFullscreen(); } catch (e) { /* ignore */ }
    return Promise.resolve();
}

function refreshFullscreenLabel() {
    const supported = fsSupported();
    btnFullscreen.hidden = !supported;        // sem API (iOS 9) o botão some em vez de não fazer nada
    const on = !!fsElement();
    btnFullscreenLabel.textContent = on ? 'Sair da tela cheia' : 'Tela cheia';
    document.body.classList.toggle('is-fullscreen', on);
}

// Orientação livre (manifest "orientation": "any"): o deck se adapta pelo motor de layout em pé e deitado.
// Áreas seguras (entalhe, barra de status, cantos arredondados), com viewport-fit=cover: o #safe-probe recebe no CSS o
// padding de env()/constant(), e aqui se lê o valor computado. O Safari 9 (iPad 2) não tem nenhum dos dois e fica com 0;
// aberto pela Tela de Início, a barra de status (20 px, black-translucent) fica por cima da página, então sem env() e
// com o topo 0 o topo vale 20. Com env(), topo 0 é legítimo (celular deitado). Mesma regra do medirJanela da prévia 2.
function readSafeInsets() {
    const px = (v) => { const n = parseFloat(v); return isFinite(n) && n > 0 ? Math.round(n) : 0; };
    const out = { t: 0, r: 0, b: 0, l: 0 };
    try {
        const probe = $('safe-probe');
        const cs = probe && typeof window.getComputedStyle === 'function' ? window.getComputedStyle(probe) : null;
        if (cs) { out.t = px(cs.paddingTop); out.r = px(cs.paddingRight); out.b = px(cs.paddingBottom); out.l = px(cs.paddingLeft); }
    } catch (e) { /* sem sonda: sem áreas seguras */ }
    if (navigator.standalone === true && !out.t && !safeAreaEnvSupported()) out.t = 20;
    return out;
}

function safeAreaEnvSupported() {
    try {
        return !!(window.CSS && typeof CSS.supports === 'function' &&
            (CSS.supports('padding-top', 'env(safe-area-inset-top)') || CSS.supports('padding-top', 'constant(safe-area-inset-top)')));
    } catch (e) { return false; }
}

function unlockOrientation() {
    const so = screen.orientation;
    if (so && typeof so.unlock === 'function') { try { so.unlock(); } catch (e) { /* ignore */ } }
}

function toggleFullscreen() {
    if (!fsSupported()) {
        toast('Tela cheia não disponível neste navegador.', { type: 'warning' });
        return;
    }
    if (!fsElement()) {
        requestFs()
            .catch(() => toast('Tela cheia não disponível neste navegador.', { type: 'warning' }));
    } else {
        unlockOrientation();
        exitFs();
    }
}

btnFullscreen.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', refreshFullscreenLabel);
document.addEventListener('webkitfullscreenchange', refreshFullscreenLabel);

// ----------------------------------------------------
// POLL DE STATUS (endereço do servidor + HUD de reserva)
// ----------------------------------------------------
async function pollStatus() {
    const sentAt = Date.now();
    const res = await apiFetch('/api/status');
    const data = res.ok ? res.data : null;
    // Socket que abriu ou recebeu mensagem depois que o pedido saiu está vivo: a falha foi do caminho HTTP, não do
    // servidor. No iPad 2 (sem AbortController) os pedidos presos enquanto o PC dormia continuam ocupando as conexões
    // do navegador depois do prazo; o /api/status novo espera na fila até vencer e derrubaria o socket recém-aberto
    const socketAlive = lastWsMessageAt > sentAt;
    statusFailures = (data || socketAlive) ? 0 : statusFailures + 1;
    const verdict = connectionVerdict({
        state: connectionState,
        statusOk: !!data,
        failures: statusFailures,
        wsStamp: lastWsStatsStamp,
        httpStamp: data && data.hardware ? data.hardware.timestamp : 0,
        silentMs: Date.now() - lastWsMessageAt,
        connectingMs: wsAttemptAt ? Date.now() - wsAttemptAt : 0,
        busy: sessionBusy || pairingShown || !!wsReconnectTimer
    });
    if (verdict === 'reconnect') { dropDeadSocket(); return; }
    if (verdict === 'resume') startSession();
    if (!data) return;
    if (data.ip) {
        serverAddress = `${data.ip}:${data.port}`;
        renderConnectionUI();
    }
    if (data.profile && data.profile !== currentProfile) {
        currentProfile = data.profile;
        renderConnectionUI();
    }
    if (data.hardware && !hardwareHud.hasAttribute('hidden')) updateHardwareHud(data.hardware);
}

// ----------------------------------------------------
// SESSÃO E EMPARELHAMENTO POR PIN
// O próprio PC entra direto; um aparelho da rede precisa digitar o PIN que o gerenciador mostra.
// O token fica em cookie HttpOnly gravado pelo servidor; aqui só decidimos entre deck e tela de PIN.
// ----------------------------------------------------
let statusTimer = null;
let pairSession = null;
let pairTimer = null;
let sessionBusy = false;    // /api/session em andamento: quem chamar de novo (vigia, primeiro plano) espera por ele
let pairingShown = false;   // tela de PIN aberta: nada retoma a sessão por conta própria (pediria outro PIN)

async function startSession() {
    if (wsReconnectTimer) { clearTimeout(wsReconnectTimer); wsReconnectTimer = null; }
    if (sessionBusy) return;
    sessionBusy = true;
    try {
        const res = await apiFetch('/api/session');
        if (res.ok && res.data && res.data.role === 'guest') { showPairing(); return; }
        // Confiável, emparelhado ou servidor fora do ar (o WebSocket cuida de reconectar)
        hidePairing();
        initWebSocket();
        pollStatus();
        if (!statusTimer) statusTimer = setInterval(pollStatus, 5000);
    } finally {
        sessionBusy = false;
    }
}

/** Voltando ao primeiro plano (tela acesa de novo, outra aba, outro app): confere a conexão já, sem esperar o ciclo. */
function checkConnectionNow() {
    if (PREVIEW) return;
    if (document.visibilityState === 'hidden' || pairingShown) return;
    if (connectionState === 'connected') { pollStatus(); return; }
    if (!sessionBusy && !(ws && ws.readyState === 0)) startSession();
}

function setPairStatus(text, kind) {
    pairStatus.textContent = text || '';
    pairStatus.className = 'pair-status' + (kind ? ' is-' + kind : '');
}

function showPairing() {
    if (statusTimer) { clearInterval(statusTimer); statusTimer = null; }
    if (typeof offlineUiTimer !== 'undefined' && offlineUiTimer) { clearTimeout(offlineUiTimer); offlineUiTimer = null; }
    pairingShown = true;
    document.body.classList.add('is-offline');
    setHidden(deckOverlayMain, true);
    setHidden(pairCard, false);
    setHidden(deckOverlay, false);
    gridEl.setAttribute('aria-busy', 'true');
    pairPin.value = '';
    pairStart();
}

function hidePairing() {
    if (pairTimer) { clearTimeout(pairTimer); pairTimer = null; }
    pairingShown = false;
    pairSession = null;
    setHidden(pairCard, true);
    setHidden(deckOverlayMain, false);
}

function pairRetryIn(ms) {
    if (pairTimer) clearTimeout(pairTimer);
    pairTimer = setTimeout(pairStart, Math.max(1000, ms));
}

/** Pede um PIN novo ao servidor; ele aparece no gerenciador. Renova sozinho quando vence. */
async function pairStart() {
    if (pairTimer) { clearTimeout(pairTimer); pairTimer = null; }
    pairSession = null;
    pairSubmit.disabled = true;
    setPairStatus('Pedindo um PIN ao computador…');
    const res = await apiFetch('/api/pair/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const d = res.data || {};
    if (res.ok && d.id) {
        pairSession = d.id;
        pairSubmit.disabled = false;
        setPairStatus('O PIN está no gerenciador do computador. Vale por ' + Math.round((d.ttlMs || 120000) / 60000) + ' min.');
        pairRetryIn((d.ttlMs || 120000) + 500);
        try { pairPin.focus(); } catch (e) { /* ignore */ }
        return;
    }
    if (res.status === 429) {
        const wait = d.retryAfterMs || 30000;
        setPairStatus('Muitas tentativas. Um PIN novo em ' + Math.ceil(wait / 1000) + ' s.', 'error');
        pairRetryIn(wait + 300);
        return;
    }
    if (res.status === 400) {
        // Este aparelho já tem acesso (cookie chegou por outra aba, por exemplo): entra direto
        hidePairing();
        startSession();
        return;
    }
    setPairStatus(res.status ? (d.error || 'O computador recusou o pedido. Tentando de novo…') : 'Sem resposta do computador. Tentando de novo…', 'error');
    pairRetryIn(3000);
}

async function pairVerify(e) {
    if (e && e.preventDefault) e.preventDefault();
    const pin = String(pairPin.value || '').replace(/\D/g, '');
    if (pin.length !== 4) { setPairStatus('Digite os 4 dígitos do PIN.', 'error'); return; }
    if (!pairSession) { pairStart(); return; }
    pairSubmit.disabled = true;
    setPairStatus('Conferindo…');
    const res = await apiFetch('/api/pair/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: pairSession, pin }) });
    const d = res.data || {};
    if (res.ok && d.success) {
        if (pairTimer) { clearTimeout(pairTimer); pairTimer = null; }
        setPairStatus('Conectado! Carregando o deck…', 'ok');
        setTimeout(() => location.reload(), 400); // o cookie já veio na resposta; recarrega limpo
        return;
    }
    pairPin.value = '';
    if (res.status === 401) {
        setPairStatus('PIN incorreto. ' + (d.attemptsLeft || 0) + ' tentativa(s) restante(s).', 'error');
        pairSubmit.disabled = false;
        try { pairPin.focus(); } catch (e2) { /* ignore */ }
    } else if (res.status === 410) {
        setPairStatus('Esse PIN venceu. Pedindo um novo…', 'error');
        pairRetryIn(600);
    } else if (res.status === 429) {
        const wait = d.retryAfterMs || 30000;
        setPairStatus('Muitas tentativas. Um PIN novo em ' + Math.ceil(wait / 1000) + ' s.', 'error');
        pairRetryIn(wait + 300);
    } else if (res.status === 400) {
        // "Não precisa de PIN": este aparelho já tem acesso; revalida a sessão e entra
        hidePairing();
        startSession();
    } else {
        setPairStatus(d.error || 'Não foi possível conferir o PIN. Tente de novo.', 'error');
        pairSubmit.disabled = false;
    }
}

pairForm.addEventListener('submit', pairVerify);
pairPin.addEventListener('input', () => {
    // Quatro dígitos digitados: confere sem precisar tocar em Conectar
    if (!pairSubmit.disabled && String(pairPin.value || '').replace(/\D/g, '').length === 4) pairVerify();
});

// ----------------------------------------------------
// BOOT
// ----------------------------------------------------
renderSkeletonGrid();
renderThemeChoice();
applyTema();
// O tema vira pelo relógio: confere a cada minuto e na volta do segundo plano (o navegador segura os temporizadores)
setInterval(applyTema, THEME_TICK_MS);
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') applyTema(); });
// A hora das faces também: o navegador segura o temporizador do minuto, e a volta mostra a hora de agora e realinha a virada
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && faceClockTimer !== null) tickFaceClock(); });
applyFontSize(storageGet(FONT_KEY) || 'm');
refreshFullscreenLabel();

// Altura real da janela (navegadores móveis mudam innerHeight com a barra de endereço). Sem CSS Grid as
// teclas são posicionadas por % dessa altura, então um valor absurdo (o Safari 9 do iPad entrega innerHeight
// quase zero ao acordar, sem resize depois) achataria a grade em barras no topo: é ignorado e retentado.
const VIEWPORT_RETRY_MS = 500;
let viewportRetryTimer = null;
let viewportApplied = 0;

/**
 * Maior entre innerHeight e clientHeight; null se ficar abaixo de 40% do menor lado da tela (ou 200 px).
 * Na prévia o `screen` é o monitor do gerenciador, não o aparelho que o frame simula: vale só o piso fixo de 200 px
 * (typeof: o deck-viewport.test.js recorta esta função num contexto sem o PREVIEW).
 */
function pickViewportHeight(win, scr) {
    const vals = [win && win.innerHeight, win && win.document && win.document.documentElement && win.document.documentElement.clientHeight];
    let h = 0;
    for (let i = 0; i < vals.length; i++) { const v = Number(vals[i]); if (isFinite(v) && v > h) h = v; }
    if (typeof PREVIEW !== 'undefined' && PREVIEW) scr = null;
    const side = scr && isFinite(Number(scr.width)) && isFinite(Number(scr.height)) ? Math.min(Number(scr.width), Number(scr.height)) : 0;
    const floor = side > 0 ? side * 0.4 : 200;
    return h >= floor ? Math.round(h) : null;
}

function syncViewportHeight() {
    try {
        const h = pickViewportHeight(window, typeof screen !== 'undefined' ? screen : null);
        if (h === null) {
            if (!viewportRetryTimer) viewportRetryTimer = setTimeout(function () { viewportRetryTimer = null; syncViewportHeight(); }, VIEWPORT_RETRY_MS);
            return;
        }
        if (h === viewportApplied) return;
        viewportApplied = h;
        document.documentElement.style.setProperty('--app-h', h + 'px');
    } catch (e) {}
}
syncViewportHeight();
window.addEventListener('resize', syncViewportHeight);
window.addEventListener('resize', function () { fontEpoch++; });
window.addEventListener('orientationchange', function () { setTimeout(syncViewportHeight, 300); });
// Voltando do segundo plano (tela apagada, outro app): o iOS pode não disparar resize, e o valor certo
// chega com atraso; confere já, logo depois e num vigia barato
window.addEventListener('pageshow', function () { syncViewportHeight(); setTimeout(syncViewportHeight, 300); });
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { syncViewportHeight(); setTimeout(syncViewportHeight, 300); } });
setInterval(syncViewportHeight, 2000);
// Teclas pelo motor: refaz o layout nos mesmos momentos (depois do --app-h, que muda a altura do palco) e num vigia
// barato. O palco achatado não substitui o layout bom dos nós (relayout); fica o último e o vigia tenta de novo.
window.addEventListener('resize', requestRelayout);
window.addEventListener('orientationchange', function () { setTimeout(requestRelayout, 300); });
window.addEventListener('pageshow', requestRelayout);
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') requestRelayout(); });
// De volta do segundo plano, o servidor pode ter perdido a página (reconexão, outro aparelho): reenvia a de agora, mesmo sem mudança
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') settle(true); });
setInterval(requestRelayout, 2000);

// Vigia da tela "achatada" (iPad 2): se as teclas estão desenhadas mas uma delas tem altura ínfima numa janela normal,
// o layout quebrou; duas leituras seguidas assim recarregam a página (no máximo uma vez por minuto)
const LAYOUT_STRIKES = 2;
const LAYOUT_RELOAD_COOLDOWN_MS = 60000;
let layoutStrikes = 0;
/** Tecla desenhada com menos de 24 px de altura numa janela de pelo menos 300 px: layout quebrado. */
function layoutLooksBroken(key, win) {
    if (!key || !win) return false;
    const h = Number(key.offsetHeight);
    const wh = Number(win.innerHeight);
    return isFinite(h) && isFinite(wh) && wh >= 300 && h > 0 && h < 24;
}
function checkLayoutHealth() {
    // typeof: o deck-network.test.js recorta esta função num contexto sem o PREVIEW
    if (typeof PREVIEW !== 'undefined' && PREVIEW) return;
    try {
        if (document.visibilityState === 'hidden') return;
        // Só com o deck conectado: offline, a recarga cairia na página de erro do navegador e o deck não voltaria sozinho
        if (connectionState !== 'connected') { layoutStrikes = 0; return; }
        const key = gridEl.querySelector('.deck-key:not([hidden])');   // as ocultas (vazias no celular) medem 0
        if (!layoutLooksBroken(key, window)) { layoutStrikes = 0; return; }
        layoutStrikes += 1;
        if (layoutStrikes < LAYOUT_STRIKES) return;
        layoutStrikes = 0;
        const last = Number(sessionStorage.getItem('matdeck-layout-reload-at')) || 0;
        if (Date.now() - last < LAYOUT_RELOAD_COOLDOWN_MS) return;
        // Sem gravar a hora (navegação privada do Safari antigo), o intervalo mínimo não valeria: não recarrega
        reloadWhenServerUp(() => {
            const at = String(Date.now());
            try { sessionStorage.setItem('matdeck-layout-reload-at', at); } catch (e) { return false; }
            return sessionStorage.getItem('matdeck-layout-reload-at') === at;
        });
    } catch (e) { /* ignore */ }
}
setInterval(checkLayoutHealth, 3000);

// Recargas intencionais (periódica, versão nova, vigia) conferem o servidor antes: com ele fora, o navegador trocaria
// o deck pela página de erro e nada mais o traria de volta
const RELOAD_CHECK_MS = 3000;
/** Recarrega se o /api/status responder no prazo; `beforeReload` (opcional) grava a marca anti-laço e veta com false. */
async function reloadWhenServerUp(beforeReload) {
    if (typeof PREVIEW !== 'undefined' && PREVIEW) return false; // a prévia nunca recarrega nem consulta o servidor
    const res = await apiFetch('/api/status', undefined, RELOAD_CHECK_MS);
    if (!res.ok) return false;
    if (beforeReload && beforeReload() === false) return false;
    location.reload();
    return true;
}

window.addEventListener('pageshow', checkConnectionNow);
document.addEventListener('visibilitychange', checkConnectionNow);

// ----------------------------------------------------
// MODO PRÉVIA (canvas do gerenciador): o gerenciador manda o que o servidor mandaria ao deck, a página, as áreas seguras
// e o pedido de relayout; o deck devolve o layout que o motor calculou. Mesma origem, e só a janela-pai é ouvida.
// ----------------------------------------------------
// Do servidor, a prévia só aceita o que desenha. reload, notify, layoutDump e o resto são do deck de verdade
const PREVIEW_EVENTS = ['loadProfile', 'loadFace', 'updateKey', 'hardwareStats', 'profileList', 'deckConfig'];

/**
 * Resumo do layout da secção à mostra para o gerenciador: só números e textos (sem os blocos do documento, o `src`). Com uma face
 * à mostra (a página { tipo: 'face', id }), é o layout dela e `porId` é por uid; senão, o do Perfil. `tipo` e `id` dizem de quem é,
 * para a camada de alvos só se alinhar com o documento que está sendo editado.
 */
function previewLayout() {
    if (!lastLayout) return null;
    const cur = locate(sections()).cur;
    const face = cur.tipo === 'face' && faceLayouts[cur.id] ? faceLayouts[cur.id] : null;
    const res = face || lastLayout.res;
    const g = res.grade;
    const safe = lastLayout.vp.safe;
    const porId = {};
    for (const id of Object.keys(res.porId)) {
        const b = res.porId[id];
        porId[id] = { c: b.c, r: b.r, w: b.w, h: b.h, x: b.x, y: b.y, larg: b.larg, alt: b.alt, pagina: b.pagina };
    }
    return {
        tipo: face ? 'face' : 'perfil',
        id: face ? cur.id : currentProfile,
        classe: res.classe,
        vp: { w: lastLayout.vp.w, h: lastLayout.vp.h, safe: { t: safe.t, r: safe.r, b: safe.b, l: safe.l } },
        grade: { cols: g.cols, rows: g.rows, cw: g.cw, ch: g.ch, gap: g.gap, ox: g.ox, oy: g.oy },
        paginas: res.paginas.map((p) => ({ alvos: p.alvos, blocos: p.blocos.map((b) => b.id) })),
        porId,
        avisos: res.avisos.map(String)
    };
}

function postPreview(type, extra) {
    try { window.parent.postMessage(Object.assign({ matdeckPreview: 1, type }, extra), location.origin); } catch (e) { /* sem pai: ninguém a avisar */ }
}

/** [topo, direita, baixo, esquerda] em px inteiros; o que não for número positivo vira 0. Sem lista, null (ignora). */
function previewSafeInsets(list) {
    if (!Array.isArray(list)) return null;
    const px = (v) => { const n = Number(v); return isFinite(n) && n > 0 ? Math.round(n) : 0; };
    return { t: px(list[0]), r: px(list[1]), b: px(list[2]), l: px(list[3]) };
}

function onPreviewMessage(ev) {
    // Origem e fonte: só a janela-pai desta mesma origem manda no deck da prévia
    if (!ev || ev.origin !== location.origin || ev.source !== window.parent) return;
    const data = ev.data;
    if (!data || typeof data !== 'object' || data.matdeckPreview !== 1) return;
    switch (data.type) {
        case 'server':
            if (data.msg && typeof data.msg === 'object' && PREVIEW_EVENTS.indexOf(data.msg.event) >= 0) handleServerMessage(data.msg);
            break;
        case 'page':
            // { tipo: 'face', id, n } põe uma face carregada à mostra; sem tipo (ou perfil), a página n do Perfil. O layout devolvido é o do que ficou à mostra
            if (data.tipo === 'face') { if (typeof data.id !== 'string' || !goTo('face', data.id, data.n)) break; }
            else showPage(data.n);
            if (previewReady) postPreview('layout', previewLayout());
            break;
        case 'safe': {
            const safe = previewSafeInsets(data.safe);
            if (safe) { previewSafe = safe; requestRelayout(); }
            break;
        }
        case 'relayout':
            relayout(true);
            break;
        case 'adjust':
            // O ajuste por classe da face em edição: objeto troca o valor que o motor das faces usa, null volta ao da loadFace; o resto é ignorado
            if (data.ajustes === null || (data.ajustes && typeof data.ajustes === 'object' && !Array.isArray(data.ajustes))) {
                previewAdjust = data.ajustes;
                requestRelayout();
            }
            break;
        default:
            break;
    }
}

function startPreview() {
    // Sem servidor a prévia não tem o que esperar: nada de véu de "sem conexão"
    everConnected = true;
    setConnectionState('connected');
    window.addEventListener('message', onPreviewMessage);
    previewReady = true;
    postPreview('ready', {});
}

if (PREVIEW) startPreview(); else startSession();
window.MATDECK_APP_BOOTED = true; // o carregador do index.html acusa se a inicialização parou antes daqui
