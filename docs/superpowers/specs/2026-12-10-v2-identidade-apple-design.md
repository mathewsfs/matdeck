# MatDeck V2: "Faces de mesa", deck que se adapta à tela e gerenciador novo (design)

Data: 2026-12-10, revisada em 2026-12-11. Estado: **rumo e prévias aprovados pelo dono**. Este documento registra o que
foi aprovado e as decisões de construção. As decisões tomadas por mim estão marcadas *(decisão minha)*; o que o dono pediu
ou aprovou está sem marca. Cada decisão minha que muda o que ele vê tem uma chave para voltar atrás sem refazer o resto.

Prévias aprovadas (fora do repositório, não versionadas):

- `<prévias>/previa/`: faces no tablet.
- `<prévias>/previa-celulares/`: o motor de layout em celulares, em pé e deitado,
  mais o gerenciador.

## Intenção

O dono quer uma V2 do MatDeck "na linha de design da Apple". Para o deck, a referência é o modo Em Espera do iPhone deitado
num carregador: fundo de papel de parede, blocos grandes arredondados, números enormes, leitura de longe. Para o gerenciador,
um aplicativo de Mac atual: barra lateral, inspetor, claro por padrão. Ele pediu "minimalista moderno", "bem chique".

Junto vieram quatro defeitos que ele vive no dia a dia:

1. "Abrir e às vezes não abre direito." Acontece no PC, no clique no ícone do MatDeck.
2. "Fica estranho piscando no iPad." É a tela inteira que some e volta.
3. "Reorganizar os blocos é ruim; quando tá grande eu não consigo reorganizar."
4. "Às vezes ele volta ao tamanho original."

Depois de ver a prévia, ele acrescentou: o deck "não é exclusivo para iPad, às vezes eu posso usar no meu iPhone ou em um
Android que tenho aqui, então a tela tem que se adaptar da melhor forma possível". O deck precisa ficar bom em tablet e em
celular, em pé e deitado.

Ele também pediu para conferir se a tecnologia é a certa. Conclusão relatada a ele: **manter web + pacote ES5**. Flutter,
Capacitor, Expo, Svelte 5, Preact 11 e Vue 3 não rodam no iPad 2 (iOS 9.3.5). O Android 4.4 só roda com o Chrome 81.

## Objetivos

1. **Os quatro defeitos corrigidos, com teste.** Os três primeiros já estão prontos nos branches `tmp/v2-work` e
   `tmp/v2-reorder` (seção "Estado de partida").
2. **Deck "Faces de mesa".**
   - Três faces próprias (Mesa, Tocando, Sistema), cada uma com seu papel de parede, mais as páginas dos perfis.
   - Hora enorme e vidro só no que se toca.
   - Temas dia, noite e madrugada.
   - Um bloco **Contexto** de tamanho fixo, que muda de conteúdo conforme o estado (calmo, chamada, alerta).
3. **"Ligado acende"** em todas as teclas: ligado = bloco inteiro branco. A única cor de estado forte é o vermelho
   `#DC2626` do microfone mudo.
4. **Um motor de layout só** (`layout.js`), usado pelo deck e pelo gerenciador.
   - Escolhe a classe da tela pela área útil medida.
   - No tablet deitado, mostra o arranjo salvo pelo dono exatamente como está.
   - Nas outras classes, deriva o arranjo por prioridade, com páginas de continuação. Nada some.
5. **Gerenciador com cara de Mac.**
   - Barra lateral com Faces, Perfis, Aparelhos e Ajustes; canvas com o deck de verdade; inspetor.
   - Seletor "Ver a face em" para ver e ajustar cada classe de tela.
   - Tudo o que o gerenciador atual faz continua existindo.
6. **Gerenciador no iPad** ("lembra de fazer ele para rodar também lá no iPad"): no Safari atual, num aparelho a que o dono
   der essa permissão.
7. **Mesmos aparelhos de hoje.** iPad 2 (Safari 9), Chrome 81 no Android 4.4 e navegadores atuais. Tudo continua no
   Flatpak, sem dependência npm nova em produção.

## Não objetivos

- **Criar faces novas.** O gerenciador edita as três faces (mover, mudar tamanho, trocar ação), mas a lista e a ordem são
  fixas nesta versão *(decisão minha)*. O botão "Nova face" da prévia fica de fora.
- **Gerenciador no iPad 2 ou no Chrome 81.** O gerenciador exige um navegador atual. Só o deck roda no piso.
- **Cliente Android nativo** (`android-client/`). Está parado e continua fora das releases. Ele precisa só continuar
  funcionando: o protocolo é aditivo.
- **Sensor de luz para a madrugada.** O tema muda pelo horário.
- **Responder ao pedido de permissão do Claude pelo deck.** O toque leva à janela, como hoje.
- **"Manter os vizinhos"** (seção "Gerenciador"). Fica desenhado e não implementado.
- **Testar em aparelho real.** Eu não tenho acesso aos aparelhos. O dono testa antes do merge (seção "Entrega").

## Anti-objetivos (o que faria a V2 fracassar mesmo "funcionando")

- **Um perfil salvo pela V1 mudar de lugar ou de tamanho no tablet deitado.** Isso é o defeito 4 com outra cara.
- **Pisca de volta.** Atualização de estado (telemetria, mídia, mudo, sala de voz) nunca pode redesenhar a tela inteira,
  nem no iPad 2.
