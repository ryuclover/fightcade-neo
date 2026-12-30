import { Nostalgist } from 'nostalgist';
import { InputBit, type EmulatorCoreId } from '@fightcade-neo/shared';
import type { InputProfile } from './input-manager.js';

const CORE_CACHE_NAME = 'fightcade-neo-wasm-cores-v1';
const CORE_CDN_BASE = 'https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch';

interface ResolvedCoreFiles {
  name: string;
  js: File;
  wasm: File;
  fromCache: boolean;
}

const inFlightCoreLoads = new Map<string, Promise<ResolvedCoreFiles | null>>();

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  void writer.write(copy).then(() => writer.close());
  const ab = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(ab);
}

/**
 * Minimal zero-dependency ZIP extractor for RetroArch Emscripten core bundles (.js + .wasm).
 */
async function extractCoreZipEntries(zipBytes: Uint8Array): Promise<{ js: Blob; wasm: Blob } | null> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  // Locate End of Central Directory (PK\x05\x06)
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBytes.byteLength - 65557);
  for (let i = zipBytes.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return null;

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder();

  let jsBlob: Blob | null = null;
  let wasmBlob: Blob | null = null;
  let ptr = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > zipBytes.byteLength || view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    const fileName = decoder.decode(zipBytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    const isJs = fileName.endsWith('_libretro.js');
    const isWasm = fileName.endsWith('_libretro.wasm');
    if (!isJs && !isWasm) continue;

    if (localHeaderOffset + 30 > zipBytes.byteLength || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      continue;
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const slice = zipBytes.subarray(dataStart, dataStart + compSize);

    let raw: Uint8Array;
    if (method === 0) {
      raw = slice;
    } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
      raw = await inflateRaw(slice);
    } else {
      return null;
    }
    const safeBytes = new Uint8Array(raw.byteLength);
    safeBytes.set(raw);
    if (isJs) jsBlob = new Blob([safeBytes.buffer], { type: 'application/javascript' });
    if (isWasm) wasmBlob = new Blob([safeBytes.buffer], { type: 'application/wasm' });
  }

  if (!jsBlob || !wasmBlob) return null;
  return { js: jsBlob, wasm: wasmBlob };
}

async function fetchAndCacheWasmCore(
  core: string,
  onProgress?: (percent: number, stage: string) => void
): Promise<ResolvedCoreFiles | null> {
  const jsCacheKey = `https://fightcade-neo.local/wasm-core/${core}_libretro.js`;
  const wasmCacheKey = `https://fightcade-neo.local/wasm-core/${core}_libretro.wasm`;

  // 1. Instant local Cache API lookup (survives Ctrl+F5 & browser restarts!)
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(CORE_CACHE_NAME);
      const [cachedJs, cachedWasm] = await Promise.all([cache.match(jsCacheKey), cache.match(wasmCacheKey)]);
      if (cachedJs && cachedWasm) {
        onProgress?.(68, `Core WASM "${core}" carregado do cache local!`);
        const [jsBlob, wasmBlob] = await Promise.all([cachedJs.blob(), cachedWasm.blob()]);
        return {
          name: core,
          js: new File([jsBlob], `${core}_libretro.js`, { type: 'application/javascript' }),
          wasm: new File([wasmBlob], `${core}_libretro.wasm`, { type: 'application/wasm' }),
          fromCache: true,
        };
      }
    } catch {
      // Cache API unavailable (e.g. private mode) — proceed to network
    }
  }

  // 2. Download core bundle with real byte-by-byte MB progress
  const url = `${CORE_CDN_BASE}/${core}_libretro.zip`;
  onProgress?.(36, `Conectando ao CDN para baixar core "${core}"...`);
  const resp = await fetch(url);
  if (!resp.ok) return null;

  const totalBytes = Number(resp.headers.get('content-length') ?? 0);
  let zipBytes: Uint8Array;
  if (resp.body) {
    const reader = resp.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    let lastEmit = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        const now = performance.now();
        if (now - lastEmit > 120) {
          lastEmit = now;
          const mbRecv = (received / (1024 * 1024)).toFixed(1);
          if (totalBytes > 0) {
            const pct = Math.min(1, received / totalBytes);
            const mbTot = (totalBytes / (1024 * 1024)).toFixed(1);
            onProgress?.(
              36 + Math.round(pct * 26),
              `Baixando core WASM "${core}": ${mbRecv} / ${mbTot} MB (${Math.round(pct * 100)}%)...`
            );
          } else {
            onProgress?.(48, `Baixando core WASM "${core}": ${mbRecv} MB...`);
          }
        }
      }
    }
    zipBytes = new Uint8Array(received);
    let offset = 0;
    for (const c of chunks) {
      zipBytes.set(c, offset);
      offset += c.byteLength;
    }
  } else {
    zipBytes = new Uint8Array(await resp.arrayBuffer());
  }

  onProgress?.(64, `Extraindo e salvando core WASM "${core}" no cache local...`);
  const extracted = await extractCoreZipEntries(zipBytes);
  if (!extracted) return null;

  // 3. Persist extracted .js & .wasm in Cache API so future boots take <1s (even after Ctrl+F5!)
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(CORE_CACHE_NAME);
      await Promise.all([
        cache.put(jsCacheKey, new Response(extracted.js, { headers: { 'Content-Type': 'application/javascript' } })),
        cache.put(wasmCacheKey, new Response(extracted.wasm, { headers: { 'Content-Type': 'application/wasm' } })),
      ]);
    } catch {
      // ignore quota/private-mode cache errors
    }
  }

  onProgress?.(68, `Core WASM "${core}" pronto e salvo em cache!`);
  return {
    name: core,
    js: new File([extracted.js], `${core}_libretro.js`, { type: 'application/javascript' }),
    wasm: new File([extracted.wasm], `${core}_libretro.wasm`, { type: 'application/wasm' }),
    fromCache: false,
  };
}

