// DOM falso do deck: roda o server/web/app.js (ou o app.legacy.js) INTEIRO num contexto vm, sem navegador, com o motor
// (server/web/layout.js e faces.js) carregados antes no mesmo contexto, como no index.html, e window === globalThis.
// Autocontido (não importa o fake-manage-dom.js). Cobre o que o deck usa:
//  - a árvore vem do index.html de verdade (mini-parser): ids, hierarquia e os `hidden` iniciais são os reais, e um id que
//    não existe dá null. O mesmo parser serve o innerHTML e o <template> (o morphChildren compara nós de verdade);
//  - seletores: tag, *, #id, .classe, [attr], [attr="v"] (também ^= $= *=), :not(...), :first-child, :last-child,
//    combinadores descendente, >, + e ~, listas com vírgula. Seletor fora disso lança (nunca casa calado);
//  - listas como as do navegador: querySelectorAll e childNodes são NodeList; children, getElementsBy* e attributes, HTMLCollection.
//    A página (app.js, app.legacy.js, layout.js, faces.js) não vê find, indexOf, map, filter, some, slice... nelas (lança TypeError,
//    como no Chrome e no Safari); o teste, que é Node puro, segue com os métodos de Array. Veja "listas do DOM" abaixo;
//  - eventos com captura, alvo e borbulha até document e window; stopPropagation, preventDefault, passive e once;
//  - estilo com cssText, setProperty e propriedades camelCase; cada escrita conta (styleWrites), mesmo de valor igual;
//  - caixas: #deck-grid-wrap e o <html> medem w × h; #hardware-hud mede hudHeight sem `hidden`; o resto mede o
//    width/height em px do próprio estilo (0 quando ele ou um ancestral está `hidden`);
//  - relógio falso para setTimeout, setInterval, requestAnimationFrame (16 ms), Date.now e new Date();
//  - WebSocket, fetch, localStorage e sessionStorage falsos. O vendor/nosleep não é carregado (sem vídeo nem áudio).
// Promessas: o contexto usa os próprios intrínsecos e microtaskMode 'afterEvaluate'; toda entrada do teste no deck
// (serverSend, tick, pointer, resize, abrir o socket, peek) termina drenando as microtarefas. Por isso o loadDeck é
// síncrono: ao voltar, o /api/session já respondeu, o socket já abriu e o clientHello já saiu.
// Variável de estado do app.js moderno (let/const de topo) não vira propriedade do ctx: leia por peek('nome').
// Função declarada pode ser chamada pelo ctx; se ela esperar promessa, chame por peek('f()') para drenar.
//
//   const { loadDeck } = require('../fake-deck-dom');
//   const d = loadDeck({ w: 390, h: 844, screen: { width: 390, height: 844 }, safe: [47, 0, 34, 0] });
//   d.serverSend({ event: 'loadProfile', id: 'p1', rows: 4, cols: 7, keys: [...] }); d.keys(); d.el('deck-key-0');
//   d.pointer('pointerdown', d.el('deck-key-0'), { id: 1, x: 10, y: 10 }); d.tick(100); d.sent(); d.peek('currentProfile');
//   d.resize(844, 390, [0, 47, 21, 47]); d.styleWrites(d.el('deck-key-0'));
// O app.legacy.js já traz o prelude.js (scripts/legacy-build/build.js): com legacy: true os dois rodam. O window não tem
// ontouchstart nem PointerEvent, então o shim de toque do prelude fica parado e pointer() vale igual nos dois bundles.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WEB = path.join(__dirname, '..', 'web');
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';
const START_EPOCH = Date.UTC(2026, 0, 5, 15, 0, 0); // relógio falso começa aqui (opts.now troca)
const FRAME_MS = 16;
const UA = 'Mozilla/5.0 (Linux; Android 10; Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const kebab = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const pxOf = (v) => { const m = /^(-?[\d.]+)px$/.exec(String(v || '').trim()); return m ? Number(m[1]) : null; };

// ---------------------------------------------------------------- HTML: parser e serializador
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return Object.prototype.hasOwnProperty.call(ENTITIES, e) ? ENTITIES[e] : m;
});
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;');
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/ /g, '&nbsp;');

/** Acrescenta a `parent` os nós de `html` (marcação bem formada: a do index.html e a que o app.js monta). */
function parseHtml(doc, html, parent) {
    const stack = [parent];
    const top = () => stack[stack.length - 1];
    const attrRe = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/y;
    const n = html.length;
    let i = 0;
    while (i < n) {
        const lt = html.indexOf('<', i);
        if (lt !== i) {
            const end = lt < 0 ? n : lt;
            top().appendChild(doc.createTextNode(decode(html.slice(i, end))));
            i = end;
            continue;
        }
        if (html.startsWith('<!--', i)) { const e = html.indexOf('-->', i + 4); i = e < 0 ? n : e + 3; continue; }
        if (html[i + 1] === '!' || html[i + 1] === '?') { const e = html.indexOf('>', i); i = e < 0 ? n : e + 1; continue; }
        if (html[i + 1] === '/') {
            const e = html.indexOf('>', i);
            const name = html.slice(i + 2, e < 0 ? n : e).trim().toLowerCase();
            for (let k = stack.length - 1; k > 0; k--) if (stack[k].localName.toLowerCase() === name) { stack.length = k; break; }
            i = e < 0 ? n : e + 1;
            continue;
        }
        const m = /^<([a-zA-Z][\w:-]*)/.exec(html.slice(i, i + 80));
        if (!m) { top().appendChild(doc.createTextNode('<')); i++; continue; }
        const parentNs = top().namespaceURI === SVG_NS && top().localName !== 'foreignObject' ? SVG_NS : HTML_NS;
        const svg = parentNs === SVG_NS || m[1].toLowerCase() === 'svg';
        const el = svg ? doc.createElementNS(SVG_NS, m[1].toLowerCase() === 'svg' ? 'svg' : m[1]) : doc.createElement(m[1]);
        let j = i + m[0].length;
        let selfClose = false;
        for (;;) {
            while (j < n && /\s/.test(html[j])) j++;
            if (j >= n) break;
            if (html[j] === '>') { j++; break; }
            if (html.startsWith('/>', j)) { selfClose = true; j += 2; break; }
            if (html[j] === '/') { j++; continue; }
            attrRe.lastIndex = j;
            const a = attrRe.exec(html);
            if (!a) { j++; continue; }
            const raw = a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : '';
            el.setAttribute(svg ? a[1] : a[1].toLowerCase(), decode(raw));
            j = attrRe.lastIndex;
        }
        top().appendChild(el);
        const name = el.localName.toLowerCase();
        if (!svg && RAW.has(name)) {
            const close = html.toLowerCase().indexOf('</' + name, j);
            const end = close < 0 ? n : close;
            if (end > j) el.appendChild(doc.createTextNode(name === 'textarea' || name === 'title' ? decode(html.slice(j, end)) : html.slice(j, end)));
            const gt = close < 0 ? -1 : html.indexOf('>', close);
            i = gt < 0 ? n : gt + 1;
            continue;
        }
        if (!selfClose && !(el.namespaceURI === HTML_NS && VOID.has(name))) stack.push(el);
        i = j;
    }
}

