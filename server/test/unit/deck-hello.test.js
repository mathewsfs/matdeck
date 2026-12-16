// clientHello da V2 (Parte B, Tarefa 7): o deck anuncia caps, palco medido, classe da tela e a página à mostra; o servidor
// saneia (sanitizeDeckHello), guarda no socket (ws._deck) em todo clientHello e mostra ao gerenciador por aparelho
// (listDevices().live, evento `devices` só para os clientes deste PC).
// deckConfig (Parte B, Tarefa 8): os ajustes do deck que vêm de config.ui (ui.deck.perfilCelular) vão numa mensagem nova,
// só para quem anunciou caps com 'layout', depois do clientHello e a cada mudança em config.ui.
// Tema (Parte B, Tarefa 9): o deckConfig leva também ui.tema ('auto' | 'dia' | 'noite' | 'madrugada') e ui.temaHorarios
// (o início de cada tema, HH:MM); o que não for válido vira o padrão, campo a campo.
// Páginas (Fase 3, Tarefa 8): o deckConfig leva também ui.deck.paginas ('faces-e-perfis' | 'so-perfis' | 'so-faces').
//  - parte pura: sanitizeDeckHello, liveDevices e deckConfigFor (também com o config.json editado à mão);
//  - contrato: o hello que o deck manda de verdade (app.js e app.legacy.js no DOM falso) passa inteiro pelo saneamento, e
//    o deckConfig que o servidor monta chega ao deck;
//  - os campos "Perfis no celular", "Tema do deck" e os três inícios do gerenciador (manage.html);
//  - servidor em processo (plataforma darwin com o helper falso) em pastas temporárias, como o deck-reload.test.js.
//  - contrato em processo (Fase 3 do deck, Tarefa 11): o que o servidor real manda às faces (deckConfig, as três loadFace, a
//    resposta ao pageVisible, o updateKey de face) alimenta o deck dos dois bundles, em várias telas e temas, sem texto quebrado.
// Uso: node deck-hello.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');
const fakeHelper = require('../fake-helper');
const { loadDeck } = require('../fake-deck-dom');
const { sanitizeDeckHello, liveDevices, deckConfigFor } = require('../../src/deckHello');
const ConfigStore = require('../../src/config');

