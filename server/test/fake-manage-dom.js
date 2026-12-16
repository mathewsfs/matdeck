// DOM falso mínimo para rodar o server/web/manage.js INTEIRO num contexto vm, sem navegador.
// Cobre o que o gerenciador usa na grade, no inspetor e no arrasto: árvore de nós (filhos, pai, troca de nó),
// classes, dataset, estilo, atributos, ouvintes com propagação até document/window, foco (document.activeElement
// cai no body quando o nó focado sai do documento), querySelector com seletores simples e retângulos medidos.
// O servidor é um repositório em memória (GET /api/profiles, POST /api/presets/:id com rev e 409...) e os temporizadores andam
// num relógio virtual (advance), para o salvamento automático e as recargas não dependerem do tempo real.
//
//   const { loadManage } = require('../fake-manage-dom');
//   const m = await loadManage({ profiles: { default: {...} }, current: 'default' });
//   m.run('state'), m.node(14), m.cellPoint(14), m.fire(el, 'pointerdown', {...}), m.fireWindow('pointerup', {...}),
//   m.preview(), m.toasts, m.advance(600), await m.settle(), m.server.posts ([{ id, body, status: 200 | 409 }])
//   const gate = m.server.hold('/api/profiles'); ... gate.release()   (resposta respondida na hora e entregue só depois)
// Opções aditivas (a fase 4 do gerenciador): html (monta o <body> do manage.html como árvore: ids, classes, data-*, ordem),
// session (GET /api/session), config (GET /api/config) e devices (GET /api/devices). m.sockets lista os WebSocket abertos,
// m.server.devicePosts guarda os POST /api/devices/:id. layout.js é carregado antes do manage.js, como no manage.html.
// Faces (fase 4, Tarefa 10): opts.faces ({ mesa, tocando, sistema }, documentos como o GET /api/faces) cria GET /api/faces e
// /api/faces/:id, POST /api/faces/:id com o mesmo contrato de rev e 409 dos presets (entra em m.server.posts com kind: 'face' e o id curto)
// e DELETE /api/faces/:id (volta ao documento de opts.faces, com a lápide rev + 1). m.server.afterFacePost = (doc) => ... muda o documento
// gravado antes da resposta (o servidor de verdade põe o uid nos blocos novos). m.server.faces é o repositório.
// frame: true dá ao #deck-frame um contentWindow falso (posted: [{ m, o }]): m.posted() lista o que o gerenciador mandou ao deck da
// prévia e m.deckSays(data) entrega uma mensagem "do deck" (origem e janela certas). Com o layout do deck aplicado a grade deixa de ser
// quadrada: m.geom() traz sizeH, pitchX, pitchY e gap, e o retângulo da grade soma o left/top do estilo. Sem frame, os números são os de hoje.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const MANAGE_JS = path.join(__dirname, '..', 'web', 'manage.js');
const MANAGE_HTML = path.join(__dirname, '..', 'web', 'manage.html');
const KEY_GAP = 14;   // mesmo valor de manage.js e de --key-gap no manage.css

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const clone = (v) => JSON.parse(JSON.stringify(v));

// ---------------------------------------------------------------- seletores simples (tag, #id, .classe, [attr="v"], descendente, vírgula)
function compileCompound(src) {
    const c = { tag: null, id: null, classes: [], attrs: [], bad: false };
    let s = src.trim();
    const m0 = /^[a-zA-Z][\w-]*/.exec(s);
    if (m0) { c.tag = m0[0].toUpperCase(); s = s.slice(m0[0].length); }
    while (s.length) {
        let m;
        if ((m = /^#([\w-]+)/.exec(s))) c.id = m[1];
        else if ((m = /^\.([\w-]+)/.exec(s))) c.classes.push(m[1]);
        else if ((m = /^\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(s))) c.attrs.push({ name: m[1], value: m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]) });
        else { c.bad = true; break; }   // pseudo-classes não suportadas: nunca casa
        s = s.slice(m[0].length);
    }
    return c;
}
function matchCompound(el, c) {
    if (!el || el.nodeType !== 1 || c.bad) return false;
    if (c.tag && el.tagName !== c.tag) return false;
    if (c.id && el.id !== c.id) return false;
    for (const k of c.classes) if (!el._classes.has(k)) return false;
    for (const a of c.attrs) {
        const v = el.getAttribute(a.name);
        if (v === null) return false;
        if (a.value !== undefined && v !== a.value) return false;
    }
    return true;
}
function matches(el, selector) {
    return String(selector).split(',').some((part) => {
        const chain = part.trim().split(/\s+/).map(compileCompound);
        if (!matchCompound(el, chain[chain.length - 1])) return false;
        let i = chain.length - 2;
        for (let n = el.parentNode; i >= 0 && n; n = n.parentNode) if (matchCompound(n, chain[i])) i--;
        return i < 0;
    });
}

