# MatDeck V2, fase 4 (Gerenciador): plano de implementação

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans. Os passos usam caixas (`- [ ]`).

**Spec:** `docs/superpowers/specs/2026-12-10-v2-identidade-apple-design.md`, seções "Gerenciador", "Modelo de dados",
"Protocolo", "Testes" e "Entrega" (fase 4).

**Base.** Conferido contra `36664c7`, a ponta da fase 2 até a Tarefa 12, numa worktree destacada (já removida). Com HOME
temporário, a suíte tem **48 arquivos verdes**. `manage-reorder.test.js` e `manage-sync.test.js` terminam em "Todos os
checks passaram".

**Fontes, em ordem de precedência:**
1. as decisões do controlador (`fase4-decisoes-controlador.md`);
2. este plano;
3. o mapa (`fase4-mapa-gerenciador.md`, lido em `98a6797`).

Do mapa para cá, mudaram três coisas: o `deck-theme.test.js` é novo; o `manage.html` ganhou a seção "Tema do deck",
exigida pelo `deck-hello.test.js` logo depois de "Dispositivos"; e os nomes de tema do `app.js` agora são `applyTema`,
`THEME_CHOICE_KEY` e `pickTheme`.

**Dois grupos:**
- **Grupo 1 (Tarefas 1 a 9):** não depende das faces. Roda **agora**, num branch que sai de `36664c7`, em paralelo
  com a fase 3.
- **Grupo 2 (Tarefas 10 a 13):** depende da fase 3. Roda **depois do merge da fase 3** (servidor e deck), na ponta
  integrada.

**Por que 13 tarefas.** Cada tarefa cabe em 30 a 40 minutos de um implementador. Juntar as duas tarefas de servidor ou
o inspetor com a prateleira passaria desse teto.

**Convenções:**
- `RAIZ` é a worktree de execução que o controlador indicar, nunca o checkout principal, porque o `PresetManager`
  regrava o `server/data` a cada partida.
- `SUITE=<scratchpad>/v2/wt/run-suite.sh`.
  - Um arquivo: `bash "$SUITE" "$RAIZ" manage-v2.test.js`.
  - A suíte toda: `bash "$SUITE" "$RAIZ"`.
- Ache o código pelo **nome da função**, não pelo número da linha.
- **Linha final esperada de cada teste:**
  - `manage-*`, `manage-permissions`, `deck-preview`, `faces-server`, `settings-fields` e `deck-reload`: "Todos os
    checks passaram";
  - `deck-hello`: "Tudo OK";
  - a suíte toda: "Todos os N arquivos de teste passaram". No Grupo 1, N = 48 + 3 (`manage-permissions`,
    `deck-preview` e `manage-v2`) = **51**. No Grupo 2, N é a contagem da ponta integrada; o Grupo 2 não cria
    arquivo novo.
- **Toda mudança no `app.js` regenera o `app.legacy.js`:** `cd "$RAIZ/scripts/legacy-build" && npm run build`. A CI
  compara os dois.
- **Commit:** só por caminho explícito, mensagem em português no Conventional Commits, terminando em
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## Arquitetura em cinco linhas

1. **Permissão:** `gerenciar` mora no `DeviceRegistry`, conforme a decisão 1 do controlador. Uma função pura
   (`managerAllowed`) abre ao aparelho com permissão uma lista explícita de rotas (`MANAGE_PATHS`). Os Ajustes saem
   filtrados no servidor (`configForDevice`, `forbiddenConfigPaths`).
2. **O deck no modo prévia** é o `app.js` de verdade com `?previa=1`, dentro de um iframe da mesma origem. Ele não abre
   WebSocket, não faz fetch, não lê nem grava storage e não recarrega a página. Recebe mensagens do servidor por
   `postMessage` e devolve o layout que desenhou.
3. **O canvas** é o iframe escalado, com a camada de alvos de hoje por cima (`#device-grid` > `.mkey[data-index]`, em
   CSS Grid `"N / span M"`).
   - Com o layout do deck em mãos, a largura, a altura e o vão das células vêm da `grade` do motor multiplicada pela
     escala (`--key-size`, `--key-size-h`, `--key-gap`).
   - Sem esse layout, vale o `fitKeys` quadrado com vão 14. É esse caminho que mantém os 132 checks atuais sem edição.
4. **O `manage.js` continua um script único**, com os nomes de topo que os testes usam. A pele nova é HTML, CSS e
   funções acrescentadas.
5. **As faces (Grupo 2)** reaproveitam o salvamento com `rev`/`baseRev`/409, generalizado para "documento". As
   atualizações vivas usam as mensagens que a fase 3 já define: `clientHello` com `caps` e `pageVisible`.

## Mapa de arquivos

| Arquivo | Papel | Tarefas |
|---|---|---|
| `server/src/auth.js` | `DeviceRegistry`: `gerenciar` no `publicView`, `update`, `canManage` | 1 |
| `server/src/manageAccess.js` (novo) | `MANAGE_PATHS`, `managerAllowed`, `CONFIG_PC_ONLY`, `configForDevice`, `forbiddenConfigPaths` (puro) | 2, 10 |
| `server/src/index.js` | rota `POST /api/devices/:id`, `/api/session`, desvio do hello `Manage`, `broadcastManagers`, guarda, `/api/config` filtrado | 1, 2, 11 |
| `server/test/unit/manage-permissions.test.js` (novo) | registro, guarda, filtro, servidor em processo | 1, 2, 10, 11 |
| `server/test/integration/auth-http.js` | 403/200 por permissão (IP de LAN, fora da CI) | 2 |
| `server/web/app.js`, `app.legacy.js`, `index.html` | modo prévia | 3, 13 |
| `server/test/fake-deck-dom.js` | `search`, `parent`, `message()` | 3 |
| `server/test/unit/deck-preview.test.js` (novo) | modo prévia no moderno e no legado | 3, 13 |
| `server/web/manage.html`, `manage.css`, `manage.js` | casca, canvas, inspetor, prateleira, desfazer, iPad, faces | 4 a 13 |
| `server/test/fake-manage-dom.js` | `/api/session`, `location.origin`, frame falso, geometria não quadrada, rotas de faces | 4, 5, 10 |
| `server/test/unit/manage-v2.test.js` (novo) | uma seção por tarefa | 4 a 13 |

**Esqueleto do `manage-v2.test.js`.** Ele nasce na Tarefa 4, com o mesmo formato do `faces-server.test.js` da fase 3:
- cada tarefa acrescenta `section(nome, fn)`;
- cada seção chama `loadManage(...)`;
- `check(nome, ok, extra)` imprime `OK`/`FAIL`;
- no fim, "Todos os checks passaram" ou "N check(s) falharam";
- os `require` ficam dentro das seções.

---

# GRUPO 1: independente das faces (sai de `36664c7`, roda agora)

### Tarefa 1: `gerenciar` no registro, rota do aparelho, sessão e gerenciador fora do `live`

**Arquivos:**
- Modificar `server/src/auth.js` (`DeviceRegistry`) e `server/src/index.js`.
- Criar `server/test/unit/manage-permissions.test.js`.

**Interfaces:**
- **Consome:** `DeviceRegistry` (`save()` emite `change`), `classifyRequest` (devolve `device = publicView(d)`), o
  `this.clients` do servidor e o ramo `clientHello` de `handleClientMessage`.
- **Produz, em `auth.js`:**
  - `DeviceRegistry.publicView(d)` passa a devolver também `gerenciar: d.gerenciar === true`. O `classifyRequest`
    devolve o `publicView`, então `who.device.gerenciar` chega à guarda sem mexer nela.
  - `update(id, { name?, gerenciar? }) -> publicView | null`:
    - `name` é aparado e cortado em 60 caracteres; vazio é ignorado;
    - `gerenciar` só vale se for booleano;
    - grava com `save()` só se algo mudou;
    - id desconhecido devolve `null`.
  - `canManage(id) -> boolean`: lê o registro na hora, nunca um cache.
- **Produz, em `index.js`:**
  - **`POST /api/devices/:id`** com o corpo `{ name?, gerenciar? }`.
    - Segunda camada: `req.matdeck.role !== 'trusted'` → 403. A guarda já dá 403 a quem não é do PC.
    - Corpo que não é objeto, ou sem `name` texto nem `gerenciar` booleano → 400.
    - Id desconhecido → 404 `{ success: false, error: 'Dispositivo não encontrado' }`.
    - Ok → 200 `{ success: true, device }`.
    - Se `gerenciar` passou de `true` para `false`, fecha com `close(4403, 'Permissão de gerenciar removida')` todo
      soquete com `ws._deviceId === id && ws._isManager`. O soquete do deck daquele aparelho **fica aberto**.
  - **`GET /api/session`** passa a devolver `{ role, trusted, gerenciar, device }`.
    - `gerenciar` é `true` no PC e `who.device.gerenciar === true` num aparelho.
    - `device` continua `{ id, name }`.
  - **Topo do ramo `clientHello`:** `if (data.device === 'Manage') { ws._isManager = true; return; }`.
    - O gerenciador não marca `_isDeck`, não grava `_deck`, não recebe `deckConfig` nem a recarga periódica e não
      entra no `live` (B7, decisão 2 do controlador).
    - O comentário enganoso do `_isDeck` sai junto.
  - **`broadcastManagers(obj)`:** manda a todo soquete com `_role === 'trusted'`, e também a quem tem `_isManager` e
    `this.devices.canManage(ws._deviceId)`.
    - Os dois envios de `{ event: 'devices' }`, o do `setupPairing` e o do ramo `clientHello`, passam a usá-lo.
    - O `pairing` (PINs) continua no `broadcastTrusted`.

**Testes** (`manage-permissions.test.js`, seção `1 registro e rota`):
- **Puro, com um `DeviceRegistry` num arquivo temporário:**
  - `publicView` traz `gerenciar: false` para um aparelho criado agora;
  - `update(id, { gerenciar: true })` → `gerenciar: true`, e `canManage(id) === true`;
  - `update(id, { gerenciar: 'sim' })` não muda nada;
  - `update(id, { name: '  Tablet  ' })` → `'Tablet'`;
  - `update('nada', {})` → `null`;
  - o arquivo gravado tem modo `0600` (`fs.statSync(f).mode & 0o777`);
  - nenhum `tokenHash` aparece no `publicView`.
- **Servidor em processo** (copie o `bootServer`/`open` do `deck-hello.test.js`: porta aleatória, loopback = trusted):
  - `POST /api/devices/:id { gerenciar: true }` → 200, e o `GET /api/devices` mostra `gerenciar: true`;
  - corpo `[1]` → 400; id desconhecido → 404;
  - `GET /api/session` no loopback → `{ role: 'trusted', trusted: true, gerenciar: true }`;
  - **B7:** um soquete manda `{ event: 'clientHello', device: 'Manage' }`. Depois de uma mensagem posterior no mesmo
    soquete (um `switchProfile` gera `loadProfile`), a lista de mensagens recebidas não tem `deckConfig`, e o objeto
    do soquete no servidor (`[...srv.clients].find(c => c._isManager)`) tem `_isDeck === undefined` e
    `_deck === undefined`;
  - **fechar só o gerenciador:** com `_deviceId` simulado em dois soquetes do servidor (um `_isManager`, o outro deck),
    `POST { gerenciar: false }` fecha o primeiro com o código 4403 e não fecha o segundo. Antes, marque
    `gerenciar: true` pela rota.