let fails = 0, total = 0;
const out = console.log;
const logged = [];
const check = (n, ok, extra) => { total++; out((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
// Objetos que saem do contexto vm são de outro realm: compara pelo JSON
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const attempt = (fn) => { try { return fn(); } catch (e) { return { error: String((e && e.message) || e) }; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 5000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) return false; await sleep(25); } return true; };
const pick = (o, keys) => { const r = {}; for (const k of keys) r[k] = o[k]; return r; };
const NONE = { caps: [], viewport: null, classe: null, pagina: null };
const HOURS = { dia: '06:00', noite: '18:00', madrugada: '00:00' };
const DEFAULT_CFG = { perfilCelular: 'por-linha', tema: 'auto', temaHorarios: HOURS, paginas: 'faces-e-perfis' };

// ---------------------------------------------------------------- saneamento
check('hello V2 saneado', eq(sanitizeDeckHello({ caps: ['layout', 'faces', 3, 'x'.repeat(21)], viewport: { w: 1024, h: 768, safe: [20, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina: { tipo: 'perfil', id: 'default' } }),
    { caps: ['layout', 'faces'], viewport: { w: 1024, h: 768, safe: [20, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina: { tipo: 'perfil', id: 'default' } }));
check('hello V1 = nada anunciado', eq(sanitizeDeckHello({ device: 'Web Client', width: 1024, height: 768 }), NONE));
check('viewport absurdo é descartado', sanitizeDeckHello({ viewport: { w: -1, h: 1e9, safe: [0, 0, 0, 0], dpr: 1 } }).viewport === null);
check('classe desconhecida é descartada', sanitizeDeckHello({ classe: 'tablet' }).classe === null);
check('no máximo 8 caps', sanitizeDeckHello({ caps: Array(9).fill('a') }).caps.length === 8);
check('liveDevices só com aparelho e deck', eq(Object.keys(liveDevices([{ _deviceId: 'a', _deck: { caps: ['layout'] }, readyState: 1 }, { _deviceId: 'b', readyState: 1 }, { _deck: {}, readyState: 1 }])), ['a']));

check('o que não é objeto vira nada anunciado', [null, undefined, 'x', 42, true, []].every((v) => eq(sanitizeDeckHello(v), NONE)));
check('caps que não é lista vira lista vazia', eq(sanitizeDeckHello({ caps: 'layout' }).caps, []) && eq(sanitizeDeckHello({ caps: { 0: 'layout', length: 1 } }).caps, []));
check('caps: só strings de 1 a 20 caracteres, na ordem', eq(sanitizeDeckHello({ caps: ['', 'ok', null, {}, ['layout'], 'x'.repeat(20), 'x'.repeat(21)] }).caps, ['ok', 'x'.repeat(20)]));
check('caps: as 8 primeiras válidas (as inválidas não contam)', eq(sanitizeDeckHello({ caps: [1, 2, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] }).caps, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']));
const vp = (o) => sanitizeDeckHello({ viewport: Object.assign({ w: 390, h: 844, safe: [47, 0, 34, 0], dpr: 3 }, o) }).viewport;
check('viewport do celular passa', eq(vp({}), { w: 390, h: 844, safe: [47, 0, 34, 0], dpr: 3 }));
check('viewport: os limites (10000 e dpr 0.5 e 5) passam', eq(vp({ w: 10000, h: 10000, safe: [10000, 0, 0, 0], dpr: 0.5 }), { w: 10000, h: 10000, safe: [10000, 0, 0, 0], dpr: 0.5 }) && vp({ dpr: 5 }) !== null);
check('viewport: lado 0, acima de 10000, texto ou NaN anula tudo', [{ w: 0 }, { h: 10001 }, { w: '1024' }, { h: NaN }, { w: Infinity }, { w: undefined }].every((o) => vp(o) === null));
check('viewport: safe com 3 ou 5 números, negativo, acima de 10000 ou texto anula tudo',
    [[0, 0, 0], [0, 0, 0, 0, 0], [-1, 0, 0, 0], [0, 10001, 0, 0], [0, 0, '0', 0], [0, 0, 0, NaN]].every((safe) => vp({ safe }) === null));
check('viewport: safe como objeto {t,r,b,l} (não é o formato do fio) anula tudo', vp({ safe: { t: 0, r: 0, b: 0, l: 0 } }) === null);
check('viewport: dpr fora de [0.5, 5] ou ausente anula tudo', [{ dpr: 0.4 }, { dpr: 5.01 }, { dpr: '2' }, { dpr: undefined }].every((o) => vp(o) === null));
check('viewport: campos a mais não passam', eq(Object.keys(vp({ x: 1, safe: [1, 2, 3, 4] }) || {}), ['w', 'h', 'safe', 'dpr']) && eq(vp({ safe: [1, 2, 3, 4] }).safe, [1, 2, 3, 4]));
{
    const safe = [1, 2, 3, 4];
    const s = vp({ safe });
    safe[0] = 99;
    check('viewport: o safe guardado é uma cópia', s.safe[0] === 1);
}
check('classe: as 5 do motor passam', ['tablet-deitado', 'tablet-empe', 'celular-empe', 'celular-deitado', 'celular-baixo'].every((c) => sanitizeDeckHello({ classe: c }).classe === c));
check('classe: chave herdada, lista ou número não passa', ['constructor', '__proto__', 'toString', ['tablet-deitado'], 1].every((c) => sanitizeDeckHello({ classe: c }).classe === null));
const pg = (p) => sanitizeDeckHello({ pagina: p }).pagina;
check('pagina: face e perfil passam, só com tipo e id', eq(pg({ tipo: 'face', id: 'mesa', x: 1 }), { tipo: 'face', id: 'mesa' }) && eq(pg({ tipo: 'perfil', id: 'x'.repeat(64) }), { tipo: 'perfil', id: 'x'.repeat(64) }));
check('pagina: tipo desconhecido, id vazio, longo ou não texto é descartado',
    [{ tipo: 'outro', id: 'a' }, { tipo: 'constructor', id: 'a' }, { tipo: 'perfil', id: '' }, { tipo: 'perfil', id: 'x'.repeat(65) }, { tipo: 'perfil', id: 5 }, { tipo: 'perfil' }, 'perfil', null].every((p) => pg(p) === null));
check('pagina: face fora das três é descartada', [{ tipo: 'face', id: 'perfil' }, { tipo: 'face', id: 'constructor' }].every((p) => pg(p) === null));
check('um campo ruim não derruba os outros', eq(sanitizeDeckHello({ caps: ['layout'], viewport: { w: -1 }, classe: 'celular-empe', pagina: { tipo: 'x' } }), { caps: ['layout'], viewport: null, classe: 'celular-empe', pagina: null }));
{
    const deck = sanitizeDeckHello({ caps: ['layout'], viewport: { w: 1024, h: 768, safe: [0, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina: { tipo: 'perfil', id: 'p1' } });
    const live = liveDevices(new Set([
        { _deviceId: 'a', _deck: deck, readyState: 1 },
        { _deviceId: 'c', _deck: deck, readyState: 3 },
        { _deviceId: 'd', _deck: Object.assign({}, NONE, { caps: ['layout'] }), readyState: 1 },
        { _deviceId: 'd', _deck: Object.assign({}, NONE, { caps: ['layout'], classe: 'celular-empe' }), readyState: 1 }
    ]));
    check('liveDevices aceita o Set de clientes e pula socket fechado', eq(Object.keys(live), ['a', 'd']));
    check('liveDevices traz caps, viewport, classe e página', eq(live.a, deck));
    check('liveDevices: com dois sockets do mesmo aparelho vale o mais novo', live.d.classe === 'celular-empe');
    check('liveDevices sem clientes', eq(liveDevices(new Set()), {}) && eq(liveDevices([null, undefined]), {}));
}
// Fase 3, Tarefa 6: o live conta só quem desenha pelo motor (caps com 'layout'); o gerenciador manda hello sem caps
const MANAGE = sanitizeDeckHello({ event: 'clientHello', device: 'Manage', version: '', width: 1280, height: 800 });
{
    const deck = sanitizeDeckHello({ caps: ['layout', 'faces'], classe: 'tablet-deitado', pagina: { tipo: 'face', id: 'mesa' } });
    const live = liveDevices([{ _deviceId: 'a', _deck: deck, readyState: 1 }, { _deviceId: 'a', _deck: MANAGE, readyState: 1 }]);
    check('liveDevices: o deck e depois o gerenciador do mesmo aparelho: o live continua o do deck', eq(live.a, deck), live);
    check('liveDevices: hello sem layout (deck V1, Android, gerenciador) não entra no live', eq(liveDevices([{ _deviceId: 'b', _deck: NONE, readyState: 1 }, { _deviceId: 'c', _deck: MANAGE, readyState: 1 }]), {}));
}

// ---------------------------------------------------------------- deckConfig (Tarefa 8)
check('padrão por-linha', deckConfigFor({}).perfilCelular === 'por-linha');
// Review Focus 4
check('deckConfig inválido vira o padrão nos dois lados', deckConfigFor({ deck: { perfilCelular: 'xyz' } }).perfilCelular === 'por-linha' &&
    attempt(() => loadDeck({ storage: { 'matdeck.deckConfig': '{quebrado' } }).peek('deckConfig').perfilCelular) === 'por-linha');
check('deckConfigFor: em-fila e por-linha passam', deckConfigFor({ deck: { perfilCelular: 'em-fila' } }).perfilCelular === 'em-fila' && deckConfigFor({ deck: { perfilCelular: 'por-linha' } }).perfilCelular === 'por-linha');
check('deckConfigFor: ui ou deck que não é objeto, valor que não é texto ou chave herdada vira o padrão',
    [undefined, null, 'x', 42, [], { deck: null }, { deck: 'em-fila' }, { deck: ['em-fila'] }, { deck: 42 }, { deck: {} },
        { deck: { perfilCelular: null } }, { deck: { perfilCelular: ['em-fila'] } }, { deck: { perfilCelular: 1 } }, { deck: { perfilCelular: 'EM-FILA' } },
        { deck: { perfilCelular: 'constructor' } }, { deck: { perfilCelular: '__proto__' } }, { deck: { perfilCelular: 'toString' } }].every((ui) => eq(deckConfigFor(ui), DEFAULT_CFG)));
check('deckConfigFor devolve perfilCelular, tema, temaHorarios e paginas, nada além', eq(Object.keys(deckConfigFor({ deck: { perfilCelular: 'em-fila', x: 1 }, tema: 'dia', x: 2 })), ['perfilCelular', 'tema', 'temaHorarios', 'paginas']) &&
    eq(Object.keys(deckConfigFor({ temaHorarios: { madrugada: '01:00', x: '02:00', dia: '07:00' } }).temaHorarios), ['dia', 'noite', 'madrugada']));
// ---------------------------------------------------------------- tema (Tarefa 9)
check('deckConfig leva tema e horários', eq(deckConfigFor({ tema: 'noite' }), { perfilCelular: 'por-linha', tema: 'noite', temaHorarios: HOURS, paginas: 'faces-e-perfis' }));
check('deckConfigFor: os quatro temas passam', ['auto', 'dia', 'noite', 'madrugada'].every((t) => deckConfigFor({ tema: t }).tema === t));
check('deckConfigFor: tema desconhecido, não texto ou chave herdada vira auto',
    ['xyz', 'Dia', 'AUTO', '', null, 1, ['dia'], { dia: 1 }, 'constructor', '__proto__', 'toString'].every((t) => deckConfigFor({ tema: t }).tema === 'auto'));
check('deckConfigFor: horários válidos passam, cada inválido volta ao seu padrão',
    eq(deckConfigFor({ temaHorarios: { dia: '07:30', noite: '23:59', madrugada: '00:01' } }).temaHorarios, { dia: '07:30', noite: '23:59', madrugada: '00:01' }) &&
    ['25:00', '24:00', '6:00', '06:0', '06:60', '06:00:00', ' 06:00', '', null, 360, ['06:00'], { h: 6 }, 'constructor'].every((v) => eq(deckConfigFor({ temaHorarios: { dia: v, noite: '20:00' } }).temaHorarios, { dia: '06:00', noite: '20:00', madrugada: '00:00' })));
check('deckConfigFor: temaHorarios que não é objeto vira os padrões', [null, 'x', 42, ['06:00', '18:00', '00:00'], true].every((h) => eq(deckConfigFor({ temaHorarios: h }).temaHorarios, HOURS)));
check('deckConfigFor: o tema não mexe no perfilCelular', eq(deckConfigFor({ deck: { perfilCelular: 'em-fila' }, tema: 'madrugada', temaHorarios: { noite: '21:00' } }),
    { perfilCelular: 'em-fila', tema: 'madrugada', temaHorarios: { dia: '06:00', noite: '21:00', madrugada: '00:00' }, paginas: 'faces-e-perfis' }));
// ---------------------------------------------------------------- páginas do deck (Fase 3, Tarefa 8)
check('paginas: padrão faces-e-perfis', deckConfigFor({}).paginas === 'faces-e-perfis');
check('paginas: valor inválido ou herdado vira o padrão; válidos passam',
    ['tudo', 'SO-FACES', 'constructor', 3, null].every((v) => deckConfigFor({ deck: { paginas: v } }).paginas === 'faces-e-perfis') &&
    ['faces-e-perfis', 'so-perfis', 'so-faces'].every((v) => deckConfigFor({ deck: { paginas: v } }).paginas === v));
{
    const html = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'manage.html'), 'utf8');
    const sel = /<select id="cfg-ui-deck-paginas" class="form-select" data-path="ui\.deck\.paginas">([\s\S]*?)<\/select>/.exec(html);
    check('gerenciador: select "Páginas do deck" com as três opções, faces-e-perfis primeiro', !!sel && /<label for="cfg-ui-deck-paginas">Páginas do deck<\/label>/.test(html) &&
        (sel[1].match(/value="[^"]*"/g) || []).join() === 'value="faces-e-perfis",value="so-perfis",value="so-faces"');
    check('gerenciador: logo depois de "Perfis no celular", na mesma seção', html.indexOf('id="cfg-ui-deck-paginas"') > html.indexOf('id="cfg-ui-deck-perfil-celular"') && html.indexOf('id="cfg-ui-deck-paginas"') < html.indexOf('<section', html.indexOf('id="cfg-ui-deck-perfil-celular"')));
}
{
    // config.json: o padrão vem do DEFAULTS.ui.deck, e o editado à mão com valor inválido não chega ao deck
    const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'matdeck-deckcfg-'));
    const store = (raw) => { const f = path.join(cfgDir, `c${Math.random().toString(36).slice(2)}.json`); if (raw !== undefined) fs.writeFileSync(f, JSON.stringify(raw)); return new ConfigStore(f); };
    check('config: ui.deck.perfilCelular nasce por-linha', eq(store().get('ui').deck, { perfilCelular: 'por-linha', paginas: 'faces-e-perfis' }) && deckConfigFor(store().get('ui')).perfilCelular === 'por-linha');
    check('config: em-fila gravado passa', deckConfigFor(store({ ui: { deck: { perfilCelular: 'em-fila' } } }).get('ui')).perfilCelular === 'em-fila');
    check('config.json editado à mão com valor inválido vira o padrão', [{ deck: { perfilCelular: 'xyz' } }, { deck: 'em-fila' }, { deck: null }, { deck: { perfilCelular: 3 } }]
        .every((ui) => deckConfigFor(store({ ui }).get('ui')).perfilCelular === 'por-linha'));
    const st = store();
    st.set('ui', { deck: { perfilCelular: 'em-fila' } });
    check('config.set em ui.deck não mexe nos outros campos de ui nem no padrão', st.get('ui').deck.perfilCelular === 'em-fila' && st.get('ui').deckReloadMinutes === 0 && store().get('ui').deck.perfilCelular === 'por-linha');
    check('config: ui.tema nasce auto e ui.temaHorarios com os três inícios', store().get('ui').tema === 'auto' && eq(store().get('ui').temaHorarios, HOURS) && eq(deckConfigFor(store().get('ui')), DEFAULT_CFG));
    check('config: tema e horários gravados passam', eq(deckConfigFor(store({ ui: { tema: 'noite', temaHorarios: { noite: '19:30' } } }).get('ui')), { perfilCelular: 'por-linha', tema: 'noite', temaHorarios: { dia: '06:00', noite: '19:30', madrugada: '00:00' }, paginas: 'faces-e-perfis' }));
    check('config.json editado à mão com tema ou horários inválidos vira o padrão', [{ tema: 'constructor', temaHorarios: null }, { tema: ['dia'], temaHorarios: 'x' }, { tema: 3, temaHorarios: ['06:00'] }, { temaHorarios: { dia: '', noite: 7, madrugada: '24:00' } }]
        .every((ui) => eq(deckConfigFor(store({ ui }).get('ui')), DEFAULT_CFG)), [{ tema: 'constructor', temaHorarios: null }].map((ui) => deckConfigFor(store({ ui }).get('ui'))));
    st.set('ui', { temaHorarios: { noite: '20:00' } });
    check('config.set de um horário só não mexe nos outros nem no padrão', eq(st.get('ui').temaHorarios, { dia: '06:00', noite: '20:00', madrugada: '00:00' }) && st.get('ui').deck.perfilCelular === 'em-fila' && eq(store().get('ui').temaHorarios, HOURS));
    fs.rmSync(cfgDir, { recursive: true, force: true });
}
{
    // gerenciador: Ajustes → Dispositivos, logo depois do campo da recarga, com as duas opções e o padrão entre elas
    const manageHtml = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'manage.html'), 'utf8');
    const sel = /<select id="cfg-ui-deck-perfil-celular" class="form-select" data-path="ui\.deck\.perfilCelular">([\s\S]*?)<\/select>/.exec(manageHtml);
    const opts = sel ? (sel[1].match(/<option value="[^"]*">[^<]*<\/option>/g) || []) : [];
    check('gerenciador: select "Perfis no celular" com data-path ui.deck.perfilCelular', !!sel && /<label for="cfg-ui-deck-perfil-celular">Perfis no celular<\/label>/.test(manageHtml));
    check('gerenciador: as duas opções, por-linha primeiro', eq(opts, ['<option value="por-linha">Cada linha começa uma linha nova</option>', '<option value="em-fila">Em fila, sem buracos</option>']), opts);
    const devices = manageHtml.indexOf('<h3>Dispositivos (acesso ao deck)</h3>');
    const reload = manageHtml.indexOf('data-path="ui.deckReloadMinutes"');
    const field = manageHtml.indexOf('id="cfg-ui-deck-perfil-celular"');
    const nextSection = manageHtml.indexOf('<section', devices);
    check('gerenciador: na seção Dispositivos, depois do campo da recarga', devices > 0 && reload > devices && field > reload && field < nextSection, { devices, reload, field, nextSection });
    check('gerenciador: o padrão do servidor é uma das opções', opts.some((o) => o.indexOf(`value="${deckConfigFor({}).perfilCelular}"`) >= 0));
    // Tema do deck: o select de ui.tema e os três inícios (input type=time), numa seção própria logo depois de Dispositivos
    const temaSel = /<select id="cfg-ui-tema" class="form-select" data-path="ui\.tema">([\s\S]*?)<\/select>/.exec(manageHtml);
    const temaOpts = temaSel ? (temaSel[1].match(/<option value="[^"]*">[^<]*<\/option>/g) || []) : [];
    check('gerenciador: select "Tema" com data-path ui.tema', !!temaSel && /<label for="cfg-ui-tema">Tema<\/label>/.test(manageHtml));
    check('gerenciador: Automático, Dia, Noite e Madrugada, nessa ordem', eq(temaOpts, ['<option value="auto">Automático</option>', '<option value="dia">Dia</option>', '<option value="noite">Noite</option>', '<option value="madrugada">Madrugada</option>']), temaOpts);
    check('gerenciador: o tema padrão do servidor é uma das opções', temaOpts.some((o) => o.indexOf(`value="${deckConfigFor({}).tema}"`) >= 0));
    const times = [['dia', 'Começo do dia'], ['noite', 'Começo da noite'], ['madrugada', 'Começo da madrugada']].map(([k, label]) => ({
        k, input: new RegExp(`<input type="time" id="cfg-ui-tema-${k}" class="form-input" data-path="ui\\.temaHorarios\\.${k}"[^>]*>`).test(manageHtml),
        label: manageHtml.indexOf(`<label for="cfg-ui-tema-${k}">${label}</label>`) >= 0, at: manageHtml.indexOf(`id="cfg-ui-tema-${k}"`) }));
    check('gerenciador: três input type=time rotulados (Começo do dia, da noite e da madrugada)', times.every((t) => t.input && t.label), times);
    const temaSection = manageHtml.indexOf('<h3>Tema do deck</h3>');
    const afterTema = manageHtml.indexOf('<section', temaSection);
    check('gerenciador: na seção Tema do deck, logo depois de Dispositivos e na ordem dia, noite, madrugada', temaSection > nextSection && manageHtml.lastIndexOf('<section', temaSection) === nextSection &&
        manageHtml.indexOf('id="cfg-ui-tema"') > temaSection && times.every((t) => t.at > manageHtml.indexOf('id="cfg-ui-tema"') && t.at < afterTema) && times[0].at < times[1].at && times[1].at < times[2].at,
        { temaSection, nextSection, afterTema, times });
}

// ---------------------------------------------------------------- contrato: o hello real do deck passa inteiro
// O palco do deck guarda as áreas seguras como { t, r, b, l }; no fio elas vão como [t, r, b, l]. Se o formato divergir,
// o servidor anula o viewport inteiro: por isso o hello de verdade passa pelo saneamento aqui
const helloOf = (deck) => deck.sent().filter((m) => m.event === 'clientHello').pop() || {};
for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
    const td = loadDeck(extra);
    check(`${name}: hello do tablet deitado sai do saneamento igual`, eq(sanitizeDeckHello(helloOf(td)),
        { caps: ['layout', 'faces'], viewport: { w: 1024, h: 768, safe: [0, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina: null }), helloOf(td));
    const cp = loadDeck(Object.assign({ w: 390, h: 844, screen: { width: 390, height: 844 }, safe: [47, 0, 34, 0] }, extra));
    check(`${name}: hello do celular em pé (áreas seguras) sai do saneamento igual`, eq(sanitizeDeckHello(helloOf(cp)),
        { caps: ['layout', 'faces'], viewport: { w: 390, h: 844, safe: [47, 0, 34, 0], dpr: 1 }, classe: 'celular-empe', pagina: null }), helloOf(cp));
    attempt(() => cp.serverSend({ event: 'loadProfile', id: 'p1', name: 'P1', rows: 2, cols: 2, keys: [{ index: 0, title: 'Mic', actionId: 'a:0' }] }));
    attempt(() => { cp.resize(844, 390, [0, 47, 21, 47]); cp.tick(2100); });
    check(`${name}: hello da rotação (celular deitado, com a página) sai do saneamento igual`, eq(sanitizeDeckHello(helloOf(cp)),
        { caps: ['layout', 'faces'], viewport: { w: 844, h: 390, safe: [0, 47, 21, 47], dpr: 1 }, classe: 'celular-deitado', pagina: { tipo: 'perfil', id: 'p1' } }), helloOf(cp));
}
for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
    // O deckConfig que o servidor monta (deckConfigFor) chega ao deck do jeito que o deck guarda
    const dc = loadDeck(extra);
    const sentCfg = deckConfigFor({ deck: { perfilCelular: 'em-fila' }, tema: 'noite', temaHorarios: { dia: '07:15', madrugada: '01:00' } });
    attempt(() => dc.serverSend(Object.assign({ event: 'deckConfig' }, sentCfg)));
    check(`${name}: o deckConfig do servidor chega ao deck`, eq(attempt(() => dc.peek('deckConfig')), sentCfg) && eq(JSON.parse(dc.storage['matdeck.deckConfig'] || 'null'), sentCfg) && sentCfg.paginas === 'faces-e-perfis' && dc.errors.length === 0,
        { deckConfig: attempt(() => dc.peek('deckConfig')), storage: dc.storage['matdeck.deckConfig'], errors: dc.errors });
}
{
    const ipad2 = loadDeck({ legacy: true, noGrid: true, noFlexGap: true, standalone: true, envSupported: false });
    check('iPad 2 pela Tela de Início: hello com os 20 px do topo sai do saneamento igual', eq(sanitizeDeckHello(helloOf(ipad2)),
        { caps: ['layout', 'faces'], viewport: { w: 1024, h: 768, safe: [20, 0, 0, 0], dpr: 1 }, classe: 'tablet-deitado', pagina: null }), helloOf(ipad2));
}

// ---------------------------------------------------------------- servidor em processo
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'matdeck-hello-'));
const sock = path.join(tmp, 'h.sock');
const port = 22000 + Math.floor(Math.random() * 1000);
const getJson = (p) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p }, (res) => { let buf = ''; res.on('data', (c) => { buf += c; }); res.on('end', () => { try { resolve(JSON.parse(buf)); } catch (e) { reject(e); } }); }).on('error', reject);
});

(async () => {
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
    const devicesEvents = (c) => c.msgs.filter((m) => m.event === 'devices');
    const hello = (c, extra) => c.ws.send(JSON.stringify(Object.assign({ event: 'clientHello', device: 'Web Client', version: '0.0.0', build: server.assetBuild, width: 1024, height: 768 }, extra)));
    const V2 = { caps: ['layout'], viewport: { w: 1024, h: 768, safe: [0, 0, 0, 0], dpr: 2 }, classe: 'tablet-deitado', pagina: { tipo: 'perfil', id: 'default' } };

    // Pelo loopback o socket é do PC (trusted) e nunca tem aparelho: o aparelho emparelhado é simulado no socket do servidor
    const dev = server.devices.create({ name: 'Tablet de teste', ip: '192.168.0.20' }).device;
    const manager = await open();          // gerenciador: recebe o evento `devices`
    const tablet = await open();
    const srvTablet = serverSide(tablet);
    check('socket do tablet achado no servidor', !!srvTablet);
    if (srvTablet) srvTablet._deviceId = dev.id;
    const before = devicesEvents(manager).length;
    hello(tablet, V2);
    check('servidor guarda o hello no socket', await waitFor(() => [...server.clients].some((c) => c._deck && c._deck.classe === 'tablet-deitado'), 3000));
    check('o socket guarda o hello saneado', !!srvTablet && eq(srvTablet._deck, V2), srvTablet && srvTablet._deck);
    const mine = () => server.listDevices().find((d) => d.id === dev.id) || {};
    check('listDevices traz o que o aparelho anunciou (live) e continua online', mine().online === true && eq(mine().live, V2), mine());
    check('gerenciador recebe devices com o live do aparelho', await waitFor(() => devicesEvents(manager).length > before && eq(((devicesEvents(manager).pop().devices || []).find((d) => d.id === dev.id) || {}).live, V2), 3000),
        devicesEvents(manager).slice(before));
    const api = await getJson('/api/devices').catch((e) => ({ error: e.message }));
    check('GET /api/devices traz o live', eq(((api.devices || []).find((d) => d.id === dev.id) || {}).live, V2), api);
    check('o log do hello continua o mesmo', logged.some((l) => l.indexOf('[Deck] Dispositivo: Web Client (') === 0 && /\[1024x768\]$/.test(l)), logged.filter((l) => /\[Deck\]/.test(l)).slice(-3));
    check('build igual: o tablet não recebe reload', !tablet.msgs.some((m) => m.event === 'reload'), tablet.msgs.filter((m) => m.event === 'reload'));

    // Rotação: o hello novo substitui o guardado e o gerenciador fica sabendo
    const rotated = Object.assign({}, V2, { viewport: { w: 768, h: 1024, safe: [20, 0, 0, 0], dpr: 2 }, classe: 'tablet-empe' });
    const before2 = devicesEvents(manager).length;
    hello(tablet, Object.assign({}, rotated, { width: 768, height: 1024 }));
    check('hello novo (rotação) troca o live', await waitFor(() => eq(mine().live, rotated), 3000), mine().live);
    check('e o gerenciador recebe o devices de novo', await waitFor(() => devicesEvents(manager).length > before2 && ((devicesEvents(manager).pop().devices || []).find((d) => d.id === dev.id) || {}).live.classe === 'tablet-empe', 3000));

    // Hello com tudo inválido: nada derruba, nada guardado além do vazio
    hello(tablet, { caps: 'layout', viewport: { w: -1 }, classe: 'tablet', pagina: { tipo: 'x', id: 1 } });
    check('hello inválido: o live some e a página fica (sem lançar)', await waitFor(() => mine().live === null, 3000) && eq(srvTablet._deck, Object.assign({}, NONE, { pagina: V2.pagina })), [mine().live, srvTablet._deck]);

    // Hello V1 (sem campos novos) de um socket sem aparelho (o do PC): guarda o vazio e não manda devices
    const v1 = await open();
    await sleep(100);
    const before3 = devicesEvents(manager).length;
    v1.ws.send(JSON.stringify({ event: 'clientHello', device: 'Web Client', version: '1.3.1', width: 1024, height: 768 }));
    check('hello V1 guarda o vazio no socket', await waitFor(() => { const s = serverSide(v1); return !!s && eq(s._deck, NONE); }, 3000), serverSide(v1) && serverSide(v1)._deck);
    await sleep(200);
    check('hello de socket sem aparelho não manda devices', devicesEvents(manager).length === before3, devicesEvents(manager).slice(before3));
    check('hello V1 continua recebendo o reload da versão velha (conferência de build igual)', v1.msgs.some((m) => m.event === 'reload' && !m.force), v1.msgs.map((m) => m.event));
    check('o gerenciador (sem hello) não tem _deck', serverSide(manager) && serverSide(manager)._deck === undefined);

    // O aparelho desconecta: sai do ar e o live some
    hello(tablet, V2);
    await waitFor(() => eq(mine().live, V2), 3000);
    tablet.ws.close();
    check('aparelho desconectado: live null e offline', await waitFor(() => mine().online === false && mine().live === null, 3000), mine());

    // ---------------------------------------------------------------- deckConfig (Tarefa 8)
    // Servidor em processo, sockets novos: um V1 (hello sem caps), um com caps ['layout'] e um só com ['faces']
    const got = (c) => c.msgs;
    const last = (list) => list[list.length - 1] || {};
    const configs = (c) => got(c).filter((m) => m.event === 'deckConfig');
    const v2 = await open(), dv1 = await open(), faces = await open();
    hello(v2, V2);
    hello(dv1, {});
    hello(faces, { caps: ['faces'] });
    check('hello com caps recebe deckConfig', await waitFor(() => got(v2).some((m) => m.event === 'deckConfig' && m.perfilCelular === 'por-linha'), 3000), got(v2).map((m) => m.event));
    check('deckConfig leva só o evento e os ajustes', eq(configs(v2)[0], Object.assign({ event: 'deckConfig' }, DEFAULT_CFG)), configs(v2));
    // Os três hellos já chegaram ao servidor; o que fosse para os outros já teria chegado
    await waitFor(() => [dv1, faces].every((c) => { const s = serverSide(c); return !!s && !!s._deck; }), 3000);
    await sleep(200);
    check('hello V1 não recebe deckConfig', !got(dv1).some((m) => m.event === 'deckConfig') && !got(v1).some((m) => m.event === 'deckConfig'), configs(dv1));
    check('caps sem layout não recebe deckConfig', configs(faces).length === 0 && eq(serverSide(faces)._deck.caps, ['faces']), configs(faces));
    check('o gerenciador (sem hello) não recebe deckConfig', configs(manager).length === 0, configs(manager));
    const n1 = configs(v2).length;
    server.config.set('ui', { deck: { perfilCelular: 'em-fila' } });
    check('mudança em ui chega só a quem tem caps', await waitFor(() => configs(v2).length > n1, 3000) && last(configs(v2)).perfilCelular === 'em-fila' && !got(dv1).some((m) => m.event === 'deckConfig'), configs(v2));
    await sleep(200);
    check('mudança em ui: nada para o V1, para caps sem layout nem para o gerenciador', [dv1, v1, faces, manager].every((c) => configs(c).length === 0), [dv1, v1, faces, manager].map((c) => configs(c).length));
    // Hello de novo (rotação, reconexão): o deckConfig de agora vem junto
    const n2 = configs(v2).length;
    hello(v2, Object.assign({}, V2, { classe: 'tablet-empe', viewport: { w: 768, h: 1024, safe: [0, 0, 0, 0], dpr: 2 } }));
    check('hello seguinte recebe o deckConfig de agora', await waitFor(() => configs(v2).length > n2, 3000) && last(configs(v2)).perfilCelular === 'em-fila', configs(v2).slice(n2));
    // O caminho do gerenciador: POST /api/config (Ajustes → Salvar)
    const postJson = (p, obj) => new Promise((resolve) => {
        const body = JSON.stringify(obj);
        const r = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (rs) => {
            let b = ''; rs.on('data', (c) => { b += c; }); rs.on('end', () => { let data = null; try { data = JSON.parse(b); } catch (e) { /* corpo não JSON */ } resolve({ status: rs.statusCode, data }); });
        });
        r.on('error', (e) => resolve({ status: 0, data: { error: e.message } }));
        r.end(body);
    });
    const n3 = configs(v2).length;
    const saved = await postJson('/api/config', { ui: { deck: { perfilCelular: 'por-linha' } } });
    check('POST /api/config com ui.deck.perfilCelular chega ao deck', saved.status === 200 && await waitFor(() => configs(v2).length > n3, 3000) && last(configs(v2)).perfilCelular === 'por-linha', { saved, got: configs(v2).slice(n3) });
    // Valor inválido gravado pela API (ou à mão) chega ao deck como o padrão
    const n4 = configs(v2).length;
    server.config.set('ui', { deck: { perfilCelular: 'xyz' } });
    check('valor inválido em config.ui chega ao deck como o padrão', await waitFor(() => configs(v2).length > n4, 3000) && eq(last(configs(v2)), Object.assign({ event: 'deckConfig' }, DEFAULT_CFG)), configs(v2).slice(n4));
    // Socket fechado no meio: a mudança em ui não lança e segue para quem está aberto
    const v2b = await open();
    hello(v2b, V2);
    await waitFor(() => configs(v2b).length > 0, 3000);
    v2b.ws.close();
    await waitFor(() => !serverSide(v2b) || serverSide(v2b).readyState !== 1, 3000);
    const n5 = configs(v2).length;
    server.config.set('ui', { deck: { perfilCelular: 'em-fila' } });
    check('mudança em ui com socket fechado no meio segue para os abertos', await waitFor(() => configs(v2).length > n5, 3000) && last(configs(v2)).perfilCelular === 'em-fila');
    // Tema pelo gerenciador (Tarefa 9): POST /api/config com ui.tema e um horário só; os outros horários ficam
    const n6 = configs(v2).length;
    const savedTema = await postJson('/api/config', { ui: { tema: 'noite', temaHorarios: { noite: '20:30' } } });
    check('POST /api/config com ui.tema e ui.temaHorarios chega ao deck', savedTema.status === 200 && await waitFor(() => configs(v2).length > n6, 3000) &&
        eq(last(configs(v2)), { event: 'deckConfig', perfilCelular: 'em-fila', tema: 'noite', temaHorarios: { dia: '06:00', noite: '20:30', madrugada: '00:00' }, paginas: 'faces-e-perfis' }), configs(v2).slice(n6));
    // Campo de horário limpo no gerenciador manda '': o deck recebe o padrão daquele horário
    const n7 = configs(v2).length;
    await postJson('/api/config', { ui: { temaHorarios: { noite: '' } } });
    check('horário vazio pelo gerenciador chega ao deck como o padrão', await waitFor(() => configs(v2).length > n7, 3000) && eq(last(configs(v2)).temaHorarios, HOURS), configs(v2).slice(n7));
    await sleep(200);
    check('tema: nada para o V1, para caps sem layout nem para o gerenciador', [dv1, v1, faces, manager].every((c) => configs(c).length === 0), [dv1, v1, faces, manager].map((c) => configs(c).length));
    // Páginas do deck (Fase 3, Tarefa 8): ui.deck.paginas vai no deckConfig, como o perfilCelular
    const n8 = configs(v2).length;
    server.config.set('ui', { deck: { paginas: 'so-faces' } });
    check('paginas: a mudança chega só a quem tem caps layout', await waitFor(() => configs(v2).length > n8, 3000) && last(configs(v2)).paginas === 'so-faces' && configs(dv1).length === 0, configs(v2).slice(n8));
    server.config.set('ui', { deck: { paginas: 'faces-e-perfis' } });


    // ---------------------------------------------------------------- contrato: as faces do servidor real chegam ao deck (Fase 3 do deck, Tarefa 11)
    // O que o servidor monta de verdade (decorado pelas ações reais, com os null e os campos que a fixture não tem) alimenta o
    // deck dos dois bundles; o hello e o pageVisible do deck, por sua vez, vão ao servidor real e a resposta volta ao deck
    {
        const { DEFAULT_FACES, FACE_IDS } = require('../../src/faceDefaults');
        const BAD = /undefined|NaN|\[object/;
        const NOW = Date.UTC(2026, 5, 15, 9, 7, 0);
        const SCREENS = [
            { tag: '1024x768', o: { w: 1024, h: 768, screen: { width: 1024, height: 768 } } },
            { tag: '1180x820', o: { w: 1180, h: 820, screen: { width: 1180, height: 820 } } },
            { tag: '768x1024', o: { w: 768, h: 1024, screen: { width: 768, height: 1024 } } },
            { tag: '390x844', o: { w: 390, h: 844, screen: { width: 390, height: 844 }, safe: [47, 0, 34, 0] } },
            { tag: '844x390', o: { w: 844, h: 390, screen: { width: 390, height: 844 }, safe: [0, 47, 21, 47] } }
        ];
        const TEMAS = ['noite', 'dia', 'madrugada'];
        const blocksOf = (id) => DEFAULT_FACES[id].keys.filter((k) => k.uid && k.actionId);
        const nodesOf = (d, id) => { const r = d.el('face-' + id); return r ? Array.from(r.children) : []; };
        const blob = (el) => el.innerHTML + ' ' + el.className + ' ' + (el.getAttribute('style') || '');
        const facesOf = (list) => list.filter((m) => m.event === 'loadFace');
        // Sem pagina no hello: é o aparelho novo, que ainda não escolheu nada
        const novo = Object.assign({}, V2, { caps: ['layout', 'faces'] });
        delete novo.pagina;

        const fc = await open();
        hello(fc, novo);
        check('faces reais: o hello com caps layout e faces recebe as três loadFace', await waitFor(() => facesOf(got(fc)).length >= 3, 3000), got(fc).map((m) => m.event));
        await sleep(200);
        const stream = got(fc).slice();
        const order = stream.map((m) => m.event === 'loadFace' ? 'face:' + m.id : m.event);
        const iCfg = order.indexOf('deckConfig');
        check('faces reais: deckConfig e depois mesa, tocando, sistema, uma loadFace de cada', iCfg >= 0 && eq(facesOf(stream).map((m) => m.id), FACE_IDS) &&
            order.indexOf('face:mesa') > iCfg && order.indexOf('face:sistema') > order.indexOf('face:tocando') && order.indexOf('face:tocando') > order.indexOf('face:mesa'), order);
        check('faces reais: cada loadFace traz id, profile face:<id>, grade e papel', facesOf(stream).every((m) => m.profile === 'face:' + m.id && m.rows === DEFAULT_FACES[m.id].rows && m.cols === DEFAULT_FACES[m.id].cols &&
            Array.isArray(m.keys) && m.keys.length === m.rows * m.cols && m.papel && typeof m.papel.fundo === 'string' && m.larga && Array.isArray(m.larga.keys)), facesOf(stream).map((m) => [m.id, m.profile, m.rows, m.cols, m.papel]));
        const realCfg = stream.find((m) => m.event === 'deckConfig') || {};
        const realStream = stream.filter((m) => m.event !== 'reload');

        for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
            let vistos = 0, chegou = [], sujo = [], nulo = [], erros = [];
            for (const sc of SCREENS) for (const tema of TEMAS) {
                const d = loadDeck(Object.assign({}, extra, sc.o, { now: NOW, storage: { 'matdeck.tema': tema } }));
                attempt(() => { for (const m of realStream) d.serverSend(m); });
                // o contêiner de cada face tem um nó por bloco do DEFAULT_FACES, com o id da tecla
                for (const id of FACE_IDS) {
                    const want = blocksOf(id).map((k) => 'face-' + id + '-' + k.uid).sort();
                    const have = nodesOf(d, id).map((el) => el.id).sort();
                    if (!eq(want, have)) chegou.push([sc.tag, tema, id, want.length, have.length]);
                }
                for (const el of FACE_IDS.reduce((a, id) => a.concat(nodesOf(d, id)), [])) {
                    vistos++;
                    if (BAD.test(blob(el))) sujo.push([sc.tag, tema, el.id, (BAD.exec(blob(el)) || [])[0]]);
                    if (/\bnull\b/.test(el.textContent)) nulo.push([sc.tag, tema, el.id]);
                }
                if (d.errors.length) erros.push([sc.tag, tema, d.errors.slice(0, 1)]);
                if (sc.tag === '1024x768' && tema === 'noite') {
                    check(`${name}: o deckConfig real chega ao deck com paginas`, eq(attempt(() => d.peek('deckConfig')), pick(realCfg, ['perfilCelular', 'tema', 'temaHorarios', 'paginas'])) && realCfg.paginas === 'faces-e-perfis', attempt(() => d.peek('deckConfig')));
                }
            }
            const total21 = FACE_IDS.reduce((n, id) => n + blocksOf(id).length, 0);
            check(`${name}: a loadFace do servidor chega ao deck (três contêineres, um nó por bloco do DEFAULT_FACES, em 5 telas e 3 temas)`, chegou.length === 0 && vistos === SCREENS.length * TEMAS.length * total21 && erros.length === 0, { vistos, chegou: chegou.slice(0, 3), erros: erros.slice(0, 2) });
            check(`${name}: sem undefined, NaN nem [object com a decoração real, em 5 telas e 3 temas`, sujo.length === 0, sujo.slice(0, 3));
            check(`${name}: sem "null" escrito nos blocos com a decoração real`, nulo.length === 0, nulo.slice(0, 3));
        }

        // O laço inteiro: o hello e o pageVisible que o deck manda de verdade vão ao servidor real, e tudo o que ele responde
        // (loadFace, updateKey de face, telemetria) volta ao deck. Só esses dois eventos sobem: o keyDown acionaria o sistema
        for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
            const d = loadDeck(Object.assign({}, extra, { now: NOW }));
            const link = await open();
            const st = { up: 0, down: 0 };
            const sync = async () => {
                for (let round = 0; round < 3; round++) {
                    const sent = d.sent();
                    for (; st.up < sent.length; st.up++) if (sent[st.up].event === 'clientHello' || sent[st.up].event === 'pageVisible') link.ws.send(JSON.stringify(sent[st.up]));
                    await sleep(150);
                    for (; st.down < link.msgs.length; st.down++) if (link.msgs[st.down].event !== 'reload') attempt(() => d.serverSend(link.msgs[st.down]));
                }
            };
            const pv = () => d.sent().filter((m) => m.event === 'pageVisible').map((m) => m.tipo + ':' + m.id);
            const count = () => FACE_IDS.map((id) => nodesOf(d, id).length);
            const wantCount = FACE_IDS.map((id) => blocksOf(id).length);
            const faceLoads = (id) => link.msgs.filter((m) => m.event === 'loadFace' && m.id === id).length;
            await sync();
            const srvSide = serverSide(link);
            check(`${name}: o hello do deck vai ao servidor real e volta com as três faces desenhadas`, !!srvSide && eq(srvSide._deck.caps, ['layout', 'faces']) && eq(count(), wantCount) && d.errors.length === 0,
                { count: count(), want: wantCount, errors: d.errors, deck: srvSide && srvSide._deck });
            check(`${name}: o aparelho novo abre na Mesa e o servidor passa a vê-la à mostra`, eq(attempt(() => d.peek('shown')), { tipo: 'face', id: 'mesa', n: 0 }) && eq(pv(), ['face:mesa']) &&
                !!srvSide && eq(srvSide._deck.pagina, { tipo: 'face', id: 'mesa' }), { shown: attempt(() => d.peek('shown')), pv: pv(), pagina: srvSide && srvSide._deck.pagina });
            check(`${name}: a loadFace fresca da resposta ao pageVisible entra no lugar, sem laço de pageVisible`, faceLoads('mesa') >= 2 && eq(pv(), ['face:mesa']) && eq(count(), wantCount) && d.errors.length === 0, { loads: faceLoads('mesa'), pv: pv(), count: count() });
            // Deslize para a Sistema: o servidor responde com a loadFace fresca e passa a mandar o updateKey da face
            const keys0 = JSON.stringify(attempt(() => d.peek('keysData')));
            const nUp = link.msgs.length;
            attempt(() => { d.ctx.goTo('face', 'sistema', 0); });
            await sync();
            await waitFor(() => link.msgs.slice(nUp).some((m) => m.event === 'updateKey' && m.profile === 'face:sistema'), 6000);
            await sync();
            const ups = link.msgs.slice(nUp).filter((m) => m.event === 'updateKey' && m.profile === 'face:sistema');
            check(`${name}: o pageVisible da Sistema chega ao servidor e a resposta é a loadFace fresca`, eq(pv(), ['face:mesa', 'face:sistema']) && faceLoads('sistema') >= 2 && eq(srvSide._deck.pagina, { tipo: 'face', id: 'sistema' }), { pv: pv(), loads: faceLoads('sistema') });
            check(`${name}: o servidor manda o updateKey de face com uid (ctx, cpu, gpu, ram) e o deck os aceita no lugar`, ups.length >= 4 && ['ctx', 'cpu', 'gpu', 'ram'].every((u) => ups.some((m) => m.uid === u)) && ups.every((m) => typeof m.keyIndex === 'number' && m.key && typeof m.key === 'object') &&
                eq(count(), wantCount) && d.errors.length === 0, { ups: ups.map((m) => m.uid), count: count(), errors: d.errors });
            check(`${name}: o updateKey de face não toca nas teclas do perfil`, keys0.length > 0 && JSON.stringify(attempt(() => d.peek('keysData'))) === keys0, keys0.slice(0, 80));
            const texts = FACE_IDS.reduce((a, id) => a.concat(nodesOf(d, id)), []);
            check(`${name}: depois do updateKey real, nenhum bloco com undefined, NaN, [object nem null`, texts.every((el) => !BAD.test(blob(el)) && !/\bnull\b/.test(el.textContent)), texts.filter((el) => BAD.test(blob(el)) || /\bnull\b/.test(el.textContent)).map((el) => el.id));
            // Mesma página de novo (voltar do segundo plano, por exemplo): o servidor ignora, nada de loadFace nova
            const nSame = link.msgs.length;
            link.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'sistema' }));
            await sleep(200);
            check(`${name}: pageVisible da mesma página não gera loadFace`, !link.msgs.slice(nSame).some((m) => m.event === 'loadFace'), link.msgs.slice(nSame).map((m) => m.event));
            link.ws.close();
        }

        // A telemetria no formato que o servidor monta de verdade (statUpdateFor de face): CPU, GPU e RAM com a série de 60 s,
        // e a GPU que o driver não expõe, pelo updateKey de face com uid
        {
            const serie = (n, base, amp) => Array.from({ length: n }, (_, i) => Math.round((base + amp * Math.sin(i * 0.4)) * 10) / 10);
            const real = { cpu: { temp: 52, usage: 12 }, gpu: { available: true, temp: 91, usage: 9, vramPercent: 40, vramUsedGB: 4, vramTotalGB: 10 }, ram: { percent: 62, usedGB: 19.2, totalGB: 31 },
                hot: { cpu: false, gpu: true, ram: false }, history: { cpuTemp: serie(60, 52, 3), gpuTemp: serie(60, 88, 4), ramPercent: serie(60, 62, 1), cpuUsage: serie(60, 12, 5), gpuUsage: serie(60, 9, 3) } };
            const semGpu = Object.assign({}, real, { gpu: { available: false, temp: null, usage: null } });
            const idx = (uid) => facesOf(stream).find((m) => m.id === 'sistema').keys.find((k) => k.uid === uid).index;
            for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
                const d = loadDeck(Object.assign({}, extra, { now: NOW, storage: { 'matdeck.tema': 'noite' } }));
                attempt(() => { for (const m of realStream) d.serverSend(m); d.ctx.goTo('face', 'sistema', 0); });
                const up = (stats) => attempt(() => {
                    for (const [uid, actionId] of [['cpu', 'stats:cpu_temp'], ['gpu', 'stats:gpu_temp'], ['ram', 'stats:ram']]) {
                        const key = server.statUpdateFor(actionId, stats, true);
                        d.serverSend({ event: 'updateKey', profile: 'face:sistema', keyIndex: idx(uid), uid, key });
                    }
                });
                up(real);
                const ram = d.el('face-sistema-ram'), cpu = d.el('face-sistema-cpu'), gpu = d.el('face-sistema-gpu');
                check(`${name}: a telemetria real (CPU, GPU e RAM com série de 60 amostras) chega aos blocos da Sistema`, !!ram && /<svg class="chart"/.test(ram.innerHTML) && /62/.test(ram.textContent) && /19\.2/.test(ram.textContent) &&
                    /52/.test(cpu.textContent) && /91/.test(gpu.textContent) && d.errors.length === 0, { ram: ram && ram.textContent, cpu: cpu && cpu.textContent, gpu: gpu && gpu.textContent, errors: d.errors });
                up(semGpu);
                const nodes = ['cpu', 'gpu', 'ram'].map((u) => d.el('face-sistema-' + u));
                check(`${name}: a GPU que o driver não expõe (n/d, série nula) e o resto seguem sem texto quebrado`, nodes.every((el) => el && !BAD.test(blob(el)) && !/\bnull\b/.test(el.textContent)) && /n\/d/.test(nodes[1].textContent) && d.errors.length === 0, nodes.map((el) => el && el.textContent));
            }
        }

        // O Contexto no formato que o servidor monta de verdade (sourcesOf + contextKeyState, com o resumo no formato do
        // ClaudeSessions): as partes que o deck desenha são as do servidor, nas vagas do motor, e o toque de cada parte é um
        // `part` que o resolvePart do servidor conhece
        {
            const ClaudeSessions = require('../../src/claudeSessions');
            const { sourcesOf, contextKeyState, resolvePart } = require('../../src/contextBlock');
            const sess = (name, state, extra) => {
                const o = Object.assign({ id: name, name, state, tool: null, tool_full: null, detail: null, prompt: null, notification_type: null, since: 240, window: null }, extra);
                o.activity = ClaudeSessions.activityText(o);
                return o;
            };
            const PEDIDO = sess('Sessão 4', 'waiting', { notification_type: 'permission_prompt', tool: 'Bash', tool_full: 'Bash', since: 20 });
            const LISTA = [sess('Sessão 1', 'working', { tool: 'Edit', tool_full: 'Edit', detail: 'app.js', since: 240 }), sess('Sessão 2', 'waiting', { since: 60 }), sess('Sessão 3', 'done', { since: 900 })];
            const SALA = { inVoice: true, channelName: 'Sala A', members: [{ me: true, name: 'Eu', speaking: false, mute: true, deaf: false }, { name: 'Pessoa 1', speaking: true }, { name: 'Pessoa 2', mute: true, deaf: true }] };
            const MUITOS = Array.from({ length: 12 }, (_, i) => sess('Sessão ' + (i + 1), ['working', 'waiting', 'done'][i % 3], { since: 30 * i }));
            const STATS = { cpu: { temp: 88, usage: 71 }, gpu: { temp: 91, usage: 33 }, history: { cpuTemp: [60, 65, 70, 80, 88], gpuTemp: [70, 80, 91] } };
            const CENAS = [
                ['calmo sem sessões', {}],
                ['calmo com sessões', { summary: { sessions: LISTA } }],
                ['chamada', { summary: { sessions: LISTA }, room: SALA, muted: true }],
                ['pedido', { summary: { sessions: [PEDIDO].concat(LISTA) } }],
                ['cpu quente', { hot: { cpu: true } }],
                ['gpu quente', { hot: { gpu: true } }],
                ['pedido, sala e cpu quente', { summary: { sessions: [PEDIDO].concat(LISTA) }, room: SALA, muted: false, hot: { cpu: true } }],
                ['extremos (12 sessões, 12 pessoas)', { summary: { sessions: MUITOS }, room: { inVoice: true, channelName: 'Sala B', members: Array.from({ length: 12 }, (_, i) => ({ name: 'Pessoa ' + i, speaking: i === 3 })) } }]
            ];
            const ctxIndex = (id) => (facesOf(stream).find((m) => m.id === id).keys.find((k) => k.uid === 'ctx') || {}).index;
            const tapEl = (d, el) => { d.pointer('pointerdown', el, { id: 1, x: 50, y: 50 }); d.pointer('pointerup', el, { id: 1, x: 50, y: 50 }); };
            for (const [name, extra] of [['app.js', {}], ['app.legacy.js', { legacy: true }]]) {
                let n = 0; const falhas = [], toques = [];
                for (const sc of SCREENS.slice(0, 3)) for (const [tag, input] of CENAS) for (const f of FACE_IDS) {
                    const src = sourcesOf(input);
                    const ks = contextKeyState(f, src, STATS);
                    const d = loadDeck(Object.assign({}, extra, sc.o, { now: NOW, storage: { 'matdeck.tema': 'noite' } }));
                    attempt(() => { for (const m of realStream) d.serverSend(m); d.ctx.goTo('face', f, 0); d.serverSend({ event: 'updateKey', profile: 'face:' + f, keyIndex: ctxIndex(f), uid: 'ctx', key: ks }); });
                    const el = d.el('face-' + f + '-ctx');
                    if (!el) { falhas.push([sc.tag, tag, f, 'sem nó']); continue; }
                    n++;
                    const L = d.ctx.MatDeckLayout;
                    const res = attempt(() => d.peek('faceLayouts.' + f));
                    const tipos = ks.ctx.partes.map((p) => p.tipo);
                    const desenhadas = Array.from(el.querySelectorAll('[data-part]')).map((x) => x.getAttribute('data-part'));
                    const esperado = L.encaixarContexto({ face: f, estado: ks.ctx.estado, tema: 'noite', cel: L.celular(res.classe) }, res.porId.ctx, res.grade, tipos).map((x) => x.tipo);
                    if (!eq(desenhadas, esperado)) falhas.push([sc.tag, tag, f, 'partes', desenhadas, esperado]);
                    // Nenhuma parte do servidor é desconhecida para o deck: o que não cabe nas vagas sai do fim, o resto é desenhado
                    const vagas = L.partesContexto({ face: f, estado: ks.ctx.estado, tema: 'noite', cel: L.celular(res.classe) }, res.porId.ctx, res.grade).length;
                    if (desenhadas.length !== Math.min(tipos.length, vagas)) falhas.push([sc.tag, tag, f, 'partes do servidor que o deck não desenha', tipos, desenhadas, vagas]);
                    if (BAD.test(blob(el)) || /\bnull\b/.test(el.textContent)) falhas.push([sc.tag, tag, f, 'texto quebrado', el.textContent.slice(0, 80)]);
                    if (d.errors.length) falhas.push([sc.tag, tag, f, 'erros', d.errors.slice(0, 1)]);
                    // O toque em cada parte: o part que sobe ao servidor é um que o resolvePart dele entende; a CPU quente leva à Sistema
                    if (sc.tag !== '1024x768') continue;
                    for (const part of desenhadas) {
                        const node = Array.from(el.querySelectorAll('[data-part]')).find((x) => x.getAttribute('data-part') === part);
                        const antes = d.sent().length;
                        tapEl(d, node);
                        const novos = d.sent().slice(antes);
                        const keys = novos.filter((m) => m.event === 'keyDown' || m.event === 'keyUp');
                        if (part === 'cpuAlerta') {
                            toques.push(keys.length === 0 && eq(attempt(() => d.peek('shown')), { tipo: 'face', id: 'sistema', n: 0 }) && resolvePart(f, src, part) === null);
                            attempt(() => d.ctx.goTo('face', f, 0));
                        } else {
                            toques.push(keys.length === 2 && keys.every((m) => m.part === part && m.profile === 'face:' + f && m.keyIndex === ctxIndex(f)) && resolvePart(f, src, part) !== null);
                        }
                    }
                }
                check(`${name}: o Contexto do servidor (8 cenas, 3 faces, 3 telas) tem as partes do servidor nas vagas do motor, sem texto quebrado`, falhas.length === 0 && n === 3 * CENAS.length * FACE_IDS.length, { n, falhas: falhas.slice(0, 3) });
                check(`${name}: o toque numa parte manda o part que o resolvePart do servidor conhece (e a CPU quente vai à Sistema sem tecla)`, toques.length > 20 && toques.every(Boolean), { toques: toques.length, ruins: toques.filter((x) => !x).length });
            }
        }
    }

    v2.ws.close(); dv1.ws.close(); faces.ws.close();
    manager.ws.close(); v1.ws.close();
    await fake.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exitCode = fails ? 1 : 0;
    out(`\n${total} verificações, ${fails} falha(s)`);
    out(fails ? `${fails} falha(s)` : 'Tudo OK');
    process.kill(process.pid, 'SIGTERM');
})().catch((e) => { out('ERRO', e); process.exitCode = 1; process.kill(process.pid, 'SIGTERM'); });
