// Eco do fader depois da pintura local (server/src/index.js + keyUpdateCache.js), sem rede:
//  O deck (e o APK) pinta o fader sob o dedo antes da resposta e manda setVolume. Quando o servidor não aceita o valor
//  (abaixo do piso das ventoinhas, fans.minPercent) ou mostra outro selo (OFF), a resposta que corrige o deck pode ser
//  igual ao último updateKey enviado; o corte de updateKey repetido (KeyUpdateCache) não pode escondê-la.
//  Ao mesmo tempo, o corte continua valendo para o poll do CoolerControl, para o volumeChange repetido e para o arraste
//  que repete o valor que o deck já mostra.
// Métodos reais do index.js num vm, FanControl real (sem rede) e um mixer falso. Uso: node fader-echo.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const EventEmitter = require('events');

let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const SRC = path.join(__dirname, '..', '..', 'src');
const src = fs.readFileSync(path.join(SRC, 'index.js'), 'utf8');
const grabMethod = (sig) => { const i = src.indexOf(sig); if (i < 0) return null; let depth = 0; for (let k = src.indexOf('{', i); k < src.length; k++) { if (src[k] === '{') depth++; else if (src[k] === '}') { depth--; if (!depth) return src.slice(i, k + 1); } } return null; };
const FanControl = require(path.join(SRC, 'fanControl.js'));
const { KeyUpdateCache } = require(path.join(SRC, 'keyUpdateCache.js'));

const SIGS = ['broadcast(obj) {', 'broadcastKeyUpdate(profileId, keyIndex, key) {', 'updateKey(profileId, keyIndex, updates) {', 'fanSliderState() {',
    'setupFanTelemetry() {', 'setupAudioTelemetry() {', 'faderAvailable(appId) {', 'handleClientMessage(ws, data) {', 'liveProfileIds() {', 'visibleFaceOf(ws) {'];
const parts = SIGS.map(grabMethod);
const missing = SIGS.filter((s, i) => !parts[i]);
check('index.js tem os métodos do eco do fader', !missing.length, missing);
if (missing.length) { console.log(`\n${fails} falha(s)`); process.exit(1); }
// o broadcastKeyUpdate separa as faces (face:<id>) pelo faceIdOf do módulo; os laços percorrem as telas vivas
// (liveProfileIds), e a face à mostra sai do hasCap do deckHello
const { faceIdOf } = require(path.join(SRC, 'faceDefaults.js'));
const { hasCap } = require(path.join(SRC, 'deckHello.js'));
const Srv = vm.runInNewContext(`class MatDeckServer {\n${parts.join('\n')}\n}\nMatDeckServer`, { console, faceIdOf, hasCap });

/** Mixer falso com a mesma regra do AudioMixer real: limita a 0..100, desmuta acima de 0 e sempre emite volumeChange. */
class FakeMixer extends EventEmitter {
    constructor() {
        super();
        this.appStates = { master: { id: 'master', volume: 50, muted: false }, discord: { id: 'discord', volume: 80, muted: false }, spotify: { id: 'spotify', volume: 60, muted: false } };
    }
    appState(id) { return Object.prototype.hasOwnProperty.call(this.appStates, id) ? this.appStates[id] : null; }
    setVolume(id, v) {
        if (!Number.isFinite(v)) return;
        const app = this.appState(id);
        if (!app) return;
        app.volume = Math.max(0, Math.min(100, Math.round(v)));
        if (app.volume > 0) app.muted = false;
        this.emit('volumeChange', { appId: id, volume: app.volume, muted: app.muted });
    }
    toggleMute(id) { const app = this.appState(id); if (!app) return; app.muted = !app.muted; this.emit('volumeChange', { appId: id, volume: app.volume, muted: app.muted }); }
    poll(id) { const app = this.appStates[id]; this.emit('volumeChange', { appId: id, volume: app.volume, muted: app.muted }); }
}

const FANS = 0, FANS_AUTO = 1, MASTER = 2, DISCORD = 3, MIXER = 4;
const fanControls = [];

