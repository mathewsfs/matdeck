// Tema do deck (Parte B, Tarefa 9): dia, noite e madrugada. O PC escolhe (config.ui.tema: 'auto' pelo relógio do aparelho,
// com os inícios de config.ui.temaHorarios, ou um tema fixo) e cada aparelho pode fixar o seu na folha de opções
// ("Tema: Igual ao PC / Dia / Noite / Madrugada", em localStorage 'matdeck.tema'; o padrão é "Igual ao PC").
//  - pickTheme (função de topo do app.js) e sanitizeDeckConfig, nos dois bundles;
//  - a pré-pintura do index.html (o <script> inline, ES5) roda em vm com localStorage e Date falsos e concorda com o
//    pickTheme; cache corrompido ou localStorage que lança não derrubam a pintura (Review Focus 4);
//  - migração da V1: o matdeck.theme (Escuro/Claro) some, o aparelho volta ao automático e a fonte fica;
//  - applyTema no DOM falso: boot, deckConfig, virada pelo relógio, volta ao primeiro plano e a escolha do aparelho;
//    o data-tema só é gravado quando muda (nos dois bundles);
//  - a folha sem o Escuro/Claro (#theme-seg) e com a linha do tema por aparelho (#tema-seg);
//  - o deckConfig do servidor leva tema e horários (o resto do lado do servidor fica no deck-hello.test.js).
// Uso: node deck-theme.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadDeck, makeEvent } = require('../fake-deck-dom');
const { deckConfigFor } = require('../../src/deckHello');

