// Regras estáticas do style.css para o piso do deck (spec, "Restrições" e "Testes": deck-css-compat).
// - iPad 2 (Safari 9 / iOS 9.3, app.legacy.js + html.no-grid): sem CSS Grid, gap, clamp(), aspect-ratio, dvh, min()/max()
//   nem cor hex de 4 ou 8 dígitos; var() dentro de calc() é aceito ao ler e só falha no cálculo, o que anula até a
//   declaração de reserva escrita antes dela.
// - Chrome 81 (Android 4.4, html.no-flex-gap): sem gap em flex, inset, aspect-ratio nem :is().
// O que só existe em navegador novo fica dentro de @supports (positivo). O bloco de reserva
// `@supports not (font-size: clamp(...))` é justamente o que os navegadores velhos aplicam: não protege nada, e o que
// estiver nele passa pelas mesmas regras.
//   R1  var() dentro de calc() fora de @supports só com a mesma propriedade, no mesmo seletor, no bloco de reserva;
//   R2  clamp() fora de @supports exige uma declaração anterior da mesma propriedade sem clamp/var (só se o clamp não
//       tiver var) ou o par no bloco de reserva;
//   R3  aspect-ratio só em @supports, menos nas duas exceções (img com height:auto e o px do applyIconScale);
//   R4  inset e dvh só em @supports;
//   R5  :is( e :where( só em @supports;
//   R6  display:grid fora de @supports exige uma regra `.no-grid <seletor>`;
//   R7  gap num flex exige `.no-flex-gap <seletor> > ...`; num grid, `.no-grid <seletor>` (grid é o seletor que tem
//       display:grid em alguma regra do arquivo);
//   R8  sem cor hex de 4 ou 8 dígitos;
//   R9  min()/max() de CSS fora de @supports, com a mesma reserva da R2 (o Safari 9 descarta a declaração ao ler e vale
//       a anterior; com var() dentro, só o par no bloco de reserva);
//   R10 backdrop-filter (e -webkit-) só dentro de um @supports que testa backdrop-filter, com todo seletor começando por
//       html.nova: o Safari 9 do iPad 2 aceita o -webkit-backdrop-filter, então o @supports sozinho ligaria o desfoque
//       nele; html.nova é posta pelo app.js só fora do no-grid e do no-flex-gap;
//   R11 unidade de contêiner (cqw, cqh, cqi, cqb, cqmin, cqmax) com var() na mesma declaração só dentro de um @supports
//       que testa uma unidade cq: o Chrome 81 não tem as unidades, aceita a declaração ao ler (por causa do var) e a anula
//       ao calcular, e a linha em vmin escrita antes se perde.
// As Tarefas 5 e 10 da Parte B acrescentam regras aqui. Uso: node deck-css-compat.test.js
const fs = require('fs'); const path = require('path');

const cssPath = path.join(__dirname, '..', '..', 'web', 'style.css');

let fails = 0, total = 0;
const check = (n, ok, extra) => { total++; console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };

// ---------- parser ----------
// Divide `src` no caractere `ch` fora de parênteses e de aspas (`:not(.a, .b)`, `url("a;b")`).
function splitTop(src, ch) {
    const out = []; let depth = 0, quote = '', buf = '';
    for (let i = 0; i < src.length; i++) {
        const c = src[i];
        if (quote) { buf += c; if (c === '\\') { buf += src[++i] || ''; } else if (c === quote) quote = ''; continue; }
        if (c === '"' || c === "'") { quote = c; buf += c; continue; }
        if (c === '(') depth++;
        else if (c === ')') depth = Math.max(0, depth - 1);
        if (c === ch && depth === 0) { out.push(buf); buf = ''; continue; }
        buf += c;
    }
    out.push(buf);
    return out;
}

