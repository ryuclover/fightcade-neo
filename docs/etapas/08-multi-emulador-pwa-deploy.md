# Etapa 08 — Multi-Emulador, PWA, Plugins & Deploy Custo Zero

> **Objetivo:** Expandir o Fightcade Neo para múltiplos consoles/arcades, torná-lo instalável como aplicativo (Desktop/Mobile) e consolidar o deploy em produção com custo zero.

## Escopo Detalhado

### 8.1 Expansão de Emuladores WASM
- [ ] Carregamento sob demanda (*lazy loading*) de cores libretro adicionais conforme o jogo escolhido:
  - `Snes9x` — Super Nintendo (Super Mario Kart, Killer Instinct, Street Fighter II Turbo, etc.).
  - `Genesis Plus GX` — Mega Drive / Master System.
  - `Flycast` — Dreamcast / Naomi / Atomiswave (Marvel vs Capcom 2, Capcom vs SNK 2, Third Strike DC).
- [ ] Catálogo unificado com filtros por sistema, gênero e número de jogadores.

### 8.2 PWA & Experiência Desktop/Mobile
- [ ] Manifesto PWA + Service Worker para instalar o **Fightcade Neo** como app nativo no Windows/macOS/Linux/Android/iOS (janela própria fullscreen sem barra de navegador).
- [ ] Cache offline inteligente dos cores WASM e assets estáticos.
- [ ] Controle virtual *touch* customizável (posição, tamanho e opacidade) para celular/tablet (útil para assistir replays, treinar ou jogar casualmente).

### 8.3 Ecossistema de Plugins & Shaders
- [ ] Formato documentado para plugins da comunidade:
  - Pacotes de shaders GLSL (CRT Royale-lite, LCD, scanlines customizadas).
  - Scripts de memória para novos jogos (Hitboxes / Frame Data em TypeScript sandboxed).

### 8.4 Deploy Produção Custo Zero & Observabilidade
- [ ] **Vercel:** deploy automático via Git com headers `COOP`/`COEP`, cache agressivo de binários `.wasm` e compressão Brotli.
- [ ] **Backend Gratuito:** deploy do adaptador de sinalização/lobbies/ranked em **Cloudflare Workers** (ou **Supabase** Free Tier).
- [ ] **Monitoramento de Performance:** painel interno de diagnóstico (FPS médio, tempo de save state por core, taxa de sucesso P2P vs TURN).
- [ ] Guia completo de self-hosting para quem quiser rodar sua própria instância privada.

## Critérios de Conclusão (Definition of Done)
- [ ] Aplicação publicada em produção na Vercel funcionando com custo \$0/mês.
- [ ] Instalável como PWA, suportando múltiplos cores WASM e documentada para contribuidores.
