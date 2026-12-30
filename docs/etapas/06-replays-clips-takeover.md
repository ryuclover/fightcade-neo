# Etapa 06 — Replays Interativos, Clips & "Replay Takeover"

> **Objetivo:** Trazer para jogos clássicos de arcade os recursos mais elogiados dos jogos de luta modernos (SF6 / Tekken 8 / Guilty Gear Strive) direto no navegador.

## Escopo Detalhado

### 6.1 Formato de Replay Ultra-Compacto (`.fcn`)
- [ ] Gravação automática de todas as partidas online (e opcionalmente locais).
- [ ] Estrutura do arquivo `.fcn` (comprimido com gzip/deflate nativo do navegador):
  - Metadados: jogo, hash da ROM, versão do core, jogadores, placar, data, ping médio.
  - Stream de inputs frame-a-frame + checkpoints periódicos de save state (para permitir *seek* rápido!).
- [ ] Biblioteca local de replays no `IndexedDB` + botão de exportar/importar arquivo `.fcn` ou gerar link compartilhável.

### 6.2 Player de Replay Completo
- [ ] Linha do tempo interativa com marcadores de início de cada round e KOs.
- [ ] Controles de reprodução: Play/Pause, velocidades (`0.25x`, `0.5x`, `1x`, `2x`, `4x`) e **avanço frame-a-frame**.
- [ ] Ativar/desativar overlays de **Input Display** e **Hitboxes / Frame Data** durante o replay.

### 6.3 Replay Takeover (Assumir o Controle!)
- [ ] A qualquer momento durante um replay, clicar em **"Assumir P1"** ou **"Assumir P2"** (ou apertar um atalho no controle).
- [ ] O emulador entra instantaneamente em modo jogável naquele frame exato, mantendo os inputs originais do oponente reproduzidos do replay por alguns segundos!
- [ ] Atalho para **repetir exatamente aquele momento** (ex.: voltar 2 segundos antes do setup que você tomou e tentar dar *parry* ou punir de novo).

### 6.4 Exportador de Clips (WebM / MP4)
- [ ] Selecionar ponto de início e fim (In/Out) na timeline do replay.
- [ ] Renderização direta no navegador usando `Canvas.captureStream(60)` + `AudioWorklet` + `MediaRecorder` em 60 FPS.
- [ ] Download instantâneo pronto para enviar no Discord/YouTube sem precisar instalar OBS.

## Critérios de Conclusão (Definition of Done)
- [ ] Toda partida gera um replay `.fcn` reproduzível com timeline e controle de velocidade.
- [ ] Replay Takeover permite assumir o controle de qualquer lado e praticar a situação repetidamente.
- [ ] Exportação de clip gera vídeo fluido com áudio sincronizado direto pelo browser.