function serialize(node) {
    if (node.nodeType === 3) {
        const p = node.parentNode;
        return p && p.nodeType === 1 && p.namespaceURI === HTML_NS && (p.localName === 'script' || p.localName === 'style') ? node.data : escText(node.data);
    }
    if (node.nodeType !== 1) return A.map.call(node.childNodes, serialize).join('');
    const attrs = A.map.call(node.attributes, (a) => ` ${a.name}="${escAttr(a.value)}"`).join('');
    if (node.namespaceURI === HTML_NS && VOID.has(node.localName)) return `<${node.localName}${attrs}>`;
    const kids = node.localName === 'template' && node.content ? node.content.childNodes : node.childNodes;
    return `<${node.localName}${attrs}>${A.map.call(kids, serialize).join('')}</${node.localName}>`;
}

// ---------------------------------------------------------------- seletores
const selectorCache = new Map();

/** Divide no caractere `ch` fora de parênteses, colchetes e aspas. */
function splitTop(s, ch) {
    const out = []; let depth = 0, quote = '', buf = '';
    for (const c of s) {
        if (quote) { buf += c; if (c === quote) quote = ''; continue; }
        if (c === '"' || c === "'") { quote = c; buf += c; continue; }
        if (c === '(' || c === '[') depth++;
        else if (c === ')' || c === ']') depth--;
        if (c === ch && depth === 0) { out.push(buf); buf = ''; continue; }
        buf += c;
    }
    out.push(buf);
    return out;
}

function compileSelector(selector) {
    if (selectorCache.has(selector)) return selectorCache.get(selector);
    const bad = () => { throw new Error('seletor não suportado no DOM falso: ' + selector); };
    const compound = (src) => {
        const c = { tag: null, id: null, classes: [], attrs: [], nots: [], first: false, last: false };
        let s = src;
        let m;
        if ((m = /^(\*|[a-zA-Z][\w-]*)/.exec(s))) { if (m[1] !== '*') c.tag = m[1].toLowerCase(); s = s.slice(m[0].length); }
        while (s.length) {
            if ((m = /^#([\w-]+)/.exec(s))) c.id = m[1];
            else if ((m = /^\.([\w-]+)/.exec(s))) c.classes.push(m[1]);
            else if ((m = /^\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]*))\s*)?\]/.exec(s))) {
                c.attrs.push({ name: m[1], op: m[2] || null, value: m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[5] });
            } else if (s.startsWith(':not(')) {
                let depth = 0, k = 4;
                for (; k < s.length; k++) { if (s[k] === '(') depth++; else if (s[k] === ')') { depth--; if (!depth) break; } }
                if (k >= s.length) bad();
                c.nots.push(compileSelector(s.slice(5, k)));
                s = s.slice(k + 1);
                continue;
            } else if ((m = /^:first-child/.exec(s))) c.first = true;
            else if ((m = /^:last-child/.exec(s))) c.last = true;
            else bad();
            s = s.slice(m[0].length);
        }
        return c;
    };
    const list = splitTop(selector, ',').map((part) => {
        const src = part.trim();
        if (!src) bad();
        const steps = [];
        let comb = null;
        let buf = '';
        let depth = 0;
        const flush = () => { if (buf) { steps.push({ comb, c: compound(buf) }); comb = null; buf = ''; } };
        for (let k = 0; k < src.length; k++) {
            const ch = src[k];
            if (ch === '(' || ch === '[') depth++;
            if (ch === ')' || ch === ']') depth--;
            if (depth === 0 && (ch === '>' || ch === '+' || ch === '~' || /\s/.test(ch))) {
                if (buf) flush();
                if (ch === '>' || ch === '+' || ch === '~') comb = ch;
                else if (!comb && steps.length) comb = ' ';
                continue;
            }
            buf += ch;
        }
        flush();
        if (!steps.length || comb) bad();
        steps[0].comb = null;
        return steps;
    });
    selectorCache.set(selector, list);
    return list;
}

const prevElement = (el) => { const p = el.parentNode; if (!p) return null; const sib = p.childNodes; for (let k = A.indexOf.call(sib, el) - 1; k >= 0; k--) if (sib[k].nodeType === 1) return sib[k]; return null; };
const nextElement = (el) => { const p = el.parentNode; if (!p) return null; const sib = p.childNodes; for (let k = A.indexOf.call(sib, el) + 1; k < sib.length; k++) if (sib[k].nodeType === 1) return sib[k]; return null; };

function matchCompound(el, c) {
    if (!el || el.nodeType !== 1) return false;
    if (c.tag && el.localName.toLowerCase() !== c.tag) return false;
    if (c.id && el.getAttribute('id') !== c.id) return false;
    if (c.classes.length) { const cls = el._classSet(); for (const k of c.classes) if (!cls.has(k)) return false; }
    for (const a of c.attrs) {
        const v = el.getAttribute(a.name);
        if (v === null) return false;
        if (!a.op) continue;
        if (a.op === '=' && v !== a.value) return false;
        if (a.op === '^=' && !(a.value && v.startsWith(a.value))) return false;
        if (a.op === '$=' && !(a.value && v.endsWith(a.value))) return false;
        if (a.op === '*=' && !(a.value && v.includes(a.value))) return false;
        if (a.op === '~=' && !v.split(/\s+/).includes(a.value)) return false;
        if (a.op === '|=' && !(v === a.value || v.startsWith(a.value + '-'))) return false;
    }
    for (const not of c.nots) if (matchList(el, not)) return false;
    if (c.first && prevElement(el)) return false;
    if (c.last && nextElement(el)) return false;
    return true;
}

function matchSteps(el, steps, k) {
    if (!matchCompound(el, steps[k].c)) return false;
    if (k === 0) return true;
    const comb = steps[k].comb;
    if (comb === '>') return matchSteps(el.parentNode, steps, k - 1);
    if (comb === ' ') { for (let p = el.parentNode; p && p.nodeType === 1; p = p.parentNode) if (matchSteps(p, steps, k - 1)) return true; return false; }
    if (comb === '+') { const s = prevElement(el); return !!s && matchSteps(s, steps, k - 1); }
    for (let s = prevElement(el); s; s = prevElement(s)) if (matchSteps(s, steps, k - 1)) return true;
    return false;
}

const matchList = (el, list) => list.some((steps) => matchSteps(el, steps, steps.length - 1));