// ---------------------------------------------------------------- nós
function makeStyle() {
    const props = {};
    const st = {
        setProperty(k, v) { props[k] = String(v); },
        removeProperty(k) { delete props[k]; },
        getPropertyValue(k) { return props[k] || ''; }
    };
    Object.defineProperty(st, '_props', { value: props, enumerable: false });
    Object.defineProperty(st, 'cssText', {
        enumerable: false,
        get: () => '',
        set: (v) => { for (const decl of String(v).split(';')) { const i = decl.indexOf(':'); if (i > 0) props[decl.slice(0, i).trim()] = decl.slice(i + 1).trim(); } }
    });
    return st;
}

class FakeText {
    constructor(doc, text) { this.ownerDocument = doc; this.nodeType = 3; this.parentNode = null; this.data = String(text); }
    get textContent() { return this.data; }
    set textContent(v) { this.data = String(v); }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    cloneNode() { return new FakeText(this.ownerDocument, this.data); }
}

// O que o querySelectorAll devolve. No navegador é uma NodeList: sem find, indexOf, map, filter, some, every, slice... (só forEach,
// item, entries, keys, values, length, índice e iteração). O código da página (manage.js, que roda em vm com este nome de arquivo)
// vê só isso: .find numa NodeList lança "is not a function", como no Chrome e no Safari. O teste, que é Node puro, segue com os
// métodos de Array para conferir a árvore; chamar um deles tem o mesmo efeito de Array.from(lista).<método>.
const PAGE_FILES = /\b(?:manage|layout|faces|app)\.js:\d+:\d+/;
function calledFromPage() {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 5;
    const stack = String(new Error().stack).split('\n').slice(1);
    Error.stackTraceLimit = limit;
    // quadros: [0] calledFromPage, [1] o getter, [2] quem leu a propriedade
    return PAGE_FILES.test(stack[2] || '');
}
class FakeNodeList extends Array {}
for (const name of ['find', 'findIndex', 'findLast', 'findLastIndex', 'indexOf', 'lastIndexOf', 'includes', 'map', 'filter', 'some', 'every', 'reduce', 'reduceRight', 'slice', 'concat', 'join', 'flatMap', 'at']) {
    const impl = Array.prototype[name];
    Object.defineProperty(FakeNodeList.prototype, name, {
        configurable: true,
        get() { return calledFromPage() ? undefined : (...args) => impl.apply(Array.from(this), args); }
    });
}