- **Bloco que muda de tamanho sozinho no gerenciador**, ou tecla que some ao reorganizar.
- **Usar ativos da Apple** (fontes SF, SF Symbols, marcas) **ou nomes da Apple na interface do produto.** Fontes do
  sistema e os ícones Lucide que o projeto já usa. Nomes de aparelhos (iPhone, iPad) só podem aparecer em documentos e no
  simulador do gerenciador, como rótulo de tamanho de tela de exemplo.
- **O deck no iPad 2 ficar lento ou travar.** Medir com o que der: tempo do `calcular` no Node como teto e regravações de
  estilo por quadro. O dono confirma no aparelho.
- **Quebrar o protocolo com um deck V1 em cache, ou com o cliente Android.**

## Restrições

- **Piso do deck.**
  - iPad 2 com iOS 9.3.5 e Safari 9: sem CSS Grid, `gap`, `clamp()`, `aspect-ratio`, Pointer Events nativos, `fetch` e `dvh`;
    `var()` não funciona dentro de `calc()`. Recebe `app.legacy.js` + `html.no-grid`.
  - Chrome 81 no Android 4.4: recebe o `app.js` moderno, mas não tem `gap` em flex, `inset`, `aspect-ratio` nem `:is()`.
- **Protocolo WebSocket só aditivo.** Campos e mensagens novos são opcionais, e um cliente que não os anuncia recebe só o
  que recebe hoje. Toda adição é sinalizada ao dono (seção "Protocolo").
- **Formato dos presets só aditivo.** Um `presets.json` gravado pela V2 continua legível pela V1, que só ignora os campos
  novos. Nada maior que 5×8 nem tecla fora de `rows*cols`, porque a V1 cortaria.
- **Sem dependência npm nova** no servidor nem no deck. `layout.js` é ES5 escrito à mão.
- **Testes sem navegador.** Só Node, `vm`, DOM falso e a suíte (`npm test` com HOME temporário). Capturas para documentação
  só com o Firefox headless que o projeto já usa, e só com dados de demonstração.
- **Repositório público.** Dados pessoais (perfis reais, nomes de salas, ícones do dono) não entram em teste, fixture nem
  captura. Para testar "perfil real", usar uma cópia saneada só na máquina; a fixture versionada é sintética, com a mesma
  forma.
- **Git.**
  - Commits no branch `feat/v2-identidade-apple`, por caminho explícito.
  - Push e PR autorizados. Merge, tag e build do Flatpak, só com pedido do dono.
- **CommonJS no servidor e nomes em inglês no código.** O app.js mantém os nomes de função e os comentários marcadores que
  os testes usam. A lista está em "Testes"; renomear qualquer um exige migrar o teste junto.

## Estado de partida (o que já existe em 2026-12-11)

Todo o trabalho já feito está em branches do próprio repositório (os worktrees ficam no scratchpad):

- **`tmp/v2-work`** (de `f6d05f6` a `9ebb038`, mais as correções da revisão que estão em andamento): defeitos 1 e 2.
  - Lançador do Flatpak: porta ocupada, clique duplo, espera do servidor.
  - Sem Google Fonts.
  - Ícone da bandeja com diagnóstico.
  - Deck que abre uma vez só (build por conteúdo).
  - iPad 2 sem o truque do NoSleep (`location.href` + `window.stop`), que fazia a tela piscar.
  - Deck que volta sozinho quando o servidor volta.
  - Atualização no lugar, sem redesenhar, e quedas breves sem escurecer.
  - Histerese de temperatura e RAM.
  - `updateKey` repetido cortado no servidor.
- **`tmp/v2-reorder`** (sai de `54a0e87`): defeitos 3 e 4 no gerenciador.
  - Mover nunca muda tamanho.
  - O alvo é a célula sob o ponteiro, com prévia do destino.
  - Atualizações ao vivo não interrompem o arrasto.
  - Mudar linhas ou colunas mantém cada tecla no lugar.
  - O campo Tamanho grava só a dimensão mudada.
  - O teste de teclado (seção 10) está escrito mas não implementado: há um patch salvo em
    `matdeck-v2-previa/patches/2026-12-11-reorder-test-wip.patch`.
- **Uma revisão adversarial dos commits de rede e pisca** achou defeitos reais. Um fluxo separado, já em andamento, está
  corrigindo cada um com teste em `tmp/v2-work`, e a fase 0 só começa quando ele termina. Quem constrói não implementa
  estes itens; recebe os commits prontos:
  - fader das ventoinhas preso abaixo do piso;
  - "imagem ocupando a tecla" que não preenche na atualização no lugar;
  - fader n/d que não volta;
  - realce de uso e HUD sem histerese;
  - um caso do iPad 2 ao acordar o PC.
  Os sete commits anteriores a `4a18134` entram na revisão final do branch inteiro.

**O defeito 4 ainda tem uma causa aberta.** O servidor nunca muda tamanho; a perda acontece no gerenciador. O
`tmp/v2-reorder` fechou arrastar, mudar a grade e o campo Tamanho. Faltam:

- **(a)** Um GET de `loadProfiles` respondido antes de um POST e resolvido depois dele repõe a cópia antiga.
- **(b)** Soltar de novo uma ação numa tecla que o dono reduziu a 1×1 reaplica o tamanho padrão do catálogo.
- **(c)** Dois gerenciadores abertos: o último salvamento ganha.

