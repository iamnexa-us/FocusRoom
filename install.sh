#!/bin/bash
# shellcheck disable=SC2329  # funções compartilhadas: quem chama é o outro script (CLI ou instalador)
# shellcheck disable=SC2034  # SELF/APP_DIR_FROM_ENV são do bloco compartilhado (usados pelo CLI)
# install.sh — Focus Room (focusroom): instalação/atualização IDEMPOTENTE (macOS e Linux) + CLI "focusroom"
#
# Uso em uma linha (instala OU atualiza — pode rodar quantas vezes quiser):
#   curl -fsSL https://raw.githubusercontent.com/iamnexa-us/FocusRoom/main/install.sh | bash
#
# O QUE FAZ:
#   1. Decide com honestidade entre INSTALL / UPGRADE / REINSTALL (arquivo faltando) /
#      ROLLBACK (remota mais antiga — só acontece com versão fixada) / SKIP (já íntegro:
#      audita e não baixa nada).
#   2. Baixa o pacote do repositório oficial, confere SHA256SUMS e a coincidência do
#      VERSION, e troca a pasta do app de uma vez (a anterior só sai no final).
#   3. Node: usa o do sistema (>= v16: PATH, Homebrew, nvm, volta, fnm, mise, asdf,
#      nodenv), validado em ambiente limpo. Sem nenhum, baixa o Node OFICIAL (sha256
#      conferido com o SHASUMS256.txt da nodejs.org) dentro da pasta do app — nada é
#      instalado no sistema, nada pede sudo.
#   4. Instala o CLI "focusroom" em ~/tools/focusroom/bin e o atalho ~/.local/bin/focusroom; o CLI novo
#      só substitui o anterior depois de validado; põe ~/.local/bin no PATH uma vez só.
#   5. Se o app estava no ar, reinicia na MESMA porta, preservando a persistência.
#   6. Veredito final: "VEREDITO: OK" (rc=0) ou "OK com ressalvas" (rc=1) — nunca um
#      sucesso silencioso. Instância única por lock (instalações concorrentes não se
#      atropelam).
#
# Depois de instalar:  focusroom   (status + ajuda) · focusroom start [porta] [persist-on] [force]
#
# Onde fica cada coisa (tudo do usuário, sem sudo):
#   app      ~/tools/focusroom            CLI      ~/.local/bin/focusroom (atalho)
#   estado   ~/.config/focusroom/         log      ~/.config/focusroom/logs/
#   autostart  macOS: LaunchAgent ai.iamnexa.focusroom · Linux: systemd --user (ou cron @reboot)
#
# Variáveis opcionais (testes/sandbox — nenhuma é necessária no uso normal):
#   FOCUSROOM_INSTALL_ROOT   realoca TUDO para outro "home" (sandbox)      FOCUSROOM_VERSION      fixa a versão
#   FOCUSROOM_SOURCE_DIR     instala de um checkout local (sem download)   FOCUSROOM_REF          branch de origem (padrão main)
#   FOCUSROOM_RAW_BASE       base dos arquivos brutos                     FOCUSROOM_TARBALL_URL   URL do pacote
#   FOCUSROOM_NODE           Node específico                              FOCUSROOM_FORCE_BUNDLED=1  força o Node portátil
#   FOCUSROOM_SKIP_RESTART=1 não reinicia o app após trocar arquivos     FOCUSROOM_NO_PATH=1   não edita arquivos de shell
#   FOCUSROOM_TOOLS_DIR · FOCUSROOM_BIN_DIR · FOCUSROOM_STATE_DIR · FOCUSROOM_APP_DIR · HOST (padrão 127.0.0.1)

set -Eeuo pipefail

# ---- carimbo do kit (fonte única: gen.sh — não editar à mão) ----
APP="focusroom"
APP_TITLE="Focus Room"
APP_DEFAULT_PORT="4173"
APP_REPO="iamnexa-us/FocusRoom"
APP_VERSION="261224a-pub1"
APP_SERVICE="ai.iamnexa.focusroom"
APP_NODE_MIN="16"
# common.sh — funções compartilhadas entre o install.sh e o CLI de cada app.
# Incluído literalmente nos dois pelo gerador do kit (_installer-kit/gen.sh).
# Compatível com bash 3.2 (padrão do macOS): sem arrays associativos, sem mapfile,
# sem ${var,,}. Depende de variáveis definidas pelo script de entrada:
#   APP_TITLE  — título do app (procurado no <title> da página para confirmar que o HTTP é nosso)
#   APP_HOST   — endereço em que o servidor escuta (para a sonda HTTP)

iamnexa_os() {
    case "$(uname -s)" in
        Darwin) printf 'darwin\n' ;;
        Linux) printf 'linux\n' ;;
        *) printf 'other\n' ;;
    esac
}

iamnexa_arch() {   # x64 | arm64 | vazio (desconhecido)
    case "$(uname -m)" in
        x86_64 | amd64) printf 'x64\n' ;;
        aarch64 | arm64) printf 'arm64\n' ;;
        *) printf '\n' ;;
    esac
}

