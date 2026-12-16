// Filtro que protege a bomba e a AIO do fader de ventoinhas (server/src/fanControl.js, fans.excludePattern), sem rede:
//  - um padrão válido filtra os canais pelo rótulo ou pelo nome;
//  - um padrão inválido (regex que não compila, ou valor que não é texto) não desliga a proteção: vale o padrão de fábrica
//    (falhar fechado), e o aviso sai uma vez só;
//  - o campo vazio continua sendo a escolha explícita do dono do PC de não filtrar nada.
// FanControl real com o GET /devices do CoolerControl trocado por um falso. Uso: node fan-exclude.test.js
const path = require('path');

let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const FanControl = require(path.join(__dirname, '..', '..', 'src', 'fanControl.js'));

const chan = (label) => ({ label, speed_options: { fixed_enabled: true, min_duty: 0, max_duty: 100 } });
const DEVICES = { devices: [{ uid: 'd1', name: 'Placa', info: { channels: {
    fan1: chan('Fan 1'), fan2: chan('Fan 2'),
    pump1: chan('Pump Speed'), bomba: chan('Bomba do water cooler'), aio: chan('AIO Radiator Fan')
} } }] };

async function channelsFor(excludePattern) {
    const fc = new FanControl({ get: (section) => (section === 'fans' ? { excludePattern } : {}) });
    fc.api = async () => ({ status: 200, json: DEVICES });
    const warned = [];
    const warn = console.warn;
    console.warn = (...a) => warned.push(a.join(' '));
    try {
        await fc.refreshDevices();
        fc.devicesAt = 0; // o cache de 60 s não vale na segunda leitura
        await fc.refreshDevices();
    } finally { console.warn = warn; }
    return { names: fc.channels.map((c) => c.name).sort(), warned };
}
const SAFE = ['fan1', 'fan2'];
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
    const def = await channelsFor('pump|bomba|aio');
    check('padrão de fábrica: só as ventoinhas, a bomba e a AIO ficam de fora', eq(def.names, SAFE) && !def.warned.length, def);

    const custom = await channelsFor('^Fan 2$');
    check('padrão válido do dono do PC vale como veio (e a bomba entra, porque ele escolheu)', eq(custom.names, ['aio', 'bomba', 'fan1', 'pump1']) && !custom.warned.length, custom);

    const invalid = await channelsFor('(');
    check('regex inválida "(": falha fechado, vale o padrão de fábrica (bomba e AIO continuam de fora)', eq(invalid.names, SAFE), invalid);
    check('e o aviso sai uma vez só, dizendo que usa o padrão de fábrica', invalid.warned.length === 1 && /inválido/.test(invalid.warned[0]) && /pump\|bomba\|aio/.test(invalid.warned[0]), invalid.warned);

    for (const bad of ['[', '*', '?x', '(?<n', '\\']) {
        const r = await channelsFor(bad);
        check(`regex inválida ${JSON.stringify(bad)}: nenhuma bomba ou AIO entra na lista`, eq(r.names, SAFE), r);
    }

    for (const bad of [null, 0, 5, true, {}, []]) {
        const r = await channelsFor(bad);
        check(`valor que não é texto (${JSON.stringify(bad)}): vale o padrão de fábrica`, eq(r.names, SAFE), r);
    }

    const empty = await channelsFor('');
    check('campo vazio é a escolha explícita de não filtrar: todos os canais entram', eq(empty.names, ['aio', 'bomba', 'fan1', 'fan2', 'pump1']) && !empty.warned.length, empty);

    console.log(fails ? `\n${fails} falha(s)` : '\nTudo OK');
    process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('ERRO', e && e.stack); process.exit(1); });