**Passos:**
- [ ] **1.** Escrever a seção 1. Rodar. **Expected (RED):** `FAIL publicView traz gerenciar…`, e a rota responde 404
  em HTML (sem rota `POST /api/devices/:id`).
- [ ] **2.** Implementar `auth.js`.
- [ ] **3.** Implementar a rota, a sessão, o desvio do hello e o `broadcastManagers`.
- [ ] **4.** Rodar: `bash "$SUITE" "$RAIZ" manage-permissions.test.js`, `deck-hello.test.js` e `auth.test.js`.
  **Expected:** "Todos os checks passaram" / "Tudo OK". O `deck-hello` modela o gerenciador sem hello e não muda.
- [ ] **5.** Commit: `git add server/src/auth.js server/src/index.js server/test/unit/manage-permissions.test.js`,
  com a mensagem `feat(servidor): permissão de gerenciar por aparelho no devices.json e gerenciador fora do live`.

---

### Tarefa 2: guarda com `MANAGE_PATHS` e Ajustes filtrados no servidor

**Arquivos:**
- Criar `server/src/manageAccess.js`.
- Modificar `server/src/index.js`: o middleware da guarda, `GET` e `POST /api/config` e o `sendManagerBlocked`.
- Testes: `manage-permissions.test.js` (seção 2) e `server/test/integration/auth-http.js`.

**Interfaces:**
- **Produz, em `manageAccess.js` (CommonJS, puro, sem `require` do servidor):**
  - **`MANAGE_PATHS: { method, re }[]`**, a lista explícita do que um aparelho com `gerenciar` pode chamar:
    - `GET`/`HEAD`: `/api/actions`, `/api/icons`, `/api/profiles`, `/api/profiles/list`, `/api/profiles/removed`,
      `/api/presets`, `/api/presets/:id`, `/api/config`, `/api/devices`, `/api/spotify/resolve` e `/api/autodetect`;
    - `POST`: `/api/presets/:id`, `/api/profiles/restore-all`, `/api/profiles/:id/restore`,
      `/api/profiles/:id/visibility`, `/api/profile/switch`, `/api/media`, `/api/config` e `/api/autodetect`;
    - `DELETE`: `/api/presets/:id` e `/api/profiles/:id`.
    - Os `:id` são `[^/]+`, e toda regex é ancorada em `^…$`.
  - **`managerAllowed(who, method, path) -> boolean`:**
    - devolve `true` só se `who.role === 'device'` e `who.device.gerenciar === true`;
    - nesse caso, `/manage` e `/manage.*` passam em `GET`/`HEAD`, e o resto passa só se casar com `MANAGE_PATHS`;
    - **nunca** passam `/api/plugins*`, `/api/pair/*`, `/api/devices/:id` (POST/DELETE), `/api/autostart`,
      `/api/restart`, `/api/shutdown`, `/api/claude*` (fora do mascote, que já está no `DEVICE_GET_PATHS`),
      `/api/discord/authorize`, `/api/presets/:id/apply` nem `/elgato/*`.
  - **`CONFIG_PC_ONLY: string[]`**, caminhos com ponto em que o prefixo vale para a subárvore:
    - segredos: `obs.password`, `teamspeak.apiKey`, `teamspeak.clientQueryApiKey`, `discord.clientSecret`,
      `discord.accessToken`, `discord.refreshToken`, `fans.token`;
    - caminhos de arquivo: `ai.claudeCredentialsPath`, `ai.codexAuthPath`, `claude.sessionsDir`, `claude.mascotDir`;
    - endereços: `obs.url`, `data.url`, `nextcloud.url`, `teamspeak.host`, `teamspeak.remotePort`,
      `teamspeak.clientQueryPort`, `fans.host`, `fans.port`, `discord.redirectUri`;
    - fronteira e estado: `server`, `discord.tokenExpiresAt`, `fans.restore`, `ui.tray`.
  - **`configForDevice(all) -> object`:** cópia profunda sem os caminhos de `CONFIG_PC_ONLY`.
  - **`forbiddenConfigPaths(body) -> string[]`:** os caminhos de `CONFIG_PC_ONLY` que o corpo toca.
    - Vale também uma seção inteira: `{ server: {...} }` dá `['server']`.
    - Chave de topo fora dos DEFAULTS não entra aqui: o `config.update` já a ignora.
- **Produz, em `index.js`:**
  - **Na guarda,** logo depois de `if (who.role === 'trusted') return next();`:
    `if (manageAccess.managerAllowed(who, req.method, p)) return next();`.
  - **`GET /api/config`:** devolve `config.all()` a quem é trusted e `configForDevice(config.all())` ao resto.
  - **`POST /api/config`:**
    - quem não é trusted e manda chave proibida recebe 403 `{ success: false, error, forbidden: [...] }`, sem gravar;
    - a resposta `config` vai filtrada a quem não é trusted.
  - **`sendManagerBlocked`:** o texto passa a dizer que o dono pode liberar este aparelho em Aparelhos, no gerenciador
    do computador.

**Testes** (`manage-permissions.test.js`, seção `2 guarda e Ajustes`):
- **Puro:**
  - **Matriz de `managerAllowed`:** os objetos `who` são falsos, com e sem `gerenciar`, e há um `trusted`.
    - Com `gerenciar`, passam `GET /manage`, `POST /api/presets/x`, `DELETE /api/profiles/x`,
      `POST /api/profile/switch` e `POST /api/media`.
    - Mesmo com `gerenciar`, ficam fechados `POST /api/plugins/install`, `GET /api/pair/pending`,
      `POST /api/devices/d1`, `POST /api/autostart`, `POST /api/restart`, `GET /api/claude`, `GET /api/plugins` e
      `GET /api/presets/x/../../config`. Este último exige a regex ancorada.
    - Sem `gerenciar`, tudo fica fechado.
  - **`configForDevice(require('../../src/config').DEFAULTS)`:** nenhum caminho de `CONFIG_PC_ONLY` sobra, e
    `ui.deckReloadMinutes`, `ui.deck.perfilCelular`, `teamspeak.mode` e `claude.slots` continuam.
  - **Lista em dia com o HTML:** todo `data-path` de `<input … type="password" …>` do `manage.html` está em
    `CONFIG_PC_ONLY`.
  - **Lista em dia com os DEFAULTS:** toda folha dos DEFAULTS cujo nome casa
    `/(password|secret|token|apikey|path|dir|url|host|port)$/i` está coberta por `CONFIG_PC_ONLY`.
  - **`forbiddenConfigPaths`:** `{ obs: { password: 'x' } }` → `['obs.password']`; `{ ui: { deckReloadMinutes: 5 } }`
    → `[]`; `{ server: {} }` → `['server']`.
- **Servidor em processo:** o papel "aparelho" vem do mesmo truque da Tarefa 5 da fase 3, que troca
  `auth.classifyRequest` por um que lê o cabeçalho `x-teste-papel` e devolve o `device` com ou sem `gerenciar`.
  - Com `gerenciar`:
    - `GET /manage` → 200 HTML contendo `manage.js`;
    - `GET /api/config` → 200 sem `obs.password` e sem `server`;
    - `POST /api/config { obs: { password: 'x' } }` → 403 com `forbidden`, e `config.all().obs.password` não mudou;
    - `POST /api/config { ui: { deckReloadMinutes: 7 } }` → 200;
    - `GET /api/plugins` → 403;
    - `POST /api/devices/d1` → 403.
  - Sem `gerenciar`: `GET /manage` → 403 HTML com `/computador/i`, e `GET /api/config` → 403.
  - Controle: `/api/status` → 200 nos dois.
- **`integration/auth-http.js`** (IP de LAN, porta 8899, fora da CI):
  - os 403 "com cookie" passam a valer só para aparelho sem permissão;
  - um caso novo liga a permissão pelo loopback e espera `/manage` → 200 e `/api/profile/switch` → 200.
  - Roda só com `npm run test:integration`. Registre a saída no relatório.

**Passos:**
- [ ] **1.** Escrever a seção 2. **Expected (RED):** `Cannot find module '../../src/manageAccess'` derruba a seção como
  `FAIL 2 guarda e Ajustes: sem exceção`.
- [ ] **2.** Implementar o `manageAccess.js`.
- [ ] **3.** Ligar a guarda e as duas rotas de config.
- [ ] **4.** Rodar: `bash "$SUITE" "$RAIZ" manage-permissions.test.js`, depois `settings-fields.test.js`,
  `autostart.test.js` e a suíte toda. **Expected:** "Todos os checks passaram", e na suíte, "Todos os 49 arquivos de
  teste passaram".
- [ ] **5.** Commit: `git add server/src/manageAccess.js server/src/index.js
  server/test/unit/manage-permissions.test.js server/test/integration/auth-http.js`, com a mensagem
  `feat(servidor): aparelho com permissão abre o gerenciador sem ver segredos nem o que é só do PC`.

---

### Tarefa 3: deck no modo prévia (`index.html?previa=1`)

**Arquivos:**
- Modificar `server/web/app.js`, `server/web/index.html` e o `app.legacy.js` (regenerado).
- Modificar `server/test/fake-deck-dom.js`.
- Criar `server/test/unit/deck-preview.test.js`.

**Interfaces:**
- **Consome:** `handleServerMessage`, `relayout`/`lastLayout` (`res.classe`, `res.grade`, `res.paginas`, `res.porId`,
  `res.avisos`), `showPage`, `measureStage`, `storageGet`/`storageSet`/`storageRemove`, `checkLayoutHealth`,
  `reloadWhenServerUp`, `checkConnectionNow`, `setConnectionState`, `startSession` e `MATDECK_APP_BOOTED`.