# realpath portátil (macOS < 13 não tem readlink -f; segue symlinks até o alvo real).
iamnexa_realpath() {
    local p="$1" t n
    if command -v realpath >/dev/null 2>&1 && realpath "$p" >/dev/null 2>&1; then
        realpath "$p"
        return 0
    fi
    while [ -L "$p" ]; do
        t=$(readlink "$p") || break
        case "$t" in
            /*) p="$t" ;;
            *) p="$(dirname -- "$p")/$t" ;;
        esac
    done
    n=$(cd -P "$(dirname -- "$p")" 2>/dev/null && pwd -P) || n=""
    if [ -n "$n" ]; then
        printf '%s/%s\n' "$n" "$(basename -- "$p")"
    else
        printf '%s\n' "$p"
    fi
}

# ---------------------------------------------------------------- processos
# Nota de disciplina: com `set -e`, estas funções só podem ser chamadas dentro de
# if/while/$(... && ...). Nunca como comando solto.

iamnexa_alive() { kill -0 "$1" 2>/dev/null; }

iamnexa_zombie() {   # processo já terminou, só falta o pai recolher
    case "$(ps -p "$1" -o stat= 2>/dev/null)" in
        Z*) return 0 ;;
        *) return 1 ;;
    esac
}

iamnexa_comm() { ps -p "$1" -o comm= 2>/dev/null | sed 's#.*/##' || true; }

# Executável de um processo. No Linux, `ps -o comm` mostra o NOME DA THREAD ("MainThread" no
# Node >= 20) — não serve para saber de que programa se trata; /proc/<pid>/exe é o executável real.
iamnexa_exe() {
    local e=""
    if [ -e "/proc/$1/exe" ]; then
        e=$(readlink "/proc/$1/exe" 2>/dev/null) || e=""
    fi
    if [ -n "$e" ]; then
        printf '%s\n' "${e% (deleted)}"
        return 0
    fi
    ps -p "$1" -o comm= 2>/dev/null || true
}

iamnexa_args() {
    local out
    out=$(ps -ww -p "$1" -o args= 2>/dev/null) || out=$(ps -p "$1" -o args= 2>/dev/null) || out=""
    printf '%s\n' "$out"
}

iamnexa_user() { ps -p "$1" -o user= 2>/dev/null; }

iamnexa_ppid() { ps -p "$1" -o ppid= 2>/dev/null | tr -d ' '; }

# Pasta de trabalho de um processo (macOS: lsof; Linux: /proc/<pid>/cwd).
iamnexa_cwd() {
    if command -v lsof >/dev/null 2>&1; then
        lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p' | sed -n '1p' || true
    elif [ -e "/proc/$1/cwd" ]; then
        readlink "/proc/$1/cwd" 2>/dev/null
    fi
    return 0
}

# Mata com elegância: TERM, até 10 s, KILL, até 5 s. rc 0 = morto; 1 = não consegui.
iamnexa_kill() {
    local pid="$1" i
    iamnexa_gone "$pid" && return 0
    kill -TERM "$pid" 2>/dev/null || true
    i=0
    while [ "$i" -lt 50 ]; do
        iamnexa_gone "$pid" && return 0
        sleep 0.2
        i=$((i + 1))
    done
    kill -KILL "$pid" 2>/dev/null || true
    i=0
    while [ "$i" -lt 25 ]; do
        iamnexa_gone "$pid" && return 0
        sleep 0.2
        i=$((i + 1))
    done
    return 1
}

iamnexa_gone() {   # não está mais rodando (morto ou zumbi)
    ! iamnexa_alive "$1" || iamnexa_zombie "$1"
}

# ---------------------------------------------------------------- portas
# PIDs com socket TCP em LISTEN na porta. lsof (macOS/Linux) → ss → fuser → /proc.
iamnexa_port_pids() {
    local port="$1" out=""
    if command -v lsof >/dev/null 2>&1; then
        out=$(lsof -nP -iTCP:"$port" -sTCP:LISTEN -Fp 2>/dev/null | sed -n 's/^p//p') || true
    fi
    if [ -z "$out" ] && [ "$(iamnexa_os)" = linux ]; then
        if command -v ss >/dev/null 2>&1; then
            out=$(ss -ltnpH "sport = :$port" 2>/dev/null | grep -oE 'pid=[0-9]+' | cut -d= -f2) || true
        fi
        if [ -z "$out" ] && command -v fuser >/dev/null 2>&1; then
            out=$(fuser -n tcp "$port" 2>/dev/null | tr -s '[:space:]' '\n' | grep -E '^[0-9]+$') || true
        fi
        if [ -z "$out" ] && [ -r /proc/net/tcp ]; then
            out=$(iamnexa_proc_port_pids "$port") || true
        fi
    fi
    printf '%s\n' "$out" | grep -E '^[0-9]+$' | sort -u || true
}

# Último recurso no Linux sem lsof/ss/fuser: /proc/net/tcp{,6} + /proc/<pid>/fd.
iamnexa_proc_port_pids() {
    local port="$1" hport inodes ino fd link
    hport=$(printf '%04X' "$port" 2>/dev/null) || return 0
    inodes=$(awk -v p=":$hport" 'NR > 1 && $2 ~ p"$" && $4 == "0A" {print $10}' /proc/net/tcp /proc/net/tcp6 2>/dev/null) || true
    [ -n "$inodes" ] || return 0
    for ino in $inodes; do
        for fd in /proc/[0-9]*/fd/*; do
            link=$(readlink "$fd" 2>/dev/null) || continue
            if [ "$link" = "socket:[$ino]" ]; then
                printf '%s\n' "${fd#/proc/}" | cut -d/ -f1
                break
            fi
        done
    done
}

# Porta em que um PID escuta (lsof → /proc/<pid>/environ → "?").
iamnexa_pid_port() {
    local pid="$1" out=""
    if command -v lsof >/dev/null 2>&1; then
        out=$(lsof -nP -a -p "$pid" -iTCP -sTCP:LISTEN -Fn 2>/dev/null | sed -n 's/^n.*:\([0-9][0-9]*\)$/\1/p' | sed -n '1p') || true
    fi
    if [ -z "$out" ] && [ -r "/proc/$pid/environ" ]; then
        out=$(tr '\0' '\n' 2>/dev/null < "/proc/$pid/environ" | sed -n 's/^PORT=//p' | head -1) || true
    fi
    printf '%s' "${out:-?}"
}

# ---------------------------------------------------------------- HTTP
iamnexa_http_code() {   # $1=url $2=timeout(s)
    curl -m "${2:-3}" -s -o /dev/null -w '%{http_code}' "$1" 2>/dev/null || printf '000'
}

iamnexa_probe_host() {   # endereço alcançável para a sonda (0.0.0.0/:: viram 127.0.0.1)
    case "$1" in
        '' | 0.0.0.0 | :: | '[::]') printf '127.0.0.1' ;;
        *) printf '%s' "$1" ;;
    esac
}

# Espera GET / responder com a página do app (título conferido). rc 0 = no ar.
iamnexa_wait_http() {   # $1=porta $2=timeout(s) $3=host
    local port="$1" limit="${2:-15}" host i=0 body
    host=$(iamnexa_probe_host "${3:-$APP_HOST}")
    while [ "$i" -lt $((limit * 4)) ]; do
        body=$(curl -m 2 -fsS "http://$host:$port/" 2>/dev/null) || true
        if [ -n "$body" ] && printf '%s' "$body" | grep -qiF "<title>$APP_TITLE"; then
            return 0
        fi
        sleep 0.25
        i=$((i + 1))
    done
    return 1
}

# ---------------------------------------------------------------- várias
iamnexa_ver_ge() {   # rc 0 se $1 >= $2 (versões com pontos; "v24.13.1" também serve)
    local a="$1" b="$2" i n ai bi
    local pa=() pb=()
    IFS=. read -r -a pa <<< "${a#v}"
    IFS=. read -r -a pb <<< "${b#v}"
    n=${#pa[@]}
    [ "${#pb[@]}" -le "$n" ] || n=${#pb[@]}
    for ((i = 0; i < n; i++)); do
        ai=${pa[$i]:-0}
        bi=${pb[$i]:-0}
        ai=${ai%%[!0-9]*}
        bi=${bi%%[!0-9]*}
        ai=${ai##*[!0-9]}
        bi=${bi##*[!0-9]}
        : "${ai:=0}" "${bi:=0}"
        if [ "$ai" -gt "$bi" ]; then return 0; fi
        if [ "$ai" -lt "$bi" ]; then return 1; fi
    done
    return 0
}

iamnexa_sha256() {   # $1=arquivo
    if command -v shasum >/dev/null 2>&1; then
        shasum -a 256 "$1" 2>/dev/null | awk '{print $1}'
    elif command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$1" 2>/dev/null | awk '{print $1}'
    elif command -v openssl >/dev/null 2>&1; then
        openssl dgst -sha256 -r "$1" 2>/dev/null | awk '{print $1}'
    else
        printf '\n'
    fi
}

# Lock de instância única por mkdir (flock não existe no macOS). Detecta lock
# órfão (dono morto). $IAMNEXA_LOCK_DIR é definido pelo script de entrada.
iamnexa_lock_acquire() {   # $1=espera máx (s)
    local waited=0 owner
    while ! mkdir "$IAMNEXA_LOCK_DIR" 2>/dev/null; do
        owner=$(cat "$IAMNEXA_LOCK_DIR/pid" 2>/dev/null) || owner=""
        if [ -z "$owner" ] || iamnexa_gone "$owner"; then
            rm -rf "$IAMNEXA_LOCK_DIR" 2>/dev/null || true
            continue
        fi
        if [ "$waited" -ge "${1:-30}" ]; then return 1; fi
        sleep 1
        waited=$((waited + 1))
    done
    printf '%s\n' "$$" > "$IAMNEXA_LOCK_DIR/pid"
    return 0
}

iamnexa_lock_release() { rm -rf "$IAMNEXA_LOCK_DIR" 2>/dev/null || true; }

# Valor entre aspas simples, seguro para um arquivo .env lido pelo bash (caminhos com espaços).
# Valor entre aspas simples, seguro para um arquivo .env lido pelo bash (caminhos com espaços
# ou apóstrofos). A substituição fica fora de aspas duplas de propósito: dentro delas o bash
# não processa o \' do replacement e o resultado quebra.
iamnexa_sh_quote() {
    local s=${1//\'/\'\\\'\'}
    printf "'%s'" "$s"
}

iamnexa_xml_escape() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g'; }

# ============================================================ caminhos e idioma (compartilhados)
# Tudo é relativo a $PREFIX ($HOME real; <APP>_INSTALL_ROOT realoca para testes/sandbox).
APP_UC=$(printf '%s' "$APP" | tr '[:lower:]' '[:upper:]')

env_opt() {   # $1=sufixo → valor de $<APP>_SUFIXO (ex.: FOCUSROOM_STATE_DIR), vazio se não definido
    local n="${APP_UC}_$1"
    printf '%s' "${!n:-}"
}

# Onde o servidor escuta: 127.0.0.1 por padrão (app pessoal, sem login). Override:
# <APP>_HOST=0.0.0.0 — ou HOST=, desde que pareça um endereço IP/localhost (alguns shells
# exportam HOST com o nome da máquina, e isso não pode virar endereço de escuta).
APP_HOST="${APP_HOST:-127.0.0.1}"
_h="$(env_opt HOST)"
if [ -z "$_h" ]; then _h="${HOST:-}"; fi
case "$_h" in
    '' | *[!0-9a-fA-F.:*]) ;;   # vazio, ou com caractere que não forma endereço: ignora
    *) APP_HOST="$_h" ;;
esac
if [ "$_h" = localhost ]; then APP_HOST="localhost"; fi
unset _h

lang_init() {
    local l
    l="$(env_opt LANG)"
    if [ -z "$l" ]; then
        l="${LC_ALL:-${LC_MESSAGES:-${LANG:-en}}}"
        case "$l" in
            pt* | PT*) l=pt ;;
            *) l=en ;;
        esac
    fi
    case "$l" in
        pt | pt* | PT*) CLI_LANG=pt ;;
        *) CLI_LANG=en ;;
    esac
}

tr_() {   # $1=pt-BR $2=en-US
    if [ "$CLI_LANG" = pt ]; then printf '%s' "$1"; else printf '%s' "$2"; fi
}

lang_init

PREFIX="$(env_opt INSTALL_ROOT)"
[ -n "$PREFIX" ] || PREFIX="$HOME"
# Caminho FÍSICO (sem symlinks): lsof, launchd e /proc reportam caminhos canônicos — comparar
# /var/folders/… com /private/var/folders/… fazia uma instância nossa não ser reconhecida.
if [ -d "$PREFIX" ]; then
    _p=$(cd -P "$PREFIX" 2>/dev/null && pwd -P) && PREFIX="$_p"
fi
unset _p
SELF="$(iamnexa_realpath "$0")"
CFG="$(env_opt STATE_DIR)"
if [ -n "$CFG" ] && [ -d "$CFG" ]; then
    _c=$(cd -P "$CFG" 2>/dev/null && pwd -P) && CFG="$_c"
fi
unset _c
[ -n "$CFG" ] || CFG="$PREFIX/.config/$APP"
LOG="$CFG/logs/$APP.log"
IAMNEXA_LOCK_DIR="$CFG/lock"
mkdir -p "$CFG/run" "$CFG/logs" 2>/dev/null || true

# Variáveis gravadas pelo instalador (onde o app está, qual Node usar).
APP_DIR_FROM_ENV=0
if [ -r "$CFG/env" ]; then
    # shellcheck source=/dev/null
    . "$CFG/env"
    [ -n "${APP_DIR:-}" ] && APP_DIR_FROM_ENV=1
fi
TOOLS_DIR="$(env_opt TOOLS_DIR)"
[ -n "$TOOLS_DIR" ] || TOOLS_DIR="$PREFIX/tools"
BIN_DIR="$(env_opt BIN_DIR)"
[ -n "$BIN_DIR" ] || BIN_DIR="$PREFIX/.local/bin"
BIN_LINK="$BIN_DIR/$APP"
if [ -n "$(env_opt APP_DIR)" ]; then
    APP_DIR="$(env_opt APP_DIR)"
elif [ "$APP_DIR_FROM_ENV" = 0 ]; then
    APP_DIR="$TOOLS_DIR/$APP"
fi
NODE="${NODE:-node}"
NODE_BASENAME=${NODE##*/}
# REF = branch de onde o CLI lê VERSION/install.sh (testes apontam para outra branch).
REF="$(env_opt REF)"
[ -n "$REF" ] || REF="main"
RAW_BASE="$(env_opt RAW_BASE)"
[ -n "$RAW_BASE" ] || RAW_BASE="https://raw.githubusercontent.com/$APP_REPO/$REF"
# Em sandbox (PREFIX ≠ HOME) o serviço ganha sufixo: os testes nunca tocam uma instalação real.
if [ "$PREFIX" = "$HOME" ]; then
    SERVICE_ID="$APP_SERVICE"
else
    SERVICE_ID="$APP_SERVICE.sb$(printf '%s' "$PREFIX" | cksum | cut -d' ' -f1)"
fi

# ============================================================ instâncias (compartilhado)
# CLI_SELF = caminho do CLI usado para subir processos (o instalador aponta para o
# bin/$APP recém-instalado; o CLI, para si mesmo). die/warn são definidos pelo script de entrada.

# "Nosso" = processo cujo EXECUTÁVEL é o Node gravado no env E cuja linha de comando termina em
# <APP_DIR>/server.mjs (ou é um `node server.mjs` disparado de dentro da pasta do app). Um
# grep/tail/editor que cite o caminho não conta (o executável não é o Node) — lição do
# pinokiocontrol: substring sozinha já derrubou processos alheios no stop.
is_our_pid() {
    local pid="$1" exe args
    iamnexa_gone "$pid" && return 1
    exe=$(iamnexa_exe "$pid")
    [ "${exe##*/}" = "$NODE_BASENAME" ] || return 1
    args=$(iamnexa_args "$pid")
    case "$args" in
        *"$APP_DIR/server.mjs") return 0 ;;
        *" server.mjs" | server.mjs)
            if [ "$(iamnexa_cwd "$pid")" = "$APP_DIR" ]; then return 0; fi
            ;;
    esac
    return 1
}

