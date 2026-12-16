const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const dgram = require('dgram');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ConfigStore = require('./config');
const auth = require('./auth');
const manageAccess = require('./manageAccess');
const PresetManager = require('./presetManager');
const FaceManager = require('./faceManager');
const { FACE_IDS, faceIdOf } = require('./faceDefaults');
const { sourcesOf, contextKeyState, resolvePart } = require('./contextBlock');
const { createPlatform } = require('./platform');
const { dataDir } = require('./paths');
const { buildActionCatalog } = require('./actionCatalog');
const { KeyUpdateCache } = require('./keyUpdateCache');
const { sanitizeDeckHello, sanitizePage, hasCap, liveDevices, wantsDeckConfig, deckConfigFor } = require('./deckHello');

const OBSProfile = require('./profiles/obs');
const DiscordProfile = require('./profiles/discord');
const DiscordRpc = require('./discordRpc');
const TeamSpeakProfile = require('./profiles/teamspeak');
const MeetProfile = require('./profiles/meet');
const NextcloudProfile = require('./profiles/nextcloud');
const SpotifyProfile = require('./profiles/spotify');
const MediaPlayerActions = require('./actions/mediaPlayerActions');
const FanControl = require('./fanControl');
const AiUsage = require('./aiUsage');
const DataAssistant = require('./dataAssistant');
const ClaudeSessions = require('./claudeSessions');
const DefaultProfile = require('./profiles/default');
const MoreProfile = require('./profiles/more');

const PluginLoader = require('./elgato/pluginLoader');
const ElgatoBridge = require('./elgato/elgatoBridge');
const icons = require('./icons.json');

const VERSION = require('../package.json').version;
const HTTP_PORT = parseInt(process.env.PORT, 10) || 8888;
const UDP_BROADCAST_PORT = 8889;
const WS_HEARTBEAT_MS = 25000;
const VIRTUAL_IFACE = /^(docker|podman|cni|br-|veth|virbr|tun|tap|wg|vmnet|lo|zt|tailscale)/i;

// O que um dispositivo emparelhado (tablet) pode pedir por HTTP além do WebSocket: a página do deck,
// seus assets e as leituras que o deck faz (status, HUD e imagens das teclas). Tudo o mais é do gerenciador
// e só responde ao próprio PC (loopback).
const DEVICE_GET_PATHS = [
    /^\/api\/session$/,
    /^\/api\/status$/,
    /^\/api\/hardware$/,
    /^\/api\/apps\/[^/]+\/icon(\.json)?$/,
    /^\/api\/spotify\/art\/[^/]+$/,
    /^\/api\/media\/art\/[^/]+$/,
    /^\/api\/claude\/mascot\/[a-z]+\.gif$/,
    /^\/media\//
];
const PAIR_POST_PATHS = new Set(['/api/pair/start', '/api/pair/verify']);

const BUILTIN_PROFILE_IDS = ['obs', 'discord', 'teamspeak', 'meet', 'nextcloud', 'spotify', 'default', 'more'];
// Perfis embutidos sem estado próprio: podem ser sobrescritos por um preset salvo com o mesmo id
const OVERRIDABLE_PROFILE_IDS = ['default', 'more'];
const RESERVED_PROFILE_IDS = BUILTIN_PROFILE_IDS.filter(id => !OVERRIDABLE_PROFILE_IDS.includes(id));

class MatDeckServer {
    constructor() {
        this.app = express();
        this.server = http.createServer(this.app);
        this.wss = new WebSocketServer({
            server: this.server,
            path: '/deck',
            verifyClient: (info, cb) => {
                const req = info.req;
                const ua = (req.headers['user-agent'] || '?').slice(0, 120);
                if (!this.hostAllowlist.isAllowed(req.headers.host)) {
                    console.warn(`[WebSocket] Conexão recusada: Host ${req.headers.host} não é deste computador | ${ua}`);
                    return cb(false, 421, 'Misdirected Request');
                }
                if (!MatDeckServer.originAllowed(info.origin, req.headers.host)) {
                    console.warn(`[WebSocket] Conexão recusada: origem ${info.origin} ≠ host ${req.headers.host} | ${ua}`);
                    return cb(false, 403, 'Forbidden');
                }
                const who = auth.classifyRequest(req, this.devices);
                if (who.role === 'guest') {
                    console.log(`[WebSocket] Conexão de ${who.ip} sem emparelhamento; aguardando PIN | ${ua}`);
                    return cb(false, 401, 'Unauthorized');
                }
                req.matdeckAuth = who;
                cb(true);
            }
        });

        this.currentProfileId = 'default';
        this.autoDetectEnabled = false;
        this.clients = new Set();
        this.keyUpdates = new KeyUpdateCache(); // updateKey repetido não é reenviado
        this.hasViewers = false; // algum deck/gerenciador conectado: coletores em tempo real; sem ninguém, modo econômico
        this.startedAt = Date.now();

        this.config = new ConfigStore();
        this.autoDetectEnabled = (this.config.get('ui') || {}).autoDetect === true; // nasce desligado; lembra o último estado
        // Acesso: loopback = este PC (gerenciador e API completa); rede = dispositivo emparelhado por PIN
        this.hostAllowlist = new auth.HostAllowlist({ extra: () => (this.config.get('server') || {}).allowedHosts || [] });
        this.devices = new auth.DeviceRegistry(path.join(dataDir(), 'devices.json'));
        this.pairing = new auth.PairingManager(this.devices);
        // Camada de plataforma: tudo que fala com o sistema (teclas, janelas, apps, áudio, mídia, hardware,
        // bandeja). Os aliases abaixo mantêm os nomes que o resto do arquivo e os perfis já usam.
        this.platform = createPlatform();
        this.hardwareMonitor = this.platform.hardware;
        this.presetManager = new PresetManager(undefined, RESERVED_PROFILE_IDS);
        this.faceManager = new FaceManager(); // faces da V2 (Mesa, Tocando, Sistema), endereçadas como face:<id>
        this.audioMixer = this.platform.audio.mixer;
        this.spotify = this.platform.media.spotify;
        this.mediaPlayers = this.platform.media.players;
        this.mediaActions = new MediaPlayerActions(this);
        this.fanControl = new FanControl(this.config);
        this.aiUsage = new AiUsage(this.config);
        this.discordRpc = new DiscordRpc(this.config);
        this.dataAssistant = new DataAssistant(this.config);
        this.claudeSessions = new ClaudeSessions(this.config, { focus: (target) => this.platform.windows.focus(target), port: HTTP_PORT, weeklyPercent: () => { const w = ((this.aiUsage.state().claude || {}).windows || []).find((x) => x.id === 'weekly'); return w ? w.percent : null; } });

        this.profiles = new Map();
        this.profiles.set('obs', new OBSProfile(this));
        this.profiles.set('discord', new DiscordProfile(this));
        this.profiles.set('teamspeak', new TeamSpeakProfile(this));
        this.profiles.set('meet', new MeetProfile(this));
        this.profiles.set('nextcloud', new NextcloudProfile(this));
        this.profiles.set('spotify', new SpotifyProfile(this));
        this.profiles.set('default', new DefaultProfile(this));
        this.profiles.set('more', new MoreProfile(this));

        const pluginsDir = (process.env.MATDECK_DATA_DIR || process.platform === 'darwin') ? path.join(dataDir(), 'plugins') : path.resolve(__dirname, '../../plugins');
        // Imagens/GIFs enviados pelo gerenciador para as teclas (nome = hash do conteúdo)
        this.mediaDir = path.join(dataDir(), 'media');
        this.pluginLoader = new PluginLoader(pluginsDir);
        this.elgatoBridge = new ElgatoBridge(parseInt(process.env.MATDECK_ELGATO_PORT, 10) || 9876, {
            pluginsDir,
            saveKeySettings: (profileId, keyIndex, settings) => this.savePluginKeySettings(profileId, keyIndex, settings),
            getDeviceSize: () => {
                const def = this.getProfileDefinition(this.currentProfileId);
                return { columns: (def && def.cols) || 5, rows: (def && def.rows) || 3 };
            },
            platformName: this.platform.name === 'darwin' ? 'mac' : 'linux',
            openUrl: (url) => this.platform.apps.open(url)
        });
        this.installedPlugins = [];
        this.appLauncher = this.platform.apps.launcher;
        this.appLauncher.list().catch(() => {});

        this.windowDetector = this.platform.windows.detector;

        this.init();
    }

    init() {
        this.setupExpress();
        this.setupWebSockets();
        this.setupPairing();
        this.setupElgato();
        this.setupWindowDetector();
        this.setupHardwareTelemetry();
        this.setupAudioTelemetry();
        this.setupSpotifyTelemetry();
        this.setupMediaTelemetry();
        this.setupFanTelemetry();
        this.setupAiTelemetry();
        this.setupDataTelemetry();
        this.setupDeckReload();
        this.setupDeckConfig();
        this.setupClaudeTelemetry();
        this.setupDiscordRpc();
        this.setupUdpDiscovery();
        this.setupShutdown();

        this.presetManager.on('change', () => this.broadcastProfileList());
        // Face salva ou restaurada: a loadFace nova vai a todo deck (e ao gerenciador) que conhece faces, mesmo sem vê-la agora; não é perfil
        this.faceManager.on('change', ({ id }) => {
            for (const ws of this.clients) if (hasCap(ws._deck || ws._manageView, 'faces')) this.sendFace(ws, id);
        });

        // Uma promessa rejeitada sem tratamento não pode derrubar o deck inteiro: fica no log
        process.on('unhandledRejection', (reason) => {
            console.error('[MatDeck] Promessa rejeitada sem tratamento:', (reason && reason.stack) || reason);
        });

        // O WebSocketServer reemite nele mesmo os erros do servidor HTTP e registrou o ouvinte dele antes deste:
        // sem um ouvinte de 'error' no wss, a porta ocupada derrubava o processo antes da mensagem abaixo.
        this.wss.on('error', () => { /* tratado no ouvinte do servidor HTTP */ });
        this.server.on('error', (err) => {
            if (err.code === 'EADDRINUSE') {
                console.error(`[MatDeck] Porta ${HTTP_PORT} já está em uso. Feche o outro processo ou use PORT=xxxx.`);
                process.exit(MatDeckServer.PORT_IN_USE_EXIT_CODE);
            }
            console.error('[MatDeck] Erro no servidor HTTP:', err.message);
        });

        this.server.listen(HTTP_PORT, '0.0.0.0', () => {
            const ip = this.getLocalIp();
            const caps = this.getCapabilities();
            console.log('====================================================');
            console.log(`   MatDeck Server v${VERSION}`);
            console.log(`   Painel Web & Gerenciador: http://localhost:${HTTP_PORT}`);
            console.log(`   Endereço na Rede Local:   http://${ip}:${HTTP_PORT}`);
            console.log(`   WebSocket para Android:   ws://${ip}:${HTTP_PORT}/deck`);
            console.log(`   ${this.platform.describe()}`);
            if (caps.wayland && !caps.ydotool) {
                console.log('   AVISO: ydotool inativo. Rode: sudo systemctl enable --now ydotool');
            }
            console.log('====================================================');
            if (process.env.FLATPAK_ID || process.platform === 'darwin') console.log(`   ${process.env.FLATPAK_ID ? `Flatpak: ${process.env.FLATPAK_ID} | ` : ''}dados em ${dataDir()}`);
            this.startTray(ip);
        });
    }

    /** Ícone na bandeja do sistema (pela camada de plataforma). Desative com ui.tray=false ou MATDECK_TRAY=0. */
    startTray(lanIp) {
        const ui = this.config.get('ui') || {};
        this.platform.tray.start({ port: HTTP_PORT, lanIp, enabled: ui.tray !== false });
    }

    // ------------------------------------------------------------------
    // Rede
    // ------------------------------------------------------------------

    getLanInterfaces() {
        const result = [];
        const interfaces = os.networkInterfaces();
        for (const name of Object.keys(interfaces)) {
            if (VIRTUAL_IFACE.test(name)) continue;
            for (const iface of interfaces[name]) {
                if (iface.family !== 'IPv4' || iface.internal) continue;
                result.push({ name, address: iface.address, netmask: iface.netmask });
            }
        }
        // Preferir faixas de LAN doméstica
        const score = (a) => (a.address.startsWith('192.168.') ? 0 : a.address.startsWith('10.') ? 1 : 2);
        return result.sort((a, b) => score(a) - score(b));
    }

    getLocalIp() {
        const lan = this.getLanInterfaces();
        if (lan.length) return lan[0].address;
        for (const list of Object.values(os.networkInterfaces())) {
            for (const iface of list) {
                if (iface.family === 'IPv4' && !iface.internal) return iface.address;
            }
        }
        return '127.0.0.1';
    }

    static broadcastAddress(address, netmask) {
        const a = address.split('.').map(Number);
        const m = netmask.split('.').map(Number);
        return a.map((oct, i) => (oct | (~m[i] & 255))).join('.');
    }

    setupUdpDiscovery() {
        const socket = dgram.createSocket('udp4');
        socket.on('error', (err) => console.error('[Discovery] Erro UDP:', err.message));
        let lastSentAt = 0;
        let warnedSend = false;
        socket.bind(() => {
            socket.setBroadcast(true);
            this.udpTimer = setInterval(() => {
                // Com tablet conectado o anúncio pode ser mais espaçado (10 s); sem ninguém, 2 s
                const interval = this.clients.size ? 10000 : 2000;
                if (Date.now() - lastSentAt < interval - 100) return;
                lastSentAt = Date.now();
                const targets = new Set(['255.255.255.255']);
                for (const iface of this.getLanInterfaces()) {
                    targets.add(MatDeckServer.broadcastAddress(iface.address, iface.netmask));
                }
                const message = Buffer.from(JSON.stringify({
                    type: 'matdeck-server',
                    ip: this.getLocalIp(),
                    port: HTTP_PORT,
                    name: `MatDeck @ ${os.hostname()}`,
                    version: VERSION
                }));
                for (const target of targets) {
                    socket.send(message, 0, message.length, UDP_BROADCAST_PORT, target, (err) => {
                        if (err && !warnedSend) { warnedSend = true; console.warn(`[Discovery] Falha ao anunciar em ${target}: ${err.message} (aviso único)`); }
                    });
                }
            }, 2000);
        });
        this.udpSocket = socket;
    }

    // ------------------------------------------------------------------
    // Capacidades / status
    // ------------------------------------------------------------------

    /** Serve o cache; a sondagem (vários execFileSync, lentos no Flatpak) roda fora da requisição quando o cache vence. */
    getCapabilities() {
        try {
            if (this.platform.keys.capabilitiesStale() && !this.capsRefreshing) {
                this.capsRefreshing = true;
                setImmediate(() => {
                    try { this.platform.keys.capabilities(); } catch (e) { console.warn('[MatDeck] Falha ao sondar capacidades do sistema:', e.message); }
                    this.capsRefreshing = false;
                });
            }
            return this.platform.keys.capabilitiesCached() || {};
        } catch (e) {
            console.warn('[MatDeck] Falha ao sondar capacidades do sistema:', e.message);
            return {};
        }
    }