/**
 * Preloads & caches a Libretro WASM core in the background (e.g. while waiting in a Room)
 * so launching the match is near-instant.
 */
export function preloadWasmCore(core: string): Promise<void> {
  if (!core || core === 'neofighter') return Promise.resolve();
  if (!inFlightCoreLoads.has(core)) {
    const p = fetchAndCacheWasmCore(core).catch(() => null);
    inFlightCoreLoads.set(core, p);
    void p.finally(() => inFlightCoreLoads.delete(core));
  }
  return inFlightCoreLoads.get(core)!.then(() => undefined);
}

export const P2_BIT_TO_RETROARCH_BUTTON: ReadonlyArray<{ bit: number; button: string }> = [
  { bit: InputBit.UP, button: 'up' },
  { bit: InputBit.DOWN, button: 'down' },
  { bit: InputBit.LEFT, button: 'left' },
  { bit: InputBit.RIGHT, button: 'right' },
  { bit: InputBit.LP, button: 'y' },
  { bit: InputBit.MP, button: 'x' },
  { bit: InputBit.HP, button: 'l' },
  { bit: InputBit.LK, button: 'b' },
  { bit: InputBit.MK, button: 'a' },
  { bit: InputBit.HK, button: 'r' },
  { bit: InputBit.START, button: 'start' },
  { bit: InputBit.COIN, button: 'select' },
];

/**
 * Computes which RetroArch buttons transitioned pressed/released between two 16-bit input masks.
 */
export function diffInputMaskTransitions(
  prevMask: number,
  nextMask: number
): { pressed: string[]; released: string[] } {
  const changed = (prevMask ^ nextMask) & 0xffff;
  if (changed === 0) return { pressed: [], released: [] };
  const pressed: string[] = [];
  const released: string[] = [];
  for (const { bit, button } of P2_BIT_TO_RETROARCH_BUTTON) {
    if ((changed & bit) !== 0) {
      if ((nextMask & bit) !== 0) pressed.push(button);
      else released.push(button);
    }
  }
  return { pressed, released };
}

/**
 * Translates browser KeyboardEvent.code (e.g. "KeyW", "ShiftRight", "Enter", "ArrowUp")
 * into RetroArch's retroarch.cfg key names ("w", "rshift", "enter", "up").
 */
