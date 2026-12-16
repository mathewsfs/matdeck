// Gerenciador x servidor: GET atrasado de loadProfiles (defeito 4 a) e rev com 409 (defeito 4 c).
// Roda o manage.js inteiro em vm com o DOM falso de ../fake-manage-dom.js. Uso: node manage-sync.test.js
'use strict';
const { loadManage, clone } = require('../fake-manage-dom');

let fails = 0;
const tally = { R: { ok: 0, fail: 0 }, N: { ok: 0, fail: 0 }, C: { ok: 0, fail: 0 } };
const check = (kind, n, ok, extra) => {
    tally[kind][ok ? 'ok' : 'fail']++;
    console.log((ok ? 'OK  ' : 'FAIL') + ' [' + kind + '] ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra)));
    if (!ok) fails++;
};
const BASE = () => ({
    id: 'default', name: 'Principal', rows: 3, cols: 5, builtin: true, editable: true, showHardwareHud: false,
    keys: [
        { index: 0, title: 'Sala', actionId: 'discord:voice_room', colSpan: 2, rowSpan: 2 },
        { index: 2, title: 'Mic', actionId: 'discord:toggle_mute' },
        { index: 3, title: 'PTT', actionId: 'discord:ptt' }
    ]
});
const OTHER = () => ({ id: 'outro', name: 'Outro', rows: 2, cols: 3, editable: true, keys: [{ index: 0, title: 'A' }] });
const spanOfKey = (k) => ({ w: Math.max(1, parseInt(k.colSpan, 10) || 1), h: Math.max(1, parseInt(k.rowSpan, 10) || 1) });
const where = (p, title) => { const k = (p.keys || []).find((x) => x && x.title === title); return k ? `${k.index}:${spanOfKey(k).w}x${spanOfKey(k).h}` : 'sumiu'; };
// Perfis em conflito (state.conflicts, mapa por id), em ordem: 'default,outro', '' sem conflito
const conflictIds = (m) => { const c = m.state().conflicts; return c && typeof c.keys === 'function' ? [...c.keys()].sort().join(',') : '(sem state.conflicts)'; };

(async () => {
    // ============================================================ 1. defeito 4 (a): GET atrasado não repõe a cópia antiga
    {
        const m = await loadManage({ profiles: { default: BASE() }, current: 'default' });
        const msg = (o) => m.run('handleServerMessage')(o);
        const pick = (id, v) => { m.el(id).value = String(v); m.fire(m.el(id), 'change'); };
        const type = (id, v) => { m.el(id).value = v; m.fire(m.el(id), 'input'); };
        m.run('selectKey(0)');
        pick('f-col-span', 1); pick('f-row-span', 1);                  // dono reduz a Sala a 1x1: salvamento em 600 ms
        await msg({ event: 'profileList', profiles: m.server.respond('/api/profiles/list').profiles, current: 'default' }); // eco de um salvamento anterior: recarga em 400 ms
        const gate = m.server.hold('/api/profiles');
        m.advance(400); await m.settle();                              // GET respondido com a cópia antiga (Sala 2x2), resposta presa
        m.advance(300); await m.settle();                              // POST do 1x1 chega ao servidor
        const postedSmall = where(m.server.profiles.default, 'Sala') === '0:1x1';
        gate.release(); await m.settle();                              // a resposta antiga chega depois do POST
        check('R', 'GET de loadProfiles respondido antes do POST e resolvido depois não repõe a cópia antiga', postedSmall && where(m.profile(), 'Sala') === '0:1x1', { postedSmall, local: where(m.profile(), 'Sala') });
        m.run('selectKey(3)');
        type('f-title', 'PTT 2');
        m.advance(700); await m.settle();
        check('R', 'a edição seguinte grava sem devolver a Sala ao 2x2', where(m.server.profiles.default, 'Sala') === '0:1x1' && where(m.server.profiles.default, 'PTT 2') === '3:1x1', { sala: where(m.server.profiles.default, 'Sala') });

        // controle: sem salvamento no meio, a recarga traz a versão do servidor (outro gerenciador gravou)
        m.server.profiles.default = { ...clone(m.server.profiles.default), rev: m.server.profiles.default.rev + 1, keys: clone(m.server.profiles.default.keys).map((k) => (k.index === 2 ? { ...k, title: 'Mic de fora' } : k)) };
        await msg({ event: 'profileList', profiles: m.server.respond('/api/profiles/list').profiles, current: 'default' });
        m.advance(400); await m.settle();
        check('C', 'sem salvamento durante o GET, a recarga adota a versão do servidor', where(m.profile(), 'Mic de fora') === '2:1x1');
        // Restaurar layout padrão: o embutido volta com outro rev (ou sem, como aqui); sem salvamento no meio, ele substitui a cópia local
        m.server.profiles.default = BASE();
        await m.run('loadProfiles()');
        check('C', 'perfil que volta com outro rev (ou sem, como o layout padrão restaurado) substitui a cópia local quando nada foi salvo durante o GET', where(m.profile(), 'Sala') === '0:2x2' && m.profile().rev === undefined, { sala: where(m.profile(), 'Sala'), rev: m.profile().rev });
    }

    // ============================================================ 1b. o salvamento durante o GET é de um perfil que já não está em edição
    {
        // O dono reduz a Sala e troca de perfil: selectProfile grava a edição pendente (POST) e só então troca; a resposta
        // presa do GET, de antes do POST, chega com o outro perfil em edição
        const m = await loadManage({ profiles: { default: BASE(), outro: OTHER() }, current: 'default' });
        const msg = (o) => m.run('handleServerMessage')(o);
        const echo = () => msg({ event: 'profileList', profiles: m.server.respond('/api/profiles/list').profiles, current: 'default' });
        const pick = (id, v) => { m.el(id).value = String(v); m.fire(m.el(id), 'change'); };
        const type = (id, v) => { m.el(id).value = v; m.fire(m.el(id), 'input'); };
        m.run('selectKey(0)');
        pick('f-col-span', 1); pick('f-row-span', 1);                  // salvamento em 600 ms
        await echo();                                                  // recarga em 400 ms
        const gate = m.server.hold('/api/profiles');
        m.advance(400); await m.settle();                              // GET respondido com a Sala 2x2, resposta presa
        await m.run("selectProfile('outro')"); await m.settle();       // grava o 1x1 (rev 1) e troca para "outro"
        const postedSmall = where(m.server.profiles.default, 'Sala') === '0:1x1' && m.server.profiles.default.rev === 1;
        await echo();                                                  // eco do salvamento: outra recarga em 400 ms
        gate.release(); await m.settle();                              // a resposta antiga chega depois do POST
        check('R', 'GET de antes do salvamento resolvido com outro perfil em edição não repõe a cópia antiga do perfil gravado', postedSmall && where(m.profile('default'), 'Sala') === '0:1x1' && m.profile('default').rev === 1, { postedSmall, local: where(m.profile('default'), 'Sala'), rev: m.profile('default').rev });
        await m.run("selectProfile('default')"); await m.settle();     // o dono volta antes do eco e edita
        m.run('selectKey(3)');
        type('f-title', 'PTT 2');
        m.advance(700); await m.settle();                              // eco (400 ms) com a edição pendente e salvamento (600 ms)
        const st = m.server.posts.map((x) => x.id + ':' + x.status + ':' + x.body.baseRev).join();
        check('R', 'voltar e editar o perfil gravado não dá 409 nem devolve a Sala ao 2x2', st === 'default:200:0,default:200:1' && where(m.server.profiles.default, 'Sala') === '0:1x1' && where(m.server.profiles.default, 'PTT 2') === '3:1x1' && m.state().saveState === 'saved' && m.state().conflicts.size === 0, { st, sala: where(m.server.profiles.default, 'Sala'), saveState: m.state().saveState });
    }

    // ============================================================ 1c. o GET sai com um salvamento no ar e chega depois dele
    {
        const m = await loadManage({ profiles: { default: BASE() }, current: 'default' });
        const pick = (id, v) => { m.el(id).value = String(v); m.fire(m.el(id), 'change'); };
        m.run('selectKey(0)');
        pick('f-col-span', 1); pick('f-row-span', 1);                  // salvamento em 600 ms
        const before = clone(m.server.profiles.default);
        const post = m.server.hold('/api/presets/default');
        m.advance(600); await m.settle();                              // POST do 1x1 gravado, resposta presa: salvamento no ar
        const savingAtGet = m.state().saving === true;
        const after = m.server.profiles.default;
        // O servidor atende o GET antes do POST que já saiu (outra conexão): a resposta é o retrato de antes do POST
        m.server.profiles.default = before;
        const get = m.server.hold('/api/profiles');
        const loading = m.run('loadProfiles()');
        m.server.profiles.default = after;
        post.release(); await m.settle();                              // o POST termina primeiro: rev 1 adotado, nada pendente
        get.release(); await loading; await m.settle();                // a resposta antiga chega depois
        check('R', 'GET que sai com um salvamento no ar e chega depois dele não repõe a cópia antiga', savingAtGet && where(after, 'Sala') === '0:1x1' && where(m.profile(), 'Sala') === '0:1x1' && m.profile().rev === 1, { savingAtGet, local: where(m.profile(), 'Sala'), rev: m.profile().rev });
    }

    // ============================================================ 1d. trocar de perfil com um salvamento no ar
    {
        // O dono edita, o POST sai e, com ele no ar, o dono edita de novo e troca de perfil: a segunda edição vai depois
        // do POST, para o mesmo perfil, e o perfil seguinte não é gravado
        const m = await loadManage({ profiles: { default: BASE(), outro: OTHER() }, current: 'default' });
        const msg = (o) => m.run('handleServerMessage')(o);
        const pick = (id, v) => { m.el(id).value = String(v); m.fire(m.el(id), 'change'); };
        const type = (id, v) => { m.el(id).value = v; m.fire(m.el(id), 'input'); };
        m.run('selectKey(3)'); type('f-title', 'PTT 2');               // edição 1: salvamento em 600 ms
        const post = m.server.hold('/api/presets/default');
        m.advance(600); await m.settle();                              // POST da edição 1 gravado, resposta presa
        m.run('selectKey(0)'); pick('f-col-span', 1); pick('f-row-span', 1); // edição 2 com o POST no ar: Sala 1x1
        const switching = m.run("selectProfile('outro')"); await m.settle(); // troca com o POST no ar (não espera aqui: ela espera o POST)
        post.release(); await switching; await m.settle();
        m.advance(700); await m.settle();
        const st = m.server.posts.map((x) => x.id + ':' + x.status + ':' + x.body.baseRev).join();
        check('R', 'trocar de perfil com um salvamento no ar grava a edição feita durante o POST no perfil dela e não grava o perfil seguinte', st === 'default:200:0,default:200:1' && where(m.server.profiles.default, 'Sala') === '0:1x1' && where(m.server.profiles.default, 'PTT 2') === '3:1x1' && m.state().editingId === 'outro' && m.state().conflicts.size === 0 && m.state().dirty === false,
            { st, sala: where(m.server.profiles.default, 'Sala'), ptt: where(m.server.profiles.default, 'PTT 2'), editing: m.state().editingId, conflicts: conflictIds(m), dirty: m.state().dirty });
        await msg({ event: 'profileList', profiles: m.server.respond('/api/profiles/list').profiles, current: 'default' });
        m.advance(400); await m.settle();
        check('R', 'a recarga seguinte não devolve a Sala ao 2x2', where(m.profile('default'), 'Sala') === '0:1x1' && m.profile('default').rev === 2, { local: where(m.profile('default'), 'Sala'), rev: m.profile('default').rev });

        // controle: trocar com o POST no ar e sem edição durante ele grava uma vez só
        const m2 = await loadManage({ profiles: { default: BASE(), outro: OTHER() }, current: 'default' });
        const type2 = (id, v) => { m2.el(id).value = v; m2.fire(m2.el(id), 'input'); };
        m2.run('selectKey(3)'); type2('f-title', 'PTT 2');
        const post2 = m2.server.hold('/api/presets/default');
        m2.advance(600); await m2.settle();
        const switching2 = m2.run("selectProfile('outro')"); await m2.settle();
        post2.release(); await switching2; await m2.settle();
        m2.advance(700); await m2.settle();
        const st2 = m2.server.posts.map((x) => x.id + ':' + x.status + ':' + x.body.baseRev).join();
        check('C', 'trocar com o POST no ar e sem edição durante ele grava uma vez só e troca', st2 === 'default:200:0' && m2.state().editingId === 'outro' && m2.state().saveState !== 'dirty' && m2.state().dirty === false,
            { st2, editing: m2.state().editingId, saveState: m2.state().saveState, dirty: m2.state().dirty });

        // a edição cai durante o POST que a própria troca manda (o tablet trocou de perfil com o dono editando, por exemplo)
        const m3 = await loadManage({ profiles: { default: BASE(), outro: OTHER() }, current: 'default' });
        const pick3 = (id, v) => { m3.el(id).value = String(v); m3.fire(m3.el(id), 'change'); };
        const type3 = (id, v) => { m3.el(id).value = v; m3.fire(m3.el(id), 'input'); };
        m3.run('selectKey(3)'); type3('f-title', 'PTT 2');            // edição pendente: salvamento em 600 ms
        const post3 = m3.server.hold('/api/presets/default');
        const switching3 = m3.run("selectProfile('outro')"); await m3.settle(); // a troca grava a edição pendente: POST no ar
        m3.run('selectKey(0)'); pick3('f-col-span', 1); pick3('f-row-span', 1); // edição durante esse POST: Sala 1x1
        post3.release(); await switching3; await m3.settle();
        m3.advance(700); await m3.settle();
        const st3 = m3.server.posts.map((x) => x.id + ':' + x.status + ':' + x.body.baseRev).join();
        check('R', 'a edição feita durante o POST que a troca de perfil manda também vai para o perfil dela, e o perfil seguinte não é gravado', st3 === 'default:200:0,default:200:1' && where(m3.server.profiles.default, 'Sala') === '0:1x1' && where(m3.server.profiles.default, 'PTT 2') === '3:1x1' && m3.state().editingId === 'outro' && m3.state().dirty === false,
            { st3, sala: where(m3.server.profiles.default, 'Sala'), editing: m3.state().editingId, dirty: m3.state().dirty });
    }

    // ============================================================ 2. defeito 4 (c): rev e 409
    {
        const m = await loadManage({ profiles: { default: { ...BASE(), rev: 3 }, outro: OTHER() }, current: 'default' });
        const msg = (o) => m.run('handleServerMessage')(o);
        const type = (id, v) => { m.el(id).value = v; m.fire(m.el(id), 'input'); };
        const last = () => m.server.posts[m.server.posts.length - 1];
        m.server.profiles.default = { ...clone(m.server.profiles.default), rev: 4, keys: clone(m.server.profiles.default.keys).map((k) => (k.index === 2 ? { ...k, title: 'Mic de fora' } : k)) };
        m.run('selectKey(3)');
        type('f-title', 'PTT meu');
        m.advance(700); await m.settle();
        check('C', 'o gerenciador manda o rev que leu (baseRev)', !!last() && last().body.baseRev === 3, last() && last().body.baseRev);
        check('C', 'rev menor que o do servidor: 409 e o servidor fica com a versão de fora', !!last() && last().status === 409 && where(m.server.profiles.default, 'Mic de fora') === '2:1x1' && where(m.server.profiles.default, 'PTT meu') === 'sumiu');
        check('N', 'a edição local continua e o aviso diz "mudou em outro lugar"', where(m.profile(), 'PTT meu') === '3:1x1' && m.state().saveState === 'conflict' && /mudou em outro lugar/i.test(m.el('save-state').textContent) && m.toasts.some((t) => t.type === 'warning' && /mudou em outro lugar/i.test(t.msg)), { saveState: m.state().saveState, chip: m.el('save-state').textContent, toasts: m.toasts.map((t) => t.msg) });
        const n = m.server.posts.length;
        type('f-title', 'PTT meu 2');
        m.advance(700); await m.settle();
        await msg({ event: 'profileList', profiles: m.server.respond('/api/profiles/list').profiles, current: 'default' });
        m.advance(400); await m.settle();
        check('N', 'em conflito, novas edições ficam locais (sem novo POST) e a recarga não apaga a edição', m.server.posts.length === n && where(m.profile(), 'PTT meu 2') === '3:1x1' && m.state().saveState === 'conflict', { posts: m.server.posts.length - n, local: where(m.profile(), 'PTT meu 2') });
        await m.run("selectProfile('outro')"); await m.settle();
        await msg({ event: 'profileList', profiles: m.server.respond('/api/profiles/list').profiles, current: 'default' });
        m.advance(400); await m.settle();
        await m.run("selectProfile('default')"); await m.settle();
        m.advance(700); await m.settle();
        check('N', 'trocar de perfil (com uma recarga no meio) e voltar mantém a edição em conflito e não grava nada', m.server.posts.length === n && where(m.profile(), 'PTT meu 2') === '3:1x1' && m.state().saveState === 'conflict', { posts: m.server.posts.map((p) => p.id + ':' + p.status), saveState: m.state().saveState });
        m.fire(m.el('save-state'), 'click');
        m.advance(700); await m.settle();
        check('N', 'clicar no aviso grava a versão local por cima, com o rev atual (baseRev), e volta a "Salvo"', last().status === 200 && last().body.baseRev === 4 && m.server.profiles.default.rev === 5 && where(m.server.profiles.default, 'PTT meu 2') === '3:1x1' && m.state().saveState === 'saved' && m.profile().rev === 5, { last: last() && { status: last().status, rev: last().body.baseRev }, srvRev: m.server.profiles.default.rev, local: m.profile().rev, st: m.state().saveState });
        const warns = m.toasts.filter((t) => t.type === 'warning' && /mudou em outro lugar/i.test(t.msg));
        check('N', 'o aviso do conflito é persistente e fecha quando o dono grava a sua versão', warns.length === 1 && warns[0].duration === 0 && warns[0].dismissed === true, warns);
    }

    // ============================================================ 2b. excluir outro perfil não descarta a edição em conflito; excluir o próprio descarta
    {
        const m = await loadManage({ profiles: { default: { ...BASE(), rev: 3 }, outro: { ...OTHER(), rev: 1 } }, current: 'default' });
        const type = (id, v) => { m.el(id).value = v; m.fire(m.el(id), 'input'); };
        const confirm = async (kind) => { m.run(`confirmKind = '${kind}'`); m.fire(m.el('menu-confirm-ok'), 'click'); await m.settle(); };
        m.server.profiles.default = { ...clone(m.server.profiles.default), rev: 4 };
        m.run('selectKey(3)');
        type('f-title', 'PTT meu');
        m.advance(700); await m.settle();                              // 409: default em conflito
        await m.run("selectProfile('outro')"); await m.settle();
        await confirm('delete-preset');                                // exclui "outro" (o perfil em edição), não o que está em conflito
        const c = conflictIds(m);
        check('N', 'excluir outro perfil não descarta a edição em conflito', !m.server.profiles.outro && c === 'default' && m.state().editingId === 'default' && where(m.profile(), 'PTT meu') === '3:1x1' && m.state().saveState === 'conflict',
            { outro: !!m.server.profiles.outro, conflict: c, editing: m.state().editingId, local: where(m.profile(), 'PTT meu'), saveState: m.state().saveState });

        // controle: o perfil em conflito é o excluído; o conflito some com ele e o aviso fecha
        const m2 = await loadManage({ profiles: { default: BASE(), outro: { ...OTHER(), rev: 1 } }, current: 'default' });
        const type2 = (id, v) => { m2.el(id).value = v; m2.fire(m2.el(id), 'input'); };
        await m2.run("selectProfile('outro')"); await m2.settle();
        m2.server.profiles.outro = { ...clone(m2.server.profiles.outro), rev: 2 };
        m2.run('selectKey(0)');
        type2('f-title', 'A meu');
        m2.advance(700); await m2.settle();                            // 409: outro em conflito
        const inConflict = conflictIds(m2) === 'outro';
        m2.run("confirmKind = 'delete-preset'"); m2.fire(m2.el('menu-confirm-ok'), 'click'); await m2.settle();
        const warn = m2.toasts.find((t) => t.type === 'warning');
        check('N', 'excluir o perfil em conflito descarta o conflito e fecha o aviso', inConflict && !m2.server.profiles.outro && conflictIds(m2) === '' && m2.state().editingId === 'default' && m2.state().saveState !== 'conflict' && !!warn && warn.dismissed === true,
            { inConflict, conflict: conflictIds(m2), editing: m2.state().editingId, saveState: m2.state().saveState, warn });

        // o perfil em conflito é excluído por outro gerenciador: a recarga descarta o conflito e fecha o aviso
        const m3 = await loadManage({ profiles: { default: BASE(), outro: { ...OTHER(), rev: 1 } }, current: 'default' });
        const type3 = (id, v) => { m3.el(id).value = v; m3.fire(m3.el(id), 'input'); };
        await m3.run("selectProfile('outro')"); await m3.settle();
        m3.server.profiles.outro = { ...clone(m3.server.profiles.outro), rev: 2 };
        m3.run('selectKey(0)');
        type3('f-title', 'A meu');
        m3.advance(700); await m3.settle();                            // 409: outro em conflito
        await m3.run("selectProfile('default')"); await m3.settle();
        const had = conflictIds(m3) === 'outro';
        delete m3.server.profiles.outro;
        await m3.run('handleServerMessage')({ event: 'profileList', profiles: m3.server.respond('/api/profiles/list').profiles, current: 'default' });
        m3.advance(400); await m3.settle();
        const warn3 = m3.toasts.find((t) => t.type === 'warning');
        check('N', 'perfil em conflito excluído em outro lugar: a recarga descarta o conflito e fecha o aviso', had && conflictIds(m3) === '' && !m3.profile('outro') && !!warn3 && warn3.dismissed === true,
            { had, conflict: conflictIds(m3), outro: !!m3.profile('outro'), warn3 });
    }

    // ============================================================ 2c. perfil em edição excluído em outro lugar: a alteração pendente dele não passa para o perfil seguinte
    {
        const THIRD = () => ({ id: 'terceiro', name: 'Terceiro', rows: 2, cols: 3, editable: true, keys: [{ index: 0, title: 'T' }] });
        const m = await loadManage({ profiles: { default: { ...BASE(), rev: 1 }, outro: { ...OTHER(), rev: 1 }, terceiro: { ...THIRD(), rev: 1 } }, current: 'default' });
        const type = (id, v) => { m.el(id).value = v; m.fire(m.el(id), 'input'); };
        const reload = async () => { await m.run('handleServerMessage')({ event: 'profileList', profiles: m.server.respond('/api/profiles/list').profiles, current: 'default' }); m.advance(500); await m.settle(); };
        const warnCount = () => m.toasts.filter((t) => t.type === 'warning').length;
        await m.run("selectProfile('outro')"); await m.settle();
        m.server.profiles.outro = { ...clone(m.server.profiles.outro), rev: 2 };
        m.run('selectKey(0)');
        type('f-title', 'A meu');
        m.advance(700); await m.settle();                              // 409: outro (o perfil em edição) em conflito
        const had = conflictIds(m) === 'outro';
        delete m.server.profiles.outro;
        await reload();                                                // outro some: o gerenciador passa para default
        check('R', 'perfil em edição excluído em outro lugar: o perfil seguinte não herda a alteração pendente', had && m.state().editingId === 'default' && m.state().dirty === false && m.state().saveState !== 'conflict',
            { had, editing: m.state().editingId, dirty: m.state().dirty, saveState: m.state().saveState });
        m.server.profiles.default = { ...clone(m.server.profiles.default), rev: 2, keys: clone(m.server.profiles.default.keys).map((k) => (k.index === 2 ? { ...k, title: 'Mic de fora' } : k)) };
        await reload();
        check('R', 'a recarga seguinte traz a versão de fora do perfil que o dono não editou', where(m.profile('default'), 'Mic de fora') === '2:1x1' && m.profile('default').rev === 2,
            { local: where(m.profile('default'), 'Mic de fora'), rev: m.profile('default').rev });
        const n = m.server.posts.length;
        const w = warnCount();
        await m.run("selectProfile('terceiro')"); await m.settle();
        m.advance(700); await m.settle();
        check('R', 'trocar de perfil não grava o perfil que o dono não editou: nenhum POST, conflito ou aviso novo', m.server.posts.length === n && conflictIds(m) === '' && warnCount() === w && where(m.server.profiles.default, 'Mic de fora') === '2:1x1',
            { posts: m.server.posts.slice(n).map((p) => p.id + ':' + p.status + ':rev' + p.body.baseRev), conflict: conflictIds(m), warnings: warnCount() - w });

        // controle: some o perfil em conflito que não é o em edição; a alteração pendente do perfil em edição continua e é gravada
        const m2 = await loadManage({ profiles: { default: { ...BASE(), rev: 1 }, outro: { ...OTHER(), rev: 1 }, terceiro: { ...THIRD(), rev: 1 } }, current: 'default' });
        const type2 = (id, v) => { m2.el(id).value = v; m2.fire(m2.el(id), 'input'); };
        await m2.run("selectProfile('outro')"); await m2.settle();
        m2.server.profiles.outro = { ...clone(m2.server.profiles.outro), rev: 2 };
        m2.run('selectKey(0)');
        type2('f-title', 'A meu');
        m2.advance(700); await m2.settle();                            // 409: outro em conflito
        await m2.run("selectProfile('terceiro')"); await m2.settle();
        m2.run('selectKey(0)');
        type2('f-title', 'T meu');                                     // alteração pendente em terceiro (salvamento em 600 ms)
        delete m2.server.profiles.outro;
        await m2.run('loadProfiles()');                                // recarga antes do salvamento: outro some
        const dirtyAfter = m2.state().dirty;
        m2.advance(700); await m2.settle();
        const lastPost = m2.server.posts[m2.server.posts.length - 1];
        check('C', 'some o perfil em conflito que não é o em edição: a alteração pendente do perfil em edição continua e é gravada', dirtyAfter === true && conflictIds(m2) === '' && !!lastPost && lastPost.id === 'terceiro' && lastPost.status === 200 && where(m2.server.profiles.terceiro, 'T meu') === '0:1x1' && m2.state().saveState === 'saved',
            { dirtyAfter, conflict: conflictIds(m2), last: lastPost && { id: lastPost.id, status: lastPost.status }, srv: where(m2.server.profiles.terceiro, 'T meu'), saveState: m2.state().saveState });
    }

    // ============================================================ 2d. dois perfis em conflito: cada um guarda a sua edição e o seu aviso
    {
        const m = await loadManage({ profiles: { default: { ...BASE(), rev: 3 }, outro: { ...OTHER(), rev: 1 } }, current: 'default' });
        const type = (id, v) => { m.el(id).value = v; m.fire(m.el(id), 'input'); };
        const reload = async () => { await m.run('handleServerMessage')({ event: 'profileList', profiles: m.server.respond('/api/profiles/list').profiles, current: 'default' }); m.advance(500); await m.settle(); };
        const warnOf = (name) => m.toasts.filter((t) => t.type === 'warning' && t.msg.includes(`“${name}”`));
        const open = (ws) => ws.map((t) => !t.dismissed);
        m.server.profiles.default = { ...clone(m.server.profiles.default), rev: 4 };
        m.server.profiles.outro = { ...clone(m.server.profiles.outro), rev: 2 };
        m.run('selectKey(3)');
        type('f-title', 'PTT meu');
        m.advance(700); await m.settle();                              // 409: default em conflito
        await m.run("selectProfile('outro')"); await m.settle();
        m.run('selectKey(0)');
        type('f-title', 'A meu');
        m.advance(700); await m.settle();                              // 409: outro em conflito
        const wd = warnOf('Principal');
        const wo = warnOf('Outro');
        check('R', 'o 409 de um segundo perfil não fecha o aviso nem descarta o conflito do primeiro', conflictIds(m) === 'default,outro' && wd.length === 1 && !wd[0].dismissed && wo.length === 1 && !wo[0].dismissed && m.state().saveState === 'conflict',
            { conflicts: conflictIds(m), default: open(wd), outro: open(wo), saveState: m.state().saveState });
        await reload();
        check('R', 'com dois perfis em conflito, a recarga mantém a edição local dos dois', where(m.profile('default'), 'PTT meu') === '3:1x1' && where(m.profile('outro'), 'A meu') === '0:1x1' && conflictIds(m) === 'default,outro',
            { default: where(m.profile('default'), 'PTT meu'), outro: where(m.profile('outro'), 'A meu'), conflicts: conflictIds(m) });
        await m.run("selectProfile('default')"); await m.settle();
        const stDefault = m.state().saveState;
        const n = m.server.posts.length;
        m.fire(m.el('save-state'), 'click');
        m.advance(700); await m.settle();
        const after = m.server.posts.slice(n).map((p) => p.id + ':' + p.status + ':rev' + p.body.baseRev);
        check('R', 'gravar a sua versão de um perfil resolve só ele: o outro segue em conflito, com a edição e o aviso', stDefault === 'conflict' && after.join() === 'default:200:rev4' && where(m.server.profiles.default, 'PTT meu') === '3:1x1' && m.state().saveState === 'saved' && wd.length === 1 && wd[0].dismissed === true && wo.length === 1 && !wo[0].dismissed && conflictIds(m) === 'outro' && where(m.profile('outro'), 'A meu') === '0:1x1',
            { stDefault, after, srv: where(m.server.profiles.default, 'PTT meu'), saveState: m.state().saveState, default: open(wd), outro: open(wo), conflicts: conflictIds(m) });
        await m.run("selectProfile('outro')"); await m.settle();
        const stOutro = m.state().saveState;
        const n2 = m.server.posts.length;
        m.fire(m.el('save-state'), 'click');
        m.advance(700); await m.settle();
        const after2 = m.server.posts.slice(n2).map((p) => p.id + ':' + p.status + ':rev' + p.body.baseRev);
        check('R', 'o segundo perfil também resolve pelo chip, com o rev dele, e não sobra conflito nem aviso aberto', stOutro === 'conflict' && after2.join() === 'outro:200:rev2' && where(m.server.profiles.outro, 'A meu') === '0:1x1' && wo[0].dismissed === true && conflictIds(m) === '' && m.state().saveState === 'saved',
            { stOutro, after2, srv: where(m.server.profiles.outro, 'A meu'), outro: open(wo), conflicts: conflictIds(m), saveState: m.state().saveState });
    }

    // ============================================================ 2d. "Restaurar layout padrão" em outro gerenciador: o rev não volta a 1 (lápide)
    {
        const CUSTOM = () => ({ ...BASE(), overridden: true, rev: 5, keys: [{ index: 0, title: 'Meu A' }, { index: 2, title: 'Mic', actionId: 'discord:toggle_mute' }] });
        const STOCK = () => ({ ...BASE(), overridden: false });
        // B digita no perfil personalizado (rev 5); no gerenciador A, o dono restaura o layout padrão antes do salvamento de B
        const m = await loadManage({ profiles: { default: CUSTOM() }, builtins: { default: STOCK() }, current: 'default' });
        const type = (id, v) => { m.el(id).value = v; m.fire(m.el(id), 'input'); };
        const last = () => m.server.posts[m.server.posts.length - 1];
        m.run('selectKey(2)');
        type('f-title', 'Mic B');
        const reset = m.server.respond('/api/presets/default', { method: 'DELETE' });
        await m.run('handleServerMessage')({ event: 'profileList', profiles: m.server.respond('/api/profiles/list').profiles, current: 'default' });
        m.advance(700); await m.settle();
        check('R', 'o salvamento de B (rev lido antes da restauração) recebe 409: o layout padrão restaurado fica e B vê o aviso com a edição guardada',
            !!reset && reset.restored === true && !!last() && last().status === 409 && last().body.baseRev === 5 && where(m.server.profiles.default, 'Sala') === '0:2x2' && where(m.server.profiles.default, 'Mic B') === 'sumiu' && m.state().saveState === 'conflict' && where(m.profile(), 'Mic B') === '2:1x1' && m.toasts.some((t) => t.type === 'warning' && /mudou em outro lugar/i.test(t.msg)),
            { reset, last: last() && { status: last().status, baseRev: last().body.baseRev }, srv: where(m.server.profiles.default, 'Mic B'), saveState: m.state().saveState });
        m.fire(m.el('save-state'), 'click');
        m.advance(700); await m.settle();
        check('R', 'clicar no aviso grava a versão de B com o rev da restauração: 200 e o rev segue subindo',
            last().status === 200 && last().body.baseRev === 6 && m.server.profiles.default.rev === 7 && where(m.server.profiles.default, 'Mic B') === '2:1x1' && m.state().saveState === 'saved' && m.profile().rev === 7,
            { last: { status: last().status, baseRev: last().body.baseRev }, srvRev: m.server.profiles.default.rev, saveState: m.state().saveState });

        // controle: quem restaurou adota o rev que o embutido restaurado traz e continua gravando sem 409
        const a = await loadManage({ profiles: { default: CUSTOM() }, builtins: { default: STOCK() }, current: 'default' });
        const typeA = (id, v) => { a.el(id).value = v; a.fire(a.el(id), 'input'); };
        a.run("confirmKind = 'restore-layout'"); a.fire(a.el('menu-confirm-ok'), 'click'); await a.settle();
        const adopted = a.profile().rev;
        a.run('selectKey(2)');
        typeA('f-title', 'Mic A 1'); a.advance(700); await a.settle();
        typeA('f-title', 'Mic A 2'); a.advance(700); await a.settle();
        const st = a.server.posts.map((x) => x.status + ':' + x.body.baseRev).join();
        check('C', 'quem restaurou o layout padrão adota o rev da restauração (6) e grava em seguida sem 409', adopted === 6 && st === '200:6,200:7' && a.server.profiles.default.rev === 8 && where(a.server.profiles.default, 'Mic A 2') === '2:1x1' && a.state().saveState === 'saved',
            { adopted, st, srvRev: a.server.profiles.default.rev, saveState: a.state().saveState });
    }

    // ============================================================ 3. rev desconhecido vai como 0 e o rev da resposta é adotado
    {
        const m = await loadManage({ profiles: { default: BASE() }, current: 'default' });
        const type = (id, v) => { m.el(id).value = v; m.fire(m.el(id), 'input'); };
        m.run('selectKey(2)'); type('f-title', 'Mic 2');
        m.advance(700); await m.settle();
        type('f-title', 'Mic 3');
        m.advance(700); await m.settle();
        const p = m.server.posts;
        check('N', 'perfil sem rev vai com baseRev 0; o rev devolvido pelo servidor vale para o próximo salvamento', p.length === 2 && p[0].body.baseRev === 0 && p[1].body.baseRev === 1 && p[1].status === 200 && m.profile().rev === 2, p.map((x) => ({ rev: x.body.baseRev, status: x.status })));
    }

    // ============================================================ 4. renomear pelo menu também usa e adota o rev
    {
        const m = await loadManage({ profiles: { default: BASE() }, current: 'default' });
        const type = (id, v) => { m.el(id).value = v; m.fire(m.el(id), 'input'); };
        m.run('selectKey(2)'); type('f-title', 'Mic 2');                // edição pendente (salvamento em 600 ms)
        m.run("menuMode = 'rename'");
        m.el('menu-form-name').value = 'Principal novo';
        m.fire(m.el('menu-form'), 'submit');
        await m.settle();
        m.advance(700); await m.settle();
        type('f-title', 'Mic 3');
        m.advance(700); await m.settle();
        const st = m.server.posts.map((x) => x.status);
        check('R', 'renomear com edição pendente e editar de novo: nenhum salvamento recebe 409 e o servidor fica com o nome e as duas edições', st.length > 0 && st.every((x) => x === 200) && m.server.profiles.default.name === 'Principal novo' && where(m.server.profiles.default, 'Mic 3') === '2:1x1' && m.state().saveState === 'saved', { st, name: m.server.profiles.default.name, mic: where(m.server.profiles.default, 'Mic 3'), saveState: m.state().saveState });
    }

    console.log(`\nRegressão [R]: ${tally.R.fail} falham, ${tally.R.ok} passam | Contrato novo [N]: ${tally.N.fail} falham, ${tally.N.ok} passam | Controle [C]: ${tally.C.fail} falham, ${tally.C.ok} passam`);
    console.log(fails ? `${fails} verificação(ões) falharam` : 'Todos os checks passaram');
    process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('ERRO', e); process.exit(1); });
