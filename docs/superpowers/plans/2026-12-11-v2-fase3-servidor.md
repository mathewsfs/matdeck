# MatDeck V2, fase 3 (Faces), parte do servidor: plano de implementação (FINAL)

> **Para agentes:** SUB-SKILL OBRIGATÓRIA: superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans. Os passos usam caixas (`- [ ]`).

**Spec:** `docs/superpowers/specs/2026-12-10-v2-identidade-apple-design.md`. Seções usadas: decisões 3, 4 (`pageVisible` e
`ui.deck.paginas`) e 6 (Contexto), "Modelo de dados", "Protocolo" e "Testes" (`faces-server.test.js`).

**Base da conferência.** Este plano foi conferido contra `98a6797`, a ponta da fase 2 até a Tarefa 8, numa worktree
destacada. Os nomes de função, de variável e de arquivo abaixo são os do código. As decisões do controlador de 11/12/2026
(`fase3-decisoes-controlador.md`, de C1 a C10) já estão no texto das tarefas, com dois ajustes que voltam ao controlador:
- a C2 (série da RAM) foi aplicada **só às faces** (decisão 24 e dúvida 1);
- a C5 (`tipoDe`) fica no `layout.js`, mas o servidor não a consome nesta fase (decisão 29).

**Consome, sem implementar.** A fase 3 roda numa worktree própria que sai da ponta da fase 2, depois das Tarefas 9 a 12,
e usa o mesmo `run-suite.sh`.
- **Parte A, Tarefa 5, com as correções do ledger** (`server/src/presetManager.js`):
  - `savePreset(id, data)` → `{ ok, error?, conflict?, rev?, preset? }`:
    - o `rev` lido chega em `data.baseRev`;
    - `baseRev` inteiro menor que `revOf(id)` dá `conflict` com `preset: current || null`;
    - `baseRev` nunca é gravado.
  - `revOf(id)`: o `rev` do preset, ou o da lápide.
  - `deletePreset(id)` → `{ ok, error? }`: grava a lápide `rev + 1` em `revsPath` (`<arquivo>.revs.json`).
  - `init()`: pula `this.reservedIds.has(key)` e **sempre termina em `save()`**, ou seja, regrava o arquivo a cada
    partida. Exceção: com o arquivo ilegível, ele é renomeado para `.corrompido-<ts>` e o `init()` sai sem gravar.
  - `static isValidId(id)`: `/^[a-z0-9][a-z0-9_-]{0,40}$/`. O ":" não passa.
- **Parte B, Tarefas 1 e 2:**
  - `server/web/layout.js` (UMD): `hasAction(k)`, `blockIds(keys)` e `CLASSES`. O `blockIds` recusa uid vazio, uid com a
    forma `k<n>` e uid que seja nome do `Object.prototype` (`constructor`, `__proto__`, `toString`…).
  - `server/test/fixtures/layout-faces-previa.json`: `{ mesa, tocando, sistema, perfil }`. Cada face é
    `{ id, nome, base: { cols, rows }, larga: { cols, rows }, blocos: [{ id, tipo, prio, base: [c, r, w?, h?],
    larga: [...], k?, formas? }] }`.
- **Parte B, Tarefas 7 e 8.** Exports do `server/src/deckHello.js`: `sanitizeDeckHello`, `liveDevices`,
  `wantsDeckConfig(deck)` (recebe o `_deck`, não o soquete) e `deckConfigFor(ui)`.
  - **`sanitizePage(p)` já existe, mas é privada e aceita qualquer id de face**: a Tarefa 6 exporta e aperta.
  - **No `index.js`, ramo `clientHello`:**
    - `ws._isDeck = true` vale para **qualquer** hello, inclusive o do gerenciador;
    - `ws._deck = sanitizeDeckHello(data)` **sobrescreve tudo** a cada hello;
    - `if (wantsDeckConfig(ws._deck)) this.send(ws, this.deckConfigMessage())`;
    - `broadcastTrusted({ event: 'devices', … })` quando há `ws._deviceId`.
  - **Também no `index.js`:** `listDevices()`, `deckConfigMessage()` e `setupDeckConfig()`.
  - **Clientes reais:**
    - o deck V2 manda `caps: ['layout']` em todo hello, mesmo antes do primeiro layout (`helloPayload` no `app.js`);
    - o gerenciador manda `{ device: 'Manage' }` sem `caps` (`manage.js`, `ws.onopen`);
    - o Android manda `device: Build.MODEL` sem `caps`.

**Sobreposição com a fase 2 (as Tarefas 9 a 12 estão rodando na worktree `int` enquanto este plano é escrito):**
- **Tarefa 9 (tema):** mexe em `config.js` (`DEFAULTS.ui.tema`, `temaHorarios`), em `deckHello.js` (`deckConfigFor` com
  `tema`/`temaHorarios`; pelo ledger, o tema também pode ter ido para o `deckConfigMessage()` do `index.js`), em
  `manage.html` e em `deck-hello.test.js` (checks do tema, inclusive um `eq` do `deckConfigFor` inteiro).
- **Tarefa 12:** muda a dica do campo `cfg-ui-deck-perfil-celular` no `manage.html` e o `fluxoPerfil` do `layout.js`.
- **Regra para as Tarefas 6 e 8:**
  - consumir o que a Tarefa 9 deixou em `deckConfigFor` e no ramo `clientHello`, achando pelo nome;
  - não reescrever corpo nenhum da fase 2;
  - acrescentar ao lado.
  O que fazer quando o `deckConfig` já tiver `tema` está na Tarefa 8.

**Fora deste plano.** Ficam com o plano do deck: o `faces.js`, o deck (`app.js` e `app.legacy.js`) e o motor, inclusive o
`tipoDe(key)` do `layout.js` (C5). O que eles recebem está em "Contrato com o plano do deck". As atualizações vivas das
faces no gerenciador ficam para o plano da fase 4 (C8); a fase 3 só garante o `updateKey` com `profile: 'face:<id>'`.

**Convenções:**
- `RAIZ` = a worktree de execução da fase 3 que o controlador indicar. Nunca o checkout principal: o `PresetManager`
  regrava o `server/data` a cada partida.
- `SUITE=<scratchpad>/v2/wt/run-suite.sh`.
  - Um arquivo: `bash "$SUITE" "$RAIZ" faces-server.test.js`.
  - A suíte toda: `bash "$SUITE" "$RAIZ"`.
- Ache o código pelo **nome da função**. As Tarefas 9 a 12 da fase 2 deslocam linhas do `index.js`, do `deckHello.js` e
  do `deck-hello.test.js`.
- **Linha final de cada teste:**
  - `faces-server`, `preset-rev`, `darwin-server`, `claude-*`, `profiles-platform`, `data-assistant`, `settings-fields`
    e `deck-reload`: "Todos os checks passaram".
  - `deck-hello`, `fader-echo`, `stat-hysteresis`, `demand` e `hardware-vendors`: "Tudo OK".
  - A suíte inteira: "Todos os N arquivos de teste passaram". N é a contagem da ponta da fase 2 mais 1, pelo
    `faces-server.test.js`. Em `98a6797` eram 47, antes dos arquivos novos das Tarefas 9 a 12.

## Global Constraints

- **Testes só com Node, sem navegador.** Servidor em processo no molde do `deck-reload.test.js` e do `deck-hello.test.js`:
  - plataforma `darwin` com o helper falso;
  - `MATDECK_DATA_DIR` temporário;
  - porta aleatória (nunca 8888);
  - `MATDECK_TRAY=0`, `MATDECK_ELGATO=0`;
  - `MATDECK_CLAUDE_STATE_DIR` e `MATDECK_CLAUDE_HOOK_DIR` no temporário.

  Nunca tocar em `~/.var/app/br.com.matdeck.MatDeck`, em `~/.local/state/matdeck` nem no `server/data`.
- **Fixtures sintéticas** ("Sala A", "Pessoa 1", "T1"). Nada de sala, perfil, pessoa ou ícone do dono.
- **Protocolo só aditivo.**
  - `loadFace`, `updateKey` de face e `keyDown.part` só existem para quem anuncia `'faces'` em `caps`.
  - O deck V1, o gerenciador e o Android recebem o que recebem hoje, inclusive o `updateKey` do perfil.
  - A única diferença no fio para eles é o campo aditivo `stats.history.ramPercent` da mensagem `hardwareStats` (C2).
    Ninguém lê `history` hoje: conferido no `app.js`, no `app.legacy.js`, no `manage.js` e no Android.
  - O `stats:ram` dos perfis continua sem série (Tarefa 7).
- **Formato só aditivo.** Um `presets.json` gravado pela V2 abre igual na V1, que ignora `uid`, `prio`, `ajuste`, `rev` e
  `vista`. Nada maior que 5×8. Nenhuma tecla fora de `rows*cols`, nem na base nem na `larga`.
- **O `normalize` nunca grava padrão.** Sem `prio`, `ajuste`, `papel` ou `larga`, a tecla continua sem eles (o 50 da
  `prio` é do motor). O `showHardwareHud` que o `normalize` da V1 já grava continua nos perfis.
- **`key.uid`:**
  - é dado pelo servidor às teclas ocupantes que não têm um;
  - é único por documento, viaja ao mover e some ao limpar;
  - **vale se casa `/^[A-Za-z0-9_-]{1,32}$/` e se o motor o aceita como id** (`layout.blockIds([{ index: 0, uid }])[0]
    === uid`). Uma definição só: o servidor nunca guarda um uid que o motor trocaria por `k<index>`.
- **`key.prio`:** inteiro de 0 a 100. O `normalize` arredonda e limita, e apaga o que não for número.
- **`doc.ajuste`:** `{ <classe>: { blocos: { <uid>: { c, r, w, h, pagina } } } }`.
  - Classes aceitas: `tablet-empe`, `celular-empe`, `celular-deitado` e `celular-baixo`.
  - São descartados: `tablet-deitado`, classe desconhecida, `uid` que não é de ocupante e valor inválido.
  - Classe vazia some.
  - As `formas` da prévia não entram aqui: são regra do motor (C6).
- **Face:**
  - Forma: `{ id: 'mesa'|'tocando'|'sistema', name, rows, cols, keys, papel?, larga?, ajuste?, rev }`.
  - Grades: Mesa 4×6, Tocando 5×7, Sistema 4×6. A `larga = { rows, cols, keys }` tem uma coluna a mais.
  - `papel = { fundo: 'indigo'|'petroleo'|'capa'|'liso', imagem?: '/media/<nome>' }`. A imagem nunca vai embutida e
    tem o nome que o `POST /api/media` gera.
- **`rev`:**
  - o servidor numera (atual + 1);
  - o `rev` lido volta em `baseRev`;
  - `baseRev` inteiro menor que o atual dá 409 com o documento atual, sem gravar;
  - restaurar o padrão grava lápide.

  Vale para o `faces.json` como para os presets.
- **Endereço `face:<id>`** em `getProfileDefinition`. O ":" continua proibido em id de preset do dono.
- **Contexto:**
  - O tamanho vem do `colSpan`/`rowSpan` da tecla `context:auto`. O `updateKey` dela nunca leva `colSpan`, `rowSpan` ou
    `index`.
  - Alerta = terminal do Claude pede permissão, ou `hotFlags` com `cpu` ou `gpu` ligado (liga em 75 °C, desliga em
    72 °C; C1).
  - Chamada = o dono numa sala de voz. Calmo = nenhum dos dois. Alerta com chamada = alerta, com a sala como parte
    secundária.
  - Toque: sessão e pedido vão para a janela do terminal; a sala, para o Discord; a CPU, para a face Sistema.
  - Na V1, tecla comum com título.
- **Modo econômico, mudança mínima: nenhuma.** `updateDemand` e `setActive` ficam como estão, porque os coletores já
  ligam com qualquer cliente conectado. A fase 3 só muda **para quem** o estado vai (`liveProfileIds`, Tarefa 7).
- **Código:** CommonJS, nomes de código em inglês, sem dependência npm nova. Campos do documento e do protocolo em
  português, como a spec fixa (`papel`, `larga`, `ajuste`, `prio`, `pagina`, `vista`).
- **Commits:** por caminho explícito (nunca `git add -A`), Conventional Commits em português, terminando com
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nada de push, merge, tag ou Flatpak nas tarefas.
- **`/api/faces`** fica atrás da guarda global: só este PC, fora do `DEVICE_GET_PATHS`, como o `/api/presets`.

## Review Focus

1. **Face vazando para caminho de perfil.** Valem `switchProfile` por WS, `/api/profile/switch`, `/apply`,
   `switch:face:mesa`, `ui.autoProfiles` e `/visibility`. Todos recusam, e a V1 nunca recebe face em `loadProfile`.
   Teste na Tarefa 4.
2. **Cache velho quando a face volta a ficar visível** (`KeyUpdateCache`, `*LastSent`). Um valor igual ao de antes de
   sumir ainda chega. Teste na Tarefa 7.
3. **Visibilidade (decisão 3a do controlador).**
   - O hello do `onopen` costuma vir sem `pagina`: o soquete recebe as três `loadFace` e não recebe nenhum `updateKey` de
     face até o primeiro `pageVisible`.
   - Hello reenviado (troca de classe) não repete as três.
   - Com `pagina` de outra face, recebe uma `loadFace` fresca dela.
   - **Sem `pagina`, a página anterior fica**: o hello da rotação não apaga o que o `pageVisible` gravou.
   - Teste na Tarefa 6.
4. **`pageVisible` estranho:** sem hello, sem `'faces'`, com `tipo`/`id` inválido ou vazio, e soquete que fecha vendo uma
   face. Nada lança, ninguém recebe `loadFace`, e a face sai de `liveProfileIds()`. Testes nas Tarefas 6 e 7.
5. **Toque no Contexto:** parte que sumiu, parte desconhecida, `part` em tecla comum e `keyDown` sem `part` (V1). Nada
   lança; sem `part`, age a parte principal; o resto é ignorado. Teste na Tarefa 4.
6. **Espelho para as faces só do estado do dono do hub.**
   - A telemetria do perfil atual nunca vai para as faces pelo espelho, porque a definição do embutido não é a do preset
     que o sobrescreve.
   - Caso de teste: Principal sobrescrito com `stats:cpu` no índice 5, onde o embutido tem o mic. A Mesa visível não
     recebe estatística na tecla do mic.
   - Teste na Tarefa 7.
7. **`live` por aparelho (decisão 3b do controlador).**
   - O gerenciador do mesmo aparelho, aberto depois do deck, não troca o `live`.
   - O `pageVisible` e a troca de perfil com o aparelho na página Perfil atualizam o `live.pagina`.
   - Testes na Tarefa 6, puro no `deck-hello.test.js` e em processo no `faces-server.test.js`.
8. **A V1 recebe o mesmo `updateKey` de hoje:** o `stats:ram` de perfil fica sem `statHistory`. Teste na Tarefa 7.

## Contrato com o plano do deck

- **`clientHello` com `'faces'` em `caps`.** Uma vez por soquete, **depois do `deckConfig`**, chegam três mensagens
  `{ event: 'loadFace', id: 'mesa', profile: 'face:mesa', name, rows, cols, keys, papel?, larga?, ajuste?, rev? }`:
  - na ordem mesa, tocando, sistema;
  - com as `keys` decoradas;
  - mesmo com `paginas: 'so-perfis'`, porque quem decide o que mostrar é o deck.
- **`pagina` no hello.** O deck manda a página que de fato está à mostra (`{ tipo: 'face', id }` numa face), ou nada.
  - Hoje o `helloPayload` fixa `{ tipo: 'perfil', id: currentProfile }` depois do primeiro perfil: o plano do deck troca
    isso.
  - Hello sem `pagina` (ou com `pagina` inválida) não muda a página que o servidor já tinha para o soquete. No primeiro
    hello, isso quer dizer nenhuma.
