# Etapa 04 — Lobbies, Desafios, Perfis & Espectadores

> **Objetivo:** Transformar o sistema de salas por link em uma plataforma completa com a experiência clássica do Fightcade — lobbies por jogo, lista de jogadores, chat, desafios e espectadores ao vivo.

## Escopo Detalhado

### 4.1 Interface Fightcade Neo (Lobbies por Jogo)
- [ ] Sidebar de canais/jogos (ex.: `#sfiii3n`, `#kof98`, `#ssf2t`, `#mvsc`) com contador de jogadores online e busca rápida.
- [ ] Painel de jogadores no lobby com:
  - Nickname, bandeira/região, indicador de conexão/ping estimado e status (*Disponível*, *Jogando*, *Treinando*, *Ausente*).
  - Filtros por disponibilidade, ping e busca por nome.
- [ ] Chat do lobby em tempo real com timestamps, menções (`@usuario`), anúncios de partidas iniciadas e resultados.

### 4.2 Sistema de Desafios & Placar
- [ ] Modal/Menu de desafio rápido ao clicar em um jogador:
  - Modos: **Casual (Livre)**, **FT2**, **FT3**, **FT5**, **FT10**.
- [ ] Notificação visual e sonora (configurável) para quem recebe o desafio, com timeout automático.
- [ ] Placar ao vivo sincronizado entre os jogadores e exibido no topo da tela e no lobby.

### 4.3 Perfis (Modo Convidado + Login Opcional)
- [ ] **Modo Convidado zero-fricção:** escolhe um nickname e joga imediatamente.
- [ ] **Conta Opcional (Supabase Auth — Discord / GitHub / Google):**
  - Avatar, bandeira, bio curta, mapeamento de controles salvo na nuvem e histórico pessoal de partidas.

### 4.4 Modo Espectador Ultra-Leve
- [ ] Listar partidas em andamento no lobby com botão **"Assistir"**.
- [ ] Espectadores entram com pequeno atraso de buffer (ex.: 1–2 segundos) recebendo **apenas o stream de inputs** (alguns KB/min) — renderizando o jogo nativamente a 60 FPS perfeitos no próprio navegador!
- [ ] Suporte a relay leve / árvore P2P para que múltiplos espectadores não sobrecarreguem os jogadores da partida.

## Critérios de Conclusão (Definition of Done)
- [ ] Jogadores podem entrar no lobby de Street Fighter III, conversar no chat, desafiar para uma FT3 e jogar com placar sincronizado.
- [ ] Terceiros conseguem clicar em "Assistir" e acompanhar a luta ao vivo sem causar lag nos jogadores.
