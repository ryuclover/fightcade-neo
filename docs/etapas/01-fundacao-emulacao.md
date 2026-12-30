# Etapa 01 — Fundação & Emulação Local de Alta Performance

> **Objetivo:** Abrir o navegador, arrastar `sfiii3n.zip` uma única vez e jogar **Street Fighter III: 3rd Strike** a 60 FPS cravados com teclado ou controle/arcade stick.

## Escopo Detalhado

### 1.1 Estrutura do Monorepo
- [ ] Inicializar workspace (`package.json` com workspaces npm/pnpm + TypeScript strict).
- [ ] Criar `apps/web` (Vite + React + TypeScript).
- [ ] Criar `packages/engine` (engine de emulação 100% desacoplada do React).
- [ ] Criar `packages/shared` (catálogo inicial de jogos, tipos e metadados de ROMs).
- [ ] Configurar headers `COOP` / `COEP` no `vite.config.ts` e `vercel.json`.

### 1.2 Integração do Core `FBNeo` (WASM)
- [ ] Carregar core `fbneo_libretro` em WebAssembly (via worker ou módulo isolado com controle direto de frame).
- [ ] Implementar interface unificada `EmulatorCore`:
  - `loadRom(romBytes, biosBytes?)`
  - `runFrame(p1InputMask, p2InputMask)`
  - `serialize(): Uint8Array`
  - `unserialize(state: Uint8Array): void`
  - `getVideoFrame()` / `getAudioSamples()`
  - `reset()` / `destroy()`
- [ ] Suporte a ROMs CPS3 (`sfiii3n.zip`), CPS1/2 (`sfa3.zip`, `ssf2t.zip`, `mvsc.zip`) e Neo Geo (`kof98.zip` + `neogeo.zip`).

### 1.3 ROM Vault Local (`IndexedDB`)
- [ ] Drag-and-drop de arquivos `.zip` (ROMs e BIOS).
- [ ] Cálculo automático de hash SHA-256 / CRC32 para reconhecer o jogo automaticamente.
- [ ] Armazenamento persistente no `IndexedDB` (não precisa reenviar ao recarregar a página).
- [ ] Tela de biblioteca mostrando quais jogos estão disponíveis localmente ("Pronto para jogar" vs "Falta ROM").

### 1.4 Pipeline de Vídeo (WebGL2) & Áudio (`AudioWorklet`)
- [ ] Canvas WebGL2 com modos de escala: *Pixel Perfect*, *Integer Scaling*, *Aspect 4:3* e *Fullscreen*.
- [ ] Shaders leves opcionais: *Sharp Bilinear*, *Scanlines* e *CRT clássico*.
- [ ] Áudio via `AudioWorklet` com ring buffer estável e controle de volume / mute.

### 1.5 Sistema de Input Nível Competitivo
- [ ] Polling síncrono por frame para **Teclado** e **Gamepad API** (USB/Bluetooth/Arcade Sticks).
- [ ] Tela de remapeamento visual de botões (por jogo e perfil global).
- [ ] Macros de botões simultâneos (ex.: `3P`, `3K`, `LP+LK` para Throw, `MP+MK` para Universal Overhead).
- [ ] **SOCD Cleaner** configurável:
  - `Neutral` (Esquerda + Direita = Neutro; Cima + Baixo = Neutro — padrão Capcom Pro Tour).
  - `Up-Priority` (Cima + Baixo = Cima).
  - `Last-Input` (última direção pressionada vence).

## Critérios de Conclusão (Definition of Done)
- [ ] `sfiii3n.zip` carrega, salva no `IndexedDB` e reabre instantaneamente no reload.
- [ ] Jogo roda a **60 FPS estáveis** sem estalos no áudio.
- [ ] Controle USB/Bluetooth e teclado funcionam com remapeamento salvo e SOCD Cleaner ativo.
- [ ] `serialize()` e `unserialize()` funcionam corretamente via atalhos locais (F5 / F8) sem travar.
