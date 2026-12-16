// Campos da V2 no documento de teclas (presets e faces): uid estável do bloco, prio, vista e o ajuste por classe.
// Todos são aditivos: a V1 os ignora, e o normalize nunca grava um padrão (sem prio, a tecla continua sem prio).
const crypto = require('crypto');
const layout = require('../web/layout.js');

const AJUSTE_CLASSES = ['tablet-empe', 'celular-empe', 'celular-deitado', 'celular-baixo'];
const VISTAS = ['capa', 'faixa'];
const UID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const AJUSTE_FIELDS = { c: 0, r: 0, w: 1, h: 1, pagina: 0 }; // campo -> mínimo; o máximo é 99 para todos

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** uid que o motor aceita como id do bloco. A sonda usa o índice -1: o recuo do blockIds ('k-1') nunca é igual a um uid
 *  recusado, e com o índice 0 o 'k0' passaria (o motor o trocaria por k<index> em qualquer outro índice). */
function isValidUid(u) {
    return typeof u === 'string' && UID_PATTERN.test(u) && layout.blockIds([{ index: -1, uid: u }])[0] === u;
}

/** tecla que vira bloco no motor (ação, rótulo, fader ou imagem com ícone): só ela tem uid */
function isOccupant(key) {
    return !!key && layout.hasAction(key);
}

function newUid(used) {
    let u;
    do { u = 'b' + crypto.randomBytes(4).toString('hex'); } while (used.has(u));
    return u;
}

/**
 * Cópias das teclas com uid, prio e vista saneados. O uid é dado em duas passadas, para a tecla movida nunca perder o uid
 * para a tecla nova posta no lugar dela: (1) os uid explícitos válidos, em ordem de índice (o repetido perde); (2) quem
 * ficou sem herda o da tecla gravada no mesmo índice (se ela era ocupante e o uid está livre), senão ganha um novo.
 */
function normalizeKeyExtras(keys, previousKeys) {
    const out = (Array.isArray(keys) ? keys : []).map((k) => (isObject(k) ? { ...k } : k));
    const order = out.filter(isObject).sort((a, b) => (a.index || 0) - (b.index || 0));
    const previousByIndex = new Map();
    for (const p of Array.isArray(previousKeys) ? previousKeys : []) {
        if (isObject(p) && !previousByIndex.has(p.index)) previousByIndex.set(p.index, p);
    }
    const used = new Set();
    const pending = [];
    for (const key of order) {
        if (!isOccupant(key)) { delete key.uid; continue; }
        if (isValidUid(key.uid) && !used.has(key.uid)) used.add(key.uid);
        else { delete key.uid; pending.push(key); }
    }
    for (const key of pending) {
        const prev = previousByIndex.get(key.index);
        const inherited = prev && isOccupant(prev) && isValidUid(prev.uid) && !used.has(prev.uid) ? prev.uid : null;
        key.uid = inherited || newUid(used);
        used.add(key.uid);
    }
    for (const key of order) {
        if ('prio' in key) {
            if (typeof key.prio === 'number' && Number.isFinite(key.prio)) key.prio = Math.min(100, Math.max(0, Math.round(key.prio)));
            else delete key.prio;
        }
        if ('vista' in key && !VISTAS.includes(key.vista)) delete key.vista;
    }
    return out;
}

/** ajuste por classe derivada: só as classes de AJUSTE_CLASSES, só blocos de uid de ocupante, só campos válidos; o que
 *  fica vazio sai, e sem nada devolve undefined (o documento nunca grava {}). */
function normalizeAjuste(ajuste, keys) {
    if (!isObject(ajuste)) return undefined;
    const uids = new Set((Array.isArray(keys) ? keys : []).filter((k) => isOccupant(k) && isValidUid(k.uid)).map((k) => k.uid));
    const out = {};
    for (const cls of AJUSTE_CLASSES) {
        const entry = Object.prototype.hasOwnProperty.call(ajuste, cls) ? ajuste[cls] : null;
        if (!isObject(entry) || !isObject(entry.blocos)) continue;
        const blocos = {};
        for (const uid of Object.keys(entry.blocos)) {
            if (!uids.has(uid) || !isObject(entry.blocos[uid])) continue;
            const src = entry.blocos[uid];
            const bloco = {};
            for (const [field, min] of Object.entries(AJUSTE_FIELDS)) {
                const v = src[field];
                if (Number.isInteger(v) && v >= min && v <= 99) bloco[field] = v;
            }
            if (Object.keys(bloco).length) blocos[uid] = bloco;
        }
        if (Object.keys(blocos).length) out[cls] = { blocos };
    }
    return Object.keys(out).length ? out : undefined;
}

const FORA_LIMIT = 40;   // a prateleira "Fora da face" (o SHELF_LIMIT do gerenciador)
const SPAN_MAX = 8;

/**
 * A prateleira "Fora da face" (doc.fora): as teclas que o dono tirou da grade para outra crescer, e de onde voltam arrastando.
 * Só ficam itens objeto com ação (hasAction), no máximo FORA_LIMIT; cada um perde o `index` (a prateleira não tem lugar), o colSpan e o
 * rowSpan só valem inteiros de 1 a 8, e o uid só vale se for válido, não estiver em uso nas teclas do documento e não repetir outro da
 * prateleira (o que volta à grade ganha um novo no normalize). Sem nenhum item, devolve undefined (o documento nunca grava []).
 * `keys` são as teclas já normalizadas do mesmo documento. Não altera a entrada.
 */
function normalizeFora(fora, keys) {
    if (!Array.isArray(fora)) return undefined;
    const used = new Set((Array.isArray(keys) ? keys : []).filter((k) => isObject(k) && k.uid !== undefined).map((k) => k.uid));
    const out = [];
    for (const item of fora) {
        if (out.length >= FORA_LIMIT) break;
        if (!isObject(item) || !isOccupant(item)) continue;
        const copy = { ...item };
        delete copy.index;
        for (const f of ['colSpan', 'rowSpan']) {
            if (f in copy && !(Number.isInteger(copy[f]) && copy[f] >= 1 && copy[f] <= SPAN_MAX)) delete copy[f];
        }
        if ('uid' in copy) {
            if (isValidUid(copy.uid) && !used.has(copy.uid)) used.add(copy.uid);
            else delete copy.uid;
        }
        out.push(copy);
    }
    return out.length ? out : undefined;
}

module.exports = { AJUSTE_CLASSES, VISTAS, FORA_LIMIT, isValidUid, isOccupant, newUid, normalizeKeyExtras, normalizeAjuste, normalizeFora };
