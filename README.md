# Fightcade Neo

<p align="center">
  <strong>Zero-install retro fighting game arcade platform running 100% in the browser — WebAssembly (FBNeo), Serverless WebRTC P2P Netplay, Host-Stream, Glicko-2 Ranked & Hardened Supabase Social.</strong>
</p>

<p align="center">
  <a href="https://fightcade-neo.vercel.app"><strong>Live Demo (Vercel)</strong></a> •
  <a href="#arquitetura">Arquitetura</a> •
  <a href="#destaques-técnicos">Destaques Técnicos</a> •
  <a href="#como-rodar-localmente">Como Rodar</a> •
  <a href="./docs/arquitetura.md">Docs</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/WebAssembly-FBNeo-654FF0?style=flat-square&logo=webassembly&logoColor=white" alt="WebAssembly" />
  <img src="https://img.shields.io/badge/WebRTC-Serverless%20P2P-E11D48?style=flat-square&logo=webrtc&logoColor=white" alt="WebRTC P2P" />
  <img src="https://img.shields.io/badge/Supabase-Hardened%20RLS-3ECF8E?style=flat-square&logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/License-MIT-22C55E?style=flat-square" alt="MIT License" />
</p>

---

## Visão Geral

O **Fightcade Neo** é uma recriação moderna e 100% web da experiência clássica de fliperama online do **Fightcade**. Em vez de exigir instalação de binários nativos, configuração de portas ou troca manual de ROMs entre amigos, tudo roda diretamente no navegador com **infraestrutura custo zero**:

- **Emulação Arcade 60 FPS no Navegador:** core `FinalBurn Neo (FBNeo)` via WebAssembly (`Nostalgist` / RetroArch WASM) com **ROM Vault local em IndexedDB**, identificação automática por SHA-256, shaders CRT/scanlines e suporte completo a teclado + Gamepad (com SOCD Cleaner).
- **Dois Modos de Multiplayer P2P WebRTC:**
  1. **Netplay P2P (Zero-Lag + ROM Efêmera em RAM):** sincronização determinística frame-a-frame sobre **Pure-UDP WebRTC DataChannel** (`ordered: false, maxRetransmits: 0`) com redundância de 8 frames e *Auto-Delay* por RTT. Se o Player 2 não tiver a ROM, o host envia em chunks P2P direto para a memória RAM temporária do P2 (apagada automaticamente ao sair da sala).
  2. **Host-Stream P2P (Entrada Instantânea):** streaming WebRTC de vídeo + áudio OpenAL em baixa latência (`H.264` preferencial, `contentHint: 'motion'`, `playoutDelayHint = 0`, `jitterBufferTarget = 0`) com controles remotos do P2 injetados diretamente no emulador do host.
- **Lobbies & Matchmaking 100% Serverless:** descoberta de salas abertas, presença global, chat, desafios diretos, **Quick Match** e fila **Ranked FT3 (Glicko-2)** usando WebRTC sinalizado por relays Nostr (`trystero`).
- **Rede Social em Nuvem com Segurança Hardened (Supabase):** contas por e-mail, perfis públicos, sistema de amizades e mensagens diretas (DM) com **Row Level Security (`ENABLE + FORCE RLS`)**, privilégios mínimos (`REVOKE/GRANT` por tabela) e **0 alertas no Security Advisor**.
- **Convites Ricos (OpenGraph Dinâmico):** links `/r/:code` geram previews dinâmicos para Discord e WhatsApp via Vercel Serverless Function ([api/invite.js](./api/invite.js)) com a arte oficial do jogo e o nome do host.

---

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

---

## Destaques Técnicos