- **Produz, no `app.js`:**
  - **No topo, junto de `NO_GRID`:** `const PREVIEW = /(?:^|[?&])previa=1(?:&|$)/.test(location.search) &&
    window.parent !== window;`. Aberto direto, sem pai, o `?previa=1` é ignorado e o deck é o normal.
  - **`storageGet`** devolve `null` com `PREVIEW`. **`storageSet` e `storageRemove`** não fazem nada.
    - O `localStorage` é o mesmo do deck aberto no PC. Assim a prévia não lê `matdeck.tema`, `matdeck.font`,
      `matdeck.deckConfig` nem `AWAKE_KEY`, e também não os grava.
    - A linha exata `let deckConfig = sanitizeDeckConfig(storageGet('matdeck.deckConfig'));` fica intacta.
  - **`checkLayoutHealth`, `reloadWhenServerUp` e `checkConnectionNow`** retornam logo na primeira linha com
    `PREVIEW`.
    - Antes de pôr a guarda, rode `grep -n "grab('checkLayoutHealth'\|grab('reloadWhenServerUp'\|grab('checkConnectionNow'" server/test/unit/*.js`.
      Em `36664c7` nenhum teste recorta essas três funções.
    - Se algum teste passar a recortar, use `typeof PREVIEW !== 'undefined' && PREVIEW`.
  - **`previewLayout() -> { classe, vp: { w, h, safe }, grade: { cols, rows, cw, ch, gap, ox, oy }, paginas,
    porId: { <id>: { c, r, w, h, x, y, larg, alt, pagina } }, avisos }`:** tirado de `lastLayout`, só com números e
    textos, sem `src`.
  - **`postPreview(type, extra)`:** `window.parent.postMessage(Object.assign({ matdeckPreview: 1, type }, extra),
    location.origin)`.
  - **No fim do `relayout(force)`, quando aplicou:** `if (PREVIEW) postPreview('layout', previewLayout());`.
  - **`onPreviewMessage(ev)`:**
    - aceita só `ev.origin === location.origin`, `ev.source === window.parent` e `ev.data.matdeckPreview === 1`;
    - `type: 'server'` repassa `ev.data.msg` ao `handleServerMessage`, se `msg.event` estiver em
      `PREVIEW_EVENTS = ['loadProfile', 'updateKey', 'hardwareStats', 'profileList', 'deckConfig']`. O resto
      (`reload`, `notify`, `layoutDump`…) é ignorado;
    - `type: 'page'` chama `showPage(n)`;
    - `type: 'safe'` grava `previewSafe = [t, r, b, l]` e chama `requestRelayout()`. O `measureStage` usa
      `previewSafe || readSafeInsets()`;
    - `type: 'relayout'` chama `relayout(true)`.
  - **`startPreview()`:**
    - marca o deck como conectado (`everConnected = true; setConnectionState('connected')`), para não mostrar o véu
      de "sem conexão";
    - liga `window.addEventListener('message', onPreviewMessage)`;
    - manda `postPreview('ready', {})`.
  - **Chamada final:** `if (PREVIEW) startPreview(); else startSession();`, no lugar de `startSession();`, com o
    `window.MATDECK_APP_BOOTED = true` logo depois.
- **Produz, no `index.html`:** o script inline de antes do primeiro paint não lê o `localStorage` quando
  `location.search` contém `previa=1`. A tela fica no tema padrão até o `deckConfig` da mensagem chegar.
- **Produz, no `fake-deck-dom.js`:** opções aditivas.
  - `search` (padrão `''`) vai para `location.search`.
  - `parent: true` cria `win.parent = { posted: [], postMessage(m, o) { this.posted.push({ m: clone(m), o }) } }`.
    Sem a opção, `win.parent = win`.
  - `d.message(data, { origin = 'http://deck.test', source = win.parent })` despacha um evento `message` na janela,
    pelo `callIn`.
  - `d.posted()` devolve as mensagens que o deck mandou ao pai.

**Testes** (`deck-preview.test.js`, rodados com `legacy: false` e `legacy: true`, prefixo `[moderno]`/`[legado]`):
- **`boot sem rede`:** com `search: '?previa=1'`, `parent: true` e `storage` de partida
  `{ 'matdeck.tema': 'madrugada', 'matdeck.deckConfig': '{"perfilCelular":"em-fila"}', 'matdeck.awake': 'on' }`:
  - `d.sockets.length === 0` e `d.fetches.length === 0`;
  - depois de `d.tick(15000)`, `d.reloads === 0`, e o `d.storage` continua igual ao de partida;
  - `d.posted()[0].m` é igual a `{ matdeckPreview: 1, type: 'ready' }`.
- **`desenha o que recebe`:** um `message({ matdeckPreview: 1, type: 'server', msg: { event: 'loadProfile', … } })`
  com um perfil sintético 3×5 de 4 teclas com ação:
  - as teclas aparecem em `d.keys()`;
  - a última mensagem ao pai tem `type: 'layout'`, `classe: 'tablet-deitado'`, `grade.cw > 0`, `grade.ch > 0` e
    `porId` com as 4 teclas, cada uma com `x`, `y`, `larg` e `alt` finitos;
  - nenhuma string do `posted` tem `undefined`, `NaN` ou `[object`.
- **`recusa o que não é dela`:** origem `http://outro.test`, `source` diferente de `parent`, `msg.event: 'reload'` e
  `msg.event: 'layoutDump'`. Nada muda: o número de teclas é o mesmo, `reloads === 0` e nada vai a socket (não há
  socket).
- **`tema e página por mensagem`:** um `deckConfig` com `tema: 'noite'` aplica o tema. Ache o atributo que o
  `applyTema` grava no `<html>` pelo `deck-theme.test.js`. O storage continua igual. Um `{ type: 'page', n: 1 }`
  num perfil com continuação move o trilho, como no teste de `showPage` do `deck-stage`.
- **`áreas seguras por mensagem`:** `{ type: 'safe', safe: [20, 0, 0, 0] }` resulta num `layout` com
  `vp.safe.t === 20`.
- **Controle:**
  - sem `search` (deck normal), há 1 socket e o `/api/session` é buscado;
  - com `search: '?previa=1'` e sem `parent`, o deck é o normal (1 socket).

**Passos:**
- [ ] **1.** Acrescentar as opções ao `fake-deck-dom.js` e escrever o teste. **Expected (RED):**
  `FAIL [moderno] boot sem rede` (1 socket, fetch do `/api/session`).
- [ ] **2.** Implementar no `app.js` e no `index.html`.
- [ ] **3.** Regenerar o `app.legacy.js`: `cd "$RAIZ/scripts/legacy-build" && npm run build`.
- [ ] **4.** Rodar `deck-preview.test.js` e depois a suíte toda. **Expected:** "Todos os checks passaram" e "Todos os
  50 arquivos de teste passaram".
  - Os testes que mais pegam esta tarefa são `deck-network`, `deck-viewport`, `deck-stage`, `deck-pairing`,
    `deck-awake`, `deck-theme` e `deck-hello`, porque os trechos e marcadores dele ficam intactos.
- [ ] **5.** Commit: `git add server/web/app.js server/web/app.legacy.js server/web/index.html
  server/test/fake-deck-dom.js server/test/unit/deck-preview.test.js`, com a mensagem
  `feat(deck): modo prévia sem rede nem armazenamento para o canvas do gerenciador`.

---

### Tarefa 4: casca nova (pele de Mac, barra lateral, barra de ferramentas e papel pela sessão)

**Arquivos:**
- Modificar `server/web/manage.html`, `manage.css` e `manage.js`.
- Modificar `server/test/fake-manage-dom.js`.
- Criar `server/test/unit/manage-v2.test.js`.

**Interfaces:**
- **Consome:**
  - `GET /api/session` (Tarefa 1) e `GET /api/devices` com `gerenciar` e `live`;
  - `POST /api/devices/:id`;
  - `state.devices`, `renderDevices`, `loadDevices`, `renderPickerList`, `selectProfile`, `openSettings`,
    `openPlugins`, `setChip`, `setAutoUI`.
- **Produz, no `manage.html`:**
  - **`nav#sidebar`**, com quatro grupos:
    - `#sb-faces`: `hidden` até a Tarefa 10;
    - `#sb-profiles`: lista de `button.sb-item[data-profile]`;
    - `#sb-devices`: lista de `.sb-item[data-device]`;
    - `#sb-settings`: um `button.sb-item[data-section]` por seção de Ajustes, mais Plugins (`#sb-plugins`, classe
      `pc-only`).
  - **Rodapé da lateral `#sb-foot`:** os chips (`#status-chips` com os quatro ids de hoje) e o `#btn-auto`.
  - **Barra de ferramentas** (o `header.mg-top` refeito):
    - `#stage-title`, `#stage-summary` (linha de resumo) e `#btn-view-in` (`hidden` até a Tarefa 12);
    - `#btn-undo` (`disabled` até a Tarefa 8) e `#btn-add`;
    - o `a.tbtn-primary` "Abrir deck" e o `#btn-settings`, que continua abrindo `#settings-modal`.
  - **Cada `<section class="settings-section">` ganha `id="set-<nome>"`.**
    - A ordem e o texto de `<h3>Dispositivos (acesso ao deck)</h3>` → recarga → `cfg-ui-deck-perfil-celular` → próxima
      `<section` → `<h3>Tema do deck</h3>` ficam iguais.
    - `#autostart-section` e `#server-section` mantêm os ids e ganham a classe `pc-only`.
    - Os campos seguem estáticos, com `data-path`.
  - **Texto do modal de plugins:** "plugins nativos de Windows/macOS" vira "plugins nativos de outros sistemas", para
    nenhum nome de sistema da Apple ficar na interface.
- **Produz, no `manage.css`:**
  - os tokens claro e escuro da prévia (`--accent`, `--sb`, `--tb`, `--cv`, `--ins`, `--grp`, `--line`, âmbar,
    cores dos grupos, raios 7/6/10/14), com `html.t-escuro` seguindo `prefers-color-scheme`;
  - a pilha de fonte de hoje do `--font-ui` (`-apple-system, BlinkMacSystemFont, system-ui, …`), sem fonte baixada;
  - `.pc-only[hidden]`;
  - sem `color-mix()`; todo `user-select` acompanhado de `-webkit-user-select`.
- **Produz, no `manage.js`:**
  - **`state.session = { role, trusted, gerenciar }`**, preenchido por **`loadSession()`** no `boot`, antes das
    outras cargas. Em erro de rede, vale `{ trusted: false }`: fecha por padrão.
  - **`applyRole()`:** põe `hidden` em todo `.pc-only` quando `!state.session.trusted`. Também esconde as linhas
    (`.form-row`) dos `[data-path]` que **não vieram** no `GET /api/config` filtrado (`getPath(config, path) ===
    undefined`), sem lista duplicada no cliente.
  - **`renderSidebar()`**, que chama:
    - `renderSidebarProfiles()`: os mesmos dados e as mesmas etiquetas do picker (oculto, embutido, ativo);
    - `renderSidebarDevices()`: nome, classe (`MatDeckLayout.NOMES[live.classe]`), tamanho `vp.w × vp.h`, ponto
      verde se `online`, e "o que mostra agora" (`live.pagina`). O `live` nulo vira "sem prévia de tela".
  - **No PC, cada aparelho mostra:**
    - **`renameDevice(id, name)`:** `POST /api/devices/:id { name }`;
    - **`setDeviceManage(id, on)`:** `POST /api/devices/:id { gerenciar }`, num interruptor `input[type=checkbox]
      .dev-manage`, com o texto "Pode gerenciar".
    - No aparelho, os dois somem, porque são `pc-only`.
  - **`openSettings(sectionId?)`:** com `sectionId`, abre o modal, rola até a seção e a marca com `is-current`.
  - **`ws.onclose(ev)`:** com `ev.code === 4403`, mostra o aviso persistente "A permissão de gerenciar foi removida
    no computador" e não reconecta.
- **Produz, no `fake-manage-dom.js`:**
  - a rota `GET /api/session` responde `opts.session || { role: 'trusted', trusted: true, gerenciar: true,
    device: null }`;
  - a rota `GET /api/config` responde `opts.config || {}`;
  - a rota `GET /api/devices` responde `{ devices: opts.devices || [] }`;
  - a rota `POST /api/devices/:id` é registrada em `srv.devicePosts`;
  - `location.origin = 'http://127.0.0.1:1'`;
  - `FakeWS` ganha `onclose`, que o teste pode chamar.

