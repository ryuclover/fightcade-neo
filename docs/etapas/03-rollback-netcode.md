# Etapa 03 — Motor de Rollback Netcode Real (GGPO Web)

> **Objetivo:** Implementar rollback netcode verdadeiro no navegador, entregando a mesma responsividade do GGPO do Fightcade mesmo com ping alto ou oscilações de rede.

## Escopo Detalhado

### 3.1 Benchmark & Otimização de Save States (Foco em CPS3)
- [ ] Ferramenta interna de benchmark para medir tempo médio e p99 de `serialize()`, `unserialize()` e `runFrame()` no Street Fighter III.
- [ ] **Ring Buffer de Save States pré-alocado** (`Uint8Array` fixos para os últimos 10–12 frames) para eliminar alocações dinâmicas e pausas de *Garbage Collector*.
- [ ] Otimização do modo *fast-forward*: pular upload de textura WebGL e saída de áudio durante frames de re-simulação.

### 3.2 Engine de Rollback Determinística (`packages/netcode`)
- [ ] **Buffer Circular de Inputs:** armazenar inputs locais e remotos indexados por número de frame.
- [ ] **Predição de Inputs:** quando o input remoto do frame `F` ainda não chegou, prever repetindo o último input confirmado.
- [ ] **Detecção de Misprediction & Rollback:**
  - Quando o pacote remoto real chega e diverge do previsto no frame `F_err`, carregar o save state de `F_err`, aplicar os inputs corrigidos e re-simular até o frame atual.
- [ ] **Time Sync (Sincronia de Relógio):**
  - Medir vantagem de frames (*frame advantage*) entre P1 e P2.
  - Aplicar *micro-stalls* ou ajuste sutil de ritmo quando um jogador estiver adiantado em relação ao outro para evitar rollback assimétrico (*one-sided rollback*).

### 3.3 Input Delay Dinâmico & Detector de Desync
- [ ] Configuração de **Input Delay manual (0–6 frames)** ou **Auto-Delay** baseado no RTT da conexão.
- [ ] Limite máximo de rollback configurável (padrão 7–8 frames) com pausa automática caso a conexão caia temporariamente.
- [ ] **Anti-Desync em Tempo Real:**
  - Checksum rápido (xxHash / FNV-1a) da memória principal a cada 60 frames enviado no cabeçalho de rede.
  - Em caso de divergência, exibir alerta no HUD e oferecer/executar ressincronização por snapshot completo do host.

### 3.4 Suíte de Testes & Simulador de Rede
- [ ] Simulador de rede determinístico em testes unitários (latência fixa, jitter, perda de pacotes de 1% a 15% e reordenação).
- [ ] Teste de integridade garantindo que dois clientes sob rede degradada terminam no mesmo estado final de simulação.

## Critérios de Conclusão (Definition of Done)
- [ ] Partida de Street Fighter III jogável com 80–150ms de ping simulado e 2% de packet loss sem travamentos constantes.
- [ ] Network HUD exibe contador de **Rollback Frames** em tempo real.
- [ ] Testes unitários da engine de rollback passando 100% no simulador de rede.