let fails = 0, total = 0;
const check = (n, ok, extra) => { total++; console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
// Objetos que saem do contexto vm são de outro realm: compara pelo JSON
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Um erro vira FAIL com a mensagem, sem derrubar o arquivo antes das outras verificações
const attempt = (fn) => { try { return fn(); } catch (e) { return { error: String((e && e.message) || e) }; } };
// Condição que pode lançar (função ausente, objeto sem o campo): lançar conta como falso
const ok = (fn) => attempt(fn) === true;
const WEB = path.join(__dirname, '..', '..', 'web');
const LEGACY_BUILD = path.join(__dirname, '..', '..', '..', 'scripts', 'legacy-build');
const read = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
const indexHtml = read('index.html');
const appSrc = read('app.js');
const legacySrc = read('app.legacy.js');

const HOURS = { dia: '06:00', noite: '18:00', madrugada: '00:00' };
const auto = { tema: 'auto', temaHorarios: HOURS };
const outro = { tema: 'auto', temaHorarios: { dia: '07:30', noite: '19:00', madrugada: '01:00' } };
// Hora local do relógio falso do deck (o tema segue o relógio do aparelho: nunca Date.UTC aqui)
const at = (h, m) => new Date(2026, 0, 5, h, m || 0, 0).getTime();
const temaOf = (deck) => deck.doc.documentElement.getAttribute('data-tema');

// ---------------------------------------------------------------- pickTheme e sanitizeDeckConfig, nos dois bundles
const d = loadDeck({ now: at(12) });
const legacy = loadDeck({ legacy: true, now: at(12) });
for (const [name, deck] of [['app.js', d], ['app.legacy.js', legacy]]) {
    const P = (m, cfg) => attempt(() => deck.ctx.pickTheme(m, cfg));
    const S = (raw) => attempt(() => deck.ctx.sanitizeDeckConfig(raw));
    check(`${name}: auto: padrões`, eq([0, 359, 360, 1079, 1080, 1439].map((m) => P(m, auto)), ['madrugada', 'madrugada', 'dia', 'dia', 'noite', 'noite']), [0, 359, 360, 1079, 1080, 1439].map((m) => P(m, auto)));
    check(`${name}: auto: horários do dono (cíclico)`, eq([30, 60, 449, 450, 1140].map((m) => P(m, outro)), ['noite', 'madrugada', 'madrugada', 'dia', 'noite']), [30, 60, 449, 450, 1140].map((m) => P(m, outro)));
    check(`${name}: tema fixo`, P(720, { tema: 'madrugada', temaHorarios: HOURS }) === 'madrugada' && P(0, { tema: 'dia', temaHorarios: HOURS }) === 'dia' && P(720, { tema: 'noite', temaHorarios: HOURS }) === 'noite');
    // Inícios iguais: vale a ordem fixa dia, noite, madrugada (o primeiro ganha); a pré-pintura faz a mesma conta
    check(`${name}: inícios iguais: dia ganha da noite, noite ganha da madrugada`,
        P(360, { tema: 'auto', temaHorarios: { dia: '06:00', noite: '06:00', madrugada: '00:00' } }) === 'dia' &&
        P(1100, { tema: 'auto', temaHorarios: { dia: '06:00', noite: '18:00', madrugada: '18:00' } }) === 'noite' &&
        P(10, { tema: 'auto', temaHorarios: { dia: '00:00', noite: '00:00', madrugada: '00:00' } }) === 'dia');
    check(`${name}: horário inválido volta ao padrão`, ok(() => S({ tema: 'auto', temaHorarios: { dia: '25:00' } }).temaHorarios.dia === '06:00'));
    check(`${name}: sanitizeDeckConfig: padrão completo, na ordem do fio`, eq(S({}), { perfilCelular: 'por-linha', tema: 'auto', temaHorarios: HOURS, paginas: 'faces-e-perfis' }) && eq(S(null), S({})) && eq(S('{x'), S({})), S({}));
    check(`${name}: sanitizeDeckConfig: tema fora de auto, dia, noite e madrugada vira auto`, ok(() =>
        ['xyz', 'Dia', 'NOITE', 'constructor', '__proto__', 'toString', '', null, 3, ['dia'], { dia: 1 }].every((t) => S({ tema: t }).tema === 'auto') &&
        ['auto', 'dia', 'noite', 'madrugada'].every((t) => S({ tema: t }).tema === t)));
    check(`${name}: sanitizeDeckConfig: cada horário fora de HH:MM volta ao seu padrão, os outros ficam`, ok(() =>
        ['6:00', '24:00', '23:60', '06:00:00', ' 06:00', '', null, 360, ['06:00'], { h: 6 }].every((v) => S({ temaHorarios: { dia: v, noite: '20:15' } }).temaHorarios.dia === '06:00' && S({ temaHorarios: { dia: v, noite: '20:15' } }).temaHorarios.noite === '20:15') &&
        eq(S({ temaHorarios: { dia: '00:00', noite: '23:59', madrugada: '12:34' } }).temaHorarios, { dia: '00:00', noite: '23:59', madrugada: '12:34' }) &&
        ['x', null, ['06:00'], 7].every((h) => eq(S({ temaHorarios: h }).temaHorarios, HOURS))));
    check(`${name}: sanitizeDeckConfig: o perfilCelular continua (Tarefa 8)`, ok(() => S({ perfilCelular: 'em-fila', tema: 'noite' }).perfilCelular === 'em-fila' && S({ perfilCelular: 'xyz' }).perfilCelular === 'por-linha'));
    check(`${name}: sanitizeDeckConfig: paginas válidas passam, o resto vira faces-e-perfis`, ok(() =>
        ['faces-e-perfis', 'so-perfis', 'so-faces'].every((v) => S({ paginas: v }).paginas === v) &&
        ['tudo', 'SO-FACES', 'constructor', 3, null, ['so-faces']].every((v) => S({ paginas: v }).paginas === 'faces-e-perfis') &&
        S('{"__proto__":{"paginas":"so-faces"}}').paginas === 'faces-e-perfis'),
        ['tudo', 'SO-FACES', 'constructor', 3, null, ['so-faces']].map((v) => S({ paginas: v }).paginas));
    check(`${name}: sanitizeDeckConfig: o __proto__ do JSON não vale`, eq(S('{"__proto__":{"tema":"noite","temaHorarios":{"dia":"09:00"}}}'), S({})));
}

// ---------------------------------------------------------------- pré-pintura (o <script> inline do <head>)
const head = indexHtml.slice(0, indexHtml.indexOf('</head>'));
const inline = /<script>([\s\S]*?)<\/script>/.exec(head);
const prepaintSrc = inline ? inline[1] : '';
check('index.html: a pré-pintura é um <script> inline no <head>', prepaintSrc.length > 0);
const prepaintScript = attempt(() => new vm.Script(prepaintSrc, { filename: 'index.html#pre-pintura' }));
{
    let parser = true;
    try { require.resolve('@babel/parser', { paths: [LEGACY_BUILD] }); } catch (e) { parser = false; }
    if (!parser) console.log('PULADO es5check: @babel/parser não instalado (npm ci em scripts/legacy-build)');
    else { const probs = require(path.join(LEGACY_BUILD, 'es5check')).check(prepaintSrc); check('pré-pintura passa no es5check (Safari 9)', probs.length === 0, probs); }
}

/**
 * Roda a pré-pintura em vm. cache: objeto gravado como 'matdeck.deckConfig'; raw: o texto cru dele (null = sem a chave);
 * extra: outras chaves do localStorage; minutes: hora local; throwing: o próprio window.localStorage lança.
 * -> { tema, font, dataTheme, storage, error }
 */
function prepaint({ cache, raw, extra, minutes, throwing } = {}) {
    const storage = Object.assign({}, extra || {});
    if (cache !== undefined) storage['matdeck.deckConfig'] = JSON.stringify(cache);
    else if (raw !== undefined && raw !== null) storage['matdeck.deckConfig'] = raw;
    const attrs = {};
    const has = (k) => Object.prototype.hasOwnProperty.call(attrs, k);
    const root = { setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: (k) => (has(k) ? attrs[k] : null), removeAttribute: (k) => { delete attrs[k]; } };
    const own = (k) => Object.prototype.hasOwnProperty.call(storage, k);
    const sandbox = { document: { documentElement: root } };
    if (throwing) Object.defineProperty(sandbox, 'localStorage', { get() { throw new Error('SecurityError: o acesso ao armazenamento foi negado'); } });
    else sandbox.localStorage = { getItem: (k) => (own(k) ? storage[k] : null), setItem: (k, v) => { storage[k] = String(v); }, removeItem: (k) => { delete storage[k]; } };
    const ctx = vm.createContext(sandbox);
    vm.runInContext(`globalThis.window = globalThis; (function (m) {
        class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(2026, 0, 5, Math.floor(m / 60), m % 60, 0); } }
        globalThis.Date = FakeDate;
    })`, ctx)(minutes || 0);
    const ran = prepaintScript.error ? prepaintScript : attempt(() => { prepaintScript.runInContext(ctx); });
    const r = { tema: has('data-tema') ? attrs['data-tema'] : null, font: has('data-font') ? attrs['data-font'] : null, dataTheme: has('data-theme') ? attrs['data-theme'] : null, storage };
    if (ran && ran.error) r.error = ran.error;
    return r;
}

const P = (m, cfg) => attempt(() => d.ctx.pickTheme(m, cfg));
for (const m of [0, 359, 360, 1079, 1080, 1439]) check(`pré-pintura e pickTheme concordam em ${m} min`, prepaint({ cache: auto, minutes: m }).tema === P(m, auto), prepaint({ cache: auto, minutes: m }));
// Concordância ampla: a pré-pintura lê o cache cru; o app.js o passa pelo sanitizeDeckConfig antes do pickTheme
{
    const configs = [
        auto, outro, {},
        { tema: 'auto', temaHorarios: { dia: '06:00', noite: '06:00', madrugada: '00:00' } },
        { tema: 'auto', temaHorarios: { dia: '06:00', noite: '18:00', madrugada: '18:00' } },
        { tema: 'auto', temaHorarios: { dia: '00:00', noite: '00:00', madrugada: '00:00' } },
        { tema: 'auto', temaHorarios: { dia: '25:00', noite: '19:45' } },
        { tema: 'auto', temaHorarios: { dia: ['08:00'], noite: 1200, madrugada: '02:10' } },
        { tema: 'madrugada', temaHorarios: HOURS }, { tema: 'dia' }, { tema: 'noite', temaHorarios: 'x' },
        { tema: 'constructor' }, { tema: ['noite'] }, { perfilCelular: 'em-fila', tema: 'xyz', temaHorarios: { madrugada: '23:00' } }
    ];
    for (const cfg of configs) {
        const minutes = new Set();
        for (let m = 0; m < 1440; m += 15) minutes.add(m);
        const h = cfg.temaHorarios && typeof cfg.temaHorarios === 'object' ? cfg.temaHorarios : {};
        for (const v of Object.keys(h).map((k) => h[k]).concat(['06:00', '18:00', '00:00'])) {
            const mm = /^(\d\d):(\d\d)$/.exec(String(v));
            if (mm) for (const delta of [-1, 0, 1]) minutes.add((Number(mm[1]) * 60 + Number(mm[2]) + delta + 1440) % 1440);
        }
        const bad = [...minutes].map((m) => ({ m, pre: prepaint({ cache: cfg, minutes: m }), app: P(m, attempt(() => d.ctx.sanitizeDeckConfig(JSON.stringify(cfg)))) }))
            .filter((x) => x.pre.error || x.pre.tema !== x.app);
        check(`pré-pintura e app.js concordam o dia inteiro com ${JSON.stringify(cfg)}`, bad.length === 0, bad.slice(0, 3));
    }
}
// Escolha do aparelho (folha de opções): vale por cima do PC, fixo ou automático; valor desconhecido = Igual ao PC
check('pré-pintura: a escolha do aparelho vale por cima do automático do PC', ['dia', 'noite', 'madrugada'].every((t) => prepaint({ cache: auto, extra: { 'matdeck.tema': t }, minutes: 400 }).tema === t));
check('pré-pintura: a escolha do aparelho vale por cima do tema fixo do PC', prepaint({ cache: { tema: 'madrugada' }, extra: { 'matdeck.tema': 'dia' }, minutes: 400 }).tema === 'dia');
check('pré-pintura: escolha desconhecida segue o PC', ['xyz', 'auto', 'pc', '', 'Dia', '["dia"]'].every((t) => prepaint({ cache: { tema: 'noite' }, extra: { 'matdeck.tema': t }, minutes: 400 }).tema === 'noite' &&
    prepaint({ cache: auto, extra: { 'matdeck.tema': t }, minutes: 100 }).tema === 'madrugada'));
check('pré-pintura: escolha do aparelho sem cache (antes da primeira conexão)', prepaint({ raw: null, extra: { 'matdeck.tema': 'noite' }, minutes: 400 }).tema === 'noite');
// Review Focus 4
check('pré-pintura com cache corrompido não lança e usa auto', prepaint({ raw: '{x', minutes: 400 }).tema === 'dia');
{
    const bad = ['{x', '', 'null', '42', '"noite"', '[]', 'true', '{"tema":["noite"]}', '{"temaHorarios":"x"}', '{"temaHorarios":{"dia":7}}', '{"temaHorarios":null}', '{"__proto__":{"tema":"noite"}}'];
    const out = bad.map((raw) => ({ raw, r: prepaint({ raw, minutes: 400, extra: { 'matdeck.font': 's' } }) }));
    check('pré-pintura: nenhum cache inválido lança, e todos dão o automático padrão com a fonte aplicada', out.every((o) => !o.r.error && o.r.tema === 'dia' && o.r.font === 's'), out.filter((o) => o.r.error || o.r.tema !== 'dia' || o.r.font !== 's'));
    const r = prepaint({ throwing: true, minutes: 1200 });
    check('pré-pintura: localStorage que lança não derruba a pintura (automático padrão)', !r.error && r.tema === 'noite' && r.font === null, r);
}
check('pré-pintura sem nada guardado: automático padrão', prepaint({ minutes: 0 }).tema === 'madrugada' && prepaint({ minutes: 720 }).tema === 'dia' && prepaint({ minutes: 1300 }).tema === 'noite');
check('migração: matdeck.theme some e a fonte fica', (() => { const r = prepaint({ raw: null, extra: { 'matdeck.theme': 'light', 'matdeck.font': 'l' }, minutes: 400 }); return !('matdeck.theme' in r.storage) && r.font === 'l' && r.dataTheme === null; })());
check('migração: o Escuro também some, e o aparelho fica no automático do PC', (() => { const r = prepaint({ cache: { tema: 'noite' }, extra: { 'matdeck.theme': 'dark' }, minutes: 400 }); return !('matdeck.theme' in r.storage) && r.tema === 'noite' && r.dataTheme === null; })());
check('pré-pintura: fonte média (m) e desconhecida não gravam data-font', prepaint({ extra: { 'matdeck.font': 'm' } }).font === null && prepaint({ extra: { 'matdeck.font': 'xl' } }).font === null);
check('pré-pintura não grava no localStorage (só remove o matdeck.theme)', (() => { const r = prepaint({ cache: auto, extra: { 'matdeck.font': 's', 'matdeck.tema': 'dia' }, minutes: 400 }); return eq(Object.keys(r.storage).sort(), ['matdeck.deckConfig', 'matdeck.font', 'matdeck.tema']) && r.storage['matdeck.tema'] === 'dia'; })());

// ---------------------------------------------------------------- applyTema no deck (DOM falso), nos dois bundles
for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
    const boot = (h, m, storage) => loadDeck(Object.assign({ now: at(h, m), storage: storage || {} }, extra));
    const b3 = boot(3), b12 = boot(12), b20 = boot(20);
    check(`${name}: o boot grava o data-tema pelo relógio do aparelho (sem cache: automático padrão)`, temaOf(b3) === 'madrugada' && temaOf(b12) === 'dia' && temaOf(b20) === 'noite', [temaOf(b3), temaOf(b12), temaOf(b20)]);
    check(`${name}: o boot não grava data-theme`, [b3, b12, b20].every((b) => b.doc.documentElement.getAttribute('data-theme') === null));
    const cached = boot(12, 0, { 'matdeck.deckConfig': JSON.stringify({ perfilCelular: 'por-linha', tema: 'noite', temaHorarios: HOURS }) });
    check(`${name}: o cache do deckConfig vale desde o boot`, temaOf(cached) === 'noite', temaOf(cached));
    const owner = boot(7, 0, { 'matdeck.deckConfig': JSON.stringify(outro) });
    check(`${name}: o boot usa os horários do cache`, temaOf(owner) === 'madrugada', temaOf(owner));
    const corrupt = boot(12, 0, { 'matdeck.deckConfig': '{x', 'matdeck.tema': '["noite"]' });
    check(`${name}: cache e escolha corrompidos: boot sem erro, automático padrão`, corrupt.ctx.MATDECK_APP_BOOTED === true && corrupt.errors.length === 0 && temaOf(corrupt) === 'dia', { tema: temaOf(corrupt), errors: corrupt.errors });

    // data-tema só é gravado quando muda; a virada vem pelo setInterval de 60 s
    const v = boot(17, 58);
    const html = v.doc.documentElement;
    const original = html.setAttribute;
    let writes = 0;
    html.setAttribute = function (k, val) { if (k === 'data-tema') writes++; return original.call(this, k, val); };
    attempt(() => v.tick(60000));
    const before = { tema: temaOf(v), writes };
    attempt(() => v.tick(61000));
    const turned = { tema: temaOf(v), writes };
    attempt(() => v.tick(5 * 60000));
    check(`${name}: sem virada, nada é regravado`, before.tema === 'dia' && before.writes === 0, before);
    check(`${name}: às 18:00 vira noite em até 1 min, com uma escrita só`, turned.tema === 'noite' && turned.writes === 1 && temaOf(v) === 'noite' && writes === 1, { turned, writes });

    // deckConfig: o tema do PC vale na hora, e o cache guarda tema e horários
    const n = boot(12);
    attempt(() => n.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', tema: 'madrugada', temaHorarios: HOURS }));
    check(`${name}: deckConfig com tema fixo vale na hora`, temaOf(n) === 'madrugada', temaOf(n));
    check(`${name}: o cache guarda tema e horários`, eq(attempt(() => JSON.parse(n.storage['matdeck.deckConfig'])), { perfilCelular: 'por-linha', tema: 'madrugada', temaHorarios: HOURS, paginas: 'faces-e-perfis' }), n.storage['matdeck.deckConfig']);
    attempt(() => n.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', tema: 'auto', temaHorarios: { dia: '13:00', noite: '20:00', madrugada: '02:00' } }));
    check(`${name}: deckConfig automático com horários novos (12:00 antes do dia das 13:00 é madrugada)`, ok(() => temaOf(n) === 'madrugada' && n.peek('deckConfig').temaHorarios.dia === '13:00'), temaOf(n));
    attempt(() => n.serverSend({ event: 'deckConfig', tema: 'xyz', temaHorarios: { dia: 'x' } }));
    check(`${name}: deckConfig inválido na rede vira o automático padrão`, ok(() => temaOf(n) === 'dia' && eq(n.peek('deckConfig').temaHorarios, HOURS) && n.peek('deckConfig').tema === 'auto'), temaOf(n));

    // deckConfig com paginas (Fase 3): o campo fica no deck e no cache do aparelho; a pré-pintura não o lê
    const pg = boot(12);
    attempt(() => pg.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'so-faces' }));
    check(`${name}: deckConfig falso com paginas so-faces fica no deck e no cache`, ok(() => pg.peek('deckConfig').paginas === 'so-faces' && JSON.parse(pg.storage['matdeck.deckConfig']).paginas === 'so-faces'), { deck: attempt(() => pg.peek('deckConfig')), storage: pg.storage['matdeck.deckConfig'] });
    attempt(() => pg.serverSend({ event: 'deckConfig', perfilCelular: 'por-linha', paginas: 'xyz' }));
    check(`${name}: deckConfig com paginas inválida na rede volta a faces-e-perfis`, ok(() => pg.peek('deckConfig').paginas === 'faces-e-perfis' && JSON.parse(pg.storage['matdeck.deckConfig']).paginas === 'faces-e-perfis'), attempt(() => pg.peek('deckConfig')));
    const pgCache = boot(12, 0, { 'matdeck.deckConfig': JSON.stringify({ perfilCelular: 'por-linha', paginas: 'so-perfis' }) });
    check(`${name}: o cache com paginas vale desde o boot`, ok(() => pgCache.peek('deckConfig').paginas === 'so-perfis'), attempt(() => pgCache.peek('deckConfig')));

    // Volta ao primeiro plano: o tema é refeito na hora (o navegador segura os temporizadores em segundo plano)
    // (a alavanca: o data-tema apagado por fora só volta quando o tema é refeito)
    const vis = boot(12);
    attempt(() => { vis.doc.documentElement.removeAttribute('data-tema'); vis.doc.visibilityState = 'hidden'; vis.doc.dispatchEvent(makeEvent('visibilitychange', { bubbles: false })); });
    const hidden = temaOf(vis);
    attempt(() => { vis.doc.visibilityState = 'visible'; vis.doc.dispatchEvent(makeEvent('visibilitychange', { bubbles: false })); });
    check(`${name}: visibilitychange visível refaz o tema (escondido, não)`, hidden === null && temaOf(vis) === 'dia', { hidden, visible: temaOf(vis) });

    // Folha de opções: Igual ao PC / Dia / Noite / Madrugada, guardado no aparelho
    const s = boot(3, 0, { 'matdeck.deckConfig': JSON.stringify(auto) });
    const seg = s.el('tema-seg');
    const btn = (val) => seg && seg.querySelector(`[data-tema-value="${val}"]`);
    const pressed = () => (seg ? [...seg.querySelectorAll('button')].map((b) => b.getAttribute('data-tema-value') + ':' + b.getAttribute('aria-pressed')) : []);
    check(`${name}: folha: sem escolha, Igual ao PC aceso`, eq(pressed(), ['pc:true', 'dia:false', 'noite:false', 'madrugada:false']), pressed());
    attempt(() => s.pointer('click', btn('dia'), {}));
    check(`${name}: folha: Dia vale na hora, fica no aparelho e acende`, temaOf(s) === 'dia' && s.storage['matdeck.tema'] === 'dia' && eq(pressed(), ['pc:false', 'dia:true', 'noite:false', 'madrugada:false']), { tema: temaOf(s), stored: s.storage['matdeck.tema'], pressed: pressed() });
    attempt(() => s.serverSend({ event: 'deckConfig', tema: 'noite' }));
    check(`${name}: folha: a escolha do aparelho vale por cima do deckConfig`, temaOf(s) === 'dia', temaOf(s));
    attempt(() => s.pointer('click', btn('pc'), {}));
    check(`${name}: folha: Igual ao PC apaga a escolha e volta ao do PC`, temaOf(s) === 'noite' && !('matdeck.tema' in s.storage) && eq(pressed(), ['pc:true', 'dia:false', 'noite:false', 'madrugada:false']), { tema: temaOf(s), storage: s.storage, pressed: pressed() });
    const kept = boot(3, 0, { 'matdeck.tema': 'madrugada', 'matdeck.deckConfig': JSON.stringify({ tema: 'dia' }) });
    check(`${name}: folha: a escolha guardada vale desde o boot e aparece acesa`, ok(() => temaOf(kept) === 'madrugada' && (() => { const k = kept.el('tema-seg'); return !!k && k.querySelector('[data-tema-value="madrugada"]').getAttribute('aria-pressed') === 'true' && k.querySelector('[data-tema-value="pc"]').getAttribute('aria-pressed') === 'false'; })()), temaOf(kept));
    // localStorage que não grava (aba anônima do Safari antigo): a escolha vale até recarregar
    const q = boot(3);
    attempt(() => { q.ctx.localStorage.setItem = () => { throw new Error('QuotaExceededError'); }; q.pointer('click', q.el('tema-seg').querySelector('[data-tema-value="noite"]'), {}); });
    const qPressed = attempt(() => q.el('tema-seg').querySelector('[data-tema-value="noite"]').getAttribute('aria-pressed'));
    attempt(() => q.tick(61000));
    check(`${name}: folha: sem localStorage gravável, a escolha vale na sessão`, temaOf(q) === 'noite' && qPressed === 'true' && !('matdeck.tema' in q.storage), { tema: temaOf(q), pressed: qPressed });
    const all = [b3, b12, b20, cached, owner, v, n, vis, s, kept, q];
    check(`${name}: tema sem erro no console`, all.every((x) => x.errors.length === 0), all.map((x) => x.errors).filter((e) => e.length));
}