**Testes** (`manage-v2.test.js`, seção `4 casca`):
- **Presença:**
  - `#sidebar` tem os 4 grupos, e `#sb-settings` tem um item por `settings-section` do HTML;
  - **ganchos de hoje:** uma lista fixa de ids do mapa (seção 1) está toda no `manage.html`, inclusive `device-grid`,
    `grid-live`, `save-state`, `f-title`, `f-col-span`, `insp-preview`, `menu-form`, `menu-confirm-ok`,
    `settings-modal`, `plugins-modal`, `tray-status`, `cfg-autostart`, `claude-hook-snippet` e `pairing-cards`;
  - **funções de hoje:** uma lista fixa de nomes (`typeof X === 'function'` no contexto) continua viva: `planMove`,
    `moveKey`, `selectKey`, `renderGrid`, `handleServerMessage`, `loadProfiles`, `describeTray`, `numberFieldError`,
    `loadPropertyInspector`, `renderPairingCards`, `installPluginFile` e `openSettings`.
- **Papel:**
  - com `session: { role: 'device', trusted: false, gerenciar: true }` e `config: { ui: { deckReloadMinutes: 5 } }`,
    `#autostart-section`, `#server-section` e `#sb-plugins` ficam `hidden`, e a linha de `obs.password` também;
  - com a sessão padrão, nada disso fica `hidden`.
- **Aparelhos:** dois `devices` falsos (um com `live` de tablet deitado, outro com `live: null`).
  - A lista mostra "Tablet deitado" e "sem prévia de tela".
  - Clicar o interruptor do primeiro gera `devicePosts` `[{ id, body: { gerenciar: true } }]`.
  - Como aparelho, o interruptor não existe (`hidden`).
- **4403:** `FakeWS.onclose({ code: 4403 })` gera um toast persistente (`duration: 0`) com "permissão", e
  `m.advance(5000)` não cria `WebSocket` novo.
- **Sem marca:** o `manage.html` e o `manage.js` não têm `/macOS|SF Pro|SF Symbols|\bApple\b/`. O `manage.css` só pode
  ter `-apple-system` na pilha de fonte.
- **Piso:** o `manage.css` não tem `color-mix(`; cada `user-select:` tem `-webkit-user-select:` na mesma regra; o
  `manage.js` não tem `addEventListener('mouse`.

**Passos:**
- [ ] **1.** Fake e seção 4. **Expected (RED):** `FAIL #sidebar tem os 4 grupos`.
- [ ] **2.** Implementar o HTML, o CSS e o JS.
- [ ] **3.** Rodar `manage-v2.test.js`, `manage-reorder.test.js`, `manage-sync.test.js`, `deck-hello.test.js`,
  `settings-fields.test.js`, `tray-status.test.js`, `claude-server.test.js`, `autostart.test.js`,
  `deck-stage.test.js`, `deck-version.test.js` e `no-external-assets.test.js`. **Expected:** todos verdes, **sem
  editar** os testes existentes.
- [ ] **4.** Suíte toda. **Expected:** "Todos os 51 arquivos de teste passaram".
- [ ] **5.** Commit: `git add server/web/manage.html server/web/manage.css server/web/manage.js
  server/test/fake-manage-dom.js server/test/unit/manage-v2.test.js`, com a mensagem
  `feat(gerenciador): pele nova com barra lateral, Aparelhos com permissão e papel pela sessão`.

---

### Tarefa 5: canvas com o deck real e a camada de alvos

**Arquivos:**
- Modificar `server/web/manage.html`, `manage.css` e `manage.js`.
- Modificar `server/test/fake-manage-dom.js` e `manage-v2.test.js`.

**Interfaces:**
- **Consome:**
  - a prévia da Tarefa 3, com as mensagens `ready` e `layout`, e as entradas `server`, `page`, `safe` e `relayout`;
  - `fitKeys`, `gridMetrics`, `cellFromPoint` e `renderGrid`;
  - `handleServerMessage` (`loadProfile`, `updateKey`, `profileList`) e `editingProfile()`;
  - o `MatDeckLayout.simular` e o `EXEMPLOS['tablet-deitado']`.
- **Produz, no `manage.html`:** dentro do `.device-bezel`, antes do `#device-grid`, vai
  `<iframe id="deck-frame" src="index.html?previa=1" title="Prévia do deck" tabindex="-1" aria-hidden="true"></iframe>`.
  O caminho é relativo, como exige o `no-external-assets`.
- **Produz, no `manage.css`:**
  - `#deck-frame { pointer-events: none; transform-origin: 0 0; border: 0 }`;
  - o `#device-grid` usa `grid-template-columns: repeat(var(--cols), var(--key-size))`,
    `grid-template-rows: repeat(var(--rows), var(--key-size-h, var(--key-size)))` e `gap: var(--key-gap, 14px)`;
  - com `.device-wrap.has-deck`, o conteúdo das `.mkey` fica com `opacity: 0`, mas as bordas de seleção, arrasto,
    destino e recusa continuam visíveis. O fantasma (`pdrag-ghost`) continua opaco.
- **Produz, no `manage.js`:**
  - **`state.canvas = { screen: { w, h, safe }, ready, layout, scale }`.** No Grupo 1, a tela é um **parâmetro**:
    - vale o `live.viewport` do primeiro aparelho em linha com `live.classe === 'tablet-deitado'`;
    - senão, o `MatDeckLayout.simular(...EXEMPLOS['tablet-deitado'])`.
  - **`deckFrame()`:** devolve o `#deck-frame`.
  - **`postToDeck(type, extra) -> boolean`:**
    - só se `deckFrame().contentWindow` existe;
    - chama `postMessage({ matdeckPreview: 1, type, ...extra }, location.origin)`.
  - **`sendDocToDeck()`:**
    - manda `postToDeck('server', { msg: { event: 'loadProfile', ...editingProfile(), id: state.editingId } })`;
    - antes manda um `deckConfig` com o `ui.deck` e o tema escolhido no canvas (claro ou escuro, a partir do tema do
      gerenciador);
    - é chamada a cada `renderGrid` que muda o documento (debounce de 1 quadro, `setTimeout 0`).
  - **`onDeckMessage(ev)`:**
    - aceita só `ev.origin === location.origin`, `ev.source === deckFrame().contentWindow` e
      `ev.data.matdeckPreview === 1`;
    - `ready` marca `state.canvas.ready` e chama `sendDocToDeck()` e `postToDeck('safe', …)`;
    - `layout` grava o layout e chama `applyDeckGeometry()`.
  - **`applyDeckGeometry()`:**
    - age só se `layout.classe === 'tablet-deitado'` e `layout.grade.cols/rows` batem com o `editingProfile()`;
    - calcula `scale = min(wrapW / screen.w, wrapH / screen.h)`;
    - grava no iframe `width/height = screen` e `transform: scale(scale)`;
    - grava no `#device-grid` `left = grade.ox * scale`, `top = grade.oy * scale`, e `--key-size`, `--key-size-h` e
      `--key-gap` iguais a `cw`, `ch` e `gap` vezes `scale`, em px;
    - marca `.has-deck` no `#device-wrap`.
  - **`fitKeys()`** não faz nada se `state.canvas.layout` estiver aplicado. Sem ele, continua como hoje, quadrado com
    `KEY_GAP`.
  - **`gridGap()`:** devolve `parseFloat(--key-gap)` ou `KEY_GAP`. O `gridMetrics` e o `cellFromPoint` trocam a
    constante `KEY_GAP` por `gridGap()`. O `KEY_GAP` continua declarado, porque o fake o cita num comentário.
  - **Atualizações vivas:** o `handleServerMessage` do gerenciador repassa a `postToDeck('server', { msg })` os
    `updateKey` e `hardwareStats` do perfil que está no canvas. O `updateKey` só passa se `msg.profile ===
    state.editingId`, a mesma regra de hoje.
  - **O renderizador próprio (`buildKeyNode`) continua.** Ele desenha os alvos (invisíveis com o deck pronto), o
    fantasma e a reserva quando o iframe falha.
- **Produz, no `fake-manage-dom.js`:**
  - `opts.frame: true` dá ao `#deck-frame` um `contentWindow` falso com `posted: []`;
  - `m.deckSays(data)` faz `fireWindow('message', { origin: 'http://127.0.0.1:1', source: contentWindow, data })`;
  - o `gridEl._rect` passa a ler `--key-size-h` (com o `--key-size` como reserva) e `--key-gap` (com o `KEY_GAP` como
    reserva), e soma `left`/`top` do estilo à origem;
  - o `m.geom()` ganha `sizeH`, `pitchY` e `gap`, e o `cellPoint` usa `pitchX`/`pitchY`;
  - **sem `opts.frame`, os números são os de hoje.**

**Testes:**
- **Existentes:** `manage-reorder` (98) e `manage-sync` (34) passam **sem edição**. Sem `opts.frame`, nenhuma mensagem
  de layout chega, e vale o `fitKeys` quadrado com vão 14.
- **Novos** (`manage-v2`, seção `5 canvas`, com `frame: true`):
  - **`pronto → documento`:** depois de `m.deckSays({ matdeckPreview: 1, type: 'ready' })`, o `posted` contém
    `type: 'server'` com `msg.event === 'loadProfile'`, `msg.keys` igual às do `editingProfile()`, e um `type: 'safe'`.
  - **`alvo = bloco desenhado`** (modelo do `_dev/rects.js`):
    - calcule o layout com o próprio `layout.js` do repositório
      (`L.calcular({ tipo: 'perfil', … }, vp, { pele: 'v2', reservaTopo: 39 })` para um perfil 4×7 com blocos 2×2 e
      2×1) e envie como `layout`;
    - para cada tecla, o retângulo do `.mkey[data-index]` (pelo `cellPoint` dos cantos e `geom()`) vezes `1/scale`
      fica a até 1 px de `porId[id]`;
    - feito em 3 telas: 1024×768, 1180×820 e 1366×1024.
  - **`arrasto com célula não quadrada`:** depois do layout, `m.drag` do bloco 0 até a célula 9 gera o mesmo
    `moveKey` que a seção 5 do `manage-reorder` espera para o mesmo perfil.
  - **`mensagem estranha`:** `origin` diferente e `source` diferente não mudam `state.canvas.layout`.
  - **`ao vivo`:** um `handleServerMessage({ event: 'updateKey', profile: editingId, keyIndex: 2, key })` gera um
    `posted` `server` com o mesmo `msg`; com `profile` de outro perfil, não gera.

**Passos:**
- [ ] **1.** Seção 5 e fake. **Expected (RED):** `FAIL pronto → documento` (não há `posted`).
- [ ] **2.** Implementar.
- [ ] **3.** Rodar `manage-v2`, `manage-reorder`, `manage-sync`, `no-external-assets` e `deck-stage`. **Expected:**
  todos verdes, sem editar `manage-reorder`/`manage-sync`.
- [ ] **4.** Commit: `git add server/web/manage.html server/web/manage.css server/web/manage.js
  server/test/fake-manage-dom.js server/test/unit/manage-v2.test.js`, com a mensagem
  `feat(gerenciador): canvas com o deck de verdade no modo prévia e alvos do tamanho que o deck desenhou`.

> **Troca de gancho:** nenhuma. Se o implementador preferir pôr a geometria do deck também no caminho sem frame, a
> seção 6 do `manage-reorder` (os checks "fantasma translúcido…" e "vão dividido ao meio…") teria de trocar `g.size` e
> `14` por `g.size`/`g.sizeH`/`g.gap`. **Este plano não faz isso.**

