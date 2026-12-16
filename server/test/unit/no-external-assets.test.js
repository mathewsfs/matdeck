// O MatDeck é de rede local: nenhuma página pode depender da internet para dar sinal de vida. Uma folha de estilo
// externa no <head> (era o Google Fonts) bloqueia os scripts que vêm depois: com a internet lenta ou bloqueada, o deck
// e o gerenciador ficavam em branco por vários segundos. Uso: node no-external-assets.test.js
const fs = require('fs');
const path = require('path');

let fails = 0;
const check = (n, ok, extra) => { console.log((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const web = path.join(__dirname, '..', '..', 'web');
const pages = fs.readdirSync(web).filter((f) => f.endsWith('.html'));
check('há páginas para conferir', pages.length >= 2, pages);
for (const page of pages) {
    const html = fs.readFileSync(path.join(web, page), 'utf8');
    const external = [];
    for (const tag of html.match(/<(link|script|img|iframe|source)\b[^>]*>/gi) || []) {
        if (/^<link\b/i.test(tag) && /\brel=["']?(preconnect|dns-prefetch)\b/i.test(tag)) { external.push(tag); continue; }
        if (/\b(href|src)=["']?(https?:)?\/\//i.test(tag) && !/^<a\b/i.test(tag)) external.push(tag);
    }
    check(`${page}: sem recurso externo (folha, script, fonte, imagem, preconnect)`, external.length === 0, external);
}
for (const css of fs.readdirSync(web).filter((f) => f.endsWith('.css'))) {
    const text = fs.readFileSync(path.join(web, css), 'utf8');
    const ext = text.match(/@import[^;]*|url\(\s*["']?(https?:)?\/\/[^)]*\)/gi) || [];
    check(`${css}: sem @import nem url() externos`, ext.length === 0, ext);
}
console.log(fails ? `\n${fails} check(s) falharam` : '\nTodos os checks passaram');
process.exitCode = fails ? 1 : 0;