our_instances() {   # linhas "pid porta" (porta "?" quando não dá para saber)
    local f pid port found="" have=" " scan pid2
    for f in "$CFG"/run/*.pid; do
        [ -e "$f" ] || continue
        pid=$(tr -d '[:space:]' 2>/dev/null < "$f") || pid=""
        port=${f##*/}
        port=${port%.pid}
        if [ -n "$pid" ] && is_our_pid "$pid"; then
            found="${found}${pid} ${port}"$'\n'
            have="$have$pid "
        else
            rm -f "$f" 2>/dev/null || true
        fi
    done
    # Varredura de segurança: instâncias iniciadas fora do CLI (ex.: `node server.mjs` na mão).
    # Candidatos = quem tem "server.mjs" no fim da linha de comando; is_our_pid decide.
    scan=$(ps -ax -o pid=,args= 2>/dev/null | awk '/server\.mjs[[:space:]]*$/ { print $1 }') || scan=""
    for pid2 in $scan; do
        case "$have" in *" $pid2 "*) continue ;; esac
        if is_our_pid "$pid2"; then
            found="${found}${pid2} $(iamnexa_pid_port "$pid2")"$'\n'
            have="$have$pid2 "
        fi
    done
    printf '%s' "$found" | grep -E '^[0-9]+ [0-9?]+$' || true
    return 0
}

pid_on_port() {   # $1=porta → pid da NOSSA instância nessa porta (vazio se nenhuma)
    local pid port
    while read -r pid port; do
        [ "$port" = "$1" ] && { printf '%s' "$pid"; return 0; }
    done <<< "$(our_instances)"
    return 0
}

stop_instance() {   # $1=pid $2=porta → rc 0 quando o processo morreu
    iamnexa_kill "$1" || return 1
    [ "$2" = "?" ] || rm -f "$CFG/run/$2.pid" 2>/dev/null || true
    return 0
}

foreign_on_port() {   # $1=porta → pids que NÃO são nossos e escutam nela (um por linha)
    local pid
    iamnexa_port_pids "$1" | while read -r pid; do
        [ -n "$pid" ] || continue
        is_our_pid "$pid" || printf '%s\n' "$pid"
    done
}

describe_pid() {   # $1=pid → "nome (pid N, dono U): comando"
    local u e a
    u=$(iamnexa_user "$1")
    e=$(iamnexa_exe "$1")
    a=$(iamnexa_args "$1")
    printf '%s (pid %s, %s %s): %s' "${e##*/}" "$1" "$(tr_ "dono" "owner")" "${u:-?}" "${a:-?}"
}

wait_no_instances() {   # $1=timeout(s)
    local i=0
    while [ "$i" -lt $((${1:-15} * 4)) ]; do
        [ -z "$(our_instances)" ] && return 0
        sleep 0.25
        i=$((i + 1))
    done
    return 1
}