// ---------------------------------------------------------------- pele das teclas (Tarefa 10), nos dois bundles
// Forma A da Parte B (4x7 com blocos 2x2, 3x2, 3x1, 2x1, um fader na última linha e a tecla 5, 1x1): no tablet deitado
// k0 tem 282x372 e k5 137x182 (as âncoras do deck-stage.test.js). O fader alto (key-tall) é o do 3x5 do deck-stage
const A = [{ index: 0, actionId: 'discord:voice_room', colSpan: 2, rowSpan: 2 }, { index: 2, actionId: 'claude:summary', colSpan: 3, rowSpan: 2 },
    { index: 14, actionId: 'ai:claude', colSpan: 3 }, { index: 17, actionId: 'stats:cpu', colSpan: 2 }, { index: 19, actionId: 'player:transport', colSpan: 2 },
    { index: 26, title: 'Fader', isSlider: true, tall: true }, { index: 5, title: 'Mic' }];
const loadA = { event: 'loadProfile', id: 'p1', name: 'P1', rows: 4, cols: 7, keys: A };
const loadT = { event: 'loadProfile', id: 'pt', name: 'PT', rows: 3, cols: 5, keys: [{ index: 0, title: 'Mic', actionId: 'a:0' }, { index: 4, title: 'Fader', isSlider: true, tall: true }] };
const CEL = { w: 390, h: 844, screen: { width: 390, height: 844 }, safe: [47, 0, 34, 0] };
const pxOf = (v) => { const m = /^(-?[\d.]+)px$/.exec(String(v || '')); return m ? Number(m[1]) : NaN; };
const radiusOf = (w, h) => Math.min(34, Math.max(20, Math.round(Math.min(w, h) * 0.2))) + 'px';
const fitRadius = (deck, i) => { const s = deck.el('deck-key-' + i).style; return radiusOf(pxOf(s.width), pxOf(s.height)); };
const htmlNova = (deck) => deck.doc.documentElement.classList.contains('nova');
// Cores inline da tecla: fundo, borda, título (null sem .key-title) e a cor do bloco de estatística (null sem .key-stat)
const colorsOf = (deck, i) => {
    const el = deck.el('deck-key-' + i);
    if (!el) return null;
    const t = el.querySelector('.key-title');
    const box = el.querySelector('.key-stat');
    return { bg: el.style.backgroundColor, border: el.style.borderColor, title: t ? t.style.color : null, stat: box ? box.style.color : null };
};
const cls = (deck, i, c) => !!deck.el('deck-key-' + i) && deck.el('deck-key-' + i).classList.contains(c);
// Perfil 3x5 com as combinações de cor: dono, aceso, mudo, neutro da V1 e bloco de estatística
const COLORS = [
    { index: 0, actionId: 'a:0', title: 'Mic', active: true, bgColor: '#123456', borderColor: '#654321', titleColor: '#FFFFFF' },
    { index: 1, actionId: 'a:1', title: 'T1', bgColor: '#123456', borderColor: '#654321', titleColor: '#A0A0A0' },
    { index: 2, actionId: 'a:2', title: 'T2', bgColor: '#1C1D25', borderColor: '#2D303E', titleColor: '#FFFFFF' },
    { index: 3, actionId: 'a:3', title: 'T3', bgColor: '#1c1d25', borderColor: '#2d303e', titleColor: '#ffffff' },
    { index: 4, actionId: 'a:4', title: 'Mic', active: true, bgColor: '#DC2626', borderColor: '#F87171', titleColor: '#FFFFFF' },
    { index: 5, actionId: 'a:5', title: 'Som', badge: 'MUDO', bgColor: '#123456', borderColor: '#654321', titleColor: '#A0A0A0' },
    { index: 6, actionId: 'stats:cpu', statBig: '10%', active: true, bgColor: '#B91C1C', borderColor: '#F87171', titleColor: '#FFFFFF' },
    { index: 7, actionId: 'stats:ram', statBig: '1 GB', bgColor: '#1E293B', borderColor: '#334155', titleColor: '#A0A0A0' },
    { index: 8, actionId: 'a:8', title: 'T8' }
];
const none = { bg: '', border: '', title: '', stat: null };
for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
    // Raio pelo placeRect: round(20% do menor lado), entre 20 e 34 px, gravado com o retângulo
    const d = loadDeck(Object.assign({ now: at(12) }, extra));
    attempt(() => d.serverSend(loadA));
    const cel = loadDeck(Object.assign({ now: at(12) }, CEL, extra));
    attempt(() => cel.serverSend(loadA));
    const w0 = pxOf(cel.el('deck-key-0').style.width), h0 = pxOf(cel.el('deck-key-0').style.height);
    check(`${name}: raio: 20% do menor lado, entre 20 e 34`, d.el('deck-key-0').style.borderRadius === '34px' && w0 > 0 && h0 > 0 &&
        cel.el('deck-key-0').style.borderRadius === Math.min(34, Math.max(20, Math.round(Math.min(w0, h0) * 0.2))) + 'px', [d.el('deck-key-0').style.borderRadius, cel.el('deck-key-0').style.borderRadius, w0, h0]);
    check(`${name}: raio sem teto nem piso: tecla 1x1 de 137x174 fica com 27 px`, d.el('deck-key-5').style.width === '137px' && d.el('deck-key-5').style.height === '174px' && d.el('deck-key-5').style.borderRadius === '27px',
        [d.el('deck-key-5').style.width, d.el('deck-key-5').style.height, d.el('deck-key-5').style.borderRadius]);
    check(`${name}: raio em todas as teclas desenhadas, pelo bloco do motor`, d.keys().every((k) => k.style.borderRadius === radiusOf(pxOf(k.style.width), pxOf(k.style.height))),
        d.keys().map((k) => [k.id, k.style.width, k.style.height, k.style.borderRadius]));
    // Fader alto (Tarefa 13): o raio da spec pela caixa desenhada (a régua estreita com grid, o bloco inteiro sem grid),
    // como as outras teclas; a pílula cortava as pontas do título nas curvas de baixo
    const tall = [{}, CEL, { noGrid: true, noFlexGap: true }].map((o) => { const t = loadDeck(Object.assign({ now: at(12) }, o, extra)); attempt(() => t.serverSend(loadT)); return t; });
    check(`${name}: fader alto com o raio da spec pela caixa desenhada, no tablet, no celular e sem grid`,
        tall.every((t) => cls(t, 4, 'key-tall') && pxOf(t.el('deck-key-4').style.width) > 0 && t.el('deck-key-4').style.borderRadius === fitRadius(t, 4) && t.keys().filter((k) => !k.hasAttribute('hidden')).every((k) => k.style.borderRadius === radiusOf(pxOf(k.style.width), pxOf(k.style.height)))),
        tall.map((t) => [t.el('deck-key-4').className, t.el('deck-key-4').style.width, t.el('deck-key-4').style.height, t.el('deck-key-4').style.borderRadius]));
    const wide = loadDeck(Object.assign({ now: at(12), w: 1280, h: 800, screen: { width: 1280, height: 800 } }, extra));
    attempt(() => wide.serverSend(loadT));
    check(`${name}: em 1280x800 o fader 3x5 tem 143 px de largura e raio de 29 px`, cls(wide, 4, 'key-tall') && wide.el('deck-key-4').style.width === '143px' && wide.el('deck-key-4').style.borderRadius === '29px',
        [wide.el('deck-key-4').style.width, wide.el('deck-key-4').style.height, wide.el('deck-key-4').style.borderRadius]);
    tall.push(wide);
    const nodes = d.keys().slice();
    attempt(() => { d.resize(390, 844, [47, 0, 34, 0]); d.tick(2100); });
    check(`${name}: o raio acompanha a rotação (mesmos nós)`, d.keys().every((k, i) => k === nodes[i]) && d.el('deck-key-0').style.borderRadius === fitRadius(d, 0) && d.el('deck-key-0').style.borderRadius === cel.el('deck-key-0').style.borderRadius,
        [d.el('deck-key-0').style.borderRadius, fitRadius(d, 0)]);
    attempt(() => { d.resize(1024, 768, [0, 0, 0, 0]); d.tick(2100); });
    const w1 = d.styleWrites(d.el('deck-key-0'));
    attempt(() => d.ctx.relayout(true));
    check(`${name}: de volta ao tablet, 34 px, e o relayout com o mesmo raio não regrava estilo`, d.el('deck-key-0').style.borderRadius === '34px' && d.styleWrites(d.el('deck-key-0')) === w1, d.styleWrites(d.el('deck-key-0')) - w1);
    const ipad = loadDeck(Object.assign({ now: at(12), noGrid: true, noFlexGap: true }, extra));
    attempt(() => ipad.serverSend(loadA));
    check(`${name}: sem CSS Grid (iPad 2) o raio também vem do motor`, ipad.el('deck-key-0').style.borderRadius === fitRadius(ipad, 0) && ipad.el('deck-key-5').style.borderRadius === fitRadius(ipad, 5) && fitRadius(ipad, 5) === '27px',
        [ipad.el('deck-key-0').style.borderRadius, ipad.el('deck-key-5').style.borderRadius, fitRadius(ipad, 5)]);
    // Tecla ligada e mudo ignoram as cores do dono (vale o tema), nos três caminhos: desenho, updateKey e bloco de estatística
    attempt(() => d.serverSend({ event: 'updateKey', keyIndex: 5, key: { index: 5, title: 'Mic', active: true, bgColor: '#123456' } }));
    check(`${name}: tecla ligada ignora bgColor`, d.el('deck-key-5').style.backgroundColor === '' && d.el('deck-key-5').classList.contains('active-toggle'), colorsOf(d, 5));
    attempt(() => d.serverSend({ event: 'updateKey', keyIndex: 5, key: { index: 5, title: 'Mic', bgColor: '#DC2626' } }));
    check(`${name}: mudo continua sem fundo inline`, d.el('deck-key-5').style.backgroundColor === '' && d.el('deck-key-5').classList.contains('key-muted'), colorsOf(d, 5));
    const c = loadDeck(Object.assign({ now: at(12) }, extra));
    attempt(() => c.serverSend({ event: 'loadProfile', id: 'p2', name: 'P2', rows: 3, cols: 5, keys: COLORS }));
    check(`${name}: desenho: ligada sem cor do dono (fundo, borda e título), sem has-dark-bg`, eq(colorsOf(c, 0), none) && cls(c, 0, 'active-toggle') && !cls(c, 0, 'has-dark-bg'), colorsOf(c, 0));
    check(`${name}: desenho: desligada mantém as cores do dono`, eq(colorsOf(c, 1), { bg: '#123456', border: '#654321', title: '#A0A0A0', stat: null }) && cls(c, 1, 'has-dark-bg'), colorsOf(c, 1));
    check(`${name}: desenho: o neutro da V1 (#1C1D25, #2D303E, título #FFFFFF) vira vidro, também em minúsculas`, eq(colorsOf(c, 2), none) && eq(colorsOf(c, 3), none) && !cls(c, 2, 'has-dark-bg') && !cls(c, 3, 'has-dark-bg'), [colorsOf(c, 2), colorsOf(c, 3)]);
    check(`${name}: desenho: mudo e ligado juntos, sem cor inline`, eq(colorsOf(c, 4), none) && cls(c, 4, 'key-muted') && cls(c, 4, 'active-toggle'), colorsOf(c, 4));
    check(`${name}: desenho: mudo pelo badge, sem cor inline`, eq(colorsOf(c, 5), none) && cls(c, 5, 'key-muted') && !cls(c, 5, 'active-toggle') && !cls(c, 5, 'has-dark-bg'), colorsOf(c, 5));
    check(`${name}: desenho: bloco de estatística ligado sem cor do dono (nem no texto do bloco)`, eq(colorsOf(c, 6), { bg: '', border: '', title: null, stat: '' }) && cls(c, 6, 'active-toggle'), colorsOf(c, 6));
    check(`${name}: desenho: bloco de estatística desligado mantém as cores do dono`, eq(colorsOf(c, 7), { bg: '#1E293B', border: '#334155', title: null, stat: '#A0A0A0' }), colorsOf(c, 7));
    const nodesC = c.keys().slice();
    attempt(() => c.serverSend({ event: 'updateKey', keyIndex: 1, key: { active: true } }));
    check(`${name}: updateKey: a tecla que liga perde as cores do dono e o has-dark-bg`, eq(colorsOf(c, 1), none) && cls(c, 1, 'active-toggle') && !cls(c, 1, 'has-dark-bg'), colorsOf(c, 1));
    attempt(() => c.serverSend({ event: 'updateKey', keyIndex: 1, key: { active: false } }));
    check(`${name}: updateKey: e as recupera ao desligar`, eq(colorsOf(c, 1), { bg: '#123456', border: '#654321', title: '#A0A0A0', stat: null }) && !cls(c, 1, 'active-toggle') && cls(c, 1, 'has-dark-bg'), colorsOf(c, 1));
    attempt(() => c.serverSend({ event: 'updateKey', keyIndex: 8, key: { bgColor: '#1C1D25', borderColor: '#2D303E', titleColor: '#FFFFFF' } }));
    check(`${name}: updateKey: o neutro da V1 também não vira cor inline`, eq(colorsOf(c, 8), none) && !cls(c, 8, 'has-dark-bg'), colorsOf(c, 8));
    attempt(() => c.serverSend({ event: 'updateKey', keyIndex: 7, key: { active: true } }));
    check(`${name}: updateKey: bloco de estatística que liga perde as cores do dono`, eq(colorsOf(c, 7), { bg: '', border: '', title: null, stat: '' }) && cls(c, 7, 'active-toggle'), colorsOf(c, 7));
    attempt(() => c.serverSend({ event: 'updateKey', keyIndex: 6, key: { active: false } }));
    check(`${name}: updateKey: bloco de estatística que desliga recupera as cores do dono`, eq(colorsOf(c, 6), { bg: '#B91C1C', border: '#F87171', title: null, stat: '' }) && !cls(c, 6, 'active-toggle'), colorsOf(c, 6));
    attempt(() => c.serverSend({ event: 'updateKey', keyIndex: 4, key: { active: false } }));
    check(`${name}: updateKey: mudo sem estar ligado continua sem cor inline`, eq(colorsOf(c, 4), none) && cls(c, 4, 'key-muted') && !cls(c, 4, 'active-toggle'), colorsOf(c, 4));
    check(`${name}: cores pelo updateKey, nos mesmos nós`, c.keys().every((k, i) => k === nodesC[i]));
    // Cinzas de título da V1 (#9CA3AF, #4B5563) que o perfil embutido do TeamSpeak manda com o fundo neutro (TS Offline,
    // Sem canais, canal que não é o atual, Transmissão desligada, Quem fala parado): feitos para o #1C1D25, somem no vidro
    // do dia. Sem fundo próprio viram o texto secundário do tema; com fundo próprio do dono, o cinza fica
    const grayTitle = { bg: '', border: '', title: 'var(--k-text-2)', stat: null };
    const g = loadDeck(Object.assign({ now: at(12) }, extra));
    attempt(() => g.serverSend({ event: 'loadProfile', id: 'teamspeak', name: 'TS', rows: 3, cols: 5, keys: [
        { index: 0, title: 'TS Offline', icon: null, badge: 'OFF', badgeColor: '#6B7280', borderColor: '#2D303E', bgColor: '#1C1D25', titleColor: '#9CA3AF', actionId: 'ts:status', active: false },
        { index: 1, title: 'Sem canais', actionId: '', badge: null, bgColor: '#1C1D25', borderColor: '#2D303E', titleColor: '#4B5563', active: false },
        { index: 2, title: '· Canal', actionId: 'ts:channel:2', badgeColor: '#4B5563', bgColor: '#1c1d25', borderColor: '#2d303e', titleColor: '#9ca3af', active: false },
        { index: 3, title: 'Dono', actionId: 'a:3', bgColor: '#123456', borderColor: '#654321', titleColor: '#9CA3AF' },
        { index: 4, title: 'Geral', actionId: 'ts:channel:1', badge: '2', badgeColor: '#1D4ED8', bgColor: '#174C7E', borderColor: '#60A5FA', titleColor: '#FFFFFF', active: true },
        { index: 5, title: 'Sem fundo', actionId: 'a:5', titleColor: '#9CA3AF' }] }));
    check(`${name}: dia: cinzas da V1 no fundo neutro viram o texto secundário do tema (TS Offline, Sem canais, minúsculas)`,
        temaOf(g) === 'dia' && [0, 1, 2].every((i) => eq(colorsOf(g, i), grayTitle) && !cls(g, i, 'has-dark-bg')), [0, 1, 2].map((i) => [colorsOf(g, i), g.el('deck-key-' + i).className]));
    check(`${name}: cinza da V1 sem fundo nenhum também vira o texto secundário`, eq(colorsOf(g, 5), grayTitle) && !cls(g, 5, 'has-dark-bg'), colorsOf(g, 5));
    check(`${name}: cinza sobre fundo próprio do dono fica inline, com has-dark-bg`, eq(colorsOf(g, 3), { bg: '#123456', border: '#654321', title: '#9CA3AF', stat: null }) && cls(g, 3, 'has-dark-bg'), colorsOf(g, 3));
    check(`${name}: canal atual aceso, sem cor inline`, eq(colorsOf(g, 4), none) && cls(g, 4, 'active-toggle'), colorsOf(g, 4));
    attempt(() => g.serverSend({ event: 'updateKey', keyIndex: 4, key: { badgeColor: '#4B5563', bgColor: '#1C1D25', borderColor: '#2D303E', titleColor: '#9CA3AF', active: false } }));
    check(`${name}: updateKey: o canal que deixa de ser o atual fica com o texto secundário, sem has-dark-bg`, eq(colorsOf(g, 4), grayTitle) && !cls(g, 4, 'active-toggle') && !cls(g, 4, 'has-dark-bg'), colorsOf(g, 4));
    attempt(() => g.serverSend({ event: 'updateKey', keyIndex: 4, key: { badgeColor: '#1D4ED8', bgColor: '#174C7E', borderColor: '#60A5FA', titleColor: '#FFFFFF', active: true } }));
    check(`${name}: updateKey: e volta a acender sem cor inline`, eq(colorsOf(g, 4), none) && cls(g, 4, 'active-toggle'), colorsOf(g, 4));
    check(`${name}: pele sem erro no console`, [d, cel, ipad, c, g].concat(tall).every((x) => x.errors.length === 0), [d, cel, ipad, c, g].concat(tall).map((x) => x.errors).filter((e) => e.length));
}
// html.nova: o vidro com desfoque (backdrop-filter) só nos navegadores novos; o iPad 2 (legado, sem grid) e o Chrome 81
// (sem gap em flex) ficam de fora
{
    const modern = loadDeck({ now: at(12) });
    check('html.nova no app.js moderno e não no legado', htmlNova(modern) && !htmlNova(loadDeck({ legacy: true, noGrid: true, now: at(12) })));
    check('html.nova fora do Chrome 81 (sem gap em flex) e do iPad 2 (sem grid nem gap em flex)', !htmlNova(loadDeck({ noFlexGap: true, now: at(12) })) && !htmlNova(loadDeck({ legacy: true, noGrid: true, noFlexGap: true, now: at(12) })));
}