export function codeToRetroArchKey(code: string): string {
  if (!code) return 'nul';
  if (code.startsWith('Key')) return code.slice(3).toLowerCase();
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
    Enter: 'enter',
    Space: 'space',
    ShiftLeft: 'shift',
    ShiftRight: 'rshift',
    ControlLeft: 'ctrl',
    ControlRight: 'rctrl',
    AltLeft: 'alt',
    AltRight: 'ralt',
    Backspace: 'backspace',
    Tab: 'tab',
    Semicolon: 'semicolon',
    Quote: 'quote',
    Comma: 'comma',
    Period: 'period',
    Slash: 'slash',
    BracketLeft: 'leftbracket',
    BracketRight: 'rightbracket',
    Minus: 'minus',
    Equal: 'equals',
  };
  return map[code] ?? code.toLowerCase();
}

export interface EmulatorLogEntry {
  id: number;
  timestamp: number;
  level: 'info' | 'warn' | 'error';
  source: string;
  message: string;
}

export interface BootProgress {
  percent: number;
  stage: string;
  done: boolean;
  failed: boolean;
}

export interface NostalgistLaunchOptions {
  core: Exclude<EmulatorCoreId, 'neofighter'>;
  /** Exact shortname expected by libretro core (e.g. "sfiii3n.zip" for FBNeo!) */
  romFileName: string;
  romBlob: Blob;
  biosFiles?: { fileName: string; blob: Blob }[];
  canvas: HTMLCanvasElement;
  inputProfile?: InputProfile;
  /** When true (Lockstep P2P mode), P1 uses virtual non-colliding keys driven strictly via setPlayer1InputMask */
  virtualP1Inputs?: boolean;
  onLog?: (entry: Omit<EmulatorLogEntry, 'id'>) => void;
  onProgress?: (progress: BootProgress) => void;
}

/**
 * Real Libretro WebAssembly Emulator Core wrapper powered by Nostalgist.js.
 * Includes full-coverage Emscripten/RetroArch diagnostics, boot progress callbacks,
 * and `audio_sync: false` to prevent browser autoplay policies (e.g. Opera GX) from stalling frame 0.
 */
export class NostalgistWasmCore {
  private instance: Nostalgist | null = null;
  private isPaused = false;
  private isMuted = false;
  private lockstepActive = false;
  private activeCore: string | null = null;
  private lastP1Mask = 0;
  private lastP2Mask = 0;