start_plain() {   # $1=porta → processo avulso (sem supervisor), devolvido por um "ceifador" silencioso
    local port="$1" launcher="nohup"
    command -v setsid >/dev/null 2>&1 && launcher="setsid nohup"
    # O ceifador (subshell em background) espera o servidor para recolhê-lo quando ele morrer —
    # sem processo zumbi onde o PID 1 não é um init (containers). Ele troca os três descritores
    # por `exec` (cópia definitiva, sem o fd alto que o bash guarda ao redirecionar uma FUNÇÃO):
    # por isso esta função é silenciosa e nunca é chamada com `> arquivo` — um filho que herde
    # o stdout de quem chamou segura um pipe para sempre (`focusroom start | tee log` travava).
    (
        exec > /dev/null 2>&1 < /dev/null
        cd "$APP_DIR" 2>/dev/null || exit 0
        # shellcheck disable=SC2086
        PORT="$port" HOST="$APP_HOST" $launcher "$CLI_SELF" _run "$port" >> "$LOG" 2>&1 < /dev/null &
        wait
    ) &
    sleep 0.4
    pid_on_port "$port" > /dev/null 2>&1 || true
    return 0
}

install_health() {   # rc 0 = arquivos essenciais + Node utilizável; senão imprime o que falta
    local f v missing=""
    for f in index.html server.mjs package.json js/main.js "bin/$APP" VERSION; do
        [ -s "$APP_DIR/$f" ] || missing="$missing $f"
    done
    if ! { command -v "$NODE" >/dev/null 2>&1 || [ -x "$NODE" ]; }; then
        missing="$missing node($NODE)"
    elif ! v=$("$NODE" -e 'process.stdout.write(process.versions.node)' 2>/dev/null) || ! iamnexa_ver_ge "$v" "$APP_NODE_MIN"; then
        missing="$missing node>=v$APP_NODE_MIN($NODE)"
    fi
    if [ -n "$missing" ]; then printf '%s' "$missing"; return 1; fi
    return 0
}

# ============================================================ persistência
# launchd (macOS) · systemd --user (Linux) · cron @reboot (Linux sem systemd).
# Toda mudança limpa TODOS os backends antes de registrar no escolhido — o backend
# disponível pode mudar entre duas execuções (ex.: systemd ausente numa sessão SSH).

launchd_domain() { printf 'gui/%s' "$(id -u)"; }
launchd_plist() { printf '%s/Library/LaunchAgents/%s.plist' "$PREFIX" "$SERVICE_ID"; }
launchd_loaded() { launchctl print "$(launchd_domain)/$SERVICE_ID" >/dev/null 2>&1; }
launchd_pid() {
    launchctl print "$(launchd_domain)/$SERVICE_ID" 2>/dev/null | sed -n 's/^[[:space:]]*pid = \([0-9]*\)$/\1/p' | sed -n '1p' || true
}

launchd_write() {   # $1=porta
    local port="$1" pl tmp log eself edir ehost elang eroot ecfg
    pl="$(launchd_plist)"
    tmp="$pl.tmp.$$"
    log="$CFG/logs/$APP.log"
    mkdir -p "$(dirname "$pl")" 2>/dev/null || return 1
    eself=$(printf '%s' "$CLI_SELF" | iamnexa_xml_escape)
    edir=$(printf '%s' "$APP_DIR" | iamnexa_xml_escape)
    ehost=$(printf '%s' "$APP_HOST" | iamnexa_xml_escape)
    elang=$(printf '%s' "${LANG:-en_US.UTF-8}" | iamnexa_xml_escape)
    # O launchd NÃO herda o ambiente do shell: os caminhos efetivos (sandbox, pastas
    # customizadas) vão no plist para o _run resolver exatamente os mesmos do CLI.
    eroot=$(printf '%s' "$PREFIX" | iamnexa_xml_escape)
    ecfg=$(printf '%s' "$CFG" | iamnexa_xml_escape)
    cat > "$tmp" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$SERVICE_ID</string>
    <key>ProgramArguments</key>
    <array>
        <string>$eself</string>
        <string>_run</string>
        <string>$port</string>
    </array>
    <key>WorkingDirectory</key>
    <string>$edir</string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PATH</key>
        <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
        <key>HOST</key>
        <string>$ehost</string>
        <key>LANG</key>
        <string>$elang</string>
        <key>${APP_UC}_INSTALL_ROOT</key>
        <string>$eroot</string>
        <key>${APP_UC}_STATE_DIR</key>
        <string>$ecfg</string>
    </dict>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>ThrottleInterval</key>
    <integer>5</integer>
    <key>StandardOutPath</key>
    <string>$(printf '%s' "$log" | iamnexa_xml_escape)</string>
    <key>StandardErrorPath</key>
    <string>$(printf '%s' "$log" | iamnexa_xml_escape)</string>
    <key>ProcessType</key>
    <string>Background</string>
</dict>
</plist>
EOF
    if command -v plutil >/dev/null 2>&1; then
        plutil -lint "$tmp" >/dev/null 2>&1 || { rm -f "$tmp"; return 1; }
    fi
    chmod 644 "$tmp" 2>/dev/null || true
    mv -f "$tmp" "$pl"
}

launchd_load() {
    local i
    for i in 1 2 3 4; do
        if launchctl bootstrap "$(launchd_domain)" "$(launchd_plist)" 2>/dev/null; then return 0; fi
        launchd_loaded && return 0
        launchctl enable "$(launchd_domain)/$SERVICE_ID" 2>/dev/null || true
        # bootout → bootstrap imediato do mesmo serviço falha com "Input/output error" no macOS: esperar e repetir.
        sleep "$i"
    done
    launchctl load -w "$(launchd_plist)" 2>/dev/null || return 1
    return 0
}

launchd_unload() {
    launchctl bootout "$(launchd_domain)/$SERVICE_ID" 2>/dev/null || launchctl unload -w "$(launchd_plist)" 2>/dev/null || true
    return 0
}

systemd_unit() { printf '%s/.config/systemd/user/%s.service' "$PREFIX" "$SERVICE_ID"; }
systemd_unit_real() { printf '%s/.config/systemd/user/%s.service' "$HOME" "$SERVICE_ID"; }

systemd_available() {
    command -v systemctl >/dev/null 2>&1 || return 1
    if ! systemctl --user show-environment >/dev/null 2>&1; then
        # sessão SSH sem pam_systemd: sem XDG_RUNTIME_DIR o bus do usuário não é encontrado
        if [ -z "${XDG_RUNTIME_DIR:-}" ] && [ -d "/run/user/$(id -u)" ]; then
            XDG_RUNTIME_DIR="/run/user/$(id -u)"
            export XDG_RUNTIME_DIR
        fi
        systemctl --user show-environment >/dev/null 2>&1 || return 1
    fi
    return 0
}

systemd_active() {
    command -v systemctl >/dev/null 2>&1 && systemctl --user is-active --quiet "$SERVICE_ID.service" 2>/dev/null
}

systemd_main_pid() {
    systemctl --user show -p MainPID --value "$SERVICE_ID.service" 2>/dev/null || true
}

systemd_write() {   # $1=porta
    local port="$1" unit
    port="$1"
    unit="$(systemd_unit)"
    mkdir -p "$(dirname "$unit")" 2>/dev/null || return 1
    cat > "$unit.tmp.$$" <<EOF
[Unit]
Description=$APP_TITLE ($APP) — iamnexa
After=network.target

[Service]
Type=simple
ExecStart=$CLI_SELF _run $port
WorkingDirectory=$APP_DIR
Environment=HOST=$APP_HOST
# o systemd não herda o ambiente do shell: caminhos efetivos explícitos (sandbox/pastas customizadas)
Environment="${APP_UC}_INSTALL_ROOT=$PREFIX"
Environment="${APP_UC}_STATE_DIR=$CFG"
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
EOF
    mv -f "$unit.tmp.$$" "$unit"
}