// ---------------------------------------------------------------- eventos
function makeEvent(type, init = {}) {
    const ev = {
        type, target: null, currentTarget: null, eventPhase: 0, timeStamp: 0,
        bubbles: true, cancelable: true, defaultPrevented: false, isTrusted: true,
        _stop: false, _stopNow: false, _passive: false,
        preventDefault() { if (this.cancelable && !this._passive) this.defaultPrevented = true; },
        stopPropagation() { this._stop = true; },
        stopImmediatePropagation() { this._stop = true; this._stopNow = true; },
        composedPath() { return this._path ? this._path.slice() : []; }
    };
    Object.assign(ev, init);
    return ev;
}

/** Ouvintes de um alvo (nó, document ou janela). `self` é o que o ouvinte recebe em currentTarget/this. */
function listenerStore() { return Object.create(null); }
function addListener(store, type, fn, opts) {
    if (typeof fn !== 'function' && !(fn && typeof fn.handleEvent === 'function')) return;
    const capture = typeof opts === 'boolean' ? opts : !!(opts && opts.capture);
    const list = store[type] || (store[type] = []);
    if (list.some((l) => l.fn === fn && l.capture === capture)) return;
    list.push({ fn, capture, once: !!(opts && typeof opts === 'object' && opts.once), passive: !!(opts && typeof opts === 'object' && opts.passive) });
}
function removeListener(store, type, fn, opts) {
    const capture = typeof opts === 'boolean' ? opts : !!(opts && opts.capture);
    const list = store[type];
    if (!list) return;
    const k = list.findIndex((l) => l.fn === fn && l.capture === capture);
    if (k >= 0) list.splice(k, 1);
}
function invoke(node, ev, phase) {
    const store = node._listeners;
    const list = store && store[ev.type];
    if (!list || !list.length) return;
    ev.currentTarget = node._self ? node._self() : node;
    ev.eventPhase = phase;
    for (const l of list.slice()) {
        if (phase === 1 && !l.capture) continue;
        if (phase === 3 && l.capture) continue;
        if (list.indexOf(l) < 0) continue; // removido por um ouvinte anterior
        if (l.once) list.splice(list.indexOf(l), 1);
        ev._passive = l.passive;
        if (typeof l.fn === 'function') l.fn.call(ev.currentTarget, ev); else l.fn.handleEvent(ev);
        ev._passive = false;
        if (ev._stopNow) break;
    }
}
/** Captura (janela → pai do alvo), alvo, borbulha (pai → janela). A janela só entra se o alvo estiver no documento. */
function dispatchEvent(target, ev, winNode) {
    const path = [];
    if (target === winNode) path.push(winNode);
    else {
        for (let n = target; n; n = n.parentNode) path.push(n);
        if (path[path.length - 1].nodeType === 9) path.push(winNode);
    }
    ev.target = target._self ? target._self() : target;
    ev._path = path.map((n) => (n._self ? n._self() : n));
    for (let k = path.length - 1; k >= 1 && !ev._stop; k--) invoke(path[k], ev, 1);
    if (!ev._stop) { invoke(path[0], ev, 2); }
    if (ev.bubbles) for (let k = 1; k < path.length && !ev._stop; k++) invoke(path[k], ev, 3);
    ev.currentTarget = null;
    ev.eventPhase = 0;
    return !ev.defaultPrevented;
}

// ---------------------------------------------------------------- estilo
/** CSSStyleDeclaration falso: propriedades camelCase e kebab, cssText, setProperty; cada escrita soma em owner._styleWrites. */
function makeStyle(owner) {
    const props = new Map(); // nome kebab -> valor, em ordem de escrita
    const wrote = () => { owner._styleWrites++; if (!owner._attrs.has('style')) owner._attrs.set('style', ''); };
    const setOne = (name, value) => {
        const v = value === null || value === undefined ? '' : String(value).trim();
        if (v === '') props.delete(name); else props.set(name, v);
    };
    const parse = (text) => {
        props.clear();
        for (const decl of splitTop(String(text || ''), ';')) {
            const k = decl.indexOf(':');
            if (k > 0) setOne(decl.slice(0, k).trim().toLowerCase().startsWith('--') ? decl.slice(0, k).trim() : decl.slice(0, k).trim().toLowerCase(), decl.slice(k + 1).replace(/!important\s*$/i, ''));
        }
    };
    const cssText = () => [...props].map(([k, v]) => `${k}: ${v};`).join(' ');
    const api = {
        setProperty(name, value) { wrote(); setOne(String(name), value); },
        removeProperty(name) { wrote(); const old = props.get(String(name)) || ''; props.delete(String(name)); return old; },
        getPropertyValue(name) { return props.get(String(name)) || ''; },
        item(k) { return [...props.keys()][k] || ''; }
    };
    const proxy = new Proxy(api, {
        get(t, k) {
            if (typeof k !== 'string') return undefined;
            if (k === 'cssText') return cssText();
            if (k === 'length') return props.size;
            if (k === '_parse') return (text) => { wrote(); parse(text); };
            if (k === '_props') return props;
            if (Object.prototype.hasOwnProperty.call(api, k)) return api[k];
            return props.get(k.startsWith('--') ? k : kebab(k)) || '';
        },
        set(t, k, v) {
            if (typeof k !== 'string') return true;
            wrote();
            if (k === 'cssText') parse(v);
            else setOne(k.startsWith('--') ? k : kebab(k), v);
            return true;
        },
        has(t, k) { return typeof k === 'string'; }
    });
    return proxy;
}

// ---------------------------------------------------------------- listas do DOM
// O que o querySelectorAll (NodeList estática), o childNodes (NodeList viva), o children e o getElementsBy* (HTMLCollection) devolvem.
// No navegador nenhuma delas é Array: sem find, findIndex, indexOf, map, filter, some, every, reduce, slice, concat, join, flatMap, at...
// (só length, índice, item(), mais forEach, entries, keys e values na NodeList, e a iteração; a HTMLCollection nem forEach tem, e o Safari 9
// só ganha forEach e a iteração pelo prelude.js do legado). O código da página (app.js, app.legacy.js, layout.js e faces.js, que rodam em vm
// com esses nomes de arquivo) vê só isso: `lista.find(...)` lança "is not a function", como no Chrome e no Safari. O teste e o resto deste
// arquivo, que são Node puro, seguem com os métodos de Array para conferir a árvore: chamar um deles de fora da página tem o mesmo efeito de
// Array.from(lista).<método>. O jeito certo na página continua valendo (Array.from, Array.prototype.slice.call, laço, for...of), e o
// resultado deles é um Array de verdade (Symbol.species). Os que mudam a lista (push, splice...) ficam livres: são o que a própria árvore usa.
const PAGE_FILES = /\b(?:layout|faces|app(?:\.legacy)?)\.js:\d+:\d+/;
function calledFromPage() {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 5;
    const stack = String(new Error().stack).split('\n').slice(1);
    Error.stackTraceLimit = limit;
    // quadros: [0] calledFromPage, [1] o getter, [2] quem leu a propriedade
    return PAGE_FILES.test(stack[2] || '');
}
const NOT_ON_DOM_LISTS = ['find', 'findIndex', 'findLast', 'findLastIndex', 'indexOf', 'lastIndexOf', 'includes', 'map', 'filter', 'some', 'every', 'reduce', 'reduceRight',
    'slice', 'concat', 'join', 'flatMap', 'flat', 'at', 'sort', 'reverse', 'fill', 'copyWithin', 'toSorted', 'toReversed', 'toSpliced', 'with'];