A V2 fecha as três com teste:

- **(a)** O gerenciador descarta a resposta de um GET que começou antes do último salvamento.
- **(b)** O tamanho padrão do catálogo só vale para tecla nova, ou seja, uma tecla que estava vazia antes da
  atribuição. "Vazia" aqui é o `isEmptyKey` do gerenciador: sem título, ação, ícone e badge. A unificação com a
  definição do deck vem na fase 1.
- **(c)** A V2 recusa salvar por cima de uma versão mais nova (seção "Modelo de dados", `rev`).

## Decisões de arquitetura

### 1. Evoluir o `app.js`, não trocar pelo `deck.js` da prévia *(decisão minha)*

O `deck.js` da prévia só rodou com dados de demonstração. O `app.js` real tem o protocolo, o pareamento, a recuperação de
conexão, a atualização no lugar e os testes que a protegem. Por isso a V2:

- **mantém o `app.js`** como dono do ciclo de vida, da conexão, das teclas (`createKeyElement`) e da atualização no lugar;
- **troca o posicionamento**: o único ponto onde a posição nasce hoje é `placeKey` (`renderGrid` e `renderSkeletonGrid`).
  Ele passa a gravar `left/top/width/height` em px a partir dos retângulos do motor, em todos os navegadores. O iPad 2 já
  posiciona assim, em %. O CSS Grid do deck sai;
- **porta da prévia**:
  - os renderizadores das faces e dos blocos novos (hora, Contexto, "agora", sala com avatares que encolhem, gráficos);
  - as regras de toque: redesenho só depois que o dedo sai, conciliação por `pointerId`, peteleco, um dedo novo que anula
    o deslize, volume arrastável no celular;
  - a medida das áreas seguras;
  - a paginação por pontinhos.
  Tudo isso é reescrito sobre os dados reais; os dados falsos, o hash de demonstração e a escala do palco ficam de fora.

### 2. Arquivos novos, ES5 escrito à mão, servidos separados

- **`server/web/layout.js`**: o motor. É UMD (`module.exports` e `window.MatDeckLayout`), usado pelo deck, pelo
  gerenciador e pelos testes no Node.
- **`server/web/faces.js`** *(decisão minha)*: os renderizadores das faces e dos blocos novos, em ES5 UMD, recebendo de
  fora o que precisam (documento, ícones, relógio). Fica fora do `app.js` para não dobrar o arquivo e para ser testável no
  Node com DOM falso.

Os dois são carregados por `<script>` antes do carregador do `index.html` (e, no `manage.html`, antes do `manage.js`).

- Não passam pelo Babel. O `es5check` passa a rodar neles no `build.js` e no job `deck-legado` da CI.
- O servidor já troca o `?v=` e já inclui qualquer arquivo de `server/web` no hash do build e no Flatpak.
- Fixtures de teste **não** ficam em `server/web`, porque entrariam no hash e seriam servidas.

### 3. Faces guardadas à parte, com o mesmo modelo de teclas

- **As faces ficam em `faces.json`**, na pasta de dados, e não no `presets.json`. A V1 listaria qualquer preset como perfil.
- **Os padrões ficam no código**, como os perfis embutidos, e o que o dono salva sobrescreve.
- **Uma face é um preset:** `{ id: 'mesa'|'tocando'|'sistema', name, rows, cols, keys, papel?, larga?, ajuste?, rev }`.
  - O editor e o `normalize` do gerenciador servem para as duas coisas.
  - As grades cabem no limite de 5×8: Mesa 6×4 vira `rows 4 × cols 6`, Tocando 7×5 vira `rows 5 × cols 7`, Sistema 6×4.
- **`larga`** é a variante do tablet largo (área útil ≥ 1100 de largura): `{ rows, cols, keys }`, com uma coluna a mais.
  - O deck escolhe pela largura medida, nunca pelo nome do aparelho.
  - No gerenciador, "gerar a partir da base" insere a coluna e empurra para a direita as teclas ancoradas à direita.
- **Endereçamento:** a face é resolvida como `face:mesa` em `getProfileDefinition`. O ":" não é aceito em id de preset do
  dono, então não colide. Assim `dispatchAction`, `decorateDefinition`, `KeyUpdateCache` e o contexto do Elgato
  (`contextFor(profileId, keyIndex)`) funcionam sem mudança.
- **Blocos novos são ações novas do catálogo:**
  - `clock:big`: hora, desenhada no cliente;
  - `context:auto`: o Contexto, decorado pelo servidor.
  Os outros blocos das faces usam ações que já existem, por exemplo `discord:toggle_mute` (mic),
  `discord:toggle_deafen` (surdo), `discord:ptt` (falar), `spotify:now_playing`/`player:now_playing` ("agora"),
  `*:prev/play_pause/next`, `vol_slider:*`, `stats:*`, `claude:summary`, `ai:claude`. A tabela tipo ↔ ação do motor fica
  no plano.

### 4. Ordem das páginas no deck e troca de perfil *(decisão minha; chave: `ui.deck.paginas`)*

- **Ordem:** o deck mostra, da esquerda para a direita, Mesa, Tocando, Sistema e **um lugar só, "Perfil"**, que mostra o
  perfil ativo, como na prévia. Nas classes derivadas, uma face ou o Perfil pode ter páginas de continuação.