class FakeElement {
    constructor(doc, tag) {
        this.ownerDocument = doc;
        this.nodeType = 1;
        this.tagName = String(tag).toUpperCase();
        this.childNodes = [];
        this.parentNode = null;
        this.dataset = {};
        this.style = makeStyle();
        this._classes = new Set();
        this._attrs = new Map();
        this._listeners = {};
        this._text = '';
        this._html = '';
        this._value = undefined;
        this.tabIndex = -1;
        this.disabled = false;
        this.checked = false;
    }
    get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
    get firstElementChild() { return this.children[0] || null; }
    get className() { return [...this._classes].join(' '); }
    set className(v) { this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get classList() {
        const s = this._classes;
        return {
            add: (...c) => c.forEach((x) => s.add(x)),
            remove: (...c) => c.forEach((x) => s.delete(x)),
            contains: (c) => s.has(c),
            toggle: (c, force) => { const on = force === undefined ? !s.has(c) : !!force; if (on) s.add(c); else s.delete(c); return on; }
        };
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v)); }
    get value() { return this._value !== undefined ? this._value : (this._attrs.has('value') ? this._attrs.get('value') : ''); }
    set value(v) { this._value = String(v); }
    get hidden() { return this._attrs.has('hidden'); }
    set hidden(v) { if (v) this._attrs.set('hidden', ''); else this._attrs.delete('hidden'); }
    get options() { return this.children.filter((c) => c.tagName === 'OPTION'); }
    get offsetParent() { return null; }
    get clientWidth() { return this._client ? this._client.w : 0; }
    get clientHeight() { return this._client ? this._client.h : 0; }
    get isConnected() {
        let n = this;
        while (n.parentNode) n = n.parentNode;
        return !!n._attached;
    }
    setAttribute(k, v) {
        v = String(v);
        if (k === 'class') { this.className = v; return; }
        if (k.startsWith('data-')) { this.dataset[camel(k.slice(5))] = v; return; }
        if (k === 'disabled') this.disabled = true;
        if (k === 'tabindex') this.tabIndex = Number(v);
        this._attrs.set(k, v);
    }
    getAttribute(k) {
        if (k === 'class') return this.className;
        if (k.startsWith('data-')) { const v = this.dataset[camel(k.slice(5))]; return v === undefined ? null : String(v); }
        return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    removeAttribute(k) {
        if (k.startsWith('data-')) { delete this.dataset[camel(k.slice(5))]; return; }
        if (k === 'disabled') this.disabled = false;
        this._attrs.delete(k);
    }
    hasAttribute(k) { return this.getAttribute(k) !== null; }
    get textContent() { return this._text + this.childNodes.map((c) => c.textContent).join(''); }
    set textContent(v) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; this._text = v === null || v === undefined ? '' : String(v); this._html = ''; }
    get innerHTML() { return this._html; }
    set innerHTML(v) { this.textContent = ''; this._html = String(v); }
    appendChild(c) {
        if (c.parentNode) c.parentNode.removeChild(c);
        c.parentNode = this;
        this.childNodes.push(c);
        return c;
    }
    append(...cs) { for (const c of cs) this.appendChild(typeof c === 'string' ? new FakeText(this.ownerDocument, c) : c); }
    insertBefore(c, ref) {
        if (!ref) return this.appendChild(c);
        if (c.parentNode) c.parentNode.removeChild(c);
        const i = this.childNodes.indexOf(ref);
        c.parentNode = this;
        if (i < 0) this.childNodes.push(c); else this.childNodes.splice(i, 0, c);
        return c;
    }
    removeChild(c) {
        const i = this.childNodes.indexOf(c);
        if (i >= 0) this.childNodes.splice(i, 1);
        c.parentNode = null;
        return c;
    }
    replaceChild(n, old) {
        const i = this.childNodes.indexOf(old);
        if (i < 0) return old;
        if (n.parentNode) n.parentNode.removeChild(n);
        const j = this.childNodes.indexOf(old);
        this.childNodes[j] = n;
        n.parentNode = this;
        old.parentNode = null;
        return old;
    }
    replaceWith(n) { if (this.parentNode) this.parentNode.replaceChild(n, this); }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
    matches(sel) { return matches(this, sel); }
    closest(sel) { for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (matches(n, sel)) return n; return null; }
    querySelectorAll(sel) {
        const out = new FakeNodeList();
        const walk = (n) => { for (const c of n.children) { if (matches(c, sel)) out.push(c); walk(c); } };
        walk(this);
        return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
    removeEventListener(type, fn) { const l = this._listeners[type]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } }
    _dispatch(ev) {
        for (const fn of [...(this._listeners[ev.type] || [])]) { ev.currentTarget = this; fn.call(this, ev); if (ev._stopNow) break; }
    }
    focus() { this.ownerDocument._setFocus(this); }
    blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument._setFocus(null); }
    click() { this.ownerDocument._fire(this, 'click', {}); }
    select() {}
    scrollIntoView() {}
    setPointerCapture() {}
    releasePointerCapture() {}
    getBoundingClientRect() { return this._rect ? this._rect() : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
    cloneNode(deep) {
        const c = new FakeElement(this.ownerDocument, this.tagName);
        c._classes = new Set(this._classes);
        c._attrs = new Map(this._attrs);
        c.dataset = { ...this.dataset };
        for (const [k, v] of Object.entries(this.style)) if (typeof v !== 'function') c.style[k] = v;
        Object.assign(c.style._props, this.style._props);
        c._text = this._text;
        c._html = this._html;
        c._value = this._value;
        if (deep) for (const ch of this.childNodes) c.appendChild(ch.cloneNode(true));
        return c;
    }
}

