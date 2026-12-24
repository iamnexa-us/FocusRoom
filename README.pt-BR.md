# Focus Room — sala de foco imersiva com Pomodoro · instalador de uma linha + CLI `focusroom`

[![version](https://img.shields.io/badge/version-261224a--pub1-766b90)](https://github.com/iamnexa-us/FocusRoom)
[![platform](https://img.shields.io/badge/platform-macOS%20%7C%20Linux-informational?logo=apple&logoColor=white)](https://github.com/iamnexa-us/FocusRoom)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![GitHub repo](https://img.shields.io/badge/github-FocusRoom-181717?logo=github&logoColor=white)](https://github.com/iamnexa-us/FocusRoom)

[English](README.md) | **Português**

Estudantes e profissionais perdem o foco para as próprias ferramentas feitas para
protegê-lo. O **Focus Room** é uma sala em que você entra para trabalhar: um timer
Pomodoro dentro de quatro ambientes imersivos, com paisagens sonoras sintetizadas ao vivo
pelo navegador, suas tarefas do dia e um registro honesto de cada sessão. Sem conta, sem
nuvem, sem rastreamento — tudo mora no seu navegador.

Uma linha instala (e atualiza depois — rode quantas vezes quiser):

```bash
curl -fsSL https://raw.githubusercontent.com/iamnexa-us/FocusRoom/main/install.sh | bash
```

Sem `sudo`. Funciona em macOS e Linux. Depois: `focusroom start` → abra
<http://127.0.0.1:4173>.

| aconchegante | chuvoso | floresta | minimalista |
|---|---|---|---|
| Luz de lareira, brasas subindo, crepitar do fogo | Chuva na janela, relâmpago com trovão | Silhuetas de pinheiros, vagalumes, canto de pássaros | Nada além do relógio |
| ![Cozy](screenshots/01-cozy-idle.png) | ![Rainy](screenshots/02-rainy.png) | ![Forest](screenshots/03-forest.png) | ![Minimal](screenshots/04-minimal.png) |

## Por que você quer isso

- **Zero dependências, zero build, zero rede depois de instalar** — JavaScript puro
  (módulos ES) e CSS. O instalador não exige Node na máquina: usa o seu Node, se houver
  (≥ v16: PATH, Homebrew, nvm, volta, fnm, mise, asdf, nodenv) e, senão, baixa o **Node
  oficial** (SHA-256 conferido com o próprio `SHASUMS256.txt` da nodejs.org) dentro da
  pasta do app. Nada é instalado no sistema.
- **Paisagens sonoras sintetizadas, não empacotadas** — chuva, trovão, lareira, vento,
  pássaros, riacho e ruído de foco profundo são gerados pela Web Audio API em tempo de
  execução. Sem arquivos de áudio, sem streaming — e o trovão soa *depois* que o céu
  acende.
- **Um timer que nunca mente** — ancorado num horário de término absoluto, sobrevive à
  suspensão, ao reload e à aba fechada; uma sessão que termina enquanto você está fora
  continua sendo registrada. Sessões interrompidas registram os minutos que você focou de
  verdade.
- **Vereditos honestos, sempre** — o instalador e o CLI nunca relatam um sucesso
  silencioso: cada comando diz o que encontrou, o que fez e devolve um código de saída
  com significado.
- **Idempotente sob tortura** — rode o instalador 10×: o primeiro instala, os demais
  auditam e pulam. Um lock de instância única impede que execuções concorrentes se
  atropelem.
- **Local por padrão** — o servidor escuta só em `127.0.0.1` (o app não tem login). Seus
  dados ficam no `localStorage` do navegador; o `uninstall` não os toca.

## focusroom

```
focusroom                                    # status (ativo / porta / persist) + esta ajuda
focusroom start [porta] [persist-on|persist-off] [force]
focusroom stop                               # encerra o Focus Room e faz persist-off
focusroom persist-on | persist-off           # só o autostart — não inicia nem encerra nada
focusroom update                             # verifica e atualiza se precisar (idempotente)
focusroom uninstall | remove | purge         # remove tudo
```

Regras do `start` (porta padrão `4173`, ou a última que você usou):

| Situação | O que acontece |
|---|---|
| Já está rodando na **mesma porta** | Nada é reiniciado — só o que você pediu é ajustado |
| Rodando em **outra porta** | Aquela instância é encerrada; fica só a da porta pedida |
| Porta em uso por **outro app** | Diz qual processo (nome, pid, dono, comando), **não** inicia e mantém a sua instância atual no ar |
| `force` | Derruba o que estiver na porta (nosso ou não) e inicia ali |
| `persist-on` / `persist-off` | Se volta depois de reiniciar — padrão `off`. Sem a flag, uma instância já persistente continua persistente |

`stop` também faz `persist-off`. Parado + `persist-on` → sobe sozinho no próximo boot.
Códigos de saída: `0` ok · `1` erro · `2` uso inválido · `3` porta ocupada. As mensagens
seguem o idioma do sistema (português ou inglês); `FOCUSROOM_LANG=pt|en` força.

## O que o instalador decide (tudo honesto, tudo logado)

| Estado da máquina | Ação |
|---|---|
| Sem Focus Room | **INSTALL** |
| Mais antigo que o repositório | **UPGRADE** — reiniciado na mesma porta se estava no ar, persistência preservada |
| Arquivos faltando ou danificados | **REINSTALL** da mesma versão |
| Repositório mais antigo que o instalado | **ROLLBACK** — só com versão fixada por `FOCUSROOM_VERSION` |
| Já na versão atual e íntegro | **SKIP** — audita, não baixa nada |

A última linha é sempre `VEREDITO: OK` (`rc=0`) ou `VEREDITO: OK com ressalvas` (`rc=1`).

## Onde fica cada coisa (tudo seu, sem sudo)

| | |
|---|---|
| App | `~/tools/focusroom` |
| CLI | `~/.local/bin/focusroom` (entra no `PATH` uma única vez, de forma idempotente) |
| Estado e logs | `~/.config/focusroom/` |
| Autostart | macOS: LaunchAgent `ai.iamnexa.focusroom` · Linux: unidade `systemd --user` (com fallback para `cron @reboot`; as outras linhas do seu crontab são preservadas) |

## Variáveis (sandbox / testes)

Nenhuma é necessária no uso normal. `FOCUSROOM_INSTALL_ROOT` realoca tudo para outro
"home" (sandbox), `FOCUSROOM_VERSION` fixa a versão, `FOCUSROOM_SOURCE_DIR` instala a
partir de um checkout local, `FOCUSROOM_REF` / `FOCUSROOM_RAW_BASE` /
`FOCUSROOM_TARBALL_URL` apontam para outro lugar, `FOCUSROOM_NODE` força um binário Node,
`FOCUSROOM_FORCE_BUNDLED=1` força o Node portátil, `FOCUSROOM_SKIP_RESTART=1` mantém o
build antigo no ar após um upgrade, `FOCUSROOM_NO_PATH=1` não toca em arquivos de shell,
`FOCUSROOM_HOST=0.0.0.0` expõe o app na rede.

## Pelo código-fonte

```bash
git clone https://github.com/iamnexa-us/FocusRoom && cd FocusRoom
npm start                      # servidor estático sem dependências → http://localhost:4173
npm test                       # 31 testes de unidade: engine do timer, store/ações, estatísticas
node tests/e2e/e2e.mjs         # 119 verificações ponta a ponta num Chrome real (headless)
node tests/e2e/e2e.mjs --headed  # o mesmo, numa janela visível para você assistir
```

Qualquer servidor estático serve (`python3 -m http.server 4173`); abrir o `index.html`
por `file://` não funciona, porque os navegadores bloqueiam módulos ES nesse protocolo. O
driver E2E conversa com o Chrome pelo DevTools Protocol, sem dependências, e grava uma
captura depois de cada passo em `screenshots/`. Requer o Google Chrome
(`CHROME=/caminho/do/chrome` para usar outro).

## Atalhos de teclado

| Tecla | Ação |
|---|---|
| `Espaço` | Iniciar / pausar |
| `R` / `S` | Reiniciar sessão / pular para o próximo modo |
| `1` – `4` | Trocar de ambiente |
| `T` / `J` | Painel de tarefas / Sala ↔ Jornal |
| `M` / `N` / `,` | Silenciar ambiência / nova tarefa / configurações |
| `Esc` | Sair da imersão, fechar painel |

## Segurança

Os downloads vêm só deste repositório e da nodejs.org, com verificação de SHA-256 sempre
que há um digest publicado. Veja [SECURITY.md](SECURITY.md).

## Licença

**MIT** — Autor: **Diké**, em parceria com **Marco**.

Issues e PRs são bem-vindos! 💙

---

Nosso conteúdo é feito por uma família com muito amor, pessoas como você.
Prestigie https://iamnexa.us/