- **Por que um lugar só:**
  - o deck só recebe a definição e o estado vivo do perfil ativo (`loadProfile` e `updateKey`);
  - montar todos os perfis exigiria uma mensagem nova, decorar todos no servidor e manter até 40 teclas a mais por perfil
    no iPad 2;
  - mostrar o vizinho como esqueleto e redesenhar depois ficaria perto do pisca.
- **Deslizar** só muda o que **este** aparelho mostra; nunca troca o perfil no servidor.
- **Trocar de perfil pelo deck:**
  - tocar no nome do perfil, que fica no pé da página Perfil ao lado dos pontinhos, abre a lista dos perfis visíveis;
  - escolher um manda `switchProfile`, como hoje.
  - **Mudança de hábito a sinalizar ao dono:** na V1, deslizar troca de perfil.
- **Auto-Perfil e teclas "Trocar de tela":**
  - com o aparelho na página Perfil, o conteúdo dela muda para o perfil novo, como hoje;
  - com o aparelho numa face, ele **fica** na face e só a página Perfil muda por baixo.
- **O servidor sabe a página de cada aparelho** só quando o deslize assenta (`pageVisible`), para a telemetria ir só para o
  que está visível.
- **Chave `ui.deck.paginas`:**
  - `faces-e-perfis` (padrão);
  - `so-perfis`: o comportamento da V1, sem faces e com o deslize trocando de perfil;
  - `so-faces`.
- **Aparelho novo:** abre na Mesa. Cada aparelho lembra a última página em `localStorage`.

### 5. Motor de layout: o que vem da prévia e o que muda

**Vem da prévia 2 como está:**

- as classes;
- os limiares (tablet ≥ 600 no lado menor; celular baixo com altura útil < 276; largo ≥ 1100);
- o toque mínimo (88 no tablet, 56 no celular);
- a célula mínima do arranjo salvo (104×88 nas faces, 88×88 nos perfis);
- as zonas (topo, meio, polegar);
- a derivação por prioridade com página de continuação;
- a regra híbrida dos perfis (`literal`, `por-linha`, `em-fila`);
- `calcular(face, vp, opcoes)`, com `vp = { w, h, safe }`.

**Correções obrigatórias antes de entrar no repositório** (achadas no mapeamento):

1. **O caminho literal do tablet deitado usa a semântica da V1:**
   - `tall` legado vale 2 linhas para fader;
   - células cobertas por bloco vazio ou oculto continuam cobertas;
   - uma tecla por célula não coberta, inclusive as vazias, que o deck desenha como espaço vazio.
   "Vazia" tem uma definição só, a do `hasKeyAction` do deck. Hoje há três definições que não batem.
2. **Páginas numeradas a partir de 0 em todo lugar**, inclusive no ajuste do dono. Um ajuste numa página que não existe
   vai para a última página + 1, sem deixar página em branco no meio.
3. **O motor recebe os ajustes de todas as classes** (`opcoes.ajustes`) e escolhe o da classe que de fato usou. Isso
   resolve o recuo de tablet deitado para tablet em pé.
4. **Tipo desconhecido vira tecla comum** no motor e no deck, sem quebrar.
5. **Sem teto de 8 alvos nos perfis** *(decisão minha)*. O teto vale só nas faces do celular em pé. Nos perfis o dono
   escolheu as teclas.
6. **O `id` do bloco é o `uid` da tecla** (seção "Modelo de dados"), não `'k'+index`, para o ajuste sobreviver a
   movimentos.
7. **Métricas próprias para os perfis no tablet** *(decisão minha)*. As métricas das faces (margem 24, vão 16, faixa de
   48 no pé) encolheriam as teclas dos perfis do iPad 2 em cerca de 8% na largura e 10% na altura. Por isso o
   motor aceita métricas por tipo de documento. O que "igual à V1" significa depende da fase:
   - **Fase 1** (motor, pele de hoje): os perfis no tablet deitado usam as métricas da V1 (vão de 8 px, 6 px com altura
     ≤ 600, margem de 8, sem faixa no pé). O teste exige **o mesmo retângulo da V1, com tolerância de 1 px de
     arredondamento**, em 1024×748 e 1024×768 (iPad 2 com e sem a barra de 20 px), 1180×820 e 1280×800, com e sem HUD.
   - **Fase 2** (pele nova): **mesmas células** (posição, span e ordem). Cada célula perde **no máximo 6% por eixo** em
     relação à V1 nas mesmas telas. Os pontinhos e o anel dos perfis ficam numa faixa de pé estreita, ou sobre a margem.
     Os números exatos ficam com quem constrói, dentro desse limite.

**As três decisões que eram do dono** (ele disse "continua" sem escolher), com o padrão igual ao que ele viu na prévia:

- **Perfil no celular** *(decisão minha; chave `ui.deck.perfilCelular: 'por-linha'|'em-fila'`)*:
  - padrão `por-linha`: cada linha do tablet começa uma linha nova, preservando os grupos que ele montou, ao custo de
    buracos;
  - `em-fila` preenche sem buracos e muda a ordem visual.
- **Ajuste que empurra os outros** *(decisão minha)*: quando o dono aumenta um bloco numa classe derivada, os vizinhos
  encolhem até o mínimo deles, e o que não couber vai para a continuação. Nada some.