  public async launch(options: NostalgistLaunchOptions): Promise<void> {
    await this.destroy();

    const emit = (level: EmulatorLogEntry['level'], source: string, message: string) => {
      options.onLog?.({ timestamp: Date.now(), level, source, message });
    };
    const progress = (percent: number, stage: string, done = false, failed = false) => {
      options.onProgress?.({ percent, stage, done, failed });
    };

    const t0 = performance.now();
    progress(35, `Baixando/carregando core WASM "${options.core}"...`);
    emit(
      'info',
      'engine',
      `Inicializando core "${options.core}" com ROM "${options.romFileName}" (${(options.romBlob.size / (1024 * 1024)).toFixed(2)} MB)...`
    );

    if (options.biosFiles && options.biosFiles.length > 0) {
      emit('info', 'engine', `BIOS anexadas: ${options.biosFiles.map((b) => b.fileName).join(', ')}`);
    }

    const onContextLost = (e: Event) => {
      emit('error', 'webgl', `WebGL context LOST: ${e.type}`);
    };
    options.canvas.addEventListener('webglcontextlost', onContextLost);

    const kb = options.inputProfile?.keyboard;
    const p1VirtualBindings: Record<string, string | boolean> = {
      input_autodetect_enable: false,
      input_player1_up: 'up',
      input_player1_down: 'down',
      input_player1_left: 'left',
      input_player1_right: 'right',
      input_player1_y: 'z',
      input_player1_x: 'x',
      input_player1_l: 'c',
      input_player1_b: 'v',
      input_player1_a: 'b',
      input_player1_r: 'n',
      input_player1_start: 'm',
      input_player1_select: 'tab',
    };
    const p1DirectBindings: Record<string, string | boolean> = kb
      ? {
          input_autodetect_enable: true,
          input_player1_up: codeToRetroArchKey(kb.UP),
          input_player1_down: codeToRetroArchKey(kb.DOWN),
          input_player1_left: codeToRetroArchKey(kb.LEFT),
          input_player1_right: codeToRetroArchKey(kb.RIGHT),
          // 6-button Capcom arcade layout in FBNeo libretro (LP=Y, MP=X, HP=L, LK=B, MK=A, HK=R)
          input_player1_y: codeToRetroArchKey(kb.LP),
          input_player1_x: codeToRetroArchKey(kb.MP),
          input_player1_l: codeToRetroArchKey(kb.HP),
          input_player1_b: codeToRetroArchKey(kb.LK),
          input_player1_a: codeToRetroArchKey(kb.MK),
          input_player1_r: codeToRetroArchKey(kb.HK),
          input_player1_start: codeToRetroArchKey(kb.START),
          input_player1_select: codeToRetroArchKey(kb.COIN),
        }
      : {};
    const inputBindings: Record<string, string | boolean> = {
      ...(options.virtualP1Inputs ? p1VirtualBindings : p1DirectBindings),
      // Dedicated non-colliding keys for Player 2 remote WebRTC input injection
      // (Use pageup/pagedown/home/end — Nostalgist maps keypad* to Digit* instead of Numpad*)
      input_player2_up: 'pageup',
      input_player2_down: 'pagedown',
      input_player2_left: 'home',
      input_player2_right: 'end',
      input_player2_y: 'f2',
      input_player2_x: 'f3',
      input_player2_l: 'f4',
      input_player2_b: 'f5',
      input_player2_a: 'f6',
      input_player2_r: 'f7',
      input_player2_start: 'f8',
      input_player2_select: 'f9',
      // Disable default RetroArch hotkeys on normal letter keys so WASD/UIOP/JKL never trigger rewind/pause/screenshot
      input_toggle_fast_forward: 'nul',
      input_hold_fast_forward: 'nul',
      input_pause_toggle: 'nul',
      input_reset: 'nul',
      input_exit_emulator: 'nul',
      input_menu_toggle: 'f1',
    };

    this.activeCore = options.core;
    let fatalQuitError: string | null = null;
    try {
      // Load core from permanent Cache API (instant even after Ctrl+F5!) or download with real MB progress
      let resolvedCore: string | { name: string; js: File; wasm: File } = options.core;
      try {
        const cached =
          inFlightCoreLoads.get(options.core) ??
          fetchAndCacheWasmCore(options.core, (pct, stg) => progress(pct, stg));
        const files = await cached;
        if (files) {
          resolvedCore = { name: files.name, js: files.js, wasm: files.wasm };
          emit(
            'info',
            'cache',
            files.fromCache
              ? `Core "${options.core}" carregado do Cache API local (${((performance.now() - t0) / 1000).toFixed(2)}s).`
              : `Core "${options.core}" baixado e salvo no Cache API local (${((performance.now() - t0) / 1000).toFixed(1)}s).`
          );
        }
      } catch (cacheErr) {
        emit('warn', 'cache', `Fallback para loader padrão do Nostalgist: ${String(cacheErr)}`);
      }

      this.instance = await Nostalgist.launch({
        element: options.canvas,
        core: resolvedCore,
        rom: { fileName: options.romFileName, fileContent: options.romBlob },
        bios: options.biosFiles?.map((b) => ({ fileName: b.fileName, fileContent: b.blob })),
        retroarchConfig: {
          rewind_enable: false,
          video_smooth: false,
          video_vsync: true,
          stdin_cmd_enable: true,
          // CRITICAL: prevent Opera GX / Chrome suspended AudioContext from blocking RetroArch main loop!
          audio_sync: false,
          audio_latency: 48,
          log_verbosity: true,
          frontend_log_level: 0,
          libretro_log_level: 0,
          ...inputBindings,
        },
        emscriptenModule: {
          onAbort(what: unknown) {
            fatalQuitError = `WASM ABORT: ${String(what)}`;
            emit('error', 'emscripten', fatalQuitError);
            progress(100, fatalQuitError, true, true);
          },
          quit(status: number, toThrow: unknown) {
            const detail =
              toThrow instanceof Error
                ? `${toThrow.name}: ${toThrow.message}\n${toThrow.stack ?? ''}`
                : toThrow
                  ? String(toThrow)
                  : 'sem exceção';
            if (status !== 0) {
              fatalQuitError = `RetroArch quit(status=${status}): ${toThrow instanceof Error ? toThrow.message : detail}`;
              progress(100, fatalQuitError, true, true);
            }
            emit(status === 0 ? 'info' : 'error', 'emscripten', `RetroArch quit(status=${status}): ${detail}`);
          },
        } as Record<string, unknown>,
        style: {
          width: '100%',
          height: '100%',
        },
        beforeLaunch(nostalgist) {
          progress(72, 'Core WASM carregado — montando ROM no FS virtual...');
          // Fix AdBlock/Eyeo infinite recursion with Nostalgist's recordGlobalDOMEventListeners:
          // AdBlock installs a getter on EventTarget.prototype.addEventListener that recurses if called
          // after overwriting window/document.addEventListener. Binding originalAdd once eliminates it!
          try {
            const emu = nostalgist.getEmulator() as unknown as {
              recordGlobalDOMEventListeners?: () => void;
              globalDOMEventListeners?: Map<EventTarget, Record<string, EventListenerOrEventListenerObject>>;
            };
            if (emu && typeof emu.recordGlobalDOMEventListeners === 'function') {
              emu.recordGlobalDOMEventListeners = () => {
                for (const eventTarget of [globalThis, document] as EventTarget[]) {
                  const originalAdd = eventTarget.addEventListener.bind(eventTarget);
                  (eventTarget as unknown as { addEventListener: EventTarget['addEventListener'] }).addEventListener = (
                    ...args: Parameters<EventTarget['addEventListener']>
                  ) => {
                    const [type, listener] = args;
                    if (emu.globalDOMEventListeners && listener) {
                      const value = emu.globalDOMEventListeners.get(eventTarget) || {};
                      value[type] = listener;
                      emu.globalDOMEventListeners.set(eventTarget, value);
                    }
                    return originalAdd(...args);
                  };
                }
              };
            }
          } catch {
            // fallback to default if internal structure changes
          }
          try {
            const mod = nostalgist.getEmscriptenModule();
            const contentFiles = mod.FS?.readdir?.('/home/web_user/retroarch/userdata/content') ?? [];
            emit(
              'info',
              'fs',
              `FS virtual pronto (${((performance.now() - t0) / 1000).toFixed(1)}s). Conteúdo: [${contentFiles.filter((f: string) => f !== '.' && f !== '..').join(', ')}]`
            );
          } catch (err) {
            emit('warn', 'fs', `Não foi possível listar FS virtual: ${String(err)}`);
          }
          progress(85, 'Executando RetroArch callMain() e iniciando placa arcade...');
        },
        onLaunch() {
          emit(
            'info',
            'engine',
            `RetroArch onLaunch concluído em ${((performance.now() - t0) / 1000).toFixed(1)}s.`
          );
          progress(95, 'Placa iniciada — aguardando primeiros frames de vídeo (CPS3 leva ~5–10s)...');
        },
        onLog({ level, message, source }) {
          const isBenignProbe = /No romset found at|Skipping SRAM|Cannot push NULL/i.test(message);
          const mapped: EmulatorLogEntry['level'] =
            !isBenignProbe && (level === 'error' || /romset is unknown|missing|failed|invalid|abort/i.test(message))
              ? 'error'
              : level === 'warn' || /warn/i.test(message)
                ? 'warn'
                : 'info';
          emit(mapped, source || options.core, message);
        },
      });
    } catch (err) {
      options.canvas.removeEventListener('webglcontextlost', onContextLost);
      progress(100, 'Falha ao iniciar o core WASM', true, true);
      throw err;
    }

    if (fatalQuitError) {
      progress(100, fatalQuitError, true, true);
      throw new Error(fatalQuitError);
    }

    emit('info', 'engine', `Core "${options.core}" ativo (${((performance.now() - t0) / 1000).toFixed(1)}s).`);
    progress(100, `Core "${options.core}" ativo — clique na tela para foco/áudio`, true, false);
    this.isPaused = false;
  }