function setup({ percent = 40, available = true, minPercent = 20 } = {}) {
    const s = new Srv();
    const sent = [];
    s.clients = new Set([{ readyState: 1, send: (m) => sent.push(JSON.parse(m)) }]);
    s.currentProfileId = 'default';
    s.profiles = new Map();
    s.keyUpdates = new KeyUpdateCache();
    const def = {
        id: 'default',
        keys: [
            { index: FANS, actionId: 'vol_slider:fans', title: 'Ventoinhas' },
            { index: FANS_AUTO, actionId: 'fans:auto', title: 'Auto' },
            { index: MASTER, actionId: 'vol_slider:master', title: 'Volume PC' },
            { index: DISCORD, actionId: 'vol_slider:discord', title: 'Discord' },
            { index: MIXER, actionId: 'spotify:mixer', title: 'Spotify' }
        ]
    };
    s.getProfileDefinition = (id) => (id === 'default' ? def : null);
    const fc = new FanControl({ get: (section) => (section === 'fans' ? { minPercent } : {}) });
    fc.flush = async () => { fc.pendingPercent = null; };
    fc.schedule = () => {};
    fc.start = () => {};
    fc.available = available;
    fc.manual = true;
    fc.percent = percent;
    fanControls.push(fc);
    s.fanControl = fc;
    s.audioMixer = new FakeMixer();
    s.mediaActions = { audioAppFor: () => null };
    s.mediaPlayers = { active: null };
    s.pushPlayerKeys = () => {};
    s.setupFanTelemetry();
    s.setupAudioTelemetry();
    const pollFans = () => fc.emit('change', fc.state());
    const client = (msg) => s.handleClientMessage({}, msg);
    /** updateKey enviados para a tecla durante fn(). */
    const during = (idx, fn) => { const from = sent.length; fn(); return sent.slice(from).filter((m) => m.event === 'updateKey' && m.keyIndex === idx).map((m) => m.key); };
    const lastBody = (idx) => { const all = sent.filter((m) => m.event === 'updateKey' && m.keyIndex === idx); return all.length ? all[all.length - 1].key : null; };
    pollFans();                                                   // poll do CoolerControl antes do gesto: o cache já tem o corpo atual
    for (const id of ['master', 'discord', 'spotify']) s.audioMixer.poll(id);
    return { s, fc, sent, pollFans, client, during, lastBody };
}

// --- ventoinhas no piso: o deck pinta abaixo do piso, o servidor fica em 20% e a resposta tem de sair
{
    const t = setup({ percent: 20 });
    const echo = t.during(FANS, () => t.client({ event: 'setVolume', app: 'fans', value: 0 }));
    check('fader no piso (20%), deck pinta 0%: a resposta com 20% sai mesmo igual à última', echo.length === 1 && echo[0].sliderValue === 20 && echo[0].badge === '20%', echo);
    const kb = t.during(FANS, () => t.client({ event: 'setVolume', app: 'fans', value: 15 }));
    check('seta para baixo no piso (deck pinta 15%): a resposta com 20% sai', kb.length === 1 && kb[0].sliderValue === 20, kb);
    const polls = t.during(FANS, () => { t.pollFans(); t.pollFans(); t.pollFans(); });
    check('depois da correção, o poll do CoolerControl com o mesmo estado continua cortado', polls.length === 0, polls.length);
}

// --- arraste de 40% até 0%, com o valor final forçado do pointerup
{
    const t = setup({ percent: 40 });
    const perMsg = [30, 15, 5, 0, 0].map((v) => t.during(FANS, () => t.client({ event: 'setVolume', app: 'fans', value: v })));
    check('arraste 40 → 30: resposta 30', perMsg[0].length === 1 && perMsg[0][0].sliderValue === 30, perMsg[0]);
    check('arraste → 15: resposta 20 (piso)', perMsg[1].length === 1 && perMsg[1][0].sliderValue === 20, perMsg[1]);
    check('arraste → 5 e → 0: cada mensagem abaixo do piso recebe a resposta 20', perMsg[2].length === 1 && perMsg[3].length === 1 && perMsg[2][0].sliderValue === 20 && perMsg[3][0].sliderValue === 20, [perMsg[2], perMsg[3]]);
    check('valor final do pointerup (0) também recebe a resposta 20: é ela que o deck redesenha depois do arraste', perMsg[4].length === 1 && perMsg[4][0].sliderValue === 20 && perMsg[4][0].badge === '20%', perMsg[4]);
    const polls = t.during(FANS, () => { t.pollFans(); t.pollFans(); });
    check('polls de 2 s e 4 s depois do arraste: nada reenviado', polls.length === 0, polls.length);
    const auto = t.during(FANS_AUTO, () => t.client({ event: 'setVolume', app: 'fans', value: 0 }));
    check('a tecla fans:auto (o deck não a pinta) continua com o corte', auto.length === 0, auto);
}

// --- sem gesto: polls repetidos não mandam nada
{
    const t = setup({ percent: 55 });
    const polls = t.during(FANS, () => { for (let i = 0; i < 5; i++) t.pollFans(); });
    check('sem mensagem do deck, 5 polls com o mesmo estado: nenhum updateKey', polls.length === 0, polls.length);
}

