// Pisca no deck (server/web/app.js), sem navegador:
//  F2  bloco de estatística atualiza no lugar: imagem com o mesmo src não é recriada (GIF grande não é decodificado de
//      novo a cada atualização, o que no iPad 2 pode derrubar a página), conteúdo idêntico não mexe no DOM, o tamanho de
//      fonte do legado (px por JS) não é recalculado à toa
//  F5  loadProfile com a mesma estrutura (reconexão, salvamento no gerenciador) atualiza as teclas sem redesenhar a
//      grade; queda breve não escurece a tela; o texto do cartão não alterna a cada tentativa; primeira tentativa rápida
// Extrai funções do app.js pelo nome e roda em vm com um DOM falso mínimo. Uso: node deck-flicker.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const root = path.join(__dirname, '..', '..', '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const appSrc = read('server/web/app.js');

function grab(name) {
    const i = appSrc.indexOf(`function ${name}(`);
    if (i < 0) return null;
    const start = appSrc.slice(Math.max(0, i - 6), i) === 'async ' ? i - 6 : i;
    let depth = 0;
    for (let k = appSrc.indexOf('{', i); k < appSrc.length; k++) {
        if (appSrc[k] === '{') depth++;
        else if (appSrc[k] === '}') { depth--; if (!depth) return appSrc.slice(start, k + 1); }
    }
    return null;
}
const constValue = (name) => { const m = new RegExp(`const ${name} = (\\d+);`).exec(appSrc); return m ? Number(m[1]) : null; };
function need(names) {
    const missing = names.filter((n) => !grab(n));
    if (missing.length) { check(`app.js define ${missing.join(', ')}`, false); return null; }
    return names.map(grab).join('\n');
}

// ------------------------------------------------------------------
// DOM falso mínimo: elementos, texto, atributos; conta criações e trocas
// ------------------------------------------------------------------
const stats = { created: 0, replaced: 0, removed: 0, appended: 0, attrSets: 0, textSets: 0 };
class FakeNode {
    constructor(type, name, value) { this.nodeType = type; this.nodeName = name; this._value = value; this.childNodes = []; this.attributes = []; this.parentNode = null; this._style = {}; stats.created++; }
    get nodeValue() { return this._value; }
    set nodeValue(v) { this._value = v; stats.textSets++; }
    getAttribute(n) { const a = this.attributes.find((x) => x.name === n); return a ? a.value : null; }
    hasAttribute(n) { return this.attributes.some((x) => x.name === n); }
    setAttribute(n, v) { stats.attrSets++; const a = this.attributes.find((x) => x.name === n); if (a) a.value = String(v); else this.attributes.push({ name: n, value: String(v) }); }
    removeAttribute(n) { this.attributes = this.attributes.filter((x) => x.name !== n); }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.childNodes.push(c); stats.appended++; return c; }
    replaceChild(nw, old) { const i = this.childNodes.indexOf(old); if (nw.parentNode) nw.parentNode.removeChild(nw); this.childNodes[i] = nw; nw.parentNode = this; old.parentNode = null; stats.replaced++; return old; }
    removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); c.parentNode = null; stats.removed++; return c; }
    get style() { const self = this; return { get fontSize() { return self._style.fontSize || ''; }, set fontSize(v) { self._style.fontSize = v; } }; }
}
const el = (name, attrs, ...kids) => { const n = new FakeNode(1, name.toUpperCase()); for (const [k, v] of Object.entries(attrs || {})) n.attributes.push({ name: k, value: String(v) }); for (const c of kids) n.appendChild(typeof c === 'string' ? new FakeNode(3, '#text', c) : c); return n; };
const clone = (n) => { const c = n.nodeType === 1 ? new FakeNode(1, n.nodeName) : new FakeNode(n.nodeType, n.nodeName, n.nodeValue); c.attributes = n.attributes.map((a) => ({ ...a })); for (const k of n.childNodes) c.appendChild(clone(k)); return c; };
const fakeDocument = { importNode: (n) => clone(n) };
const summary = (pct, text, img) => el('div', {}, el('div', { class: 'key-stat-head' }, el('span', { class: 'key-stat-label' }, 'Claude')),
    el('div', { class: 'key-stat-meter has-img' }, el('img', { class: 'key-stat-meter-img', src: img, alt: '' }), el('div', { class: 'key-stat-meter-body' }, el('span', { class: 'key-stat-meter-k' }, text), el('div', { class: 'key-stat-bar' }, el('i', { style: `width:${pct}%;background:#f97316` })))));

// Elemento falso de tecla (classes, atributos, filhos, seletor de classe); conta os ouvintes ligados por tipo
function fakeKeyNode(tag) {
    const n = {
        tagName: tag.toUpperCase(), className: '', id: '', style: {}, dataset: {}, attrs: {}, listeners: {}, childNodes: [], parentNode: null, textContent: '',
        clientWidth: 400, clientHeight: 400,
        get firstChild() { return this.childNodes[0] || null; },
        set src(v) { this.setAttribute('src', v); }, get src() { return this.getAttribute('src') || ''; },
        setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, removeAttribute(k) { delete this.attrs[k]; },
        hasAttribute(k) { return k in this.attrs; },
        appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = this; this.childNodes.push(c); return c; },
        insertBefore(c, ref) { if (!ref) return this.appendChild(c); if (c.parentNode) c.remove(); c.parentNode = this; this.childNodes.splice(this.childNodes.indexOf(ref), 0, c); return c; },
        remove() { if (this.parentNode) { const sib = this.parentNode.childNodes; sib.splice(sib.indexOf(this), 1); this.parentNode = null; } },
        addEventListener(type) { this.listeners[type] = (this.listeners[type] || 0) + 1; },
        set innerHTML(v) { if (v) throw new Error('innerHTML com conteúdo não suportado no DOM falso'); for (const c of this.childNodes.slice()) c.remove(); },
        querySelector(sel) {
            const m = /^\.([\w-]+)(?::not\(\.([\w-]+)\))?$/.exec(sel);
            if (!m) throw new Error('seletor não suportado no DOM falso: ' + sel);
            const walk = (p) => {
                for (const c of p.childNodes) {
                    const cls = c.className.split(/\s+/);
                    if (cls.indexOf(m[1]) >= 0 && !(m[2] && cls.indexOf(m[2]) >= 0)) return c;
                    const deep = walk(c);
                    if (deep) return deep;
                }
                return null;
            };
            return walk(this);
        }
    };
    const has = (c) => n.className.split(/\s+/).indexOf(c) >= 0;
    n.classList = { contains: has, add: (c) => { if (!has(c)) n.className += ' ' + c; }, remove: (c) => { n.className = n.className.split(/\s+/).filter((x) => x !== c).join(' '); }, toggle: (c, on) => { if (on) n.classList.add(c); else n.classList.remove(c); } };
    return n;
}

