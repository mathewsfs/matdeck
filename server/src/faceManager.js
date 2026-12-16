// faces.json: só as faces que o dono salvou (Mesa, Tocando, Sistema); sem face salva, vale o padrão do faceDefaults.
// Mesmo rev, 409 e lápides dos presets (lápides em faces.revs.json). O init() roda dentro do super(): acceptsStoredId e
// normalize não podem depender de campo posto neste construtor.
const path = require('path');
const { dataDir } = require('./paths');
const PresetManager = require('./presetManager');
const { isOccupant, isValidUid } = require('./docModel');
const { FACE_IDS, DEFAULT_FACES } = require('./faceDefaults');

const FUNDOS = ['indigo', 'petroleo', 'capa', 'liso'];
const MEDIA_IMAGE = /^\/media\/[0-9a-f]{16}\.(gif|png|jpg|webp)$/; // o nome que o POST /api/media gera
const { LIMITS } = PresetManager;

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isFace = (id) => FACE_IDS.includes(id);
const clone = (o) => JSON.parse(JSON.stringify(o));

function normalizePapel(papel) {
    if (!isObject(papel) || !FUNDOS.includes(papel.fundo)) return undefined;
    const out = { fundo: papel.fundo };
    if (typeof papel.imagem === 'string' && MEDIA_IMAGE.test(papel.imagem)) out.imagem = papel.imagem;
    return out;
}

/** span da larga: inteiro >= 2, preso à borda da grade a partir da célula; 1 (ou inválido) é ausente */
function largaSpan(v, room) {
    if (!Number.isInteger(v) || v < 2) return undefined;
    const s = Math.min(v, room);
    return s >= 2 ? s : undefined;
}

/** A larga só posiciona: cada tecla é { index, uid, colSpan?, rowSpan? } de um ocupante da base, sem repetir uid. */
function normalizeLarga(larga, baseKeys) {
    if (!isObject(larga)) return undefined;
    const rows = Math.min(LIMITS.maxRows, Math.max(LIMITS.minRows, parseInt(larga.rows, 10) || 3));
    const cols = Math.min(LIMITS.maxCols, Math.max(LIMITS.minCols, parseInt(larga.cols, 10) || 5));
    const uids = new Set(baseKeys.filter((k) => isOccupant(k) && isValidUid(k.uid)).map((k) => k.uid));
    const src = Array.isArray(larga.keys) ? larga.keys : [];
    const used = new Set();
    const keys = [];
    for (let i = 0; i < rows * cols; i++) {
        const k = src.find((x) => isObject(x) && x.index === i);
        if (!k || !uids.has(k.uid) || used.has(k.uid)) { keys.push({ index: i, title: '' }); continue; }
        used.add(k.uid);
        const key = { index: i, uid: k.uid };
        const w = largaSpan(k.colSpan, cols - (i % cols));
        const h = largaSpan(k.rowSpan, rows - Math.floor(i / cols));
        if (w) key.colSpan = w;
        if (h) key.rowSpan = h;
        keys.push(key);
    }
    return { rows, cols, keys };
}

class FaceManager extends PresetManager {
    constructor(dataPath = path.join(dataDir(), 'faces.json')) {
        super(dataPath, []);
    }

    acceptsStoredId(id) {
        return isFace(id);
    }

    /** previous: a face gravada; sem ela, o padrão (a tecla que chega sem uid herda o do padrão no mesmo índice) */
    normalize(id, data, previous) {
        const input = { ...(data || {}) };
        // Plugins do Stream Deck ficam fora das faces: só os perfis sabem coletar e guardar as teclas deles (nem na prateleira)
        const isPlugin = (k) => isObject(k) && typeof k.actionId === 'string' && k.actionId.startsWith('plugin:');
        if (Array.isArray(input.keys)) input.keys = input.keys.map((k) => (isPlugin(k) ? { index: k.index, title: '' } : k));
        // O doc.fora é validado no PresetManager.normalize (a face herda a chamada)
        if (Array.isArray(input.fora)) input.fora = input.fora.filter((k) => !isPlugin(k));
        const face = super.normalize(id, input, previous || (isFace(id) ? DEFAULT_FACES[id] : undefined));
        delete face.showHardwareHud; // face não tem HUD
        const papel = normalizePapel(face.papel);
        if (papel) face.papel = papel; else delete face.papel;
        const larga = normalizeLarga(face.larga, face.keys);
        if (larga) face.larga = larga; else delete face.larga;
        return face;
    }

    /** a face salva, ou uma cópia do padrão (com o rev da lápide, quando houver); null para id que não é face */
    resolve(id) {
        if (!isFace(id)) return null;
        const saved = this.presets.get(id);
        if (saved) return saved;
        const doc = clone(DEFAULT_FACES[id]);
        const rev = this.revOf(id);
        if (rev > 0) doc.rev = rev;
        return doc;
    }

    isOverridden(id) {
        return isFace(id) && this.presets.has(id);
    }

    savePreset(id, data) {
        if (!isFace(id)) return { ok: false, notFound: true, error: 'Face não encontrada' };
        const result = super.savePreset(id, data);
        if (result.conflict) result.preset = this.resolve(id); // depois de restaurar, o atual é o padrão, não null
        return result;
    }

    /** volta ao padrão: apaga a face salva com lápide rev + 1 (a cópia lida antes dá 409); sem face salva, nada muda */
    restoreDefault(id) {
        if (!isFace(id)) return { ok: false, notFound: true, error: 'Face não encontrada' };
        if (this.presets.has(id)) {
            const r = this.deletePreset(id);
            if (!r.ok) return r;
        }
        return { ok: true, preset: this.resolve(id) };
    }
}

module.exports = FaceManager;