---

### Tarefa 6: inspetor em grupos e biblioteca

**Arquivos:** `server/web/manage.html`, `manage.css` e `manage.js`, e o `manage-v2.test.js`.

**Interfaces:**
- **Consome:**
  - `renderInspector`, `editSelected`, `applySpanFromInspector`, `spanProblem`, `#span-hint` e `#param-span`;
  - `renderActions`, `renderActionItem`, `buildActionIndex`, `#action-groups`, `.aitem[data-action-id]`,
    `#action-search` e `assignAction` (o `defaultSpan` só vale para tecla vazia, que é o defeito 4b já testado).
- **Produz, no HTML e no CSS:**
  - o inspetor passa a ter `fieldset.insp-group`, nesta ordem: **Tecla** (título, badge), **Aparência** (ícone, envio,
    "imagem preenche", escala, 4 cores), **Ação** (ação, parâmetros, Property Inspector), **Tamanho e lugar**
    (`#param-span`, `#span-hint`, `#size-where`) e **Testar**;
  - os ids e os `<select>` de hoje não mudam.
- **Produz, no JS:**
  - **`sizeWhereText(classe) -> string`:** no tablet deitado, "Vale para o arranjo salvo (tablet deitado). Nas outras
    telas a tecla acompanha." O texto aparece em `#size-where` a cada `renderInspector`. No Grupo 2, a Tarefa 13 passa
    as classes derivadas.
  - **`spanProblem` mostrado em texto:** quando uma `<option>` está desativada, o motivo dela (o mesmo `title`, que fica)
    também vai para `#span-hint`. Hoje ele só aparece em `title`.
  - **Biblioteca como painel não modal de 360 px** (`aside.actions-panel` com a classe `is-library`):
    - `#btn-add` alterna `is-open`;
    - Esc fecha;
    - **`renderActionItem`** mostra o tamanho padrão (`.aitem-size`, "2×1") quando `defaultSpan` existe e é maior que
      1×1.

**Testes** (`manage-v2`, seção `6 inspetor e biblioteca`):
- os grupos existem na ordem certa, e `#f-title`, `#f-col-span` e `#f-row-span` estão dentro dos grupos certos
  (`closest('.insp-group')`);
- com o perfil 3×5 e uma tecla 1×1 no índice 4, encostada à direita, a opção `2` de `#f-col-span` vem desativada e
  `#span-hint` contém o mesmo texto do `title` dela;
- um `.aitem` de ação com `defaultSpan: { cols: 2, rows: 1 }` tem `.aitem-size` com "2×1";
- `#btn-add` alterna `is-open` no painel, e Esc fecha;
- `#size-where` contém "tablet deitado".

**Passos:** RED (`FAIL os grupos existem…`) → implementar → rodar `manage-v2`, `manage-reorder` (os checks de "Tamanho"
e de `title` da `<option>` continuam) e `manage-sync`. **Expected:** verdes. Commit do HTML, do CSS, do JS e do teste,
com a mensagem `feat(gerenciador): inspetor em grupos, motivo do tamanho visível e biblioteca com o tamanho padrão`.

---

### Tarefa 7: prateleira "Fora da face" e "Tirar X da face e crescer"

**Arquivos:** `server/web/manage.html`, `manage.css` e `manage.js`, e o `manage-v2.test.js`.

**Passo 0, antes de qualquer código:** confirmar que o `fora` sobrevive ao POST. Em `RAIZ`, com o servidor em processo
do `manage-permissions.test.js`:
- `POST /api/presets/teste { …perfil, fora: [{ title: 'X', actionId: 'discord:toggle_mute' }], baseRev: 0 }`;
- depois, `GET /api/presets/teste`.

**Expected:** o `fora` volta igual, porque o `presetManager.normalize` copia por espalhamento. Deixe esse check na seção
7 do `manage-permissions.test.js`.

Se não voltar, **pare** e devolva ao controlador. O Grupo 1 não mexe em `presetManager.normalize`, que a Tarefa 1 da
fase 3 está reescrevendo. A validação do `fora` fica na Tarefa 10.

**Interfaces:**
- **Forma de `doc.fora`:** `Array<Key sem index>`, com no máximo 40 itens.
  - Cada item é a tecla inteira como estava, com `colSpan`/`rowSpan`/`uid`, mas sem `index`.
  - Campo do documento opcional e aditivo. A V1 ignora.
- **Consome:** `spanProblem`, `canSpan`, `conflictReason`, `planRect`, `setKeySpan`, `applySpanFromInspector`,
  `markDirty`, `saveBody`, `beginPointerDrag`, `planMove` e `commitMovePlan`.
- **Produz:**
  - **`blockersFor(index, cols, rows) -> number[]`:** os índices das teclas que impedem a tecla `index` de crescer
    para `cols×rows`. Sai da mesma conta do `spanProblem`, sem duplicar a regra.
  - **`#grow-offer`:** fica no grupo "Tamanho e lugar".
    - Aparece quando o tamanho pedido está recusado **só** por ocupantes.
    - O botão diz "Tirar {nomes} da face e crescer" (`joinNames`).
    - Nada acontece sem o clique.
  - **`takeOutAndGrow(index, cols, rows)`:**
    - move cada bloqueador para `doc.fora` (o `unshift` deixa o mais novo primeiro);
    - limpa as células deles;
    - aplica o tamanho;
    - chama `markDirty()`;
    - mostra o toast "{nomes} foi para Fora da face", com Desfazer (Tarefa 8).
  - **`renderShelf()`:**
    - `#shelf` é a prateleira "Fora da face", abaixo do canvas, com um `.shelf-item[data-fora=i]` por item, desenhado
      pelo `buildKeyNode` (sem iframe);
    - fica escondida quando está vazia.
  - **`dropFromShelf(i, cell)`:** arrastar um `.shelf-item` (Pointer Events, com os mesmos `PDRAG_THRESHOLD_PX` e
    `PDRAG_HOLD_MS`) até uma célula recoloca a tecla **com o mesmo tamanho** pelo `planRect`. Se não cabe, recusa com
    o motivo (`showDragReason`) e o item fica na prateleira.
  - **Ocupante, para o "já está":** `MatDeckLayout.hasAction(k)`.

**Testes** (`manage-v2`, seção `7 prateleira`):
- **`sem clique nada sai`:** com a tecla 0 em 1×1 e a 1 ocupada, pedir 2×1 pelo `#f-col-span` deixa `fora` sem
  mudança e `keys[1]` como estava; `#grow-offer` aparece com o nome da tecla 1.
- **`com clique`:** depois do clique, `fora[0].title` é o título da tecla 1, `keys[0].colSpan === 2`, e o próximo
  `server.posts` leva `fora` e `baseRev`.
- **`volta arrastando com o mesmo tamanho`:** um item 2×1 em `fora`, arrastado até uma célula livre de 2×1, sai de
  `fora` e reaparece com `colSpan: 2`. Arrastado até uma célula sem espaço, fica, e `.pdrag-reason` diz o motivo.
- **`teclado`:** Enter num `.shelf-item` focado pega o item, as setas escolhem a célula e Enter solta. O
  `#grid-live` anuncia pegar e soltar.

**Passos:** passo 0 → RED (`FAIL sem clique nada sai: #grow-offer ausente`) → implementar → rodar `manage-v2`,
`manage-reorder` e `manage-sync`. **Expected:** verdes. Commit com a mensagem
`feat(gerenciador): crescer sobre tecla ocupada só com o clique em "Tirar da face", e a prateleira Fora da face`.

---

### Tarefa 8: Desfazer (50 passos por documento)

**Arquivos:** `server/web/manage.js`, `manage.html` (`#btn-undo` já existe) e `manage-v2.test.js`.

**Interfaces:**
- **Consome:** `markDirty`, `saveNow`, `adoptRev`, `hasSaveConflict`/`clearSaveConflict`/`keepLocalVersion`,
  `state.conflicts`, `handleServerMessage('loadProfile')`, `renderAll` e `toast`.
- **Produz:**
  - `const UNDO_LIMIT = 50;`
  - **`state.undo`:** um `Map` de id do documento para `string[]`, com os retratos JSON de `{ rows, cols, keys, fora }`.
  - **`pushUndo(docId)`:** chamada **antes** de cada mudança de usuário. Os pontos são `moveKey`, `swapKeys`,
    `setKeySpan`, `clearKey`, `assignAction`, `editSelected` (um passo por campo, juntando as digitações seguidas no
    mesmo campo em menos de 800 ms), `takeOutAndGrow`, `dropFromShelf` e `onGridChange`. Passa de 50, descarta o
    mais antigo.
  - **`undo()`:** tira o último retrato, aplica ao documento, chama `renderAll()` e `markDirty()`. A gravação sai com
    o `baseRev` atual, como qualquer edição.
  - **`#btn-undo`:** fica `disabled` com a pilha vazia.
  - **Ctrl+Z / Cmd+Z** no `document`, ignorado dentro de `input`, `textarea`, `select` e `[contenteditable]`.
  - **A pilha do documento é zerada** quando o gerenciador adota a versão do servidor: num conflito resolvido com
    "usar a do servidor", e num `loadProfile` vivo que substitui um documento sem edição local.
  - **O toast de consequência** (Tarefa 7) ganha `action: { label: 'Desfazer', run: undo }`. Se o `toast(message,
    opts)` atual não aceita ação, acrescente essa opção.

**Testes** (`manage-v2`, seção `8 desfazer`):
- **`51 passos guardam 50`:** 51 `moveKey`/`swapKeys` alternados deixam `state.undo.get(id).length === 50`.
- **`desfaz e grava`:** depois de um `moveKey(0, 5)`, `undo()` devolve `keys` ao retrato anterior (por `eq`), e,
  passado `m.advance(600)`, o `server.posts` tem um POST com `baseRev` igual ao `rev` adotado.
- **`Ctrl+Z`:** fora de campo, desfaz; com o foco em `#f-title`, não desfaz.
- **`conflito zera`:** com um 409 provocado como no `manage-sync`, escolher a versão do servidor deixa
  `state.undo.get(id)` vazio.
- **`documentos separados`:** mover no perfil A e no perfil B e desfazer em B não mexe em A.

**Passos:** RED (`FAIL 51 passos guardam 50: state.undo indefinido`) → implementar → rodar `manage-v2`, `manage-sync` e
`manage-reorder`. **Expected:** verdes. Commit com a mensagem
`feat(gerenciador): desfazer até 50 passos por documento, com botão e Ctrl+Z`.

---

### Tarefa 9: iPad (quebras 1100/900, botões de informação, saída da página, Property Inspector)

**Arquivos:** `server/web/manage.html`, `manage.css` e `manage.js`, e o `manage-v2.test.js`.

**Interfaces:**
- **CSS:**
  - abaixo de 1100 px (`@media (max-width: 1099px)`), o inspetor vira folha: `position: fixed`, embaixo, com 70% da
    altura, arrastável para fechar;
  - abaixo de 900 px (`@media (max-width: 899px)`), a barra lateral recolhe atrás do botão `#btn-sidebar`;
  - `touch-action: none` nas `.mkey` e nos `.shelf-item`, e `pan-y` nos `.aitem`, como hoje.