    /** Sem Origin (app nativo, curl, bandeja) ou Origin igual ao host da requisição. */
    /** Extensão pelos bytes iniciais (não confia no nome do arquivo). */
    static imageExtension(buf) {
        if (buf.length < 12) return null;
        const head = buf.subarray(0, 12);
        if (head.subarray(0, 6).toString('latin1') === 'GIF87a' || head.subarray(0, 6).toString('latin1') === 'GIF89a') return 'gif';
        if (head[0] === 0x89 && head.subarray(1, 4).toString('latin1') === 'PNG') return 'png';
        if (head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF) return 'jpg';
        if (head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
        return null;
    }

    static originAllowed(origin, host) {
        if (!origin) return true;
        try {
            return new URL(origin).host === String(host || '');
        } catch (e) {
            return false;
        }
    }

    getIntegrationsStatus() {
        const status = {};
        for (const [id, prof] of this.profiles.entries()) {
            if (typeof prof.getStatus === 'function') {
                try { status[id] = prof.getStatus(); } catch (e) { status[id] = { error: e.message }; }
            }
        }
        return status;
    }

    getHiddenProfiles() {
        const ui = this.config.get('ui') || {};
        return new Set(Array.isArray(ui.hiddenProfiles) ? ui.hiddenProfiles : []);
    }

    isProfileHidden(id) {
        return this.getHiddenProfiles().has(id) || this.isProfileRemoved(id);
    }

    /** Abas embutidas excluídas pelo usuário: somem de tudo, mas a instância continua viva (estado espelhado no hub). */
    getRemovedProfiles() {
        const ui = this.config.get('ui') || {};
        return new Set(Array.isArray(ui.removedProfiles) ? ui.removedProfiles.filter(id => this.profiles.has(id) && id !== 'default') : []);
    }

    isProfileRemoved(id) {
        return this.getRemovedProfiles().has(id);
    }

    setProfileRemoved(id, removedFlag) {
        const set = this.getRemovedProfiles();
        if (removedFlag) set.add(id); else set.delete(id);
        this.config.set('ui', { removedProfiles: Array.from(set) });
        if (removedFlag && this.currentProfileId === id) this.switchProfile('default');
        this.broadcastProfileList();
    }

    listRemovedProfiles() {
        return Array.from(this.getRemovedProfiles()).map((id) => {
            const prof = this.profiles.get(id);
            let name = id;
            try { name = (prof.getDefinition() || {}).name || id; } catch (e) {}
            return { id, name };
        });
    }

    /** Lista de perfis. Por padrão só os visíveis no tablet; includeHidden=true traz todos com a flag `hidden`. */
    getProfileList(includeHidden = false) {
        const hidden = this.getHiddenProfiles();
        const removed = this.getRemovedProfiles();
        const list = [];
        for (const [id, prof] of this.profiles.entries()) {
            if (removed.has(id)) continue;
            const def = this.isOverridden(id) ? this.presetManager.get(id) : prof.getDefinition();
            list.push({ id, name: def.name || id, builtin: true, editable: OVERRIDABLE_PROFILE_IDS.includes(id), overridden: this.isOverridden(id), hidden: hidden.has(id) });
        }
        for (const [id, preset] of Object.entries(this.presetManager.getAll())) {
            if (this.profiles.has(id)) continue; // sobrescrita de embutido já listada acima
            list.push({ id, name: preset.name || id, builtin: false, editable: true, hidden: hidden.has(id) });
        }
        return includeHidden ? list : list.filter(p => !p.hidden);
    }

    setProfileHidden(id, hiddenFlag) {
        const set = this.getHiddenProfiles();
        if (hiddenFlag) set.add(id); else set.delete(id);
        this.config.set('ui', { hiddenProfiles: Array.from(set) });
        this.broadcastProfileList();
    }

    // ------------------------------------------------------------------
    // HTTP API
    // ------------------------------------------------------------------

    setupExpress() {
        // Host precisa ser um nome/IP desta máquina: fecha DNS rebinding (um site de fora apontando o próprio
        // domínio para 127.0.0.1 passaria pela checagem de Origin abaixo, porque Origin e Host seriam iguais)
        this.app.use((req, res, next) => {
            if (this.hostAllowlist.isAllowed(req.headers.host)) return next();
            res.status(421).json({ success: false, error: 'Host não reconhecido' });
        });

        // Papel de quem chama: este PC (loopback) tem tudo; a rede precisa de token emparelhado por PIN
        this.app.use((req, res, next) => {
            const who = auth.classifyRequest(req, this.devices);
            req.matdeck = who;
            if (who.role === 'trusted') return next();
            if (manageAccess.managerAllowed(who, req.method, req.path)) return next(); // aparelho com a permissão `gerenciar`: lista explícita
            const p = MatDeckServer.guardPath(req.path);
            const isRead = req.method === 'GET' || req.method === 'HEAD';
            if (p === '/manage' || p.startsWith('/manage.') || p.startsWith('/manage/')) return MatDeckServer.sendManagerBlocked(res);
            if (isRead && !p.startsWith('/api/') && !p.startsWith('/media/') && !p.startsWith('/elgato/')) return next(); // deck e assets
            if (req.method === 'POST' && PAIR_POST_PATHS.has(p)) return next();
            if (p === '/api/session') return next();
            if (who.role === 'guest') return res.status(401).json({ success: false, error: 'Dispositivo não emparelhado', pairing: true });
            if (isRead && DEVICE_GET_PATHS.some(re => re.test(p))) return next();
            res.status(403).json({ success: false, error: 'Disponível só no computador onde o MatDeck está rodando' });
        });

        // Páginas de outros sites não podem disparar teclas, instalar plugins ou derrubar o servidor:
        // requisições com Origin precisam vir da própria origem do servidor (sem Origin = app nativo, curl, bandeja)
        this.app.use((req, res, next) => {
            if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
            if (!MatDeckServer.originAllowed(req.headers.origin, req.headers.host)) {
                return res.status(403).json({ success: false, error: 'Origem não permitida' });
            }
            next();
        });
        this.app.use(express.json({ limit: '10mb' }));

        // Impressão digital dos arquivos do deck/gerenciador: entra na URL dos assets (?v=) e numa meta tag;
        // um deck conectado com outra impressão recebe "reload" (o tablet não precisa limpar cache à mão)
        this.assetBuild = MatDeckServer.computeAssetBuild();
        const webDir = path.join(__dirname, '../web');
        const servePage = (file) => (req, res) => {
            try {
                const html = fs.readFileSync(path.join(webDir, file), 'utf8')
                    .replace(/\?v=[\w.-]+/g, `?v=${this.assetBuild}`)
                    .replace('<meta charset="UTF-8">', `<meta charset="UTF-8">\n    <meta name="matdeck-build" content="${this.assetBuild}">\n    <meta name="matdeck-version" content="${VERSION}">`);
                res.set('Cache-Control', 'no-cache');
                res.type('html').send(html);
            } catch (e) {
                res.sendFile(path.join(webDir, file));
            }
        };
        this.app.get(['/', '/index.html'], servePage('index.html'));
        this.app.get(['/manage', '/manage.html'], servePage('manage.html'));

        // Sem cache "cego" no navegador do tablet: revalida a cada carga (ETag), para pegar app.js/style.css novos
        this.app.get('/favicon.ico', (req, res) => res.sendFile(path.join(webDir, 'icon-192.png')));
        this.app.use(express.static(webDir, { index: false, etag: true, lastModified: true, maxAge: 0, setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));
        this.app.use('/media', express.static(this.mediaDir, { index: false, fallthrough: false, maxAge: '365d', immutable: true }));
        this.app.get('/api/actions', async (req, res) => {
            let apps = [];
            try { apps = await this.appLauncher.list(); } catch (e) { /* catálogo segue sem apps */ }
            res.json(buildActionCatalog({
                profileList: this.getProfileList(true),
                audioApps: this.audioMixer.getAll(),
                apps,
                plugins: this.installedPlugins
            }));
        });

        // Spotify (MPRIS): estado, capa da faixa e resolução de links de playlist (oEmbed)
        this.app.get('/api/spotify/status', (req, res) => res.json(this.spotify.snapshot()));
        this.app.get('/api/spotify/art/:id', (req, res) => {
            const art = this.spotify.artOf(String(req.params.id || ''));
            if (!art) return res.status(404).end();
            res.set('Content-Type', art.mime);
            res.set('X-Content-Type-Options', 'nosniff');
            res.set('Cache-Control', 'public, max-age=86400, immutable');
            res.send(art.buffer);
        });
        this.app.get('/api/spotify/resolve', async (req, res) => {
            const info = await this.spotify.resolve(req.query.url || req.query.uri || '');
            if (!info) return res.status(400).json({ success: false, error: 'Link do Spotify não reconhecido. Use um link de open.spotify.com ou um URI spotify:...' });
            res.json({ success: true, ...info });
        });

        // Players de mídia do sistema (MPRIS: navegador, VLC...): estado e capa
        this.app.get('/api/media/status', (req, res) => res.json(this.mediaPlayers.snapshot()));
        this.app.get('/api/media/art/:id', (req, res) => {
            const art = this.mediaPlayers.artOf(String(req.params.id || ''));
            if (!art) return res.status(404).end();
            res.set('Content-Type', art.mime);
            res.set('X-Content-Type-Options', 'nosniff');
            res.set('Cache-Control', 'public, max-age=86400, immutable');
            res.send(art.buffer);
        });

        // Consumo de IA (Claude Code / Codex CLI)
        this.app.get('/api/ai', (req, res) => res.json(this.aiUsage.state()));
        this.app.post('/api/ai/refresh', (req, res) => { this.aiUsage.refreshNow(); res.json({ success: true }); });

        // Data (assistente de voz): estado atual visto pelo coletor
        this.app.get('/api/data', (req, res) => res.json(this.dataAssistant.snapshot()));

        // Claude Code (terminais): estado visto pelo coletor; refresh (o hook avisa por aqui) só da própria máquina
        this.app.get('/api/claude', (req, res) => res.json(this.claudeSessions.snapshot()));
        // Mascote do resumo (GIF por estado, lido da pasta configurada; o tablet também pode buscar)
        this.app.get('/api/claude/mascot/:state.gif', async (req, res) => {
            const buffer = await this.claudeSessions.readMascot(String(req.params.state || ''));
            if (!buffer) return res.status(404).end();
            res.set('Content-Type', 'image/gif');
            res.set('X-Content-Type-Options', 'nosniff');
            res.set('Cache-Control', 'public, max-age=86400, immutable');
            res.send(buffer);
        });
        // Iniciar com o PC: a fonte da verdade é o .desktop de autostart (plataforma); POST só do próprio PC
        this.app.get('/api/autostart', async (req, res) => {
            try { res.json(await this.platform.autostart.status()); } catch (e) { res.status(500).json({ supported: true, enabled: false, error: e.message }); }
        });
        this.app.post('/api/autostart', async (req, res) => {
            const ip = (req.socket.remoteAddress || '').replace('::ffff:', '');
            if (!['127.0.0.1', '::1', 'localhost'].includes(ip)) return res.status(403).json({ success: false, error: 'Só a partir desta máquina' });
            if (!this.platform.autostart.supported) return res.status(400).json({ success: false, error: 'Não suportado no macOS: o instalador cria o LaunchAgent do servidor.' });
            const enabled = !!(req.body && req.body.enabled);
            try {
                if (enabled) await this.platform.autostart.enable(); else await this.platform.autostart.disable();
                console.log(`[MatDeck] Iniciar com o PC ${enabled ? 'ligado' : 'desligado'} (${this.platform.autostart.file})`);
                res.json({ success: true, ...(await this.platform.autostart.status()) });
            } catch (e) {
                res.status(500).json({ success: false, error: e.message });
            }
        });

        this.app.post('/api/claude/refresh', (req, res) => {
            const ip = (req.socket.remoteAddress || '').replace('::ffff:', '');
            if (!['127.0.0.1', '::1', 'localhost'].includes(ip)) return res.status(403).json({ error: 'Só a partir desta máquina' });
            this.claudeSessions.refreshNow().catch(() => {});
            res.json({ success: true });
        });

        // Ventoinhas (CoolerControl)
        this.app.get('/api/fans', (req, res) => res.json(this.fanControl.state()));
        this.app.post('/api/fans', (req, res) => {
            const { percent } = req.body || {};
            if (typeof percent !== 'number') return res.status(400).json({ success: false, error: 'percent numérico obrigatório' });
            this.fanControl.setAll(percent);
            res.json({ success: true, ...this.fanControl.state() });
        });
        this.app.post('/api/fans/auto', async (req, res) => {
            try {
                const ok = await this.fanControl.setAuto();
                res.json({ success: ok, ...this.fanControl.state() });
            } catch (e) {
                res.status(502).json({ success: false, error: e.message, ...this.fanControl.state() });
            }
        });

        // Aplicativos instalados (.desktop) para teclas "abrir aplicativo"
        this.app.get('/api/apps', async (req, res) => {
            try { res.json({ apps: await this.appLauncher.list(req.query.refresh === '1') }); } catch (e) { res.status(500).json({ error: e.message }); }
        });
        this.app.post('/api/apps/refresh', async (req, res) => {
            try { res.json({ success: true, apps: await this.appLauncher.list(true) }); } catch (e) { res.status(500).json({ error: e.message }); }
        });
        // No macOS iconOf/iconDataUrl são assíncronos (ícone pedido ao helper na primeira vez); await é inócuo no Linux
        this.app.get('/api/apps/:id/icon', async (req, res) => {
            const icon = await this.appLauncher.iconOf(req.params.id);
            if (!icon) return res.status(404).end();
            res.set('Content-Type', icon.mime);
            res.set('Cache-Control', 'public, max-age=3600');
            res.send(icon.buffer);
        });
        this.app.get('/api/apps/:id/icon.json', async (req, res) => {
            const dataUrl = await this.appLauncher.iconDataUrl(req.params.id);
            if (!dataUrl) return res.status(404).json({ error: 'Sem ícone' });
            res.json({ icon: dataUrl });
        });

        this.app.get('/api/hardware', (req, res) => res.json(this.hardwareMonitor.currentStats));
        this.app.get('/api/audio', (req, res) => res.json(this.audioMixer.getAll()));
        this.app.get('/api/icons', (req, res) => res.json(icons));

        // Presets
        this.app.get('/api/presets', (req, res) => res.json(this.presetManager.getAll()));

        this.app.get('/api/presets/:id', (req, res) => {
            const preset = this.presetManager.get(req.params.id);
            if (preset) res.json(preset);
            else res.status(404).json({ error: 'Preset não encontrado' });
        });

        this.app.post('/api/presets/:id', (req, res) => {
            if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ success: false, error: 'Corpo precisa ser um objeto JSON com o preset' });
            const result = this.presetManager.savePreset(req.params.id, req.body);
            // baseRev velho: outro gerenciador gravou antes; nada foi gravado e o documento atual vai junto. Sem preset (excluído
            // ou layout padrão restaurado em outro lugar), o documento atual é o embutido (ou só o id), com o rev da exclusão
            if (result.conflict) {
                const id = req.params.id;
                const preset = result.preset || { ...(this.profiles.has(id) ? this.profiles.get(id).getDefinition() : { id }), rev: result.rev };
                return res.status(409).json({ success: false, conflict: true, error: result.error, preset });
            }
            if (!result.ok) return res.status(400).json({ success: false, error: result.error });
            if (this.currentProfileId === req.params.id) this.switchProfile(req.params.id);
            res.json({ success: true, preset: result.preset });
        });

        this.app.delete('/api/presets/:id', (req, res) => {
            const id = req.params.id;
            const result = this.presetManager.deletePreset(id);
            if (!result.ok) return res.status(400).json({ success: false, error: result.error });
            // Embutido sobrescrito: excluir = voltar ao layout padrão (o perfil continua existindo)
            const restored = this.profiles.has(id);
            if (this.currentProfileId === id) this.switchProfile(restored ? id : 'default');
            if (restored) this.broadcastProfileList();
            res.json({ success: true, restored });
        });

        this.app.post('/api/presets/:id/apply', (req, res) => {
            if (!this.switchProfile(req.params.id)) {
                return res.status(404).json({ success: false, error: 'Perfil não encontrado' });
            }
            res.json({ success: true, profile: this.currentProfileId });
        });

        // Faces da V2 (Mesa, Tocando, Sistema): documentos crus (sem decoração), mesma forma e mesmo 409 dos presets. Face nunca
        // vira perfil ativo: gravar ou restaurar não chama switchProfile (quem vê a face recebe pelo protocolo)
        const faceDoc = (id) => ({ ...this.faceManager.resolve(id), overridden: this.faceManager.isOverridden(id) });
        this.app.get('/api/faces', (req, res) => {
            const result = {};
            for (const id of FACE_IDS) result[id] = faceDoc(id);
            res.json(result);
        });

        this.app.get('/api/faces/:id', (req, res) => {
            if (!FACE_IDS.includes(req.params.id)) return res.status(404).json({ error: 'Face não encontrada' });
            res.json(faceDoc(req.params.id));
        });

        this.app.post('/api/faces/:id', (req, res) => {
            if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.status(400).json({ success: false, error: 'Corpo precisa ser um objeto JSON com a face' });
            const result = this.faceManager.savePreset(req.params.id, req.body);
            if (result.notFound) return res.status(404).json({ success: false, error: result.error });
            if (result.conflict) return res.status(409).json({ success: false, conflict: true, error: result.error, preset: result.preset });
            if (!result.ok) return res.status(400).json({ success: false, error: result.error });
            res.json({ success: true, preset: result.preset });
        });

        this.app.delete('/api/faces/:id', (req, res) => {
            const result = this.faceManager.restoreDefault(req.params.id);
            if (result.notFound) return res.status(404).json({ success: false, error: result.error });
            if (!result.ok) return res.status(400).json({ success: false, error: result.error });
            res.json({ success: true, restored: true, preset: result.preset });
        });

        // Perfis (embutidos + presets)
        this.app.get('/api/profiles', (req, res) => {
            const result = {};
            const hidden = this.getHiddenProfiles();
            const removed = this.getRemovedProfiles();
            for (const [id, prof] of this.profiles.entries()) {
                if (removed.has(id)) continue;
                const def = this.isOverridden(id) ? this.presetManager.get(id) : prof.getDefinition();
                result[id] = { ...def, builtin: true, editable: OVERRIDABLE_PROFILE_IDS.includes(id), overridden: this.isOverridden(id), hidden: hidden.has(id) };
                // Layout padrão restaurado: o rev segue o da exclusão, para o gerenciador que restaurou gravar com o rev atual
                const deletedRev = this.isOverridden(id) ? 0 : this.presetManager.revOf(id);
                if (deletedRev > 0) result[id].rev = deletedRev;
            }
            for (const [id, preset] of Object.entries(this.presetManager.getAll())) {
                if (!result[id]) result[id] = { ...preset, builtin: false, editable: true, hidden: hidden.has(id) };
            }
            res.json(result);
        });

        // Abas embutidas excluídas (restauráveis)
        this.app.get('/api/profiles/removed', (req, res) => {
            res.json({ profiles: this.listRemovedProfiles() });
        });

        this.app.post('/api/profiles/restore-all', (req, res) => {
            this.config.set('ui', { removedProfiles: [] });
            this.broadcastProfileList();
            res.json({ success: true });
        });

        this.app.post('/api/profiles/:id/restore', (req, res) => {
            const id = req.params.id;
            if (!this.profiles.has(id)) return res.status(404).json({ success: false, error: 'Perfil embutido não encontrado' });
            this.setProfileRemoved(id, false);
            res.json({ success: true, id });
        });

        // Excluir aba embutida: some do tablet e do gerenciador; o layout personalizado (se houver) é descartado
        this.app.delete('/api/profiles/:id', (req, res) => {
            const id = req.params.id;
            if (!this.profiles.has(id)) return res.status(404).json({ success: false, error: 'Perfil embutido não encontrado (perfis seus usam /api/presets)' });
            if (id === 'default') return res.status(400).json({ success: false, error: 'O perfil Principal não pode ser excluído' });
            if (this.isOverridden(id)) this.presetManager.deletePreset(id);
            this.setProfileRemoved(id, true);
            res.json({ success: true, id });
        });

        this.app.get('/api/profiles/list', (req, res) => {
            const all = req.query.all === '1' || req.query.all === 'true';
            res.json({ profiles: this.getProfileList(all), current: this.currentProfileId });
        });

        // Visibilidade do perfil no tablet (abas, ciclo e auto-perfil)
        this.app.post('/api/profiles/:id/visibility', (req, res) => {
            const id = req.params.id;
            if (faceIdOf(id) || !this.getProfileDefinition(id)) return res.status(404).json({ success: false, error: 'Perfil não encontrado' });
            const hidden = !!(req.body && req.body.hidden);
            if (hidden && id === 'default') return res.status(400).json({ success: false, error: 'O perfil Principal não pode ser ocultado' });
            this.setProfileHidden(id, hidden);
            res.json({ success: true, id, hidden });
        });

        this.app.post('/api/profile/switch', (req, res) => {
            const { profile } = req.body || {};
            if (!this.switchProfile(profile)) {
                return res.status(404).json({ success: false, error: 'Perfil não encontrado' });
            }
            res.json({ success: true, profile: this.currentProfileId });
        });

        this.app.get('/api/autodetect', (req, res) => {
            const body = { enabled: this.autoDetectEnabled, apps: this.listAutoDetectApps() };
            if (MatDeckServer.isTrusted(req)) body.lastDetectedWindow = this.windowDetector.lastDetected; // o título da janela em foco é só do PC
            res.json(body);
        });

        this.app.post('/api/autodetect', (req, res) => {
            const { enabled } = req.body || {};
            this.setAutoDetect(enabled !== undefined ? enabled : !this.autoDetectEnabled);
            res.json({ success: true, enabled: this.autoDetectEnabled });
        });

        // Notificação manual (teste do banner no tablet/painel)
        this.app.post('/api/notify', (req, res) => {
            const n = this.notify(req.body || {});
            if (!n) return res.status(400).json({ success: false, error: 'Informe title ou text' });
            res.json({ success: true, notification: n });
        });

        // Configurações
        // Quem não é o PC (aparelho com `gerenciar`) lê sem segredos, caminhos nem endereços (manageAccess.CONFIG_PC_ONLY)
        this.app.get('/api/config', (req, res) => res.json(MatDeckServer.isTrusted(req) ? this.config.all() : manageAccess.configForDevice(this.config.all())));

        // Discord: abre a janela de autorização do aplicativo (Ajustes > Discord > Autorizar)
        this.app.post('/api/discord/authorize', async (req, res) => {
            try {
                await this.discordRpc.authorizeNow();
                res.json({ success: true, status: this.discordRpc.getStatus() });
            } catch (e) {
                res.status(400).json({ success: false, error: e.message });
            }
        });

        this.app.post('/api/config', (req, res) => {
            if (!req.body || typeof req.body !== 'object') {
                return res.status(400).json({ success: false, error: 'Corpo inválido' });
            }
            const trusted = MatDeckServer.isTrusted(req);
            if (!trusted) {
                // Aparelho com `gerenciar` não grava segredo, caminho nem endereço: recusa o corpo inteiro, sem gravar o resto
                const forbidden = manageAccess.forbiddenConfigPaths(req.body);
                if (forbidden.length) return res.status(403).json({ success: false, error: 'Estes ajustes só mudam no computador onde o MatDeck está rodando', forbidden });
            }
            const updated = this.config.update(req.body);
            res.json({ success: true, config: trusted ? updated : manageAccess.configForDevice(updated) });
        });

        // Imagem/GIF própria para uma tecla: corpo binário, grava em media/<hash>.<ext> e devolve a URL
        this.app.post('/api/media', express.raw({ type: () => true, limit: '20mb' }), (req, res) => {
            try {
                if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ success: false, error: 'Envie a imagem no corpo da requisição' });
                const ext = MatDeckServer.imageExtension(req.body);
                if (!ext) return res.status(400).json({ success: false, error: 'Formato não reconhecido: use GIF, PNG, JPEG ou WebP' });
                const name = `${crypto.createHash('sha1').update(req.body).digest('hex').slice(0, 16)}.${ext}`;
                fs.mkdirSync(this.mediaDir, { recursive: true });
                const file = path.join(this.mediaDir, name);
                if (!fs.existsSync(file)) fs.writeFileSync(file, req.body);
                res.json({ success: true, url: `/media/${name}`, bytes: req.body.length });
            } catch (e) {
                res.status(500).json({ success: false, error: e.message });
            }
        });

        // Plugins do Stream Deck (Elgato)
        this.app.get('/api/plugins', (req, res) => res.json({ plugins: this.elgatoBridge.list(), dir: this.pluginLoader.pluginsDir, node: process.version }));
        this.app.post('/api/plugins/reload', (req, res) => {
            this.reloadPlugins();
            res.json({ success: true, count: this.installedPlugins.length });
        });
        this.app.post('/api/plugins/install', express.raw({ type: ['application/octet-stream', 'application/zip', 'application/x-zip-compressed'], limit: '300mb' }), (req, res) => {
            try {
                if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ success: false, error: 'Envie o arquivo .streamDeckPlugin no corpo da requisição' });
                const meta = this.pluginLoader.installFromBuffer(req.body, decodeURIComponent(req.get('X-File-Name') || 'upload'));
                this.reloadPlugins();
                res.json({ success: true, plugin: { uuid: meta.uuid, name: meta.name, version: meta.version, supported: meta.supported, reason: meta.reason } });
            } catch (e) {
                res.status(400).json({ success: false, error: e.message });
            }
        });
        this.app.post('/api/plugins/install-url', async (req, res) => {
            try {
                const meta = await this.pluginLoader.installFromUrl(req.body && req.body.url);
                this.reloadPlugins();
                res.json({ success: true, plugin: { uuid: meta.uuid, name: meta.name, version: meta.version, supported: meta.supported, reason: meta.reason } });
            } catch (e) {
                res.status(400).json({ success: false, error: e.message });
            }
        });
        this.app.delete('/api/plugins/:uuid', (req, res) => {
            const ok = this.pluginLoader.remove(req.params.uuid);
            if (!ok) return res.status(404).json({ success: false, error: 'Plugin não encontrado' });
            this.reloadPlugins();
            res.json({ success: true });
        });
        this.app.post('/api/plugins/:uuid/restart', (req, res) => {
            if (!this.elgatoBridge.restart(req.params.uuid)) return res.status(404).json({ success: false, error: 'Plugin não encontrado' });
            res.json({ success: true });
        });
        this.app.get('/api/plugins/:uuid/log', (req, res) => {
            const log = this.elgatoBridge.logOf(req.params.uuid);
            if (!log) return res.status(404).json({ error: 'Plugin não encontrado' });
            res.json({ log });
        });
        // Property Inspector de uma tecla: dados para o gerenciador chamar connectElgatoStreamDeckSocket
        this.app.get('/api/plugins/pi', (req, res) => {
            const profileId = String(req.query.profile || '');
            const keyIndex = parseInt(req.query.index, 10);
            if (!profileId || Number.isNaN(keyIndex)) return res.status(400).json({ error: 'profile e index são obrigatórios' });
            this.syncPluginInstances();
            res.json(this.elgatoBridge.preparePropertyInspector(profileId, keyIndex));
        });
        // Arquivos do plugin (páginas do Property Inspector, imagens)
        this.app.get('/elgato/plugins/:uuid/*', (req, res) => {
            const dir = this.pluginLoader.dirOf(req.params.uuid);
            if (!dir) return res.status(404).end();
            const file = path.resolve(dir, req.params[0] || '');
            if (!file.startsWith(path.resolve(dir) + path.sep)) return res.status(403).end();
            res.sendFile(file, (err) => { if (err && !res.headersSent) res.status(404).end(); });
        });

        // Encerramento pedido pelo ícone da bandeja (só aceita chamadas da própria máquina)
        this.app.post('/api/shutdown', (req, res) => {
            const ip = (req.socket.remoteAddress || '').replace('::ffff:', '');
            if (!['127.0.0.1', '::1', 'localhost'].includes(ip)) return res.status(403).json({ error: 'Só a partir desta máquina' });
            res.json({ success: true });
            setTimeout(() => process.kill(process.pid, 'SIGTERM'), 100);
        });
        // Reiniciar pela bandeja: encerra igual ao shutdown, mas sai com RESTART_EXIT_CODE; o lançador
        // (start-server.sh, flatpak/matdeck.sh) vê esse código e sobe o servidor de novo
        this.app.post('/api/restart', (req, res) => {
            const ip = (req.socket.remoteAddress || '').replace('::ffff:', '');
            if (!['127.0.0.1', '::1', 'localhost'].includes(ip)) return res.status(403).json({ error: 'Só a partir desta máquina' });
            res.json({ success: true });
            console.log('[MatDeck] Reiniciando a pedido da bandeja...');
            process.exitCode = MatDeckServer.RESTART_EXIT_CODE;
            setTimeout(() => process.kill(process.pid, 'SIGTERM'), 100);
        });

        // Diagnóstico remoto: POST pede o layout a todos os decks; GET devolve o último de cada IP
        this.app.post('/api/debug/layout', (req, res) => {
            this.broadcast({ event: 'layoutDump' });
            res.json({ success: true, clients: this.clients.size });
        });
        this.app.get('/api/debug/layout', (req, res) => res.json(this.layoutDumps || {}));

        // Acesso: papel de quem chama, emparelhamento por PIN e dispositivos lembrados
        this.app.get('/api/session', (req, res) => {
            const who = req.matdeck;
            // `gerenciar`: o PC sempre pode; um aparelho, só com o interruptor ligado no PC (devices.json)
            res.json({
                role: who.role,
                trusted: who.role === 'trusted',
                gerenciar: who.role === 'trusted' || !!(who.device && who.device.gerenciar === true),
                device: who.device ? { id: who.device.id, name: who.device.name } : null
            });
        });
        this.app.post('/api/pair/start', (req, res) => {
            const who = req.matdeck;
            if (who.role !== 'guest') return res.status(400).json({ success: false, error: who.role === 'trusted' ? 'Este computador já tem acesso total; o PIN é só para outros dispositivos.' : 'Este dispositivo já está emparelhado.' });
            const body = req.body || {};
            const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 60) : auth.describeClient(req.headers['user-agent']);
            const r = this.pairing.start({ ip: who.ip, name });
            if (!r.ok) return res.status(r.status).json({ success: false, error: r.error, retryAfterMs: r.retryAfterMs });
            console.log(`[Auth] ${name} (${who.ip}) pediu para conectar; PIN exibido no gerenciador`);
            res.json({ success: true, id: r.session.id, expiresAt: r.session.expiresAt, ttlMs: r.session.ttlMs });
        });
        this.app.post('/api/pair/verify', (req, res) => {
            const who = req.matdeck;
            if (who.role !== 'guest') return res.status(400).json({ success: false, error: 'Este dispositivo não precisa de PIN.' });
            const body = req.body || {};
            const r = this.pairing.verify({ id: body.id, pin: body.pin === undefined || body.pin === null ? '' : String(body.pin), ip: who.ip });
            if (!r.ok) return res.status(r.status).json({ success: false, error: r.error, attemptsLeft: r.attemptsLeft, retryAfterMs: r.retryAfterMs });
            res.set('Set-Cookie', auth.deviceCookie(r.token));
            console.log(`[Auth] Dispositivo emparelhado: ${r.device.name} (${who.ip})`);
            res.json({ success: true, token: r.token, device: r.device });
        });
        this.app.get('/api/pair/pending', (req, res) => res.json({ pending: this.pairing.pending() }));
        this.app.delete('/api/pair/:id', (req, res) => {
            // "Recusar" no gerenciador: cancela e deixa o IP em espera por 10 minutos
            if (!this.pairing.cancel(req.params.id, { punish: true })) return res.status(404).json({ success: false, error: 'Pedido não encontrado' });
            res.json({ success: true });
        });
        this.app.get('/api/devices', (req, res) => res.json({ devices: this.listDevices() }));
        // Renomear e dar ou tirar a permissão de gerenciar: só no PC (a guarda já barra a rede; esta é a segunda camada)
        this.app.post('/api/devices/:id', (req, res) => {
            if (!req.matdeck || req.matdeck.role !== 'trusted') return res.status(403).json({ success: false, error: 'Disponível só no computador onde o MatDeck está rodando' });
            const body = req.body;
            const isObject = !!body && typeof body === 'object' && !Array.isArray(body);
            if (!isObject || (typeof body.name !== 'string' && typeof body.gerenciar !== 'boolean')) {
                return res.status(400).json({ success: false, error: 'Informe name (texto) e/ou gerenciar (verdadeiro ou falso)' });
            }
            const wasManager = this.devices.canManage(req.params.id);
            const device = this.devices.update(req.params.id, { name: body.name, gerenciar: body.gerenciar });
            if (!device) return res.status(404).json({ success: false, error: 'Dispositivo não encontrado' });
            if (wasManager && !device.gerenciar) {
                // Só o gerenciador daquele aparelho cai; o deck dele segue aberto
                for (const ws of this.clients) {
                    if (ws._deviceId === device.id && ws._isManager) { try { ws.close(4403, 'Permissão de gerenciar removida'); } catch (e) { /* já fechado */ } }
                }
            }
            if (typeof body.gerenciar === 'boolean') console.log(`[Auth] ${device.name}: permissão de gerenciar ${device.gerenciar ? 'concedida' : 'removida'}`);
            res.json({ success: true, device });
        });
        this.app.delete('/api/devices/:id', (req, res) => {
            const dev = this.devices.get(req.params.id);
            if (!dev || !this.devices.remove(dev.id)) return res.status(404).json({ success: false, error: 'Dispositivo não encontrado' });
            for (const ws of this.clients) {
                if (ws._deviceId === dev.id) { try { ws.close(4401, 'Acesso removido'); } catch (e) {} }
            }
            console.log(`[Auth] Dispositivo removido: ${dev.name} (${dev.ip})`);
            res.json({ success: true });
        });

        this.app.get('/api/status', (req, res) => {
            const body = {
                version: VERSION,
                platform: this.platform.name,
                startedAt: this.startedAt,
                ip: this.getLocalIp(),
                port: HTTP_PORT,
                profile: this.currentProfileId,
                autoDetect: this.autoDetectEnabled,
                clientsConnected: this.clients.size,
                hardware: this.hardwareMonitor.currentStats,
                capabilities: this.getCapabilities(),
                integrations: this.getIntegrationsStatus(),
                tray: this.platform.tray && typeof this.platform.tray.status === 'function' ? this.platform.tray.status() : null
            };
            if (MatDeckServer.isTrusted(req)) body.lastDetectedWindow = this.windowDetector.lastDetected; // o título da janela em foco é só do PC
            res.json(body);
        });

        // Erros de parse/limite do express.json e exceções nas rotas: resposta JSON, sem página HTML com stack
        this.app.use((err, req, res, next) => {
            if (res.headersSent) return next(err);
            const status = err.status || err.statusCode || 500;
            const error = err.type === 'entity.parse.failed' ? 'JSON inválido' : (err.type === 'entity.too.large' ? 'Corpo grande demais' : (status >= 500 ? 'Erro interno' : err.message));
            if (status >= 500) console.error('[HTTP] Erro na rota', req.method, req.path, err.message);
            res.status(status).json({ success: false, error });
        });
    }

    // ------------------------------------------------------------------
    // WebSocket (tablet + painel web)
    // ------------------------------------------------------------------

    setupWebSockets() {
        this.wss.on('connection', (ws, req) => {
            ws.isAlive = true;
            ws.on('pong', () => { ws.isAlive = true; });

            this.clients.add(ws);
            this.keyUpdates.reset(); // o cliente novo recebe o perfil inteiro; as próximas atualizações vão para todos
            this.platform.tray.update({ clients: this.clients.size });
            const clientIp = req.socket.remoteAddress;
            ws._clientIp = clientIp; // usado pelo diagnóstico remoto de layout
            const who = req.matdeckAuth || auth.classifyRequest(req, this.devices);
            ws._role = who.role;
            ws._deviceId = who.device ? who.device.id : null;
            if (ws._deviceId) this.devices.touch(ws._deviceId, who.ip);
            console.log(`[WebSocket] Cliente conectado (${clientIp}, ${who.device ? who.device.name : who.role}). Total: ${this.clients.size} | ${(req.headers['user-agent'] || '?').slice(0, 160)}`);
            this.updateDemand();

            this.send(ws, { event: 'profileList', profiles: this.getProfileList(), current: this.currentProfileId });
            this.sendProfileToClient(ws, this.currentProfileId);
            this.send(ws, { event: 'hardwareStats', stats: this.hardwareMonitor.currentStats });
            this.send(ws, { event: 'autoDetectStatus', active: this.autoDetectEnabled });

            ws.on('message', (message) => {
                try {
                    const data = JSON.parse(message);
                    this.handleClientMessage(ws, data);
                } catch (e) {
                    console.error('[WebSocket] Erro ao interpretar JSON do cliente:', e.message);
                }
            });

            ws.on('error', (err) => console.warn('[WebSocket] Erro no cliente:', err.message));

            ws.on('close', () => {
                this.clients.delete(ws);
                this.platform.tray.update({ clients: this.clients.size });
                console.log(`[WebSocket] Cliente desconectado. Restantes: ${this.clients.size}`);
                if (ws._deviceId && this.devices.get(ws._deviceId)) this.devices.touch(ws._deviceId);
                if (!this.clients.size) this.releaseHeldKeys();
                this.updateDemand();
            });
        });

        // Heartbeat: detecta tablets que sumiram da rede sem fechar o socket
        this.heartbeatTimer = setInterval(() => {
            for (const ws of this.wss.clients) {
                if (ws.isAlive === false) {
                    console.log('[WebSocket] Cliente sem resposta ao ping. Encerrando conexão.');
                    ws.terminate();
                    continue;
                }
                ws.isAlive = false;
                try { ws.ping(); } catch (e) {}
            }
        }, WS_HEARTBEAT_MS);
    }

    /**
     * Modo econômico: sem nenhum cliente conectado ninguém vê telemetria, ventoinhas ou Spotify, então os
     * coletores passam a conferir só de vez em quando (e o nvidia-smi contínuo é encerrado). O primeiro
     * cliente que conecta volta tudo para tempo real na hora.
     */
    updateDemand() {
        const viewers = this.clients.size > 0;
        if (viewers === this.hasViewers) return;
        this.hasViewers = viewers;
        for (const m of [this.hardwareMonitor, this.fanControl, this.spotify, this.mediaPlayers, this.claudeSessions]) {
            if (m && typeof m.setActive === 'function') { try { m.setActive(viewers); } catch (e) { console.warn('[MatDeck] Falha ao mudar o modo de coleta:', e.message); } }
        }
        console.log(`[MatDeck] ${viewers ? 'Cliente conectado: coleta em tempo real' : 'Sem clientes: coleta em modo econômico'}`);
    }

    send(ws, obj) {
        if (ws && ws.readyState === 1) {
            try { ws.send(JSON.stringify(obj)); } catch (e) {}
        }
    }

    broadcast(obj) {
        const msg = JSON.stringify(obj);
        for (const client of this.clients) {
            if (client.readyState === 1) {
                try { client.send(msg); } catch (e) {}
            }
        }
    }

    /** Só para clientes deste PC (gerenciador): PINs e lista de dispositivos nunca vão para a rede. */
    broadcastTrusted(obj) {
        const msg = JSON.stringify(obj);
        for (const client of this.clients) {
            if (client._role === 'trusted' && client.readyState === 1) {
                try { client.send(msg); } catch (e) {}
            }
        }
    }

    /**
     * O que o gerenciador mostra e que não é segredo (a lista de aparelhos): vai ao PC e ao gerenciador de um aparelho
     * com a permissão `gerenciar`, lida do registro a cada envio. O `pairing` (PINs) fica só no broadcastTrusted.
     */
    broadcastManagers(obj) {
        const msg = JSON.stringify(obj);
        for (const client of this.clients) {
            if (client.readyState !== 1) continue;
            if (client._role === 'trusted' || (client._isManager && this.devices.canManage(client._deviceId))) {
                try { client.send(msg); } catch (e) {}
            }
        }
    }

    /** Aparelhos emparelhados, com `online` e o que o deck aberto neles anunciou no clientHello (`live`, ou null). */
    listDevices() {
        const online = new Set();
        for (const ws of this.clients) if (ws._deviceId) online.add(ws._deviceId);
        const live = liveDevices(this.clients);
        return this.devices.list().map(d => ({ ...d, online: online.has(d.id), live: Object.prototype.hasOwnProperty.call(live, d.id) ? live[d.id] : null }));
    }

    setupPairing() {
        this.pairing.on('change', () => this.broadcastTrusted({ event: 'pairing', pending: this.pairing.pending() }));
        this.devices.on('change', () => this.broadcastManagers({ event: 'devices', devices: this.listDevices() }));
        // PINs vencidos somem do gerenciador mesmo sem ninguém chamar a API
        this.pairingTimer = setInterval(() => this.pairing.purge(), 10000);
    }

    /**
     * O caminho como a guarda o compara. O Express casa as rotas sem diferenciar maiúsculas (`/API/config` chega em `/api/config`) e o
     * `express.static` decodifica o que recebe (`/manage%2ejs` abre o `manage.js`), então a guarda olha o caminho decodificado e em minúsculas.
     */
    static guardPath(rawPath) {
        let p = String(rawPath);
        try { p = decodeURIComponent(p); } catch (e) { /* percentual malformado: fica como veio */ }
        return p.toLowerCase();
    }

    /** Chamada vinda do próprio PC (loopback). Sem papel, vale como de fora. */
    static isTrusted(req) {
        return !!req.matdeck && req.matdeck.role === 'trusted';
    }

    static sendManagerBlocked(res) {
        res.status(403).type('html').send(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MatDeck</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f1115;color:#e6e8ee;font:15px/1.5 system-ui,sans-serif}main{max-width:420px;padding:28px 32px;border:1px solid #2a2f3a;border-radius:12px;background:#171a21}h1{font-size:17px;margin:0 0 8px}p{margin:0;color:#aab1c0}code{color:#e6e8ee}</style></head>
<body><main><h1>Gerenciador só no computador</h1><p>O gerenciador do MatDeck abre apenas no computador onde ele está rodando. Nele, acesse <code>http://localhost:${HTTP_PORT}/manage</code>. Para abrir aqui, o dono pode liberar este aparelho em Aparelhos, no gerenciador do computador. Neste dispositivo use o deck, na página inicial.</p></main></body></html>`);
    }

    broadcastProfileList() {
        this.broadcast({ event: 'profileList', profiles: this.getProfileList(), current: this.currentProfileId });
    }

    handleClientMessage(ws, data) {
        if (!data || typeof data !== 'object') return;
        const event = data.event;

        if (event === 'layoutDump') {
            // Diagnóstico remoto de layout (navegadores sem console, como o iPad): guardado por IP, GET /api/debug/layout
            const ip = (ws._clientIp || '?').replace(/^::ffff:/, '');
            this.layoutDumps = this.layoutDumps || {};
            this.layoutDumps[ip] = { at: new Date().toISOString(), dump: data.dump };
            console.log(`[Deck] Diagnóstico de layout recebido de ${ip} (${JSON.stringify(data.dump || {}).length} bytes)`);
            return;
        }

        if (event === 'clientHello') {
            // O gerenciador não é deck: sem _isDeck (recarga periódica), sem _deck (live) e sem deckConfig. Se anunciar caps 'faces',
            // ganha um estado só dele (_manageView: caps e a página à mostra no canvas) para receber as faces e o updateKey da que
            // está no canvas. O hello seguinte não apaga a página já posta pelo pageVisible
            if (data.device === 'Manage') {
                ws._isManager = true;
                const caps = hasCap(sanitizeDeckHello(data), 'faces') ? ['faces'] : [];
                ws._manageView = { caps, pagina: ws._manageView ? ws._manageView.pagina : null };
                if (caps.length && !ws._facesSent) {
                    ws._facesSent = true;
                    for (const id of FACE_IDS) this.sendFace(ws, id);
                }
                return;
            }
            ws._isDeck = true;   // só os decks recebem a recarga periódica
            // O que o deck V2 anuncia (caps, palco, classe da tela, página à mostra), saneado; o V1 fica com o vazio.
            // Vale o último hello: o deck manda outro quando a classe da tela muda (rotação). Hello sem pagina (o do onopen,
            // o da rotação) não apaga a página que o servidor já tinha para o socket (pageVisible ou hello anterior)
            const faceBefore = this.visibleFaceOf(ws);
            const pageBefore = ws._deck ? ws._deck.pagina : null;
            ws._deck = sanitizeDeckHello(data);
            if (!ws._deck.pagina && pageBefore) ws._deck.pagina = pageBefore;
            console.log(`[Deck] Dispositivo: ${data.device} (${data.version}) [${data.width}x${data.height}]`);
            // Deck web desatualizado (JS/CSS antigos em cache): pede para recarregar a página. Quem manda a impressão
            // digital (build) é comparado só por ela; a versão vale apenas para cliente antigo, de antes do build.
            if (data.device === 'Web Client') {
                const stale = data.build ? data.build !== this.assetBuild : !!(data.version && data.version !== VERSION);
                if (stale) {
                    console.log(`[Deck] Deck web desatualizado (v${data.version}, build ${data.build || '?'}; servidor v${VERSION}, build ${this.assetBuild}): pedindo recarga`);
                    this.send(ws, { event: 'reload', version: `${VERSION}+${this.assetBuild}` });
                }
            }
            // Os ajustes do deck (config.ui) vão a quem desenha pelo motor (caps com 'layout'), a cada hello: o deck V1 e o
            // cliente Android não anunciam caps e nunca recebem
            if (wantsDeckConfig(ws._deck)) this.send(ws, this.deckConfigMessage());
            // Faces (caps com 'faces'): as três uma vez por socket, depois do deckConfig; nos hellos seguintes, só a face que
            // o pagina do hello pôs à mostra. O deck V1, o Android e o gerenciador não anunciam faces e não recebem
            if (hasCap(ws._deck, 'faces')) {
                if (!ws._facesSent) {
                    ws._facesSent = true;
                    for (const id of FACE_IDS) this.sendFace(ws, id);
                } else {
                    const faceNow = this.visibleFaceOf(ws);
                    if (faceNow && faceNow !== faceBefore) this.sendFace(ws, faceIdOf(faceNow));
                }
            }
            // O gerenciador mostra "ao vivo no aparelho" (sem gravar o devices.json, que o hello da rotação regravaria)
            if (ws._deviceId) this.broadcastManagers({ event: 'devices', devices: this.listDevices() });
        } else if (event === 'pageVisible') {
            // O deslize assentou (ou o canvas do gerenciador trocou de documento): a página à mostra decide para onde vai o
            // updateKey de face. Sem hello, página inválida ou face sem caps 'faces': ignorado
            const view = ws._deck || ws._manageView;   // o hello do deck, ou o estado do gerenciador (hello Manage com caps)
            if (!view) return;
            const page = sanitizePage(data);
            if (!page || (page.tipo === 'face' && !hasCap(view, 'faces'))) return;
            const cur = view.pagina;
            if (cur && cur.tipo === page.tipo && cur.id === page.id) return;
            view.pagina = page;
            if (page.tipo === 'face') this.sendFace(ws, page.id);
            // O gerenciador não é o aparelho: a página dele não muda o live nem a lista de aparelhos
            if (ws._deviceId && view === ws._deck) this.broadcastManagers({ event: 'devices', devices: this.listDevices() });
        } else if (event === 'switchProfile') {
            if (typeof data.profile === 'string') this.switchProfile(data.profile);
        } else if (event === 'setVolume') {
            if (typeof data.app === 'string') {
                // O deck e o APK pintam o fader (preenchimento e selo "N%") antes da resposta. Se o último updateKey
                // enviado não mostra esse valor, a resposta sai mesmo igual a ele: é ela que desfaz a pintura quando o
                // servidor não aceita o valor (abaixo do piso das ventoinhas) ou mostra outro selo (OFF)
                const value = Number(data.value);
                for (const pid of this.liveProfileIds()) {
                    const def = this.getProfileDefinition(pid);
                    for (const key of (def && def.keys) || []) {
                        if (key.actionId !== `vol_slider:${data.app}` && !(data.app === 'spotify' && key.actionId === 'spotify:mixer')) continue;
                        this.keyUpdates.clientPainted(pid, key.index, { sliderValue: value, badge: `${value}%` });
                    }
                }
            }
            if (data.app === 'fans') this.fanControl.setAll(Number(data.value));
            else if (typeof data.app === 'string' && this.faderAvailable(data.app)) this.audioMixer.setVolume(data.app, Number(data.value));
        } else if (event === 'toggleMute') {
            if (data.app === 'fans') this.fanControl.toggleAuto().catch((e) => console.warn('[Fans] Falha ao alternar automático:', e.message));
            else if (typeof data.app === 'string' && this.faderAvailable(data.app)) this.audioMixer.toggleMute(data.app);
        } else if (event === 'action') {
            // Botões internos de um bloco (ex.: controles do Spotify): ação direta, sem tecla
            if (typeof data.actionId === 'string' && /^(spotify|media|player):/.test(data.actionId)) this.runAction(data.actionId);
        } else if (event === 'keyDown' || event === 'keyUp') {
            const profileId = typeof data.profile === 'string' ? data.profile : this.currentProfileId;
            if (event === 'keyDown') {
                const ip = (ws._socket && ws._socket.remoteAddress) || '?';
                console.log(`[Deck] keyDown ${profileId}#${data.keyIndex} de ${ip}`);
            }
            this.dispatchAction(profileId, Number(data.keyIndex), event, typeof data.part === 'string' ? data.part.slice(0, 20) : null);
        }
    }

    // ------------------------------------------------------------------
    // Ações
    // ------------------------------------------------------------------

    /** Executa uma ação pelo id (keyDown + keyUp), independentemente de tecla. */
    runAction(actionId) {
        const prefix = String(actionId).split(':')[0];
        const route = { spotify: 'spotify', media: 'default' }[prefix];
        const prof = prefix === 'player' ? this.mediaActions : (route && this.profiles.get(route));
        if (!prof) return false;
        console.log(`[Deck] -> ${actionId}`);
        try {
            const r = prof.handleAction(actionId, 'keyDown');
            if (r && typeof r.catch === 'function') r.catch(e => console.error(`[Deck] Erro em ${actionId}:`, e.message));
            prof.handleAction(actionId, 'keyUp');
        } catch (e) {
            console.error(`[Deck] Erro ao executar ${actionId}:`, e.message);
        }
        return true;
    }

    /** part: a parte tocada do Contexto (keyDown.part); só é lido em `context:auto`. */
    dispatchAction(profileId, keyIndex, eventType, part = null) {
        const profileDef = this.getProfileDefinition(profileId);
        if (!profileDef) {
            console.warn(`[Deck] Perfil desconhecido na ação: ${profileId}`);
            return;
        }
        const key = profileDef.keys && profileDef.keys.find(k => k.index === keyIndex);
        if (!key || !key.actionId) return;

        const actionId = String(key.actionId);
        const prefix = actionId.split(':')[0];
        if (eventType === 'keyDown') console.log(`[Deck] -> ${actionId}`);

        const route = {
            obs: 'obs',
            discord: 'discord',
            ts: 'teamspeak',
            meet: 'meet',
            nc: 'nextcloud',
            spotify: 'spotify',
            media: 'default',
            launch: 'default',
            system: 'default',
            toggle: 'default'
        }[prefix];

        try {
            if (prefix === 'switch') {
                if (eventType === 'keyDown') this.switchProfile(actionId.slice('switch:'.length));
            } else if (prefix === 'clock') {
                // hora: desenhada no aparelho, sem ação ao toque
            } else if (prefix === 'context') {
                this.runContextPart(profileId, part, eventType);
            } else if (prefix === 'vol_slider') {
                if (eventType === 'keyDown') {
                    const app = actionId.split(':')[1];
                    if (app !== 'fans') this.audioMixer.toggleMute(app);   // ventoinhas: o botão AUTO da tecla alterna (toggleMute via WS)
                }
            } else if (prefix === 'vol_step') {
                // vol_step:<app>:<delta>  ex.: vol_step:teamspeak:+5 | vol_step:fans:+10
                if (eventType === 'keyDown') {
                    const [, app, delta] = actionId.split(':');
                    if (app === 'fans') this.fanControl.adjust(delta); else this.audioMixer.adjustVolume(app, delta);
                }
            } else if (prefix === 'fans') {
                // fans:auto | fans:set:<percent>
                if (eventType === 'keyDown') {
                    if (actionId === 'fans:auto') this.fanControl.setAuto().catch((e) => console.warn('[Fans] Falha ao voltar ao automático:', e.message));
                    else if (actionId.startsWith('fans:set:')) this.fanControl.setAll(Number(actionId.slice('fans:set:'.length)));
                }
            } else if (prefix === 'ai') {
                // consumo de IA: toque força atualização
                if (eventType === 'keyDown') this.aiUsage.refreshNow();
            } else if (prefix === 'data') {
                // Data (assistente de voz): push-to-talk, calar e escuta livre
                const result = this.dataAssistant.handleAction(actionId, eventType);
                if (result && typeof result.catch === 'function') result.catch(e => console.warn(`[Data] Falha em ${actionId}: ${e.message}`));
            } else if (prefix === 'claude') {
                // Claude Code: toque no resumo foca a janela do terminal que precisa de você
                const result = this.claudeSessions.handleAction(actionId, eventType);
                if (result && typeof result.catch === 'function') result.catch(e => console.warn(`[Claude] Falha em ${actionId}: ${e.message}`));
            } else if (prefix === 'player') {
                const result = this.mediaActions.handleAction(actionId, eventType);
                if (result && typeof result.catch === 'function') result.catch(e => console.error(`[Deck] Erro em ${actionId}:`, e.message));
            } else if (prefix === 'stats') {
                // teclas informativas: sem ação ao toque
            } else if (prefix === 'plugin') {
                const ok = this.elgatoBridge.sendKeyEvent(profileId, keyIndex, actionId.slice('plugin:'.length), eventType === 'keyDown');
                if (!ok && eventType === 'keyDown') {
                    console.warn(`[Elgato] Plugin da ação ${actionId} não está rodando`);
                    this.notify({ title: 'Plugin indisponível', text: 'O plugin dessa tecla não está rodando. Veja em Plugins no gerenciador.', level: 'warn' });
                }
            } else if (route && this.profiles.has(route)) {
                const result = this.profiles.get(route).handleAction(actionId, eventType);
                if (result && typeof result.catch === 'function') {
                    result.catch(e => console.error(`[Deck] Erro em ${actionId}:`, e.message));
                }
            } else {
                console.warn(`[Deck] Nenhum handler para a ação: ${actionId}`);
            }
        } catch (e) {
            console.error(`[Deck] Erro ao executar ${actionId}:`, e.message);
        }
    }

    /** Fontes do bloco Contexto: sessões do Claude Code, sala do Discord, mudo e as marcas de quente (hotFlags). */
    contextSources() {
        return sourcesOf({
            summary: this.claudeSessions.sessionsSummary(),
            room: this.discordRpc.roomSnapshot(),
            muted: !!(this.profiles.get('discord') || {}).isMuted,
            hot: this.hotState || {}
        });
    }

    /** Toque numa parte do Contexto (sem part, a principal): o aparelho nunca manda actionId, o servidor resolve. */
    runContextPart(profileId, part, eventType) {
        const target = resolvePart(faceIdOf(profileId) || 'mesa', this.contextSources(), part);
        if (!target) return;
        let result = null;
        if (target.focus) {
            if (eventType === 'keyDown') result = this.claudeSessions.focusSession(target.focus);
        } else if (target.summary) {
            result = this.claudeSessions.handleAction('claude:summary', eventType);
        } else if (target.actionId) {
            const discord = this.profiles.get('discord');
            if (discord) result = discord.handleAction(target.actionId, eventType);
        }
        if (result && typeof result.catch === 'function') result.catch(e => console.warn(`[Contexto] Falha na parte ${part || 'principal'}: ${e.message}`));
    }

    // ------------------------------------------------------------------
    // Perfis
    // ------------------------------------------------------------------

    switchProfile(profileId) {
        // Face não é perfil: nunca vira o perfil ativo (WS, switch:, /api/profile/switch, /apply)
        if (faceIdOf(profileId)) {
            console.warn(`[MatDeck] Face não é perfil: ${profileId}`);
            return false;
        }
        const def = this.getProfileDefinition(profileId);
        if (!def) {
            console.warn(`[MatDeck] Perfil inexistente: ${profileId}`);
            return false;
        }
        const changed = this.currentProfileId !== profileId;
        if (changed && this.spotifyLastSent) this.spotifyLastSent.clear(); // o cache vale só para a tela atual
        if (changed && this.playerLastSent) this.playerLastSent.clear();
        if (changed && this.dataLastSent) this.dataLastSent.clear();
        if (changed && this.claudeLastSent) this.claudeLastSent.clear();
        this.currentProfileId = profileId;
        if (changed) console.log(`[MatDeck] Perfil alterado para: ${profileId}`);
        this.elgatoBridge.setVisibleProfile(profileId);
        this.keyUpdates.reset(profileId);
        this.broadcast({ event: 'loadProfile', ...def });
        // A página Perfil mostra sempre o perfil ativo: quem está nela passa a ver o novo (o live do aparelho acompanha)
        let deviceMoved = false;
        for (const ws of this.clients) {
            const page = ws._deck && ws._deck.pagina;
            if (!page || page.tipo !== 'perfil' || page.id === profileId) continue;
            ws._deck.pagina = { tipo: 'perfil', id: profileId };
            if (ws._deviceId) deviceMoved = true;
        }
        if (deviceMoved) this.broadcastManagers({ event: 'devices', devices: this.listDevices() });
        return true;
    }

    /** 'face:<id>' da face à mostra no socket (deck ou gerenciador, este pelo _manageView, aberto com caps 'faces', numa página face), ou null. */
    visibleFaceOf(ws) {
        const view = ws && (ws._deck || ws._manageView);
        if (!ws || ws.readyState !== 1 || !hasCap(view, 'faces')) return null;
        const page = view.pagina;
        return page && page.tipo === 'face' ? 'face:' + page.id : null;
    }

    /** Telas com estado vivo: o perfil atual e as faces que algum aparelho está vendo, sem repetidos. */
    liveProfileIds() {
        const ids = [this.currentProfileId];
        for (const ws of this.clients) {
            const face = this.visibleFaceOf(ws);
            if (face && !ids.includes(face)) ids.push(face);
        }
        return ids;
    }

    /** Esquece o que já saiu de uma tela (KeyUpdateCache e os *LastSent): a próxima atualização sai mesmo igual. */
    forgetSentState(profileId) {
        this.keyUpdates.reset(profileId);
        const prefix = `${profileId}|`;
        for (const map of [this.spotifyLastSent, this.playerLastSent, this.dataLastSent, this.claudeLastSent]) {
            if (!map) continue;
            for (const k of [...map.keys()]) if (k.startsWith(prefix)) map.delete(k);
        }
    }

    /** loadFace fresca de uma face para um socket: { event, ...def decorada, id: 'mesa', profile: 'face:mesa' }. */
    sendFace(ws, faceId) {
        const profile = 'face:' + faceId;
        const def = this.getProfileDefinition(profile);
        if (!def) return;
        this.forgetSentState(profile);
        this.send(ws, { event: 'loadFace', ...def, id: faceId, profile });
    }

    isOverridden(profileId) {
        return OVERRIDABLE_PROFILE_IDS.includes(profileId) && !!this.presetManager.get(profileId);
    }

    getProfileDefinition(profileId) {
        const faceId = faceIdOf(profileId);
        if (faceId) return this.getFaceDefinition(faceId);
        let def = null;
        if (this.isProfileRemoved(profileId)) return null;   // aba excluída pelo usuário
        if (this.profiles.has(profileId)) {
            def = this.isOverridden(profileId)
                ? this.presetManager.get(profileId)              // layout personalizado pelo usuário
                : this.profiles.get(profileId).getDefinition();
        } else {
            def = this.presetManager.get(profileId) || this.getExtraProfile(profileId);
        }
        return def ? this.decorateDefinition(MatDeckServer.withoutFora(def)) : null;
    }

    /**
     * A prateleira "Fora da face" (doc.fora, até 40 itens com ícone) é só do gerenciador, que a lê por GET (/api/profiles, /api/presets,
     * /api/faces). A definição que vai ao deck (loadProfile, loadFace) sai sem ela: nenhum deck a usa e o iPad 2, o V1 e o APK pagariam o tráfego.
     */
    static withoutFora(def) {
        if (!def || !Object.prototype.hasOwnProperty.call(def, 'fora')) return def;
        const { fora, ...rest } = def;
        return rest;
    }

    /**
     * Face decorada, com id interno 'face:<id>' ('mesa' é id de preset válido e colidiria). A larga só posiciona: cada
     * tecla dela é a da base de mesmo uid (decorada), com o índice e os spans da larga (ausente vale 1) e o baseIndex.
     */
    getFaceDefinition(faceId) {
        const face = this.faceManager.resolve(faceId);
        if (!face) return null;
        const { larga, ...base } = MatDeckServer.withoutFora(face);
        const def = this.decorateDefinition({ ...base, id: 'face:' + faceId });
        if (!larga) return def;
        const byUid = new Map();
        for (const k of def.keys || []) if (k.uid) byUid.set(k.uid, k);
        const keys = (larga.keys || []).map((lk) => {
            const bk = lk.uid ? byUid.get(lk.uid) : null;
            if (!bk) return { index: lk.index, title: '' };
            const { colSpan, rowSpan, ...rest } = bk;
            const key = { ...rest, index: lk.index, baseIndex: bk.index };
            if (lk.colSpan > 1) key.colSpan = lk.colSpan;
            if (lk.rowSpan > 1) key.rowSpan = lk.rowSpan;
            return key;
        });
        return { ...def, larga: { rows: larga.rows, cols: larga.cols, keys } };
    }

    /**
     * Sub-telas geradas por um perfil embutido (ex.: lista de salas do TeamSpeak, id "ts-channels").
     * Não aparecem na lista de perfis; chega-se nelas por uma ação switch:<id>.
     */
    getExtraProfile(profileId) {
        if (typeof profileId !== 'string') return null;
        for (const prof of this.profiles.values()) {
            if (typeof prof.getExtraProfile !== 'function') continue;
            try {
                const def = prof.getExtraProfile(profileId);
                if (def) return def;
            } catch (e) {
                console.error(`[MatDeck] Erro ao montar sub-tela ${profileId}:`, e.message);
            }
        }
        return null;
    }

    /** Ações cujo título É o conteúdo (deve ser espelhado mesmo quando a tecla do hub tem título próprio). */
    static get TITLE_IS_CONTENT() {
        return new Set(['ts:talking', 'ts:status', 'spotify:now_playing', 'player:now_playing', 'player:panel', 'claude:summary', 'context:auto']);
    }

    /** O título dessa ação é o conteúdo (não o título que o usuário deu à tecla). */
    static titleIsContent(actionId) {
        return MatDeckServer.TITLE_IS_CONTENT.has(String(actionId));
    }

    /** Campos que descrevem o ESTADO visual de uma ação (espelhados entre perfis que usam a mesma ação). */
    static get STATE_FIELDS() {
        return ['title', 'icon', 'badge', 'badgeColor', 'bgColor', 'borderColor', 'titleColor', 'active', 'sliderValue', 'autoMode', 'autoAvailable'];
    }

    /** Estado visual atual de uma ação, lido do perfil embutido dono dela (ex.: ts:mute_mic -> teamspeak). */
    getActionState(actionId) {
        const owner = { obs: 'obs', discord: 'discord', ts: 'teamspeak', meet: 'meet', nc: 'nextcloud', spotify: 'spotify' }[String(actionId).split(':')[0]];
        if (!owner || !this.profiles.has(owner)) return null;
        const def = this.profiles.get(owner).getDefinition();
        const key = def.keys && def.keys.find(k => k.actionId === actionId);
        if (!key) return null;
        const state = {};
        for (const f of MatDeckServer.STATE_FIELDS) if (key[f] !== undefined) state[f] = key[f];
        return state;
    }

    /** false só quando o mixer da plataforma declara o app como sem controle (`available === false`). */
    faderAvailable(appId) {
        const st = this.audioMixer.appState ? this.audioMixer.appState(appId) : null;
        return !(st && st.available === false);
    }

    /** Sobrepõe estado vivo (faders e ações de outros perfis) na definição estática do perfil. */
    decorateDefinition(def) {
        if (!def.keys) return def;
        const states = { ...this.audioMixer.getAll(), fans: this.fanSliderState() };
        let touched = false;
        let ctxSources = null;
        const keys = def.keys.map((key) => {
            if (!key.actionId) return key;
            if (key.actionId.startsWith('plugin:')) {
                const overlay = this.elgatoBridge.overlayFor(def.id, key);
                if (overlay) { touched = true; return { ...key, ...overlay }; }
                return key;
            }
            if (key.actionId.startsWith('ai:')) {
                const st = this.aiUsage.stateFor(key.actionId);
                if (st) { touched = true; return { ...key, ...st }; }
                return key;
            }
            if (key.actionId === 'discord:voice_room') {
                const prof = this.profiles.get('discord');
                if (prof) { touched = true; return { ...key, ...prof.roomKey(key) }; }
                return key;
            }
            if (key.actionId === 'spotify:mixer') {
                // Controles + volume do Spotify: estado do transporte mais o fader deitado do app "spotify"
                touched = true;
                return { ...key, ...(this.spotifyStateFor(key, def.id) || {}), ...MatDeckServer.mixerVolumeState(states.spotify, key) };
            }
            if (key.actionId.startsWith('spotify:')) {
                const st = this.spotifyStateFor(key, def.id);
                if (st) { touched = true; return { ...key, ...st }; }
                return key;
            }
            if (key.actionId.startsWith('player:')) {
                const st = MatDeckServer.mergeLiveState(this.mediaActions.stateFor(key.actionId), key, true);
                if (st) { touched = true; return { ...key, ...st }; }
                return key;
            }
            if (key.actionId.startsWith('data:')) {
                // Data (assistente de voz): a tecla já abre com o estado atual
                const st = MatDeckServer.mergeLiveState(this.dataAssistant.stateFor(key.actionId), key, true);
                if (st) { touched = true; return { ...key, ...st }; }
                return key;
            }
            if (key.actionId.startsWith('claude:')) {
                // Claude Code: a tecla já abre com as sessões atuais
                const st = MatDeckServer.mergeLiveState(this.claudeSessions.stateFor(key.actionId), key, true);
                if (st) { touched = true; return { ...key, ...st }; }
                return key;
            }
            if (key.actionId.startsWith('stats:')) {
                // Telemetria já com valores atuais (sem esperar o próximo tick)
                const upd = this.statUpdateFor(key.actionId, this.hardwareMonitor.currentStats, !!faceIdOf(def.id));
                touched = true;
                return { ...key, ...(upd || { statLabel: key.title || 'CPU', statHead: '', statBig: '--', statMode: 'bar', statPercent: 0 }) };
            }
            if (key.actionId === 'context:auto') {
                // Contexto: o que vai dentro sai do estado atual; o tamanho é o da tecla (colSpan/rowSpan ficam)
                touched = true;
                if (!ctxSources) ctxSources = this.contextSources();
                return { ...key, ...contextKeyState(faceIdOf(def.id) || 'mesa', ctxSources, this.hardwareMonitor.currentStats) };
            }
            if (!key.actionId.startsWith('vol_slider:')) {
                // Tecla que usa ação de outro perfil (hub): copia o estado real do dono
                if (this.profiles.has(def.id) || this.presetManager.get(def.id) || faceIdOf(def.id)) {
                    const ownerId = { obs: 'obs', discord: 'discord', ts: 'teamspeak', meet: 'meet', nc: 'nextcloud', spotify: 'spotify' }[key.actionId.split(':')[0]];
                    if (ownerId && ownerId !== def.id) {
                        const st = this.getActionState(key.actionId);
                        if (st) {
                            touched = true;
                            if (key.title && !MatDeckServer.titleIsContent(key.actionId)) delete st.title;
                            return { ...key, ...st };
                        }
                    }
                }
                return key;
            }
            const app = states[key.actionId.split(':')[1]];
            if (!app) return key;
            touched = true;
            if (app.available === false && app.id !== 'fans') {
                // Plataforma sem mixer para este app (macOS): fader inerte marcado n/d
                return { ...key, isSlider: true, sliderApp: app.id, sliderValue: 0, badge: 'n/d', badgeColor: '#6B7280', active: false };
            }
            if (app.id === 'fans') {
                return { ...key, isSlider: true, sliderApp: 'fans', sliderValue: app.volume, badge: app.badge, badgeColor: app.badgeColor, autoMode: app.auto, autoAvailable: app.available, active: !app.auto && app.available, bgColor: key.bgColor, borderColor: !app.auto && app.available ? '#F59E0B' : key.borderColor };
            }
            return {
                ...key,
                isSlider: true,
                sliderApp: app.id,
                sliderValue: app.volume,
                badge: `${app.volume}%`,
                active: !!app.muted,
                bgColor: app.muted ? '#DC2626' : key.bgColor,
                borderColor: app.muted ? '#F87171' : key.borderColor
            };
        });
        return touched ? { ...def, keys } : def;
    }

    sendProfileToClient(ws, profileId) {
        const def = this.getProfileDefinition(profileId) || this.getProfileDefinition('default');
        if (def) this.send(ws, { event: 'loadProfile', ...def });
    }

    /**
     * Envia uma notificação para todos os clientes (banner no tablet, toast no painel).
     * @param {{title?:string,text?:string,level?:'info'|'success'|'warn'|'poke',ttlMs?:number}} n
     */
    notify(n) {
        const title = typeof n.title === 'string' ? n.title.slice(0, 80) : '';
        const text = typeof n.text === 'string' ? n.text.slice(0, 240) : '';
        if (!title && !text) return null;
        const levels = ['info', 'success', 'warn', 'poke'];
        const notification = {
            event: 'notify',
            id: `n_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            title,
            text,
            level: levels.includes(n.level) ? n.level : 'info',
            ttlMs: Math.min(30000, Math.max(1500, parseInt(n.ttlMs, 10) || 5000)),
            timestamp: Date.now()
        };
        console.log(`[Notify] (${notification.level}) ${title}${text ? ': ' + text : ''}`);
        this.broadcast(notification);
        return notification;
    }

    /** Envia o estado de uma tecla aos clientes, sem repetir o mesmo conteúdo para a mesma tecla (KeyUpdateCache). */
    broadcastKeyUpdate(profileId, keyIndex, key) {
        // Face: só para quem a vê, com o uid da tecla da base (o deck acha o bloco na larga). Sem ninguém vendo, nada entra
        // no cache: o que ninguém recebeu não pode cortar o próximo envio
        const faceId = faceIdOf(profileId);
        const viewers = faceId ? [...this.clients].filter((ws) => this.visibleFaceOf(ws) === profileId) : null;
        if (viewers && !viewers.length) return;
        if (!this.keyUpdates.shouldSend(profileId, keyIndex, key)) return;
        const msg = { event: 'updateKey', profile: profileId, keyIndex };
        if (faceId) {
            const face = this.faceManager.resolve(faceId);
            const base = face && (face.keys || []).find((k) => k.index === keyIndex);
            if (base && base.uid) msg.uid = base.uid;
        }
        msg.key = key;
        if (!viewers) { this.broadcast(msg); return; }
        const raw = JSON.stringify(msg);
        for (const ws of viewers) { try { ws.send(raw); } catch (e) { /* cliente caiu */ } }
    }

    /**
     * Estado de uma tecla de perfil embutido (ctx.updateKey). Face: só a quem a vê. Perfil atual: a todos. Outro perfil
     * (ex.: hub Principal): espelho nas teclas da tela atual que usam a mesma ação. As faces visíveis recebem o espelho só
     * dos donos do hub (RESERVED_PROFILE_IDS): eles não podem ser sobrescritos, então a definição embutida é a real
     */
    updateKey(profileId, keyIndex, updates) {
        if (faceIdOf(profileId)) {
            this.broadcastKeyUpdate(profileId, keyIndex, updates);
            return;
        }
        if (this.currentProfileId === profileId) this.broadcastKeyUpdate(profileId, keyIndex, updates);
        else this.mirrorKeyUpdate(this.currentProfileId, profileId, keyIndex, updates);
        if (RESERVED_PROFILE_IDS.includes(profileId)) {
            for (const pid of this.liveProfileIds()) if (faceIdOf(pid)) this.mirrorKeyUpdate(pid, profileId, keyIndex, updates);
        }
        if (profileId === 'discord') this.pushContextKeys();   // mic do Contexto, mesmo sem a API do Discord
    }

    /** Espelha o estado da tecla `keyIndex` do perfil embutido `ownerId` nas teclas de `targetId` com a mesma ação. */
    mirrorKeyUpdate(targetId, ownerId, keyIndex, updates) {
        if (!this.profiles.has(ownerId)) return;
        if (targetId.startsWith(ownerId + '-') || targetId.startsWith('ts-')) {
            // Sub-tela do mesmo dono (ex.: ts-channels): o dono reenvia a tela inteira quando algo muda
            return;
        }
        const ownerDef = this.profiles.get(ownerId).getDefinition();
        const ownerKey = ownerDef.keys && ownerDef.keys.find(k => k.index === keyIndex);
        if (!ownerKey || !ownerKey.actionId || ownerKey.actionId.startsWith('plugin:')) return;
        const targetDef = this.getProfileDefinition(targetId);
        if (!targetDef || !targetDef.keys) return;
        const mirrored = {};
        for (const f of MatDeckServer.STATE_FIELDS) if (updates[f] !== undefined) mirrored[f] = updates[f];
        if (!Object.keys(mirrored).length) return;
        for (const key of targetDef.keys) {
            if (key.actionId !== ownerKey.actionId) continue;
            const payload = { ...mirrored };
            if (key.title && !MatDeckServer.titleIsContent(key.actionId)) delete payload.title;
            if (Object.keys(payload).length) {
                this.broadcastKeyUpdate(targetId, key.index, payload);
            }
        }
    }

    /**
     * Teclas `context:auto` das telas vivas, com o estado atual do Contexto. As teclas saem da definição crua (o tamanho é
     * o da tecla; o updateKey nunca leva colSpan, rowSpan nem index); o KeyUpdateCache corta o que não mudou.
     */
    pushContextKeys() {
        let sources = null;
        for (const pid of this.liveProfileIds()) {
            const faceId = faceIdOf(pid);
            const raw = faceId ? this.faceManager.resolve(faceId) : this.getRawDefinition(pid);
            if (!raw || !Array.isArray(raw.keys)) continue;
            for (const key of raw.keys) {
                if (!key || key.actionId !== 'context:auto') continue;
                if (!sources) sources = this.contextSources();
                this.broadcastKeyUpdate(pid, key.index, contextKeyState(faceId || 'mesa', sources, this.hardwareMonitor.currentStats));
            }
        }
    }

    // ------------------------------------------------------------------
    // Telemetria
    // ------------------------------------------------------------------

    /**
     * Hash curto do CONTEÚDO dos arquivos em web/ (inclusive subpastas como vendor/). Pelo conteúdo, e não por
     * tamanho+mtime: no Flatpak todo arquivo tem mtime 0, e uma troca de mesmo tamanho (uma cor) não mudaria o build.
     */
    static computeAssetBuild(dir = path.join(__dirname, '../web')) {
        const h = crypto.createHash('md5');
        const walk = (abs, rel) => {
            for (const f of fs.readdirSync(abs).sort()) {
                if (f.startsWith('.')) continue;
                const p = path.join(abs, f);
                const st = fs.statSync(p);
                if (st.isDirectory()) walk(p, `${rel}${f}/`);
                else if (st.isFile()) { h.update(`${rel}${f}:${st.size};`); h.update(fs.readFileSync(p)); }
            }
        };
        try { walk(dir, ''); } catch (e) { h.update(String(Date.now())); }
        return h.digest('hex').slice(0, 8);
    }

    static fmtTemp(t) {
        return (t === null || t === undefined) ? '--' : `${t}°C`;
    }

    static isHot(t) {
        return typeof t === 'number' && t >= 75;
    }

    /**
     * Marcas de "quente" com histerese: ligam no limite (75 °C; RAM a partir de 86%; uso de CPU/GPU a partir de 81%, o
     * "> 80" de antes) e só desligam alguns pontos abaixo (72 °C; 82%; 77%). Sem isso, um valor parado na borda virava a
     * cor e o realce da tecla a cada segundo. `cpuUsage`/`gpuUsage` marcam só o realce por uso de stats:cpu e stats:gpu.
     */
    static hotFlags(prev, stats) {
        const p = prev || {};
        const band = (was, v, on, off) => typeof v === 'number' && (was ? v > off : v >= on);
        return {
            cpu: band(p.cpu, stats && stats.cpu && stats.cpu.temp, 75, 72),
            gpu: band(p.gpu, stats && stats.gpu && stats.gpu.temp, 75, 72),
            ram: band(p.ram, stats && stats.ram && stats.ram.percent, 86, 82),
            cpuUsage: band(p.cpuUsage, stats && stats.cpu && stats.cpu.usage, 81, 77),
            gpuUsage: band(p.gpuUsage, stats && stats.gpu && stats.gpu.usage, 81, 77)
        };
    }

    setupHardwareTelemetry() {
        this.hardwareMonitor.on('stats', (stats) => {
            this.hotState = stats.hot = MatDeckServer.hotFlags(this.hotState, stats);
            this.broadcast({ event: 'hardwareStats', stats });
            this.pushContextKeys();

            for (const pid of this.liveProfileIds()) {
                const currentDef = this.getProfileDefinition(pid);
                if (!currentDef || !currentDef.keys) continue;

                for (const key of currentDef.keys) {
                    if (!key.actionId || !key.actionId.startsWith('stats:')) continue;
                    const upd = this.statUpdateFor(key.actionId, stats, !!faceIdOf(pid));
                    if (upd) this.broadcastKeyUpdate(pid, key.index, upd);
                }
            }
        });

        this.hardwareMonitor.start();
    }

    static fmtRate(bps) {
        if (!bps || bps < 1024) return `${Math.round(bps || 0)} B/s`;
        if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(bps < 10 * 1024 ? 1 : 0)} KB/s`;
        return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
    }

    /**
     * Conteúdo de uma tecla de telemetria: rótulo pequeno, valor grande, linha secundária e barra.
     * `title`/`badge` continuam preenchidos para clientes antigos (APK) e para o preview do gerenciador.
     * Com `forFace`, o `stats:ram` leva a série de 60 s (o bloco grande da face Sistema desenha o gráfico); nos perfis, não:
     * a série muda a cada segundo e desligaria o corte do KeyUpdateCache.
     */
    statUpdateFor(actionId, stats, forFace = false) {
        if (!stats || !stats.cpu) return null;
        const { cpu, gpu, ram, net = {}, disk = {}, history = {} } = stats;
        const fmtTemp = MatDeckServer.fmtTemp;
        const fmtRate = MatDeckServer.fmtRate;
        const isHot = MatDeckServer.isHot;
        // Marcas com histerese calculadas pela telemetria (hotFlags); sem elas (teste, cliente antigo), o limite cru
        const hot = stats.hot || {};
        const cpuHot = hot.cpu !== undefined ? hot.cpu : isHot(cpu && cpu.temp);
        const gpuHot = hot.gpu !== undefined ? hot.gpu : isHot(gpu && gpu.temp);
        const ramHot = hot.ram !== undefined ? hot.ram : !!(ram && ram.percent > 85);
        const cpuBusy = hot.cpuUsage !== undefined ? hot.cpuUsage : !!(cpu && cpu.usage > 80);
        const gpuBusy = hot.gpuUsage !== undefined ? hot.gpuUsage : !!(gpu && gpu.usage > 80);
        const BLUE = '#3B82F6', GREEN = '#10B981', PURPLE = '#A855F7', RED = '#EF4444', PINK = '#EC4899', LIME = '#22C55E';
        const na = (label, mode = 'bar') => ({ statLabel: label, statHead: 'n/d', statBig: 'n/d', statSub: 'indisponível', statPercent: 0, statColor: '#6B7280', statMode: mode, statHistory: null, statHistory2: null, statBars: null, statRows: null, title: `${label} n/d`, badge: null, active: false });
        const pct = (v) => (v === null || v === undefined ? '--' : `${v}%`); // GPU Intel não expõe uso; VRAM usada pode faltar
        const base = { statHistory: null, statHistory2: null, statBars: null, statRows: null, statSub: null, statPercent: null, badge: null };
        switch (actionId) {
            case 'stats:cpu':
                return { ...base, statLabel: 'CPU', statHead: fmtTemp(cpu.temp), statBig: `${cpu.usage}%`, statMode: 'graph', statHistory: history.cpuUsage, statHistoryMax: 100, statColor: cpuHot ? RED : BLUE, title: `CPU ${cpu.usage}%`, active: cpuBusy };
            case 'stats:cpu_temp':
                return { ...base, statLabel: 'CPU', statHead: `${cpu.usage}%`, statBig: fmtTemp(cpu.temp), statSub: 'temperatura', statMode: 'graph', statHistory: history.cpuTemp, statHistoryMax: 100, statHistoryMin: 20, statColor: cpuHot ? RED : BLUE, title: 'CPU Temp', active: cpuHot };
            case 'stats:cores':
                return { ...base, statLabel: 'CPU', statHead: `${cpu.usage}%`, statBig: null, statMode: 'cores', statBars: cpu.cores || [], statColor: cpuHot ? RED : BLUE, title: `CPU ${cpu.usage}%` };
            case 'stats:gpu':
                return gpu.available
                    ? { ...base, statLabel: 'GPU', statHead: fmtTemp(gpu.temp), statBig: pct(gpu.usage), statSub: gpu.usage === null ? 'uso não exposto pelo driver' : null, statMode: 'graph', statHistory: history.gpuUsage, statHistoryMax: 100, statColor: gpuHot ? RED : GREEN, title: `GPU ${pct(gpu.usage)}`, active: gpuBusy }
                    : na('GPU', 'graph');
            case 'stats:gpu_temp':
                return gpu.available
                    ? { ...base, statLabel: 'GPU', statHead: pct(gpu.usage), statBig: fmtTemp(gpu.temp), statSub: 'temperatura', statMode: 'graph', statHistory: history.gpuTemp, statHistoryMax: 100, statHistoryMin: 20, statColor: gpuHot ? RED : GREEN, title: 'GPU Temp', active: gpuHot }
                    : na('GPU', 'graph');
            case 'stats:vram':
                return gpu.available
                    ? { ...base, statLabel: 'VRAM', statHead: pct(gpu.vramPercent), statBig: `${gpu.vramUsedGB} GB`, statSub: `de ${gpu.vramTotalGB} GB`, statPercent: gpu.vramPercent || 0, statMode: 'bar', statColor: GREEN, title: `VRAM ${gpu.vramUsedGB}G` }
                    : na('VRAM');
            case 'stats:ram': {
                const k = { ...base, statLabel: 'RAM', statHead: `${ram.percent}%`, statBig: `${ram.usedGB} GB`, statSub: `de ${ram.totalGB} GB`, statPercent: ram.percent, statMode: 'bar', statColor: ramHot ? RED : PURPLE, title: `RAM ${ram.percent}%`, active: ramHot };
                return forFace ? { ...k, statHistory: history.ramPercent || null, statHistoryMax: 100 } : k;
            }
            case 'stats:ram_free':
                return { ...base, statLabel: 'RAM', statHead: 'livre', statBig: `${ram.freeGB} GB`, statSub: `de ${ram.totalGB} GB`, statPercent: 100 - (ram.percent || 0), statMode: 'bar', statColor: PURPLE, title: 'RAM Livre' };
            case 'stats:net':
                return { ...base, statLabel: 'NET', statHead: '', statBig: null, statMode: 'dual', statRows: [{ k: '↓', v: fmtRate(net.downBps), color: LIME }, { k: '↑', v: fmtRate(net.upBps), color: PINK }], statHistory: history.netDown, statHistory2: history.netUp, statColor: LIME, statColor2: PINK, title: `↓ ${fmtRate(net.downBps)}` };
            case 'stats:disk':
                return { ...base, statLabel: 'DISK', statHead: '', statBig: null, statMode: 'dual', statRows: [{ k: 'R', v: fmtRate(disk.readBps), color: LIME }, { k: 'W', v: fmtRate(disk.writeBps), color: PINK }], statHistory: history.diskRead, statHistory2: history.diskWrite, statColor: LIME, statColor2: PINK, title: `R ${fmtRate(disk.readBps)}` };
            default:
                return null;
        }
    }

    /**
     * Estado visual de uma tecla `spotify:*` para o perfil `profileId`. Campos indefinidos voltam ao
     * valor próprio da tecla (ex.: borda verde só enquanto toca); o título do usuário é preservado fora
     * do perfil Spotify, exceto no bloco "tocando agora", cujo título é o conteúdo.
     */
    spotifyStateFor(key, profileId) {
        const prof = this.profiles.get('spotify');
        return MatDeckServer.mergeLiveState(prof && prof.stateFor(key.actionId), key, profileId !== 'spotify');
    }

    /**
     * Mescla um estado vivo sobre a tecla: campos indefinidos voltam ao valor próprio da tecla (ou null,
     * para limpar); com `keepUserTitle`, o título dado pelo usuário é preservado, exceto nas ações
     * cujo título é o conteúdo (TITLE_IS_CONTENT).
     */
    /** Parte "fader" do bloco spotify:mixer (mesmos campos do vol_slider:spotify). */
    static mixerVolumeState(app, key) {
        const base = { isSlider: true, sliderApp: 'spotify', sliderDir: 'h' };
        if (!app) return { ...base, sliderValue: key.sliderValue !== undefined ? key.sliderValue : 80, badge: null };
        return {
            ...base,
            sliderValue: app.volume,
            badge: `${app.volume}%`,
            badgeColor: app.muted ? '#7F1D1D' : '#3B82F6',
            bgColor: app.muted ? '#DC2626' : key.bgColor,
            borderColor: app.muted ? '#F87171' : undefined
        };
    }

    static mergeLiveState(st, key, keepUserTitle) {
        if (!st) return null;
        const out = {};
        for (const f of Object.keys(st)) out[f] = st[f] === undefined ? (key[f] !== undefined ? key[f] : null) : st[f];
        if (keepUserTitle && key.title && !MatDeckServer.titleIsContent(key.actionId)) delete out.title;
        return out;
    }

    /** Teclas `player:*` da tela atual acompanham o player de mídia ativo (só o que mudou é enviado). */
    setupMediaTelemetry() {
        this.playerLastSent = new Map();
        this.mediaPlayers.on('change', () => this.pushPlayerKeys());
        this.mediaPlayers.start();
    }

    /** Envia às telas o estado atual das teclas `player:*` das telas vivas (perfil atual e faces à mostra; só o que mudou). */
    pushPlayerKeys() {
        for (const pid of this.liveProfileIds()) {
            const currentDef = this.getProfileDefinition(pid);
            if (!currentDef || !currentDef.keys) continue;
            for (const key of currentDef.keys) {
                if (!key.actionId || !key.actionId.startsWith('player:')) continue;
                const st = MatDeckServer.mergeLiveState(this.mediaActions.stateFor(key.actionId), key, true);
                if (!st) continue;
                delete st.transportIcons;
                delete st.panelIcons;
                const sig = JSON.stringify(st);
                const cacheKey = `${pid}|${key.index}`;
                if (this.playerLastSent.get(cacheKey) === sig) continue;
                this.playerLastSent.set(cacheKey, sig);
                this.broadcastKeyUpdate(pid, key.index, st);
            }
        }
    }

    /** Discord por IPC: estado real de mic/surdo chega por evento e vai para as teclas. */
    setupDiscordRpc() {
        const prof = this.profiles.get('discord');
        this.discordRpc.on('voice', (v) => { if (prof) prof.applyVoice(v); this.pushContextKeys(); });
        this.discordRpc.on('change', () => { if (prof) prof.refreshKeys(); this.pushDiscordRoomKeys(); this.pushContextKeys(); });
        this.discordRpc.on('channel', () => { this.pushDiscordRoomKeys(); this.pushContextKeys(); });
        this.discordRpc.start();
    }

    /** Atualiza os blocos "Sala de voz" das telas vivas (perfil atual em qualquer aba, inclusive presets, e faces à mostra). */
    pushDiscordRoomKeys() {
        const prof = this.profiles.get('discord');
        if (!prof) return;
        for (const pid of this.liveProfileIds()) {
            const currentDef = this.getProfileDefinition(pid);
            if (!currentDef || !currentDef.keys) continue;
            for (const key of currentDef.keys) {
                if (key.actionId !== 'discord:voice_room') continue;
                this.broadcastKeyUpdate(pid, key.index, prof.roomKey(key));
            }
        }
    }

    setupSpotifyTelemetry() {
        this.spotifyLastSent = new Map();
        this.spotify.on('change', () => {
            for (const pid of this.liveProfileIds()) {
                const currentDef = this.getProfileDefinition(pid);
                if (!currentDef || !currentDef.keys) continue;
                for (const key of currentDef.keys) {
                    if (!key.actionId || !key.actionId.startsWith('spotify:')) continue;
                    const st = this.spotifyStateFor(key, currentDef.id);
                    if (!st) continue;
                    delete st.transportIcons;   // ícones já foram na definição; só o estado muda
                    const sig = JSON.stringify(st);
                    const cacheKey = `${pid}|${key.index}`;
                    if (this.spotifyLastSent.get(cacheKey) === sig) continue;
                    this.spotifyLastSent.set(cacheKey, sig);
                    this.broadcastKeyUpdate(pid, key.index, st);
                }
            }
        });
        this.spotify.start();
    }

    /** Estado do fader de ventoinhas no formato dos apps de volume (para decorateDefinition). */
    fanSliderState() {
        const st = this.fanControl.state();
        const auto = !st.manual;
        return {
            id: 'fans', name: 'Ventoinhas', volume: st.percent, muted: false, auto, available: st.available,
            badge: !st.available ? 'OFF' : `${st.percent}%`,
            badgeColor: !st.available ? '#6B7280' : (auto ? '#4B5563' : '#B45309')
        };
    }

    setupFanTelemetry() {
        this.fanControl.on('change', () => {
            const app = this.fanSliderState();
            for (const pid of this.liveProfileIds()) {
                const currentDef = this.getProfileDefinition(pid);
                if (!currentDef || !currentDef.keys) continue;
                for (const key of currentDef.keys) {
                    if (key.actionId === 'vol_slider:fans') {
                        this.broadcastKeyUpdate(pid, key.index, {
                            badge: app.badge, badgeColor: app.badgeColor, sliderValue: app.volume,
                            autoMode: app.auto, autoAvailable: app.available,
                            active: !app.auto && app.available,
                            borderColor: !app.auto && app.available ? '#F59E0B' : (key.borderColor || '#2D303E')
                        });
                    } else if (key.actionId === 'fans:auto') {
                        this.broadcastKeyUpdate(pid, key.index, { active: app.auto && app.available, badge: app.available ? (app.auto ? 'ON' : 'OFF') : 'n/d', badgeColor: app.auto && app.available ? '#3B82F6' : '#6B7280' });
                    }
                }
            }
        });
        this.fanControl.start();
    }

    setupAiTelemetry() {
        this.aiUsage.on('change', () => {
            for (const pid of this.liveProfileIds()) {
                const currentDef = this.getProfileDefinition(pid);
                if (!currentDef || !currentDef.keys) continue;
                for (const key of currentDef.keys) {
                    if (!key.actionId || !key.actionId.startsWith('ai:')) continue;
                    const st = this.aiUsage.stateFor(key.actionId);
                    if (st) this.broadcastKeyUpdate(pid, key.index, st);
                }
            }
        });
        this.aiUsage.start();
    }

    /**
     * Recarga periódica do deck (ui.deckReloadMinutes): o Safari 9 do iPad 2 às vezes fica com a tela "achatada" (uma linha
     * no topo e o resto preto) depois de horas; recarregar a página resolve. 0 = desligado. Vale só para clientes que se
     * apresentaram como deck (clientHello); o gerenciador nunca recebe. Rearmado quando a configuração muda.
     */
    setupDeckReload() {
        if (this.deckReloadTimer) { clearInterval(this.deckReloadTimer); this.deckReloadTimer = null; }
        if (!this.deckReloadBound) {
            this.deckReloadBound = true;
            this.config.on('change', ({ section }) => { if (section === 'ui') this.setupDeckReload(); });
        }
        const minutes = Number((this.config.get('ui') || {}).deckReloadMinutes);
        if (!Number.isFinite(minutes) || minutes <= 0) return;
        const ms = Math.max(500, Math.round(minutes * 60000));
        this.deckReloadTimer = setInterval(() => {
            const msg = JSON.stringify({ event: 'reload', force: true, reason: 'periodic' });
            for (const client of this.clients) {
                if (client._isDeck && client.readyState === 1) { try { client.send(msg); } catch (e) { /* cliente caiu */ } }
            }
        }, ms);
        if (typeof this.deckReloadTimer.unref === 'function') this.deckReloadTimer.unref();
    }

    /** Mensagem deckConfig: os ajustes do deck que saem de config.ui (deckConfigFor). */
    deckConfigMessage() {
        return Object.assign({ event: 'deckConfig' }, deckConfigFor(this.config.get('ui')));
    }

    /** A cada mudança em config.ui, o deckConfig vai a todos os decks que anunciaram caps com 'layout' (só a eles). */
    setupDeckConfig() {
        this.config.on('change', ({ section }) => {
            if (section !== 'ui') return;
            const msg = JSON.stringify(this.deckConfigMessage());
            for (const client of this.clients) {
                if (client.readyState === 1 && wantsDeckConfig(client._deck)) { try { client.send(msg); } catch (e) { /* cliente caiu */ } }
            }
        });
    }

    /** Teclas `data:*` da tela atual acompanham a Data (estado pelo WebSocket dela; só o que mudou é enviado). */
    setupDataTelemetry() {
        this.dataLastSent = new Map();
        this.dataAssistant.on('change', () => this.pushDataKeys());
        this.config.on('change', ({ section }) => { if (section === 'data') this.dataAssistant.reconnect(); });
        this.dataAssistant.start();
    }

    pushDataKeys() {
        for (const pid of this.liveProfileIds()) {
            const currentDef = this.getProfileDefinition(pid);
            if (!currentDef || !currentDef.keys) continue;
            for (const key of currentDef.keys) {
                if (!key.actionId || !key.actionId.startsWith('data:')) continue;
                const st = MatDeckServer.mergeLiveState(this.dataAssistant.stateFor(key.actionId), key, true);
                if (!st) continue;
                const sig = JSON.stringify(st);
                const cacheKey = `${pid}|${key.index}`;
                if (this.dataLastSent.get(cacheKey) === sig) continue;
                this.dataLastSent.set(cacheKey, sig);
                this.broadcastKeyUpdate(pid, key.index, st);
            }
        }
    }

    /** Teclas `claude:*` da tela atual acompanham as sessões do Claude Code (só o que mudou é enviado). */
    setupClaudeTelemetry() {
        this.claudeLastSent = new Map();
        this.claudeSessions.on('change', () => { this.pushClaudeKeys(); this.pushContextKeys(); });
        this.config.on('change', ({ section }) => {
            if (section !== 'claude') return;
            this.claudeSessions.reconnect();
            // Mudar o número de linhas muda a aparência do resumo sem o coletor emitir `change`
            this.claudeLastSent.clear();
            this.pushClaudeKeys();
        });
        this.claudeSessions.start();
    }

    pushClaudeKeys() {
        for (const pid of this.liveProfileIds()) {
            const currentDef = this.getProfileDefinition(pid);
            if (!currentDef || !currentDef.keys) continue;
            for (const key of currentDef.keys) {
                if (!key.actionId || !key.actionId.startsWith('claude:')) continue;
                const st = MatDeckServer.mergeLiveState(this.claudeSessions.stateFor(key.actionId), key, true);
                if (!st) continue;
                const sig = JSON.stringify(st);
                const cacheKey = `${pid}|${key.index}`;
                if (this.claudeLastSent.get(cacheKey) === sig) continue;
                this.claudeLastSent.set(cacheKey, sig);
                this.broadcastKeyUpdate(pid, key.index, st);
            }
        }
    }

    setupAudioTelemetry() {
        this.audioMixer.on('volumeChange', ({ appId, volume, muted }) => {
            if (appId === this.mediaActions.audioAppFor(this.mediaPlayers.active)) this.pushPlayerKeys();   // mudo do painel/tecla do player
            const unavailable = !this.faderAvailable(appId);
            for (const pid of this.liveProfileIds()) {
                const currentDef = this.getProfileDefinition(pid);
                if (!currentDef || !currentDef.keys) continue;
                for (const key of currentDef.keys) {
                    if (key.actionId === `vol_slider:${appId}` || (key.actionId === 'spotify:mixer' && appId === 'spotify')) {
                        if (unavailable) { this.broadcastKeyUpdate(pid, key.index, { badge: 'n/d', sliderValue: 0, badgeColor: '#6B7280', active: false }); continue; }
                        this.broadcastKeyUpdate(pid, key.index, {
                            badge: `${volume}%`,
                            sliderValue: volume,
                            bgColor: muted ? '#DC2626' : (key.bgColor || '#1C1D25'),
                            borderColor: muted ? '#F87171' : (key.borderColor || '#2D303E'),
                            badgeColor: muted ? '#7F1D1D' : '#3B82F6',
                            active: muted
                        });
                    }
                }
            }
        });
    }

    // ------------------------------------------------------------------
    // Auto-detecção de janela
    // ------------------------------------------------------------------

    /** Sem nenhum tablet conectado, nenhuma tecla pode continuar "segurada" (push-to-talk preso). */
    releaseHeldKeys() {
        for (const prof of this.profiles.values()) {
            if (typeof prof.releaseHeld !== 'function') continue;
            try { prof.releaseHeld(); } catch (e) { console.warn('[Deck] Falha ao soltar tecla segurada:', e.message); }
        }
    }

    setAutoDetect(enabled) {
        this.autoDetectEnabled = !!enabled;
        this.windowDetector.setEnabled(this.autoDetectEnabled);
        if ((this.config.get('ui') || {}).autoDetect !== this.autoDetectEnabled) this.config.set('ui', { autoDetect: this.autoDetectEnabled });
        this.broadcast({ event: 'autoDetectStatus', active: this.autoDetectEnabled });
    }

    /** Perfil que o Auto-Perfil ativa para um app detectado: o escolhido em Ajustes, senão o de mesmo nome; null = não trocar. */
    resolveAutoProfile(app) {
        if (!app) return null;
        const map = (this.config.get('ui') || {}).autoProfiles || {};
        const chosen = typeof map[app] === 'string' ? map[app].trim() : '';
        if (chosen === 'none') return null;
        const target = chosen || app;
        if (faceIdOf(target) || !this.getProfileDefinition(target) || this.isProfileHidden(target)) return null;
        return target;
    }

    /** Apps reconhecidos pelo detector com o perfil que cada um ativa hoje (para Ajustes > Auto-Perfil). */
    listAutoDetectApps() {
        const map = (this.config.get('ui') || {}).autoProfiles || {};
        return (this.platform.windows.DETECTABLE_APPS || []).map(a => ({
            id: a.id,
            label: a.label,
            choice: typeof map[a.id] === 'string' ? map[a.id] : '',
            defaultAvailable: !!this.getProfileDefinition(a.id) && !this.isProfileHidden(a.id),
            resolved: this.resolveAutoProfile(a.id)
        }));
    }

    setupWindowDetector() {
        this.windowDetector.setEnabled(this.autoDetectEnabled);
        this.windowDetector.on('windowChanged', (info) => {
            if (!this.autoDetectEnabled || !info.profile) return;
            const target = this.resolveAutoProfile(info.profile);
            if (target && target !== this.currentProfileId) {
                console.log(`[Auto-Detect] Janela ativa: "${info.title}" (${info.profile}) -> Alternando para "${target}"`);
                this.switchProfile(target);
            }
        });
        this.windowDetector.start();
    }

    // ------------------------------------------------------------------
    // Elgato (experimental)
    // ------------------------------------------------------------------

    setupElgato() {
        if (process.env.MATDECK_ELGATO === '0') return;
        this.elgatoBridge.start();
        this.elgatoBridge.on('keyUpdate', ({ profileId, keyIndex, patch }) => {
            // O overlay fica guardado na ponte; só a tela ativa precisa do update ao vivo
            if (this.currentProfileId === profileId) this.broadcastKeyUpdate(profileId, keyIndex, patch);
        });
        this.elgatoBridge.on('pluginsChanged', () => this.broadcast({ event: 'pluginsChanged' }));
        this.presetManager.on('change', () => this.syncPluginInstances());
        this.reloadPlugins();
    }

    /** Relê a pasta de plugins, (re)lança os compatíveis e sincroniza as teclas. */
    reloadPlugins() {
        this.installedPlugins = this.pluginLoader.scanPlugins();
        this.elgatoBridge.setPlugins(this.installedPlugins);
        this.syncPluginInstances();
        this.elgatoBridge.setVisibleProfile(this.currentProfileId);
    }

    /** Definição "crua" (sem decoração) de qualquer perfil, inclusive presets. */
    getRawDefinition(profileId) {
        if (this.profiles.has(profileId)) {
            return this.isOverridden(profileId) ? this.presetManager.get(profileId) : this.profiles.get(profileId).getDefinition();
        }
        return this.presetManager.get(profileId) || null;
    }

    /** Todas as teclas com ação de plugin, em todos os perfis (menos abas excluídas). */
    collectPluginKeys() {
        const out = [];
        const ids = new Set([...this.profiles.keys(), ...Object.keys(this.presetManager.getAll())]);
        for (const id of ids) {
            if (this.isProfileRemoved(id)) continue;
            const def = this.getRawDefinition(id);
            if (!def || !Array.isArray(def.keys)) continue;
            for (const key of def.keys) {
                if (!key || typeof key.actionId !== 'string' || !key.actionId.startsWith('plugin:')) continue;
                out.push({ profileId: id, keyIndex: key.index, actionUuid: key.actionId.slice('plugin:'.length), settings: key.settings, cols: def.cols, title: key.title });
            }
        }
        return out;
    }

    syncPluginInstances() {
        try { this.elgatoBridge.syncInstances(this.collectPluginKeys()); } catch (e) { console.warn('[Elgato] Falha ao sincronizar teclas de plugin:', e.message); }
    }

    /** O plugin (ou seu Property Inspector) gravou settings da tecla: persiste no preset dono. */
    savePluginKeySettings(profileId, keyIndex, settings) {
        if (RESERVED_PROFILE_IDS.includes(profileId)) return;
        const def = this.getRawDefinition(profileId);
        if (!def || !Array.isArray(def.keys)) return;
        const current = def.keys.find(k => k && k.index === keyIndex);
        if (current && JSON.stringify(current.settings || {}) === JSON.stringify(settings || {})) return; // nada mudou: não grava nem reenvia
        const copy = { ...def, keys: def.keys.map(k => (k && k.index === keyIndex) ? { ...k, settings } : k) };
        this.presetManager.savePreset(profileId, copy);
    }

    // ------------------------------------------------------------------
    // Encerramento
    // ------------------------------------------------------------------

    /** Código de saída que diz ao lançador para subir o servidor de novo (75 = EX_TEMPFAIL, "tente de novo"). */
    static get RESTART_EXIT_CODE() { return 75; }
    /** Porta ocupada: o lançador entende que outro MatDeck já está subindo (ou que outro programa usa a porta). */
    static get PORT_IN_USE_EXIT_CODE() { return 76; }

    setupShutdown() {
        const shutdown = async () => {
            if (this.shuttingDown) return;
            this.shuttingDown = true;
            console.log('\n[MatDeck] Encerrando...');
            const trayStopped = this.platform.tray.stop();
            clearInterval(this.heartbeatTimer);
            clearInterval(this.udpTimer);
            clearInterval(this.pairingTimer);
            this.hardwareMonitor.stop();
            this.audioMixer.stop();
            this.spotify.stop();
            this.mediaPlayers.stop();
            this.fanControl.stop();
            this.aiUsage.stop();
            this.dataAssistant.stop();
            this.claudeSessions.stop();
            if (this.deckReloadTimer) { clearInterval(this.deckReloadTimer); this.deckReloadTimer = null; }
            this.windowDetector.stop();
            for (const p of this.profiles.values()) { if (typeof p.stop === 'function') { try { p.stop(); } catch (e) {} } }
            for (const ws of this.clients) { try { ws.close(); } catch (e) {} }
            try { this.udpSocket && this.udpSocket.close(); } catch (e) {}
            // Plugins Elgato: espera saírem (SIGKILL após 1 s) para não ficarem órfãos
            try { await Promise.all([this.elgatoBridge.stop(), trayStopped]); } catch (e) {}
            this.server.close(() => process.exit(process.exitCode || 0));
            setTimeout(() => process.exit(process.exitCode || 0), 1500).unref();
        };
        process.on('SIGINT', shutdown);
        process.on('SIGTERM', shutdown);
    }
}

// Como script sobe o servidor; como módulo (testes) só exporta a classe
if (require.main === module) new MatDeckServer();
module.exports = MatDeckServer;
