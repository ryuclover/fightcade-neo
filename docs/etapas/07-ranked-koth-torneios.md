# Etapa 07 — Competitivo, Salas "King of the Hill" & Torneios

> **Objetivo:** Elevar a experiência social entre amigos e a cena competitiva com salas estilo arcade (múltiplas máquinas + fila), sistema Ranked e torneios inteiros dentro do site.

## Escopo Detalhado

### 7.1 Salas Privadas "King of the Hill" (Estilo ArcSys / SF6)
- [ ] Sala privada com amigos contendo:
  - Fila de jogadores (*Winner Stays* / *Loser Stays* / rotação livre).
  - Todos os demais membros da sala assistem automaticamente à partida atual como espectadores (stream leve de inputs).
  - Opção de múltiplas "máquinas" (cabinets) na mesma sala para grupos maiores.
- [ ] **Chat de Voz Opcional (WebRTC Audio):** push-to-talk ou microfone aberto com controle de volume individual por amigo.

### 7.2 Sistema Ranked (Glicko-2 / Elo)
- [ ] Cálculo de rating por jogo com patentes visuais (`E`, `D`, `C`, `B`, `A`, `S`).
- [ ] Fila de matchmaking automático com filtros de:
  - Faixa de rank.
  - Ping máximo aceitável e estabilidade (jitter).
- [ ] Histórico de confrontos (*Head-to-Head* contra amigos), taxa de vitória por personagem/jogo e Leaderboards sazonais.

### 7.3 Torneios Integrados no Browser
- [ ] Criador de torneios por link:
  - Formatos: *Single Elimination*, *Double Elimination* (Winners/Losers) e *Round Robin*.
  - Configuração de FT2/FT3 e Finals em FT3/FT5.
- [ ] Fluxo automatizado:
  - Check-in de participantes, geração da chave visual interativa e chamada automática dos jogadores para a sala da partida.
  - Registro automático do placar na chave ao fim da série.
- [ ] **Modo Streamer (OBS Browser Source):** URL dedicada limpa para colocar placar, nomes dos jogadores e chave ao vivo no OBS.

## Critérios de Conclusão (Definition of Done)
- [ ] Grupo de 4+ amigos consegue abrir uma sala *King of the Hill*, jogar em fila com espectadores automáticos e chat de voz opcional.
- [ ] Torneio de 4 ou 8 jogadores roda do check-in até a grande final com chave atualizada automaticamente.