- **Botões de informação:**
  - **`infoButton(text) -> HTMLButtonElement`:** um `button.info-btn` com `aria-label="Mais informação"` e
    `aria-expanded`. O toque abre `.info-pop` com o texto, e um segundo toque ou Esc fecha.
  - Substituem os 16 `[data-tip]:hover::after` e os `title` que explicam: etiquetas do picker, tipo do `.aitem`,
    estado do plugin e atalhos.
  - **Fica:** o `title` da `<option>` desativada, que o `manage-reorder` confere. A explicação visível dele já está em
    `#span-hint` (Tarefa 6).
- **Saída da página:** o `flushAutosave` também roda em `pagehide` e em `visibilitychange` com `document.hidden`.
- **Property Inspector:** sem `state.session.trusted`, o `#pi-frame-wrap` não carrega. Mostra o `#pi-note` com "Os
  ajustes deste plugin abrem só no computador." O socket do Elgato escuta em `127.0.0.1`.
- **`isLocal`:** passa a ser `state.session.trusted`, e não o hostname. O PC aberto pelo IP da LAN conta como aparelho.

**Testes** (`manage-v2`, seção `9 iPad`):
- o `manage.css` tem `@media (max-width: 1099px)` com a regra do inspetor e `@media (max-width: 899px)` com a da
  lateral;
- o `manage.html` não tem `data-tip=`; o `manage.css` não tem `[data-tip]:hover`;
- no `manage.js`, os `title` gerados ficam numa lista fixa permitida (só a `<option>` de tamanho);
- há pelo menos 10 `.info-btn` depois do `renderAll`;
- disparar `pagehide` com edição pendente gera POST sem esperar os 600 ms;
- como aparelho (`session.trusted: false`), `loadPropertyInspector` não cria iframe e `#pi-note` aparece.

**Passos:** RED → implementar → rodar `manage-v2`, `manage-reorder`, `manage-sync` e a suíte toda. **Expected:** "Todos
os 51 arquivos de teste passaram". Commit com a mensagem
`feat(gerenciador): layout para o iPad com folha, lateral recolhida e botões de informação`.

**Fim do Grupo 1.** O gerenciador novo está pronto para perfis, no PC e no iPad com permissão, sem faces. Push no
branch do grupo. O merge com a fase 3 é do controlador (veja "Sobreposição com a fase 3").

---

## Sobreposição com a fase 3 (os dois saem de `36664c7`)

| Arquivo | Grupo 1 toca | Fase 3 toca | Regra |
|---|---|---|---|
| `server/src/index.js`, ramo `clientHello` | uma linha no topo (`Manage` → `_isManager`, `return`) | Tarefa 6 reescreve o ramo | No merge, a linha fica **antes** de tudo o que a fase 3 pôs. A Tarefa 11 a revê |
| `server/src/index.js`, guarda e rotas | guarda, `/api/config`, `/api/session`, `/api/devices/:id` | rotas `/api/faces` (Tarefa 5) | Não se cruzam. O `/api/faces` entra no `MANAGE_PATHS` só na Tarefa 10 |
| `presetManager.js` | **não toca** | Tarefa 1 (`normalize`, `savePreset`) | A validação do `fora` vai para a Tarefa 10, no `docModel.js` da fase 3 |
| `deckHello.js` e `deck-hello.test.js` | não toca | Tarefas 6 e 8 | nenhuma |
| `app.js` e `app.legacy.js` | modo prévia (topo, utilitários, `relayout`, fim do arquivo) | deck das faces (`faces.js`, `loadFace`, páginas) | Conflito certo no `app.legacy.js`. Resolva o `app.js` e **regenere** o legado; nunca mescle o legado à mão |
| `manage.html` | casca, Ajustes com ids | Tarefa 8 (`ui.deck.paginas`) | O campo novo da fase 3 entra na seção Dispositivos. A ordem exigida pelo `deck-hello` continua |
| `faces-server.test.js` | não toca | check "aparelho pareado: 403 em GET e POST" | O check continua válido, porque o aparelho dele não tem `gerenciar`. A Tarefa 10 acrescenta o caso com permissão |

---

# GRUPO 2: depende da fase 3 (roda depois do merge da fase 3)

**Consome da fase 3** (`fase3-servidor-final.md` e, quando existir, `fase3-deck.md`):
- **Rotas:**
  - `GET /api/faces` → `{ mesa, tocando, sistema }`, com `overridden`;
  - `GET /api/faces/:id`;
  - `POST /api/faces/:id` com `baseRev` → 200 `{ success, preset }`, ou 409 `{ conflict, preset }`;
  - `DELETE /api/faces/:id` → `{ restored, preset }`.
- **Endereço** `face:<id>`.
- **`docModel.js`:** `AJUSTE_CLASSES`, `normalizeAjuste`, `normalizeKeyExtras`, `isValidUid`.
- **`layout.js`:** `tipoDe(key)`, criado pelo deck da fase 3.
- **Mensagens:**
  - `loadFace { id, profile: 'face:<id>', name, rows, cols, keys, papel?, larga?, ajuste?, rev? }`;
  - `updateKey { profile: 'face:<id>', keyIndex, uid?, key }`;
  - `pageVisible { tipo, id }`;
  - `visibleFaceOf(ws)` e `hasCap`.
- **Deck:** `faces.js` e o nome com que o deck desenha uma face. Se o `fase3-deck.md` disser outro nome, use o dele.

### Tarefa 10: faces no editor

**Arquivos:**
- `server/web/manage.html`, `manage.js` e `manage.css`;
- `server/src/manageAccess.js` e `server/src/docModel.js` (o `fora`);
- `server/src/presetManager.js` e o `faceManager.js` (uma chamada cada);
- `server/test/fake-manage-dom.js`, `manage-v2.test.js`, `manage-permissions.test.js` e `faces-server.test.js`.

**Interfaces:**
- **`manageAccess.js`:** o `MANAGE_PATHS` ganha `GET /api/faces`, `GET /api/faces/:id`, `POST /api/faces/:id` e
  `DELETE /api/faces/:id`.
- **`docModel.js`:** **`normalizeFora(fora, rows, cols) -> array | undefined`**.
  - Só ficam itens objeto com ação (`hasAction`), no máximo 40.
  - `index` sai; `colSpan`/`rowSpan` são inteiros de 1 a 8; `uid` só se `isValidUid` e se não estiver em uso em
    `keys`.
  - Vazio devolve `undefined`.
  - O `normalize` dos presets e o das faces chamam a função quando `'fora' in data`.
- **`manage.js`:**
  - **`state.docKind`**, `'profile'` ou `'face'`, e **`state.faces`**, um mapa de id para documento.
  - **`editingDoc()`:** o documento no canvas. O `editingProfile()` **continua** e devolve o mesmo objeto, porque os
    testes e o fake o chamam.
  - **`docUrl(kind, id)`:** `/api/presets/<id>` ou `/api/faces/<id>`.
  - **`saveBody`, `adoptRev` e `postProfile` generalizados por `kind`,** com os mesmos nomes e a mesma assinatura para
    perfil. O 409 de face usa o mesmo `state.conflicts`, com a chave `face:<id>`.
  - **`adoptUids(saved)`:** depois de 200, copia o `uid` de cada tecla da resposta para a tecla local de mesmo
    `index`. O `ajuste` é indexado por `uid`.
  - **`renderSidebarFaces()`:** tira o `hidden` de `#sb-faces` e mostra uma linha por face, com o subtítulo "● no
    {aparelhos}", tirado de `devices[].live.pagina` (`tipo: 'face'`), ou "N blocos".
  - **`selectFace(id)`:** canvas com `kind: 'face'`. Manda ao iframe a face no formato que o deck da fase 3 desenha
    (`{ event: 'loadFace', ... }`) e põe `loadFace` em `PREVIEW_EVENTS` no `app.js` (Tarefa 3). O passo vai no
    commit, e o `app.legacy.js` é regenerado.
  - **Biblioteca da face:**
    - esconde o grupo de plugins;
    - marca `.aitem.is-on-face` com "já está na face" quando alguma tecla da face tem o mesmo `tipoDe` (pela tabela
      da fase 3) **e** a mesma ação.
  - **Restaurar o padrão de uma face:** o menu do documento chama `DELETE /api/faces/:id` e adota a resposta.
- **`fake-manage-dom.js`:**
  - `opts.faces` cria a rota `GET /api/faces`;
  - a rota `POST /api/faces/:id` usa o mesmo contrato de `rev` e 409 dos presets e entra em `srv.posts`, com
    `kind: 'face'`;
  - a rota `DELETE /api/faces/:id` existe.

**Testes:**
- **`manage-permissions`**, seção 10:
  - `managerAllowed` com `gerenciar` deixa passar `GET/POST/DELETE /api/faces[/mesa]`;
  - em processo, com `gerenciar`, `GET /api/faces` → 200;
  - sem `gerenciar` → 403. É o mesmo comportamento do check da fase 3, que continua.
- **`faces-server`**, um check novo em cada lado:
  - `POST /api/faces/mesa` com `fora: [tecla com ação, { title: 'sem ação' }, …41 itens]` grava só os itens com
    ação, até 40, sem `index`;
  - `POST /api/presets/x` com `fora` inválido descarta os itens ruins.
- **`manage-v2`**, seção `10 faces`:
  - as três faces aparecem na lateral, na ordem mesa, tocando, sistema;
  - `selectFace('tocando')` posta ao iframe um `server` com `event: 'loadFace'` e `profile: 'face:tocando'`;
  - mover um bloco gera POST em `/api/faces/tocando` com `baseRev`;
  - **409 numa face:** com o servidor falso adiantado, o aviso persistente aparece e `state.conflicts` tem a chave
    `face:tocando`; a edição local fica;
  - **`uid` adotado:** a resposta traz `uid: 'b1a2b3c4'` na tecla 3, e `editingDoc().keys[3].uid` passa a ser esse;
  - **biblioteca:** o grupo de plugins fica escondido na face e aparece no perfil; o `.aitem` de `discord:toggle_mute`
    na Mesa padrão tem `is-on-face`;
  - **perfis sem mudança:** os checks de `manage-reorder` e `manage-sync` seguem verdes.

**Passos:** RED (`FAIL as três faces aparecem…`) → implementar o servidor (`MANAGE_PATHS` e `normalizeFora`) → o
gerenciador → regenerar o legado → rodar `manage-v2`, `manage-permissions`, `faces-server`, `manage-reorder`,
`manage-sync`, `deck-preview` e a suíte toda. **Expected:** "Todos os N arquivos de teste passaram". Commit com a
mensagem `feat(gerenciador): faces no editor com rev, 409, uid adotado e biblioteca que sabe o que já está na face`.

---

### Tarefa 11: atualizações vivas das faces no gerenciador

**O furo, que é dúvida 1 ao controlador.** A decisão 3 do controlador pede que o gerenciador escute o `updateKey` com
`profile: 'face:<id>'`, sem mensagem nova. A decisão 2 deixa o hello `Manage` sem `_deck`. Mas a Tarefa 6 da fase 3
só manda o `updateKey` de face a quem passa em `visibleFaceOf(ws)`, que exige `_deck` com `caps` `'faces'` e
`pagina.tipo === 'face'`. Além disso, o `pageVisible` é ignorado sem `_deck`, e uma face fora do `liveProfileIds()`
não recebe telemetria. **Do jeito que está escrito, o gerenciador não recebe nada.**

