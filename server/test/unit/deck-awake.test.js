// "Manter tela acesa" no deck. No iOS < 10 (iPad 2) o NoSleep.js não tem vídeo e "segura" a tela navegando para a
// própria página a cada 15 s, com window.stop() logo depois: a tela inteira pisca, requisições em andamento são
// interrompidas e a conexão pode cair. Nesses aparelhos o deck não usa o truque e orienta a manter a tela acesa pelo
// sistema (Bloqueio Automático: Nunca). Nos demais o caminho do vídeo mudo continua igual.
// Roda o vendor/nosleep.min.js REAL e o trecho REAL do app.js num vm com relógio virtual. Uso: node deck-awake.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const web = path.join(__dirname, '..', '..', 'web');
const nosleepSrc = fs.readFileSync(path.join(web, 'vendor', 'nosleep.min.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(web, 'app.js'), 'utf8');
const from = appSrc.indexOf('// MANTER A TELA ACESA');
const to = appSrc.indexOf('// TELA CHEIA');
if (from < 0 || to < 0) { console.log('FAIL marcadores do trecho "manter a tela acesa" não encontrados no app.js'); process.exit(1); }
const awakeSrc = appSrc.slice(from, to);

const UA = {
    ipadSafari9: 'Mozilla/5.0 (iPad; CPU OS 9_3_5 like Mac OS X) AppleWebKit/601.1.46 (KHTML, like Gecko) Version/9.0 Mobile/13G36 Safari/601.1',
    ipadChrome63: 'Mozilla/5.0 (iPad; CPU OS 9_3_5 like Mac OS X) AppleWebKit/601.1.46 (KHTML, like Gecko) CriOS/63.0.3239.73 Mobile/13G36 Safari/601.1.46',
    iphone17: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1',
    android81: 'Mozilla/5.0 (Linux; Android 10; SM-T510) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/81.0.4044.138 Safari/537.36'
};

async function simulate(ua, { seconds = 300, touchesEvery = 0, stored = null } = {}) {
    let now = 0, seq = 0;
    const timers = new Map();
    const add = (fn, ms, repeat) => { const id = ++seq; timers.set(id, { fn, at: now + Math.max(0, Number(ms) || 0), every: repeat ? Math.max(1, Number(ms) || 0) : 0, id }); return id; };
    const del = (id) => { timers.delete(id); };
    const log = { hrefSets: 0, stops: 0, enable: 0, videoPlays: 0 };
    const listeners = {};
    const fakeVideo = () => ({ paused: true, ended: false, readyState: 0, muted: false, _l: {}, setAttribute() {}, appendChild() {}, addEventListener(t, f) { (this._l[t] = this._l[t] || []).push(f); },
        play() { log.videoPlays++; this.paused = false; this.readyState = 4; (this._l.playing || []).forEach((f) => f()); return Promise.resolve(); }, pause() { this.paused = true; } });
    const els = {};
    const fakeEl = (id) => (els[id] = els[id] || { id, textContent: '', dataset: {}, attrs: {}, setAttribute(k, v) { this.attrs[k] = String(v); }, removeAttribute(k) { delete this.attrs[k]; }, addEventListener() {}, querySelectorAll() { return []; } });
    const document = { hidden: false, visibilityState: 'visible', addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); }, createElement(tag) { return tag === 'video' ? fakeVideo() : fakeEl('x' + (++seq)); } };
    const sandbox = {
        console: { log() {}, warn() {}, error() {} }, navigator: { userAgent: ua }, document, Promise,
        setTimeout: (fn, ms) => add(fn, ms, false), clearTimeout: del, setInterval: (fn, ms) => add(fn, ms, true), clearInterval: del,
        $: (id) => fakeEl(id), storageGet: () => stored, storageSet() {}, toast() {},
        setHidden: (el, hidden) => { if (!el) return; if (hidden) el.setAttribute('hidden', ''); else el.removeAttribute('hidden'); }
    };
    sandbox.window = sandbox;
    sandbox.location = {};
    Object.defineProperty(sandbox.location, 'href', { get: () => 'http://192.168.0.50:8888/', set: () => { log.hrefSets++; } });
    sandbox.stop = () => { log.stops++; };
    vm.createContext(sandbox);
    vm.runInContext(nosleepSrc, sandbox, { filename: 'nosleep.min.js' });
    vm.runInContext('(function () { var e = NoSleep.prototype.enable; NoSleep.prototype.enable = function () { __log.enable++; return e.apply(this, arguments); }; })();', Object.assign(sandbox, { __log: log }));
    vm.runInContext(awakeSrc, sandbox, { filename: 'app.js#awake' });
    const end = seconds * 1000;
    const touches = touchesEvery ? Array.from({ length: Math.floor(seconds / touchesEvery) }, (_, i) => (i + 1) * touchesEvery * 1000) : [];
    await null; await null;
    for (;;) {
        let next = null;
        for (const t of timers.values()) if (!next || t.at < next.at || (t.at === next.at && t.id < next.id)) next = t;
        const nextTouch = touches.length ? touches[0] : Infinity;
        if ((!next || next.at > end) && nextTouch > end) break;
        if (nextTouch <= (next ? next.at : Infinity)) {
            now = touches.shift();
            for (const ev of ['pointerup', 'touchend', 'click']) (listeners[ev] || []).forEach((f) => f({}));
        } else {
            now = next.at;
            if (next.every) next.at = now + next.every; else timers.delete(next.id);
            next.fn();
        }
        for (let i = 0; i < 6; i++) await null;
    }
    return { log, seg: els['awake-seg'], status: els['awake-status'] };
}

(async () => {
    const idle = await simulate(UA.ipadSafari9);
    check('iPad 2 (Safari 9), 5 min parado: nenhuma navegação para a própria página', idle.log.hrefSets === 0 && idle.log.stops === 0, idle.log);
    check('iPad 2 (Safari 9): o NoSleep não é ativado', idle.log.enable === 0, idle.log);
    check('iPad 2: o seletor Sim/Não fica escondido', !!idle.seg && 'hidden' in idle.seg.attrs, idle.seg && idle.seg.attrs);
    check('iPad 2: a dica manda usar o Bloqueio Automático do sistema', !!idle.status && /Bloqueio Automático/.test(idle.status.textContent), idle.status && idle.status.textContent);
    const touched = await simulate(UA.ipadSafari9, { touchesEvery: 12 });
    check('iPad 2 com um toque a cada 12 s: nenhuma navegação', touched.log.hrefSets === 0 && touched.log.stops === 0, touched.log);
    const chromeIos = await simulate(UA.ipadChrome63);
    check('iPad 2 (Chrome 63, mesmo iOS 9): nenhuma navegação', chromeIos.log.hrefSets === 0, chromeIos.log);
    const storedOn = await simulate(UA.ipadSafari9, { stored: 'on' });
    check('iPad 2 com "Sim" gravado antes: continua sem navegação', storedOn.log.hrefSets === 0, storedOn.log);
    const android = await simulate(UA.android81);
    check('Android (Chrome 81): continua no vídeo mudo, sem navegação', android.log.videoPlays >= 1 && android.log.hrefSets === 0, android.log);
    check('Android: seletor visível', !!android.seg && !('hidden' in android.seg.attrs));
    const iphone = await simulate(UA.iphone17);
    check('iPhone (iOS 17): continua no vídeo mudo, sem navegação', iphone.log.videoPlays >= 1 && iphone.log.hrefSets === 0, iphone.log);
    console.log(fails ? `\n${fails} check(s) falharam` : '\nTodos os checks passaram');
    process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.log('ERRO', e); process.exitCode = 1; });