// Blocos aninhados (@media, @supports, @keyframes), como a sonda plan/sonda-css.js: cada bloco com declarações vira
// { sel, at, decls }, com `at` = cabeçalhos dos blocos que o envolvem, de fora para dentro.
function parseCss(src) {
    const text = src.replace(/\/\*[\s\S]*?\*\//g, '');
    const out = []; const stack = [];
    let buf = '', depth = 0, quote = '';
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quote) { buf += c; if (c === '\\') { buf += text[++i] || ''; } else if (c === quote) quote = ''; continue; }
        if (c === '"' || c === "'") { quote = c; buf += c; continue; }
        if (c === '(') depth++;
        else if (c === ')') depth = Math.max(0, depth - 1);
        if (depth === 0 && c === '{') { stack.push(buf.trim()); buf = ''; continue; }
        if (depth === 0 && c === '}') {
            const sel = stack.pop();
            if (sel !== undefined && buf.trim()) {
                const decls = splitTop(buf, ';').map((d) => d.trim()).filter(Boolean).map((d) => {
                    const k = d.indexOf(':');
                    return k < 0 ? { prop: d.toLowerCase(), val: '' } : { prop: d.slice(0, k).trim().toLowerCase(), val: d.slice(k + 1).trim() };
                });
                out.push({ sel, at: stack.slice(), decls });
            }
            buf = ''; continue;
        }
        if (depth === 0 && c === ';' && stack.length === 0) { buf = ''; continue; } // @charset/@import soltos
        buf += c;
    }
    return out;
}

