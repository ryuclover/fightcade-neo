# NEOARCADE

[![CI](https://github.com/ryuclover/neoarcade/actions/workflows/ci.yml/badge.svg)](https://github.com/ryuclover/neoarcade/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![WebAssembly](https://img.shields.io/badge/WebAssembly-FBNeo%20GGPO-654FF0?style=flat-square&logo=webassembly&logoColor=white)](https://webassembly.org/)
[![WebRTC](https://img.shields.io/badge/WebRTC-P2P-E11D48?style=flat-square&logo=webrtc&logoColor=white)](https://webrtc.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E?style=flat-square)](LICENSE)

Emulador de arcade e plataforma de netplay rodando direto no navegador, sem instalar cliente desktop nem abrir portas no roteador. Usa um build customizado do **FinalBurn Neo (FBNeo)** compilado em **WebAssembly** com rollback determinístico (estilo GGPO) sobre WebRTC DataChannel, ranking Glicko-2 e contas/amigos via Supabase.

**[Testar online](https://neoarcade-gg.vercel.app)**

![Street Fighter III: 3rd Strike rodando a 60 FPS no navegador](docs/screenshots/neoarcade-gameplay.png)

<p>
  <img src="docs/screenshots/neoarcade-home.png" alt="Tela inicial NEOARCADE com Hero, Quick Match, Ranked e jogadores online" width="49%">
  <img src="docs/screenshots/neoarcade-quickmatch.png" alt="Tela Versus de busca de partida Quick Match e Ranked" width="49%">
</p>

![Sala de partida FT3 com placar, convite e chat P2P](docs/screenshots/neoarcade-room.png)

## Funcionalidades

- **Core FBNeo customizado em WebAssembly (`cores/fbneo-wasm/bridge.cpp`).** Compilado via Emscripten sem wrapper do RetroArch para expor `retro_run()` síncrono frame a frame e um ring buffer de 12 save states diretamente na RAM do WASM (`~0.4 ms` por rollback em *Street Fighter III: 3rd Strike*).
- **Rollback Netcode P2P (padrão) e Host-Stream P2P.**
  - **GGPO Rollback:** troca de inputs em pacotes binários via WebRTC DataChannel não-ordenado (`ordered: false, maxRetransmits: 0`), janela máxima de 8 frames, verificação periódica de checksum da RAM (FNV-1a) e verificação de integridade por SHA-256 com sincronização P2P opcional em memória entre participantes da sala.
  - **Host-Stream P2P:** opção alternativa onde o host transmite o vídeo `768×448` e áudio via WebRTC e recebe os inputs do P2.
- **ROM Vault local.** Armazenamento no navegador (IndexedDB + OPFS), identificação por SHA-256, shaders CRT, save states (`F5`/`F8`), tela cheia focada (`ESC`) e suporte a teclado + gamepad com SOCD Cleaner.
- **Salas, convites e Ranked.** Salas com placar FT3/FT5, troca de lados (`P1 ↔ P2`), links `/r/:code` com OpenGraph dinâmico ([api/invite.js](api/invite.js)), fila Quick Match, Ranked com Glicko-2, King of the Hill (KOTH), amigos e chat direto usando Supabase Auth + RLS.

## Arquitetura

```mermaid
flowchart LR
  subgraph Browser["Navegador (React 19 + TS + WASM)"]
    UI["UI / Salas / Arena"]
    Vault["ROM Vault (IndexedDB / OPFS)"]
    Core["FBNeo GGPO WASM (C++ / Emscripten)"]
    Net["WebRTC DataChannel (UDP) + Rollback"]
    UI --> Core
    Vault --> Core
    Core <--> Net
  end

  subgraph P2P["Sinalização & P2P"]
    Relays["Nostr Relays (trystero)"]
    Peer["Oponente / Espectadores"]
    Net <--> Relays
    Net <--> Peer
  end

  subgraph Infra["Edge & Auth"]
    Vercel["Vercel Static + /api/invite"]
    Supa["Supabase Auth + Postgres RLS"]
    UI <--> Supa
    Vercel --> UI
  end
```

## Estrutura

- [`cores/fbneo-wasm/`](cores/fbneo-wasm) — Bridge C++ Libretro → Emscripten/WASM para execução síncrona e slots de rollback em RAM.
- [`packages/engine/`](packages/engine) — Driver `FBNeoGgpoCore`, ROM Vault, shaders, áudio, entrada/SOCD e replays.
- [`packages/netcode/`](packages/netcode) — Motor de rollback, buffer de inputs e transporte WebRTC.
- [`packages/shared/`](packages/shared) — Catálogo de jogos, tipos, torneios e rating Glicko-2.
- [`apps/web/`](apps/web) — Aplicação React 19 + Vite.
- [`apps/signaling/`](apps/signaling) — Servidor de sinalização WebSocket opcional.
- [`api/invite.js`](api/invite.js) — Endpoint serverless da Vercel para preview OpenGraph dos links de convite.

## Rodando localmente

Requisitos: **Node.js 20+** e **npm 10+**.

```bash
npm install
cp .env.example .env.local   # opcional: credenciais do Supabase
npm run dev:web
```

Abra `http://localhost:5173`.

```bash
npm run build       # baixa o binário WASM da release e compila todos os pacotes
npm run typecheck   # checagem estrita de tipos
npm test            # suíte Vitest
```

## Aviso legal e Créditos Open Source

- **Sem hospedagem de ROMs ou BIOS:** Este repositório e a instância publicada **não incluem, não hospedam e não distribuem** arquivos de ROMs, BIOS ou conteúdo protegido por direitos autorais. Cada usuário é responsável por fornecer suas próprias cópias legais no Cofre Local (IndexedDB/OPFS).
- **Uso não-comercial:** O core de emulação **FinalBurn Neo (FBNeo)** é distribuído sob sua licença **não-comercial** — o projeto é gratuito e não comercializa acesso ao emulador.
- **Créditos:** [FinalBurn Neo (FBNeo)](https://github.com/finalburnneo/FBNeo), [GGPO](https://github.com/pond3r/ggpo) (MIT), [libretro](https://github.com/libretro) (MIT) e [Trystero](https://github.com/dmotz/trystero) (MIT).
- **DMCA / Remoção:** Caso algum detentor de direitos autorais solicite a remoção de artes ou referências de catálogo, abra uma [issue](https://github.com/ryuclover/neoarcade/issues) para atendimento imediato.

## Licença

Código da aplicação web/netcode sob licença MIT — consulte [LICENSE](LICENSE). O binário do core FBNeo segue a licença não-comercial do projeto FinalBurn Neo.
