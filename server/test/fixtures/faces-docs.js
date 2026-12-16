// Documentos das faces como o servidor da fase 3 os manda na `loadFace` (contrato do plano do servidor, "Contrato com o
// plano do deck"), sem o servidor: as três faces densas e canônicas do DEFAULT_FACES, com títulos sintéticos.
//
// faceDocs()            -> { mesa, tocando, sistema }: cópia nova a cada chamada, no formato da mensagem
//                          { event: 'loadFace', id, profile: 'face:<id>', name, rows, cols, keys, papel, larga, rev }
//                          - keys: densas (rows x cols); a ocupante é { index, uid, actionId, title, prio, vista?, colSpan?, rowSpan? },
//                            as células cobertas e vazias são { index, title: '' };
//                          - larga: { rows, cols, keys } com as teclas mescladas à da base de mesmo uid, mais baseIndex; os
//                            spans são os da larga (ausente vale 1, sem herdar da base).
// decorate(msg, uid, f) -> cópia da mensagem com os campos f (active, statHistory, ctx, sliderValue, statImage, statHead,
//                          statSub...) na tecla de mesmo uid, na base e na larga
// ctxKey(estado, partes) -> os campos de uma tecla context:auto decorada: { title, active, ctx: { estado, partes } }
// parte(tipo, extra)    -> uma parte do Contexto sintética, no formato do contrato
// Sem dado pessoal: "Sala A", "Pessoa 1", "Sessão 1".

// uid, ação, título, índice na base [colSpan, rowSpan], prio, índice na larga [colSpan, rowSpan], vista
const ESPEC = {
    mesa: { name: 'Mesa', rows: 4, cols: 6, larga: { rows: 4, cols: 7 }, papel: { fundo: 'indigo' }, blocos: [
        ['hora', 'clock:big', 'Hora', 0, [4, 2], 100, 0, [5, 2]],
        ['mic', 'discord:toggle_mute', 'Microfone', 4, null, 95, 5, null],
        ['surdo', 'discord:toggle_deafen', 'Surdo', 5, null, 90, 6, null],
        ['falar', 'discord:ptt', 'Falar', 10, null, 85, 12, null],
        ['focar', 'discord:open', 'Discord', 11, null, 65, 13, null],
        ['agora', 'player:now_playing', 'Tocando agora', 12, [3, 2], 70, 14, [3, 2]],
        ['ctx', 'context:auto', 'Contexto', 15, [3, 2], 80, 17, [4, 2]]
    ] },
    tocando: { name: 'Tocando', rows: 5, cols: 7, larga: { rows: 5, cols: 8 }, papel: { fundo: 'capa' }, blocos: [
        ['capa', 'player:now_playing', 'Capa', 0, [4, 4], 90, 0, [4, 4], 'capa'],
        ['prev', 'player:prev', 'Anterior', 28, null, 96, 32, null],
        ['pause', 'player:play_pause', 'Play / Pause', 29, [2, 1], 100, 33, [2, 1]],
        ['next', 'player:next', 'Próxima', 31, null, 95, 35, null],
        ['hora', 'clock:big', 'Hora', 4, [3, 1], 80, 4, [4, 1]],
        ['ctx', 'context:auto', 'Contexto', 11, [3, 1], 65, 12, [4, 1]],
        ['faixa', 'player:now_playing', 'Faixa', 18, [3, 2], 85, 20, [4, 2], 'faixa'],
        ['vol', 'vol_slider:master', 'Volume', 32, [3, 1], 70, 36, [4, 1]]
    ] },
    sistema: { name: 'Sistema', rows: 4, cols: 6, larga: { rows: 4, cols: 7 }, papel: { fundo: 'petroleo' }, blocos: [
        ['cpu', 'stats:cpu_temp', 'CPU', 0, [2, 2], 85, 0, [2, 2]],
        ['gpu', 'stats:gpu_temp', 'GPU', 2, [2, 2], 80, 2, [2, 2]],
        ['ram', 'stats:ram', 'RAM', 12, [2, 2], 75, 14, [2, 2]],
        ['ia', 'ai:claude', 'Uso de IA', 14, [2, 2], 70, 16, [2, 2]],
        ['hora', 'clock:big', 'Hora', 4, [2, 1], 100, 4, [3, 1]],
        ['ctx', 'context:auto', 'Contexto', 10, [2, 3], 90, 11, [3, 3]]
    ] }
};

