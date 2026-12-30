# Etapa 02 — Salas Instantâneas & Multiplayer WebRTC P2P

> **Objetivo:** Criar uma sala, mandar o link para um amigo e jogar Street Fighter III online direto no navegador via P2P, com custo zero de servidor.

## Escopo Detalhado

### 2.1 Servidor de Sinalização Leve (`apps/signaling`)
- [ ] Servidor WebSocket minimalista em Node.js + TypeScript para desenvolvimento local.
- [ ] Interface `SignalingTransport` abstrata para plugar facilmente **Cloudflare Workers** ou **Supabase Realtime** em produção sem alterar a lógica do cliente.
- [ ] Protocolo de sala: criar sala (`/room/:code`), entrar, sair, trocar lado (P1 / P2 / Espectador), chat da sala e troca de ofertas WebRTC (SDP / ICE candidates).

### 2.2 Verificação de Integridade Pré-Partida
- [ ] Handshake comparando:
  - ID do jogo e versão do core WASM.
  - Hash SHA-256 exato da ROM (e BIOS, se aplicável).
- [ ] Mensagem clara caso o amigo esteja usando uma revisão diferente da ROM (evita desync imediato).

### 2.3 Transporte P2P (`packages/netcode`)
- [ ] Conexão **WebRTC PeerConnection** usando servidores STUN públicos gratuitos + suporte opcional a credenciais TURN.
- [ ] `RTCDataChannel` configurado em modo não-ordenado e não-confiável (`ordered: false, maxRetransmits: 0`) para latência mínima estilo UDP.
- [ ] **Protocolo Binário Compacto (`ArrayBuffer`):**
  - Cabeçalho mínimo (tipo de pacote, frame atual, último frame confirmado pelo peer).
  - Envio redundante dos últimos *N* frames de input em cada pacote para recuperar automaticamente de perda de pacotes sem esperar retransmissão.
  - Pacotes de *Ping/Pong* para cálculo contínuo de RTT e Jitter.

### 2.4 Sincronização Delay-Based Inicial & Network HUD
- [ ] Início sincronizado da partida (mesma seed/estado inicial no frame 0).
- [ ] Modo *Lockstep / Delay-based* configurável (ex.: 1 a 6 frames) como base estável antes de ativar o rollback da Etapa 3.
- [ ] Controles sincronizados de partida: troca de lados, reset de partida, voltar para a sala e desconexão limpa.
- [ ] **Network HUD em tempo real:** Ping (RTT em ms), Jitter, Packet Loss %, FPS e Input Delay atual.

## Critérios de Conclusão (Definition of Done)
- [ ] Dois navegadores (em abas diferentes ou máquinas/redes diferentes) conectam via link `/room/:code`.
- [ ] Validação de hash da ROM impede iniciar com arquivos incompatíveis.
- [ ] Partida completa de Street Fighter III roda sincronizada do começo ao fim com ambos jogando P1 e P2.
- [ ] Network HUD exibe RTT, FPS e packet loss reais.