**Saída proposta:** usa as mensagens que já existem e muda o servidor no mínimo.
- O gerenciador manda `{ event: 'clientHello', device: 'Manage', caps: ['faces'] }` (**campo novo no hello do
  gerenciador**). Depois manda `pageVisible { tipo: 'face', id }` quando o canvas troca de face, e
  `{ tipo: 'perfil', id }` quando volta a um perfil.
- **No servidor**, o desvio da Tarefa 1 passa a ser:
  ```js
  if (data.device === 'Manage') {
      ws._isManager = true;
      ws._manageView = { caps: hasCap(sanitizeDeckHello(data), 'faces') ? ['faces'] : [], pagina: null };
      if (ws._manageView.caps.length && !ws._facesSent) { ws._facesSent = true; for (const id of FACE_IDS) this.sendFace(ws, id); }
      return;
  }
  ```
  - O ramo `pageVisible` aceita `ws._manageView` no lugar de `ws._deck`.
  - O `visibleFaceOf(ws)` olha `ws._deck || ws._manageView`.
  - O gerenciador continua fora do `live`, porque o `liveDevices` filtra por `'layout'`, e fora da recarga periódica,
    porque `_isDeck` continua indefinido.
  - Assim, a face no canvas entra no `liveProfileIds()` e o canvas recebe telemetria e Contexto vivos.

**Arquivos:** `server/src/index.js`, `server/web/manage.js`, o `manage-permissions.test.js` e o `manage-v2.test.js`.

**Interfaces:**
- **Servidor:** o desvio acima, mais as duas trocas (`pageVisible` e `visibleFaceOf`).
- **Gerenciador:**
  - o `ws.onopen` manda o hello com `caps: ['faces']`, e manda o `pageVisible` do documento atual se ele for face;
  - o `selectFace` e o `selectProfile` mandam `pageVisible`;
  - no `handleServerMessage`:
    - **`loadFace`** atualiza `state.faces[id]` se aquela face não tem edição local (`dirty`/`saving`), e se é a face
      do canvas, repassa ao iframe. Com edição local, guarda como versão do servidor, para o 409;
    - **`updateKey`** com `msg.profile === 'face:' + id` da face no canvas atualiza `liveKeys` e repassa ao iframe;
      de outra face, é ignorado.

**Testes:**
- **`manage-permissions`**, em processo:
  - o soquete do gerenciador com `caps: ['faces']` recebe 3 `loadFace` e nenhum `deckConfig`;
  - depois do `pageVisible { tipo: 'face', id: 'sistema' }`, recebe `updateKey` de `face:sistema`. Para isso, use a
    telemetria falsa da seção 7 do `faces-server`;
  - um aparelho falso com deck V2 e o gerenciador no mesmo `_deviceId`: `listDevices()[0].live` continua o do deck;
  - `_isDeck` continua `undefined`.
- **`manage-v2`**, seção `11 vivas`:
  - o hello sai com `caps: ['faces']`, e `selectFace('mesa')` manda `pageVisible`;
  - um `updateKey` de `face:mesa` com a Mesa no canvas chega ao iframe; um de `face:tocando` é ignorado;
  - um `loadFace` com a Mesa suja não troca a edição local.

**Passos:** RED → servidor → gerenciador → rodar `manage-permissions`, `faces-server`, `deck-hello` e `manage-v2`.
**Expected:** verdes. Commit com a mensagem
`feat(gerenciador): a face no canvas recebe as atualizações vivas pelo hello e pelo pageVisible`.

---

### Tarefa 12: "Ver a face em" e Aparelhos no canvas

**Arquivos:** `server/web/manage.html`, `manage.js` e `manage.css`, e o `manage-v2.test.js`.

**Interfaces:**
- **Consome:** `MatDeckLayout.CLASSES`, `NOMES`, `EXEMPLOS`, `simular` e `classeDe`; `state.devices[].live`
  (`viewport`, `classe`, `pagina`); e o `state.canvas` da Tarefa 5.
- **Produz:**
  - **`viewInOptions() -> [{ classe, nome, screens: [{ kind: 'device'|'example', label, w, h, safe, deviceId? }] }]`:**
    - as 5 classes;
    - em cada classe, os aparelhos reais cuja tela medida cai nela pelo `classeDe(vp)`, nunca pelo nome;
    - depois, os exemplos do motor (e o largo 1180×820 no tablet deitado), sem repetir uma tela que um aparelho já
      tenha.
  - **`#btn-view-in` e `#view-in-menu`:**
    - a etiqueta de cada classe é "arranjo salvo", "automático" ou "ajustado". "Ajustado" aparece quando
      `doc.ajuste[classe]` existe;
    - o ponto verde mostra o aparelho ao vivo.
  - **`setCanvasScreen(screen)`:**
    - grava `state.canvas.screen`;
    - redimensiona o iframe, recalcula a escala e manda `safe` e `relayout`;
    - a faixa do sistema fica hachurada (`.sys-band`) fora do tablet deitado, nas áreas seguras.
  - **Classe derivada:** o `#device-grid` (CSS Grid) fica `hidden`, e entra `#derived-targets`, com um
    `.dtarget[data-uid]` por bloco, posicionado pelo `porId` × escala. As molduras de continuação têm
    `.page-frame[data-page]` e o rótulo "Página N · continuação".
  - **Perfil em classe derivada:** só muda de lugar. As alças de tamanho somem, e o "Tamanho e lugar" diz "O tamanho se
    muda no tablet deitado."
  - **Linha da barra (`#stage-summary`):**
    - "● ao vivo no X": o aparelho nesta tela **e** neste documento;
    - "X usa esta tela, com Y": o aparelho nesta tela com outro documento;
    - "exemplo de W × H": nenhum aparelho nesta tela.
  - **Clique num aparelho da lateral:** chama `setCanvasScreen` com a tela dele e realça a linha.

**Testes** (`manage-v2`, seção `12 ver em`):
- com `devices` falsos (um 1024×768 tablet, um 390×844 celular em pé), o `viewInOptions()` põe cada aparelho na sua
  classe e não repete o exemplo de mesma tela;
- escolher "Celular (em pé)" manda `safe` e `relayout` ao iframe e esconde `#device-grid`;
- com um `layout` do motor (calculado pelo `layout.js` para a Mesa padrão na classe `celular-empe`), cada
  `.dtarget` fica a até 1 px do `porId` × escala;
- o subtítulo traz "ao vivo no", "usa esta tela" ou "exemplo de", conforme `devices[].live.pagina`;
- nenhum texto do menu tem `undefined`, `NaN` ou `[object`;
- num perfil em `celular-empe`, as alças de tamanho estão ausentes.

**Passos:** RED → implementar → rodar `manage-v2`, `manage-reorder` e `manage-sync`. **Expected:** verdes. Commit com a
mensagem `feat(gerenciador): Ver a face em com as cinco classes, aparelhos reais e telas de exemplo`.

---

### Tarefa 13: ajuste por classe das faces

**Arquivos:**
- `server/web/manage.js`, `manage.css`, `app.js` e o `app.legacy.js` regenerado;
- `manage-v2.test.js` e `deck-preview.test.js`.

**Interfaces:**
- **Consome:** `doc.ajuste` e `AJUSTE_CLASSES` (o `tablet-deitado` é recusado), os `.dtarget` da Tarefa 12, `uid`,
  `pushUndo` e `markDirty`.
- **Produz, no deck:**
  - a mensagem de prévia `{ type: 'adjust', ajustes }` grava `previewAdjust`;
  - o `relayout` passa `opts.ajustes = previewAdjust` ao `calcular` **só em `PREVIEW`**, para o deck pareado não mudar;
  - se o deck da fase 3 já passa o `doc.ajuste` da face ao motor, a prévia usa o mesmo caminho e a mensagem só troca
    o valor.
- **Produz, no gerenciador:**
  - **`adjustBlock(classe, uid, { c, r, w, h, pagina })`:** arrastar ou redimensionar um `.dtarget` grava
    `doc.ajuste[classe].blocos[uid]`. Antes chama `pushUndo` e depois `markDirty`, e manda `adjust` ao iframe.
    - **Perfil:** só `c`, `r` e `pagina`, sem tamanho.
    - **Face:** com tamanho, mas o motor decide quem cede.
  - **`backToAuto(classe)`:** apaga `doc.ajuste[classe]`. Se o `ajuste` ficar vazio, ele sai do documento.
  - **Marcas:**
    - `.bpin` (alfinete) nos blocos ajustados;
    - `.cedeu` e `.cbadge` "−N linhas" em quem cedeu (comparando com o resultado sem ajuste, calculado pelo mesmo
      `layout.js`);
    - a faixa "ajustado nesta tela: X. O resto segue o automático." com o botão "Voltar ao automático".
  - **Aviso do 1º gesto:** "Criado um ajuste só no {classe}: … O tablet deitado não mudou.", com Desfazer.

**Testes:**
- **`manage-v2`**, seção `13 ajuste`:
  - arrastar um bloco da Tocando em `celular-empe` gera POST em `/api/faces/tocando` com
    `ajuste['celular-empe'].blocos[uid]` inteiro e válido; `keys` (o tablet deitado) não muda;
  - no tablet deitado, o mesmo gesto não cria `ajuste`;
  - "Voltar ao automático" tira a chave, e o POST vai sem `ajuste`;
  - o iframe recebeu `adjust` com o valor gravado;
  - o Desfazer volta ao automático;
  - **perfil em classe derivada:** o POST traz `ajuste` sem `w`/`h`. Se a dúvida 3 decidir "sem ajuste de perfil",
    este check vira "nada é gravado".
- **`deck-preview`:** com `adjust`, o `porId` do layout devolvido muda o bloco ajustado. Sem `PREVIEW`, a mensagem não
  existe.

**Passos:** RED → deck (regenerar o legado) → gerenciador → rodar `manage-v2`, `deck-preview`, `deck-layout` e a suíte
toda. **Expected:** "Todos os N arquivos de teste passaram". Commit com a mensagem
`feat(gerenciador): ajuste por classe nas telas derivadas, com alfinete, quem cedeu e Voltar ao automático`.

---

## Adições ao protocolo (todas aditivas, a sinalizar ao dono)

**HTTP:**
- **`POST /api/devices/:id` `{ name?, gerenciar? }`**, rota nova, só no PC.
- **`GET /api/session`** ganha `gerenciar`.
- **`GET /api/devices`** e o evento `devices` ganham `gerenciar` em cada aparelho.
- **`GET` e `POST /api/config`:**
  - para aparelho com permissão, a resposta vem sem os caminhos de `CONFIG_PC_ONLY`;
  - o `POST` com chave proibida dá 403 `{ forbidden: [...] }`.
- **`/manage*`** e as rotas do `MANAGE_PATHS` abrem para aparelho com permissão. No Grupo 2, o `/api/faces*` também.

