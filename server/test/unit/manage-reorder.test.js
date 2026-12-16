// Reorganizar teclas e blocos no gerenciador (server/web/manage.js): planejador de movimento, arrasto por célula
// com pré-visualização, atualizações vivas e troca de perfil no meio do arrasto, linhas/colunas, campo "Tamanho"
// do inspetor e teclado. Roda o manage.js INTEIRO num contexto vm com o DOM falso de ../fake-manage-dom.js
// (ouvintes reais, sem navegador). Uso: node manage-reorder.test.js [semente]
//
// Categorias: R = regressão (defeito que existia); N = contrato novo; C = controle (já funcionava e continua).
'use strict';
const fs = require('fs');
const path = require('path');
const { loadManage, clone } = require('../fake-manage-dom');

let fails = 0;
const tally = { R: { ok: 0, fail: 0 }, N: { ok: 0, fail: 0 }, C: { ok: 0, fail: 0 } };
const check = (kind, n, ok, extra) => {
    tally[kind][ok ? 'ok' : 'fail']++;
    console.log((ok ? 'OK  ' : 'FAIL') + ' [' + kind + '] ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra)));
    if (!ok) fails++;
};

// Layout do perfil "Main" do dono do projeto (só estrutura: ação, título e tamanho)
const MAIN = () => ({
    id: 'default', name: 'Main', rows: 4, cols: 7, builtin: true, editable: true, showHardwareHud: false,
    keys: [
        { index: 0, title: 'Sala de voz', actionId: 'discord:voice_room', colSpan: 2, rowSpan: 2 },
        { index: 2, title: 'Focar janela', actionId: 'discord:focus' }, { index: 3, title: 'Push to Talk', actionId: 'discord:ptt' },
        { index: 4, title: 'Claude: resumo', actionId: 'claude:summary', colSpan: 3, rowSpan: 2 },
        { index: 9, title: 'Microfone', actionId: 'discord:toggle_mute' }, { index: 10, title: 'Surdo', actionId: 'discord:toggle_deafen' },
        { index: 14, title: 'CPU', actionId: 'stats:cpu', colSpan: 2 },
        { index: 18, title: 'Claude: janelas', actionId: 'ai:claude', colSpan: 3 },
        { index: 21, title: 'GPU', actionId: 'stats:gpu' }, { index: 22, title: 'RAM', actionId: 'stats:ram' },
        { index: 23, title: 'Tocando agora', actionId: 'player:now_playing', colSpan: 2 },
        { index: 25, title: 'Anterior', actionId: 'spotify:prev' }, { index: 26, title: 'Play', actionId: 'spotify:play_pause' }, { index: 27, title: 'Próxima', actionId: 'spotify:next' }
    ]
});

const isEmpty = (k) => !(k && (k.title || k.actionId || k.icon || k.badge));
const isSlider = (k) => !!(k.isSlider || (k.actionId && (k.actionId.startsWith('vol_slider:') || k.actionId === 'spotify:mixer')));
// `tall` (legado) = fader 1x2
const spanOfKey = (k) => ({ w: Math.max(1, parseInt(k.colSpan, 10) || 1), h: Math.max(1, parseInt(k.rowSpan, 10) || (k.tall && isSlider(k) ? 2 : 1)) });
const isOccupant = (k) => !!k && (!isEmpty(k) || spanOfKey(k).w > 1 || spanOfKey(k).h > 1);
const keyName = (k) => k.title || k.testId || `#${k.index}`;
const layout = (p) => (p.keys || []).filter(isOccupant).map((k) => `${k.index}:${keyName(k)}:${spanOfKey(k).w}x${spanOfKey(k).h}`).sort();
const sizes = (p) => { const o = {}; for (const k of (p.keys || []).filter(isOccupant).sort((a, b) => keyName(a).localeCompare(keyName(b)))) o[keyName(k)] = `${spanOfKey(k).w}x${spanOfKey(k).h}`; return o; };
/** JSON com as chaves em ordem (comparar objetos sem depender da ordem de inserção). */
const stableJson = (v) => (Array.isArray(v) ? `[${v.map(stableJson).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}` : JSON.stringify(v));
const where = (p, title) => { const k = (p.keys || []).find((x) => x && keyName(x) === title); return k ? `${k.index}:${spanOfKey(k).w}x${spanOfKey(k).h}` : 'sumiu'; };
/** Invariantes da seção 7.1 pelo tamanho GUARDADO: tamanho inteiro >= 1, dentro da grade, sem célula disputada (o que também pega tecla com conteúdo escondida). */
function violations(p, involved = null) {
    const out = [];
    const owner = new Map();
    const seen = new Set();
    const mark = (...names) => { if (involved) names.forEach((n) => involved.add(n)); };
    for (const k of p.keys || []) {
        if (!isOccupant(k)) continue;
        if (seen.has(k.index)) { out.push(`índice ${k.index} repetido`); continue; }
        seen.add(k.index);
        const { w, h } = spanOfKey(k);
        const col = k.index % p.cols, row = Math.floor(k.index / p.cols);
        if (k.index < 0 || k.index >= p.rows * p.cols) { out.push(`${keyName(k)}: fora da grade`); mark(keyName(k)); continue; }
        if (col + w > p.cols || row + h > p.rows) { out.push(`${keyName(k)}: ${w}x${h} passa da borda`); mark(keyName(k)); }
        for (let y = row; y < Math.min(p.rows, row + h); y++) for (let x = col; x < Math.min(p.cols, col + w); x++) {
            const i = y * p.cols + x;
            if (owner.has(i)) { out.push(`célula ${i}: ${owner.get(i)} e ${keyName(k)}`); mark(owner.get(i), keyName(k)); } else owner.set(i, keyName(k));
        }
    }
    return out;
}
/** Nomes das teclas envolvidas em conflito (passa da borda ou divide célula). */
const conflictNames = (p) => { const s = new Set(); violations(p, s); return s; };

/** Semente do teste de propriedade (aleatório reprodutível). */
const SEED = Number(process.argv[2]) || 20261210;
function prng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Carrega o gerenciador com o perfil Main ativo no tablet (ou outros perfis). */
const boot = (profiles = { default: MAIN() }, current = 'default', opts = {}) => loadManage({ profiles, current, ...opts });
/** Recoloca um perfil fresco no gerenciador já carregado (sem recarregar o arquivo). */
function reset(m, prof) {
    const st = m.state();
    st.profiles[prof.id] = clone(prof);
    st.editingId = prof.id;
    st.selected = null;
    st.liveKeys = {};
    m.run('renderAll()');
    m.toasts.length = 0;
    return st.profiles[prof.id];
}
const has = (m, name) => m.run(`typeof ${name} === 'function'`);

(async () => {
    // ============================================================ 1. mover nunca muda o tamanho (todos os arrastos do Main)
    {
        const m = await boot();
        const base = m.profile();
        m.run('normalizeKeys(state.profiles.default)');
        const cov = m.run('coveredIndexes(state.profiles.default)');
        const visible = base.keys.filter((k) => !cov.has(k.index));
        let total = 0, refusals = 0;
        const lost = [], broken = [], silent = [], badReason = [];
        for (const s of visible.filter((k) => !isEmpty(k))) for (const t of visible) {
            if (s.index === t.index) continue;
            total++;
            const p = reset(m, MAIN());
            const before = sizes(p), lay = layout(p);
            m.run(`swapKeys(${s.index}, ${t.index})`);
            const q = m.profile();
            const after = sizes(q);
            if (Object.keys(before).some((a) => before[a] !== after[a]) || Object.keys(after).length !== Object.keys(before).length) lost.push(`${s.index}->${t.index}`);
            const v = violations(q);
            if (v.length) broken.push(`${s.index}->${t.index}: ${v[0]}`);
            const unchanged = JSON.stringify(layout(q)) === JSON.stringify(lay);
            if (unchanged) {
                if (!m.toasts.length) silent.push(`${s.index}->${t.index}`);
                else { refusals++; if (!m.toasts.some((x) => x.type === 'warning' && /“[^”]+”/.test(x.msg))) badReason.push(`${s.index}->${t.index}: ${m.toasts.map((x) => x.msg).join(' | ')}`); }
            }
        }
        check('R', `mover (swapKeys) nunca altera colSpan/rowSpan de ninguém nem some com tecla: ${total} arrastos no perfil Main`, lost.length === 0, { perdem: lost.length, exemplos: lost.slice(0, 8) });
        check('R', 'depois de qualquer arrasto a grade continua válida (sem sobreposição, nada escondido, nada fora da borda)', broken.length === 0, { quebrados: broken.length, exemplos: broken.slice(0, 5) });
        check('C', 'arrasto que não muda nada sempre avisa o motivo', silent.length === 0, { silenciosos: silent.length, exemplos: silent.slice(0, 5) });
        check('R', 'há recusas de verdade (a verificação acima não passa por vacuidade) e cada uma nomeia quem impede', refusals > 0 && badReason.length === 0, { recusas: refusals, semNome: badReason.slice(0, 3) });
    }

    // ============================================================ 2. casos nomeados (regra 7.3 com encaixe e 7.4)
    {
        const m = await boot();
        // função ausente (antes da correção) vira falha da verificação, não erro que interrompe o arquivo
        const tryRun = (code) => { try { m.run(code); } catch (e) { m.toasts.push({ msg: `ERRO: ${e.message}`, type: 'error' }); } };
        const run = (code) => { const p = reset(m, MAIN()); tryRun(code); return { p: m.profile(), toasts: m.toasts.slice(), before: p }; };
        let r = run('swapKeys(0, 16)');
        check('R', 'bloco 2x2 solto na célula 16: vai inteiro (2x2) e o "Tocando agora" que estava dentro vai para onde o bloco estava', where(r.p, 'Sala de voz') === '16:2x2' && where(r.p, 'Tocando agora') === '7:2x1' && !violations(r.p).length, { sala: where(r.p, 'Sala de voz'), tocando: where(r.p, 'Tocando agora') });
        r = run('swapKeys(9, 0)');
        check('R', 'tecla 1x1 solta em cima do bloco 2x2: recusado, o bloco continua 2x2 no lugar e o aviso sugere arrastar o bloco maior', where(r.p, 'Sala de voz') === '0:2x2' && where(r.p, 'Microfone') === '9:1x1' && r.toasts.some((t) => /Sala de voz/.test(t.msg) && /arraste/i.test(t.msg)), { sala: where(r.p, 'Sala de voz'), avisos: r.toasts.map((t) => t.msg) });
        r = run('swapKeys(0, 4)');
        check('R', 'bloco 2x2 solto sobre o bloco 3x2: os dois mantêm tamanho e lugar, com aviso nomeando "Claude: resumo"', where(r.p, 'Sala de voz') === '0:2x2' && where(r.p, 'Claude: resumo') === '4:3x2' && r.toasts.some((t) => /Claude: resumo/.test(t.msg)), { avisos: r.toasts.map((t) => t.msg) });
        r = run('swapKeys(14, 27)');
        check('R', 'bloco 2x1 solto na última coluna: encosta na borda (26-27) e "Play"/"Próxima" vão para 14/15', where(r.p, 'CPU') === '26:2x1' && where(r.p, 'Play') === '14:1x1' && where(r.p, 'Próxima') === '15:1x1', { cpu: where(r.p, 'CPU'), play: where(r.p, 'Play'), prox: where(r.p, 'Próxima') });
        r = run('swapKeys(14, 16)');
        check('C', 'bloco 2x1 solto onde cabe continua 2x1 e muda de lugar', where(r.p, 'CPU') === '16:2x1');
        r = run('swapKeys(4, 0)');
        check('R', 'bloco 3x2 sobre o canto do 2x2: troca de lugar com o conjunto "Sala de voz, Focar e Microfone" (mesma arrumação)', where(r.p, 'Claude: resumo') === '0:3x2' && where(r.p, 'Sala de voz') === '4:2x2' && where(r.p, 'Focar janela') === '6:1x1' && where(r.p, 'Microfone') === '13:1x1', layout(r.p));
        r = run('moveKey(14, 24)');
        check('N', 'encaixe: bloco 2x1 solto meio de lado sobre outro 2x1 troca com ele', where(r.p, 'CPU') === '23:2x1' && where(r.p, 'Tocando agora') === '14:2x1', { cpu: where(r.p, 'CPU'), tocando: where(r.p, 'Tocando agora') });
        r = run('moveKey(0, 2, { grab: { x: 1, y: 0 } })');
        check('N', 'bloco 2x2 pego pela célula da direita anda uma coluna; "Focar" e "Microfone" ocupam a faixa liberada', where(r.p, 'Sala de voz') === '1:2x2' && where(r.p, 'Focar janela') === '0:1x1' && where(r.p, 'Microfone') === '7:1x1', layout(r.p));
        r = run('moveKey(18, 25)');
        check('N', 'bloco 3x1 sobre a linha de baixo troca com as três teclas dela', where(r.p, 'Claude: janelas') === '25:3x1' && where(r.p, 'Anterior') === '18:1x1' && where(r.p, 'Play') === '19:1x1' && where(r.p, 'Próxima') === '20:1x1', layout(r.p));
        // ida e volta
        let p = reset(m, MAIN());
        const lay0 = layout(p);
        tryRun('swapKeys(0, 16)');
        tryRun(`swapKeys(${m.profile().keys.find((k) => k.title === 'Sala de voz').index}, 0)`);
        check('R', 'ida e volta (bloco 2x2 para a célula 16 e de volta) devolve o layout inicial', JSON.stringify(layout(m.profile())) === JSON.stringify(lay0), layout(m.profile()).filter((s) => !lay0.includes(s)));
        // diagonal com teclas no caminho (sem encaixe)
        const diag = { id: 'default', name: 'Diag', rows: 3, cols: 3, editable: true, keys: [{ index: 0, title: 'B', colSpan: 2, rowSpan: 2 }, { index: 8, title: 'X' }] };
        p = reset(m, diag);
        tryRun('moveKey(0, 4, { snap: false })');
        check('N', 'deslize na diagonal por cima de outra tecla é recusado com motivo (sem encaixe)', JSON.stringify(layout(m.profile())) === JSON.stringify(layout(diag)) && m.toasts.some((t) => /diagonal/i.test(t.msg)), m.toasts.map((t) => t.msg));
        // preset já inconsistente: mover os blocos envolvidos é recusado nomeando o outro; o resto continua livre
        const bad = { id: 'default', name: 'Ruim', rows: 2, cols: 5, editable: true, keys: [{ index: 0, title: 'A', colSpan: 2 }, { index: 1, title: 'B', colSpan: 2 }, { index: 3, title: 'Borda', colSpan: 3 }, { index: 7, title: 'C' }] };
        p = reset(m, bad);
        tryRun('swapKeys(0, 6)');
        const refusedA = JSON.stringify(layout(m.profile())) === JSON.stringify(layout(bad)) && m.toasts.some((t) => /“B”/.test(t.msg));
        m.toasts.length = 0;
        tryRun('swapKeys(3, 5)');
        const refusedBorder = JSON.stringify(layout(m.profile())) === JSON.stringify(layout(bad)) && m.toasts.some((t) => /borda/i.test(t.msg));
        m.toasts.length = 0;
        tryRun('swapKeys(7, 9)');
        check('N', 'preset inconsistente: bloco sobreposto ou passando da borda não se move (aviso nomeia o outro); tecla fora do conflito se move', refusedA && refusedBorder && where(m.profile(), 'C') === '9:1x1', { refusedA, refusedBorder, c: where(m.profile(), 'C') });
    }

    // ============================================================ 3. alvo por célula
    {
        const m = await boot();
        check('N', 'existe um movimento por CÉLULA de destino (moveKey(de, célula, { grab }))', has(m, 'moveKey') && has(m, 'planMove'));
        if (has(m, 'moveKey')) {
            m.run('moveKey(14, 15)');
            check('N', 'bloco 2x1 anda UMA célula para a direita (14 -> 15) mantendo 2x1', where(m.profile(), 'CPU') === '15:2x1', layout(m.profile()));
        } else check('N', 'bloco 2x1 anda UMA célula para a direita (14 -> 15) mantendo 2x1', false, 'sem moveKey');
        // o planejador é puro: não muda o perfil
        if (has(m, 'planMove')) {
            const p = reset(m, MAIN());
            const lay = JSON.stringify(p.keys);
            const plan = m.run('planMove(state.profiles.default, 0, 16)');
            check('N', 'planMove só planeja (não mexe no perfil) e devolve tipo, destino e deslocados', JSON.stringify(m.profile().keys) === lay && plan.kind === 'swap' && plan.to === 16 && plan.displaced.length === 1 && plan.displaced[0].from === 23 && plan.displaced[0].to === 7, { kind: plan.kind, to: plan.to, displaced: plan.displaced });
        }
    }

    // ============================================================ 4. inspetor e catálogo: crescer nunca sobrepõe (canSpan)
    {
        const m = await boot();
        reset(m, MAIN());
        m.state().selected = 10;
        m.el('f-col-span').value = '3'; m.el('f-row-span').value = '1';
        m.run('applySpanFromInspector()');
        check('R', 'inspetor: crescer a tecla 10 para 3 colunas por cima do bloco 3x2 vizinho é recusado com aviso que nomeia o bloco', !violations(m.profile()).length && m.toasts.some((t) => /Claude: resumo/.test(t.msg)), { colSpan: m.profile().keys[10].colSpan, violacoes: violations(m.profile()).slice(0, 3), avisos: m.toasts.map((t) => t.msg) });
        reset(m, MAIN());
        m.run('state.profiles.default.keys = state.profiles.default.keys.filter(k => k.index !== 10)');
        m.run("assignAction(10, { id: 'spotify:transport', label: 'Controles', kind: 'action', defaultSpan: { cols: 2, rows: 1 } })");
        check('R', 'catálogo: ação com tamanho padrão 2x1 na célula 10 (vizinha do bloco 3x2) não cria sobreposição', !violations(m.profile()).length, { colSpan: m.profile().keys[10].colSpan, violacoes: violations(m.profile()).slice(0, 3) });
        check('R', 'canSpan considera ocupada toda célula de outro bloco (tecla 10 em 3x1 e 4x1 = não cabe)', m.run('canSpan(keyRef(10), 3, 1)') === false && m.run('canSpan(keyRef(10), 4, 1)') === false && m.run('canSpan(keyRef(16), 2, 1)') === true);
    }

    // ============================================================ 6. arrasto pela tela: alvo por célula, pré-visualização, fantasma, seleção
    {
        const CATALOG = { groups: [{ id: 'g', label: 'Grupo', actions: [{ id: 'spotify:like', label: 'Curtir', kind: 'action' }] }] };
        const m = await boot(undefined, undefined, { catalog: CATALOG });
        const g = m.geom();
        const rectOf = (i, w = 1, hh = 1) => ({ x: i % 7, w, y: Math.floor(i / 7), h: hh });
        const sameRect = (a, b) => !!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
        const release = (pt) => m.fireWindow('pointerup', { pointerId: 1, clientX: pt.x, clientY: pt.y });
        const move = (pt) => m.fireWindow('pointermove', { pointerId: 1, clientX: pt.x, clientY: pt.y });

        // alvo pela geometria: o vão entre duas células se divide ao meio; fora da grade não há alvo
        reset(m, MAIN());
        m.drag(m.node(10), m.cellPoint(10), [m.cellPoint(16)], { release: false });
        const gapY = m.cellPoint(16).y;
        move({ x: g.left + 2 * g.pitch + g.size + 14 * 0.4, y: gapY });
        const left = m.preview();
        move({ x: g.left + 2 * g.pitch + g.size + 14 * 0.6, y: gapY });
        const right = m.preview();
        move({ x: g.left - 14, y: gapY });
        const outside = m.preview();
        m.key(m.doc.body, 'Escape');
        check('N', 'o alvo vem da posição do ponteiro na grade: vão dividido ao meio entre as células 16 e 17; fora da grade não há alvo', !!left && !!right && sameRect(left.rect, rectOf(16)) && sameRect(right.rect, rectOf(17)) && outside === null, { left, right, outside });

        // pré-visualização = resultado (bloco 2x2 na célula 16) + fantasma do tamanho do bloco preso ao ponto de pega
        reset(m, MAIN());
        const down = m.cellPoint(0, 0.3, 0.4);
        m.drag(m.node(0), down, [m.cellPoint(16, 0.3, 0.4)], { release: false });
        const pv = m.preview();
        const ghost = m.ghost();
        const clone = ghost && ghost.children[0];
        const px = `${2 * g.size + 14}px`;
        const at = m.cellPoint(16, 0.3, 0.4);
        const offX = down.x - g.left, offY = down.y - g.top;
        check('N', 'durante o arrasto: retângulo do tamanho do bloco no destino (troca) e o deslocado mostrado para onde vai', !!pv && pv.state === 'swap' && sameRect(pv.rect, rectOf(16, 2, 2)) && pv.shifts.length === 1 && pv.shifts[0].from === 23 && pv.shifts[0].to === 7 && sameRect(pv.shifts[0].rect, rectOf(7, 2, 1)), pv);
        check('N', 'fantasma translúcido no tamanho real do bloco, sem o X de limpar, preso ao ponto de pega; origem esmaecida', !!ghost && ghost.classList.contains('is-block') && !!clone && clone.classList.contains('mkey') && clone.style.width === px && clone.style.height === px && clone.style.getPropertyValue('--key-size') === `${g.size}px` && !clone.querySelector('.mkey-clear') && clone.dataset.index === undefined && ghost.style.transform === `translate(${Math.round(at.x - offX)}px, ${Math.round(at.y - offY)}px)` && m.node(0).classList.contains('is-dragging'),
            { ghost: !!ghost, w: clone && clone.style.width, esperado: px, transform: ghost && ghost.style.transform, dragging: m.node(0) && m.node(0).classList.contains('is-dragging') });
        release(at);
        let p = m.profile();
        check('N', 'ao soltar acontece exatamente o que a pré-visualização mostrava; fantasma e pré-visualização somem', where(p, 'Sala de voz') === '16:2x2' && where(p, 'Tocando agora') === '7:2x1' && !violations(p).length && !m.ghost() && m.preview() === null, { sala: where(p, 'Sala de voz'), tocando: where(p, 'Tocando agora') });
        check('N', 'soltar sem tecla selecionada não seleciona nada (não abre o inspetor) e o foco fica na tecla movida', m.state().selected === null && m.doc.activeElement === m.node(16), { selected: m.state().selected, foco: m.doc.activeElement.dataset && m.doc.activeElement.dataset.index });

        // ponto de pega: bloco 2x2 pego pela célula da direita, ponteiro na célula 2
        reset(m, MAIN());
        m.drag(m.node(0), m.cellPoint(1), [m.cellPoint(2)], { release: false });
        const pv2 = m.preview();
        release(m.cellPoint(2));
        p = m.profile();
        check('N', 'o ponto de pega é respeitado: bloco 2x2 pego pela direita e solto uma coluna adiante anda uma coluna', !!pv2 && sameRect(pv2.rect, rectOf(1, 2, 2)) && where(p, 'Sala de voz') === '1:2x2' && where(p, 'Focar janela') === '0:1x1' && where(p, 'Microfone') === '7:1x1', { pv2, sala: where(p, 'Sala de voz') });

        // recusa: célula coberta é alvo válido, mas a tecla 1x1 não cabe no bloco 2x2
        reset(m, MAIN());
        m.drag(m.node(2), m.cellPoint(2), [m.cellPoint(8)], { release: false });
        const pv3 = m.preview();
        const reason = m.doc.body.querySelector('.pdrag-reason');
        const refuseUi = m.doc.body.classList.contains('is-pdrag-refuse') && !!reason && !reason.hidden && /Sala de voz/.test(reason.textContent);
        move(m.cellPoint(16));
        const cleared = !m.doc.body.classList.contains('is-pdrag-refuse') && (!m.doc.body.querySelector('.pdrag-reason') || m.doc.body.querySelector('.pdrag-reason').hidden);
        move(m.cellPoint(8));
        release(m.cellPoint(8));
        p = m.profile();
        check('N', 'recusa durante o arrasto: retângulo em estado de recusa, cursor de proibido e o motivo perto do ponteiro nomeando quem impede', !!pv3 && pv3.state === 'refuse' && sameRect(pv3.rect, rectOf(8)) && refuseUi && cleared, { pv3, refuseUi, cleared });
        check('N', 'soltar onde a pré-visualização recusava não muda nada e avisa o motivo', JSON.stringify(layout(p)) === JSON.stringify(layout(MAIN())) && m.toasts.some((t) => t.type === 'warning' && /Sala de voz/.test(t.msg)), m.toasts);

        // seleção acompanha a tecla movida ou deslocada; outra seleção fica onde está
        reset(m, MAIN());
        m.run('selectKey(14)');
        m.drag(m.node(14), m.cellPoint(14), [m.cellPoint(16)]);
        const followMoved = m.state().selected === 16;
        reset(m, MAIN());
        m.run('selectKey(3)');
        m.drag(m.node(14), m.cellPoint(14), [m.cellPoint(16)]);
        const keepOther = m.state().selected === 3;
        reset(m, MAIN());
        m.run('selectKey(23)');
        m.drag(m.node(0), m.cellPoint(0), [m.cellPoint(16)]);
        const followDisplaced = m.state().selected === 7;
        check('N', 'seleção: acompanha a tecla movida, acompanha a deslocada e não muda quando a selecionada é outra', followMoved && keepOther && followDisplaced, { followMoved, keepOther, followDisplaced });

        // Esc cancela sem mudar nada (nem a seleção: a tecla arrastada tem o foco, e o Esc da grade não desmarca)
        reset(m, MAIN());
        m.run('selectKey(3)');
        m.node(14).focus();
        m.drag(m.node(14), m.cellPoint(14), [m.cellPoint(16)], { release: false });
        m.key(m.node(14), 'Escape');
        release(m.cellPoint(16));
        check('R', 'Esc durante o arrasto cancela: nada muda, a seleção fica e o fantasma some', JSON.stringify(layout(m.profile())) === JSON.stringify(layout(MAIN())) && m.state().selected === 3 && !m.ghost() && m.preview() === null, { selected: m.state().selected });

        // bloco sem conteúdo (só tamanho) também se arrasta
        reset(m, { id: 'default', name: 'Vazio', rows: 2, cols: 4, editable: true, keys: [{ index: 0, title: '', colSpan: 2 }, { index: 5, title: 'X' }] });
        m.drag(m.node(0), m.cellPoint(0), [m.cellPoint(6)]);
        check('N', 'bloco vazio maior que 1x1 também se arrasta (ocupa lugar na grade como no deck)', !!m.profile().keys[6] && m.profile().keys[6].colSpan === 2 && !m.profile().keys[0].colSpan && where(m.profile(), 'X') === '5:1x1', layout(m.profile()));

        // catálogo: soltar ação sem tecla selecionada não seleciona; com tecla selecionada, seleciona o destino (como antes)
        reset(m, MAIN());
        const item = m.actionItem('spotify:like');
        if (!item) check('N', 'catálogo: item de ação disponível para arrastar', false, 'sem .aitem');
        else {
            m.drag(item, { x: 1200, y: 300 }, [m.cellPoint(16)]);
            const assigned = m.profile().keys[16] && m.profile().keys[16].actionId === 'spotify:like';
            const noSelect = m.state().selected === null;
            m.run('selectKey(3)');
            m.drag(m.actionItem('spotify:like'), { x: 1200, y: 300 }, [m.cellPoint(8)]);
            const owner = m.profile().keys[0].actionId === 'spotify:like' && m.profile().keys[0].colSpan === 2;
            check('N', 'catálogo: soltar ação sem seleção atribui sem selecionar; numa célula coberta vai para o dono do bloco (sem mudar o tamanho)', assigned && noSelect && owner, { assigned, noSelect, owner, selected: m.state().selected });
        }
    }

    // ============================================================ 7. atualizações vivas, ecos do salvamento e troca de perfil no meio do arrasto
    {
        const SMALL = () => ({ id: 'small', name: 'Pequeno', rows: 2, cols: 3, editable: true, keys: [{ index: 0, title: 'A' }, { index: 1, title: 'B' }, { index: 2, title: 'C' }, { index: 3, title: 'D' }] });
        const m = await boot({ default: MAIN(), small: SMALL() }, 'default');
        const msg = (o) => m.run('handleServerMessage')(o);
        const sameNodes = (before) => before.every((n) => n.isConnected) && m.nodes().length === before.length;
        const dragging = (i) => !!m.node(i) && m.node(i).classList.contains('is-dragging') && !!m.ghost() && !!m.preview();
        const up = (pt) => m.fireWindow('pointerup', { pointerId: 1, clientX: pt.x, clientY: pt.y });

        // updateKey no meio do arrasto de um bloco vivo: só o nó da tecla muda; origem, pré-visualização e fantasma ficam
        reset(m, MAIN());
        m.drag(m.node(14), m.cellPoint(14), [m.cellPoint(16)], { release: false });
        const src = m.node(14);
        const nodes0 = m.nodes();
        await msg({ event: 'updateKey', profile: 'default', keyIndex: 14, key: { statBig: '42%', statValue: 42 } });
        await msg({ event: 'updateKey', profile: 'default', keyIndex: 21, key: { statBig: '7%', statValue: 7 } });
        const patched = !!m.node(14).querySelector('.mkey-stat') && m.node(14).querySelector('.mkey-stat').innerHTML.includes('42%');
        check('R', 'updateKey no meio do arrasto atualiza só o nó da tecla: a origem continua esmaecida, a pré-visualização e o fantasma ficam', m.node(14) === src && sameNodes(nodes0) && dragging(14) && patched, { mesmoNo: m.node(14) === src, nos: sameNodes(nodes0), dragging: dragging(14), patched });
        up(m.cellPoint(16));
        check('C', 'depois das atualizações vivas o arrasto termina como a pré-visualização mostrava', where(m.profile(), 'CPU') === '16:2x1');

        // foco, campo de tamanho e atualização com tamanho (só campos vivos entram)
        reset(m, MAIN());
        m.run('selectKey(14)');
        m.node(14).focus();
        const colOpt = m.el('f-col-span').options[0];
        const nodes1 = m.nodes();
        await msg({ event: 'updateKey', profile: 'default', keyIndex: 14, key: { statBig: '50%' } });
        await msg({ event: 'updateKey', profile: 'default', keyIndex: 21, key: { statBig: '9%', colSpan: 3, rowSpan: 2, index: 5 } });
        const kept = m.doc.activeElement === m.node(14) && sameNodes(nodes1);
        const formKept = m.el('f-col-span').options[0] === colOpt;
        const previewLive = m.el('insp-preview').children[0] && m.el('insp-preview').children[0].querySelector('.mkey-stat').innerHTML.includes('50%');
        const noSize = m.node(21).style.gridColumn === '1 / span 1' && m.state().liveKeys[21].colSpan === undefined && m.state().liveKeys[21].index === undefined;
        check('R', 'updateKey não reconstrói a grade: o foco fica na tecla e os nós são os mesmos', kept, { foco: m.doc.activeElement.dataset && m.doc.activeElement.dataset.index });
        check('R', 'updateKey da tecla selecionada só atualiza a prévia do inspetor (o campo Tamanho não é refeito)', formKept && !!previewLive, { formKept, previewLive });
        check('N', 'updateKey só aplica campos vivos: tamanho e índice vindos do servidor são ignorados', noSize, { gridColumn: m.node(21).style.gridColumn, live: m.state().liveKeys[21] });

        // ecos do próprio salvamento (profileList e loadProfile) não reconstroem a grade
        reset(m, MAIN());
        m.run('moveKey(14, 16)');
        m.advance(700);
        await m.settle();
        const posted = m.server.posts.length > 0;
        m.node(16).focus();
        const nodes2 = m.nodes();
        await msg({ event: 'profileList', profiles: m.server.respond('/api/profiles/list').profiles, current: 'default' });
        await msg({ event: 'loadProfile', id: 'default', keys: clone(m.server.profiles.default.keys) });
        m.advance(500);
        await m.settle();
        check('R', 'eco do próprio salvamento (profileList + loadProfile + recarga) não reconstrói a grade e o foco fica na tecla', posted && sameNodes(nodes2) && m.doc.activeElement === m.node(16) && where(m.profile(), 'CPU') === '16:2x1', { posted, nos: sameNodes(nodes2), foco: m.doc.activeElement.dataset && m.doc.activeElement.dataset.index });

        // e no meio de um arrasto: o arrasto continua e soltar usa o perfil recarregado
        m.drag(m.node(16), m.cellPoint(16), [m.cellPoint(15)], { release: false });
        const src2 = m.node(16);
        await msg({ event: 'profileList', profiles: m.server.respond('/api/profiles/list').profiles, current: 'default' });
        await msg({ event: 'loadProfile', id: 'default', keys: clone(m.server.profiles.default.keys) });
        m.advance(500);
        await m.settle();
        const alive = m.node(16) === src2 && dragging(16);
        up(m.cellPoint(15));
        check('R', 'profileList e loadProfile no meio do arrasto não interrompem o gesto; soltar aplica o plano no perfil recarregado', alive && where(m.profile(), 'CPU') === '15:2x1' && !violations(m.profile()).length, { alive, cpu: where(m.profile(), 'CPU') });

        // reconstrução pedida durante o arrasto espera o fim do gesto
        reset(m, MAIN());
        m.drag(m.node(14), m.cellPoint(14), [m.cellPoint(16)], { release: false });
        const nodes3 = m.nodes();
        m.run("state.profiles.default.keys.find(k => k.index === 3).title = 'PTT novo'; renderGrid()");
        const deferred = sameNodes(nodes3) && dragging(14);
        m.key(m.doc.body, 'Escape');
        const flushed = !!m.node(3) && m.node(3).getAttribute('aria-label').includes('PTT novo');
        check('R', 'durante o arrasto a grade não é reconstruída; o pedido é aplicado quando o gesto termina', deferred && flushed, { deferred, flushed });

        // troca de perfil no meio do arrasto (o tablet trocou para um perfil menor)
        reset(m, MAIN());
        m.server.posts.length = 0;
        const smallBefore = layout(m.profile('small'));
        m.drag(m.node(2), m.cellPoint(2), [m.cellPoint(26)], { release: false });
        await msg({ event: 'loadProfile', id: 'small', keys: [] });
        await m.settle();
        const cancelled = !m.ghost() && m.preview() === null && !m.doc.body.classList.contains('is-pdrag');
        up(m.cellPoint(26));
        m.advance(700);
        await m.settle();
        check('R', 'trocar de perfil com arrasto ativo cancela o arrasto; soltar depois não mexe em nenhum perfil', cancelled && m.state().editingId === 'small' && JSON.stringify(layout(m.profile('small'))) === JSON.stringify(smallBefore) && JSON.stringify(layout(m.profile('default'))) === JSON.stringify(layout(MAIN())) && !m.server.posts.some((x) => x.id === 'small'),
            { cancelled, editing: m.state().editingId, small: layout(m.profile('small')), posts: m.server.posts.map((x) => x.id) });

        // defesa de índice: posição que não existe no perfil não cria, não apaga e não seleciona nada
        reset(m, SMALL());
        const keysBefore = JSON.stringify(m.profile().keys);
        let threw = null;
        try {
            m.run('keyRef(26)'); m.run('selectKey(26)'); m.run('swapKeys(2, 26)'); m.run('swapKeys(26, 2)'); m.run('clearKey(26)');
        } catch (e) { threw = e.message; }
        check('R', 'índice fora da grade em keyRef/selectKey/swapKeys/clearKey não cria, não apaga e não seleciona nada', !threw && m.run('keyRef(26)') === null && m.state().selected === null && JSON.stringify(m.profile().keys.filter(isOccupant)) === JSON.stringify(JSON.parse(keysBefore).filter(isOccupant)) && m.profile().keys.length <= 6, { threw, selected: m.state().selected, n: m.profile().keys.length });
    }

    // ============================================================ 8. linhas e colunas
    {
        const m = await boot();
        const grid = (rows, cols) => { m.el('sel-rows').value = String(rows); m.el('sel-cols').value = String(cols); m.fire(m.el('sel-cols'), 'change'); };
        const rc = (p) => { const o = {}; for (const k of p.keys.filter(isOccupant)) o[keyName(k)] = `l${Math.floor(k.index / p.cols)}c${k.index % p.cols}:${spanOfKey(k).w}x${spanOfKey(k).h}`; return o; };
        const sameRc = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

        let p = reset(m, MAIN());
        const rc0 = rc(p);
        grid(4, 8);
        p = m.profile();
        check('R', 'aumentar colunas (7 -> 8) mantém cada tecla na mesma linha e coluna, com o mesmo tamanho', p.cols === 8 && sameRc(rc(p), rc0) && !violations(p).length, Object.entries(rc(p)).filter(([k, v]) => rc0[k] !== v).slice(0, 4));
        grid(5, 8);
        p = m.profile();
        check('R', 'aumentar linhas (4 -> 5) também não move nem esconde nada', p.rows === 5 && sameRc(rc(p), rc0) && !violations(p).length);
        grid(4, 7);
        check('C', 'voltar ao tamanho original (5x8 -> 4x7) é aceito porque nada fica de fora', m.profile().cols === 7 && sameRc(rc(m.profile()), rc0));

        reset(m, MAIN());
        m.toasts.length = 0;
        grid(4, 6);
        p = m.profile();
        const refusedCols = p.cols === 7 && sameRc(rc(p), rc0) && m.el('sel-cols').value === '7' && m.el('sel-rows').value === '4';
        const namedCols = m.toasts.some((t) => t.type === 'warning' && /Claude: resumo/.test(t.msg) && /Próxima/.test(t.msg));
        check('R', 'diminuir colunas (7 -> 6) com teclas na coluna 7: recusa sem apagar nada, os seletores voltam e o aviso lista o que impede', refusedCols && namedCols, { cols: p.cols, sel: m.el('sel-cols').value, avisos: m.toasts.map((t) => t.msg) });
        m.toasts.length = 0;
        grid(3, 7);
        p = m.profile();
        check('R', 'diminuir linhas (4 -> 3) com teclas na última linha: recusa e lista as teclas', p.rows === 4 && sameRc(rc(p), rc0) && m.el('sel-rows').value === '4' && m.toasts.some((t) => /GPU/.test(t.msg) && /Tocando agora/.test(t.msg)), m.toasts.map((t) => t.msg));
        // setas num seletor focado: cada passo vira um change; nada pode ser apagado
        m.el('sel-cols').focus();
        for (const v of ['6', '5', '4']) { m.el('sel-cols').value = v; m.fire(m.el('sel-cols'), 'change'); }
        m.advance(700);
        await m.settle();
        check('R', 'setas no seletor de colunas (7 -> 6 -> 5 -> 4) não apagam nenhuma tecla', m.profile().cols === 7 && sameRc(rc(m.profile()), rc0) && !m.server.posts.some((x) => x.body.cols < 7));

        // diminuir quando nada com conteúdo fica de fora: aceito, cada tecla na mesma linha e coluna; bloco vazio cortado encolhe
        const SMALLER = { id: 'default', name: 'Canto', rows: 3, cols: 5, editable: true, keys: [{ index: 0, title: 'A', colSpan: 2 }, { index: 6, title: 'B' }, { index: 3, title: '', colSpan: 2 }, { index: 14, title: '', rowSpan: 1 }] };
        reset(m, SMALLER);
        m.toasts.length = 0;
        grid(2, 4);
        p = m.profile();
        const a = where(p, 'A'), b = where(p, 'B');
        const emptyBlock = p.keys.find((k) => k.index === 3);
        check('N', 'diminuir sem tecla com conteúdo de fora: aceito, cada tecla fica na mesma linha e coluna e o bloco vazio cortado encolhe para caber', p.rows === 2 && p.cols === 4 && a === '0:2x1' && b === '5:1x1' && !!emptyBlock && !emptyBlock.colSpan && !violations(p).length, { rows: p.rows, cols: p.cols, a, b, emptyBlock });

        // seleção e estado vivo acompanham a tecla (mesma linha e coluna)
        reset(m, MAIN());
        m.run('selectKey(10)');
        m.state().liveKeys[10] = { badge: 'VIVO' };
        grid(4, 8);
        check('N', 'mudar colunas: a seleção e o estado vivo acompanham a tecla (Surdo vai do índice 10 para o 11)', m.state().selected === 11 && !!m.state().liveKeys[11] && m.state().liveKeys[11].badge === 'VIVO' && !m.state().liveKeys[10], { selected: m.state().selected, live: m.state().liveKeys });
    }

    // ============================================================ 9. inspetor: campo Tamanho e tamanho padrão do catálogo
    {
        const m = await boot();
        const pick = (id, v) => { m.el(id).value = String(v); m.fire(m.el(id), 'change'); };
        const optText = (id) => m.el(id).options.map((o) => `${o.value}${o.disabled ? '-' : '+'}`).join(' ');

        // guardado 3 colunas, desenhado 2 (o perfil já chegou assim): mexer só nas linhas não regrava as colunas
        const WIDE = { id: 'default', name: 'Larga', rows: 3, cols: 7, editable: true, keys: [{ index: 5, title: 'Larga', colSpan: 3 }, { index: 0, title: 'Z' }] };
        let p = reset(m, WIDE);
        m.run('selectKey(5)');
        const shown = m.el('f-col-span').value;
        const shownText = (m.el('f-col-span').options.find((o) => o.value === '3') || {}).textContent || '';
        pick('f-row-span', 2);
        p = m.profile();
        const k5 = p.keys.find((k) => k.index === 5);
        check('R', 'inspetor: mudar só as LINHAS não regrava as COLUNAS guardadas (bloco 3 colunas cortado pela borda continua com 3)', k5.colSpan === 3 && k5.rowSpan === 2, { colSpan: k5.colSpan, rowSpan: k5.rowSpan });
        check('N', 'inspetor: o seletor mostra o tamanho guardado (3), avisando que passa da borda', shown === '3' && /borda/.test(shownText), { shown, shownText });

        // mudar só as colunas não mexe nas linhas; encolher é sempre aceito
        p = reset(m, MAIN());
        m.run('selectKey(0)');
        pick('f-col-span', 1);
        const k0 = m.profile().keys.find((k) => k.index === 0);
        check('C', 'inspetor: encolher as colunas do bloco 2x2 mantém as 2 linhas', !k0.colSpan && k0.rowSpan === 2, { colSpan: k0.colSpan, rowSpan: k0.rowSpan });

        const BAD = { id: 'default', name: 'Ruim', rows: 2, cols: 4, editable: true, keys: [{ index: 0, title: 'A', colSpan: 3 }, { index: 1, title: 'B' }] };
        reset(m, BAD);
        m.run('selectKey(0)');
        m.toasts.length = 0;
        pick('f-col-span', 2);
        const shrunk = m.profile().keys[0].colSpan === 2 && !m.toasts.some((t) => t.type === 'warning');
        pick('f-col-span', 1);
        check('R', 'inspetor: encolher é sempre aceito, mesmo com o perfil já inconsistente (3 -> 2 ainda sobrepõe "B"; 2 -> 1 desfaz)', shrunk && !m.profile().keys[0].colSpan && !violations(m.profile()).length, { shrunk, colSpan: m.profile().keys[0].colSpan, avisos: m.toasts.map((t) => t.msg) });

        // opções que não cabem ficam desativadas e dizem por quê
        reset(m, MAIN());
        m.run('selectKey(10)');
        const opt2 = m.el('f-col-span').options.find((o) => o.value === '2');
        check('N', 'inspetor: tamanho que não cabe aparece desativado com o motivo nomeando o bloco', !!opt2 && opt2.disabled && /Claude: resumo/.test(opt2.getAttribute('title') || ''), { opcoes: optText('f-col-span'), title: opt2 && opt2.getAttribute('title') });

        // fader do formato antigo (tall): mudar a largura mantém a altura
        reset(m, { id: 'default', name: 'Fader', rows: 3, cols: 4, editable: true, keys: [{ index: 1, title: 'Vol', actionId: 'vol_slider:spotify', isSlider: true, tall: true }] });
        m.run('selectKey(1)');
        pick('f-col-span', 2);
        const fk = m.profile().keys[1];
        check('C', 'inspetor: fader alto do formato antigo continua com 2 linhas ao ganhar uma coluna', spanOfKey(fk).w === 2 && spanOfKey(fk).h === 2, { fk });

        // catálogo: tamanho padrão que não cabe entra 1x1 e avisa
        reset(m, MAIN());
        m.run('state.profiles.default.keys = state.profiles.default.keys.filter(k => k.index !== 10)');
        m.toasts.length = 0;
        m.run("assignAction(10, { id: 'spotify:transport', label: 'Controles', kind: 'action', defaultSpan: { cols: 2, rows: 1 } })");
        const k10 = m.profile().keys.find((k) => k.index === 10);
        check('N', 'catálogo: tamanho padrão que não cabe entra 1x1 e avisa o motivo', !k10.colSpan && m.toasts.some((t) => t.type === 'warning' && /1 × 1/.test(t.msg) && /Claude: resumo/.test(t.msg)), { k10, avisos: m.toasts.map((t) => t.msg) });

        // catálogo: fader numa tecla que tinha `tall` sobrando não cresce por cima da tecla de baixo
        reset(m, { id: 'default', name: 'Sobra', rows: 3, cols: 4, editable: true, keys: [{ index: 1, title: 'X', actionId: 'discord:ptt', tall: true }, { index: 5, title: 'Embaixo' }] });
        m.run("assignAction(1, { id: 'vol_slider:spotify', label: 'Volume', kind: 'slider' })");
        check('R', 'catálogo: virar fader não faz a tecla crescer por cima da de baixo (tall do formato antigo)', !violations(m.profile()).length && where(m.profile(), 'Embaixo') === '5:1x1', violations(m.profile()));
    }

    // ============================================================ 10. teclado: navegação só por teclas visíveis e modo de pegar
    {
        const m = await boot();
        const live = () => m.el('grid-live').textContent;
        const focused = () => { const a = m.doc.activeElement; return a && a.dataset ? Number(a.dataset.index) : null; };
        const press = (key, extra) => m.key(m.doc.activeElement, key, extra);
        const tabStops = () => m.nodes().filter((n) => n.tabIndex === 0).map((n) => Number(n.dataset.index));

        // setas: nunca param numa célula coberta; para cima/baixo entram no dono do bloco
        reset(m, MAIN());
        m.run('selectKey(0)');
        const seq = [];
        for (let i = 0; i < 18; i++) { press('ArrowRight'); seq.push(focused()); }
        const right = seq.join(',');
        const expRight = '2,3,4,9,10,14,16,17,18,21,22,23,25,26,27,0,2,3';
        m.run('selectKey(14)'); press('ArrowUp'); const up14 = focused();
        m.run('selectKey(0)'); press('ArrowDown'); const down0 = focused();
        m.run('selectKey(23)'); press('ArrowDown'); const down23 = focused();
        m.run('selectKey(9)'); press('ArrowLeft'); const left9 = focused();
        press('End'); const end = focused(); press('Home'); const home = focused();
        check('R', 'setas andam só entre teclas e blocos visíveis (direita em ordem de leitura; para cima de 14 entra no bloco 2x2)', right === expRight && up14 === 0 && down0 === 14 && down23 === 2 && left9 === 4 && end === 27 && home === 0, { right, up14, down0, down23, left9, end, home });
        check('C', 'navegar pelas setas seleciona a tecla e o foco acompanha', m.state().selected === 0 && focused() === 0);

        // seleção em célula coberta vai para o dono; Tab sempre alcança a grade (sempre uma tecla com tabindex 0)
        reset(m, MAIN());
        m.run('selectKey(8)');
        const sel8 = m.state().selected;
        m.state().selected = 12; // seleção antiga apontando para célula coberta (perfil recarregado)
        m.run('renderGrid()');
        const stops12 = tabStops();
        m.state().selected = null;
        m.run('renderGrid()');
        const stopsNone = tabStops();
        check('R', 'seleção numa célula coberta vai para o dono do bloco; a grade sempre tem exatamente uma tecla alcançável pelo Tab', sel8 === 0 && stops12.length === 1 && stops12[0] === 4 && stopsNone.length === 1 && stopsNone[0] === 0, { sel8, stops12, stopsNone });

        // modo de pegar: Espaço pega, setas escolhem o lugar (pré-visualização), Espaço solta
        reset(m, MAIN());
        m.run('selectKey(14)');
        press(' ');
        const grabbed = m.node(14).classList.contains('is-dragging') && /CPU/.test(live());
        press('ArrowRight'); press('ArrowRight');
        const pvK = m.preview();
        const said = live();
        press(' ');
        let p = m.profile();
        check('N', 'teclado: Espaço pega a tecla e anuncia; as setas mostram o destino como no arrasto', grabbed && !!pvK && pvK.state === 'move' && pvK.rect.x === 2 && pvK.rect.y === 2 && /linha 3, coluna 3/i.test(said), { grabbed, pvK, said });
        check('N', 'teclado: Espaço solta onde a pré-visualização mostrava, o foco fica na tecla e a seleção acompanha', where(p, 'CPU') === '16:2x1' && focused() === 16 && m.state().selected === 16 && /foi para/i.test(live()) && !m.preview(), { cpu: where(p, 'CPU'), foco: focused(), selected: m.state().selected, live: live() });

        // mesmo destino pelo teclado e pelo arrasto dá o mesmo resultado (bloco 2x2 até a célula 16)
        reset(m, MAIN());
        m.run('selectKey(0)');
        press('Enter');
        for (const k of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown']) press(k);
        const pvE = m.preview();
        press('Enter');
        p = m.profile();
        check('N', 'teclado: Enter também pega e solta; levar o 2x2 até a célula 16 troca com "Tocando agora" como no arrasto', !!pvE && pvE.state === 'swap' && where(p, 'Sala de voz') === '16:2x2' && where(p, 'Tocando agora') === '7:2x1', { pvE, sala: where(p, 'Sala de voz') });

        // recusa: soltar não acontece, o motivo é dito; Esc cancela sem desmarcar
        reset(m, MAIN());
        m.run('selectKey(9)');
        press(' ');
        press('ArrowLeft');
        const pvR = m.preview();
        const saidR = live();
        m.toasts.length = 0;
        press(' ');
        const still = !!m.preview() && m.node(9).classList.contains('is-dragging') && m.toasts.some((t) => /Sala de voz/.test(t.msg));
        press('Escape');
        p = m.profile();
        check('N', 'teclado: destino que não cabe mostra recusa e diz o motivo; soltar ali não faz nada e continua pegando', !!pvR && pvR.state === 'refuse' && /Sala de voz/.test(saidR) && still, { pvR, saidR, still });
        check('R', 'teclado: Esc cancela o movimento sem mudar nada, sem desmarcar a tecla e com o foco nela', JSON.stringify(layout(p)) === JSON.stringify(layout(MAIN())) && m.state().selected === 9 && focused() === 9 && !m.preview() && !m.node(9).classList.contains('is-dragging'), { selected: m.state().selected, foco: focused() });

        // Tab e troca de perfil cancelam; durante o modo a grade não é reconstruída
        reset(m, MAIN());
        m.run('selectKey(14)');
        press(' ');
        press('ArrowRight');
        const nodesK = m.nodes();
        m.run('renderGrid()');
        const keptK = nodesK.every((n) => n.isConnected) && !!m.preview();
        press('Tab');
        check('N', 'teclado: durante o modo de pegar a grade não é reconstruída; Tab cancela sem mover', keptK && !m.preview() && where(m.profile(), 'CPU') === '14:2x1' && !m.node(14).classList.contains('is-dragging'), { keptK });

        // Enter com ação armada continua atribuindo; Enter em tecla vazia e F2 levam ao título
        reset(m, MAIN());
        m.run('selectKey(16)');
        m.run("arm({ id: 'spotify:like', label: 'Curtir', kind: 'action' })");
        press('Enter');
        const armedOk = m.profile().keys.find((k) => k.index === 16).actionId === 'spotify:like' && !m.preview();
        m.run('selectKey(17)');
        press('Enter');
        const titleEmpty = m.doc.activeElement === m.el('f-title');
        m.run('selectKey(3)');
        m.node(3).focus();
        press('F2');
        const titleF2 = m.doc.activeElement === m.el('f-title');
        check('C', 'Enter com ação armada atribui a ação (não pega a tecla); Enter numa tecla vazia e F2 levam ao campo de título', armedOk && titleEmpty && titleF2, { armedOk, titleEmpty, titleF2 });
    }

    // ============================================================ 10b. teclado: Shift + setas mudam o tamanho; o que mais cancela o modo de pegar
    {
        const SMALL = () => ({ id: 'small', name: 'Pequeno', rows: 2, cols: 3, editable: true, keys: [{ index: 0, title: 'A' }] });
        const m = await boot({ default: MAIN(), small: SMALL() }, 'default');
        const msg = (o) => m.run('handleServerMessage')(o);
        const live = () => m.el('grid-live').textContent;
        const focused = () => { const a = m.doc.activeElement; return a && a.dataset ? Number(a.dataset.index) : null; };
        const press = (key, extra) => m.key(m.doc.activeElement, key, extra);
        const shift = (key) => press(key, { shiftKey: true });
        const dragging = (i) => !!m.node(i) && m.node(i).classList.contains('is-dragging');

        const html = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'manage.html'), 'utf8');
        check('N', 'manage.html tem a região viva da grade: #grid-live com aria-live="polite"', /<div[^>]*\bid="grid-live"[^>]*>/.test(html) && /<div[^>]*\bid="grid-live"[^>]*\baria-live="polite"|<div[^>]*\baria-live="polite"[^>]*\bid="grid-live"/.test(html));
        reset(m, MAIN());
        const hint = m.el('stage-hint').textContent;
        check('N', 'a dica do palco ensina o teclado (Espaço pega, Shift + setas, F2)', /Espaço pega/.test(hint) && /Shift \+ setas/.test(hint) && /F2/.test(hint), hint);

        // Shift + setas: direita/baixo crescem, esquerda/cima encolhem; só a dimensão da seta muda
        m.run('selectKey(14)');
        const evGrow = shift('ArrowRight');
        const grown = where(m.profile(), 'CPU'), saidGrow = live();
        shift('ArrowLeft'); shift('ArrowLeft');
        const shrunk = where(m.profile(), 'CPU');
        check('N', 'Shift + setas mudam o tamanho da tecla selecionada (direita cresce, esquerda encolhe) e anunciam; foco e seleção ficam nela', evGrow.defaultPrevented && grown === '14:3x1' && /3 × 1/.test(saidGrow) && shrunk === '14:1x1' && m.state().selected === 14 && focused() === 14, { grown, saidGrow, shrunk, selected: m.state().selected, foco: focused() });
        m.toasts.length = 0;
        shift('ArrowDown');
        const saidDown = live();
        m.run('selectKey(27)');
        shift('ArrowRight');
        const saidBorder = live();
        const lay27 = JSON.stringify(layout(m.profile()));
        shift('ArrowUp');
        check('N', 'Shift + seta que cresceria por cima de outra tecla ou passaria da borda é recusado com o motivo; abaixo de 1x1 não muda nada', where(m.profile(), 'CPU') === '14:1x1' && /GPU/.test(saidDown) && m.toasts.some((t) => t.type === 'warning' && /GPU/.test(t.msg)) && where(m.profile(), 'Próxima') === '27:1x1' && /borda/.test(saidBorder) && JSON.stringify(layout(m.profile())) === lay27, { cpu: where(m.profile(), 'CPU'), saidDown, saidBorder });

        // Espaço numa tecla vazia não pega nada (e não rola a página)
        reset(m, MAIN());
        m.run('selectKey(17)');
        const evEmpty = press(' ');
        check('N', 'Espaço numa tecla vazia não entra no modo de pegar e não rola a página', evEmpty.defaultPrevented && !dragging(17) && !m.preview(), { prevented: evEmpty.defaultPrevented });

        // clicar noutra tecla e começar um arrasto com o ponteiro cancelam o modo de pegar
        reset(m, MAIN());
        m.run('selectKey(14)');
        press(' '); press('ArrowRight');
        m.fire(m.node(3), 'click');
        check('N', 'clicar noutra tecla no modo de pegar cancela o movimento e seleciona a tecla clicada (a grade volta a ser refeita)', !m.preview() && !dragging(14) && where(m.profile(), 'CPU') === '14:2x1' && m.state().selected === 3 && m.node(3).classList.contains('is-selected'), { selected: m.state().selected });
        reset(m, MAIN());
        m.run('selectKey(14)');
        press(' '); press('ArrowRight');
        m.drag(m.node(3), m.cellPoint(3), [m.cellPoint(17)]);
        check('N', 'arrastar outra tecla com o ponteiro no modo de pegar cancela o modo e o arrasto acontece', where(m.profile(), 'CPU') === '14:2x1' && where(m.profile(), 'Push to Talk') === '17:1x1' && !dragging(14), { cpu: where(m.profile(), 'CPU'), ptt: where(m.profile(), 'Push to Talk') });
        // botão direito e o X de limpar também são mouse: cancelam o modo e a grade mostra a tecla limpa
        reset(m, MAIN());
        m.run('selectKey(14)');
        press(' '); press('ArrowRight');
        m.fire(m.node(3), 'contextmenu');
        const ctxOk = !m.preview() && !dragging(14) && where(m.profile(), 'CPU') === '14:2x1' && where(m.profile(), 'Push to Talk') === 'sumiu' && !!m.node(3) && m.node(3).classList.contains('is-empty') && m.state().selected === 3;
        reset(m, MAIN());
        m.run('selectKey(14)');
        press(' '); press('ArrowRight');
        const xBtn = m.node(2) && m.node(2).querySelector('.mkey-clear');
        if (xBtn) m.fire(xBtn, 'click');
        const xOk = !!xBtn && !m.preview() && !dragging(14) && where(m.profile(), 'CPU') === '14:2x1' && where(m.profile(), 'Focar janela') === 'sumiu' && !!m.node(2) && m.node(2).classList.contains('is-empty');
        check('N', 'botão direito ou o X de limpar no modo de pegar cancelam o movimento e a grade volta a ser refeita com a tecla limpa', ctxOk && xOk, { ctxOk, xOk });

        // troca de perfil cancela; perfil só de leitura não pega nem muda tamanho
        reset(m, MAIN());
        m.run('selectKey(14)');
        press(' '); press('ArrowRight');
        await msg({ event: 'loadProfile', id: 'small', keys: [] });
        await m.settle();
        check('N', 'trocar de perfil no modo de pegar cancela o movimento sem mexer em nenhum perfil', m.state().editingId === 'small' && !m.preview() && where(m.profile('default'), 'CPU') === '14:2x1', { editing: m.state().editingId });
        reset(m, { ...MAIN(), id: 'ro', editable: false });
        m.run('selectKey(14)');
        press(' '); shift('ArrowRight');
        check('N', 'perfil só de leitura: Espaço não pega, Shift + seta não muda tamanho, e a região viva diz para duplicar', !dragging(14) && !m.preview() && where(m.profile(), 'CPU') === '14:2x1' && /duplique/i.test(live()), { live: live() });
    }

    // ============================================================ 10c. teclado: o arranjo muda durante o modo de pegar (soltar nunca move outra tecla)
    {
        // Grade 3x4 toda preenchida: K<i> no índice i
        const GRID = () => ({ id: 'g', name: 'Grade', rows: 3, cols: 4, editable: true, keys: Array.from({ length: 12 }, (_, i) => ({ index: i, title: `K${i}`, actionId: `x:${i}` })) });
        const m = await boot({ g: GRID() }, 'g');
        const msg = (o) => m.run('handleServerMessage')(o);
        const live = () => m.el('grid-live').textContent;
        const press = (key, extra) => m.key(m.doc.activeElement, key, extra);
        const lay = (p) => (p.keys || []).filter((k) => k && k.title).map((k) => `${k.index}:${k.title}`).join(' ');
        const grabbing = () => !!m.preview() || m.nodes().some((n) => n.classList.contains('is-dragging'));
        // cada caso começa sem modo de pegar (um caso que falha não contamina o seguinte)
        const start = (prof) => { m.run('cancelGridGestures()'); return reset(m, prof); };
        const reloadFrom = async (prof) => {
            m.server.profiles.g = prof;
            await msg({ event: 'profileList', profiles: [{ id: 'g', name: 'Grade' }], current: 'g' });
            m.advance(500);
            await m.settle();
        };

        // mudar as colunas no meio do modo de pegar (pelo seletor)
        start(GRID());
        m.run('selectKey(5)');
        press(' '); press('ArrowRight');
        const pvA = m.preview();
        const sc = m.el('sel-cols');
        sc.value = '5';
        m.fire(sc, 'change');
        const expA = '0:K0 1:K1 2:K2 3:K3 5:K4 6:K5 7:K6 8:K7 10:K8 11:K9 12:K10 13:K11';
        const afterCols = lay(m.profile());
        const endedA = !grabbing() && m.nodes().length === 15 && /K5/.test(m.node(6).getAttribute('aria-label'));
        m.nodes().find((n) => n.tabIndex === 0).focus(); // o dono volta à grade pelo Tab
        press(' ');
        const saidA = live();
        press(' ');
        check('R', 'mudar as colunas no modo de pegar cancela o movimento e refaz a grade; voltar e apertar Espaço pega e solta “K5”, sem mover “K4”', !!pvA && afterCols === expA && endedA && /“K5” pega/.test(saidA) && lay(m.profile()) === expA, { afterCols, endedA, saidA, depois: lay(m.profile()) });
        m.advance(5000); // o salvamento automático da mudança de colunas sai antes da próxima recarga
        await m.settle();

        // outro cliente grava o mesmo perfil com K4 e K5 trocadas
        start(GRID());
        m.run('selectKey(5)');
        press(' '); press('ArrowRight');
        const remote = GRID();
        remote.keys[4] = { index: 4, title: 'K5', actionId: 'x:5' };
        remote.keys[5] = { index: 5, title: 'K4', actionId: 'x:4' };
        await reloadFrom(clone(remote));
        const endedB = !grabbing();
        const saidB = live();
        const shownB = m.node(5) && m.node(5).getAttribute('aria-label');
        press(' ');
        const saidB2 = live();
        press('Escape');
        check('R', 'outro cliente grava o perfil no modo de pegar: o movimento é cancelado na hora, a região viva diz que o perfil mudou e a grade mostra o arranjo novo (Espaço depois pega a tecla em foco)', endedB && /perfil mudou/.test(saidB) && /K4/.test(shownB || '') && /“K4” pega/.test(saidB2) && lay(m.profile()) === lay(remote), { endedB, saidB, shownB, saidB2, dados: lay(m.profile()) });

        // controle: recarga sem mudança no perfil (eco do salvamento) não cancela
        start(GRID());
        m.run('selectKey(5)');
        press(' '); press('ArrowRight');
        await reloadFrom(GRID());
        const keptC = !!m.preview() && m.node(5).classList.contains('is-dragging');
        press(' ');
        check('C', 'recarga sem mudança no perfil não cancela o modo de pegar; Espaço solta onde a prévia mostrava', keptC && lay(m.profile()) === '0:K0 1:K1 2:K2 3:K3 4:K4 5:K6 6:K5 7:K7 8:K8 9:K9 10:K10 11:K11', { keptC, dados: lay(m.profile()) });

        // o perfil muda por baixo sem a grade ser refeita: a próxima seta ou o Espaço cancelam em vez de mover outra tecla
        const swapUnder = () => m.run(`(() => { const p = editingProfile(); const a = p.keys.find(k => k.index === 4), b = p.keys.find(k => k.index === 5); [a.title, b.title] = [b.title, a.title]; [a.actionId, b.actionId] = [b.actionId, a.actionId]; })()`);
        const swapped = '0:K0 1:K1 2:K2 3:K3 4:K5 5:K4 6:K6 7:K7 8:K8 9:K9 10:K10 11:K11';
        start(GRID());
        m.run('selectKey(5)');
        press(' '); press('ArrowRight');
        swapUnder();
        press(' ');
        const dropD = lay(m.profile()) === swapped && !grabbing() && /perfil mudou/.test(live());
        start(GRID());
        m.run('selectKey(5)');
        press(' '); press('ArrowRight');
        swapUnder();
        press('ArrowDown');
        const arrowD = lay(m.profile()) === swapped && !grabbing() && /perfil mudou/.test(live());
        check('R', 'o perfil muda sem a grade ser refeita: soltar ou andar com a seta cancelam o movimento e nada sai do lugar', dropD && arrowD, { dropD, arrowD, dados: lay(m.profile()), live: live() });
    }

    // ============================================================ 10d. teclado: sair da grade no modo de pegar cancela o movimento (a grade não congela)
    {
        const m = await boot();
        const live = () => m.el('grid-live').textContent;
        const press = (key, extra) => m.key(m.doc.activeElement, key, extra);
        const grabbing = () => !!m.preview() || m.nodes().some((n) => n.classList.contains('is-dragging'));
        const pointerdown = (el) => m.fire(el, 'pointerdown', { pointerType: 'mouse', button: 0, pointerId: 7 });
        const start = (key) => { m.run('cancelGridGestures()'); reset(m, MAIN()); m.run(`selectKey(${key})`); };

        // hábito antigo: Enter (agora pega) e depois clique no título do inspetor para digitar
        start(14);
        press('Enter');
        const title = m.el('f-title');
        pointerdown(title);
        const endedT = !grabbing() && /cancelado/.test(live());
        title.focus();
        title.value = 'Processador';
        m.fire(title, 'input');
        const labelT = m.node(14) && m.node(14).getAttribute('aria-label');
        check('R', 'no modo de pegar, clicar no inspetor cancela o movimento na hora; a grade acompanha o título digitado e o foco fica no campo', endedT && /Processador/.test(labelT || '') && m.doc.activeElement === title && where(m.profile(), 'Processador') === '14:2x1', { endedT, labelT, live: live() });

        // seletor de colunas e vão da grade (fora de qualquer tecla) também são fora
        start(14);
        press(' '); press('ArrowRight');
        const sc = m.el('sel-cols');
        pointerdown(sc);
        const endedS = !grabbing();
        sc.value = '8';
        m.fire(sc, 'change');
        const rebuiltS = m.grid.getAttribute('aria-colcount') === '8' && m.nodes().length === 32 - 12 && !m.preview(); // 4x8 menos as 12 células cobertas pelos blocos
        start(14);
        press(' '); press('ArrowRight');
        pointerdown(m.grid);
        const endedGap = !grabbing();
        check('R', 'no modo de pegar, apertar o ponteiro no seletor de colunas ou num vão da grade cancela o movimento, e a grade é refeita ao mudar as colunas', endedS && rebuiltS && endedGap && where(m.profile(), 'CPU') === '14:2x1', { endedS, rebuiltS, nodes: m.nodes().length, endedGap });

        // foco que sai da grade sem ponteiro (leitor de tela, atalho): cancela sem puxar o foco de volta
        start(14);
        press(' '); press('ArrowRight');
        const keyNode = m.node(14);
        m.fire(keyNode, 'focusout', { relatedTarget: m.node(16) }); // para outra tecla: continua
        m.fire(keyNode, 'focusout', { relatedTarget: null });       // a janela perdeu o foco: continua
        const keptF = !!m.preview() && keyNode.classList.contains('is-dragging');
        const hud = m.el('chk-hud');
        hud.focus();
        m.fire(keyNode, 'focusout', { relatedTarget: hud });
        const endedF = !grabbing() && /cancelado/.test(live()) && m.doc.activeElement === hud && where(m.profile(), 'CPU') === '14:2x1';
        check('R', 'foco que sai da grade no modo de pegar cancela o movimento sem trazer o foco de volta; foco para outra tecla ou fora da janela não cancela', keptF && endedF, { keptF, endedF, ativo: m.doc.activeElement && m.doc.activeElement.id });
    }

    // ============================================================ 10e. teclado: sem seleção, Espaço e Enter agem na tecla em foco
    {
        const P = () => ({ id: 'p', name: 'P', rows: 2, cols: 4, editable: true, keys: [{ index: 0, title: 'A', actionId: 'x:a' }, { index: 3, title: 'B', actionId: 'x:b' }, { index: 5, title: 'C', actionId: 'x:c' }] });
        const Q = () => ({ id: 'q', name: 'Q', rows: 2, cols: 4, editable: true, keys: [{ index: 0, title: 'D', actionId: 'x:d' }, { index: 5, title: 'E', actionId: 'x:e' }] });
        const m = await boot({ p: P(), q: Q() }, 'p');
        const msg = (o) => m.run('handleServerMessage')(o);
        const live = () => m.el('grid-live').textContent;
        const press = (key, extra) => m.key(m.doc.activeElement, key, extra);
        const dragging = (i) => !!m.node(i) && m.node(i).classList.contains('is-dragging');
        const start = (prof) => { m.run('cancelGridGestures()'); return reset(m, prof); };
        const tabIn = () => { const n = m.nodes().find((x) => x.tabIndex === 0); n.focus(); return n; };

        // entrada pelo Tab, nada selecionado: Espaço pega a tecla em foco (e a seleciona); seta e Espaço levam ela
        start(P());
        tabIn();
        const evSp = press(' ');
        const grabSp = evSp.defaultPrevented && dragging(0) && /“A” pega/.test(live()) && m.state().selected === 0;
        press('ArrowRight'); press(' ');
        const movedSp = where(m.profile(), 'A') === '1:1x1' && m.state().selected === 1;
        // Enter também
        start(P());
        tabIn();
        press('Enter');
        const grabEn = dragging(0) && /“A” pega/.test(live()) && m.state().selected === 0;
        press('Escape');
        // depois do Esc fora do modo de pegar (desmarca e põe o foco na primeira tecla)
        m.run('selectKey(3)');
        press('Escape');
        const deselected = m.state().selected === null;
        press(' ');
        const grabEsc = dragging(0) && /“A” pega/.test(live());
        press('Escape');
        check('R', 'sem seleção (entrada pelo Tab ou depois do Esc), Espaço e Enter pegam a tecla em foco, que passa a ser a selecionada', grabSp && movedSp && grabEn && deselected && grabEsc, { grabSp, movedSp, grabEn, deselected, grabEsc, live: live() });

        // o tablet troca de perfil com o foco na tecla 6: a seleção some e o foco fica na posição (não é a parada de Tab)
        start(P());
        m.run('selectKey(5)');
        await msg({ event: 'loadProfile', id: 'q', keys: [] });
        await m.settle();
        const onE = m.state().editingId === 'q' && m.state().selected === null && m.doc.activeElement === m.node(5);
        press(' ');
        const grabE = dragging(5) && !dragging(0) && /“E” pega/.test(live()) && m.state().selected === 5;
        press('Escape');
        m.state().selected = null;
        m.run('renderGrid()');
        m.node(5).focus();
        press('ArrowRight');
        const arrowFromFocus = m.state().selected === 6;
        check('R', 'sem seleção e com o foco fora da parada de Tab, Espaço pega a tecla em foco (não a primeira) e as setas andam a partir dela', onE && grabE && arrowFromFocus, { onE, grabE, arrowFromFocus, selected: m.state().selected, live: live() });

        // tecla vazia sem seleção: Espaço não pega nem seleciona; Enter seleciona e vai ao título; com ação armada, Enter atribui à tecla em foco
        start(P());
        m.node(1).focus();
        const evEmpty = press(' ');
        const emptySpace = evEmpty.defaultPrevented && m.state().selected === null && !dragging(1) && !m.preview();
        press('Enter');
        const emptyEnter = m.state().selected === 1 && m.doc.activeElement === m.el('f-title');
        start(P());
        m.node(2).focus();
        m.run("arm({ id: 'spotify:like', label: 'Curtir', kind: 'action' })");
        press('Enter');
        const armedEnter = (m.profile().keys.find((k) => k.index === 2) || {}).actionId === 'spotify:like' && !dragging(2) && !m.state().armed;
        check('N', 'sem seleção: Espaço numa tecla vazia não pega nem seleciona; Enter nela seleciona e vai ao título; com ação armada, Enter atribui à tecla em foco', emptySpace && emptyEnter && armedEnter, { emptySpace, emptyEnter, armedEnter });
    }

    // ============================================================ 11. defeito 4 (b): tamanho padrão do catálogo só em tecla nova
    {
        const m = await boot();
        const pick = (id, v) => { m.el(id).value = String(v); m.fire(m.el(id), 'change'); };
        const ROOM = "{ id: 'discord:voice_room', label: 'Sala de voz', kind: 'action', defaultSpan: { cols: 2, rows: 2 } }";
        const TRANSPORT = "{ id: 'spotify:transport', label: 'Controles', kind: 'action', defaultSpan: { cols: 2, rows: 1 } }";
        reset(m, MAIN());
        m.run('selectKey(0)');
        pick('f-col-span', 1); pick('f-row-span', 1);
        const reduced = where(m.profile(), 'Sala de voz') === '0:1x1';
        m.run(`assignAction(0, ${ROOM})`);
        check('R', 'soltar de novo a ação numa tecla que o dono reduziu a 1x1 mantém 1x1 (não reaplica o tamanho padrão)', reduced && where(m.profile(), 'Sala de voz') === '0:1x1' && !violations(m.profile()).length, { reduced, sala: where(m.profile(), 'Sala de voz') });
        reset(m, MAIN());
        m.run("assignAction(16, { id: 'spotify:like', label: 'Curtir', kind: 'action' })");
        m.toasts.length = 0;
        m.run(`assignAction(16, ${TRANSPORT})`);
        const k16 = m.profile().keys.find((k) => k.index === 16);
        check('R', 'trocar a ação de uma tecla 1x1 que já tem conteúdo por uma com tamanho padrão mantém 1x1, sem aviso', where(m.profile(), 'Curtir') === '16:1x1' && k16.actionId === 'spotify:transport' && !m.toasts.some((t) => t.type === 'warning'), { curtir: where(m.profile(), 'Curtir'), avisos: m.toasts.map((t) => t.msg) });
        reset(m, MAIN());
        m.run(`assignAction(16, ${TRANSPORT})`);
        m.run(`assignAction(4, ${TRANSPORT})`);
        check('C', 'tecla vazia ganha o tamanho padrão; bloco maior que o padrão continua do tamanho dele', where(m.profile(), 'Controles') === '16:2x1' && where(m.profile(), 'Claude: resumo') === '4:3x2', { controles: where(m.profile(), 'Controles'), claude: where(m.profile(), 'Claude: resumo') });
    }

    // ============================================================ 5. propriedade: muitos movimentos aleatórios em várias grades
    {
        const rnd = prng(SEED);
        const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
        /** Grade aleatória válida: blocos de vários tamanhos (alguns vazios), teclas 1x1, faders `tall` do legado. */
        function randomProfile(n) {
            const rows = ri(1, 5), cols = ri(1, 8);
            const taken = new Set();
            const keys = [];
            let id = 0;
            for (let tries = 0; tries < rows * cols * 2; tries++) {
                const w = rnd() < 0.55 ? 1 : ri(1, Math.min(4, cols)), h = rnd() < 0.6 ? 1 : ri(1, Math.min(3, rows));
                const x = ri(0, cols - w), y = ri(0, rows - h);
                const cells = [];
                for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) cells.push(yy * cols + xx);
                if (cells.some((c) => taken.has(c))) continue;
                cells.forEach((c) => taken.add(c));
                const k = { index: y * cols + x, testId: `k${n}.${id++}` };
                const kind = rnd();
                if (h === 2 && w === 1 && kind < 0.3) Object.assign(k, { title: k.testId, actionId: 'vol_slider:spotify', isSlider: true, tall: true });
                else {
                    if (kind < 0.85) k.title = k.testId; // o resto fica sem conteúdo (bloco vazio, se for maior que 1x1)
                    if (w > 1) k.colSpan = w;
                    if (h > 1) k.rowSpan = h;
                }
                if (!isOccupant(k)) continue;
                keys.push(k);
                if (rnd() < 0.15) break;
            }
            return { id: 'default', name: `P${n}`, rows, cols, editable: true, keys };
        }
        const m = await boot();
        const errors = [];
        let moves = 0, refusals = 0, swaps = 0, plain = 0, snapped = 0;
        for (let g = 0; g < 40 && errors.length < 5; g++) {
            const prof = randomProfile(g);
            reset(m, prof);
            for (let t = 0; t < 30 && errors.length < 5; t++) {
                const p = m.profile();
                const occ = (p.keys || []).filter(isOccupant);
                if (!occ.length) break;
                const src = occ[ri(0, occ.length - 1)];
                const { w, h } = spanOfKey(src);
                const cell = ri(0, p.rows * p.cols - 1);
                const opts = { grab: { x: ri(0, w - 1), y: ri(0, h - 1) }, snap: rnd() < 0.7 };
                const tag = `semente ${SEED}, grade ${g} (${p.rows}x${p.cols}), passo ${t}: ${keyName(src)}@${src.index} -> célula ${cell} ${JSON.stringify(opts)}`;
                const before = clone(p.keys);
                const lay = layout(p), sz = sizes(p);
                m.toasts.length = 0;
                const plan = m.run(`planMove(state.profiles.default, ${src.index}, ${cell}, ${JSON.stringify(opts)})`);
                const res = m.run(`moveKey(${src.index}, ${cell}, ${JSON.stringify(opts)})`);
                const q = m.profile();
                moves++;
                const v = violations(q);
                if (v.length) errors.push(`${tag}: ${v[0]}`);
                if (JSON.stringify(sizes(q)) !== JSON.stringify(sz)) errors.push(`${tag}: tamanho mudou`);
                if (JSON.stringify(plan) !== JSON.stringify(res)) errors.push(`${tag}: plano diferente na hora de aplicar`);
                if (!plan.ok) {
                    if (JSON.stringify(layout(q)) !== JSON.stringify(lay)) errors.push(`${tag}: recusa (${plan.kind}) mudou a grade`);
                    if (plan.kind === 'refuse') { refusals++; if (!plan.reason || !m.toasts.some((x) => x.type === 'warning' && x.msg === plan.reason)) errors.push(`${tag}: recusa sem aviso`); }
                    if (plan.kind === 'noop' && m.toasts.length) errors.push(`${tag}: soltar no mesmo lugar avisou algo`);
                    continue;
                }
                if (plan.kind === 'swap') swaps++; else plain++;
                if (plan.snapped) snapped++;
                // o bloco foi para plan.to, cada deslocado para onde a pré-visualização mostra, o resto ficou parado
                const S = { x: src.index % p.cols, y: Math.floor(src.index / p.cols), w, h };
                const T = plan.rect;
                const now = new Map(q.keys.filter(isOccupant).map((k) => [keyName(k), k.index]));
                if (now.get(keyName(src)) !== plan.to) errors.push(`${tag}: foi para ${now.get(keyName(src))}, plano dizia ${plan.to}`);
                const moved = new Map(plan.displaced.map((d) => [d.from, d]));
                for (const k of before.filter(isOccupant)) {
                    if (k.index === src.index) continue;
                    const d = moved.get(k.index);
                    const at = now.get(keyName(k));
                    if (!d) { if (at !== k.index) errors.push(`${tag}: ${keyName(k)} saiu do lugar sem estar no plano`); continue; }
                    if (at !== d.to) errors.push(`${tag}: ${keyName(k)} foi para ${at}, plano dizia ${d.to}`);
                    // deslocado só ocupa células que o bloco liberou
                    const kw = spanOfKey(k).w, kh = spanOfKey(k).h, nx = d.to % p.cols, ny = Math.floor(d.to / p.cols);
                    for (let yy = ny; yy < ny + kh; yy++) for (let xx = nx; xx < nx + kw; xx++) {
                        const inS = xx >= S.x && xx < S.x + S.w && yy >= S.y && yy < S.y + S.h;
                        const inT = xx >= T.x && xx < T.x + T.w && yy >= T.y && yy < T.y + T.h;
                        if (!inS || inT) { errors.push(`${tag}: ${keyName(k)} foi para célula que o bloco não liberou`); break; }
                    }
                }
            }
        }
        check('N', `propriedade (semente ${SEED}): ${moves} movimentos aleatórios em 40 grades mantêm as invariantes, o plano é o que acontece e a recusa avisa`, errors.length === 0, errors.slice(0, 5));
        check('N', 'propriedade: a amostra exercita mover, trocar, encaixar e recusar', plain > 0 && swaps > 0 && snapped > 0 && refusals > 0, { plain, swaps, snapped, refusals });

        // Perfis que já chegam inconsistentes (sobreposição, bloco passando da borda): mover nunca piora nem mexe nos envolvidos
        const errs2 = [];
        let conflicted = 0;
        for (let g = 0; g < 25 && errs2.length < 5; g++) {
            const prof = randomProfile(100 + g);
            const extra = { index: ri(0, prof.rows * prof.cols - 1), testId: `ruim${g}`, title: `ruim${g}`, colSpan: ri(2, 4), rowSpan: ri(1, 2) };
            prof.keys = prof.keys.filter((k) => k.index !== extra.index).concat(extra);
            if (!violations(prof).length) continue;
            conflicted++;
            reset(m, prof);
            for (let t = 0; t < 20 && errs2.length < 5; t++) {
                const p = m.profile();
                const occ = (p.keys || []).filter(isOccupant);
                const src = occ[ri(0, occ.length - 1)];
                const cell = ri(0, p.rows * p.cols - 1);
                const sz = sizes(p), nv = violations(p).length;
                const inConflict = conflictNames(p).has(keyName(src));
                const tag = `semente ${SEED}, perfil ruim ${g}, passo ${t}: ${keyName(src)}@${src.index} -> ${cell}`;
                let res;
                try { res = m.run(`moveKey(${src.index}, ${cell})`); } catch (e) { errs2.push(`${tag}: erro ${e.message}`); break; }
                const q = m.profile();
                if (JSON.stringify(sizes(q)) !== JSON.stringify(sz)) errs2.push(`${tag}: tamanho mudou`);
                if (violations(q).length > nv) errs2.push(`${tag}: piorou (${violations(q)[0]})`);
                if (inConflict && res && res.ok) errs2.push(`${tag}: bloco em conflito se moveu`);
            }
        }
        check('N', `propriedade (semente ${SEED}): em ${conflicted} perfis já inconsistentes, mover nunca piora, nunca muda tamanho e não mexe em quem está em conflito`, conflicted > 0 && errs2.length === 0, errs2.slice(0, 5));

        // Arrastos de verdade (ponteiro): o que a pré-visualização mostra antes de soltar é o que acontece
        const errs3 = [];
        const seen = { move: 0, swap: 0, refuse: 0, none: 0 };
        for (let g = 0; g < 15 && errs3.length < 5; g++) {
            reset(m, randomProfile(200 + g));
            for (let t = 0; t < 20 && errs3.length < 5; t++) {
                const p = m.profile();
                m.run('normalizeKeys(state.profiles.default); renderGrid()');
                const occ = m.profile().keys.filter(isOccupant).filter((k) => m.node(k.index));
                if (!occ.length) break;
                const src = occ[ri(0, occ.length - 1)];
                const { w, h } = spanOfKey(src);
                const geo = m.geom();
                const gx = ri(0, w - 1), gy = ri(0, h - 1);
                const down = m.cellPoint(src.index + gy * p.cols + gx, 0.1 + rnd() * 0.8, 0.1 + rnd() * 0.8);
                const to = { x: geo.left - 20 + rnd() * (geo.width + 40), y: geo.top - 20 + rnd() * (geo.height + 40) };
                const before = clone(m.profile().keys);
                const lay = layout(m.profile());
                const tag = `semente ${SEED}, grade ${200 + g} (${p.rows}x${p.cols}), arrasto ${t}: ${keyName(src)}@${src.index} -> (${Math.round(to.x)}, ${Math.round(to.y)})`;
                m.toasts.length = 0;
                m.drag(m.node(src.index), down, [to], { release: false });
                const pv = m.preview();
                m.fireWindow('pointerup', { pointerId: 1, clientX: to.x, clientY: to.y });
                const q = m.profile();
                if (violations(q).length) errs3.push(`${tag}: ${violations(q)[0]}`);
                if (!pv) {
                    seen.none++;
                    if (JSON.stringify(layout(q)) !== JSON.stringify(lay)) errs3.push(`${tag}: sem pré-visualização, mas a grade mudou`);
                    continue;
                }
                seen[pv.state] = (seen[pv.state] || 0) + 1;
                if (pv.state === 'refuse') {
                    if (JSON.stringify(layout(q)) !== JSON.stringify(lay)) errs3.push(`${tag}: pré-visualização recusava, mas a grade mudou`);
                    if (!m.toasts.some((x) => x.type === 'warning')) errs3.push(`${tag}: recusa sem aviso`);
                    continue;
                }
                const now = new Map(q.keys.filter(isOccupant).map((k) => [keyName(k), k.index]));
                if (now.get(keyName(src)) !== pv.rect.y * p.cols + pv.rect.x || pv.rect.w !== w || pv.rect.h !== h) errs3.push(`${tag}: bloco foi para ${now.get(keyName(src))}, a pré-visualização mostrava ${JSON.stringify(pv.rect)}`);
                const shifts = new Map(pv.shifts.map((s) => [s.from, s.to]));
                for (const k of before.filter(isOccupant)) {
                    if (k.index === src.index) continue;
                    const expect = shifts.has(k.index) ? shifts.get(k.index) : k.index;
                    if (now.get(keyName(k)) !== expect) errs3.push(`${tag}: ${keyName(k)} foi para ${now.get(keyName(k))}, a pré-visualização mostrava ${expect}`);
                }
            }
        }
        // Linhas/colunas aleatórias: recusa não muda nada e avisa; aceito mantém cada tecla com conteúdo na mesma linha e coluna
        const errs4 = [];
        let accepted = 0, refusedGrid = 0;
        for (let g = 0; g < 40 && errs4.length < 5; g++) {
            reset(m, randomProfile(300 + g));
            for (let t = 0; t < 6 && errs4.length < 5; t++) {
                const p = m.profile();
                const rows = ri(1, 5), cols = ri(1, 8);
                const pos = (q) => { const o = {}; for (const k of q.keys.filter((x) => !isEmpty(x))) o[keyName(k)] = `${Math.floor(k.index / q.cols)},${k.index % q.cols},${spanOfKey(k).w}x${spanOfKey(k).h}`; return o; };
                const before = pos(p), lay = layout(p), pr = p.rows, pc = p.cols;
                const tag = `semente ${SEED}, grade ${300 + g}: ${pr}x${pc} -> ${rows}x${cols}`;
                m.toasts.length = 0;
                m.el('sel-rows').value = String(rows); m.el('sel-cols').value = String(cols); m.fire(m.el('sel-rows'), 'change');
                const q = m.profile();
                if (violations(q).length) errs4.push(`${tag}: ${violations(q)[0]}`);
                if (q.rows === pr && q.cols === pc) {
                    if (rows === pr && cols === pc) continue;
                    refusedGrid++;
                    if (JSON.stringify(layout(q)) !== JSON.stringify(lay)) errs4.push(`${tag}: recusa mudou a grade`);
                    if (!m.toasts.some((x) => x.type === 'warning')) errs4.push(`${tag}: recusa sem aviso`);
                    if (m.el('sel-rows').value !== String(pr) || m.el('sel-cols').value !== String(pc)) errs4.push(`${tag}: seletores não voltaram`);
                } else {
                    accepted++;
                    if (q.rows !== rows || q.cols !== cols) errs4.push(`${tag}: ficou ${q.rows}x${q.cols}`);
                    if (stableJson(pos(q)) !== stableJson(before)) errs4.push(`${tag}: tecla com conteúdo mudou de linha/coluna, de tamanho ou sumiu`);
                }
            }
        }
        check('N', `propriedade (semente ${SEED}): mudar linhas/colunas ao acaso nunca deixa a grade inválida nem perde tecla com conteúdo`, errs4.length === 0 && accepted > 0 && refusedGrid > 0, { erros: errs4.slice(0, 5), accepted, refusedGrid });

        check('N', `propriedade (semente ${SEED}): em arrastos pela tela, soltar faz exatamente o que a pré-visualização mostrava`, errs3.length === 0 && seen.move > 0 && seen.swap > 0 && seen.refuse > 0, { erros: errs3.slice(0, 5), seen });
    }

    console.log(`\nRegressão [R]: ${tally.R.fail} falham, ${tally.R.ok} passam | Contrato novo [N]: ${tally.N.fail} falham, ${tally.N.ok} passam | Controle [C]: ${tally.C.fail} falham, ${tally.C.ok} passam`);
    console.log(fails ? `${fails} verificação(ões) falharam` : 'Todos os checks passaram');
    process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('ERRO', e); process.exit(1); });
