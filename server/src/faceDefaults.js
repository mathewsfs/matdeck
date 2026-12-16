// Faces da V2 (Mesa, Tocando e Sistema): ids, endereço 'face:<id>' e os documentos padrão, que valem enquanto a face não
// for salva no faces.json. Grades, posições e prio são os da prévia aprovada (test/fixtures/layout-faces-previa.json).
const FACE_IDS = Object.freeze(['mesa', 'tocando', 'sistema']);
const FACE_ADDRESS = /^face:(mesa|tocando|sistema)$/;

function faceAddress(id) {
    return 'face:' + id;
}

/** id da face de um endereço 'face:<id>', ou null para qualquer outra coisa */
function faceIdOf(address) {
    const m = typeof address === 'string' ? FACE_ADDRESS.exec(address) : null;
    return m ? m[1] : null;
}

function spans(w, h) {
    const s = {};
    if (w > 1) s.colSpan = w;
    if (h > 1) s.rowSpan = h;
    return s;
}

function denseKeys(rows, cols, blocks) {
    const keys = [];
    for (let i = 0; i < rows * cols; i++) keys.push({ index: i, title: '' });
    for (const b of blocks) keys[b.index] = { index: b.index, ...b.key, ...spans(b.w, b.h) };
    return keys;
}

/**
 * Documento denso e canônico (o normalize do FaceManager não muda nada). Cada bloco:
 * [uid, ação, título, índice na base, [w, h] na base, prio, índice na larga, [w, h] na larga, vista?]
 */
function face(id, name, rows, cols, papel, blocks) {
    const base = blocks.map(([uid, actionId, title, index, [w, h], prio, , , vista]) =>
        ({ index, w, h, key: { uid, actionId, title, prio, ...(vista ? { vista } : {}) } }));
    const larga = blocks.map(([uid, , , , , , index, [w, h]]) => ({ index, w, h, key: { uid } }));
    return {
        id, name, rows, cols,
        keys: denseKeys(rows, cols, base),
        papel,
        larga: { rows, cols: cols + 1, keys: denseKeys(rows, cols + 1, larga) }
    };
}

const DEFAULT_FACES = {
    mesa: face('mesa', 'Mesa', 4, 6, { fundo: 'indigo' }, [
        ['hora', 'clock:big', 'Hora', 0, [4, 2], 100, 0, [5, 2]],
        ['mic', 'discord:toggle_mute', 'Microfone', 4, [1, 1], 95, 5, [1, 1]],
        ['surdo', 'discord:toggle_deafen', 'Surdo', 5, [1, 1], 90, 6, [1, 1]],
        ['falar', 'discord:ptt', 'Falar', 10, [1, 1], 85, 12, [1, 1]],
        ['focar', 'discord:open', 'Discord', 11, [1, 1], 65, 13, [1, 1]],
        ['agora', 'player:now_playing', 'Tocando agora', 12, [3, 2], 70, 14, [3, 2]],
        ['ctx', 'context:auto', 'Contexto', 15, [3, 2], 80, 17, [4, 2]]
    ]),
    tocando: face('tocando', 'Tocando', 5, 7, { fundo: 'capa' }, [
        ['capa', 'player:now_playing', 'Capa', 0, [4, 4], 90, 0, [4, 4], 'capa'],
        ['prev', 'player:prev', 'Anterior', 28, [1, 1], 96, 32, [1, 1]],
        ['pause', 'player:play_pause', 'Play / Pause', 29, [2, 1], 100, 33, [2, 1]],
        ['next', 'player:next', 'Próxima', 31, [1, 1], 95, 35, [1, 1]],
        ['hora', 'clock:big', 'Hora', 4, [3, 1], 80, 4, [4, 1]],
        ['ctx', 'context:auto', 'Contexto', 11, [3, 1], 65, 12, [4, 1]],
        ['faixa', 'player:now_playing', 'Faixa', 18, [3, 2], 85, 20, [4, 2], 'faixa'],
        ['vol', 'vol_slider:master', 'Volume', 32, [3, 1], 70, 36, [4, 1]]
    ]),
    sistema: face('sistema', 'Sistema', 4, 6, { fundo: 'petroleo' }, [
        ['cpu', 'stats:cpu_temp', 'CPU', 0, [2, 2], 85, 0, [2, 2]],
        ['gpu', 'stats:gpu_temp', 'GPU', 2, [2, 2], 80, 2, [2, 2]],
        ['ram', 'stats:ram', 'RAM', 12, [2, 2], 75, 14, [2, 2]],
        ['ia', 'ai:claude', 'Uso de IA', 14, [2, 2], 70, 16, [2, 2]],
        ['hora', 'clock:big', 'Hora', 4, [2, 1], 100, 4, [3, 1]],
        ['ctx', 'context:auto', 'Contexto', 10, [2, 3], 90, 11, [3, 3]]
    ])
};

// Os padrões são compartilhados: quem precisar mudar um usa uma cópia (o FaceManager.resolve já devolve cópia)
function deepFreeze(o) {
    for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v);
    return Object.freeze(o);
}
deepFreeze(DEFAULT_FACES);

module.exports = { FACE_IDS, DEFAULT_FACES, faceAddress, faceIdOf };