function hideFromPage(Cls, names) {
    for (const name of names) {
        const impl = Array.prototype[name];
        if (!impl) continue;
        Object.defineProperty(Cls.prototype, name, {
            configurable: true,
            get() { return calledFromPage() ? undefined : (...args) => impl.apply(Array.from(this), args); }
        });
    }
}
class FakeNodeList extends Array {
    static get [Symbol.species]() { return Array; }
    item(i) { return this[i] || null; }
}
class FakeHTMLCollection extends Array {
    static get [Symbol.species]() { return Array; }
    item(i) { return this[i] || null; }
}
hideFromPage(FakeNodeList, NOT_ON_DOM_LISTS);
hideFromPage(FakeHTMLCollection, NOT_ON_DOM_LISTS.concat(['forEach', 'entries', 'keys', 'values']));
const fromArray = (Cls, list) => { const out = new Cls(); for (const x of list) out.push(x); return out; };
// A árvore por dentro: os mesmos métodos de Array, sem passar pelo getter que olha a pilha (cada leitura custaria uma Error)
const A = Array.prototype;

// ---------------------------------------------------------------- nós
class FakeNode {
    constructor(doc, nodeType, nodeName) {
        this.ownerDocument = doc;
        this.nodeType = nodeType;
        this.nodeName = nodeName;
        this.parentNode = null;
        this.childNodes = new FakeNodeList();
    }
    get parentElement() { const p = this.parentNode; return p && p.nodeType === 1 ? p : null; }
    get firstChild() { return this.childNodes[0] || null; }
    get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
    get nextSibling() { const p = this.parentNode; return p ? p.childNodes[A.indexOf.call(p.childNodes, this) + 1] || null : null; }
    get previousSibling() { const p = this.parentNode; return p ? p.childNodes[A.indexOf.call(p.childNodes, this) - 1] || null : null; }
    get children() { return fromArray(FakeHTMLCollection, A.filter.call(this.childNodes, (c) => c.nodeType === 1)); }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { const c = this.children; return c[c.length - 1] || null; }
    get childElementCount() { return this.children.length; }
    get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n.nodeType === 9; }
    get textContent() { return A.map.call(this.childNodes, (c) => (c.nodeType === 8 ? '' : c.textContent)).join(''); }
    set textContent(v) {
        for (const c of this.childNodes) c.parentNode = null;
        this.childNodes.length = 0; // a NodeList é viva: a mesma lista segue valendo para quem a guardou
        const s = v === null || v === undefined ? '' : String(v);
        if (s) this.appendChild(this.ownerDocument.createTextNode(s));
    }
    hasChildNodes() { return this.childNodes.length > 0; }
    contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
    _adopt(c) {
        if (c.contains(this)) throw new Error('HierarchyRequestError: o nó contém o novo pai');
        if (c.parentNode) c.parentNode.removeChild(c);
        c.parentNode = this;
        return c;
    }
    appendChild(c) {
        if (c.nodeType === 11) { for (const k of A.slice.call(c.childNodes)) this.appendChild(k); return c; }
        this.childNodes.push(this._adopt(c));
        return c;
    }
    insertBefore(c, ref) {
        if (!ref) return this.appendChild(c);
        if (ref.parentNode !== this) throw new Error('NotFoundError: insertBefore com referência de outro pai');
        if (c.nodeType === 11) { for (const k of A.slice.call(c.childNodes)) this.insertBefore(k, ref); return c; }
        if (c === ref) return c;
        this._adopt(c);
        this.childNodes.splice(A.indexOf.call(this.childNodes, ref), 0, c);
        return c;
    }
    removeChild(c) {
        const k = A.indexOf.call(this.childNodes, c);
        if (k < 0) throw new Error('NotFoundError: removeChild de quem não é filho');
        this.childNodes.splice(k, 1);
        c.parentNode = null;
        return c;
    }
    replaceChild(n, old) {
        if (old.parentNode !== this) throw new Error('NotFoundError: replaceChild de quem não é filho');
        if (n === old) return old;
        this.insertBefore(n, old);
        this.removeChild(old);
        return old;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    querySelectorAll(selector) {
        const list = compileSelector(String(selector));
        const out = new FakeNodeList();
        const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType !== 1) continue; if (matchList(c, list)) out.push(c); walk(c); } };
        walk(this);
        return out;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

class FakeText extends FakeNode {
    constructor(doc, text, type = 3) { super(doc, type, type === 3 ? '#text' : '#comment'); this.data = String(text); }
    get nodeValue() { return this.data; }
    set nodeValue(v) { this.data = String(v); }
    get textContent() { return this.data; }
    set textContent(v) { this.data = String(v); }
    get length() { return this.data.length; }
    cloneNode() { return new FakeText(this.ownerDocument, this.data, this.nodeType); }
}

class FakeFragment extends FakeNode {
    constructor(doc) { super(doc, 11, '#document-fragment'); }
    cloneNode(deep) { const f = new FakeFragment(this.ownerDocument); if (deep) for (const c of this.childNodes) f.appendChild(c.cloneNode(true)); return f; }
}

const STRING_PROPS = { id: 'id', title: 'title', alt: 'alt', src: 'src', href: 'href', name: 'name', content: 'content', placeholder: 'placeholder', lang: 'lang', rel: 'rel', htmlFor: 'for' };
const BOOL_PROPS = ['hidden', 'disabled', 'required', 'readOnly', 'multiple', 'autofocus'];