// ---------- regras ----------
const normSel = (s) => s.replace(/\s+/g, ' ').replace(/\s*>\s*/g, ' > ').replace(/\s*\+\s*/g, ' + ').replace(/\s*~\s*/g, ' ~ ').trim();
const selsOf = (r) => splitTop(r.sel, ',').map(normSel).filter(Boolean);
const isKeyframes = (r) => r.at.some((a) => /^@(-webkit-)?keyframes\b/i.test(a));
const isFallback = (r) => r.at.some((a) => /^@supports\s+not\s*\(\s*font-size\s*:\s*clamp\(/i.test(a));
// só @supports positivo protege: o `@supports not (...)` é o que os navegadores velhos aplicam
const isGuarded = (r) => r.at.some((a) => /^@supports\b/i.test(a) && !/^@supports\s+not\b/i.test(a));
// @supports positivo cuja condição testa o que a regra pede (backdrop-filter, unidade cq)
const guardedBy = (r, re) => r.at.some((a) => /^@supports\b/i.test(a) && !/^@supports\s+not\b/i.test(a) && re.test(a));
const CQ_UNIT = /\dcq(?:w|h|i|b|min|max)\b/i;
const BACKDROP = /^(-webkit-)?backdrop-filter$/;
const isGridDisplay = (d) => d.prop === 'display' && /^(-ms-)?(inline-)?grid\b/i.test(d.val);
const GAP_PROPS = ['gap', 'row-gap', 'column-gap', 'grid-gap', 'grid-row-gap', 'grid-column-gap'];
const ASPECT_EXCEPTIONS = ['.deck-key.key-span:not(.key-image-fill) .key-icon', '.deck-key.key-tall .key-icon'];

// conteúdo de cada calc( ... ) com os parênteses balanceados
function calcBodies(val) {
    const out = []; const re = /calc\(/gi; let m;
    while ((m = re.exec(val))) {
        let depth = 1, k = m.index + m[0].length;
        for (; k < val.length && depth; k++) { if (val[k] === '(') depth++; else if (val[k] === ')') depth--; }
        out.push(val.slice(m.index + m[0].length, k - 1));
    }
    return out;
}
const varInCalc = (val) => calcBodies(val).some((b) => /var\(/i.test(b));
const hasClamp = (val) => /(^|[^\w-])clamp\(/i.test(val);
const hasMinMax = (val) => /(^|[^\w-])(min|max)\(/i.test(val);
const hasHex48 = (val) => /#(?:[0-9a-f]{8}|[0-9a-f]{4})(?![\w-])/i.test(val);
const hasDvh = (val) => /[\d.]dvh\b/i.test(val);
// valor que o Safari 9 entende ao ler e não anula ao calcular: serve de reserva para a declaração seguinte
const isPlain = (val) => !hasClamp(val) && !hasMinMax(val) && !/var\(/i.test(val);

// Confere as regras R1..R9. Devolve { violations: [{ rule, kind, sel, prop, val }], seen: { R1: n, ... } }.
function lint(src) {
    const rules = parseCss(src);
    const fallback = rules.filter(isFallback);
    const allSels = rules.map((r) => ({ r, sels: selsOf(r) }));
    const ruleHasSel = (pred) => allSels.some((x) => x.sels.some(pred));
    const fbHas = (sel, prop) => fallback.some((r) => selsOf(r).includes(sel) && r.decls.some((d) => d.prop === prop));
    const paired = (r, prop) => !isFallback(r) && selsOf(r).every((s) => fbHas(s, prop));
    const isGridSel = (sel) => allSels.some((x) => x.sels.includes(sel) && x.r.decls.some(isGridDisplay));
    const noGridAlt = (sel) => ruleHasSel((s) => s === '.no-grid ' + sel || s === 'html.no-grid ' + sel);
    const noFlexGapAlt = (sel) => ruleHasSel((s) => s.startsWith('.no-flex-gap ' + sel + ' > ') || s.startsWith('html.no-flex-gap ' + sel + ' > '));

    const violations = []; const seen = {};
    const saw = (id) => { seen[id] = (seen[id] || 0) + 1; };
    const flag = (rule, kind, sel, prop, val) => violations.push({ rule, kind, sel, prop, val });
    for (const r of rules) {
        const guarded = isGuarded(r); const kf = isKeyframes(r);
        r.decls.forEach((d, idx) => {
            const { prop, val } = d;
            if (varInCalc(val) && !guarded) {
                saw('R1');
                if (!paired(r, prop)) flag('R1', 'var() dentro de calc() sem par no bloco de reserva', r.sel, prop, val);
            }
            // reserva da R2 e da R9: declaração simples antes, no mesmo bloco (se o valor não tiver var), ou o par
            const covered = () => (!/var\(/i.test(val) && r.decls.slice(0, idx).some((p) => p.prop === prop && isPlain(p.val))) || paired(r, prop);
            if (hasClamp(val) && !guarded) {
                saw('R2');
                if (!covered()) flag('R2', 'clamp() sem reserva', r.sel, prop, val);
            }
            if (prop === 'aspect-ratio' && !guarded) {
                saw('R3');
                if (!selsOf(r).every((s) => ASPECT_EXCEPTIONS.includes(s))) flag('R3', 'aspect-ratio fora de @supports', r.sel, prop, val);
            }
            if (/^inset(-|$)/.test(prop) && !guarded) { saw('R4'); flag('R4', 'inset fora de @supports', r.sel, prop, val); }
            if (hasDvh(val) && !guarded) { saw('R4'); flag('R4', 'dvh fora de @supports', r.sel, prop, val); }
            if (isGridDisplay(d) && !guarded && !kf) {
                saw('R6');
                for (const s of selsOf(r)) if (!noGridAlt(s)) flag('R6', 'display:grid sem .no-grid', s, prop, val);
            }
            if (GAP_PROPS.includes(prop) && !guarded && !kf) {
                saw('R7');
                for (const s of selsOf(r)) {
                    if (isGridSel(s)) { if (!noGridAlt(s)) flag('R7', 'gap em grid sem .no-grid', s, prop, val); }
                    else if (!noFlexGapAlt(s)) flag('R7', 'gap sem alternativa', s, prop, val);
                }
            }
            if (hasHex48(val)) { saw('R8'); flag('R8', 'cor hex de 4 ou 8 dígitos', r.sel, prop, val); }
            if (hasMinMax(val) && !guarded) {
                saw('R9');
                if (!covered()) flag('R9', 'min()/max() sem reserva', r.sel, prop, val);
            }
            if (BACKDROP.test(prop) && !kf) {
                saw('R10');
                if (!guardedBy(r, /backdrop-filter/i) || !selsOf(r).every((s) => /^html\.nova(?![\w-])/.test(s))) flag('R10', 'backdrop-filter fora de @supports ou sem html.nova', r.sel, prop, val);
            }
            if (CQ_UNIT.test(val) && /var\(/i.test(val) && !kf) {
                saw('R11');
                if (!guardedBy(r, CQ_UNIT)) flag('R11', 'unidade cq com var() fora de @supports (cq)', r.sel, prop, val);
            }
        });
        if (!kf && /:(is|where)\(/i.test(r.sel)) {
            saw('R5');
            if (!guarded) flag('R5', ':is()/:where() fora de @supports', r.sel, '', '');
        }
    }
    return { rules, fallback, violations, seen, isGridSel };
}

const RULE_IDS = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11'];
// pares únicos (regra, seletor, propriedade): duas declarações iguais no mesmo seletor contam uma vez
const keysOf = (res) => Array.from(new Set(res.violations.map((v) => v.rule + ' ' + normSel(v.sel) + (v.prop ? ' {' + v.prop + '}' : '')))).sort();

// ---------- as regras pegam o que devem (CSS de exemplo) ----------
const FB = (body) => `@supports not (font-size: clamp(1px, 1vmin, 2px)) { ${body} }`;
const CASES = [
    // [nome, css, violações esperadas]
    ['parser: url com ; e chaves entre aspas, :not com vírgula', '.a:not(.b, .c) { background: url("data:x;y{}"); color: red; }', []],
    ['R1 var em calc', '.a { width: calc(var(--x) + 1px); }', ['R1 .a {width}']],
    ['R1 reserva escrita antes não protege (Safari 9 anula ao calcular)', '.a { padding-top: 44px; padding-top: calc(var(--h) + 10px); }', ['R1 .a {padding-top}']],
    ['R1 par no bloco de reserva', '.a { font-size: calc(9px * var(--s)); }' + FB('.a { font-size: 9px; }'), []],
    ['R1 par com outra propriedade não vale', '.a { font-size: calc(9px * var(--s)); }' + FB('.a { width: 9px; }'), ['R1 .a {font-size}']],
    ['R1 lista de seletores: todos precisam do par', '.a, .b { font-size: calc(9px * var(--s)); }' + FB('.a { font-size: 9px; }'), ['R1 .a, .b {font-size}']],
    ['R1 dentro de @supports', '@supports (width: calc(var(--x) + 1px)) { .a { width: calc(var(--x) + 1px); } }', []],
    ['R1 dentro do bloco de reserva também conta', FB('.a { font-size: calc(2px * var(--s)); }'), ['R1 .a {font-size}']],
    ['R1 var fora do calc', '.a { color: var(--x); height: var(--app-h, 100vh); }', []],
    ['R1 e R2 com clamp(calc(var))', '.a { font-size: clamp(10px, calc(2vmin * var(--s)), 30px); }', ['R1 .a {font-size}', 'R2 .a {font-size}']],
    ['R1 e R2 com clamp(calc(var)) e par', '.a { font-size: clamp(10px, calc(2vmin * var(--s)), 30px); }' + FB('.a { font-size: 2vmin; }'), []],
    ['R2 clamp sozinho', '.a { font-size: clamp(10px, 2vmin, 30px); }', ['R2 .a {font-size}']],
    ['R2 clamp com reserva antes', '.a { font-size: 2vmin; font-size: clamp(10px, 2vmin, 30px); }', []],
    ['R2 reserva depois não vale', '.a { font-size: clamp(10px, 2vmin, 30px); font-size: 2vmin; }', ['R2 .a {font-size}']],
    ['R2 clamp com var: a reserva antes não protege', '.a { font-size: 2vmin; font-size: clamp(10px, var(--f), 30px); }', ['R2 .a {font-size}']],
    ['R2 clamp com var e par', '.a { font-size: clamp(10px, var(--f), 30px); }' + FB('.a { font-size: 2vmin; }'), []],
    ['R2 dentro de @supports', '@supports (width: clamp(1px, 1vw, 2px)) { .a { width: clamp(1px, 1vw, 2px); } }', []],
    ['R3 aspect-ratio', '.a { aspect-ratio: 1; }', ['R3 .a {aspect-ratio}']],
    ['R3 exceções exatas', '.deck-key.key-tall .key-icon { aspect-ratio: 1; } .deck-key.key-span:not(.key-image-fill) .key-icon { aspect-ratio: 1; }', []],
    ['R3 exceção não cobre outro seletor da lista', '.deck-key.key-tall .key-icon, .b { aspect-ratio: 1; }', ['R3 .deck-key.key-tall .key-icon, .b {aspect-ratio}']],
    ['R3 dentro de @supports', '@supports (aspect-ratio: 1) { .a { aspect-ratio: 1; } }', []],
    ['R3 no bloco de reserva também conta', FB('.a { aspect-ratio: 1; }'), ['R3 .a {aspect-ratio}']],
    ['R4 inset', '.a { inset: 0; }', ['R4 .a {inset}']],
    ['R4 inset-inline', '.a { inset-inline: 0; }', ['R4 .a {inset-inline}']],
    ['R4 dvh', '.a { height: 100dvh; }', ['R4 .a {height}']],
    ['R4 inset de box-shadow não conta', '.a { box-shadow: inset 0 0 0 1px #fff; }', []],
    ['R4 dentro de @supports', '@supports (height: 100dvh) { .a { height: var(--app-h, 100dvh); inset: 0; } }', []],
    ['R5 :is', '.a:is(.b, .c) { color: red; }', ['R5 .a:is(.b, .c)']],
    ['R5 :where', ':where(.a) .b { color: red; }', ['R5 :where(.a) .b']],
    ['R5 dentro de @supports', '@supports selector(:is(a)) { .a:is(.b) { color: red; } }', []],
    ['R6 grid sem .no-grid', '.a { display: grid; }', ['R6 .a {display}']],
    ['R6 inline-grid sem .no-grid', '.a { display: inline-grid; }', ['R6 .a {display}']],
    ['R6 grid com .no-grid', '.a { display: grid; } .no-grid .a { display: block; }', []],
    ['R6 .no-grid de outro seletor não vale', '.a { display: grid; } .no-grid .ab { display: block; }', ['R6 .a {display}']],
    ['R6 lista: cada seletor', '.a, .b { display: grid; } .no-grid .a, .no-grid .c { display: block; }', ['R6 .b {display}']],
    ['R6 dentro de @supports', '@supports (display: grid) { .a { display: grid; } }', []],
    ['R7 gap em flex', '.a { display: flex; gap: 4px; }', ['R7 .a {gap}']],
    ['R7 gap em flex com .no-flex-gap', '.a { display: flex; gap: 4px; } .no-flex-gap .a > * + * { margin-left: 4px; }', []],
    ['R7 .no-flex-gap de um descendente não vale', '.a { display: flex; gap: 4px; } .no-flex-gap .a .b > * + * { margin-left: 4px; }', ['R7 .a {gap}']],
    ['R7 row-gap e column-gap', '.a { row-gap: 1px; column-gap: 2px; }', ['R7 .a {column-gap}', 'R7 .a {row-gap}']],
    ['R7 grid pelo seletor no arquivo inteiro', '.g { display: grid; } .no-grid .g { display: block; } @media (max-height: 600px) { .g { gap: 6px; } }', []],
    ['R7 gap em grid pede .no-grid, não .no-flex-gap', '@media (min-width: 1px) { .g { display: grid; } } .g { gap: 6px; } .no-flex-gap .g > * + * { margin: 0; }', ['R6 .g {display}', 'R7 .g {gap}']],
    ['R7 dentro de @supports', '@supports (gap: 1px) { .a { gap: 4px; } }', []],
    ['R8 hex de 4 e de 8', '.a { color: #ffff; background: #11223344; }', ['R8 .a {background}', 'R8 .a {color}']],
    ['R8 hex de 3 e de 6, e seletor de id', '#abcd .x { color: #abc; background: #aabbcc; border-color: #DC2626; }', []],
    ['R9 min e max', '.a { width: min(10px, 5vw); height: max(1px, 2vh); }', ['R9 .a {height}', 'R9 .a {width}']],
    ['R9 min com reserva antes', '.a { width: 100%; max-width: 320px; width: min(320px, 100%); }', []],
    ['R9 reserva com clamp ou min não vale', '.a { width: clamp(1px, 2vw, 3px); width: min(320px, 100%); }', ['R2 .a {width}', 'R9 .a {width}']],
    ['R9 min com var: a reserva antes não protege', '.a { width: 100%; width: min(var(--w), 100%); }', ['R9 .a {width}']],
    ['R9 min com var e par', '.a { width: min(var(--w), 100%); }' + FB('.a { width: 100%; }'), []],
    ['R9 minmax, vmin, cqmin e @media (max-height) não contam', '@media (max-height: 600px) { .a { grid-template-columns: minmax(0, 1fr); font-size: 2vmin; width: 3cqmin; } }', []],
    ['R9 dentro de @supports', '@supports (width: min(1px, 2px)) { .a { width: min(1px, 2px); } }', []],
    ['keyframes: passos não contam como seletores', '@keyframes k { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }', []],
    ['R10 backdrop-filter fora de @supports', 'html.nova .a { backdrop-filter: blur(1px); }', ['R10 html.nova .a {backdrop-filter}']],
    ['R10 -webkit-backdrop-filter fora de @supports', 'html.nova .a { -webkit-backdrop-filter: blur(1px); }', ['R10 html.nova .a {-webkit-backdrop-filter}']],
    ['R10 em @supports, mas sem html.nova', '@supports ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) { .a { backdrop-filter: blur(1px); } }', ['R10 .a {backdrop-filter}']],
    ['R10 em @supports de outra coisa (o Chrome 81 tem grid)', '@supports (display: grid) { html.nova .a { backdrop-filter: blur(1px); } }', ['R10 html.nova .a {backdrop-filter}']],
    ['R10 @supports not não protege', '@supports not (backdrop-filter: blur(1px)) { html.nova .a { backdrop-filter: blur(1px); } }', ['R10 html.nova .a {backdrop-filter}']],
    ['R10 lista: todo seletor começa por html.nova', '@supports ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) { html.nova .a, .b { backdrop-filter: blur(1px); } }', ['R10 html.nova .a, .b {backdrop-filter}']],
    ['R10 html.novas não é html.nova', '@supports ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) { html.novas .a { backdrop-filter: blur(1px); } }', ['R10 html.novas .a {backdrop-filter}']],
    ['R10 certo: @supports e html.nova (com tema)', '@supports ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) { html.nova .a:not(.b), html.nova[data-tema="dia"] .a { -webkit-backdrop-filter: blur(1px); backdrop-filter: blur(1px); } }', []],
    ['R10 filter comum não conta', '.a { -webkit-filter: invert(1); filter: invert(1); }', []],
    ['R11 cqmin com var fora de @supports (com o par da R1)', '.a { font-size: calc(8cqmin * var(--s)); }' + FB('.a { font-size: 2vmin; }'), ['R11 .a {font-size}']],
    ['R11 a linha em vmin antes não protege', '.a { font-size: clamp(10px, calc(2vmin * var(--s)), 30px); font-size: clamp(10px, calc(8cqmin * var(--s)), 30px); }' + FB('.a { font-size: 2vmin; }'), ['R11 .a {font-size}']],
    ['R11 cqw com var fora do calc', '.a { width: var(--w, 10cqw); }', ['R11 .a {width}']],
    ['R11 cqh, cqi, cqb e cqmax também', '.a { height: var(--h, 1cqh); width: var(--w, 1.5cqi); top: var(--t, 1cqb); left: var(--l, 1cqmax); }', ['R11 .a {height}', 'R11 .a {left}', 'R11 .a {top}', 'R11 .a {width}']],
    ['R11 cq sem var não conta (o Chrome 81 descarta ao ler e vale a anterior)', '.a { padding: 2vmin; padding: clamp(6px, 5cqmin, 24px); }', []],
    ['R11 dentro de @supports (width: 1cqmin)', '@supports (width: 1cqmin) { .a { font-size: calc(8cqmin * var(--s)); } }', []],
    ['R11 @supports de outra coisa não protege', '@supports (display: grid) { .a { font-size: calc(8cqmin * var(--s)); } }', ['R11 .a {font-size}']],
    ['R11 @supports not não protege', '@supports not (width: 1cqmin) { .a { font-size: calc(8cqmin * var(--s)); } }', ['R1 .a {font-size}', 'R11 .a {font-size}']],
    ['R11 vmin com var não conta', '.a { font-size: calc(2vmin * var(--s)); }' + FB('.a { font-size: 2vmin; }'), []],
];
for (const [name, css, want] of CASES) {
    const got = keysOf(lint(css));
    check(`exemplo: ${name}`, JSON.stringify(got) === JSON.stringify(want.slice().sort()), { got, want });
}
check('exemplo: parser devolve { sel, at, decls }', (() => {
    const r = parseCss('@media (max-height: 600px) { .a, .b { gap: 6px; color: red } }');
    return r.length === 1 && r[0].sel === '.a, .b' && JSON.stringify(r[0].at) === '["@media (max-height: 600px)"]' &&
        JSON.stringify(r[0].decls) === '[{"prop":"gap","val":"6px"},{"prop":"color","val":"red"}]';
})());

// ---------- style.css ----------
const res = lint(fs.readFileSync(cssPath, 'utf8'));
// o parser enxergou o arquivo (senão as regras passariam sem conferir nada)
check('style.css: parser achou as regras', res.rules.length > 200, res.rules.length);
check('style.css: bloco de reserva @supports not (font-size: clamp(...)) achado e com regras', res.fallback.length >= 10, res.fallback.length);
check('style.css: .hardware-hud conta como grid e .pair-card não', res.isGridSel('.hardware-hud') && !res.isGridSel('.pair-card'));
for (const id of ['R1', 'R2', 'R3', 'R6', 'R7', 'R10', 'R11']) check(`style.css: ${id} conferiu declarações`, (res.seen[id] || 0) > 0, res.seen[id] || 0);
// Toda declaração com unidade cq fica num @supports que testa a unidade (decisão 12 do controlador), com var() ou sem
{
    const cqOut = res.rules.filter((r) => !guardedBy(r, CQ_UNIT) && r.decls.some((d) => CQ_UNIT.test(d.val)));
    check('style.css: toda declaração com unidade cq dentro de @supports (width: 1cqmin)', cqOut.length === 0, cqOut.map((r) => r.sel));
}

// ---------- palco por retângulos (Parte B, Tarefa 5) ----------
// As teclas ficam em position:absolute com o retângulo do motor (left/top/width/height em px) num palco medido, o
// #deck-grid-wrap; nada de CSS Grid nem de padding/gap no contêiner, que deslocariam o palco do referencial do motor.
{
    const declsOf = (sel, pred) => res.rules.filter((r) => selsOf(r).includes(sel) && (!pred || pred(r))).reduce((all, r) => all.concat(r.decls.map((d) => Object.assign({ at: r.at }, d))), []);
    const has = (sel, prop, re, pred) => declsOf(sel, pred).some((d) => d.prop === prop && re.test(d.val));
    check('palco: .deck-grid sem display:grid', !declsOf('.deck-grid').some(isGridDisplay) && !res.isGridSel('.deck-grid'));
    check('palco: .deck-grid sem grid-template nem gap', !declsOf('.deck-grid').some((d) => /^grid-template|^grid-gap$/.test(d.prop) || GAP_PROPS.includes(d.prop)));
    check('palco: .deck-key com position:absolute fora de .no-grid (vale em todo navegador)', has('.deck-key', 'position', /^absolute$/, (r) => !r.at.length) &&
        !declsOf('.deck-key', (r) => !r.at.length).some((d) => d.prop === 'position' && !/^absolute$/.test(d.val)));
    check('palco: sem regra só do .no-grid para a grade ou as teclas', !res.rules.some((r) => selsOf(r).some((s) => /^\.no-grid \.deck-grid\b/.test(s))));
    const wrapDecls = declsOf('.deck-grid-wrap').concat(declsOf('#deck-grid-wrap'));
    check('palco: #deck-grid-wrap sem padding', !wrapDecls.some((d) => /^padding/.test(d.prop)), wrapDecls.filter((d) => /^padding/.test(d.prop)));
    check('palco: #deck-grid-wrap absoluto, do tamanho do contêiner e recortando as outras páginas',
        has('.deck-grid-wrap', 'position', /^absolute$/) && has('.deck-grid-wrap', 'width', /^100%$/) && has('.deck-grid-wrap', 'height', /^100%$/) && has('.deck-grid-wrap', 'overflow', /^hidden$/));
    check('palco: .deck-container sem padding nem gap (o motor dá as margens)', !declsOf('.deck-container').some((d) => (/^padding/.test(d.prop) && !/^0(px)?$/.test(d.val)) || GAP_PROPS.includes(d.prop)),
        declsOf('.deck-container').filter((d) => /^padding|gap/.test(d.prop)));
    check('palco: .deck-container com var(--app-h, 100vh)', has('.deck-container', 'height', /^var\(--app-h,\s*100vh\)$/));
    check('palco: sem `.deck-container > * + *` (a margem do Chrome 81 empurraria o palco para baixo)', !res.rules.some((r) => selsOf(r).some((s) => /\.deck-container > \*/.test(s))));
    check('palco: sem .ios-standalone .deck-container (os 20 px da barra vêm da sonda, pelo motor)', !res.rules.some((r) => selsOf(r).some((s) => /\.ios-standalone \.deck-container/.test(s))));
    // O bloco do canto saiu (Tarefa 11): o anel de conexão fica no pé, e nenhuma tecla é recortada
    check('palco: HUD absoluto por cima do palco, sem a margem do canto', has('.hardware-hud', 'position', /^absolute$/) && !declsOf('.hardware-hud').some((d) => /^margin/.test(d.prop)));
    check('sem canto: nenhum seletor com [data-index="0"], key-corner, corner-hidden, .deck-corner ou .corner-*',
        !res.rules.some((r) => /\[data-index="0"\]|key-corner|corner-hidden|\.deck-corner|\.corner-|\.conn-dot/.test(r.sel)), res.rules.filter((r) => /corner|conn-dot/.test(r.sel)).map((r) => r.sel));
    check('sem canto: nenhuma tecla com clip-path', !res.rules.some((r) => /deck-key/.test(r.sel) && r.decls.some((d) => /clip-path/.test(d.prop))));
    check('anel: .deck-ring absoluto, sem grid nem flex (o botão do Safari 9 não vira flex)', has('.deck-ring', 'position', /^absolute$/) && !declsOf('.deck-ring').some((d) => d.prop === 'display'));
}

const reported = new Set();
for (const id of RULE_IDS) {
    const mine = res.violations.filter((v) => v.rule === id);
    if (!mine.length) { check(`${id}: nenhuma violação (${res.seen[id] || 0} conferida(s))`, true); continue; }
    for (const v of mine) {
        const name = `${id} ${v.kind}: ${normSel(v.sel)}` + (v.prop ? ` (${v.prop})` : '');
        if (reported.has(name)) continue;
        reported.add(name);
        check(name, false, v.val);
    }
}

console.log(`\n${total} verificações, ${fails} falha(s)`);
console.log(fails ? `${fails} falha(s)` : 'Tudo OK');
process.exit(fails ? 1 : 0);
