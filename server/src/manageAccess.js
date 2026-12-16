// O que um aparelho pareado com a permissão `gerenciar` pode pedir ao servidor, e o que dos Ajustes ele pode ver e gravar.
// Puro (sem require do servidor): a guarda e as duas rotas de config do index.js só chamam estas funções.
//
// Tudo é lista explícita (o que não está aqui fica fechado) e toda regex é ancorada em ^…$, para que um caminho com
// `..`, barra a mais ou sufixo não case com uma rota que ninguém liberou.

const ANY = '[^/]+';

// Rotas que o gerenciador de um aparelho com `gerenciar` chama. HEAD vale como GET.
const MANAGE_PATHS = [
    { method: 'GET', re: /^\/api\/actions$/ },
    { method: 'GET', re: /^\/api\/icons$/ },
    { method: 'GET', re: /^\/api\/profiles$/ },
    { method: 'GET', re: /^\/api\/profiles\/list$/ },
    { method: 'GET', re: /^\/api\/profiles\/removed$/ },
    { method: 'GET', re: /^\/api\/presets$/ },
    { method: 'GET', re: new RegExp(`^/api/presets/${ANY}$`) },
    { method: 'GET', re: /^\/api\/config$/ },
    { method: 'GET', re: /^\/api\/devices$/ },
    { method: 'GET', re: /^\/api\/spotify\/resolve$/ },
    { method: 'GET', re: /^\/api\/autodetect$/ },
    { method: 'GET', re: /^\/api\/faces$/ },
    { method: 'GET', re: new RegExp(`^/api/faces/${ANY}$`) },

    { method: 'POST', re: new RegExp(`^/api/presets/${ANY}$`) },
    { method: 'POST', re: /^\/api\/profiles\/restore-all$/ },
    { method: 'POST', re: new RegExp(`^/api/profiles/${ANY}/restore$`) },
    { method: 'POST', re: new RegExp(`^/api/profiles/${ANY}/visibility$`) },
    { method: 'POST', re: /^\/api\/profile\/switch$/ },
    { method: 'POST', re: /^\/api\/media$/ },
    { method: 'POST', re: /^\/api\/config$/ },
    { method: 'POST', re: /^\/api\/autodetect$/ },
    { method: 'POST', re: new RegExp(`^/api/faces/${ANY}$`) },

    { method: 'DELETE', re: new RegExp(`^/api/presets/${ANY}$`) },
    { method: 'DELETE', re: new RegExp(`^/api/profiles/${ANY}$`) },
    { method: 'DELETE', re: new RegExp(`^/api/faces/${ANY}$`) }
];

// A página do gerenciador e seus arquivos (manage.html, manage.js, manage.css…): `/manage` e `/manage.<nome>`, sem barra.
const MANAGE_PAGE = /^\/manage(\.[\w.-]+)?$/;

/** `who` é o que o `auth.classifyRequest` devolve. Só um aparelho com `gerenciar === true` passa; o PC é liberado antes, na guarda. */
function managerAllowed(who, method, path) {
    if (!who || who.role !== 'device' || !who.device || who.device.gerenciar !== true) return false;
    if (typeof method !== 'string' || typeof path !== 'string') return false;
    let m = method.toUpperCase();
    if (m === 'HEAD') m = 'GET';
    if (m === 'GET' && MANAGE_PAGE.test(path)) return true;
    return MANAGE_PATHS.some((e) => e.method === m && e.re.test(path));
}

// Do que só o PC vê e grava nos Ajustes. Cada entrada vale também para a subárvore (`server` cobre `server.allowedHosts`).
const CONFIG_PC_ONLY = [
    // segredos
    'obs.password',
    'teamspeak.apiKey',
    'teamspeak.clientQueryApiKey',
    'discord.clientSecret',
    'discord.accessToken',
    'discord.refreshToken',
    'fans.token',
    // trava de segurança do hardware: o piso do fader e o filtro que poupa a bomba/AIO (piso 0 ou filtro vazio deixam o fader parar a bomba)
    'fans.minPercent',
    'fans.excludePattern',
    // caminhos de arquivo
    'ai.claudeCredentialsPath',
    'ai.codexAuthPath',
    'claude.sessionsDir',
    'claude.mascotDir',
    // endereços
    'obs.url',
    'data.url',
    'nextcloud.url',
    'teamspeak.host',
    'teamspeak.remotePort',
    'teamspeak.clientQueryPort',
    'teamspeak.serverAddress',
    'fans.host',
    'fans.port',
    'discord.redirectUri',
    // fronteira e estado
    'server',
    'discord.tokenExpiresAt',
    'fans.restore',
    'ui.tray'
];

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const covers = (entry, dotted) => dotted === entry || dotted.startsWith(entry + '.');

/** Cópia profunda da configuração sem os caminhos do CONFIG_PC_ONLY: o que o aparelho com permissão pode ler. */
function configForDevice(all) {
    const copy = JSON.parse(JSON.stringify(isPlainObject(all) ? all : {}));
    for (const entry of CONFIG_PC_ONLY) {
        const keys = entry.split('.');
        let node = copy;
        for (let i = 0; i < keys.length - 1 && isPlainObject(node); i++) node = node[keys[i]];
        if (isPlainObject(node)) delete node[keys[keys.length - 1]];
    }
    return copy;
}

/**
 * Os caminhos do CONFIG_PC_ONLY que o corpo de um POST /api/config toca, sem repetir, na ordem do corpo. Uma seção inteira
 * (`{ server: {...} }`) devolve a entrada que a cobre (`server`). Chave de topo fora dos DEFAULTS não entra: o config.update a ignora.
 */
function forbiddenConfigPaths(body) {
    const found = [];
    const walk = (obj, prefix) => {
        if (!isPlainObject(obj)) return;
        for (const key of Object.keys(obj)) {
            if (obj[key] === undefined) continue; // o config.update ignora
            const dotted = prefix ? `${prefix}.${key}` : key;
            const entry = CONFIG_PC_ONLY.find((e) => covers(e, dotted));
            if (entry) { if (!found.includes(entry)) found.push(entry); continue; }
            walk(obj[key], dotted);
        }
    };
    walk(body, '');
    return found;
}

module.exports = { MANAGE_PATHS, managerAllowed, CONFIG_PC_ONLY, configForDevice, forbiddenConfigPaths };