// --- o deck repete o valor que já mostra (dedo parado no mesmo ponto): nada de rajada
{
    const t = setup({ percent: 40 });
    const same = t.during(FANS, () => { for (let i = 0; i < 5; i++) t.client({ event: 'setVolume', app: 'fans', value: 40 }); });
    check('ventoinhas em 40%, deck manda 40 cinco vezes: nenhum updateKey', same.length === 0, same);
    const t2 = setup({ percent: 40 });
    const back = [12, 20].map((v) => t2.during(FANS, () => t2.client({ event: 'setVolume', app: 'fans', value: v })));
    check('arraste até 12% (resposta 20) e depois exatamente até 20%: a mensagem do 20 não precisa de resposta', back[0].length === 1 && back[1].length === 0, back);
    check('o último corpo enviado mostra 20%', (t2.lastBody(FANS) || {}).sliderValue === 20 && (t2.lastBody(FANS) || {}).badge === '20%', t2.lastBody(FANS));
}

// --- CoolerControl indisponível: o selo é OFF e o deck pinta "40%" por cima
{
    const t = setup({ percent: 40, available: false });
    check('pré-condição: o corpo enviado tem selo OFF e valor 40', (t.lastBody(FANS) || {}).badge === 'OFF' && (t.lastBody(FANS) || {}).sliderValue === 40, t.lastBody(FANS));
    const echo = t.during(FANS, () => t.client({ event: 'setVolume', app: 'fans', value: 40 }));
    check('deck pinta 40% sobre o selo OFF: a resposta com OFF sai mesmo igual à última', echo.length === 1 && echo[0].badge === 'OFF', echo);
    const again = t.during(FANS, () => t.pollFans());
    check('e o poll seguinte, igual, volta a ser cortado', again.length === 0, again);
}

// --- volume de apps (master) e o bloco spotify:mixer
{
    const t = setup();
    const same = t.during(MASTER, () => { for (let i = 0; i < 3; i++) t.client({ event: 'setVolume', app: 'master', value: 50 }); });
    check('master em 50%, deck manda 50 três vezes: nenhum updateKey', same.length === 0, same);
    const moved = t.during(MASTER, () => t.client({ event: 'setVolume', app: 'master', value: 30 }));
    check('master → 30: uma resposta com 30', moved.length === 1 && moved[0].sliderValue === 30, moved);
    const repeat = t.during(MASTER, () => { t.s.audioMixer.poll('master'); t.s.audioMixer.poll('master'); });
    check('volumeChange repetido com o mesmo estado: cortado', repeat.length === 0, repeat);
    const out = t.during(MASTER, () => t.client({ event: 'setVolume', app: 'master', value: 104 }));
    check('cliente pede 104 (o mixer limita a 100): a resposta com 100 sai', out.length === 1 && out[0].sliderValue === 100, out);
    const out2 = t.during(MASTER, () => t.client({ event: 'setVolume', app: 'master', value: 104 }));
    check('de novo 104 com o servidor já em 100: a resposta sai de novo (o cliente pintou 104)', out2.length === 1 && out2[0].sliderValue === 100, out2);
    const other = t.during(DISCORD, () => { t.client({ event: 'setVolume', app: 'master', value: 20 }); t.s.audioMixer.poll('discord'); });
    check('setVolume de outro app não faz o Discord reenviar o mesmo conteúdo', other.length === 0, other);

    t.s.broadcastKeyUpdate('default', MIXER, { title: 'Faixa', playing: true });   // estado do Spotify (sem o fader) foi o último corpo
    const mixer = t.during(MIXER, () => t.client({ event: 'setVolume', app: 'spotify', value: 60 }));
    check('spotify:mixer: último corpo sem sliderValue (estado do Spotify), deck pinta 60%: a resposta com 60 sai', mixer.length === 1 && mixer[0].sliderValue === 60, mixer);
    const mixerSame = t.during(MIXER, () => { t.client({ event: 'setVolume', app: 'spotify', value: 60 }); t.client({ event: 'setVolume', app: 'spotify', value: 60 }); });
    check('spotify:mixer: o mesmo 60 de novo não reenvia', mixerSame.length === 0, mixerSame);
}

for (const fc of fanControls) if (fc.writeTimer) { clearTimeout(fc.writeTimer); fc.writeTimer = null; }
console.log(fails ? `\n${fails} falha(s)` : '\nTudo OK');
process.exit(fails ? 1 : 0);