// ---------------------------------------------------------------- regras estáticas
check('folha sem a linha Escuro/Claro da V1',!/id="theme-seg"/.test(indexHtml) && !/data-theme-value/.test(indexHtml));
{
    const row = /<div class="segmented[^"]*" role="group" aria-labelledby="tema-label" id="tema-seg">([\s\S]*?)<\/div>/.exec(indexHtml);
    const buttons = row ? (row[1].match(/<button[^>]*>[^<]*<\/button>/g) || []) : [];
    check('folha com a linha do tema do aparelho: Igual ao PC, Dia, Noite e Madrugada', /<span class="sheet-label" id="tema-label">Tema<\/span>/.test(indexHtml) &&
        eq(buttons.map((b) => [(/data-tema-value="([^"]*)"/.exec(b) || [])[1], b.replace(/<[^>]*>/g, '')]), [['pc', 'Igual ao PC'], ['dia', 'Dia'], ['noite', 'Noite'], ['madrugada', 'Madrugada']]), buttons);
    check('folha: a linha da fonte fica, depois da do tema', /id="font-seg"/.test(indexHtml) && indexHtml.indexOf('id="tema-seg"') > 0 && indexHtml.indexOf('id="tema-seg"') < indexHtml.indexOf('id="font-seg"'));
}
check('app.js sem o tema da V1 (THEME_KEY, applyTheme, matdeck.theme, data-theme)', !/THEME_KEY\b|applyTheme\(|matdeck\.theme\b|data-theme\b/.test(appSrc));
check('app.js: applyTema a cada minuto', /setInterval\(applyTema, THEME_TICK_MS\)/.test(appSrc) && /const THEME_TICK_MS = 60000;/.test(appSrc));
check('app.legacy.js regenerado com o tema novo', /function pickTheme\(/.test(legacySrc) && /function applyTema\(/.test(legacySrc) && !/applyTheme\(/.test(legacySrc));
check('deckConfig leva tema e horários', eq(deckConfigFor({ tema: 'noite' }), { perfilCelular: 'por-linha', tema: 'noite', temaHorarios: { dia: '06:00', noite: '18:00', madrugada: '00:00' }, paginas: 'faces-e-perfis' }));

// Pele das teclas (Tarefa 10): tokens --k-* por tema, vidro, "Ligado acende", mudo, ícones, papel de parede e fonte
const css = read('style.css');
{
    const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
    // Regras sem chaves dentro (as de dentro de @media/@supports também), com o seletor normalizado
    const rules = [];
    for (let m, re = /([^{}]+)\{([^{}]*)\}/g; (m = re.exec(flat));) rules.push({ sel: m[1].replace(/\s+/g, ' ').trim(), body: m[2].replace(/\s+/g, ' ') });
    const block = (sel) => (rules.find((r) => r.sel === sel) || { body: '' }).body;
    const has = (sel, re) => re.test(block(sel));
    check('mudo é #DC2626', /\.deck-key\.key-muted\s*\{[^}]*background-color:\s*#DC2626/i.test(css));
    check('ligado é branco', /--k-lit-bg:\s*#fff/i.test(css));
    check('madrugada: ligado escuro', /\[data-tema="madrugada"\][^{]*\{[^}]*--k-lit-bg:\s*#4f0e09/i.test(css));
    check('pilha de fontes', css.includes('-apple-system, BlinkMacSystemFont, "Adwaita Sans", "Inter", "Helvetica Neue", sans-serif'));
    check('sem tema claro da V1', !/data-theme="light"/.test(css));
    check('ícone escurece no dia e no aceso', /\[data-tema="dia"\][^{]*\.key-icon[^{]*\{[^}]*filter/.test(css) && /\.active-toggle[^{]*\.key-icon[^{]*\{[^}]*filter/.test(css));

    // Tokens: os da noite em :root e [data-tema="noite"], e os três temas definem os mesmos nomes
    const NAMES = ['--k-text', '--k-text-2', '--k-glass', '--k-glass-border', '--k-glass-shadow', '--k-lit-bg', '--k-lit-text', '--k-lit-shadow',
        '--k-mute-bg', '--k-mute-text', '--k-alert', '--k-alert-crit', '--k-wall'];
    const tokens = (body) => (body.match(/--k-[\w-]+(?=\s*:)/g) || []).sort();
    const noite = block(':root, [data-tema="noite"]'), dia = block('[data-tema="dia"]'), madrugada = block('[data-tema="madrugada"]');
    check('tokens: os nomes da pele nos três temas (noite em :root)', NAMES.every((n) => tokens(noite).includes(n)), NAMES.filter((n) => !tokens(noite).includes(n)));
    check('tokens: dia e madrugada definem os mesmos nomes que a noite', eq(tokens(dia), tokens(noite)) && eq(tokens(madrugada), tokens(noite)), { noite: tokens(noite), dia: tokens(dia), madrugada: tokens(madrugada) });
    const used = Array.from(new Set(flat.match(/var\(--k-[\w-]+/g) || [])).map((v) => v.slice(4));
    check('tokens: todo var(--k-*) usado tem valor nos três temas', used.length > 0 && used.every((n) => tokens(noite).includes(n)), used.filter((n) => !tokens(noite).includes(n)));
    const value = (body, name) => { const m = new RegExp(name + '\\s*:\\s*([^;]+)').exec(body); return m ? m[1].trim() : null; };
    check('tokens: valores da tabela "Cores por tema" (texto)', value(noite, '--k-text') === 'rgba(255, 255, 255, 0.96)' && value(dia, '--k-text') === '#17203a' && value(madrugada, '--k-text') === '#b8322a',
        [value(noite, '--k-text'), value(dia, '--k-text'), value(madrugada, '--k-text')]);
    check('tokens: aceso #fff com texto #17203a; na madrugada #4f0e09, borda #5e130c e glifo #e8503f',
        value(noite, '--k-lit-bg') === '#fff' && value(dia, '--k-lit-bg') === '#fff' && value(noite, '--k-lit-text') === '#17203a' && value(dia, '--k-lit-text') === '#17203a' &&
        value(madrugada, '--k-lit-bg') === '#4f0e09' && value(madrugada, '--k-lit-border') === '#5e130c' && value(madrugada, '--k-lit-text') === '#e8503f');
    check('tokens: mudo #DC2626 com texto #fff; na madrugada #7a170e com glifo #ff6a55',
        /^#dc2626$/i.test(value(noite, '--k-mute-bg') || '') && value(noite, '--k-mute-text') === '#fff' && value(madrugada, '--k-mute-bg') === '#7a170e' && value(madrugada, '--k-mute-text') === '#ff6a55');
    check('tokens: alerta e crítico de cada tema', value(noite, '--k-alert') === '#ffb340' && value(noite, '--k-alert-crit') === '#ff6b5e' && value(dia, '--k-alert') === '#833900' &&
        value(dia, '--k-alert-crit') === '#a51f14' && value(madrugada, '--k-alert') === '#ff4636' && value(madrugada, '--k-alert-crit') === '#ff4636');
    check('papel de parede: Mesa na noite e no dia, madrugada chapada #0a0000', /#161c52/.test(value(noite, '--k-wall') || '') && /#9fb6e6/.test(value(dia, '--k-wall') || '') &&
        value(madrugada, '--k-wall') === 'none' && value(madrugada, '--k-wall-color') === '#0a0000');
    check('papel de parede no fundo do body, com a cor chapada embaixo', has('body', /background-color: var\(--k-wall-color\)/) && has('body', /background-image: var\(--k-wall\)/), block('body'));
    check('fonte no body', has('body', /font-family: -apple-system, BlinkMacSystemFont, "Adwaita Sans", "Inter", "Helvetica Neue", sans-serif/), block('body'));

    // Vidro, aceso, mudo e raio
    const key = block('.deck-key');
    check('vidro: .deck-key com o preenchimento, a borda, a sombra e o texto dos tokens', /background-color: var\(--k-glass\)/.test(key) && /border: 1px solid var\(--k-glass-border\)/.test(key) &&
        /box-shadow: var\(--k-glass-shadow\)/.test(key) && /color: var\(--k-text\)/.test(key), key);
    check('vidro: reflexo nos 45% de cima só na noite', /background-image: linear-gradient\(rgba\(255, 255, 255, 0\.12\), rgba\(255, 255, 255, 0\) 45%\)/.test(key) &&
        /background-image: none/.test(block('[data-tema="dia"] .deck-key, [data-tema="madrugada"] .deck-key')));
    check('raio: a .deck-key sem border-radius fixo (vem do placeRect)', !/border-radius/.test(key), key);
    // Tarefa 13: nenhuma regra dá raio à própria tecla do fader alto (o placeRect grava o da spec); a tampa do AUTO
    // acompanha o topo da tecla, e o trilho de dentro continua em cápsula
    const tallSelf = rules.filter((r) => r.sel.split(',').some((s) => /\.key-tall(:[\w-]+)*$/.test(s.trim())));
    const autoCap = block('.deck-key.key-tall .key-auto-btn');
    check('raio: o fader alto sem pílula e a tampa do AUTO herda o raio da tecla',
        tallSelf.length > 0 && tallSelf.every((r) => !/border-radius/.test(r.body)) && !/999px/.test(autoCap) &&
        /border-top-left-radius: inherit/.test(autoCap) && /border-top-right-radius: inherit/.test(autoCap) && has('.key-slider-track', /border-radius: 999px/),
        { tallSelf: tallSelf.map((r) => r.sel + ' { ' + r.body + ' }'), autoCap });
    // Player (Tarefa 13): a sombra escura do título e do artista só sobre a capa; no vidro claro do dia, na tecla acesa e
    // na madrugada ela virava um halo preto em volta do texto ("Nenhum player")
    const mediaText = (s) => /\.key-stat-media-(title|artist)\b/.test(s);
    const shadowed = [];
    rules.forEach((r) => { if (/text-shadow/.test(r.body)) r.sel.split(',').forEach((s) => { if (mediaText(s)) shadowed.push(s.trim()); }); });
    check('player: sem text-shadow no título e no artista fora da capa',
        !/text-shadow/.test(block('.key-stat-media-title')) && !/text-shadow/.test(block('.key-stat-media-artist')) &&
        shadowed.every((s) => /\.has-cover\b/.test(s)) && shadowed.some((s) => /\.key-stat-media-title$/.test(s)) && shadowed.some((s) => /\.key-stat-media-artist$/.test(s)), shadowed);
    // Volume (Tarefa 13): a parte cheia do fader é a linha "volume" da prévia (NOTES, "Cores por tema"), não o texto da
    // tecla; na madrugada a pílula vermelha viva era o ponto mais claro da tela. Na acesa, na muda e no fundo escuro do
    // dono ela segue o texto da tecla, como antes
    check('volume: --k-fill da prévia nos três temas e a parte cheia usa o token',
        value(noite, '--k-fill') === 'rgba(255, 255, 255, 0.92)' && value(dia, '--k-fill') === '#fff' && value(madrugada, '--k-fill') === '#4f0e09' &&
        has('.key-slider-track .key-slider-fill', /background: var\(--k-fill\)/) && has('.key-slider-track.key-slider-track-h .key-slider-fill', /background: var\(--k-fill\)/),
        [value(noite, '--k-fill'), value(dia, '--k-fill'), value(madrugada, '--k-fill'), block('.key-slider-track .key-slider-fill'), block('.key-slider-track.key-slider-track-h .key-slider-fill')]);
    check('volume: na acesa, na muda e no fundo escuro do dono a parte cheia segue o texto da tecla',
        value(block('.deck-key.active-toggle:not(.key-muted)'), '--k-fill') === 'var(--k-lit-text)' && value(block('.deck-key.key-muted'), '--k-fill') === 'var(--k-mute-text)' &&
        value(block('.deck-key.has-dark-bg'), '--k-fill') === value(block('.deck-key.has-dark-bg'), '--k-text'),
        [value(block('.deck-key.active-toggle:not(.key-muted)'), '--k-fill'), value(block('.deck-key.key-muted'), '--k-fill'), value(block('.deck-key.has-dark-bg'), '--k-fill')]);
    // Folha (Tarefa 13): a 320 px "Igual ao PC" quebrava em duas linhas; abaixo de 360 px os botões do tema apertam o
    // padding e não quebram. Nas larguras maiores, a regra de antes
    {
        const narrow = /@media \(max-width: 359px\) \{([\s\S]*?)\n\}/.exec(flat);
        const narrowBody = narrow ? narrow[1].replace(/\s+/g, ' ') : '';
        const base = /\.segmented-wide button\s*\{/.exec(flat);
        check('folha: abaixo de 360 px a linha do tema não quebra',
            /\.segmented-wide button \{ padding: 0 5px; white-space: nowrap; \}/.test(narrowBody) && !!base && narrow.index > base.index &&
            block('.segmented-wide button').trim() === 'flex: 1 1 auto; padding: 0 8px;', { narrowBody, base: block('.segmented-wide button') });
    }
    const lit = block('.deck-key.active-toggle:not(.key-muted)');
    check('aceso: preenchimento, borda e sombra dos tokens, sem reflexo, e o texto de dentro escuro', /background-color: var\(--k-lit-bg\)/.test(lit) && /background-image: none/.test(lit) &&
        /border-color: var\(--k-lit-border\)/.test(lit) && /box-shadow: var\(--k-lit-shadow\)/.test(lit) && /--k-text: var\(--k-lit-text\)/.test(lit) && /--k-text-2: var\(--k-lit-text-2\)/.test(lit), lit);
    const mute = block('.deck-key.key-muted');
    check('mudo: vermelho inteiro, sem reflexo, texto branco', /background-color: #DC2626/i.test(mute) && /background-image: none/.test(mute) && /border-color: #DC2626/i.test(mute) && /--k-text: var\(--k-mute-text\)/.test(mute), mute);
    check('mudo na madrugada pelos tokens', has('[data-tema="madrugada"] .deck-key.key-muted', /background-color: var\(--k-mute-bg\)/));
    check('sem o fundo de bloco da V1 (o bloco de estatística é vidro como as outras)', !/background/.test(block('.deck-key.key-stat-tile')), block('.deck-key.key-stat-tile'));

    // Ícones: tabela tema x estado. Escurece no dia (menos no mudo e no fundo escuro do dono) e no aceso (menos na
    // madrugada e no mudo); na madrugada, avermelhado
    const INVERT = /-webkit-filter: invert\(0\.85\) hue-rotate\(180deg\); filter: invert\(0\.85\) hue-rotate\(180deg\)/;
    const invertSels = rules.filter((r) => INVERT.test(r.body)).map((r) => r.sel).join(', ');
    check('ícones: o dia escurece menos no mudo, no fundo escuro do dono e na imagem que ocupa a tecla',
        invertSels.includes('[data-tema="dia"] .deck-key:not(.has-dark-bg):not(.key-image-fill):not(.key-muted) .key-icon'), invertSels);
    check('ícones: o aceso escurece fora da madrugada e menos no mudo', invertSels.includes(':root:not([data-tema="madrugada"]) .deck-key.active-toggle:not(.key-muted):not(.key-image-fill) .key-icon'), invertSels);
    check('ícones: avermelhados na madrugada', rules.some((r) => r.sel === '[data-tema="madrugada"] .deck-key:not(.key-image-fill) .key-icon' && /-webkit-filter: sepia\(1\) saturate\(6\) hue-rotate\(-50deg\) brightness\(0\.75\); filter: sepia\(1\)/.test(r.body)));

    // backdrop-filter: só em @supports, atrás de html.nova e fora do aceso e do mudo; 140% na noite e 160% no dia
    const sup = /@supports \(\(-webkit-backdrop-filter: blur\(1px\)\) or \(backdrop-filter: blur\(1px\)\)\) \{([\s\S]*?)\n\}/.exec(flat);
    const supBody = sup ? sup[1].replace(/\s+/g, ' ') : '';
    check('vidro com desfoque em @supports, atrás de html.nova, fora do aceso e do mudo', /html\.nova \.deck-key:not\(\.active-toggle\):not\(\.key-muted\)[^{]*\{ -webkit-backdrop-filter: blur\(18px\) saturate\(140%\); backdrop-filter: blur\(18px\) saturate\(140%\);/.test(supBody) &&
        /html\.nova\[data-tema="dia"\] \.deck-key:not\(\.active-toggle\):not\(\.key-muted\)[^{]*\{ -webkit-backdrop-filter: blur\(18px\) saturate\(160%\); backdrop-filter: blur\(18px\) saturate\(160%\);/.test(supBody), supBody);
    // Qual backdrop-filter vale em cada tecla, como o navegador decide: a regra de maior especificidade e, no empate, a
    // última (seletores casados no DOM falso, com html.nova). Na madrugada nenhuma tecla fica com desfoque
    {
        const spec = (sel) => {
            const s = sel.replace(/:not\(/g, ' ').replace(/\)/g, ' ');
            return (s.match(/#[\w-]+/g) || []).length * 10000 + (s.match(/\.[\w-]+|\[[^\]]+\]|:[\w-]+/g) || []).length * 100 + (s.match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) || []).length;
        };
        const cands = [];
        rules.forEach((r, order) => {
            const m = /(?:^|;)\s*backdrop-filter:\s*([^;]+)/.exec(r.body);
            if (m) r.sel.split(',').forEach((sel) => cands.push({ sel: sel.trim(), val: m[1].trim(), order }));
        });
        const glass = loadDeck({ now: at(12) });
        attempt(() => glass.serverSend({ event: 'loadProfile', id: 'pg', name: 'PG', rows: 2, cols: 3, keys: [
            { index: 0, actionId: 'a:0', title: 'Neutra' }, { index: 1, actionId: 'a:1', title: 'Ligada', active: true },
            { index: 2, actionId: 'a:2', title: 'Muda', bgColor: '#DC2626' }, { index: 3, actionId: 'a:3', title: 'Dono', bgColor: '#123456' }] }));
        const html = glass.doc.documentElement;
        const winner = (i) => {
            const el = glass.el('deck-key-' + i);
            const hits = cands.filter((c) => { try { return el.matches(c.sel); } catch (e) { return false; } });
            hits.sort((a, b) => spec(a.sel) - spec(b.sel) || a.order - b.order);
            return hits.length ? hits[hits.length - 1].val : '';
        };
        const table = {};
        for (const tema of ['noite', 'dia', 'madrugada']) {
            html.setAttribute('data-tema', tema);
            table[tema] = [0, 1, 2, 3, 4].map(winner);
        }
        const off = (v) => v === '' || v === 'none';
        check('desfoque que vale por tema: noite 140% e dia 160% no vidro (também no fundo do dono), nada no aceso, no mudo e no vazio',
            htmlNova(glass) && eq(table.noite.filter((v, i) => i === 0 || i === 3), ['blur(18px) saturate(140%)', 'blur(18px) saturate(140%)']) &&
            eq(table.dia.filter((v, i) => i === 0 || i === 3), ['blur(18px) saturate(160%)', 'blur(18px) saturate(160%)']) &&
            [1, 2, 4].every((i) => off(table.noite[i]) && off(table.dia[i])) && cls(glass, 4, 'key-empty'), table);
        check('desfoque que vale por tema: na madrugada nenhuma tecla tem desfoque', table.madrugada.every(off), table.madrugada);
    }

    // As teclas não usam os tokens da V1 (a folha, os avisos, o HUD e o cartão continuam com eles em todos os temas)
    const V1 = /var\(--(bg|surface|surface-2|border|border-hover|text|muted|faint|accent|accent-soft|accent-strong|danger|danger-soft|key-empty-bg)\)/;
    const inKey = (sel) => /\.deck-key\b|(^|[\s,])\.key-/.test(sel);
    const v1InKeys = rules.filter((r) => inKey(r.sel) && V1.test(r.body)).map((r) => r.sel);
    check('teclas sem os tokens da V1', v1InKeys.length === 0, v1InKeys);
    check('interface fora das teclas continua com os tokens da V1', /var\(--surface\)/.test(block('.sheet')) && /var\(--surface-2\)/.test(block('.toast')) && /var\(--surface\)/.test(block('.stat-card')));
}

console.log(`\n${total} verificações, ${fails} falha(s)`);
console.log(fails ? `${fails} falha(s)` : 'Tudo OK');
process.exit(fails ? 1 : 0);
