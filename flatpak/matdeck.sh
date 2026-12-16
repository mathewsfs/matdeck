#!/bin/sh
# Ponto de entrada do Flatpak: sobe o servidor MatDeck e abre o gerenciador no navegador.
#   matdeck            abre o gerenciador; se o servidor não estiver no ar, sobe e abre assim que ele responder
#   matdeck open       idem (ação "Abrir gerenciador" do ícone)
#   matdeck server     só sobe o servidor (sem abrir navegador)
#   matdeck autostart  idem, mas sai em silêncio se o servidor já estiver no ar (login da sessão)
# Sem terminal (menu, início automático), a saída do servidor vai para $MATDECK_DATA_DIR/logs/server.log.
# Para testes fora do sandbox: MATDECK_SERVER_DIR (pasta do servidor) e MATDECK_READY_TIMEOUT (segundos de espera).
PORT="${PORT:-8888}"
export MATDECK_DATA_DIR="${MATDECK_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/matdeck}"
mkdir -p "$MATDECK_DATA_DIR"
LOG="$MATDECK_DATA_DIR/logs/server.log"
READY_TIMEOUT="${MATDECK_READY_TIMEOUT:-30}"
# Códigos de saída do servidor (server/src/index.js)
RC_RESTART=75      # "Reiniciar servidor": sobe de novo
RC_PORT_IN_USE=76  # porta ocupada: outro MatDeck já está subindo, ou outro programa usa a porta

# Sonda /api/status num único processo: uma tentativa (prazo 0) ou várias até o prazo, em segundos. Cada tentativa
# tem tempo-limite de 1,5 s, para que um processo travado na porta não pendure o clique.
probe() {
    node -e '
const [port, seconds] = process.argv.slice(1).map(Number);
const deadline = Date.now() + seconds * 1000;
(async () => {
    for (;;) {
        try {
            const r = await fetch(`http://127.0.0.1:${port}/api/status`, { signal: AbortSignal.timeout(1500) });
            if (r.ok) process.exit(0);
        } catch (e) { /* ainda não responde */ }
        if (Date.now() >= deadline) process.exit(1);
        await new Promise((r) => setTimeout(r, 200));
    }
})();' "$PORT" "$1" 2>/dev/null
}

is_running() { probe 0; }
wait_ready() { probe "$READY_TIMEOUT"; }

open_manager() {
    xdg-open "http://localhost:${PORT}/manage" >/dev/null 2>&1 &
}

notify() {
    notify-send -a MatDeck -i br.com.matdeck.MatDeck "$1" "$2" >/dev/null 2>&1 || true
}

mode="${1:-}"
open_after=0
case "$mode" in
    server)
        ;;
    autostart)
        is_running && exit 0
        ;;
    *)
        if is_running; then
            open_manager
            exit 0
        fi
        open_after=1
        ;;
esac

cd "${MATDECK_SERVER_DIR:-/app/share/matdeck/server}" || exit 1

if [ ! -t 1 ]; then
    mkdir -p "${LOG%/*}"
    if [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 1048576 ]; then mv -f "$LOG" "$LOG.1"; fi
    exec >>"$LOG" 2>&1
fi
echo "[MatDeck] $(date '+%Y-%m-%d %H:%M:%S') subindo o servidor (porta $PORT, modo ${mode:-padrão})"

# Abre o gerenciador assim que o servidor responder (sem isso o primeiro clique não mostrava nada) e avisa se nada
# responder no prazo
opener=""
if [ "$open_after" -eq 1 ]; then
    (
        if wait_ready; then
            open_manager
        else
            echo "[MatDeck] Nada respondeu na porta $PORT em ${READY_TIMEOUT} s."
            notify "O MatDeck não respondeu" "Nada respondeu na porta $PORT em ${READY_TIMEOUT} s. Se outro programa usa essa porta, feche-o. Registro: $LOG"
            exit 1
        fi
    ) &
    opener=$!
fi

crashes=""
while :; do
    node src/index.js
    rc=$?
    case "$rc" in
        "$RC_RESTART")
            echo "[MatDeck] Reiniciando o servidor..."
            sleep 1
            ;;
        "$RC_PORT_IN_USE")
            [ "$mode" = server ] && exit "$rc"
            # Clique duplo ou clique durante o início automático: outro MatDeck ganhou a corrida pela porta.
            # Espera ele responder e sai sem erro (o abridor acima já está esperando e avisa se nada responder).
            if [ -n "$opener" ]; then
                wait "$opener" && exit 0
            elif wait_ready; then
                exit 0
            else
                notify "O MatDeck não abriu" "A porta $PORT está ocupada por outro programa (ou por um MatDeck travado). Feche-o e abra o MatDeck de novo."
            fi
            echo "[MatDeck] A porta $PORT está ocupada por um programa que não responde como MatDeck."
            exit "$rc"
            ;;
        0|129|130|143)
            # Parou de propósito: "Parar servidor", Ctrl+C, fim da sessão
            exit "$rc"
            ;;
        *)
            # Queda inesperada: sobe de novo, mas desiste se cair 4 vezes em 1 minuto
            now=$(date +%s)
            recent=0
            kept=""
            for t in $crashes; do
                if [ $((now - t)) -lt 60 ]; then kept="$kept $t"; recent=$((recent + 1)); fi
            done
            crashes="$kept $now"
            if [ "$recent" -ge 3 ]; then
                echo "[MatDeck] O servidor caiu 4 vezes em 1 minuto (último código $rc). Desistindo."
                [ -n "$opener" ] && kill "$opener" 2>/dev/null
                notify "O MatDeck parou" "O servidor caiu várias vezes seguidas. O registro está em $LOG."
                exit "$rc"
            fi
            echo "[MatDeck] O servidor parou inesperadamente (código $rc). Subindo de novo em 1 s..."
            sleep 1
            ;;
    esac
done