- **`pageVisible`.** O deck manda `{ event: 'pageVisible', tipo: 'face'|'perfil', id }` depois do primeiro layout e a cada
  assentamento de página: deslize, toque nos pontinhos, volta do segundo plano.
  - Ao mudar para uma face, o deck recebe a `loadFace` fresca dela.
  - Só quem vê a face recebe o `updateKey` dela. Antes do primeiro `pageVisible` (e sem `pagina` no hello), nenhum
    `updateKey` de face chega.
  - Quando o perfil da página Perfil muda, o deck **não** precisa avisar: o servidor reescreve sozinho o id das páginas
    `perfil` no `switchProfile`.
- **A `larga` só posiciona.**
  - No disco, `larga.keys[i] = { index, uid, colSpan?, rowSpan? }`.
  - Na `loadFace`, cada tecla da larga vem mesclada com a da base de mesmo `uid` (decorada), com `baseIndex`. Os spans
    são os da larga: ausente vale 1, sem herdar da base.
  - `keyDown` e `updateKey` de face usam **sempre o índice da base**. O `updateKey` de face traz `uid` para o deck achar o
    bloco na larga.
  - O deck usa a larga quando a área útil tem largura ≥ 1100 e a face tem `larga`. Ocupante da base sem par na larga cai
    na continuação, e nada some (C7).
- **Toque numa parte:** `{ event: 'keyDown'|'keyUp', profile, keyIndex, part: '<tipo>' }`.
  - O cliente nunca manda `actionId`.
  - A parte com `alvo: 'face:sistema'` é navegação local, sem mensagem.
- **Tecla `context:auto` decorada:** `{ title, active, ctx: { estado: 'alerta'|'chamada'|'calmo', partes } }`.
  - As `partes` vêm em ordem de prioridade. O deck posiciona e descarta do fim o que não couber (a Mesa calma de
    madrugada fica vazia por decisão dele).
  - Formas (todas com `alvo: 'servidor'`, menos `cpuAlerta`):
    - `{ tipo: 'pedido', sessao, ferramenta }`;
    - `{ tipo: 'sessao', nome, estado, atividade, minutos, prontas }`;
    - `{ tipo: 'sessoes', lista: [{ nome, estado, atividade, minutos }], total, contagem: { trabalhando, esperando,
      prontas } }`;
    - `{ tipo: 'sala', nome, pessoas: [{ nome, eu, falando, mudo, surdo }], total }`;
    - `{ tipo: 'mic', mudo }`;
    - `{ tipo: 'cpuAlerta', rotulo: 'CPU'|'GPU', temp, uso, historico, limite: 75, alvo: 'face:sistema' }`.
  - O `limite` é o "liga" do `hotFlags`. O "80 °C" da prévia era texto de demonstração (C1).
- **`stats:ram` numa face** traz `statHistory` (até 60 amostras do % de RAM) e `statHistoryMax: 100`.
  - O `statMode` continua `'bar'`; o bloco grande da Sistema desenha o gráfico pela série (C2).
  - Nos perfis, nada muda.
- **`deckConfig.paginas`:** `'faces-e-perfis'` (padrão), `'so-perfis'` ou `'so-faces'`.
  - O `sanitizeDeckConfig` do deck passa a aceitar o campo; inválido vira `'faces-e-perfis'`.
  - O check de contrato "o deckConfig do servidor chega ao deck" do `deck-hello.test.js` passa a esperar `paginas` no
    commit do deck que o aceitar.
- **Tabela tipo ↔ ação.** Mora no `layout.js` como `tipoDe(key)`, e quem cria é o plano do deck (C5).
  - O tipo do motor sai da ação; a `vista` desempata os três "tocando agora".
  - O servidor não a consome nesta fase: decora e despacha pela ação.
  - Sugestão para o teste do deck: o `tipoDe` de cada tecla de `require('../../src/faceDefaults').DEFAULT_FACES` é o
    `tipo` do bloco de mesmo `uid` na fixture.

  | tipo | ação | `vista` |
  |---|---|---|
  | `hora` / `contexto` | `clock:big` / `context:auto` | |
  | `mic` / `surdo` / `falar` / `focar` | `discord:toggle_mute` / `toggle_deafen` / `ptt` / `open` | |
  | `agora` / `capa` / `faixa` | `player:now_playing` ou `spotify:now_playing` | ausente / `'capa'` / `'faixa'` |
  | `prev` / `pause` / `next` | `player:`, `spotify:` ou `media:` + `prev` / `play_pause` / `next` | |
  | `volume` | `vol_slider:*` | |
  | `grande` (cpu, gpu, ram) | `stats:cpu_temp`/`stats:cpu`; `stats:gpu_temp`/`stats:gpu`; `stats:ram` | |
  | `grandeIa` / `sessoes` | `ai:claude` / `claude:summary` | |
  | `tecla` | qualquer outra | |
- **Adições a sinalizar ao dono:**
  - mensagens novas: `loadFace` e `pageVisible`;
  - campos novos no protocolo:
    - `updateKey.uid` (com `profile: 'face:<id>'`);
    - `keyDown.part`;
    - `deckConfig.paginas` (C9);
    - `hardwareStats.stats.history.ramPercent`;
    - `statHistory` no `stats:ram` das faces;
  - arquivos novos na pasta de dados: `faces.json` e `faces.revs.json`;
  - campos novos no documento: `uid`, `prio` e `vista` (C10) na tecla, e `ajuste` no documento. Os `uid` entram no
    `presets.json` na primeira partida da V2;
  - chave nova: `ui.deck.paginas`;
  - rotas novas: `/api/faces`.

## Mapa de arquivos

| arquivo | papel | tarefas |
|---|---|---|
| `server/src/docModel.js` (novo) | `isValidUid`, `uid`, `prio`, `vista`, `ajuste`; ocupante = `layout.hasAction` | 1 |
| `server/src/presetManager.js` | `normalize(id, data, previous)`; `savePreset` passa o atual; gancho `acceptsStoredId` | 1, 3 |
| `server/test/fixtures/preset-normalize-v1.js` (novo) | `normalize` da V1 congelado (de `main`, `f6d05f6`) | 1 |
| `server/test/unit/faces-server.test.js` (novo) | uma seção por tarefa; da 4 em diante, servidor em processo | 1–7 |
| `server/src/actionCatalog.js` | grupo `faces` com `clock:big` e `context:auto` no fim de `STATIC_GROUPS` | 2 |
| `server/src/contextBlock.js` (novo) | estado, partes por face, título da V1, parte → ação (puro) | 2 |
| `server/src/faceDefaults.js` (novo) | `FACE_IDS`, `DEFAULT_FACES`, `faceAddress`, `faceIdOf` | 3 |
| `server/src/faceManager.js` (novo) | `FaceManager extends PresetManager` sobre `faces.json` | 3 |
| `server/src/claudeSessions.js` | `sessionsSummary()`, `focusSession(session)` | 4 |
| `server/src/index.js` | endereço `face:`, guardas, decoração, despacho, rotas, protocolo, laços de telemetria | 4–8 |
| `server/src/deckHello.js` | `sanitizePage` exportada e apertada, `hasCap`, `liveDevices` só com `'layout'`; `paginas` | 6, 8 |
| `server/test/unit/deck-hello.test.js` | checks do `live` migrados e novos; `paginas` | 6, 8 |
| `server/src/hardwareMonitor.js`, `server/src/platform/darwin/stubs.js` | série `ramPercent` (`HISTORY_KEYS` no stub) | 7 |
| `server/test/unit/hardware-vendors.test.js` | `collect` preenche a série da RAM | 7 |
| `server/src/config.js`, `server/web/manage.html` | `ui.deck.paginas` | 8 |

**Esqueleto do `faces-server.test.js`** (Tarefa 1). Cada tarefa acrescenta `section(nome, fn)`. Os `require` ficam dentro
das seções, para um módulo ausente derrubar só a sua. As seções 4 a 7 dividem o mesmo servidor: cada uma fecha os
próprios soquetes e não depende do perfil atual que a anterior deixou.

```js
// Faces da V2 no servidor: normalize (uid, prio, ajuste), faces.json, rotas, loadFace/pageVisible e o Contexto.
// Sem navegador: módulos puros e, da Tarefa 4 em diante, o servidor em processo (darwin + helper falso). Uso: node faces-server.test.js
'use strict';
const fs = require('fs'); const os = require('os'); const path = require('path');
const { isDeepStrictEqual: eq } = require('util');
let fails = 0; const out = console.log;
const check = (n, ok, extra) => { out((ok ? 'OK  ' : 'FAIL') + ' ' + n + (ok || extra === undefined ? '' : ' -> ' + JSON.stringify(extra))); if (!ok) fails++; };
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'matdeck-faces-'));
const sections = []; const section = (name, fn) => sections.push([name, fn]);
let srv = null, port = 0, fake = null;   // Tarefa 4 (bootServer)
// ... seções ...
(async () => {
    for (const [name, fn] of sections) { try { await fn(); } catch (e) { check(`${name}: sem exceção`, false, e.stack); } }
    out(fails ? `\n${fails} check(s) falharam` : '\nTodos os checks passaram');
    process.exitCode = fails ? 1 : 0;
    if (fake) await fake.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    if (srv) process.kill(process.pid, 'SIGTERM');   // encerra pelo shutdown do servidor, como o deck-reload.test.js
})();
```

---

### Tarefa 1: `uid`, `prio`, `vista` e `ajuste` no `normalize` dos presets

**Arquivos:**
- Criar: `server/src/docModel.js`, `server/test/fixtures/preset-normalize-v1.js` e
  `server/test/unit/faces-server.test.js`.
- Modificar: `server/src/presetManager.js` (`normalize` e `savePreset`).

**Interfaces:**
- **Consome:**
  - `require('../web/layout.js')`: `hasAction(k)` e `blockIds(keys)`;
  - `PresetManager.savePreset`, `revOf` e `init()`, que já regrava o arquivo a cada partida. Por isso "a partida grava
    os `uid` sem subir o `rev`" sai sozinho do `normalize` chamado no `init`, sem código novo ali.
- **Produz, em `docModel.js`:**
  - `AJUSTE_CLASSES = ['tablet-empe', 'celular-empe', 'celular-deitado', 'celular-baixo']` e `VISTAS = ['capa', 'faixa']`.
  - `isValidUid(u) -> boolean`: string que casa `/^[A-Za-z0-9_-]{1,32}$/` e que o motor aceita como id
    (`layout.blockIds([{ index: 0, uid: u }])[0] === u`). Recusa `k<n>`, `constructor`, `__proto__`, `toString` etc.
  - `isOccupant(key)` = `!!key && layout.hasAction(key)`.
  - `newUid(used: Set) -> string`: `'b' + crypto.randomBytes(4).toString('hex')`, repetido até sair do `used`.
  - `normalizeKeyExtras(keys, previousKeys?) -> keys`, devolvendo cópias. **Duas passadas**, para uma tecla movida nunca
    perder o `uid` para a tecla nova posta no lugar dela:
    1. Ocupantes com `uid` válido, em ordem de índice: o primeiro fica com ele; os repetidos perdem.
    2. Ocupantes sem `uid` aceito herdam o da tecla gravada no mesmo índice. Só se ela era ocupante, o `uid` dela é
       válido e ninguém o está usando. Senão, `newUid`.
    - Tecla que não é ocupante perde o `uid`.
    - `prio` finito vira `Math.min(100, Math.max(0, Math.round(p)))`; o resto sai.
    - `vista` só fica se estiver em `VISTAS`.
  - `normalizeAjuste(ajuste, keys) -> object | undefined`.
    - Ficam só as classes de `AJUSTE_CLASSES` com `blocos` objeto, e só os blocos cujo `uid` está no conjunto de `uid` dos
      ocupantes de `keys` (consulta por `Set.has`, nunca por `in`).
    - `c`, `r` e `pagina` são inteiros em [0, 99]; `w` e `h`, inteiros em [1, 99]. Campo inválido sai.
    - Bloco sem campo, classe sem bloco e `ajuste` sem classe saem (devolve `undefined`).
- **Produz, em `presetManager.js`:**
  - `normalize(id, data, previous?)`: depois das teclas densas, aplica
    `normalizeKeyExtras(preset.keys, previous && previous.keys)`. Se `'ajuste' in preset`, aplica `normalizeAjuste` e
    apaga o campo quando o resultado é `undefined`.
  - `savePreset` passa o `current` que já lê (`this.presets.get(id)`) como `previous`.

- [ ] **Passo 1: escrever a fixture e o teste.**
  - `preset-normalize-v1.js` exporta `normalize(id, data)`: cópia literal do método e de `LIMITS` de
    `git show main:server/src/presetManager.js`.
  - Cabeçalho: `// Cópia congelada do normalize da V1 (main f6d05f6): não editar; referência do faces-server.test.js`.

```js
section('1 normalize: uid, prio, vista, ajuste', () => {
    const PresetManager = require('../../src/presetManager');
    const V1 = require('../fixtures/preset-normalize-v1');
    const GEN = /^b[0-9a-f]{8}$/;
    const file = path.join(tmp, 'p1', 'presets.json'); fs.mkdirSync(path.dirname(file), { recursive: true });
    const onDisk = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ p: { name: 'P', rows: 3, cols: 5, rev: 4, keys: [
        { index: 0, actionId: 'discord:toggle_mute', title: 'T1' }, { index: 1, icon: 'mic' }, { index: 2, badge: '3', uid: 'sobra' },
        { index: 3, isSlider: true, tall: true }, { index: 5, actionId: 'a', uid: 'dup' }, { index: 6, actionId: 'b', uid: 'dup' },
        { index: 7, actionId: 'c', uid: 'k7' }, { index: 8, actionId: 'd', uid: '' }, { index: 9, actionId: 'e', uid: 'meu-bloco' },
        { index: 10, actionId: 'f', prio: 70.4 }, { index: 11, actionId: 'g', prio: 101 }, { index: 12, actionId: 'h', prio: -5, uid: 'constructor' },
        { index: 13, actionId: 'i', prio: '70', vista: 'capa' }, { index: 14, actionId: 'j', prio: null, vista: 'xyz' } ] } }));
    const pm = new PresetManager(file, []);
    const k = pm.get('p').keys; const U = k[0].uid;
    check('ocupante sem uid ganha um uid gerado', GEN.test(U) && GEN.test(k[3].uid));
    check('tecla vazia (só ícone, só badge) fica sem uid: limpar descarta', !('uid' in k[1]) && !('uid' in k[2]) && !('uid' in k[4]));
    check('uid válido fica; repetido, k<n>, nome do Object.prototype e vazio viram gerados', k[9].uid === 'meu-bloco' && k[5].uid === 'dup' && [6, 7, 8, 12].every((i) => GEN.test(k[i].uid)));
    const uids = k.filter((x) => x.uid).map((x) => x.uid);
    check('uid único no documento', new Set(uids).size === uids.length);
    check('prio arredonda, limita e apaga o que não é número; sem prio continua sem', k[10].prio === 70 && k[11].prio === 100 && k[12].prio === 0 && !('prio' in k[13]) && !('prio' in k[14]) && !('prio' in k[0]));
    check('vista só capa|faixa', k[13].vista === 'capa' && !('vista' in k[14]));
    check('a partida grava os uid sem subir o rev', GEN.test(U) && onDisk().p.keys[0].uid === U && onDisk().p.rev === 4);
    const pm2 = new PresetManager(file, []);
    check('uid estável ao reiniciar', GEN.test(U) && eq(pm2.get('p').keys.map((x) => x.uid || null), k.map((x) => x.uid || null)));
    const moved = clone(pm2.get('p')); moved.keys[4] = { ...moved.keys[0], index: 4 }; moved.keys[0] = { index: 0, actionId: 'nova' };
    let r = pm2.savePreset('p', { ...moved, baseRev: 4 });
    check('mover leva o uid junto, e a tecla nova posta no lugar ganha outro', r.ok && GEN.test(U) && r.preset.keys[4].uid === U && GEN.test(r.preset.keys[0].uid) && r.preset.keys[0].uid !== U, r.preset && r.preset.keys.slice(0, 5));
    const noUid = clone(r.preset); delete noUid.keys[4].uid; noUid.keys[1] = { index: 1, actionId: 'novo' };
    r = pm2.savePreset('p', noUid); const first = r.preset.keys[1].uid;
    check('POST sem uid herda o uid gravado no mesmo índice', GEN.test(U) && r.preset.keys[4].uid === U);
    r = pm2.savePreset('p', noUid);
    check('tecla nova postada duas vezes sem uid fica com o mesmo uid', GEN.test(first) && r.preset.keys[1].uid === first);
    const doc = clone(pm2.get('p')); const u = doc.keys[4].uid;
    doc.ajuste = {
        'tablet-deitado': { blocos: { [u]: { c: 0 } } },
        'celular-empe': { blocos: { [u]: { c: 1, r: 2, w: 2, h: 1, pagina: 0 }, fantasma: { c: 0 }, 'meu-bloco': { c: -1, w: 0, h: 1.5, pagina: 1 } } },
        'celular-deitado': { blocos: {} }, 'tablet-largo': { blocos: { [u]: { c: 0 } } }, 'celular-baixo': { blocos: { [u]: { c: '1' } } } };
    r = pm2.savePreset('p', doc);
    check('ajuste: recusa tablet-deitado e classe desconhecida, descarta uid inexistente e valor inválido, classe vazia some',
        eq(r.preset.ajuste, { 'celular-empe': { blocos: { [u]: { c: 1, r: 2, w: 2, h: 1, pagina: 0 }, 'meu-bloco': { pagina: 1 } } } }), r.preset.ajuste);
    r = pm2.savePreset('p', { ...doc, ajuste: { 'celular-deitado': { blocos: {} } } });
    check('ajuste sem nada válido some do documento (nunca grava {})', r.ok && !('ajuste' in r.preset));
    const strip = (d) => { const o = clone(d); for (const f of ['rev', 'ajuste']) delete o[f]; o.keys.forEach((x) => { for (const f of ['uid', 'prio', 'vista']) delete x[f]; }); return o; };
    const input = { name: 'V', rows: 3, cols: 5, keys: [{ index: 0, actionId: 'stats:cpu', colSpan: 9 }, { index: 3, isSlider: true, tall: true }, { index: 6, badge: 'x', colSpan: 2 }, { index: 44, title: 'fora' }] };
    const v2out = pm2.normalize('v', clone(input));
    check('sem os campos novos, a saída da V2 é a da V1', eq(strip(v2out), strip(V1.normalize('v', clone(input)))));
    check('a V1 lendo o arquivo da V2 chega ao mesmo documento', eq(strip(V1.normalize('v', clone(v2out))), strip(V1.normalize('v', clone(input)))));
});
```