systemd_enable() {   # $1=porta $2=subir-agora(1|0)
    if [ "$(systemd_unit)" != "$(systemd_unit_real)" ] && [ ! -e "$(systemd_unit_real)" ]; then
        # unidade fora do caminho padrão (sandbox): registra o link para o gerenciador enxergar
        systemctl --user link "$(systemd_unit)" >/dev/null 2>&1 || true
    fi
    systemctl --user daemon-reload || return 1
    if [ "$2" = 1 ]; then
        systemctl --user enable --now "$SERVICE_ID.service" >/dev/null 2>&1 || systemctl --user restart "$SERVICE_ID.service" || return 1
    else
        systemctl --user enable "$SERVICE_ID.service" >/dev/null 2>&1 || return 1
    fi
    if command -v loginctl >/dev/null 2>&1 && ! loginctl show-user "$(id -un)" -p Linger 2>/dev/null | grep -qx 'Linger=yes'; then
        if ! loginctl enable-linger "$(id -un)" >/dev/null 2>&1; then
            warn "$(tr_ "linger do systemd não habilitado: o app sobe no login, não no boot" "systemd linger not enabled: the app starts at login, not at boot")"
        fi
    fi
    return 0
}

systemd_disable() {
    command -v systemctl >/dev/null 2>&1 || return 0
    systemctl --user disable --now "$SERVICE_ID.service" >/dev/null 2>&1 || systemctl --user stop "$SERVICE_ID.service" >/dev/null 2>&1 || true
    rm -f "$(systemd_unit)" "$(systemd_unit_real)" 2>/dev/null || true
    systemctl --user daemon-reload >/dev/null 2>&1 || true
    return 0
}

cron_marker() { printf 'iamnexa:%s' "$SERVICE_ID"; }
cron_entry() {   # $1=porta — leva os caminhos efetivos: o cron não herda o ambiente do shell
    printf "@reboot sleep 20 && %s=%s %s=%s %s _boot %s >>%s/logs/boot.log 2>&1 # %s" \
        "${APP_UC}_INSTALL_ROOT" "$(iamnexa_sh_quote "$PREFIX")" "${APP_UC}_STATE_DIR" "$(iamnexa_sh_quote "$CFG")" \
        "$(iamnexa_sh_quote "$CLI_SELF")" "$1" "$CFG" "$(cron_marker)"
}
cron_has() {
    crontab -l 2>/dev/null | grep -qF "$(cron_marker)"
}
cron_sync() {   # $1=porta ("": remove a nossa linha, preservando as demais)
    local cur=""
    cur=$(crontab -l 2>/dev/null | grep -vF "$(cron_marker)") || true
    if [ -n "$1" ]; then
        cur="$cur"$'\n'"$(cron_entry "$1")"
    fi
    printf '%s\n' "$cur" | sed '/^[[:space:]]*$/d' | crontab - 2>/dev/null
}

persist_backend() {
    case "$(iamnexa_os)" in
        darwin) printf 'launchd\n' ;;
        linux)
            if systemd_available; then printf 'systemd\n'
            elif command -v crontab >/dev/null 2>&1 && command -v pgrep >/dev/null 2>&1 && { pgrep -x cron >/dev/null 2>&1 || pgrep -x crond >/dev/null 2>&1; }; then printf 'cron\n'
            else printf 'none\n'
            fi ;;
        *) printf 'none\n' ;;
    esac
}

persist_desired() {   # on | off (o que o usuário pediu)
    local v
    v=$(tr -d '[:space:]' 2>/dev/null < "$CFG/persist") || v=""
    case "$v" in on) printf 'on\n' ;; *) printf 'off\n' ;; esac
}

persist_installed() {   # rc 0 = há registro de autostart em qualquer backend
    if [ -f "$(launchd_plist)" ] || launchd_loaded; then return 0; fi
    if [ -f "$(systemd_unit)" ] || [ -f "$(systemd_unit_real)" ]; then return 0; fi
    if command -v crontab >/dev/null 2>&1 && cron_has; then return 0; fi
    return 1
}

managed_loaded() {   # rc 0 = há um supervisor (launchd/systemd) ativo agora
    case "$(iamnexa_os)" in
        darwin) launchd_loaded ;;
        linux) systemd_active ;;
        *) return 1 ;;
    esac
}

is_managed_pid() {   # $1=pid → é o processo que o supervisor está mantendo
    case "$(iamnexa_os)" in
        darwin) launchd_loaded && [ "$(launchd_pid)" = "$1" ] ;;
        linux) [ "$(systemd_main_pid)" = "$1" ] ;;
        *) return 1 ;;
    esac
}

persist_clean_all() {   # remove o registro de TODOS os backends (e para a instância supervisionada)
    if [ "$(iamnexa_os)" = darwin ]; then launchd_unload; fi
    rm -f "$(launchd_plist)" 2>/dev/null || true
    if [ "$(iamnexa_os)" = linux ]; then systemd_disable; fi
    if command -v crontab >/dev/null 2>&1 && cron_has; then cron_sync ""; fi
    return 0
}

persist_enable() {   # $1=porta $2=registrar-e-subir-agora(1) | só registrar para o próximo boot (0)
    local port="$1" now="${2:-1}" backend
    backend=$(persist_backend)
    if [ "$backend" = none ]; then
        die "$(tr_ "persistência indisponível neste sistema (sem launchd, systemd de usuário ou cron)" "persistence unavailable on this system (no launchd, user systemd or cron)")"
    fi
    persist_clean_all
    printf 'on\n' > "$CFG/persist"
    printf '%s\n' "$port" > "$CFG/port"
    case "$backend" in
        launchd)
            if ! launchd_write "$port"; then persist_disable; die "$(tr_ "não consegui gravar o LaunchAgent" "could not write the LaunchAgent")"; fi
            if [ "$now" = 1 ] && ! launchd_load; then
                persist_disable   # nunca deixa um serviço em laço de crash
                die "$(tr_ "não consegui carregar o LaunchAgent (launchctl)" "could not load the LaunchAgent (launchctl)")"
            fi
            ;;
        systemd)
            if ! systemd_write "$port"; then persist_disable; die "$(tr_ "não consegui gravar a unidade systemd" "could not write the systemd unit")"; fi
            if ! systemd_enable "$port" "$now"; then persist_disable; die "$(tr_ "não consegui habilitar a unidade systemd" "could not enable the systemd unit")"; fi
            ;;
        cron)
            if [ "$now" = 1 ]; then start_plain "$port"; fi
            cron_sync "$port"
            cron_has || die "$(tr_ "a linha @reboot não foi gravada no crontab" "the @reboot line was not saved to crontab")"
            ;;
    esac
    return 0
}

persist_disable() {
    persist_clean_all
    printf 'off\n' > "$CFG/persist"
    return 0
}

persist_label() {   # ON (backend) · OFF · * = divergente (registro ≠ pedido)
    local backend
    backend=$(persist_backend)
    if persist_installed; then
        if [ "$(persist_desired)" = on ]; then printf 'ON (%s)' "$backend"; else printf 'ON* (%s)' "$backend"; fi
    else
        if [ "$(persist_desired)" = on ]; then printf 'OFF*'; else printf 'OFF'; fi
    fi
}

# ============================================================ instalador
# Mensagens em pt-BR (padrão da casa); o CLI gerado responde no idioma do sistema.
CLI_SELF="$APP_DIR/bin/$APP"
CLI_LANG=pt
SKIP_RESTART="$(env_opt SKIP_RESTART)"
SOURCE_DIR="$(env_opt SOURCE_DIR)"
TARBALL_URL="$(env_opt TARBALL_URL)"
[ -n "$TARBALL_URL" ] || TARBALL_URL="https://github.com/$APP_REPO/archive/refs/heads/$REF.tar.gz"
REQUIRED="index.html server.mjs package.json js/main.js bin/$APP VERSION"
SRC="" NEW="" DL_DIR="" LOCAL_V="" REMOTE_V="" PIN=""
WAS_RUNNING_PORT="" WAS_PERSIST="off"
WARN_ITEMS="" HEALED_ITEMS="" ACTION=""
PATH_NOTE="já no PATH"