- **Sala de voz no Tocando em chamada do iPad Air** *(decisão minha)*: os avatares encolhem para caber, como na prévia 2.
  Com isso, 3 dos 54 estados do tablet deitado mudaram em relação à prévia 1 (a sala inteira em vez de cortada).

### 6. Bloco Contexto

- **Tamanho fixo** pelo `colSpan`/`rowSpan` da tecla `context:auto`. O estado nunca muda o tamanho, só as partes por
  dentro.
- **Estado decidido no servidor**, no `decorateDefinition`, para todos os aparelhos concordarem:
  - **alerta**: um terminal do Claude pede permissão, ou `stats.hot` está ligado;
  - **chamada**: o dono está numa sala de voz;
  - **calmo**: nenhum dos dois.
  Chamada e alerta juntos dão alerta, com a sala como parte secundária *(decisão minha)*.
- **Partes por face e estado:** a tabela da prévia (`partesContexto`).
- **Toque:** cada parte é um sub-alvo com a ação da sua fonte. A sessão e o pedido vão para a janela do terminal; a sala
  vai para o Discord; a CPU vai para a face Sistema.
- **Na V1**, a tecla aparece como tecla comum com título.

### 7. Temas *(decisão minha; chave `ui.tema: 'auto'|'dia'|'noite'|'madrugada'`)*

- **Automático pelo relógio do aparelho:** dia das 6h às 18h, noite das 18h à 0h e madrugada da 0h às 6h. Os horários
  ficam em Ajustes.
- **Escolha por aparelho:** a folha de opções do deck tem a linha "Tema: Igual ao PC / Dia / Noite / Madrugada",
  guardada no aparelho. O padrão é "Igual ao PC".
- **Tokens de cor, raio, sombra e tipografia:** os da prévia 1 (NOTES, seção "Tokens"), com os contrastes medidos.
- **Pilha de fontes:** `-apple-system, BlinkMacSystemFont, "Adwaita Sans", "Inter", "Helvetica Neue", sans-serif`, sem
  arquivo de fonte.
- **Ligado acende:** ligado = preenchimento branco; mic mudo = `#DC2626`; na madrugada, preenchimento escuro com glifo claro.
- **Temas da V1:** o valor salvo vira `auto`, e a escolha de fonte continua.

### 8. Viewport, orientação e áreas seguras

- **`viewport-fit=cover`** no meta viewport, e áreas seguras medidas por sonda `env()`/`constant()`, com a regra dos 20 px
  do iOS 9 no app da tela de início.
- **`orientation: any`** no manifest. O `lockLandscape` sai.
- **Medir:**
  - **o que entra no motor:** a área útil medida (`clientWidth`/`clientHeight` do palco, com a altura protegida que o
    `pickViewportHeight` já usa); o `innerHeight` cru nunca entra;
  - **quando refazer o layout:** em rotação, resize, mudança de `--app-h`, volta do segundo plano, HUD que aparece ou some.
    Sempre só depois que o dedo sai da tela;
  - **o que o relayout faz:** regrava só o estilo dos nós que mudaram, comparando com o último retângulo aplicado. Não
    recria nada.
- **Posição só com `left/top`**, nunca com `transform`: `.is-pressed` usa `scale(0.97)`.
- **O vigia de "tela achatada"** continua valendo, ajustado para o posicionamento em px.

## Modelo de dados (tudo opcional; sem o campo, vale o comportamento da V1)

- **`key.uid`:** id estável do bloco, atribuído pelo servidor no `normalize` às teclas ocupantes que ainda não têm um.
  - É único por documento.
  - Viaja com a tecla ao mover.
  - Limpar a tecla descarta o `uid`.
- **`key.prio`:** inteiro de 0 a 100; o padrão é 50. O `normalize` arredonda e limita, e apaga o que não for número.
- **`doc.ajuste`:** `{ 'tablet-empe'|'celular-empe'|'celular-deitado'|'celular-baixo': { blocos: { <uid>: { c, r, w, h,
  pagina } } } }`.
  - `tablet-deitado` é recusado, porque lá vale a grade salva.
  - O `normalize` descarta classe desconhecida, `uid` que não existe mais e valores que não sejam inteiros válidos. Uma
    classe vazia some ("voltar ao automático").
- **`face.papel`:** `{ fundo: 'indigo'|'petroleo'|'capa'|'liso', imagem?: '/media/…' }`. Imagem só por `/media`, nunca
  embutida, porque o `loadProfile` espalha o documento inteiro.
- **`doc.rev`:** inteiro que o servidor incrementa a cada gravação.
  - O gerenciador da V2 manda o `rev` que leu no campo **`baseRev`** do corpo *(decisão da fase 0, ratificada)*. O `rev`
    que vem no corpo é só eco do documento lido e não conta; `baseRev` nunca é gravado. Assim uma aba do gerenciador da
    V1 aberta durante a atualização (que devolve o `rev` lido sem saber o que é) não fica presa em 409.
  - Se `baseRev` for menor que o atual, o servidor responde **409** com o documento atual, e o gerenciador avisa "mudou em
    outro lugar" sem perder a edição local. Cada documento em conflito guarda a sua edição e o seu aviso.
  - **Excluir um perfil ou restaurar o layout padrão conta como gravação.** O servidor guarda o `rev` do id excluído como
    lápide em **`presets.revs.json`**, ao lado do `presets.json` (a V1 não lê esse arquivo; ilegível = sem lápides). Um
    embutido restaurado volta com o `rev` da lápide, e recriar o id continua a contagem.
  - O mesmo contrato (`rev`, `baseRev`, 409) vale para `faces.json` na fase 3.
  - Isso fecha a hipótese (c) do defeito 4. A (a) é fechada pela guarda do GET (seção "Estado de partida").