class FakeElement extends FakeNode {
    constructor(doc, localName, ns = HTML_NS) {
        super(doc, 1, ns === HTML_NS ? String(localName).toUpperCase() : String(localName));
        this.localName = ns === HTML_NS ? String(localName).toLowerCase() : String(localName);
        this.namespaceURI = ns;
        this._attrs = new Map();
        this._listeners = listenerStore();
        this._styleWrites = 0;
        this._style = null;
        this._dataset = null;
        this._value = undefined;
        this.checked = false;
        this._box = null; // () => { w, h } medido pelo harness (palco, <html>, HUD)
    }
    get tagName() { return this.nodeName; }
    // ---- atributos
    get attributes() { return fromArray(FakeHTMLCollection, [...this._attrs.keys()].map((name) => ({ name, value: this.getAttribute(name) }))); } // NamedNodeMap: como a HTMLCollection, índice e length
    getAttribute(k) {
        k = String(k);
        if (!this._attrs.has(k)) return null;
        return k === 'style' ? this.style.cssText : this._attrs.get(k);
    }
    setAttribute(k, v) {
        k = String(k);
        if (k === 'style') { this._attrs.set('style', ''); this.style._parse(v); return; }
        this._attrs.set(k, String(v));
    }
    removeAttribute(k) {
        k = String(k);
        if (!this._attrs.has(k)) return;
        this._attrs.delete(k);
        if (k === 'style') { this._styleWrites++; this.style._props.clear(); }
    }
    hasAttribute(k) { return this._attrs.has(String(k)); }
    getAttributeNames() { return [...this._attrs.keys()]; }
    toggleAttribute(k, force) { const on = force === undefined ? !this.hasAttribute(k) : !!force; if (on) this.setAttribute(k, ''); else this.removeAttribute(k); return on; }
    // ---- classes, dataset, estilo
    _classSet() { return new Set(String(this._attrs.get('class') || '').split(/\s+/).filter(Boolean)); }
    get className() { return this._attrs.get('class') || ''; }
    set className(v) { this.setAttribute('class', v === null || v === undefined ? '' : String(v)); }
    get classList() {
        const el = this;
        const write = (set) => el.setAttribute('class', [...set].join(' '));
        return {
            add(...cs) { const s = el._classSet(); for (const c of cs) s.add(String(c)); write(s); },
            remove(...cs) { const s = el._classSet(); for (const c of cs) s.delete(String(c)); if (el.hasAttribute('class')) write(s); },
            contains(c) { return el._classSet().has(String(c)); },
            toggle(c, force) { const s = el._classSet(); const on = force === undefined ? !s.has(c) : !!force; if (on) s.add(c); else s.delete(c); write(s); return on; },
            replace(a, b) { const s = el._classSet(); if (!s.has(a)) return false; s.delete(a); s.add(b); write(s); return true; },
            item(k) { return [...el._classSet()][k] || null; },
            get length() { return el._classSet().size; },
            get value() { return el.className; },
            [Symbol.iterator]() { return [...el._classSet()][Symbol.iterator](); }
        };
    }
    get dataset() {
        if (this._dataset) return this._dataset;
        const el = this;
        const attrName = (k) => 'data-' + kebab(String(k));
        this._dataset = new Proxy({}, {
            get(t, k) { if (typeof k !== 'string') return undefined; const v = el.getAttribute(attrName(k)); return v === null ? undefined : v; },
            set(t, k, v) { el.setAttribute(attrName(k), String(v)); return true; },
            deleteProperty(t, k) { el.removeAttribute(attrName(k)); return true; },
            has(t, k) { return typeof k === 'string' && el.hasAttribute(attrName(k)); },
            ownKeys() { return [...el._attrs.keys()].filter((a) => a.startsWith('data-')).map((a) => camel(a.slice(5))); },
            getOwnPropertyDescriptor(t, k) { const v = el.getAttribute(attrName(k)); return v === null ? undefined : { value: v, writable: true, enumerable: true, configurable: true }; }
        });
        return this._dataset;
    }
    get style() {
        if (!this._style) this._style = makeStyle(this);
        return this._style;
    }
    // ---- propriedades refletidas
    get tabIndex() { const v = parseInt(this._attrs.get('tabindex'), 10); return Number.isFinite(v) ? v : (/^(button|a|input|select|textarea)$/.test(this.localName) ? 0 : -1); }
    set tabIndex(v) { this.setAttribute('tabindex', String(Number(v) | 0)); }
    get type() { return this._attrs.get('type') || (this.localName === 'button' ? 'submit' : this.localName === 'input' ? 'text' : ''); }
    set type(v) { this.setAttribute('type', v); }
    get draggable() { return this._attrs.get('draggable') === 'true'; }
    set draggable(v) { this.setAttribute('draggable', v ? 'true' : 'false'); }
    get value() { return this._value !== undefined ? this._value : (this._attrs.get('value') || ''); }
    set value(v) { this._value = v === null || v === undefined ? '' : String(v); }
    // ---- conteúdo
    get innerHTML() { return A.map.call((this.localName === 'template' && this.content ? this.content : this).childNodes, serialize).join(''); }
    set innerHTML(v) {
        const box = this.localName === 'template' && this.content ? this.content : this;
        for (const c of box.childNodes) c.parentNode = null;
        box.childNodes.length = 0;
        parseHtml(this.ownerDocument, String(v === null || v === undefined ? '' : v), box);
    }
    get outerHTML() { return serialize(this); }
    cloneNode(deep) {
        const c = this.ownerDocument._make(this.localName, this.namespaceURI);
        for (const [k, v] of this._attrs) { if (k === 'style') c.setAttribute('style', this.style.cssText); else c._attrs.set(k, v); }
        c._styleWrites = 0;
        if (deep) {
            for (const ch of this.childNodes) c.appendChild(ch.cloneNode(true));
            if (this.content && c.content) for (const ch of this.content.childNodes) c.content.appendChild(ch.cloneNode(true));
        }
        return c;
    }
    matches(selector) { return matchList(this, compileSelector(String(selector))); }
    closest(selector) { const list = compileSelector(String(selector)); for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (matchList(n, list)) return n; return null; }
    // ---- eventos e foco
    addEventListener(type, fn, opts) { addListener(this._listeners, type, fn, opts); }
    removeEventListener(type, fn, opts) { removeListener(this._listeners, type, fn, opts); }
    dispatchEvent(ev) { return this.ownerDocument._dispatch(this, ev); }
    click() { this.ownerDocument._dispatch(this, makeEvent('click', { button: 0 })); }
    focus() { this.ownerDocument._focus(this); }
    blur() { this.ownerDocument._blur(this); }
    select() {}
    scrollIntoView() {}
    setPointerCapture() {}
    releasePointerCapture() {}
    hasPointerCapture() { return false; }
    // ---- caixas
    _rendered() {
        if (!this.isConnected) return false;
        for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (n._attrs.has('hidden')) return false;
        return true;
    }
    _size() {
        if (!this._rendered()) return { w: 0, h: 0 };
        if (this._box) return this._box();
        return { w: pxOf(this.style.width) || 0, h: pxOf(this.style.height) || 0 };
    }
    get offsetWidth() { return this._size().w; }
    get offsetHeight() { return this._size().h; }
    get clientWidth() { return this._size().w; }
    get clientHeight() { return this._size().h; }
    get scrollWidth() { return this._size().w; }
    get scrollHeight() {
        // Caixa flex com row-gap (a detecção do detectFlexGap): sem gap em flex, os filhos vazios somam 0
        const gap = pxOf(this.style.rowGap);
        if (gap !== null && /flex/.test(this.style.display)) return this.ownerDocument._env.flexGap ? gap * Math.max(0, this.children.length - 1) : 0;
        return this._size().h;
    }
    get offsetParent() { return this._rendered() && this.localName !== 'body' ? this.parentElement : null; }
    /** Aproximação: soma os left/top em px do nó e dos ancestrais (o deck posiciona tudo em absoluto no palco). */
    getBoundingClientRect() {
        let x = 0, y = 0;
        for (let n = this; n && n.nodeType === 1; n = n.parentNode) { x += pxOf(n.style.left) || 0; y += pxOf(n.style.top) || 0; }
        const s = this._size();
        return { left: x, top: y, right: x + s.w, bottom: y + s.h, width: s.w, height: s.h, x, y };
    }
}
for (const [prop, attr] of Object.entries(STRING_PROPS)) {
    Object.defineProperty(FakeElement.prototype, prop, {
        get() { return this._attrs.get(attr) || ''; },
        set(v) { this.setAttribute(attr, v === null || v === undefined ? '' : String(v)); },
        configurable: true
    });
}
for (const prop of BOOL_PROPS) {
    const attr = prop.toLowerCase();
    Object.defineProperty(FakeElement.prototype, prop, {
        get() { return this._attrs.has(attr); },
        set(v) { if (v) this.setAttribute(attr, ''); else this.removeAttribute(attr); },
        configurable: true
    });
}

