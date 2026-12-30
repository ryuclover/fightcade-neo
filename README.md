# Fightcade Neo

[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![WebAssembly](https://img.shields.io/badge/WebAssembly-FBNeo-654FF0?style=flat-square&logo=webassembly&logoColor=white)](https://webassembly.org/)
[![WebRTC P2P](https://img.shields.io/badge/WebRTC-Serverless%20P2P-E11D48?style=flat-square&logo=webrtc&logoColor=white)](https://webrtc.org/)
[![Supabase RLS](https://img.shields.io/badge/Supabase-Hardened%20RLS-3ECF8E?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E?style=flat-square)](LICENSE)

Plataforma de jogos de luta retrô rodando **100% no navegador**, sem precisar instalar emulador nem configurar portas: emulação **FBNeo em WebAssembly a 60 FPS**, multiplayer **WebRTC P2P**, fila **Ranked Glicko-2** e rede social em nuvem com **Supabase RLS**.

**[Abrir o Fightcade Neo](https://fightcade-neo.vercel.app)** · [Arquitetura](docs/arquitetura.md) · [Roadmap](docs/etapas/01-fundacao-emulacao.md)

![Street Fighter III: 3rd Strike rodando a 60 FPS em WebAssembly no Fightcade Neo](docs/screenshots/fightcade-gameplay.png)

<p>
  <img src="docs/screenshots/fightcade-room.png" alt="Sala Tournament Stage com placar FT3, link de convite e chat em tempo real" width="49%">
  <img src="docs/screenshots/fightcade-home.png" alt="Tela inicial com salas abertas, preview animado e jogadores online" width="49%">
</p>

![Lobby do Street Fighter III: 3rd Strike com Quick Match, Ranked ELO e desafios P2P em tempo real](docs/screenshots/fightcade-lobby.png)

## O que faz

- **Emulação Arcade 60 FPS no navegador.** Roda `FinalBurn Neo (FBNeo)` via WebAssembly com **ROM Vault local em IndexedDB**, detecção automática por SHA-256, shaders CRT/scanlines, save states (`F5`/`F8`), tela cheia focada (`ESC` pausa/libera) e suporte a teclado + controle USB/Bluetooth com **SOCD Cleaner**.
- **Multiplayer P2P em dois modos (sem servidor de jogo).**
  - **Netplay P2P (Zero-Lag + ROM em RAM):** sincronização frame-a-frame sobre **Pure-UDP WebRTC DataChannel** (`ordered: false, maxRetransmits: 0`) com redundância de 8 frames e *Auto-Delay* por RTT. Se o oponente não tiver a ROM, ela é transferida via P2P direto para a memória RAM temporária e apagada ao sair.
  - **Host-Stream P2P (entrada instantânea):** streaming WebRTC de vídeo + áudio OpenAL em baixa latência (`H.264`, `playoutDelayHint = 0`, `jitterBufferTarget = 0`) com inputs remotos do P2 aplicados direto no emulador do host.
- **Salas instantâneas e convites ricos.** Crie uma sala com 1 clique, troque lados (`P1 ↔ P2`), controle o placar da série (`FT3`/`FT5`) e envie o link `/r/:code` — o endpoint serverless [api/invite.js](api/invite.js) gera preview dinâmico no **Discord e WhatsApp** com a arte do jogo e o nome do host.
- **Lobbies, Quick Match e Ranked Glicko-2.** Presença global em tempo real, ping RTT por peer, chat, desafios diretos, fila **Quick Match**, fila **Ranked FT3** com cálculo **Glicko-2** e modo **King of the Hill (KOTH)**.
- **Contas, amigos e DM com segurança blindada.** Autenticação e persistência no **Supabase** com `ENABLE` + `FORCE ROW LEVEL SECURITY` em todas as tabelas (`profiles`, `friendships`, `direct_messages`), privilégios mínimos por papel (`REVOKE/GRANT`), zero `SECURITY DEFINER` e zero alertas no Security Advisor.

## Arquitetura

```mermaid
flowchart LR
  subgraph Browser["Navegador (React 19 + TypeScript + WASM)"]
    UI["UI Arcade / Tournament Stage"]
    Vault["ROM Vault (IndexedDB + SHA-256)"]
    Engine["FBNeo WASM Engine (60 FPS)"]
    Net["Netplay Pure-UDP / Host-Stream WebRTC"]
    UI --> Engine
    Vault --> Engine
    Engine <--> Net
  end

  subgraph P2P["Malha Serverless P2P"]
    Relays["Nostr Signaling Relays (trystero)"]
    Peer["Oponente / Espectadores (WebRTC)"]
    Net <--> Relays
    Net <--> Peer
  end

  subgraph Cloud["Edge & Cloud (Custo Zero)"]
    Vercel["Vercel Static + /api/invite (OpenGraph)"]
    Supa["Supabase Auth + Postgres (Hardened RLS)"]
    UI <--> Supa
    Vercel --> UI
  end
```

## Destaques técnicos

| Área | Implementação |
| :--- | :--- |
| **Emulação & Performance** | Loop do emulador desacoplado do React, `React.lazy` + `manualChunks` (chunk inicial ~161 kB), leitura dos últimos 65 KB do ZIP para inspecionar subpastas sem clonar ROMs inteiras em RAM. |
| **Rede & Baixa Latência** | DataChannel pré-negociado (`id: 77`, `ordered: false`, `maxRetransmits: 0`) com pacotes binários compactos e redundância de 8 frames; telemetria real via `RTCPeerConnection.getStats()`. |
| **Competitivo & Treino** | Rating **Glicko-2**, fila Ranked FT3, salas **King of the Hill**, placar interativo na sala, pausa sincronizada (`ESC`), gravação de replays e highlights automáticos. |
| **Segurança (Supabase)** | `ENABLE` + `FORCE ROW LEVEL SECURITY` em `profiles`, `friendships` e `direct_messages`, policies restritas a `TO authenticated` com `(select auth.uid())` e apenas `VITE_SUPABASE_PUBLISHABLE_KEY` no frontend. |

## Estrutura do repositório

- [`api/invite.js`](api/invite.js) — Serverless Function da Vercel para previews OpenGraph dinâmicos (`/r/:code`) no Discord e WhatsApp.
- [`apps/web/`](apps/web) — Frontend React 19 + Vite + WASM + P2P + Supabase.
- [`apps/signaling/`](apps/signaling) — Servidor WebSocket / Cloudflare Worker opcional.
- [`packages/shared/`](packages/shared) — Catálogo de jogos, tipos compartilhados, torneios e algoritmo **Glicko-2**.
- [`packages/netcode/`](packages/netcode) — Motor de rollback, buffer de inputs e transporte WebRTC.
- [`packages/engine/`](packages/engine) — Integração FBNeo WASM, ROM Vault (IndexedDB), áudio, shaders e replays.
- [`docs/`](docs) — Documentação de arquitetura e roadmap técnico em 8 etapas.

## Como rodar localmente

Requer **Node.js 20+** e **npm 10+**.

```bash
# 1. Instalar dependências do monorepo
npm install

# 2. (Opcional) Configurar Supabase para contas e amigos na nuvem
cp .env.example .env.local

# 3. Rodar o frontend em modo desenvolvimento
npm run dev:web
```

Acesse **`http://localhost:5173`** no navegador.

```bash
# Compilar todos os pacotes + bundle de produção
npm run build

# Verificação estrita de tipos (TypeScript)
npm run typecheck

# Rodar testes automatizados (Vitest)
npm test
```

## Aviso legal

Este projeto **não inclui, distribui ou hospeda arquivos de ROMs protegidos por direitos autorais**. Cada usuário deve fornecer suas próprias cópias legais de jogos no **ROM Vault** local do navegador.

## Licença

MIT — veja [LICENSE](LICENSE).