- **`config.devices[id].gerenciar`:** booleano, falso por padrão (seção "Gerenciador no iPad").
- **`config.ui`:** `tema`, `temaHorarios`, `deck.paginas`, `deck.perfilCelular`. O `deepMerge` já aceita padrões novos.
- **Regras gerais:**
  - o `normalize` nunca grava valor padrão; só preserva e valida;
  - o `presets.json` gravado pela V2 abre na V1 sem diferença visível no tablet deitado.

## Protocolo (adições, todas a sinalizar ao dono)

**Do deck para o servidor:**

- **`clientHello` ganha campos opcionais:**
  - `caps: ['faces','layout']`;
  - `viewport: { w, h, safe: [t,r,b,l], dpr }`;
  - `classe`;
  - `pagina: { tipo: 'face'|'perfil', id }`.
  O servidor guarda isso por aparelho (já existe `ws._deviceId`) para o gerenciador mostrar "ao vivo no aparelho X".
- **`pageVisible { tipo, id }`** (novo): mandado quando o deslize assenta. Para o servidor, é o que decide para onde vai a
  telemetria e a troca de perfil.

**Do servidor para o deck:**

- **`deckConfig { perfilCelular, tema, temaHorarios }`** (novo): só para clientes com `caps` contendo `layout`.
  - Vai depois do `clientHello` e a cada mudança em `config.ui`.
  - O deck guarda uma cópia em `localStorage` para pintar o tema antes de conectar.
- **`loadFace { id, ...def }`** (novo): só para clientes com `caps` contendo `faces`.
- **`updateKey { profile: 'face:mesa', … }`:** só para esses mesmos clientes. O deck V1 não confere `msg.profile`, então
  não pode receber isso.
- **`loadProfile`** continua igual. Campos novos do documento (`uid`, `prio`, `ajuste`, `rev`) vão junto e são ignorados
  pela V1 e pelo cliente Android.

**Mantido sem mudança:** `keyDown`/`keyUp`, `setVolume`, `toggleMute`, `action`, `switchProfile`, `reload`, `notify`,
`profileList`, `hardwareStats`, `layoutDump`. O `layoutDump` ganha classe e retângulos no conteúdo que já manda.

## Deck: o que o dono vê

Igual às prévias aprovadas, com dados reais:

- **Faces:**
  - Mesa (voz, mídia, Contexto, hora);
  - Tocando (capa, faixa, transporte, volume, sala);
  - Sistema (CPU, GPU, RAM, IA e sessões do Claude).
- **Cada face tem seu papel de parede**, com versões de dia, noite e madrugada. A madrugada é chapada `#0a0000`.
- **Perfis:** as teclas de sempre (`createKeyElement`), com a pele nova:
  - vidro;
  - "Ligado acende";
  - raio de 20% do menor lado, entre 20 e 34 px.
- **Pontinhos no pé:**
  - um ponto por face e um para o Perfil, com o nome do perfil ativo ao lado, que abre a lista de perfis;
  - a continuação aparece como ponto menor, que acende se guarda um alerta;
  - no celular os pontos só indicam; o caminho é o deslize.
- **Ponto de conexão:** sai do canto superior esquerdo (ficaria em cima da hora) e vira um anel de 8 px no pé, com área de
  toque de 88×40. Com 48 de altura, ela cobriria as teclas.
- **Fora do ar:** a carência de 2 s e o texto estável das correções de pisca valem para a pele nova também.

## Gerenciador

**Estrutura** (como na prévia 2):

- **Barra lateral:**
  - Faces;
  - Perfis (meus e embutidos, marcas de oculto e ativo, menu de perfil);
  - Aparelhos (cada aparelho com classe, tamanho e o que mostra agora; renomear; permissão de gerenciar);
  - Ajustes, em seções. O formulário continua genérico por `data-path`, só reorganizado.
- **Barra de ferramentas:** título, linha de resumo, **"Ver a face em"** (as cinco classes, com aparelhos reais e telas de
  exemplo), Desfazer, Adicionar e Abrir deck.
- **Canvas:** o **deck de verdade** num iframe, no modo prévia.
  - É `index.html?previa=1`: sem WebSocket e sem `clientHello`.
  - Recebe por `postMessage`, na mesma origem: documento, classe, tela, estado e tema, e as atualizações vivas que o
    gerenciador recebe pelo WebSocket dele.
  - Por cima vai uma camada de alvos, alças, faixa do sistema e molduras de continuação, calculada pelo mesmo `layout.js`.
- **Inspetor:**
  - grupos ao estilo do Mac, com tudo o que o inspetor atual tem: título, badge, ícone, envio de imagem, "imagem
    preenche", escala, 4 cores, ação, parâmetros, Tamanho, Testar tecla e Property Inspector de plugin;
  - "Tamanho e lugar" diz onde a mudança vale.