info() { echo "[INFO]  $*"; }
ok() { echo "[OK]    $*"; }
warn() {
    echo "[AVISO] $*"
    WARN_ITEMS="${WARN_ITEMS:+$WARN_ITEMS; }$*"
}
healed() {
    echo "[HEAL]  $*"
    HEALED_ITEMS="${HEALED_ITEMS:+$HEALED_ITEMS; }$*"
}
skip() { echo "[SKIP]  $*"; }
die() {
    REPORTED=1
    echo "[ERRO]  $*" >&2
    exit 1
}
REPORTED=0   # die()/verdict() marcam que o resultado já foi explicado

cleanup() {
    local rc=$?
    if [ -n "$DL_DIR" ] && [ -d "$DL_DIR" ]; then rm -rf "$DL_DIR"; fi
    if [ -n "$NEW" ] && [ -d "$NEW" ]; then rm -rf "$NEW"; fi
    iamnexa_lock_release
    # Saiu com erro sem ninguém explicar? (um comando que escapou do set -e) — nunca em silêncio.
    if [ "$rc" != 0 ] && [ "$REPORTED" = 0 ]; then
        echo "[ERRO]  falha interna no instalador (rc=$rc) — nada mais foi alterado; rode de novo e, se persistir, abra uma issue" >&2
    fi
    return 0
}
trap cleanup EXIT

abs_path() {
    local d
    if d=$(cd -P "$(dirname -- "$1")" 2>/dev/null && pwd -P); then
        printf '%s/%s' "$d" "$(basename -- "$1")"
    else
        printf '%s' "$1"
    fi
}

preflight() {
    local c
    case "$(iamnexa_os)" in
        darwin | linux) ;;
        *) die "sistema não suportado: $(uname -s) (o $APP roda em macOS e Linux)" ;;
    esac
    if [ -z "${HOME:-}" ] || [ ! -d "${HOME}" ]; then die "HOME indefinido — rode num shell de usuário normal"; fi
    if [ "$(id -u)" = 0 ] && [ -z "$(env_opt INSTALL_ROOT)" ]; then
        die "não use sudo: o $APP é instalado na sua pasta pessoal (~/tools). Rode sem sudo."
    fi
    for c in curl tar gzip ps; do
        command -v "$c" >/dev/null 2>&1 || die "$c não encontrado — instale e tente de novo"
    done
    if ! command -v lsof >/dev/null 2>&1 && [ "$(iamnexa_os)" = darwin ]; then
        die "lsof não encontrado (ferramenta padrão do macOS) — o CLI precisa dele para inspecionar portas"
    fi
}

# ---------------------------------------------------------------- Node
# O app precisa de Node >= APP_NODE_MIN. Usa o do sistema (PATH, Homebrew, nvm, volta,
# fnm, mise, asdf, nodenv…) validado em ambiente limpo — shim de gerenciador de versão
# não conta. Sem nenhum, baixa o Node OFICIAL (sha256 conferido com o SHASUMS256.txt da
# nodejs.org) dentro da pasta do app: nada é instalado no sistema.
node_ok() {   # $1=caminho → rc 0 se executa sem depender do ambiente e é >= APP_NODE_MIN
    local v
    [ -n "$1" ] && [ -x "$1" ] || return 1
    v=$(env -i "$1" -e 'process.stdout.write(process.versions.node)' 2>/dev/null) || return 1
    iamnexa_ver_ge "$v" "$APP_NODE_MIN"
}

