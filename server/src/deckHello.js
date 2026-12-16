// O que o deck anuncia no clientHello (V2): o servidor guarda por socket (ws._deck) e mostra ao gerenciador por aparelho.
// Tudo é opcional e vem da rede: o que não passa no saneamento vira "nada anunciado" (o deck V1 e o cliente Android
// mandam só device/version/width/height). E o caminho de volta: os ajustes do deck (deckConfig: perfis no celular, tema
// e páginas) que saem de config.ui, só para quem anunciou caps com 'layout'. Funções puras.
'use strict';

const { CLASSES } = require('../web/layout.js');
const { FACE_IDS } = require('./faceDefaults');

const MAX_CAPS = 8;
const MAX_CAP_LEN = 20;
const MAX_PAGE_ID_LEN = 64;
const MAX_SIDE = 10000;
const PAGE_TYPES = ['face', 'perfil'];
const PHONE_PROFILE_MODES = ['por-linha', 'em-fila'];   // o primeiro é o padrão
const DECK_PAGE_MODES = ['faces-e-perfis', 'so-perfis', 'so-faces']; // o que o deck mostra; o primeiro é o padrão
const THEME_MODES = ['auto', 'dia', 'noite', 'madrugada']; // o primeiro é o padrão
const THEME_HOURS_DEFAULT = { dia: '06:00', noite: '18:00', madrugada: '00:00' }; // início de cada tema no automático
const THEME_HOUR_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const isNumberIn = (v, min, max) => typeof v === 'number' && isFinite(v) && v >= min && v <= max;
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isSide = (v) => isNumberIn(v, 0, MAX_SIDE) && v > 0;

function sanitizeCaps(caps) {
    const out = [];
    if (!Array.isArray(caps)) return out;
    for (const c of caps) {
        if (out.length >= MAX_CAPS) break;
        if (typeof c === 'string' && c.length >= 1 && c.length <= MAX_CAP_LEN) out.push(c);
    }
    return out;
}

/** { w, h, safe: [t, r, b, l], dpr }: qualquer campo fora do lugar anula o viewport inteiro. */
function sanitizeViewport(v) {
    if (!isObject(v)) return null;
    if (!isSide(v.w) || !isSide(v.h)) return null;
    if (!Array.isArray(v.safe) || v.safe.length !== 4 || !v.safe.every((s) => isNumberIn(s, 0, MAX_SIDE))) return null;
    if (!isNumberIn(v.dpr, 0.5, 5)) return null;
    return { w: v.w, h: v.h, safe: v.safe.slice(), dpr: v.dpr };
}

/** { tipo, id } da página à mostra (hello e pageVisible): perfil com id texto de 1 a 64; face só uma das três. */
function sanitizePage(p) {
    if (!isObject(p) || typeof p.tipo !== 'string' || PAGE_TYPES.indexOf(p.tipo) < 0) return null;
    if (typeof p.id !== 'string' || p.id.length < 1 || p.id.length > MAX_PAGE_ID_LEN) return null;
    if (p.tipo === 'face' && FACE_IDS.indexOf(p.id) < 0) return null;
    return { tipo: p.tipo, id: p.id };
}

/** clientHello -> { caps, viewport, classe, pagina }; sem os campos novos (V1), { caps: [], viewport: null, classe: null, pagina: null }. */
function sanitizeDeckHello(data) {
    const d = isObject(data) ? data : {};
    return {
        caps: sanitizeCaps(d.caps),
        viewport: sanitizeViewport(d.viewport),
        classe: typeof d.classe === 'string' && CLASSES.indexOf(d.classe) >= 0 ? d.classe : null,
        pagina: sanitizePage(d.pagina)
    };
}

/**
 * { [deviceId]: { caps, viewport, classe, pagina } } dos sockets abertos de aparelhos emparelhados cujo clientHello
 * anunciou caps com 'layout' (o deck que desenha pelo motor). O deck V1, o Android e o gerenciador mandam hello sem caps
 * e não contam: o gerenciador aberto depois no mesmo aparelho não apaga o live do deck. Com dois sockets do mesmo
 * aparelho que contam (o velho ainda esperando o heartbeat), vale o mais novo.
 */
function liveDevices(clients) {
    const out = {};
    for (const c of clients || []) {
        if (!c || !c._deviceId || !wantsDeckConfig(c._deck) || c.readyState !== 1) continue;
        const d = c._deck;
        out[c._deviceId] = { caps: d.caps || [], viewport: d.viewport || null, classe: d.classe || null, pagina: d.pagina || null };
    }
    return out;
}

/** O hello guardado no socket (ws._deck) anunciou a capacidade cap ('layout', 'faces'). */
function hasCap(deck, cap) {
    return !!deck && Array.isArray(deck.caps) && deck.caps.indexOf(cap) >= 0;
}

/** O deck anunciou que desenha pelo motor de layout (caps com 'layout'): só ele recebe o deckConfig. */
function wantsDeckConfig(deck) {
    return hasCap(deck, 'layout');
}

const oneOf = (v, list) => (typeof v === 'string' && list.indexOf(v) >= 0 ? v : list[0]);

/**
 * config.ui -> o que vai na mensagem deckConfig: { perfilCelular, tema, temaHorarios: { dia, noite, madrugada }, paginas }.
 * perfilCelular: 'por-linha' | 'em-fila'; tema: 'auto' | 'dia' | 'noite' | 'madrugada'; cada horário em HH:MM (24 h);
 * paginas (ui.deck.paginas): 'faces-e-perfis' | 'so-perfis' | 'so-faces'. O
 * config.json pode ter sido editado à mão (e um campo de horário limpo no gerenciador grava ''): valor desconhecido (ou
 * ui/deck/temaHorarios que não é objeto) vira o padrão, campo a campo.
 */
function deckConfigFor(ui) {
    const u = isObject(ui) ? ui : {};
    const deck = isObject(u.deck) ? u.deck : {};
    const hours = isObject(u.temaHorarios) ? u.temaHorarios : {};
    const temaHorarios = {};
    for (const k of Object.keys(THEME_HOURS_DEFAULT)) {
        const v = hours[k];
        temaHorarios[k] = typeof v === 'string' && THEME_HOUR_RE.test(v) ? v : THEME_HOURS_DEFAULT[k];
    }
    return {
        perfilCelular: oneOf(deck.perfilCelular, PHONE_PROFILE_MODES),
        tema: oneOf(u.tema, THEME_MODES),
        temaHorarios,
        paginas: oneOf(deck.paginas, DECK_PAGE_MODES)
    };
}

module.exports = { sanitizeDeckHello, sanitizePage, hasCap, liveDevices, wantsDeckConfig, deckConfigFor };