- [ ] **Passo 2: rodar e ver falhar.** `bash "$SUITE" "$RAIZ" faces-server.test.js`.
  - Expected: FAIL em todos os checks de `uid`, `prio`, `vista` e `ajuste`. Só os dois últimos (comparação com a V1)
    passam: são controles.
  - Conferência:
    - uma sonda sobre `98a6797` rodou os nove primeiros checks e os dois controles: os nove falham e os controles
      passam;
    - os quatro do meio (herança pelo índice, tecla nova postada duas vezes e os dois de `ajuste`) não foram rodados.
      Pela leitura do `normalize` de `98a6797`, que copia o `data` e guarda campo desconhecido, eles também falham.
- [ ] **Passo 3: implementar** o `docModel.js`, com `const layout = require('../web/layout.js');` no topo, e o
  `normalize(id, data, previous)`.
- [ ] **Passo 4: rodar e ver passar** `faces-server.test.js`, `preset-rev.test.js`, `darwin-server.test.js` e
  `claude-server.test.js`. Expected: "Todos os checks passaram" nos quatro.
- [ ] **Passo 5: commit.**

```bash
git add server/src/docModel.js server/src/presetManager.js server/test/fixtures/preset-normalize-v1.js server/test/unit/faces-server.test.js
git commit -F - <<'EOF'
feat(servidor): uid estável, prioridade e ajuste por classe nas teclas dos perfis

- o normalize dá uid às teclas ocupantes, mantém o uid ao mover, herda pelo índice quem posta sem uid e descarta ao limpar
- uid válido é o que o motor aceita como id (nunca k<n> nem nome do Object.prototype)
- prio de 0 a 100, vista capa|faixa e ajuste só das quatro classes derivadas; nada é gravado como padrão

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Tarefa 2: catálogo (`clock:big`, `context:auto`) e o estado do Contexto

**Arquivos:** criar `server/src/contextBlock.js`; modificar `server/src/actionCatalog.js` (`STATIC_GROUPS`) e o teste.

**Interfaces:**
- **Produz, no catálogo.** No fim de `STATIC_GROUPS`, depois de `stats`, entra
  `{ id: 'faces', label: 'Hora e Contexto', icon: 'bell', actions }`, com duas ações:
  - `{ id: 'clock:big', label: 'Hora', icon: 'auto', kind: 'indicator', hint: 'Hora e data grandes, desenhadas no próprio
    aparelho', defaultSpan: { cols: 2, rows: 1 } }`;
  - `{ id: 'context:auto', label: 'Contexto', icon: 'bell', kind: 'indicator', hint: 'Muda sozinho: pedido do Claude ou
    CPU quente, sala de voz, ou as sessões; o tamanho não muda', defaultSpan: { cols: 2, rows: 2 } }`.

  Os ícones `bell` e `auto` existem no `icons.json`. O grupo `claude` é montado no `buildActionCatalog` (não em
  `STATIC_GROUPS`) e continua só com `claude:summary`.
- **Produz, em `contextBlock.js` (puro):**
  - **`sourcesOf({ summary, room, muted, hot }) -> src`.** O `summary` tem a forma do `claudeSessions.summary`:
    `sessions[]` com `id, name, state, tool, activity, notification_type, since` (`since` em segundos). Campos de `src`:
    - `pedido` = a 1ª sessão `waiting` com `notification_type === 'permission_prompt'`, ou `null`;
    - `sessoes` = as sessões menos a do pedido;
    - `sessao` = a 1ª `working` de `sessoes`, senão a 1ª `waiting`, senão `null`;
    - `contagem` = `{ trabalhando, esperando, prontas }`, contados **na lista**, com todas as sessões e nunca pelo
      `summary.counts`;
    - `sala` = `room && room.inVoice ? room : null` (forma do `discordRpc.roomSnapshot()`: `channelName`, `members[]`
      com `name, me, speaking, mute, deaf`);
    - `mudo = !!muted`;
    - `quente` = `hot.cpu ? 'cpu' : hot.gpu ? 'gpu' : null`. Só temperatura, pelo `hotFlags`; `ram`, `cpuUsage` e
      `gpuUsage` não contam.
  - **`contextState(faceId, src)`:** `'alerta'` se `pedido || quente`; senão `'chamada'` se `sala`; senão `'calmo'`.
  - **`contextParts(faceId, src) -> string[]`.** Face fora de `mesa|tocando|sistema` usa a tabela da Mesa.
    - `ALERTA`: mesa e tocando `[pedido?, cpuAlerta?]`; sistema `[pedido?]`. A Sistema não tem parte de temperatura,
      porque o bloco da CPU já acende (C4).
    - `COMPLEMENTO` (só no alerta) e `CALMO`: mesa `['sessao']`, tocando `[]`, sistema `['sessoes']`.
    - `CHAMADA`: mesa `['sala','sessao']`, tocando `['mic','sala']`, sistema `['sala','sessoes','mic']`.
    - Alerta sem sala: `[...ALERTA, ...COMPLEMENTO]`.
    - Alerta com sala: `[ALERTA[0], 'sala', ...CHAMADA sem 'sala', ...ALERTA.slice(1), ...COMPLEMENTO]`.
    - **`ALERTA` pode estar vazio** (Sistema só com temperatura): os `undefined` saem.
    - No fim, saem os repetidos e as partes sem dados (`sessao`/`sessoes` sem sessão).
  - **`contextKeyState(faceId, src, stats) -> { title, active, ctx: { estado, partes } }`.** Os dados seguem o Contrato:
    - `atividade = s.activity || s.tool || ''`;
    - `minutos = Math.floor(s.since / 60)`;
    - `prontas = contagem.prontas`;
    - `sessoes.lista` e `sala.pessoas` com até 8 itens (o `me` vira `nome: 'Você'`); `total` é o tamanho antes do corte;
    - `mic = { mudo: src.mudo }`;
    - `cpuAlerta` lê `stats.cpu`/`stats.gpu` (`temp`, `usage`) e `stats.history.cpuTemp`/`gpuTemp`, com `limite: 75`;
    - `active = estado === 'alerta'`;
    - `title` (V1) sai da 1ª parte: pedido `'Pede permissão'`; cpuAlerta `` `${rotulo} ${temp}°C` ``; sala, o nome;
      mic, `'Mic mudo'`/`'Mic aberto'`; sessao, o nome; sessoes, `'Claude Code'`; sem nenhuma, `'Contexto'`.
  - **`resolvePart(faceId, src, part) -> { focus } | { summary: true } | { actionId } | null`.**
    - Sem `part`, vale a 1ª parte. Parte fora de `contextParts` → `null`.
    - `pedido` → `{ focus: src.pedido }`; `sessao` → `{ focus: src.sessao }`; `sessoes` → `{ summary: true }`.
    - `sala` → `{ actionId: 'discord:open' }`; `mic` → `{ actionId: 'discord:toggle_mute' }`.
    - `cpuAlerta` → `null`, porque é navegação no aparelho.

- [ ] **Passo 1: acrescentar a seção 2.**

```js
section('2 catálogo e Contexto', () => {
    const { buildActionCatalog } = require('../../src/actionCatalog');
    const g = buildActionCatalog({}).groups.find((x) => x.id === 'faces');
    check('grupo faces com hora e contexto', !!g && g.actions.map((a) => a.id).join() === 'clock:big,context:auto', g);
    check('hora 2x1 e contexto 2x2, indicadores', !!g && eq(g.actions.map((a) => [a.kind, a.defaultSpan.cols, a.defaultSpan.rows]), [['indicator', 2, 1], ['indicator', 2, 2]]));
    check('grupo claude continua só com o resumo', buildActionCatalog({}).groups.find((x) => x.id === 'claude').actions.map((a) => a.id).join() === 'claude:summary');
    const C = require('../../src/contextBlock');
    const S = (id, state, extra) => ({ id, name: 'Sessão ' + id, state, activity: 'T1', since: 125, ...extra });
    const src = (P, Q, Sala) => C.sourcesOf({
        summary: { sessions: [P ? S('p', 'waiting', { notification_type: 'permission_prompt', tool: 'Bash' }) : null, S('w', 'working'), S('d', 'done')].filter(Boolean) },
        room: Sala ? { available: true, inVoice: true, channelName: 'Sala A', members: [{ name: 'Pessoa 1', me: true, mute: false }, { name: 'Pessoa 2', speaking: true }] } : { available: true, inVoice: false, members: [] },
        muted: false, hot: { cpu: !!Q, gpu: false, cpuUsage: true, ram: true } });
    const T = {
        mesa: ['sessao', 'pedido,sessao', 'cpuAlerta,sessao', 'pedido,cpuAlerta,sessao', 'sala,sessao', 'pedido,sala,sessao', 'cpuAlerta,sala,sessao', 'pedido,sala,sessao,cpuAlerta'],
        tocando: ['', 'pedido', 'cpuAlerta', 'pedido,cpuAlerta', 'mic,sala', 'pedido,sala,mic', 'cpuAlerta,sala,mic', 'pedido,sala,mic,cpuAlerta'],
        sistema: ['sessoes', 'pedido,sessoes', 'sessoes', 'pedido,sessoes', 'sala,sessoes,mic', 'pedido,sala,sessoes,mic', 'sala,sessoes,mic', 'pedido,sala,sessoes,mic'] };
    const combos = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
    for (const face of Object.keys(T)) combos.forEach(([P, Q, Sl], i) => {
        const s = src(P, Q, Sl);
        check(`partes ${face} P${P}Q${Q}S${Sl}`, C.contextParts(face, s).join() === T[face][i], C.contextParts(face, s));
        check(`estado ${face} P${P}Q${Q}S${Sl}`, C.contextState(face, s) === (P || Q ? 'alerta' : Sl ? 'chamada' : 'calmo'));
    });
    check('uso alto e RAM não alertam', C.contextState('mesa', src(0, 0, 0)) === 'calmo');
    check('perfil comum usa a tabela da Mesa', C.contextParts('meu-perfil', src(1, 0, 1)).join() === T.mesa[5]);
    const st = { cpu: { temp: 88, usage: 71 }, gpu: {}, history: { cpuTemp: [80, 88] } };
    const k = C.contextKeyState('mesa', src(1, 1, 1), st);
    check('V1: título da parte principal e aceso no alerta', k.title === 'Pede permissão' && k.active === true && k.ctx.estado === 'alerta');
    check('pedido traz a sessão e a ferramenta', eq(k.ctx.partes[0], { tipo: 'pedido', sessao: 'Sessão p', ferramenta: 'Bash', alvo: 'servidor' }), k.ctx.partes[0]);
    check('CPU quente leva à face Sistema, com limite 75', k.ctx.partes[3].rotulo === 'CPU' && k.ctx.partes[3].temp === 88 && k.ctx.partes[3].alvo === 'face:sistema' && k.ctx.partes[3].limite === 75);
    check('a sessão não repete a que fez o pedido; contagem vem da lista', k.ctx.partes[2].nome === 'Sessão w' && k.ctx.partes[2].prontas === 1);
    check('sala: o dono vira Você', k.ctx.partes[1].pessoas[0].nome === 'Você' && k.ctx.partes[1].total === 2);
    const mk = (since) => C.contextKeyState('mesa', C.sourcesOf({ summary: { sessions: [S('w', 'working', { since }), S('d', 'done')] }, room: { inVoice: false }, hot: {} }), st);
    check('mesmo minuto = mesmo conteúdo (sem updateKey a cada segundo)', eq(mk(125), mk(179)) && !eq(mk(125), mk(185)));
    check('sem sessão, a Mesa calma fica sem partes e com título Contexto', C.contextKeyState('mesa', C.sourcesOf({ summary: { sessions: [] }, room: {}, hot: {} }), st).title === 'Contexto');
    check('resolvePart: sem part age a principal', eq(C.resolvePart('mesa', src(0, 0, 1), undefined), { actionId: 'discord:open' }));
    check('resolvePart: pedido que já não existe = nada; parte desconhecida = nada; CPU = nada no servidor',
        C.resolvePart('mesa', src(0, 0, 0), 'pedido') === null && C.resolvePart('mesa', src(1, 0, 0), 'zzz') === null && C.resolvePart('mesa', src(0, 1, 0), 'cpuAlerta') === null);
    check('resolvePart: pedido foca a sessão que pede', C.resolvePart('mesa', src(1, 0, 0), 'pedido').focus.id === 'p');
});
```

- [ ] **Passo 2: rodar e ver falhar.** Expected:
  - `FAIL grupo faces com hora e contexto` e `FAIL hora 2x1 e contexto 2x2, indicadores`;
  - `OK grupo claude continua só com o resumo`;
  - `FAIL 2 catálogo e Contexto: sem exceção`, com `Cannot find module '../../src/contextBlock'`.
- [ ] **Passo 3: implementar** o grupo e o `contextBlock.js`.
- [ ] **Passo 4: rodar e ver passar** `faces-server.test.js` e `claude-catalog.test.js`. Expected: "Todos os checks
  passaram".
- [ ] **Passo 5: commit.**

```bash
git add server/src/actionCatalog.js server/src/contextBlock.js server/test/unit/faces-server.test.js
git commit -m "feat(servidor): ações de hora e Contexto no catálogo e o estado do Contexto por face" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Tarefa 3: `faces.json` (`FaceManager`) e as faces padrão

**Arquivos:**
- Criar: `server/src/faceDefaults.js` e `server/src/faceManager.js`.
- Modificar:
  - `server/src/presetManager.js`: gancho `acceptsStoredId(id)` no `init()`, no lugar do `this.reservedIds.has(key)`;
    na base, `acceptsStoredId(id) = !this.reservedIds.has(id)`. A mensagem de arquivo ilegível passa a usar
    `path.basename(this.dataPath)`, porque hoje ela diz "presets.json" fixo;
  - o teste.

**Interfaces:**
- **Consome:** `PresetManager` (Tarefa 1 e Parte A) e `layout-faces-previa.json`.
- **Produz, em `faceDefaults.js`:**
  - `FACE_IDS = ['mesa', 'tocando', 'sistema']`.
  - `faceAddress(id) -> 'face:' + id`.
  - `faceIdOf(address) -> id | null`, só para `/^face:(mesa|tocando|sistema)$/`.
  - `DEFAULT_FACES`: documentos densos e canônicos (o `normalize` não muda nada), sem ícone e sem `showHardwareHud`.
    - Em cada bloco: `uid` = id do bloco na prévia, `prio` da prévia e `index = r·cols + c`.
    - Na `larga`: `{ index, uid, colSpan?, rowSpan? }`.
    - Células cobertas e vazias: `{ index, title: '' }`.
    - Cada linha abaixo dá: `uid`, ação, título, índice [span], prio → índice na larga [span]. Sem span, 1×1.
  - **mesa** (`'Mesa'`, 4×6, `papel { fundo: 'indigo' }`, larga 4×7):
    - `hora` `clock:big` "Hora" 0 [4×2] 100 → 0 [5×2];
    - `mic` `discord:toggle_mute` "Microfone" 4 95 → 5;
    - `surdo` `discord:toggle_deafen` "Surdo" 5 90 → 6;
    - `falar` `discord:ptt` "Falar" 10 85 → 12;
    - `focar` `discord:open` "Discord" 11 65 → 13;
    - `agora` `player:now_playing` "Tocando agora" 12 [3×2] 70 → 14 [3×2];
    - `ctx` `context:auto` "Contexto" 15 [3×2] 80 → 17 [4×2].
  - **tocando** (`'Tocando'`, 5×7, `papel { fundo: 'capa' }`, larga 5×8):
    - `capa` `player:now_playing` `vista 'capa'` "Capa" 0 [4×4] 90 → 0 [4×4];
    - `prev` `player:prev` "Anterior" 28 96 → 32;
    - `pause` `player:play_pause` "Play / Pause" 29 [2×1] 100 → 33 [2×1];
    - `next` `player:next` "Próxima" 31 95 → 35;
    - `hora` `clock:big` "Hora" 4 [3×1] 80 → 4 [4×1];
    - `ctx` `context:auto` "Contexto" 11 [3×1] 65 → 12 [4×1];
    - `faixa` `player:now_playing` `vista 'faixa'` "Faixa" 18 [3×2] 85 → 20 [4×2];
    - `vol` `vol_slider:master` "Volume" 32 [3×1] 70 → 36 [4×1] (C3).
  - **sistema** (`'Sistema'`, 4×6, `papel { fundo: 'petroleo' }`, larga 4×7):
    - `cpu` `stats:cpu_temp` "CPU" 0 [2×2] 85 → 0 [2×2];
    - `gpu` `stats:gpu_temp` "GPU" 2 [2×2] 80 → 2 [2×2];
    - `ram` `stats:ram` "RAM" 12 [2×2] 75 → 14 [2×2];
    - `ia` `ai:claude` "Uso de IA" 14 [2×2] 70 → 16 [2×2];
    - `hora` `clock:big` "Hora" 4 [2×1] 100 → 4 [3×1];
    - `ctx` `context:auto` "Contexto" 10 [2×3] 90 → 11 [3×3].
- **Produz, em `faceManager.js`:** `class FaceManager extends PresetManager`.
  - `constructor(dataPath = path.join(dataDir(), 'faces.json'))` → `super(dataPath, [])`. As lápides vão para
    `faces.revs.json` pelo `revsPath` da base.
  - **O `init()` roda dentro do `super()`:** `acceptsStoredId` e `normalize` do `FaceManager` não podem depender de campo
    de instância posto no construtor dele.
  - `acceptsStoredId(id)` = `FACE_IDS.includes(id)`.
  - Arquivo ilegível segue a regra dos presets (`.corrompido-<ts>`, sem regravar).
  - A partida nunca grava padrão: sem face salva, o arquivo é `{}`.
  - **`normalize(id, data, previous)`:**
    - antes do `super`, tecla `plugin:*` vira `{ index, title: '' }` (plugins ficam fora das faces);
    - depois do `super`, apaga `showHardwareHud`;
    - `papel` só fica com `fundo` válido. `imagem` só fica se casar `/^\/media\/[0-9a-f]{16}\.(gif|png|jpg|webp)$/`, o
      nome que o `POST /api/media` gera;
    - `larga` precisa ser objeto, com `rows`/`cols` presos aos `LIMITS` como na base, e teclas densas
      `{ index, uid, colSpan?, rowSpan? }`. Spans são inteiros ≥ 2, e 1 é ausente. Uma tecla só é aceita com `uid` de
      ocupante da base ainda não usado na larga; o resto vira `{ index, title: '' }`.
  - **`savePreset(id, data)`:**
    - id fora de `FACE_IDS` → `{ ok: false, notFound: true, error: 'Face não encontrada' }`;
    - senão chama o `super`; no conflito, o `preset` da resposta passa a ser `this.resolve(id)`.
  - **`resolve(id) -> doc | null`:** a face salva, ou um clone do padrão com `rev = revOf(id)` quando ele é maior que 0.
  - **`restoreDefault(id) -> { ok, preset }`:** `deletePreset` da face salva, que grava a lápide `rev + 1`. Sem face
    salva, nada muda e volta `ok: true`. Id desconhecido → `{ ok: false, notFound: true }`.
  - **`isOverridden(id) -> boolean`.**

- [ ] **Passo 1: acrescentar a seção 3.**

```js
section('3 faces.json e padrões', () => {
    const FaceManager = require('../../src/faceManager');
    const { FACE_IDS, DEFAULT_FACES, faceIdOf } = require('../../src/faceDefaults');
    const { buildActionCatalog } = require('../../src/actionCatalog');
    const dir = path.join(tmp, 'f3'); fs.mkdirSync(dir); const file = path.join(dir, 'faces.json');
    const fm = new FaceManager(file);
    check('três faces, na ordem', eq(FACE_IDS, ['mesa', 'tocando', 'sistema']) && FACE_IDS.every((id) => fm.resolve(id).id === id));
    check('grades 4x6, 5x7, 4x6 e larga com uma coluna a mais', eq(FACE_IDS.map((id) => [fm.resolve(id).rows, fm.resolve(id).cols, fm.resolve(id).larga.rows, fm.resolve(id).larga.cols]), [[4, 6, 4, 7], [5, 7, 5, 8], [4, 6, 4, 7]]));
    check('papel por face', eq(FACE_IDS.map((id) => fm.resolve(id).papel.fundo), ['indigo', 'capa', 'petroleo']));
    check('a partida não grava padrão', eq(JSON.parse(fs.readFileSync(file, 'utf8')), {}));
    check('padrão é canônico (normalize não muda nada)', FACE_IDS.every((id) => eq(fm.normalize(id, clone(DEFAULT_FACES[id])), DEFAULT_FACES[id])));
    const fx = require('../fixtures/layout-faces-previa.json');
    const rects = (doc) => Object.fromEntries(doc.keys.filter((k) => k.uid).map((k) => [k.uid, [k.index % doc.cols, Math.floor(k.index / doc.cols), k.colSpan || 1, k.rowSpan || 1]]));
    const prev = (b, v) => [b[v][0], b[v][1], b[v][2] || 1, b[v][3] || 1];
    for (const id of FACE_IDS) {
        const d = fm.resolve(id); const blocos = fx[id].blocos;
        check(`${id}: base e larga iguais às da prévia`, eq(rects(d), Object.fromEntries(blocos.map((b) => [b.id, prev(b, 'base')]))) && eq(rects(d.larga), Object.fromEntries(blocos.map((b) => [b.id, prev(b, 'larga')]))));
        check(`${id}: prio da prévia`, blocos.every((b) => d.keys.find((k) => k.uid === b.id).prio === b.prio));
    }
    const ids = new Set(buildActionCatalog({ audioApps: { master: { id: 'master', name: 'Master PC' } } }).groups.flatMap((g) => g.actions.map((a) => a.id)));
    const missing = FACE_IDS.flatMap((id) => fm.resolve(id).keys.filter((k) => k.actionId && !ids.has(k.actionId)).map((k) => k.actionId));
    check('toda ação das faces padrão existe no catálogo real', missing.length === 0, missing);
    let r = fm.savePreset('mesa', { ...fm.resolve('mesa'), name: 'Mesa 2', baseRev: 0 });
    check('salvar sobrescreve só aquela face, com rev 1', r.ok && fm.resolve('mesa').name === 'Mesa 2' && fm.resolve('mesa').rev === 1 && fm.resolve('tocando').name === 'Tocando' && fm.isOverridden('mesa'));
    r = fm.savePreset('mesa', { ...fm.resolve('mesa'), name: 'velha', baseRev: 0 });
    check('baseRev velho: 409 com o documento atual, nada gravado', !r.ok && r.conflict && r.preset.name === 'Mesa 2' && r.preset.rev === 1);
    check('sem baseRev (eco): aceito', fm.savePreset('mesa', { ...fm.resolve('mesa'), rev: 0 }).preset.rev === 2);
    r = fm.restoreDefault('mesa');
    check('restaurar o padrão grava lápide e o padrão volta com o rev dela', r.ok && r.preset.name === 'Mesa' && r.preset.rev === 3 && !fm.isOverridden('mesa') && fs.existsSync(path.join(dir, 'faces.revs.json')));
    r = fm.savePreset('mesa', { ...DEFAULT_FACES.mesa, baseRev: 2 });
    check('cópia de antes da restauração recebe 409 com o padrão', r.conflict === true && r.preset.rev === 3);
    check('restaurar o que já é padrão não sobe o rev', fm.restoreDefault('tocando').preset.rev === undefined);
    check('face desconhecida', fm.savePreset('perfil', {}).notFound === true && fm.resolve('x') === null && faceIdOf('face:x') === null && faceIdOf('face:mesa') === 'mesa');
    const d = clone(DEFAULT_FACES.sistema);
    d.rows = 9; d.showHardwareHud = true; d.keys[1] = { index: 1, actionId: 'plugin:com.x.y', title: 'P' };
    d.papel = { fundo: 'neon', imagem: 'data:image/png;base64,AAAA' };
    d.larga.keys[1] = { index: 1, uid: 'fantasma', actionId: 'x' }; d.larga.keys[0] = { ...d.larga.keys[0], title: 'some', actionId: 'stats:ram' };
    r = fm.savePreset('sistema', d);
    check('5x8 no máximo; sem HUD; plugin sai da face; papel inválido some', r.preset.rows === 5 && !('showHardwareHud' in r.preset) && eq(r.preset.keys[1], { index: 1, title: '' }) && !('papel' in r.preset));
    check('larga só posiciona: uid de fora da base vira vazio e o conteúdo sai', eq(r.preset.larga.keys[1], { index: 1, title: '' }) && eq(Object.keys(r.preset.larga.keys[0]).sort(), ['colSpan', 'index', 'rowSpan', 'uid']));
    r = fm.savePreset('sistema', { ...d, papel: { fundo: 'liso', imagem: '/media/0123456789abcdef.png' } });
    check('papel com imagem de /media fica', eq(r.preset.papel, { fundo: 'liso', imagem: '/media/0123456789abcdef.png' }));
    r = fm.savePreset('sistema', { ...d, papel: { fundo: 'liso', imagem: '/media/..' } });
    check('imagem fora do nome do /api/media sai e o fundo fica', eq(r.preset.papel, { fundo: 'liso' }));
    fs.writeFileSync(file, '{ quebrado');
    const fm2 = new FaceManager(file);
    check('faces.json ilegível: guardado à parte e os padrões valem', fm2.resolve('mesa').name === 'Mesa' && fs.readdirSync(dir).some((f) => f.startsWith('faces.json.corrompido-')));
    fs.writeFileSync(file, JSON.stringify({ outra: { name: 'X' } }));
    check('id desconhecido no arquivo é ignorado', !new FaceManager(file).get('outra'));
});
```

- [ ] **Passo 2: rodar e ver falhar.** Expected: `FAIL 3 faces.json e padrões: sem exceção`, com
  `Cannot find module '../../src/faceManager'`.
- [ ] **Passo 3: implementar:**
  - o `faceDefaults.js`, com um ajudante `face(id, name, rows, cols, papel, blocos, larga)` que gera as teclas densas;
  - o `faceManager.js`;
  - o gancho `acceptsStoredId`.
- [ ] **Passo 4: rodar e ver passar** `faces-server.test.js` e `preset-rev.test.js` (cobre o gancho com os ids
  reservados). Expected: "Todos os checks passaram".
- [ ] **Passo 5: commit.**

```bash
git add server/src/faceDefaults.js server/src/faceManager.js server/src/presetManager.js server/test/unit/faces-server.test.js
git commit -m "feat(servidor): faces Mesa, Tocando e Sistema guardadas em faces.json, com padrões no código e rev com 409" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Tarefa 4: endereço `face:<id>`: definição, guardas, decoração e toque

**Arquivos:**
- Modificar `server/src/index.js`:
  - construtor, `getProfileDefinition`, `switchProfile` e `resolveAutoProfile`;
  - rota `/api/profiles/:id/visibility`;
  - `decorateDefinition` e `TITLE_IS_CONTENT`;
  - `dispatchAction` e o ramo `keyDown`/`keyUp` de `handleClientMessage`.
- Modificar também `server/src/claudeSessions.js` e o teste.

**Interfaces:**
- **Consome:** `FaceManager`, `faceIdOf` e `FACE_IDS` (Tarefa 3); `contextBlock` (Tarefa 2).
- **Produz:**
  - `this.faceManager = new FaceManager()` no construtor, logo depois do `this.presetManager`.
  - **`getProfileDefinition(id)` com `faceIdOf(id)`:** devolve `{ ...decorateDefinition({ ...face, id: 'face:<id>' }),
    larga? }`, ou `null`.
    - Na `larga`, a tecla com `uid` da base vira `{ ...baseDecorada, index, colSpan?, rowSpan?, baseIndex }`, com os
      spans da larga (ausente vale 1, sem herdar da base).
    - Tecla sem par vira `{ index, title: '' }`.
  - **Guardas para face:**
    - `switchProfile(id)`: `faceIdOf(id)` → `false`, antes do `getProfileDefinition`. Isso cobre o WS, o `switch:`, o
      `/api/profile/switch` e o `/apply`, que já respondem 404 a `false`;
    - `resolveAutoProfile` → `null`;
    - `/api/profiles/:id/visibility` → 404. Hoje ela só testa `getProfileDefinition`, que passa a achar a face.
  - **`decorateDefinition`:**
    - o ramo do hub (o `if (this.profiles.has(def.id) || this.presetManager.get(def.id))`) vale também para
      `faceIdOf(def.id)`;
    - ramo novo, antes do hub: `context:auto` → `{ ...key, ...contextKeyState(faceIdOf(def.id) || 'mesa',
      this.contextSources(), this.hardwareMonitor.currentStats) }`;
    - `clock:big` não ganha ramo: a tecla sai como está.
  - **`contextSources()`** = `sourcesOf({ summary: this.claudeSessions.sessionsSummary(), room:
    this.discordRpc.roomSnapshot(), muted: !!(this.profiles.get('discord') || {}).isMuted, hot: this.hotState || {} })`.
  - **`TITLE_IS_CONTENT`** ganha `'context:auto'`.
  - **`dispatchAction(profileId, keyIndex, eventType, part = null)`:**
    - prefixo `clock` → nada (sem "Nenhum handler");
    - prefixo `context` → `runContextPart(profileId, part, eventType)`;
    - o `part` só é lido em `context:auto`.
  - **`runContextPart`:** chama `resolvePart(faceIdOf(profileId) || 'mesa', this.contextSources(), part)`.
    - `{ focus }` → `claudeSessions.focusSession(focus)`, só no `keyDown`;
    - `{ summary }` → `claudeSessions.handleAction('claude:summary', eventType)`;
    - `{ actionId }` → `profiles.get('discord').handleAction(actionId, eventType)`;
    - `null` → nada.

    Promessa rejeitada vai para o log, como nos outros ramos.
  - **`keyDown`/`keyUp` em `handleClientMessage`** passam `typeof data.part === 'string' ? data.part.slice(0, 20) : null`.
  - **`claudeSessions.js`:**
    - `sessionsSummary()` devolve `this.summary`;
    - `focusSession(session) -> Promise<boolean>` recebe o corpo atual de `handleAction` que vem depois do `sessionFor`
      (sessão nula: log e `false`);
    - `handleAction` mantém a guarda de `keyDown` e passa a chamar `focusSession(this.sessionFor(actionId))`.

- [ ] **Passo 1: acrescentar `bootServer()` e a seção 4.**
  - O `bootServer` copia o harness do `deck-hello.test.js`:
    - helper falso guardado em `fake`;
    - `MATDECK_PLATFORM=darwin` e `MATDECK_DATA_DIR=path.join(tmp, 'data')`;
    - porta `21000 + random(1000)`, guardada em `port`;
    - `MATDECK_TRAY=0` e `MATDECK_ELGATO=0`;
    - `MATDECK_CLAUDE_STATE_DIR`/`MATDECK_CLAUDE_HOOK_DIR` em `tmp`;
    - `console.log` e `console.warn` capturados em `logged`;
    - espera "Sessão: macOS".
  - Ele define os ajudantes `open()` (→ `{ ws, msgs }`), `hello(c, extra)` e `got(c, ev)`, `waitFor`, `sleep`,
    `serverSide(c)` e `postJson(port, path, body, headers?)`:
    - `hello` manda `clientHello` com `device: 'Web Client'`, `version` e `build: srv.assetBuild`, como o do
      `deck-hello`;
    - `serverSide(c)` acha o soquete do servidor pela porta local do cliente, como no `deck-hello`.

```js
section('4 endereço face: no servidor', async () => {
    await bootServer();
    const fakeSum = { sessions: [{ id: 'p', name: 'Sessão p', state: 'waiting', notification_type: 'permission_prompt', tool: 'Bash', since: 30 }] };
    srv.claudeSessions.sessionsSummary = () => fakeSum;
    srv.discordRpc.roomSnapshot = () => ({ available: true, inVoice: true, channelName: 'Sala A', members: [{ name: 'Pessoa 1', me: true }] });
    const def = srv.getProfileDefinition('face:mesa');
    check('face:mesa resolve com id interno face:mesa', !!def && def.id === 'face:mesa' && def.rows === 4 && def.cols === 6);
    const st = srv.getActionState('discord:toggle_mute');
    check('mic da face espelha o estado do Discord (hub)', !!st && def.keys[4].active === st.active && def.keys[4].icon === st.icon);
    check('Contexto decorado na face, sem mudar o tamanho', def.keys[15].ctx.estado === 'alerta' && def.keys[15].colSpan === 3 && def.keys[15].rowSpan === 2 && def.keys[15].title === 'Pede permissão');
    check('larga mesclada pela base, com baseIndex', def.larga.keys[5].actionId === 'discord:toggle_mute' && def.larga.keys[5].baseIndex === 4 && def.larga.keys[17].colSpan === 4);
    check('":" continua proibido em preset do dono', srv.presetManager.savePreset('face:mesa', {}).ok === false);
    // Review Focus 1
    const v1 = await open(); hello(v1, {}); await waitFor(() => got(v1, 'loadProfile').length > 0);
    const before = srv.currentProfileId;
    check('switchProfile recusa face', srv.switchProfile('face:mesa') === false && srv.currentProfileId === before);
    v1.ws.send(JSON.stringify({ event: 'switchProfile', profile: 'face:mesa' }));
    const sw = await postJson(port, '/api/profile/switch', { profile: 'face:mesa' });
    const ap = await postJson(port, '/api/presets/face:mesa/apply', {});
    const vis = await postJson(port, '/api/profiles/face:mesa/visibility', { hidden: true });
    srv.config.set('ui', { autoProfiles: { discord: 'face:mesa' } });
    const auto = srv.resolveAutoProfile('discord');
    srv.config.set('ui', { autoProfiles: { discord: '' } });
    check('rotas e Auto-Perfil recusam face', sw.status === 404 && ap.status === 404 && vis.status === 404 && auto === null, [sw.status, ap.status, vis.status, auto]);
    await sleep(150);
    check('o deck V1 nunca recebe uma face em loadProfile', !got(v1, 'loadProfile').some((m) => String(m.id).startsWith('face:')) && srv.currentProfileId === before);
    const calls = [];
    srv.profiles.get('discord').handleAction = (a, e) => { calls.push(a + '/' + e); };
    srv.claudeSessions.focusSession = async (s) => { calls.push('foco:' + s.id); return true; };
    srv.dispatchAction('face:mesa', 4, 'keyDown');
    check('tecla comum de face despacha pela rota de sempre', calls.pop() === 'discord:toggle_mute/keyDown');
    srv.dispatchAction('face:mesa', 15, 'keyDown', 'pedido'); check('parte pedido foca a sessão que pede', calls.pop() === 'foco:p');
    srv.dispatchAction('face:mesa', 15, 'keyDown', 'sala'); check('parte sala abre o Discord', calls.pop() === 'discord:open/keyDown');
    srv.dispatchAction('face:mesa', 15, 'keyDown'); check('sem part (V1): a parte principal', calls.pop() === 'foco:p');
    // Review Focus 5
    fakeSum.sessions = [];
    const n = calls.length; let threw = null;
    try { srv.dispatchAction('face:mesa', 15, 'keyDown', 'pedido'); srv.dispatchAction('face:mesa', 15, 'keyDown', 'zzz'); srv.dispatchAction('face:mesa', 5, 'keyDown', 'sala'); } catch (e) { threw = e.message; }
    check('parte que sumiu ou desconhecida não faz nada; part em tecla comum é ignorado', !threw && calls.length === n + 1 && calls[n] === 'discord:toggle_deafen/keyDown', [threw, calls.slice(n)]);
    srv.dispatchAction('face:mesa', 0, 'keyDown');
    check('hora não cai em "Nenhum handler"', !logged.some((l) => /Nenhum handler para a ação: clock:big/.test(l)));
    v1.ws.close(); await waitFor(() => srv.clients.size === 0);
});
```

- [ ] **Passo 2: rodar e ver falhar.** Expected:
  - `FAIL face:mesa resolve com id interno face:mesa` (`getProfileDefinition` devolve `null`);
  - em seguida, `FAIL 4 endereço face: no servidor: sem exceção`, com `Cannot read properties of null (reading 'keys')`.
- [ ] **Passo 3: implementar** conforme as Interfaces. No `switchProfile`, a guarda vem antes do
  `getProfileDefinition`.
- [ ] **Passo 4: rodar e ver passar** `faces-server.test.js`, `claude-sessions.test.js`, `claude-server.test.js` e
  `profiles-platform.test.js` ("Todos os checks passaram"), e depois a suíte toda ("Todos os N arquivos de teste
  passaram").
- [ ] **Passo 5: commit.**

```bash
git add server/src/index.js server/src/claudeSessions.js server/test/unit/faces-server.test.js
git commit -F - <<'EOF'
feat(servidor): faces endereçáveis como face:<id>, com estado vivo, Contexto decorado e toque por parte

- face nunca vira perfil ativo (switchProfile, rotas, Auto-Perfil e visibilidade recusam)
- toque numa parte do Contexto é resolvido no servidor; o aparelho nunca manda actionId

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Tarefa 5: rotas `/api/faces`

**Arquivos:** modificar `server/src/index.js` (`setupExpress`, logo depois da rota `/api/presets/:id/apply`) e o teste.

**Interfaces:**
- **Consome:** `FaceManager.resolve`, `savePreset`, `restoreDefault` e `isOverridden` (Tarefa 3).
- **Produz** rotas com a mesma forma das dos presets, para a fase 4 reaproveitar o salvamento e o 409:
  - `GET /api/faces` → `{ mesa, tocando, sistema }` na ordem de `FACE_IDS`. Cada face vem como
    `{ ...resolve(id), overridden }`, crua, sem decoração.
  - `GET /api/faces/:id` → o mesmo documento, ou 404 `{ error: 'Face não encontrada' }`.
  - `POST /api/faces/:id`:
    - corpo que não é objeto → 400;
    - `notFound` → 404;
    - `conflict` → 409 `{ success: false, conflict: true, error, preset }`;
    - outro erro → 400;
    - ok → 200 `{ success: true, preset }`.

    Nunca chama `switchProfile`.
  - `DELETE /api/faces/:id` → 200 `{ success: true, restored: true, preset }`, ou 404.

- [ ] **Passo 1: acrescentar a seção 5.**

```js
section('5 rotas /api/faces', async () => {
    const http = require('http');
    const call = (method, p, headers = {}) => new Promise((res) => { const q = http.request({ host: '127.0.0.1', port, path: p, method, headers }, (rs) => { let b = ''; rs.on('data', (d) => b += d); rs.on('end', () => res({ status: rs.statusCode, data: (() => { try { return JSON.parse(b); } catch (e) { return null; } })() })); }); q.end(); });
    let r = await call('GET', '/api/faces');
    check('GET lista as três faces na ordem, cruas', r.status === 200 && Object.keys(r.data).join() === 'mesa,tocando,sistema' && r.data.mesa.overridden === false && !('ctx' in r.data.mesa.keys[15]));
    r = await postJson(port, '/api/faces/tocando', { ...r.data.tocando, name: 'Tocando 2', baseRev: 0 });
    check('POST grava e devolve o rev do servidor', r.status === 200 && r.data.preset.rev === 1 && r.data.preset.name === 'Tocando 2');
    const stale = await postJson(port, '/api/faces/tocando', { ...r.data.preset, name: 'velha', baseRev: 0 });
    check('POST com baseRev velho: 409 com o documento atual', stale.status === 409 && stale.data.conflict === true && stale.data.preset.name === 'Tocando 2' && stale.data.preset.rev === 1);
    check('POST de face desconhecida: 404; corpo que não é objeto: 400', (await postJson(port, '/api/faces/perfil', {})).status === 404 && (await postJson(port, '/api/faces/mesa', [1])).status === 400);
    const del = await call('DELETE', '/api/faces/tocando');
    check('DELETE restaura o padrão com o rev da lápide', del.status === 200 && del.data.preset.name === 'Tocando' && del.data.preset.rev === 2);
    const auth = require('../../src/auth'); const orig = auth.classifyRequest;
    auth.classifyRequest = (req, reg) => (req.headers['x-teste-papel'] === 'aparelho' ? { role: 'device', ip: '192.0.2.9', device: { id: 'd1', name: 'Aparelho 1' } } : orig(req, reg));
    const dev = await call('GET', '/api/faces', { 'x-teste-papel': 'aparelho' });
    const devPost = await postJson(port, '/api/faces/mesa', {}, { 'x-teste-papel': 'aparelho' });
    const ctrl = await call('GET', '/api/status', { 'x-teste-papel': 'aparelho' });
    auth.classifyRequest = orig;
    check('aparelho pareado: 403 em GET e POST, como nos presets (controle: /api/status passa)', ctrl.status === 200 && dev.status === 403 && devPost.status === 403, [ctrl.status, dev.status, devPost.status]);
});
```

- [ ] **Passo 2: rodar e ver falhar.** Expected:
  - `FAIL GET lista as três faces na ordem, cruas`: sem rota, o Express responde 404 em HTML e `data` fica `null`;
  - `FAIL 5 rotas /api/faces: sem exceção`, com `Cannot read properties of null (reading 'tocando')`.
- [ ] **Passo 3: implementar** as quatro rotas.
- [ ] **Passo 4: rodar e ver passar** `faces-server.test.js` e `darwin-server.test.js`. Expected: "Todos os checks
  passaram".
- [ ] **Passo 5: commit.**

```bash
git add server/src/index.js server/test/unit/faces-server.test.js
git commit -m "feat(servidor): rotas /api/faces para ler, gravar com baseRev e restaurar o padrão das faces" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Tarefa 6: protocolo: `loadFace`, `pageVisible`, `updateKey` de face só para quem vê, e o `live` por aparelho

**Arquivos:**
- Modificar `server/src/index.js`:
  - ramo `clientHello` de `handleClientMessage` e ramo novo `pageVisible`;
  - `broadcastKeyUpdate` e `switchProfile`;
  - ouvinte de `change` do `faceManager` no `init`.
- Modificar `server/src/deckHello.js`, `server/test/unit/deck-hello.test.js` e o teste.
- O ramo `clientHello`, o `deckHello.js` e o `deck-hello.test.js` chegam aqui com o que a Tarefa 9 da fase 2 pôs neles.
  Ache pelo nome. Não reescreva a linha que manda o `deckConfig` nem o que a Tarefa 9 pôs no `deckConfigFor`.

**Interfaces:**
- **Consome:**
  - `ws._deck`, `sanitizeDeckHello`, `wantsDeckConfig` e `liveDevices` (Parte B, Tarefa 7);
  - o envio do `deckConfig` no ramo `clientHello` (Parte B, Tarefa 8, mais o que a Tarefa 9 da fase 2 deixou em
    `deckConfigFor`/`deckConfigMessage`);
  - `getProfileDefinition('face:<id>')` (Tarefa 4);
  - `FACE_IDS` (Tarefa 3).
- **Produz, em `deckHello.js` (puro):**
  - **`sanitizePage(p)` exportada e apertada.** `tipo 'perfil'` aceita id texto de 1 a 64. `tipo 'face'` só aceita id
    em `FACE_IDS` (via `require('./faceDefaults')`). O `sanitizeDeckHello` continua usando a mesma função.
  - **`hasCap(deck, cap)`** = `!!deck && Array.isArray(deck.caps) && deck.caps.indexOf(cap) >= 0`. O
    `wantsDeckConfig(deck)` passa a ser `hasCap(deck, 'layout')`.
  - **`liveDevices(clients)` pula soquete sem `wantsDeckConfig(c._deck)`**, ou seja, sem `'layout'` em `caps` (decisão
    3b). Entre os que sobram, continua valendo o mais novo. O comentário da função diz o critério.
- **Produz, em `index.js`:**
  - `visibleFaceOf(ws) -> 'face:<id>' | null`. Exige `readyState === 1`, `hasCap(ws._deck, 'faces')` e
    `ws._deck.pagina.tipo === 'face'`.
  - `forgetSentState(profileId)`: `keyUpdates.reset(profileId)` e apaga as chaves `` `${profileId}|` `` de
    `spotifyLastSent`, `playerLastSent`, `dataLastSent` e `claudeLastSent`.
  - `sendFace(ws, faceId)`: chama `forgetSentState('face:' + faceId)` e envia
    `{ event: 'loadFace', ...def, id: faceId, profile: 'face:' + faceId }`.
  - **Ramo `clientHello` (decisão 3a).**
    - Antes de sobrescrever, guarda `before = visibleFaceOf(ws)` e a página anterior.
    - Depois do `ws._deck = sanitizeDeckHello(data)`: se o hello veio sem `pagina` válida e havia uma página, ela volta
      para `ws._deck.pagina`.
    - Depois da linha do `deckConfig`, com `hasCap(ws._deck, 'faces')`:
      - sem `ws._facesSent`: marca o soquete e manda as três `loadFace`;
      - senão, se `visibleFaceOf(ws)` mudou e não é nula: um `sendFace` dela.
    - O `broadcastTrusted` do `devices` continua no fim.
  - **Ramo `pageVisible`.**
    - Ignora se não há `ws._deck`, se `p = sanitizePage(data)` é nulo, ou se é face sem `hasCap(ws._deck, 'faces')`.
    - Página igual → nada.
    - Senão, `ws._deck.pagina = p`; se for face, `sendFace`; com `ws._deviceId`,
      `broadcastTrusted({ event: 'devices', devices: this.listDevices() })`.
  - **`switchProfile`, quando o perfil muda:** todo soquete com `_deck.pagina.tipo === 'perfil'` passa a ter
    `pagina.id = profileId`. Se algum deles tem `_deviceId`, sai um `broadcastTrusted` do `devices`. O `live.pagina`
    deixa de ficar velho, porque a página Perfil mostra sempre o perfil ativo.
  - **`broadcastKeyUpdate(profileId, keyIndex, key)` com `faceIdOf(profileId)`:**
    - nenhum soquete com `visibleFaceOf(ws) === profileId` → sai antes do `shouldSend` (não guarda no cache o que
      ninguém recebeu);
    - senão `shouldSend` e `{ event: 'updateKey', profile, keyIndex, uid?, key }` só a esses soquetes, com o `uid` da
      tecla da base em `faceManager.resolve(faceId)`.
  - **`this.faceManager.on('change', ({ id }) => …)` no `init`,** ao lado do ouvinte do `presetManager`: `sendFace(ws,
    id)` a todo soquete com `hasCap(ws._deck, 'faces')`, sem `broadcastProfileList`.

- [ ] **Passo 1: acrescentar a seção 6.** O gerenciador é modelado como o real: hello com `device: 'Manage'` e sem `caps`.
  A ausência de uma mensagem é conferida depois de chegar uma posterior no mesmo soquete, não por tempo.

```js
section('6 loadFace, pageVisible, updateKey de face e live', async () => {
    const faceUpd = (c, pid) => got(c, 'updateKey').filter((m) => m.profile === pid);
    const manageHello = (c) => c.ws.send(JSON.stringify({ event: 'clientHello', device: 'Manage', version: '', width: 1280, height: 800 }));
    // hello do onopen: o deck ainda não fez o primeiro layout e não manda pagina
    const v2 = await open(); hello(v2, { caps: ['layout', 'faces'], classe: 'tablet-deitado' });
    const v1 = await open(); hello(v1, {});
    const mgr = await open(); manageHello(mgr);
    check('controle: quem anuncia faces recebe as três loadFace, na ordem', await waitFor(() => got(v2, 'loadFace').length === 3) && got(v2, 'loadFace').map((m) => m.id + '|' + m.profile).join() === 'mesa|face:mesa,tocando|face:tocando,sistema|face:sistema');
    check('as três loadFace saem depois do deckConfig', v2.msgs.findIndex((m) => m.event === 'deckConfig') >= 0 && v2.msgs.findIndex((m) => m.event === 'deckConfig') < v2.msgs.findIndex((m) => m.event === 'loadFace'));
    check('V1 e gerenciador não recebem loadFace', !got(v1, 'loadFace').length && !got(mgr, 'loadFace').length);
    // Review Focus 3: sem pagina no hello e sem pageVisible, nenhuma face está visível
    srv.broadcastKeyUpdate('face:mesa', 4, { active: true });
    srv.broadcastKeyUpdate(srv.currentProfileId, 0, { title: 'T1' });
    await waitFor(() => got(v2, 'updateKey').some((m) => m.profile === srv.currentProfileId && m.keyIndex === 0));
    check('sem página visível, o updateKey de face não chega', !faceUpd(v2, 'face:mesa').length);
    check('V1 e gerenciador seguem com o updateKey do perfil e nunca recebem o de face', await waitFor(() => got(v1, 'updateKey').some((m) => m.profile === srv.currentProfileId)) && [v1, mgr].every((c) => got(c, 'updateKey').every((m) => !String(m.profile).startsWith('face:'))));
    v2.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'mesa' }));
    check('primeiro pageVisible numa face: loadFace fresca dela', await waitFor(() => got(v2, 'loadFace').length === 4 && got(v2, 'loadFace')[3].id === 'mesa'));
    srv.broadcastKeyUpdate('face:mesa', 4, { active: true });
    check('controle: updateKey da face chega a quem a vê, com o uid', await waitFor(() => faceUpd(v2, 'face:mesa').some((m) => m.keyIndex === 4 && m.uid === 'mic')));
    v2.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'tocando' }));
    check('pageVisible noutra face: loadFace fresca dela', await waitFor(() => got(v2, 'loadFace').length === 5 && got(v2, 'loadFace')[4].id === 'tocando'));
    const n = got(v2, 'updateKey').length;
    srv.broadcastKeyUpdate('face:mesa', 4, { active: false }); srv.broadcastKeyUpdate('face:tocando', 29, { active: true });
    await waitFor(() => got(v2, 'updateKey').slice(n).some((m) => m.profile === 'face:tocando' && m.keyIndex === 29));
    check('só a face visível recebe updateKey', !got(v2, 'updateKey').slice(n).some((m) => m.profile === 'face:mesa'));
    // Review Focus 3: hello reenviado (rotação)
    let dc = got(v2, 'deckConfig').length;
    hello(v2, { caps: ['layout', 'faces'], classe: 'tablet-empe' });   // sem pagina: a do pageVisible fica
    await waitFor(() => got(v2, 'deckConfig').length > dc);            // o servidor já tratou o hello
    srv.broadcastKeyUpdate('face:tocando', 29, { active: false });
    check('hello reenviado sem pagina: nenhuma loadFace e a face visível continua', await waitFor(() => faceUpd(v2, 'face:tocando').some((m) => m.keyIndex === 29 && m.key.active === false)) && got(v2, 'loadFace').length === 5);
    hello(v2, { caps: ['layout', 'faces'], classe: 'tablet-deitado', pagina: { tipo: 'face', id: 'sistema' } });
    check('hello reenviado com pagina de outra face: só a loadFace dela', await waitFor(() => got(v2, 'loadFace').length === 6) && got(v2, 'loadFace')[5].id === 'sistema');
    srv.broadcastKeyUpdate('face:sistema', 0, { title: 'X' });
    check('o pagina do hello conta como página visível', await waitFor(() => faceUpd(v2, 'face:sistema').some((m) => m.keyIndex === 0)));
    // Review Focus 7: live por aparelho
    const dev = srv.devices.create({ name: 'Aparelho 1', ip: '192.0.2.10' }).device;
    serverSide(v2)._deviceId = dev.id;
    const live = () => (srv.listDevices().find((d) => d.id === dev.id) || {}).live || null;
    v2.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'perfil', id: srv.currentProfileId }));
    check('pageVisible atualiza a página do live', await waitFor(() => !!live() && eq(live().pagina, { tipo: 'perfil', id: srv.currentProfileId })), live());
    srv.broadcastKeyUpdate('face:sistema', 0, { title: 'Y' }); srv.broadcastKeyUpdate(srv.currentProfileId, 0, { title: 'T2' });
    await waitFor(() => got(v2, 'updateKey').some((m) => m.profile === srv.currentProfileId && m.key.title === 'T2'));
    check('na página Perfil nenhuma face recebe updateKey', !faceUpd(v2, 'face:sistema').some((m) => m.key.title === 'Y'));
    srv.presetManager.savePreset('outro', { name: 'Outro', rows: 1, cols: 1, keys: [] }); srv.switchProfile('outro');
    check('trocar de perfil com o aparelho na página Perfil leva o id novo ao live', await waitFor(() => !!live() && live().pagina.id === 'outro'), live());
    const mdev = await open(); serverSide(mdev)._deviceId = dev.id; manageHello(mdev);
    await waitFor(() => !!serverSide(mdev)._deck);
    check('o gerenciador do mesmo aparelho, aberto depois do deck, não troca o live', !!live() && eq(live().caps, ['layout', 'faces']), live());
    // Review Focus 4
    const lf = got(v2, 'loadFace').length;
    for (const bad of [{ tipo: 'face', id: 'perfil' }, { tipo: 'janela', id: 'mesa' }, { tipo: 'face' }, {}]) v2.ws.send(JSON.stringify({ event: 'pageVisible', ...bad }));
    for (const c of [v1, mgr]) c.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'mesa' }));
    const naked = await open(); naked.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'mesa' }));   // sem hello
    await sleep(200);
    check('pageVisible malformado, sem hello ou sem caps faces: ignorado, sem lançar', got(v2, 'loadFace').length === lf && [v1, mgr, naked].every((c) => !got(c, 'loadFace').length) && !logged.some((l) => /Erro ao interpretar/.test(l)) && eq(live().pagina, { tipo: 'perfil', id: 'outro' }));
    await postJson(port, '/api/faces/mesa', { ...srv.faceManager.resolve('mesa'), name: 'Mesa 3' });
    check('salvar uma face manda a loadFace dela a quem tem caps faces (mesmo sem vê-la), não à V1 nem ao gerenciador', await waitFor(() => got(v2, 'loadFace').some((m) => m.name === 'Mesa 3')) && !got(v1, 'loadFace').length && !got(mgr, 'loadFace').length);
    for (const c of [v2, v1, mgr, mdev, naked]) c.ws.close();
    await waitFor(() => srv.clients.size === 0);
});
```

- [ ] **Passo 2: mexer no `deck-hello.test.js`.** Ache cada check pelo nome.
  - **Migram,** porque com o filtro por `'layout'` o `live` muda:
    - `liveDevices só com aparelho e deck`: o `_deck: { caps: [] }` do socket `a` vira `{ caps: ['layout'] }`. O
      esperado (`['a']`) fica.
    - O bloco `liveDevices aceita o Set de clientes…`: os dois sockets `d` ganham `caps: ['layout']`, um com
      `Object.assign({}, NONE, { caps: ['layout'] })` e o outro com `classe: 'celular-empe'` também. Os esperados ficam.
      Sem isso, `live.d.classe` lança no topo do arquivo.
    - `hello inválido guarda o vazio (sem lançar)` vira `hello inválido: o live some e a página fica (sem lançar)`.
      O hello anterior desse soquete (o `rotated`) trazia `pagina: { tipo: 'perfil', id: 'default' }`. Por isso o check
      espera `mine().live === null` (3b) e `eq(srvTablet._deck, Object.assign({}, NONE, { pagina: V2.pagina }))` (3a).
  - **Conferido sem migração** em `98a6797`:
    - nenhum check espera aceitar face fora das três (o de `pg` usa `mesa`);
    - nenhum outro espera `pagina` nula depois de um hello sem `pagina`: o `hello V1 guarda o vazio no socket` é de um
      soquete sem página anterior;
    - o socket `faces` do bloco do `deckConfig` (`caps: ['faces']`) passa a receber as três `loadFace`, mas
      `caps sem layout não recebe deckConfig` só conta `deckConfig`.

    Os checks do `helloOf` (o que o deck manda no hello, com `pagina` de perfil) são do plano do deck, que muda o
    `helloPayload`.
  - **Novos,** perto dos de mesmo assunto:

```js
// Fase 3, Tarefa 6: o live conta só quem desenha pelo motor (caps com 'layout'); o gerenciador manda hello sem caps
const MANAGE = sanitizeDeckHello({ event: 'clientHello', device: 'Manage', version: '', width: 1280, height: 800 });
{
    const deck = sanitizeDeckHello({ caps: ['layout', 'faces'], classe: 'tablet-deitado', pagina: { tipo: 'face', id: 'mesa' } });
    const live = liveDevices([{ _deviceId: 'a', _deck: deck, readyState: 1 }, { _deviceId: 'a', _deck: MANAGE, readyState: 1 }]);
    check('liveDevices: o deck e depois o gerenciador do mesmo aparelho: o live continua o do deck', eq(live.a, deck), live);
    check('liveDevices: hello sem layout (deck V1, Android, gerenciador) não entra no live', eq(liveDevices([{ _deviceId: 'b', _deck: NONE, readyState: 1 }, { _deviceId: 'c', _deck: MANAGE, readyState: 1 }]), {}));
}
// depois dos checks de pagina (usa o pg):
check('pagina: face fora das três é descartada', [{ tipo: 'face', id: 'perfil' }, { tipo: 'face', id: 'constructor' }].every((p) => pg(p) === null));
```

- [ ] **Passo 3: rodar e ver falhar.**
  - Expected no `faces-server.test.js`:
    - `FAIL controle: quem anuncia faces recebe as três loadFace, na ordem` (5 s de espera);
    - `FAIL sem página visível, o updateKey de face não chega`, porque hoje o `broadcastKeyUpdate` manda a todos;
    - `FAIL V1 e gerenciador seguem com o updateKey do perfil e nunca recebem o de face`;
    - os checks seguintes falham por falta de `loadFace`.
  - Expected no `deck-hello.test.js`:
    - `FAIL liveDevices: o deck e depois o gerenciador…` (hoje vence o `NONE` do gerenciador);
    - `FAIL liveDevices: hello sem layout…`;
    - `FAIL pagina: face fora das três…`;
    - `FAIL hello inválido: o live some…`.
- [ ] **Passo 4: implementar** conforme as Interfaces.
- [ ] **Passo 5: rodar e ver passar:**
  - `faces-server.test.js` ("Todos os checks passaram");
  - `deck-hello.test.js` ("Tudo OK");
  - `deck-reload.test.js` ("Todos os checks passaram");
  - depois, a suíte toda.
- [ ] **Passo 6: commit.**

```bash
git add server/src/index.js server/src/deckHello.js server/test/unit/faces-server.test.js server/test/unit/deck-hello.test.js
git commit -F - <<'EOF'
feat(protocolo): loadFace e pageVisible; o updateKey de uma face vai só a quem a vê

- só clientes com caps faces recebem algo de face; o deck V1, o gerenciador e o Android seguem iguais
- sem pageVisible (nem pagina no hello) nenhuma face está visível; o hello sem pagina não apaga a página
- o live por aparelho conta só o deck que desenha pelo motor e acompanha o pageVisible e a troca de perfil

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Tarefa 7: telemetria e Contexto vivos nas faces visíveis

**Arquivos:**
- Modificar `server/src/index.js`:
  - `updateKey`;
  - os laços `setupHardwareTelemetry`, `pushPlayerKeys`, `pushDiscordRoomKeys`, o ouvinte do `setupSpotifyTelemetry`,
    `setupFanTelemetry`, `setupAiTelemetry`, `pushDataKeys`, `pushClaudeKeys` e `setupAudioTelemetry`;
  - o ramo `setVolume` de `handleClientMessage`;
  - `setupDiscordRpc`, `setupClaudeTelemetry`, `statUpdateFor` e o ramo `stats:` do `decorateDefinition`.
- Modificar também:
  - `server/src/hardwareMonitor.js` e `server/src/platform/darwin/stubs.js` (`HISTORY_KEYS`);
  - `server/test/unit/hardware-vendors.test.js` e o teste.

**Interfaces:**
- **Consome:** `visibleFaceOf` e `forgetSentState` (Tarefa 6); `contextKeyState` e `contextSources` (Tarefas 2 e 4).
- **Produz:**
  - **`liveProfileIds() -> string[]`** = `[this.currentProfileId]` mais a união de `visibleFaceOf(ws)` dos soquetes, sem
    repetidos.
  - **Laços sobre `liveProfileIds()`.** Os laços listados trocam `getProfileDefinition(this.currentProfileId)` por
    `for (const pid of this.liveProfileIds())`, e todo `currentProfileId` interno vira `pid`. Isso inclui:
    - as chaves `` `${pid}|${index}` `` dos `*LastSent`;
    - o `spotifyStateFor(key, def.id)`;
    - o `clientPainted` do `setVolume`.

    **Os laços de hardware, ventoinhas e áudio passam a chamar `broadcastKeyUpdate(pid, …)` direto**, no lugar de
    `updateKey(this.currentProfileId, …)`. Hoje dá no mesmo, porque o `updateKey` do perfil atual só faz
    `broadcastKeyUpdate`. A mudança tira a telemetria do caminho do espelho (abaixo). O resto do corpo de cada laço não
    muda.
  - **`updateKey(profileId, keyIndex, updates)`** (só os perfis embutidos chamam, pelo `ctx.updateKey`):
    - face → `broadcastKeyUpdate` e sai;
    - perfil atual → `broadcastKeyUpdate`, como hoje;
    - outro perfil → o espelho de hoje, extraído para `mirrorKeyUpdate(targetId, ownerId, keyIndex, updates)` com as
      mesmas guardas. As guardas são: dono embutido; alvo que é sub-tela do dono ou `ts-`, avaliado pelo alvo; tecla do
      dono sem ação ou de plugin.
    - Depois, **só se `RESERVED_PROFILE_IDS.includes(profileId)`**, `mirrorKeyUpdate(face, profileId, …)` para cada face
      de `liveProfileIds()`. Esses são os donos do hub: obs, discord, teamspeak, meet, nextcloud e spotify. Eles não
      podem ser sobrescritos, então a definição embutida que o espelho lê é a real.
    - Com `profileId === 'discord'`, chama `pushContextKeys()`, para o mic sem a API do Discord.
  - **`pushContextKeys()`:** para cada `pid` de `liveProfileIds()` e cada tecla `context:auto`,
    `broadcastKeyUpdate(pid, index, contextKeyState(faceIdOf(pid) || 'mesa', this.contextSources(),
    this.hardwareMonitor.currentStats))`.
    - O `updateKey` nunca leva `colSpan`, `rowSpan` nem `index`.
    - As teclas são achadas pela definição crua, sem decorar: `faceManager.resolve` nas faces, `getRawDefinition` nos
      perfis.
    - É chamado no ouvinte `stats` (depois do `hotFlags`), no `change` do `claudeSessions` e nos eventos `change`,
      `channel` e `voice` do `discordRpc`.
  - **RAM (C2, só nas faces).**
    - O `hardwareMonitor` ganha a série `ramPercent`: entra na lista do construtor e recebe
      `pushHistory('ramPercent', ram.percent)` no `collect`. O `HISTORY_KEYS` do stub do darwin também ganha a série.
    - `statUpdateFor(actionId, stats, forFace = false)`: com `forFace`, o `stats:ram` acrescenta
      `statHistory: history.ramPercent || null` e `statHistoryMax: 100`, e o `statMode` continua `'bar'`. Sem `forFace`,
      a saída é a de hoje.
    - Quem chama: o laço de hardware passa `!!faceIdOf(pid)`; o ramo `stats:` do `decorateDefinition` passa
      `!!faceIdOf(def.id)`.
  - **`updateDemand`/`setActive`: sem mudança** (ver Global Constraints).

- [ ] **Passo 1: acrescentar a seção 7 e o check do monitor.**
  - O `StubHardwareMonitor` emite `currentStats` sozinho a cada 1 s, e o `decorateDefinition` lê `currentStats`. Por isso
    o teste para o timer e grava `currentStats` antes de cada `emit`.
  - No `hardware-vendors.test.js`, logo depois de `A: collect preenche histórico de GPU com números`, entra:
    `check('A: collect preenche a série da RAM', hm.history.ramPercent.length === 1 && Number.isFinite(hm.history.ramPercent[0]));`.

```js
section('7 telemetria e Contexto nas faces visíveis', async () => {
    const hw = srv.hardwareMonitor; hw.stop(); hw.start = () => {};
    const stats = (t) => ({ cpu: { usage: 10, temp: t, cores: [] }, gpu: { available: false }, ram: { percent: 40, usedGB: '4', totalGB: '16', freeGB: '12' }, net: {}, disk: {}, history: { cpuTemp: [t], ramPercent: [39, 40] } });
    const push = (t) => { hw.currentStats = stats(t); hw.emit('stats', hw.currentStats); };
    // Review Focus 8: a série da RAM só nas faces
    check('stats:ram de face traz a série de 60 s; o de perfil fica como hoje', eq(srv.statUpdateFor('stats:ram', stats(50), true).statHistory, [39, 40]) && srv.statUpdateFor('stats:ram', stats(50), true).statMode === 'bar' && srv.statUpdateFor('stats:ram', stats(50)).statHistory === null);
    check('o monitor do darwin também tem a série ramPercent', Array.isArray(hw.history.ramPercent));
    const d = await open(); hello(d, { caps: ['layout', 'faces'], pagina: { tipo: 'face', id: 'sistema' } });
    const v1 = await open(); hello(v1, {});
    await waitFor(() => got(d, 'loadFace').length === 3);
    const cpuUpd = () => got(d, 'updateKey').filter((m) => m.profile === 'face:sistema' && m.keyIndex === 0).map((m) => m.key.statBig);
    push(50);
    check('controle: stats:cpu_temp da Sistema visível recebe a telemetria', await waitFor(() => cpuUpd().includes('50°C')));
    check('liveProfileIds = perfil atual + faces visíveis', eq(srv.liveProfileIds(), [srv.currentProfileId, 'face:sistema']));
    // Review Focus 2
    d.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'mesa' })); await waitFor(() => got(d, 'loadFace').length === 4);
    push(60);
    check('face invisível sai do liveProfileIds', !srv.liveProfileIds().includes('face:sistema'));
    d.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'sistema' }));
    check('ao voltar, a loadFace traz o valor atual', await waitFor(() => got(d, 'loadFace').length === 5 && got(d, 'loadFace')[4].keys[0].statBig === '60°C'));
    check('face invisível não recebeu a telemetria (o que viesse chegaria antes da loadFace)', !cpuUpd().includes('60°C'));
    const before = cpuUpd().length;
    push(50);
    check('valor igual ao de antes de sumir ainda chega (cache esquecido)', await waitFor(() => cpuUpd().length > before && cpuUpd()[cpuUpd().length - 1] === '50°C'));
    d.ws.send(JSON.stringify({ event: 'pageVisible', tipo: 'face', id: 'mesa' })); await waitFor(() => got(d, 'loadFace').length === 6);
    const disc = srv.profiles.get('discord'); disc.isMuted = true; disc.refreshKeys();
    check('mic do Discord espelhado na Mesa visível', await waitFor(() => got(d, 'updateKey').some((m) => m.profile === 'face:mesa' && m.keyIndex === 4 && m.key.active === true)));
    check('a V1 segue recebendo só o updateKey do perfil', got(v1, 'updateKey').every((m) => !String(m.profile).startsWith('face:')));
    // Review Focus 6: Principal sobrescrito com stats:cpu no índice 5 (no embutido, o 5 é o mic do Discord)
    srv.presetManager.savePreset('default', { name: 'Principal', rows: 3, cols: 5, keys: [{ index: 5, actionId: 'stats:cpu', title: 'CPU' }, { index: 6, actionId: 'stats:ram', title: 'RAM' }] });
    srv.switchProfile('default');
    const m0 = got(d, 'updateKey').length;
    push(61); push(62);
    check('controle: a V1 recebe a CPU do Principal (statHead 62°C)', await waitFor(() => got(v1, 'updateKey').some((m) => m.profile === 'default' && m.keyIndex === 5 && m.key.statHead === '62°C')));
    check('a telemetria do perfil atual não é espelhada nas faces', !got(d, 'updateKey').slice(m0).some((m) => m.profile === 'face:mesa' && m.keyIndex === 4), got(d, 'updateKey').slice(m0).filter((m) => m.profile === 'face:mesa'));
    const v1ram = got(v1, 'updateKey').filter((m) => m.profile === 'default' && m.keyIndex === 6);
    check('a V1 recebe o stats:ram do perfil sem série, como hoje', v1ram.length > 0 && v1ram.every((m) => m.key.statHistory === null), v1ram.slice(-1));
    // Contexto
    const summary = { sessions: [] }; srv.claudeSessions.sessionsSummary = () => summary;
    let room = { available: true, inVoice: false, members: [] }; srv.discordRpc.roomSnapshot = () => room;
    const ctx = () => got(d, 'updateKey').filter((m) => m.profile === 'face:mesa' && m.keyIndex === 15).map((m) => m.key);
    srv.pushContextKeys();
    room = { available: true, inVoice: true, channelName: 'Sala A', members: [{ name: 'Pessoa 1', me: true }] }; srv.discordRpc.emit('channel');
    check('chamada: Contexto muda por updateKey', await waitFor(() => ctx().some((k) => k.ctx.estado === 'chamada' && k.ctx.partes[0].tipo === 'sala')));
    summary.sessions = [{ id: 'p', name: 'Sessão p', state: 'waiting', notification_type: 'permission_prompt', tool: 'Bash', since: 5 }];
    srv.claudeSessions.emit('change');
    check('alerta com chamada: pedido e a sala como secundária', await waitFor(() => ctx().some((k) => k.ctx.estado === 'alerta' && k.ctx.partes.map((p) => p.tipo).slice(0, 2).join() === 'pedido,sala')));
    check('o Contexto nunca muda de tamanho', ctx().length > 0 && ctx().every((k) => !('colSpan' in k) && !('rowSpan' in k) && !('index' in k)));
    // Review Focus 4 (soquete que fecha vendo uma face)
    const e = await open(); hello(e, { caps: ['faces'], pagina: { tipo: 'face', id: 'tocando' } });
    await waitFor(() => srv.liveProfileIds().includes('face:tocando'));
    e.ws.close();
    check('soquete fechado tira a face dos visíveis', await waitFor(() => !srv.liveProfileIds().includes('face:tocando')));
    srv.presetManager.savePreset('ctx-teste', { name: 'P', rows: 3, cols: 5, keys: [{ index: 0, actionId: 'context:auto', title: 'Meu' }] });
    srv.switchProfile('ctx-teste'); await waitFor(() => got(v1, 'loadProfile').some((m) => m.id === 'ctx-teste'));
    check('V1: Contexto num perfil aparece como tecla comum com título', got(v1, 'loadProfile').filter((m) => m.id === 'ctx-teste').pop().keys[0].title === 'Pede permissão');
    for (const c of [d, v1]) c.ws.close();
    await waitFor(() => srv.clients.size === 0);
});
```

- [ ] **Passo 2: rodar e ver falhar.**
  - Expected no `faces-server.test.js`:
    - `FAIL stats:ram de face traz a série…`, porque o terceiro argumento é ignorado e o `statHistory` sai `null`;
    - `FAIL o monitor do darwin também tem a série ramPercent`;
    - `FAIL controle: stats:cpu_temp da Sistema visível…`, porque o laço só percorre o perfil atual;
    - `FAIL 7 telemetria e Contexto nas faces visíveis: sem exceção`, com `srv.liveProfileIds is not a function`.
  - Expected no `hardware-vendors.test.js`: `FAIL A: collect preenche a série da RAM`.
- [ ] **Passo 3: implementar** conforme as Interfaces. Os laços mudam só o alvo (e a chamada direta ao
  `broadcastKeyUpdate`), sem lógica nova dentro deles.
- [ ] **Passo 4: rodar e ver passar:**
  - `faces-server.test.js`, `data-assistant.test.js` e `claude-server.test.js`: "Todos os checks passaram";
  - `fader-echo.test.js` (cobre o `clientPainted` com a chave nova), `stat-hysteresis.test.js`, `demand.test.js` e
    `hardware-vendors.test.js`: "Tudo OK";
  - depois, a suíte toda.
- [ ] **Passo 5: commit.**

```bash
git add server/src/index.js server/src/hardwareMonitor.js server/src/platform/darwin/stubs.js server/test/unit/faces-server.test.js server/test/unit/hardware-vendors.test.js
git commit -F - <<'EOF'
feat(servidor): telemetria e Contexto chegam às faces visíveis, sem mudar o tráfego dos perfis