class FakeTemplate extends FakeElement {
    // propriedade própria: o `content` do protótipo é o atributo do <meta>
    constructor(doc) { super(doc, 'template', HTML_NS); Object.defineProperty(this, 'content', { value: new FakeFragment(doc), enumerable: true }); }
}

// ---------------------------------------------------------------- documento
function makeDocument(env, winNode) {
    const doc = new FakeNode(null, 9, '#document');
    doc.ownerDocument = null;
    doc._env = env;
    doc._listeners = listenerStore();
    doc._make = (name, ns) => (ns === HTML_NS && String(name).toLowerCase() === 'template' ? new FakeTemplate(doc) : new FakeElement(doc, name, ns));
    doc.createElement = (tag) => doc._make(String(tag), HTML_NS);
    doc.createElementNS = (ns, tag) => doc._make(String(tag), ns || HTML_NS);
    doc.createTextNode = (t) => new FakeText(doc, t);
    doc.createComment = (t) => new FakeText(doc, t, 8);
    doc.createDocumentFragment = () => new FakeFragment(doc);
    doc.importNode = (n, deep) => n.cloneNode(!!deep);
    doc.getElementById = (id) => {
        id = String(id);
        const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType !== 1) continue; if (c._attrs.get('id') === id) return c; const r = walk(c); if (r) return r; } return null; };
        return walk(doc);
    };
    doc.getElementsByTagName = (tag) => fromArray(FakeHTMLCollection, doc.querySelectorAll(String(tag)));
    doc.getElementsByClassName = (c) => fromArray(FakeHTMLCollection, doc.querySelectorAll(String(c).trim().split(/\s+/).map((x) => '.' + x).join('')));
    Object.defineProperty(doc, 'documentElement', { get: () => doc.children[0] || null });
    Object.defineProperty(doc, 'head', { get: () => (doc.documentElement && doc.documentElement.children.find((c) => c.localName === 'head')) || null });
    Object.defineProperty(doc, 'body', { get: () => (doc.documentElement && doc.documentElement.children.find((c) => c.localName === 'body')) || null });
    doc.visibilityState = 'visible';
    doc.hidden = false;
    doc.readyState = 'complete';
    doc.fullscreenElement = null;
    doc.addEventListener = (type, fn, opts) => addListener(doc._listeners, type, fn, opts);
    doc.removeEventListener = (type, fn, opts) => removeListener(doc._listeners, type, fn, opts);
    doc._dispatch = (target, ev) => dispatchEvent(target, ev, winNode);
    doc.dispatchEvent = (ev) => dispatchEvent(doc, ev, winNode);
    let active = null;
    Object.defineProperty(doc, 'activeElement', { get: () => (active && active.isConnected ? active : doc.body) });
    doc._focus = (el) => { if (el && el.isConnected) active = el; };
    doc._blur = (el) => { if (active === el) active = null; };
    return doc;
}

// ---------------------------------------------------------------- relógio
function makeClock(start) {
    let now = start;
    let seq = 0;
    const queue = [];
    return {
        now: () => now,
        add(fn, ms, args, every) {
            const id = ++seq;
            const wait = Math.max(0, Number(ms) || 0);
            queue.push({ id, at: now + wait, fn, args: args || [], every: every ? Math.max(1, wait) : 0 });
            return id;
        },
        clear(id) { const k = queue.findIndex((t) => t.id === id); if (k >= 0) queue.splice(k, 1); },
        /** Avança `ms` rodando, em ordem de hora e de criação, tudo o que vence até lá (call roda cada um no contexto). */
        run(ms, call) {
            const end = now + Math.max(0, Number(ms) || 0);
            for (let guard = 0; ; guard++) {
                if (guard > 200000) throw new Error('relógio falso: temporizadores demais num tick (laço?)');
                let best = -1;
                for (let k = 0; k < queue.length; k++) if (best < 0 || queue[k].at < queue[best].at || (queue[k].at === queue[best].at && queue[k].id < queue[best].id)) best = k;
                if (best < 0 || queue[best].at > end) break;
                const t = queue[best];
                now = Math.max(now, t.at);
                if (t.every) t.at = now + t.every; else queue.splice(best, 1);
                if (typeof t.fn !== 'function') throw new Error('relógio falso: setTimeout com texto não é suportado');
                call(t.fn, t.args);
            }
            now = end;
        },
        pending: () => queue.length
    };
}

// ---------------------------------------------------------------- deck
function memoryStorage(backing) {
    const has = (k) => Object.prototype.hasOwnProperty.call(backing, k);
    return {
        getItem: (k) => (has(String(k)) ? String(backing[k]) : null),
        setItem: (k, v) => { backing[String(k)] = String(v); },
        removeItem: (k) => { delete backing[String(k)]; },
        clear: () => { for (const k of Object.keys(backing)) delete backing[k]; },
        key: (n) => Object.keys(backing)[n] === undefined ? null : Object.keys(backing)[n],
        get length() { return Object.keys(backing).length; }
    };
}

