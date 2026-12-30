# Arquitetura & Decisões Técnicas — Fightcade Neo

## 1. Visão Geral

O **Fightcade Neo** separa estritamente a **Camada de UI** (React + Vite) da **Engine de Tempo Real** (TypeScript puro + WebAssembly + WebGL2 + AudioWorklet + WebRTC).

```text
Fightcade Neo/
├── apps/
│   ├── web/                 # Frontend (Vite + React + TypeScript)
│   └── signaling/           # Servidor WebSocket leve (dev local + adaptador prod)
├── packages/
│   ├── engine/              # Emulador WASM, WebGL2, AudioWorklet, Input/SOCD, ROM Vault
│   ├── netcode/             # Protocolo binário, WebRTC P2P, Rollback Engine (GGPO Web)
│   └── shared/              # Tipos compartilhados, catálogo de jogos, hashes
└── docs/
    ├── arquitetura.md
    └── etapas/
```

## 2. Por que essa Stack para Performance?

| Camada | Tecnologia | Motivo |
| :--- | :--- | :--- |
| **Emulação** | `fbneo_libretro` em WebAssembly (WASM) | Mesmo core do Fightcade (suporta Street Fighter III / CPS3, CPS1/2, Neo Geo). |
| **Loop 60Hz** | TypeScript puro (`requestAnimationFrame` + fixed timestep) | Zero overhead de Virtual DOM / re-render durante a partida. |
| **Vídeo** | WebGL2 Canvas | Shaders CRT/scanlines e integer scaling direto na GPU com latência mínima. |
| **Áudio** | `AudioWorklet` + Ring Buffer | Evita *crackling* e mantém latência de áudio baixa sem travar a main thread. |
| **Input** | Keyboard + Gamepad API + SOCD Cleaner | Leitura síncrona por frame (1x a cada 16.6ms) direto antes do `runFrame()`. |
| **Netcode** | WebRTC `RTCDataChannel` (`ordered: false, maxRetransmits: 0`) | Equivalente a UDP P2P no navegador, sem tráfego passando por servidor. |
| **UI** | Vite + React + TypeScript | Desenvolvimento rápido para lobbies, chat, salas, HUDs e menus desacoplados do jogo. |
| **Storage Local** | `IndexedDB` / OPFS | Salva ROMs `.zip`, BIOS, replays `.fcn` e configurações localmente no navegador. |

## 3. Estratégia de Custo Zero (Vercel + P2P)

- **Frontend + Assets WASM:** hospedados gratuitamente na **Vercel** com headers `Cross-Origin-Opener-Policy: same-origin` e `Cross-Origin-Embedder-Policy: require-corp` (necessários para `SharedArrayBuffer` e threads WASM).
- **Tráfego de Jogo:** 100% **P2P via WebRTC**. O servidor nunca recebe frames de vídeo nem inputs da partida.
- **Sinalização WebRTC, Lobbies e Chat:**
  - *Desenvolvimento local:* `apps/signaling` (Node.js + `ws`, zero conta necessária).
  - *Produção gratuita:* adaptador plugável para **Cloudflare Workers (Durable Objects)** ou **Supabase Realtime (Broadcast + Presence)**.
- **NAT Traversal:** servidores **STUN públicos gratuitos** (ex.: `stun:stun.l.google.com:19302`), com opção de configurar TURN próprio caso algum jogador esteja atrás de NAT simétrico corporativo/4G.

## 4. Desafio Técnico Crítico: Street Fighter III (CPS3)

- A ROM `sfiii3n.zip` (Street Fighter III: 3rd Strike) tem ~70 MB e seus *save states* no FBNeo têm alguns megabytes.
- Para o Rollback funcionar a 60 FPS (orçamento de **16.67 ms por frame**):
  1. Usaremos **pool pré-alocado de `Uint8Array`** (Ring Buffer) para evitar alocações e pausas de *Garbage Collection*.
  2. Durante re-simulações (*fast-forward* de rollback), o render de vídeo e a saída de áudio são desativados até alcançar o frame atual.
  3. Teremos benchmark automatizado na Etapa 3 para medir exatamente quantos milissegundos `serialize()` e `unserialize()` levam no hardware do usuário e calibrar o delay/rollback automaticamente.