- os laços de estado vivo percorrem o perfil atual e as faces que algum aparelho está vendo
- o espelho do hub (Discord, TeamSpeak, OBS, Meet, Nextcloud) vai às faces só com o estado do próprio dono
- a RAM ganha série de 60 s, enviada só às faces; os coletores seguem pelo número de clientes

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Tarefa 8: `ui.deck.paginas` no `deckConfig`

**Arquivos:**
- Modificar `server/src/deckHello.js` (`deckConfigFor`) e `server/src/config.js` (`DEFAULTS.ui.deck`).
- Modificar `server/web/manage.html`, na seção "Dispositivos", logo depois do `.control-group` do
  `cfg-ui-deck-perfil-celular`. A dica dele pode ter mudado na Tarefa 12 da fase 2.
- Modificar `server/test/unit/deck-hello.test.js`.

**Interfaces:**
- **Consome:** o `deckConfigFor(ui)` e o envio do `deckConfig` como a fase 2 os deixou: a Tarefa 8 da Parte B e o que a
  Tarefa 9 acrescentou para o tema. Ache pelo nome.
  - **Se o `deckConfig` já tiver `tema`/`temaHorarios`:** o `paginas` entra ao lado, e os campos do tema ficam como estão.
  - O `paginas` sai de `ui.deck`, como o `perfilCelular`, então entra no `deckConfigFor` mesmo que a Tarefa 9 tenha posto
    o tema no `deckConfigMessage()`.
