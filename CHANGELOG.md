# Changelog

Todas as mudanças relevantes ficam aqui. O formato segue o [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/)
e as versões seguem [SemVer](https://semver.org/lang/pt-BR/). Betas são pré-releases (`-beta.N`).

## [Não lançado]

## [2.0.0-beta.1] - 2026-12-12

A V2: o deck passa a se adaptar à tela do aparelho (tablet ou celular, em pé ou deitado), ganha três faces de mesa
(Mesa, Tocando e Sistema) e uma pele nova com temas de dia, noite e madrugada, e os quatro defeitos que mais
incomodavam na V1 saem (abrir o MatDeck no PC, a tela piscando no iPad 2, reorganizar blocos grandes e o tamanho que
voltava ao original). O gerenciador ganha pele nova, edita as faces e abre no iPad. Entra aqui também tudo o que
estava em "Não lançado" desde a 1.4.0-beta.1.

O primeiro número sobe porque o protocolo, os presets e a configuração ganham campos (a 1.4.0 nunca saiu da beta: a
1.4.0-beta.1 é a última da linha 1.x). Tudo é aditivo: o `presets.json` gravado pela V2 abre na V1, um perfil salvo
pela V1 aparece nas mesmas células no tablet deitado, e um deck antigo em cache, o cliente Android e uma aba velha do
gerenciador seguem funcionando com o servidor novo (a lista do que foi acrescentado está em "Protocolo e dados").
Ainda falta testar em aparelho real (iPad 2, iPad, iPhone e Android 4.4) e o gerenciador novo no navegador do PC e no
iPad: até aqui foi só com testes automáticos e capturas.

### Mudanças de hábito
- **Deslizar não troca mais de perfil.** Com as faces, o deslize anda entre Mesa, Tocando, Sistema e o Perfil (e pelas
  páginas de continuação) e para nas pontas. Para trocar de perfil, toque no nome do perfil, no pé da página Perfil:
  abre a lista. As teclas "Trocar de tela" e o Auto-Perfil seguem funcionando; se o aparelho está numa face, ele fica
  nela e só a página Perfil muda por baixo. Para voltar ao deslize da versão 1: Ajustes → Dispositivos → Páginas do
  deck → "Só os perfis (como na versão 1)".
- **Aparelho novo abre na Mesa**, e cada aparelho lembra a última página em que ficou.
- **O deck gira com o aparelho.** Antes, "Tela cheia" travava a orientação na horizontal; agora o deck refaz as teclas
  ao girar, e o atalho da tela inicial também gira.
- **O ponto de conexão e o botão de tela cheia saíram do canto superior esquerdo.** O anel de conexão fica no pé, à
  esquerda, e abre a folha de opções (a "Tela cheia" continua lá). A primeira tecla não ganha mais o recorte do canto.
- **Tema:** o "Escuro/Claro" da folha de opções virou "Igual ao PC / Dia / Noite / Madrugada". Quem tinha escolhido
  Escuro ou Claro num aparelho volta ao automático ("Igual ao PC").
- **Tecla ligada acende** (o bloco inteiro fica branco) e, enquanto está ligada, ignora a cor própria que você deu a
  ela. O microfone mudo fica em vermelho (`#DC2626`).
- **Teclas dos perfis até 6% menores no tablet** por causa da faixa de pé (40 px; 32 em tela baixa). Elas ficam nas
  mesmas células e na mesma ordem de antes.
- **Gerenciador com outra cara.** Uma barra lateral lista Faces, Perfis, Aparelhos e Ajustes e leva no pé os chips de
  estado e o botão AUTO; o seletor de perfil do topo saiu (escolher um perfil na lateral continua o ativando no
  tablet). O painel de ações da direita virou a **Biblioteca**, que abre e fecha pelo botão **Adicionar** (Esc também
  fecha), o inspetor ficou em grupos (Tecla, Aparência, Ação, Tamanho e lugar, Testar) e o botão de plugins foi para a
  lateral. O gerenciador agora segue o tema claro ou escuro do sistema; antes era sempre escuro.
- **Teclado no gerenciador.** Enter (ou Espaço) numa tecla com conteúdo agora pega a tecla, e as setas escolhem o lugar
  onde soltar; para ir ao título, use F2 (antes o Enter ia ao título). Shift + setas mudam o tamanho, e Ctrl+Z (ou
  Cmd+Z) desfaz.

### Adicionado
- **Faces de mesa**: três páginas novas antes do perfil, cada uma com o próprio papel de parede e feitas para ler de
  longe. **Mesa**: hora e data grandes, microfone, surdo, **Falar** (segurar para falar, como o PTT do Discord), abrir
  o Discord, o que está tocando e o bloco Contexto. **Tocando**: capa grande, faixa e artista, anterior, play/pause e
  próxima, volume (arraste, ou toque na metade esquerda ou direita para tirar ou pôr 5%) e hora. **Sistema**: CPU, GPU
  e RAM com o número grande e o gráfico dos últimos 60 s, o uso do Claude e a lista dos terminais do Claude Code. O
  estado é o real e só chega às faces que o aparelho está vendo. Em tablet largo (1100 px ou mais de largura útil)
  cada face ganha uma coluna a mais. A lista e a ordem das faces são fixas nesta versão.
- **Bloco Contexto** (`context:auto`): um bloco de tamanho fixo que muda por dentro conforme o momento, decidido no
  servidor para todos os aparelhos concordarem. Calmo: a sessão do Claude Code que está trabalhando (Mesa) ou a lista
  das sessões (Sistema); sem sessão, ou na Tocando, fica vazio. Chamada: a sala de voz do Discord, com quem está
  falando, e o microfone. Alerta: um terminal do Claude Code pedindo permissão, ou a CPU ou a GPU quente (liga em
  75 °C, desliga em 72 °C). Cada parte tem o próprio toque: a sessão e o pedido levam à janela do terminal, a sala ao
  Discord e a CPU quente à face Sistema. Num deck da versão 1 ele aparece como tecla comum, com título. O catálogo de
  ações ganha o grupo **Hora e Contexto** (`clock:big` e `context:auto`).
- **Deck que se adapta à tela.** O deck mede a área útil (sem o entalhe e as barras do sistema) e escolhe o arranjo
  por ela, nunca pelo nome do aparelho: tablet deitado, tablet em pé, celular em pé, celular deitado e celular deitado
  baixo (altura útil menor que 276 px, por exemplo com o teclado aberto). No tablet deitado vale o arranjo que você
  salvou, no mesmo lugar e no mesmo tamanho. Nas outras telas as teclas se rearrumam por prioridade, e o que não cabe
  vai para páginas de continuação: nada some. O arranjo é refeito ao girar, ao redimensionar, ao voltar do segundo
  plano e quando o HUD aparece ou some, sempre só depois que o dedo sai da tela. Respeita o entalhe e a barra de
  status (`viewport-fit=cover`, e os 20 px do iOS 9 aberto pela Tela de Início).
- **Perfis no celular**: Ajustes → Dispositivos → "Perfis no celular". "Cada linha começa uma linha nova" (padrão)
  mantém os grupos que você montou, com alguns espaços vazios, e passa para a fila quando isso poupa uma página; "Em
  fila, sem buracos" ocupa os espaços e muda a ordem (`ui.deck.perfilCelular`).
- **Páginas de continuação, pontinhos e deslize**: um pontinho por página no pé (no tablet dá para tocar nele; no
  celular ele só indica, o caminho é o deslize), com o nome do perfil ao lado. A continuação de uma face aparece como
  um pontinho menor, que acende se guarda um Contexto em alerta. Páginas do deck em Ajustes → Dispositivos: "Faces e
  perfis" (padrão), "Só os perfis (como na versão 1)" e "Só as faces" (`ui.deck.paginas`).
- **Faixa de pé**: o anel de conexão (muda de cor enquanto reconecta e quando o servidor está fora do ar) abre a folha
  de opções; o nome do perfil abre a lista de perfis na página Perfil.
- **Temas Dia, Noite e Madrugada**, automáticos pelo relógio do aparelho: dia a partir das 06:00, noite das 18:00 e
  madrugada da 00:00 (Ajustes → Tema do deck muda os horários ou fixa um tema, `ui.tema` e `ui.temaHorarios`). Cada
  aparelho pode ter o seu na folha de opções: "Igual ao PC / Dia / Noite / Madrugada". A madrugada é um fundo chapado
  quase preto, com glifos vermelhos e sem vidro, para o quarto escuro.
- **Pele nova**: teclas de vidro (com desfoque só nos navegadores novos), papel de parede e cor da barra do navegador
  por face e por tema, cantos proporcionais ao tamanho da tecla e fontes do sistema.
- **Faces no servidor**: as três vêm prontas e o que você salvar vai para `faces.json`, que sobrescreve o padrão;
  `DELETE /api/faces/<id>` volta ao padrão. Cada face leva papel de parede (`papel`), a variante do tablet largo
  (`larga`) e as teclas com `uid`, `prio` e `vista`.
- **Teclas com identidade**: cada tecla com conteúdo ganha um `uid` estável (acompanha a tecla quando ela muda de
  lugar), uma prioridade `prio` de 0 a 100 (quem fica primeiro numa tela pequena) e, nas faces, a `vista` do bloco
  "agora" (`capa` ou `faixa`). O ajuste do arranjo por tela (`ajuste`) é lido e gravado pelo servidor, e as faces o
  editam no gerenciador.
- **Gerenciador novo.** Pele nova com barra lateral e barra de ferramentas (título, resumo da tela, Ver a face em,
  Desfazer, Adicionar, Abrir deck e Ajustes). No centro fica o **deck de verdade**: o próprio deck, em modo prévia,
  dentro de um quadro, com as teclas de edição por cima, do tamanho exato do bloco desenhado, e com o estado vivo
  (microfone mudo, telemetria, o que está tocando). O inspetor em grupos diz onde a mudança de tamanho vale ("Vale para
  o arranjo salvo (tablet deitado)") e escreve o motivo de um tamanho recusado ao lado do seletor. A Biblioteca mostra o
  tamanho padrão das ações maiores que 1×1 (por exemplo "2×1"), que só vale para tecla nova. Cada aparelho na lateral
  mostra o nome, o tipo e o tamanho da tela, um ponto verde se está conectado e o que ele mostra agora; clicar nele põe a
  tela dele no canvas, e o lápis o renomeia (só no PC).
- **Crescer sobre uma tecla ocupada, só com o seu clique, e a prateleira "Fora da face".** Quando um tamanho é recusado
  só porque há outras teclas no caminho, o inspetor oferece **Tirar X da face e crescer**; nada sai sem o clique. As
  teclas tiradas vão para a prateleira **Fora da face** (embaixo do canvas, até 40) e voltam arrastando (mouse ou toque)
  ou por Enter e setas, com o mesmo tamanho, para uma célula livre. O aviso de que saíram traz o botão Desfazer.
- **Desfazer** no gerenciador: botão na barra e Ctrl+Z (ou Cmd+Z), até 50 passos por perfil e por face, só neste
  navegador. Digitar seguido no mesmo campo conta como um passo, e o que o Desfazer volta é gravado como qualquer edição
  (com o aviso de conflito se outro gerenciador mudou o documento). A pilha some quando o servidor troca o documento por
  outro ou quando você escolhe "Usar a do servidor".
- **Faces editáveis no gerenciador.** Mesa, Tocando e Sistema aparecem em Faces, na lateral (com o aparelho que a mostra
  agora, ou o número de blocos), e se editam como um perfil: blocos, tamanhos, inspetor e Biblioteca (sem os plugins, e
  com "já está na face" no que a face já tem). Gravam em `faces.json` com o mesmo `rev` e o mesmo aviso "mudou em outro
  lugar" dos perfis, e o menu da face tem **Restaurar o padrão da face**. A face no canvas é a viva: telemetria, o que
  está tocando e o Contexto chegam enquanto você edita.
- **Ver a face em.** Escolhe a tela em que o canvas mostra o documento: as cinco telas do deck, com os aparelhos
  conectados (pela tela que o deck mediu, nunca pelo nome) e telas de exemplo, inclusive um tablet largo. Cada tela diz
  se é o "arranjo salvo", "automático" ou "ajustado", e a linha de resumo da barra diz "ao vivo no X", "X usa esta tela"
  ou "exemplo de W × H". Nas telas com entalhe a faixa do sistema aparece hachurada, e as páginas de continuação ganham
  moldura e seletor de página. Num perfil, as telas derivadas só se veem: o tamanho se muda no tablet deitado.
- **Ajuste por tela nas faces.** Numa tela derivada, arrastar um bloco (ou a alça do canto, ou as setas e Shift + setas)
  grava o ajuste só daquela tela, e o tablet deitado não muda. O bloco ajustado ganha um alfinete, quem cedeu espaço ganha
  "−N linhas" e uma faixa diz "ajustado nesta tela" e tem **Voltar ao automático**. O ajuste entra no Desfazer.
- **Gerenciador no iPad.** Cada aparelho pareado ganha, em Aparelhos na lateral do PC, o interruptor **Pode gerenciar**
  (desligado por padrão; só o PC o liga e desliga). Com ele, o aparelho abre `/manage`, grava perfis, faces e imagens e
  troca o perfil do tablet, mas não vê senhas, chaves, endereços nem caminhos de arquivo, e plugins, Iniciar com o PC,
  Servidor, o trecho do hook e o piso e o filtro das ventoinhas ficam só no PC. Tirar a permissão fecha o gerenciador
  do aparelho na hora; o deck dele continua. O layout acompanha a tela: abaixo de 1100 px o inspetor e a Biblioteca
  viram uma folha embaixo, abaixo de 900 px a lateral recolhe atrás de um botão, e as explicações que eram dicas ao
  passar o mouse viram botões de informação. No toque, segure cerca de um quarto de segundo para arrastar.
- Testes sem navegador para a V2: o motor de layout (cerca de 800 mil conferências), os perfis da versão 1 contra uma
  réplica do cálculo antigo (tolerância de 1 px), o deck dos dois bundles (moderno e ES5) rodando num DOM falso, as
  regras de CSS do piso (iPad 2 e Chrome 81) e o contrato entre o servidor e o deck.
- Seção **Servidor** nos Ajustes: mostra se o ícone da bandeja está ativo ou por que não subiu (PySide6 ausente no
  sistema, sessão sem bandeja, ícone fechado) e tem "Reiniciar servidor" e "Parar servidor" (o segundo pede um
  segundo clique), para quem fica sem o menu do ícone. `GET /api/status` ganhou `tray: { enabled, running, error, closed }`.
- **Iniciar com o PC** (Ajustes → Iniciar com o PC): caixa que cria ou remove o atalho de autostart
  `~/.config/autostart/br.com.matdeck.MatDeck.desktop` na hora, pelo host (funciona no Flatpak). O servidor sobe com a
  sessão, com o ícone na bandeja e sem abrir o gerenciador; desligar pela Inicialização automática do KDE também
  vale (o arquivo é a fonte da verdade). Novo modo `matdeck autostart` no lançador do Flatpak (sai se já estiver no
  ar). Rotas `GET/POST /api/autostart` (POST só do próprio PC). No macOS a opção fica oculta (LaunchAgent do
  instalador). Módulo: `src/platform/linux/autostart.js`.
- Recarga periódica do deck nos tablets (Ajustes → Dispositivos, `ui.deckReloadMinutes`; 0 = desligado) e um vigia
  no próprio deck que recarrega a página ao detectar a tela "achatada" do iPad 2 (teclas com altura ínfima).
- Grupo **Claude Code**: a tecla **Claude: resumo** (2×2 por padrão, estique até a largura da tela) lista os
  terminais do Claude Code abertos no PC como a tela do relógio: uma linha por sessão com o nome (do `/rename`,
  senão o título automático, senão a pasta), a atividade e há quanto tempo, barra na cor do estado, quem precisa
  de você primeiro (a tecla fica vermelha e pulsa); um toque foca a janela desse terminal (no Maestri, a janela
  do Maestri). Esc e permissão negada são lidos do transcript, como no relógio. Mascote animado (GIF por estado,
  pasta em Ajustes → Claude Code, servido em `/api/claude/mascot/<estado>.gif`): um em cada linha do resumo
  (padrão), só no canto, ou os dois (`claude.mascotMode`). O estado vem do hook
  `scripts/claude-code-hook.py`, que o servidor mantém copiado em `~/.local/state/matdeck/claude-code-hook.py`
  (visível ao host mesmo no Flatpak). Em Ajustes → Claude Code: pasta, linhas do resumo, prazos (`claude.*`) e o trecho
  do `settings.json` com botão "Copiar". Rotas `GET /api/claude` e `POST /api/claude/refresh`. Módulo:
  `src/claudeSessions.js`.
- Grupo **Data (assistente de voz)**, para o assistente de voz local (API em `http://127.0.0.1:8765`):
  **Data: falar** (toque alterna a escuta, segurar interrompe; selo PRONTA/OUVINDO/TRANSCREVENDO/PENSANDO/
  FALANDO/OFF com cores e pulso enquanto ouve), **Data: parar**, **Data: escuta livre** (ON/OFF) e
  **Data: status** (2×1: estado, cérebro, escuta livre e STT). Estado em tempo real pelo WebSocket da Data,
  com sondagem HTTP de reserva e reconexão em backoff quando ela está fora do ar (teclas em cinza).
  Endereço em Ajustes → Data (`data.url`, ou `MATDECK_DATA_URL`). Módulo: `src/dataAssistant.js`.
- "Reiniciar servidor" no menu do ícone da bandeja (Linux): `POST /api/restart` (só do próprio PC) encerra
  com código 75 e o lançador (`start-server.sh` ou o Flatpak) sobe o servidor de novo. Serve para aplicar
  uma atualização do Flatpak sem fechar e abrir o app.
- macOS (beta): o servidor roda no Mac com o **MatDeck Helper**, app nativo em Swift (`macos/MatDeckHelper`)
  que o servidor inicia sozinho e usa por socket Unix para atalhos e teclas de mídia (CGEvent), janela
  ativa e foco com troca de aba (Acessibilidade + AppleScript), aplicativos com ícones, volume master
  (CoreAudio), bloqueio de tela e ícone na barra de menus. Faders sem mixer aparecem como `n/d`. Dados em
  `~/Library/Application Support/MatDeck`. Sem telemetria, Spotify/mídia nem pacote ainda (ROADMAP 1.5).
- `GET /api/status` → `capabilities.keysReady` (teclas prontas em qualquer plataforma) e, no Mac,
  `helper`, `helperVersion`, `accessibility`.
- Testes: cliente do helper, teclas, janelas, apps, áudio, bandeja e servidor inteiro em modo darwin
  contra um helper falso (`server/test/fake-helper.js`); integração na VM (`test/integration/darwin-vm.js`).

### Alterado
- O deck posiciona as teclas pelo motor de layout (`layout.js`, ES5 escrito à mão, o mesmo no deck e nos testes), em
  pixels, em todos os navegadores: sai o CSS Grid. No tablet deitado cada tecla cai no mesmo retângulo da versão 1
  (conferido com tolerância de 1 px em 1024×748, 1024×768, 1180×820 e 1280×800, com e sem HUD); com a faixa de pé, as
  teclas dos perfis ficam no máximo 6% menores.
- A folha de opções ganha a linha de tema por aparelho e perde o Escuro/Claro; a lista de perfis é uma folha própria,
  aberta pelo nome do perfil.
- `layout.js` e `faces.js` ficam fora do Babel (escritos em ES5 à mão): o `build.js` do bundle legado e o job "Deck
  ES5" da CI conferem que eles são mesmo ES5. O `package-lock.json`, que estava em 1.3.1, foi alinhado à versão.
- O canvas do gerenciador passa a ser o próprio deck em modo prévia, com as teclas de edição por cima; o desenho próprio
  das teclas fica só nos alvos (invisíveis com o deck pronto), no fantasma do arrasto e como reserva se o quadro não
  carregar.
  A edição pendente é gravada ao sair da página ou ao ir para o segundo plano, sem esperar o intervalo do salvamento. A
  configuração do plugin (Property Inspector) só abre no gerenciador do PC, decidido pela sessão e não pelo endereço da
  barra; no aparelho aparece "Os ajustes deste plugin abrem só no computador."
- O servidor trata a página do gerenciador à parte: ela não conta como deck (não recebe a recarga periódica nem o
  `deckConfig`, e não aparece como a tela ao vivo do aparelho). A guarda de acesso compara o caminho já decodificado e
  sem diferenciar maiúsculas, e o aviso que um aparelho sem permissão recebe em `/manage` diz que o dono pode liberá-lo
  em Aparelhos, no gerenciador do computador.
- Ventoinhas: o piso do fader (`fans.minPercent`) e o filtro que poupa a bomba e a AIO (`fans.excludePattern`) só mudam no
  PC. Um aparelho com a permissão de gerenciar não os vê (a linha some dos Ajustes dele) e não consegue gravá-los (403),
  porque piso 0 ou filtro vazio deixariam o fader parar a bomba. Um filtro que não é uma expressão regular válida passa
  a valer o padrão de fábrica (`pump|bomba|aio`), com um aviso no log, em vez de desligar a proteção; só o filtro vazio,
  escolhido de propósito no PC, deixa de poupar a bomba.
- Chip **Teclas** do gerenciador passa a refletir `capabilities.keysReady`: no Linux fica verde só com
  ydotool ou xdotool (o kdotool foca janela, mas não envia tecla; antes o chip ficava verde só com ele).
- O cliente Android (APK) saiu das releases e da CI; o deck é acessado pelo navegador do tablet ou
  celular. O código continua em `android-client/` como experimental (ver ROADMAP).
- README revisado: capturas de tela do deck, do gerenciador e do PIN; seções "Estrutura" e "Painel web"
  (página antiga) removidas; referências a "⚙ Configurações" viraram "Ajustes" do gerenciador.
- Camada de plataforma (`server/src/platform/`) isola teclas, janelas, apps, áudio, mídia, hardware e
  bandeja; os perfis declaram atalhos por sistema e `GET /api/status` informa `platform`. Preparação
  para o macOS; sem mudança de comportamento no Linux.

### Corrigido
- Reorganizar blocos grandes no gerenciador (defeito da V1): arrastar uma tecla mira a célula sob o ponteiro e mostra
  o destino antes de soltar (o retângulo do tamanho do bloco, as teclas que vão se deslocar e, se não der, o motivo).
  Mover nunca muda o tamanho de ninguém: um destino livre move, teclas e blocos inteiros dentro do destino trocam de
  lugar, e o que não cabe é recusado dizendo quem atrapalha, com a grade como estava. Atualizações ao vivo
  (telemetria, mídia) e trocas de perfil pelo tablet não interrompem mais o arrasto.
- Perfil que voltava ao tamanho original (defeito da V1): mudar as linhas ou as colunas mantém cada tecla no mesmo
  lugar e nunca apaga uma tecla com conteúdo (recusa e lista as que impedem); o campo Tamanho grava só a dimensão que
  você mudou; soltar uma ação numa tecla que você reduziu para 1 × 1 não devolve o tamanho padrão do catálogo (ele só
  vale para tecla nova); uma recarga dos perfis que começou antes de um salvamento não repõe a cópia antiga; trocar de
  perfil com um salvamento no ar não perde a edição. Com dois gerenciadores abertos, o segundo a salvar recebe o aviso
  "mudou em outro lugar" (mantendo a sua edição, com a opção de gravar a sua versão por cima) em vez de apagar em
  silêncio o que o outro gravou.
- Fader das ventoinhas abaixo do piso mostrava 0% para sempre no deck (o servidor responde com o mesmo 20% e o cache
  cortava a resposta; o mesmo valia para o selo OFF); "imagem ocupando a tecla" ligada numa tecla que já tinha ícone
  ficava pequena no canto; o fader `n/d` que voltava a funcionar (macOS) seguia apagado e sem toque depois de salvar
  no gerenciador; o realce de uso da CPU e da GPU (liga em 81%, desliga em 77%) e o HUD de temperatura seguem a mesma
  histerese das cores de alerta; o bloco de estatística mudo (sala de voz) perde o fundo e a borda próprios na
  atualização no lugar.
- Ajustes que não salvavam numa instalação nova: a validação exigia 1 a 65535 de todo campo numérico, mas o padrão
  de "Recarregar o deck a cada (min)" é 0 (desligado) e o piso do fader aceita 0. Cada campo agora valida pelos
  próprios limites (e número quebrado é recusado em vez de virar inteiro calado).
- Lista do Auto-Perfil vazia nos Ajustes: `GET /api/autodetect` respondia 500 desde a camada de plataforma
  (`WindowDetector` sem import); a lista vem de `platform.windows.DETECTABLE_APPS`.
- Deck e gerenciador em branco por vários segundos com a internet lenta: as páginas carregavam as fontes do Google
  Fonts no `<head>`, o que segura os scripts até a folha chegar. Agora usam a fonte do sistema e não pedem nada fora
  da rede local.
- MatDeck que "não abre" no PC: com o servidor parado, clicar no ícone subia o servidor sem abrir nada (só o
  segundo clique abria o gerenciador); agora o lançador espera o servidor responder e abre o gerenciador.
  "Abrir gerenciador" com o servidor parado abria uma página de conexão recusada; agora sobe o servidor antes.
  Um segundo clique (ou o início automático) durante a subida morria com a porta ocupada: o servidor sai com o
  código 76 e o lançador espera o outro MatDeck em vez de falhar (antes o erro chegava sem tratamento ao
  WebSocketServer e a mensagem "Porta já está em uso" nunca aparecia). A espera pelo servidor roda num único
  processo, com tempo-limite de 1,5 s por consulta, e avisa por notificação quando nada responde em 30 s; o servidor
  volta sozinho depois de uma queda (desiste com notificação após 4 quedas em 1 minuto) e, sem terminal, a saída
  dele fica em `<dados>/logs/server.log`.
- iPad 2 piscando a tela inteira a cada 20 s: com "Manter tela acesa" ligado (o padrão), o NoSleep.js do iOS 9
  navega para a própria página e chama `window.stop()` (é o único jeito dele sem vídeo), e o deck rearmava isso
  sem parar porque não reconhecia esse modo. No iOS < 10 o deck não usa mais o truque: a opção fica escondida e o
  painel orienta a deixar o Bloqueio Automático do iPad em "Nunca". Android e iOS atuais seguem com o vídeo mudo.
- Deck abrindo duas vezes: o deck se apresentava com a versão fixa `1.3.1` e o servidor (`1.4.0-beta.1`) pedia
  recarga em toda conexão nova, então cada abertura carregava a página duas vezes (no iPad, a tela inteira some e
  volta). Agora o servidor compara a impressão digital dos arquivos (`build`) e só usa a versão para deck antigo,
  sem `build`; a versão do deck e do gerenciador vem da página (meta `matdeck-version`), sem número fixo no código.
  A impressão digital passa a usar o conteúdo dos arquivos, inclusive `vendor/`: no Flatpak todo arquivo tem
  data 0 e uma troca de mesmo tamanho não chegava aos tablets. A recarga por versão só acontece se o navegador
  conseguir guardar a marca da sessão (sem isso, no Safari antigo em navegação privada, virava laço).
- Deck preso em "Servidor indisponível" depois que o PC voltava: no Safari do iPad 2 o pedido de sessão abortado
  (por `window.stop()` ou pela rede que caiu) ficava pendente para sempre e nada mais tentava reconectar. Todo pedido
  do deck ao servidor tem prazo de 8 s, o `fetch` do bundle legado rejeita quando o pedido é interrompido (`abort` ou
  só `loadend`, como no Firefox) e a leitura periódica do `/api/status` retoma a sessão quando o servidor responde.
- Deck trocado pela página de erro do navegador: o vigia da tela achatada recarregava mesmo com o servidor fora, e a
  página de erro não volta sozinha. O vigia só age com o deck conectado, e toda recarga intencional (periódica, por
  versão nova ou do vigia) confere antes se o servidor responde.
- Deck "conectado" com a conexão morta (PC suspenso, Wi-Fi que caiu sem fechar o socket): as teclas não faziam nada
  e o ponto seguia verde. Sem mudar o protocolo, o deck confere pelo `/api/status`: duas leituras seguidas sem
  resposta, estatísticas novas no servidor que não chegam pelo socket ou um socket que não abre com o servidor
  respondendo fazem o deck reconectar na hora. Voltar ao primeiro plano confere a conexão na hora. Uma leitura que
  vence o prazo enquanto o socket abre ou recebe mensagens não conta: no iPad 2, quando o PC acorda, os pedidos
  antigos ainda presos fazem o `/api/status` novo esperar na fila do navegador até o prazo.
- Blocos de estatística piscando no iPad: cada atualização (várias por segundo) reescrevia o bloco inteiro e recriava
  as imagens, inclusive os GIFs do mascote, que o navegador decodificava de novo a cada vez (pesado no iPad 2, de
  512 MB, e causa provável das recargas da página pelo Safari). O deck agora muda só o texto e os atributos que
  mudaram, nos mesmos nós, e no Safari antigo o ajuste do tamanho da fonte mede só o texto novo (antes, um
  `getComputedStyle` por texto a cada atualização). O servidor deixou de reenviar a mesma atualização de tecla (num
  teste de 30 s, metade das atualizações da RAM repetia o conteúdo anterior).
- Tela inteira sumindo e voltando a cada reconexão (servidor reiniciado, Wi-Fi piscando) e a cada salvamento no
  gerenciador: o perfil recebido redesenhava a grade toda. Com o mesmo perfil e a mesma estrutura, as teclas são
  atualizadas no lugar; a grade só é redesenhada quando muda a posição, o tamanho, a ação, o tipo ou o app do fader,
  ou o modo do bloco. Atualizar uma tecla não apaga mais a marca de espaço vazio nem a de fader indisponível (`n/d`).
- Queda breve escurecendo a tela: o deck escurecia na hora com "Servidor indisponível" e alternava esse texto com
  "Reconectando..." a cada tentativa. Agora uma queda de até 2 s só muda o ponto de status (que fica em
  "Desconectado" até voltar, sem piscar entre as tentativas); depois disso o cartão diz "Reconectando..." e só passa
  a "Servidor indisponível" com 15 s sem conexão. A primeira tentativa depois de uma conexão aberta cair sai em
  0,3 s (antes, 2,5 s).
- Cor de alerta piscando: a RAM perto de 85% ou a temperatura perto de 75 °C trocava a cor e o realce da tecla a
  cada segundo. As marcas agora têm histerese: a temperatura liga em 75 °C e só desliga em 72 °C; a RAM liga em 86%
  e só desliga em 82%. O estado vai junto das estatísticas (`stats.hot`).
- Altura do deck no Safari 9 (iPad 2): a reserva `100dvh` não existe lá e a regra `var(--app-h, 100dvh)` anulava o
  `100vh` até o deck gravar a altura. A reserva agora é `100vh`; o `dvh` só vale onde o navegador o entende.
- Flatpak: a API do Discord ficava "fechada" (socket IPC não encontrado) mesmo com o Discord aberto sempre que o
  MatDeck subia antes dele. O sandbox só montava a pasta `xdg-run/app/com.discordapp.Discord` se ela já existisse
  na partida, e `/run/user` é limpo a cada boot; agora a pasta é criada na partida (`:create`) e o socket aparece
  assim que o Discord abre.
- Deck no iPad 2 (Safari 9, sem CSS Grid): depois de muito tempo parado as teclas viravam barras
  achatadas no topo da tela. O Safari entregava um `innerHeight` quase zero ao acordar e nada
  recalculava; agora a altura absurda é ignorada e reconferida (pageshow, visibilitychange e vigia).

### Protocolo e dados (só adições)
Nada foi removido nem mudou de significado: são campos e mensagens novos, e o que depende de `caps` só vai a quem as
anuncia (o deck da versão 1, o cliente Android e o gerenciador seguem recebendo o que recebiam).

- **Deck → servidor.** `clientHello` ganha campos opcionais: `caps` (`["layout", "faces"]`), `viewport`
  (`{ w, h, safe: [t, r, b, l], dpr }`), `classe` (uma das cinco telas) e `pagina`
  (`{ tipo: "face" | "perfil", id }`); o servidor os guarda por aparelho, e o gerenciador do PC os vê em `live` no
  evento `devices`. Um novo `clientHello` sai quando a classe da tela muda (girar o aparelho).
  `pageVisible { tipo, id }` (novo) sai quando o deslize assenta: é ele que decide para onde vão a telemetria e o
  estado vivo das faces. `keyDown` e `keyUp` ganham `part` (a parte tocada do Contexto; o aparelho nunca manda uma
  ação) e o `profile` delas pode ser `"face:<id>"`.
- **Servidor → deck.** `deckConfig { perfilCelular, tema, temaHorarios: { dia, noite, madrugada }, paginas }` (novo),
  só para quem anunciou `layout`, depois de cada `clientHello` e a cada mudança em `config.ui`.
  `loadFace { id, profile: "face:<id>", ...documento }` (novo), só para quem anunciou `faces`: as três faces depois do
  `deckConfig` e, daí em diante, a face fresca quando o `pageVisible` a põe à mostra. `updateKey` de face traz
  `profile: "face:<id>"` e o `uid` do bloco, e só vai a quem a está vendo. `loadProfile` leva as teclas com `uid`,
  `prio` e `vista`, mais `ajuste` e `rev` no documento; quem não os conhece os ignora.
- **Presets e faces (HTTP).** `rev` em cada documento: o servidor o incrementa a cada gravação.
  `POST /api/presets/:id` e `POST /api/faces/:id` aceitam `baseRev` (o `rev` que o cliente leu); se for menor que o
  atual, nada é gravado e a resposta é **409** `{ success: false, conflict: true, error, preset }` com o documento
  atual. Sem `baseRev` grava como antes, e o `baseRev` nunca é gravado. Excluir um perfil ou restaurar o layout padrão
  também conta: o `rev` fica guardado ("lápide") em `presets.revs.json` e `faces.revs.json`, ao lado de `presets.json`
  e `faces.json` (a versão 1 não lê esses arquivos). Novas rotas: `GET /api/faces`, `GET` e `POST /api/faces/:id` e
  `DELETE /api/faces/:id` (restaura o padrão), como as de presets, só do próprio PC e de um aparelho com a permissão de
  gerenciar; uma face nunca vira perfil ativo.
- **Documento.** Tecla: `uid`, `prio` e `vista`. Perfil ou face: `ajuste` (`tablet-empe`, `celular-empe`,
  `celular-deitado` ou `celular-baixo`, com `blocos` por `uid` em `c`, `r`, `w`, `h` e `pagina`; o tablet deitado usa
  a grade salva e nunca tem ajuste) e `rev`. Só nas faces: `papel` (`fundo` `indigo`, `petroleo`, `capa` ou `liso`; a
  imagem só por `/media`) e `larga` (a variante do tablet largo).
- **Configuração e aparelho.** `config.ui`: `tema` (`auto`, `dia`, `noite` ou `madrugada`), `temaHorarios` (`HH:MM` de
  cada tema), `deck.paginas` (`faces-e-perfis`, `so-perfis` ou `so-faces`) e `deck.perfilCelular` (`por-linha` ou
  `em-fila`). No `localStorage` do aparelho: `matdeck.pagina` (a última página), `matdeck.tema` (o tema escolhido na
  folha de opções) e `matdeck.deckConfig` (cópia do último `deckConfig`, para pintar o tema antes de conectar); o
  `matdeck.theme` da versão 1 é apagado. O `manifest.webmanifest` passa a `orientation: "any"` e o `viewport` a
  `viewport-fit=cover`.
- **Permissão de gerenciar (HTTP).** `GET /api/session` ganha `gerenciar` (`true` no PC; num aparelho, só com a permissão
  ligada), e `GET /api/devices` e o evento `devices` ganham `gerenciar` em cada aparelho. Rota nova
  `POST /api/devices/:id` com `{ name?, gerenciar? }` (renomear e dar ou tirar a permissão), só do próprio PC. A
  permissão fica em `devices.json` (modo 600), ao lado do hash do token, e é lida do registro a cada pedido.
- **O que um aparelho com permissão alcança.** `/manage` e uma lista fixa de rotas (`MANAGE_PATHS`, em
  `server/src/manageAccess.js`): ler ações, ícones, perfis, presets, faces, aparelhos e a configuração; gravar,
  excluir, restaurar e ocultar perfis e presets; gravar e restaurar o padrão das faces; `POST /api/profile/switch`,
  `POST /api/media`, `POST /api/config`, `GET` e `POST /api/autodetect` e `GET /api/spotify/resolve`. Seguem só do PC:
  plugins, PINs, `POST` e `DELETE /api/devices/:id`, `/api/autostart`, reiniciar e parar o servidor, `/api/claude`
  (menos o mascote), `/api/discord/authorize`, `/api/presets/:id/apply` e `/elgato/*`.
- **`/api/config` filtrado.** Para um aparelho, `GET /api/config` vem sem segredos (senhas, chaves e tokens), caminhos de
  arquivo, endereços e portas, sem `server`, sem o estado interno do Discord e das ventoinhas e sem o piso e o filtro das
  ventoinhas (`fans.minPercent` e `fans.excludePattern`; a lista é `CONFIG_PC_ONLY`). Um `POST /api/config` de aparelho
  que toca algum desses caminhos recebe **403** `{ success: false, error, forbidden: [...] }` e nada é gravado; a
  resposta que devolve a configuração também vem filtrada.
- **WebSocket do gerenciador.** O código de fechamento **`4403`** ("Permissão de gerenciar removida") fecha só o soquete
  do gerenciador daquele aparelho: o deck dele continua aberto e o gerenciador não tenta reconectar. O evento `devices`
  vai também ao gerenciador de um aparelho com permissão (o `pairing`, com os PINs, segue só no PC). O `clientHello` do
  gerenciador (`device: "Manage"`) é tratado à parte: não é um deck (sem `deckConfig`, sem recarga periódica, fora de
  `live`) e anuncia `caps: ["faces"]`, o que dá ao servidor um estado só dele para mandar as `loadFace` e o `updateKey`
  da face que o canvas mostra. O gerenciador manda `pageVisible { tipo, id }` (`face` ou `perfil`) quando o documento do
  canvas muda, e isso não mexe na página que o aparelho mostra.
- **Modo prévia do deck** (`postMessage` entre duas janelas da mesma origem; não é protocolo do servidor).
  `index.html?previa=1`, dentro de um quadro do gerenciador, é o `app.js` de sempre sem WebSocket, sem pedidos ao
  servidor, sem ler nem gravar o `localStorage` e sem recarregar a página; aberto sem um pai, o `?previa=1` é ignorado.
  O gerenciador manda `{ matdeckPreview: 1, type: "server" | "page" | "safe" | "relayout" | "adjust", … }` (o `server`
  leva um `loadProfile`, `loadFace`, `updateKey`, `hardwareStats`, `profileList` ou `deckConfig`) e o deck devolve
  `{ matdeckPreview: 1, type: "ready" | "layout", … }`, com o retângulo de cada bloco que o motor desenhou.
- **Documento.** `fora` (preset e face): a prateleira "Fora da face", com até 40 teclas, sem `index` e só com ação.
  `colSpan` e `rowSpan` fora de 1 a 8 e um `uid` repetido ou em uso são tirados do item; uma face não guarda plugin
  ali; sem itens, o campo não é gravado. A versão 1 o ignora. O `fora` não vai no `loadProfile` nem na `loadFace` dos
  decks (nenhum deck o usa, e com 40 itens a mensagem passava de 32 KB para 102 KB): o gerenciador o lê por
  `GET /api/profiles`, `/api/presets` e `/api/faces`.
- **Janela em foco.** `GET /api/autodetect` e `GET /api/status` só trazem `lastDetectedWindow` (título e aplicativo da
  janela em foco) quando quem pergunta é o próprio PC; um aparelho pareado, com ou sem a permissão de gerenciar, recebe
  o resto da resposta sem esse campo. Nenhum deck, gerenciador ou APK usava esse campo.

## [1.4.0-beta.1] - 2026-10-24

Primeira versão publicada no GitHub.

### Adicionado
- Emparelhamento por PIN de 4 dígitos para tablets, celulares e o APK; o PIN aparece só no gerenciador,
  o aparelho fica lembrado por cookie HttpOnly (hash em `devices.json`) e pode ser removido em
  Ajustes → Dispositivos.
- Gerenciador, configuração, presets, plugins e desligamento só respondem ao próprio PC (loopback).
- Validação do cabeçalho Host contra DNS rebinding, com `server.allowedHosts` para nomes extras.
- Discord por RPC/IPC: mute, surdo, estado da sala de voz e PTT por segurar (keyDown ao tocar,
  keyUp ao soltar) no deck.
- Auto-Perfil nasce desligado, lembra o último estado e permite escolher o perfil que cada aplicativo
  ativa (ou "Não trocar").
- Grupos de ações do gerenciador nascem recolhidos.
- Telemetria: slider de tamanho da fonte, temperatura da GPU, e detecção de CPU e GPU por fabricante
  pelo kernel: AMD (`k10temp`/`zenpower`, `amdgpu`), Intel (`coretemp`, Arc via `xe`/`i915`) e NVIDIA.
  Em máquinas com gráfico integrado e placa dedicada, a dedicada é a escolhida.
- Modo econômico: sem cliente conectado os coletores desaceleram (hardware 10 s, CoolerControl 30 s,
  Spotify 10 s, sem posição de mídia); com GPU NVIDIA e cliente conectado, um único `nvidia-smi`
  contínuo substitui um processo por segundo.
- Spotify: mixer de volume, fader deitado e ação unificada focar/abrir.
- Imagens e GIFs nas teclas (upload pelo gerenciador para `media/`).
- Players de mídia do sistema (MPRIS) com painel de controles.
- Deck compatível com Safari 9 (iPad 2): bundle ES5 gerado por Babel, toque, layout sem grid e
  diagnóstico remoto de layout.
- Testes automatizados em `server/test` (`npm test`), CI no GitHub Actions e release automática
  (Flatpak e APK) a partir de tags.
- LICENSE (MIT), CONTRIBUTING, SECURITY, ROADMAP e templates de issue e PR.

### Alterado
- `presets.json` deixou de ser versionado; o endereço padrão do servidor TeamSpeak ficou vazio.
- `app.legacy.js` passa a ser conferido na CI contra o `app.js`.

### Corrigido
- Ícone da bandeja órfão ou duplicado no Plasma com Flatpak; a bandeja abre o gerenciador pelo bus do host.
- CoolerControl respeita o bloqueio por tentativas e não insiste com token recusado.
- Erros em JSON, validação de preset, favicon e recuo do monitor de IA após HTTP 429.
- Telemetria de áudio e ventoinhas; apps fechando junto com o servidor.
- Requisições de outras origens bloqueadas; injeção de comando pelo caminho de credenciais.

### Segurança
- adm-zip 0.6.1 (bomba de descompressão, symlinks, SUID, entradas duplicadas) e body-parser 1.20.9
  (DoS por bytes extras); `npm audit` sem vulnerabilidades.

## [1.3.1] - 2026-10-19

Servidor, deck web, cliente Android e Flatpak (`br.com.matdeck.MatDeck`), com perfis para TeamSpeak,
Discord, Google Meet, Nextcloud Talk, OBS e Spotify, mixer de volume, telemetria, plugins Elgato,
uso de IA (Claude Code e Codex CLI), ventoinhas (CoolerControl) e ícone na bandeja.

## [1.3.0] - 2026-10-16

## [1.2.0] - 2026-10-14

[Não lançado]: https://github.com/mathewsfs/matdeck/compare/v2.0.0-beta.1...HEAD
[2.0.0-beta.1]: https://github.com/mathewsfs/matdeck/compare/v1.4.0-beta.1...v2.0.0-beta.1
[1.4.0-beta.1]: https://github.com/mathewsfs/matdeck/compare/v1.3.1...v1.4.0-beta.1
[1.3.1]: https://github.com/mathewsfs/matdeck/releases/tag/v1.3.1
