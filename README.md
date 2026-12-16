# MatDeck 🎛️

[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg)](LICENSE)
[![Versão](https://img.shields.io/github/v/release/mathewsfs/matdeck?include_prereleases&label=vers%C3%A3o)](https://github.com/mathewsfs/matdeck/releases)
[![CI](https://github.com/mathewsfs/matdeck/actions/workflows/ci.yml/badge.svg)](https://github.com/mathewsfs/matdeck/actions/workflows/ci.yml)
[![Servidor](https://img.shields.io/badge/servidor-Linux%20%C2%B7%20Flatpak-informational)](#flatpak-instalar-como-aplicativo)
[![Deck](https://img.shields.io/badge/deck-Android%204.4%2B%20%C2%B7%20iOS%209%2B%20%C2%B7%20navegador-informational)](#navegadores-suportados)

Transforma um tablet ou celular antigo com **Android 4.4.4+ (API 19)**, ou um **iPad 2 com Safari 9**, em um Stream Deck para o seu PC Linux, com foco em **TeamSpeak, Discord e Google Meet**, mais OBS Studio, Nextcloud Talk, Spotify, mixer de volume, ventoinhas e telemetria de hardware. Software livre sob a licença MIT.

> *MatDeck turns an old Android tablet, phone or iPad into a Stream Deck for your Linux PC. Documentation is in Brazilian Portuguese; the code and the issue tracker welcome English.*

## Instalação rápida

1. Baixe o `MatDeck.flatpak` da [última versão estável](https://github.com/mathewsfs/matdeck/releases/latest) ou de uma [beta](https://github.com/mathewsfs/matdeck/releases) e instale: `flatpak install --user MatDeck.flatpak`.
2. Abra **MatDeck** no menu: o servidor sobe (com um ícone na bandeja, se o sistema tiver PySide6) e o gerenciador abre em `http://localhost:8888/manage` assim que ele responde.
3. No tablet ou celular, abra `http://<ip-do-pc>:8888` no navegador e digite o PIN de 4 dígitos que aparece no gerenciador. Pronto: monte seus perfis arrastando ações.

Não há aplicativo para instalar no aparelho: o deck roda no navegador, então funciona em qualquer tablet ou celular da rede, de qualquer fabricante.

Canais: **estável** (`vX.Y.Z`) para o dia a dia e **beta** (`vX.Y.Z-beta.N`) para quem quer testar antes. Detalhes em [ROADMAP.md](ROADMAP.md) e o histórico em [CHANGELOG.md](CHANGELOG.md).

## Como é

![Face Mesa no tablet: hora grande, microfone, surdo, falar, Discord e o que está tocando, em vidro sobre o papel de parede da noite](docs/images/deck.png)

*A face **Mesa** no tablet (1280×800, tema da noite): hora e data grandes, voz e o que está tocando, para ler de longe.
Deslizando, vêm a **Tocando**, a **Sistema** e o seu perfil.*

![Perfil Principal no tablet: quinze teclas em vidro com TeamSpeak, Discord, Meet, OBS, volume e atalhos](docs/images/deck-perfil.png)

*O perfil no tablet deitado fica exatamente como você montou no gerenciador. Os pontinhos no pé mostram as páginas.*

![Duas telas de celular em pé: a Mesa com a hora no alto e os controles embaixo, e o perfil com as teclas rearrumadas linha por linha](docs/images/deck-celular.png)

*No celular em pé, a Mesa e o perfil se rearrumam para a tela. O que não cabe vai para páginas de continuação.*

![A face Tocando no tema do dia e a face Sistema no tema da madrugada, em vermelho escuro](docs/images/deck-temas.png)

*Os temas seguem o relógio do aparelho: **dia**, **noite** e **madrugada**, que fica em vermelho escuro para não ofuscar.*

![Gerenciador no PC: barra lateral com faces, perfis, aparelhos e ajustes, o deck de verdade no centro e o inspetor à direita](docs/images/manage.png)

*O gerenciador no PC: faces e perfis na barra lateral, o próprio deck no centro (o que você vê é o que o tablet mostra)
e o inspetor à direita. Ele também abre no iPad, se o aparelho tiver a permissão "Pode gerenciar".*

![Cartão de emparelhamento no gerenciador com o PIN de 4 dígitos, nome e IP do aparelho e botão Recusar](docs/images/manage-pin.png)

*Um aparelho novo pede para conectar: o PIN aparece só no gerenciador, com o nome e o IP de quem pediu.*

Dois componentes:

- **Servidor Linux** (Node.js): gerenciador em `http://localhost:8888/manage`, WebSocket para o deck, integrações com os apps.
- **Deck web** (HTML/JS puro, com bundle ES5 para navegadores antigos): em `http://<ip-do-pc>:8888`, no navegador do tablet ou celular, em pé ou deitado. Três faces de mesa (Mesa, Tocando e Sistema) e as teclas dos seus perfis, com tema de dia, noite e madrugada. Veja "Telas do tablet" e "Navegadores suportados".

Existe também um cliente Android nativo em `android-client/` (Java puro, minSdk 19), mas ele está fora das releases e da CI por enquanto; o caminho oficial é o navegador. Veja o [ROADMAP.md](ROADMAP.md).

---

## Requisitos no PC (Fedora / KDE Wayland testado)

| O que | Para quê | Como instalar |
|---|---|---|
| Node.js 18+ | servidor | já vem no Fedora (`sudo dnf install nodejs`) |
| `ydotool` + serviço ativo | enviar atalhos para Discord/Meet no Wayland | `sudo dnf install ydotool` e depois o ajuste de socket descrito abaixo |
| `kdotool` (opcional) | focar a janela certa mais rápido no KDE; detectar o app ativo em outros compositores Wayland | `sudo dnf install kdotool` (ou `cargo install kdotool`) |
| `pactl`/`wpctl` | mixer de volume | já vem com PipeWire |
| `python3-pyside6` | ícone do servidor na bandeja do sistema (opcional) | `sudo dnf install python3-pyside6` (Bazzite, Silverblue e Kinoite: `rpm-ostree install python3-pyside6` e reiniciar) |
| `nvidia-smi` (só NVIDIA) | uso, temperatura e VRAM da GPU NVIDIA | vem com o driver proprietário |
| `lm_sensors` (opcional) | reserva para a temperatura da CPU quando o kernel não expõe o sensor em `/sys` | `sudo dnf install lm_sensors` |

**Ajuste do ydotool (uma vez):** o serviço padrão do Fedora cria o socket só para root. Rode:

```bash
sudo systemctl enable --now ydotool
sudo mkdir -p /etc/systemd/system/ydotool.service.d
printf '[Service]\nExecStart=\nExecStart=/usr/bin/ydotoold --socket-path=/tmp/.ydotool_socket --socket-perm=0666\n' \
  | sudo tee /etc/systemd/system/ydotool.service.d/override.conf
sudo systemctl daemon-reload && sudo systemctl restart ydotool
```

O chip **Teclas** no pé da barra lateral do gerenciador fica verde quando o socket está utilizável.

**CPU e GPU de qualquer fabricante.** A telemetria lê o kernel direto em `/sys`, sem ferramenta extra: temperatura da CPU pelo `k10temp`/`zenpower` (AMD, sensor Tctl/Tdie) ou `coretemp` (Intel, "Package id 0"), com `thermal_zone` e `sensors` como reserva; GPU AMD pelo driver `amdgpu` (uso, temperatura "edge", VRAM usada e total); GPU Intel Arc pelo `xe`/`i915` (temperatura e VRAM total; o kernel não expõe o uso, então a tecla mostra "--"); NVIDIA pelo `nvidia-smi` (sem ele, só a temperatura do `nouveau`). Em máquinas com gráfico integrado e placa dedicada, a dedicada (fora do barramento PCI 00) é a escolhida. O servidor imprime no início o que detectou: `[HardwareMonitor] CPU ... | GPU: ...`.

Em X11 o `xdotool` é usado no lugar de `ydotool`/`kdotool`. No KDE (Wayland ou X11) o foco de janela sem `kdotool` usa um script KWin via DBus (funciona, só é um pouco mais lento) e a detecção do app ativo usa um script KWin persistente, sem precisar de `kdotool`. No Wayland o `xdotool` nunca é usado para ler a janela ativa: ele só enxerga janelas XWayland e aborta (core dump) nas nativas; se abortar em um atalho, é desligado até reiniciar o servidor.

---

## Início rápido

Para iniciar o servidor no dia a dia: `./start-server.sh` na pasta do projeto (ou o atalho "MatDeck" no menu, depois de rodar `./scripts/install-desktop.sh` uma vez). Ele sobe em `http://localhost:8888`, o tablet reconecta sozinho e o TeamSpeak autentica com a chave salva. Para parar: `Ctrl+C` no terminal.

```bash
./start-server.sh                 # sobe o servidor e avisa se falta ydotool/kdotool
./scripts/install-desktop.sh      # opcional: cria o atalho "MatDeck" no menu do KDE
```

No tablet, abra `http://<ip-do-pc>:8888` no navegador (o IP aparece no início do log do servidor e em `GET /api/status`). Na primeira conexão o aparelho pede um **PIN de 4 dígitos**, que aparece no gerenciador do PC (veja "Acesso" abaixo); depois disso ele fica lembrado e reconecta sozinho. Adicione a página à tela inicial para abrir em tela cheia.

### Flatpak (instalar como aplicativo)

Em vez de rodar `./start-server.sh`, dá para instalar o servidor como um app Flatpak, com ícone no menu ("MatDeck"):

```bash
./scripts/build-flatpak.sh          # compila, instala para o usuário e grava dist/MatDeck.flatpak
flatpak run br.com.matdeck.MatDeck  # ou clique em "MatDeck" no menu
```

Abrir o app sobe o servidor (com o ícone na bandeja) e abre o gerenciador no navegador assim que ele responde; se ele já estiver rodando, só abre o gerenciador. "Abrir gerenciador", no menu de contexto do ícone no lançador, faz o mesmo. Um segundo clique durante a subida espera o primeiro em vez de falhar com a porta ocupada; se o servidor cair, o lançador sobe de novo (desiste, com uma notificação, depois de 4 quedas em 1 minuto). A saída do servidor fica em `~/.var/app/br.com.matdeck.MatDeck/data/matdeck/logs/server.log`. Sem o ícone da bandeja (PySide6 ausente no sistema, ou ícone oculto nas configurações da bandeja do KDE), a seção **Servidor** dos Ajustes mostra o motivo e tem "Reiniciar servidor" e "Parar servidor". Em outro PC: `flatpak install --user dist/MatDeck.flatpak`.

Como funciona: o Node roda dentro do sandbox e tudo que precisa do sistema (ydotool, pactl, qdbus/KWin, kdotool, python3 + PySide6 da bandeja) é executado no host via `flatpak-spawn --host` (`server/src/hostExec.js`), por isso o manifesto pede `--talk-name=org.freedesktop.Flatpak` e `--share=network`. Config, presets e faces ficam em `~/.var/app/br.com.matdeck.MatDeck/data/matdeck/` (variável `MATDECK_DATA_DIR`); a chave do TeamSpeak não vai no pacote, então na primeira execução o TS pede autorização de novo (ou copie o `config.json` para essa pasta). Plugins Elgato ficam em `.../matdeck/plugins/`. Requer `flatpak-builder`; os runtimes (`org.freedesktop.Platform//26.08` e a extensão Node 24) são baixados pelo script.

### Iniciar com o PC

Em **Ajustes → Iniciar com o PC** (gerenciador) uma caixa liga ou desliga a inicialização do MatDeck junto com a sessão: o servidor sobe com o ícone na bandeja, sem abrir o gerenciador. Vale na hora, sem salvar: o MatDeck cria ou remove `~/.config/autostart/br.com.matdeck.MatDeck.desktop` (padrão XDG, o mesmo lugar de *Configurações do Sistema → Inicialização automática* no KDE; desligar por lá também vale). No Flatpak o atalho roda `flatpak run --command=matdeck br.com.matdeck.MatDeck autostart`, que sai em silêncio se o servidor já estiver no ar; na instalação pelo repositório, `start-server.sh`. Subindo com o PC, o MatDeck fica pronto antes do Discord e dos outros apps e conecta quando eles abrirem. API: `GET /api/autostart` e `POST /api/autostart {"enabled": true|false}` (só do próprio PC). No macOS a opção não aparece: o instalador já cria o LaunchAgent do servidor.

### Ícone na bandeja do sistema

Enquanto o servidor roda, um ícone do MatDeck fica na bandeja do KDE com um ponto de estado: **verde** com tablet conectado, **âmbar** no ar sem tablet, **cinza** se o servidor parou de responder. O tooltip mostra o endereço na rede, quantos tablets estão conectados e o estado do TeamSpeak. Clique abre o gerenciador; o menu tem "Abrir deck", "Reiniciar servidor" (útil depois de atualizar o Flatpak: o lançador sobe o servidor de novo e o ícone volta), "Parar servidor" e "Ocultar ícone" (só esconde, o servidor continua). O ícone some sozinho quando o servidor é encerrado.

Precisa de `python3-pyside6`. Para desligar: `"ui": { "tray": false }` em `server/data/config.json` ou `MATDECK_TRAY=0 ./start-server.sh`.

### Acesso: gerenciador no PC e PIN para os dispositivos

O servidor escuta na rede inteira (o tablet precisa chegar nele), mas o acesso é dividido pela origem da conexão (`server/src/auth.js`):

- **Este PC (loopback)**: acesso total. O gerenciador (`/manage`), a configuração, os presets, os plugins e o desligamento só respondem a `localhost`/`127.0.0.1`. De qualquer outro endereço, `/manage` mostra um aviso e as rotas de administração devolvem 401/403. A exceção é um aparelho a que você deu a permissão **Pode gerenciar** (abaixo).
- **Dispositivos da rede (tablet, celular)**: ao abrir o deck, o aparelho pede um PIN (`POST /api/pair/start`) e o gerenciador mostra um cartão no canto inferior direito com o PIN de 4 dígitos, o nome do aparelho e o IP, com botão **Recusar** (bloqueia aquele IP por 10 min). O PIN vale 2 minutos e aceita 5 tentativas; depois disso o IP espera 30 s, 1 min, 2 min… (até 10 min). Acertou (`POST /api/pair/verify`): o servidor grava um cookie HttpOnly de 1 ano com o token do aparelho (clientes nativos podem mandar o cabeçalho `X-MatDeck-Token`) e o aparelho fica lembrado. Em disco só vai o hash SHA-256 do token, em `devices.json` (modo 600, na mesma pasta do `config.json`).
- **Ajustes → Dispositivos** lista os aparelhos emparelhados (nome, IP, online/visto por último) com **Remover**: o aparelho é desconectado na hora e volta a pedir PIN.
- O cabeçalho `Host` precisa ser um nome ou IP desta máquina (`localhost`, IPs das interfaces, hostname, `hostname.local`); isso fecha o DNS rebinding, em que um site de fora aponta o próprio domínio para 127.0.0.1. Para aceitar outro nome (um DNS interno, por exemplo): `"server": { "allowedHosts": ["deck.casa"] }` em `config.json`.
- Um dispositivo emparelhado só usa o que o deck precisa: o WebSocket, a página e seus assets, `/media/*`, `/api/status`, `/api/hardware` e as imagens das teclas. O título da janela em foco (`lastDetectedWindow`, em `/api/status` e em `/api/autodetect`) só vai ao próprio PC; o aparelho recebe a resposta sem ele. `GET /api/session` diz o papel de quem chama (`trusted`, `device` ou `guest`) e se ele pode gerenciar (`gerenciar`).
- **Pode gerenciar** (Aparelhos, na barra lateral do gerenciador do PC): um interruptor por aparelho pareado, desligado por padrão e guardado no `devices.json`. Ligado, o aparelho abre o gerenciador (veja "Gerenciador no iPad") e grava perfis e faces, mas não vê senhas, chaves, endereços nem caminhos de arquivo, não muda o piso nem o filtro das ventoinhas e não mexe em plugins, no autostart nem no servidor. Só o PC liga e desliga; ao desligar, o gerenciador daquele aparelho fecha na hora e o deck dele continua.

---

## macOS (beta)

O servidor roda no Mac (macOS 14 ou mais novo, Apple Silicon ou Intel) com o mesmo deck, gerenciador e
perfis. O que fala com o sistema fica no **MatDeck Helper**, um app nativo em Swift sem ícone no Dock que
o servidor inicia sozinho e com quem conversa por um socket Unix (`macos/MatDeckHelper`).

```bash
./scripts/build-macos-helper.sh       # gera macos/MatDeckHelper/dist/MatDeck Helper.app (Command Line Tools bastam)
cd server && npm ci && node src/index.js
```

Na primeira execução o macOS pergunta se o **MatDeck Helper** pode controlar o computador: ligue-o em
Ajustes do Sistema → Privacidade e Segurança → **Acessibilidade** (teclas e foco de janela dependem disso;
o chip **Teclas** do gerenciador fica verde). Trocar de aba no Safari ou no Chrome pede também
**Automação** na primeira vez. Não há Gravação de Tela. Como o helper é assinado só ad hoc, depois de
recompilá-lo rode `tccutil reset Accessibility br.com.matdeck.helper` e conceda de novo.

Funciona hoje: atalhos e teclas de mídia (CGEvent, layout do sistema), janela ativa e Auto-Perfil
(NSWorkspace + Acessibilidade), foco por título com troca de aba (AppleScript), abrir aplicativos e URLs
com ícones reais, volume master e mudo (CoreAudio), bloquear a tela, ícone na barra de menus com
estado e menu. Os dados ficam em `~/Library/Application Support/MatDeck`.

Ainda não: telemetria (CPU/GPU/RAM), Spotify e players de mídia, mixer por aplicativo (o macOS não tem
volume por app sem driver de terceiros: esses faders aparecem como `n/d`), tema do gerenciador com cara
de macOS, pacote instalável e assinatura. Veja o [ROADMAP](ROADMAP.md). Testado em VM macOS 15 e no
roteiro `docs/superpowers/plans/2026-10-24-macos-fase2-roteiro-mac.md`.

---

## Integrações

### TeamSpeak (TS5 / TS6 e TS3)

- **TS5/TS6** (inclusive o flatpak `com.teamspeak.TeamSpeak`): usa a API *Remote Apps* (`ws://localhost:5899`). Na primeira conexão o TeamSpeak mostra um pedido de autorização do app "MatDeck". Aceite; a chave é guardada em `server/data/config.json`.
- **TS3**: ClientQuery (porta 25639). Cole a API key de *Tools > Options > Addons > ClientQuery* em **Ajustes → TeamSpeak** no gerenciador (ou `TS_CLIENTQUERY_API_KEY=...`).
- O estado do microfone, do som e de AFK vem do próprio TeamSpeak, então as teclas refletem o que está de fato ativo.
- **Vínculo dos botões (uma vez):** a API só executa botões que você vinculou. Em *Configurações → Combinações de teclas*, clique em "+"/"Escolher" na ação (Microfone, Alto-falante, Ausente, PTT, Sussurro) e toque a tecla correspondente no deck (no tablet ou aberto no PC). **Saia dessa página depois**: o TS ignora os botões enquanto ela está aberta. A tecla mostra "VINCULE NO TS" enquanto faltar.
- **Tela do TeamSpeak (2x4, teclas grandes):** Microfone, Fones, AFK, PTT, **Sala** (canal atual + nº de pessoas), Quem fala, Transmissão (OFF / AO VIVO · espectadores) e fader de volume do TS.
- **Sala** abre a lista de salas do servidor, paginada de 10 em 10, com a quantidade de pessoas em cada uma e a atual destacada. É informativa: o TS6 não permite entrar em um canal por nenhum caminho sem clicar na interface dele (a API Remote Apps não tem comando de canal, links `ts3server://` são ignorados enquanto conectado, e não há atalho de teclado).
- **PTT e Whisper** funcionam por toque (liga/desliga). Para segurar-para-falar, mude `pttMode` para `hold` em Ajustes → TeamSpeak.
- **Cutucadas e mensagens privadas** viram notificação no tablet (banner com vibração) e no gerenciador; o mesmo vale para entrar em canal, conectar/desconectar e mudar AFK.

### Discord (flatpak ou nativo)

**Controle nativo (recomendado):** o MatDeck fala com o Discord pelo socket IPC local (`discord-ipc-0`, a mesma API do Stream Deck). Mic, surdo e PTT funcionam com o Discord minimizado ou na bandeja, e as teclas mostram o estado real (mudar no próprio Discord reflete no tablet). Configuração, uma vez:

1. Em [discord.com/developers/applications](https://discord.com/developers/applications) crie um aplicativo (qualquer nome).
2. Em **OAuth2**, adicione o redirect `http://localhost` e copie o **Client ID** e o **Client Secret**.
3. Cole em **Ajustes → Discord** no gerenciador e salve. O Discord abre uma janela pedindo autorização: aceite.

Com o Discord do Flathub a ordem não importa: o MatDeck pode subir antes do Discord (ele tenta o socket de novo a cada minuto). Com o Discord nativo (socket em `$XDG_RUNTIME_DIR/discord-ipc-0`) o MatDeck em Flatpak só vê o socket se ele já existir quando o MatDeck abre: abra o Discord primeiro. Se as teclas ficarem em "Discord não está aberto" com o Discord do Flathub aberto, o pacote instalado é anterior a essa correção: atualize o Flatpak e, como a montagem só muda num sandbox novo, use "Parar servidor" na bandeja e abra o MatDeck de novo ("Reiniciar servidor" não basta).

Os tokens ficam em `config.json` (fora do git) e são renovados sozinhos. PTT pela API: segurar desmuta e soltar muta (com o Discord em "atividade de voz"); se o Discord estiver em modo Push to Talk, a tecla segura o atalho configurado abaixo.

**Reserva por teclado:** sem Client ID (ou com o Discord fechado para a API), o MatDeck **foca a janela do Discord e envia os atalhos padrão** (`Ctrl+Shift+M` mute, `Ctrl+Shift+D` deafen). Isso exige `ydotool` ativo e, no KDE Wayland, `kdotool` (ou o fallback KWin), e não funciona com o Discord na bandeja. Push-to-talk por teclado: configure em *Discord > Configurações > Teclas de atalho* o mesmo atalho que está em **Ajustes → Discord** (padrão `Ctrl+Shift+P`).

As teclas de navegação (Busca Rápida, Caixa de Entrada, canais) continuam por atalho, pois agem na interface.

Com a API ativa há também o bloco **Sala de voz** (Biblioteca → Discord): sala e servidor atuais, seu estado (mudo/surdo) e quem está na sala, com quem fala em tempo real. Fora de chamada mostra "fora de chamada". Sugestão: 2×2 na Principal.

### Google Meet

Funciona no navegador (Brave, Chrome, Chromium ou Firefox). O MatDeck foca a janela cujo título contém "Meet" e envia os atalhos do próprio Meet: `Ctrl+D` microfone, `Ctrl+E` câmera, `Ctrl+Alt+H` mão, `C` legendas, `Ctrl+Alt+C` chat, `Ctrl+Alt+P` participantes. "Sair da chamada" (`Ctrl+W`) só é habilitado se você marcar a opção em Ajustes → Google Meet, para não fechar abas por engano.

### Nextcloud Talk

Perfil **Nextcloud Talk** (web ou app desktop Electron, flatpak `com.nextcloud.talk`). O Talk não tem API para mutar o próprio microfone, então o MatDeck foca a janela (título com "Talk") e envia os atalhos oficiais do Talk: **M** microfone, **V** câmera, **R** levantar a mão, **F** tela cheia, **C** foco no chat, **Ctrl+F** busca, **Esc** início. O estado de mic/câmera/mão nas teclas é otimista (não dá para ler do Talk); a tecla "Reiniciar estado" realinha. "Abrir Talk" usa o endereço em Ajustes → Nextcloud Talk (`nextcloud.url`). A troca automática de perfil reconhece a janela do Talk.

### Spotify

Perfil **Spotify** controlado por MPRIS (D-Bus de sessão, via `busctl`), sem conta de desenvolvedor nem internet no tablet. Funciona com o cliente desktop nativo ou Flatpak (`com.spotify.Client`). Teclas: **Tocando agora** (bloco com capa do álbum, faixa, artista, tempo e barra de progresso; toque pausa/retoma; fica melhor em 2×2), Play/Pause com estado real, próxima/anterior, aleatório e repetição (desligado → lista → faixa) com estado real, avançar/voltar 10 s, fader e ±5% do volume do Spotify (mixer por app), abrir/focar o Spotify e **Tocar playlist / álbum**: cole o link do Spotify (playlist, álbum, artista, faixa ou podcast) no campo da tecla no gerenciador; o MatDeck resolve nome e capa pelo oEmbed público do Spotify e grava na tecla. A capa da faixa atual é baixada pelo servidor e servida ao tablet em `/api/spotify/art/<id>`. A troca automática de perfil reconhece a janela do Spotify. Limitação: o MPRIS não expõe a fila ("próximas músicas") nem curtir faixa; isso exigiria a Web API do Spotify (app no painel de desenvolvedor + login OAuth).

### Mídia do sistema (navegador, VLC, mpv…)

Grupo de ações **Mídia do sistema** no gerenciador, sem perfil próprio: as teclas entram em qualquer layout. O servidor acompanha todos os players que publicam MPRIS no D-Bus de sessão (Brave/Chrome/Firefox com um vídeo ou música aberta, VLC, mpv, Spotify…), o mesmo que o popup de mídia do navegador mostra, e controla o **player ativo**: o que está tocando (o mais recente, se houver mais de um) ou o último que tocou. Teclas: **Tocando agora** (capa, título, canal/artista, tempo e progresso; toque pausa/retoma; 2×2), controles num bloco, Play/Pause, próxima/anterior (mostram `n/d` quando o player não tem fila, como um vídeo avulso do YouTube), avançar/voltar 10 s, **Trocar player** (passa o controle ao próximo, com `1/2` no badge) e **Focar player**. Presença e mudanças chegam por evento (`busctl monitor`); a posição só é sondada enquanto algo toca. A capa que o navegador grava em `/tmp` é lida no host e servida ao tablet em `/api/media/art/<id>`. O que o MPRIS não expõe: transmitir (cast) e picture-in-picture.

### OBS Studio

WebSocket v5 (`ws://127.0.0.1:4455`, senha opcional em Ajustes → OBS Studio). As cenas da linha 2 são lidas do próprio OBS, o microfone e o áudio do desktop são detectados pelo nome/tipo do input, e a tecla Webcam liga/desliga a fonte de câmera da cena atual.

### Plugins do Stream Deck (Elgato)

O MatDeck implementa o lado "aplicativo Stream Deck" do protocolo WebSocket da Elgato (SDK v2/v3), então **plugins Node.js** do Stream Deck rodam nele sem alteração: cada plugin compatível é lançado com o Node do PC (`node bin/plugin.js -port -pluginUUID -registerEvent -info`), recebe `willAppear`/`willDisappear` conforme a tela ativa no tablet, `keyDown`/`keyUp` nos toques, e o que ele desenha (`setTitle`, `setImage`, `setState`, `showOk`/`showAlert`) aparece na tecla com a imagem ocupando a tecla inteira. Settings por tecla ficam no preset (`key.settings`), global settings em `plugins/global-settings.json`. O **Property Inspector** do plugin (a página de configuração) abre dentro do inspetor do gerenciador, com o protocolo normal (`connectElgatoStreamDeckSocket`), e só funciona com o gerenciador aberto no próprio PC (ele conecta em `127.0.0.1:9876`).

- **Instalar**: gerenciador → **Plugins**, na barra lateral → arraste o `.streamDeckPlugin`, envie o arquivo ou cole a URL (ex.: release no GitHub). Também vale soltar o arquivo em `plugins/` e "Reler pasta". Plugins instalados ficam em `plugins/unpacked/<uuid>.sdPlugin` (no Flatpak, dentro de `~/.var/app/br.com.matdeck.MatDeck/data/matdeck/plugins/`).
- **Marketplace**: em [marketplace.elgato.com](https://marketplace.elgato.com/stream-deck/plugins) o download exige login e, pior, o pacote baixado de lá vem com o **manifest.json criptografado** (contêiner "ELGATO", só o app Stream Deck tem a chave), então ele **não instala** no MatDeck (a mensagem de erro explica). Os demais arquivos vêm em claro, mas sem o manifesto não há como saber ações e imagens. Saída: quase todo plugin Node.js é open source e tem o `.streamDeckPlugin` sem criptografia nas releases do GitHub do autor (o Marketplace mostra o link de suporte/site); cole a URL da release em "Instalar da URL". Exemplos oficiais: `elgatosf/streamdeck-plugin-samples`.
- **Limites**: só plugins com `CodePath` em JavaScript (campo `Nodejs` no manifesto) funcionam; plugins nativos de Windows/macOS e os plugins HTML antigos aparecem como "incompatível". Encoders/Stream Deck+ (`dialRotate`, `setFeedback`) e `switchToProfile` são ignorados. O Property Inspector exige acesso ao gerenciador por `localhost`.
- **Diagnóstico**: cada plugin tem "Log" (stdout/stderr + `logMessage`) e "Reiniciar" no painel de plugins; um plugin que cai 3 vezes seguidas fica como "falhou". Variáveis: `MATDECK_ELGATO=0` desliga a ponte, `MATDECK_ELGATO_PORT` muda a porta (padrão 9876).

### Abrir aplicativos

O grupo **Abrir aplicativo** do catálogo lista os programas instalados no PC (arquivos `.desktop` do sistema, do usuário e dos flatpaks) com os ícones do tema. A tecla recebe `launch:app:<id>` e o ícone do app; o lançamento usa `gio launch` (com fallback `gtk-launch` e o `Exec` do arquivo). A lista é lida pelo host (funciona igual no Flatpak) e fica em cache por 10 min (`POST /api/apps/refresh` força).

### Uso de IA (Claude Code / Codex CLI)

Teclas nativas de consumo (grupo "Uso de IA"), que substituem o plugin "Claude & Codex Usage" da Elgato: **Claude: todas as janelas** (sessão de 5 h, semana e limite por modelo, ex.: Fable, cada uma com % e horário de reinício; melhor em 2×2), **Claude · 5 h / semana / modelo** (uma janela, número grande e barra), **Codex: todas as janelas** e **Codex · janela principal/secundária**. As fontes são as mesmas do plugin: as credenciais que o Claude Code guarda em `~/.claude/.credentials.json` (API `api.anthropic.com/api/oauth/usage`) e as do Codex CLI em `~/.codex/auth.json` (API `chatgpt.com/backend-api/codex/usage`), lidas pelo host; nada de chave extra. Consulta a cada 60 s (configurável), toque na tecla atualiza na hora; verde/âmbar (70%)/vermelho (90%). Se o token OAuth do Claude venceu, o MatDeck renova e grava de volta no arquivo (desligável em Ajustes → Uso de IA). Módulo: `src/aiUsage.js`.

### Claude Code (terminais no deck)

Grupo "Claude Code" no catálogo: **Claude: resumo**, um bloco só (2×2 por padrão; estique até a largura da tela em "Tamanho e lugar", no inspetor) com a lista dos terminais do Claude Code abertos no PC, como a tela do relógio: uma linha por sessão com o nome (o do `/rename`, senão o título automático do Claude Code, senão a pasta do projeto), a atividade atual ("Pensando", "Editando Hero.tsx", "Bash · npm test", "Pediu permissão", "Pronto", "Livre") e há quanto tempo, com a barra na cor do estado (vermelho precisa de você, azul trabalhando, verde pronto, cinza livre); quem precisa de você vem primeiro, e aí a tecla fica vermelha e pulsa. Cabem tantas linhas quantas "Linhas do resumo" em Ajustes (4 por padrão, até 12); o resto vira "+N" no cabeçalho, que traz as contagens. Um toque foca a janela do terminal que precisa de você (senão o primeiro trabalhando). Esc ou permissão negada são lidos do transcript, como no relógio, e tiram a sessão de "precisa". Com uma pasta de GIFs em Ajustes (`claude.mascotDir`, com `working.gif`, `waiting.gif`, `done.gif`, `idle.gif` e `limit.gif`, por exemplo os do [Mascot Studio](https://github.com/Harriszed/mascot-studio), que não vêm com o MatDeck), o mascote animado aparece no resumo: por padrão um em cada linha, com o estado daquela sessão, e no canto só quando a lista está vazia (`claude.mascotMode`: `rows`, `corner` = só no canto seguindo o estado geral, `both`); `limit` quando a semana de consumo passa de 90% e nada está rodando. O servidor serve o GIF em `/api/claude/mascot/<estado>.gif`.

Um toque na tecla leva a janela daquele terminal para a frente. Dentro do Maestri isso traz a janela do Maestri (ver "Limitações conhecidas").

**Como instalar o hook.** O Claude Code avisa o MatDeck por meio de um hook (`scripts/claude-code-hook.py`), que grava o estado de cada sessão numa pasta que o servidor lê. Abra Ajustes → Claude Code: lá está o trecho de JSON pronto, com o botão "Copiar". Cole em `~/.claude/settings.json` (juntando ao bloco `hooks` que já existir) e reinicie os terminais do Claude Code. O trecho cobre os eventos `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`, `Notification` e `SessionEnd`, cada um chamando `python3 -I '<caminho>' <Evento>`. O próprio servidor mantém a cópia do hook em `~/.local/state/matdeck/claude-code-hook.py` sempre atualizada e escreve a porta em `~/.local/state/matdeck/port`, então o trecho não muda quando o MatDeck é atualizado.

**Ajustes → Claude Code** (`claude.*`): pasta das sessões (`sessionsDir`; padrão `~/.local/state/matdeck/claude-sessions`), linhas do resumo (`slots`, 1 a 12) e os prazos em minutos, contados desde o último sinal da sessão: `workingMinutes` (sessão "trabalhando" sem nenhum sinal por esse tempo é dada como morta e vira livre), `doneMinutes` ("pronto" vira livre depois disso), `waitingMinutes` ("precisa de você" vira livre depois disso) e `staleMinutes` (sessão sem sinal há mais que isso some do placar). A linha de estado mostra quantas sessões foram lidas e há quanto tempo; se a pasta não existe, o hook ainda não rodou. Se você mudar a pasta das sessões (ou definir `MATDECK_CLAUDE_STATE_DIR`, que vence a configuração), o hook precisa gravar nela: o trecho de Ajustes passa a prefixar cada comando com `MATDECK_CLAUDE_STATE_DIR='<pasta>'`; cole-o de novo em `~/.claude/settings.json` depois de mudar a pasta, senão o hook segue gravando na pasta padrão e as teclas ficam vazias.

**Flatpak.** A cópia do hook fica fora do sandbox de propósito: quem executa o hook é o Claude Code no host, que precisa enxergar o arquivo mesmo com o servidor dentro do Flatpak. A leitura das sessões e o foco da janela também passam pelo host. Módulo: `src/claudeSessions.js`.

### Data (assistente de voz)

Grupo "Data (assistente de voz)" para a Data, o assistente de voz local do Mathews (projeto "sexta-feira", API HTTP sem autenticação em `http://127.0.0.1:8765`): **Data: falar** alterna a escuta com um toque (`POST /api/listen {"action":"toggle"}`; a Data para sozinha no silêncio) e, segurando a tecla, interrompe a fala ou a resposta (`POST /api/stop`); o selo acompanha o estado em tempo real: PRONTA (neutro), OUVINDO (vermelho, pulsando), TRANSCREVENDO e PENSANDO (âmbar), FALANDO (verde) e OFF (cinza, servidor fora do ar). **Data: parar** interrompe a fala; **Data: escuta livre** liga/desliga a palavra de ativação e mostra ON/OFF; **Data: status** (2×1) lista estado, cérebro (IA), escuta livre e STT, e um toque alterna a escuta livre. O estado chega pelo WebSocket da Data (`/ws`: `hello`, `state` e `status`), com sondagem HTTP de `/api/state` a cada 5 s quando o WebSocket cai e reconexão com backoff (1 s a 30 s), sem repetir avisos no log. Endereço em Ajustes → Data (`data.url`) ou na variável `MATDECK_DATA_URL`. Módulo: `src/dataAssistant.js`.

### Ventoinhas do PC (CoolerControl)

Fader **Ventoinhas** (ação `vol_slider:fans`, grupo "Ventoinhas (CoolerControl)"): coloca todas as ventoinhas controláveis do PC na mesma velocidade fixa; um toque no fader devolve cada canal à curva/perfil que tinha no CoolerControl (tecla "Ventoinhas automático" faz o mesmo). Também há ±10% e presets 50%/100%. Tudo passa pela API REST do daemon `coolercontrold` (127.0.0.1:11987), que já roda como root e conhece os chips de PWM, então não precisa de sudo nem de escrever no sysfs. A API do CoolerControl 5 exige um access token (criado na GUI em Configurações → Access Tokens): informe em Ajustes → Ventoinhas ou deixe vazio para usar o token que a GUI guarda em `~/.config/org.coolercontrol.CoolerControl/CoolerControl.conf`. Bombas de water cooler (rótulo com "pump", "bomba" ou "aio") são ignoradas por padrão, e o fader tem piso de segurança (20%, configurável). O piso (**Velocidade mínima do fader**) e o filtro das bombas (**Ignorar canais cujo nome contenha**) só mudam no PC: um aparelho com a permissão **Pode gerenciar** não vê essas duas linhas nos Ajustes e não consegue gravá-las, porque piso 0 ou filtro vazio deixariam o fader parar a bomba. Se o filtro não for uma expressão regular válida, vale o padrão de fábrica (`pump|bomba|aio`) e o log avisa, em vez de a proteção ser desligada; só o filtro vazio, escolhido por você no PC, deixa de poupar a bomba. Sem CoolerControl ativo o fader aparece com selo "OFF".

### Mixer de volume e telemetria

Faders por aplicativo (PipeWire/PulseAudio via `pactl`) e teclas de telemetria no estilo painel: cabeçalho com o rótulo à esquerda e um valor à direita, número grande no centro e, embaixo, gráfico dos últimos 60 s, barra de progresso ou uma barra por núcleo. Ações: CPU uso + gráfico, CPU por núcleo, CPU temperatura, GPU uso + gráfico, GPU temperatura, VRAM, RAM, RAM livre, Rede ↓↑ e Disco R/W (rede e disco somam as interfaces e discos físicos lidos de `/proc`). Valores atualizados a cada segundo. Não há perfis pré-montados: monte os seus no gerenciador (Novo perfil) e arraste os blocos.

**Modo econômico.** Sem nenhum deck ou gerenciador conectado ninguém vê esses números, então os coletores desaceleram sozinhos: hardware a cada 10 s, CoolerControl a cada 30 s, Spotify a cada 10 s e sem sondagem de posição dos players de mídia (metadados continuam chegando por evento D-Bus). Com GPU NVIDIA, enquanto houver cliente conectado o servidor mantém um único `nvidia-smi` em modo contínuo (`-lms 1000`) em vez de criar um processo por segundo; ele é encerrado quando o último cliente sai. O primeiro cliente que conecta volta tudo para tempo real na hora.

### Troca automática de perfil

Com **AUTO** ligado, focar o OBS, o Discord, o TeamSpeak ou uma aba do Meet troca o perfil no tablet. Backends, na ordem: script KWin orientado a evento no KDE (`qdbus` + `busctl`, sem polling: o script ouve `windowActivated` e o título da janela ativa e avisa o servidor por D-Bus; se o KWin reiniciar, o script é recarregado sozinho), `kdotool` (polling de 1,5 s, uma chamada por ciclo), Hyprland/Sway e `xdotool` só em X11. Com AUTO desligado nenhum backend roda. Se um backend falhar, o motivo sai uma vez no log e o próximo assume.

---

## Telas do tablet

O deck é uma fileira de páginas: **Mesa**, **Tocando**, **Sistema** e **Perfil** (o perfil ativo), nessa ordem. Deslize para o lado para andar entre elas; os pontinhos no pé mostram onde você está. O deslize só muda o que **aquele aparelho** mostra: ele nunca troca o perfil no servidor e para nas pontas. Cada aparelho lembra a última página em que ficou, e um aparelho novo abre na Mesa. Para trocar de perfil, toque no nome dele no pé da página Perfil: abre a lista. O Auto-Perfil e as teclas "Trocar de tela" continuam funcionando; se o aparelho está numa face, ele fica nela e só a página Perfil muda por baixo.

Em **Ajustes → Dispositivos → Páginas do deck** dá para escolher o que o deck mostra: "Faces e perfis" (padrão), "Só os perfis (como na versão 1)", em que não há faces e o deslize troca de perfil, ou "Só as faces", sem a página Perfil (e sem como trocar de perfil pelo deck). As três faces se editam no gerenciador (veja "Gerenciador").

### Faces de mesa

Três páginas feitas para ler de longe, cada uma com o próprio papel de parede (índigo, capa e petróleo; o Perfil usa o da Mesa), que muda com o tema. As teclas delas mostram o estado real, e o servidor só manda a telemetria e as atualizações da face que o aparelho está vendo.

- **Mesa**: hora e data grandes, microfone, surdo, **Falar** (segure para falar, como o PTT do Discord), abrir o Discord, o que está tocando e o Contexto.
- **Tocando**: capa grande do player ativo (Spotify, navegador, VLC, mpv…, como em "Mídia do sistema"), faixa e artista, anterior, play/pause e próxima, volume (arraste, ou toque na metade esquerda ou direita para tirar ou pôr 5%) e hora.
- **Sistema**: CPU, GPU e RAM com o número grande e o gráfico dos últimos 60 s, o uso do Claude (a mesma fonte de "Uso de IA"), a hora e o Contexto com a lista dos terminais do Claude Code.
- **Contexto**: um bloco de tamanho fixo que muda por dentro, decidido no servidor para todos os aparelhos concordarem. *Calmo*: a sessão do Claude Code que está trabalhando (Mesa) ou a lista das sessões (Sistema); sem sessão, ou na Tocando, fica vazio. *Chamada*: a sala de voz do Discord, com quem está falando, e o microfone. *Alerta*: um terminal do Claude Code pedindo permissão, ou a CPU ou a GPU quente (liga em 75 °C, desliga em 72 °C). Cada parte tem o próprio toque: a sessão e o pedido levam à janela do terminal, a sala ao Discord e a CPU quente à face Sistema.
- Num tablet largo (1100 px ou mais de largura útil) cada face ganha uma coluna a mais.
- As faces são três e a ordem é fixa nesta versão. Cada uma vem pronta; o que for salvo em `faces.json` sobrescreve o padrão (ver "Protocolo").

**Ligado acende.** Nas faces e nos perfis, a tecla ligada fica toda branca (ignorando a cor própria que você deu a ela) e o microfone mudo fica vermelho (`#DC2626`).

### Perfil

- **Principal** (hub): os controles mais usados em uma tela só: mic, som, AFK, PTT e transmissão do TeamSpeak; mic e surdo do Discord; mic, câmera e mão do Meet; fader de volume do PC, mudo, "quem fala" e os botões **TeamSpeak** (perfil completo) e **Mais**.
- **Mais opções**: perfis completos de OBS, Discord, TeamSpeak e Meet, Auto-Perfil, mídia, mixer, apps (navegador, calculadora, terminal), bloquear PC e **Voltar**.
- As teclas do hub mostram o estado real da integração dona da ação (por exemplo, o mic do TeamSpeak fica vermelho no hub quando mutado). Qualquer preset personalizado pode misturar ações de qualquer integração e também recebe esse estado.
- Com **AUTO** ligado, focar o OBS, o Discord, o TeamSpeak ou uma aba do Meet troca para o perfil completo daquele app; desligue o AUTO (em "Mais") se preferir ficar no hub.

### Em pé ou deitado

O deck mede a **área útil** da tela (sem o entalhe e as barras do sistema) e escolhe o arranjo por ela, nunca pelo nome do aparelho. Ao girar, redimensionar ou voltar do segundo plano ele refaz as teclas, só depois que o dedo sai da tela.

| Tela | Quando | O que o deck faz |
|---|---|---|
| Tablet deitado | menor lado útil ≥ 600 px, largura ≥ altura | mostra o arranjo que você salvou no gerenciador, nas mesmas células de antes |
| Tablet em pé | menor lado útil ≥ 600 px, altura > largura | rearruma as teclas (as faces por prioridade); o que não cabe vai para as páginas de continuação |
| Celular em pé | menor lado útil < 600 px, altura > largura | idem, em menos colunas |
| Celular deitado | menor lado útil < 600 px, largura ≥ altura, altura útil ≥ 276 px | 3 linhas de teclas por página, o resto na continuação |
| Celular deitado baixo | como o anterior, com altura útil < 276 px (teclado aberto, tela dividida) | 2 linhas por página, o resto na continuação |

- **Nada some.** O que não cabe numa tela vai para uma página de continuação, com um pontinho a mais no pé (menor, e aceso se guarda um Contexto em alerta). No tablet dá para tocar nos pontinhos; no celular eles só indicam, o caminho é o deslize.
- **Perfis no celular** (Ajustes → Dispositivos): "Cada linha começa uma linha nova" (padrão) mantém os grupos que você montou, com alguns espaços vazios, e passa para a fila quando isso poupa uma página; "Em fila, sem buracos" ocupa os espaços e muda a ordem. No gerenciador, **Ver a face em** mostra como o deck fica em cada tela e deixa ajustar as faces por tela; o perfil nessas telas só se vê, e o tamanho e o lugar dele se mudam no tablet deitado.
- No tablet deitado as teclas dos perfis ficam nas mesmas células da versão 1 e perdem no máximo 6% por eixo por causa da faixa de pé. O HUD de hardware dos perfis só aparece no tablet e só na página Perfil.
- O deck gira com o aparelho (manifest com `orientation: any`). No dia a dia, vale abrir pelo atalho: no Chrome do tablet, menu → "Adicionar à tela inicial"; o atalho abre o deck sem a barra do navegador (`display: standalone`).

### Faixa de pé: pontinhos, nome do perfil e anel

Embaixo das teclas fica a faixa de pé: os pontinhos (um por página), o nome do perfil (na página Perfil ele é um botão que abre a lista de perfis) e, à esquerda, o anel de conexão, que abre a folha de opções. O anel muda de cor enquanto reconecta e quando o servidor fica fora do ar.

Na folha de opções do deck (toque no anel) ficam o perfil e o endereço, "Tema: Igual ao PC / Dia / Noite / Madrugada" (vale só naquele aparelho), a fonte das teclas, "Manter tela acesa", "Tela cheia" (some no navegador que não permite, como o Safari do iOS 9) e o link do gerenciador. "Manter tela acesa" (ligado por padrão) usa a Wake Lock API quando o navegador tem e, no Chrome 81 do tablet, o NoSleep.js (vídeo mudo em loop invisível). O vídeo é mudo, então começa sozinho ao abrir a página (também depois de um reload); se o navegador recusar, o próximo toque na tela ativa. A folha mostra se está ativo ou aguardando toque. No iPad com iOS 9 (iPad 2) a opção fica escondida: ali o NoSleep.js só consegue segurar a tela navegando para a própria página a cada 15 s, o que fazia a tela inteira piscar; a folha mostra a dica de deixar o Bloqueio Automático em "Nunca".

### Temas: dia, noite e madrugada

O tema muda sozinho pelo **relógio do aparelho**: dia a partir das 06:00, noite a partir das 18:00 e madrugada a partir da 00:00. Em **Ajustes → Tema do deck** ficam esses três horários e a escolha de fixar um tema (`ui.tema`: `auto`, `dia`, `noite` ou `madrugada`). Na folha de opções cada aparelho pode ter o seu: "Igual ao PC" segue o Ajuste, e Dia, Noite ou Madrugada fixam o tema só naquele aparelho. A madrugada é um fundo chapado quase preto, com glifos vermelhos e sem vidro, para o quarto escuro. A folha de opções, a lista de perfis, os avisos e o HUD seguem escuros nos três temas. No gerenciador, o canvas mostra o deck no tema Dia quando o gerenciador está claro e no Noite quando está escuro (o do sistema); para ver a madrugada, abra o deck. O próprio gerenciador segue o claro ou escuro do sistema, sem relação com o Ajuste.

### Atualização do deck

O deck web se atualiza sozinho: o servidor injeta uma impressão digital dos arquivos de `web/` nas páginas (`?v=` e `<meta name="matdeck-build">`) e, quando um deck conecta com versão ou impressão diferente, manda `reload`. Os arquivos estáticos vão com `Cache-Control: no-cache` (revalidação por ETag).

## Navegadores suportados

O deck roda no navegador do aparelho, sem instalar nada. O `index.html` não olha o nome do navegador: ele testa se a sintaxe moderna (async/await, classes, desestruturação e object spread, o que na prática é Chrome 60, Firefox 55 e Safari 11.1 em diante) funciona e carrega o `app.js`; se não funcionar, carrega o `app.legacy.js`, uma versão ES5 do mesmo deck gerada pelo Babel, com polyfills. Se nem essa rodar, aparece um aviso em vez da tela preta. Para conferir o modo legado no PC, abra `http://localhost:8888/?compat=1`.

| Navegador | Bundle | O que não tem | Como o deck se vira |
|---|---|---|---|
| **iPad 2**: iOS 9.3.5, Safari 9 (o piso) | `app.legacy.js` (ES5) | CSS Grid, `gap`, `clamp()`, `aspect-ratio`, `dvh`, `fetch`, Pointer Events, Wake Lock, API de tela cheia, desfoque do vidro | as teclas são posicionadas em pixels pelo motor de layout, sem Grid; polyfill de `fetch` (com prazo de 8 s por pedido), toque no lugar de Pointer Events, altura medida no lugar de `dvh`; o vidro fica translúcido, sem desfoque; "Manter tela acesa" some (deixe o Bloqueio Automático do iPad em "Nunca"); a tela cheia é abrir pela Tela de Início |
| **Android 4.4.4 (API 19)**: Chrome 81 (o piso) | `app.js` | `gap` em flex, `inset`, `aspect-ratio`, `:is()`, unidades de contêiner (`cq*`), Wake Lock (só no Chrome 84+), desfoque do vidro | margens no lugar do `gap`, tamanhos de reserva em `vmin`, NoSleep.js (vídeo mudo em loop invisível) para manter a tela acesa, vidro translúcido sem desfoque |
| **Navegadores atuais**: Chrome, Edge, Firefox e Safari recentes, no PC, no iPad, no iPhone e no Android | `app.js` | nada que o deck use | tudo ligado: vidro com desfoque, Wake Lock, tela cheia, áreas seguras do iPhone e do iPad (`viewport-fit=cover`) |

Notas por aparelho:

- **iPad e iPhone**: a única tela cheia é abrir o deck pela Tela de Início (no Safari: Compartilhar → "Adicionar à Tela de Início"; o Chrome do iOS não oferece isso). Pela Tela de Início no iOS 9 a barra de status fica por cima da página, e o deck reserva os 20 px dela.
- **Android**: no Chrome do tablet, menu → "Adicionar à tela inicial" abre o deck sem a barra do navegador.
- **Sem armazenamento** (navegação privada no Safari antigo): o deck funciona, mas não lembra a última página nem a escolha de tema depois de fechar.
- **iPad 2 que fica com a tela "achatada"** depois de horas: o deck recarrega sozinho ao detectar; dá também para programar uma recarga periódica (Ajustes → Dispositivos).
- **Gerenciador** (`/manage`): pede um navegador atual, o do PC ou o Safari atual do iPad (este só com a permissão **Pode gerenciar** ligada no PC). Não roda no iPad 2 nem no Chrome 81 do tablet: só o deck roda no piso.
- O `app.legacy.js` é gerado a partir do `app.js` com `cd scripts/legacy-build && npm install && npm run build` (o `build-flatpak.sh` faz isso sozinho quando o Babel está instalado); sempre regenere depois de mudar o `app.js`. Já o `layout.js` e o `faces.js` são ES5 escritos à mão e não passam pelo Babel: o `build.js` e a CI conferem que são ES5.

## Gerenciador

`http://localhost:8888/manage` (o atalho "MatDeck" do menu abre direto aqui). Ele é feito para o navegador do PC; o iPad (Safari atual) também o abre, se você ligar **Pode gerenciar** para ele (veja "Gerenciador no iPad", abaixo). Tudo o que você muda é salvo sozinho, e o centro da tela mostra o deck de verdade.

### A tela

- **Barra lateral**, com quatro grupos:
  - **Faces**: Mesa, Tocando e Sistema. O subtítulo diz em que aparelho a face está ao vivo ("● no Tablet") ou quantos blocos ela tem.
  - **Perfis**: "Meus perfis" e "Embutidos", com as marcas "oculto" e "embutido" e um visto no perfil que está ativo no tablet. Escolher um perfil ali também o ativa no tablet; se o tablet trocar, a lateral acompanha.
  - **Aparelhos**: cada aparelho pareado, com o nome, o tipo e o tamanho da tela (por exemplo, "Tablet deitado · 1280 × 800"), um ponto verde se está conectado e "Mostra: …" (a página em que ele está). Um aparelho que não informou a tela (um deck da versão 1, por exemplo) aparece como "sem prévia de tela". Clicar num aparelho põe a tela dele no canvas; o lápis renomeia (só no PC).
  - **Ajustes**: uma entrada por seção (abre a janela de Ajustes já nela) e **Plugins**.

  No pé da lateral ficam os **chips de estado** (OBS, TS, Discord e Teclas, com a dica do que falta quando algo está cinza) e o botão **AUTO**.
- **Barra de ferramentas**: o título do que está aberto (com "Ativo no tablet" quando é o perfil do tablet), a linha de resumo ("4×7 · 12 teclas · meu perfil · ● ao vivo no Tablet"), o seletor de grade (linhas × colunas), o HUD, o menu `⋯`, **Ver a face em**, **Desfazer**, **Adicionar**, **Abrir deck** e a engrenagem dos **Ajustes** (Dispositivos, Tema do deck, Iniciar com o PC, Servidor, Auto-Perfil, OBS, TeamSpeak, Discord, Google Meet, Uso de IA, Data, Claude Code, Ventoinhas e Nextcloud Talk, salvos em `config.json`, fora do git).
- **Canvas**: o próprio deck (o mesmo `app.js`, em modo prévia) dentro de um quadro, na escala da tela escolhida, com as teclas de edição por cima, do tamanho exato do bloco que o deck desenhou. O estado vivo aparece como no tablet. Clicar numa tecla seleciona (não dispara); arrastar uma tecla mira a célula sob o ponteiro e mostra o destino antes de soltar (as teclas que vão se deslocar e, se não der, o motivo); botão direito ou Delete limpa. O canvas usa o tema Dia ou o Noite, conforme o gerenciador esteja claro ou escuro (como o sistema); para ver a madrugada, abra o deck.
- **Inspetor** (a coluna da direita; no iPad, uma folha), em cinco grupos: **Tecla** (título e badge), **Aparência** (ícone, "Imagem preenche a tecla", escala de 50% a 200% e as quatro cores), **Ação** (a ação, os parâmetros dela e, num plugin, a configuração do plugin), **Tamanho e lugar** e **Testar**. O grupo "Tamanho e lugar" diz onde a mudança vale. Salva sozinho (indicador Salvo/Salvando/Erro), inclusive ao sair da página.
- **Biblioteca** (botão **Adicionar**; Esc ou o X fecham): o catálogo de ações, com busca e grupos recolhíveis (TeamSpeak, Discord, Meet, OBS, Mídia e Sistema, Telemetria, Volume por app, Trocar de tela, Hora e Contexto e os dos plugins). Arraste a ação para a tecla; no toque ou pelo teclado, toque na ação e depois na tecla. As ações que entram maiores que 1×1 mostram o tamanho padrão ("2×1"), que só vale para tecla nova.
- **Teclado**: as setas andam entre as teclas; **Enter** (ou Espaço) numa tecla com conteúdo pega a tecla, as setas escolhem o lugar e Enter ou Espaço soltam (Esc cancela); **Shift + setas** mudam o tamanho; **Delete** limpa; **F2** vai ao título; **Esc** desmarca; **Ctrl+Z** (ou Cmd+Z) desfaz. Pegar, mover, soltar e cancelar são anunciados a leitores de tela.

### Perfis e teclas

- **Fader deitado**: qualquer fader de volume pode ficar na horizontal (grupo Ação → *Orientação do fader*), arrastando para o lado; combina com teclas de 2 colunas por 1 linha.
- **Spotify "Controles + volume"**: anterior, play/pause e próxima em cima e o volume do Spotify como fader deitado embaixo, num bloco só (padrão 2 colunas); toque fora dos botões muda/desmuta.
- **Telemetria ajustável** (grupo Ação → *Telemetria*): tamanho da fonte de −50% a +150%, tipo de gráfico (área, linha, barras ou sem gráfico) e *Inverter destaque* para trocar o número grande pelo valor do cabeçalho (ex.: temperatura grande e uso pequeno).
- **Tamanho do ícone**: abaixo do seletor de ícone há um controle de 50% a 200% por tecla (campo `iconScale`). O painel da tecla tem um X para fechar; clicar numa tecla o reabre.
- **Tamanho da tecla**: no inspetor, "Tamanho (colunas × linhas)" faz qualquer tecla ocupar um retângulo maior (ex.: 2 × 2 = 4 blocos); ícone, título e os blocos de telemetria crescem junto. Um fader de volume com 1 coluna por 2+ linhas vira uma régua estreita com trilho vertical. Campos `colSpan`/`rowSpan` na tecla. Mover uma tecla nunca muda o tamanho de ninguém, e soltar uma ação numa tecla que você reduziu mantém o tamanho dela.
- **Crescer sobre uma tecla ocupada**: o tamanho que não cabe fica desativado, com o motivo escrito ao lado do seletor. Se o que atrapalha são só outras teclas, o inspetor oferece **Tirar X da face e crescer**, e nada sai sem o seu clique. As teclas tiradas vão para a prateleira **Fora da face** (embaixo do canvas, até 40, a mais nova na frente), e voltam arrastando (mouse ou toque) ou por Enter e setas, com o mesmo tamanho, para uma célula livre. O aviso "… foi para Fora da face" traz o botão Desfazer. A prateleira vale também para os perfis (campo `fora` do documento).
- **Desfazer** (botão da barra e Ctrl+Z ou Cmd+Z): até 50 passos por perfil e por face, só neste navegador, e não há Refazer. Digitar seguido no mesmo campo conta como um passo, e o que o Desfazer volta é gravado como qualquer edição. A pilha de um documento some quando o servidor o troca por outro (outro gerenciador gravou) ou quando você escolhe "Usar a do servidor" no aviso de conflito.
- **Plugins do Stream Deck**: **Plugins**, na barra lateral, abre o painel de plugins (instalar, log, reiniciar, remover); as ações dos plugins entram no catálogo e a tecla mostra a imagem do plugin; a configuração do plugin (Property Inspector) abre dentro do inspetor. Os dois só no PC.
- **Principal** e **Mais** são totalmente editáveis (o que você salva sobrepõe o layout padrão; menu `⋯` → "Restaurar layout padrão" volta ao original). OBS, Discord, TeamSpeak e Meet são somente leitura: "Duplicar para editar".
- Menu `⋯` → **Ocultar no tablet** tira o perfil das abas, do ciclo ◀ ▶ do app e do Auto-Perfil, sem apagar (continua acessível por tecla `switch:`).
- **Auto-Perfil** (botão **AUTO** no pé da barra lateral ou tecla `toggle:auto`): troca a tela pela janela em foco. Nasce **desligado** e o último estado fica salvo (`ui.autoDetect`), então sobrevive a reinícios. Em **Ajustes → Auto-Perfil** você escolhe, para cada aplicativo reconhecido (OBS, Discord, TeamSpeak, Google Meet, Nextcloud Talk, Spotify), qual perfil ele ativa: o de mesmo nome (padrão), qualquer outro perfil seu, ou "Não trocar" (`ui.autoProfiles`; API `GET/POST /api/autodetect`, `POST /api/config`).
- Menu `⋯` → **Excluir** vale para qualquer aba, inclusive as embutidas (OBS, Discord, TeamSpeak, Meet, Mais): ela some do tablet, do gerenciador e do catálogo "Trocar de tela", e o layout personalizado nela é descartado. Para trazer de volta: `⋯` → **Restaurar abas excluídas**. Só a **Principal** não pode ser excluída. (API: `DELETE /api/profiles/:id`, `POST /api/profiles/restore-all`; a lista fica em `ui.removedProfiles` na config.)

O catálogo de ações vem de `GET /api/actions`; a raiz `/` é o **deck** que o tablet abre (no PC ele também funciona, com clique no lugar do toque).

### Faces no gerenciador

Mesa, Tocando e Sistema se editam como um perfil: arrastar blocos, tamanho, inspetor e Biblioteca. O que você salva vai para `faces.json`, com o mesmo `rev` e o mesmo aviso "mudou em outro lugar" dos perfis (com "Usar a do servidor" para ficar com a versão do outro gerenciador), e o menu `⋯` ganha **Restaurar o padrão da face** (depois da primeira gravação). A face no canvas é a viva: a telemetria, o que está tocando e o Contexto chegam do servidor enquanto você edita. A Biblioteca de uma face não tem os plugins e marca com "já está na face" as ações que ela já tem. Não dá para criar faces novas.

### Ver a face em

O botão **Ver a face em**, na barra de ferramentas (serve também para os perfis), escolhe a tela em que o canvas mostra o documento. O menu lista as cinco telas do deck (tablet deitado, tablet em pé, celular em pé, celular deitado e celular deitado baixo). Em cada uma aparecem os aparelhos conectados, pela tela que o próprio deck mediu (ponto verde; nunca pelo nome do aparelho), e telas de exemplo, inclusive um tablet largo (1180 × 820). Cada tela diz se é o "arranjo salvo", "automático" ou "ajustado". Clicar num aparelho na lateral põe a tela dele no canvas, e a linha de resumo da barra diz "● ao vivo no X", "X usa esta tela, com Y" ou "exemplo de W × H". Nas telas com entalhe a faixa do sistema aparece hachurada, e quando o que não coube vai para uma continuação, cada página ganha a moldura "Página N · continuação" e um seletor de página.

### Ajuste por tela (faces)

No tablet deitado vale o arranjo que você salvou; nas outras telas o deck se arranja sozinho a partir dele. Para corrigir uma tela só, escolha-a em **Ver a face em** e arraste um bloco, ou a alça do canto para mudar o tamanho (pelo teclado: setas movem o bloco e Shift + setas mudam o tamanho). O ajuste vale só naquela tela e o tablet deitado não muda: o bloco ajustado ganha um alfinete, quem cedeu espaço ganha "−N linhas" e uma faixa diz "ajustado nesta tela: …" e tem o botão **Voltar ao automático**. O ajuste entra no Desfazer. Os **perfis** nessas telas só se veem: o tamanho e o lugar de uma tecla de perfil se mudam no tablet deitado.

### Gerenciador no iPad

Em **Aparelhos**, na barra lateral do gerenciador do PC, cada aparelho pareado tem o interruptor **Pode gerenciar**. Ele vem desligado, só o PC o liga e desliga, e fica guardado no `devices.json`. Com ele ligado, o aparelho abre `http://<ip-do-pc>:8888/manage`, grava perfis e faces, envia imagens e troca o perfil do tablet. Não aparecem para ele, nem podem ser gravados, os campos secretos dos Ajustes (senhas, chaves e tokens), os endereços e as portas (OBS, Data, Nextcloud, TeamSpeak e ventoinhas), os caminhos de arquivo, o piso e o filtro das ventoinhas e o que é do servidor. Também ficam só no PC os Plugins (e a configuração deles), Iniciar com o PC, o Servidor e o trecho do hook do Claude Code. Tirar a permissão fecha o gerenciador do aparelho na hora; o deck dele continua aberto.

O layout acompanha a tela. Abaixo de 1100 px o inspetor e a Biblioteca viram uma folha embaixo (com alça para arrastar e fechar); abaixo de 900 px a barra lateral recolhe atrás de um botão. As explicações que eram dicas ao passar o mouse viram botões de informação (toque para abrir; outro toque ou Esc fecham). No toque, segure a tecla ou a ação por cerca de um quarto de segundo para arrastá-la; antes disso o dedo rola. A edição pendente é gravada ao sair da página.

## Protocolo (resumo)

Servidor → cliente: `profileList`, `loadProfile`, `updateKey` (campos parciais, mesclados), `hardwareStats`, `autoDetectStatus`, `pairing` (só para o próprio PC: pedidos de PIN pendentes), `devices` (aparelhos emparelhados, só para o próprio PC e para o gerenciador de um aparelho com permissão), `notify` (`{id,title,text,level:'info'|'success'|'warn'|'poke',ttlMs}`; teste com `POST /api/notify`). Cliente → servidor: `clientHello`, `switchProfile`, `keyDown`/`keyUp` (com `keyIndex` e `profile`), `setVolume`, `toggleMute`, `action` (botões internos de um bloco, ex. controles do Spotify). Ping/pong a cada 25 s.

Ações são `prefixo:nome`: `obs:`, `discord:`, `ts:`, `meet:`, `media:`, `launch:`, `system:`, `switch:<perfil>`, `vol_slider:<app>`, `vol_step:<app>:<±n>`, `stats:<métrica>`, `toggle:auto`, `ts:channel:<id>`. Qualquer preset pode misturar ações de qualquer integração. As faces usam ainda `clock:big` (hora) e `context:auto` (Contexto).

**Adições da 2.0** (todas aditivas: o que depende de `caps` só vai a quem as anuncia, e o deck da versão 1, o cliente Android e o gerenciador seguem recebendo o que recebiam):

- **`clientHello` ampliado.** O deck acrescenta `caps` (`["layout", "faces"]`), `viewport` (`{ w, h, safe: [t, r, b, l], dpr }`), `classe` (`tablet-deitado`, `tablet-empe`, `celular-empe`, `celular-deitado` ou `celular-baixo`) e `pagina` (`{ tipo: "face" | "perfil", id }`). O servidor guarda por aparelho (o gerenciador vê em `live` no evento `devices`) e o deck manda outro `clientHello` quando a classe muda.
- **`pageVisible { tipo, id }`** (deck → servidor): sai quando o deslize assenta. É o que decide para onde vão a telemetria e as atualizações das faces.
- **`deckConfig { perfilCelular, tema, temaHorarios, paginas }`** (servidor → deck, só para quem anunciou `layout`): depois do `clientHello` e a cada mudança em `config.ui`. O deck guarda uma cópia em `localStorage` para pintar o tema antes de conectar.
- **`loadFace { id, profile: "face:<id>", ...documento }`** (servidor → deck, só para quem anunciou `faces`): as três faces depois do `deckConfig`; depois, a face fresca quando o `pageVisible` a põe à mostra. O `updateKey` de uma face traz `profile: "face:<id>"` e o `uid` do bloco e só vai a quem a está vendo.
- **`keyDown`/`keyUp`** ganham `part` (a parte tocada do Contexto; o aparelho nunca manda uma ação, só o nome da parte) e o `profile` pode ser `"face:<id>"`.
- **Documento** (preset ou face): cada tecla com conteúdo ganha `uid` (id estável do bloco, dado pelo servidor), `prio` (0 a 100) e, nas faces, `vista` (`capa` ou `faixa`); o documento ganha `ajuste` (por classe derivada: `tablet-empe`, `celular-empe`, `celular-deitado` ou `celular-baixo`, com `blocos` por `uid` em `c`, `r`, `w`, `h` e `pagina`; o tablet deitado nunca tem ajuste) e `rev`. As faces ainda têm `papel` (`{ fundo: "indigo" | "petroleo" | "capa" | "liso" }`; imagem só por `/media`) e `larga` (a variante do tablet largo).
- **`rev`, `baseRev` e 409.** O servidor sobe o `rev` a cada gravação. `POST /api/presets/:id` e `POST /api/faces/:id` aceitam `baseRev` (o `rev` que o cliente leu): se for menor que o atual, nada é gravado e a resposta é `409 { success: false, conflict: true, error, preset }` com o documento atual. Sem `baseRev` grava como antes, e ele nunca é gravado. Excluir um perfil ou restaurar o layout padrão também conta: o `rev` fica guardado em `presets.revs.json` e `faces.revs.json`, ao lado de `presets.json` e `faces.json` (a versão 1 não lê esses arquivos).
- **`/api/faces`** (só do próprio PC e de um aparelho com permissão de gerenciar): `GET /api/faces` e `GET /api/faces/:id` (`mesa`, `tocando` ou `sistema`, com `overridden`), `POST /api/faces/:id` (grava em `faces.json`, que sobrescreve o padrão) e `DELETE /api/faces/:id` (volta ao padrão). Uma face nunca vira perfil ativo.
- **Configuração** (`config.ui`): `tema` (`auto`, `dia`, `noite` ou `madrugada`), `temaHorarios` (`{ dia, noite, madrugada }` em `HH:MM`), `deck.paginas` (`faces-e-perfis`, `so-perfis` ou `so-faces`) e `deck.perfilCelular` (`por-linha` ou `em-fila`).
- **No aparelho** (`localStorage`): `matdeck.pagina` (a última página), `matdeck.tema` (o tema escolhido na folha de opções) e `matdeck.deckConfig` (cópia do último `deckConfig`).
- **Permissão de gerenciar (HTTP).** `GET /api/session` ganha `gerenciar` (`true` no PC; num aparelho, só com a permissão ligada), e `GET /api/devices` e o evento `devices` ganham `gerenciar` em cada aparelho. Rota nova `POST /api/devices/:id` com `{ name?, gerenciar? }` (renomear e dar ou tirar a permissão), só do próprio PC. A permissão fica em `devices.json` (modo 600), ao lado do hash do token, e é lida do registro a cada pedido.
- **O que um aparelho com permissão alcança.** `/manage` e uma lista fixa de rotas (`MANAGE_PATHS`, em `server/src/manageAccess.js`): ler ações, ícones, perfis, presets, faces, aparelhos e a configuração; gravar, excluir, restaurar e ocultar perfis e presets; gravar e restaurar o padrão das faces; `POST /api/profile/switch`, `POST /api/media`, `POST /api/config`, `GET`/`POST /api/autodetect` e `GET /api/spotify/resolve`. Seguem só do PC: plugins, PINs, `POST` e `DELETE /api/devices/:id`, `/api/autostart`, reiniciar e parar o servidor, `/api/claude` (menos o mascote), `/api/discord/authorize`, `/api/presets/:id/apply` e `/elgato/*`. A guarda compara o caminho já decodificado e sem diferenciar maiúsculas (`/API/config` e `/manage%2ejs` não passam).
- **`/api/config` filtrado.** Para um aparelho, `GET /api/config` vem sem segredos (senhas, chaves e tokens), caminhos de arquivo, endereços e portas, sem `server`, sem o estado interno do Discord e das ventoinhas e sem o piso e o filtro das ventoinhas (`fans.minPercent` e `fans.excludePattern`; a lista é `CONFIG_PC_ONLY`). Um `POST /api/config` de aparelho que toca algum desses caminhos recebe **403** `{ success: false, error, forbidden: [...] }` e nada é gravado; a resposta que devolve a configuração também vem filtrada.
- **WebSocket do gerenciador.** O código de fechamento **`4403`** ("Permissão de gerenciar removida") fecha só o soquete do gerenciador daquele aparelho: o deck dele continua aberto e o gerenciador não tenta reconectar. O evento `devices` vai também ao gerenciador de um aparelho com permissão (o `pairing`, com os PINs, segue só no PC). O `clientHello` do gerenciador (`device: "Manage"`) é tratado à parte: não é um deck (sem `deckConfig`, sem recarga periódica, fora de `live`) e anuncia `caps: ["faces"]`, o que dá ao servidor um estado só dele para mandar as `loadFace` e o `updateKey` da face que o canvas mostra. O gerenciador manda `pageVisible { tipo, id }` (`face` ou `perfil`) quando o documento do canvas muda, e isso não mexe na página que o aparelho mostra.
- **Modo prévia do deck** (`postMessage`, não é protocolo do servidor). `index.html?previa=1`, dentro de um quadro do gerenciador, é o `app.js` de sempre sem WebSocket, sem pedidos ao servidor, sem ler nem gravar o `localStorage` e sem recarregar a página; aberto sem um pai, o `?previa=1` é ignorado. As mensagens só valem entre as duas janelas da mesma origem: o gerenciador manda `{ matdeckPreview: 1, type: "server" | "page" | "safe" | "relayout" | "adjust", … }` (o `server` leva um `loadProfile`, `loadFace`, `updateKey`, `hardwareStats`, `profileList` ou `deckConfig`) e o deck devolve `{ matdeckPreview: 1, type: "ready" | "layout", … }`, com o retângulo de cada bloco que o motor desenhou.
- **`fora`** (preset e face): a prateleira "Fora da face", com até 40 teclas, sem `index` e só com ação. `colSpan` e `rowSpan` fora de 1 a 8 e um `uid` repetido ou em uso são tirados do item; uma face não guarda plugin ali; sem itens o campo não é gravado. A versão 1 o ignora. O `fora` não vai no `loadProfile` nem na `loadFace` dos decks (nenhum deck o usa, e com 40 itens a mensagem passava de 32 KB para 102 KB): o gerenciador o lê por `GET /api/profiles`, `/api/presets` e `/api/faces`.
- **Janela em foco.** `GET /api/autodetect` e `GET /api/status` só trazem `lastDetectedWindow` (título e aplicativo da janela em foco) quando quem pergunta é o próprio PC; um aparelho pareado, com ou sem a permissão de gerenciar, recebe o resto da resposta sem esse campo.

---

## Ícones

Os ícones das teclas vêm de [Lucide](https://lucide.dev) (ISC) e [Simple Icons](https://simpleicons.org) (CC0), rasterizados em PNG 96x96 por `server/scripts/build-icons.js` (precisa de `magick`). Veja `server/src/ICONS-LICENSE.md`.

## Limitações conhecidas

- Trocar de canal do TeamSpeak 6 pelo tablet não é possível (ver acima).
- Google Meet, Nextcloud Talk e o Discord sem Client ID dependem de foco de janela + atalho: se o atalho for alterado no app, mude também no MatDeck.
- Plugins Elgato: só os em Node.js; encoders, `switchToProfile` e plugins nativos de Windows/macOS são ignorados.
- O gerenciador (`/manage`) pede um navegador atual: abre no PC e no Safari atual do iPad (com a permissão **Pode gerenciar**), mas não no iPad 2 nem no Chrome 81 do tablet; nesses só o deck roda. O deck em si roda nos dois: o projeto nasceu num tablet Android 4.4.4 e o iPad 2 (iOS 9) usa o `app.legacy.js`.
- **O gerenciador novo foi testado sem navegador de verdade**, só com testes automáticos (DOM falso, o motor de layout e a conta de geometria dos alvos) e algumas capturas. Falta conferir no PC e no iPad a pintura real do canvas (o deck escalado sob as teclas de edição, a faixa do sistema hachurada, as molduras de continuação), o toque (arrastar com o dedo, rolar a prateleira, a folha e a lateral recolhida) e as telas que ficam no limite entre duas classes (altura útil perto de 276 px, lado menor perto de 600 px), onde o canvas pode ficar sem alvos.
- **O que o gerenciador ainda não faz:** trocar o papel de parede de uma face e mudar a prioridade (`prio`) e a vista (`capa` ou `faixa`) de um bloco (isso só pela API ou pelo `faces.json`); editar a variante larga das faces (num tablet de 1100 px ou mais o canvas a mostra só para ver; o arranjo muda numa tela menor); ajustar um perfil por tela (nas telas derivadas o perfil só se vê, e o `ajuste` de perfil que o servidor guarda é ignorado pelo deck); levar um bloco ajustado de uma página de continuação para outra; refazer (o Desfazer vai até 50 passos por documento e só neste navegador); ter mais de 40 teclas em "Fora da face", prateleira que some nas telas derivadas, onde não há célula para onde voltar.
- **Acabamentos que ficaram para depois:** no tema claro, o realce das teclas ao passar o mouse some; o contorno de foco some num bloco que cedeu espaço; numa tela derivada, uma seta apertada já grava o ajuste (o Desfazer volta); um bloco novo numa face só mostra o estado vivo na próxima atualização; o aviso de "mudou em outro lugar" sai da tela quando chegam mais de quatro avisos (o indicador de salvamento continua dizendo "Mudou em outro lugar"); o gerenciador aberto num aparelho que você removeu tenta reconectar sem parar (feche a aba); e um iPad com só o gerenciador aberto aparece como conectado em Aparelhos.
- iPad 2: se depois de horas a tela ficar "achatada" (uma linha no topo e o resto preto), o deck recarrega sozinho ao detectar; dá também para programar uma recarga periódica em Ajustes → Dispositivos ("Recarregar o deck nos tablets a cada N min").
- No iPad a tela cheia é pela Tela de Início (Safari → Compartilhar → "Adicionar à Tela de Início"); aberto como aba comum do Safari a barra de endereço fica visível. "Manter a tela acesa" não existe como API no iOS 9: deixe o Bloqueio Automático do iPad em "Nunca" enquanto usar o deck.
- Claude Code no Maestri: o toque na tecla traz a janela do Maestri para a frente, mas não escolhe o terminal específico dentro dela.
- Claude Code, terminal fechado: um terminal fechado sem `SessionEnd` continua como "Pronto" no resumo até `staleMinutes`. (Esc e permissão negada são lidos do transcript, então não prendem a sessão em "precisa".)
- macOS está em beta (ver seção acima): sem telemetria, Spotify/mídia e mixer por app. Windows tem só o caminho básico de teclas.
- **A V2 ainda não foi testada em aparelho real.** O motor de layout e o deck (nos dois bundles) são cobertos por testes automáticos num DOM falso e por capturas feitas só com dados de demonstração; falta abrir no iPad 2, no iPad, no iPhone e num Android 4.4 de verdade. Se algo sair do lugar, diga o aparelho, o navegador e a orientação ao relatar (`?compat=1` reproduz o modo legado no PC).
- **O Contexto calmo fica vazio sem sessão do Claude Code** (e na Tocando o calmo é sempre vazio): sem sessão, ele só ganha conteúdo numa chamada de voz ou num alerta. Para as sessões aparecerem é preciso instalar o hook do Claude Code (ver "Claude Code (terminais no deck)").
- **O pedido de permissão do Claude não é respondido pelo deck:** o toque leva à janela do terminal, como na tecla "Claude: resumo".
- **Faces:** são três (Mesa, Tocando e Sistema), com a ordem fixa; não dá para criar faces novas. O `papel.imagem` de uma face é guardado pelo servidor, mas o deck ainda só desenha o `papel.fundo`. A sala de voz mostra até 8 pessoas (o resto vira "+N") e os gráficos das faces começam curtos e só enchem depois de 60 s de dados. As faces se editam no gerenciador (ou pela API `/api/faces` e pelo `faces.json`).
- **Perfis no celular:** o "Cada linha começa uma linha nova" pode deixar espaços vazios (é o preço de manter os grupos que você montou); "Em fila" não deixa, mas muda a ordem. O arranjo por tela (`ajuste`) se edita nas faces, em **Ver a face em**; o de um perfil o servidor guarda, mas o deck o ignora.
- **Pele:** o desfoque do vidro só existe em navegador atual (no iPad 2 e no Chrome 81 o vidro é translúcido, sem desfoque); a tecla ligada ignora a cor própria que você deu a ela; a folha de opções, a lista de perfis, os avisos e o HUD ficam escuros nos três temas; o tema muda pelo relógio do aparelho (não há sensor de luz).

---

## Versões e releases

- **Estável**: tags `vX.Y.Z`, marcadas como *Latest* nas [releases](https://github.com/mathewsfs/matdeck/releases). Para o dia a dia.
- **Beta**: tags `vX.Y.Z-beta.N`, marcadas como *Pre-release*. Têm o que vem na próxima estável; podem ter arestas.
- Cada release traz o `MatDeck.flatpak` (servidor), construído pela CI a partir da tag. O deck não precisa de instalação no aparelho: é só abrir no navegador. O que mudou está no [CHANGELOG.md](CHANGELOG.md); o que vem depois, no [ROADMAP.md](ROADMAP.md).
- Versões seguem [SemVer](https://semver.org/lang/pt-BR/): mudança de protocolo do deck, de presets ou de config sobe o primeiro número.

## Contribuindo

Issues e pull requests são bem-vindos. O [CONTRIBUTING.md](CONTRIBUTING.md) explica como rodar a partir do código, os testes (`npm test` em `server/`), o padrão de commits e o fluxo de branches. Falhas de segurança: veja [SECURITY.md](SECURITY.md).

## Licença

[MIT](LICENSE) © 2026 Mathews. Os ícones embutidos e os nomes TeamSpeak, Discord, Google Meet, OBS, Spotify, Nextcloud e Stream Deck pertencem aos respectivos donos; o MatDeck não é afiliado a nenhum deles.
