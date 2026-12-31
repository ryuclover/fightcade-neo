# Fightcade Neo

[![CI](https://github.com/ryuclover/fightcade-neo/actions/workflows/ci.yml/badge.svg)](https://github.com/ryuclover/fightcade-neo/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![WebAssembly](https://img.shields.io/badge/WebAssembly-FBNeo%20GGPO-654FF0?style=flat-square&logo=webassembly&logoColor=white)](https://webassembly.org/)
[![WebRTC](https://img.shields.io/badge/WebRTC-P2P-E11D48?style=flat-square&logo=webrtc&logoColor=white)](https://webrtc.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E?style=flat-square)](LICENSE)

Emulador de arcade e plataforma de netplay rodando direto no navegador, sem instalar cliente desktop nem abrir portas no roteador. Usa um build customizado do **FinalBurn Neo (FBNeo)** compilado em **WebAssembly** com rollback determinístico (estilo GGPO) sobre WebRTC DataChannel, ranking Glicko-2 e contas/amigos via Supabase.

**[Testar online](https://fightcade-neo.vercel.app)**

![Street Fighter III: 3rd Strike rodando a 60 FPS no navegador](docs/screenshots/fightcade-gameplay.png)

<p>
  <img src="docs/screenshots/fightcade-room.png" alt="Sala de partida com placar FT3, convite e chat" width="49%">
  <img src="docs/screenshots/fightcade-home.png" alt="Tela inicial com salas abertas e jogadores online" width="49%">
</p>

![Lobby do jogo com Quick Match, Ranked e desafios](docs/screenshots/fightcade-lobby.png)

## Funcionalidades

- **Core FBNeo customizado em WebAssembly (`cores/fbneo-wasm/bridge.cpp`).** Compilado via Emscripten sem wrapper do RetroArch para expor `retro_run()` síncrono frame a frame e um ring buffer de 12 save states diretamente na RAM do WASM (`~0.4 ms` por rollback em *Street Fighter III: 3rd Strike*).
- **Rollback Netcode P2P (padrão) e Host-Stream P2P.**
  - **GGPO Rollback:** troca de inputs em pacotes binários via WebRTC DataChannel não-ordenado (`ordered: false, maxRetransmits: 0`), janela máxima de 8 frames, verificação periódica de checksum da RAM (FNV-1a) e sincronização automática da ROM por SHA-256 caso apenas um jogador tenha o arquivo ou os dumps sejam de revisões diferentes.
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

## Aviso legal

O repositório não inclui nem hospeda arquivos de ROMs. Cada usuário deve fornecer suas próprias cópias legais no ROM Vault local.

## Licença

MIT — consulte [LICENSE](LICENSE).
