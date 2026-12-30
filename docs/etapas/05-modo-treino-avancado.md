# Etapa 05 — Modo Treino Avançado ("Training Mode++")

> **Objetivo:** Superar o modo treino do Fightcade oferecendo ferramentas profissionais nativas no navegador, sem precisar baixar nem configurar scripts Lua externos.

## Escopo Detalhado

### 5.1 Atalhos & Estado de Treino
- [ ] Save/Load state instantâneo mapeável em botões do controle (Select / L3 / R3).
- [ ] Presets rápidos de posicionamento (Canto Esquerdo, Centro, Canto Direito).
- [ ] Auto-refill configurável de Vida, Barra de Super/Meter e barra de Stun.

### 5.2 Input Display Profissional
- [ ] Overlay de histórico vertical/horizontal de inputs (setas direcionais + ícones de soco/chute).
- [ ] Exibição exata da **duração em frames** de cada input (essencial para treinar *charge*, *parry* e *links* de 1 frame).
- [ ] Opção de exibir inputs de P1 e P2 simultaneamente.

### 5.3 Dummy Programável (Estilo Jogos Modernos)
- [ ] Gravação de até **5 slots independentes** de sequências de inputs para o boneco (P2).
- [ ] Reprodução manual, em loop ou **aleatória entre slots** (ideal para treinar defesa contra mixups e *oki*).
- [ ] Reversal automático no *wakeup* / *blockstun* / *hitstun*.
- [ ] Modos de defesa do dummy: *Sem Defesa*, *Defender Tudo*, *Defender após 1º Hit* (para testar combos reais) e *Aleatório*.
- [ ] Contador de hits, dano do combo e dano máximo.

### 5.4 API de Leitura de Memória (Hitboxes & Frame Data)
- [ ] Expor leitura segura da RAM do emulador para módulos TypeScript (`GameMemoryPlugin`).
- [ ] **Plugin Nativo para Street Fighter III: 3rd Strike:**
  - Desenho de **Hitboxes (ataque), Hurtboxes (vulnerabilidade), Pushboxes e Throwboxes** em overlay Canvas sobre o jogo.
  - Exibição de **Frame Advantage (+/-)** em tempo real, barra de stun numérica e indicador visual da janela de *Parry*.
- [ ] Arquitetura extensível para adicionar plugins de outros jogos (KOF98, ST, MvC, etc.).

## Critérios de Conclusão (Definition of Done)
- [ ] Jogador abre o Modo Treino de Street Fighter III com um clique.
- [ ] Input display com contagem de frames, gravação/reprodução de dummy e hitboxes/frame data funcionam a 60 FPS estáveis.