- **Biblioteca:** o catálogo real (`/api/actions`), com busca, grupos, "já está na face" e o tamanho padrão.

**Regras de edição:**

- **Ninguém muda de tamanho sozinho.** Mover nunca muda tamanho; vale o planejador do `tmp/v2-reorder` (`planMove`,
  `planRect`, `spanProblem`, `planGridResize`), aplicado sobre o arranjo salvo.
- **Crescer sobre célula ocupada** *(decisão minha, junta a recusa do reorganizar com a prateleira da prévia)*:
  - o inspetor recusa com o motivo e oferece **"Tirar X da face e crescer"**;
  - o que sai vai para a prateleira **"Fora da face"**, guardada em `doc.fora` e de onde volta arrastando;
  - nada vai para a prateleira sem esse clique.
- **Soltar uma ação numa tecla que já tem tamanho próprio** mantém esse tamanho. O tamanho padrão do catálogo só vale para
  tecla nova. Isso fecha a hipótese (b) do defeito 4.
- **Nas classes derivadas:**
  - arrastar ou redimensionar cria o `ajuste` daquela classe;
  - aparecem o alfinete, "−N linhas" em quem cedeu espaço e "Voltar ao automático";
  - **perfis** em classe derivada só mudam de lugar; o tamanho se muda no tablet deitado.
- **Teclado:**
  - setas andam só entre teclas visíveis;
  - Espaço ou Enter pega a tecla, com prévia, e as setas movem;
  - Shift + setas mudam o tamanho;
  - Esc e Tab cancelam;
  - pegar, mover, mudar o tamanho, soltar e cancelar são anunciados numa região viva. Andar com as setas não é
    anunciado, porque o leitor de tela já lê a tecla em foco;
  - Enter numa tecla com conteúdo pega a tecla, e F2 vai ao título. É mudança de hábito, a sinalizar ao dono.
  O teste de teclado do `tmp/v2-reorder` (patch salvo) é a base.
- **Desfazer:** histórico local de até 50 passos por documento, com botão e Ctrl+Z.

**Gerenciador no iPad** *(decisão minha nos limites de segurança)*:

- **Quem pode:** um aparelho pareado ganha a permissão **gerenciar** só por um interruptor em Aparelhos, ligado no
  gerenciador do **PC**. Vem desligado.
- **O que ele pode:** com a permissão, o aparelho abre `/manage` e grava perfis, faces, mídia e troca de perfil.
- **O que continua só no PC:**
  - campos secretos de Ajustes (chaves, senhas, Client Secret), que não aparecem nem são gravados;
  - plugins (instalar e remover);
  - Iniciar com o PC, Parar e Reiniciar servidor;
  - caminhos de arquivo e trecho do hook;
  - dar ou tirar a permissão de gerenciar.
- **Layout responsivo:**
  - abaixo de 1100 px de largura, o inspetor vira folha;
  - abaixo de 900 px, a barra lateral recolhe.
- **Toque:**
  - Pointer Events com toque de 250 ms para pegar, como hoje;
  - as explicações que estavam só em `title` e `:hover` ganham um botão de informação;
  - sem `color-mix()`;
  - `-webkit-user-select`.

## Testes (sem navegador)

**Contrato com os testes de hoje.** Ficam os nomes de função e os marcadores que os testes extraem do `app.js`:
`applyProfile`, `syncKeysInPlace`, `keyShape`, `sameKeyShapes`, `spanOf`, `createKeyElement`, `updateSingleKeyUI`,
`applyIconScale`, `morphChildren`, `patchHtml`, `setConnectionState`, `apiFetch`, `connectionVerdict`, `pollStatus`,
`initWebSocket`, `pickViewportHeight`, `syncViewportHeight`, `markReloadedFor` etc. Também os marcadores
`// SESSÃO E EMPARELHAMENTO POR PIN`, `// BOOT`, `// MANTER A TELA ACESA` e a string `<meta charset="UTF-8">`.

**Testes novos:**

- **`deck-layout.test.js`:** o motor.
  - **Fixture congelada** em `server/test/fixtures/` com os retângulos e as partes do Contexto do tablet deitado, gerada
    uma vez a partir do deck aprovado (prova de conceito: 102 verificações, 0 falhas). Ela registra o md5 da origem.
  - **Retrato** das classes derivadas nas 36 telas simuladas.
  - **As invariantes do `teste-layout.js`:**
    - nenhuma sobreposição, nada fora da grade ou da área segura, nada sumido;
    - toque mínimo;
    - teto de alvos.
  - Cerca de 680 mil verificações em menos de 1 s.
- **`deck-v1-literal.test.js`:** perfis sintéticos com a forma dos perfis reais.
  - Formas cobertas:
    - 4×7 com blocos 2×2, 3×2, 3×1, 2×1;
    - 3×5 com fader 1×3;
    - faders `tall` sem `rowSpan`;
    - teclas vazias com badge;
    - blocos que passam da borda.
  - Fase 1: o retângulo de cada tecla no tablet deitado sai igual ao da V1, com 1 px de tolerância, nas telas da seção
    5, item 7.
  - Fase 2: mesmas células, e nenhuma célula perde mais de 6% por eixo.
  - O retângulo da V1 é calculado por uma réplica, no teste, da conta do `placeKey` e do CSS Grid da V1. A réplica é
    conferida contra o caminho `no-grid` do `app.js` atual antes de ele mudar.
  - Uma cópia saneada do perfil real roda só na máquina, fora do repositório.