const spans = (s) => (s ? Object.assign(s[0] > 1 ? { colSpan: s[0] } : {}, s[1] > 1 ? { rowSpan: s[1] } : {}) : {});

function montar(id) {
    const e = ESPEC[id];
    const keys = [];
    for (let i = 0; i < e.rows * e.cols; i++) keys.push({ index: i, title: '' });
    const largaKeys = [];
    for (let i = 0; i < e.larga.rows * e.larga.cols; i++) largaKeys.push({ index: i, title: '' });
    for (const [uid, actionId, title, index, span, prio, indexLarga, spanLarga, vista] of e.blocos) {
        const dados = Object.assign({ uid, actionId, title, prio }, vista ? { vista } : {});
        keys[index] = Object.assign({ index }, dados, spans(span));
        // na larga os spans são os dela: ausente vale 1, sem herdar da base
        largaKeys[indexLarga] = Object.assign({ index: indexLarga }, dados, { baseIndex: index }, spans(spanLarga));
    }
    return { event: 'loadFace', id, profile: 'face:' + id, name: e.name, rows: e.rows, cols: e.cols, keys, papel: Object.assign({}, e.papel),
        larga: { rows: e.larga.rows, cols: e.larga.cols, keys: largaKeys }, rev: 1 };
}

function faceDocs() { return { mesa: montar('mesa'), tocando: montar('tocando'), sistema: montar('sistema') }; }

function decorate(msg, uid, fields) {
    const out = JSON.parse(JSON.stringify(msg));
    const lista = out.keys.concat(out.larga ? out.larga.keys : []);
    for (const k of lista) if (k.uid === uid) Object.assign(k, JSON.parse(JSON.stringify(fields)));
    return out;
}

function parte(tipo, extra) {
    const base = {
        pedido: { tipo: 'pedido', sessao: 'Sessão 1', ferramenta: 'Bash', alvo: 'servidor' },
        sessao: { tipo: 'sessao', nome: 'Sessão 1', estado: 'trabalhando', atividade: 'Editando', minutos: 4, prontas: 0, alvo: 'servidor' },
        sessoes: { tipo: 'sessoes', lista: [{ nome: 'Sessão 1', estado: 'trabalhando', atividade: 'Editando', minutos: 4 }, { nome: 'Sessão 2', estado: 'esperando', atividade: 'Pede permissão', minutos: 1 }],
            total: 2, contagem: { trabalhando: 1, esperando: 1, prontas: 0 }, alvo: 'servidor' },
        sala: { tipo: 'sala', nome: 'Sala A', pessoas: [{ nome: 'Pessoa 1', eu: true, falando: false, mudo: false, surdo: false }, { nome: 'Pessoa 2', eu: false, falando: true, mudo: false, surdo: false }], total: 2, alvo: 'servidor' },
        mic: { tipo: 'mic', mudo: false, alvo: 'servidor' },
        cpuAlerta: { tipo: 'cpuAlerta', rotulo: 'CPU', temp: 88, uso: 91, historico: [70, 74, 79, 84, 88], limite: 75, alvo: 'face:sistema' }
    }[tipo];
    return Object.assign({}, base, extra || {});
}

const PARTES = { alerta: ['pedido', 'cpuAlerta'], chamada: ['sala', 'sessao'], calmo: ['sessao'] };
const TITULOS = { alerta: 'Pede permissão', chamada: 'Sala A', calmo: 'Sessão 1' };

function ctxKey(estado, partes) {
    return { title: TITULOS[estado] || '', active: estado === 'alerta', ctx: { estado, partes: partes || (PARTES[estado] || []).map((t) => parte(t)) } };
}

module.exports = { faceDocs, decorate, ctxKey, parte };