/**
 * Sobe o deck inteiro no DOM falso. Opções (todas opcionais):
 *  w, h            palco (#deck-grid-wrap), janela e <html> em px (1024 × 768)
 *  screen          { width, height } da tela (1024 × 768)
 *  safe            [t, r, b, l]: o padding computado do #safe-probe ([0, 0, 0, 0])
 *  standalone      navigator.standalone (iOS pela Tela de Início)
 *  envSupported    CSS.supports de env()/constant() (false no Safari 9)
 *  noGrid          CSS.supports('display', 'grid') falso (iPad 2)
 *  noFlexGap       sem gap em flex: a caixa do detectFlexGap mede 0 (iPad 2, Chrome 81)
 *  storage         itens iniciais do localStorage (copiados; d.storage é o objeto por trás)
 *  hudHeight       offsetHeight do #hardware-hud quando visível (39)
 *  legacy          carrega o app.legacy.js (com o prelude) no lugar do app.js
 *  session         resposta do /api/session ({ role: 'device' }; { role: 'guest' } abre a tela de PIN)
 *  api             { '/caminho': resposta | (url, opts) => resposta } por cima das rotas padrão
 *  connect         abre o WebSocket no fim do boot (true)
 *  now             hora inicial do relógio falso (ms desde 1970)
 *  search          location.search ('')
 *  parent          true: a janela tem um pai falso (win.parent = { posted, postMessage }), como o deck dentro do iframe do
 *                  gerenciador; sem a opção, win.parent = win (janela de topo). d.posted() devolve o que o deck mandou ao pai
 *                  e d.message(data, { origin, source }) entrega um evento `message` à janela (origem 'http://deck.test'
 *                  e fonte win.parent por padrão)
 */