function makeDocument(win) {
    const doc = { nodeType: 9, _listeners: {} };
    const byId = new Map();
    const selectIds = new Set(['sel-rows', 'sel-cols', 'f-col-span', 'f-row-span', 'f-switch-target', 'f-vol-app', 'f-vol-step', 'f-slider-dir', 'f-stat-chart']);
    doc.createElement = (tag) => new FakeElement(doc, tag);
    doc.createElementNS = (ns, tag) => new FakeElement(doc, tag);
    doc.createTextNode = (t) => new FakeText(doc, t);
    doc.body = new FakeElement(doc, 'body');
    doc.body._attached = true;
    doc.documentElement = new FakeElement(doc, 'html');   // o gerenciador lê html.t-escuro (tema do canvas)
    doc.documentElement._attached = true;
    doc._byId = byId;
    doc.getElementById = (id) => {
        if (!byId.has(id)) {
            const el = new FakeElement(doc, selectIds.has(id) ? 'select' : 'div');
            el.id = id;
            el._attached = true;
            byId.set(id, el);
        }
        return byId.get(id);
    };
    doc._listenerOpts = [];   // { type, fn, opts } de cada addEventListener (o teste confere { passive: false })
    doc.addEventListener = (type, fn, opts) => { (doc._listeners[type] = doc._listeners[type] || []).push(fn); doc._listenerOpts.push({ type, fn, opts }); };
    doc.removeEventListener = (type, fn) => { const l = doc._listeners[type]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } };
    doc._dispatch = (ev) => { for (const fn of [...(doc._listeners[ev.type] || [])]) { ev.currentTarget = doc; fn(ev); if (ev._stopNow) break; } };
    doc.querySelector = (sel) => doc.body.querySelector(sel);
    doc.querySelectorAll = (sel) => doc.body.querySelectorAll(sel);
    doc.elementFromPoint = () => null;
    let active = null;
    Object.defineProperty(doc, 'activeElement', { get: () => (active && active.isConnected ? active : doc.body) });
    doc._setFocus = (el) => { active = el && el.isConnected ? el : null; };
    /** Dispara um evento no nó e propaga pelos pais, pelo document e pela janela (como o navegador faz). */
    doc._fire = (target, type, init = {}) => {
        const ev = {
            type, target, bubbles: true, defaultPrevented: false, _stop: false, _stopNow: false,
            altKey: false, ctrlKey: false, shiftKey: false, metaKey: false,
            preventDefault() { this.defaultPrevented = true; },
            stopPropagation() { this._stop = true; },
            stopImmediatePropagation() { this._stop = true; this._stopNow = true; },
            ...init
        };
        for (let n = target; n && !ev._stop; n = n.parentNode) if (n._dispatch) n._dispatch(ev);
        if (!ev._stop && target.isConnected) doc._dispatch(ev);
        if (!ev._stop) win._dispatch(ev);
        return ev;
    };
    return doc;
}