node_candidates() {
    local d c
    command -v node 2>/dev/null || true
    for c in /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node /snap/bin/node \
        /home/linuxbrew/.linuxbrew/bin/node "$HOME/.linuxbrew/bin/node" \
        "$HOME/.volta/bin/node" "$HOME/.local/bin/node"; do
        [ -n "$c" ] && printf '%s\n' "$c"
    done
    for d in "$HOME"/.nvm/versions/node/v*/bin/node \
        "$HOME"/.local/share/fnm/node-versions/*/installation/bin/node \
        "$HOME"/.local/share/fnm/aliases/default/bin/node \
        "$HOME"/.local/share/mise/installs/node/*/bin/node \
        "$HOME"/.asdf/installs/nodejs/*/bin/node \
        "$HOME"/.nodenv/versions/*/bin/node \
        "$HOME"/.local/share/pnpm/nodejs/*/bin/node; do
        [ -e "$d" ] && printf '%s\n' "$d"
    done
    return 0
}

latest_node_lts() {   # primeira LTS do índice oficial (mais nova primeiro); pin de segurança se a rede falhar
    local v
    v=$(curl -m 20 -fsSL https://nodejs.org/dist/index.json 2>/dev/null | awk '
        /"version":"v/ { gsub(/[",]/, ""); sub(/^version:/, ""); sub(/^v/, ""); v = $0; next }
        /"lts":false/ { next }
        /"lts":"/ { print v; exit }') || v=""
    printf '%s' "${v:-24.13.1}"
}

bundled_node() {   # usa/reusa o Node portátil do app, baixando se preciso
    local arch plat ver url sums want have g cache pkg
    plat=$(iamnexa_os)
    arch=$(iamnexa_arch)
    if [ "$plat" = linux ]; then
        g=$(getconf GNU_LIBC_VERSION 2>/dev/null | awk '{print $2}')
        [ -n "$g" ] || g=$(ldd --version 2>/dev/null | head -1 | grep -oE '[0-9]+\.[0-9]+$' || true)
        if [ -n "$g" ] && ! iamnexa_ver_ge "$g" 2.28; then
            die "glibc $g é anterior a 2.28: o Node oficial não roda neste Linux. Instale Node >= v$APP_NODE_MIN pelo gerenciador de pacotes (ou nvm) e rode de novo."
        fi
    fi
    if [ -x "$APP_DIR/runtime/bin/node" ] && node_ok "$APP_DIR/runtime/bin/node"; then
        NODE="$APP_DIR/runtime/bin/node"
        NODE_SOURCE="portátil v$(env -i "$NODE" -e 'process.stdout.write(process.versions.node)')"
        return 0
    fi
    [ -n "$arch" ] || die "arquitetura não suportada para o Node portável: $(uname -m)"
    ver=$(latest_node_lts)
    url="https://nodejs.org/dist/v$ver/node-v$ver-$plat-$arch.tar.gz"
    info "Node >= v$APP_NODE_MIN não encontrado — baixando o Node oficial v$ver (portátil, só para o $APP)…"
    sums=$(curl -m 30 -fsSL "https://nodejs.org/dist/v$ver/SHASUMS256.txt" 2>/dev/null) || die "não consegui ler o SHASUMS256.txt do Node v$ver (rede?)"
    want=$(printf '%s\n' "$sums" | awk -v f="node-v$ver-$plat-$arch.tar.gz" '$2 == f { print $1 }')
    [ -n "$want" ] || die "o pacote node-v$ver-$plat-$arch não consta no SHASUMS256.txt"
    if [ ! -d "$DL_DIR" ]; then DL_DIR=$(mktemp -d "${TMPDIR:-/tmp}/$APP.XXXXXX") || die "mktemp falhou"; fi
    # O pacote fica em cache: uma retentativa (ou um runtime apagado) não baixa 50 MB de novo.
    cache="$PREFIX/.cache/$APP"
    pkg="node-v$ver-$plat-$arch.tar.gz"
    if [ -s "$cache/$pkg" ] && [ "$(iamnexa_sha256 "$cache/$pkg")" = "$want" ]; then
        info "Node v$ver: reaproveitando o pacote em cache ($cache/$pkg)"
        cp "$cache/$pkg" "$DL_DIR/node.tar.gz" || die "não consegui copiar o pacote em cache"
    else
        curl -m 900 -fL --output "$DL_DIR/node.tar.gz" "$url" 1>&2 || die "download do Node falhou: $url"
        have=$(iamnexa_sha256 "$DL_DIR/node.tar.gz")
        [ -n "$have" ] && [ "$have" = "$want" ] || die "sha256 do Node NÃO confere (esperado $want, recebido ${have:-vazio})"
        mkdir -p "$cache" && cp "$DL_DIR/node.tar.gz" "$cache/$pkg" 2>/dev/null || true
    fi
    if ! { mkdir -p "$DL_DIR/node" "$APP_DIR/runtime/bin" && tar -xzf "$DL_DIR/node.tar.gz" -C "$DL_DIR/node" --strip-components=1 && cp "$DL_DIR/node/bin/node" "$APP_DIR/runtime/bin/node" && chmod 755 "$APP_DIR/runtime/bin/node"; }; then
        die "não consegui gravar o Node portátil em $APP_DIR/runtime"
    fi
    if ! node_ok "$APP_DIR/runtime/bin/node"; then
        rm -rf "$APP_DIR/runtime"
        die "o Node oficial não executa neste sistema ($(uname -s) $(uname -r) $(uname -m)) — instale Node >= v$APP_NODE_MIN (nvm/Homebrew) e rode de novo."
    fi
    NODE="$APP_DIR/runtime/bin/node"
    NODE_SOURCE="portátil v$(env -i "$NODE" -e 'process.stdout.write(process.versions.node)')"
}

resolve_node() {
    local c v best="" bestv="" forced
    NODE="" NODE_SOURCE=""
    forced="$(env_opt NODE)"
    if [ -n "$forced" ]; then
        node_ok "$forced" || die "o Node indicado em ${APP_UC}_NODE não executa ou é anterior a v$APP_NODE_MIN: $forced"
        NODE="$(abs_path "$forced")"
        NODE_SOURCE="sistema v$(env -i "$NODE" -e 'process.stdout.write(process.versions.node)')"
        return 0
    fi
    if [ "$(env_opt FORCE_BUNDLED)" != 1 ]; then
        # o Node do PATH é o que o usuário considera "seu Node": vale se servir; senão, a
        # maior versão entre os conhecidos (Homebrew, nvm, volta, fnm, mise, asdf, nodenv)
        c=$(command -v node 2>/dev/null) || c=""
        if node_ok "$c"; then
            best="$c"
            bestv=$(env -i "$c" -e 'process.stdout.write(process.versions.node)') || bestv=""
        else
            while read -r c; do
                [ -n "$c" ] || continue
                if node_ok "$c"; then
                    v=$(env -i "$c" -e 'process.stdout.write(process.versions.node)')
                    if [ -z "$best" ] || iamnexa_ver_ge "$v" "$bestv"; then best="$c"; bestv="$v"; fi
                fi
            done <<< "$(node_candidates)"
        fi
    fi
    if [ -n "$best" ]; then
        NODE="$(abs_path "$best")"
        NODE_SOURCE="sistema v$bestv"
        return 0
    fi
    bundled_node
}

# ---------------------------------------------------------------- versões
# Formo da casa: YYMMDD<letra>-pub<N> (ex.: 261224b-pub2). Compara data, letra e pub.
rev_key() {
    local v="$1" d l p
    d=$(printf '%s' "$v" | sed -E 's/^([0-9]+).*/\1/')
    l=$(printf '%s' "$v" | sed -E 's/^[0-9]+([a-zA-Z]*).*/\1/')
    p=$(printf '%s' "$v" | sed -nE 's/.*-pub([0-9]+)$/\1/p')
    [ -n "$d" ] || d=0
    l=$(printf '%02d' "$(( $(printf '%d' "'$(printf '%s' "${l:-a}" | cut -c1)") - 96 ))")
    p=$(printf '%03d' "${p:-0}")
    printf '%s %s %s' "$d" "$l" "$p"
}
rev_ge() {   # rc 0 se $1 >= $2
    local a b
    a=$(rev_key "$1")
    b=$(rev_key "$2")
    [ "$a" \> "$b" ] || [ "$a" = "$b" ]
}

resolve_remote() {
    PIN="$(env_opt VERSION)"
    if [ -n "$PIN" ]; then
        REMOTE_V="$PIN"
        info "versão fixada por ${APP_UC}_VERSION: $PIN"
        return 0
    fi
    REMOTE_V=$(curl -m 20 -fsSL "$RAW_BASE/VERSION" 2>/dev/null | tr -d '[:space:]') || REMOTE_V=""
    [ -n "$REMOTE_V" ] || die "não consegui ler a versão remota ($RAW_BASE/VERSION) — sem rede?"
}

detect_state() {   # o que está rodando AGORA (para reiniciar depois de trocar arquivos)
    local instances
    instances=$(our_instances)
    WAS_RUNNING_PORT=$(printf '%s\n' "$instances" | head -1 | awk '{print $2}')
    if persist_installed; then WAS_PERSIST=on; fi
}

decide() {
    LOCAL_V=""
    if [ -s "$APP_DIR/VERSION" ]; then LOCAL_V=$(tr -d '[:space:]' < "$APP_DIR/VERSION") || LOCAL_V=""; fi
    if [ -z "$LOCAL_V" ] || [ ! -d "$APP_DIR" ]; then
        ACTION=INSTALL
    elif ! install_health; then
        ACTION=REINSTALL
        healed "instalação com arquivos faltando será reposta"
    elif [ "$LOCAL_V" != "$REMOTE_V" ]; then
        if rev_ge "$REMOTE_V" "$LOCAL_V"; then ACTION=UPGRADE; else ACTION=ROLLBACK; fi
    else
        ACTION=SKIP
    fi
    info "ação: $ACTION (instalada: ${LOCAL_V:-nenhuma} · remota: $REMOTE_V)"
}

# ---------------------------------------------------------------- download
verify_sums() {
    [ -f "$SRC/SHA256SUMS" ] || return 0
    local sum file bad=0
    while read -r sum file; do
        [ -n "$sum" ] || continue
        file=${file#\*}
        if [ ! -f "$SRC/$file" ]; then
            warn "SHA256SUMS cita arquivo ausente no pacote: $file"
            bad=1
            continue
        fi
        if [ "$(iamnexa_sha256 "$SRC/$file")" != "$sum" ]; then
            warn "checksum não confere: $file"
            bad=1
        fi
    done < "$SRC/SHA256SUMS"
    [ "$bad" = 0 ] || die "integridade do pacote comprometida (SHA256SUMS) — nada instalado"
}

fetch_source() {
    local top v
    if [ -n "$SOURCE_DIR" ]; then
        SRC="$(iamnexa_realpath "$SOURCE_DIR")"
        [ -d "$SRC" ] || die "${APP_UC}_SOURCE_DIR não existe: $SOURCE_DIR"
        info "origem: checkout local $SRC"
    else
        DL_DIR=$(mktemp -d "${TMPDIR:-/tmp}/$APP.XXXXXX") || die "mktemp falhou"
        info "baixando $TARBALL_URL"
        curl -m 600 -fsSL --output "$DL_DIR/app.tar.gz" "$TARBALL_URL" || die "download falou: $TARBALL_URL"
        mkdir -p "$DL_DIR/x"
        tar -xzf "$DL_DIR/app.tar.gz" -C "$DL_DIR/x" || die "extração falhou (pacote corrompido?)"
        # shellcheck disable=SC2046  # de propósito: pega o primeiro diretório do pacote
        set -- $(find "$DL_DIR/x" -mindepth 1 -maxdepth 1 -type d)
        [ -n "${1:-}" ] || die "pacote vazio"
        top="$1"
        SRC="$top"
    fi
    v=$(tr -d '[:space:]' 2>/dev/null < "$SRC/VERSION") || v=""
    if [ -z "$PIN" ] && [ "$v" != "$REMOTE_V" ]; then
        die "o repositório mudou durante o download (VERSION=$REMOTE_V, pacote=${v:-?}) — rode de novo"
    fi
    verify_sums
    local f
    for f in $REQUIRED; do
        [ -s "$SRC/$f" ] || die "pacote incompleto: falta $f"
    done
}

stage_and_swap() {
    local old f
    NEW="$TOOLS_DIR/.$APP.new.$$"
    mkdir -p "$NEW" || die "não consegui criar $NEW"
    # instala só o que o app precisa (sem .git, testes e capturas)
    # GNU tar sai com 1 quando um arquivo muda durante a leitura (aviso comum em mounts de rede/
    # virtiofs) — tolerado; os arquivos essenciais são conferidos logo abaixo. rc >= 2 é erro real.
    trc=0
    tar -C "$SRC" --exclude .git --exclude screenshots --exclude tests --exclude node_modules --exclude .DS_Store -cf - . | tar -C "$NEW" -xf - || trc=$?
    if [ "$trc" -ge 2 ]; then die "cópia dos arquivos falhou (tar rc=$trc)"; fi
    for f in $REQUIRED; do
        [ -s "$NEW/$f" ] || die "instalação incompleta: falta $f"
    done
    if [ -d "$APP_DIR/runtime" ]; then
        mkdir -p "$NEW/runtime" && mv "$APP_DIR/runtime/bin" "$NEW/runtime/bin" 2>/dev/null || true
    fi
    old="$TOOLS_DIR/.$APP.old.$$"
    if [ -d "$APP_DIR" ]; then
        mv "$APP_DIR" "$old" || die "não consegui afastar a instalação anterior em $APP_DIR"
    fi
    if ! mv "$NEW" "$APP_DIR"; then
        if [ -d "$old" ]; then mv "$old" "$APP_DIR"; fi
        die "não consegui instalar em $APP_DIR"
    fi
    NEW=""
    rm -rf "$old"
}


write_env() {
    {
        echo "# gerado pelo install.sh de $APP_REPO ($APP_VERSION) — não editar à mão"
        echo "APP_DIR=$(iamnexa_sh_quote "$APP_DIR")"
        echo "NODE=$(iamnexa_sh_quote "$NODE")"
        echo "NODE_SOURCE=$(iamnexa_sh_quote "$NODE_SOURCE")"
        echo "INSTALL_VERSION=$(iamnexa_sh_quote "$APP_VERSION")"
    } > "$CFG/env.tmp.$$"
    mv -f "$CFG/env.tmp.$$" "$CFG/env"
    if [ ! -f "$CFG/port" ]; then printf '%s\n' "$APP_DEFAULT_PORT" > "$CFG/port"; fi
}

# O CLI novo só substitui o anterior depois de validado: um CLI quebrado nunca fica no caminho.
install_cli() {
    local cli="$APP_DIR/bin/$APP" out
    [ -s "$cli" ] || die "CLI ausente no pacote: bin/$APP"
    chmod 755 "$cli"
    bash -n "$cli" || die "CLI inválido (bash -n) — o anterior, se havia, foi mantido"
    out=$("$cli" version 2>/dev/null) || out=""
    [ "$out" = "$APP_VERSION" ] || die "CLI não responde 'version' como esperado ('$out')"
    mkdir -p "$BIN_DIR" || die "não consegui criar $BIN_DIR"
    ln -sfn "$cli" "$BIN_LINK" || die "não consegui criar o atalho $BIN_LINK"
    ok "CLI: $BIN_LINK → $cli"
}

ensure_path() {   # ~/.local/bin no PATH do shell de login, uma vez só (guard de idempotência)
    local rc="" entry="$BIN_DIR"
    # shellcheck disable=SC2016  # '$HOME' é literal de propósito: a linha vai para o arquivo de shell do usuário
    if [ "$BIN_DIR" = "$HOME/.local/bin" ]; then entry='$HOME/.local/bin'; fi
    case ":$PATH:" in
        *":$BIN_DIR:"*) PATH_NOTE="já no PATH" ; return 0 ;;
    esac
    case "${SHELL:-}" in
        */zsh) rc="$PREFIX/.zprofile" ;;
        */bash) rc="$PREFIX/.bashrc" ;;
        *)
            if [ "$(iamnexa_os)" = darwin ]; then rc="$PREFIX/.zprofile"; else rc="$PREFIX/.bashrc"; fi
            ;;
    esac
    if grep -qs '\.local/bin' "$rc"; then
        PATH_NOTE="$rc já configura ~/.local/bin — abra um novo terminal"
        return 0
    fi
    if [ "$(env_opt NO_PATH)" = 1 ]; then
        PATH_NOTE="fora do PATH: adicione $BIN_DIR ao PATH do seu shell"
        return 0
    fi
    mkdir -p "$(dirname -- "$rc")" 2>/dev/null || { PATH_NOTE="não consegui criar $rc — adicione $BIN_DIR ao PATH"; warn "PATH: $PATH_NOTE"; return 0; }
    {
        echo ""
        echo "# $APP: CLI em ~/.local/bin (gerido pelo install.sh de $APP_REPO)"
        echo "case \":\$PATH:\" in *\":$entry:\"*) ;; *) export PATH=\"$entry:\$PATH\" ;; esac"
    } >> "$rc" || { PATH_NOTE="não consegui gravar $rc — adicione $BIN_DIR ao PATH"; warn "PATH: $PATH_NOTE"; return 0; }
    PATH_NOTE="$entry adicionado a $rc — abra um novo terminal (ou: export PATH=\"$entry:\$PATH\")"
    ok "PATH: $PATH_NOTE"
}