**WebSocket:**
- **Código de fechamento `4403`** ("Permissão de gerenciar removida"), só no soquete do gerenciador.
- **O evento `devices`** também vai ao gerenciador de um aparelho com permissão (`broadcastManagers`).
- **O hello do gerenciador:**
  - Grupo 1: passa a ser tratado à parte, sem `_isDeck`, sem `_deck`, sem `deckConfig` e fora do `live`;
  - Grupo 2: ganha `caps: ['faces']`, e o gerenciador manda `pageVisible`. Ambas as mensagens são da fase 3; a mudança
    é **quem** pode mandá-las.

**`postMessage` entre o gerenciador e o deck da prévia** (mesma origem; interno, não é protocolo do servidor):
- **Do gerenciador ao deck:** `{ matdeckPreview: 1, type: 'server'|'page'|'safe'|'relayout'|'adjust', … }`.
- **Do deck ao gerenciador:** `{ matdeckPreview: 1, type: 'ready'|'layout', … }`.

**Dados:**
- `devices.json` ganha `gerenciar` por aparelho;
- `doc.fora` é novo no preset e na face (validado na Tarefa 10);
- **URL:** `index.html?previa=1` (fixada pela spec).

---

## Global Constraints

- **Gerenciador:** navegador atual (Safari atual no iPad). O iPad 2 e o Chrome 81 não precisam abrir o `/manage`.
- **Deck na prévia:** é o `app.js`/`app.legacy.js` de sempre, com o piso Safari 9 / Chrome 81.
  - Nada de sintaxe nova fora do que o `legacy-build` traduz.
  - O `app.legacy.js` é sempre regenerado, nunca editado.
- **Nada da Apple na interface:**
  - sem fonte baixada, sem SF Symbols e sem o texto "macOS", "SF" ou "Apple" em HTML ou JS;
  - a pilha `-apple-system, BlinkMacSystemFont, …` do CSS fica, como no deck e no gerenciador de hoje;
  - os ícones são os que já estão no repositório.
- **Sem dependência npm nova.**
- **Protocolo só aditivo:** o deck V1 e o Android não veem diferença nenhuma.
- **Segredos:**
  - o `GET /api/config` cru nunca vai a aparelho;
  - a filtragem é no servidor;
  - o `POST` de aparelho com chave proibida é recusado, e não ignorado.
- **O `manage.js` continua script único**, sem módulos ES, com os nomes de topo que o `fake-manage-dom` e os testes
  usam: `state`, `editingProfile`, `menuMode`, `confirmKind`, `handleServerMessage`, `planMove`, `moveKey` e os da
  tabela 2.2 do mapa.
- **Ganchos de teste mantidos:**
  - `#device-grid` > `.mkey[data-index]` em `"N / span M"`, `--key-size`, `pdrag-ghost`, `grid-drop-target` e
    `grid-drop-shift`;
  - `describeTray`, `numberFieldError` e o trecho contíguo de `CLAUDE_HOOK_EVENTS` … `btn-claude-copy`;
  - os `data-path` estáticos, `#cfg-autostart` sem `data-path`, e a ordem Dispositivos → Tema do deck;
  - `<meta charset="UTF-8">` e `layout.js` antes de `manage.js`.
- **Os arquivos novos do gerenciador usam o prefixo `manage.`,** por causa da guarda `p.startsWith('/manage.')`. Este
  plano não cria nenhum asset novo.
- **Nomes de código novos em inglês;** textos da interface em português.
- **Testes:** só Node, `vm` e DOM falso, sem navegador, e **nunca a porta 8888**. O `auth-http.js` (porta 8899) roda
  fora da CI.

## Review Focus

1. **`managerAllowed` e `MANAGE_PATHS`:** regex ancorada, nenhuma rota de plugin, PIN, aparelho, autostart ou
   reinício, e permissão lida do registro a cada pedido.
2. **`CONFIG_PC_ONLY`** cobre todo segredo, caminho e endereço dos DEFAULTS. O `POST` recusa, e a resposta do `POST`
   também vem filtrada.
3. **O modo prévia não toca a rede, o storage nem a recarga** (o `localStorage` é o do deck do PC). As mensagens
   precisam de origem **e** fonte.
4. **Camada de alvos:** sem layout do deck, a geometria é a de hoje (os 132 checks sem edição). Com o layout, os alvos
   ficam a até 1 px do bloco desenhado.
5. **Gerenciador fora do `live` e da recarga:** tirar a permissão fecha só o soquete do gerenciador. O Desfazer e o
   409 não revertem a edição de outro lugar.

## Decisões que a spec não fixava (custo se estiverem erradas)

1. **`gerenciar` no `devices.json`,** pela decisão 1 do controlador, e não em `config.devices`. É desvio da letra da
   spec. **Custo:** quem procurar no `config.json` não acha.
2. **`MANAGE_PATHS` libera Auto-Perfil (`/api/autodetect`), Spotify (`resolve`) e a leitura de Aparelhos. Fecha
   plugins inteiros (inclusive a leitura), PINs, `/apply`, o `discord/authorize` e o `/api/claude`.** **Custo:** uma
   linha por rota, se o dono quiser diferente.
3. **Os endereços (`obs.url`, `data.url`, `nextcloud.url`, `teamspeak.host`/portas, `fans.host`/`port`) são só do
   PC,** junto com os segredos e os caminhos. **Custo:** no iPad, o dono não troca o endereço do OBS.
4. **`POST /api/config` com chave proibida dá 403 inteiro,** sem gravar o resto. **Custo:** o gerenciador do iPad
   nunca manda essas chaves, porque as linhas delas ficam escondidas, então só afeta clientes feitos à mão.
5. **Renomear aparelho é só no PC,** e o aparelho não se renomeia. **Custo:** uma condição.
6. **Tirar a permissão fecha só o soquete do gerenciador, com o código 4403,** e o deck daquele aparelho continua.
   **Custo:** nenhum relevante.
7. **O `devices` ao vivo vai também ao gerenciador do iPad com permissão,** mas o `pairing` (PINs) não. **Custo:** o
   iPad vê os IPs dos outros aparelhos pareados.
8. **O renderizador próprio (`buildKeyNode`) fica:** ele desenha alvos invisíveis, o fantasma e a reserva quando o
   iframe falha. **Custo:** dois desenhos da mesma tecla na memória. Tirar depois é limpeza.
9. **No Grupo 1, a tela do canvas é a do primeiro tablet deitado em linha, ou o exemplo do motor.** O "Ver a face em"
   é Grupo 2. **Custo:** até o Grupo 2, o canvas mostra só o tablet deitado.
10. **A prateleira vale também para perfis** (`doc.fora` no preset). **Custo:** um campo novo no `presets.json`, que a
    V1 ignora.
11. **O tema do canvas segue o claro ou escuro do gerenciador** (dia ou noite), e não a hora. **Custo:** para ver a
    madrugada, o dono abre o deck.
12. **Explicação visível do tamanho em `#span-hint`,** e o `title` da `<option>` fica (teste). **Custo:** texto
    repetido para quem passa o mouse.

## Dúvidas (só o controlador decide)

1. **Atualizações vivas das faces (Tarefa 11).** As decisões 2 e 3 do controlador não fecham com a Tarefa 6 da fase 3:
   sem `_deck`, o gerenciador não recebe `updateKey` de face. Proponho `ws._manageView` (hello com `caps: ['faces']` e
   `pageVisible`), aceito pelo `visibleFaceOf` e pelo ramo `pageVisible`, sem `_isDeck` e fora do `live`. **Aceita? Ou
   prefere uma mensagem nova só do gerenciador?**
2. **`doc.fora`:** a forma proposta é a tecla sem `index`, até 40 itens, validada na Tarefa 10. **Valida já no Grupo 1
   (mexendo no `presetManager.normalize` junto com a fase 3), ou deixa passar sem validação até o merge, como
   proposto?**
3. **Ajuste de perfil por classe.** O motor aplica `ajustes` só no `derivar` (faces). O `perfilRefluxo` e o
   `tabletProfile` ignoram. A spec quer que um perfil em classe derivada "só mude de lugar", o que pede trabalho **no
   motor**, e nenhuma fase é dona disso. **Opções:** (a) a Tarefa 13 deixa perfis em classe derivada só para ver,
   sem gravar; (b) uma tarefa nova de motor antes da 13. Recomendo (a) nesta versão.
4. **O teste do `auth-http.js`** fica fora da CI (IP de LAN). **Basta a cobertura pura e a em processo (com o
   `classifyRequest` trocado) para dar a permissão por pronta, ou o dono quer rodar o `test:integration` antes do
   merge?**
5. **Vale perguntar ao dono:**
   - o texto "Pode gerenciar" no interruptor;
   - o aviso do 4403;
   - a troca de "Windows/macOS" por "outros sistemas" na nota de plugins.


---

## Decisões do controlador sobre o mapa `fase4-mapa-gerenciador.md` (11/12/2026)

Estas decisões valem por cima do mapa e do rascunho quando o plano da fase 4 for montado, depois dos planos da fase 3.

1. **A permissão `gerenciar` mora no `DeviceRegistry` (`devices.json`, modo 0600), ao lado do token. Não fica em
   `config.devices[id].gerenciar`.** É desvio da letra da spec, a sinalizar ao dono no relatório. A intenção da spec
   continua: a permissão só é dada e tirada no PC.
   - **Motivo:** o `config.update` ignora seções fora dos `DEFAULTS`. O POST `/api/config` é a porta genérica, e um
     aparelho com `gerenciar` poderia dar a permissão a si mesmo ou a outro se ela morasse no config. O registro já é
     por aparelho, é 0600 e não passa pelo POST genérico.
   - **O que entra:**
     - `publicView` com `gerenciar`;
     - a rota só de loopback `POST /api/devices/:id` `{ name?, gerenciar? }`;
     - os sockets do aparelho fecham quando a permissão sai.
   - **Custo se errado:** quem editar o `config.json` à mão não acha a permissão ali; ela está no `devices.json`.
2. **O `_deck` do gerenciador** (minor B7): o hello `{ device: 'Manage' }` não marca `_isDeck`/`_deck`. O teste é o do mapa
   (Tarefa 1, "hello do gerenciador não entra no live").
3. **Atualizações vivas das faces no gerenciador** (decisão 8 da fase 3): o gerenciador escuta o `updateKey` com
   `profile: 'face:<id>'` só da face que está no canvas. Sem mensagem nova.

## Respostas do controlador às dúvidas do plano (12/12/2026, 0h)

4. **Faces vivas no gerenciador** (dúvida 1): aceito `ws._manageView`, um estado próprio do soquete do gerenciador.
   Não entra mensagem nova e ele fica fora do `live`. O `updateKey` de face vai também ao soquete cujo `_manageView`
   mostra aquela face. A decisão 3 acima fica substituída por esta.
5. **`fora` sem validação no servidor até o grupo 2** (dúvida 2): aceito.
6. **Perfis em classe derivada só para ver nesta versão, sem gravar ajuste** (dúvida 3): aceito. Custo se errado: o dono
   não corrige o perfil no celular pelo gerenciador.
7. **`auth-http.js`** (dúvida 4): o controlador roda esse teste antes do PR final, numa instância isolada. Não é passo
   de tarefa.
8. **Textos** (dúvida 5): ficam os do plano ("Pode gerenciar" e o aviso de permissão removida). O dono pode trocar na
   revisão.
