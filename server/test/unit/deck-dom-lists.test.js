// As listas do DOM falso do deck (test/fake-deck-dom.js) são as do navegador, não Array.
//  No Chrome e no Safari, querySelectorAll e childNodes devolvem NodeList, e children, getElementsByTagName, getElementsByClassName e
//  attributes devolvem HTMLCollection ou NamedNodeMap: sem find, indexOf, map, filter, some, slice... Um `.find` ou `.indexOf` nelas no
//  app.js passaria no teste (que era Array) e lançaria TypeError no tablet. O código da página (app.js, app.legacy.js, layout.js e
//  faces.js, que rodam em vm com esses nomes de arquivo) só enxerga length, índice, item(), forEach (só na NodeList) e a iteração;
//  o teste, que é Node puro, segue com os métodos de Array para conferir a árvore.
// Uso: node deck-dom-lists.test.js
const vm = require('vm');
const { loadDeck } = require('../fake-deck-dom');

let fails = 0, total = 0;
const check = (n, ok, extra) => { total++; console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };

// Roda um trecho "como a página": o nome do arquivo é o do bundle, e o trecho devolve o texto do erro (ou 'ok').
const asPage = (d, file, code) => {
    try { return String(vm.runInContext('(function () { ' + code + ' })()', d.ctx, { filename: file })); } catch (e) { return 'ERRO ' + (e && e.message); }
};
const BLOCKED = ['find', 'findIndex', 'indexOf', 'lastIndexOf', 'includes', 'map', 'filter', 'some', 'every', 'reduce', 'slice', 'concat', 'join', 'flatMap', 'at', 'sort', 'reverse'];
const LISTS = {
    'querySelectorAll': "document.querySelectorAll('div')",
    'childNodes': 'document.body.childNodes',
    'children': 'document.body.children',
    'getElementsByTagName': "document.getElementsByTagName('div')",
    'getElementsByClassName': "document.getElementsByClassName('deck-key')",
    'attributes': "document.getElementById('deck-grid').attributes"
};

for (const [bundle, opts, file] of [['app.js', {}, 'app.js'], ['app.legacy.js', { legacy: true }, 'app.legacy.js']]) {
    const d = loadDeck(opts);
    // a página precisa ter elementos de verdade nas listas
    d.serverSend({ event: 'loadProfile', id: 'p1', name: 'P1', rows: 2, cols: 2, keys: [{ index: 0, title: 'A', actionId: 'a:0' }, { index: 1, title: 'B', actionId: 'a:1' }] });
    for (const [name, expr] of Object.entries(LISTS)) {
        const len = Number(asPage(d, file, 'return ' + expr + '.length;'));
        check(`${bundle}: ${name} tem itens para o teste valer (length ${len})`, len > 0, len);
        const leaks = BLOCKED.filter((m) => asPage(d, file, `return typeof ${expr}.${m};`) !== 'undefined');
        check(`${bundle}: ${name} não tem ${BLOCKED.join(', ')} para a página`, leaks.length === 0, leaks);
        check(`${bundle}: ${name}.find(...) lança TypeError na página, como no navegador`, /ERRO .*find is not a function/.test(asPage(d, file, `return ${expr}.find(function (x) { return x; });`)), asPage(d, file, `return ${expr}.find(function (x) { return x; });`));
        check(`${bundle}: ${name}.indexOf(...) lança TypeError na página`, /ERRO .*indexOf is not a function/.test(asPage(d, file, `return ${expr}.indexOf(null);`)));
        check(`${bundle}: ${name} tem length, índice e item()`, asPage(d, file, `var l = ${expr}; return l.length > 0 && l[0] !== undefined && l.item(0) === l[0] && l.item(l.length) === null;`) === 'true');
        check(`${bundle}: ${name} segue iterável e vira Array de verdade com Array.from e Array.prototype.slice.call`, asPage(d, file, `var l = ${expr}; var n = 0; for (var x of l) n++; var a = Array.from(l), b = Array.prototype.slice.call(l), c = [].concat(Array.prototype.slice.call(l)); return n === l.length && a.length === n && b.length === n && c.length === n && Array.isArray(a) && b.map(function (x) { return x; }).length === n && b.indexOf(b[0]) === 0 && a.filter(Boolean).length === n && a.find(Boolean) === a[0];`) === 'true', asPage(d, file, `var l = ${expr}; return [Array.from(l).length, Array.prototype.slice.call(l).length];`));
    }
    for (const name of ['querySelectorAll', 'childNodes']) {
        check(`${bundle}: a NodeList (${name}) tem forEach, entries, keys e values`, asPage(d, file, `var l = ${LISTS[name]}, n = 0; l.forEach(function (x, i, list) { if (list === l && x === l[i]) n++; }); return n === l.length && typeof l.entries === 'function' && typeof l.keys === 'function' && typeof l.values === 'function';`) === 'true');
    }
    for (const name of ['children', 'getElementsByTagName', 'getElementsByClassName', 'attributes']) {
        check(`${bundle}: a HTMLCollection (${name}) não tem forEach, entries, keys nem values`, asPage(d, file, `var l = ${LISTS[name]}; return [typeof l.forEach, typeof l.entries, typeof l.keys, typeof l.values].join();`) === 'undefined,undefined,undefined,undefined');
    }
    check(`${bundle}: a childNodes é viva (a mesma lista acompanha o que entra e sai)`, asPage(d, file, `var el = document.createElement('div'), kids = el.childNodes; el.appendChild(document.createElement('i')); el.appendChild(document.createElement('b')); var two = kids.length === 2 && kids[1].localName === 'b'; el.firstChild.remove(); var one = kids.length === 1 && kids === el.childNodes; el.innerHTML = '<u></u><u></u><u></u>'; var three = kids.length === 3 && kids === el.childNodes; el.textContent = ''; return two && one && three && kids.length === 0;`) === 'true');
    // o que o teste (Node puro) faz continua valendo
    check(`${bundle}: o teste segue com os métodos de Array nas listas (map, filter, find, indexOf, slice, some)`, (() => {
        const grid = d.el('deck-grid');
        const kids = grid.children, nodes = grid.childNodes, all = d.doc.querySelectorAll('div');
        return kids.map((k) => k.id).length === kids.length && kids.filter((k) => k.id).length > 0 && kids.find((k) => k.id) === kids[0] && kids.indexOf(kids[1]) === 1 &&
            nodes.slice(0, 1).length === 1 && nodes.some((n) => n.nodeType === 1) && all.filter((x) => x.id === 'deck-grid')[0] === grid && d.keys().map((k) => k.id).length === d.keys().length;
    })());
    check(`${bundle}: nenhum erro do deck`, d.errors.length === 0, d.errors);
}

console.log(`\n${total} verificações, ${fails} falha(s)`);
console.log(fails ? `${fails} check(s) falharam` : 'Todos os checks passaram');
process.exit(fails ? 1 : 0);