(async () => {
    // ------------------------------------------------------------------
    // F2: morph no lugar
    // ------------------------------------------------------------------
    {
        const src = need(['morphChildren', 'morphAttributes']);
        if (src) {
            const ctx = { document: fakeDocument, Array, Object };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
            const live = el('div', {});
            ctx.morphChildren(live, summary(40, 'sessão 1 · 2 min', '/mascots/thinking.gif'));
            const img1 = live.childNodes[1].childNodes[0];
            const text1 = live.childNodes[1].childNodes[1].childNodes[0].childNodes[0];
            check('morph monta o conteúdo a partir do vazio', live.childNodes.length === 2 && img1.getAttribute('src') === '/mascots/thinking.gif');

            const next2 = summary(55, 'sessão 1 · 3 min', '/mascots/thinking.gif');
            Object.assign(stats, { created: 0, replaced: 0, removed: 0, appended: 0, attrSets: 0, textSets: 0 });
            ctx.morphChildren(live, next2);
            const img2 = live.childNodes[1].childNodes[0];
            check('morph: imagem com o mesmo src continua o mesmo nó (GIF não é recriado)', img2 === img1);
            check('morph: texto novo troca só o texto, no mesmo nó', live.childNodes[1].childNodes[1].childNodes[0].childNodes[0] === text1 && text1.nodeValue === 'sessão 1 · 3 min');
            check('morph: estilo novo da barra aplicado', live.childNodes[1].childNodes[1].childNodes[1].childNodes[0].getAttribute('style') === 'width:55%;background:#f97316');
            check('morph: nenhum nó criado, trocado nem removido quando só valores mudam', stats.created === 0 && stats.replaced === 0 && stats.removed === 0 && stats.appended === 0, stats);

            ctx.morphChildren(live, summary(55, 'sessão 1 · 3 min', '/mascots/idle.gif'));
            check('morph: src diferente atualiza o atributo da mesma imagem', live.childNodes[1].childNodes[0] === img1 && img1.getAttribute('src') === '/mascots/idle.gif');

            ctx.morphChildren(live, el('div', {}, el('span', { class: 'key-stat-label' }, 'outro')));
            check('morph: estrutura diferente troca e remove o que sobra', live.childNodes.length === 1 && live.childNodes[0].nodeName === 'SPAN');

            // style: o ajuste de fonte do legado acrescenta font-size; o morph compara com o style que veio do HTML
            const live2 = el('div', {});
            const row = () => el('div', {}, el('span', { class: 'key-stat-rowk', style: 'color:#22C55E' }, '↓'));
            ctx.morphChildren(live2, row());
            const rk = live2.childNodes[0]; // o <span> (row() devolve um contêiner cujo filho é o span)
            rk._styleSrc = rk.getAttribute('style');
            rk.setAttribute('style', 'color:#22C55E; font-size: 13.2px');
            rk._fs = 'stamp';
            ctx.morphChildren(live2, row());
            check('morph: mesmo style de origem preserva o font-size posto pelo legado', rk.getAttribute('style') === 'color:#22C55E; font-size: 13.2px' && rk._fs === 'stamp');
            ctx.morphChildren(live2, el('div', {}, el('span', { class: 'key-stat-rowk', style: 'color:#EC4899' }, '↓')));
            check('morph: style de origem diferente é trocado e o ajuste de fonte é refeito', rk.getAttribute('style') === 'color:#EC4899' && !rk._fs);
        }
    }

    // ------------------------------------------------------------------
    // F2: patchHtml não toca no DOM quando o HTML é o mesmo
    // ------------------------------------------------------------------
    {
        const src = need(['patchHtml']);
        if (src) {
            let morphs = 0;
            const ctx = { morphChildren: () => { morphs++; }, parseInert: (h) => ({ html: h }) };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
            const box = {};
            ctx.patchHtml(box, '<b>1</b>');
            ctx.patchHtml(box, '<b>1</b>');
            ctx.patchHtml(box, '<b>1</b>');
            check('patchHtml: HTML repetido (RAM igual) não mexe no DOM', morphs === 1, morphs);
            ctx.patchHtml(box, '<b>2</b>');
            check('patchHtml: HTML novo aplica o morph', morphs === 2);
        }
        const rs = grab('renderStatContent') || '';
        check('renderStatContent usa patchHtml (sem box.innerHTML = ...)', /patchHtml\(box,/.test(rs) && !/box\.innerHTML\s*=/.test(rs));
        check('ícone comparado pelo atributo (img.src devolve URL absoluta e recarregaria a imagem)', !/img\.src !== cfg\.icon/.test(appSrc) && /getAttribute\('src'\) !== cfg\.icon/.test(appSrc));
    }

    // ------------------------------------------------------------------
    // F2: fonte do legado em px só é recalculada quando precisa
    // ------------------------------------------------------------------
    {
        const src = need(['scaleLegacyStatFonts']);
        if (src) {
            let measures = 0;
            const mk = (cls) => { const n = el('span', { class: cls }, 'x'); return n; };
            const nodes = [mk('key-stat-label'), mk('key-stat-big')];
            const box = { className: 'key-stat mode-bar', querySelectorAll: () => nodes };
            const ctx = { window: { getComputedStyle: (n) => { measures++; return { fontSize: n.style.fontSize || '20px' }; } }, Object, Math, parseFloat, fontEpoch: 1 };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
            ctx.scaleLegacyStatFonts(box, 1.5);
            check('fonte do legado: escala aplicada (20px × 1,5)', nodes[0].style.fontSize === '30px' && nodes[1].style.fontSize === '30px', nodes.map((n) => n.style.fontSize));
            ctx.scaleLegacyStatFonts(box, 1.5);
            check('fonte do legado: segunda atualização igual não mede de novo', measures === 2, measures);
            ctx.fontEpoch = 2;
            ctx.scaleLegacyStatFonts(box, 1.5);
            check('fonte do legado: depois de redimensionar (fontEpoch) mede de novo, sem escalar em dobro', measures === 4 && nodes[0].style.fontSize === '30px', { measures, fs: nodes[0].style.fontSize });
            box.className = 'key-stat mode-media';
            ctx.scaleLegacyStatFonts(box, 1.5);
            check('fonte do legado: bloco que troca de modo (há fonte por modo no CSS) mede de novo', measures === 6 && nodes[0].style.fontSize === '30px', { measures, fs: nodes[0].style.fontSize });
            ctx.scaleLegacyStatFonts(box, 1);
            check('fonte do legado: voltar à escala 1 limpa o px que ficou', nodes[0].style.fontSize === '' && nodes[1].style.fontSize === '');
        }
    }

    // ------------------------------------------------------------------
    // F5: loadProfile com a mesma estrutura atualiza no lugar
    // ------------------------------------------------------------------
    {
        const src = need(['keyShape', 'sameKeyShapes', 'syncKeysInPlace', 'spanOf', 'isSliderKey', 'isWideKey', 'isTallKey', 'isStatKey', 'sliderAppOf']);
        if (src) {
            const updated = [];
            const ctx = { gridCols: 5, gridRows: 3, keysData: [], updateSingleKeyUI: (i) => updated.push(i), Object, Array, Math, parseInt, Number, String, Set, Map };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
            const keys = () => [
                { index: 0, actionId: 'discord:toggle_mute', title: 'Mic', bgColor: '#111' },
                { index: 1, actionId: 'stats:ram', statMode: 'bar', statBig: '20 GB', colSpan: 2 },
                { index: 5, actionId: 'audio:volume', slider: true, sliderValue: 40, rowSpan: 2 }
            ];
            ctx.keysData = keys();
            const held = ctx.keysData[0];
            const next = keys(); next[0].bgColor = '#DC2626'; next[0].title = 'Mudo'; delete next[0].bgColor; next[0].badge = '1';
            check('mesma estrutura (cores, textos e valores mudam) = atualiza no lugar', ctx.sameKeyShapes(ctx.keysData, next) === true);
            ctx.syncKeysInPlace(next);
            check('syncKeysInPlace atualiza cada tecla pela função de uma tecla', updated.sort().join(',') === '0,1,5', updated);
            check('syncKeysInPlace mantém o mesmo objeto da tecla (os ouvintes guardam a referência)', ctx.keysData[0] === held && held.title === 'Mudo' && held.badge === '1');
            check('syncKeysInPlace apaga o campo que sumiu do perfil novo', !('bgColor' in held));

            const grown = keys(); grown[1].colSpan = 3;
            check('tamanho diferente = redesenha', ctx.sameKeyShapes(keys(), grown) === false);
            const moved = keys(); moved[0].index = 2;
            check('tecla em outra posição = redesenha', ctx.sameKeyShapes(keys(), moved) === false);
            const added = keys().concat([{ index: 9, actionId: 'obs:record' }]);
            check('tecla nova = redesenha', ctx.sameKeyShapes(keys(), added) === false);
            const otherAction = keys(); otherAction[0].actionId = 'obs:record';
            check('ação diferente = redesenha (o toque leva a outra ação)', ctx.sameKeyShapes(keys(), otherAction) === false);
            const statToPlain = keys(); delete statToPlain[1].statMode; statToPlain[1].actionId = 'obs:record';
            check('bloco de estatística virou tecla comum = redesenha', ctx.sameKeyShapes(keys(), statToPlain) === false);
            const mode = keys(); mode[1].statMode = 'graph';
            check('modo do bloco diferente = redesenha', ctx.sameKeyShapes(keys(), mode) === false);
            const fader = () => [{ index: 2, isSlider: true, sliderApp: 'discord', sliderValue: 30 }];
            const faderApp = fader(); faderApp[0].sliderApp = 'spotify';
            check('fader de outro app = redesenha (o arraste manda o volume ao app guardado na ligação do toque)', ctx.sameKeyShapes(fader(), faderApp) === false);
            const faderNd = fader(); faderNd[0].badge = 'n/d';
            check('fader que ficou indisponível (n/d) = redesenha (a ligação do toque é outra)', ctx.sameKeyShapes(fader(), faderNd) === false);
            const faderVal = fader(); faderVal[0].sliderValue = 70; faderVal[0].badge = '70%';
            check('fader com outro valor = atualiza no lugar', ctx.sameKeyShapes(fader(), faderVal) === true);
        }
        const handler = appSrc.slice(appSrc.indexOf("case 'loadProfile':"), appSrc.indexOf("case 'updateKey':"));
        check("loadProfile decide entre atualizar no lugar e redesenhar (sameKeyShapes + syncKeysInPlace)", /sameKeyShapes\(/.test(handler + (grab('applyProfile') || '')) && /syncKeysInPlace\(/.test(handler + (grab('applyProfile') || '')));
    }

    // ------------------------------------------------------------------
    // F5: atualizar no lugar passa por updateSingleKeyUI em TODAS as teclas; as classes da criação precisam sobreviver
    // ------------------------------------------------------------------
    {
        const src = need(['updateSingleKeyUI', 'keyColors', 'hasKeyAction', 'spanOf', 'isSliderKey', 'isWideKey', 'isTallKey', 'isStatKey']);
        if (src) {
            const mkEl = (className) => {
                const titleEl = { textContent: '', style: {} };
                const el = {
                    className, style: {}, attrs: {}, children: [], firstChild: null,
                    querySelector: (sel) => (sel === '.key-title' ? titleEl : null),
                    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, removeAttribute(k) { delete this.attrs[k]; },
                    appendChild(n) { this.children.push(n); return n; }, insertBefore(n) { this.children.push(n); return n; }
                };
                const has = (c) => el.className.split(/\s+/).indexOf(c) >= 0;
                el.classList = { contains: has, add: (c) => { if (!has(c)) el.className += ' ' + c; }, remove: (c) => { el.className = el.className.split(/\s+/).filter((x) => x !== c).join(' '); }, toggle: (c, on) => { if (on) el.classList.add(c); else el.classList.remove(c); } };
                return el;
            };
            const els = {};
            const ctx = {
                gridCols: 5, gridRows: 3, keysData: [], Math, parseInt, String,
                document: { getElementById: (id) => els[id] || null, createElement: () => mkEl('') },
                isKeyMuted: () => false, isDarkColor: () => false, applyKeyAccessibleName() {}, renderStatContent() {}, syncAutoButton() {}, syncTransport() {}, applyIconScale() {}
            };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
            const run = (cfg, className) => { els[`deck-key-${cfg.index}`] = mkEl(className); ctx.keysData = [cfg]; ctx.updateSingleKeyUI(cfg.index); return els[`deck-key-${cfg.index}`].className.split(/\s+/); };
            check('espaço vazio continua vazio depois de atualizar (key-empty)', run({ index: 3 }, 'deck-key key-empty').indexOf('key-empty') >= 0);
            check('tecla com título não é vazia', run({ index: 4, title: 'Oi' }, 'deck-key').indexOf('key-empty') < 0);
            check('imagem decorativa (imageFill) não é vazia', run({ index: 6, imageFill: true, icon: '/media/a.gif' }, 'deck-key').indexOf('key-empty') < 0);
            check('fader indisponível (n/d) continua marcado depois de atualizar (key-unavailable)', run({ index: 7, isSlider: true, sliderApp: 'discord', badge: 'n/d' }, 'deck-key key-slider key-unavailable').indexOf('key-unavailable') >= 0);
            check('createKeyElement e updateSingleKeyUI usam o mesmo critério de tecla vazia (hasKeyAction)', /hasKeyAction\(cfg\)/.test(grab('createKeyElement') || '') && /hasKeyAction\(cfg\)/.test(grab('updateSingleKeyUI') || ''));
        }
    }

    // ------------------------------------------------------------------
    // F5: ligar/desligar "imagem ocupando a tecla" (imageFill) numa tecla com ícone vai pelo caminho no lugar e precisa
    // ficar igual ao redesenho: o width/height (e o max-width do fader alto) em px postos no primeiro desenho venceriam
    // o width/height 100% do CSS .key-image-fill e a imagem ficaria pequena no canto
    // ------------------------------------------------------------------
    {
        const src = need(['createKeyElement', 'updateSingleKeyUI', 'keyColors', 'applyIconScale', 'syncKeysInPlace', 'keyShape', 'sameKeyShapes', 'hasKeyAction', 'isKeyMuted', 'isDarkColor', 'spanOf', 'isSliderKey', 'isWideKey', 'isTallKey', 'isStatKey', 'sliderAppOf']);
        if (src) {
            const mounted = [];
            const ctx = {
                gridCols: 5, gridRows: 3, keysData: [], Math, parseInt, Number, String, Object, Map,
                document: { createElement: fakeKeyNode, getElementById: (id) => mounted.find((n) => n.id === id) || null },
                applyKeyAccessibleName() {}, renderStatContent() {}, attachKeyInteraction() {}, syncAutoButton() {}, syncTransport() {}
            };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
            // Como o renderGrid: cria a tecla, marca key-span e, já na grade, o fitAllIcons recalcula o ícone
            const draw = (cfg) => {
                const node = ctx.createKeyElement(cfg);
                const sp = ctx.spanOf(cfg);
                if (sp.cols > 1 || sp.rows > 1) node.classList.add('key-span');
                mounted.length = 0;
                mounted.push(node);
                ctx.applyIconScale(node, cfg);
                return node;
            };
            const look = (node) => {
                const img = node.querySelector('.key-icon');
                return {
                    cls: node.className.split(/\s+/).filter(Boolean).sort().join(' '),
                    img: img ? ['width', 'height', 'maxWidth'].map((p) => `${p}=${img.style[p] || ''}`).join(' ') : null,
                    src: img ? img.getAttribute('src') : null
                };
            };
            const cases = [
                ['tecla comum com ícone → imagem ocupando a tecla', { index: 0, actionId: 'app:launch:firefox', icon: '/media/a.png', title: 'Firefox' }, { imageFill: true }],
                ['"Enviar imagem" (ícone novo + imageFill)', { index: 0, actionId: 'app:launch:firefox', icon: '/media/a.png', title: 'Firefox' }, { icon: '/media/gato.gif', imageFill: true }],
                ['tecla 2x2 com ícone maior → imagem ocupando a tecla', { index: 6, actionId: 'obs:record', icon: '/media/b.png', colSpan: 2, rowSpan: 2, iconScale: 1.5 }, { imageFill: true }],
                ['fader alto com ícone → imagem ocupando a tecla (max-width do fader)', { index: 2, isSlider: true, sliderApp: 'discord', rowSpan: 2, icon: '/media/d.png', sliderValue: 40 }, { imageFill: true }],
                ['imagem ocupando a tecla → ícone comum', { index: 0, actionId: 'app:launch:firefox', icon: '/media/a.png', title: 'Firefox', imageFill: true }, { imageFill: undefined }],
                ['tecla 2x2: imagem ocupando a tecla → ícone comum', { index: 6, actionId: 'obs:record', icon: '/media/b.png', colSpan: 2, rowSpan: 2, iconScale: 1.5, imageFill: true }, { imageFill: undefined }],
                ['fader alto: imagem ocupando a tecla → ícone comum', { index: 2, isSlider: true, sliderApp: 'discord', rowSpan: 2, icon: '/media/d.png', sliderValue: 40, imageFill: true }, { imageFill: undefined }]
            ];
            for (const [name, before, change] of cases) {
                const after = Object.assign({}, before, change);
                for (const k of Object.keys(after)) if (after[k] === undefined) delete after[k];
                check(`imageFill no lugar (${name}): o loadProfile atualiza no lugar, sem redesenhar a grade`, ctx.sameKeyShapes([before], [after]) === true);
                const full = look(draw(JSON.parse(JSON.stringify(after))));
                ctx.keysData = [JSON.parse(JSON.stringify(before))];
                const live = draw(ctx.keysData[0]);
                ctx.syncKeysInPlace([JSON.parse(JSON.stringify(after))]);
                const inPlace = look(live);
                check(`imageFill no lugar (${name}): fica igual ao redesenho`, JSON.stringify(inPlace) === JSON.stringify(full), { inPlace, full });
            }
        }
    }

    // ------------------------------------------------------------------
    // F5: bloco de estatística com cor própria que fica mudo (sala de voz do Discord com badge "MUDO") ou deixa de estar.
    // O redesenho não põe fundo/borda próprios em tecla muda (vale o .key-muted, com a borda vermelha); a atualização no
    // lugar (updateKey, loadProfile com a mesma forma) precisa chegar ao mesmo resultado
    // ------------------------------------------------------------------
    {
        const src = need(['createKeyElement', 'updateSingleKeyUI', 'keyColors', 'applyIconScale', 'syncKeysInPlace', 'keyShape', 'sameKeyShapes', 'hasKeyAction', 'isKeyMuted', 'isDarkColor', 'spanOf', 'isSliderKey', 'isWideKey', 'isTallKey', 'isStatKey', 'sliderAppOf']);
        if (src) {
            const mounted = [];
            const ctx = {
                gridCols: 5, gridRows: 3, keysData: [], Math, parseInt, Number, String, Object, Map,
                document: { createElement: fakeKeyNode, getElementById: (id) => mounted.find((n) => n.id === id) || null },
                applyKeyAccessibleName() {}, renderStatContent() {}, attachKeyInteraction() {}, syncAutoButton() {}, syncTransport() {}
            };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
            const draw = (cfg) => {
                const node = ctx.createKeyElement(cfg);
                const sp = ctx.spanOf(cfg);
                if (sp.cols > 1 || sp.rows > 1) node.classList.add('key-span');
                mounted.length = 0;
                mounted.push(node);
                return node;
            };
            const look = (node) => ({
                cls: node.className.split(/\s+/).filter(Boolean).sort().join(' '),
                bg: node.style.backgroundColor || '',
                border: node.style.borderColor || ''
            });
            const room = { index: 0, actionId: 'discord:voice_room', colSpan: 2, rowSpan: 2, bgColor: '#1E293B', borderColor: '#334155', statMode: 'meters', statLabel: 'Geral', statRows: [], badge: null, badgeColor: '#7F1D1D', title: 'Geral' };
            const cases = [
                ['sala de voz com cor própria fica muda (MUDO)', room, { badge: 'MUDO' }],
                ['bloco com cor própria passa a ter "MUTADO" no título', room, { title: 'MUTADO' }],
                ['sala de voz muda volta a falar: a cor própria volta', Object.assign({}, room, { badge: 'MUDO' }), { badge: null }]
            ];
            for (const [name, before, change] of cases) {
                const after = Object.assign({}, before, change);
                const full = look(draw(JSON.parse(JSON.stringify(after))));
                // updateKey: Object.assign na tecla e updateSingleKeyUI, sem redesenhar
                ctx.keysData = [JSON.parse(JSON.stringify(before))];
                let live = draw(ctx.keysData[0]);
                Object.assign(ctx.keysData[0], change);
                ctx.updateSingleKeyUI(before.index);
                check(`bloco mudo no lugar (${name}), pelo updateKey: fica igual ao redesenho`, JSON.stringify(look(live)) === JSON.stringify(full), { inPlace: look(live), full });
                // loadProfile com a mesma forma: syncKeysInPlace
                ctx.keysData = [JSON.parse(JSON.stringify(before))];
                live = draw(ctx.keysData[0]);
                check(`bloco mudo no lugar (${name}): o loadProfile atualiza no lugar, sem redesenhar a grade`, ctx.sameKeyShapes([before], [after]) === true);
                ctx.syncKeysInPlace([JSON.parse(JSON.stringify(after))]);
                check(`bloco mudo no lugar (${name}), pelo loadProfile: fica igual ao redesenho`, JSON.stringify(look(live)) === JSON.stringify(full), { inPlace: look(live), full });
            }
        }
    }

    // ------------------------------------------------------------------
    // F5: fader "n/d" (sem controle; no macOS, o master com a saída num monitor HDMI) que muda pelo updateKey. O toque é
    // ligado no desenho (attachKeyInteraction) e o updateKey muda keysData sem redesenhar: o loadProfile seguinte
    // (salvar no gerenciador, reconectar) precisa comparar o perfil novo com a tecla desenhada, não com keysData
    // ------------------------------------------------------------------
    {
        const src = need(['handleServerMessage', 'applyProfile', 'renderGrid', 'relayout', 'placeRect', 'layoutDoc', 'stageViewport', 'measureStage', 'requestRelayout',
            'showPage', 'renderDots', 'flushRelayout', 'fingerOnDeck',
            // as secções do trilho (faces, Fase 3 Tarefa 4): o relayout e o showPage passam por elas, e sem faces carregadas elas só repetem o Perfil
            'facesKey', 'hasBadRect', 'computeFaces', 'placeFaces', 'sections', 'railOf', 'applyTrack',
            // a navegação (Tarefa 5): o showPage assenta a página, e os pontinhos e o applyTrack leem as secções
            'locate', 'pageList', 'dotsTappable', 'faceAlert', 'settle', 'pageKey',
            'keyShape', 'sameKeyShapes', 'syncKeysInPlace', 'createKeyElement', 'attachKeyInteraction', 'updateSingleKeyUI', 'keyColors', 'hasKeyAction', 'isKeyMuted', 'isHoldKey',
            'isDarkColor', 'spanOf', 'isSliderKey', 'isWideKey', 'isTallKey', 'isStatKey', 'sliderAppOf']);
        if (src) {
            const findById = (p, id) => { for (const c of p.childNodes) { if (c.id === id) return c; const deep = findById(c, id); if (deep) return deep; } return null; };
            const makeDeck = () => {
                const gridEl = fakeKeyNode('div');
                const ctx = {
                    gridEl, hardwareHud: fakeKeyNode('div'), keysData: [], gridRows: 3, gridCols: 5, currentProfile: 'default', currentProfileName: '', drawnProfile: null, hasLoadedProfile: false, NO_GRID: false,
                    Math, parseInt, Number, String, Object, Array, Map, Set,
                    document: { createElement: fakeKeyNode, getElementById: (id) => findById(gridEl, id) },
                    // palco do motor (Parte B, Tarefa 5): tablet deitado de 1024x768, sem áreas seguras
                    MatDeckLayout: require('../../web/layout.js'), readSafeInsets: () => ({ t: 0, r: 0, b: 0, l: 0 }), pickViewportHeight: () => 768,
                    gridWrap: { clientWidth: 1024, clientHeight: 768 }, screen: { width: 1024, height: 768 }, DECK_SKIN: 'v2', deckConfig: { perfilCelular: 'por-linha' },
                    NO_FLEX_GAP: false, keyNodes: new Map(), layoutRev: 0, lastLayout: null, hudWanted: false, applySafeInsets() {},
                    // páginas, pontinhos e relayout só depois do dedo (Parte B, Tarefa 6)
                    FACE_IDS: ['mesa', 'tocando', 'sistema'], faceDocs: {}, faceLayouts: {}, shown: { tipo: 'perfil', id: '', n: 0 }, faceReserve: false, lastSentPage: '', PAGE_KEY: 'matdeck.pagina', DOT_W: 16, DOT_TAP_W: 44,
                    currentPage: 0, activePointers: 0, stagePointers: new Map(), relayoutPending: false, dotsEl: fakeKeyNode('div'),
                    // faixa de pé da pele v2 (Parte B, Tarefa 11): pontinhos, nome do perfil e anel, fora deste teste
                    placeFootStrip() {},
                    // modo prévia do gerenciador (fase 4, Tarefa 3): este deck é o normal, sem áreas seguras mandadas de fora
                    PREVIEW: false, previewSafe: null,
                    // clientHello da classe nova, que o relayout manda (Parte B, Tarefa 7): sem socket aqui
                    wsSend() { return false; }, helloPayload: () => ({}), lastHelloClasse: null,
                    setHidden(el, h) { if (h) el.setAttribute('hidden', ''); else el.removeAttribute('hidden'); },
                    hideDeckOverlay() {}, renderConnectionUI() {}, cancelAllDrags() {}, requestAnimationFrame() {}, fitAllIcons() {},
                    applyKeyAccessibleName() {}, renderStatContent() {}, applyIconScale() {}, syncAutoButton() {}, syncTransport() {}
                };
                vm.createContext(ctx);
                vm.runInContext(src, ctx);
                const send = (msg) => ctx.handleServerMessage(JSON.parse(JSON.stringify(msg)));
                return {
                    load: (keys) => send({ event: 'loadProfile', id: 'p1', name: 'P1', rows: 3, cols: 5, keys }),
                    update: (keyIndex, key) => send({ event: 'updateKey', keyIndex, key }),
                    key: (i) => findById(gridEl, `deck-key-${i}`),
                    cells: () => gridEl.childNodes.slice()
                };
            };
            // O que o desenho ligou na tecla: fader sem controle = key-unavailable + aria-disabled e nenhum ouvinte de toque
            const wiring = (node) => ({ unavailable: node.classList.contains('key-unavailable'), ariaDisabled: node.getAttribute('aria-disabled'), pointerdown: node.listeners.pointerdown || 0 });
            const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
            const sameCells = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);
            // Bloco de estatística 2x1, tecla 2x2, outro fader e espaços vazios em volta do master
            const others = [
                { index: 0, actionId: 'stats:ram', statMode: 'bar', statBig: '20 GB', colSpan: 2 },
                { index: 5, actionId: 'obs:record', title: 'Gravar', colSpan: 2, rowSpan: 2 },
                { index: 9, actionId: 'vol_slider:discord', title: 'Discord', isSlider: true, sliderApp: 'discord', sliderValue: 30, badge: '30%' }
            ];
            // Como o servidor manda (decorateDefinition e setupAudioTelemetry): master indisponível e disponível
            const masterNd = { index: 2, actionId: 'vol_slider:master', title: 'Master', isSlider: true, sliderApp: 'master', sliderValue: 0, badge: 'n/d', badgeColor: '#6B7280' };
            const masterOk = { index: 2, actionId: 'vol_slider:master', title: 'Master', isSlider: true, sliderApp: 'master', sliderValue: 50, badge: '50%' };
            const upOk = { badge: '50%', sliderValue: 50, badgeColor: '#3B82F6' };
            const upNd = { badge: 'n/d', sliderValue: 0, badgeColor: '#6B7280' };
            const fresh = (master) => { const d = makeDeck(); d.load(others.concat([master])); return wiring(d.key(2)); };

            check('fader n/d desenhado sem controle (key-unavailable, aria-disabled, sem ouvinte de toque)', same(fresh(masterNd), { unavailable: true, ariaDisabled: 'true', pointerdown: 0 }), fresh(masterNd));
            check('fader disponível desenhado com o toque ligado', same(fresh(masterOk), { unavailable: false, ariaDisabled: null, pointerdown: 1 }), fresh(masterOk));
            {
                const d = makeDeck();
                d.load(others.concat([masterNd]));
                const drawn = d.key(2);
                d.update(2, upOk);
                d.load(others.concat([masterOk]));
                check('fader n/d que voltou pelo updateKey: o loadProfile seguinte (salvar, reconectar) redesenha a tecla', d.key(2) !== drawn);
                check('fader n/d que voltou pelo updateKey: depois do loadProfile responde ao toque como no redesenho', same(wiring(d.key(2)), fresh(masterOk)), wiring(d.key(2)));
            }
            {
                const d = makeDeck();
                d.load(others.concat([masterOk]));
                const drawn = d.key(2);
                d.update(2, upNd);
                d.load(others.concat([masterNd]));
                check('fader que ficou n/d pelo updateKey: o loadProfile seguinte redesenha a tecla', d.key(2) !== drawn);
                check('fader que ficou n/d pelo updateKey: depois do loadProfile fica sem controle como no redesenho', same(wiring(d.key(2)), fresh(masterNd)), wiring(d.key(2)));
            }
            {
                const d = makeDeck();
                d.load(others.concat([masterNd]));
                const before = d.cells();
                d.update(2, upOk);
                d.update(2, upNd);
                d.load(others.concat([masterNd]));
                check('fader n/d que voltou e caiu de novo antes do loadProfile = atualiza no lugar e continua sem controle', sameCells(d.cells(), before) && same(wiring(d.key(2)), fresh(masterNd)), wiring(d.key(2)));
            }
            {
                const d = makeDeck();
                d.load(others.concat([masterOk]));
                const before = d.cells();
                d.update(2, { badge: '70%', sliderValue: 70 });
                d.load(others.concat([Object.assign({}, masterOk, { badge: '70%', sliderValue: 70 })]));
                check('fader que só mudou de valor (updateKey + loadProfile) = atualiza no lugar (espaços vazios, bloco e tecla 2x2 inclusive)', sameCells(d.cells(), before) && before.length === 11, d.cells().length);
                check('teclas posicionadas pelo motor em px (tablet deitado: todas à mostra)', d.cells().every((c) => /^\d+px$/.test(c.style.left) && /^\d+px$/.test(c.style.height) && !('hidden' in c.attrs)) && d.key(5).style.width === '398px',
                    d.cells().map((c) => c.style.left + ' ' + c.style.width));
                check('fader que só mudou de valor: valor novo aplicado e toque ligado', d.key(2).querySelector('.key-badge').textContent === '70%' && same(wiring(d.key(2)), fresh(masterOk)), wiring(d.key(2)));
            }
            // Campos da forma que o servidor muda pelo updateKey e que a atualização no lugar já aplica: o loadProfile
            // seguinte continua no lugar (redesenhar aqui seria o pisca de volta)
            {
                // GPU que fica indisponível: o bloco passa de gráfico a barra (na() no statUpdateFor)
                const gpu = (mode) => ({ index: 0, actionId: 'stats:gpu', title: 'GPU', statMode: mode, statBig: mode === 'bar' ? 'n/d' : '12%', colSpan: 2 });
                const d = makeDeck();
                d.load([gpu('graph')].concat(others.slice(1), [masterOk]));
                const before = d.cells();
                d.update(0, { statMode: 'bar', statBig: 'n/d' });
                d.load([gpu('bar')].concat(others.slice(1), [masterOk]));
                check('bloco que trocou de modo pelo updateKey = o loadProfile seguinte continua no lugar', sameCells(d.cells(), before));
            }
            {
                // Cena nova no OBS: a tecla de cena vazia ganha ação e título (updateSceneKeys)
                const scene = (name) => ({ index: 3, actionId: name ? 'obs:scene:0' : '', title: name || '' });
                const d = makeDeck();
                d.load(others.concat([masterOk, scene('')]));
                const before = d.cells();
                d.update(3, { actionId: 'obs:scene:0', title: 'Jogo' });
                d.load(others.concat([masterOk, scene('Jogo')]));
                check('tecla de cena do OBS que ganhou ação pelo updateKey = o loadProfile seguinte continua no lugar', sameCells(d.cells(), before));
            }
        }
    }

    // ------------------------------------------------------------------
    // F5: queda breve não escurece; texto estável; primeira tentativa rápida
    // ------------------------------------------------------------------
    {
        const src = need(['setConnectionState', 'showOfflineUi', 'showDeckOverlay', 'hideDeckOverlay', 'offlineCopy', 'reconnectDelay']);
        if (src) {
            let now = 1000;
            let timers = [];
            let nextId = 1;
            const cls = new Set();
            const node = () => {
                const n = { _text: '', writes: 0, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, hasAttribute(k) { return k in this.attrs; } };
                Object.defineProperty(n, 'textContent', { get() { return this._text; }, set(v) { this.writes++; this._text = String(v); } });
                return n;
            };
            const deckOverlay = node(); deckOverlay.attrs.hidden = '';
            const ctx = {
                Date: { now: () => now }, Math,
                OFFLINE_GRACE_MS: constValue('OFFLINE_GRACE_MS'), OFFLINE_LONG_MS: constValue('OFFLINE_LONG_MS'),
                connectionState: 'connecting', connectionLostAt: 0, offlineUiTimer: null, hasLoadedProfile: false,
                document: { body: { classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); }, add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) } } },
                deckOverlay, deckOverlayTitle: node(), deckOverlaySub: node(), gridEl: node(),
                setHidden: (n, h) => { if (h) n.attrs.hidden = ''; else delete n.attrs.hidden; },
                renderConnectionUI() {},
                setTimeout: (fn, ms) => { const id = nextId++; timers.push({ id, fn, at: now + ms }); return id; },
                clearTimeout: (id) => { timers = timers.filter((t) => t.id !== id); }
            };
            const advance = (ms) => { now += ms; const due = timers.filter((t) => t.at <= now); timers = timers.filter((t) => t.at > now); for (const t of due) t.fn(); };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
            const dimmed = () => cls.has('is-offline');
            const overlayShown = () => !('hidden' in deckOverlay.attrs);

            check('OFFLINE_GRACE_MS entre 1 e 4 s', ctx.OFFLINE_GRACE_MS >= 1000 && ctx.OFFLINE_GRACE_MS <= 4000, ctx.OFFLINE_GRACE_MS);
            ctx.setConnectionState('connected');
            ctx.hasLoadedProfile = true;
            ctx.setConnectionState('connected');
            ctx.setConnectionState('offline');
            check('queda com perfil carregado: a tela não escurece na hora', !dimmed() && !overlayShown());
            advance(300);
            ctx.setConnectionState('connecting');
            advance(300);
            ctx.setConnectionState('connected');
            advance(5000);
            check('reconectou dentro da tolerância: a tela nunca escureceu', !dimmed() && !overlayShown());

            ctx.setConnectionState('offline');
            advance(ctx.OFFLINE_GRACE_MS + 50);
            check('queda que dura: escurece depois da tolerância, com "Reconectando"', dimmed() && overlayShown() && /Reconectando/.test(ctx.deckOverlayTitle.textContent), ctx.deckOverlayTitle.textContent);
            const titles = new Set();
            const writesBefore = ctx.deckOverlayTitle.writes + ctx.deckOverlaySub.writes;
            for (let i = 0; i < 6; i++) { ctx.setConnectionState(i % 2 ? 'offline' : 'connecting'); titles.add(ctx.deckOverlayTitle.textContent); advance(1000); }
            check('tentativas seguidas não alternam o texto do cartão', titles.size === 1, [...titles]);
            check('tentativas seguidas nem reescrevem o mesmo texto (trabalho à toa no iPad 2)', ctx.deckOverlayTitle.writes + ctx.deckOverlaySub.writes === writesBefore, ctx.deckOverlayTitle.writes + ctx.deckOverlaySub.writes - writesBefore);
            advance(ctx.OFFLINE_LONG_MS);
            ctx.setConnectionState('connecting');
            check('queda longa: o cartão passa a dizer "Servidor indisponível" (uma vez)', /indispon/.test(ctx.deckOverlayTitle.textContent), ctx.deckOverlayTitle.textContent);
            ctx.setConnectionState('offline');
            check('queda longa: o texto continua o mesmo na tentativa seguinte', /indispon/.test(ctx.deckOverlayTitle.textContent));
            ctx.setConnectionState('connected');
            check('reconectou: tira o escurecido e o cartão', !dimmed() && !overlayShown());

            check('primeira tentativa depois de cair é rápida', ctx.reconnectDelay(true) <= 500 && ctx.reconnectDelay(false) >= 2000, [ctx.reconnectDelay(true), ctx.reconnectDelay(false)]);
        }
        const onclose = appSrc.slice(appSrc.indexOf('ws.onclose'), appSrc.indexOf('ws.onerror'));
        check('onclose usa reconnectDelay', /reconnectDelay\(/.test(onclose));
    }

    // ------------------------------------------------------------------
    // F6 (HUD): a temperatura do HUD segue a marca com histerese do servidor (stats.hot, 75/72 °C), como a tecla; sem
    // ela (servidor antigo), o limite cru de 75 °C. Sem isso, parada em 74/75 °C ela piscava e discordava da tecla
    // ------------------------------------------------------------------
    {
        const src = need(['updateHardwareHud', 'setBar', 'clamp', 'fmtTemp', 'fmtPct', 'fmtGb']);
        if (src) {
            const hudNode = () => {
                const cls = new Set();
                return { textContent: '', title: '', style: {}, classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); }, add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) } };
            };
            const ctx = { TEMP_HOT: constValue('TEMP_HOT'), Math, Number };
            for (const n of ['hudCpuVal', 'hudCpuTemp', 'hudCpuBar', 'hudGpuVal', 'hudGpuTemp', 'hudGpuBar', 'hudVramVal', 'hudVramPct', 'hudVramBar',
                'hudRamVal', 'hudRamPct', 'hudRamBar', 'hudGpuCard', 'hudVramCard', 'hudRamCard']) ctx[n] = hudNode();
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
            const hud = (cpuTemp, gpuTemp, hot) => {
                const st = { cpu: { usage: 40, temp: cpuTemp }, gpu: { available: true, usage: 50, temp: gpuTemp, vramUsedGB: '4.0', vramPercent: 25 }, ram: { usedGB: '12.0', percent: 40 } };
                if (hot) st.hot = hot;
                ctx.updateHardwareHud(st);
                const on = (n) => ctx[n].classList.contains('is-hot');
                return { cpu: on('hudCpuTemp'), cpuBar: on('hudCpuBar'), gpu: on('hudGpuTemp'), gpuBar: on('hudGpuBar') };
            };
            check('TEMP_HOT do HUD continua 75 °C', ctx.TEMP_HOT === 75, ctx.TEMP_HOT);
            let h = hud(73, 40, { cpu: true, gpu: false, ram: false });
            check('HUD: CPU em 73 °C ainda quente pela histerese do servidor (como a tecla)', h.cpu && h.cpuBar && !h.gpu, h);
            h = hud(75, 40, { cpu: false, gpu: false, ram: false });
            check('HUD: CPU em 75 °C ainda não marcada pelo servidor: sem vermelho', !h.cpu && !h.cpuBar, h);
            h = hud(40, 73, { cpu: false, gpu: true, ram: false });
            check('HUD: GPU em 73 °C ainda quente pela histerese do servidor (como a tecla)', h.gpu && h.gpuBar && !h.cpu, h);
            h = hud(40, 75, { cpu: false, gpu: false, ram: false });
            check('HUD: GPU em 75 °C ainda não marcada pelo servidor: sem vermelho', !h.gpu && !h.gpuBar, h);
            const flips = [75, 74, 75, 74, 75, 74].map((t) => hud(t, t, { cpu: true, gpu: true, ram: false }));
            check('HUD: temperatura parada em 74/75 °C não pisca enquanto a marca do servidor não muda', flips.every((x) => x.cpu && x.gpu), flips);
            h = hud(75, 75);
            check('HUD sem stats.hot (servidor antigo): 75 °C fica vermelho', h.cpu && h.cpuBar && h.gpu && h.gpuBar, h);
            h = hud(74, 74);
            check('HUD sem stats.hot (servidor antigo): 74 °C não fica vermelho', !h.cpu && !h.cpuBar && !h.gpu && !h.gpuBar, h);
        }
    }

    // ------------------------------------------------------------------
    // Legado
    // ------------------------------------------------------------------
    {
        const legacy = read('server/web/app.legacy.js');
        check('app.legacy.js regenerado com o pisca corrigido', /morphChildren/.test(legacy) && /sameKeyShapes/.test(legacy) && /offlineCopy/.test(legacy));
        check('app.legacy.js regenerado com o HUD seguindo stats.hot', /hotMarks\.cpu/.test(legacy) && /hotMarks\.gpu/.test(legacy));
        const legacyUpdate = legacy.slice(legacy.indexOf('function updateSingleKeyUI('), legacy.indexOf('function sendKeyEvent('));
        // Mudo e tecla ligada (Parte B, Tarefa 10): as cores do dono passam pelo keyColors, nos dois caminhos
        check('app.legacy.js regenerado com o bloco mudo sem fundo/borda próprios no lugar', /borderColor = colors\.border;/.test(legacyUpdate) && /backgroundColor = colors\.bg;/.test(legacyUpdate) &&
            /var free = !isKeyMuted\(cfg\) && !cfg\.active;/.test(legacy));
        const css = read('server/web/style.css').replace(/\/\*[\s\S]*?\*\//g, ''); // sem comentários
        check('altura da tela com reserva que o Safari 9 entende (var(--app-h, 100vh); dvh só em @supports)', !/var\(--app-h,\s*100dvh\)/.test(css.replace(/@supports[^{]*\{[\s\S]*?\}\s*\}/g, '')) && /var\(--app-h,\s*100vh\)/.test(css));
    }

    console.log(fails ? `\n${fails} falha(s)` : '\nTudo OK');
    process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