// ---------------------------------------------------------------- manage.html como árvore (opção html: true)
// Só o que o manage.html usa: tags com atributos entre aspas, vazias (input, meta, br, img, hr, link, source) e as do SVG
// fechadas com "/>"; comentários e <script> saem. Texto e valores de atributo decodificam as entidades básicas.
const VOID_TAGS = new Set(['meta', 'link', 'input', 'br', 'img', 'hr', 'source', 'area', 'col', 'wbr']);
const unent = (t) => String(t).replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function parseHtmlBody(doc, html, register) {
    const bodyAt = html.search(/<body[^>]*>/i);
    let src = bodyAt >= 0 ? html.slice(html.indexOf('>', bodyAt) + 1) : html;
    src = src.replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<\/body>[\s\S]*$/i, '');
    const stack = [doc.body];
    const re = /<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[\w:.-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*(\/?)>|([^<]+)/g;
    let m;
    while ((m = re.exec(src))) {
        const top = stack[stack.length - 1];
        if (m[1]) {   // fecha o elemento aberto mais próximo com essa tag
            const tag = m[1].toUpperCase();
            for (let i = stack.length - 1; i > 0; i--) if (stack[i].tagName === tag) { stack.length = i; break; }
        } else if (m[2]) {
            const el = new FakeElement(doc, m[2]);
            const attrRe = /([\w:.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;
            let a;
            while ((a = attrRe.exec(m[3]))) {
                const v = a[2] !== undefined ? a[2] : (a[3] !== undefined ? a[3] : (a[4] !== undefined ? a[4] : ''));
                el.setAttribute(a[1], unent(v));
            }
            top.appendChild(el);
            el._attached = false;
            register(el);
            if (!m[4] && !VOID_TAGS.has(m[2].toLowerCase())) stack.push(el);
        } else if (m[5] && m[5].trim()) {
            top.appendChild(new FakeText(doc, unent(m[5])));
        }
    }
}

function makeWindow() {
    const win = {
        _listeners: {},
        location: { hostname: '127.0.0.1', host: '127.0.0.1:1', protocol: 'http:', origin: 'http://127.0.0.1:1' },
        innerWidth: 1600,
        innerHeight: 1000,
        addEventListener(type, fn) { (win._listeners[type] = win._listeners[type] || []).push(fn); },
        removeEventListener(type, fn) { const l = win._listeners[type]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } },
        _dispatch(ev) { for (const fn of [...(win._listeners[ev.type] || [])]) { ev.currentTarget = win; fn(ev); if (ev._stopNow) break; } }
    };
    return win;
}

/** Relógio virtual: setTimeout só roda em advance(ms). */
function makeTimers() {
    let now = 0;
    let seq = 0;
    const q = [];
    return {
        setTimeout(fn, ms, ...args) { const id = ++seq; q.push({ id, at: now + Math.max(0, Number(ms) || 0), fn, args }); return id; },
        clearTimeout(id) { const i = q.findIndex((t) => t.id === id); if (i >= 0) q.splice(i, 1); },
        setInterval() { return 0; },
        clearInterval() {},
        advance(ms = 0) {
            const end = now + ms;
            for (;;) {
                q.sort((a, b) => a.at - b.at || a.id - b.id);
                const t = q[0];
                if (!t || t.at > end) break;
                q.shift();
                now = Math.max(now, t.at);
                t.fn(...t.args);
            }
            now = end;
        },
        pending() { return q.length; }
    };
}

/**
 * Servidor em memória com as rotas que o gerenciador usa para perfis. builtins: { id: layout padrão } dos embutidos que
 * "Restaurar layout padrão" (DELETE /api/presets/:id) traz de volta.
 */
function makeServer({ profiles, current, catalog, builtins, session, config, devices, icons, faces }) {
    const srv = { profiles: clone(profiles), current, icons: clone(icons || {}), posts: [], switches: [], builtins: clone(builtins || {}), deletedRevs: {}, devicePosts: [], log: [], session: session || null, config: config || null, devices: clone(devices || []),
        faces: clone(faces || {}), faceDefaults: clone(faces || {}), afterFacePost: null };
    for (const id of Object.keys(srv.faceDefaults)) delete srv.faceDefaults[id].overridden;
    // Mesmo contrato do servidor de verdade (PresetManager.revOf): o rev do perfil; sem perfil, o da exclusão (lápide)
    const revOf = (id) => (srv.profiles[id] ? (Number.isInteger(srv.profiles[id].rev) ? srv.profiles[id].rev : 0) : (srv.deletedRevs[id] || 0));
    // hold(pathname): cada fetch a esse caminho (pathname exato, sem a query) é respondido na hora do pedido (retrato do
    // servidor naquele instante) e só se resolve em release(); serve para a resposta de um GET chegar depois de um POST
    const held = new Map(); // pathname -> entregas presas
    srv.hold = (pathname) => {
        const queue = [];
        held.set(pathname, queue);
        return { release() { if (held.get(pathname) === queue) held.delete(pathname); for (const deliver of queue.splice(0)) deliver(); } };
    };
    srv.deliver = (url, res) => {
        const queue = held.get(new URL(url, 'http://127.0.0.1').pathname);
        return queue ? new Promise((resolve) => queue.push(() => resolve(res))) : Promise.resolve(res);
    };
    srv.respond = (url, opts = {}) => {
        const method = String(opts.method || 'GET').toUpperCase();
        const u = new URL(url, 'http://127.0.0.1');
        srv.log.push({ method, path: u.pathname });
        if (method === 'GET' && u.pathname === '/api/profiles') return clone(srv.profiles);
        if (method === 'GET' && u.pathname === '/api/profiles/list') {
            return { profiles: Object.values(srv.profiles).map((p) => ({ id: p.id, name: p.name, builtin: !!p.builtin, editable: !!p.editable, hidden: !!p.hidden })), current: srv.current };
        }
        if (u.pathname === '/api/profiles/removed') return { profiles: [] };
        if (method === 'POST' && u.pathname.startsWith('/api/presets/')) {
            const id = decodeURIComponent(u.pathname.slice('/api/presets/'.length));
            const body = JSON.parse(opts.body);
            const prev = srv.profiles[id] || {};
            const prevRev = revOf(id);
            // Mesmo contrato do servidor de verdade: baseRev (o rev que o gerenciador leu) inteiro menor que o atual = 409
            // com o documento atual; o rev do corpo é só eco e não conta
            if (Number.isInteger(body.baseRev) && body.baseRev < prevRev) {
                srv.posts.push({ id, body, status: 409 });
                const cur = srv.profiles[id] ? clone(prev) : { id, rev: prevRev }; // perfil excluído: só o rev da exclusão
                delete cur.builtin;
                delete cur.editable;
                return { __status: 409, data: { success: false, conflict: true, error: 'Este perfil mudou em outro lugar.', preset: cur } };
            }
            srv.posts.push({ id, body, status: 200 });
            const stored = { ...body, rev: prevRev + 1 };
            delete stored.builtin;
            delete stored.baseRev;
            srv.profiles[id] = { ...stored, builtin: prev.builtin, editable: prev.editable };
            delete srv.deletedRevs[id];
            return { success: true, preset: clone(stored) };
        }
        // Excluir um perfil seu ou restaurar o layout padrão de um embutido de builtins. Como no servidor de verdade, a
        // exclusão conta como gravação (lápide = rev + 1) e o embutido restaurado volta com esse rev
        if (method === 'DELETE' && u.pathname.startsWith('/api/presets/')) {
            const id = decodeURIComponent(u.pathname.slice('/api/presets/'.length));
            const rev = revOf(id) + 1;
            if (srv.builtins[id]) {
                srv.profiles[id] = { ...clone(srv.builtins[id]), builtin: true, editable: true, overridden: false, rev };
                return { success: true, restored: true };
            }
            delete srv.profiles[id];
            srv.deletedRevs[id] = rev;
            return { success: true, restored: false };
        }
        // Faces (rotas da fase 3): o documento cru, com `overridden` só no GET; mesmo contrato de rev, baseRev e 409 dos presets
        const faceMatch = /^\/api\/faces\/([^/]+)$/.exec(u.pathname);
        if (u.pathname === '/api/faces' && method === 'GET') {
            const out = {};
            for (const id of Object.keys(srv.faces)) out[id] = clone(srv.faces[id]);
            return out;
        }
        if (faceMatch) {
            const id = decodeURIComponent(faceMatch[1]);
            if (!srv.faces[id]) return { __status: 404, data: { error: 'Face não encontrada' } };
            const revOfFace = () => (Number.isInteger(srv.faces[id].rev) ? srv.faces[id].rev : 0);
            if (method === 'GET') return clone(srv.faces[id]);
            if (method === 'POST') {
                const body = JSON.parse(opts.body);
                const prevRev = revOfFace();
                if (Number.isInteger(body.baseRev) && body.baseRev < prevRev) {
                    srv.posts.push({ id, body, status: 409, kind: 'face' });
                    const cur = clone(srv.faces[id]);
                    delete cur.overridden;
                    return { __status: 409, data: { success: false, conflict: true, error: 'Esta face mudou em outro lugar.', preset: cur } };
                }
                srv.posts.push({ id, body, status: 200, kind: 'face' });
                const stored = { ...body, id, rev: prevRev + 1 };
                delete stored.baseRev;
                delete stored.overridden;
                const saved = srv.afterFacePost ? (srv.afterFacePost(clone(stored)) || stored) : stored;
                srv.faces[id] = { ...clone(saved), overridden: true };
                return { success: true, preset: clone(saved) };
            }
            if (method === 'DELETE') {
                const rev = revOfFace() + 1;
                const doc = { ...clone(srv.faceDefaults[id]), rev };
                srv.faces[id] = { ...doc, overridden: false };
                return { success: true, restored: true, preset: doc };
            }
        }
        if (method === 'POST' && u.pathname === '/api/profile/switch') { srv.current = JSON.parse(opts.body).profile; srv.switches.push(srv.current); return { success: true }; }
        // Sessão (papel de quem abriu o gerenciador), config, aparelhos e a permissão de gerenciar (rotas da fase 4)
        if (method === 'GET' && u.pathname === '/api/session') return clone(srv.session || { role: 'trusted', trusted: true, gerenciar: true, device: null });
        if (method === 'GET' && u.pathname === '/api/config') return clone(srv.config || {});
        if (method === 'GET' && u.pathname === '/api/devices') return { devices: clone(srv.devices) };
        if (method === 'POST' && u.pathname.startsWith('/api/devices/')) {
            const id = decodeURIComponent(u.pathname.slice('/api/devices/'.length));
            const body = JSON.parse(opts.body);
            srv.devicePosts.push({ id, body });
            const dev = srv.devices.find((d) => d.id === id);
            if (!dev) return { __status: 404, data: { success: false, error: 'Dispositivo não encontrado' } };
            if (typeof body.name === 'string') dev.name = body.name.trim() || dev.name;
            if (typeof body.gerenciar === 'boolean') dev.gerenciar = body.gerenciar;
            return { success: true, device: clone(dev) };
        }
        if (u.pathname === '/api/actions') return clone(catalog || { groups: [] });
        if (u.pathname === '/api/icons') return clone(srv.icons);
        return {};
    };
    return srv;
}

const settle = async (n = 12) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

/**
 * Carrega o manage.js num contexto novo com o servidor em memória e espera o boot().
 * opts.profiles: { id: perfil } do servidor; opts.current: perfil ativo no tablet; opts.wrap: tamanho do palco;
 * opts.builtins: { id: layout padrão } que "Restaurar layout padrão" traz de volta.
 */
async function loadManage(opts = {}) {
    const win = makeWindow();
    const doc = makeDocument(win);
    const timers = makeTimers();
    const server = makeServer({ profiles: opts.profiles || {}, current: opts.current || 'default', catalog: opts.catalog, builtins: opts.builtins, session: opts.session, config: opts.config, devices: opts.devices, icons: opts.icons, faces: opts.faces });
    const toasts = [];
    const sockets = [];
    function FakeWS(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); }
    FakeWS.prototype.send = function (d) { this.sent.push(d); };
    FakeWS.prototype.close = function () {};
    FakeWS.OPEN = 1;
    const sandbox = {
        console, JSON, Math, Number, String, Object, Array, Set, Map, WeakMap, Date, Promise, RegExp, Error, TypeError, Symbol,
        parseInt, parseFloat, isNaN, isFinite, URL, encodeURIComponent, decodeURIComponent,
        document: doc, window: win, location: win.location,
        navigator: { clipboard: { writeText: async () => {} } },
        // A resposta é calculada na hora do pedido (retrato do servidor naquele instante), não na leitura do corpo
        fetch: (url, o) => {
            const r = server.respond(url, o);
            const status = r && r.__status ? r.__status : 200;
            const text = JSON.stringify(r && r.__status ? r.data : r);
            return server.deliver(url, { ok: status < 400, status, text: async () => text });
        },
        WebSocket: FakeWS,
        ResizeObserver: class { observe() {} disconnect() {} },
        getComputedStyle: () => ({ getPropertyValue: () => '' }),
        setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout, setInterval: timers.setInterval, clearInterval: timers.clearInterval
    };
    sandbox.globalThis = sandbox;
    const ctx = vm.createContext(sandbox);
    const run = (code) => vm.runInContext(code, ctx);

    // O motor de layout vem antes do manage.js, como no manage.html (window.MatDeckLayout)
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'web', 'layout.js'), 'utf8'), ctx, { filename: 'layout.js' });
    // html: true monta o <body> do manage.html: ids, classes, data-*, ordem e pai de cada elemento
    if (opts.html) {
        parseHtmlBody(doc, fs.readFileSync(opts.htmlFile || MANAGE_HTML, 'utf8'), (el) => { if (el.id) doc._byId.set(el.id, el); });
        const mark = (n) => { n._attached = true; n.children.forEach(mark); };
        doc.body.children.forEach(mark);
    }

    // Palco (fitKeys mede) e grade (mede-se pelas teclas: colunas x --key-size + vãos)
    const wrap = opts.wrap || { w: 900, h: 700 };
    doc.getElementById('device-wrap')._client = { w: wrap.w, h: wrap.h };
    const gridEl = doc.getElementById('device-grid');
    const origin = opts.gridOrigin || { x: 40, y: 30 };
    gridEl._rect = () => {
        const p = run('editingProfile()');
        const st = gridEl.style;
        const size = parseFloat(st.getPropertyValue('--key-size')) || 96;
        const sizeH = parseFloat(st.getPropertyValue('--key-size-h')) || size;
        const gap = st.getPropertyValue('--key-gap') !== '' ? parseFloat(st.getPropertyValue('--key-gap')) : KEY_GAP;
        const width = p ? p.cols * size + (p.cols - 1) * gap : 0;
        const height = p ? p.rows * sizeH + (p.rows - 1) * gap : 0;
        const left = origin.x + (parseFloat(st.left) || 0), top = origin.y + (parseFloat(st.top) || 0);
        return { left, top, width, height, right: left + width, bottom: top + height };
    };
    if (opts.frame) {
        // o iframe do deck da prévia: só o contentWindow, que anota o que o gerenciador manda por postMessage
        const frameEl = doc.getElementById('deck-frame');
        frameEl.contentWindow = { posted: [], postMessage(m, o) { this.posted.push({ m: clone(m), o }); } };
    }

    vm.runInContext(fs.readFileSync(opts.file || MANAGE_JS, 'utf8'), ctx, { filename: 'manage.js' });
    // Avisos gravados (o toast real monta nós e temporizadores que não interessam aqui)
    // duration 0 = aviso persistente; dismissed fica true quando o gerenciador fecha o aviso
    const realToast = sandbox.toast; // o toast de verdade (monta nós): m.realToast, para conferir o botão de ação
    sandbox.toast = (msg, o) => {
        const t = { msg: String(msg || ''), type: (o && o.type) || 'info', duration: o && o.duration !== undefined ? o.duration : 3200, dismissed: false, action: (o && o.action) || null };
        toasts.push(t);
        return () => { t.dismissed = true; };
    };
    await settle();

    const m = {
        ctx, sandbox, run, doc, win, server, timers, toasts, sockets, grid: gridEl, realToast,
        state: () => run('state'),
        profile: (id) => run('state').profiles[id || run('state').editingId],
        /** O documento em edição, perfil ou face (editingDoc() do manage.js). */
        editingDoc: () => run('editingDoc()'),
        settle,
        advance: (ms) => timers.advance(ms),
        el: (id) => doc.getElementById(id),
        nodes: () => gridEl.children.filter((n) => n._classes.has('mkey')),
        node: (i) => gridEl.children.find((n) => n._classes.has('mkey') && n.dataset.index === String(i)) || null,
        geom: () => {
            const r = gridEl.getBoundingClientRect();
            const st = gridEl.style;
            const size = parseFloat(st.getPropertyValue('--key-size')) || 96;
            const sizeH = parseFloat(st.getPropertyValue('--key-size-h')) || size;
            const gap = st.getPropertyValue('--key-gap') !== '' ? parseFloat(st.getPropertyValue('--key-gap')) : KEY_GAP;
            return { left: r.left, top: r.top, width: r.width, height: r.height, size, sizeH, gap, pitch: size + gap, pitchX: size + gap, pitchY: sizeH + gap };
        },
        /** Ponto em px dentro da célula `i` (fx, fy de 0 a 1). */
        cellPoint: (i, fx = 0.5, fy = 0.5) => {
            const p = run('editingProfile()');
            const g = m.geom();
            const x = i % p.cols, y = Math.floor(i / p.cols);
            return { x: g.left + x * g.pitchX + fx * g.size, y: g.top + y * g.pitchY + fy * g.sizeH };
        },
        fire: (el, type, init) => doc._fire(el, type, init),
        fireWindow: (type, init = {}) => {
            const ev = { type, target: win, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...init };
            win._dispatch(ev);
            return ev;
        },
        key: (el, key, extra = {}) => doc._fire(el, 'keydown', { key, ...extra }),
        /** Arrasta com o mouse: aperta em `from` (ponto), passa pelos pontos de `path` e solta no último (a menos de release:false). */
        drag: (sourceEl, from, path, { release = true, pointerId = 1 } = {}) => {
            doc._fire(sourceEl, 'pointerdown', { pointerType: 'mouse', button: 0, clientX: from.x, clientY: from.y, pointerId });
            for (const pt of path) m.fireWindow('pointermove', { pointerId, clientX: pt.x, clientY: pt.y });
            const last = path[path.length - 1] || from;
            if (release) m.fireWindow('pointerup', { pointerId, clientX: last.x, clientY: last.y });
        },
        /** O que a pré-visualização mostra agora: destino (estado + retângulo) e deslocados. */
        preview: () => {
            const parse = (el) => {
                const c = /^(\d+) \/ span (\d+)$/.exec(el.style.gridColumn || '');
                const r = /^(\d+) \/ span (\d+)$/.exec(el.style.gridRow || '');
                return c && r ? { x: Number(c[1]) - 1, w: Number(c[2]), y: Number(r[1]) - 1, h: Number(r[2]) } : null;
            };
            const t = gridEl.children.find((n) => n._classes.has('grid-drop-target'));
            if (!t) return null;
            return {
                state: t.dataset.state,
                rect: parse(t),
                text: t.textContent,
                shifts: gridEl.children.filter((n) => n._classes.has('grid-drop-shift')).map((n) => ({ from: Number(n.dataset.from), to: Number(n.dataset.to), rect: parse(n) }))
            };
        },
        ghost: () => doc.body.children.find((n) => n._classes.has('pdrag-ghost')) || null,
        /** O iframe falso do deck da prévia (opts.frame) e o que o gerenciador mandou a ele. */
        frameWindow: () => doc.getElementById('deck-frame').contentWindow || null,
        posted: () => { const w = doc.getElementById('deck-frame').contentWindow; return w ? w.posted.map((x) => x.m) : []; },
        postedTo: () => { const w = doc.getElementById('deck-frame').contentWindow; return w ? w.posted.map((x) => x.o) : []; },
        /** Uma mensagem "do deck da prévia": origem do gerenciador e o contentWindow do iframe como fonte (sobrescreva em init). */
        deckSays: (data, init = {}) => m.fireWindow('message', { origin: 'http://127.0.0.1:1', source: doc.getElementById('deck-frame').contentWindow, data, ...init }),
        /** Item do catálogo de ações (painel da direita) pelo id da ação. */
        actionItem: (id) => doc.getElementById('action-groups').querySelectorAll('.aitem').find((n) => n.dataset.actionId === id) || null
    };
    return m;
}

module.exports = { loadManage, KEY_GAP, clone, settle };