restart_if_needed() {
    local pflag=""
    if [ -z "$WAS_RUNNING_PORT" ]; then return 0; fi
    if [ "$WAS_RUNNING_PORT" = "?" ]; then
        warn "havia uma instância sem porta conhecida: ela NÃO foi reiniciada (use '$APP start')"
        return 0
    fi
    if [ "$SKIP_RESTART" = 1 ]; then
        warn "${APP_UC}_SKIP_RESTART=1: o build antigo segue no ar — rode '$APP stop && $APP start $WAS_RUNNING_PORT' quando puder"
        return 0
    fi
    if [ "$WAS_PERSIST" = on ]; then pflag="persist-on"; fi
    iamnexa_lock_release   # o CLI usa o mesmo lock de instância única
    info "reiniciando o $APP na porta $WAS_RUNNING_PORT (os arquivos foram trocados)…"
    # shellcheck disable=SC2086
    if "$APP_DIR/bin/$APP" stop && "$APP_DIR/bin/$APP" start "$WAS_RUNNING_PORT" $pflag; then
        ok "$APP reiniciado na porta $WAS_RUNNING_PORT"
    else
        warn "o $APP não voltou sozinho — rode: $APP start $WAS_RUNNING_PORT $pflag"
    fi
}

verdict() {
    echo
    if [ "$ACTION" = SKIP ]; then
        echo "$APP $APP_VERSION já estava instalado e íntegro."
    else
        echo "$APP $REMOTE_V instalado em $APP_DIR (Node: $NODE_SOURCE)."
    fi
    echo "CLI: $BIN_LINK ($PATH_NOTE)"
    if [ -n "$WAS_RUNNING_PORT" ] && [ "$WAS_RUNNING_PORT" != "?" ]; then
        echo "Endereço: http://127.0.0.1:$WAS_RUNNING_PORT"
    else
        echo "Próximo passo:  $APP start        → http://127.0.0.1:$APP_DEFAULT_PORT"
    fi
    echo "Comandos:       $APP               (status + ajuda)"
    echo
    REPORTED=1
    if [ -n "$WARN_ITEMS" ]; then
        echo "VEREDITO: OK com ressalvas — $WARN_ITEMS"
        exit 1
    fi
    echo "VEREDITO: OK ($ACTION)"
    exit 0
}

# ============================================================ execução
preflight
iamnexa_lock_acquire 60 || die "outra instalação do $APP está em andamento (lock em $IAMNEXA_LOCK_DIR)"
info "$APP_TITLE ($APP) — instalador $APP_VERSION · $(uname -s) $(uname -m)"
mkdir -p "$TOOLS_DIR" "$BIN_DIR" "$CFG" || die "não consegui criar as pastas em $PREFIX"

detect_state
resolve_remote
decide

if [ "$ACTION" != SKIP ]; then
    fetch_source
    stage_and_swap
    ok "arquivos: $APP_DIR"
fi

if [ "$ACTION" = SKIP ] && [ -x "$NODE" ] && node_ok "$NODE" && [ -z "$(env_opt NODE)" ] && [ "$(env_opt FORCE_BUNDLED)" != 1 ]; then
    skip "Node: $NODE_SOURCE (já resolvido)"
else
    resolve_node
    ok "Node: $NODE_SOURCE ($NODE)"
fi
write_env
install_cli
ensure_path
if [ "$ACTION" = SKIP ]; then skip "instalação já estava na versão $REMOTE_V"; fi
restart_if_needed
verdict