- **Produz:**
  - `DEFAULTS.ui.deck.paginas = 'faces-e-perfis'`.
  - `deckConfigFor(ui)` ganha `paginas: 'faces-e-perfis' | 'so-perfis' | 'so-faces'`, com a mesma régua do
    `perfilCelular`: valor que não é texto da lista, ou chave herdada, vira o padrão.
  - O select `<select id="cfg-ui-deck-paginas" class="form-select" data-path="ui.deck.paginas">`, com o rótulo
    `<label for="cfg-ui-deck-paginas">Páginas do deck</label>` e as opções "Faces e perfis", "Só os perfis (como na
    versão 1)" e "Só as faces", nessa ordem. O `manage.js` não muda: o `getPath`/`setPath` já aceitam `ui.deck.*`.
  - O envio de `loadFace` não depende da chave: quem decide o que mostrar é o deck.

- [ ] **Passo 1: escrever os testes novos** no `deck-hello.test.js`, com os ajudantes que existem lá: `server.config.set`,
  `configs(c)`, `last(list)` e o `manageHtml` lido por `fs.readFileSync(path.join(__dirname, '..', '..', 'web',
  'manage.html'), 'utf8')`. Não existem `config`, `read` nem `got(c, ev)` nesse arquivo.
  - Os puros entram perto dos checks do `deckConfigFor`:

```js
check('paginas: padrão faces-e-perfis', deckConfigFor({}).paginas === 'faces-e-perfis');
check('paginas: valor inválido ou herdado vira o padrão; válidos passam',
    ['tudo', 'SO-FACES', 'constructor', 3, null].every((v) => deckConfigFor({ deck: { paginas: v } }).paginas === 'faces-e-perfis') &&
    ['faces-e-perfis', 'so-perfis', 'so-faces'].every((v) => deckConfigFor({ deck: { paginas: v } }).paginas === v));
{
    const html = fs.readFileSync(path.join(__dirname, '..', '..', 'web', 'manage.html'), 'utf8');
    const sel = /<select id="cfg-ui-deck-paginas" class="form-select" data-path="ui\.deck\.paginas">([\s\S]*?)<\/select>/.exec(html);
    check('gerenciador: select "Páginas do deck" com as três opções, faces-e-perfis primeiro', !!sel && /<label for="cfg-ui-deck-paginas">Páginas do deck<\/label>/.test(html) &&
        (sel[1].match(/value="[^"]*"/g) || []).join() === 'value="faces-e-perfis",value="so-perfis",value="so-faces"');
    check('gerenciador: logo depois de "Perfis no celular", na mesma seção', html.indexOf('id="cfg-ui-deck-paginas"') > html.indexOf('id="cfg-ui-deck-perfil-celular"') && html.indexOf('id="cfg-ui-deck-paginas"') < html.indexOf('<section', html.indexOf('id="cfg-ui-deck-perfil-celular"')));
}
```

  - O que roda em processo entra **no fim do bloco do `deckConfig`**, depois da última verificação dele e antes de os
    sockets fecharem. O `paginas` gravado ali mudaria os `eq` exatos dos checks anteriores:

```js
const n6 = configs(v2).length;
server.config.set('ui', { deck: { paginas: 'so-faces' } });
check('paginas: a mudança chega só a quem tem caps layout', await waitFor(() => configs(v2).length > n6, 3000) && last(configs(v2)).paginas === 'so-faces' && configs(dv1).length === 0, configs(v2).slice(n6));
server.config.set('ui', { deck: { paginas: 'faces-e-perfis' } });
```

- [ ] **Passo 2: rodar e ver falhar.** Expected:
  - `FAIL paginas: padrão faces-e-perfis` (`undefined`);
  - `FAIL paginas: valor inválido…`;
  - os dois `FAIL gerenciador: …`;
  - `FAIL paginas: a mudança chega só a quem tem caps layout`.
- [ ] **Passo 3: implementar.**
  - No mesmo commit, os checks que comparam o `deckConfig` ou o `ui.deck` **inteiros** ganham
    `paginas: 'faces-e-perfis'` no esperado. Eles falham só por isso depois da implementação.
  - Em `98a6797`, eram estes:
    - `deckConfigFor devolve só perfilCelular` (lista de chaves);
    - `deckConfigFor: ui ou deck que não é objeto…` (`eq` com o objeto);
    - `config: ui.deck.perfilCelular nasce por-linha` (`eq` do `ui.deck`);
    - `deckConfig leva só o evento e os ajustes`;
    - `valor inválido em config.ui chega ao deck como o padrão`.
  - A Tarefa 9 da fase 2 acrescentou pelo menos `deckConfig leva tema e horários`. Ache pelo nome os que a fase 2
    deixou. Os checks por campo ficam.
  - O check de contrato `o deckConfig do servidor chega ao deck` compara o que o **deck** guarda: ele só ganha `paginas`
    quando o `sanitizeDeckConfig` do deck aceitar o campo, e isso é do plano do deck.