- **`deck-faces.test.js`:** `layout.js` + `faces.js` + `app.js` inteiros em `vm`, com DOM falso, WebSocket, fetch e
  relógio falsos. Confere:
  - retângulos iguais aos do motor;
  - Contexto com o mesmo tamanho em todos os estados;
  - "Ligado acende" e `#DC2626`;
  - temas;
  - atualização de estado sem recriar nós (o pisca);
  - relayout só depois que o dedo sai;
  - nenhum "undefined", "NaN" ou "[object" no texto.
- **`deck-css-compat.test.js`:** regras estáticas de CSS para o piso:
  - sem `var()` dentro de `calc()`;
  - Grid, `gap`, `clamp`, `aspect-ratio`, `inset` e `dvh` só dentro de `@supports` ou de `html:not(.no-grid)` com
    alternativa;
  - sem `:is()` fora de `@supports`.
- **`faces-server.test.js`:**
  - `faces.json`: padrões, sobrescrita, `normalize`, `uid`, `prio`, `ajuste` e `rev` com 409;
  - `loadFace` e `updateKey` de face só para quem anunciou `caps`;
  - estado do Contexto.
- **`manage-v2.test.js`**, sobre o `fake-manage-dom.js` do `tmp/v2-reorder`:
  - barra lateral, "Ver a face em", ajuste por classe gravado no POST, prateleira só por clique, desfazer e teclado;
  - todas as funções do gerenciador atual ainda presentes: perfis, Ajustes, plugins, pareamento, Property Inspector.
- **`manage-permissions.test.js`:** aparelho sem permissão recebe 403; com permissão, não vê nem grava segredos, plugins ou
  autostart.
- **ES5:** o `es5check` roda em `layout.js` e `faces.js` (CI e `build.js`). O teste da suíte pula quando o
  `@babel/parser` não estiver instalado e diz isso.

**Capturas** de antes e depois, para o PR, só com dados de demonstração e o Firefox headless.

## Entrega

**Fases.** Cada fase termina com a suíte verde e commits no branch:

0. **Integração.**
   - Juntar `tmp/v2-work` (com as correções da revisão) e `tmp/v2-reorder` em `feat/v2-identidade-apple`.
   - Resolver os conflitos no `manage.js` e no `app.js`.
   - Rodar a suíte.
   - Implementar o teste de teclado e as hipóteses (a) e (b) do defeito 4.
1. **Motor no deck.**
   - `layout.js` com as correções da seção 5 e os testes do motor e do literal.
   - O deck posiciona por retângulo, com `viewport-fit`, orientação livre, áreas seguras, relayout e `clientHello`
     ampliado.
   - Os perfis passam a se adaptar a celular e tablet, ainda com a pele de hoje.
2. **Pele nova do deck.**
   - Tokens, temas, "Ligado acende", vidro, pontinhos, anel de conexão.
   - Vale para os perfis que já existem.
3. **Faces.**
   - `faces.json`, `loadFace`, `pageVisible`, `clock:big`, `context:auto`.
   - `faces.js` com as três faces e a ordem das páginas.
4. **Gerenciador.**
   - Pele de Mac, barra lateral, canvas com o deck no modo prévia, inspetor, "Ver a face em", ajuste por classe,
     prateleira e desfazer.
   - Permissão de gerenciar e layout para o iPad.
5. **Fechamento.**
   - README: navegadores suportados, com Chrome 81 e iPad 2.
   - CHANGELOG.
   - Versão `2.0.0-beta.1` (seção seguinte).
   - Revisão final do branch inteiro, capturas de antes e depois.

**Push e PR.** Faço o push e abro o PR quando a fase 2 estiver pronta: é a primeira coisa que o dono consegue testar nos
aparelhos dele. Daí em diante, as fases seguintes vão para o mesmo PR. **Merge, tag e build do Flatpak só com pedido dele.**

**Teste nos aparelhos.** Antes do merge, o dono abre o deck no iPad 2, no iPad Air, no iPhone e no Android. Eu só sirvo a
pasta pela rede quando ele pedir.

## Versão

**`2.0.0-beta.1`.**

- O README do projeto diz que mudança no formato de presets ou config sobe o primeiro número, e a V2 acrescenta campos ao
  preset e ao config.
- **Pontos a sinalizar:**
  - a mudança é aditiva: a V1 continua lendo o que a V2 grava;
  - a pasta de dados ganha o arquivo `presets.revs.json` (lápides do `rev`), e o POST de perfil aceita o campo `baseRev`;
  - o protocolo ganha campos e mensagens novas, sem tirar nada;
  - a 1.4.0 nunca saiu da beta. A 1.4.0-beta.1 vira a última da linha 1.x.
- O `package-lock.json` (ainda em 1.3.1) é alinhado junto.

## O que fica para quem constrói

- Nomes internos de funções novas, divisão do CSS em seções, a tabela tipo ↔ ação, e o formato exato do retrato das
  classes derivadas.
- Como o modo prévia do deck recebe as atualizações vivas, desde que use `postMessage` na mesma origem e nunca abra
  WebSocket.
- A ordem dos commits dentro de cada fase.