function loadDeck(opts = {}) {
    const o = Object.assign({
        w: 1024, h: 768, screen: { width: 1024, height: 768 }, safe: [0, 0, 0, 0], standalone: false, envSupported: true,
        noGrid: false, noFlexGap: false, storage: {}, hudHeight: 39, legacy: false, session: { role: 'device' },
        api: {}, connect: true, now: START_EPOCH, search: '', parent: false
    }, opts);
    const state = { w: o.w, h: o.h, safe: o.safe.slice() };
    const env = { flexGap: !o.noFlexGap };
    const clock = makeClock(o.now);
    const storage = Object.assign({}, o.storage);
    const sessionBacking = {};
    const sockets = [];
    const fetches = [];
    const errors = [];
    let reloads = 0;

    const sandbox = {};
    const ctx = vm.createContext(sandbox, { name: 'deck', microtaskMode: 'afterEvaluate' });
    const win = vm.runInContext('globalThis.window = globalThis; globalThis.self = globalThis; globalThis', ctx);
    const winNode = { nodeType: 0, parentNode: null, _listeners: listenerStore(), _self: () => win };

    // Entrada do teste no contexto: a chamada roda dentro de um script, e as microtarefas drenam no fim dele
    let pending = null;
    sandbox.__deckFakeCall = () => { const c = pending; pending = null; return c.fn.apply(c.self, c.args); };
    const trampoline = new vm.Script('__deckFakeCall()', { filename: 'fake-deck-dom' });
    const callIn = (fn, self, args) => { pending = { fn, self, args: args || [] }; return trampoline.runInContext(ctx); };

    // Relógio: Date.now e new Date() seguem o relógio falso
    vm.runInContext(`(function (now) {
        var RealDate = Date;
        class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now()); } static now() { return now(); } }
        globalThis.Date = FakeDate;
    })`, ctx)(clock.now);

    // Documento a partir do index.html de verdade
    const doc = makeDocument(env, winNode);
    parseHtml(doc, fs.readFileSync(path.join(WEB, 'index.html'), 'utf8'), doc);
    const html = doc.documentElement;
    html._box = () => ({ w: state.w, h: state.h });
    const wrap = doc.getElementById('deck-grid-wrap');
    if (wrap) wrap._box = () => ({ w: state.w, h: state.h });
    const hud = doc.getElementById('hardware-hud');
    if (hud) hud._box = () => ({ w: state.w, h: o.hudHeight });

    // fetch com promessas do próprio contexto
    const routes = {
        '/api/session': () => o.session,
        '/api/status': () => ({ success: true, profile: null })
    };
    const respond = (url, init) => {
        const method = String((init && init.method) || 'GET').toUpperCase();
        const u = new URL(String(url), 'http://deck.test');
        fetches.push({ url: String(url), path: u.pathname, method, body: init && init.body !== undefined ? String(init.body) : undefined });
        const route = Object.prototype.hasOwnProperty.call(o.api, u.pathname) ? o.api[u.pathname] : routes[u.pathname];
        if (route === undefined) return { status: 404, body: JSON.stringify({ success: false, error: 'não encontrado' }) };
        const r = typeof route === 'function' ? route(String(url), init || {}) : route;
        if (r && r.__status) return { status: r.__status, body: r.body === undefined ? '' : (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)) };
        return { status: 200, body: r === undefined || r === null ? '' : JSON.stringify(r) };
    };
    const fetchFn = vm.runInContext(`(function (respond) {
        return function fetch(url, init) {
            return new Promise(function (resolve) {
                var r = respond(url, init);
                resolve({ ok: r.status >= 200 && r.status < 300, status: r.status,
                    text: function () { return Promise.resolve(r.body); },
                    json: function () { return Promise.resolve().then(function () { return JSON.parse(r.body); }); } });
            });
        };
    })`, ctx)(respond);

    class FakeWebSocket {
        constructor(url) {
            this.url = String(url);
            this.readyState = 0;
            this.sent = [];
            this.onopen = this.onmessage = this.onclose = this.onerror = null;
            sockets.push(this);
        }
        send(data) {
            if (this.readyState === 0) throw new Error('InvalidStateError: o socket ainda está abrindo');
            if (this.readyState === 1) this.sent.push(String(data));
        }
        close() {
            if (this.readyState >= 2) return;
            this.readyState = 3;
            clock.add(() => { if (typeof this.onclose === 'function') this.onclose({ type: 'close', code: 1000, wasClean: true }); }, 0);
        }
    }
    Object.assign(FakeWebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
    Object.assign(FakeWebSocket.prototype, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });

    const PAD = { paddingTop: 0, paddingRight: 1, paddingBottom: 2, paddingLeft: 3 };
    const PAD_CSS = { 'padding-top': 0, 'padding-right': 1, 'padding-bottom': 2, 'padding-left': 3 };
    const getComputedStyle = (el) => {
        const probe = el && el.nodeType === 1 && el.getAttribute('id') === 'safe-probe';
        const st = el && el.style;
        return new Proxy({}, {
            get(t, k) {
                if (k === 'getPropertyValue') return (name) => (probe && PAD_CSS[name] !== undefined ? state.safe[PAD_CSS[name]] + 'px' : (st ? st.getPropertyValue(String(name)) : ''));
                if (typeof k !== 'string') return undefined;
                if (probe && PAD[k] !== undefined) return state.safe[PAD[k]] + 'px';
                return st ? st[k] : '';
            }
        });
    };
    const supports = (a, b) => {
        const text = b === undefined ? String(a) : String(a) + ':' + String(b);
        if (/env\(|constant\(/.test(text)) return !!o.envSupported;
        if (/display\s*:\s*(inline-)?grid/.test(text)) return !o.noGrid;
        return true;
    };

    Object.assign(sandbox, {
        document: doc,
        navigator: { userAgent: UA, standalone: !!o.standalone, language: 'pt-BR', languages: ['pt-BR'], onLine: true, maxTouchPoints: 5 },
        screen: { width: o.screen.width, height: o.screen.height, availWidth: o.screen.width, availHeight: o.screen.height },
        location: {
            protocol: 'http:', host: 'deck.test', hostname: 'deck.test', port: '', pathname: '/', search: String(o.search), hash: '',
            origin: 'http://deck.test', href: 'http://deck.test/', reload: () => { reloads++; }
        },
        localStorage: memoryStorage(storage),
        sessionStorage: memoryStorage(sessionBacking),
        fetch: fetchFn,
        WebSocket: FakeWebSocket,
        CSS: { supports },
        getComputedStyle,
        matchMedia: (q) => ({ matches: false, media: String(q), onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }),
        setTimeout: (fn, ms, ...args) => clock.add(fn, ms, args),
        clearTimeout: (id) => clock.clear(id),
        setInterval: (fn, ms, ...args) => clock.add(fn, ms, args, true),
        clearInterval: (id) => clock.clear(id),
        requestAnimationFrame: (fn) => clock.add(() => fn(clock.now()), FRAME_MS),
        cancelAnimationFrame: (id) => clock.clear(id),
        addEventListener: (type, fn, opt) => addListener(winNode._listeners, type, fn, opt),
        removeEventListener: (type, fn, opt) => removeListener(winNode._listeners, type, fn, opt),
        dispatchEvent: (ev) => dispatchEvent(winNode, ev, winNode),
        devicePixelRatio: 1,
        URL,
        console: {
            log: (...a) => console.log('[deck]', ...a),
            info: (...a) => console.log('[deck]', ...a),
            debug: () => {},
            warn: (...a) => console.warn('[deck]', ...a),
            error: (...a) => { errors.push(a.map(String).join(' ')); console.error('[deck]', ...a); }
        }
    });
    // Janela de topo: parent === window. Dentro do iframe do gerenciador (parent: true), o pai é um objeto que só anota o que recebe
    const posted = [];
    sandbox.parent = o.parent ? {
        postMessage: (m, target) => { posted.push({ m: JSON.parse(JSON.stringify(m)), o: target }); }
    } : win;
    for (const k of ['innerWidth', 'outerWidth']) Object.defineProperty(sandbox, k, { get: () => state.w, configurable: true });
    for (const k of ['innerHeight', 'outerHeight']) Object.defineProperty(sandbox, k, { get: () => state.h, configurable: true });

    vm.runInContext(fs.readFileSync(path.join(WEB, 'layout.js'), 'utf8'), ctx, { filename: 'layout.js' });
    vm.runInContext(fs.readFileSync(path.join(WEB, 'faces.js'), 'utf8'), ctx, { filename: 'faces.js' });
    const appFile = o.legacy ? 'app.legacy.js' : 'app.js';
    vm.runInContext(fs.readFileSync(path.join(WEB, appFile), 'utf8'), ctx, { filename: appFile });

    const socket = () => sockets[sockets.length - 1] || null;
    if (o.connect && socket() && socket().readyState === 0) {
        const s = socket();
        s.readyState = 1;
        if (typeof s.onopen === 'function') callIn(s.onopen, s, [{ type: 'open' }]);
    }

    const d = {
        ctx, win, doc, clock, sockets, fetches, errors,
        get reloads() { return reloads; },
        peek: (expr) => vm.runInContext(expr, ctx),
        storage,
        el: (id) => doc.getElementById(id),
        keys: () => { const g = doc.getElementById('deck-grid'); return g ? g.children : []; },
        socket,
        sent: () => sockets.reduce((all, s) => all.concat(s.sent.map((m) => JSON.parse(m))), []),
        serverSend(msg) {
            const s = socket();
            if (!s || s.readyState !== 1 || typeof s.onmessage !== 'function') throw new Error('serverSend: o deck não tem socket aberto');
            callIn(s.onmessage, s, [{ type: 'message', data: typeof msg === 'string' ? msg : JSON.stringify(msg) }]);
        },
        tick(ms) { clock.run(ms, (fn, args) => callIn(fn, undefined, args)); },
        resize(w, h, safe) {
            const flipped = (w > h) !== (state.w > state.h);
            state.w = w;
            state.h = h;
            if (safe) state.safe = safe.slice();
            callIn(() => {
                dispatchEvent(winNode, makeEvent('resize', { bubbles: false, cancelable: false }), winNode);
                if (flipped) dispatchEvent(winNode, makeEvent('orientationchange', { bubbles: false, cancelable: false }), winNode);
            });
        },
        /** Evento de ponteiro (toque por padrão) no alvo, com captura e borbulha até a janela; alvo 'window' = só a janela. */
        pointer(type, target, p = {}) {
            const node = target === 'window' || target === win ? winNode : target;
            if (!node) throw new Error('pointer: alvo inexistente');
            const down = type === 'pointerdown' || type === 'pointermove';
            const ev = makeEvent(type, {
                pointerId: p.id === undefined ? 1 : p.id, clientX: p.x || 0, clientY: p.y || 0, pageX: p.x || 0, pageY: p.y || 0,
                pointerType: p.pointerType || 'touch', isPrimary: p.isPrimary !== false, button: type === 'pointermove' ? -1 : (p.button || 0),
                buttons: down ? 1 : 0, bubbles: true, cancelable: type !== 'pointercancel', timeStamp: clock.now()
            });
            callIn(() => dispatchEvent(node, ev, winNode));
            return ev;
        },
        styleWrites: (el) => el._styleWrites,
        /** Mensagens que o deck mandou ao pai (postMessage): [{ m, o }], com `m` já clonada para fora do contexto. */
        posted: () => posted.slice(),
        /** Entrega um evento `message` à janela, com os dados recriados no contexto (como o clone estruturado do navegador). */
        message(data, ev = {}) {
            const inRealm = vm.runInContext('JSON', ctx).parse(JSON.stringify(data));
            const event = makeEvent('message', {
                data: inRealm, origin: ev.origin === undefined ? 'http://deck.test' : ev.origin,
                source: ev.source === undefined ? sandbox.parent : ev.source, bubbles: false, cancelable: false
            });
            callIn(() => dispatchEvent(winNode, event, winNode));
            return event;
        }
    };
    return d;
}

module.exports = { loadDeck, parseHtml, makeEvent };