- [ ] **Passo 4: rodar e ver passar** `deck-hello.test.js` ("Tudo OK") e `settings-fields.test.js` ("Todos os checks
  passaram"), e depois a suíte toda.
- [ ] **Passo 5: commit.**

```bash
git add server/src/deckHello.js server/src/config.js server/web/manage.html server/test/unit/deck-hello.test.js
git commit -m "feat(deck): escolha das páginas do deck (faces e perfis, só perfis, só faces) pelo deckConfig" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Decisões que a spec não fixava (custo se errada)

Origem de cada uma: as marcadas com C1 a C10 vêm do controlador; as marcadas *(conferência)* vieram da leitura do código
em `98a6797`; as demais vêm do rascunho.

1. **Ocupante = `hasAction` do `layout.js`**, e o servidor faz `require` do motor. *Custo:* tecla só com ícone ou badge
   fica sem `uid` e não aparece nas classes derivadas.
2. **`uid` válido = o que o motor aceita como id** *(conferência)*: casa `/^[A-Za-z0-9_-]{1,32}$/` e
   `blockIds([{ index: 0, uid }])[0] === uid`. Assim `k<n>`, `constructor` e `__proto__` viram gerados. O gerado é `b`
   seguido de 8 hex. *Custo:* um uid do dono chamado literalmente "constructor" é trocado na primeira partida.
3. **`uid` em duas passadas** *(conferência)*: primeiro os explícitos, por ordem de índice; depois a herança pelo índice,
   só se o `uid` gravado não estiver em uso. Numa passada só, a tecla nova posta no lugar de uma movida herdaria o `uid`
   dela, e a movida perderia o `ajuste`. *Custo:* colar uma cópia (com o mesmo `uid`) antes do original faz a cópia
   ficar com o `uid` e o original ganhar outro.
4. **Herança do `uid` pelo índice** quando o POST vem sem ele (o gerenciador de hoje só adota o `rev` da resposta).
   *Custo:* tecla sem `uid` movida antes de reler herda o `uid` de quem estava lá. A fase 4 pode adotar o `uid` da
   resposta.
5. **A partida grava os `uid` sem subir o `rev`**, porque o `init()` já regrava sempre. *Custo:* uma cópia lida antes da
   primeira partida da V2 ganha `uid` novos ao gravar. Só pesa quando já houver `ajuste` (fase 4).
6. **`ajuste` inválido é descartado** na partida e no POST, nunca dá 400. Limites: `c`, `r` e `pagina` em [0, 99]; `w` e
   `h` em [1, 99]. *Custo:* um gerenciador com defeito perde ajuste em silêncio.
7. **`key.vista: 'capa'|'faixa'`** para os três blocos de `player:now_playing` (C10). *Custo:* um campo a mais. A
   alternativa, deduzir pelo `uid`, quebra ao mover ou duplicar.
8. **A `larga` só posiciona.**
   - Ação e estado vêm da base, casados por `uid`; `keyDown`/`updateKey` usam o índice da base.
   - O deck a usa com largura útil ≥ 1100, e o ocupante sem par cai na continuação (C7).

   *Custo:* não existe tecla só da larga. A alternativa seria um endereço `face:mesa:larga` e o dobro de laços.
9. **Plugins do Stream Deck ficam fora das faces** (`collectPluginKeys`, `savePluginKeySettings` e `setVisibleProfile` só
   conhecem perfis). *Custo:* o dono não põe plugin numa face nesta versão.
10. **Face sem HUD** (o `showHardwareHud` é apagado). *Custo:* uma linha, se o dono quiser.
11. **`FaceManager extends PresetManager`**, com o gancho `acceptsStoredId` e lápides em `faces.revs.json`. *Custo:* um
    arquivo a mais na pasta de dados.
12. **`/api/faces` responde `preset`** (não `face`), e o DELETE é idempotente, para a fase 4 reaproveitar o salvamento e o
    409. *Custo:* um nome estranho no corpo.
13. **Gatilhos do alerta:**
    - pedido = `waiting` + `permission_prompt` ("esperando você" não conta);
    - quente = `hotFlags` `cpu`/`gpu`, que liga em 75 e desliga em 72; uso alto e RAM não contam; `limite: 75` (C1).

    *Custo:* uma linha em `sourcesOf` para cada um.
14. **Chamada = só a sala do Discord** (`roomSnapshot().inVoice`). *Custo:* TeamSpeak e Meet não viram chamada.
15. **Tabela de partes** (Tarefa 2):
    - complemento `sessao`/`sessoes` no alerta;
    - regra "alerta + sala";
    - `context:auto` num perfil usa a tabela da Mesa;
    - a Sistema não tem parte de temperatura (C4).

    *Custo:* mudar a tabela e o teste.
16. **Toque por `part` resolvido no servidor.** O evento `action` não muda, e `cpuAlerta` é navegação no aparelho.
    *Custo:* um campo novo no `keyDown`.
17. **Telemetria de face só para quem a vê,** com `loadFace` fresca ao assentar; o perfil continua indo para todos.
    *Custo:* durante o deslize, a face vizinha mostra os dados de quando o aparelho a deixou.
18. **Visibilidade só por `pageVisible` ou pelo `pagina` do hello, e hello sem `pagina` preserva a anterior** (decisão
    3a; a preservação é da conferência). *Custo:* entre a conexão e o primeiro `pageVisible`, a face na tela fica com os
    dados da `loadFace` do hello, por alguns milissegundos.
19. **Três `loadFace` no primeiro hello com `faces`, depois do `deckConfig`,** mesmo com `so-perfis`. *Custo:* três
    mensagens que o deck pode ignorar.
20. **`loadFace` com `id: 'mesa'` e `profile: 'face:mesa'`.** O `def.id` interno é `face:mesa`, porque `mesa` é id de
    preset válido e colidiria. *Custo:* nenhum relevante.
21. **`live` só para quem anuncia `'layout'`** (decisão 3b).
    - Critério conferido *(conferência)*: `caps` é saneado e já é o portão do `deckConfig` (`wantsDeckConfig`). O deck
      V2 o manda em todo hello. Já o `device` é texto livre: o Android manda `Build.MODEL`, o valor não fica guardado no
      soquete e o `_isDeck` vale até para o gerenciador.
    - O `manage.js` ainda não lê `devices[].live`.

    *Custo:* deck V1 em cache e Android pareados passam de `live` vazio para `null` (o `online` continua `true`).
22. **`switchProfile` reescreve o id das páginas `perfil`** *(conferência; fecha o "velho" do achado da Tarefa 7)*.
    *Custo:* o servidor supõe que a página Perfil mostra sempre o perfil ativo (spec, decisão 4). Num deck que demorar a
    aplicar o `loadProfile`, o `live` adianta alguns milissegundos.
23. **Espelho para as faces só do dono do hub (`RESERVED_PROFILE_IDS`), e os laços de telemetria chamam
    `broadcastKeyUpdate` direto** *(conferência)*. O "sempre" do rascunho, com o Principal sobrescrito, levava a
    estatística do índice 5 do preset para o mic da Mesa; sem sobrescrita, mandava o `vol_slider:master` duas vezes.
    *Custo:* o estado de `default`/`more` (o `updateKey('more', 4, …)` do embutido) não chega às faces. Nenhuma face
    padrão usa essas ações.
24. **Série da RAM só nas faces** *(conferência, ajusta C2 à Global Constraint "a V1 recebe o mesmo de hoje")*. A série
    muda a cada segundo, então no perfil ela desligaria o corte do `KeyUpdateCache` e mudaria o `updateKey` da V1.
    *Custo:* uma tecla `stats:ram` de perfil no deck V2 não tem gráfico; um parâmetro a tirar se o dono quiser.
25. **`papel.imagem` só com o nome que o `POST /api/media` gera** (16 hex + extensão) *(conferência)*. *Custo:* imagem
    posta à mão em `media/` com outro nome não vale como papel.
26. **`paginas` entra no `deckConfig`** (C9). O deck na rede não lê `/api/config`: só os `DEVICE_GET_PATHS` passam a
    guarda, o resto dá 403. *Custo:* um campo além dos que a spec lista, a sinalizar ao dono.
27. **Volume da Tocando = `vol_slider:master`** (C3). *Custo:* o dono troca a ação no gerenciador.
28. **`formas` da prévia são regra do motor por face e tipo** (C6), e o `ajuste` guarda só o que o dono mudou. *Custo:* o
    dono não muda essas regras nesta versão.
29. **A tabela tipo ↔ ação mora no `layout.js` (`tipoDe`), criada pelo plano do deck** (C5). O servidor não a consome
    nesta fase. *Custo:* nenhum relevante.
30. **Ícones provisórios:** `auto` para a hora, `bell` para o Contexto. O `icons.json` não tem relógio, e gerar um exige
    `scripts/build-icons.js` com o `lucide-static`. *Custo:* ícone pouco claro na biblioteca até a fase 4.
31. **`minutos` em vez de segundos** nas partes de sessão. *Custo:* o deck não mostra segundos.

## Dúvidas (só o controlador decide)

1. **Série da RAM restrita às faces (decisão 24).** Ela lê a C2 sob a Global Constraint da V1. Se a intenção era ter a
   série também nos perfis, troca-se o `forFace` por sempre, e o custo é um `updateKey` por segundo por tecla de RAM em
   todos os decks.
2. **`live.pagina` de perfil pelo servidor (decisão 22)** em vez de o deck mandar `pageVisible` a cada `loadProfile` de
   outro id. É mais simples e testável aqui, mas supõe que a página Perfil mostra sempre o perfil ativo.
3. **Ordem entre este plano e o plano do deck da fase 3.** Recomendo o servidor primeiro: o deck consome
   `loadFace`/`pageVisible`, e o check de contrato do `deckConfig` (com `paginas`) e o teste do `tipoDe` contra o
   `DEFAULT_FACES` ficam com o deck.
4. **`live` nulo para deck V1 e Android pareados (decisão 21).** O painel Aparelhos da fase 4 mostraria "sem informação"
   para eles. Basta confirmar que é aceitável.

Os "Expected" foram conferidos assim:
- o RED da seção 1 foi rodado numa sonda fora da worktree, contra `98a6797`;
- os demais vêm da leitura do código de `98a6797`, depois de o rascunho ter sido feito sobre `9b857eb`;
- as funções puras citadas foram sondadas com `node -e`: o `liveDevices` com o gerenciador depois do deck devolve hoje o
  vazio do gerenciador, o `blockIds` recusa `constructor`/`__proto__` e o `sanitizePage` aceita hoje `face` com qualquer
  id.

O controlador confere a mensagem exata no primeiro RED de cada tarefa.


---

## Decisões do controlador sobre o rascunho `fase3-servidor.md` (11/12/2026)

Valem por cima do rascunho quando o plano final da fase 3 for montado (depois da Tarefa 6 da Parte B, com o lado do deck).

1. **Limite do alerta = o `hotFlags` do servidor (liga em 75 °C, desliga em 72 °C).** O HUD e o realce de uso já usam essa
   histerese; o "80 °C" da prévia era texto de demonstração. Custo se errado: um número.
2. **RAM ganha série de 60 s** (`history.ramPercent`, aditivo) e o `stats:ram` passa a ter `statHistory`, para o bloco grande
   da face Sistema desenhar o gráfico como a prévia aprovada. Entra na Tarefa 7 do servidor. Custo: um array a mais em memória.
3. **Volume da Tocando = `vol_slider:master`** (como no rascunho). Custo: o dono troca a ação no gerenciador.
4. **Sistema com alerta só de temperatura fica sem parte própria no Contexto** (o bloco da CPU já acende). Custo: uma linha da
   tabela.
5. **Tabela tipo ↔ ação mora no `layout.js` (`tipoDe(key)`)**, usada pelo motor, pelo servidor (via `require`) e pelo
   gerenciador. Custo: nenhum relevante.
6. **`formas` da prévia (ordem, lado, largura por classe) viram regra do motor por face e tipo**, não dado do `ajuste`. O
   `ajuste` continua sendo só o que o dono mudou. Custo: o dono não muda essas regras pelo gerenciador nesta versão.
7. **`larga` vale quando a área útil tem largura ≥ 1100 e a face tem `larga`**; ocupante da base sem par na `larga` cai na
   continuação (nada some). Custo: um caso de borda.
8. **Atualizações vivas das faces no gerenciador (fase 4):** decidir no plano da fase 4. O servidor da fase 3 não precisa
   prever isso além de `updateKey` com `profile: 'face:<id>'`.
9. **`paginas` no `deckConfig`** (decisão 19 do rascunho): aceito; entra na lista de adições ao protocolo a sinalizar.
10. **`key.vista`** (decisão 6 do rascunho): aceito; campo novo do preset, aditivo, a sinalizar.

## Respostas às dúvidas do plano final do servidor (`fase3-servidor-final.md`), 11/12/2026 noite

11. **Série da RAM só nas faces** (decisão 24 do plano final): aceito. A V1 e os perfis seguem recebendo o `updateKey` de hoje
    e o `KeyUpdateCache` continua cortando a RAM. Custo: o bloco grande de RAM num perfil não tem gráfico.
12. **O servidor atualiza a página `perfil` do `live` no `switchProfile`**: aceito (a página Perfil mostra sempre o perfil
    ativo). Custo: se um dia a página Perfil mostrar outro perfil, o deck terá de mandar `pageVisible`.
13. **`live` nulo para deck V1 e Android pareados** (o `online` continua): aceito; o gerenciador da fase 4 trata o nulo.
14. **Ordem: o servidor da fase 3 primeiro**, depois o deck; o check de contrato do `deckConfig.paginas` e o teste do
    `tipoDe` contra o `DEFAULT_FACES` ficam no plano do deck.