  /**
   * Injects Player 1 16-bit input bitmask transitions (used in deterministic Lockstep P2P mode).
   */
  public setPlayer1InputMask(nextMask: number): void {
    if (!this.instance || nextMask === this.lastP1Mask) return;
    const { pressed, released } = diffInputMaskTransitions(this.lastP1Mask, nextMask);
    this.lastP1Mask = nextMask;
    for (const button of pressed) {
      try {
        this.instance.pressDown({ button, player: 1 });
      } catch {
        // ignore
      }
    }
    for (const button of released) {
      try {
        this.instance.pressUp({ button, player: 1 });
      } catch {
        // ignore
      }
    }
  }

  /**
   * Injects remote Player 2 16-bit input bitmask transitions directly into FBNeo / RetroArch.
   */
  public setPlayer2InputMask(nextMask: number): void {
    if (!this.instance || nextMask === this.lastP2Mask) return;
    const { pressed, released } = diffInputMaskTransitions(this.lastP2Mask, nextMask);
    this.lastP2Mask = nextMask;
    for (const button of pressed) {
      try {
        this.instance.pressDown({ button, player: 2 });
      } catch {
        // ignore if core not accepting input yet
      }
    }
    for (const button of released) {
      try {
        this.instance.pressUp({ button, player: 2 });
      } catch {
        // ignore
      }
    }
  }

