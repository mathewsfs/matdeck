/**
 * Bloco Contexto (`context:auto`) da V2: estado, partes por face, título da V1 e o toque por parte. Puro: recebe o
 * resumo do Claude Code, a sala do Discord, o mudo e as marcas de "quente" (hotFlags) e devolve dados para o deck.
 *   - alerta: uma sessão pede permissão, ou a CPU/GPU está quente (temperatura, pela histerese do hotFlags);
 *   - chamada: o dono está numa sala de voz;
 *   - calmo: nenhum dos dois.
 * O tamanho é o da tecla (colSpan/rowSpan): aqui só se decide o que vai dentro, em ordem de prioridade.
 */
'use strict';

const HOT_LIMIT = 75;   // o "liga" do hotFlags (desliga em 72)
const MAX_ITEMS = 8;

// Tabela por face. Face fora destas (inclusive um perfil comum) usa a da Mesa.
const TABLE = {
    mesa: { alerta: ['pedido', 'cpuAlerta'], calmo: ['sessao'], chamada: ['sala', 'sessao'] },
    tocando: { alerta: ['pedido', 'cpuAlerta'], calmo: [], chamada: ['mic', 'sala'] },
    // A Sistema não tem parte de temperatura: o bloco da CPU já acende
    sistema: { alerta: ['pedido'], calmo: ['sessoes'], chamada: ['sala', 'sessoes', 'mic'] }
};

const tableOf = (faceId) => (Object.prototype.hasOwnProperty.call(TABLE, faceId) ? TABLE[faceId] : TABLE.mesa);

function sourcesOf({ summary, room, muted, hot } = {}) {
    const all = (summary && Array.isArray(summary.sessions) ? summary.sessions : []).filter((s) => s && typeof s === 'object');
    const pedido = all.find((s) => s.state === 'waiting' && s.notification_type === 'permission_prompt') || null;
    const sessoes = all.filter((s) => s !== pedido);
    const sessao = sessoes.find((s) => s.state === 'working') || sessoes.find((s) => s.state === 'waiting') || null;
    const count = (state) => all.filter((s) => s.state === state).length;
    const h = hot || {};
    return {
        pedido,
        sessoes,
        sessao,
        contagem: { trabalhando: count('working'), esperando: count('waiting'), prontas: count('done') },
        sala: room && room.inVoice ? room : null,
        mudo: !!muted,
        quente: h.cpu ? 'cpu' : h.gpu ? 'gpu' : null
    };
}

function contextState(faceId, src) {
    if (src.pedido || src.quente) return 'alerta';
    return src.sala ? 'chamada' : 'calmo';
}

function contextParts(faceId, src) {
    const t = tableOf(faceId);
    const estado = contextState(faceId, src);
    let parts;
    if (estado === 'alerta') {
        const alerta = t.alerta.filter((p) => (p === 'pedido' ? !!src.pedido : p === 'cpuAlerta' ? !!src.quente : true));
        parts = src.sala
            ? [alerta[0], 'sala', ...t.chamada.filter((p) => p !== 'sala'), ...alerta.slice(1), ...t.calmo]
            : [...alerta, ...t.calmo];
    } else {
        parts = estado === 'chamada' ? t.chamada.slice() : t.calmo.slice();
    }
    const hasData = (p) => (p === 'sessao' ? !!src.sessao : p === 'sessoes' ? src.sessoes.length > 0 : true);
    return parts.filter((p, i) => p !== undefined && parts.indexOf(p) === i && hasData(p));
}

const minutesOf = (s) => Math.floor((Number(s.since) || 0) / 60);
const activityOf = (s) => s.activity || s.tool || '';

function partData(part, src, stats) {
    const st = stats || {};
    switch (part) {
        case 'pedido':
            return { tipo: 'pedido', sessao: src.pedido.name, ferramenta: src.pedido.tool || null, alvo: 'servidor' };
        case 'sessao': {
            const s = src.sessao;
            return { tipo: 'sessao', nome: s.name, estado: s.state, atividade: activityOf(s), minutos: minutesOf(s), prontas: src.contagem.prontas, alvo: 'servidor' };
        }
        case 'sessoes':
            return {
                tipo: 'sessoes',
                lista: src.sessoes.slice(0, MAX_ITEMS).map((s) => ({ nome: s.name, estado: s.state, atividade: activityOf(s), minutos: minutesOf(s) })),
                total: src.sessoes.length,
                contagem: { ...src.contagem },
                alvo: 'servidor'
            };
        case 'sala': {
            const members = Array.isArray(src.sala.members) ? src.sala.members : [];
            return {
                tipo: 'sala',
                nome: src.sala.channelName || '',
                pessoas: members.slice(0, MAX_ITEMS).map((m) => ({ nome: m.me ? 'Você' : (m.name || ''), eu: !!m.me, falando: !!m.speaking, mudo: !!m.mute, surdo: !!m.deaf })),
                total: members.length,
                alvo: 'servidor'
            };
        }
        case 'mic':
            return { tipo: 'mic', mudo: src.mudo, alvo: 'servidor' };
        case 'cpuAlerta': {
            const gpu = src.quente === 'gpu';
            const cur = (gpu ? st.gpu : st.cpu) || {};
            const history = st.history && st.history[gpu ? 'gpuTemp' : 'cpuTemp'];
            return {
                tipo: 'cpuAlerta',
                rotulo: gpu ? 'GPU' : 'CPU',
                temp: typeof cur.temp === 'number' ? cur.temp : null,
                uso: typeof cur.usage === 'number' ? cur.usage : null,
                historico: Array.isArray(history) ? history.slice() : [],
                limite: HOT_LIMIT,
                alvo: 'face:sistema'
            };
        }
        default:
            return null;
    }
}

function titleOf(part) {
    if (!part) return 'Contexto';
    switch (part.tipo) {
        case 'pedido': return 'Pede permissão';
        case 'cpuAlerta': return `${part.rotulo} ${part.temp}°C`;
        case 'sala': return part.nome || 'Sala de voz';
        case 'mic': return part.mudo ? 'Mic mudo' : 'Mic aberto';
        case 'sessao': return part.nome;
        case 'sessoes': return 'Claude Code';
        default: return 'Contexto';
    }
}

/** Estado decorado da tecla `context:auto`: o título serve à V1; o `ctx` é o que o deck V2 desenha. */
function contextKeyState(faceId, src, stats) {
    const estado = contextState(faceId, src);
    const partes = contextParts(faceId, src).map((p) => partData(p, src, stats));
    return { title: titleOf(partes[0]), active: estado === 'alerta', ctx: { estado, partes } };
}

/**
 * Toque numa parte (`keyDown.part`); sem `part`, age a parte principal. Parte que não está à mostra, desconhecida ou
 * de navegação no aparelho (cpuAlerta) dá null.
 */
function resolvePart(faceId, src, part) {
    const parts = contextParts(faceId, src);
    const p = part === undefined || part === null ? parts[0] : part;
    if (!p || !parts.includes(p)) return null;
    switch (p) {
        case 'pedido': return { focus: src.pedido };
        case 'sessao': return { focus: src.sessao };
        case 'sessoes': return { summary: true };
        case 'sala': return { actionId: 'discord:open' };
        case 'mic': return { actionId: 'discord:toggle_mute' };
        default: return null;
    }
}

module.exports = { sourcesOf, contextState, contextParts, contextKeyState, resolvePart, HOT_LIMIT };