| Área | Implementação |
| :--- | :--- |
| **Emulação & Performance** | Loop de emulação desacoplado do React, `React.lazy` + `manualChunks` (bundle inicial ~174 kB), leitura otimizada dos últimos 65 KB do ZIP para detectar subpastas sem clonar ROMs inteiras em RAM. |
| **Rede & Baixa Latência** | DataChannel pré-negociado (`id: 77`, `ordered: false`, `maxRetransmits: 0`) com pacotes binários compactos e redundância de 8 frames; telemetria real via `RTCPeerConnection.getStats()`. |
| **Competitivo & Treino** | Rating **Glicko-2** com fila Ranked FT3, salas **King of the Hill (KOTH)**, placar interativo na sala, troca de lados `P1 ↔ P2`, save states (`F5`/`F8`), pausa sincronizada (`ESC`) e gravação de replays + highlights. |
| **Segurança (Supabase)** | `ENABLE` + `FORCE ROW LEVEL SECURITY` em `profiles`, `friendships` e `direct_messages`, policies restritas a `TO authenticated` com `(select auth.uid())`, zero `SECURITY DEFINER`, apenas `VITE_SUPABASE_PUBLISHABLE_KEY` no frontend. |

---

## Estrutura do Monorepo

```text
fightcade-neo/
├── api/                     # Vercel Serverless Functions (/api/invite OpenGraph dinâmico)
├── apps/
│   ├── web/                 # Frontend React 19 + Vite + WASM + P2P + Supabase
│   └── signaling/           # Servidor WebSocket opcional / Cloudflare Worker
├── packages/
│   ├── shared/              # Catálogo de jogos, tipos, protocolo e algoritmo Glicko-2
│   ├── netcode/             # Motor de rollback / input buffer / frame sync
│   └── engine/              # Wrapper FBNeo WASM, ROM Vault (IndexedDB), áudio e replays
└── docs/                    # Documentação de arquitetura e roadmap técnico (8 etapas)
```

---

## Como Rodar Localmente

### Pré-requisitos
- **Node.js 20+** e **npm 10+**

### Instalação e Execução

```bash
# 1. Instalar dependências do monorepo
npm install

# 2. (Opcional) Configurar Supabase para contas/amigos na nuvem
cp .env.example .env.local

# 3. Rodar o frontend em modo desenvolvimento
npm run dev:web
```

Acesse **`http://localhost:5173`** no navegador.

### Build & Testes

```bash
# Compilar todos os pacotes + bundle de produção
npm run build

# Rodar suíte de testes automatizados (Vitest)
npm test

# Verificação estrita de tipos (TypeScript)
npm run typecheck
```

---

## Documentação Técnica

- [Arquitetura & Decisões Técnicas](./docs/arquitetura.md)
- [Etapa 01 — Fundação & Emulação Local](./docs/etapas/01-fundacao-emulacao.md)
- [Etapa 02 — Salas Instantâneas & Multiplayer WebRTC P2P](./docs/etapas/02-multiplayer-webrtc.md)
- [Etapa 03 — Motor de Rollback Netcode (GGPO Web)](./docs/etapas/03-rollback-netcode.md)
- [Etapa 04 — Lobbies, Desafios, Perfis & Espectadores](./docs/etapas/04-lobbies-desafios-espectadores.md)
- [Etapa 05 — Modo Treino Avançado](./docs/etapas/05-modo-treino-avancado.md)
- [Etapa 06 — Replays Interativos & Replay Takeover](./docs/etapas/06-replays-clips-takeover.md)
- [Etapa 07 — Competitivo, KOTH & Torneios](./docs/etapas/07-ranked-koth-torneios.md)
- [Etapa 08 — Multi-Emulador, PWA & Deploy Custo Zero](./docs/etapas/08-multi-emulador-pwa-deploy.md)

---

## Aviso Legal

Este projeto **não inclui, distribui ou hospeda arquivos de ROMs protegidos por direitos autorais**. Os usuários devem fornecer suas próprias cópias legais de jogos no **ROM Vault** local do navegador.

## Licença

Distribuído sob a licença **MIT**. Veja [LICENSE](./LICENSE) para mais informações.
