/* ==========================================================================
   MatDeck - Gerenciar (/manage)
   Painel estilo Elgato: dropdown de perfil, aparelho com grade, painel de
   ações (arrastar e soltar) e inspetor da tecla com salvamento automático.
   Sem dependências externas.
   ========================================================================== */
'use strict';

const $ = (id) => document.getElementById(id);

const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,40}$/;
const AUTOSAVE_MS = 600;
const PROFILE_ICON_BY_ID = { obs: 'obs', discord: 'discord', teamspeak: 'teamspeak', meet: 'meet', nextcloud: 'nextcloud', spotify: 'spotify', default: 'home', more: 'grid' };
const LIVE_FIELDS = ['active', 'badge', 'badgeColor', 'bgColor', 'borderColor', 'title', 'titleColor', 'sliderValue', 'icon', 'statLabel', 'statValue', 'statSub', 'statPercent', 'statColor', 'statHead', 'statBig', 'statMode', 'statHistory', 'statHistory2', 'statHistoryMax', 'statBars', 'statRows', 'statColor2', 'statHistoryMin', 'statImage', 'statTime', 'statTotal', 'transportPlaying', 'autoMode'];

const state = {
    profiles: {},          // id -> definição completa (GET /api/profiles)
    faces: {},             // id curto (mesa, tocando, sistema) -> documento da face (GET /api/faces), com o id interno face:<id>
    list: [],              // [{id,name,builtin}]
    removed: [],           // abas embutidas excluídas pelo usuário [{id,name}]
    current: null,         // perfil ativo no tablet
    editingId: null,       // documento em edição no painel: o id do perfil, ou face:<id> (veja profileOf)
    docKind: 'profile',    // 'profile' ou 'face': o que o editingId é
    selected: null,        // índice da tecla selecionada
    catalog: { groups: [] },
    actionById: new Map(),
    icons: {},             // nome -> dataURL
    liveKeys: {},          // overlay de estado vivo (apenas do perfil ativo): index -> key parcial
    faceLive: { id: null, byUid: {}, action: {} }, // o mesmo, da face que está no canvas (id curto): uid do bloco -> campos vivos (action: uid -> a ação a que eles pertencem); nunca entra no documento
    armed: null,           // ação "armada" para atribuição por toque
    collapsed: new Set(),  // grupos recolhidos
    seenGroups: new Set(), // grupos já vistos: um grupo novo nasce recolhido
    dirty: false,
    saving: false,
    saveTimer: null,
    saveState: 'idle',
    saveSeq: 0,            // salvamentos (POST) já começados: loadProfiles compara antes e depois do GET
    savedSeq: new Map(),   // id -> saveSeq do último salvamento daquele perfil
    savingId: null,        // perfil do salvamento no ar (saving)
    saveDone: null,        // promessa do salvamento no ar: resolve depois de tratada a resposta
    conflicts: new Map(),  // id do documento (perfil ou face:<id>) -> { id, rev }: o servidor recusou (409) porque ele mudou em outro lugar
    ws: null,
    wsTimer: null,
    autoDetect: false,
    pending: [],           // pedidos de conexão aguardando PIN [{id,name,ip,pin,expiresAt}]
    devices: [],           // dispositivos emparelhados [{id,name,ip,lastSeenAt,online,gerenciar,live}]
    session: { role: null, trusted: false, gerenciar: false }, // quem abriu o gerenciador (GET /api/session); fecha por padrão
    canvas: null,          // o deck da prévia no iframe: { screen: { w, h, safe }, ready, layout, scale, sig } (veja "Canvas")
    deckUi: null,          // config.ui.deck, quando já foi lida (perfil no celular), para o deckConfig do canvas
    grow: null,            // tamanho pedido que só ocupantes recusam: { profileId, index, cols, rows } (o inspetor oferece "Tirar … da face e crescer")
    undo: new Map()        // id do documento -> retratos JSON de { rows, cols, keys, fora }, até UNDO_LIMIT (veja "Desfazer")
};

// --------------------------------------------------------------------------
// Utilidades
// --------------------------------------------------------------------------
function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
        for (const [k, v] of Object.entries(attrs)) {
            if (v === null || v === undefined || v === false) continue;
            if (k === 'class') el.className = v;
            else if (k === 'dataset') Object.assign(el.dataset, v);
            else if (k === 'style') el.style.cssText = v;
            else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
            else if (k === 'text') el.textContent = v;
            else el.setAttribute(k, v === true ? '' : v);
        }
    }
    for (const c of children.flat()) {
        if (c === null || c === undefined || c === false) continue;
        el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return el;
}

/** O --icon-fx do tema claro escurece só os glifos brancos de icons.json; foto enviada, ícone de app e imagem de plugin ficam como vieram. */
let glyphUrlsFor = null, glyphUrls = null;
function isGlyphUrl(url) {
    if (!url) return false;
    if (glyphUrlsFor !== state.icons) { glyphUrlsFor = state.icons; glyphUrls = new Set(Object.values(state.icons || {})); }
    return glyphUrls.has(url);
}
function iconImg(src, cls) {
    return h('img', { class: [cls, isGlyphUrl(src) ? 'ico-glyph' : ''].filter(Boolean).join(' ') || null, src, alt: '' });
}

function svgIcon(name, cls = 'ico') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', cls);
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#${name}`);
    svg.appendChild(use);
    return svg;
}

function setHidden(el, hidden) {
    if (!el) return;
    if (hidden) el.setAttribute('hidden', '');
    else el.removeAttribute('hidden');
}

function slugify(text) {
    return String(text || '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .replace(/^[^a-z0-9]+/, '')
        .slice(0, 41);
}

function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
/** JSON com as chaves em ordem: dois objetos iguais dão o mesmo texto (para saber se algo mudou). */
function stableJson(v) {
    if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
    if (v && typeof v === 'object') return `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`;
    return JSON.stringify(v === undefined ? null : v);
}
/** Só os campos de estado vivo de uma tecla (tamanho e posição vêm do perfil, nunca da atualização). */
function pickLive(key) {
    const out = {};
    for (const f of LIVE_FIELDS) if (key && key[f] !== undefined) out[f] = key[f];
    return out;
}

async function apiFetch(url, options) {
    try {
        const res = await fetch(url, options);
        const text = await res.text();
        let data = null;
        if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
        return { ok: res.ok, status: res.status, data };
    } catch (error) {
        return { ok: false, status: 0, data: null, error };
    }
}

function apiJson(url, method, body) {
    return apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
}

function wsSend(payload) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify(payload));
        return true;
    }
    return false;
}

// --------------------------------------------------------------------------
// Toasts (mesma linguagem do deck)
// --------------------------------------------------------------------------
const toastContainer = $('toast-container');
const notifyDismissers = new Map();

function toast(message, opts = {}) {
    const { type = 'info', title = null, duration = 3200, action = null } = opts;
    const el = h('div', { class: `toast toast-${type}`, role: 'status' });
    const body = h('div', { class: 'toast-body' });
    if (title) body.appendChild(h('span', { class: 'toast-title', text: title }));
    if (message) body.appendChild(h('span', { class: 'toast-text', text: message }));
    el.appendChild(body);
    let timer = null;
    const dismiss = () => {
        if (timer) clearTimeout(timer);
        if (!el.isConnected) return;
        el.classList.add('toast-leaving');
        setTimeout(() => el.remove(), 200);
    };
    if (action && typeof action.run === 'function') {
        // O botão roda a ação e fecha o aviso, a menos que a ação diga que não deu certo (false, ou uma promessa de false)
        const done = (v) => { if (v !== false) dismiss(); };
        el.appendChild(h('button', {
            class: 'toast-action', type: 'button', text: action.label || 'Desfazer',
            onclick: () => { const r = action.run(); if (r && typeof r.then === 'function') r.then(done); else done(r); }
        }));
    }
    el.appendChild(h('button', { class: 'toast-close', type: 'button', 'aria-label': 'Fechar', onclick: dismiss }, svgIcon('i-close')));
    toastContainer.appendChild(el);
    if (duration > 0) timer = setTimeout(dismiss, duration);
    while (toastContainer.children.length > 4) toastContainer.firstElementChild.remove();
    return dismiss;
}

function showServerNotification(msg) {
    const id = msg.id || null;
    // Mesmo payload do deck: level info|success|warn|poke e ttlMs
    const type = { success: 'success', warn: 'warning', poke: 'info' }[msg.level] || 'info';
    const ttl = Number(msg.ttlMs);
    if (id && notifyDismissers.has(id)) notifyDismissers.get(id)();
    const dismiss = toast(msg.text || '', { title: msg.title || null, type, duration: Number.isFinite(ttl) && ttl > 0 ? ttl : 5000 });
    if (id) notifyDismissers.set(id, dismiss);
}

// --------------------------------------------------------------------------
// Popovers (dropdown de perfil, menu, ícones): um aberto por vez
// --------------------------------------------------------------------------
let openPopover = null; // { pop, btn }

function closePopover() {
    if (!openPopover) return;
    const { pop, btn } = openPopover;
    setHidden(pop, true);
    if (btn) btn.setAttribute('aria-expanded', 'false');
    openPopover = null;
}

function togglePopover(pop, btn) {
    if (openPopover && openPopover.pop === pop) { closePopover(); return false; }
    closePopover();
    setHidden(pop, false);
    btn.setAttribute('aria-expanded', 'true');
    openPopover = { pop, btn };
    return true;
}

document.addEventListener('pointerdown', (e) => {
    if (!openPopover) return;
    const { pop, btn } = openPopover;
    if (pop.contains(e.target) || (btn && btn.contains(e.target))) return;
    closePopover();
});

// --------------------------------------------------------------------------
// Botões de informação: o toque não tem hover, então a explicação que era tooltip por hover abre num balão ao toque.
// Um balão por vez; um segundo toque no botão, Esc, um toque fora, rolar ou redimensionar fecham.
// --------------------------------------------------------------------------
let openInfo = null; // { btn, pop }
let infoPop = null;  // o balão, criado na primeira vez

function closeInfo(opts) {
    if (!openInfo) return;
    const { btn, pop } = openInfo;
    openInfo = null;
    setHidden(pop, true);
    btn.setAttribute('aria-expanded', 'false');
    btn.removeAttribute('aria-describedby');
    if (opts && opts.restoreFocus && btn.isConnected) btn.focus({ preventScroll: true });
}

/** O botão que abriu o balão saiu da tela (a lista foi redesenhada): o balão não fica solto. */
function pruneInfo() {
    if (openInfo && !openInfo.btn.isConnected) closeInfo();
}

/** Abaixo do botão, centrado e dentro da janela; sem espaço embaixo, vai para cima. */
function placeInfoPop(pop, btn) {
    const b = btn.getBoundingClientRect();
    const r = pop.getBoundingClientRect();
    const w = r.width || 0, ht = r.height || 0;
    const left = clamp(b.left + b.width / 2 - w / 2, 8, Math.max(8, window.innerWidth - w - 8));
    let top = b.bottom + 6;
    if (top + ht > window.innerHeight - 8 && b.top - ht - 6 >= 8) top = b.top - ht - 6;
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
}

function toggleInfo(btn, text) {
    if (openInfo && openInfo.btn === btn) { closeInfo(); return; }
    closeInfo();
    const message = typeof text === 'function' ? text() : text;
    if (!message) return;
    if (!infoPop) {
        infoPop = h('div', { class: 'info-pop', id: 'info-pop', role: 'tooltip', hidden: true });
        document.body.appendChild(infoPop);
    }
    infoPop.textContent = message;
    setHidden(infoPop, false);
    placeInfoPop(infoPop, btn);
    btn.setAttribute('aria-expanded', 'true');
    btn.setAttribute('aria-describedby', 'info-pop');
    openInfo = { btn, pop: infoPop };
}

/** Um botão "Mais informação" que abre o balão com `text` (um texto, ou uma função que devolve o texto na hora do toque). */
function infoButton(text) {
    const btn = h('button', { type: 'button', class: 'info-btn', 'aria-label': 'Mais informação', 'aria-expanded': 'false' }, svgIcon('i-info'));
    btn.addEventListener('click', (e) => { e.preventDefault(); toggleInfo(btn, text); });
    return btn;
}

document.addEventListener('pointerdown', (e) => {
    if (openInfo && !openInfo.btn.contains(e.target)) closeInfo();
});
window.addEventListener('scroll', () => closeInfo(), true);
window.addEventListener('resize', () => closeInfo());

// Os botões que já estão no HTML: <span class="info-slot" data-info="texto">
for (const slot of document.querySelectorAll('.info-slot')) {
    const text = slot.getAttribute('data-info');
    if (text) slot.appendChild(infoButton(text));
}

// --------------------------------------------------------------------------
// Perfis: carregamento, dropdown e menu
// --------------------------------------------------------------------------
const profileBtn = $('profile-btn');
const profilePop = $('profile-pop');
const profileListEl = $('profile-list');
const profileMenuBtn = $('profile-menu-btn');
const profileMenu = $('profile-menu');
const menuItems = $('menu-items');
const menuForm = $('menu-form');
const menuFormTitle = $('menu-form-title');
const menuFormName = $('menu-form-name');
const menuFormId = $('menu-form-id');
const menuFormIdField = $('menu-form-id-field');
const menuFormError = $('menu-form-error');
const menuFormOk = $('menu-form-ok');
const menuConfirm = $('menu-confirm');
const menuConfirmText = $('menu-confirm-text');
const saveStateEl = $('save-state');
const selRows = $('sel-rows');
const selCols = $('sel-cols');
const chkHud = $('chk-hud');

// Faces: o endereço do documento é face:<id>. 'mesa' é id de perfil válido; o ":" não é, então os dois nunca colidem, e o id interno
// do documento (p.id) serve de chave em conflitos, Desfazer e salvamentos, como o id de um perfil.
const FACE_IDS = ['mesa', 'tocando', 'sistema'];   // na ordem da lateral (o servidor as lista nesta ordem)
const FACE_PREFIX = 'face:';
function isFaceId(id) { return typeof id === 'string' && id.indexOf(FACE_PREFIX) === 0 && FACE_IDS.indexOf(id.slice(FACE_PREFIX.length)) >= 0; }
/** 'tocando' de 'face:tocando'; null para o que não é o endereço de uma face. */
function faceShort(id) { return isFaceId(id) ? id.slice(FACE_PREFIX.length) : null; }
/** O documento de um id: o perfil, ou a face quando o id é face:<id>. */
function profileOf(id) { return isFaceId(id) ? (state.faces[faceShort(id)] || null) : (state.profiles[id] || null); }
/** 'face' ou 'profile', pelo id do documento. */
function docKindOf(p) { return p && isFaceId(p.id) ? 'face' : 'profile'; }
/** O documento no canvas, perfil ou face. */
function editingDoc() { return profileOf(state.editingId); }
/** O mesmo objeto do editingDoc(): o editor inteiro (planejador, inspetor, prateleira) lê o documento por aqui, perfil ou face. */
function editingProfile() { return editingDoc(); }
/** A rota do documento: /api/presets/<id> ou /api/faces/<id> (com ou sem o prefixo face:). */
function docUrl(kind, id) {
    return kind === 'face' ? `/api/faces/${encodeURIComponent(String(id).replace(/^face:/, ''))}` : `/api/presets/${encodeURIComponent(id)}`;
}
function isEditable(p) { return !!p && (!p.builtin || !!p.editable); }
function profileIconUrl(p) {
    if (!p) return '';
    const name = PROFILE_ICON_BY_ID[p.id];
    if (name && state.icons[name]) return state.icons[name];
    const firstWithIcon = (p.keys || []).find(k => k && k.icon);
    return firstWithIcon ? firstWithIcon.icon : (state.icons.grid || '');
}

async function loadProfiles() {
    // Salvamento que começou durante o GET ou estava no ar quando ele saiu: a resposta pode ser de antes do POST (defeito 4 a)
    const seqBefore = state.saveSeq, savingBefore = state.saving ? state.savingId : null;
    const [profRes, listRes, removedRes] = await Promise.all([apiFetch('/api/profiles'), apiFetch('/api/profiles/list?all=1'), apiFetch('/api/profiles/removed')]);
    if (!profRes.ok || !profRes.data) return false;
    state.removed = (removedRes.ok && removedRes.data && Array.isArray(removedRes.data.profiles)) ? removedRes.data.profiles : [];
    const incoming = profRes.data;
    // O perfil em edição sumiu do servidor (excluído em outro lugar): a alteração pendente dele não passa para o perfil seguinte
    if (state.editingId && !isFaceId(state.editingId) && !incoming[state.editingId]) cancelAutosave();
    // Preserva o perfil em edição se houver alterações pendentes (evita sobrescrever o que o usuário digita)
    if (state.editingId && (state.dirty || state.saving) && state.profiles[state.editingId] && incoming[state.editingId]) {
        incoming[state.editingId] = state.profiles[state.editingId];
    }
    // e todo perfil gravado durante o GET, esteja ou não em edição agora (selectProfile grava e troca): a resposta traria a
    // cópia de antes do POST. Não compara rev: o embutido restaurado volta com outro rev e, sem salvamento no meio, substitui
    for (const [id, seq] of state.savedSeq) {
        if ((seq > seqBefore || id === savingBefore) && state.profiles[id] && incoming[id]) incoming[id] = state.profiles[id];
    }
    // Perfis em conflito (409): a edição local de cada um fica até o dono decidir; o perfil que sumiu do servidor leva o conflito junto
    for (const id of [...state.conflicts.keys()]) {
        if (isFaceId(id)) continue; // o conflito de uma face é do loadFaces
        if (!incoming[id]) clearSaveConflict(id);
        else if (state.profiles[id]) incoming[id] = state.profiles[id];
    }
    // O documento que o servidor trocou (outro rev) ou excluiu não é mais a base dos retratos do Desfazer. O eco do próprio salvamento
    // vem com o rev que a gravação devolveu e este gerenciador já adotou: a pilha fica
    for (const id of [...state.undo.keys()]) {
        if (isFaceId(id)) continue; // a pilha de uma face é do loadFaces
        const was = state.profiles[id], now = incoming[id];
        if (!was || !now || (now !== was && docRev(now) !== docRev(was))) dropUndo(id);
    }
    state.profiles = incoming;
    if (listRes.ok && listRes.data && Array.isArray(listRes.data.profiles)) {
        state.list = listRes.data.profiles.filter(p => p && p.id);
        if (listRes.data.current) state.current = listRes.data.current;
    } else {
        state.list = Object.values(incoming).map(p => ({ id: p.id, name: p.name, builtin: !!p.builtin, editable: !!p.editable, overridden: !!p.overridden, hidden: !!p.hidden }));
    }
    return true;
}

/** O documento da face como o gerenciador o guarda: o servidor manda o id curto; aqui vale o interno face:<id> (a chave dos conflitos e do Desfazer). */
function adoptFaceDoc(shortId, doc) {
    const out = { ...doc, id: FACE_PREFIX + shortId };
    if (!Array.isArray(out.keys)) out.keys = [];
    return out;
}

/** As três faces do servidor (GET /api/faces). A que tem edição pendente, salvamento no ar ou conflito fica como está. Devolve false se não deu. */
async function loadFaces() {
    const seqBefore = state.saveSeq, savingBefore = state.saving ? state.savingId : null;
    const res = await apiFetch('/api/faces');
    if (!res.ok || !res.data || typeof res.data !== 'object') return false;
    const incoming = {};
    for (const id of FACE_IDS) {
        const doc = res.data[id];
        if (doc && typeof doc === 'object' && Array.isArray(doc.keys)) incoming[id] = adoptFaceDoc(id, doc);
    }
    for (const id of FACE_IDS) {
        const docId = FACE_PREFIX + id, local = state.faces[id];
        if (!local || !incoming[id]) continue;
        const savedDuringGet = (state.savedSeq.get(docId) || 0) > seqBefore || docId === savingBefore;
        if ((state.editingId === docId && (state.dirty || state.saving)) || state.conflicts.has(docId) || savedDuringGet) incoming[id] = local;
        else if (incoming[id].rev !== local.rev) dropUndo(docId); // o servidor trocou a face: os retratos eram de outra
    }
    state.faces = incoming;
    return true;
}

function renderPickerButton() {
    const p = editingProfile();
    const iconEl = $('profile-btn-icon');
    iconEl.textContent = '';
    if (!p) {
        $('profile-btn-name').textContent = 'Nenhum perfil';
        $('profile-btn-meta').textContent = '';
        return;
    }
    const url = profileIconUrl(p);
    if (url) iconEl.appendChild(h('img', { src: url, alt: '' }));
    $('profile-btn-name').textContent = p.name || p.id;
    const parts = [`${p.rows}×${p.cols}`];
    parts.push(docKindOf(p) === 'face' ? 'face' : (p.builtin ? 'embutido' : 'meu perfil'));
    if (state.current === p.id) parts.push('ativo no tablet');
    $('profile-btn-meta').textContent = parts.join(' · ');
}

function renderPickerList() {
    profileListEl.textContent = '';
    const builtin = state.list.filter(p => p.builtin);
    const mine = state.list.filter(p => !p.builtin);
    const addGroup = (label, items) => {
        if (!items.length) return;
        profileListEl.appendChild(h('li', { class: 'picker-group', role: 'presentation', text: label }));
        for (const item of items) {
            const p = profileOf(item.id) || item;
            const isEditing = item.id === state.editingId;
            const isActive = item.id === state.current;
            const btn = h('button', {
                type: 'button', class: 'picker-item', role: 'option', dataset: { id: item.id },
                'aria-selected': isEditing ? 'true' : 'false',
                onclick: () => { closePopover(); selectProfile(item.id, { switchTablet: true }); }
            },
                h('span', { class: 'picker-icon' }, profileIconUrl(p) ? iconImg(profileIconUrl(p)) : null),
                h('span', { class: 'picker-item-name', text: item.name || item.id }),
                item.hidden ? h('span', { class: 'picker-item-tag tag-hidden', text: 'oculto' }) : null,
                item.builtin ? h('span', { class: 'picker-item-tag', text: 'embutido' }) : null,
                isActive ? h('span', { class: 'picker-item-active' }, svgIcon('i-check'), h('span', { class: 'sr-only', text: 'ativo no tablet' })) : null
            );
            profileListEl.appendChild(h('li', { role: 'presentation' }, btn));
        }
    };
    addGroup('Meus perfis', mine);
    addGroup('Embutidos', builtin);
}

profileBtn.addEventListener('click', () => {
    renderPickerList();
    if (togglePopover(profilePop, profileBtn)) {
        const sel = profileListEl.querySelector('[aria-selected="true"]') || profileListEl.querySelector('.picker-item');
        if (sel) sel.focus();
    }
});

profileListEl.addEventListener('keydown', (e) => {
    const items = [...profileListEl.querySelectorAll('.picker-item')];
    const idx = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); (items[idx + 1] || items[0]).focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (items[idx - 1] || items[items.length - 1]).focus(); }
    else if (e.key === 'Escape') { closePopover(); profileBtn.focus(); }
});

// Menu de perfil -----------------------------------------------------------
let menuMode = null; // 'new' | 'duplicate' | 'rename'
let confirmKind = null; // 'delete-preset' | 'delete-builtin' | 'restore-layout' | 'restore-face'

function canDelete(p) { return !!p && p.id !== 'default'; }

function resetMenu() {
    setHidden(menuItems, false);
    setHidden(menuForm, true);
    setHidden(menuConfirm, true);
    setHidden(menuFormError, true);
    menuFormName.removeAttribute('aria-invalid');
    menuFormId.removeAttribute('aria-invalid');
    menuMode = null;
    const p = editingProfile();
    // A face não se duplica, renomeia, oculta nem exclui: só volta ao padrão (DELETE /api/faces/:id)
    const isFace = docKindOf(p) === 'face';
    for (const el of [menuItems.querySelector('[data-act="duplicate"]'), $('menu-rename'), $('menu-visibility'), $('menu-visibility-hint'), $('menu-delete')]) setHidden(el, isFace);
    $('menu-restore-label').textContent = isFace ? 'Restaurar o padrão da face' : 'Restaurar layout padrão';
    $('menu-rename').disabled = !isEditable(p);
    $('menu-delete').disabled = !canDelete(p);
    setHidden($('menu-delete-hint'), isFace || !(p && p.builtin && canDelete(p)));
    setHidden($('menu-restore-layout'), isFace ? !(p && p.overridden) : !(p && p.builtin && p.overridden));
    const restoreTabs = $('menu-restore-tabs');
    setHidden(restoreTabs, !state.removed.length);
    restoreTabs.querySelector('span').textContent = state.removed.length ? `Restaurar abas excluídas (${state.removed.map(r => r.name).join(', ')})` : 'Restaurar abas excluídas';
    const entry = p && state.list.find(x => x.id === p.id);
    const hiddenNow = !!(entry && entry.hidden);
    const vis = $('menu-visibility');
    vis.querySelector('span').textContent = hiddenNow ? 'Mostrar no tablet' : 'Ocultar no tablet';
    vis.querySelector('use').setAttribute('href', hiddenNow ? '#i-eye' : '#i-eye-off');
    vis.disabled = !p || (p.id === 'default' && !hiddenNow);
    // por que um item está desativado: escrito no menu (o toque não tem title)
    const reasons = [];
    if (p && vis.disabled) reasons.push('O perfil Principal não pode ser ocultado.');
    if (p && $('menu-rename').disabled) reasons.push('Perfis embutidos não podem ser renomeados.');
    if (p && $('menu-delete').disabled) reasons.push('O perfil Principal não pode ser excluído.');
    $('menu-reasons').textContent = reasons.join(' ');
    setHidden($('menu-reasons'), !reasons.length);
}

profileMenuBtn.addEventListener('click', () => {
    resetMenu();
    if (togglePopover(profileMenu, profileMenuBtn)) {
        const first = menuItems.querySelector('.menu-item:not(:disabled)');
        if (first) first.focus();
    }
});

function uniqueId(base) {
    let id = slugify(base) || 'perfil';
    if (!ID_PATTERN.test(id)) id = 'perfil';
    let candidate = id;
    let n = 2;
    while (state.profiles[candidate]) candidate = `${id}-${n++}`.slice(0, 41);
    return candidate;
}

function openMenuForm(mode) {
    const p = editingProfile();
    menuMode = mode;
    setHidden(menuItems, true);
    setHidden(menuConfirm, true);
    setHidden(menuForm, false);
    setHidden(menuFormError, true);
    setHidden(menuFormIdField, mode === 'rename');
    if (mode === 'new') {
        menuFormTitle.textContent = 'Novo perfil';
        menuFormName.value = 'Novo perfil';
        menuFormOk.textContent = 'Criar';
    } else if (mode === 'duplicate') {
        menuFormTitle.textContent = 'Duplicar perfil';
        menuFormName.value = `${(p && p.name) || 'Perfil'} (cópia)`;
        menuFormOk.textContent = 'Duplicar';
    } else {
        menuFormTitle.textContent = 'Renomear perfil';
        menuFormName.value = (p && p.name) || '';
        menuFormOk.textContent = 'Renomear';
    }
    menuFormId.value = mode === 'rename' ? (p ? p.id : '') : uniqueId(menuFormName.value);
    menuFormId.dataset.auto = '1';
    menuFormName.focus();
    menuFormName.select();
}

menuFormName.addEventListener('input', () => {
    if (menuMode !== 'rename' && menuFormId.dataset.auto === '1') menuFormId.value = uniqueId(menuFormName.value);
});
menuFormId.addEventListener('input', () => { menuFormId.dataset.auto = '0'; });

menuItems.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || btn.disabled) return;
    const act = btn.dataset.act;
    if (act === 'new' || act === 'duplicate' || act === 'rename') openMenuForm(act);
    else if (act === 'visibility') toggleVisibility();
    else if (act === 'restore-tabs') restoreRemovedTabs();
    else if (act === 'delete' || act === 'restore-layout') {
        const p = editingProfile();
        if (!p) return;
        setHidden(menuItems, true);
        setHidden(menuConfirm, false);
        menuConfirmText.textContent = '';
        const name = h('strong', { text: `“${p.name || p.id}”` });
        if (act === 'restore-layout' && docKindOf(p) === 'face') {
            confirmKind = 'restore-face';
            menuConfirmText.append('Restaurar o padrão da face ', name, '? Suas alterações nela serão descartadas.');
        } else if (act === 'restore-layout') {
            confirmKind = 'restore-layout';
            menuConfirmText.append('Restaurar o layout padrão de ', name, '? Suas alterações nesse perfil serão descartadas.');
        } else if (p.builtin) {
            confirmKind = 'delete-builtin';
            menuConfirmText.append('Excluir a aba ', name, ' do tablet e do gerenciador?', p.overridden ? ' O layout que você personalizou nela será descartado.' : '', ' Dá para trazê-la de volta em “Restaurar abas excluídas”.');
        } else {
            confirmKind = 'delete-preset';
            menuConfirmText.append('Excluir o perfil ', name, '? As teclas dele serão perdidas. Esta ação não pode ser desfeita.');
        }
        $('menu-confirm-ok').focus();
    }
});

async function restoreRemovedTabs() {
    closePopover();
    const res = await apiJson('/api/profiles/restore-all', 'POST', {});
    if (!res.ok) { toast((res.data && res.data.error) || 'Não foi possível restaurar as abas.', { type: 'error' }); return; }
    const names = state.removed.map(r => r.name).join(', ');
    await loadProfiles();
    renderAll();
    toast(`Abas restauradas: ${names}.`, { type: 'success' });
    profileMenuBtn.focus();
}

async function toggleVisibility() {
    const p = editingProfile();
    if (!p) return;
    const entry = state.list.find(x => x.id === p.id);
    const hidden = !(entry && entry.hidden);
    closePopover();
    const res = await apiJson(`/api/profiles/${encodeURIComponent(p.id)}/visibility`, 'POST', { hidden });
    if (!res.ok) { toast((res.data && res.data.error) || 'Não foi possível alterar a visibilidade.', { type: 'error' }); return; }
    if (entry) entry.hidden = hidden;
    await loadProfiles();
    renderAll();
    toast(hidden ? `“${p.name}” oculto no tablet (continua acessível por switch: e por aqui).` : `“${p.name}” visível no tablet.`, { type: 'success' });
    profileMenuBtn.focus();
}

$('menu-form-cancel').addEventListener('click', () => { resetMenu(); profileMenuBtn.focus(); });
$('menu-confirm-cancel').addEventListener('click', () => { resetMenu(); profileMenuBtn.focus(); });

function showMenuError(msg, field) {
    menuFormError.textContent = msg;
    setHidden(menuFormError, false);
    if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
}

menuForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = menuFormName.value.trim();
    if (!name) return showMenuError('Informe um nome.', menuFormName);
    menuFormName.removeAttribute('aria-invalid');
    menuFormId.removeAttribute('aria-invalid');

    const src = editingProfile();
    let id;
    let body;
    if (menuMode === 'rename') {
        if (!isEditable(src)) return;
        id = src.id;
        await flushAutosave(); // a edição pendente vai antes, pelo caminho normal (manda o rev lido e adota o devolvido)
        if (hasSaveConflict(src)) return showMenuError('Este perfil mudou em outro lugar. Resolva o aviso de salvamento antes de renomear.');
        body = { ...saveBody(profileOf(id) || src), name };
    } else {
        id = menuFormId.value.trim();
        if (!ID_PATTERN.test(id)) return showMenuError('Identificador inválido: use letras minúsculas, números, "-" ou "_" (até 41 caracteres).', menuFormId);
        if (state.profiles[id]) return showMenuError(`Já existe um perfil com o identificador “${id}”.`, menuFormId);
        if (menuMode === 'duplicate' && src) {
            body = { ...stripProfile(JSON.parse(JSON.stringify(src))), id, name };
            body.keys = (body.keys || []).map(k => stripLive(k));
        } else {
            body = { id, name, rows: 3, cols: 5, showHardwareHud: true, keys: [] };
        }
    }

    menuFormOk.disabled = true;
    menuFormOk.classList.add('is-loading');
    const res = await apiJson(`/api/presets/${encodeURIComponent(id)}`, 'POST', body);
    menuFormOk.disabled = false;
    menuFormOk.classList.remove('is-loading');
    if (!res.ok) return showMenuError((res.data && res.data.error) || `Falha ao salvar (${res.status || 'sem conexão'}).`);
    if (menuMode === 'rename') adoptRev(id, res.data && res.data.preset);

    closePopover();
    await loadProfiles();
    if (menuMode === 'rename') {
        renderAll();
        toast(`Perfil renomeado para “${name}”.`, { type: 'success' });
    } else {
        await selectProfile(id, { switchTablet: true });
        toast(menuMode === 'duplicate' ? `Perfil “${name}” duplicado e ativado no tablet.` : `Perfil “${name}” criado e ativado no tablet.`, { type: 'success' });
    }
    profileBtn.focus();
});

$('menu-confirm-ok').addEventListener('click', async () => {
    const p = editingProfile();
    const kind = confirmKind;
    if (!p || !kind) return;
    if (kind === 'delete-builtin' ? !canDelete(p) : !isEditable(p)) return;
    if (kind === 'restore-face') { await restoreFace(p); return; }
    const okBtn = $('menu-confirm-ok');
    okBtn.disabled = true;
    const url = kind === 'delete-builtin' ? `/api/profiles/${encodeURIComponent(p.id)}` : `/api/presets/${encodeURIComponent(p.id)}`;
    const res = await apiFetch(url, { method: 'DELETE' });
    okBtn.disabled = false;
    if (!res.ok) {
        toast((res.data && res.data.error) || 'Não foi possível excluir o perfil.', { type: 'error' });
        return;
    }
    closePopover();
    cancelAutosave();
    confirmKind = null;
    const removedName = p.name;
    const restored = kind === 'restore-layout' && !!(res.data && res.data.restored);
    await loadProfiles();
    const next = restored ? p.id : (state.profiles[state.current] ? state.current : (state.profiles.default ? 'default' : Object.keys(state.profiles)[0]));
    await selectProfile(next, { switchTablet: false });
    if (restored) toast(`Layout padrão de “${removedName}” restaurado.`, { type: 'success' });
    else if (kind === 'delete-builtin') toast(`Aba “${removedName}” excluída. Para trazê-la de volta: ⋯ → Restaurar abas excluídas.`, { type: 'success' });
    else toast(`Perfil “${removedName}” excluído.`, { type: 'success' });
    profileBtn.focus();
});

/** Volta a face ao padrão (DELETE /api/faces/:id) e adota a resposta: o padrão com o rev da lápide; a edição pendente, o conflito e o Desfazer dela saem. */
async function restoreFace(p) {
    const okBtn = $('menu-confirm-ok');
    okBtn.disabled = true;
    const res = await apiFetch(docUrl('face', p.id), { method: 'DELETE' });
    okBtn.disabled = false;
    const doc = res.ok && res.data && res.data.preset && Array.isArray(res.data.preset.keys) ? res.data.preset : null;
    if (!doc) { toast((res.data && res.data.error) || 'Não foi possível restaurar a face.', { type: 'error' }); return; }
    closePopover();
    cancelGridGestures({ refocus: false });
    const name = p.name || p.id;
    if (state.editingId === p.id) cancelAutosave(); // a edição pendente (e o conflito dela) não vale mais
    else clearSaveConflict(p.id);
    confirmKind = null;
    state.faces[faceShort(p.id)] = { ...adoptFaceDoc(faceShort(p.id), doc), overridden: false };
    dropUndo(p.id);
    state.grow = null;
    if (state.selected !== null) state.selected = null;
    renderAll();
    toast(`O padrão da face “${name}” foi restaurado.`, { type: 'success' });
    profileMenuBtn.focus();
}

// Duplicar para editar (banner de somente leitura)
$('btn-dup-to-edit').addEventListener('click', () => {
    resetMenu();
    togglePopover(profileMenu, profileMenuBtn);
    openMenuForm('duplicate');
});

// Seleção de perfil --------------------------------------------------------
async function selectProfile(id, { switchTablet = false } = {}) {
    if (!state.profiles[id]) return;
    if (state.editingId !== id) {
        cancelGridGestures(); // o gesto pertence ao perfil que está saindo
        await flushAutosave();
        if (hasSaveConflict(editingProfile())) state.dirty = false; // a edição em conflito fica guardada em state.profiles
        state.editingId = id;
        state.docKind = 'profile';
        state.selected = null;
        resetFaceLive(); // o estado vivo de uma face não passa para outro documento
        disarm();
        announcePage();
    }
    if (switchTablet && state.current !== id) {
        const res = await apiJson('/api/profile/switch', 'POST', { profile: id });
        if (!res.ok) toast('Não foi possível ativar o perfil no tablet.', { type: 'error' });
        else state.current = id;
    }
    renderAll();
}

/** Põe uma face (mesa, tocando, sistema) no canvas. A edição pendente do documento que sai é gravada antes, pelo caminho normal. */
async function selectFace(id) {
    const short = isFaceId(id) ? faceShort(id) : id;
    if (FACE_IDS.indexOf(short) < 0 || !state.faces[short]) return;
    const docId = FACE_PREFIX + short;
    if (state.editingId !== docId) {
        cancelGridGestures(); // o gesto pertence ao documento que está saindo
        await flushAutosave();
        if (hasSaveConflict(editingProfile())) state.dirty = false; // a edição em conflito fica guardada no documento dela
        state.editingId = docId;
        state.docKind = 'face';
        state.selected = null;
        resetFaceLive();
        disarm();
        announcePage();
    }
    renderAll();
}

// Grade e HUD ---------------------------------------------------------------
function fillSelect(sel, from, to) {
    sel.textContent = '';
    for (let i = from; i <= to; i++) sel.appendChild(h('option', { value: String(i), text: String(i) }));
}
fillSelect(selRows, 1, 5);
fillSelect(selCols, 1, 8);

function normalizeKeys(p) {
    const total = p.rows * p.cols;
    const out = [];
    for (let i = 0; i < total; i++) {
        const existing = (p.keys || []).find(k => k && k.index === i);
        out.push(existing ? { ...existing, index: i } : { index: i, title: '' });
    }
    p.keys = out;
}

/** “A”, “A” e “B”, “A”, “B” e “C”, “A”, “B”, “C” e mais 2. */
function joinNames(names, max = 4) {
    const q = names.map(n => `“${n}”`);
    if (q.length > max) return `${q.slice(0, max - 1).join(', ')} e mais ${q.length - (max - 1)}`;
    return q.length > 1 ? `${q.slice(0, -1).join(', ')} e ${q[q.length - 1]}` : (q[0] || '');
}

/**
 * Plano para mudar a grade para rows x cols mantendo cada tecla na mesma linha e coluna (o índice é recalculado).
 * Aumentar nunca move nem esconde nada. Diminuir é recusado, sem apagar nada, se alguma tecla com conteúdo ficaria
 * de fora ou cortada; tecla vazia de fora some e bloco vazio cortado encolhe para caber.
 * Devolve { ok, map: Map(índice antigo -> novo), blockers, reason }.
 */
function planGridResize(p, rows, cols) {
    const m = gridModel(p);
    const blockers = m.blocks.filter(b => b.content && ((cols < p.cols && b.x + b.w > cols) || (rows < p.rows && b.y + b.h > rows)));
    if (blockers.length) {
        const one = blockers.length === 1;
        const reason = `Não dá para diminuir a grade para ${rows} × ${cols}: ${joinNames(blockers.map(b => b.label))} ${one ? 'ficaria de fora ou cortada' : 'ficariam de fora ou cortadas'}. Mova ou diminua ${one ? 'essa tecla' : 'essas teclas'} antes.`;
        return { ok: false, map: null, blockers: blockers.map(b => b.index), reason };
    }
    const map = new Map();
    for (let i = 0; i < m.total; i++) {
        const x = i % p.cols, y = Math.floor(i / p.cols);
        if (x < cols && y < rows) map.set(i, y * cols + x);
    }
    return { ok: true, map, blockers: [], reason: '' };
}

function onGridChange() {
    const p = editingProfile();
    if (!isEditable(p)) return;
    const rows = clamp(parseInt(selRows.value, 10) || 3, 1, 5);
    const cols = clamp(parseInt(selCols.value, 10) || 5, 1, 8);
    if (rows === p.rows && cols === p.cols) return;
    const plan = planGridResize(p, rows, cols);
    if (!plan.ok) {
        // Os dois seletores voltam: onGridChange lê os dois, e um valor recusado seria aplicado na próxima mudança
        selRows.value = String(p.rows);
        selCols.value = String(p.cols);
        toast(plan.reason, { type: 'warning', duration: 6000 });
        return;
    }
    cancelGridGestures({ refocus: false }); // o gesto usa os índices de antes: cancela antes de remapear (o foco está no seletor)
    pushUndo(p.id);
    normalizeKeys(p);
    const keys = [];
    for (let i = 0; i < rows * cols; i++) keys.push({ index: i, title: '' });
    for (const [from, to] of plan.map) keys[to] = { ...p.keys[from], index: to };
    for (const k of keys) {
        if (!isEmptyKey(k)) continue;
        const s = storedSpan(k);
        const x = k.index % cols, y = Math.floor(k.index / cols);
        if (x + s.cols > cols) { if (cols - x > 1) k.colSpan = cols - x; else delete k.colSpan; }
        if (y + s.rows > rows) { delete k.tall; if (rows - y > 1) k.rowSpan = rows - y; else delete k.rowSpan; }
    }
    p.rows = rows;
    p.cols = cols;
    p.keys = keys;
    if (state.selected !== null) state.selected = plan.map.has(state.selected) ? plan.map.get(state.selected) : null;
    if (p.id === state.current) {
        const live = {};
        for (const [i, v] of Object.entries(state.liveKeys)) if (plan.map.has(Number(i))) live[plan.map.get(Number(i))] = v;
        state.liveKeys = live;
    }
    markDirty();
    renderAll();
}
selRows.addEventListener('change', onGridChange);
selCols.addEventListener('change', onGridChange);
chkHud.addEventListener('change', () => {
    const p = editingProfile();
    if (!isEditable(p)) { chkHud.checked = p ? p.showHardwareHud !== false : true; return; }
    p.showHardwareHud = chkHud.checked;
    markDirty();
});

// --------------------------------------------------------------------------
// Salvamento automático
// --------------------------------------------------------------------------
function stripLive(key) {
    const k = { ...key };
    delete k.active;
    return k;
}

function stripProfile(p) {
    const out = { ...p };
    delete out.builtin;
    return out;
}

/**
 * Corpo do POST /api/presets/:id: o perfil sem estado vivo e, em baseRev, o rev lido (0 se o perfil ainda não tem).
 * O servidor só recusa (409) quem manda baseRev; o rev do documento vai como eco e não conta.
 */
function saveBody(p, kind = docKindOf(p)) {
    const body = { ...stripProfile(p), keys: (p.keys || []).map(stripLive), baseRev: Number.isInteger(p.rev) ? p.rev : 0 };
    if (kind === 'face') { body.id = faceShort(p.id) || body.id; delete body.overridden; } // a face grava com o id curto, e o que é só leitura não vai
    return body;
}

/** Adota o rev que o servidor deu à gravação (a menos que a cópia local já tenha um maior). Uma face gravada passa a ser a do dono (overridden). */
function adoptRev(id, preset, kind = isFaceId(id) ? 'face' : 'profile') {
    const cur = profileOf(id);
    if (cur && preset && Number.isInteger(preset.rev) && !(cur.rev > preset.rev)) cur.rev = preset.rev;
    if (cur && kind === 'face' && preset) cur.overridden = true;
}

/**
 * Depois de um 200: o servidor dá uid às teclas novas (o `ajuste` e a larga são indexados por uid). Copia o uid da resposta para a tecla
 * local de mesmo index, só se ela ainda é o mesmo bloco (mesma ação) e ainda não tem uid: a que mudou durante o POST fica como está.
 * Devolve true se mudou alguma tecla.
 */
function adoptUids(docId, saved) {
    const doc = profileOf(docId);
    if (!doc || !saved || !Array.isArray(saved.keys) || !Array.isArray(doc.keys)) return false;
    const used = new Set(doc.keys.filter(k => k && k.uid).map(k => k.uid));
    let changed = false;
    for (const sk of saved.keys) {
        if (!sk || typeof sk.uid !== 'string' || !sk.uid || used.has(sk.uid)) continue;
        const lk = doc.keys.find(k => k && k.index === sk.index);
        if (!lk || lk.uid || lk.actionId !== sk.actionId) continue;
        lk.uid = sk.uid;
        used.add(sk.uid);
        changed = true;
    }
    return changed;
}

function hasSaveConflict(p) { return !!p && state.conflicts.has(p.id); }

const conflictToastDismiss = new Map(); // id -> fecha o aviso persistente do conflito daquele perfil
function clearSaveConflict(id) {
    state.conflicts.delete(id);
    const dismiss = conflictToastDismiss.get(id);
    conflictToastDismiss.delete(id);
    if (dismiss) dismiss();
}

/** O dono escolheu gravar a versão do perfil em edição por cima da que mudou em outro lugar (o conflito de outro perfil continua). */
function keepLocalVersion() {
    const p = editingProfile();
    const c = p ? state.conflicts.get(p.id) : null;
    if (!c) return;
    p.rev = c.rev;
    clearSaveConflict(p.id);
    state.dirty = true;
    saveNow();
}

/**
 * O dono escolheu a versão do servidor para um perfil em conflito: a edição local é descartada, e com ela os passos do Desfazer
 * (os retratos eram dessa edição). Devolve false se não deu (o aviso fica, para tentar de novo).
 */
async function useServerVersion(id = state.editingId) {
    if (!id || !state.conflicts.has(id)) return false;
    const face = isFaceId(id);
    const res = await apiFetch(face ? docUrl('face', id) : '/api/profiles');
    const read = res.ok && res.data && typeof res.data === 'object' ? (face ? res.data : res.data[id]) : null;
    const server = face ? (read && Array.isArray(read.keys) ? adoptFaceDoc(faceShort(id), read) : null) : read;
    if (!server) { toast('Não foi possível ler a versão do servidor. Tente de novo.', { type: 'error' }); return false; }
    if (!state.conflicts.has(id)) return false; // resolvido enquanto o GET estava no ar
    const editing = id === state.editingId;
    if (editing) cancelGridGestures({ refocus: false });
    if (face) state.faces[faceShort(id)] = server; else state.profiles[id] = server;
    if (editing) cancelAutosave(); // sem salvamento pendente e sem o conflito dele; a edição de outro perfil não é tocada
    else clearSaveConflict(id);
    dropUndo(id);
    if (editing && state.selected !== null && state.selected >= server.rows * server.cols) state.selected = null;
    renderAll();
    if (face && editing) replayFaceLoad(faceShort(id));
    toast(`“${server.name || id}” voltou à versão do servidor.`, { type: 'success' });
    return true;
}

function setSaveState(s) {
    state.saveState = s;
    saveStateEl.dataset.state = s;
    saveStateEl.textContent = { idle: '', dirty: 'Alterações pendentes', saving: 'Salvando…', saved: 'Salvo', error: 'Erro ao salvar — tentar de novo', conflict: 'Mudou em outro lugar — gravar a sua versão', readonly: 'Somente leitura' }[s] || '';
}

function markDirty() {
    const p = editingProfile();
    if (!isEditable(p)) return;
    state.dirty = true;
    setSaveState(hasSaveConflict(p) ? 'conflict' : 'dirty');
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => { state.saveTimer = null; saveNow(); }, AUTOSAVE_MS);
}

function cancelAutosave() {
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = null;
    state.dirty = false;
    // Restaurar ou excluir o perfil em edição descarta a edição em conflito dele (a de outro perfil continua guardada)
    if (hasSaveConflict(editingProfile())) clearSaveConflict(state.editingId);
}

async function saveNow() {
    const p = editingProfile();
    if (!isEditable(p) || !state.dirty) return;
    if (hasSaveConflict(p)) { setSaveState('conflict'); return; } // suspenso até o dono decidir (o aviso)
    if (state.saving) { markDirty(); return false; }
    state.saveDone = postProfile(p);
    return state.saveDone;
}

/**
 * POST do perfil e tratamento da resposta; state.saveDone guarda a promessa enquanto ele está no ar (flushAutosave espera).
 * Devolve true se o servidor gravou.
 */
async function postProfile(p, kind = docKindOf(p)) {
    state.saving = true;
    state.savingId = p.id;
    state.dirty = false;
    setSaveState('saving');
    state.saveSeq++;
    state.savedSeq.set(p.id, state.saveSeq);
    const res = await apiJson(docUrl(kind, p.id), 'POST', saveBody(p, kind));
    state.saving = false;
    state.savingId = null;
    if (res.status === 409) {
        // Outro gerenciador gravou antes: a edição local fica, o salvamento automático para e o aviso oferece gravar por cima
        const cur = res.data && res.data.preset;
        clearSaveConflict(p.id); // um 409 novo do mesmo perfil troca o aviso dele; o conflito de outro perfil continua
        state.conflicts.set(p.id, { id: p.id, rev: cur && Number.isInteger(cur.rev) ? cur.rev : 0 });
        if (state.editingId === p.id) { state.dirty = true; setSaveState('conflict'); }
        conflictToastDismiss.set(p.id, toast(`“${p.name || p.id}” mudou em outro lugar (outro gerenciador gravou antes). Suas alterações continuam aqui e não foram gravadas: clique em “Mudou em outro lugar” para gravar a sua versão por cima, ou em “Usar a do servidor” para ficar com a outra.`, {
            type: 'warning', duration: 0, action: { label: 'Usar a do servidor', run: () => useServerVersion(p.id) }
        }));
        return false;
    }
    if (res.ok) {
        adoptRev(p.id, res.data && res.data.preset, kind);
        if (adoptUids(p.id, res.data && res.data.preset)) scheduleDeckSync(); // o deck da prévia identifica o bloco pelo uid
    }
    if (!res.ok) {
        state.dirty = true;
        setSaveState('error');
        toast((res.data && res.data.error) || `Falha ao salvar “${p.name}” (${res.status || 'sem conexão'}).`, { type: 'error' });
        return false;
    }
    if (state.dirty) { markDirty(); return true; } // alterações feitas durante o POST
    setSaveState('saved');
    if (kind === 'face') replayFaceLoad(faceShort(p.id)); // a loadFace do próprio POST chegou antes da resposta
    return true;
}

async function flushAutosave() {
    // Com um salvamento no ar, a edição feita durante o POST espera a resposta (e o rev novo) e vai logo depois, ainda para o
    // mesmo perfil; o mesmo vale para a edição feita durante o POST deste flush. Quem chama (trocar de perfil, renomear) só
    // segue sem nada no ar nem pendente, a não ser que o salvamento falhe ou entre em conflito (o aviso fica com o dono)
    for (;;) {
        while (state.saving) await state.saveDone;
        if (state.saveTimer) { clearTimeout(state.saveTimer); state.saveTimer = null; }
        if (!state.dirty || !(await saveNow())) return;
    }
}

saveStateEl.addEventListener('click', () => {
    if (state.saveState === 'error') saveNow();
    else if (state.saveState === 'conflict') keepLocalVersion();
});
// O iPad nem sempre dispara beforeunload: ao sair da página ou esconder a aba, a edição pendente vai na hora (sem os 600 ms)
window.addEventListener('pagehide', () => { flushAutosave(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) flushAutosave(); });
window.addEventListener('beforeunload', (e) => {
    if (state.dirty || state.saving) {
        // Último esforço: envia o perfil com keepalive
        const p = editingProfile();
        if (isEditable(p)) {
            try {
                fetch(docUrl(docKindOf(p), p.id), {
                    method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(saveBody(p)) // baseRev velho (outro gerenciador gravou) = 409, nada é apagado
                });
            } catch (err) { /* ignore */ }
        }
        e.preventDefault();
        e.returnValue = '';
    }
});

// --------------------------------------------------------------------------
// Desfazer: até UNDO_LIMIT passos por documento (perfil), só neste navegador. Cada mudança do dono guarda antes um retrato
// ({ rows, cols, keys, fora e, na face, ajuste }); desfazer volta o último e grava pelo caminho normal (markDirty: baseRev, 409). Mudar de perfil
// não mistura as pilhas. A pilha vai embora quando o servidor troca o documento por outro (outro rev) ou o dono escolhe a do servidor.
// --------------------------------------------------------------------------
const UNDO_LIMIT = 50;
const UNDO_MERGE_MS = 800;
let undoMerge = null;       // { docId, field }: digitação em curso; enquanto vier em menos de UNDO_MERGE_MS da anterior, não abre passo novo
let undoMergeTimer = null;

const docRev = (p) => (p && Number.isInteger(p.rev) ? p.rev : 0);

/** O retrato do documento: a grade, as teclas por índice (sem o estado vivo) e a prateleira. */
function undoSnapshot(p) {
    const snap = { rows: p.rows, cols: p.cols, keys: keysByIndex(p).map(stripLive), fora: foraOf(p) };
    if (p.ajuste !== undefined) snap.ajuste = p.ajuste; // o ajuste por classe da face (sem ele, o retrato é o de sempre)
    return JSON.stringify(snap);
}

function syncUndoButton() {
    const p = editingProfile();
    const stack = p ? state.undo.get(p.id) : null;
    $('btn-undo').disabled = !(isEditable(p) && stack && stack.length > 0);
}

function endUndoMerge() {
    undoMerge = null;
    if (undoMergeTimer) clearTimeout(undoMergeTimer);
    undoMergeTimer = null;
}

function armUndoMerge() {
    if (undoMergeTimer) clearTimeout(undoMergeTimer);
    undoMergeTimer = setTimeout(endUndoMerge, UNDO_MERGE_MS);
}

/** Esquece os passos do documento. */
function dropUndo(docId) {
    state.undo.delete(docId);
    if (undoMerge && undoMerge.docId === docId) endUndoMerge();
    syncUndoButton();
}

/** Guarda `before` (um retrato) como o passo mais recente do documento; passou de UNDO_LIMIT, o mais antigo sai. */
function recordUndo(docId, before, { merge = null } = {}) {
    let stack = state.undo.get(docId);
    if (!stack) { stack = []; state.undo.set(docId, stack); }
    stack.push(before);
    while (stack.length > UNDO_LIMIT) stack.shift();
    if (merge) { undoMerge = { docId, field: merge }; armUndoMerge(); } else endUndoMerge();
    syncUndoButton();
    return true;
}

/**
 * Chamada ANTES de cada mudança do dono no documento. merge: nome do campo de uma digitação; as seguintes no mesmo campo, a
 * menos de 800 ms da anterior, ficam no mesmo passo. Devolve true se abriu um passo novo.
 */
function pushUndo(docId, { merge = null } = {}) {
    const p = profileOf(docId);
    if (!isEditable(p)) return false;
    if (merge && undoMerge && undoMerge.docId === docId && undoMerge.field === merge) { armUndoMerge(); return false; }
    return recordUndo(docId, undoSnapshot(p), { merge });
}

/** A mudança que acabou de seguir um pushUndo não mudou nada: o passo não vale (não fica um "desfazer" que não faz nada). */
function dropUndoIfUnchanged(docId) {
    const p = profileOf(docId), stack = state.undo.get(docId);
    if (!p || !stack || !stack.length || stack[stack.length - 1] !== undoSnapshot(p)) return false;
    stack.pop();
    endUndoMerge();
    syncUndoButton();
    return true;
}

/** Volta o último passo do documento em edição e grava. Devolve true se desfez alguma coisa. */
function undo() {
    const p = editingProfile();
    if (!isEditable(p) || gridBusy()) return false;
    const stack = state.undo.get(p.id);
    if (!stack || !stack.length) return false;
    let snap = null;
    try { snap = JSON.parse(stack[stack.length - 1]); } catch (err) { /* retrato ilegível: sai da pilha sem aplicar */ }
    stack.pop();
    endUndoMerge();
    if (!snap || !Array.isArray(snap.keys) || !Array.isArray(snap.fora)) { syncUndoButton(); return false; }
    const oldKeys = keysByIndex(p);
    p.rows = snap.rows;
    p.cols = snap.cols;
    p.keys = snap.keys;
    if (snap.fora.length || Array.isArray(p.fora)) p.fora = snap.fora;
    if (snap.ajuste !== undefined) p.ajuste = snap.ajuste; else delete p.ajuste; // sem ajuste no retrato = a face estava no automático
    state.grow = null;
    if (p.id === state.current) {
        // O estado vivo é da tecla que estava naquele índice: o índice que passou a ter outra tecla perde o dele
        for (const i of Object.keys(state.liveKeys)) {
            const was = oldKeys[i], now = snap.keys[i];
            if (!was || !now || was.actionId !== now.actionId || was.uid !== now.uid) delete state.liveKeys[i];
        }
    }
    if (state.selected !== null && (state.selected >= p.rows * p.cols || coveredIndexes(p).has(state.selected))) state.selected = null;
    renderAll();
    markDirty();
    announce('Desfeito.');
    return true;
}

/** A ação "Desfazer" de um aviso: só desfaz se o passo dele ainda é o último; senão desfaria outra mudança. */
function undoStep(docId, snapshot) {
    const stack = state.undo.get(docId);
    if (state.editingId === docId && stack && stack.length && stack[stack.length - 1] === snapshot) return undo();
    toast('Esse passo já não é o último: use o botão Desfazer da barra para voltar um de cada vez.', { type: 'info', duration: 5000 });
    return false;
}

$('btn-undo').addEventListener('click', () => { undo(); });

/** Foco num lugar onde Ctrl+Z é do campo (digitação), não do documento. */
function isTextEntry(el) {
    if (!el) return false;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
    if (el.isContentEditable === true) return true;
    const ce = el.getAttribute ? el.getAttribute('contenteditable') : null;
    return ce !== null && ce !== undefined && String(ce).toLowerCase() !== 'false';
}

document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== 'z') return; // Ctrl/Cmd + Shift + Z seria refazer: não há
    if (isTextEntry(e.target)) return;
    if (openPopover || settingsModal.classList.contains('active') || pluginsModal.classList.contains('active')) return;
    if (undo()) e.preventDefault();
});

// --------------------------------------------------------------------------
// Catálogo de ações
// --------------------------------------------------------------------------
function buildActionIndex() {
    state.actionById.clear();
    for (const g of state.catalog.groups || []) {
        for (const a of g.actions || []) state.actionById.set(a.id, { ...a, groupId: g.id, groupLabel: g.label, groupIcon: g.icon });
    }
}

function volumeApps() {
    const apps = new Map();
    const g = (state.catalog.groups || []).find(x => x.id === 'volume');
    for (const a of (g && g.actions) || []) {
        const m = /^vol_slider:([^:]+)$/.exec(a.id);
        if (m) apps.set(m[1], a.label.replace(/^Fader\s+/i, ''));
    }
    if (!apps.size) apps.set('master', 'Master PC');
    if (!apps.has('fans')) apps.set('fans', 'Ventoinhas (CoolerControl)');
    return apps;
}

/** Ícone de uma ação do catálogo: do conjunto embutido ou URL própria (apps instalados, plugins). */
function actionIconUrl(a) {
    if (!a) return null;
    if (a.iconData) return a.iconData;
    if (a.iconUrl) return a.iconUrl;
    return state.icons[a.icon] || null;
}

/** Descreve uma ação mesmo quando parametrizada e ausente do catálogo. */
function describeAction(actionId) {
    if (!actionId) return null;
    const known = state.actionById.get(actionId);
    if (known) return known;
    let m;
    if ((m = /^launch:app:(.+)$/.exec(actionId))) {
        return { id: actionId, label: m[1], icon: 'open', kind: 'action', groupId: 'apps', groupLabel: 'Abrir aplicativo', hint: 'Aplicativo não encontrado neste PC' };
    }
    if ((m = /^switch:(.+)$/.exec(actionId))) {
        const p = profileOf(m[1]);
        return { id: actionId, label: p ? p.name : m[1], icon: PROFILE_ICON_BY_ID[m[1]] || 'grid', kind: 'action', groupId: 'navigation', groupLabel: 'Trocar de tela' };
    }
    if ((m = /^vol_slider:(.+)$/.exec(actionId))) {
        return { id: actionId, label: `Fader ${volumeApps().get(m[1]) || m[1]}`, icon: 'volume', kind: 'slider', groupId: 'volume', groupLabel: 'Volume por app' };
    }
    if ((m = /^spotify:play:(.*)$/.exec(actionId))) {
        const uri = m[1];
        const t = /^spotify:([a-z]+):/.exec(uri);
        const kind = { playlist: 'Playlist', album: 'Álbum', artist: 'Artista', track: 'Faixa', show: 'Podcast', episode: 'Episódio' }[t ? t[1] : ''] || 'Playlist';
        return { id: actionId, label: uri ? `Tocar ${kind.toLowerCase()}` : 'Tocar playlist / álbum', icon: 'playlist', kind: 'action', groupId: 'spotify', groupLabel: 'Spotify', hint: uri ? uri : 'Cole o link do Spotify no campo abaixo' };
    }
    if ((m = /^vol_step:([^:]+):([+-]\d+)$/.exec(actionId))) {
        const sign = m[2].startsWith('-') ? '−' : '+';
        return { id: actionId, label: `${volumeApps().get(m[1]) || m[1]} ${sign}${m[2].slice(1)}%`, icon: m[2].startsWith('-') ? 'vol_down' : 'vol_up', kind: 'action', groupId: 'volume', groupLabel: 'Volume por app' };
    }
    return { id: actionId, label: actionId, icon: 'grid', kind: 'action', groupId: 'other', groupLabel: 'Ação' };
}

const actionGroupsEl = $('action-groups');
const actionSearch = $('action-search');

let libraryKind = null; // o tipo de documento para o qual a biblioteca foi desenhada ('profile' ou 'face')
let lastLibraryMarks = null; // o que as marcas "já está na face" mostram (para não refazer à toa)

function renderActions() {
    const q = actionSearch.value.trim().toLowerCase();
    actionGroupsEl.textContent = '';
    pruneInfo();
    let shown = 0;
    const allGroups = state.catalog.groups || [];
    for (const g of allGroups) {
        // Painel abre com tudo recolhido; só expande o que o usuário abrir (a busca expande temporariamente)
        if (!state.seenGroups.has(g.id)) { state.seenGroups.add(g.id); state.collapsed.add(g.id); }
    }
    // Numa face não há plugins do Stream Deck: só os perfis sabem coletar e guardar as teclas deles
    libraryKind = docKindOf(editingProfile());
    lastLibraryMarks = null;
    const groups = libraryKind === 'face' ? allGroups.filter(g => !g.plugin) : allGroups;
    $('btn-collapse-all').textContent = groups.length && groups.every(g => state.collapsed.has(g.id)) ? 'Expandir tudo' : 'Recolher tudo';
    for (const g of groups) {
        const actions = (g.actions || []).filter(a => !q || `${a.label} ${a.id} ${a.hint || ''} ${g.label}`.toLowerCase().includes(q));
        if (!actions.length) continue;
        shown += actions.length;
        const expanded = q ? true : !state.collapsed.has(g.id);
        const head = h('button', {
            type: 'button', class: 'agroup-head', 'aria-expanded': expanded ? 'true' : 'false', 'aria-controls': `agroup-${g.id}`,
            onclick: () => {
                if (state.collapsed.has(g.id)) state.collapsed.delete(g.id); else state.collapsed.add(g.id);
                renderActions();
            }
        },
            (g.iconData || state.icons[g.icon]) ? iconImg(g.iconData || state.icons[g.icon], 'agroup-icon') : svgIcon('i-grid'),
            h('span', { text: g.label }),
            h('span', { class: 'agroup-count', text: String(actions.length) }),
            svgIcon('i-chevron', 'ico agroup-chev')
        );
        const body = h('div', { class: 'agroup-body', id: `agroup-${g.id}` });
        for (const a of actions) body.appendChild(renderActionItem(a, g));
        actionGroupsEl.appendChild(h('div', { class: 'agroup', dataset: g.plugin ? { group: g.id, plugin: '1' } : { group: g.id } }, head, body));
    }
    if (!shown) actionGroupsEl.appendChild(h('div', { class: 'actions-empty', text: q ? `Nenhuma ação para “${actionSearch.value.trim()}”.` : 'Nenhuma ação disponível.' }));
    syncLibraryMarks();
}

/** O tipo do bloco no motor, com a capa e a faixa do "agora" contadas como o mesmo tipo da ação (a ação do catálogo não tem vista). */
function blockFamily(key) {
    const L = window.MatDeckLayout;
    const t = L && L.tipoDe ? L.tipoDe(key) : 'tecla';
    return t === 'capa' || t === 'faixa' ? 'agora' : t;
}

const ON_FACE_SUFFIX = '. Já está na face';

/**
 * Marca na biblioteca o que a face em edição já tem ("já está na face"): alguma tecla com o mesmo tipo de bloco (a tabela tipo ↔ ação do
 * motor) e a mesma ação. Sem face em edição, nada leva a marca. Só mexe nas classes e nos textos, sem refazer a lista (o arrasto e o foco ficam).
 * Se o documento mudou de perfil para face (ou o contrário), a lista inteira é refeita: a face não mostra os plugins.
 */
function syncLibraryMarks() {
    if (libraryKind === null) return; // a biblioteca ainda não foi desenhada
    const p = editingProfile();
    const kind = docKindOf(p);
    if (kind !== libraryKind) { renderActions(); return; }
    const present = new Set();
    if (kind === 'face') for (const k of p.keys || []) if (k && k.actionId && isOccupant(k)) present.add(`${blockFamily(k)}|${k.actionId}`);
    const sig = `${kind}|${[...present].sort().join(',')}`;
    if (sig === lastLibraryMarks) return;
    lastLibraryMarks = sig;
    for (const item of actionGroupsEl.querySelectorAll('.aitem')) {
        const id = item.dataset.actionId;
        const on = kind === 'face' && present.has(`${blockFamily({ actionId: id })}|${id}`);
        item.classList.toggle('is-on-face', on);
        setHidden(item.querySelector('.aitem-onface'), !on);
        const label = item.getAttribute('aria-label') || '';
        const base = label.endsWith(ON_FACE_SUFFIX) ? label.slice(0, -ON_FACE_SUFFIX.length) : label;
        item.setAttribute('aria-label', on ? base + ON_FACE_SUFFIX : base);
    }
}

/** "2×1" quando a ação entra maior que 1×1 numa tecla nova (o catálogo diz no defaultSpan); senão null. */
function defaultSizeText(a) {
    const d = a && a.defaultSpan;
    if (!d) return null;
    const cols = Math.max(1, parseInt(d.cols, 10) || 1), rows = Math.max(1, parseInt(d.rows, 10) || 1);
    return cols > 1 || rows > 1 ? `${cols}×${rows}` : null;
}

function renderActionItem(a, g) {
    const iconUrl = actionIconUrl(a);
    const size = defaultSizeText(a);
    const infoText = [a.kind === 'indicator' ? 'Indicador: só mostra estado.' : '', a.hint || ''].filter(Boolean).join(' ');
    const item = h('div', {
        class: 'aitem' + (state.armed && state.armed.id === a.id ? ' is-armed' : ''),
        role: 'button', tabindex: '0', dataset: { actionId: a.id },
        'aria-label': `${a.label} (${g.label})${a.hint ? '. ' + a.hint : ''}${size ? `. Tamanho padrão ${size}` : ''}`,
        'aria-pressed': state.armed && state.armed.id === a.id ? 'true' : 'false'
    },
        h('span', { class: 'aitem-icon' }, iconUrl ? iconImg(iconUrl) : svgIcon('i-bolt')),
        h('span', { class: 'aitem-label', text: a.label }),
        h('span', { class: 'aitem-onface', text: 'já está na face', hidden: true, 'aria-hidden': 'true' }),
        size ? h('span', { class: 'aitem-size', text: size, 'aria-hidden': 'true' }) : null,
        a.kind === 'indicator' ? h('span', { class: 'aitem-kind kind-indicator', text: 'info' }) : null,
        a.kind === 'slider' ? h('span', { class: 'aitem-kind kind-slider', text: 'fader' }) : null,
        infoText ? infoButton(infoText) : null
    );

    item.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.info-btn')) return;
        beginPointerDrag(e, item, { type: 'action', action: a, label: a.label, iconUrl: actionIconUrl(a) });
    });
    item.addEventListener('click', (e) => {
        if (e.target.closest('.info-btn')) return;
        if (pointerDragJustEnded()) return;
        if (state.armed && state.armed.id === a.id) disarm();
        else arm(a);
    });
    item.addEventListener('keydown', (e) => {
        if (e.target.closest('.info-btn')) return; // Enter e Espaço no botão de informação abrem o balão, não atribuem a ação
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (state.selected !== null && isEditable(editingProfile())) { assignAction(state.selected, a); toast(`“${a.label}” atribuída à tecla ${state.selected + 1}.`, { type: 'success', duration: 1800 }); }
            else if (state.armed && state.armed.id === a.id) disarm();
            else arm(a);
        }
    });
    return item;
}

actionSearch.addEventListener('input', renderActions);
$('btn-collapse-all').addEventListener('click', () => {
    const all = (state.catalog.groups || []).map(g => g.id);
    const allCollapsed = all.every(id => state.collapsed.has(id));
    state.collapsed = allCollapsed ? new Set() : new Set(all);
    renderActions();
});

// Atribuição por toque: tocar na ação, depois na tecla
const armedBar = $('armed-bar');
const armedText = $('armed-text');

function arm(action) {
    if (!isEditable(editingProfile())) { toast('Perfil embutido: duplique para editar.', { type: 'warning' }); return; }
    state.armed = action;
    document.body.classList.add('is-armed');
    armedText.textContent = '';
    armedText.append('Toque numa tecla para colocar ', h('strong', { text: `“${action.label}”` }));
    if (state.selected !== null) {
        armedText.append(' ', h('button', { type: 'button', class: 'link-btn', onclick: () => { assignAction(state.selected, action); disarm(); } }, `ou use a tecla ${state.selected + 1}`));
    }
    setHidden(armedBar, false);
    renderActions();
}

function disarm() {
    if (!state.armed) return;
    state.armed = null;
    document.body.classList.remove('is-armed');
    setHidden(armedBar, true);
    renderActions();
}
$('armed-cancel').addEventListener('click', disarm);

// --------------------------------------------------------------------------
// Arrastar por ponteiro (ação -> tecla, tecla -> tecla)
// O drag and drop nativo do navegador falha em Wayland e no toque; isto usa Pointer Events:
// mouse arrasta ao mover 6px; toque/caneta arrasta depois de segurar 250 ms (para não roubar a rolagem).
// O destino é a célula sob o ponteiro, pela geometria da grade (vãos e células cobertas também são alvo).
// Tecla arrastada: o planejador (planMove) decide, a grade mostra o destino e os deslocados, e soltar aplica
// o mesmo plano recalculado no ponto de soltura.
// --------------------------------------------------------------------------
const PDRAG_THRESHOLD_PX = 6;
const PDRAG_HOLD_MS = 250;
// { payload, source, startX, startY, active, pointerId, ghost, over, holdTimer, profileId, grab, grabOffset, cell, plan, reasonEl }
let pdrag = null;
let pdragEndedAt = 0;
// Modo de pegar pelo teclado (veja "Teclado na grade"): { from, cell (canto de cima à esquerda do destino), plan, label, profileId,
// layout (layoutSignature na hora de pegar: o modo só vale enquanto o arranjo é o mesmo) }
let kgrab = null;
// Modo de pegar um item da prateleira pelo teclado (veja "Fora da face"): { from, item, cell (canto de cima à esquerda do destino), label, profileId }
let sgrab = null;
// Gesto de ajuste por classe (veja "Ajuste por classe"): { uid, classe, mode: 'move' | 'size', source, startX, startY, pointerId, active, touch, holdTimer,
// block (c, r, w, h, pagina como o deck o desenhou), grab (a célula do bloco por onde ele foi pego), docId, next (o retângulo de agora) }
let adrag = null;
let lastShelfSig = null;      // o que a prateleira desenhada mostra
let shelfRenderPending = false; // reconstrução pedida durante um gesto, feita quando ele termina

function pointerDragJustEnded() {
    return Date.now() - pdragEndedAt < 400;
}

// Com o dedo, o arrasto começa parado (segurar 250 ms): o primeiro movimento seguinte já é do arrasto. O navegador, porém, ainda
// toma esse movimento como rolagem da lista sob o dedo (a #action-groups da folha, a prateleira) e manda um pointercancel, que
// desfaz o arrasto. Barrar o touchmove enquanto o arrasto está ativo mantém o gesto com a página. Tem de ser { passive: false }
// (o Chrome trata o touchmove do document como passivo) e registrado de partida, não só no pointerdown.
document.addEventListener('touchmove', (e) => {
    if (((pdrag && pdrag.active) || (adrag && adrag.active)) && e.cancelable) e.preventDefault();
}, { passive: false });

/** Vão entre células na tela: o do deck vezes a escala quando o canvas está com o layout dele; senão o de sempre (KEY_GAP). */
function gridGap() {
    const v = parseFloat(deviceGrid.style.getPropertyValue('--key-gap'));
    return isFinite(v) && v >= 0 ? v : KEY_GAP;
}

/** Medidas da grade na tela: canto, passo entre células (tecla + vão), tamanho da tecla e o vão. */
function gridMetrics(p = editingProfile()) {
    if (!p || deviceGrid.hasAttribute('hidden')) return null; // numa classe derivada a grade do tablet está escondida: não há célula
    const r = deviceGrid.getBoundingClientRect();
    if (!r || !(r.width > 0) || !(r.height > 0)) return null;
    const gap = gridGap();
    const pitchX = (r.width + gap) / p.cols, pitchY = (r.height + gap) / p.rows;
    return { left: r.left, top: r.top, pitchX, pitchY, sizeX: pitchX - gap, sizeY: pitchY - gap, gap };
}

/** Célula sob o ponto (x, y) da tela: o vão entre duas células se divide ao meio; fora da grade = null. */
function cellFromPoint(x, y, p = editingProfile()) {
    const g = gridMetrics(p);
    if (!g) return null;
    const fx = (x - g.left + g.gap / 2) / g.pitchX, fy = (y - g.top + g.gap / 2) / g.pitchY;
    if (!(fx >= 0 && fy >= 0 && fx < p.cols && fy < p.rows)) return null;
    return Math.floor(fy) * p.cols + Math.floor(fx);
}

/** Índice da tecla desenhada sobre a célula: ela mesma, ou o dono do bloco que a cobre. */
function visibleOwnerOf(cell, p = editingProfile()) {
    if (!p || !Number.isInteger(cell) || cell < 0 || cell >= p.rows * p.cols) return null;
    const covered = coveredIndexes(p);
    if (!covered.has(cell)) return cell;
    const cx = cell % p.cols, cy = Math.floor(cell / p.cols);
    for (const k of p.keys || []) {
        if (!k || covered.has(k.index) || k.index < 0 || k.index >= p.rows * p.cols) continue;
        const sp = spanOf(k, p);
        const x = k.index % p.cols, y = Math.floor(k.index / p.cols);
        if (cx >= x && cx < x + sp.cols && cy >= y && cy < y + sp.rows) return k.index;
    }
    return cell;
}

function beginPointerDrag(e, source, payload) {
    if (sgrab) cancelShelfGrab({ refocus: false }); // o ponteiro assume: o modo de pegar da prateleira acaba
    if (kgrab) {
        // Mouse no meio do modo de pegar pelo teclado: cancela o modo; se a grade foi refeita, a origem é o nó novo
        cancelKeyGrab();
        if (payload.type === 'key' && !source.isConnected) source = deviceGrid.querySelector(`.mkey[data-index="${payload.from}"]`) || source;
    }
    if (pdrag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = editingProfile();
    if (!isEditable(p)) return; // o clique ainda avisa "duplique para editar"
    pdrag = { payload, source, startX: e.clientX, startY: e.clientY, active: false, pointerId: e.pointerId, ghost: null, over: null, holdTimer: null, touch: e.pointerType !== 'mouse', profileId: p.id, grab: null, grabOffset: null, cell: undefined, plan: null, reasonEl: null };
    if (payload.type === 'key') {
        // A célula do bloco por onde ele foi pego fica sob o ponteiro durante o arrasto
        const g = gridMetrics(p);
        const def = (p.keys || []).find(k => k && k.index === payload.from);
        const sp = spanOf(def, p);
        const ax = payload.from % p.cols, ay = Math.floor(payload.from / p.cols);
        const cell = cellFromPoint(e.clientX, e.clientY, p);
        pdrag.span = sp;
        pdrag.grab = cell === null ? { x: 0, y: 0 } : { x: clamp(cell % p.cols - ax, 0, sp.cols - 1), y: clamp(Math.floor(cell / p.cols) - ay, 0, sp.rows - 1) };
        if (g) pdrag.grabOffset = { x: e.clientX - (g.left + ax * g.pitchX), y: e.clientY - (g.top + ay * g.pitchY) };
    }
    if (pdrag.touch) {
        // segurar para arrastar; mover antes disso é rolagem
        pdrag.holdTimer = setTimeout(() => { if (pdrag && !pdrag.active) activatePointerDrag(e.clientX, e.clientY); }, PDRAG_HOLD_MS);
    }
    window.addEventListener('pointermove', onPointerDragMove, { passive: false });
    window.addEventListener('pointerup', onPointerDragEnd);
    window.addEventListener('pointercancel', onPointerDragCancel);
    window.addEventListener('keydown', onPointerDragKey);
}

function activatePointerDrag(x, y) {
    if (!pdrag || pdrag.active) return;
    pdrag.active = true;
    disarm();
    try { pdrag.source.setPointerCapture(pdrag.pointerId); } catch (err) { /* ignore */ }
    pdrag.source.classList.add('is-dragging');
    document.body.classList.add('is-pdrag');
    const g = pdrag.payload.type === 'key' ? gridMetrics() : null;
    const ghost = g && pdrag.grabOffset
        ? buildBlockGhost(pdrag.source, pdrag.span, g)
        : h('div', { class: 'pdrag-ghost', 'aria-hidden': 'true' },
            pdrag.payload.iconUrl ? h('img', { src: pdrag.payload.iconUrl, alt: '' }) : svgIcon('i-bolt'),
            h('span', { text: pdrag.payload.label || '' })
        );
    if (!g) pdrag.grabOffset = null;
    document.body.appendChild(ghost);
    pdrag.ghost = ghost;
    movePointerGhost(x, y);
}

/** Fantasma do arrasto de tecla: cópia translúcida da tecla, no tamanho real do bloco. */
function buildBlockGhost(source, span, g) {
    const copy = source.cloneNode(true);
    for (const el of copy.querySelectorAll('.mkey-clear')) el.remove();
    copy.classList.remove('is-selected', 'is-drop', 'is-dragging');
    for (const attr of ['tabindex', 'role', 'aria-label', 'aria-selected']) copy.removeAttribute(attr);
    delete copy.dataset.index;
    copy.style.setProperty('--key-size', `${Math.round(g.sizeX)}px`);
    copy.style.width = `${Math.round(span.cols * g.pitchX - g.gap)}px`;
    copy.style.height = `${Math.round(span.rows * g.pitchY - g.gap)}px`;
    return h('div', { class: 'pdrag-ghost is-block', 'aria-hidden': 'true' }, copy);
}

function movePointerGhost(x, y) {
    if (!pdrag || !pdrag.ghost) return;
    const off = pdrag.grabOffset;
    pdrag.ghost.style.transform = off
        ? `translate(${Math.round(x - off.x)}px, ${Math.round(y - off.y)}px)`
        : `translate(${Math.round(x + 14)}px, ${Math.round(y + 10)}px)`;
    const p = editingProfile();
    const cell = p && p.id === pdrag.profileId ? cellFromPoint(x, y, p) : null;
    if (pdrag.payload.type === 'key' || pdrag.payload.type === 'shelf') {
        if (cell !== pdrag.cell || p !== pdrag.planProfile) {
            pdrag.cell = cell;
            pdrag.planProfile = p;
            pdrag.plan = cell === null ? null : (pdrag.payload.type === 'key' ? planMove(p, pdrag.payload.from, cell, { grab: pdrag.grab }) : planShelfDrop(p, pdrag.payload.item, cell));
            showDropPreview(pdrag.plan);
        }
        showDragReason(pdrag.plan && pdrag.plan.kind === 'refuse' ? pdrag.plan.reason : '', x, y);
        return;
    }
    const owner = cell === null ? null : visibleOwnerOf(cell, p);
    const target = owner === null ? null : deviceGrid.querySelector(`.mkey[data-index="${owner}"]`);
    if (pdrag.over !== target) {
        if (pdrag.over) pdrag.over.classList.remove('is-drop');
        if (target) target.classList.add('is-drop');
        pdrag.over = target;
    }
}

/** Pré-visualização dentro da grade: destino do bloco (mover, trocar ou recusa) e para onde vão os deslocados. */
function showDropPreview(plan) {
    clearDropPreview();
    if (!plan || !plan.rect || plan.kind === 'noop') return;
    const place = (el, r) => {
        el.style.gridColumn = `${r.x + 1} / span ${r.w}`;
        el.style.gridRow = `${r.y + 1} / span ${r.h}`;
    };
    const mode = plan.ok ? plan.kind : 'refuse';
    const target = h('div', { class: `grid-drop-target is-${mode}`, 'aria-hidden': 'true', dataset: { state: mode, anchor: String(plan.to) } });
    place(target, plan.rect);
    deviceGrid.appendChild(target);
    if (!plan.ok) return;
    for (const d of plan.displaced) {
        const el = h('div', { class: 'grid-drop-shift', 'aria-hidden': 'true', dataset: { from: String(d.from), to: String(d.to) } }, h('span', { text: d.label }));
        place(el, d);
        deviceGrid.appendChild(el);
    }
}
function clearDropPreview() {
    for (const el of deviceGrid.querySelectorAll('.grid-drop-target, .grid-drop-shift')) el.remove();
}

/** Motivo da recusa perto do ponteiro (e cursor de proibido); texto vazio esconde. */
function showDragReason(text, x, y) {
    if (!pdrag) return;
    document.body.classList.toggle('is-pdrag-refuse', !!text);
    let el = pdrag.reasonEl;
    if (!text) { if (el) el.hidden = true; return; }
    if (!el) {
        el = h('div', { class: 'pdrag-reason', 'aria-hidden': 'true' });
        document.body.appendChild(el);
        pdrag.reasonEl = el;
    }
    el.hidden = false;
    if (el.textContent !== text) el.textContent = text;
    const left = x + 16 + 290 > window.innerWidth ? x - 16 - 290 : x + 16;
    el.style.transform = `translate(${Math.round(Math.max(4, left))}px, ${Math.round(y + 20)}px)`;
}

function onPointerDragMove(e) {
    if (!pdrag || e.pointerId !== pdrag.pointerId) return;
    const dx = Math.abs(e.clientX - pdrag.startX);
    const dy = Math.abs(e.clientY - pdrag.startY);
    if (!pdrag.active) {
        if (Math.max(dx, dy) < PDRAG_THRESHOLD_PX) return;
        if (pdrag.touch) { cleanupPointerDrag(); return; } // toque: mover antes de segurar é rolagem
        activatePointerDrag(e.clientX, e.clientY);
    }
    e.preventDefault();
    movePointerGhost(e.clientX, e.clientY);
}

function onPointerDragEnd(e) {
    if (!pdrag || e.pointerId !== pdrag.pointerId) return;
    const { active: wasActive, payload, grab, profileId } = pdrag;
    cleanupPointerDrag();
    if (!wasActive) return;
    pdragEndedAt = Date.now();
    const p = editingProfile();
    if (!p || p.id !== profileId || !isEditable(p)) return;
    const cell = cellFromPoint(e.clientX, e.clientY, p);
    if (cell === null) return;
    if (payload.type === 'action') {
        // Soltar não abre o inspetor: só seleciona o destino se já havia tecla selecionada
        const index = visibleOwnerOf(cell, p);
        const hadSelection = state.selected !== null;
        assignAction(index, payload.action);
        if (hadSelection) selectKey(index);
        toast(`“${payload.action.label}” atribuída à tecla ${index + 1}.`, { type: 'success', duration: 1800 });
    } else if (payload.type === 'key') {
        // O mesmo plano da pré-visualização, no ponto de soltura; a seleção acompanha a tecla (commitMovePlan)
        const plan = moveKey(payload.from, cell, { grab });
        if (plan && plan.ok) focusKeyNode(plan.to);
    } else if (payload.type === 'shelf') {
        dropFromShelf(payload.from, cell, { item: payload.item }); // recusa: avisa o motivo e o item fica na prateleira
    }
}

/** Foco na tecla desenhada sobre a célula (o dono do bloco, se coberta), sem rolar a página. */
function focusKeyNode(index) {
    const owner = visibleOwnerOf(index);
    const el = owner === null ? null : deviceGrid.querySelector(`.mkey[data-index="${owner}"]`);
    if (!el) return;
    for (const n of deviceGrid.querySelectorAll('.mkey')) n.tabIndex = n === el ? 0 : -1;
    el.focus({ preventScroll: true });
}

function onPointerDragCancel(e) {
    if (!pdrag || e.pointerId !== pdrag.pointerId) return;
    if (pdrag.active) pdragEndedAt = Date.now();
    cleanupPointerDrag();
}

function onPointerDragKey(e) {
    if (e.key === 'Escape' && pdrag) { if (pdrag.active) pdragEndedAt = Date.now(); cleanupPointerDrag(); }
}

function cleanupPointerDrag() {
    if (!pdrag) return;
    if (pdrag.holdTimer) clearTimeout(pdrag.holdTimer);
    if (pdrag.over) pdrag.over.classList.remove('is-drop');
    if (pdrag.ghost) pdrag.ghost.remove();
    if (pdrag.reasonEl) pdrag.reasonEl.remove();
    clearDropPreview();
    pdrag.source.classList.remove('is-dragging');
    try { pdrag.source.releasePointerCapture(pdrag.pointerId); } catch (err) { /* ignore */ }
    document.body.classList.remove('is-pdrag', 'is-pdrag-refuse');
    window.removeEventListener('pointermove', onPointerDragMove);
    window.removeEventListener('pointerup', onPointerDragEnd);
    window.removeEventListener('pointercancel', onPointerDragCancel);
    window.removeEventListener('keydown', onPointerDragKey);
    pdrag = null;
    if (gridRenderPending) renderGrid(); // reconstrução pedida durante o gesto
    if (shelfRenderPending) renderShelf();
}

/** Cancela qualquer gesto em andamento na grade (ex.: o perfil em edição vai mudar). refocus: false = o foco fica onde está. */
function cancelGridGestures({ refocus = true } = {}) {
    if (sgrab) cancelShelfGrab({ refocus: false });
    if (kgrab) cancelKeyGrab({ refocus });
    if (pdrag) {
        if (pdrag.active) pdragEndedAt = Date.now();
        cleanupPointerDrag();
    }
    if (adrag) {
        if (adrag.active) pdragEndedAt = Date.now();
        cleanupAdjustDrag();
    }
}

// --------------------------------------------------------------------------
// Aparelho: grade de teclas
// --------------------------------------------------------------------------
const deviceWrap = $('device-wrap');
const deviceGrid = $('device-grid');
const KEY_GAP = 14;
const SHELL_PAD = 22 * 2 + 10 * 2 + 4; // moldura + bisel + bordas

function fitKeys() {
    placeDeckFrame();
    const p = editingProfile();
    if (!p) return;
    deviceGrid.style.setProperty('--cols', String(p.cols));
    deviceGrid.style.setProperty('--rows', String(p.rows));
    if (applyDeckGeometry(p)) return; // com o layout do deck, a célula, o vão e a posição são os dele
    const w = deviceWrap.clientWidth - SHELL_PAD - 8;
    const hgt = deviceWrap.clientHeight - SHELL_PAD - 16;
    const size = Math.floor(Math.min((w - KEY_GAP * (p.cols - 1)) / p.cols, (hgt - KEY_GAP * (p.rows - 1)) / p.rows));
    deviceGrid.style.setProperty('--key-size', `${clamp(size, 52, 168)}px`);
}
new ResizeObserver(() => fitKeys()).observe(deviceWrap);

// --------------------------------------------------------------------------
// Canvas: o deck de verdade (index.html?previa=1, o mesmo app.js) num iframe da mesma origem, e a camada de alvos por cima.
// O gerenciador manda o documento por postMessage e o deck devolve o layout que o motor calculou; com ele a grade de alvos
// (#device-grid) ganha a posição, a célula e o vão do deck vezes a escala. Sem o layout, vale a grade quadrada de sempre.
// --------------------------------------------------------------------------
const DECK_CLASS = 'tablet-deitado';       // a classe do arranjo salvo: nela o canvas é a grade do tablet; nas outras é a camada de alvos derivada
const DECK_SHELL_PAD = 22 * 2 + 4;         // moldura do aparelho e bordas (o bisel some: a tela do deck é o bisel)
const AJUSTE_CLASSES = ['tablet-empe', 'celular-empe', 'celular-deitado', 'celular-baixo']; // o servidor recusa o tablet deitado: lá vale o arranjo salvo
const AJUSTE_FIELDS = { c: 0, r: 0, w: 1, h: 1, pagina: 0 };   // campo do ajuste de um bloco -> mínimo (o servidor aceita até 99)

function deckFrame() { return $('deck-frame'); }

/** [topo, direita, baixo, esquerda] em px inteiros, de uma lista ou de { t, r, b, l }; o que não for número vira 0. */
function safeList(raw) {
    const px = (v) => { const n = Number(v); return isFinite(n) && n > 0 ? Math.round(n) : 0; };
    if (Array.isArray(raw)) return [px(raw[0]), px(raw[1]), px(raw[2]), px(raw[3])];
    if (raw && typeof raw === 'object') return [px(raw.t), px(raw.r), px(raw.b), px(raw.l)];
    return [0, 0, 0, 0];
}

/** Uma tela do canvas: de um aparelho em linha (kind 'device', com o id dele) ou de exemplo do motor (kind 'example'). */
function makeScreen(kind, label, w, hgt, safe, deviceId) {
    return { kind, label: String(label || ''), w: Math.round(w), h: Math.round(hgt), safe: safeList(safe), deviceId: deviceId || null };
}
const sameScreen = (a, b) => !!a && !!b && a.w === b.w && a.h === b.h && a.safe.join() === b.safe.join();

/** A tela medida de um aparelho em linha (o viewport que o deck dele anunciou); null sem ela (fora do ar, deck antigo). */
function deviceScreen(d) {
    const vp = d && d.online && d.live ? d.live.viewport : null;
    const w = vp ? Number(vp.w) : 0, hgt = vp ? Number(vp.h) : 0;
    return w > 0 && hgt > 0 && isFinite(w) && isFinite(hgt) ? makeScreen('device', d.name || 'Aparelho', w, hgt, vp.safe, d.id) : null;
}

/** A classe do motor para uma tela: pela medida (com as áreas seguras), nunca pelo nome que o aparelho deu. */
function screenClass(screen) {
    const L = window.MatDeckLayout;
    return L && L.classeDe ? L.classeDe({ w: screen.w, h: screen.h, safe: screen.safe }) : DECK_CLASS;
}
function canvasClass() { return screenClass(state.canvas.screen); }
/** A tela do canvas é de uma classe derivada (não o tablet deitado)? */
function isDerivedClass() { return canvasClass() !== DECK_CLASS; }

/**
 * A face em edição, nesta tela, é desenhada pelo deck na variante larga (tablet deitado com 1100 px de área útil e a face tem larga)? A grade que
 * o gerenciador edita é a da base (uma coluna a menos): não há célula dela debaixo do que o deck desenha, então a larga só se vê, nos alvos do motor.
 */
function isWideFace(p = editingProfile()) {
    const L = window.MatDeckLayout;
    if (!p || docKindOf(p) !== 'face' || !p.larga || !L || !L.faceDeDoc || !L.usaLarga || isDerivedClass()) return false;
    const s = state.canvas.screen;
    return L.usaLarga(L.faceDeDoc(Object.assign({}, p, { keys: previewKeys(p), id: faceShort(p.id) || p.id })), { w: s.w, h: s.h, safe: s.safe });
}

/** O canvas mostra os alvos do motor (a grade do tablet some)? Numa classe derivada, ou no tablet deitado largo com a face na variante larga. */
function isDerivedCanvas() { return isDerivedClass() || isWideFace(); }

/** A tela do canvas sem escolha do dono: a do primeiro aparelho em linha que desenha como tablet deitado; senão a de exemplo do motor. */
function pickCanvasScreen() {
    for (const d of state.devices) {
        const screen = deviceScreen(d);
        if (screen && screenClass(screen) === DECK_CLASS) return screen;
    }
    const L = window.MatDeckLayout;
    const sample = L && L.simular && L.EXEMPLOS ? L.simular.apply(null, L.EXEMPLOS[DECK_CLASS]) : null;
    return sample ? makeScreen('example', 'Exemplo', sample.w, sample.h, sample.safe) : makeScreen('example', 'Exemplo', 1024, 768, [0, 0, 0, 0]);
}
// chosen: a tela que o dono escolheu em "Ver a face em" (null = a automática); page: a página do deck à mostra, de 0
state.canvas = { screen: pickCanvasScreen(), chosen: null, page: 0, ready: false, layout: null, scale: 1, sig: null, face: null, adj: '{}', adjWait: false };

/** A tela escolhida, com o que o aparelho dela anuncia agora (girou?); o aparelho fora do ar deixa a tela como estava. */
function followChosenScreen() {
    const chosen = state.canvas.chosen;
    if (!chosen.deviceId) return chosen;
    return deviceScreen(state.devices.find(d => d && d.id === chosen.deviceId)) || chosen;
}

/**
 * Põe `next` como a tela do canvas. Se a medida mudou: o layout velho vale nada, volta à página 0, o iframe se refaz na escala nova e o deck
 * recebe as áreas seguras, o pedido de relayout e a página 0. Devolve se a medida mudou.
 */
function commitCanvasScreen(next) {
    const cv = state.canvas;
    const moved = !sameScreen(next, cv.screen);
    cv.screen = next;
    if (!moved) return false;
    cv.layout = null;
    cv.page = 0;
    cancelGridGestures({ refocus: false });
    fitKeys();
    if (cv.ready) {
        postToDeck('safe', { safe: next.safe });
        postToDeck('relayout', {});
        postDeckPage(0);
    }
    ensureDeckUi();
    return true;
}

/** Os aparelhos mudaram: a tela do canvas acompanha (a escolhida segue o aparelho dela; sem escolha vale a automática). */
function refreshCanvasScreen() {
    const cv = state.canvas;
    const next = cv.chosen ? followChosenScreen() : pickCanvasScreen();
    if (cv.chosen) cv.chosen = next;
    commitCanvasScreen(next);
    syncCanvasUi();
}

/** O dono escolheu uma tela em "Ver a face em" (ou clicou num aparelho da lateral): o canvas passa a mostrá-la. */
function setCanvasScreen(screen) {
    const w = screen ? Number(screen.w) : 0, hgt = screen ? Number(screen.h) : 0;
    if (!(w > 0) || !(hgt > 0) || !isFinite(w) || !isFinite(hgt)) return false;
    const next = makeScreen(screen.kind === 'device' ? 'device' : 'example', screen.label, w, hgt, screen.safe, screen.kind === 'device' ? screen.deviceId : null);
    state.canvas.chosen = next;
    commitCanvasScreen(next);
    syncCanvasUi();
    return true;
}

/** O que depende da tela do canvas fora dele: o botão, a linha da barra, a dica, a lateral e o inspetor. */
function syncCanvasUi() {
    renderViewInButton();
    renderStageSummary();
    renderStageHint();
    renderShelf();
    renderSidebarDevices();
    if (state.selected !== null && editingProfile() && inspectorSignature() !== lastInspectorSig) renderInspector(); // só se mudou: não derruba o campo em digitação
}

/** Com o canvas no celular, o perfil no celular da config (por-linha ou em-fila) pesa no layout: lê uma vez, se ainda não foi lida. */
let deckUiRequested = false;
async function ensureDeckUi() {
    if (state.deckUi || deckUiRequested || !isDerivedClass()) return;
    deckUiRequested = true;
    const res = await apiFetch('/api/config');
    if (res.ok && res.data && typeof res.data === 'object') rememberDeckUi(res.data);
    else deckUiRequested = false; // tenta de novo na próxima troca de tela
}

/** Escala do iframe: a tela inteira cabe no palco, dentro da moldura do aparelho. 0 se o palco ainda não foi medido. */
function canvasScale() {
    const s = state.canvas.screen;
    const w = deviceWrap.clientWidth - DECK_SHELL_PAD - 8;
    const hgt = deviceWrap.clientHeight - DECK_SHELL_PAD - 16;
    return w > 0 && hgt > 0 && s.w > 0 && s.h > 0 ? Math.min(w / s.w, hgt / s.h) : 0;
}

/** O iframe sempre tem o tamanho da tela (o deck mede um palco de verdade), escalado; invisível até o layout chegar. */
function placeDeckFrame() {
    const cv = state.canvas;
    const frame = deckFrame();
    cv.scale = canvasScale();
    if (!frame || !frame.contentWindow || !(cv.scale > 0)) return;
    frame.style.width = `${cv.screen.w}px`;
    frame.style.height = `${cv.screen.h}px`;
    frame.style.transform = `scale(${cv.scale})`;
}

const px3 = (n) => `${Math.round(n * 1000) / 1000}px`;

/** O layout é do documento em edição? O deck diz de quem é: o da face só serve à face de mesmo id, e o do Perfil (sem tipo, ou 'perfil') não serve a uma face. */
function layoutIsOfDoc(layout, p) {
    if (docKindOf(p) === 'face') return layout.tipo === 'face' && layout.id === faceShort(p.id);
    return layout.tipo !== 'face';
}

/** O layout do deck é o do perfil em edição? (a classe do canvas e a mesma grade de linhas e colunas) */
function deckLayoutFits(layout, p) {
    if (!layout || layout.classe !== DECK_CLASS || layout.grade.cols !== p.cols || layout.grade.rows !== p.rows) return false;
    return layoutIsOfDoc(layout, p);
}

/** Numa classe derivada o layout serve se é da classe do canvas e do documento (a grade do motor não é a do arranjo salvo). */
function derivedLayoutFits(layout, p) {
    return !!layout && layout.classe === canvasClass() && layoutIsOfDoc(layout, p);
}

/** O aparelho do canvas vira a tela escalada: o bisel toma o tamanho dela. */
function sizeBezel(k) {
    const frame = deckFrame();
    const bezel = frame && frame.parentNode;
    if (bezel && bezel.style) { bezel.style.width = px3(state.canvas.screen.w * k); bezel.style.height = px3(state.canvas.screen.h * k); }
}

/** Liga a camada de alvos ao layout do deck (true) ou, sem layout que sirva, devolve a grade à geometria de sempre (false). */
function applyDeckGeometry(p) {
    const cv = state.canvas;
    if (isDerivedCanvas()) return applyDerivedGeometry(p);
    if (!deckLayoutFits(cv.layout, p) || !(cv.scale > 0)) { clearDeckGeometry(); return false; }
    clearDerivedMode();
    const g = cv.layout.grade;
    const k = cv.scale;
    const style = deviceGrid.style;
    style.left = px3(g.ox * k);
    style.top = px3(g.oy * k);
    style.setProperty('--key-size', px3(g.cw * k));
    style.setProperty('--key-size-h', px3(g.ch * k));
    style.setProperty('--key-gap', px3(g.gap * k));
    const L = window.MatDeckLayout;
    style.setProperty('--key-radius', px3((L && L.raio ? L.raio(g.cw, g.ch) : 20) * k));
    sizeBezel(k);
    deviceWrap.classList.add('has-deck');
    return true;
}

function clearDeckGeometry() {
    clearDerivedMode();
    if (!deviceWrap.classList.contains('has-deck')) return;
    deviceWrap.classList.remove('has-deck');
    const style = deviceGrid.style;
    style.left = '';
    style.top = '';
    for (const name of ['--key-size-h', '--key-gap', '--key-radius']) style.removeProperty(name);
    const frame = deckFrame();
    const bezel = frame && frame.parentNode;
    if (bezel && bezel.style) { bezel.style.width = ''; bezel.style.height = ''; }
}

// --------------------------------------------------------------------------
// Classes derivadas ("Ver a face em" com uma tela que não é o tablet deitado): o arranjo salvo não vale ali, quem arranja é o motor. A grade
// do tablet (#device-grid) fica escondida e a camada #derived-targets, do tamanho da tela escalada, leva a faixa do sistema, uma moldura
// por página e um alvo por bloco (.dtarget), na posição e no tamanho do porId do layout que o deck devolveu.
// --------------------------------------------------------------------------
function derivedLayer() { return $('derived-targets'); }

/** Sai do modo derivado (voltou ao tablet deitado, ou o canvas não tem o que mostrar): a grade do tablet volta e a camada esvazia. */
function clearDerivedMode() {
    if (!deviceWrap.classList.contains('is-derived')) return;
    deviceWrap.classList.remove('is-derived');
    setHidden(deviceGrid, false);
    const layer = derivedLayer();
    if (layer) { layer.textContent = ''; setHidden(layer, true); }
    setHidden($('page-pager'), true);
    setHidden($('adjust-bar'), true);
    state.canvas.page = 0;
}

function applyDerivedGeometry(p) {
    const cv = state.canvas;
    if (!(cv.scale > 0)) { clearDeckGeometry(); return false; }
    const style = deviceGrid.style;
    style.left = '';
    style.top = '';
    for (const name of ['--key-size-h', '--key-gap', '--key-radius']) style.removeProperty(name);
    sizeBezel(cv.scale);
    deviceWrap.classList.add('has-deck', 'is-derived');
    setHidden(deviceGrid, true);
    renderDerivedLayer(p);
    return true;
}

/** Quantas páginas o layout tem (nunca menos de 1). */
function layoutPages(layout) {
    let n = Array.isArray(layout.paginas) ? layout.paginas.length : 0;
    for (const id of Object.keys(layout.porId)) {
        const b = layout.porId[id];
        if (b && typeof b.pagina === 'number' && b.pagina + 1 > n) n = b.pagina + 1;
    }
    return Math.max(1, n);
}

/** Põe o retângulo (px do canvas) no elemento. */
function placeBox(el, x, y, w, hgt) {
    el.style.left = px3(x);
    el.style.top = px3(y);
    el.style.width = px3(w);
    el.style.height = px3(hgt);
    return el;
}

/** A faixa do sistema hachurada: uma por lado com área segura, do tamanho dela vezes a escala (a tela inteira, antes do layout). */
function buildSysBands(screen, k) {
    const [t, r, b, l] = screen.safe;
    const W = screen.w, H = screen.h;
    const bands = [];
    const band = (side, x, y, w, hgt) => {
        if (!(w > 0) || !(hgt > 0)) return;
        bands.push(placeBox(h('div', { class: 'sys-band', 'aria-hidden': 'true', dataset: { side } }), x * k, y * k, w * k, hgt * k));
    };
    band('t', 0, 0, W, t);
    band('b', 0, H - b, W, b);
    band('l', 0, t, l, H - t - b);
    band('r', W - r, t, r, H - t - b);
    return bands;
}

/** Refaz a camada de alvos: a faixa do sistema, e (se o layout do deck é deste documento e desta classe) uma moldura por página. */
function renderDerivedLayer(p) {
    const cv = state.canvas;
    const layer = derivedLayer();
    const L = window.MatDeckLayout;
    if (!layer) return;
    const k = cv.scale;
    const active = document.activeElement;
    const focusedUid = active && active !== document.body && layer.contains(active) && active.dataset ? active.dataset.uid : null;
    layer.textContent = '';
    layer.style.width = px3(cv.screen.w * k);
    layer.style.height = px3(cv.screen.h * k);
    setHidden(layer, false);
    for (const band of buildSysBands(cv.screen, k)) layer.appendChild(band);
    const fits = derivedLayoutFits(cv.layout, p);
    const pages = fits ? layoutPages(cv.layout) : 0;
    if (fits) {
        if (cv.page > pages - 1) cv.page = pages - 1;
        const ids = L && L.blockIds ? L.blockIds(previewKeys(p)) : []; // o bloco ainda sem uid tem o provisório que o deck usou
        const frames = [];
        for (let i = 0; i < pages; i++) {
            const frame = h('div', { class: `page-frame${i > 0 ? ' is-cont' : ''}`, dataset: { page: String(i) } });
            if (i !== cv.page) setHidden(frame, true);
            if (i > 0) frame.appendChild(h('span', { class: 'page-label', text: `Página ${i + 1} · continuação` }));
            frames.push(frame);
            layer.appendChild(frame);
        }
        const classe = cv.layout.classe;
        const adjustableClass = canAdjust(p, classe);
        const aj = adjustOf(p, classe);
        const auto = Object.keys(aj).length ? faceLayoutFor(p, cv.layout, undefined) : null; // o automático da mesma tela: quem cedeu se vê na diferença
        for (const uid of Object.keys(cv.layout.porId)) {
            const b = cv.layout.porId[uid];
            if (!b || ![b.x, b.y, b.larg, b.alt].every(v => typeof v === 'number' && isFinite(v))) continue;
            const frame = frames[Math.min(pages - 1, Math.max(0, b.pagina | 0))];
            const at = ids.indexOf(uid);
            const key = at >= 0 ? (p.keys || [])[at] : null;
            const index = key && Number.isInteger(key.index) ? key.index : null;
            const pin = ownKey(aj, uid) ? aj[uid] : null;
            const placed = !!pin && sameAdjust(pin, b); // o bloco está onde o dono o pôs (senão o motor o devolveu ao automático)
            const was = auto && ownKey(auto.porId, uid) ? auto.porId[uid] : null;
            const gave = !pin && !!was && (b.h < was.h || b.w < was.w) ? { dh: Math.max(0, was.h - b.h), dw: Math.max(0, was.w - b.w) } : null;
            const label = `${key ? keyLabel(key) : 'Bloco'}${placed ? ', ajustado nesta tela' : ''}${gave ? ', cedeu espaço' : ''}`;
            const el = placeBox(h('div', {
                class: `dtarget${index !== null && index === state.selected ? ' is-selected' : ''}${placed ? ' is-pinned' : ''}${gave ? ' cedeu' : ''}`, role: 'button', tabindex: '0', 'aria-label': label,
                dataset: index === null ? { uid } : { uid, index: String(index) }
            }), b.x * k, b.y * k, b.larg * k, b.alt * k);
            el.style.borderRadius = px3((L && L.raio ? L.raio(b.larg, b.alt) : 20) * k);
            if (placed) el.appendChild(h('span', { class: 'bpin', 'aria-hidden': 'true' }, svgIcon('i-pin')));
            if (gave) el.appendChild(h('span', { class: 'cbadge', 'aria-hidden': 'true', text: lessText(gave) }));
            if (adjustableClass && key && typeof key.uid === 'string' && key.uid === uid) { // o bloco ainda sem uid (acabou de entrar) só ganha a alça depois do 1º salvamento
                const handle = h('span', { class: 'dhandle', 'aria-hidden': 'true', dataset: { handle: 'se' } });
                handle.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (!state.armed) beginAdjustDrag(e, handle, uid, 'size'); });
                el.appendChild(handle);
                el.addEventListener('pointerdown', (e) => { if (!state.armed) beginAdjustDrag(e, el, uid, 'move'); });
                el.addEventListener('keydown', (e) => {
                    const arrow = GRID_ARROWS[e.key];
                    if (!arrow) return;
                    e.preventDefault();
                    nudgeBlock(uid, arrow, e.shiftKey);
                });
            }
            if (index !== null) {
                el.addEventListener('click', () => {
                    if (pointerDragJustEnded()) return; // o clique que o navegador manda ao soltar o arrasto não é seleção
                    if (state.armed) { toast(isWideFace() ? 'Atribua a ação numa tela com menos de 1100 px de largura útil: a variante larga só se vê.' : 'Atribua a ação no tablet deitado: nesta tela o arranjo é automático.', { type: 'warning' }); return; }
                    selectKey(index);
                });
                el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectKey(index); } });
            }
            frame.appendChild(el);
        }
        if (focusedUid) {
            const again = Array.from(layer.querySelectorAll('.dtarget')).find(n => n.dataset.uid === focusedUid); // NodeList não tem find
            if (again) again.focus({ preventScroll: true });
        }
    }
    if (adrag && adrag.active) showAdjustDrop(adrag); // o layout chegou no meio do gesto: a moldura volta
    renderAdjustBar(p);
    renderPager(pages);
}

/** Um botão por página, quando o layout tem mais de uma (a continuação do que não coube na primeira). */
function renderPager(pages) {
    const box = $('page-pager');
    if (!box) return;
    box.textContent = '';
    setHidden(box, pages < 2);
    if (pages < 2) return;
    for (let i = 0; i < pages; i++) {
        box.appendChild(h('button', {
            type: 'button', class: 'pager-btn', 'aria-pressed': i === state.canvas.page ? 'true' : 'false', dataset: { page: String(i) }, text: `Página ${i + 1}`,
            onclick: () => setCanvasPage(i)
        }));
    }
}

/** Põe o deck da prévia na página `n` da secção em edição (a face à mostra, ou o Perfil). */
function postDeckPage(n) {
    const p = editingProfile();
    if (docKindOf(p) === 'face') return postToDeck('page', { tipo: 'face', id: faceShort(p.id), n });
    return postToDeck('page', { n });
}

function setCanvasPage(n) {
    const cv = state.canvas;
    if (!Number.isInteger(n) || n < 0 || n === cv.page) return;
    cv.page = n;
    postDeckPage(n);
    fitKeys();
}

// --------------------------------------------------------------------------
// Ajuste por classe (face numa classe derivada): arrastar o bloco, a alça do canto ou as setas gravam doc.ajuste[classe].blocos[uid] =
// { c, r, w, h, pagina } só daquela classe: o arranjo salvo (tablet deitado) não muda. O deck da prévia recebe o ajuste (adjust) e devolve o
// layout, com quem cedeu espaço à vista. O perfil em classe derivada só é visto: nada é gravado nele (decisão do controlador).
// --------------------------------------------------------------------------
const ownKey = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);

/** O ajuste da face `p` para a classe: { uid: { c, r, w, h, pagina } }; vazio sem ajuste e em perfil. */
function adjustOf(p, classe) {
    const all = p && docKindOf(p) === 'face' && p.ajuste && typeof p.ajuste === 'object' ? p.ajuste : null;
    const e = ownKey(all, classe) ? all[classe] : null;
    return e && e.blocos && typeof e.blocos === 'object' ? e.blocos : {};
}

/** O documento aceita ajuste nesta classe? Só face editável, e nunca o tablet deitado (lá vale o arranjo salvo). */
function canAdjust(p, classe) {
    return !!p && docKindOf(p) === 'face' && isEditable(p) && AJUSTE_CLASSES.indexOf(classe) >= 0;
}

/**
 * Os blocos da face com ajuste nesta classe que ainda estão na face. O ajuste de quem foi para "Fora da face" fica no documento (volta com
 * o bloco, que o recupera), mas não conta: nem a faixa nem o menu falam dele.
 */
function adjustedUids(p, classe) {
    const here = new Set((p && p.keys ? p.keys : []).filter(k => k && k.uid).map(k => k.uid));
    return Object.keys(adjustOf(p, classe)).filter(uid => here.has(uid));
}

const sameAdjust = (a, b) => !!a && !!b && Object.keys(AJUSTE_FIELDS).every(f => a[f] === b[f]);

/** O bloco `uid` como o deck o desenhou agora ({ c, r, w, h, pagina }), ou null sem layout deste documento e desta classe. */
function layoutBlock(uid, classe) {
    const p = editingProfile(), cv = state.canvas;
    if (!p || !derivedLayoutFits(cv.layout, p) || cv.layout.classe !== classe || !ownKey(cv.layout.porId, uid)) return null;
    const b = cv.layout.porId[uid];
    return b && Object.keys(AJUSTE_FIELDS).every(f => Number.isInteger(b[f])) ? { c: b.c, r: b.r, w: b.w, h: b.h, pagina: b.pagina } : null;
}

/** O bloco como está agora para o dono: o ajuste dele, se há; senão como o deck o desenhou. */
function currentBlock(p, classe, uid) {
    return (ownKey(adjustOf(p, classe), uid) ? adjustOf(p, classe)[uid] : null) || layoutBlock(uid, classe);
}

function blockName(p, uid) {
    const k = (p.keys || []).find(x => x && x.uid === uid);
    return k ? keyLabel(k) : 'Bloco';
}

/** O layout da face `p` na tela do layout do deck, pelo mesmo layout.js e com os `ajustes` dados (sem eles, o automático); null se não der. */
function faceLayoutFor(p, layout, ajustes) {
    const L = window.MatDeckLayout;
    if (!L || !L.calcular || !layout || !layout.vp) return null;
    try {
        // O deck recebe a face com o id curto (o motor escolhe as formas dos blocos por ele): face:tocando seria outra face
        return L.calcular(Object.assign({}, p, { keys: previewKeys(p), tipo: 'face', id: faceShort(p.id) || p.id }), { w: layout.vp.w, h: layout.vp.h, safe: state.canvas.screen.safe }, { pele: 'v2', classe: layout.classe, ajustes });
    } catch (e) {
        return null;
    }
}

/** "−2 linhas", "−1 coluna" ou os dois: quanto um bloco cedeu em relação ao automático. */
function lessText(gave) {
    return [gave.dh ? `−${gave.dh} ${gave.dh === 1 ? 'linha' : 'linhas'}` : '', gave.dw ? `−${gave.dw} ${gave.dw === 1 ? 'coluna' : 'colunas'}` : ''].filter(Boolean).join(' ');
}

/** O ajuste da face em edição vai ao deck da prévia (adjust) quando muda; fora de uma face, ou sem ajuste, vai vazio (o deck volta ao automático). */
function syncAdjustToDeck(p) {
    const ajustes = docKindOf(p) === 'face' && p.ajuste && typeof p.ajuste === 'object' ? p.ajuste : {};
    const sig = stableJson(ajustes);
    if (state.canvas.adj === sig) return;
    state.canvas.adj = sig;
    // O deck devolve o layout com o ajuste novo: até ele chegar, o layout em mãos é o de antes e a faixa não pode julgar o ajuste por ele
    if (postToDeck('adjust', { ajustes })) state.canvas.adjWait = true;
}

/** O aviso de um ajuste: o que o bloco fez, quem cedeu espaço (pelo layout.js, com e sem o ajuste) e, no 1º, que o tablet deitado não mudou. */
function adjustMessage(p, classe, uid, before, next, first) {
    const L = window.MatDeckLayout;
    const tela = String((L && L.NOMES && L.NOMES[classe]) || classe).toLowerCase();
    const what = before && (before.w !== next.w || before.h !== next.h) ? `passou a ${next.w}×${next.h}` : `foi para a coluna ${next.c + 1}, linha ${next.r + 1}`;
    let msg = first ? `Criado um ajuste só no ${tela}: ${blockName(p, uid)} ${what}.` : `${blockName(p, uid)} ${what} só no ${tela}.`;
    const lay = state.canvas.layout;
    const auto = lay ? faceLayoutFor(p, lay, undefined) : null;
    const after = lay ? faceLayoutFor(p, lay, p.ajuste) : null;
    if (auto && after) {
        const pins = adjustOf(p, classe);
        const gave = Object.keys(after.porId).filter(id => !ownKey(pins, id) && ownKey(auto.porId, id) && (after.porId[id].h < auto.porId[id].h || after.porId[id].w < auto.porId[id].w))
            .map(id => `${blockName(p, id)} ${lessText({ dh: Math.max(0, auto.porId[id].h - after.porId[id].h), dw: Math.max(0, auto.porId[id].w - after.porId[id].w) })}`);
        if (gave.length) msg += ` Cederam espaço: ${gave.join(', ')}.`;
    }
    return first ? `${msg} O tablet deitado não mudou.` : msg;
}

/**
 * Grava o ajuste do bloco `uid` na classe: lugar e tamanho em células e a página. Os campos que `spec` não traz vêm de como o bloco está agora. Fica
 * dentro da grade da tela. Só face editável e só nas classes derivadas; devolve false, sem gravar nada, se o ajuste é inválido ou não muda nada.
 * Antes guarda o passo do Desfazer e depois marca o salvamento; o deck recebe o ajuste e a face, e um aviso conta o que mudou (quiet: só no 1º).
 */
function adjustBlock(classe, uid, spec, { quiet = false } = {}) {
    const p = editingProfile();
    if (typeof classe !== 'string' || typeof uid !== 'string' || !canAdjust(p, classe) || !(p.keys || []).some(k => k && k.uid === uid)) return false;
    const seen = layoutBlock(uid, classe);
    const cur = ownKey(adjustOf(p, classe), uid) ? adjustOf(p, classe)[uid] : null;
    const base = cur || seen;
    const next = {};
    for (const f of Object.keys(AJUSTE_FIELDS)) {
        const v = spec && ownKey(spec, f) && spec[f] !== undefined ? spec[f] : (base ? base[f] : undefined);
        if (!Number.isInteger(v) || v < AJUSTE_FIELDS[f] || v > 99) return false;
        next[f] = v;
    }
    const grade = seen ? state.canvas.layout.grade : null;
    if (grade) {
        next.w = Math.min(next.w, grade.cols);
        next.h = Math.min(next.h, grade.rows);
        next.c = Math.min(next.c, grade.cols - next.w);
        next.r = Math.min(next.r, grade.rows - next.h);
    }
    if (sameAdjust(cur || seen, next)) return false; // soltou onde já estava
    const first = !Object.keys(adjustOf(p, classe)).length;
    const snapshot = undoSnapshot(p);
    pushUndo(p.id);
    p.ajuste = Object.assign({}, p.ajuste && typeof p.ajuste === 'object' ? p.ajuste : null, { [classe]: { blocos: Object.assign({}, adjustOf(p, classe), { [uid]: next }) } });
    markDirty();
    sendDocToDeck();
    renderViewInButton();
    renderAdjustBar(p);
    const msg = adjustMessage(p, classe, uid, seen, next, first);
    if (!quiet || first) toast(msg, { type: 'success', duration: 6000, action: { label: 'Desfazer', run: () => undoStep(p.id, snapshot) } });
    announce(msg);
    return true;
}

/** Tira o ajuste da classe (o resto da face segue o automático); sem nada ajustado nela, não faz nada. Fica um passo do Desfazer. */
function backToAuto(classe = canvasClass()) {
    const p = editingProfile();
    if (typeof classe !== 'string' || !canAdjust(p, classe) || !Object.keys(adjustOf(p, classe)).length) return false;
    pushUndo(p.id);
    const rest = Object.assign({}, p.ajuste);
    delete rest[classe];
    if (Object.keys(rest).length) p.ajuste = rest; else delete p.ajuste; // o ajuste vazio sai do documento
    markDirty();
    sendDocToDeck();
    renderViewInButton();
    renderAdjustBar(p);
    const L = window.MatDeckLayout;
    announce(`Voltou ao automático no ${String((L && L.NOMES && L.NOMES[classe]) || classe).toLowerCase()}.`);
    return true;
}

/** A faixa "ajustado nesta tela: X. O resto segue o automático." com o botão Voltar ao automático; escondida sem ajuste nesta tela. */
function renderAdjustBar(p) {
    const bar = $('adjust-bar');
    if (!bar) return;
    const classe = canvasClass();
    const live = !!p && isDerivedCanvas() && canAdjust(p, classe);
    const aj = live ? adjustOf(p, classe) : {};
    const uids = live ? adjustedUids(p, classe) : [];
    if (!uids.length) { setHidden(bar, true); return; }
    const cv = state.canvas;
    const fits = derivedLayoutFits(cv.layout, p) && cv.layout.classe === classe;
    // O motor devolve ao automático o ajuste que não cabe na tela: só os blocos que estão onde o dono os pôs contam como ajustados. Com o ajuste
    // ainda a caminho do deck (adjWait) o layout é o velho e não diz nada: o bloco conta como posto até o layout novo chegar e corrigir
    const placed = uids.filter(uid => !fits || cv.adjWait || sameAdjust(aj[uid], layoutBlock(uid, classe)));
    const left = uids.filter(uid => placed.indexOf(uid) < 0);
    const L = window.MatDeckLayout;
    let text = placed.length ? `ajustado nesta tela: ${joinPt(placed.map(uid => blockName(p, uid)))}. O resto segue o automático.` : 'o ajuste não cabe nesta tela e ficou automático.';
    if (left.length && placed.length) text += ` ${joinPt(left.map(uid => blockName(p, uid)))} ${left.length > 1 ? 'não couberam e ficaram automáticos' : 'não coube e ficou automático'}.`;
    const box = $('adjust-text');
    box.textContent = '';
    box.appendChild(h('b', { text: (L && L.NOMES && L.NOMES[classe]) || classe }));
    box.appendChild(document.createTextNode(` · ${text}`));
    setHidden(bar, false);
}
$('btn-back-auto').addEventListener('click', () => { backToAuto(); });

/** A célula da grade do deck sob o ponto (x, y) da tela, presa à grade; null fora da tela do canvas ou sem layout. */
function adjustCellAt(x, y) {
    const cv = state.canvas, layer = derivedLayer();
    if (!cv.layout || !layer || !(cv.scale > 0)) return null;
    const r = layer.getBoundingClientRect(), g = cv.layout.grade;
    if (!r || !(r.width > 0) || x < r.left || y < r.top || x > r.left + r.width || y > r.top + r.height) return null;
    const fx = ((x - r.left) / cv.scale - g.ox + g.gap / 2) / (g.cw + g.gap);
    const fy = ((y - r.top) / cv.scale - g.oy + g.gap / 2) / (g.ch + g.gap);
    return { c: clamp(Math.floor(fx), 0, g.cols - 1), r: clamp(Math.floor(fy), 0, g.rows - 1) };
}

/** Onde o gesto leva o bloco com o ponteiro em `cell`: mover mantém o tamanho (a célula pega fica sob o ponteiro), a alça muda o tamanho e mantém o lugar. */
function adjustTarget(a, cell) {
    const g = state.canvas.layout.grade, b = a.block;
    if (a.mode === 'size') return { c: b.c, r: b.r, w: clamp(cell.c - b.c + 1, 1, g.cols - b.c), h: clamp(cell.r - b.r + 1, 1, g.rows - b.r), pagina: b.pagina };
    return { c: clamp(cell.c - a.grab.x, 0, g.cols - b.w), r: clamp(cell.r - a.grab.y, 0, g.rows - b.h), w: b.w, h: b.h, pagina: b.pagina };
}

/** A moldura do destino do gesto, na página do bloco: as células que ele ocupará. */
function showAdjustDrop(a) {
    clearAdjustDrop();
    const layer = derivedLayer(), cv = state.canvas, n = a.next;
    if (!layer || !n || !cv.layout) return;
    const g = cv.layout.grade, k = cv.scale;
    const frame = Array.from(layer.querySelectorAll('.page-frame')).find(f => f.dataset.page === String(a.block.pagina)) || layer; // NodeList não tem find
    frame.appendChild(placeBox(h('div', { class: 'adj-drop', 'aria-hidden': 'true', dataset: { c: String(n.c), r: String(n.r), w: String(n.w), h: String(n.h) } }),
        (g.ox + n.c * (g.cw + g.gap)) * k, (g.oy + n.r * (g.ch + g.gap)) * k, (n.w * g.cw + (n.w - 1) * g.gap) * k, (n.h * g.ch + (n.h - 1) * g.gap) * k));
}
function clearAdjustDrop() {
    const layer = derivedLayer();
    if (layer) for (const el of layer.querySelectorAll('.adj-drop')) el.remove();
}

/** Mouse: arrasta ao mover 6 px; toque: depois de segurar 250 ms (mover antes é rolagem). mode 'move' pega o bloco, 'size' a alça do canto. */
function beginAdjustDrag(e, source, uid, mode) {
    if (adrag || pdrag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = editingProfile(), classe = canvasClass();
    const block = layoutBlock(uid, classe);
    if (!canAdjust(p, classe) || !block) return;
    adrag = { uid, classe, mode, source, startX: e.clientX, startY: e.clientY, pointerId: e.pointerId, active: false, touch: e.pointerType !== 'mouse', holdTimer: null, block, grab: { x: 0, y: 0 }, docId: p.id, next: null };
    const cell = mode === 'move' ? adjustCellAt(e.clientX, e.clientY) : null;
    if (cell) adrag.grab = { x: clamp(cell.c - block.c, 0, block.w - 1), y: clamp(cell.r - block.r, 0, block.h - 1) };
    if (adrag.touch) adrag.holdTimer = setTimeout(() => { if (adrag && !adrag.active) activateAdjustDrag(); }, PDRAG_HOLD_MS);
    window.addEventListener('pointermove', onAdjustMove, { passive: false });
    window.addEventListener('pointerup', onAdjustEnd);
    window.addEventListener('pointercancel', onAdjustCancel);
    window.addEventListener('keydown', onAdjustKey);
}

function activateAdjustDrag() {
    if (!adrag || adrag.active) return;
    adrag.active = true;
    try { adrag.source.setPointerCapture(adrag.pointerId); } catch (err) { /* ignore */ }
    adrag.source.classList.add('is-dragging');
    document.body.classList.add('is-pdrag');
}

function updateAdjustDrag(x, y) {
    if (!adrag || !adrag.active) return;
    const cell = adjustCellAt(x, y);
    adrag.next = cell && derivedLayoutFits(state.canvas.layout, editingProfile()) ? adjustTarget(adrag, cell) : null;
    if (adrag.next) showAdjustDrop(adrag); else clearAdjustDrop();
}

function onAdjustMove(e) {
    if (!adrag || e.pointerId !== adrag.pointerId) return;
    if (!adrag.active) {
        if (Math.max(Math.abs(e.clientX - adrag.startX), Math.abs(e.clientY - adrag.startY)) < PDRAG_THRESHOLD_PX) return;
        if (adrag.touch) { cleanupAdjustDrag(); return; } // toque: mover antes de segurar é rolagem
        activateAdjustDrag();
    }
    e.preventDefault();
    updateAdjustDrag(e.clientX, e.clientY);
}

function onAdjustEnd(e) {
    if (!adrag || e.pointerId !== adrag.pointerId) return;
    const a = adrag;
    if (a.active) updateAdjustDrag(e.clientX, e.clientY);
    const next = a.active ? adrag.next : null;
    cleanupAdjustDrag();
    if (!a.active) return;
    pdragEndedAt = Date.now();
    const p = editingProfile();
    if (!next || !p || p.id !== a.docId || canvasClass() !== a.classe) return; // soltou fora da tela, ou o documento ou a tela mudou no meio do gesto
    adjustBlock(a.classe, a.uid, next);
}

function onAdjustCancel(e) {
    if (!adrag || e.pointerId !== adrag.pointerId) return;
    if (adrag.active) pdragEndedAt = Date.now();
    cleanupAdjustDrag();
}

function onAdjustKey(e) {
    if (e.key === 'Escape' && adrag) { if (adrag.active) pdragEndedAt = Date.now(); cleanupAdjustDrag(); }
}

function cleanupAdjustDrag() {
    if (!adrag) return;
    if (adrag.holdTimer) clearTimeout(adrag.holdTimer);
    clearAdjustDrop();
    adrag.source.classList.remove('is-dragging');
    try { adrag.source.releasePointerCapture(adrag.pointerId); } catch (err) { /* ignore */ }
    document.body.classList.remove('is-pdrag');
    window.removeEventListener('pointermove', onAdjustMove);
    window.removeEventListener('pointerup', onAdjustEnd);
    window.removeEventListener('pointercancel', onAdjustCancel);
    window.removeEventListener('keydown', onAdjustKey);
    adrag = null;
    if (gridRenderPending) renderGrid(); // reconstrução pedida durante o gesto
}

/** Setas movem o bloco uma célula; com Shift mudam o tamanho (direita e baixo crescem). Nas bordas não faz nada. */
function nudgeBlock(uid, arrow, resize) {
    const p = editingProfile(), classe = canvasClass();
    const b = canAdjust(p, classe) ? currentBlock(p, classe, uid) : null;
    if (!b) return false;
    const spec = resize ? { w: b.w + arrow[0], h: b.h + arrow[1] } : { c: b.c + arrow[0], r: b.r + arrow[1] }; // o adjustBlock recusa tamanho abaixo de 1
    return adjustBlock(classe, uid, spec, { quiet: true });
}

/** Manda uma mensagem ao deck da prévia; false se o iframe não existe. A origem é a nossa: nunca "*". */
function postToDeck(type, extra) {
    const frame = deckFrame();
    const target = frame && frame.contentWindow;
    if (!target) return false;
    try {
        target.postMessage(Object.assign({ matdeckPreview: 1, type }, extra), location.origin);
        return true;
    } catch (e) {
        return false;
    }
}

/** Claro ou escuro como o gerenciador (dia ou noite), e não como a hora. */
function deckThemeName() {
    const root = document.documentElement;
    return root && root.classList.contains('t-escuro') ? 'noite' : 'dia';
}

function sendDeckConfig() {
    const ui = state.deckUi || {};
    return postToDeck('server', { msg: { event: 'deckConfig', perfilCelular: ui.perfilCelular === 'em-fila' ? 'em-fila' : 'por-linha', tema: deckThemeName() } });
}

/** Guarda config.ui.deck (vem com o GET /api/config) e, se mudou, avisa o deck. */
function rememberDeckUi(config) {
    const deck = config && config.ui && typeof config.ui === 'object' ? config.ui.deck : null;
    if (!deck || typeof deck !== 'object') return;
    const next = { perfilCelular: deck.perfilCelular === 'em-fila' ? 'em-fila' : 'por-linha' };
    const changed = !state.deckUi || state.deckUi.perfilCelular !== next.perfilCelular;
    state.deckUi = next;
    if (changed && state.canvas.ready) sendDeckConfig();
}

/** O que o deck desenha do documento (sem a seleção, o arrasto ou o que só o gerenciador usa). */
function deckDocSignature(p) {
    const sig = { id: p.id, name: p.name, rows: p.rows, cols: p.cols, hud: p.showHardwareHud, keys: keysByIndex(p) };
    if (docKindOf(p) === 'face') { sig.papel = p.papel; sig.larga = p.larga; sig.ajuste = p.ajuste; }
    return stableJson(sig);
}

/** Põe no deck da prévia a secção do documento: a face em edição à mostra, ou o Perfil. Só manda quando a secção muda. */
function syncDeckPage(p) {
    const want = docKindOf(p) === 'face' ? faceShort(p.id) : null;
    if (state.canvas.face === want) return;
    state.canvas.face = want;
    state.canvas.layout = null; // o layout em mãos é o da outra secção
    state.canvas.page = 0;
    if (want) postToDeck('page', { tipo: 'face', id: want, n: 0 });
    else postToDeck('page', { n: 0 });
}

/**
 * As teclas como a prévia as recebe. Na face, o bloco novo ainda sem uid (quem dá o uid é o servidor, no 200) ganha um uid provisório
 * `novo<index>`: o motor só desenha bloco com uid, e sem ele a ação solta ficaria invisível no canvas até o salvamento voltar, e para
 * sempre com ele suspenso (409) ou falhando. O provisório é válido no motor (fora da forma k<n>) e não repete o de outro bloco; vive só
 * na mensagem à prévia, nunca no documento nem no POST. No perfil o recuo k<index> do motor já faz isso, e nada muda.
 */
function previewKeys(p, keys = (p && p.keys) || []) {
    const L = window.MatDeckLayout;
    if (!p || docKindOf(p) !== 'face' || !L || !L.hasAction) return keys;
    const used = new Set(keys.filter(k => k && typeof k.uid === 'string').map(k => k.uid));
    return keys.map(k => {
        if (!k || typeof k !== 'object' || (typeof k.uid === 'string' && k.uid) || !L.hasAction(k)) return k;
        let uid = `novo${k.index}`;
        for (let n = 2; used.has(uid); n++) uid = `novo${k.index}-${n}`;
        used.add(uid);
        return Object.assign({}, k, { uid });
    });
}

/** Manda o perfil em edição ao deck (antes, o deckConfig). Sem mudança no documento desde o último envio, nada (force manda). */
function sendDocToDeck(force) {
    const p = editingProfile();
    if (!p || !state.canvas.ready) return false;
    const sig = deckDocSignature(p);
    if (!force && sig === state.canvas.sig) return false;
    state.canvas.sig = sig;
    sendDeckConfig();
    syncAdjustToDeck(p);
    if (docKindOf(p) === 'face') {
        // O que o servidor mandaria ao deck que vê a face: { event: 'loadFace', ...documento, id: 'tocando', profile: 'face:tocando' }; depois, a face à mostra.
        // O estado vivo dos blocos (por uid) vai por cima, como a loadFace decorada do servidor: sem ele, editar o documento apagaria o que o deck mostrava.
        // O do bloco que trocou de ação não vai (faceLiveOf)
        const keys = previewKeys(p, (p.keys || []).map((k) => { const live = faceLiveOf(p, k); return live ? Object.assign({}, k, live) : k; }));
        const msg = Object.assign({}, p, { keys, event: 'loadFace', id: faceShort(p.id), profile: p.id });
        delete msg.overridden; // só o gerenciador sabe se a face é do dono
        const sent = postToDeck('server', { msg });
        syncDeckPage(p);
        return sent;
    }
    // O estado vivo do perfil ativo no tablet vai junto, como no loadProfile do servidor
    const live = p.id === state.current ? state.liveKeys : null;
    const keys = (p.keys || []).map(k => (live && k && live[k.index] ? Object.assign({}, k, live[k.index]) : k));
    const sent = postToDeck('server', { msg: Object.assign({}, p, { event: 'loadProfile', keys, id: state.editingId }) });
    syncDeckPage(p);
    return sent;
}

let deckSyncTimer = null;
/** O documento mudou: um envio por quadro (renderGrid e refreshKey podem rodar várias vezes seguidas). */
function scheduleDeckSync() {
    if (!state.canvas.ready || deckSyncTimer) return;
    deckSyncTimer = setTimeout(() => { deckSyncTimer = null; sendDocToDeck(); }, 0);
}

/** O que o gerenciador recebe do servidor e o deck da prévia também desenha (updateKey do perfil em edição, hardwareStats). */
function forwardToDeck(msg) {
    if (state.canvas.ready) postToDeck('server', { msg });
}

// --------------------------------------------------------------------------
// Faces ao vivo: o gerenciador anuncia caps 'faces' no hello e o pageVisible do documento do canvas (announcePage); o servidor manda
// as loadFace e, da face que está no canvas, o updateKey. A loadFace do servidor é a face DECORADA (estado vivo nas teclas): nunca vira o
// documento, senão o próximo salvamento gravaria o que é só estado. Dela saem só o estado vivo (por uid) e o aviso de que a face mudou.
// --------------------------------------------------------------------------
// O updateKey de uma face não troca quem o bloco é nem onde ele fica (a mesma regra do deck)
const FACE_KEY_FIXED = ['uid', 'index', 'baseIndex', 'actionId', 'colSpan', 'rowSpan', '__proto__'];
const pendingFaceLoad = new Map(); // id curto -> a última loadFace da face no canvas que chegou com edição local ou rev diferente

/** Esquece o estado vivo da face e faz o próximo envio ao deck da prévia ir inteiro (o deck ainda pode ter o estado velho). */
function resetFaceLive() {
    state.faceLive = { id: null, byUid: {}, action: {} };
    state.canvas.sig = null;
    pendingFaceLoad.clear();
}

/**
 * O estado vivo da tecla `key` da face `p` no canvas (campos por cima do documento), ou null. O estado é de uma ação (state.faceLive.action):
 * o bloco que trocou de ação, ou que herdou o uid de outro, não mostra o estado da antiga; ele volta se a troca é desfeita (o servidor
 * ainda tem aquela ação) e some de vez quando a loadFace do servidor confirma a ação nova (takeFaceLive).
 */
function faceLiveOf(p, key) {
    if (!p || !key || !key.uid || docKindOf(p) !== 'face' || state.faceLive.id !== faceShort(p.id)) return null;
    const own = (o, f) => Object.prototype.hasOwnProperty.call(o, f);
    return own(state.faceLive.byUid, key.uid) && own(state.faceLive.action, key.uid) && state.faceLive.action[key.uid] === key.actionId ? state.faceLive.byUid[key.uid] : null;
}

/** O bloco do documento da face `p` que a mensagem do servidor diz: pelo uid, ou (sem uid) pelo índice da base. */
function faceKeyOf(p, uid, index) {
    const keys = (p && p.keys) || [];
    if (typeof uid === 'string' && uid) return keys.find(k => k && k.uid === uid) || null;
    return typeof index === 'number' ? keys.find(k => k && k.index === index && k.uid) || null : null;
}

/** A face tem edição local que o servidor não conhece: pendente, no ar ou em conflito (o 409 é quem avisa). */
function faceHasLocalEdit(id) {
    const docId = FACE_PREFIX + id;
    return state.conflicts.has(docId) || (state.editingId === docId && state.dirty) || (state.saving && state.savingId === docId);
}

/** updateKey de face: só o da que está no canvas. Guarda o estado vivo por uid, repassa ao deck da prévia e refaz só a tecla. */
function applyFaceKeyUpdate(msg) {
    if (typeof msg.keyIndex !== 'number' || !msg.key || typeof msg.key !== 'object' || Array.isArray(msg.key)) return;
    const p = editingProfile();
    const key = faceKeyOf(p, msg.uid, msg.keyIndex);
    const id = p ? faceShort(p.id) : null;
    const known = !!key && state.faceLive.id === id && Object.prototype.hasOwnProperty.call(state.faceLive.action, key.uid);
    // O updateKey diz o estado da ação que o SERVIDOR tem no bloco (a última loadFace deu essa), não a da edição local ainda sem gravar:
    // com a troca de ação por gravar, ele é da ação antiga e não vai para o bloco novo, nem ao deck da prévia
    if (!known || state.faceLive.action[key.uid] === key.actionId) forwardToDeck(msg);
    if (!key) return;
    if (state.faceLive.id !== id) state.faceLive = { id, byUid: {}, action: {} };
    if (!known) state.faceLive.action[key.uid] = key.actionId; // sem loadFace que diga a ação do servidor, vale a do documento
    const live = Object.prototype.hasOwnProperty.call(state.faceLive.byUid, key.uid) ? state.faceLive.byUid[key.uid] : (state.faceLive.byUid[key.uid] = {});
    let changed = false;
    for (const f of Object.keys(msg.key)) {
        if (FACE_KEY_FIXED.indexOf(f) >= 0 || stableJson(live[f]) === stableJson(msg.key[f])) continue;
        live[f] = msg.key[f];
        changed = true;
    }
    // Só o nó da tecla e a prévia do inspetor: reconstruir a grade tiraria o foco e cortaria o arrasto
    if (changed) { refreshKey(key.index); if (state.selected === key.index) renderInspectorPreview(); }
}

/** Do que a loadFace decorada traz de vivo: por uid, os campos que a tecla do documento não tem igual (sem os fixos). */
function faceLiveFromLoad(p, msgKeys) {
    const byUid = {};
    for (const mk of msgKeys) {
        if (!mk || typeof mk !== 'object' || typeof mk.uid !== 'string') continue;
        const base = (p.keys || []).find(k => k && k.uid === mk.uid);
        if (!base) continue;
        const live = {};
        for (const f of Object.keys(mk)) {
            if (FACE_KEY_FIXED.indexOf(f) >= 0 || mk[f] === undefined || stableJson(base[f]) === stableJson(mk[f])) continue;
            live[f] = mk[f];
        }
        if (Object.keys(live).length) byUid[mk.uid] = live;
    }
    return byUid;
}

const faceReloading = new Set();
/** A face mudou em outro lugar (outro gerenciador gravou, ou o padrão voltou): lê o documento cru, se o dono não editou nada nesse meio tempo. */
async function reloadFaceDoc(id) {
    if (faceReloading.has(id)) return;
    faceReloading.add(id);
    try {
        const res = await apiFetch(docUrl('face', id));
        const read = res.ok && res.data && typeof res.data === 'object' && Array.isArray(res.data.keys) ? adoptFaceDoc(id, res.data) : null;
        const local = state.faces[id];
        // A edição que começou durante o GET ganha; a resposta de antes de um salvamento (rev igual ou menor) também fica de fora
        if (!read || !local || faceHasLocalEdit(id) || !(docRev(read) > docRev(local))) return;
        const docId = FACE_PREFIX + id;
        const editing = state.editingId === docId;
        if (editing) cancelGridGestures({ refocus: false });
        state.faces[id] = read;
        dropUndo(docId);
        if (editing) {
            if (state.selected !== null && state.selected >= read.rows * read.cols) state.selected = null;
            renderAll();
            replayFaceLoad(id);
            toast(`“${read.name || id}” mudou em outro lugar e foi atualizada aqui.`, { type: 'info' });
        } else renderSidebarFaces();
    } finally {
        faceReloading.delete(id);
    }
}

/**
 * A loadFace decorada só diz o que é estado vivo quando o documento local é o que o servidor decorou: no mesmo rev e sem edição
 * local (pendente, no ar ou em conflito). Fora disso a diferença para o documento mistura o vivo com a edição do dono ou com a
 * versão de outro rev, e o canvas passaria a mostrar o que não é o documento em edição.
 */
function faceLoadMatchesLocal(id, msg, local) {
    return !faceHasLocalEdit(id) && (!Number.isInteger(msg.rev) || msg.rev === docRev(local));
}

/**
 * O estado vivo da face no canvas que a loadFace diz. Com `fill`, só o que o estado vivo ainda não tem (o updateKey de depois vale mais),
 * menos o do bloco cuja ação mudou: o documento local é o do servidor aqui, então a ação dele em cada bloco é a que o servidor tem agora,
 * e o estado guardado de outra ação não é completado, é descartado.
 */
function takeFaceLive(id, local, keys, fill) {
    let byUid = faceLiveFromLoad(local, keys);
    const action = {};
    for (const k of (local.keys || [])) if (k && typeof k.uid === 'string' && k.uid) action[k.uid] = k.actionId;
    const same = state.faceLive.id === id;
    const cur = same ? state.faceLive.byUid : {};
    if (fill) {
        const merged = {};
        for (const uid of Object.keys(cur)) if (state.faceLive.action[uid] === action[uid]) merged[uid] = Object.assign({}, cur[uid]);
        for (const uid of Object.keys(byUid)) {
            const slot = Object.prototype.hasOwnProperty.call(merged, uid) ? merged[uid] : (merged[uid] = {});
            for (const f of Object.keys(byUid[uid])) if (!Object.prototype.hasOwnProperty.call(slot, f)) slot[f] = byUid[uid][f];
        }
        byUid = merged;
    }
    const before = stableJson(cur);
    state.faceLive = { id, byUid, action };
    // O estado vivo não entra na assinatura do documento: o deck da prévia só o recebe se for mandado aqui
    if (stableJson(byUid) !== before) sendDocToDeck(true);
}

/** O documento local voltou a ser o do servidor (resposta do POST, leitura nova, versão do servidor): a loadFace guardada vale agora. */
function replayFaceLoad(id) {
    const msg = pendingFaceLoad.get(id);
    const local = state.faces[id];
    if (!msg || !local || state.editingId !== FACE_PREFIX + id || !faceLoadMatchesLocal(id, msg, local)) return;
    pendingFaceLoad.delete(id);
    takeFaceLive(id, local, msg.keys, true);
}

/** loadFace do servidor: o estado vivo da face no canvas e, se o rev é maior que o nosso e não há edição local, o documento novo. */
function applyFaceLoad(msg) {
    const id = typeof msg.id === 'string' && FACE_IDS.indexOf(msg.id) >= 0 ? msg.id : faceShort(msg.profile);
    const local = id ? state.faces[id] : null;
    if (!local || !Array.isArray(msg.keys)) return;
    const docId = FACE_PREFIX + id;
    if (state.editingId === docId) {
        if (faceLoadMatchesLocal(id, msg, local)) {
            pendingFaceLoad.delete(id);
            takeFaceLive(id, local, msg.keys, false);
        } else pendingFaceLoad.set(id, msg);
    }
    if (Number.isInteger(msg.rev) && msg.rev > docRev(local) && !faceHasLocalEdit(id)) reloadFaceDoc(id);
}

function markDeckReady() {
    state.canvas.ready = true;
    state.canvas.sig = null;
    state.canvas.adj = '{}';  // o deck novo ainda não recebeu ajuste nenhum
    state.canvas.face = null; // o deck acabou de subir (ou recarregou): mostra o Perfil
    state.canvas.page = 0;
    sendDocToDeck(true);
    postToDeck('safe', { safe: state.canvas.screen.safe });
}

/** Layout do deck só com números e textos: o que não tem forma de layout é descartado (null) e nada muda. */
function sanitizeDeckLayout(d) {
    const g = d.grade;
    const num = (v) => typeof v === 'number' && isFinite(v);
    if (typeof d.classe !== 'string' || !g || typeof g !== 'object') return null;
    if (![g.cols, g.rows, g.cw, g.ch, g.gap, g.ox, g.oy].every(num) || g.cols < 1 || g.rows < 1 || !(g.cw > 0) || !(g.ch > 0) || g.gap < 0) return null;
    const vp = d.vp && typeof d.vp === 'object' && num(d.vp.w) && num(d.vp.h) ? { w: d.vp.w, h: d.vp.h } : null;
    return {
        tipo: d.tipo === 'face' ? 'face' : 'perfil', id: typeof d.id === 'string' ? d.id : '',
        classe: d.classe, vp,
        grade: { cols: g.cols, rows: g.rows, cw: g.cw, ch: g.ch, gap: g.gap, ox: g.ox, oy: g.oy },
        paginas: Array.isArray(d.paginas) ? d.paginas : [],
        porId: d.porId && typeof d.porId === 'object' ? d.porId : {},
        avisos: Array.isArray(d.avisos) ? d.avisos.map(String) : []
    };
}

/** Só o iframe desta página, da nossa origem, fala com o gerenciador. */
function onDeckMessage(ev) {
    const frame = deckFrame();
    const source = frame && frame.contentWindow;
    if (!ev || !source || ev.origin !== location.origin || ev.source !== source) return;
    const data = ev.data;
    if (!data || typeof data !== 'object' || data.matdeckPreview !== 1) return;
    if (data.type === 'ready') markDeckReady();
    else if (data.type === 'layout') {
        const layout = sanitizeDeckLayout(data);
        if (!layout) return;
        state.canvas.layout = layout;
        state.canvas.adjWait = false; // este layout já é de depois do ajuste que o deck recebeu
        // O deck prende a página ao número de páginas novo (rotação, tela menor): o seletor segue
        if (isDerivedCanvas() && state.canvas.page > 0 && state.canvas.page >= layoutPages(layout)) state.canvas.page = layoutPages(layout) - 1;
        fitKeys();
    }
}
window.addEventListener('message', onDeckMessage);

/** O deck já terminou de subir (o ready pode ter saído antes deste script ouvir)? */
function deckBooted() {
    try { return !!deckFrame().contentWindow.MATDECK_APP_BOOTED; } catch (e) { return false; }
}
deckFrame().addEventListener('load', () => { if (!state.canvas.ready && deckBooted()) markDeckReady(); });
if (deckBooted()) markDeckReady();
// O tema do canvas segue o claro ou escuro do gerenciador, também quando o sistema troca
(function watchColorScheme() {
    const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    if (!mq) return;
    const onChange = () => setTimeout(() => { if (state.canvas.ready) sendDeckConfig(); }, 0);
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
}());

function isMutedKey(k) {
    return k.bgColor === '#DC2626' || k.badge === 'MUDO' || k.badge === 'MUTADO' || !!(k.title && k.title.toUpperCase().includes('MUTADO'));
}
/** Escala de fonte do bloco de telemetria: número (0.5 a 2.5); 's'/'l' são o formato antigo. */
function statFontScale(k) {
    const v = k && k.statFont;
    if (v === 's') return 0.8;
    if (v === 'l') return 1.25;
    const n = Number(v);
    return n > 0 ? Math.min(2.5, Math.max(0.5, n)) : 1;
}
function isSliderKey(k) { return !!(k.isSlider || (k.actionId && (k.actionId.startsWith('vol_slider:') || k.actionId === 'spotify:mixer'))); }
function isWideKey(k) { return !!k && isSliderKey(k) && (k.sliderDir === 'h' || k.actionId === 'spotify:mixer'); }
/** Tamanho guardado da tecla em células {cols, rows}, sem cortar na borda. `tall` (legado) = fader de 1x2. */
function storedSpan(k) {
    if (!k) return { cols: 1, rows: 1 };
    return {
        cols: Math.max(1, parseInt(k.colSpan, 10) || 1),
        rows: Math.max(1, parseInt(k.rowSpan, 10) || (k.tall && isSliderKey(k) ? 2 : 1))
    };
}
/** Tamanho da tecla em células {cols, rows}, limitado à grade (o que é desenhado). */
function spanOf(k, p = editingProfile()) {
    if (!k || !p) return { cols: 1, rows: 1 };
    const s = storedSpan(k);
    const col = k.index % p.cols, row = Math.floor(k.index / p.cols);
    return { cols: Math.min(s.cols, p.cols - col), rows: Math.min(s.rows, p.rows - row) };
}
/** Fader alto e estreito: 1 coluna por 2+ linhas. */
function isTallKey(k, p = editingProfile()) {
    if (!k || !isSliderKey(k) || isWideKey(k)) return false;
    const sp = spanOf(k, p);
    return sp.rows > 1 && sp.cols === 1;
}
/** Células que uma tecla em `index` com tamanho cols x rows cobriria (sem a própria). */
function cellsCovered(index, cols, rows, p) {
    const out = [];
    const col = index % p.cols, row = Math.floor(index / p.cols);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        if (!r && !c) continue;
        out.push((row + r) * p.cols + col + c);
    }
    return out;
}
/**
 * Quem está no caminho da tecla em `index` com o tamanho cols x rows: { border, blocks }. border = passaria da borda da grade
 * (tirar tecla não resolve); blocks = os blocos de outras teclas que cobririam alguma célula nova, sem repetir.
 */
function spanObstacles(index, cols, rows, p) {
    const col = index % p.cols, row = Math.floor(index / p.cols);
    if (col + cols > p.cols || row + rows > p.rows) return { border: true, blocks: [] };
    const m = gridModel(p);
    const blocks = [];
    for (const i of cellsCovered(index, cols, rows, p)) {
        for (const b of m.owners[i]) if (b.index !== index && !blocks.includes(b)) blocks.push(b);
    }
    return { border: false, blocks };
}
/**
 * O que impede a tecla de ter o tamanho cols x rows a partir da célula `index`: passar da borda, uma tecla com
 * conteúdo no caminho ou uma célula de outro bloco no caminho. null = cabe.
 */
function spanProblem(k, cols, rows, p = editingProfile(), index = k && k.index) {
    if (!k || !p) return { kind: 'none', detail: 'nenhuma tecla selecionada', message: 'Nenhuma tecla selecionada.' };
    const { border, blocks } = spanObstacles(index, cols, rows, p);
    if (border) {
        const detail = `com ${cols} × ${rows} a tecla passaria da borda da grade`;
        return { kind: 'border', detail, message: `Não cabe: ${detail}.` };
    }
    const other = blocks[0];
    if (!other) return null;
    if (other.w === 1 && other.h === 1) {
        const detail = `a tecla “${other.label}” está no caminho`;
        return { kind: 'key', blocker: other.index, detail, message: `Não cabe: ${detail}. Mova ou limpe essa tecla antes.` };
    }
    const detail = `o bloco “${other.label}” está no caminho`;
    return { kind: 'block', blocker: other.index, detail, message: `Não cabe: ${detail}.` };
}
/** Índices das teclas que impedem a tecla `index` de crescer para cols x rows (a mesma conta do spanProblem), em ordem de leitura. Passar da borda não tem solução por tirar tecla: devolve []. */
function blockersFor(index, cols, rows, p = editingProfile()) {
    if (!p || !Number.isInteger(index) || index < 0 || index >= p.rows * p.cols) return [];
    const { border, blocks } = spanObstacles(index, cols, rows, p);
    return border ? [] : blocks.map((b) => b.index).sort((a, b) => a - b);
}
/** A tecla cabe com esse tamanho? (dentro da grade, sem cobrir tecla com conteúdo nem célula de outro bloco) */
function canSpan(k, cols, rows, p = editingProfile(), index = k && k.index) {
    return !!k && !!p && !spanProblem(k, cols, rows, p, index);
}
/** Maior tamanho possível a partir da célula (para montar as opções do inspetor). */
function maxSpanAt(index, p = editingProfile()) {
    if (!p) return { cols: 1, rows: 1 };
    return { cols: p.cols - (index % p.cols), rows: p.rows - Math.floor(index / p.cols) };
}
/** Índices escondidos por teclas maiores. */
function coveredIndexes(p = editingProfile()) {
    const covered = new Set();
    if (!p || !p.keys) return covered;
    for (const k of p.keys) {
        const sp = spanOf(k, p);
        if (sp.cols === 1 && sp.rows === 1) continue;
        for (const i of cellsCovered(k.index, sp.cols, sp.rows, p)) covered.add(i);
    }
    return covered;
}
function isEmptyKey(k) { return !(k.title || k.actionId || k.icon || k.badge); }

// --------------------------------------------------------------------------
// Planejador de movimento (puro, sem DOM)
// Decide o que acontece ao soltar uma tecla ou bloco numa célula. O arrasto, o teclado, a pré-visualização e
// swapKeys usam o mesmo plano: o que aparece na tela durante o gesto é o que acontece ao soltar.
// Mover nunca muda o tamanho de ninguém; nada termina sobreposto, passando da borda ou com tecla com conteúdo
// escondida; gesto impossível não muda nada e diz quem impede.
//   1. destino livre: move;
//   2. teclas e blocos inteiros dentro do retângulo de destino vão para as células que o bloco liberou, na mesma
//      arrumação ("troca por área");
//   3. encaixe: se o retângulo preferido corta um vizinho, tenta os outros do mesmo tamanho que contêm a célula
//      do ponteiro, do mais perto ao mais longe;
//   4. qualquer outro caso: recusa, com o motivo.
// --------------------------------------------------------------------------

/** Tecla que ocupa lugar na grade: tem conteúdo ou tamanho maior que 1x1 (o deck desenha as duas assim). */
function isOccupant(k) {
    if (!k) return false;
    if (!isEmptyKey(k)) return true;
    const s = storedSpan(k);
    return s.cols > 1 || s.rows > 1;
}

/** Nome da tecla para os avisos. */
function keyLabel(k) {
    const title = k && typeof k.title === 'string' ? k.title.trim() : '';
    if (title) return title;
    if (k && k.actionId) { const a = describeAction(k.actionId); if (a && a.label) return a.label; }
    if (k && !Number.isInteger(k.index)) return 'Tecla sem título'; // item da prateleira (a tecla sem index)
    return `Tecla ${(k ? k.index : 0) + 1}`;
}

const rectHits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const rectWithin = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

/**
 * Retrato da grade: blocos (ocupantes) com posição e tamanho guardados, dono(s) de cada célula e conflitos que o
 * perfil já trazia (passa da borda, dois blocos na mesma célula, tecla escondida debaixo de bloco).
 */
function gridModel(p) {
    const rows = p.rows, cols = p.cols, total = rows * cols;
    const keyAt = new Array(total).fill(null);
    for (const k of p.keys || []) {
        if (k && Number.isInteger(k.index) && k.index >= 0 && k.index < total && !keyAt[k.index]) keyAt[k.index] = k;
    }
    const blocks = [];
    const owners = [];
    for (let i = 0; i < total; i++) owners.push([]);
    for (let i = 0; i < total; i++) {
        const k = keyAt[i];
        if (!isOccupant(k)) continue;
        const s = storedSpan(k);
        const b = { index: i, x: i % cols, y: Math.floor(i / cols), w: s.cols, h: s.rows, label: keyLabel(k), content: !isEmptyKey(k), partners: [] };
        b.beyond = b.x + b.w > cols || b.y + b.h > rows;
        blocks.push(b);
        for (let y = b.y; y < Math.min(rows, b.y + b.h); y++) for (let x = b.x; x < Math.min(cols, b.x + b.w); x++) owners[y * cols + x].push(b);
    }
    for (const list of owners) {
        if (list.length < 2) continue;
        for (const b of list) for (const o of list) if (o !== b && !b.partners.includes(o)) b.partners.push(o);
    }
    return { rows, cols, total, keyAt, blocks, owners, byIndex: new Map(blocks.map((b) => [b.index, b])) };
}

const inConflict = (b) => b.beyond || b.partners.length > 0;
function blockNoun(b) { return b.w * b.h > 1 ? `o bloco “${b.label}”` : `a tecla “${b.label}”`; }

/** Motivo para não mexer num bloco que o perfil já trazia em conflito (o gerenciador não corrige sozinho). */
function conflictReason(b) {
    if (b.beyond) return `“${b.label}” passa da borda da grade (o perfil já estava assim). Diminua o tamanho dela no painel da tecla antes de mover.`;
    const o = b.partners[0];
    return `“${b.label}” e “${o.label}” ocupam as mesmas células (o perfil já estava assim). Diminua o tamanho de uma delas no painel da tecla antes de mover.`;
}

/**
 * Planeja soltar a tecla/bloco `from` com o ponteiro na célula `cell`. `grab` ({x, y}, a partir do canto de cima à
 * esquerda) é a célula do bloco por onde ele foi pego: ela fica sob o ponteiro. Retângulo que passaria da borda
 * encosta para dentro. `snap: false` desliga o encaixe (teclado: o destino é exatamente o pedido).
 * Devolve { ok, kind: 'move'|'swap'|'refuse'|'noop', from, to, rect, displaced: [{ from, to, x, y, w, h, label }],
 * moves: [{ from, to }] (permutação das células, para aplicar), reason, blockers, snapped }. Não altera o perfil.
 */
function planMove(p, from, cell, { grab = null, snap = true } = {}) {
    const none = { from, to: null, rect: null, displaced: [], moves: [], reason: '', blockers: [] };
    if (!p) return { ...none, ok: false, kind: 'refuse', reason: 'Nenhum perfil em edição.' };
    const m = gridModel(p);
    if (!Number.isInteger(from) || from < 0 || from >= m.total || !Number.isInteger(cell) || cell < 0 || cell >= m.total) {
        return { ...none, ok: false, kind: 'refuse', reason: 'Essa posição não existe neste perfil.' };
    }
    const me = m.byIndex.get(from);
    if (!me) return { ...none, ok: false, kind: 'noop' }; // tecla vazia: nada para mover
    const px = cell % m.cols, py = Math.floor(cell / m.cols);
    const gx = clamp(grab ? Math.floor(Number(grab.x)) || 0 : 0, 0, me.w - 1);
    const gy = clamp(grab ? Math.floor(Number(grab.y)) || 0 : 0, 0, me.h - 1);
    const fit = (x, y) => [clamp(x, 0, Math.max(0, m.cols - me.w)), clamp(y, 0, Math.max(0, m.rows - me.h))];
    const [ax, ay] = fit(px - gx, py - gy);
    if (inConflict(me)) {
        const rect = { x: ax, y: ay, w: Math.min(me.w, m.cols), h: Math.min(me.h, m.rows) };
        return { ...none, ok: false, kind: 'refuse', to: ay * m.cols + ax, rect, reason: conflictReason(me), blockers: [me.index, ...me.partners.map((b) => b.index)] };
    }
    const first = planRect(m, me, ax, ay);
    if (first.ok || first.kind === 'noop' || !snap) return first;
    // Encaixe: outros retângulos do mesmo tamanho que contêm a célula do ponteiro, do mais perto ao mais longe
    const seen = new Set([`${ax},${ay}`]);
    const cands = [];
    for (let oy = 0; oy < me.h; oy++) for (let ox = 0; ox < me.w; ox++) {
        const [cx, cy] = fit(px - ox, py - oy);
        if (seen.has(`${cx},${cy}`)) continue;
        seen.add(`${cx},${cy}`);
        if (px < cx || px >= cx + me.w || py < cy || py >= cy + me.h) continue;
        cands.push({ d: Math.abs(cx - ax) + Math.abs(cy - ay), cx, cy });
    }
    cands.sort((a, b) => a.d - b.d || a.cy - b.cy || a.cx - b.cx);
    for (const c of cands) {
        const r = planRect(m, me, c.cx, c.cy);
        if (r.ok) return { ...r, snapped: true };
    }
    return first;
}

/** Plano para o bloco `me` com o canto de cima à esquerda em (tx, ty). Usado por planMove. */
function planRect(m, me, tx, ty) {
    const cols = m.cols;
    const T = { x: tx, y: ty, w: me.w, h: me.h };
    const base = { from: me.index, to: ty * cols + tx, rect: T, displaced: [], moves: [], reason: '', blockers: [] };
    if (tx === me.x && ty === me.y) return { ...base, ok: false, kind: 'noop' };
    const refuse = (reason, blockers) => ({ ...base, ok: false, kind: 'refuse', reason, blockers });
    const D = m.blocks.filter((b) => b !== me && rectHits(b, T));
    const bad = D.find(inConflict);
    if (bad) return refuse(conflictReason(bad), [bad.index, ...bad.partners.map((b) => b.index)]);
    const cut = D.find((b) => !rectWithin(b, T));
    if (cut) {
        const bigger = cut.w > me.w || cut.h > me.h;
        return refuse(`Não cabe aqui: cortaria ${blockNoun(cut)}.` + (bigger ? ` Para trocar os dois de lugar, arraste “${cut.label}” para cima de “${me.label}”.` : ''), [cut.index]);
    }
    const S = { x: me.x, y: me.y, w: me.w, h: me.h };
    const at = (x, y) => y * cols + x;
    const cellsOf = (r) => { const out = []; for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push({ x, y }); return out; };
    const perm = new Map(); // célula antiga -> célula nova: uma permutação, nenhuma tecla some nem se duplica
    for (let y = 0; y < me.h; y++) for (let x = 0; x < me.w; x++) perm.set(at(S.x + x, S.y + y), at(T.x + x, T.y + y));
    if (!rectHits(S, T)) {
        // Áreas separadas: o que estava no destino vai para o lugar antigo do bloco, na mesma arrumação
        for (let y = 0; y < me.h; y++) for (let x = 0; x < me.w; x++) perm.set(at(T.x + x, T.y + y), at(S.x + x, S.y + y));
    } else {
        const inRect = (r) => (c) => c.x >= r.x && c.x < r.x + r.w && c.y >= r.y && c.y < r.y + r.h;
        const tOnly = cellsOf(T).filter((c) => !inRect(S)(c));
        const sOnly = cellsOf(S).filter((c) => !inRect(T)(c));
        const dx = T.x - S.x, dy = T.y - S.y;
        if (dx === 0 || dy === 0) {
            // Deslize na horizontal ou na vertical: a faixa que o bloco passa a cobrir vai para a faixa que ele liberou
            const vx = dy === 0 ? -Math.sign(dx) * me.w : 0, vy = dx === 0 ? -Math.sign(dy) * me.h : 0;
            for (const c of tOnly) perm.set(at(c.x, c.y), at(c.x + vx, c.y + vy));
        } else {
            if (D.length) return refuse('Não dá para levar na diagonal por cima de outras teclas: mova primeiro na horizontal e depois na vertical.', D.map((b) => b.index));
            tOnly.forEach((c, i) => perm.set(at(c.x, c.y), at(sOnly[i].x, sOnly[i].y)));
        }
    }
    const displaced = D.map((b) => { const n = perm.get(b.index); return { from: b.index, to: n, x: n % cols, y: Math.floor(n / cols), w: b.w, h: b.h, label: b.label }; });
    if (!movePlanValid(m, me, T, D, displaced, perm)) return refuse('Não cabe aqui.', D.map((b) => b.index));
    return { ...base, ok: true, kind: D.length ? 'swap' : 'move', displaced, moves: [...perm].map(([a, b]) => ({ from: a, to: b })) };
}

/** Defesa do planejador: a troca é uma permutação e o resultado fica dentro da grade e sem sobreposição. */
function movePlanValid(m, me, T, D, displaced, perm) {
    const targets = new Set(perm.values());
    if (targets.size !== perm.size || [...perm.keys()].some((c) => !targets.has(c))) return false;
    const moved = [T, ...displaced];
    const still = m.blocks.filter((b) => b !== me && !D.includes(b));
    for (let i = 0; i < moved.length; i++) {
        const r = moved[i];
        if (r.x < 0 || r.y < 0 || r.x + r.w > m.cols || r.y + r.h > m.rows) return false;
        for (let j = i + 1; j < moved.length; j++) if (rectHits(r, moved[j])) return false;
        if (still.some((b) => rectHits(r, b))) return false;
    }
    return true;
}

/** Aplica um plano de planMove: as teclas trocam de célula pela permutação; seleção e estado vivo acompanham a tecla. */
function commitMovePlan(p, plan) {
    normalizeKeys(p);
    const old = p.keys.slice();
    for (const { from, to } of plan.moves) { old[from].index = to; p.keys[to] = old[from]; }
    if (p.id === state.current) {
        const live = { ...state.liveKeys };
        for (const { from } of plan.moves) delete state.liveKeys[from];
        for (const { from, to } of plan.moves) if (live[from]) state.liveKeys[to] = live[from];
    }
    if (state.selected !== null) {
        const mv = plan.moves.find((x) => x.from === state.selected);
        if (mv) state.selected = mv.to;
    }
    markDirty();
    renderGrid();
    renderInspector();
}

/** Move a tecla/bloco `from` soltando com o ponteiro na célula `cell` (veja planMove). A recusa avisa o motivo. */
function moveKey(from, cell, opts = {}) {
    const p = editingProfile();
    if (!isEditable(p)) return null;
    const plan = planMove(p, from, cell, opts);
    if (plan.ok) { pushUndo(p.id); commitMovePlan(p, plan); }
    else if (plan.kind === 'refuse' && !opts.quiet) toast(plan.reason, { type: 'warning', duration: 5000 });
    return plan;
}
function isStatKey(k) { return !!(k && ((k.actionId && (k.actionId.startsWith('stats:') || k.actionId.startsWith('ai:') || k.actionId.startsWith('claude:'))) || k.statValue !== undefined || k.statBig !== undefined || k.statMode === 'media' || k.statMode === 'meters' || k.actionId === 'spotify:now_playing' || k.actionId === 'player:now_playing' || k.actionId === 'player:panel' || k.actionId === 'discord:voice_room')); }
/** Escapa texto para innerHTML. */
function escHtml(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Gráfico de área (histórico de 60 s) como SVG; `hist2` desenha uma segunda série. */
function statChartSvg(cfg, prefix) {
    const W = 100, H = 40, N = 60;
    const h1 = Array.isArray(cfg.statHistory) ? cfg.statHistory : [];
    const h2 = Array.isArray(cfg.statHistory2) ? cfg.statHistory2 : [];
    const max = cfg.statHistoryMax || Math.max(1, ...h1, ...h2);
    const min = cfg.statHistoryMin || 0;
    const span = Math.max(1, max - min);
    const line = (hist) => {
        const n = hist.length;
        if (!n) return null;
        const step = W / (N - 1);
        const x0 = W - (n - 1) * step;
        const pts = hist.map((v, i) => `${(x0 + i * step).toFixed(1)},${(H - Math.min(H, Math.max(0, (v - min) / span) * H)).toFixed(1)}`);
        return { pts: pts.join(' '), xStart: x0.toFixed(1) };
    };
    const c1 = cfg.statColor || '#3B82F6';
    const c2 = cfg.statColor2 || '#EC4899';
    let out = `<svg class="${prefix}-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">`;
    const kind = cfg.statChart === 'line' || cfg.statChart === 'bars' ? cfg.statChart : 'area';
    if (kind === 'bars') {
        const bars = (hist, color, opacity) => {
            const n = hist.length;
            if (!n) return '';
            const step = W / N;
            const bw = Math.max(0.6, step * 0.7);
            return hist.map((v, i) => {
                const bh = Math.min(H, Math.max(0, (v - min) / span) * H);
                return `<rect x="${(W - (n - i) * step + (step - bw) / 2).toFixed(2)}" y="${(H - bh).toFixed(2)}" width="${bw.toFixed(2)}" height="${Math.max(0.5, bh).toFixed(2)}" fill="${color}" fill-opacity="${opacity}"/>`;
            }).join('');
        };
        return out + bars(h1, c1, h2.length ? 0.9 : 1) + bars(h2, c2, 0.75) + '</svg>';
    }
    const l1 = line(h1);
    if (l1) out += (kind === 'area' ? `<polygon points="${l1.xStart},${H} ${l1.pts} ${W},${H}" fill="${c1}" fill-opacity="0.28"/>` : '') + `<polyline points="${l1.pts}" fill="none" stroke="${c1}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
    const l2 = line(h2);
    if (l2) out += `<polyline points="${l2.pts}" fill="none" stroke="${c2}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
    return out + '</svg>';
}

/** Barras por núcleo, coloridas pela carga. */
function statBarsSvg(cfg, prefix) {
    const bars = Array.isArray(cfg.statBars) ? cfg.statBars : [];
    const W = 100, H = 40;
    if (!bars.length) return '';
    const two = bars.length > 16;
    const rows = two ? 2 : 1;
    const perRow = Math.ceil(bars.length / rows);
    const rowH = H / rows;
    const slot = W / perRow;
    const bw = Math.max(0.8, slot * 0.68);
    let out = `<svg class="${prefix}-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">`;
    bars.forEach((v, i) => {
        const r = Math.floor(i / perRow), c = i % perRow;
        const bh = Math.max(1, (Math.min(100, Math.max(0, v)) / 100) * (rowH - 3));
        const color = v >= 75 ? '#EF4444' : v >= 40 ? '#F59E0B' : (cfg.statColor || '#3B82F6');
        out += `<rect x="${(c * slot + (slot - bw) / 2).toFixed(2)}" y="${((r + 1) * rowH - 1 - bh).toFixed(2)}" width="${bw.toFixed(2)}" height="${bh.toFixed(2)}" rx="0.6" fill="${color}"/>`;
        out += `<rect x="${(c * slot + (slot - bw) / 2).toFixed(2)}" y="${(r * rowH + 2).toFixed(2)}" width="${bw.toFixed(2)}" height="${(rowH - 3 - bh).toFixed(2)}" fill="currentColor" fill-opacity="0.12"/>`;
    });
    return out + '</svg>';
}

/** HTML do conteúdo de uma tecla de telemetria (estilo painel: cabeçalho, número grande, gráfico ou barra). */
function statInnerHtml(cfg, prefix) {
    const mode = cfg.statMode || (Array.isArray(cfg.statHistory) ? 'graph' : 'bar');
    const color = cfg.statColor || cfg.badgeColor || '';
    if (cfg.statSwap && cfg.statBig !== undefined && cfg.statBig !== null && cfg.statHead) cfg = { ...cfg, statBig: cfg.statHead, statHead: cfg.statBig };
    if (mode === 'media') {
        const pct = Math.max(0, Math.min(100, Number(cfg.statPercent) || 0));
        return `<div class="${prefix}-cover">${cfg.statImage ? `<img src="${escHtml(cfg.statImage)}" alt="">` : ''}</div><div class="${prefix}-media-shade"></div>` +
            `<div class="${prefix}-head"><span class="${prefix}-label">${escHtml(cfg.statLabel || 'Spotify')}</span><span class="${prefix}-headval">${escHtml(cfg.statHead || '')}</span></div>` +
            `<div class="${prefix}-media-spacer"></div><div class="${prefix}-media-title">${escHtml(cfg.statBig || '')}</div><div class="${prefix}-media-artist">${escHtml(cfg.statSub || '')}</div>` +
            `<div class="${prefix}-bar"><i style="width:${pct}%;background:${escHtml(color || '#1DB954')}"></i></div>` +
            (cfg.panel || cfg.actionId === 'player:panel'
                ? `<div class="${prefix}-panel">` + ['seek_back', cfg.panelPlaying ? 'pause' : 'play', 'seek_fwd', cfg.panelMuted ? 'volume_mute' : 'volume'].map(n => `<span class="${prefix}-panel-btn${n === 'play' || n === 'pause' ? ' is-main' : ''}">${state.icons && state.icons[n] ? `<img src="${escHtml(state.icons[n])}" alt="">` : ''}</span>`).join('') + '</div>'
                : '');
    }
    let html = `<div class="${prefix}-head"><span class="${prefix}-label">${escHtml(cfg.statLabel || cfg.title || '')}</span><span class="${prefix}-headval">${escHtml(cfg.statHead !== undefined ? cfg.statHead : (cfg.statSub || ''))}</span></div>`;
    if (mode === 'meters' && Array.isArray(cfg.statRows)) {
        html += `<div class="${prefix}-meters">` + cfg.statRows.map(r => `<div class="${prefix}-meter"><div class="${prefix}-meter-row"><span class="${prefix}-meter-k">${escHtml(r.k)}</span><span class="${prefix}-meter-sub">${escHtml(r.sub || '')}</span><span class="${prefix}-meter-v">${escHtml(r.v)}</span></div><div class="${prefix}-bar"><i style="width:${Math.max(0, Math.min(100, Number(r.pct) || 0))}%;background:${escHtml(r.color || color)}"></i></div></div>`).join('') + '</div>';
        return html;
    }
    if (mode === 'dual' && Array.isArray(cfg.statRows)) {
        html += `<div class="${prefix}-rows">` + cfg.statRows.map(r => `<div class="${prefix}-row"><span class="${prefix}-rowk" style="color:${escHtml(r.color || color)}">${escHtml(r.k)}</span><span class="${prefix}-rowv">${escHtml(r.v)}</span></div>`).join('') + '</div>';
    } else if (cfg.statBig !== undefined && cfg.statBig !== null) {
        html += `<div class="${prefix}-big">${escHtml(cfg.statBig)}</div>`;
    } else if (cfg.statValue !== undefined && mode !== 'cores') {
        html += `<div class="${prefix}-big">${escHtml(cfg.statValue)}</div>`;
    }
    if (cfg.statSub && mode !== 'dual') html += `<div class="${prefix}-sub" style="color:${escHtml(color)}">${escHtml(cfg.statSub)}</div>`;
    if ((mode === 'graph' || mode === 'dual') && cfg.statChart !== 'none') html += `<div class="${prefix}-chart">${statChartSvg(cfg, prefix)}</div>`;
    else if (mode === 'cores') html += `<div class="${prefix}-chart ${prefix}-chart-tall">${statBarsSvg(cfg, prefix)}</div>`;
    else if (cfg.statPercent !== undefined && cfg.statPercent !== null) html += `<div class="${prefix}-bar"><i style="width:${Math.max(0, Math.min(100, Number(cfg.statPercent) || 0))}%;background:${escHtml(color)}"></i></div>`;
    return html;
}


/** Tecla como exibida: definição + estado vivo (só quando o perfil em edição é o ativo). */
function displayKey(index) {
    const p = editingProfile();
    const def = (p && p.keys && p.keys.find(k => k && k.index === index)) || { index, title: '' };
    if (p && p.id === state.current && state.liveKeys[index]) return { ...def, ...state.liveKeys[index] };
    const faceLive = faceLiveOf(p, def);
    return faceLive ? { ...def, ...faceLive } : def;
}

function buildKeyNode(k, { preview = false } = {}) {
    const muted = isMutedKey(k);
    const empty = isEmptyKey(k);
    const tall = !preview && isTallKey(k);
    const el = h('div', {
        class: 'mkey' + (empty ? ' is-empty' : '') + (k.active && !preview ? ' is-live-active' : '') + (muted ? ' is-muted' : '') + (tall ? ' is-tall' : '') + (isWideKey(k) ? ' is-wide' : '') + (k.actionId === 'spotify:mixer' ? ' is-mixer' : '') + (k.imageFill && k.icon ? ' is-image-fill' : ''),
        role: preview ? 'img' : 'gridcell',
        'aria-label': preview ? 'Pré-visualização da tecla' : `Tecla ${k.index + 1}${k.title ? ': ' + k.title : ' (vazia)'}`
    });
    if (!muted) {
        if (k.bgColor) el.style.backgroundColor = k.bgColor;
        if (k.borderColor) el.style.borderColor = k.borderColor;
    }
    if (Number(k.iconScale) && Number(k.iconScale) !== 1) el.style.setProperty('--icon-scale', String(Number(k.iconScale)));
    if (isSliderKey(k)) {
        const val = k.sliderValue !== undefined ? k.sliderValue : 80;
        const wide = isWideKey(k);
        const fill = h('div', { class: 'mkey-fill', style: wide ? `width:${clamp(val, 0, 100)}%` : `height:${clamp(val, 0, 100)}%` });
        el.appendChild(wide ? h('div', { class: 'mkey-track is-h' }, fill) : (tall ? h('div', { class: 'mkey-track' }, fill) : fill));
        if ((k.sliderApp || (k.actionId || '').replace('vol_slider:', '')) === 'fans') el.appendChild(h('span', { class: 'mkey-auto-pill' + (k.autoMode ? ' is-on' : ''), text: 'AUTO' }));
    }
    if (isStatKey(k)) {
        el.classList.add('is-stat');
        const media = k.statMode === 'media' || k.actionId === 'spotify:now_playing' || k.actionId === 'player:now_playing';
        const ai = !k.statMode && k.actionId && k.actionId.startsWith('ai:');
        if (!k.statMode && k.actionId === 'claude:summary' && k.statRows === undefined) {
            k = { ...k, statMode: 'meters', statLabel: k.title || 'Claude: resumo', statHead: '1 precisa · 1 trab.', statRows: [{ k: 'MATdeck', sub: 'Pediu permissão', v: '2m', pct: 100, color: '#F87171' }, { k: 'organizador', sub: 'Editando app.js', v: '<1m', pct: 100, color: '#3B82F6' }, { k: 'smart-clock', sub: 'Pronto', v: '1h05', pct: 60, color: '#16A34A' }] };
        }
        if (!k.statMode && k.actionId === 'discord:voice_room' && k.statRows === undefined) {
            k = { ...k, statMode: 'meters', statLabel: 'Sala de voz', statHead: '3 na sala', statRows: [{ k: 'Você', sub: 'falando', v: '', pct: 100, color: '#22C55E' }, { k: 'Fulano', sub: '', v: '', pct: 0, color: '#374151' }, { k: 'Beltrano', sub: 'mudo', v: '', pct: 0, color: '#374151' }] };
        }
        if (ai && k.statBig === undefined && k.statRows === undefined) {
            const lbl = k.actionId.startsWith('ai:codex') ? 'Codex' : 'Claude';
            k = /_/.test(k.actionId) ? { ...k, statMode: 'bar', statLabel: lbl, statHead: '', statBig: '--', statSub: 'ao vivo no tablet', statPercent: 30 } : { ...k, statMode: 'meters', statLabel: lbl, statHead: '', statRows: [{ k: '5 h', v: '--', sub: 'ao vivo no tablet', pct: 30 }, { k: 'semana', v: '--', sub: '', pct: 50 }] };
        }
        const box = h('div', { class: `mkey-stat mode-${k.statMode || (media ? 'media' : 'bar')}${k.statImage ? ' has-cover' : ''}` });
        if (statFontScale(k) !== 1) box.style.setProperty('--stat-font', String(statFontScale(k)));
        const cfg = k.statBig === undefined && k.statValue === undefined
            ? (media ? { ...k, statMode: 'media', statHead: '', statBig: 'Tocando agora', statSub: 'ao vivo no tablet', statPercent: 35 } : { ...k, statHead: '', statBig: '--', statSub: 'ao vivo no tablet' })
            : k;
        box.innerHTML = statInnerHtml(cfg, 'mkey-stat');
        if (k.titleColor && !muted) { box.style.color = k.titleColor; box.classList.add('has-text-color'); }
        el.appendChild(box);
        el.appendChild(h('span', { class: 'mkey-num', text: String(k.index + 1) }));
        return el;
    }
    el.appendChild(h('span', { class: 'mkey-num', text: String(k.index + 1) }));
    if (k.actionId === 'spotify:transport' || k.actionId === 'player:transport' || k.actionId === 'spotify:mixer') {
        el.classList.add('is-transport');
        const bar = h('div', { class: 'mkey-transport' });
        for (const name of ['prev', k.transportPlaying ? 'pause' : 'play', 'next']) {
            const b = h('span', { class: 'mkey-transport-btn' + (name === 'play' || name === 'pause' ? ' is-main' : '') });
            if (state.icons[name]) b.appendChild(h('img', { src: state.icons[name], alt: '' }));
            bar.appendChild(b);
        }
        el.appendChild(bar);
    }
    if (k.badge) {
        const b = h('span', { class: 'mkey-badge' + (k.badgeColor && !muted ? ' has-color' : ''), text: k.badge });
        if (k.badgeColor && !muted) b.style.backgroundColor = k.badgeColor;
        el.appendChild(b);
    }
    if (k.icon) el.appendChild(h('img', { class: 'mkey-icon', src: k.icon, alt: '', draggable: 'false' }));
    const title = h('span', { class: 'mkey-title', text: k.title || '' });
    if (k.titleColor && !muted) title.style.color = k.titleColor;
    el.appendChild(title);
    return el;
}

let gridRenderPending = false; // reconstrução pedida durante um gesto, feita quando ele termina
let lastGridSig = null;         // o que a grade desenhada mostra (gridSignature)

/** Gesto em andamento na grade: reconstruir agora destruiria a origem, o foco e a pré-visualização. */
function gridBusy() {
    return !!pdrag || !!kgrab || !!sgrab || !!adrag;
}

/** Teclas do perfil por índice, com as que faltam vazias (a mesma forma antes e depois de normalizeKeys). */
function keysByIndex(p) {
    const keys = [];
    for (let i = 0; i < p.rows * p.cols; i++) keys.push((p.keys || []).find(k => k && k.index === i) || { index: i, title: '' });
    return keys;
}

/** O arranjo do perfil: linhas, colunas e o que há em cada índice. */
function layoutSignature(p) {
    return p ? stableJson({ id: p.id, rows: p.rows, cols: p.cols, keys: keysByIndex(p) }) : '';
}

/** O que muda o desenho da grade, sem o estado vivo (este entra tecla a tecla, por refreshKey). */
function gridSignature() {
    const p = editingProfile();
    if (!p) return '';
    return stableJson({ id: p.id, rows: p.rows, cols: p.cols, editable: isEditable(p), live: p.id === state.current, selected: state.selected, keys: keysByIndex(p), fora: foraOf(p) });
}

/** Reconstrói a grade só se o que ela mostra mudou (ecos do salvamento, recargas, status). */
function syncGrid() {
    if (gridRenderPending || gridSignature() !== lastGridSig) renderGrid();
}

function renderGrid() {
    if (kgrab && keyGrabStale()) { abortStaleKeyGrab(); return; } // o arranjo mudou no modo de pegar: cancela e a grade é refeita já
    if (gridBusy()) { gridRenderPending = true; return; }
    gridRenderPending = false;
    const p = editingProfile();
    syncLibraryMarks(); // o que a face tem mudou: a biblioteca mostra o que já está nela
    // O foco numa tecla sobrevive à reconstrução (mesma posição)
    const active = document.activeElement;
    const focused = active && active !== document.body && deviceGrid.contains(active) ? active.closest('.mkey') : null;
    const focusIndex = focused ? Number(focused.dataset.index) : null;
    deviceGrid.textContent = '';
    lastGridSig = gridSignature();
    renderShelf();
    if (!p) return;
    const editable = isEditable(p);
    deviceGrid.setAttribute('aria-rowcount', String(p.rows));
    deviceGrid.setAttribute('aria-colcount', String(p.cols));
    const covered = coveredIndexes(p);
    const tabStop = gridTabStop(p);
    for (let i = 0; i < p.rows * p.cols; i++) {
        if (covered.has(i)) continue; // célula de baixo de um fader alto
        const k = displayKey(i);
        const el = buildKeyNode(k);
        el.dataset.index = String(i);
        const sp = spanOf(k, p);
        el.style.gridColumn = `${(i % p.cols) + 1} / span ${sp.cols}`;
        el.style.gridRow = `${Math.floor(i / p.cols) + 1} / span ${sp.rows}`;
        if (sp.cols > 1 || sp.rows > 1) {
            el.classList.add('is-span');
            if (!isTallKey(k, p)) el.style.width = `calc(var(--key-size) * ${sp.cols} + var(--key-gap) * ${sp.cols - 1})`;
            el.style.height = `calc(var(--key-size-h, var(--key-size)) * ${sp.rows} + var(--key-gap) * ${sp.rows - 1})`;
        }
        el.tabIndex = i === tabStop ? 0 : -1; // uma só tecla alcançável pelo Tab (roving tabindex)
        if (state.selected === i) el.classList.add('is-selected');
        if (editable && isOccupant(k)) {
            el.classList.add('is-movable');
            el.addEventListener('pointerdown', (e) => {
                if (e.target.closest('.mkey-clear')) return;
                beginPointerDrag(e, el, { type: 'key', from: i, label: keyLabel(k), iconUrl: k.icon || null });
            });
        }

        if (editable && !isEmptyKey(k)) {
            el.appendChild(h('button', {
                type: 'button', class: 'mkey-clear', 'aria-label': `Limpar tecla ${i + 1}`, tabindex: '-1',
                onclick: (e) => { e.stopPropagation(); if (kgrab) cancelKeyGrab(); clearKey(i); }
            }, svgIcon('i-close')));
        }

        el.addEventListener('click', () => {
            if (kgrab) cancelKeyGrab(); // clicar no meio do modo de pegar cancela o modo e a grade volta a ser refeita
            if (pointerDragJustEnded()) return;
            if (state.armed) {
                if (!editable) { toast('Perfil embutido: duplique para editar.', { type: 'warning' }); return; }
                assignAction(i, state.armed);
                toast(`“${state.armed.label}” atribuída à tecla ${i + 1}.`, { type: 'success', duration: 1800 });
                disarm();
            }
            selectKey(i);
        });
        el.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            if (kgrab) cancelKeyGrab();
            if (!editable) return;
            if (!isEmptyKey(k)) clearKey(i);
            selectKey(i);
        });

        deviceGrid.appendChild(el);
    }
    fitKeys();
    scheduleDeckSync();
    if (focusIndex !== null && !Number.isNaN(focusIndex)) {
        const owner = visibleOwnerOf(focusIndex, p);
        const el = owner === null ? null : deviceGrid.querySelector(`.mkey[data-index="${owner}"]`);
        if (el) el.focus({ preventScroll: true });
    }
}

// Classes que buildKeyNode decide (as outras são da grade: seleção, arrasto, tamanho)
const KEY_NODE_CLASSES = ['is-empty', 'is-live-active', 'is-muted', 'is-tall', 'is-wide', 'is-mixer', 'is-image-fill', 'is-stat', 'is-transport'];

/**
 * Redesenha só a tecla `index` (estado vivo novo) dentro do nó que já está na grade: foco, seleção, ouvintes e
 * marcas do arrasto continuam no mesmo nó.
 */
function refreshKey(index) {
    const el = editingProfile() ? deviceGrid.querySelector(`.mkey[data-index="${index}"]`) : null;
    if (!el) return;
    const fresh = buildKeyNode(displayKey(index));
    if (fresh.classList.contains('is-empty') !== el.classList.contains('is-empty')) { renderGrid(); return; }
    const clear = Array.from(el.children).find(c => c.classList.contains('mkey-clear')) || null;
    for (const c of Array.from(el.childNodes)) if (c !== clear) c.remove();
    for (const c of Array.from(fresh.childNodes)) el.insertBefore(c, clear);
    for (const cls of KEY_NODE_CLASSES) el.classList.toggle(cls, fresh.classList.contains(cls));
    el.style.backgroundColor = fresh.style.backgroundColor || '';
    el.style.borderColor = fresh.style.borderColor || '';
    const scale = fresh.style.getPropertyValue('--icon-scale');
    if (scale) el.style.setProperty('--icon-scale', scale); else el.style.removeProperty('--icon-scale');
    el.setAttribute('aria-label', fresh.getAttribute('aria-label'));
    scheduleDeckSync();
}


function selectKey(index) {
    const p = editingProfile();
    if (!p || !Number.isInteger(index) || index < 0 || index >= p.rows * p.cols) return;
    index = visibleOwnerOf(index, p); // célula coberta: a seleção é o dono do bloco
    state.selected = index;
    inspectorCollapsed = false;
    renderGrid();
    renderInspector();
    // Numa classe derivada a grade do tablet está escondida: o foco fica no alvo do bloco
    const el = isDerivedCanvas()
        ? Array.from(derivedLayer().querySelectorAll('.dtarget')).find(n => n.dataset.index === String(index)) || null
        : deviceGrid.querySelector(`.mkey[data-index="${index}"]`);
    if (el && document.activeElement !== el && !document.activeElement.closest('.inspector')) el.focus({ preventScroll: true });
}

function keyRef(index) {
    const p = editingProfile();
    if (!p || !Number.isInteger(index) || index < 0 || index >= p.rows * p.cols) return null;
    normalizeKeys(p);
    return p.keys[index];
}

function touchKey(index) {
    delete state.liveKeys[index];
    markDirty();
}

function assignAction(index, action) {
    const k = keyRef(index);
    if (!k || !action) return;
    const pushed = pushUndo(state.editingId);
    const isNew = isEmptyKey(k); // o tamanho padrão do catálogo só vale para tecla que estava vazia
    if (k.actionId !== action.id) delete k.settings; // settings de plugin pertencem à ação anterior
    k.actionId = action.id;
    if (action.id.startsWith('plugin:')) {
        // Tecla de plugin: imagem do estado 0 ocupando a tecla inteira; o plugin pode redesenhar depois
        k.icon = action.keyIcon || action.iconData || k.icon;
        k.imageFill = true;
        if (k.title === undefined) k.title = '';
    } else {
        delete k.imageFill;
        if (!k.title) k.title = action.label;
    }
    if (!k.icon && action.iconData) k.icon = action.iconData;
    else if (!k.icon && action.iconUrl) {
        // Ícone servido por URL (apps instalados): grava como data URL para a tecla ficar autossuficiente
        const target = index;
        apiFetch(`${action.iconUrl}.json`).then((r) => {
            if (!r.ok || !r.data || !r.data.icon) return;
            const kk = keyRef(target);
            if (kk && kk.actionId === action.id && !kk.icon) { kk.icon = r.data.icon; touchKey(target); renderGrid(); renderInspector(); }
        });
    }
    else if (!k.icon && action.icon && state.icons[action.icon]) k.icon = state.icons[action.icon];
    // Tamanho padrão sugerido pela ação (ex.: controles do Spotify em 2 colunas), só em tecla nova: a que já tem
    // conteúdo mantém o tamanho que o dono deixou. Se não couber, entra 1x1 e avisa
    if (action.defaultSpan && isNew && !k.colSpan && !k.rowSpan) {
        const { cols = 1, rows = 1 } = action.defaultSpan;
        const problem = cols > 1 || rows > 1 ? spanProblem(k, cols, rows, editingProfile(), index) : null;
        if (!problem) { if (cols > 1) k.colSpan = cols; if (rows > 1) k.rowSpan = rows; }
        else toast(`“${action.label}” entrou com 1 × 1: o tamanho padrão ${cols} × ${rows} não cabe aqui (${problem.detail}).`, { type: 'warning', duration: 6000 });
    }
    if (action.kind === 'slider' || action.id.startsWith('vol_slider:')) {
        k.isSlider = true;
        k.sliderApp = action.id.replace('vol_slider:', '');
        if (k.sliderValue === undefined) k.sliderValue = 80;
        // `tall` do formato antigo só vale para fader: ao virar fader, não pode crescer por cima de outra tecla
        if (k.tall && !parseInt(k.rowSpan, 10) && spanProblem(k, storedSpan(k).cols, 2, editingProfile(), index)) delete k.tall;
    } else {
        delete k.isSlider; delete k.sliderApp; delete k.sliderValue; delete k.tall;
    }
    if (pushed) dropUndoIfUnchanged(state.editingId);
    touchKey(index);
    renderGrid();
    renderInspector();
}

function clearKey(index) {
    const p = editingProfile();
    if (!isEditable(p) || !Number.isInteger(index) || index < 0 || index >= p.rows * p.cols) return;
    const pushed = pushUndo(p.id);
    normalizeKeys(p);
    p.keys[index] = { index, title: '' };
    if (pushed) dropUndoIfUnchanged(p.id);
    touchKey(index);
    renderGrid();
    renderInspector();
}

/** Solta a tecla/bloco `a` na célula `b` (pego pelo canto de cima à esquerda). Casca sobre o planejador (moveKey). */
function swapKeys(a, b) {
    const p = editingProfile();
    if (!isEditable(p)) return null;
    const total = p.rows * p.cols;
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= total || b >= total) return null;
    return moveKey(a, b);
}

// --------------------------------------------------------------------------
// Teclado na grade: setas andam só entre teclas visíveis; Espaço ou Enter pega a tecla e as setas escolhem o lugar,
// com a mesma pré-visualização do arrasto (planMove sem encaixe); Shift + setas mudam o tamanho pelo mesmo caminho
// do campo Tamanho; Delete limpa; F2 vai ao título; Esc desmarca. Pegar, mover, soltar, cancelar e mudar o tamanho
// são anunciados em #grid-live (andar não: o leitor de tela já lê a tecla em foco).
// --------------------------------------------------------------------------
const PROFILE_READONLY_MSG = 'Perfil embutido: duplique para editar.';

/** Região viva da grade (leitor de tela). */
function announce(text) {
    const el = $('grid-live');
    if (el) el.textContent = text;
}

/** Células não cobertas por outro bloco, em ordem de leitura: é por elas que as setas andam. */
function visibleKeyOrder(p = editingProfile()) {
    if (!p) return [];
    const covered = coveredIndexes(p);
    const out = [];
    for (let i = 0; i < p.rows * p.cols; i++) if (!covered.has(i)) out.push(i);
    return out;
}

/** A tecla alcançável pelo Tab: a selecionada (o dono do bloco, se a seleção apontar para célula coberta) ou a primeira. */
function gridTabStop(p = editingProfile()) {
    if (!p) return null;
    if (Number.isInteger(state.selected) && state.selected >= 0 && state.selected < p.rows * p.cols) return visibleOwnerOf(state.selected, p);
    const order = visibleKeyOrder(p);
    return order.length ? order[0] : null;
}

/** A tecla em que o teclado age: a selecionada; sem seleção, a tecla em foco (ou a parada de Tab, se o foco não está numa tecla). */
function gridCursor(e, p = editingProfile()) {
    if (state.selected !== null) return state.selected;
    const node = e && e.target && typeof e.target.closest === 'function' ? e.target.closest('.mkey') : null;
    const i = node && deviceGrid.contains(node) ? Number(node.dataset.index) : NaN;
    if (p && Number.isInteger(i) && i >= 0 && i < p.rows * p.cols) return i;
    return gridTabStop(p);
}

/** Vizinha visível da tecla `index` para a tecla `key` (setas dão a volta; para cima e para baixo saem do bloco inteiro). */
function neighborKey(index, key, p = editingProfile()) {
    if (!p) return null;
    const order = visibleKeyOrder(p);
    if (!order.length) return null;
    const from = visibleOwnerOf(index, p);
    const at = order.indexOf(from);
    switch (key) {
        case 'Home': return order[0];
        case 'End': return order[order.length - 1];
        case 'ArrowRight': return order[(at + 1) % order.length];
        case 'ArrowLeft': return order[at <= 0 ? order.length - 1 : at - 1];
        case 'ArrowDown': case 'ArrowUp': {
            const k = (p.keys || []).find(x => x && x.index === from) || { index: from };
            const sp = spanOf(k, p);
            const x = from % p.cols, y = Math.floor(from / p.cols);
            const ny = key === 'ArrowDown'
                ? (y + sp.rows >= p.rows ? 0 : y + sp.rows)
                : (y === 0 ? p.rows - 1 : y - 1);
            return visibleOwnerOf(ny * p.cols + x, p);
        }
        default: return null;
    }
}

/** Pega a tecla `index` pelo teclado. false = não pegou (perfil só de leitura ou tecla vazia). */
function beginKeyGrab(index) {
    const p = editingProfile();
    if (!isEditable(p)) { announce(PROFILE_READONLY_MSG); return false; }
    const k = keyRef(index);
    if (!k || !isOccupant(k)) return false;
    if (state.selected !== index) selectKey(index); // sem seleção, a tecla pega passa a ser a selecionada (antes do modo, que adia a grade)
    kgrab = { from: index, cell: index, plan: null, label: keyLabel(k), profileId: p.id, layout: layoutSignature(p) };
    const el = deviceGrid.querySelector(`.mkey[data-index="${index}"]`);
    if (el) el.classList.add('is-dragging');
    announce(`“${kgrab.label}” pega. Setas escolhem o lugar; Espaço ou Enter solta; Esc cancela.`);
    return true;
}

/** Anda o destino da tecla pega uma célula (o bloco cabe inteiro, sem encaixe) e mostra a pré-visualização. */
function moveKeyGrab(dx, dy) {
    if (!kgrab) return;
    const p = editingProfile();
    if (keyGrabStale(p)) { abortStaleKeyGrab(); return; }
    const sp = storedSpan(keyRef(kgrab.from));
    const x = clamp(kgrab.cell % p.cols + dx, 0, Math.max(0, p.cols - sp.cols));
    const y = clamp(Math.floor(kgrab.cell / p.cols) + dy, 0, Math.max(0, p.rows - sp.rows));
    kgrab.cell = y * p.cols + x;
    const plan = planMove(p, kgrab.from, kgrab.cell, { snap: false });
    kgrab.plan = plan;
    showDropPreview(plan);
    if (plan.kind === 'noop') announce(`“${kgrab.label}” no lugar de origem.`);
    else if (!plan.ok) announce(plan.reason);
    else announce(`“${kgrab.label}” para linha ${plan.rect.y + 1}, coluna ${plan.rect.x + 1}.` + (plan.displaced.length ? ` Troca com ${joinNames(plan.displaced.map(d => d.label))}.` : ''));
}

/** Solta a tecla pega onde a pré-visualização mostra. Recusa: avisa e continua pegando. */
function dropKeyGrab() {
    if (!kgrab) return null;
    const p = editingProfile();
    if (keyGrabStale(p)) { abortStaleKeyGrab(); return null; } // em `from` pode estar outra tecla
    const { from, cell, label } = kgrab;
    const plan = planMove(p, from, cell, { snap: false });
    if (plan.kind === 'refuse') {
        kgrab.plan = plan;
        showDropPreview(plan);
        toast(plan.reason, { type: 'warning', duration: 5000 });
        announce(plan.reason);
        return plan;
    }
    endKeyGrab();
    if (!plan.ok) {
        announce(`“${label}” ficou no lugar.`);
        focusKeyNode(from);
        return plan;
    }
    const done = moveKey(from, cell, { snap: false });
    if (done && done.ok) {
        focusKeyNode(done.to);
        announce(`“${label}” foi para a linha ${done.rect.y + 1}, coluna ${done.rect.x + 1}.`);
    } else if (done && done.kind === 'refuse') announce(done.reason);
    return done;
}

/**
 * Cancela o modo de pegar: nada muda e a seleção fica. O foco volta à tecla, a menos de refocus: false (o foco já
 * saiu da grade, ou a grade vai ser refeita e o devolve pela posição). message troca o anúncio padrão.
 */
function cancelKeyGrab({ refocus = true, message = null } = {}) {
    if (!kgrab) return;
    const { from, label } = kgrab;
    endKeyGrab();
    announce(message || `Movimento cancelado. “${label}” ficou no lugar.`);
    if (refocus) focusKeyNode(from);
}

/** O perfil em edição não é mais o da hora de pegar, ou o arranjo dele mudou (outra janela gravou, recarga). */
function keyGrabStale(p = editingProfile()) {
    return !!kgrab && (!p || p.id !== kgrab.profileId || layoutSignature(p) !== kgrab.layout);
}

/** Cancela o modo de pegar porque o arranjo mudou por baixo: nada é movido e a grade é refeita com o arranjo novo. */
function abortStaleKeyGrab() {
    if (!kgrab) return;
    gridRenderPending = true;
    cancelKeyGrab({ refocus: false, message: `Movimento cancelado: o perfil mudou enquanto “${kgrab.label}” estava pega.` });
}

/** Sai do modo de pegar (sem anunciar) e faz a reconstrução da grade que ficou pendente durante ele. */
function endKeyGrab() {
    if (!kgrab) return;
    const el = deviceGrid.querySelector(`.mkey[data-index="${kgrab.from}"]`);
    if (el) el.classList.remove('is-dragging');
    clearDropPreview();
    kgrab = null;
    if (gridRenderPending) renderGrid();
}

/**
 * Grava o tamanho `want` ({cols, rows}) da tecla `index`, só nas dimensões `dims`; a outra fica com o valor guardado.
 * Encolher é sempre aceito; crescer confere as células novas com o tamanho desenhado da dimensão que não mudou.
 * Devolve { ok, problem } (problem = spanProblem de quem impede, ou null).
 */
function setKeySpan(index, want, dims, { undo: record = true } = {}) {
    const p = editingProfile();
    if (!isEditable(p)) return { ok: false, problem: null };
    const k = keyRef(index);
    if (!k) return { ok: false, problem: null };
    const stored = storedSpan(k);
    if (dims.some(d => want[d] > stored[d])) {
        const drawn = spanOf(k, p);
        const askCols = dims.includes('cols') ? want.cols : drawn.cols, askRows = dims.includes('rows') ? want.rows : drawn.rows;
        const problem = spanProblem(k, askCols, askRows, p, index);
        if (problem) {
            // Recusado só por ocupantes: o inspetor oferece "Tirar … da face e crescer" (nada sai sem o clique)
            state.grow = blockersFor(index, askCols, askRows, p).length ? { profileId: p.id, index, cols: askCols, rows: askRows } : null;
            renderInspector();
            return { ok: false, problem };
        }
    }
    state.grow = null;
    const pushed = record && pushUndo(p.id);
    delete k.tall; // o formato antigo vira rowSpan explícito, com o mesmo tamanho
    const cols = dims.includes('cols') ? want.cols : stored.cols;
    const rows = dims.includes('rows') ? want.rows : stored.rows;
    if (cols > 1) k.colSpan = cols; else delete k.colSpan;
    if (rows > 1) k.rowSpan = rows; else delete k.rowSpan;
    if (pushed) dropUndoIfUnchanged(p.id);
    touchKey(index);
    renderGrid();
    renderInspector();
    return { ok: true, problem: null };
}

/** Shift + setas: direita e baixo crescem, esquerda e cima encolhem (o canto de cima à esquerda fica). */
function resizeKeyBy(index, dCols, dRows) {
    const p = editingProfile();
    if (!isEditable(p)) { announce(PROFILE_READONLY_MSG); return { ok: false, problem: null }; }
    const k = keyRef(index);
    if (!k) return { ok: false, problem: null };
    const s = storedSpan(k);
    const want = { cols: s.cols + dCols, rows: s.rows + dRows };
    if (want.cols < 1 || want.rows < 1 || (want.cols === s.cols && want.rows === s.rows)) return { ok: false, problem: null };
    const r = setKeySpan(index, want, dCols ? ['cols'] : ['rows']);
    if (r.ok) {
        focusKeyNode(index);
        announce(`“${keyLabel(keyRef(index))}”: ${want.cols} × ${want.rows}.`);
    } else if (r.problem) {
        toast(r.problem.message, { type: 'warning' });
        announce(r.problem.message);
    }
    return r;
}

const GRID_ARROWS = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };

deviceGrid.addEventListener('keydown', (e) => {
    if (pdrag) return; // durante o arrasto, Esc só cancela o arrasto (onPointerDragKey)
    const p = editingProfile();
    if (!p) return;
    const arrow = GRID_ARROWS[e.key];
    if (kgrab) {
        // Modo de pegar: setas (com ou sem Shift) andam o destino; Espaço/Enter solta; Esc e Tab cancelam
        if (arrow) { e.preventDefault(); moveKeyGrab(arrow[0], arrow[1]); }
        else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); dropKeyGrab(); }
        else if (e.key === 'Escape') { e.preventDefault(); cancelKeyGrab(); }
        else if (e.key === 'Tab') cancelKeyGrab(); // o Tab segue para o próximo controle
        return;
    }
    if (arrow && e.shiftKey) {
        e.preventDefault();
        if (state.selected !== null) resizeKeyBy(state.selected, arrow[0], arrow[1]);
        return;
    }
    switch (e.key) {
        case 'ArrowRight': case 'ArrowLeft': case 'ArrowDown': case 'ArrowUp': case 'Home': case 'End': {
            e.preventDefault();
            const cur = gridCursor(e, p);
            const next = cur === null ? null : neighborKey(cur, e.key, p);
            if (next !== null) selectKey(next);
            return;
        }
        case 'Delete': case 'Backspace':
            if (state.selected !== null) { e.preventDefault(); clearKey(state.selected); }
            return;
        case 'F2':
            if (state.selected !== null) { e.preventDefault(); $('f-title').focus(); }
            return;
        case ' ': {
            e.preventDefault(); // Espaço nunca rola a página daqui
            const cur = gridCursor(e, p);
            if (cur !== null) beginKeyGrab(cur);
            return;
        }
        case 'Enter': {
            const cur = gridCursor(e, p);
            if (cur === null) return;
            e.preventDefault();
            if (state.armed) { assignAction(cur, state.armed); disarm(); return; }
            if (!beginKeyGrab(cur)) { if (state.selected !== cur) selectKey(cur); $('f-title').focus(); }
            return;
        }
        case 'Escape':
            e.preventDefault();
            if (state.armed) disarm(); else { state.selected = null; renderGrid(); renderInspector(); deviceGrid.querySelector('.mkey') && deviceGrid.querySelector('.mkey').focus(); }
            return;
        default: return;
    }
});

// Sair da grade no modo de pegar cancela o movimento (com ele ativo a grade não é refeita), sem puxar o foco de volta.
// Foco: só quando vai para outro controle (relatedTarget nulo = a janela perdeu o foco, e o modo continua na volta).
deviceGrid.addEventListener('focusout', (e) => {
    if (kgrab && e.relatedTarget && !deviceGrid.contains(e.relatedTarget)) cancelKeyGrab({ refocus: false });
});
// Ponteiro: em qualquer lugar fora de uma tecla da grade (inspetor, seletores, HUD, vão entre as teclas). Na tecla,
// o clique, o botão direito, o X e o arrasto dela já cancelam e decidem o foco.
document.addEventListener('pointerdown', (e) => {
    if (!kgrab) return;
    const key = e.target && typeof e.target.closest === 'function' ? e.target.closest('.mkey') : null;
    if (key && deviceGrid.contains(key)) return;
    cancelKeyGrab({ refocus: false });
}, true);

// --------------------------------------------------------------------------
// Fora da face: a prateleira de quem saiu da grade para outra tecla crescer
// "Tirar X da face e crescer" (inspetor) move as teclas que impedem o tamanho pedido para doc.fora, e elas voltam arrastando
// (ou pelo teclado) para uma célula livre, com o mesmo tamanho. Nada vai para a prateleira sem esse clique. doc.fora é um campo
// opcional e aditivo do documento: Array<tecla sem index>, até SHELF_LIMIT itens (a V1 ignora).
// --------------------------------------------------------------------------
const SHELF_LIMIT = 40;
const shelfEl = $('shelf');
const shelfList = $('shelf-list');

/** Os itens da prateleira do documento (só objetos; qualquer outra coisa que o servidor guarde em fora não conta). */
function foraOf(p) {
    return p && Array.isArray(p.fora) ? p.fora.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : [];
}

/** É o mesmo item? Compara pelo conteúdo: a recarga do perfil troca o objeto por outro igual, e o gesto que pegou o antigo continua valendo. */
function sameShelfItem(a, b) {
    return !!a && !!b && stableJson(a) === stableJson(b);
}

/** A tecla como vai para a prateleira: inteira, com tamanho e uid, sem index e sem estado vivo. */
function shelfCopy(k) {
    const copy = { ...k };
    delete copy.index;
    delete copy.active;
    return copy;
}

/** O pedido de tamanho (state.grow) ainda recusado só por ocupantes, ou null: { index, cols, rows, blockers, names }. */
function growOffer() {
    const g = state.grow;
    const p = editingProfile();
    if (!g || !p || !isEditable(p) || g.profileId !== p.id || g.index !== state.selected) return null;
    const k = (p.keys || []).find((x) => x && x.index === g.index);
    if (!k || isEmptyKey(k)) return null;
    const s = storedSpan(k);
    if (g.cols <= s.cols && g.rows <= s.rows) return null; // já tem esse tamanho
    const blockers = blockersFor(g.index, g.cols, g.rows, p);
    if (!blockers.length) return null;
    const names = blockers.map((i) => keyLabel((p.keys || []).find((x) => x && x.index === i) || { index: i }));
    return { index: g.index, cols: g.cols, rows: g.rows, blockers, names };
}

/** Pedido de crescer uma célula na dimensão `dim` ('cols' ou 'rows') da tecla selecionada, se só ocupantes o recusam; mostra o oferecimento sem refazer o inspetor (o seletor aberto não pode ser trocado por baixo do dedo). */
function seedGrowRequest(dim) {
    const p = editingProfile();
    const index = state.selected;
    if (!isEditable(p) || index === null) return;
    const k = (p.keys || []).find((x) => x && x.index === index);
    if (!k || isEmptyKey(k)) return;
    const stored = storedSpan(k), drawn = spanOf(k, p);
    const ask = { cols: dim === 'cols' ? stored.cols + 1 : drawn.cols, rows: dim === 'rows' ? stored.rows + 1 : drawn.rows };
    state.grow = blockersFor(index, ask.cols, ask.rows, p).length ? { profileId: p.id, index, cols: ask.cols, rows: ask.rows } : null; // o oferecimento é o do último seletor tocado
    renderGrowOffer();
}

function renderGrowOffer() {
    const offer = growOffer();
    if (!offer) state.grow = null;
    setHidden($('grow-offer'), !offer);
    if (!offer) return;
    const btn = $('btn-grow-offer');
    btn.textContent = `Tirar ${joinNames(offer.names)} da face e crescer`;
    $('grow-offer-note').textContent = `Cresce para ${offer.cols} × ${offer.rows}; ${offer.names.length > 1 ? 'elas vão' : 'ela vai'} para Fora da face e ${offer.names.length > 1 ? 'voltam' : 'volta'} arrastando.`;
}

/**
 * Tira as teclas que impedem a tecla `index` de ter o tamanho cols x rows (blockersFor) da grade, põe-nas em doc.fora (a mais
 * nova na frente) e aplica o tamanho. Só é chamada pelo clique em "Tirar … da face e crescer". Prateleira cheia: recusa.
 */
function takeOutAndGrow(index, cols, rows) {
    const p = editingProfile();
    if (!isEditable(p)) return { ok: false };
    const k = keyRef(index);
    if (!k) return { ok: false };
    const blockers = blockersFor(index, cols, rows, p);
    if (!blockers.length) return { ok: false, blockers };
    const fora = foraOf(p);
    const names = blockers.map((i) => keyLabel(p.keys[i]));
    if (fora.length + blockers.length > SHELF_LIMIT) {
        toast(`A prateleira “Fora da face” está cheia (${SHELF_LIMIT} itens). Devolva alguma tecla à grade antes de tirar ${joinNames(names)}.`, { type: 'warning', duration: 6000 });
        return { ok: false, full: true, blockers };
    }
    const keysBefore = p.keys.slice(), foraBefore = p.fora;
    const before = undoSnapshot(p); // um passo só para tirar e crescer: o crescer (setKeySpan) não guarda o dele
    const out = blockers.map((i) => shelfCopy(p.keys[i]));
    for (const i of blockers) p.keys[i] = { index: i, title: '' };
    p.fora = out.concat(fora);
    const r = setKeySpan(index, { cols, rows }, ['cols', 'rows'], { undo: false });
    if (!r.ok) { // o plano acabou de dizer que cabia: se não coube, nada fica pela metade
        p.keys = keysBefore;
        p.fora = foraBefore;
        renderGrid();
        renderInspector();
        return { ok: false, blockers };
    }
    if (p.id === state.current) for (const i of blockers) delete state.liveKeys[i];
    recordUndo(p.id, before);
    markDirty();
    const message = `${joinNames(names)} ${names.length > 1 ? 'foram' : 'foi'} para Fora da face.`;
    announce(message);
    toast(message, { type: 'success', duration: 6000, action: { label: 'Desfazer', run: () => undoStep(p.id, before) } });
    return { ok: true, blockers };
}
$('grow-offer').addEventListener('click', () => {
    const offer = growOffer();
    if (offer) takeOutAndGrow(offer.index, offer.cols, offer.rows);
});

/**
 * Plano para soltar o item da prateleira com o canto de cima à esquerda na célula `cell` (encosta para dentro da grade). Só
 * cabe em células livres: nada é trocado nem tirado do lugar (a tecla da prateleira não tem origem na grade, então o planRect,
 * que troca blocos, não se aplica). Devolve { ok, kind: 'move'|'refuse', to, rect, reason, blockers } no formato do showDropPreview.
 */
function planShelfDrop(p, item, cell) {
    const none = { from: null, to: null, rect: null, displaced: [], moves: [], reason: '', blockers: [] };
    if (!p || !item || !Number.isInteger(cell) || cell < 0 || cell >= p.rows * p.cols) return { ...none, ok: false, kind: 'refuse', reason: 'Essa posição não existe neste perfil.' };
    const s = storedSpan(item);
    const label = keyLabel(item);
    if (s.cols > p.cols || s.rows > p.rows) {
        const rect = { x: 0, y: 0, w: Math.min(s.cols, p.cols), h: Math.min(s.rows, p.rows) };
        return { ...none, ok: false, kind: 'refuse', to: 0, rect, reason: `Não cabe nesta grade: “${label}” tem ${s.cols} × ${s.rows} e a grade tem ${p.cols} × ${p.rows}. Aumente a grade ou escolha outro perfil.` };
    }
    const x = clamp(cell % p.cols, 0, p.cols - s.cols), y = clamp(Math.floor(cell / p.cols), 0, p.rows - s.rows);
    const rect = { x, y, w: s.cols, h: s.rows };
    const base = { ...none, to: y * p.cols + x, rect };
    const hit = gridModel(p).blocks.find((b) => rectHits(b, rect));
    if (hit) return { ...base, ok: false, kind: 'refuse', reason: `Não cabe aqui: ${blockNoun(hit)} está no caminho.`, blockers: [hit.index] };
    return { ...base, ok: true, kind: 'move' };
}

/** A primeira célula (em ordem de leitura) onde o item cabe sem tocar em ninguém, ou -1. */
function firstFreeCellFor(p, item) {
    const s = storedSpan(item);
    const blocks = gridModel(p).blocks;
    for (let c = 0; c < p.rows * p.cols; c++) {
        const x = c % p.cols, y = Math.floor(c / p.cols);
        if (x + s.cols > p.cols || y + s.rows > p.rows) continue;
        const rect = { x, y, w: s.cols, h: s.rows };
        if (!blocks.some((b) => rectHits(b, rect))) return c;
    }
    return -1;
}

/**
 * Devolve o item `i` da prateleira à grade, com o mesmo tamanho, na célula `cell` (planShelfDrop). Recusa: avisa o motivo e o item
 * fica na prateleira. `item` (o que foi pego) garante que o documento não mudou por baixo do gesto: vale o conteúdo, não o objeto
 * (a recarga do perfil troca o objeto); se o item mudou ou saiu, nada é movido e o aviso diz isso.
 */
function dropFromShelf(i, cell, { item = null } = {}) {
    const p = editingProfile();
    if (!isEditable(p)) return { ok: false, kind: 'noop' };
    const fora = foraOf(p);
    const it = Number.isInteger(i) ? fora[i] : null;
    if (item && !sameShelfItem(it, item)) {
        const message = `Nada foi movido: “${keyLabel(item)}” mudou na prateleira enquanto você o arrastava.`;
        toast(message, { type: 'warning', duration: 5000 });
        announce(message);
        return { ok: false, kind: 'noop', stale: true };
    }
    if (!it) return { ok: false, kind: 'noop' };
    const plan = planShelfDrop(p, it, cell);
    if (!plan.ok) {
        toast(plan.reason, { type: 'warning', duration: 5000 });
        return plan;
    }
    pushUndo(p.id);
    normalizeKeys(p);
    p.keys[plan.to] = { ...it, index: plan.to };
    p.fora = fora.filter((_, j) => j !== i);
    if (p.id === state.current) delete state.liveKeys[plan.to];
    markDirty();
    announce(`“${keyLabel(it)}” foi para a linha ${plan.rect.y + 1}, coluna ${plan.rect.x + 1}.`);
    renderGrid();
    renderInspector();
    focusKeyNode(plan.to);
    return plan;
}

function buildShelfItem(item, i, editable) {
    const label = keyLabel(item);
    const s = storedSpan(item);
    const node = buildKeyNode({ ...item, index: 0 });
    for (const n of Array.from(node.querySelectorAll('.mkey-num'))) n.remove();
    for (const attr of ['role', 'aria-label', 'tabindex']) node.removeAttribute(attr);
    node.setAttribute('aria-hidden', 'true');
    if (s.cols > 1 || s.rows > 1) node.classList.add('is-span');
    const hint = editable ? 'Enter pega; as setas escolhem a célula; Enter solta.' : 'Perfil embutido: só leitura.';
    const el = h('div', {
        class: 'shelf-item' + (editable ? ' is-movable' : ''),
        role: 'button', tabindex: '0',
        'aria-label': `Fora da face: “${label}”, ${s.cols} × ${s.rows}. ${hint}`,
        dataset: { fora: String(i), cols: String(s.cols), rows: String(s.rows) }
    }, node);
    el.style.width = `calc(var(--key-size) * ${s.cols} + var(--key-gap) * ${s.cols - 1})`;
    el.style.height = `calc(var(--key-size) * ${s.rows} + var(--key-gap) * ${s.rows - 1})`;
    if (editable) el.addEventListener('pointerdown', (e) => beginPointerDrag(e, el, { type: 'shelf', from: i, item, label, iconUrl: item.icon || null }));
    return el;
}

/** Desenha a prateleira do documento em edição (escondida quando vazia). Só refaz o que mudou, e não no meio de um gesto. */
function renderShelf() {
    const p = editingProfile();
    const fora = foraOf(p);
    const editable = isEditable(p);
    const derived = isDerivedCanvas(); // a prateleira é do arranjo salvo: numa classe derivada não há célula para onde voltar
    const sig = stableJson({ id: p ? p.id : null, editable, fora, derived });
    if (sig === lastShelfSig && !shelfRenderPending) return;
    if (pdrag || sgrab) { shelfRenderPending = true; return; } // destruiria a origem do gesto
    shelfRenderPending = false;
    lastShelfSig = sig;
    const active = document.activeElement;
    const focusedNode = active && active !== document.body && shelfEl.contains(active) && typeof active.closest === 'function' ? active.closest('.shelf-item') : null;
    const focusIndex = focusedNode ? Number(focusedNode.dataset.fora) : null;
    shelfList.textContent = '';
    setHidden(shelfEl, !fora.length || derived);
    $('shelf-count').textContent = fora.length ? String(fora.length) : '';
    fora.forEach((item, i) => shelfList.appendChild(buildShelfItem(item, i, editable)));
    if (focusIndex !== null && !Number.isNaN(focusIndex)) {
        const el = shelfList.querySelector(`.shelf-item[data-fora="${Math.min(focusIndex, fora.length - 1)}"]`);
        if (el) el.focus({ preventScroll: true });
    }
}

// Teclado: Enter ou Espaço pega o item, as setas escolhem a célula (com a mesma pré-visualização do arrasto), Enter solta, Esc e Tab
// cancelam. Pegar, mover, soltar e cancelar são anunciados em #grid-live.
function beginShelfGrab(i) {
    const p = editingProfile();
    if (!isEditable(p)) { announce(PROFILE_READONLY_MSG); return false; }
    const item = foraOf(p)[i];
    if (!item) return false;
    if (kgrab) cancelKeyGrab({ refocus: false });
    const start = firstFreeCellFor(p, item);
    sgrab = { from: i, item, cell: start >= 0 ? start : 0, label: keyLabel(item), profileId: p.id };
    showDropPreview(planShelfDrop(p, item, sgrab.cell));
    announce(`“${sgrab.label}” pega. Setas escolhem a célula; Enter solta; Esc cancela.`);
    return true;
}

/** O perfil em edição não é mais o da hora de pegar, ou o item já não é o mesmo (outra janela gravou, recarga). */
function shelfGrabStale(p = editingProfile()) {
    return !!sgrab && (!p || p.id !== sgrab.profileId || !sameShelfItem(foraOf(p)[sgrab.from], sgrab.item));
}

function moveShelfGrab(dx, dy) {
    if (!sgrab) return;
    const p = editingProfile();
    if (shelfGrabStale(p)) { cancelShelfGrab({ refocus: false, message: `Movimento cancelado: o perfil mudou enquanto “${sgrab.label}” estava pega.` }); return; }
    const s = storedSpan(sgrab.item);
    const x = clamp(sgrab.cell % p.cols + dx, 0, Math.max(0, p.cols - s.cols));
    const y = clamp(Math.floor(sgrab.cell / p.cols) + dy, 0, Math.max(0, p.rows - s.rows));
    sgrab.cell = y * p.cols + x;
    const plan = planShelfDrop(p, sgrab.item, sgrab.cell);
    showDropPreview(plan);
    announce(plan.ok ? `“${sgrab.label}” para linha ${y + 1}, coluna ${x + 1}.` : plan.reason);
}

/** Solta o item pego onde a pré-visualização mostra. Recusa: avisa e continua pegando. */
function dropShelfGrab() {
    if (!sgrab) return null;
    const p = editingProfile();
    if (shelfGrabStale(p)) { cancelShelfGrab({ refocus: false, message: `Movimento cancelado: o perfil mudou enquanto “${sgrab.label}” estava pega.` }); return null; }
    const { from, item, cell } = sgrab;
    const plan = planShelfDrop(p, item, cell);
    if (!plan.ok) {
        showDropPreview(plan);
        toast(plan.reason, { type: 'warning', duration: 5000 });
        announce(plan.reason);
        return plan;
    }
    endShelfGrab();
    return dropFromShelf(from, cell, { item });
}

function cancelShelfGrab({ refocus = true, message = null } = {}) {
    if (!sgrab) return;
    const { from, label } = sgrab;
    endShelfGrab();
    announce(message || `Movimento cancelado. “${label}” ficou na prateleira.`);
    if (refocus) {
        const el = shelfList.querySelector(`.shelf-item[data-fora="${from}"]`);
        if (el) el.focus({ preventScroll: true });
    }
}

/** Sai do modo de pegar (sem anunciar) e faz as reconstruções que ficaram pendentes durante ele. */
function endShelfGrab() {
    if (!sgrab) return;
    clearDropPreview();
    sgrab = null;
    if (gridRenderPending) renderGrid();
    if (shelfRenderPending) renderShelf();
}

shelfEl.addEventListener('keydown', (e) => {
    const node = e.target && typeof e.target.closest === 'function' ? e.target.closest('.shelf-item') : null;
    if (!node) return;
    const i = Number(node.dataset.fora);
    if (sgrab) {
        const arrow = GRID_ARROWS[e.key];
        if (arrow) { e.preventDefault(); moveShelfGrab(arrow[0], arrow[1]); }
        else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); dropShelfGrab(); }
        else if (e.key === 'Escape') { e.preventDefault(); cancelShelfGrab(); }
        else if (e.key === 'Tab') cancelShelfGrab({ refocus: false }); // o Tab segue para o próximo controle
        return;
    }
    const items = Array.from(shelfList.querySelectorAll('.shelf-item'));
    const at = items.indexOf(node);
    const go = (n) => { if (items[n]) items[n].focus({ preventScroll: true }); };
    switch (e.key) {
        case 'Enter': case ' ': e.preventDefault(); beginShelfGrab(i); return;
        case 'ArrowRight': case 'ArrowDown': e.preventDefault(); go(Math.min(at + 1, items.length - 1)); return;
        case 'ArrowLeft': case 'ArrowUp': e.preventDefault(); go(Math.max(at - 1, 0)); return;
        case 'Home': e.preventDefault(); go(0); return;
        case 'End': e.preventDefault(); go(items.length - 1); return;
        default: return;
    }
});
// Sair da prateleira no modo de pegar cancela o movimento, sem puxar o foco de volta (relatedTarget nulo = a janela perdeu o foco)
shelfEl.addEventListener('focusout', (e) => {
    if (sgrab && e.relatedTarget && !shelfEl.contains(e.relatedTarget)) cancelShelfGrab({ refocus: false });
});
document.addEventListener('pointerdown', (e) => {
    if (!sgrab) return;
    const inShelf = e.target && typeof e.target.closest === 'function' && e.target.closest('#shelf');
    if (!inShelf) cancelShelfGrab({ refocus: false });
}, true);

// --------------------------------------------------------------------------
// Inspetor
// --------------------------------------------------------------------------
const inspectorEmpty = $('inspector-empty');
const inspectorForm = $('inspector-form');
const readonlyBanner = $('readonly-banner');
const fTitle = $('f-title');
const fBadge = $('f-badge');
const fBg = $('f-bg');
const fBorder = $('f-border');
const fBadgeColor = $('f-badge-color');
const fTitleColor = $('f-title-color');
const fSwitchTarget = $('f-switch-target');
const fSpotifyUri = $('f-spotify-uri');
const fVolApp = $('f-vol-app');
const fVolStep = $('f-vol-step');
let inspectorSyncing = false;

function setColorInput(input, value, fallback) {
    input.value = value || fallback;
    input.classList.toggle('is-unset', !value);
}

let inspectorCollapsed = false;

let lastInspectorSig = null;

/** O que muda o formulário do inspetor (o estado vivo só muda a prévia). */
function inspectorSignature() {
    const p = editingProfile();
    const base = { id: p ? p.id : null, editable: isEditable(p), selected: state.selected, collapsed: inspectorCollapsed, cls: canvasClass(), wide: isWideFace(p) };
    if (!p || state.selected === null) return stableJson(base);
    const def = (p.keys || []).find(k => k && k.index === state.selected) || { index: state.selected, title: '' };
    return stableJson({ ...base, rows: p.rows, cols: p.cols, current: state.current, def, grow: state.grow, list: state.list.map(x => [x.id, x.name, !!x.hidden]) });
}

/** Só a prévia da tecla no inspetor (estado vivo novo), sem refazer o formulário nem os seletores. */
function renderInspectorPreview() {
    if (!editingProfile() || state.selected === null) return;
    const preview = $('insp-preview');
    preview.textContent = '';
    preview.appendChild(buildKeyNode(displayKey(state.selected), { preview: true }));
}

/**
 * Onde a mudança de tamanho e de lugar vale. O arranjo salvo é o do tablet deitado: o que o inspetor muda numa face vale para ele e as outras
 * telas acompanham. O perfil numa classe derivada só é visto (o tamanho se muda no tablet deitado).
 */
function sizeWhereText(classe, kind, wide) {
    if (wide) return 'Na variante larga o tamanho e o lugar só se vêem. Mude-os numa tela com menos de 1100 px de largura útil.';
    if (!classe || classe === DECK_CLASS || kind === 'face') return 'Vale para o arranjo salvo (tablet deitado). Nas outras telas a tecla acompanha.';
    return 'O tamanho se muda no tablet deitado.';
}

function renderInspector() {
    lastInspectorSig = inspectorSignature();
    const p = editingProfile();
    const editable = isEditable(p);
    setHidden(readonlyBanner, !p || editable);
    // Painel recolhido pelo X: some até a próxima tecla ser selecionada
    setHidden($('inspector'), inspectorCollapsed && state.selected === null);
    setHidden($('btn-close-inspector'), state.selected === null);
    $('inspector').classList.toggle('is-empty', state.selected === null); // na folha (abaixo de 1100 px) sem tecla não há o que mostrar
    syncSheetOpen();
    if (!p || state.selected === null) {
        state.grow = null;
        setHidden($('grow-offer'), true);
        setHidden(inspectorEmpty, false);
        setHidden(inspectorForm, true);
        if (openPopover && openPopover.pop === iconPop) closePopover();
        return;
    }
    setHidden(inspectorEmpty, true);
    setHidden(inspectorForm, false);
    inspectorForm.classList.toggle('is-readonly', !editable);
    for (const el of inspectorForm.querySelectorAll('input, select, button')) {
        if (el.id === 'btn-test-key') continue;
        el.disabled = !editable;
    }

    const k = displayKey(state.selected);
    const def = keyRef(state.selected) || k;
    inspectorSyncing = true;
    $('insp-index').textContent = `Tecla ${state.selected + 1} · linha ${Math.floor(state.selected / p.cols) + 1}, coluna ${(state.selected % p.cols) + 1}`;
    renderInspectorPreview();

    if (document.activeElement !== fTitle) fTitle.value = def.title || '';
    if (document.activeElement !== fBadge) fBadge.value = def.badge || '';
    setColorInput(fBg, def.bgColor, '#15171E');
    setColorInput(fBorder, def.borderColor, '#262A36');
    setColorInput(fBadgeColor, def.badgeColor, '#4F8CFF');
    setColorInput(fTitleColor, def.titleColor, '#E6E8EF');

    // Ícone
    const thumb = $('f-icon-thumb');
    thumb.textContent = '';
    if (def.icon) {
        thumb.appendChild(iconImg(def.icon));
        const name = Object.keys(state.icons).find(n => state.icons[n] === def.icon);
        $('f-icon-name').textContent = name || (/^\/media\//.test(def.icon) ? `Imagem própria (${def.icon.split('.').pop().toUpperCase()})` : 'Ícone personalizado');
    } else {
        thumb.appendChild(svgIcon('i-image'));
        $('f-icon-name').textContent = 'Sem ícone';
    }
    // Tamanho do ícone (não vale para imagem cheia de plugin nem para telemetria)
    const scaleRow = $('icon-scale-row');
    const showScale = !!def.icon && !def.imageFill && !isStatKey(def);
    setHidden(scaleRow, !showScale);
    // Imagem ocupando a tecla inteira (teclas de plugin já vêm assim; o usuário decide para as demais)
    const showFill = !!def.icon && !isStatKey(def) && !(def.actionId || '').startsWith('plugin:');
    setHidden($('icon-fill-row'), !showFill);
    if (showFill) $('f-icon-fill').checked = !!def.imageFill;
    if (showScale) {
        const pct = Math.round((Number(def.iconScale) || 1) * 100);
        $('f-icon-scale').value = String(Math.min(200, Math.max(50, pct)));
        $('f-icon-scale-out').textContent = `${pct}%`;
    }

    // Ação
    const a = describeAction(def.actionId);
    const box = $('action-box');
    const boxIcon = $('action-box-icon');
    boxIcon.textContent = '';
    box.classList.toggle('has-action', !!a);
    if (a) {
        boxIcon.appendChild(actionIconUrl(a) ? iconImg(actionIconUrl(a)) : svgIcon('i-bolt'));
        $('action-box-name').textContent = a.label;
        $('action-box-group').textContent = a.groupLabel + (a.kind === 'indicator' ? ' · indicador' : a.kind === 'slider' ? ' · fader' : '') + (a.hint ? ` · ${a.hint}` : '');
        setHidden($('btn-remove-action'), false);
    } else {
        boxIcon.appendChild(svgIcon('i-bolt'));
        $('action-box-name').textContent = 'Nenhuma ação';
        $('action-box-group').textContent = 'Arraste uma ação da biblioteca, ou toque numa ação e depois nesta tecla.';
        setHidden($('btn-remove-action'), true);
    }

    // Parâmetros
    const isSwitch = !!(def.actionId && def.actionId.startsWith('switch:'));
    const isSlider = !!(def.actionId && def.actionId.startsWith('vol_slider:'));
    const stepMatch = def.actionId ? /^vol_step:([^:]+):([+-]\d+)$/.exec(def.actionId) : null;
    const isSpotifyUri = !!(def.actionId && def.actionId.startsWith('spotify:play:'));
    setHidden($('param-switch'), !isSwitch);
    setHidden($('param-spotify'), !isSpotifyUri);
    if (isSpotifyUri) {
        const uri = def.actionId.slice('spotify:play:'.length);
        const t = /^spotify:([a-z]+):([A-Za-z0-9]+)$/.exec(uri);
        fSpotifyUri.value = t ? `https://open.spotify.com/${t[1]}/${t[2]}` : uri;
        $('spotify-uri-hint').textContent = uri ? '' : 'Cole o link (botão Compartilhar → Copiar link, no Spotify).';
    }
    setHidden($('param-app'), !(isSlider || stepMatch));
    setHidden($('param-step'), !stepMatch);
    // Orientação do fader (o bloco Spotify "controles + volume" é sempre deitado)
    setHidden($('param-slider-dir'), !isSlider);
    if (isSlider) $('f-slider-dir').value = def.sliderDir === 'h' ? 'h' : 'v';
    // Telemetria: fonte, gráfico e destaque
    const statId = def.actionId || '';
    const hasChart = /^stats:(cpu|cpu_temp|gpu|gpu_temp|net|disk)$/.test(statId);
    const hasSwap = /^stats:(cpu|cpu_temp|gpu|gpu_temp|vram|ram|ram_free)$/.test(statId);
    const showStat = isStatKey(def) && def.statMode !== 'media' && !/^(spotify|player):/.test(statId);
    setHidden($('param-stat'), !showStat);
    if (showStat) {
        const fontPct = Math.round((statFontScale(def) - 1) * 100);
        $('f-stat-font').value = String(fontPct);
        $('f-stat-font-out').textContent = `${fontPct > 0 ? '+' : ''}${fontPct}%`;
        setHidden($('f-stat-chart'), !hasChart);
        $('f-stat-chart').value = ['line', 'bars', 'none'].includes(def.statChart) ? def.statChart : 'area';
        setHidden($('stat-swap-row'), !hasSwap);
        $('f-stat-swap').checked = !!def.statSwap;
    }
    // Tamanho da tecla (colunas x linhas): cada seletor mostra o valor GUARDADO e grava só a sua dimensão
    const spanNow = spanOf(def);
    const stored = storedSpan(def);
    const maxSp = maxSpanAt(def.index);
    setHidden($('param-span'), isEmptyKey(def));
    setHidden($('grp-size'), isEmptyKey(def));
    const wide = isWideFace(p); // a larga é do motor: o tamanho da base não a muda
    const viewOnly = wide || (docKindOf(p) === 'profile' && isDerivedCanvas()); // o perfil numa classe derivada só é visto
    $('size-where').textContent = sizeWhereText(canvasClass(), docKindOf(p), wide);
    renderGrowOffer();
    if (!isEmptyKey(def)) {
        // O motivo de cada opção desativada fica no title dela (o manage-reorder confere) e também em texto, no #span-hint
        const reasons = [];
        const fill = (sel, current, max, isCols) => {
            sel.textContent = '';
            for (let n = 1; n <= max; n++) {
                // Encolher é sempre aceito; crescer é conferido com o tamanho desenhado da outra dimensão
                const problem = n <= current ? null : spanProblem(def, isCols ? n : spanNow.cols, isCols ? spanNow.rows : n);
                if (problem && reasons.indexOf(problem.message) < 0) reasons.push(problem.message);
                sel.appendChild(h('option', { value: String(n), text: String(n), disabled: problem ? true : null, title: problem ? problem.message : '' }));
            }
            if (current > max) sel.appendChild(h('option', { value: String(current), text: `${current} (passa da borda)`, title: 'O perfil já estava assim: escolha um valor menor para caber na grade.' }));
            sel.value = String(current);
        };
        fill($('f-col-span'), stored.cols, maxSp.cols, true);
        fill($('f-row-span'), stored.rows, maxSp.rows, false);
        const occupies = (spanNow.cols > 1 || spanNow.rows > 1) ? `Ocupa ${spanNow.cols * spanNow.rows} blocos.` : '';
        $('span-hint').textContent = [occupies].concat(reasons.slice(0, 2)).filter(Boolean).join(' ');
        if (viewOnly) { $('f-col-span').disabled = true; $('f-row-span').disabled = true; }
    }
    if (isSwitch) {
        fSwitchTarget.textContent = '';
        for (const item of state.list) fSwitchTarget.appendChild(h('option', { value: item.id, text: item.name || item.id }));
        const target = def.actionId.slice('switch:'.length);
        if (![...fSwitchTarget.options].some(o => o.value === target)) fSwitchTarget.appendChild(h('option', { value: target, text: `${target} (não encontrado)` }));
        fSwitchTarget.value = target;
    }
    if (isSlider || stepMatch) {
        fVolApp.textContent = '';
        for (const [app, label] of volumeApps()) fVolApp.appendChild(h('option', { value: app, text: label }));
        const app = isSlider ? def.actionId.slice('vol_slider:'.length) : stepMatch[1];
        if (![...fVolApp.options].some(o => o.value === app)) fVolApp.appendChild(h('option', { value: app, text: app }));
        fVolApp.value = app;
        if (stepMatch) {
            if (![...fVolStep.options].some(o => o.value === stepMatch[2])) fVolStep.appendChild(h('option', { value: stepMatch[2], text: `${stepMatch[2]}%` }));
            fVolStep.value = stepMatch[2];
        }
    }
    $('btn-test-key').disabled = isEmptyKey(def);
    inspectorSyncing = false;

    // Property Inspector do plugin
    const isPlugin = !!(def.actionId && def.actionId.startsWith('plugin:'));
    setHidden($('param-plugin'), !isPlugin);
    if (isPlugin) schedulePropertyInspector(p.id, def.index, def.actionId);
    else unloadPropertyInspector();
}

// --------------------------------------------------------------------------
// Property Inspector (página HTML do plugin, protocolo Elgato via WebSocket local)
// --------------------------------------------------------------------------
let piLoadedKey = null;
let piTimer = null;

function unloadPropertyInspector() {
    piLoadedKey = null;
    $('pi-frame-wrap').textContent = '';
    setHidden($('pi-note'), true);
}

function schedulePropertyInspector(profileId, index, actionId, force = false) {
    const key = `${profileId}|${index}|${actionId}`;
    if (!force && piLoadedKey === key) return;
    piLoadedKey = key;
    if (piTimer) clearTimeout(piTimer);
    piTimer = setTimeout(() => loadPropertyInspector(profileId, index, key), 150);
}

async function loadPropertyInspector(profileId, index, key) {
    const wrap = $('pi-frame-wrap');
    const note = $('pi-note');
    wrap.textContent = '';
    setHidden(note, true);
    $('pi-plugin-name').textContent = '';
    // O socket do Elgato escuta em 127.0.0.1 e as rotas de plugin são do PC: um aparelho (mesmo o PC aberto pelo IP da LAN) não carrega a página
    if (!state.session.trusted) {
        note.textContent = 'Os ajustes deste plugin abrem só no computador.';
        setHidden(note, false);
        return;
    }
    await flushAutosave(); // a instância só existe depois que a tecla está salva
    if (piLoadedKey !== key) return;
    const res = await apiFetch(`/api/plugins/pi?profile=${encodeURIComponent(profileId)}&index=${index}`);
    if (piLoadedKey !== key) return;
    const d = res.data || {};
    if (!res.ok || d.error) {
        note.textContent = d.none ? 'Esta ação não tem configurações.' : (d.error || 'Não foi possível abrir a configuração do plugin.');
        setHidden(note, false);
        return;
    }
    $('pi-plugin-name').textContent = d.pluginName || '';
    if (!d.running) {
        note.textContent = 'O plugin não está rodando: a página abre, mas as alterações só chegam quando ele voltar.';
        setHidden(note, false);
    }
    const iframe = h('iframe', { src: d.url, title: `Configuração do plugin ${d.pluginName || ''}`, sandbox: 'allow-scripts allow-same-origin allow-forms allow-popups' });
    iframe.addEventListener('load', () => {
        // O host chama connectElgatoStreamDeckSocket(port, uuid, registerEvent, info, actionInfo) na página
        let tries = 0;
        const attempt = () => {
            if (piLoadedKey !== key) return;
            let fn = null;
            try { fn = iframe.contentWindow && iframe.contentWindow.connectElgatoStreamDeckSocket; } catch (e) { fn = null; }
            if (typeof fn === 'function') {
                try { fn(String(d.port), d.uuid, d.registerEvent, JSON.stringify(d.info), JSON.stringify(d.actionInfo)); }
                catch (e) { note.textContent = `Erro ao iniciar a configuração: ${e.message}`; setHidden(note, false); }
                return;
            }
            if (++tries < 40) setTimeout(attempt, 100);
            else { note.textContent = 'A página do plugin não expôs connectElgatoStreamDeckSocket.'; setHidden(note, false); }
        };
        attempt();
    });
    wrap.appendChild(iframe);
}

$('pi-reload').addEventListener('click', () => {
    const p = editingProfile();
    const def = state.selected !== null ? displayKey(state.selected) : null;
    if (p && def && def.actionId && def.actionId.startsWith('plugin:')) schedulePropertyInspector(p.id, def.index, def.actionId, true);
});

// --------------------------------------------------------------------------
// Plugins do Stream Deck (modal)
// --------------------------------------------------------------------------
const pluginsModal = $('plugins-modal');
let pluginsFocusReturn = null;
let pluginRemoveArmed = null;
let pluginLogFor = null;

async function reloadCatalog() {
    const res = await apiFetch('/api/actions');
    if (res.ok && res.data) { state.catalog = res.data; buildActionIndex(); renderActions(); }
}

function openPlugins() {
    pluginsFocusReturn = document.activeElement;
    pluginsModal.classList.add('active');
    pluginsModal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    $('plugins-status').textContent = '';
    renderPlugins();
    $('plugin-url').focus();
}

function closePlugins() {
    pluginsModal.classList.remove('active');
    pluginsModal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    pluginRemoveArmed = null;
    if (pluginsFocusReturn && pluginsFocusReturn.focus) pluginsFocusReturn.focus();
}

const PLUGIN_STATUS_LABEL = { running: 'rodando', starting: 'iniciando', restarting: 'reiniciando', stopped: 'parado', failed: 'falhou', unsupported: 'incompatível' };

async function renderPlugins() {
    const list = $('plugin-list');
    const res = await apiFetch('/api/plugins');
    list.textContent = '';
    pruneInfo();
    if (!res.ok || !res.data) { list.appendChild(h('div', { class: 'plugins-empty', text: 'Não foi possível listar os plugins.' })); return; }
    const plugins = res.data.plugins || [];
    $('plugins-status').textContent = `${plugins.length} instalado(s) · pasta ${res.data.dir || ''} · Node ${res.data.node || ''}`;
    if (!plugins.length) {
        list.appendChild(h('div', { class: 'plugins-empty', text: 'Nenhum plugin instalado. Envie um arquivo .streamDeckPlugin acima.' }));
        setHidden($('plugin-log'), true);
        return;
    }
    for (const p of plugins) {
        const status = h('span', { class: 'plugin-status', 'data-s': p.status, text: PLUGIN_STATUS_LABEL[p.status] || p.status });
        const row = h('div', { class: 'plugin-row', dataset: { uuid: p.uuid } },
            h('span', { class: 'plugin-icon' }, p.icon ? h('img', { src: p.icon, alt: '' }) : svgIcon('i-puzzle')),
            h('div', {},
                h('div', { class: 'plugin-name' }, h('span', { text: p.name }), status, p.reason ? infoButton(p.reason) : null),
                h('div', { class: 'plugin-meta', text: `v${p.version} · ${p.author}${p.category ? ' · ' + p.category : ''} · ${p.actions.length} ação(ões)${p.reason ? ' · ' + p.reason : ''}` })
            ),
            h('div', { class: 'plugin-actions' },
                h('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Log', onclick: () => showPluginLog(p.uuid, p.name) }),
                p.supported ? h('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Reiniciar', onclick: async () => { await apiJson(`/api/plugins/${encodeURIComponent(p.uuid)}/restart`, 'POST', {}); toast(`Reiniciando ${p.name}…`, { type: 'info' }); setTimeout(renderPlugins, 1200); } }) : null,
                h('button', { type: 'button', class: 'btn btn-danger btn-sm', text: pluginRemoveArmed === p.uuid ? 'Confirmar remoção' : 'Remover', onclick: async () => {
                    if (pluginRemoveArmed !== p.uuid) { pluginRemoveArmed = p.uuid; renderPlugins(); return; }
                    pluginRemoveArmed = null;
                    const r = await apiFetch(`/api/plugins/${encodeURIComponent(p.uuid)}`, { method: 'DELETE' });
                    if (!r.ok) { toast((r.data && r.data.error) || 'Não foi possível remover.', { type: 'error' }); return; }
                    toast(`Plugin ${p.name} removido. Teclas que o usavam ficam sem ação.`, { type: 'success' });
                    if (pluginLogFor === p.uuid) { pluginLogFor = null; setHidden($('plugin-log'), true); }
                    renderPlugins(); reloadCatalog();
                } })
            )
        );
        list.appendChild(row);
    }
    if (pluginLogFor) showPluginLog(pluginLogFor, null, true);
}

async function showPluginLog(uuid, name, silent = false) {
    const res = await apiFetch(`/api/plugins/${encodeURIComponent(uuid)}/log`);
    const pre = $('plugin-log');
    if (!res.ok || !res.data) { if (!silent) toast('Log indisponível.', { type: 'error' }); return; }
    pluginLogFor = uuid;
    pre.textContent = (name ? `# ${name}\n` : '') + ((res.data.log || []).join('\n') || '(vazio)');
    setHidden(pre, false);
    pre.scrollTop = pre.scrollHeight;
}

async function installPluginFile(file) {
    if (!file) return;
    $('plugins-status').textContent = `Enviando ${file.name}…`;
    const res = await apiFetch('/api/plugins/install', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file });
    afterPluginInstall(res);
}

async function installPluginUrl(url) {
    if (!url) return;
    $('plugins-status').textContent = 'Baixando…';
    const res = await apiJson('/api/plugins/install-url', 'POST', { url });
    afterPluginInstall(res);
}

function afterPluginInstall(res) {
    const d = res.data || {};
    if (!res.ok || !d.success) {
        $('plugins-status').textContent = '';
        toast(d.error || 'Falha ao instalar o plugin.', { type: 'error', duration: 6000 });
        return;
    }
    const p = d.plugin || {};
    toast(p.supported ? `Plugin ${p.name} v${p.version} instalado.` : `Plugin ${p.name} instalado, mas ${p.reason || 'não é compatível'}.`, { type: p.supported ? 'success' : 'warning', duration: 6000 });
    $('plugin-url').value = '';
    renderPlugins();
    reloadCatalog();
}

$('sb-plugins').addEventListener('click', openPlugins);
$('btn-close-plugins').addEventListener('click', closePlugins);
$('btn-plugins-done').addEventListener('click', closePlugins);
$('btn-plugins-reload').addEventListener('click', async () => { await apiJson('/api/plugins/reload', 'POST', {}); renderPlugins(); reloadCatalog(); });
$('btn-plugin-url').addEventListener('click', () => installPluginUrl($('plugin-url').value.trim()));
$('plugin-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); installPluginUrl($('plugin-url').value.trim()); } });
$('plugin-file').addEventListener('change', (e) => { installPluginFile(e.target.files && e.target.files[0]); e.target.value = ''; });
pluginsModal.addEventListener('click', (e) => { if (e.target === pluginsModal) closePlugins(); });
const pluginDrop = $('plugin-drop');
pluginDrop.addEventListener('dragover', (e) => { e.preventDefault(); pluginDrop.classList.add('is-drop'); });
pluginDrop.addEventListener('dragleave', () => pluginDrop.classList.remove('is-drop'));
pluginDrop.addEventListener('drop', (e) => { e.preventDefault(); pluginDrop.classList.remove('is-drop'); installPluginFile(e.dataTransfer.files && e.dataTransfer.files[0]); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pluginsModal.classList.contains('active')) closePlugins(); });

let pluginsChangedTimer = null;

$('f-icon-scale').addEventListener('input', () => {
    const pct = parseInt($('f-icon-scale').value, 10) || 100;
    $('f-icon-scale-out').textContent = `${pct}%`;
    editSelected((k) => { if (pct === 100) delete k.iconScale; else k.iconScale = pct / 100; }, 'iconScale');
});
function closeInspector() {
    inspectorCollapsed = true;
    state.selected = null;
    if (openPopover && openPopover.pop === iconPop) closePopover();
    renderGrid();
    renderInspector();
    const first = deviceGrid.querySelector('.mkey');
    if (first) first.focus({ preventScroll: true });
}
$('btn-close-inspector').addEventListener('click', closeInspector);

/** field: o campo de uma digitação ou arrasto contínuo (título, cor, escala): os eventos seguidos dele ficam num passo do Desfazer. */
function editSelected(mutator, field = null) {
    if (inspectorSyncing) return;
    const p = editingProfile();
    if (!isEditable(p) || state.selected === null) return;
    const k = keyRef(state.selected);
    if (!k) return;
    const pushed = pushUndo(p.id, { merge: field });
    mutator(k);
    if (pushed) dropUndoIfUnchanged(p.id);
    touchKey(state.selected);
    renderGrid();
    renderInspector();
}

fTitle.addEventListener('input', () => editSelected(k => { k.title = fTitle.value; }, 'title'));
fBadge.addEventListener('input', () => editSelected(k => { if (fBadge.value) k.badge = fBadge.value; else delete k.badge; }, 'badge'));
fBg.addEventListener('input', () => editSelected(k => { k.bgColor = fBg.value; }, 'bgColor'));
fBorder.addEventListener('input', () => editSelected(k => { k.borderColor = fBorder.value; }, 'borderColor'));
fBadgeColor.addEventListener('input', () => editSelected(k => { k.badgeColor = fBadgeColor.value; }, 'badgeColor'));
fTitleColor.addEventListener('input', () => editSelected(k => { k.titleColor = fTitleColor.value; }, 'titleColor'));
$('f-bg-clear').addEventListener('click', () => editSelected(k => { delete k.bgColor; }));
$('f-border-clear').addEventListener('click', () => editSelected(k => { delete k.borderColor; }));
$('f-badge-color-clear').addEventListener('click', () => editSelected(k => { delete k.badgeColor; }));
$('f-title-color-clear').addEventListener('click', () => editSelected(k => { delete k.titleColor; }));
$('btn-remove-action').addEventListener('click', () => editSelected(k => { delete k.actionId; delete k.isSlider; delete k.sliderApp; delete k.sliderValue; delete k.imageFill; delete k.settings; }));
/**
 * Grava o tamanho escolhido no inspetor. `dim` ('cols' ou 'rows') é o seletor que mudou: só essa dimensão é
 * gravada e a outra fica com o valor guardado. Sem `dim`, grava cada seletor que difere do valor guardado.
 * Encolher é sempre aceito; crescer só se as células novas estiverem livres (senão avisa e o seletor volta).
 */
function applySpanFromInspector(dim) {
    if (inspectorSyncing || !isEditable(editingProfile())) return;
    const k = state.selected !== null ? keyRef(state.selected) : null;
    if (!k) return;
    const stored = storedSpan(k);
    const want = { cols: parseInt($('f-col-span').value, 10) || 1, rows: parseInt($('f-row-span').value, 10) || 1 };
    const dims = dim === 'cols' || dim === 'rows' ? [dim] : ['cols', 'rows'].filter(d => want[d] !== stored[d]);
    if (!dims.length) return;
    const r = setKeySpan(state.selected, want, dims);
    if (!r.ok && r.problem) {
        toast(r.problem.message, { type: 'warning' });
        renderInspector(); // o seletor volta ao valor guardado
    }
}
$('f-slider-dir').addEventListener('change', () => {
    const horizontal = $('f-slider-dir').value === 'h';
    editSelected(k => { if (horizontal) { k.sliderDir = 'h'; delete k.tall; } else delete k.sliderDir; });
});
$('f-stat-font').addEventListener('input', () => {
    const pct = parseInt($('f-stat-font').value, 10) || 0;
    $('f-stat-font-out').textContent = `${pct > 0 ? '+' : ''}${pct}%`;
    editSelected(k => { if (pct === 0) delete k.statFont; else k.statFont = Math.round((1 + pct / 100) * 100) / 100; }, 'statFont');
});
$('f-stat-chart').addEventListener('change', () => { const v = $('f-stat-chart').value; editSelected(k => { if (v === 'line' || v === 'bars' || v === 'none') k.statChart = v; else delete k.statChart; }); });
$('f-stat-swap').addEventListener('change', () => { const on = $('f-stat-swap').checked; editSelected(k => { if (on) k.statSwap = true; else delete k.statSwap; }); });
$('f-col-span').addEventListener('change', () => applySpanFromInspector('cols'));
$('f-row-span').addEventListener('change', () => applySpanFromInspector('rows'));
// Uma <option> desativada não dispara `change`: quem toca no seletor para crescer a tecla e só encontra o tamanho recusado por
// teclas no caminho vê, logo abaixo, "Tirar … da face e crescer" (o pedido é o próximo tamanho; nada sai sem o clique nele)
$('f-col-span').addEventListener('pointerdown', () => seedGrowRequest('cols'));
$('f-row-span').addEventListener('pointerdown', () => seedGrowRequest('rows'));
$('btn-clear-key').addEventListener('click', () => { if (state.selected !== null) clearKey(state.selected); });

fSwitchTarget.addEventListener('change', () => editSelected(k => { k.actionId = `switch:${fSwitchTarget.value}`; }));
fSpotifyUri.addEventListener('change', async () => {
    const raw = fSpotifyUri.value.trim();
    const hint = $('spotify-uri-hint');
    if (!raw) { editSelected(k => { k.actionId = 'spotify:play:'; }); return; }
    hint.textContent = 'Consultando o Spotify…';
    const r = await apiFetch(`/api/spotify/resolve?url=${encodeURIComponent(raw)}`);
    if (!r.ok || !r.data || !r.data.uri) {
        hint.textContent = (r.data && r.data.error) || 'Link não reconhecido.';
        return;
    }
    const info = r.data;
    const prevAuto = state.selected !== null ? (keyRef(state.selected) || {}).spotifyAutoTitle : null;
    editSelected(k => {
        k.actionId = `spotify:play:${info.uri}`;
        if (info.title && (!k.title || k.title === 'Tocar playlist / álbum' || k.title === prevAuto)) { k.title = info.title; k.spotifyAutoTitle = info.title; }
        if (info.thumbnail) { k.icon = info.thumbnail; k.imageFill = true; }
    });
    hint.textContent = info.title ? `${info.type}: ${info.title}` : '';
});
fVolApp.addEventListener('change', () => editSelected(k => {
    if (k.actionId && k.actionId.startsWith('vol_slider:')) { k.actionId = `vol_slider:${fVolApp.value}`; k.sliderApp = fVolApp.value; k.isSlider = true; }
    else { const m = /^vol_step:[^:]+:([+-]\d+)$/.exec(k.actionId || ''); k.actionId = `vol_step:${fVolApp.value}:${m ? m[1] : '+5'}`; }
}));
fVolStep.addEventListener('change', () => editSelected(k => {
    const m = /^vol_step:([^:]+):/.exec(k.actionId || '');
    k.actionId = `vol_step:${m ? m[1] : fVolApp.value || 'master'}:${fVolStep.value}`;
}));

// Testar tecla (keyDown/keyUp no perfil em edição)
$('btn-test-key').addEventListener('click', () => {
    const p = editingProfile();
    if (!p || state.selected === null) return;
    const idx = state.selected;
    if (!wsSend({ event: 'keyDown', keyIndex: idx, profile: p.id })) { toast('Sem conexão com o servidor.', { type: 'error' }); return; }
    const el = deviceGrid.querySelector(`.mkey[data-index="${idx}"]`);
    if (el) el.classList.add('is-testing');
    setTimeout(() => {
        wsSend({ event: 'keyUp', keyIndex: idx, profile: p.id });
        if (el) el.classList.remove('is-testing');
    }, 140);
    toast(`Tecla ${idx + 1} acionada.`, { type: 'info', duration: 1500 });
});

// Popover de ícones ---------------------------------------------------------
const iconPop = $('icon-pop');
const iconBtn = $('f-icon-btn');
const iconGrid = $('icon-grid');
const iconSearch = $('icon-search');

function renderIconGrid() {
    const q = iconSearch.value.trim().toLowerCase();
    const def = state.selected !== null ? keyRef(state.selected) : null;
    iconGrid.textContent = '';
    for (const [name, url] of Object.entries(state.icons)) {
        if (q && !name.toLowerCase().includes(q)) continue;
        iconGrid.appendChild(h('button', {
            type: 'button', class: 'icon-cell', role: 'option', title: name, 'aria-label': name,
            'aria-selected': def && def.icon === url ? 'true' : 'false',
            onclick: () => { editSelected(k => { k.icon = url; }); closePopover(); iconBtn.focus(); }
        }, iconImg(url)));
    }
}

iconBtn.addEventListener('click', () => {
    if (togglePopover(iconPop, iconBtn)) {
        iconSearch.value = '';
        renderIconGrid();
        // Alinha o popover ao botão, sem sair da tela
        const insp = $('inspector').getBoundingClientRect();
        const b = iconBtn.getBoundingClientRect();
        const width = Math.min(420, window.innerWidth - 32);
        const left = clamp(b.left - insp.left, 8, Math.max(8, insp.width - width - 8));
        iconPop.style.left = `${left}px`;
        iconSearch.focus();
    }
});
iconSearch.addEventListener('input', renderIconGrid);
$('icon-none').addEventListener('click', () => { editSelected(k => { delete k.icon; }); closePopover(); iconBtn.focus(); });
$('icon-upload').addEventListener('click', () => $('icon-file').click());
$('icon-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const target = state.selected;
    toast(`Enviando ${file.name}…`);
    const res = await apiFetch('/api/media', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file });
    if (!res.ok || !res.data || !res.data.url) { toast((res.data && res.data.error) || 'Não foi possível enviar a imagem', { type: 'error' }); return; }
    if (state.selected !== target) return;   // a seleção mudou durante o envio
    // Imagem própria entra ocupando a tecla inteira (GIF animado, foto); dá para desligar no interruptor
    editSelected(k => { k.icon = res.data.url; k.imageFill = true; delete k.iconScale; if (k.title === undefined) k.title = ''; });
    closePopover(); iconBtn.focus();
});
$('f-icon-fill').addEventListener('change', () => {
    const on = $('f-icon-fill').checked;
    editSelected(k => { if (on) { k.imageFill = true; delete k.iconScale; } else delete k.imageFill; });
});
iconPop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePopover(); iconBtn.focus(); } });

// --------------------------------------------------------------------------
// Renderização geral
// --------------------------------------------------------------------------
/**
 * Abaixo de 1100 px o inspetor e a biblioteca são folhas por cima do palco; com uma delas aberta o palco ganha um vão embaixo
 * (body.sheet-open, no CSS) e o aparelho se refaz na parte que sobra, para a tecla em edição não ficar atrás da folha.
 */
function syncSheetOpen() {
    const library = $('actions-panel').classList.contains('is-open');
    document.body.classList.toggle('sheet-open', library || state.selected !== null);
}

/** A dica sob o palco: do documento (face ou perfil), de poder ou não editar e da tela do canvas (nas classes derivadas o arranjo é do motor). */
function stageHintText(p) {
    const isFace = docKindOf(p) === 'face';
    if (isWideFace(p)) return 'Esta tela usa a variante larga da face (uma coluna a mais), que só se vê aqui. Para mudar o arranjo, escolha em “Ver a face em” uma tela com menos de 1100 px de largura útil. Clique num bloco para editar o conteúdo dele.';
    if (isDerivedCanvas()) {
        if (isFace && canAdjust(p, canvasClass())) return 'Nesta tela a face se arranja sozinha (automático) a partir do arranjo salvo. Arraste um bloco para mudar de lugar, ou a alça do canto para mudar o tamanho: o ajuste vale só nesta tela e o tablet deitado não muda. Pelo teclado: setas movem o bloco e Shift + setas mudam o tamanho. Clique num bloco para editar o conteúdo dele.';
        return isFace
            ? 'Nesta tela a face se arranja sozinha a partir do arranjo salvo (tablet deitado). Clique num bloco para editar o conteúdo dele; para mudar o arranjo, volte ao tablet deitado.'
            : 'Nesta tela o perfil só é visto. Clique num bloco para editar a tecla; para mudar de lugar ou de tamanho, volte ao tablet deitado.';
    }
    if (isFace) return 'Face: arraste uma ação da biblioteca (botão Adicionar) para uma célula, ou arraste um bloco para mudar de lugar. Cada bloco guarda o seu tamanho; as outras telas se arranjam a partir deste arranjo. Pelo teclado: setas andam entre os blocos, Espaço pega e solta, Shift + setas mudam o tamanho.';
    return isEditable(p)
        ? 'Arraste uma ação da biblioteca (botão Adicionar) para uma tecla, ou arraste uma tecla para mudar de lugar. Clique numa tecla para editá-la; clique com o botão direito ou pressione Delete para limpar. Pelo teclado: setas andam entre as teclas, Espaço pega e solta, Shift + setas mudam o tamanho, F2 edita o título.'
        : 'Perfil embutido: você pode ver e testar as teclas, mas para alterar use “Duplicar para editar”.';
}
function renderStageHint() {
    $('stage-hint').textContent = stageHintText(editingProfile());
}

/** O documento aparece na página que o aparelho anunciou (a face dele, ou o perfil)? */
function docOnDevice(live, p) {
    const page = live && live.pagina;
    if (!page || !p) return false;
    return docKindOf(p) === 'face' ? page.tipo === 'face' && page.id === faceShort(p.id) : page.tipo === 'perfil' && page.id === p.id;
}

/** O que a tela do canvas é, para a linha da barra: o aparelho ao vivo com este documento, o aparelho com outro, ou só um exemplo. */
function canvasScreenLine(p) {
    const s = state.canvas.screen;
    const here = state.devices.filter(d => sameScreen(deviceScreen(d), s));
    if (!here.length) return { live: false, text: `exemplo de ${s.w} × ${s.h}` };
    const on = here.filter(d => docOnDevice(d.live, p));
    if (on.length) return { live: true, text: ` ao vivo no ${joinPt(on.map(d => d.name || 'Aparelho'))}` };
    if (here.length === 1) {
        const now = deviceNowShowing(here[0].live);
        return { live: false, text: `${here[0].name || 'Aparelho'} usa esta tela${now ? `, com ${now}` : ''}` };
    }
    return { live: false, text: `${joinPt(here.map(d => d.name || 'Aparelho'))} usam esta tela` };
}

/** A linha de resumo da barra: grade, quantas teclas, de quem é, e quem está na tela que o canvas mostra. */
function renderStageSummary(p = editingProfile()) {
    const el = $('stage-summary');
    if (!el) return;
    el.textContent = '';
    if (!p) return;
    el.appendChild(document.createTextNode(profileSummary(p)));
    const line = canvasScreenLine(p);
    el.appendChild(document.createTextNode(' · '));
    if (line.live) el.appendChild(h('span', { class: 'tb-live-dot', text: '●' }));
    el.appendChild(document.createTextNode(line.text));
}

// --------------------------------------------------------------------------
// "Ver a face em": as cinco classes de tela, com os aparelhos em linha (pela tela medida) e uma tela de exemplo do motor por classe
// --------------------------------------------------------------------------
/** [{ classe, nome, screens: [{ kind: 'device'|'example', label, w, h, safe, deviceId? }] }]: aparelhos antes dos exemplos, sem repetir tela. */
function viewInOptions() {
    const L = window.MatDeckLayout;
    if (!L || !L.CLASSES || !L.simular) return [];
    const out = L.CLASSES.map(classe => ({ classe, nome: (L.NOMES && L.NOMES[classe]) || classe, screens: [] }));
    const at = (classe) => out.find(o => o.classe === classe);
    for (const d of state.devices) {
        const screen = deviceScreen(d);
        if (screen) at(screenClass(screen)).screens.push(screen);
    }
    const addExample = (label, aparelho, orient, modo) => {
        const sim = L.simular(aparelho, orient, modo);
        if (!sim) return;
        const screen = makeScreen('example', label, sim.w, sim.h, sim.safe);
        const group = at(screenClass(screen));
        if (group && !group.screens.some(x => sameScreen(x, screen))) group.screens.push(screen);
    };
    const name = (aparelho) => (L.SIMULACAO && L.SIMULACAO[aparelho] && L.SIMULACAO[aparelho].nome) || aparelho;
    for (const classe of L.CLASSES) {
        const ex = L.EXEMPLOS && L.EXEMPLOS[classe];
        if (ex) addExample(`Exemplo: ${name(ex[0])}`, ex[0], ex[1], ex[2]);
    }
    addExample(`Exemplo: ${name('ipadair')}, largo`, 'ipadair', 'paisagem', 'cheia');
    return out;
}

/** A etiqueta da classe no menu: o tablet deitado é o arranjo salvo; nas outras, "ajustado" se algum bloco da face tem ajuste dela, senão "automático". */
function viewInTag(classe, p) {
    if (classe === DECK_CLASS) return 'arranjo salvo';
    return p && docKindOf(p) === 'face' && adjustedUids(p, classe).length ? 'ajustado' : 'automático';
}

function renderViewInMenu() {
    const box = $('view-in-menu');
    const p = editingProfile();
    const cur = state.canvas.screen;
    box.textContent = '';
    for (const o of viewInOptions()) {
        const group = h('div', { class: 'vi-class', role: 'group', 'aria-label': o.nome, dataset: { classe: o.classe } },
            h('div', { class: 'vi-head' }, h('span', { class: 'vi-name', text: o.nome }), h('span', { class: 'vi-tag', text: viewInTag(o.classe, p) })));
        for (const screen of o.screens) {
            const on = screen.kind === cur.kind && (screen.kind === 'device' ? screen.deviceId === cur.deviceId : sameScreen(screen, cur));
            group.appendChild(h('button', {
                type: 'button', class: 'vi-screen', role: 'menuitemradio', 'aria-checked': on ? 'true' : 'false', dataset: { kind: screen.kind },
                onclick: () => { closePopover(); $('btn-view-in').focus(); setCanvasScreen(screen); }
            },
                h('span', { class: `vi-dot${screen.kind === 'device' ? ' is-live' : ''}`, 'aria-hidden': 'true' }),
                h('span', { class: 'vi-label', text: screen.label }),
                screen.kind === 'device' ? h('span', { class: 'sr-only', text: 'ao vivo' }) : null,
                h('span', { class: 'vi-size', text: `${screen.w} × ${screen.h}` })));
        }
        box.appendChild(group);
    }
}

/** O botão mostra a classe da tela do canvas; some sem documento (ou sem o motor). Com o menu aberto, ele se refaz. */
function renderViewInButton() {
    const btn = $('btn-view-in');
    if (!btn) return;
    const L = window.MatDeckLayout;
    const show = !!editingProfile() && !!(L && L.CLASSES && L.simular);
    setHidden(btn, !show);
    if (!show) return;
    $('view-in-state').textContent = deviceClassName(canvasClass());
    if (openPopover && openPopover.pop === $('view-in-menu')) renderViewInMenu();
}

$('btn-view-in').addEventListener('click', () => {
    renderViewInMenu();
    if (togglePopover($('view-in-menu'), $('btn-view-in'))) {
        const first = $('view-in-menu').querySelector('.vi-screen[aria-checked="true"]') || $('view-in-menu').querySelector('.vi-screen');
        if (first) first.focus();
    }
});
$('view-in-menu').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const list = Array.from($('view-in-menu').querySelectorAll('.vi-screen'));
    const at = list.indexOf(document.activeElement);
    if (!list.length) return;
    e.preventDefault();
    const next = e.key === 'ArrowDown' ? (at + 1) % list.length : (at <= 0 ? list.length - 1 : at - 1);
    list[next].focus();
});

/** Redesenha o palco; `quiet` (ecos do servidor, recargas): grade e inspetor só se o que mostram mudou. */
function renderAll({ quiet = false } = {}) {
    pruneInfo();
    const p = editingProfile();
    const isFace = docKindOf(p) === 'face';
    renderPickerButton();
    renderSidebar();
    $('stage-title').textContent = p ? (p.name || p.id) : '—';
    renderStageSummary(p);
    renderViewInButton();
    setHidden($('stage-active-pill'), !p || p.id !== state.current);
    setHidden($('stage-readonly'), !p || isEditable(p));
    // A face não tem HUD de hardware (o servidor o tira dela)
    setHidden($('hud-switch'), isFace);
    setHidden($('hud-info'), isFace);
    deviceGrid.setAttribute('aria-label', isFace ? 'Blocos da face' : 'Teclas do perfil');
    if (p) {
        selRows.value = String(p.rows);
        selCols.value = String(p.cols);
        chkHud.checked = p.showHardwareHud !== false;
    }
    const editable = isEditable(p);
    selRows.disabled = !editable;
    selCols.disabled = !editable;
    chkHud.disabled = !editable;
    if (!editable) setSaveState('readonly');
    else if (hasSaveConflict(p)) setSaveState('conflict');
    else if (state.saveState === 'readonly' || state.saveState === 'conflict') setSaveState('idle');
    syncUndoButton();
    renderStageHint();
    if (quiet) {
        syncGrid();
        if (inspectorSignature() !== lastInspectorSig) renderInspector();
    } else {
        renderGrid();
        renderInspector();
    }
    if (openPopover && openPopover.pop === profilePop) renderPickerList();
    syncLibraryMarks();
}

// --------------------------------------------------------------------------
// Status (chips, AUTO) e WebSocket
// --------------------------------------------------------------------------
const chipTips = new Map();

function setChip(id, stateName, tip) {
    const chip = $(id);
    chip.dataset.state = stateName;
    if (tip) chipTips.set(id, tip);
}

/** O detalhe de cada chip de estado, numa frase por integração (o texto do balão do botão de informação dos chips). */
function chipSummary() {
    const lines = ['chip-obs', 'chip-ts', 'chip-discord', 'chip-keys'].map(id => chipTips.get(id)).filter(Boolean);
    return lines.length ? lines.map(t => /[.!?]$/.test(t) ? t : `${t}.`).join(' ') : 'Estado das integrações ainda não lido.';
}
{
    const chipsInfo = infoButton(chipSummary);
    chipsInfo.classList.add('chips-info');
    $('chips-info-slot').appendChild(chipsInfo);
}

async function pollStatus() {
    const res = await apiFetch('/api/status');
    if (!res.ok || !res.data) return;
    const s = res.data;
    const integ = s.integrations || {};
    const caps = s.capabilities || {};
    setChip('chip-obs', integ.obs && integ.obs.connected ? 'on' : 'off', integ.obs && integ.obs.connected ? `OBS conectado (${integ.obs.scenes || 0} cenas)` : 'OBS desconectado');
    const ts = integ.teamspeak || {};
    setChip('chip-ts', ts.connected ? (ts.needsAuthorization ? 'warn' : 'on') : 'off',
        ts.connected ? (ts.needsAuthorization ? 'TeamSpeak: autorize o MatDeck em Remote Apps' : `TeamSpeak conectado${ts.nickname ? ' como ' + ts.nickname : ''}`) : 'TeamSpeak desconectado');
    const dc = integ.discord || {};
    const dcText = describeDiscord(dc);
    setChip('chip-discord', dc.authenticated ? 'on' : (dc.authorizing || (!dc.needsSetup && !dc.connected) || caps.ydotool || caps.xdotool ? 'warn' : 'off'), dcText);
    const dcStatus = $('discord-rpc-status');
    if (dcStatus) dcStatus.textContent = dcText;
    const mac = caps.platform === 'darwin';
    const keysOk = typeof caps.keysReady === 'boolean' ? caps.keysReady : !!(caps.ydotool || caps.kdotool || caps.xdotool);
    const keysTip = mac
        ? (keysOk ? 'Envio de teclas: MatDeck Helper (Acessibilidade concedida)' : (caps.helper ? 'Conceda Acessibilidade ao MatDeck Helper em Ajustes do Sistema › Privacidade e Segurança' : 'MatDeck Helper não está no ar'))
        : (keysOk ? `Envio de teclas: ${caps.ydotool ? 'ydotool' : caps.kdotool ? 'kdotool' : 'xdotool'}` : 'Nenhuma ferramenta de teclado disponível (ydotool/xdotool)');
    setChip('chip-keys', keysOk ? 'on' : 'off', keysTip);
    const trayEl = $('tray-status');
    if (trayEl) trayEl.textContent = describeTray(s.tray, s.platform);
    setAutoUI(!!s.autoDetect);
    if (s.profile && s.profile !== state.current) { state.current = s.profile; renderAll({ quiet: true }); }
}

function describeTray(tray, platform) {
    if (!tray) return '';
    const where = platform === 'darwin' ? 'Ícone na barra de menus' : 'Ícone da bandeja';
    if (!tray.enabled) return `${where}: desligado na configuração.`;
    if (tray.running) return platform === 'darwin' ? `${where}: ativo.` : `${where}: ativo. Se ele não aparecer, procure "MatDeck" nas configurações da bandeja do sistema (o KDE deixa ocultar ou desativar o ícone).`;
    if (tray.closed) return `${where}: fechado pelo menu dele; volta quando o servidor reiniciar.`;
    if (tray.error) return `${where} indisponível: ${tray.error}`;
    return `${where}: iniciando…`;
}

const btnServerRestart = $('btn-server-restart');
const btnServerStop = $('btn-server-stop');
let serverStopArmed = null;

btnServerRestart.addEventListener('click', async () => {
    btnServerRestart.disabled = true;
    const res = await apiJson('/api/restart', 'POST');
    btnServerRestart.disabled = false;
    if (!res.ok) { toast((res.data && res.data.error) || 'Não foi possível reiniciar o servidor.', { type: 'error' }); return; }
    toast('Reiniciando o servidor… os aparelhos reconectam sozinhos.');
});

btnServerStop.addEventListener('click', async () => {
    if (!serverStopArmed) {
        // Confirmação inline (sem confirm()): o segundo clique em até 4 s para o servidor
        btnServerStop.textContent = 'Clique de novo para parar';
        serverStopArmed = setTimeout(() => { serverStopArmed = null; btnServerStop.textContent = 'Parar servidor'; }, 4000);
        return;
    }
    clearTimeout(serverStopArmed);
    serverStopArmed = null;
    btnServerStop.textContent = 'Parar servidor';
    btnServerStop.disabled = true;
    const res = await apiJson('/api/shutdown', 'POST');
    btnServerStop.disabled = false;
    if (!res.ok) { toast((res.data && res.data.error) || 'Não foi possível parar o servidor.', { type: 'error' }); return; }
    toast('Servidor parado. Para subir de novo, abra o MatDeck pelo menu.', { duration: 8000 });
});

function describeDiscord(dc) {
    if (dc.authenticated) return `Discord conectado pela API${dc.user ? ' como ' + dc.user.username : ''}${dc.voice ? (dc.voice.mute ? ' · mic mudo' : ' · mic aberto') : ''}`;
    if (dc.needsSetup) return 'Discord: sem Client ID, controle por atalhos de teclado (foca a janela e envia o atalho)';
    if (dc.authorizing) return 'Discord: aceite a janela de autorização que abriu no Discord';
    if (dc.declined) return 'Discord: autorização recusada; clique em Autorizar para tentar de novo';
    if (!dc.connected) return `Discord: ${dc.error || 'aplicativo fechado'} (enquanto isso, atalhos de teclado)`;
    return `Discord: ${dc.error || 'autenticando…'}`;
}

$('btn-discord-authorize').addEventListener('click', async () => {
    const btn = $('btn-discord-authorize');
    btn.disabled = true;
    const res = await apiJson('/api/discord/authorize', 'POST');
    btn.disabled = false;
    if (!res.ok) { toast((res.data && res.data.error) || 'Não foi possível pedir a autorização', { type: 'error' }); return; }
    toast('Aceite a janela de autorização no Discord.');
    pollStatus();
});

function setAutoUI(active) {
    state.autoDetect = active;
    const btn = $('btn-auto');
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    $('btn-auto-state').textContent = active ? 'ON' : 'OFF';
}

$('btn-auto').addEventListener('click', async () => {
    const res = await apiJson('/api/autodetect', 'POST', { enabled: !state.autoDetect });
    if (res.ok && res.data) setAutoUI(!!res.data.enabled);
    else toast('Não foi possível alterar o modo AUTO.', { type: 'error' });
});

function setConn(stateName) {
    const el = $('conn-state');
    el.dataset.state = stateName;
    $('conn-text').textContent = { connected: 'Conectado', connecting: 'Conectando…', offline: 'Sem conexão' }[stateName];
}

let pageAnnounced = null; // 'face:<id>' que o servidor já sabe no soquete aberto; null = nenhuma face (o estado do soquete novo)
/** Diz ao servidor qual face o canvas mostra (pageVisible): a face à mostra é para quem ele manda o updateKey dela. Só fala quando muda. */
function announcePage() {
    const p = editingProfile();
    const face = p && docKindOf(p) === 'face' ? faceShort(p.id) : null;
    const want = face ? FACE_PREFIX + face : null;
    if (want === pageAnnounced) return;
    // Sem soquete aberto nada sai, e o onopen do próximo manda a página do canvas de qualquer jeito
    if (face) wsSend({ event: 'pageVisible', tipo: 'face', id: face });
    else wsSend({ event: 'pageVisible', tipo: 'perfil', id: p ? p.id : (state.current || 'default') });
    pageAnnounced = want;
}

function initWebSocket() {
    if (state.wsTimer) { clearTimeout(state.wsTimer); state.wsTimer = null; }
    const loc = window.location;
    const url = (loc.protocol === 'https:' ? 'wss://' : 'ws://') + loc.host + '/deck';
    setConn('connecting');
    let ws;
    try { ws = new WebSocket(url); } catch (e) { setConn('offline'); state.wsTimer = setTimeout(initWebSocket, 2500); return; }
    state.ws = ws;
    ws.onopen = () => {
        setConn('connected');
        // caps ['faces']: o servidor manda as faces e, da que o canvas mostra, o updateKey (o gerenciador não desenha pelo motor: sem 'layout')
        wsSend({ event: 'clientHello', device: 'Manage', caps: ['faces'], version: (document.querySelector('meta[name="matdeck-version"]') || {}).content || '', width: window.innerWidth, height: window.innerHeight });
        pageAnnounced = null; // o soquete novo não sabe em que página o canvas está
        announcePage();
        if (state.session.trusted) loadPending();
    };
    ws.onmessage = (ev) => {
        try { handleServerMessage(JSON.parse(ev.data)); } catch (e) { console.error('Erro ao ler WebSocket:', e); }
    };
    ws.onclose = (ev) => {
        setConn('offline');
        if (ev && ev.code === 4403) { warnManagerRevoked(); return; } // o dono tirou a permissão: reconectar só repetiria o 403
        if (!state.wsTimer) state.wsTimer = setTimeout(initWebSocket, 2500);
    };
    ws.onerror = () => { try { ws.close(); } catch (e) { /* ignore */ } };
}

let profilesReloadTimer = null;

async function handleServerMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.event) {
        case 'loadProfile': {
            // O tablet trocou de perfil (toque, auto-detect ou este painel): o dropdown acompanha
            const id = msg.id;
            if (!id) break;
            const prevLive = state.editingId === state.current ? state.liveKeys : {};
            state.current = id;
            state.liveKeys = {};
            if (Array.isArray(msg.keys)) {
                const def = profileOf(id);
                for (const k of msg.keys) {
                    if (!k || typeof k.index !== 'number') continue;
                    const base = def && def.keys ? def.keys.find(d => d && d.index === k.index) : null;
                    const overlay = {};
                    for (const f of LIVE_FIELDS) {
                        if (k[f] !== undefined && (!base || base[f] !== k[f])) overlay[f] = k[f];
                    }
                    if (Object.keys(overlay).length) state.liveKeys[k.index] = overlay;
                }
            }
            if (docKindOf(editingProfile()) === 'face') {
                // Quem edita uma face não é tirado dela quando o tablet troca de perfil: só o "ativo no tablet" acompanha
                renderAll({ quiet: true });
            } else if (state.profiles[id] && state.editingId !== id) await selectProfile(id, { switchTablet: false });
            else {
                // Eco do próprio salvamento ou do mesmo perfil: a grade só é refeita se mudou; o estado vivo, tecla a tecla
                renderAll({ quiet: true });
                if (state.editingId === id) {
                    const nowLive = state.liveKeys;
                    let liveChanged = false;
                    for (const i of new Set([...Object.keys(prevLive), ...Object.keys(nowLive)])) {
                        if (stableJson(prevLive[i] || {}) === stableJson(nowLive[i] || {})) continue;
                        liveChanged = true;
                        refreshKey(Number(i));
                        if (state.selected === Number(i)) renderInspectorPreview();
                    }
                    // O estado vivo não entra na assinatura do documento: o deck da prévia só o recebe se for mandado aqui (boot do WS, reconexão)
                    if (liveChanged) sendDocToDeck(true);
                }
            }
            break;
        }
        case 'loadFace': applyFaceLoad(msg); break;
        case 'updateKey': {
            const prof = msg.profile || state.current;
            // Face: só a que está no canvas (o servidor manda o da que o pageVisible pôs à mostra). A de outra é ignorada
            if (isFaceId(prof)) { if (prof === state.editingId) applyFaceKeyUpdate(msg); break; }
            // O deck da prévia desenha o perfil em edição: o estado vivo dele vai por inteiro, antes dos filtros do gerenciador
            if (prof === state.editingId && typeof msg.keyIndex === 'number' && msg.key) forwardToDeck(msg);
            if (prof !== state.current || typeof msg.keyIndex !== 'number' || !msg.key) break;
            const live = pickLive(msg.key);
            if (!Object.keys(live).length) break;
            state.liveKeys[msg.keyIndex] = { ...(state.liveKeys[msg.keyIndex] || {}), ...live };
            // Só o nó da tecla e a prévia do inspetor: reconstruir a grade tiraria o foco e cortaria o arrasto
            if (state.editingId === state.current) { refreshKey(msg.keyIndex); if (state.selected === msg.keyIndex) renderInspectorPreview(); }
            break;
        }
        case 'profileList': {
            if (!Array.isArray(msg.profiles)) break;
            // O evento vem filtrado (só visíveis): mantemos a lista completa via GET ?all=1
            const before = state.list.filter(p => !p.hidden).map(p => p.id).join(',');
            if (msg.current) state.current = msg.current;
            const after = msg.profiles.filter(p => p && p.id).map(p => p.id).join(',');
            // Presets alterados em outro cliente: recarrega (com debounce) sem perder o que está sendo editado
            if (profilesReloadTimer) clearTimeout(profilesReloadTimer);
            profilesReloadTimer = setTimeout(async () => {
                profilesReloadTimer = null;
                await loadProfiles();
                if (!profileOf(state.editingId)) await selectProfile(state.profiles[state.current] ? state.current : 'default', { switchTablet: false });
                else renderAll({ quiet: true });
            }, before === after ? 400 : 0);
            renderAll({ quiet: true });
            break;
        }
        case 'hardwareStats': forwardToDeck(msg); break;
        case 'autoDetectStatus': setAutoUI(!!msg.active); break;
        case 'pluginsChanged':
            if (pluginsChangedTimer) clearTimeout(pluginsChangedTimer);
            pluginsChangedTimer = setTimeout(() => { pluginsChangedTimer = null; reloadCatalog(); if (pluginsModal.classList.contains('active')) renderPlugins(); }, 500);
            break;
        case 'notify': showServerNotification(msg); break;
        case 'pairing': state.pending = Array.isArray(msg.pending) ? msg.pending : []; renderPairingCards(); break;
        case 'devices': state.devices = Array.isArray(msg.devices) ? msg.devices : []; renderDevices(); break;
        default: break;
    }
}

// --------------------------------------------------------------------------
// Dispositivos: pedidos de conexão (PIN) e aparelhos emparelhados
// Só este PC recebe esses eventos (o servidor filtra por conexão loopback)
// --------------------------------------------------------------------------
const pairingCards = $('pairing-cards');
let pairingTick = null;

function fmtAgo(ts) {
    const s = Math.max(0, Math.round((Date.now() - Number(ts || 0)) / 1000));
    if (!ts) return 'nunca';
    if (s < 60) return 'agora mesmo';
    if (s < 3600) return `há ${Math.round(s / 60)} min`;
    if (s < 86400) return `há ${Math.round(s / 3600)} h`;
    return `há ${Math.round(s / 86400)} d`;
}

function fmtCountdown(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function renderPairingCards() {
    pairingCards.textContent = '';
    for (const p of state.pending) {
        const digits = String(p.pin || '').split('');
        pairingCards.appendChild(h('div', { class: 'pairing-card', role: 'dialog', 'aria-label': `Pedido de conexão de ${p.name}` },
            h('div', { class: 'pairing-head' },
                h('span', { class: 'pairing-title', text: 'Um aparelho quer conectar' }),
                h('span', { class: 'pairing-meta', text: `${p.name} · ${p.ip}` })),
            h('div', { class: 'pairing-pin', 'aria-label': `PIN ${digits.join(' ')}` }, digits.map(d => h('span', { text: d }))),
            h('div', { class: 'pairing-foot' },
                h('span', { class: 'pairing-expires', dataset: { expires: String(p.expiresAt || 0) } }),
                h('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Recusar', onclick: () => refusePairing(p) }))));
    }
    tickPairing();
    if (state.pending.length && !pairingTick) pairingTick = setInterval(tickPairing, 1000);
    if (!state.pending.length && pairingTick) { clearInterval(pairingTick); pairingTick = null; }
}

function tickPairing() {
    for (const el of pairingCards.querySelectorAll('.pairing-expires')) {
        const left = Number(el.dataset.expires) - Date.now();
        el.textContent = left > 0 ? `Digite no aparelho · vence em ${fmtCountdown(left)}` : 'PIN vencido';
    }
}

async function refusePairing(p) {
    const res = await apiFetch(`/api/pair/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
    if (res.ok) toast(`Pedido de ${p.name} recusado. O aparelho fica bloqueado por 10 minutos.`, { type: 'info' });
    else toast('Não foi possível recusar o pedido.', { type: 'error' });
}

async function loadPending() {
    const res = await apiFetch('/api/pair/pending');
    if (res.ok && res.data) { state.pending = res.data.pending || []; renderPairingCards(); }
}

function renderDevices() {
    renderSidebarDevices();
    renderSidebarFaces();
    refreshCanvasScreen();
    const box = $('devices-list');
    if (!box) return;
    box.textContent = '';
    if (!state.devices.length) { box.appendChild(h('p', { class: 'settings-note', text: 'Nenhum aparelho emparelhado ainda. Abra o deck pela rede num tablet ou celular e digite o PIN que aparecer aqui.' })); return; }
    for (const d of state.devices) {
        box.appendChild(h('div', { class: 'device-row' },
            h('span', { class: `device-dot${d.online ? ' is-online' : ''}`, 'aria-hidden': 'true' }),
            h('div', { class: 'device-info' },
                h('span', { class: 'device-name', text: d.name || 'Dispositivo' }),
                h('span', { class: 'device-meta', text: `${d.ip || '?'} · ${d.online ? 'conectado agora' : 'visto ' + fmtAgo(d.lastSeenAt)}` })),
            state.session.trusted ? h('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Remover', onclick: () => removeDevice(d) }) : null));
    }
}

async function removeDevice(d) {
    const res = await apiFetch(`/api/devices/${encodeURIComponent(d.id)}`, { method: 'DELETE' });
    if (res.ok) toast(`${d.name || 'Aparelho'} removido. Ele vai pedir PIN na próxima conexão.`, { type: 'success' });
    else toast('Não foi possível remover o aparelho.', { type: 'error' });
}

async function loadDevices() {
    const res = await apiFetch('/api/devices');
    if (res.ok && res.data) { state.devices = res.data.devices || []; renderDevices(); }
}

// --------------------------------------------------------------------------
// Ajustes (modal portado do deck)
// --------------------------------------------------------------------------
const settingsModal = $('settings-modal');
const settingsForm = $('settings-form');
const settingsLoading = $('settings-loading');
const settingsSections = $('settings-sections');
const settingsError = $('settings-error');
const settingsStatus = $('settings-status');
const btnSaveSettings = $('btn-save-settings');
let loadedConfig = null;
let settingsCloseArmed = false;
let settingsFocusReturn = null;

function getPath(obj, path) { return path.split('.').reduce((o, k) => (o && o[k] !== undefined ? o[k] : undefined), obj); }
function setPath(obj, path, value) {
    const parts = path.split('.');
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) { if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {}; cur = cur[parts[i]]; }
    cur[parts[parts.length - 1]] = value;
}
function configFields() { return [...settingsForm.querySelectorAll('[data-path]')]; }
function readFieldValue(el) {
    if (el.type === 'checkbox') return el.checked;
    if (el.dataset.type === 'number') { const n = parseInt(el.value, 10); return Number.isNaN(n) ? null : n; }
    return el.value;
}
function writeFieldValue(el, value) {
    if (el.type === 'checkbox') { el.checked = !!value; return; }
    if (el.tagName === 'SELECT' && value !== undefined && value !== null && ![...el.options].some(o => o.value === String(value))) {
        el.appendChild(h('option', { value: String(value), text: `${value} (valor atual)` }));
    }
    el.value = value === undefined || value === null ? '' : String(value);
}
function computeConfigDiff() {
    const diff = {};
    let changed = false;
    for (const el of configFields()) {
        const path = el.dataset.path;
        const current = readFieldValue(el);
        const original = getPath(loadedConfig, path);
        const no = (original === undefined || original === null) ? (el.type === 'checkbox' ? false : '') : original;
        const nc = current === null ? '' : current;
        if (String(nc) !== String(no)) { setPath(diff, path, current); changed = true; }
    }
    return changed ? diff : null;
}
const CLAUDE_HOOK_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'Notification', 'SessionEnd'];
const shellQuote = (text) => `'${String(text).replace(/'/g, `'\\''`)}'`;
function claudeHookSnippet(hookPath, dir, defaultDir) {
    // Pasta das sessões diferente da padrão: o hook (que roda no Claude Code, sem a config do MatDeck) precisa saber qual é
    const env = dir && defaultDir && dir !== defaultDir ? `MATDECK_CLAUDE_STATE_DIR=${shellQuote(dir)} ` : '';
    const quoted = shellQuote(hookPath);
    const hooks = {};
    for (const ev of CLAUDE_HOOK_EVENTS) hooks[ev] = [{ hooks: [{ type: 'command', command: `${env}python3 -I ${quoted} ${ev}` }] }];
    return JSON.stringify({ hooks }, null, 2);
}
let claudeSnippetText = '';   // trecho real; vazio enquanto não há (o <pre> pode mostrar "Carregando…" ou um erro)
// Iniciar com o PC: a fonte da verdade é o .desktop de autostart no host; a caixa aplica na hora (fora do Salvar)
const autostartSection = document.getElementById('autostart-section');
const autostartCheck = document.getElementById('cfg-autostart');
const autostartStatus = document.getElementById('autostart-status');

function showAutostart(info, error) {
    if (!autostartSection || !autostartCheck || !autostartStatus) return;
    if (info && info.supported === false) { setHidden(autostartSection, true); return; }
    setHidden(autostartSection, !state.session.trusted);
    autostartCheck.disabled = false;
    if (error) { autostartStatus.textContent = error; autostartStatus.className = 'settings-note is-error'; return; }
    autostartCheck.checked = !!(info && info.enabled);
    autostartStatus.className = 'settings-note';
    autostartStatus.textContent = info && info.enabled ? `Ligado: ${info.file}` : 'Desligado: o MatDeck só abre quando você clicar nele.';
}

async function loadAutostart() {
    if (!autostartCheck) return;
    autostartCheck.disabled = true;
    const res = await apiFetch('/api/autostart');
    if (!res.ok || !res.data) { showAutostart(null, 'Não foi possível consultar o atalho de inicialização.'); return; }
    showAutostart(res.data);
}

if (autostartCheck) {
    autostartCheck.addEventListener('change', async () => {
        const enabled = autostartCheck.checked;
        autostartCheck.disabled = true;
        autostartStatus.textContent = enabled ? 'Criando o atalho…' : 'Removendo o atalho…';
        autostartStatus.className = 'settings-note';
        const res = await apiJson('/api/autostart', 'POST', { enabled });
        if (!res.ok || !res.data || !res.data.success) {
            autostartCheck.checked = !enabled;
            showAutostart({ supported: true, enabled: !enabled }, (res.data && res.data.error) || `Falha ao ${enabled ? 'ligar' : 'desligar'} (${res.status || 'sem conexão'}).`);
            toast('Não foi possível alterar "Iniciar com o PC".', { type: 'error' });
            return;
        }
        showAutostart(res.data);
        toast(enabled ? 'O MatDeck vai iniciar com o PC.' : 'O MatDeck não inicia mais com o PC.', { type: 'success' });
    });
}

async function loadClaudeInfo() {
    const snippetEl = document.getElementById('claude-hook-snippet');
    const statusEl = document.getElementById('claude-status');
    const copyBtn = document.getElementById('btn-claude-copy');
    if (!snippetEl || !statusEl) return;
    claudeSnippetText = '';
    if (copyBtn) copyBtn.disabled = true;
    const res = await apiFetch('/api/claude');
    if (!res.ok || !res.data) {
        statusEl.textContent = 'servidor fora do ar';
        snippetEl.textContent = 'Não foi possível obter o caminho do hook.';
        return;
    }
    const info = res.data;
    if (info.dirExists) {
        const n = info.total || 0;
        const ago = info.lastRead ? Math.max(0, Math.round(Date.now() / 1000 - info.lastRead)) : null;
        statusEl.textContent = `${n} ${n === 1 ? 'sessão' : 'sessões'}${ago === null ? '' : ` · última leitura há ${ago}s`}`;
    } else {
        statusEl.textContent = 'pasta não existe: instale o hook';
    }
    if (info.hookPath) {
        claudeSnippetText = claudeHookSnippet(info.hookPath, info.dir, info.defaultDir);
        snippetEl.textContent = claudeSnippetText;
        if (copyBtn) copyBtn.disabled = false;
    } else {
        snippetEl.textContent = 'O servidor ainda não instalou o hook.';
    }
}
async function copyClaudeSnippet() {
    if (!claudeSnippetText) return;
    try {
        await navigator.clipboard.writeText(claudeSnippetText);
        toast('Trecho copiado');
    } catch (e) {
        toast('Não foi possível copiar sozinho: selecione o trecho e copie com Ctrl+C', { type: 'error' });
    }
}
document.getElementById('btn-claude-copy').addEventListener('click', copyClaudeSnippet);

// Erro de um campo numérico dos Ajustes pelos limites do próprio campo (min/max do HTML); null quando vale.
// Vazio não é erro: o servidor fica com o valor atual.
function numberFieldError(value, min, max) {
    if (value === '') return null;
    if (!/^-?\d+$/.test(String(value).trim())) return 'Informe um número inteiro.';
    const n = Number(value);
    if (n >= min && n <= max) return null;
    return max === Infinity ? `Informe um número maior ou igual a ${min}.` : `Informe um número entre ${min} e ${max}.`;
}

function validateConfigFields() {
    let firstInvalid = null;
    for (const el of configFields()) {
        let error = null;
        if (el.dataset.type === 'number') {
            error = numberFieldError(el.value, el.min !== '' ? Number(el.min) : 1, el.max !== '' ? Number(el.max) : Infinity);
        }
        if (el.dataset.path === 'obs.url' && el.value && !/^wss?:\/\/.+/i.test(el.value.trim())) error = 'O endereço deve começar com ws:// ou wss://.';
        if (el.dataset.path === 'data.url' && el.value && !/^https?:\/\/.+/i.test(el.value.trim())) error = 'O endereço deve começar com http:// ou https://.';
        const group = el.closest('.control-group');
        let errEl = group && group.querySelector('.field-error');
        if (error) {
            if (!errEl) { errEl = h('p', { class: 'field-error', role: 'alert' }); group.appendChild(errEl); }
            errEl.textContent = error;
            el.setAttribute('aria-invalid', 'true');
            if (!firstInvalid) firstInvalid = el;
        } else {
            if (errEl) errEl.remove();
            el.removeAttribute('aria-invalid');
        }
    }
    return firstInvalid;
}
function refreshSettingsDirty() {
    if (!loadedConfig) return;
    const diff = computeConfigDiff();
    btnSaveSettings.disabled = !diff;
    settingsCloseArmed = false;
    settingsStatus.textContent = diff ? 'Alterações pendentes' : '';
    settingsStatus.className = 'settings-status' + (diff ? ' is-dirty' : '');
}

/** Ajustes > Auto-Perfil: um seletor por app detectável (valor '' = perfil de mesmo nome, 'none' = não trocar, senão o id do perfil). */
function renderAutoProfileFields(apps) {
    const box = $('auto-profiles-rows');
    box.textContent = '';
    for (const a of apps || []) {
        const sel = h('select', { class: 'form-select', id: `cfg-auto-${a.id}`, dataset: { path: `ui.autoProfiles.${a.id}` } });
        const own = state.list.find(p => p.id === a.id);
        sel.appendChild(h('option', { value: '', text: a.defaultAvailable ? `Padrão (${own ? own.name || own.id : a.id})` : 'Padrão (perfil removido: não troca)' }));
        sel.appendChild(h('option', { value: 'none', text: 'Não trocar' }));
        for (const p of state.list) {
            if (p.hidden) continue;
            sel.appendChild(h('option', { value: p.id, text: p.name || p.id }));
        }
        box.appendChild(h('div', { class: 'control-group' }, h('label', { for: sel.id, text: a.label }), sel));
    }
    setHidden(box.closest('.settings-section'), !box.children.length);
}

async function openSettings(sectionId) {
    const only = typeof sectionId === 'string' ? sectionId : null;
    loadedConfig = null;
    settingsFocusReturn = document.activeElement;
    markCurrentSection(null);
    setHidden(settingsLoading, false);
    setHidden(settingsSections, true);
    setHidden(settingsError, true);
    settingsStatus.textContent = '';
    btnSaveSettings.disabled = true;
    settingsModal.classList.add('active');
    settingsModal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    // O estado do hook e o atalho de inicialização são rotas só do PC: um aparelho nem as pede
    const trusted = state.session.trusted;
    const [res, autoRes] = await Promise.all([apiFetch('/api/config'), apiFetch('/api/autodetect'), loadDevices(), trusted ? loadClaudeInfo() : null, trusted ? loadAutostart() : null]);
    setHidden(settingsLoading, true);
    if (!res.ok || !res.data || typeof res.data !== 'object') {
        settingsError.textContent = 'Não foi possível carregar as configurações. Verifique se o servidor está em execução.';
        setHidden(settingsError, false);
        return;
    }
    loadedConfig = res.data;
    rememberDeckUi(loadedConfig);
    renderAutoProfileFields(autoRes.ok && autoRes.data ? autoRes.data.apps : []);
    for (const el of configFields()) writeFieldValue(el, getPath(loadedConfig, el.dataset.path));
    applyRole(loadedConfig);
    setHidden(settingsSections, false);
    refreshSettingsDirty();
    const section = only ? document.getElementById(only) : null;
    if (section && !section.hidden) {
        markCurrentSection(only);
        section.scrollIntoView({ block: 'start' });
        const inSection = section.querySelector('input, select');
        if (inSection) inSection.focus();
        return;
    }
    const first = settingsSections.querySelector('input, select');
    if (first) first.focus();
}

/** Marca (is-current) a seção de Ajustes que a lateral abriu; null limpa a marca. */
function markCurrentSection(id) {
    for (const sec of document.querySelectorAll('.settings-section')) sec.classList.toggle('is-current', sec.id === id);
    for (const item of document.querySelectorAll('#sb-settings .sb-item')) item.classList.toggle('is-current', !!id && item.getAttribute('data-section') === id);
}

function closeSettings() {
    markCurrentSection(null);
    settingsModal.classList.remove('active');
    settingsModal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    if (settingsFocusReturn && settingsFocusReturn.focus) settingsFocusReturn.focus();
}

function requestCloseSettings() {
    if (!settingsModal.classList.contains('active')) return;
    if (loadedConfig && computeConfigDiff() && !settingsCloseArmed) {
        // Confirmação inline (sem confirm()): segundo clique descarta
        settingsCloseArmed = true;
        settingsStatus.textContent = 'Alterações não salvas. Clique de novo para descartar.';
        settingsStatus.className = 'settings-status is-dirty';
        return;
    }
    closeSettings();
}

async function saveSettings() {
    if (!loadedConfig) return;
    const invalid = validateConfigFields();
    if (invalid) { invalid.focus(); return; }
    const diff = computeConfigDiff();
    if (!diff) return;
    btnSaveSettings.disabled = true;
    btnSaveSettings.classList.add('is-loading');
    settingsStatus.textContent = 'Salvando…';
    settingsStatus.className = 'settings-status';
    const res = await apiJson('/api/config', 'POST', diff);
    btnSaveSettings.classList.remove('is-loading');
    if (!res.ok) {
        settingsError.textContent = (res.data && res.data.error) || `Falha ao salvar (${res.status || 'sem conexão'}).`;
        setHidden(settingsError, false);
        settingsStatus.textContent = '';
        btnSaveSettings.disabled = false;
        toast('Configurações não foram salvas.', { type: 'error' });
        return;
    }
    setHidden(settingsError, true);
    loadedConfig = (res.data && res.data.config) || mergeDeep(loadedConfig, diff);
    rememberDeckUi(loadedConfig);
    for (const el of configFields()) writeFieldValue(el, getPath(loadedConfig, el.dataset.path));
    refreshSettingsDirty();
    settingsStatus.textContent = 'Salvo';
    settingsStatus.className = 'settings-status is-saved';
    toast('Configurações salvas.', { type: 'success' });
    pollStatus();
}

function mergeDeep(target, source) {
    const out = JSON.parse(JSON.stringify(target || {}));
    for (const [k, v] of Object.entries(source || {})) out[k] = (v && typeof v === 'object' && !Array.isArray(v)) ? mergeDeep(out[k], v) : v;
    return out;
}

$('btn-settings').addEventListener('click', () => openSettings());
$('btn-close-settings').addEventListener('click', requestCloseSettings);
$('btn-cancel-settings').addEventListener('click', requestCloseSettings);
btnSaveSettings.addEventListener('click', saveSettings);
settingsForm.addEventListener('input', refreshSettingsDirty);
settingsForm.addEventListener('change', refreshSettingsDirty);
settingsForm.addEventListener('submit', (e) => { e.preventDefault(); saveSettings(); });
settingsModal.addEventListener('pointerdown', (e) => { if (e.target === settingsModal) requestCloseSettings(); });
settingsForm.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-reveal');
    if (!btn) return;
    const input = $(btn.dataset.reveal);
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', show ? 'true' : 'false');
    btn.setAttribute('aria-label', show ? 'Ocultar' : 'Mostrar');
});

// Esc global: fecha modal/popover; laço de foco no modal
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (openInfo) { closeInfo({ restoreFocus: true }); return; }
        if (settingsModal.classList.contains('active')) { requestCloseSettings(); return; }
        if (openPopover) { const btn = openPopover.btn; closePopover(); if (btn) btn.focus(); return; }
        if (isSidebarOpen()) { setSidebarOpen(false, { restoreFocus: true }); return; }
        // Armada, o primeiro Esc só desarma (a barra "toque numa tecla" mora na biblioteca); o seguinte fecha o painel.
        // Um Esc que a grade já tratou (soltar a tecla pega, tirar a seleção) vem com preventDefault e não fecha nada
        if (state.armed) { disarm(); return; }
        if (isLibraryOpen() && !e.defaultPrevented) setLibraryOpen(false, { restoreFocus: true });
    }
    if (e.key === 'Tab' && settingsModal.classList.contains('active')) {
        const focusables = [...settingsModal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled])')].filter(el => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
});

// --------------------------------------------------------------------------
// Casca: sessão (papel), barra lateral e barra de ferramentas
// --------------------------------------------------------------------------
/** Quem abriu o gerenciador: o PC (trusted) ou um aparelho com a permissão de gerenciar. Erro de rede: fecha por padrão. */
async function loadSession() {
    const res = await apiFetch('/api/session');
    const d = res.ok && res.data && typeof res.data === 'object' ? res.data : null;
    state.session = d
        ? { role: typeof d.role === 'string' ? d.role : null, trusted: d.trusted === true, gerenciar: d.gerenciar === true }
        : { role: null, trusted: false, gerenciar: false };
}

/**
 * O que só o PC faz (.pc-only) some para um aparelho. Com a config que o servidor lhe entregou (já sem segredos,
 * caminhos e endereços), somem também as linhas dos campos que não vieram e as seções que ficaram sem nenhuma linha.
 * Nunca mostra nada: o que o resto da página escondeu por outro motivo fica escondido.
 */
function applyRole(config) {
    if (!state.session.trusted) {
        for (const el of document.querySelectorAll('.pc-only')) setHidden(el, true);
        if (config && typeof config === 'object') hideMissingConfigRows(config);
    }
    renderSidebarDevices();
}

function hideMissingConfigRows(config) {
    for (const el of configFields()) {
        if (el.closest('#auto-profiles-rows')) continue; // um seletor por aplicativo, montado na hora
        const row = el.closest('.control-group');
        if (row && getPath(config, el.dataset.path) === undefined) setHidden(row, true);
    }
    // a linha de colunas (.settings-row) que ficou sem nenhum campo também some, para não deixar um vão
    for (const row of settingsModal.querySelectorAll('.settings-row')) {
        if (row.children.length && [...row.children].every(c => c.hidden)) setHidden(row, true);
    }
    for (const section of settingsModal.querySelectorAll('.settings-section')) {
        const rows = [...section.querySelectorAll('[data-path]')].filter(el => !el.closest('#auto-profiles-rows')).map(el => el.closest('.control-group'));
        if (!rows.length || rows.some(row => !row || !row.hidden)) continue;
        setHidden(section, true);
        for (const item of document.querySelectorAll('#sb-settings .sb-item')) if (item.getAttribute('data-section') === section.id) setHidden(item, true);
    }
}

function warnManagerRevoked() {
    toast('A permissão de gerenciar foi removida no computador. Peça ao dono para liberar este aparelho de novo.', { type: 'error', duration: 0 });
}

/** Linha de resumo da barra de ferramentas: grade, teclas com conteúdo e de quem é o perfil. */
function profileSummary(p) {
    if (!p) return '';
    const used = (p.keys || []).filter(k => k && !isEmptyKey(k)).length;
    if (docKindOf(p) === 'face') return [`${p.rows}×${p.cols}`, `${used} ${used === 1 ? 'bloco' : 'blocos'}`, 'face'].join(' · ');
    return [`${p.rows}×${p.cols}`, `${used} ${used === 1 ? 'tecla' : 'teclas'}`, p.builtin ? 'embutido' : 'meu perfil'].join(' · ');
}

function renderSidebar() {
    renderSidebarFaces();
    renderSidebarProfiles();
    renderSidebarDevices();
}

let sidebarFacesSig = null;

/** Os aparelhos em linha que estão vendo a face agora (o que o deck anunciou em live.pagina). */
function devicesOnFace(faceId) {
    return state.devices.filter(d => d && d.online && d.live && d.live.pagina && d.live.pagina.tipo === 'face' && d.live.pagina.id === faceId).map(d => d.name || 'Aparelho');
}

/** "A", "A e B", "A, B e C". */
function joinPt(names) {
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : (names[0] || '');
}

/** As faces da V2 na lateral, na ordem mesa, tocando, sistema; o subtítulo diz onde ela está ao vivo ou quantos blocos tem. */
function renderSidebarFaces() {
    const group = $('sb-faces');
    const box = $('sb-faces-list');
    if (!group || !box) return;
    const ids = FACE_IDS.filter(id => state.faces[id]);
    setHidden(group, !ids.length);
    const rows = ids.map(id => {
        const f = state.faces[id];
        const used = (f.keys || []).filter(k => k && !isEmptyKey(k)).length;
        const live = devicesOnFace(id);
        return [id, f.name || id, used, live.join('\n')];
    });
    const sig = JSON.stringify([state.editingId, rows]);
    if (sig === sidebarFacesSig) return; // nada mudou: a lista fica como está (o foco não se perde)
    sidebarFacesSig = sig;
    box.textContent = '';
    for (const [id, name, used, liveNames] of rows) {
        const names = liveNames ? liveNames.split('\n') : [];
        box.appendChild(h('button', {
            type: 'button', class: 'sb-item sb-face', dataset: { face: id },
            'aria-current': state.editingId === FACE_PREFIX + id ? 'page' : null, // a face em edição
            onclick: () => selectFace(id)
        },
            h('span', { class: 'sb-ico', 'aria-hidden': 'true' }, svgIcon('i-tablet')),
            h('span', { class: 'sb-face-text' },
                h('span', { class: 'sb-name', text: name }),
                h('span', { class: `sb-dev-meta sb-face-meta${names.length ? ' is-live' : ''}`, text: names.length ? `● no ${joinPt(names)}` : `${used} ${used === 1 ? 'bloco' : 'blocos'}` }))));
    }
}

let sidebarProfilesSig = null;

/** Os mesmos dados e as mesmas etiquetas do seletor de perfil (oculto, embutido, ativo no tablet). */
function renderSidebarProfiles() {
    const box = $('sb-profiles');
    if (!box) return;
    const sig = JSON.stringify([state.editingId, state.current, state.list.map(item => {
        const p = profileOf(item.id) || item;
        return [item.id, item.name, !!item.hidden, !!item.builtin, profileIconUrl(p).length];
    })]);
    if (sig === sidebarProfilesSig) return; // nada mudou: a lista fica como está (o foco não se perde)
    sidebarProfilesSig = sig;
    box.textContent = '';
    const addGroup = (label, items) => {
        if (!items.length) return;
        box.appendChild(h('div', { class: 'sb-sub', role: 'presentation', text: label }));
        for (const item of items) {
            const p = profileOf(item.id) || item;
            const url = profileIconUrl(p);
            const isActive = item.id === state.current;
            box.appendChild(h('button', {
                type: 'button', class: 'sb-item', dataset: { profile: item.id },
                'aria-current': item.id === state.editingId ? 'page' : null, // o perfil em edição
                onclick: () => selectProfile(item.id, { switchTablet: true })
            },
                h('span', { class: 'sb-ico', 'aria-hidden': 'true' }, url ? iconImg(url) : null),
                h('span', { class: 'sb-name', text: item.name || item.id }),
                item.hidden ? h('span', { class: 'sb-tag tag-hidden', text: 'oculto' }) : null,
                item.builtin ? h('span', { class: 'sb-tag', text: 'embutido' }) : null,
                isActive ? h('span', { class: 'sb-active' }, svgIcon('i-check'), h('span', { class: 'sr-only', text: 'ativo no tablet' })) : null));
        }
    };
    addGroup('Meus perfis', state.list.filter(p => !p.builtin));
    addGroup('Embutidos', state.list.filter(p => p.builtin));
}

/** A classe do motor de layout que o deck de um aparelho anunciou ("Tablet deitado"); vazio sem o layout.js ou sem anúncio. */
function deviceClassName(classe) {
    const L = window.MatDeckLayout;
    return (L && L.NOMES && classe && L.NOMES[classe]) || '';
}

/** O que o deck de um aparelho mostra agora (a página que ele anunciou), em texto. */
function deviceNowShowing(live) {
    const page = live && live.pagina;
    if (!page || !page.id) return '';
    if (page.tipo === 'perfil') { const p = profileOf(page.id); return p ? (p.name || p.id) : page.id; }
    if (page.tipo === 'face') { const f = FACE_IDS.indexOf(page.id) >= 0 ? state.faces[page.id] : null; return f ? (f.name || page.id) : page.id; }
    return page.id;
}

let renamingDevice = null;   // id do aparelho cujo nome está sendo editado na lateral
let sidebarDevicesSig = null;

function renderSidebarDevices() {
    const box = $('sb-devices');
    if (!box) return;
    if (renamingDevice && box.querySelector('.dev-name-input')) return; // não derruba o campo que está sendo digitado
    const trusted = state.session.trusted;
    const sig = JSON.stringify([trusted, renamingDevice, state.canvas.screen.deviceId, state.devices.map(d => [d.id, d.name, !!d.online, !!d.gerenciar, d.live && d.live.classe, d.live && d.live.viewport && [d.live.viewport.w, d.live.viewport.h], deviceNowShowing(d.live)])]);
    if (sig === sidebarDevicesSig && box.children.length) return;
    sidebarDevicesSig = sig;
    const active = document.activeElement;
    const focusedRow = active && active !== document.body && box.contains(active) && active.closest ? active.closest('.sb-device') : null;
    const focusedId = focusedRow && focusedRow.dataset ? focusedRow.dataset.device : null;
    box.textContent = '';
    pruneInfo();
    if (!state.devices.length) { box.appendChild(h('p', { class: 'sb-empty', text: 'Nenhum aparelho pareado ainda.' })); return; }
    for (const d of state.devices) box.appendChild(buildDeviceRow(d, trusted));
    if (focusedId) { // a lista se refez (a tela do canvas mudou): o foco volta à linha em que estava
        const again = Array.from(box.querySelectorAll('.sb-device')).find(n => n.dataset.device === focusedId);
        if (again) again.focus({ preventScroll: true });
    }
}

/** Clicar num aparelho da lateral mostra, no canvas, a tela que ele mediu (sem tela medida, nada). */
function viewDeviceScreen(d) {
    const screen = deviceScreen(d);
    if (screen) setCanvasScreen(screen);
}

function buildDeviceRow(d, trusted) {
    const live = d.live || null;
    const size = live && live.viewport ? `${live.viewport.w} × ${live.viewport.h}` : '';
    const className = deviceClassName(live && live.classe);
    const hasView = !!(className && size);
    const now = hasView ? deviceNowShowing(live) : '';
    const nameEl = renamingDevice === d.id
        ? buildDeviceNameInput(d)
        : h('span', { class: 'sb-dev-name', text: d.name || 'Aparelho' });
    const manage = h('input', { type: 'checkbox', class: 'dev-manage', 'aria-label': `${d.name || 'Aparelho'} pode gerenciar` });
    manage.checked = !!d.gerenciar;
    manage.addEventListener('change', () => setDeviceManage(d.id, manage.checked));
    const screen = deviceScreen(d);
    const viewed = !!screen && state.canvas.screen.deviceId === d.id;
    const row = h('div', {
        class: `sb-item sb-device${screen ? ' is-viewable' : ''}${viewed ? ' is-viewed' : ''}`, dataset: { device: d.id }, role: 'listitem',
        tabindex: screen ? '0' : null, 'aria-current': viewed ? 'true' : null,
        onclick: (e) => { if (!(e.target && e.target.closest && e.target.closest('button, input, label, a'))) viewDeviceScreen(d); },
        onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === row) { e.preventDefault(); viewDeviceScreen(d); } }
    },
        h('div', { class: 'sb-dev-head' },
            h('span', { class: `sb-dev-dot${d.online ? ' is-online' : ''}`, 'aria-hidden': 'true' }),
            h('span', { class: 'sr-only', text: d.online ? 'conectado agora' : `visto ${fmtAgo(d.lastSeenAt)}` }),
            nameEl,
            trusted ? h('button', { type: 'button', class: 'dev-rename pc-only', 'aria-label': `Renomear ${d.name || 'aparelho'}`, onclick: () => { renamingDevice = d.id; sidebarDevicesSig = null; renderSidebarDevices(); } }, svgIcon('i-pencil')) : null),
        h('div', { class: `sb-dev-meta${hasView ? '' : ' is-empty'}`, text: hasView ? `${className} · ${size}` : 'sem prévia de tela' }),
        now ? h('div', { class: 'sb-dev-meta', text: `Mostra: ${now}` }) : null,
        trusted ? h('div', { class: 'sb-dev-tools pc-only' },
            h('label', { class: 'sb-switch' }, manage, h('span', { text: 'Pode gerenciar' })),
            infoButton('Deixa este aparelho abrir o gerenciador e gravar perfis. Só se liga e se desliga aqui, no computador.')) : null);
    return row;
}

function buildDeviceNameInput(d) {
    const input = h('input', { type: 'text', class: 'form-input dev-name-input', maxlength: '60', autocomplete: 'off', 'aria-label': 'Nome do aparelho' });
    input.value = d.name || '';
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); renameDevice(d.id, input.value); }
        else if (e.key === 'Escape') { e.preventDefault(); renamingDevice = null; sidebarDevicesSig = null; renderSidebarDevices(); }
    });
    input.addEventListener('blur', () => { if (renamingDevice === d.id) renameDevice(d.id, input.value); });
    setTimeout(() => { if (input.isConnected) { input.focus(); input.select(); } }, 0);
    return input;
}

/** Renomeia um aparelho pareado (só o PC); nome vazio ou igual ao de antes não manda nada. */
async function renameDevice(id, name) {
    renamingDevice = null;
    sidebarDevicesSig = null;
    const dev = state.devices.find(d => d.id === id);
    const clean = String(name || '').trim().slice(0, 60);
    if (!clean || (dev && clean === dev.name)) { renderSidebarDevices(); return; }
    const res = await apiJson(`/api/devices/${encodeURIComponent(id)}`, 'POST', { name: clean });
    if (!res.ok) { toast('Não foi possível renomear o aparelho.', { type: 'error' }); renderSidebarDevices(); return; }
    if (dev) dev.name = (res.data && res.data.device && res.data.device.name) || clean;
    renderDevices();
}

/** Liga ou desliga a permissão de gerenciar de um aparelho pareado (só o PC). */
async function setDeviceManage(id, on) {
    const dev = state.devices.find(d => d.id === id);
    const res = await apiJson(`/api/devices/${encodeURIComponent(id)}`, 'POST', { gerenciar: !!on });
    if (!res.ok) {
        toast('Não foi possível mudar a permissão do aparelho.', { type: 'error' });
        sidebarDevicesSig = null;
        renderSidebarDevices(); // o interruptor volta ao que o servidor tem
        return;
    }
    if (dev) dev.gerenciar = !!on;
    renderDevices();
    toast(on ? `${(dev && dev.name) || 'O aparelho'} agora pode gerenciar.` : `${(dev && dev.name) || 'O aparelho'} não pode mais gerenciar.`, { type: 'success' });
}

// Lateral e barra de ferramentas
$('sb-settings').addEventListener('click', (e) => {
    const item = e.target && e.target.closest ? e.target.closest('.sb-item') : null;
    const id = item ? item.getAttribute('data-section') : null;
    if (id) openSettings(id);
});
// Adicionar: abre e fecha a biblioteca de ações, um painel não modal por cima do inspetor
const libraryPanel = $('actions-panel');
const isLibraryOpen = () => libraryPanel.classList.contains('is-open');
function setLibraryOpen(open, opts) {
    libraryPanel.classList.toggle('is-open', open);
    syncSheetOpen();
    $('btn-add').setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
        const box = $('action-search');
        box.focus();
        if (box.select) box.select();
    } else {
        // A barra "toque numa tecla" mora dentro do painel: fechado, ela sumiria da tela com a ação ainda armada,
        // e o próximo toque numa tecla trocaria a ação dela sem nenhum aviso (X, segundo Adicionar e a alça passam por aqui)
        disarm();
        if (opts && opts.restoreFocus) $('btn-add').focus();
    }
}
$('btn-add').addEventListener('click', () => setLibraryOpen(!isLibraryOpen()));
$('btn-close-library').addEventListener('click', () => setLibraryOpen(false, { restoreFocus: true }));

// Lateral recolhida (abaixo de 900 px o CSS a tira da tela): #btn-sidebar abre por cima do palco, com o véu atrás; escolher um perfil,
// uma seção de Ajustes ou os Plugins, tocar no véu ou Esc a fecham. Acima de 900 px o botão nem aparece, e a classe nunca é posta.
const sidebarEl = $('sidebar');
const isSidebarOpen = () => document.body.classList.contains('sidebar-open');
function setSidebarOpen(open, opts) {
    document.body.classList.toggle('sidebar-open', open);
    $('btn-sidebar').setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
        const first = sidebarEl.querySelector('.sb-item');
        if (first) first.focus({ preventScroll: true });
    } else if (opts && opts.restoreFocus) {
        $('btn-sidebar').focus({ preventScroll: true });
    }
}
$('btn-sidebar').addEventListener('click', () => setSidebarOpen(!isSidebarOpen()));
$('sb-scrim').addEventListener('click', () => setSidebarOpen(false, { restoreFocus: true }));
sidebarEl.addEventListener('click', (e) => {
    const item = e.target && e.target.closest ? e.target.closest('.sb-item') : null;
    if (!item || !isSidebarOpen()) return;
    // os itens que levam a outro lugar fecham a lateral; os controles dos aparelhos (interruptor, nome) não
    if (item.getAttribute('data-profile') !== null || item.getAttribute('data-face') !== null || item.getAttribute('data-section') !== null || item.id === 'sb-plugins') setSidebarOpen(false);
});

// Folha (abaixo de 1100 px o inspetor e a biblioteca viram folhas fixas embaixo): arrastar a alça para baixo fecha; soltar antes de
// SHEET_CLOSE_PX devolve a folha ao lugar. A alça só aparece nessas telas, então acima de 1100 px nada disto é alcançável.
const SHEET_CLOSE_PX = 80;
function attachSheetDrag(handle, sheet, close) {
    let drag = null;
    const settleSheet = () => { drag = null; sheet.style.transform = ''; };
    handle.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        drag = { id: e.pointerId, y0: e.clientY, dy: 0 };
        try { handle.setPointerCapture(e.pointerId); } catch (err) { /* sem captura, a janela acompanha o ponteiro */ }
    });
    window.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        drag.dy = Math.max(0, e.clientY - drag.y0);
        sheet.style.transform = `translateY(${drag.dy}px)`;
    });
    window.addEventListener('pointerup', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const far = Math.max(0, e.clientY - drag.y0) > SHEET_CLOSE_PX;
        settleSheet();
        if (far) close();
    });
    window.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.id) settleSheet(); });
}
attachSheetDrag($('sheet-handle'), $('inspector'), closeInspector);
attachSheetDrag($('library-handle'), libraryPanel, () => setLibraryOpen(false));

// --------------------------------------------------------------------------
// Inicialização
// --------------------------------------------------------------------------
async function boot() {
    await loadSession();
    applyRole();
    if (!state.session.trusted) {
        // Um aparelho só vê o que o servidor lhe entrega: some da lateral e dos Ajustes o que não veio
        const cfg = await apiFetch('/api/config');
        if (cfg.ok && cfg.data && typeof cfg.data === 'object') { rememberDeckUi(cfg.data); applyRole(cfg.data); }
    }
    const [actionsRes, iconsRes] = await Promise.all([apiFetch('/api/actions'), apiFetch('/api/icons')]);
    if (actionsRes.ok && actionsRes.data) state.catalog = actionsRes.data;
    if (iconsRes.ok && iconsRes.data) state.icons = iconsRes.data;
    buildActionIndex();
    renderActions();

    const [ok] = await Promise.all([loadProfiles(), loadFaces()]);
    if (!ok) {
        toast('Não foi possível carregar os perfis. Verifique se o servidor está em execução.', { type: 'error', duration: 0 });
    } else {
        state.editingId = state.profiles[state.current] ? state.current : (state.profiles.default ? 'default' : Object.keys(state.profiles)[0] || null);
    }
    renderAll();
    loadDevices(); // a lateral e os Ajustes mostram os aparelhos quando a lista chega; o boot não espera por ela
    initWebSocket();
    pollStatus();
    setInterval(pollStatus, 5000);
}

boot();