  /**
   * Enters RetroArch-native deterministic lockstep: resets the arcade board to exact Frame 0
   * and pauses via RetroArch's native _cmd_pause (keeps WebGL rAF & audio alive, unlike pauseMainLoop!).
   */
  public enterDeterministicLockstep(): boolean {
    if (!this.instance) return false;
    try {
      const mod = this.instance.getEmscriptenModule() as unknown as {
        _cmd_reset?: () => void;
        _cmd_pause?: () => void;
        EmscriptenSendCommand?: (cmd: string) => void;
      };
      if (typeof mod._cmd_reset === 'function') mod._cmd_reset();
      else this.instance.sendCommand('RESET');
      if (typeof mod._cmd_pause === 'function') mod._cmd_pause();
      else this.instance.sendCommand('PAUSE_TOGGLE');
      this.lockstepActive = true;
      this.lastP1Mask = 0;
      this.lastP2Mask = 0;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Advances RetroArch/FBNeo by EXACTLY 1 deterministic frame via native FRAMEADVANCE command.
   */
  public stepOneDeterministicFrame(): boolean {
    if (!this.instance) return false;
    try {
      const mod = this.instance.getEmscriptenModule() as unknown as {
        EmscriptenSendCommand?: (cmd: string) => void;
      };
      if (typeof mod.EmscriptenSendCommand === 'function') {
        mod.EmscriptenSendCommand('FRAMEADVANCE');
        return true;
      }
      this.instance.sendCommand('FRAMEADVANCE');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Stops Emscripten's automatic rAF main loop (legacy helper).
   */
  public enterLockstepMode(): boolean {
    return this.enterDeterministicLockstep();
  }

  /**
   * Advances the RetroArch/FBNeo core by 1 frame (legacy alias).
   */
  public stepOneFrame(): boolean {
    return this.stepOneDeterministicFrame();
  }

  public isRunning(): boolean {
    return this.instance !== null;
  }

  public getCoreName(): string | null {
    return this.activeCore;
  }

  /**
   * Captures a live MediaStream of the emulator's WebAudio output (OpenAL / RetroArch)
   * so Host-Stream P2P can stream both video AND game audio to P2 and spectators.
   */
  public getAudioStream(): MediaStream | null {
    if (!this.instance) return null;
    try {
      const ems = this.instance.getEmscripten() as unknown as Record<string, unknown>;
      const mod = this.instance.getEmscriptenModule() as unknown as Record<string, unknown>;
      for (const root of [ems, mod]) {
        if (!root) continue;
        const al = root.AL as {
          currentCtx?: { audioCtx?: AudioContext; gain?: AudioNode };
        } | undefined;
        if (al?.currentCtx?.audioCtx && al.currentCtx.gain) {
          const dest = al.currentCtx.audioCtx.createMediaStreamDestination();
          al.currentCtx.gain.connect(dest);
          return dest.stream;
        }
      }
    } catch {
      // ignore if audio driver doesn't expose a gain node
    }
    return null;
  }

  /**
   * Mutes or unmutes the RetroArch/FBNeo WASM emulator audio directly via OpenAL gain / AudioContext.
   */
  public setMuted(muted: boolean): void {
    this.isMuted = muted;
    if (!this.instance) return;
    let handledByGain = false;
    try {
      const ems = this.instance.getEmscripten() as unknown as Record<string, unknown>;
      const mod = this.instance.getEmscriptenModule() as unknown as Record<string, unknown>;
      for (const root of [ems, mod]) {
        if (!root) continue;
        const al = root.AL as {
          currentCtx?: { gain?: GainNode };
          contexts?: Record<string, { gain?: GainNode }>;
        } | undefined;
        if (al?.currentCtx?.gain?.gain) {
          al.currentCtx.gain.gain.value = muted ? 0 : 1;
          handledByGain = true;
        }
        if (al?.contexts) {
          for (const ctx of Object.values(al.contexts)) {
            if (ctx?.gain?.gain) {
              ctx.gain.gain.value = muted ? 0 : 1;
              handledByGain = true;
            }
          }
        }
      }
    } catch {
      // fallback to AudioContext suspend/resume below
    }
    if (!handledByGain) {
      for (const ctx of this.getEmscriptenAudioContexts()) {
        if (muted && ctx.state === 'running') {
          void ctx.suspend().catch(() => {});
        } else if (!muted && !this.isPaused && ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
      }
    }
  }

  private getEmscriptenAudioContexts(): AudioContext[] {
    if (!this.instance) return [];
    const found = new Set<AudioContext>();
    try {
      const ems = this.instance.getEmscripten() as unknown as Record<string, unknown>;
      const mod = this.instance.getEmscriptenModule() as unknown as Record<string, unknown>;
      for (const root of [ems, mod]) {
        if (!root) continue;
        const al = root.AL as { currentCtx?: { audioCtx?: AudioContext }; contexts?: Record<string, { audioCtx?: AudioContext }> } | undefined;
        if (al?.currentCtx?.audioCtx) found.add(al.currentCtx.audioCtx);
        if (al?.contexts) {
          for (const ctx of Object.values(al.contexts)) {
            if (ctx?.audioCtx) found.add(ctx.audioCtx);
          }
        }
        const sdl2 = root.SDL2 as { audioContext?: AudioContext } | undefined;
        if (sdl2?.audioContext) found.add(sdl2.audioContext);
        const ra = root.RA as { context?: AudioContext } | undefined;
        if (ra?.context) found.add(ra.context);
      }
    } catch {
      // ignore
    }
    return Array.from(found);
  }

  public pause(): void {
    if (!this.instance || this.isPaused) return;
    this.isPaused = true;
    // Use RetroArch's native PAUSE_TOGGLE (via Nostalgist) — NEVER call Emscripten's
    // Browser.mainLoop.pause()/pauseMainLoop(), which permanently kills WebGL rAF on resume!
    if (!this.lockstepActive) {
      try {
        this.instance.pause();
      } catch {
        // ignore
      }
    }
    for (const ctx of this.getEmscriptenAudioContexts()) {
      if (ctx.state === 'running') {
        void ctx.suspend().catch(() => {});
      }
    }
  }

  public resume(): void {
    if (!this.instance || !this.isPaused) return;
    this.isPaused = false;
    if (!this.isMuted) {
      for (const ctx of this.getEmscriptenAudioContexts()) {
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
      }
    }
    if (!this.lockstepActive) {
      try {
        this.instance.resume();
      } catch {
        // ignore
      }
    }
  }

  public restart(): void {
    this.instance?.restart();
  }

  public async saveState(): Promise<Uint8Array> {
    if (!this.instance) throw new Error('WASM core is not running');
    const { state } = await this.instance.saveState();
    const buf = await state.arrayBuffer();
    return new Uint8Array(buf);
  }

  public async loadState(bytes: Uint8Array): Promise<void> {
    if (!this.instance) throw new Error('WASM core is not running');
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await this.instance.loadState(new Blob([copy.buffer]));
  }

  public async destroy(): Promise<void> {
    if (this.instance) {
      try {
        this.instance.exit({ removeCanvas: false });
      } catch {
        // ignore cleanup error
      }
      this.instance = null;
      this.activeCore = null;
      this.isPaused = false;
      this.lockstepActive = false;
      this.lastP1Mask = 0;
      this.lastP2Mask = 0;
    }
  }
}
