import React, { useEffect, useRef, useState } from 'react';
import {
  InputBit,
  matchGameByFileName,
  type GameCatalogEntry,
  type NetworkStats,
  type ReplayFile,
  type RoomState,
  type ShaderPreset,
} from '@fightcade-neo/shared';
import {
  ArcadeAudioEngine,
  BUILTIN_SHADERS,
  ClipExporter,
  decodeReplayCheckpoint,
  FBNeoGgpoCore,
  flattenMergedArcadeZip,
  getSessionEphemeralRomAsync,
  InputManager,
  isCustomGgpoCoreAvailable,
  NeoFighterCore,
  NostalgistWasmCore,
  ReplayRecorder,
  saveReplayToLibrary,
  setSessionEphemeralRom,
  TrainingModeController,
  zipBlobHasSubfolder,
  type BootProgress,
  type DummyGuardMode,
  type EmulatorLogEntry,
  type InputHistoryEntry,
  type InputProfile,
  type RomVault,
} from '@fightcade-neo/engine';
import {
  benchmarkSaveStates,
  type SaveStateBenchmark,
} from '@fightcade-neo/netcode';
import type { LiveRtcTelemetry, P2PRoomSession, StreamQualityPreset } from '../services/p2p-network.js';
import {
  Activity,
  ArrowLeft,
  Camera,
  Copy,
  Dumbbell,
  FastForward,
  Gamepad2,
  Gauge,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Save,
  SkipForward,
  Smartphone,
  Sparkles,
  Square,
  Terminal,
  Volume2,
  VolumeX,
} from 'lucide-react';

export interface ArenaSession {
  game: GameCatalogEntry;
  mode: 'local' | 'training' | 'online' | 'spectator' | 'replay';
  transportMode?: 'host-stream' | 'rollback';
  selfId?: string;
  room?: RoomState;
  p2pRoom?: P2PRoomSession;
  localRole?: 'p1' | 'p2' | 'spectator';
  localHasRom?: boolean;
  initialRttMs?: number;
  peerId?: string;
  isInitiator?: boolean;
  replay?: ReplayFile;
}

interface ArenaViewProps {
  session: ArenaSession;
  vault: RomVault;
  inputProfile: InputProfile;
  selfName: string;
  onExit: () => void;
  onOpenControls: () => void;
  onReplaySaved: () => void;
  onThumbnailCapture?: (dataUrl: string) => void;
}

export const ArenaView: React.FC<ArenaViewProps> = ({
  session,
  vault,
  inputProfile,
  selfName,
  onExit,
  onOpenControls,
  onReplaySaved,
  onThumbnailCapture,
}) => {
  const stageWrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hitboxCanvasRef = useRef<HTMLCanvasElement>(null);

  const neoCoreRef = useRef<NeoFighterCore | null>(null);
  const wasmCoreRef = useRef<NostalgistWasmCore | null>(null);
  const ggpoCoreRef = useRef<FBNeoGgpoCore | null>(null);
  const ggpoRestartRef = useRef<((broadcast: boolean) => void) | null>(null);
  const inputMgrRef = useRef<InputManager | null>(null);
  const trainingRef = useRef<TrainingModeController>(new TrainingModeController());
  const audioRef = useRef<ArcadeAudioEngine>(new ArcadeAudioEngine());
  const recorderRef = useRef<ReplayRecorder>(new ReplayRecorder());
  const clipExporterRef = useRef<ClipExporter>(new ClipExporter());
  const remoteP2InputRef = useRef(0);

  // In Host-Stream mode, the player who actually owns the ROM hosts the emulator/stream
  // (even after swapping P1 <-> P2 sides!), preventing "ROM ausente no Vault" errors.
  const canHostRom = session.localHasRom ?? (session.localRole === 'p1');
  const isHostStreamViewer =
    (session.mode === 'online' || session.mode === 'spectator') &&
    session.transportMode === 'host-stream' &&
    (session.localRole === 'spectator' || !canHostRom);
  const isHostStreamHost =
    session.mode === 'online' &&
    session.transportMode === 'host-stream' &&
    session.localRole !== 'spectator' &&
    canHostRom;
  const isWasmLockstep =
    session.mode === 'online' &&
    session.transportMode === 'rollback' &&
    !session.game.builtIn &&
    Boolean(session.p2pRoom);

  const [relayPeersCount, setRelayPeersCount] = useState(0);
  const [udpActive, setUdpActive] = useState(false);
  const [syncCount, setSyncCount] = useState(0);
  const manualSyncRef = useRef<(() => void) | null>(null);
  const [rtcTelemetry, setRtcTelemetry] = useState<LiveRtcTelemetry | null>(null);
  const [usingWasm, setUsingWasm] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string>('Inicializando engine 60 FPS...');
  const [logs, setLogs] = useState<EmulatorLogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [bootProgress, setBootProgress] = useState<BootProgress>({
    percent: 0,
    stage: 'Preparando...',
    done: false,
    failed: false,
  });
  const [hideLoadingOverlay, setHideLoadingOverlay] = useState(false);
  const [gameFocused, setGameFocused] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [pausedBy, setPausedBy] = useState<string | null>(null);
  const pausedRef = useRef(false);

  const pauseGame = (broadcast = true, byName: string = selfName) => {
    pausedRef.current = true;
    setIsPaused(true);
    setPausedBy(byName);
    setGameFocused(false);
    wasmCoreRef.current?.pause();
    if (broadcast && session.p2pRoom) {
      session.p2pRoom.sendPauseState(true, byName);
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
  };

  const resumeGame = (broadcast = true) => {
    pausedRef.current = false;
    setIsPaused(false);
    setPausedBy(null);
    setGameFocused(true);
    wasmCoreRef.current?.resume();
    ggpoCoreRef.current?.resumeAudio();
    if (broadcast && session.p2pRoom) {
      session.p2pRoom.sendPauseState(false, selfName);
    }
    canvasRef.current?.focus();
  };

  // Sync pause / resume + synced restart + live WebRTC telemetry over P2P
  useEffect(() => {
    const p2pRoom = session.p2pRoom;
    if (!p2pRoom) return;
    p2pRoom.onRemotePauseState = (paused, byNickname) => {
      if (paused) {
        pauseGame(false, byNickname);
      } else {
        resumeGame(false);
      }
    };
    p2pRoom.onRemoteRestartMatch = (byNickname) => {
      if (ggpoRestartRef.current) {
        ggpoRestartRef.current(false);
        setStatusBanner(`Jogo reiniciado em sincronia GGPO por ${byNickname}!`);
      } else if (ggpoCoreRef.current) {
        ggpoCoreRef.current.reset();
        setStatusBanner(`Jogo reiniciado por ${byNickname}!`);
      } else if (wasmCoreRef.current?.isRunning()) {
        wasmCoreRef.current.restart();
        setStatusBanner(`Jogo reiniciado por ${byNickname}!`);
      } else if (neoCoreRef.current) {
        neoCoreRef.current.reset();
        setStatusBanner(`Luta reiniciada por ${byNickname}!`);
      }
    };
    const statsTimer = setInterval(() => {
      void p2pRoom.getLiveTelemetry().then((t) => {
        if (t) setRtcTelemetry(t);
      });
    }, 2500);
    return () => {
      clearInterval(statsTimer);
      p2pRoom.onRemotePauseState = undefined;
      p2pRoom.onRemoteRestartMatch = undefined;
    };
  }, [session.p2pRoom, selfName]);

  // Track Fullscreen & ESC key to pause game + exit Game Focus / Fullscreen cleanly
  const wasFullscreenRef = useRef(false);
  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (active) {
        wasFullscreenRef.current = true;
        pausedRef.current = false;
        setIsPaused(false);
        setGameFocused(true);
        wasmCoreRef.current?.resume();
      } else if (wasFullscreenRef.current) {
        wasFullscreenRef.current = false;
        // Browser intercepts ESC to exit fullscreen without firing keydown — pause automatically here too!
        pauseGame();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        if (pausedRef.current) {
          resumeGame();
        } else {
          pauseGame();
        }
        return;
      }
      // Prevent browser scrolling / spacebar page jump while focused on the game
      if (gameFocused && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown, { capture: true });
    };
  }, [gameFocused]);

  const enterGameFocus = () => {
    resumeGame();
  };

  const toggleFullscreen = async () => {
    if (!stageWrapperRef.current) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    } else {
      await stageWrapperRef.current.requestFullscreen().catch(() => {});
      resumeGame();
    }
  };

  // Auto-fade out the loading overlay once WASM finishes booting cleanly
  useEffect(() => {
    if (bootProgress.done && !bootProgress.failed) {
      const t = setTimeout(() => setHideLoadingOverlay(true), 1200);
      return () => clearTimeout(t);
    }
    setHideLoadingOverlay(false);
  }, [bootProgress.done, bootProgress.failed]);
  const [fbneoShortnameOverride, setFbneoShortnameOverride] = useState<string>('');
  const [bootNonce, setBootNonce] = useState(0);
  const logSeqRef = useRef(0);

  const pushLog = (level: EmulatorLogEntry['level'], source: string, message: string) => {
    const entry: EmulatorLogEntry = {
      id: ++logSeqRef.current,
      timestamp: Date.now(),
      level,
      source,
      message,
    };
    setLogs((prev) => [...prev.slice(-149), entry]);
    if (level === 'error') {
      setShowLogs(true);
    }
  };
  const [shader, setShader] = useState<ShaderPreset>('crt-classic');
  const [streamQuality, setStreamQuality] = useState<StreamQualityPreset>('low-latency');
  const [openMenu, setOpenMenu] = useState<null | 'stream' | 'shader' | 'delay'>(null);
  const [muted, setMuted] = useState(false);
  const [showTouch, setShowTouch] = useState(false);
  const [inputDelay, setInputDelay] = useState(3);
  const [autoDelay, setAutoDelay] = useState(true);
  const delayRef = useRef(3);
  const autoDelayRef = useRef(true);
  const [benchmark, setBenchmark] = useState<SaveStateBenchmark | null>(null);

  // Throttled UI HUD state (updated ~10Hz so React NEVER slows down the 60Hz game loop)
  const [netStats, setNetStats] = useState<NetworkStats>({
    rttMs: 0,
    jitterMs: 0,
    packetLossPct: 0,
    fps: 60,
    inputDelay: 2,
    rollbackFrames: 0,
    maxRollbackSeen: 0,
    frameAdvantage: 0,
    desyncDetected: false,
    transportMode: session.mode === 'online' ? 'p2p-webrtc' : session.mode === 'spectator' ? 'spectator-relay' : 'local-loopback',
  });
  const [inputHistory, setInputHistory] = useState<InputHistoryEntry[]>([]);
  const [frameHud, setFrameHud] = useState({ p1Adv: 0, p1Move: 'IDLE', p2Combo: 0, p2Dmg: 0, p1Stun: 0, p2Stun: 0 });
  const [slotLengths, setSlotLengths] = useState<number[]>([0, 0, 0, 0, 0]);
  const [trainingUi, setTrainingUi] = useState({
    showInputDisplay: true,
    showHitboxes: true,
    showFrameData: true,
    autoRefill: true,
    guardMode: 'after-first-hit' as DummyGuardMode,
    activeSlot: 0,
    recordingSlot: null as number | null,
    playbackMode: 'off' as 'off' | 'slot' | 'random-slots',
  });

  // Replay & Replay Takeover state
  const replayFrameRef = useRef(0);
  const replayPausedRef = useRef(false);
  const replaySpeedRef = useRef(1);
  const takeoverSideRef = useRef<null | 1 | 2>(null);
  const takeoverAnchorFrameRef = useRef(0);
  const [replayUi, setReplayUi] = useState({
    frame: 0,
    totalFrames: session.replay?.header.totalFrames ?? 0,
    paused: false,
    speed: 1,
    takeoverSide: null as null | 1 | 2,
    recordingClip: false,
  });

  // Periodically capture a lightweight 16:9 YouTube-style JPEG thumbnail from the live game canvas
  // Runs every 20s without synchronous getImageData() so WebGL never hitches during combat!
  useEffect(() => {
    if (!onThumbnailCapture || isHostStreamViewer) return;
    const offscreen = document.createElement('canvas');
    offscreen.width = 320;
    offscreen.height = 180;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;

    const grabFrame = () => {
      const src = canvasRef.current;
      if (!src || src.width === 0 || src.height === 0) return;
      requestAnimationFrame(() => {
        try {
          ctx.fillStyle = '#090a0e';
          ctx.fillRect(0, 0, 320, 180);
          ctx.drawImage(src, 0, 0, 320, 180);
          const url = offscreen.toDataURL('image/jpeg', 0.58);
          if (url && url.length > 900) {
            onThumbnailCapture(url);
          }
        } catch {
          // ignore tainted/unavailable canvas
        }
      });
    };

    const initial = setTimeout(grabFrame, 5000);
    const interval = setInterval(grabFrame, 20000);
    return () => {
      clearTimeout(initial);
      clearInterval(interval);
    };
  }, [onThumbnailCapture, isHostStreamViewer, usingWasm]);

  // Update input profile live
  useEffect(() => {
    inputMgrRef.current?.setProfile(inputProfile);
  }, [inputProfile]);

  // Main Engine Lifecycle (100% decoupled from React renders)
  useEffect(() => {
    let cancelled = false;
    let rafId = 0;

    const inputMgr = new InputManager(inputProfile);
    inputMgr.attach();
    inputMgrRef.current = inputMgr;

    const training = trainingRef.current;
    training.config.enabled = session.mode === 'training';

    const audio = audioRef.current;
    const neoCore = new NeoFighterCore();
    neoCore.onAudioEvent = (ev) => audio.play(ev);
    neoCoreRef.current = neoCore;

    // ------------------------------------------------------------------
    // HOST-STREAM P2P RECEIVER (P2 & Spectators) — Serverless Trystero WebRTC
    // Zero ROM required! Receives 60 FPS WebRTC MediaStream from Host P1
    // and sends P2 keyboard/gamepad/SOCD inputs at 60Hz directly to Host.
    // ------------------------------------------------------------------
    if (isHostStreamViewer && session.p2pRoom) {
      const p2pRoom = session.p2pRoom;
      setStatusBanner(
        session.localRole === 'p2'
          ? 'Conectado via P2P — Aguardando vídeo 60 FPS do Host (P2 sem ROM, controles ativos)...'
          : 'Conectado via P2P — Aguardando transmissão do Host...'
      );

      const attachRemoteStream = (stream: MediaStream) => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
        setStatusBanner(
          session.localRole === 'p2'
            ? 'HOST-STREAM P2P ATIVO — Você é o Player 2 (WASD + UIOJKL / Gamepad)'
            : 'HOST-STREAM P2P ATIVO — Assistindo ao vivo'
        );
      };

      p2pRoom.onRemoteStream = attachRemoteStream;
      const alreadyArrived = p2pRoom.getRemoteStream();
      if (alreadyArrived) {
        attachRemoteStream(alreadyArrived);
      }

      let lastSentMask = -1;
      const sendLoop = () => {
        if (cancelled) return;
        if (session.localRole === 'p2') {
          const mask = inputMgr.poll();
          if (mask !== lastSentMask) {
            lastSentMask = mask;
            p2pRoom.sendP2Input(mask);
          }
        }
        rafId = requestAnimationFrame(sendLoop);
      };
      rafId = requestAnimationFrame(sendLoop);

      return () => {
        cancelled = true;
        cancelAnimationFrame(rafId);
        p2pRoom.onRemoteStream = undefined;
        inputMgr.detach();
      };
    }

    const canvas = canvasRef.current;
    if (!canvas) {
      inputMgr.detach();
      return;
    }

    // Helper: attach Host-Stream P2P Broadcaster onto a crisp 768x448 native-arcade offscreen canvas
    // (cuts H.264 encode pixels by up to 6x vs 1080p fullscreen -> <2ms GPU encode & razor-sharp pixel art!)
    let unsubHostStream: (() => void) | null = null;
    const attachHostBroadcaster = () => {
      if (!isHostStreamHost || !canvas.captureStream) return;

      // Serverless Trystero WebRTC P2P path (works on Vercel at $0 cost!)
      if (session.p2pRoom) {
        const p2pRoom = session.p2pRoom;
        const streamCanvas = document.createElement('canvas');
        streamCanvas.width = 768;
        streamCanvas.height = 448;
        const sctx = streamCanvas.getContext('2d', { alpha: false, desynchronized: true });
        let pumpRaf = 0;
        if (sctx) {
          sctx.imageSmoothingEnabled = false;
          const pumpFrame = () => {
            if (cancelled) return;
            if (canvas.width > 0 && canvas.height > 0) {
              try {
                sctx.drawImage(canvas, 0, 0, 768, 448);
              } catch {
                // ignore transient WebGL frame read
              }
            }
            pumpRaf = requestAnimationFrame(pumpFrame);
          };
          pumpRaf = requestAnimationFrame(pumpFrame);
        }

        const sourceCanvas = sctx ? streamCanvas : canvas;
        const stream = sourceCanvas.captureStream(60);
        // Also attach live emulator WebAudio tracks if exposed so P2/spectators hear game sound!
        const audioStream = wasmCoreRef.current?.getAudioStream();
        if (audioStream) {
          for (const track of audioStream.getAudioTracks()) {
            stream.addTrack(track);
          }
        }
        p2pRoom.publishVideoStream(stream);
        setUdpActive(p2pRoom.hasOpenUdpChannel());
        p2pRoom.onUdpChannelState = (ok) => setUdpActive(ok);
        p2pRoom.onRemoteP2Input = (mask) => {
          remoteP2InputRef.current = mask;
          wasmCoreRef.current?.setPlayer2InputMask(mask);
        };
        setRelayPeersCount(Math.max(1, (session.room?.members.length ?? 1) - 1));
        unsubHostStream = () => {
          if (pumpRaf) cancelAnimationFrame(pumpRaf);
          p2pRoom.onRemoteP2Input = undefined;
          p2pRoom.onUdpChannelState = undefined;
        };
      }
    };

    // Decide whether to launch real Libretro WASM core (FBNeo / Snes9x / Genesis / Flycast)
    const shouldLaunchWasm = !session.game.builtIn && session.mode !== 'replay';
    let lockstepCleanup: (() => void) | null = null;

    const boot = async () => {
      if (shouldLaunchWasm) {
        const onWinErr = (e: ErrorEvent) => pushLog('error', 'window', `${e.message} (${e.filename}:${e.lineno})`);
        const onRej = (e: PromiseRejectionEvent) => pushLog('error', 'promise', String(e.reason));
        window.addEventListener('error', onWinErr);
        window.addEventListener('unhandledrejection', onRej);

        setBootProgress({ percent: 8, stage: 'Verificando ambiente do navegador...', done: false, failed: false });
        const testGl = document.createElement('canvas').getContext('webgl');
        const glRenderer = testGl ? testGl.getParameter(testGl.RENDERER) : 'N/A';
        pushLog(
          'info',
          'env',
          `UA=${navigator.userAgent.slice(0, 80)} | COI=${String(window.crossOriginIsolated)} | SAB=${String(typeof SharedArrayBuffer !== 'undefined')} | WebGL=${Boolean(testGl)} (${String(glRenderer)})`
        );

        setBootProgress({ percent: 15, stage: `Lendo "${session.game.romName}" do IndexedDB...`, done: false, failed: false });
        const roomP1 = session.room?.members.find((m) => m.role === 'p1');
        const roomP2 = session.room?.members.find((m) => m.role === 'p2');
        const romHashMismatch = Boolean(
          isWasmLockstep && roomP1?.romHash && roomP2?.romHash && roomP1.romHash !== roomP2.romHash
        );
        const mustUseHostRom = romHashMismatch && session.localRole === 'p2';
        const ephemeralCacheKey =
          romHashMismatch && roomP1?.romHash ? `${session.game.id}:${roomP1.romHash.slice(0, 12)}` : session.game.id;

        let romBlob: Blob | null = mustUseHostRom ? null : await vault.getRomBlob(session.game.romName);
        let ephemeralFileName: string | null = null;

        if (mustUseHostRom) {
          pushLog(
            'warn',
            'netplay',
            `ROM local difere da ROM do P1 (SHA-256 ${roomP2?.romHash?.slice(0, 8)} ≠ ${roomP1?.romHash?.slice(0, 8)}) — usando cópia exata do P1 na RAM para 0% desync!`
          );
        }

        // If either player (P1 or P2, even after swapping sides!) in Netplay P2P doesn't have the ROM locally
        // (or has a different ROM revision than P1), first check our 1-hour sliding Cache API / RAM cache,
        // otherwise download P1's authoritative copy ephemerally via P2P!
        if (!romBlob && isWasmLockstep && session.p2pRoom && session.localRole !== 'spectator') {
          const cachedEphemeral = await getSessionEphemeralRomAsync(ephemeralCacheKey);
          if (cachedEphemeral) {
            romBlob = cachedEphemeral.blob;
            ephemeralFileName = cachedEphemeral.fileName;
            pushLog(
              'info',
              'netplay',
              `ROM em cache temporário (1h renovável) "${ephemeralFileName}" carregada em 0s!`
            );
            setBootProgress({
              percent: 34,
              stage: `ROM "${ephemeralFileName}" em cache (1h) — iniciando emulador...`,
              done: false,
              failed: false,
            });
          } else {
            const p2pRoom = session.p2pRoom;
            pushLog('info', 'netplay', 'ROM não encontrada no Vault local — baixando ROM temporária na RAM via P2P (apagada ao sair)...');
            setStatusBanner('Baixando ROM temporária na RAM via P2P...');
            setBootProgress({
              percent: 16,
              stage: 'Aguardando oponente enviar ROM temporária na RAM (apagada ao sair)...',
              done: false,
              failed: false,
            });

            try {
              const received = await new Promise<{ fileName: string; blob: Blob }>((resolve, reject) => {
                const reqTimer = setInterval(() => {
                  if (!cancelled) p2pRoom.requestEphemeralRom();
                }, 2500);

                p2pRoom.onRomReceiveProgress = (pct, fName, totalBytes, speedMBps, etaSec) => {
                  const mb = totalBytes > 0 ? ` (${((totalBytes * pct) / 100 / (1024 * 1024)).toFixed(1)} / ${(totalBytes / (1024 * 1024)).toFixed(1)} MB)` : '';
                  const spd = speedMBps ? ` · ${speedMBps.toFixed(1)} MB/s` : '';
                  const eta = etaSec ? ` · ~${etaSec}s` : '';
                  setBootProgress({
                    percent: Math.min(34, 16 + Math.round(pct * 0.18)),
                    stage: `Baixando "${fName}" na RAM: ${pct}%${mb}${spd}${eta}`,
                    done: false,
                    failed: false,
                  });
                };
                p2pRoom.onRomReceived = (fName, blob) => {
                  clearInterval(reqTimer);
                  p2pRoom.onRomReceiveProgress = undefined;
                  p2pRoom.onRomReceived = undefined;
                  p2pRoom.onRomError = undefined;
                  resolve({ fileName: fName, blob });
                };
                p2pRoom.onRomError = (msg) => {
                  clearInterval(reqTimer);
                  reject(new Error(msg));
                };
                p2pRoom.requestEphemeralRom();
              });
              romBlob = received.blob;
              ephemeralFileName = received.fileName;
              setSessionEphemeralRom(ephemeralCacheKey, received.fileName, received.blob);
              if (ephemeralCacheKey !== session.game.id) {
                setSessionEphemeralRom(session.game.id, received.fileName, received.blob);
              }
              pushLog(
                'info',
                'netplay',
                `ROM temporária "${ephemeralFileName}" (${(romBlob.size / (1024 * 1024)).toFixed(2)} MB) carregada em RAM (não salva em disco).`
              );
            } catch (err) {
              pushLog('error', 'netplay', `Falha ao baixar ROM temporária via P2P: ${String(err)}`);
              setBootProgress({ percent: 100, stage: 'Falha ao transferir ROM temporária via P2P', done: true, failed: true });
              window.removeEventListener('error', onWinErr);
              window.removeEventListener('unhandledrejection', onRej);
              return;
            }
          }
        }

        if (!romBlob) {
          pushLog('error', 'vault', `ROM "${session.game.romName}" não encontrada no IndexedDB.`);
          setBootProgress({ percent: 100, stage: `ROM "${session.game.romName}" ausente no Vault`, done: true, failed: true });
          window.removeEventListener('error', onWinErr);
          window.removeEventListener('unhandledrejection', onRej);
          return;
        }
        if (romBlob && !cancelled) {
          // FBNeo requires exact MAME/FBNeo shortname AND flat root entries (no sfiii3n/ subfolder)
          const matchedCatalog = matchGameByFileName(ephemeralFileName ?? session.game.romName);
          let effectiveBlob = romBlob;
          let effectiveFileName =
            fbneoShortnameOverride.trim() ||
            ephemeralFileName ||
            (session.game.core === 'fbneo' && matchedCatalog ? matchedCatalog.romName : session.game.romName);

          setBootProgress({ percent: 24, stage: 'Inspecionando cabeçalho binário (zero-copy)...', done: false, failed: false });
          const headerBytes = new Uint8Array(await romBlob.slice(0, 8).arrayBuffer());
          const magicHex = Array.from(headerBytes)
            .map((b) => b.toString(16).padStart(2, '0'))
            .join(' ');
          pushLog(
            'info',
            'vault',
            `ROM carregada: "${effectiveFileName}" (${(romBlob.size / (1024 * 1024)).toFixed(2)} MB), magic=[${magicHex}]`
          );

          // Fast 65 KB tail check avoids allocating a full 67–150 MB RAM copy when ZIP is already flat!
          if (!ephemeralFileName && session.game.core === 'fbneo' && session.game.romName.toLowerCase().endsWith('.zip')) {
            const needsFlatten = await zipBlobHasSubfolder(romBlob);
            if (needsFlatten) {
              const rawBytes = new Uint8Array(await romBlob.arrayBuffer());
              const flattened = flattenMergedArcadeZip(rawBytes, matchedCatalog?.id);
              if (flattened) {
                const copy = new Uint8Array(flattened.bytes.byteLength);
                copy.set(flattened.bytes);
                effectiveBlob = new Blob([copy.buffer], { type: 'application/octet-stream' });
                if (!fbneoShortnameOverride.trim()) {
                  effectiveFileName = flattened.outputFileName;
                }
                pushLog(
                  'info',
                  'vault',
                  `Romset merged detectado: extraída subpasta "${flattened.flattenedFrom}/" → "${effectiveFileName}" (${(effectiveBlob.size / (1024 * 1024)).toFixed(1)} MB).`
                );
              }
            }
          }

          // Whichever player owns the local ROM in Netplay P2P serves it on demand to the opponent!
          if (isWasmLockstep && session.p2pRoom && !ephemeralFileName) {
            const p2pRoom = session.p2pRoom;
            let sendingToPeer = false;
            p2pRoom.onRomRequested = (fromPeerId) => {
              if (sendingToPeer) return;
              sendingToPeer = true;
              pushLog('info', 'netplay', `Enviando ROM temporária "${effectiveFileName}" para oponente via P2P...`);
              setStatusBanner(`Enviando ROM temporária para oponente (0%)...`);
              void p2pRoom
                .sendEphemeralRom(fromPeerId, effectiveFileName, effectiveBlob, (pct) => {
                  setStatusBanner(
                    pct < 100
                      ? `Enviando ROM temporária para oponente (${pct}%)...`
                      : `ROM entregue na RAM do P2 — aguardando P2 iniciar emulador...`
                  );
                })
                .catch((err) => {
                  sendingToPeer = false;
                  p2pRoom.sendRomError(fromPeerId, String(err));
                });
            };
          }

          if (effectiveFileName !== session.game.romName) {
            pushLog(
              'info',
              'vault',
              `Usando shortname FBNeo "${effectiveFileName}" para "${session.game.romName}".`
            );
          }

          setStatusBanner(`Carregando core WASM ${session.game.core.toUpperCase()} (${effectiveFileName})...`);
          const biosFiles: { fileName: string; blob: Blob }[] = [];
          for (const b of session.game.requiredBios ?? []) {
            const bBlob = await vault.getRomBlob(b);
            if (bBlob) biosFiles.push({ fileName: b, blob: bBlob });
            else pushLog('warn', 'vault', `BIOS requerida "${b}" não encontrada no ROM Vault.`);
          }
          if (session.game.core === 'fbneo' && !biosFiles.some((b) => b.fileName === 'neogeo.zip')) {
            const neoBios = await vault.getRomBlob('neogeo.zip');
            if (neoBios) biosFiles.push({ fileName: 'neogeo.zip', blob: neoBios });
          }

          try {
            // ==================================================================
            // CUSTOM FBNEO GGPO WASM ENGINE (TRUE FIGHTCADE 2 ROLLBACK NETCODE!)
            // Synchronous retro_run() + in-WASM 12-slot rollback ring buffer!
            // ==================================================================
            const useCustomGgpo =
              isWasmLockstep &&
              session.game.core === 'fbneo' &&
              session.p2pRoom &&
              (session.localRole === 'p1' || session.localRole === 'p2') &&
              (await isCustomGgpoCoreAvailable());

            if (useCustomGgpo && session.p2pRoom && (session.localRole === 'p1' || session.localRole === 'p2')) {
              const p2pRoom = session.p2pRoom;
              const localRole = session.localRole;
              const ggpo = new FBNeoGgpoCore();
              ggpoCoreRef.current = ggpo;

              await ggpo.launch({
                romFileName: effectiveFileName,
                romBlob: effectiveBlob,
                biosFiles,
                canvas,
                onLog: (entry) => pushLog(entry.level, entry.source, entry.message),
                onProgress: (p) => setBootProgress(p),
              });
              if (cancelled) {
                ggpo.destroy();
                return;
              }
              setUsingWasm(true);

              const initialRtt = session.initialRttMs ?? (await p2pRoom.measurePeerRtt());
              let liveRttMs = initialRtt ?? 40;
              if (localRole === 'p1' && initialRtt !== null && autoDelayRef.current) {
                // With real GGPO rollback, only 2f-3f delay is needed even at 90ms RTT!
                const autoFrames = Math.max(2, Math.min(4, Math.floor(initialRtt / 2 / 16.66)));
                delayRef.current = autoFrames;
                setInputDelay(autoFrames);
              }

              const MAX_ROLLBACK = 8;
              const RING = 12;
              const p1Confirmed = new Map<number, number>();
              const p2Confirmed = new Map<number, number>();
              const remotePredicted = new Map<number, number>();
              const unackedLocal: Array<[number, number]> = [];
              let remoteAckedLocalFrame = -1;
              let highestContiguousRemoteFrame = -1;
              let confirmedFrame = -1;
              let lastRemoteMask = 0;
              let lastLocalMask = 0;
              let smoothedFrameAdv = 0;
              let remoteReady = false;
              let currentFrame = 0;
              let nextSendFrame = Math.max(2, delayRef.current);
              let maxRollbackSeen = 0;
              let lastRollbackFrames = 0;
              let totalRollbacks = 0;
              let lastTime = performance.now();
              let accumulator = 0;
              let fpsFrames = 0;
              let fpsTimer = lastTime;

              setUdpActive(p2pRoom.hasOpenUdpChannel());
              p2pRoom.onUdpChannelState = (ok) => setUdpActive(ok);

              // Track earliest mispredicted remote frame to roll back to on next tick
              let pendingRollbackFrame: number | null = null;
              let resetEpoch = 0;

              const triggerSyncedGgpoRestart = (broadcast: boolean) => {
                resetEpoch++;
                remoteReady = false;
                pendingRollbackFrame = null;
                accumulator = 0;
                unackedLocal.length = 0;
                p1Confirmed.clear();
                p2Confirmed.clear();
                remotePredicted.clear();
                highestContiguousRemoteFrame = -1;
                remoteAckedLocalFrame = -1;
                confirmedFrame = -1;
                currentFrame = 0;
                if (broadcast) {
                  p2pRoom.sendRestartMatch(selfName);
                }
                pushLog('info', 'ggpo', 'Reinício sincronizado GGPO iniciado — aguardando Frame 0 nos dois PCs...');
                const myEpoch = resetEpoch;
                // Drain any in-flight UDP packets from the old epoch before re-running Frame 0 handshake
                setTimeout(() => {
                  if (cancelled || myEpoch !== resetEpoch) return;
                  p2pRoom.sendLockstepReady(localRole);
                  const retryReset = setInterval(() => {
                    if (cancelled || remoteReady || myEpoch !== resetEpoch) {
                      clearInterval(retryReset);
                      return;
                    }
                    p2pRoom.sendLockstepReady(localRole);
                  }, 300);
                }, 160);
              };
              ggpoRestartRef.current = triggerSyncedGgpoRestart;

              p2pRoom.onLockstepInput = (frame, mask) => {
                if (!remoteReady) return;
                const remoteMap = localRole === 'p1' ? p2Confirmed : p1Confirmed;
                if (!remoteMap.has(frame)) {
                  remoteMap.set(frame, mask);
                  lastRemoteMask = mask;
                  // Check if we already simulated `frame` with a wrong prediction -> schedule GGPO rollback!
                  if (frame < currentFrame && remotePredicted.has(frame) && remotePredicted.get(frame) !== mask) {
                    if (pendingRollbackFrame === null || frame < pendingRollbackFrame) {
                      pendingRollbackFrame = frame;
                    }
                  }
                }
                while (remoteMap.has(highestContiguousRemoteFrame + 1)) {
                  highestContiguousRemoteFrame++;
                }
              };

              p2pRoom.onGgpoPacket = (remoteAckFrame, remoteCurrentFrame, _entries, sharedDelay) => {
                if (!remoteReady) return;
                if (remoteAckFrame > remoteAckedLocalFrame) {
                  remoteAckedLocalFrame = remoteAckFrame;
                  while (unackedLocal.length > 0 && unackedLocal[0][0] <= remoteAckedLocalFrame) {
                    unackedLocal.shift();
                  }
                }
                if (localRole === 'p2' && sharedDelay >= 2 && sharedDelay <= 6 && sharedDelay !== delayRef.current) {
                  delayRef.current = sharedDelay;
                  setInputDelay(sharedDelay);
                }
                const oneWayFrames = (liveRttMs / 2) / 16.6667;
                const instantAdv = currentFrame - (remoteCurrentFrame + oneWayFrames);
                smoothedFrameAdv = smoothedFrameAdv * 0.85 + instantAdv * 0.15;
              };

              p2pRoom.onLockstepReady = (role) => {
                if (role !== localRole && !remoteReady) {
                  remoteReady = true;
                  ggpo.reset();
                  // Both P1 & P2 MUST start with the exact same initial frame window (0..2 pre-confirmed, send from frame 3!)
                  const INIT_DELAY = 3;
                  delayRef.current = INIT_DELAY;
                  setInputDelay(INIT_DELAY);
                  currentFrame = 0;
                  confirmedFrame = INIT_DELAY - 1;
                  nextSendFrame = INIT_DELAY;
                  unackedLocal.length = 0;
                  p1Confirmed.clear();
                  p2Confirmed.clear();
                  remotePredicted.clear();
                  for (let f = 0; f < INIT_DELAY; f++) {
                    p1Confirmed.set(f, 0);
                    p2Confirmed.set(f, 0);
                  }
                  highestContiguousRemoteFrame = INIT_DELAY - 1;
                  remoteAckedLocalFrame = INIT_DELAY - 1;
                  p2pRoom.sendLockstepReady(localRole);
                  pushLog(
                    'info',
                    'ggpo',
                    `GGPO ROLLBACK REAL ATIVO (${localRole.toUpperCase()})! Reset Frame 0 | Delay=${INIT_DELAY}f | MaxRollback=${MAX_ROLLBACK}f | UDP=${String(p2pRoom.hasOpenUdpChannel())}`
                  );
                  setStatusBanner(
                    `GGPO ROLLBACK REAL — ${localRole.toUpperCase()} • Delay ${INIT_DELAY}f • 0% Desync`
                  );
                }
              };

              const readyPing = setInterval(() => {
                if (cancelled || remoteReady) {
                  clearInterval(readyPing);
                  return;
                }
                p2pRoom.sendLockstepReady(localRole);
              }, 400);
              p2pRoom.sendLockstepReady(localRole);

              const rttTimer = setInterval(() => {
                void p2pRoom.measurePeerRtt().then((ms) => {
                  if (ms !== null) {
                    liveRttMs = ms;
                    setNetStats((prev) => ({
                      ...prev,
                      rttMs: ms,
                      inputDelay: delayRef.current,
                      rollbackFrames: lastRollbackFrames,
                      maxRollbackSeen,
                      frameAdvantage: Math.round(smoothedFrameAdv),
                    }));
                  }
                });
              }, 1500);

              const diagTimer = setInterval(() => {
                if (cancelled || !remoteReady) return;
                const slot = Math.max(0, confirmedFrame) % RING;
                const csum = confirmedFrame >= 0 ? ggpo.slotChecksum(slot).toString(16).padStart(8, '0') : '00000000';
                pushLog(
                  'info',
                  'ggpo-diag',
                  `role=${localRole} curF=${currentFrame} confF=${confirmedFrame} adv=${smoothedFrameAdv.toFixed(1)}f rtt=${liveRttMs}ms delay=${delayRef.current}f | rollbacks=${totalRollbacks} (max ${maxRollbackSeen}f) | csum@${confirmedFrame}=${csum}`
                );
              }, 4000);

              const BASE_STEP_MS = 1000 / 60;
              let ggpoRaf = 0;
              const ggpoLoop = (now: number) => {
                if (cancelled) return;
                const dt = Math.min(50, now - lastTime);
                lastTime = now;

                if (remoteReady && !pausedRef.current) {
                  ggpo.resumeAudio();
                  // Fightcade Time Sync: micro-adjust pacing when ahead of opponent
                  const stepMs =
                    smoothedFrameAdv > 1.2
                      ? BASE_STEP_MS + 0.8
                      : smoothedFrameAdv < -1.2
                        ? BASE_STEP_MS - 0.8
                        : BASE_STEP_MS;
                  accumulator += dt;

                  // 1. Perform instant in-WASM GGPO Rollback if a misprediction arrived!
                  if (pendingRollbackFrame !== null) {
                    const rbFrom = Math.max(confirmedFrame, pendingRollbackFrame);
                    pendingRollbackFrame = null;
                    if (rbFrom < currentFrame && currentFrame - rbFrom <= MAX_ROLLBACK) {
                      const depth = currentFrame - rbFrom;
                      if (ggpo.loadSlot(rbFrom % RING)) {
                        for (let f = rbFrom; f < currentFrame; f++) {
                          const p1m = p1Confirmed.get(f) ?? (localRole === 'p1' ? lastLocalMask : lastRemoteMask);
                          const p2m = p2Confirmed.get(f) ?? (localRole === 'p2' ? lastLocalMask : lastRemoteMask);
                          if (localRole === 'p1') remotePredicted.set(f, p2m);
                          else remotePredicted.set(f, p1m);
                          ggpo.saveSlot(f % RING);
                          ggpo.runFrame(p1m, p2m, true); // silent re-simulation!
                        }
                        lastRollbackFrames = depth;
                        if (depth > maxRollbackSeen) maxRollbackSeen = depth;
                        totalRollbacks++;
                      }
                    }
                  }

                  while (accumulator >= stepMs) {
                    accumulator -= stepMs;
                    const activeDelay = Math.max(2, delayRef.current);

                    // 2. Poll local input & broadcast GGPO ACK sliding window
                    const localMaskNow = inputMgr.poll();
                    const inputChanged = localMaskNow !== lastLocalMask;
                    lastLocalMask = localMaskNow;
                    while (nextSendFrame <= currentFrame + activeDelay) {
                      if (localRole === 'p1') p1Confirmed.set(nextSendFrame, localMaskNow);
                      else p2Confirmed.set(nextSendFrame, localMaskNow);
                      unackedLocal.push([nextSendFrame, localMaskNow]);
                      if (unackedLocal.length > 24) unackedLocal.shift();
                      const ackToSend = Math.max(0, highestContiguousRemoteFrame);
                      const batchCopy = [...unackedLocal];
                      p2pRoom.sendGgpoInputBatch(ackToSend, currentFrame, batchCopy, activeDelay);
                      if (inputChanged) {
                        const curF = currentFrame;
                        setTimeout(() => {
                          if (!cancelled) {
                            p2pRoom.sendGgpoInputBatch(Math.max(0, highestContiguousRemoteFrame), curF, batchCopy, delayRef.current);
                          }
                        }, 8);
                      }
                      nextSendFrame++;
                    }

                    // 3. Advance confirmedFrame watermark & prune old maps
                    while (p1Confirmed.has(confirmedFrame + 1) && p2Confirmed.has(confirmedFrame + 1)) {
                      confirmedFrame++;
                      const prune = confirmedFrame - RING;
                      if (prune >= 0) {
                        p1Confirmed.delete(prune);
                        p2Confirmed.delete(prune);
                        remotePredicted.delete(prune);
                      }
                    }

                    // 4. Hard-cap prediction window at MAX_ROLLBACK (8f): NEVER desync on network spikes!
                    if (currentFrame - confirmedFrame >= MAX_ROLLBACK) {
                      if (unackedLocal.length > 0) {
                        p2pRoom.sendGgpoInputBatch(Math.max(0, highestContiguousRemoteFrame), currentFrame, [...unackedLocal], activeDelay);
                        p2pRoom.sendLockstepBatch([...unackedLocal], true);
                      }
                      accumulator = 0;
                      break;
                    }

                    // 5. Save pre-frame snapshot in WASM ring buffer & execute 1 synchronous retro_run()!
                    ggpo.saveSlot(currentFrame % RING);
                    const p1m = p1Confirmed.get(currentFrame) ?? (localRole === 'p1' ? localMaskNow : lastRemoteMask);
                    const p2m = p2Confirmed.get(currentFrame) ?? (localRole === 'p2' ? localMaskNow : lastRemoteMask);
                    if (localRole === 'p1' && !p2Confirmed.has(currentFrame)) remotePredicted.set(currentFrame, p2m);
                    if (localRole === 'p2' && !p1Confirmed.has(currentFrame)) remotePredicted.set(currentFrame, p1m);

                    ggpo.runFrame(p1m, p2m, false);
                    currentFrame++;
                    fpsFrames++;
                  }
                } else {
                  accumulator = 0;
                }

                if (now - fpsTimer >= 1000) {
                  const measured = fpsFrames;
                  fpsFrames = 0;
                  fpsTimer = now;
                  setNetStats((prev) => ({ ...prev, fps: measured, inputDelay: delayRef.current }));
                }

                ggpoRaf = requestAnimationFrame(ggpoLoop);
              };
              ggpoRaf = requestAnimationFrame(ggpoLoop);

              lockstepCleanup = () => {
                cancelAnimationFrame(ggpoRaf);
                clearInterval(readyPing);
                clearInterval(rttTimer);
                clearInterval(diagTimer);
                p2pRoom.onLockstepInput = undefined;
                p2pRoom.onGgpoPacket = undefined;
                p2pRoom.onLockstepReady = undefined;
                p2pRoom.onUdpChannelState = undefined;
                ggpoRestartRef.current = null;
                ggpo.destroy();
                ggpoCoreRef.current = null;
              };
              return;
            }

            // Also default to custom FBNeo GGPO WASM for Solo / Training mode (faster boot, crisp 384x224, <1ms F5/F8)
            const useSoloGgpo =
              !isWasmLockstep &&
              !isHostStreamHost &&
              !isHostStreamViewer &&
              session.game.core === 'fbneo' &&
              (await isCustomGgpoCoreAvailable());

            if (useSoloGgpo) {
              const ggpo = new FBNeoGgpoCore();
              ggpoCoreRef.current = ggpo;
              await ggpo.launch({
                romFileName: effectiveFileName,
                romBlob: effectiveBlob,
                biosFiles,
                canvas,
                onLog: (entry) => pushLog(entry.level, entry.source, entry.message),
                onProgress: (p) => setBootProgress(p),
              });
              if (cancelled) {
                ggpo.destroy();
                return;
              }
              setUsingWasm(true);
              setStatusBanner(`FBNEO GGPO ATIVO — ${session.game.title} (${effectiveFileName}) • 60 FPS`);

              const STEP_MS = 1000 / 60;
              let lastTime = performance.now();
              let accumulator = 0;
              let fpsFrames = 0;
              let fpsTimer = lastTime;
              let soloRaf = 0;

              const soloLoop = (now: number) => {
                if (cancelled) return;
                const dt = Math.min(50, Math.max(0, now - lastTime));
                lastTime = now;
                if (!pausedRef.current) {
                  accumulator += dt;
                  while (accumulator >= STEP_MS) {
                    accumulator -= STEP_MS;
                    const p1Mask = inputMgr.poll();
                    ggpo.runFrame(p1Mask, 0, false);
                    fpsFrames++;
                  }
                } else {
                  accumulator = 0;
                }
                if (now - fpsTimer >= 1000) {
                  const measured = fpsFrames;
                  fpsFrames = 0;
                  fpsTimer = now;
                  setNetStats((prev) => ({ ...prev, fps: measured }));
                }
                soloRaf = requestAnimationFrame(soloLoop);
              };
              soloRaf = requestAnimationFrame(soloLoop);

              lockstepCleanup = () => {
                cancelAnimationFrame(soloRaf);
                ggpo.destroy();
                ggpoCoreRef.current = null;
              };
              return;
            }

            const wasm = new NostalgistWasmCore();
            wasmCoreRef.current = wasm;
            await wasm.launch({
              core: session.game.core as 'fbneo' | 'snes9x' | 'genesis_plus_gx' | 'flycast',
              romFileName: effectiveFileName,
              romBlob: effectiveBlob,
              biosFiles,
              canvas,
              inputProfile,
              virtualP1Inputs: isWasmLockstep,
              onLog: (entry) => pushLog(entry.level, entry.source, entry.message),
              onProgress: (p) => setBootProgress(p),
            });
            if (cancelled) {
              await wasm.destroy();
              return;
            }
            setUsingWasm(true);

            // ------------------------------------------------------------------
            // NATIVE 60 FPS INPUT-SYNC P2P ENGINE FOR FBNEO WASM (ZERO VIDEO LAG!)
            // Runs RetroArch natively at 60 FPS (never calls Emscripten pauseMainLoop,
            // which breaks WebGL/audio on RetroArch v1.22.2) while streaming P1/P2
            // inputs over pure-UDP DataChannel with adaptive delay!
            // ------------------------------------------------------------------
            if (isWasmLockstep && session.p2pRoom && (session.localRole === 'p1' || session.localRole === 'p2')) {
              const p2pRoom = session.p2pRoom;
              const localRole = session.localRole;
              pushLog('info', 'netplay', `Netplay P2P 60 FPS nativo ativo (${localRole.toUpperCase()}) — sincronizando com oponente...`);
              setStatusBanner(`NETPLAY P2P ATIVO — ${localRole.toUpperCase()} • Sincronizando controles...`);

              // Use pre-measured Room RTT when available (instant calibration), else measure once now
              const initialRtt = session.initialRttMs ?? (await p2pRoom.measurePeerRtt());
              if (initialRtt !== null && autoDelayRef.current) {
                const autoFrames = Math.max(2, Math.min(8, Math.ceil(initialRtt / 2 / 16.66) + 1));
                delayRef.current = autoFrames;
                setInputDelay(autoFrames);
              }

              const p1Inputs = new Map<number, number>();
              const p2Inputs = new Map<number, number>();
              // GGPO Sliding Window: keep every local frame until explicitly ACKed by opponent!
              const unackedLocal: Array<[number, number]> = [];
              let remoteAckedLocalFrame = -1;
              let highestContiguousRemoteFrame = -1;
              let lastRemoteCurrentFrame = -1;
              let smoothedFrameAdv = 0;
              let liveRttMs = initialRtt ?? 40;
              let lastLocalMask = 0;
              let lastRemoteMask = 0;
              let remoteReady = false;
              let currentFrame = 0;
              let nextSendFrame = Math.max(2, delayRef.current);
              let lastTime = performance.now();
              let accumulator = 0;
              let fpsFrames = 0;
              let fpsTimer = lastTime;
              let lastSyncTs = performance.now();
              let syncInFlight = false;
              let consecutiveDesyncs = 0;

              // Forensic Netplay counters (printed every 3s in Diagnostic Console)
              let txPkts = 0;
              let rxPkts = 0;
              let rxNonZeroMasks = 0;
              let remoteFrameHits = 0;
              let remoteFrameMisses = 0;
              let lastScreenDiffPct = -1;
              let buttonEdgeLogs = 0;

              // Ultra-lightweight 16x9 screen signature sampler (<0.1ms) to detect real P1/P2 desync!
              const sigCanvas = document.createElement('canvas');
              sigCanvas.width = 16;
              sigCanvas.height = 9;
              const sigCtx = sigCanvas.getContext('2d', { willReadFrequently: true });
              const sampleScreenSig = (): number[] | null => {
                if (!sigCtx || canvas.width === 0 || canvas.height === 0) return null;
                try {
                  sigCtx.drawImage(canvas, 0, 0, 16, 9);
                  const data = sigCtx.getImageData(0, 0, 16, 9).data;
                  const out: number[] = [];
                  for (let i = 0; i < data.length; i += 4) {
                    // Compact grayscale luma (0..255) -> 144 numbers total
                    out.push((data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10 | 0);
                  }
                  return out;
                } catch {
                  return null;
                }
              };

              // Pause-Sync-Resume: pauses both sides briefly so the Save State arrives at the exact same moment!
              const triggerStateSync = async (reason: string) => {
                if (cancelled || localRole !== 'p1' || syncInFlight || pausedRef.current || !remoteReady) return;
                syncInFlight = true;
                try {
                  // Briefly pause both sides so P1 doesn't advance 2 seconds ahead while state transfers
                  wasm.pause();
                  p2pRoom.sendPauseState(true, 'Auto-Sync');
                  const bytes = await wasm.saveState();
                  if (cancelled) return;
                  const ok = await p2pRoom.sendSyncState(bytes, currentFrame);
                  if (ok && !cancelled) {
                    lastSyncTs = performance.now();
                    consecutiveDesyncs = 0;
                    setSyncCount((c) => c + 1);
                    pushLog('info', 'netplay', `Sync (${reason}): telas ressincronizadas (${(bytes.byteLength / (1024 * 1024)).toFixed(1)} MB) no frame #${currentFrame}.`);
                  }
                } catch {
                  // ignore transient saveState error during core boot
                } finally {
                  if (!cancelled && !pausedRef.current) {
                    setTimeout(() => {
                      if (!cancelled && !pausedRef.current) {
                        wasm.resume();
                        p2pRoom.sendPauseState(false, 'Auto-Sync');
                      }
                    }, 120);
                  }
                  syncInFlight = false;
                }
              };

              manualSyncRef.current = () => {
                void triggerStateSync('manual');
              };

              // P2 receives Save State snapshots ONLY when a real desync is detected (or manual click!)
              p2pRoom.onSyncStateReceived = (bytes, frame) => {
                if (cancelled || localRole === 'p1') return;
                void wasm
                  .loadState(bytes)
                  .then(() => {
                    if (cancelled) return;
                    currentFrame = frame;
                    p1Inputs.clear();
                    p2Inputs.clear();
                    nextSendFrame = frame + Math.max(2, delayRef.current);
                    setSyncCount((c) => c + 1);
                    pushLog('info', 'netplay', `Estado ressincronizado com P1 no frame #${frame}.`);
                  })
                  .catch(() => {});
              };

              // P1 compares P2's 16x9 screen signature every 3s; ONLY triggers sync if screens truly diverge!
              p2pRoom.onRemoteScreenSig = (remoteSig) => {
                if (cancelled || localRole !== 'p1' || !remoteReady || syncInFlight || pausedRef.current) return;
                const localSig = sampleScreenSig();
                if (!localSig || localSig.length !== remoteSig.length) return;
                let totalDiff = 0;
                for (let i = 0; i < localSig.length; i++) {
                  totalDiff += Math.abs(localSig[i] - remoteSig[i]);
                }
                const meanDiffPct = (totalDiff / (localSig.length * 255)) * 100;
                lastScreenDiffPct = Math.round(meanDiffPct);
                if (meanDiffPct > 24) {
                  consecutiveDesyncs++;
                  // Require 2 consecutive divergent checks (~6s) + 15s cooldown so normal motion never triggers sync!
                  if (consecutiveDesyncs >= 2 && performance.now() - lastSyncTs >= 15000) {
                    pushLog('warn', 'netplay', `Dessincronia visual detectada (${meanDiffPct.toFixed(0)}% diferença) — ressincronizando...`);
                    void triggerStateSync('desync-detected');
                  }
                } else {
                  consecutiveDesyncs = 0;
                }
              };

              // P2 sends lightweight 144-byte screen signature every 3 seconds for desync monitoring
              const sigTimer = setInterval(() => {
                if (cancelled || localRole !== 'p2' || !remoteReady || pausedRef.current) return;
                const sig = sampleScreenSig();
                if (sig) p2pRoom.sendScreenSignature(sig);
              }, 3000);

              setUdpActive(p2pRoom.hasOpenUdpChannel());
              p2pRoom.onUdpChannelState = (ok) => setUdpActive(ok);

              p2pRoom.onLockstepInput = (frame, mask) => {
                if (localRole === 'p1') {
                  p2Inputs.set(frame, mask);
                } else {
                  p1Inputs.set(frame, mask);
                }
                if (mask !== 0 && mask !== lastRemoteMask) {
                  rxNonZeroMasks++;
                  if (buttonEdgeLogs < 12) {
                    buttonEdgeLogs++;
                    pushLog('info', 'netplay-rx', `Remote mask=0x${mask.toString(16)} @f=${frame} (local curF=${currentFrame}, diff=${frame - currentFrame})`);
                  }
                }
                lastRemoteMask = mask;
                // Advance contiguous ACK watermark
                const remoteMap = localRole === 'p1' ? p2Inputs : p1Inputs;
                if (highestContiguousRemoteFrame < 0) {
                  highestContiguousRemoteFrame = frame;
                } else {
                  while (remoteMap.has(highestContiguousRemoteFrame + 1)) {
                    highestContiguousRemoteFrame++;
                  }
                  if (frame > highestContiguousRemoteFrame + 16) {
                    highestContiguousRemoteFrame = frame;
                  }
                }
              };

              p2pRoom.onGgpoPacket = (remoteAckFrame, remoteCurrentFrame, _entries, sharedDelay) => {
                rxPkts++;
                lastRemoteCurrentFrame = remoteCurrentFrame;
                if (remoteAckFrame > remoteAckedLocalFrame) {
                  remoteAckedLocalFrame = remoteAckFrame;
                  while (unackedLocal.length > 0 && unackedLocal[0][0] <= remoteAckedLocalFrame) {
                    unackedLocal.shift();
                  }
                }
                // P2 ALWAYS adopts P1's authoritative sharedDelay so both sides apply inputs on the EXACT same frame!
                if (localRole === 'p2' && sharedDelay >= 2 && sharedDelay <= 10 && sharedDelay !== delayRef.current) {
                  delayRef.current = sharedDelay;
                  setInputDelay(sharedDelay);
                }
                // Snap frame counter if P1/P2 booted seconds apart so input frame numbers ALWAYS match!
                if (Math.abs(remoteCurrentFrame - currentFrame) > 20 && localRole === 'p2') {
                  pushLog(
                    'warn',
                    'netplay',
                    `Alinhando contador de frames P2 (${currentFrame} → ${remoteCurrentFrame}) para casar com P1.`
                  );
                  currentFrame = remoteCurrentFrame;
                  nextSendFrame = remoteCurrentFrame + Math.max(2, delayRef.current);
                  unackedLocal.length = 0;
                  p1Inputs.clear();
                  p2Inputs.clear();
                }
                // Fightcade/GGPO Time Sync: estimate clock advantage compensated for one-way latency
                const oneWayFrames = (liveRttMs / 2) / 16.6667;
                const instantAdv = currentFrame - (remoteCurrentFrame + oneWayFrames);
                smoothedFrameAdv = smoothedFrameAdv * 0.85 + instantAdv * 0.15;
              };

              p2pRoom.onLockstepReady = (role) => {
                if (role !== localRole && !remoteReady) {
                  remoteReady = true;
                  const initDelay = Math.max(3, delayRef.current);
                  delayRef.current = initDelay;
                  setInputDelay(initDelay);
                  currentFrame = 0;
                  nextSendFrame = initDelay;
                  unackedLocal.length = 0;
                  p1Inputs.clear();
                  p2Inputs.clear();
                  for (let f = 0; f < initDelay; f++) {
                    p1Inputs.set(f, 0);
                    p2Inputs.set(f, 0);
                  }
                  highestContiguousRemoteFrame = initDelay - 1;
                  remoteAckedLocalFrame = initDelay - 1;
                  p2pRoom.sendLockstepReady(localRole);
                  // Synchronized board RESET compensated by RTT/2 so BOTH CPS3 boards boot Frame 0 together!
                  const resetDelayMs = localRole === 'p1' ? Math.round(liveRttMs / 2) : 0;
                  setTimeout(() => {
                    if (!cancelled) {
                      wasm.restart();
                      currentFrame = 0;
                      nextSendFrame = delayRef.current;
                      unackedLocal.length = 0;
                      p1Inputs.clear();
                      p2Inputs.clear();
                    }
                  }, resetDelayMs);
                  pushLog(
                    'info',
                    'netplay',
                    `Handshake pronto (${localRole.toUpperCase()}): Reset sincronizado (+${resetDelayMs}ms) | UDP=${String(p2pRoom.hasOpenUdpChannel())} | RTT=${liveRttMs}ms | SharedDelay=${initDelay}f`
                  );
                  setStatusBanner(
                    `NETPLAY P2P 60 FPS — ${localRole.toUpperCase()} • Shared Delay ${initDelay}f • Time Sync Ativo`
                  );
                }
              };

              const readyPing = setInterval(() => {
                if (cancelled || remoteReady) {
                  clearInterval(readyPing);
                  return;
                }
                p2pRoom.sendLockstepReady(localRole);
              }, 500);
              p2pRoom.sendLockstepReady(localRole);

              const rttTimer = setInterval(() => {
                void p2pRoom.measurePeerRtt().then((ms) => {
                  if (ms !== null) {
                    liveRttMs = ms;
                    // Only P1 updates authoritative sharedDelay (broadcast to P2 in every UDP packet!)
                    if (localRole === 'p1' && autoDelayRef.current) {
                      const recommended = Math.max(3, Math.min(8, Math.ceil(ms / 2 / 16.66) + 1));
                      if (recommended > delayRef.current) {
                        delayRef.current = recommended;
                        setInputDelay(recommended);
                      }
                    }
                    setNetStats((prev) => ({
                      ...prev,
                      rttMs: ms,
                      inputDelay: delayRef.current,
                      frameAdvantage: Math.round(smoothedFrameAdv),
                    }));
                  }
                });
              }, 2000);

              const BASE_STEP_MS = 1000 / 60;
              let lsRaf = 0;
              const lsLoop = (now: number) => {
                if (cancelled) return;
                const dt = Math.min(50, now - lastTime);
                lastTime = now;

                if (!pausedRef.current) {
                  // Fightcade/GGPO Time Sync: micro-adjust frame pacing (±0.8ms) to eliminate clock drift!
                  const timeSyncStepMs =
                    smoothedFrameAdv > 1.5
                      ? BASE_STEP_MS + 0.8
                      : smoothedFrameAdv < -1.5
                        ? BASE_STEP_MS - 0.8
                        : BASE_STEP_MS;
                  accumulator += dt;
                  while (accumulator >= timeSyncStepMs) {
                    accumulator -= timeSyncStepMs;
                    const activeDelay = Math.max(2, delayRef.current);

                    // GGPO Sliding Window + 8ms FEC Burst on button transitions (beats Wi-Fi burst loss!)
                    const localMaskNow = inputMgr.poll();
                    const inputChanged = localMaskNow !== lastLocalMask;
                    lastLocalMask = localMaskNow;
                    while (nextSendFrame <= currentFrame + activeDelay) {
                      if (localRole === 'p1') p1Inputs.set(nextSendFrame, localMaskNow);
                      else p2Inputs.set(nextSendFrame, localMaskNow);
                      unackedLocal.push([nextSendFrame, localMaskNow]);
                      if (unackedLocal.length > 24) unackedLocal.shift();
                      const ackToSend = Math.max(0, highestContiguousRemoteFrame);
                      const batchCopy = [...unackedLocal];
                      p2pRoom.sendGgpoInputBatch(ackToSend, currentFrame, batchCopy, activeDelay);
                      txPkts++;
                      if (inputChanged) {
                        if (localMaskNow !== 0 && buttonEdgeLogs < 12) {
                          buttonEdgeLogs++;
                          pushLog('info', 'netplay-tx', `Local mask=0x${localMaskNow.toString(16)} @f=${nextSendFrame} (curF=${currentFrame})`);
                        }
                        const curF = currentFrame;
                        setTimeout(() => {
                          if (!cancelled) {
                            p2pRoom.sendGgpoInputBatch(Math.max(0, highestContiguousRemoteFrame), curF, batchCopy, delayRef.current);
                          }
                        }, 8);
                      }
                      nextSendFrame++;
                    }

                    const remoteMap = localRole === 'p1' ? p2Inputs : p1Inputs;
                    if (remoteReady) {
                      if (remoteMap.has(currentFrame)) remoteFrameHits++;
                      else remoteFrameMisses++;
                    }
                    const p1Mask =
                      p1Inputs.get(currentFrame) ?? (localRole === 'p1' ? localMaskNow : lastRemoteMask);
                    const p2Mask =
                      p2Inputs.get(currentFrame) ?? (localRole === 'p2' ? localMaskNow : lastRemoteMask);

                    wasm.setPlayer1InputMask(p1Mask);
                    wasm.setPlayer2InputMask(p2Mask);
                    p1Inputs.delete(currentFrame);
                    p2Inputs.delete(currentFrame);
                    currentFrame++;
                    fpsFrames++;
                  }
                } else {
                  accumulator = 0;
                }

                if (now - fpsTimer >= 1000) {
                  const measured = fpsFrames;
                  fpsFrames = 0;
                  fpsTimer = now;
                  setNetStats((prev) => ({ ...prev, fps: measured, inputDelay: delayRef.current }));
                }

                lsRaf = requestAnimationFrame(lsLoop);
              };
              lsRaf = requestAnimationFrame(lsLoop);

              // Forensic Netplay Telemetry Log every 3 seconds so any desync root cause is 100% visible!
              const forensicTimer = setInterval(() => {
                if (cancelled) return;
                const totalChecks = remoteFrameHits + remoteFrameMisses;
                const hitPct = totalChecks > 0 ? Math.round((remoteFrameHits / totalChecks) * 100) : 0;
                pushLog(
                  'info',
                  'diag',
                  `role=${localRole} ready=${String(remoteReady)} udp=${String(p2pRoom.hasOpenUdpChannel())} rtt=${liveRttMs}ms delay=${delayRef.current}f | curF=${currentFrame} remF=${lastRemoteCurrentFrame} adv=${smoothedFrameAdv.toFixed(1)}f | tx=${txPkts} rx=${rxPkts} rxBtn=${rxNonZeroMasks} | hits=${remoteFrameHits}/${totalChecks}(${hitPct}%) unacked=${unackedLocal.length} ackR=${remoteAckedLocalFrame} ackL=${highestContiguousRemoteFrame} | diff=${lastScreenDiffPct >= 0 ? `${lastScreenDiffPct}%` : 'n/a'}`
                );
              }, 3000);

              lockstepCleanup = () => {
                cancelAnimationFrame(lsRaf);
                clearInterval(readyPing);
                clearInterval(rttTimer);
                clearInterval(sigTimer);
                clearInterval(forensicTimer);
                manualSyncRef.current = null;
                p2pRoom.onLockstepInput = undefined;
                p2pRoom.onGgpoPacket = undefined;
                p2pRoom.onLockstepReady = undefined;
                p2pRoom.onUdpChannelState = undefined;
                p2pRoom.onSyncStateReceived = undefined;
                p2pRoom.onRemoteScreenSig = undefined;
                p2pRoom.onRomRequested = undefined;
                p2pRoom.onRomReceiveProgress = undefined;
                p2pRoom.onRomReceived = undefined;
                p2pRoom.onRomError = undefined;
              };
              return;
            }

            attachHostBroadcaster();
            setStatusBanner(
              isHostStreamHost
                ? `HOST-STREAM P2P ATIVO — ${session.game.title} (${effectiveFileName})`
                : `WASM ${session.game.core.toUpperCase()} ativo — ${effectiveFileName}`
            );
            // Delayed health check to diagnose silent blank canvas
            setTimeout(() => {
              if (cancelled || !canvasRef.current) return;
              const c = canvasRef.current;
              pushLog(
                'info',
                'health',
                `Check 5s: canvas=${c.width}x${c.height} (CSS ${c.clientWidth}x${c.clientHeight}), running=${String(wasmCoreRef.current?.isRunning())}`
              );
            }, 5000);
            return;
          } catch (err) {
            const msg = err instanceof Error ? `${err.name}: ${err.message}\n${err.stack ?? ''}` : String(err);
            pushLog('error', 'wasm', `Falha ao iniciar WASM (${session.game.core}): ${msg}`);
            setShowLogs(true);
            setBootProgress({ percent: 100, stage: 'Erro ao iniciar emulador WASM', done: true, failed: true });
            setStatusBanner(`Erro no WASM (${session.game.core}) — veja os Logs acima`);
            return;
          } finally {
            window.removeEventListener('error', onWinErr);
            window.removeEventListener('unhandledrejection', onRej);
          }
        }
        return;
      }

      if (cancelled) return;
      neoCore.attachCanvas(canvas);
      neoCore.reset();
      setUsingWasm(false);
      attachHostBroadcaster();

      // Start Replay recording for non-replay sessions
      if (session.mode !== 'replay') {
        recorderRef.current.start(
          {
            gameId: session.game.id,
            romName: session.game.romName,
            romHash: session.game.builtIn ? 'builtin-neofighter-v1' : 'sandbox',
            core: 'neofighter',
            p1Name: selfName,
            p2Name: session.mode === 'training' ? 'Training Dummy' : 'Opponent',
          },
          neoCore.serialize()
        );
      } else if (session.replay) {
        const cp = decodeReplayCheckpoint(session.replay, 0);
        if (cp) neoCore.unserialize(cp.bytes);
        replayFrameRef.current = 0;
        setStatusBanner(`Replay .fcn — ${session.replay.header.p1Name} vs ${session.replay.header.p2Name}`);
      }

      if (session.mode === 'training') {
        setStatusBanner('Training Mode++ Ativo — Hitboxes, Frame Data, Input Display & Dummy 5-Slots');
      } else if (session.mode === 'local') {
        setStatusBanner('Arcade Local 60 FPS — Teclado / Gamepad + SOCD Cleaner');
      }

      // Fixed 60Hz Game Loop
      let lastTime = performance.now();
      let accumulator = 0;
      let framesThisSec = 0;
      let fpsTimer = lastTime;
      let hudTick = 0;
      let measuredFps = 60;
      const STEP_MS = 1000 / 60;

      const loop = (now: number) => {
        if (cancelled) return;
        const dt = Math.min(50, now - lastTime);
        lastTime = now;

        if (pausedRef.current) {
          accumulator = 0;
          rafId = requestAnimationFrame(loop);
          return;
        }

        const speedMult = session.mode === 'replay' && !takeoverSideRef.current ? replaySpeedRef.current : 1;
        accumulator += dt * speedMult;

        while (accumulator >= STEP_MS) {
          accumulator -= STEP_MS;
          const localMask = inputMgr.poll();

          if (session.mode === 'replay' && session.replay) {
            if (!replayPausedRef.current) {
              const f = replayFrameRef.current;
              const recP1 = session.replay.inputs[f * 2] ?? 0;
              const recP2 = session.replay.inputs[f * 2 + 1] ?? 0;
              const p1In = takeoverSideRef.current === 1 ? localMask : recP1;
              const p2In = takeoverSideRef.current === 2 ? localMask : recP2;
              if (f < session.replay.header.totalFrames || takeoverSideRef.current !== null) {
                training.recordP1InputHistory(p1In);
                neoCore.step(p1In, p2In, true);
                replayFrameRef.current++;
              } else {
                replayPausedRef.current = true;
              }
            }
          } else if (isHostStreamHost) {
            const p2Remote = remoteP2InputRef.current;
            training.recordP1InputHistory(localMask);
            neoCore.step(localMask, p2Remote, true);
            recorderRef.current.recordFrame(localMask, p2Remote, () => neoCore.serialize());
          } else if (session.mode === 'training') {
            const dbg = neoCore.getDebugState();
            const { p1Input, p2Input } = training.computeDummyInput(localMask, dbg.p2);
            training.recordP1InputHistory(p1Input);
            neoCore.step(p1Input, p2Input, true);
            if (training.config.autoRefill) neoCore.refillTrainingMeters();
            recorderRef.current.recordFrame(p1Input, p2Input, () => neoCore.serialize());
          } else {
            // Local vs simple sparring AI
            const snap = neoCore.getSnapshot();
            const dist = snap.p2.x - snap.p1.x;
            let aiInput = 0;
            if (Math.abs(dist) > 58) aiInput |= dist > 0 ? InputBit.LEFT : InputBit.RIGHT;
            else if (snap.frame % 38 === 0) aiInput |= InputBit.MP;
            else if (snap.frame % 53 === 0) aiInput |= InputBit.DOWN | InputBit.MK;
            else if (snap.frame % 19 < 7) aiInput |= dist > 0 ? InputBit.RIGHT : InputBit.LEFT;

            training.recordP1InputHistory(localMask);
            neoCore.step(localMask, aiInput, true);
            recorderRef.current.recordFrame(localMask, aiInput, () => neoCore.serialize());
          }

          // Render Hitboxes overlay on top of canvas
          if (hitboxCanvasRef.current) {
            const dbg = neoCore.getDebugState();
            training.renderHitboxOverlay(hitboxCanvasRef.current, neoCore.width, neoCore.height, dbg.p1, dbg.p2);
          }

          framesThisSec++;
        }

        if (now - fpsTimer >= 1000) {
          measuredFps = framesThisSec;
          framesThisSec = 0;
          fpsTimer = now;
        }

        // Throttled HUD sync (~10 Hz)
        if (++hudTick % 6 === 0) {
          const dbg = neoCore.getDebugState();
          setInputHistory([...training.getInputHistory()]);
          setFrameHud({
            p1Adv: dbg.p1.frameAdvantage,
            p1Move: dbg.p1.moveName,
            p2Combo: dbg.p2.comboCount,
            p2Dmg: dbg.p2.comboDamage,
            p1Stun: Math.round((dbg.p1.stun / dbg.p1.maxStun) * 100),
            p2Stun: Math.round((dbg.p2.stun / dbg.p2.maxStun) * 100),
          });
          setSlotLengths(training.getSlotLengths());

          setNetStats((prev) => ({
            ...prev,
            fps: measuredFps,
            inputDelay,
          }));

          if (session.mode === 'replay') {
            setReplayUi((prev) => ({
              ...prev,
              frame: replayFrameRef.current,
              paused: replayPausedRef.current,
              takeoverSide: takeoverSideRef.current,
            }));
          }
        }

        rafId = requestAnimationFrame(loop);
      };

      rafId = requestAnimationFrame(loop);
    };

    void boot();

    // Hotkeys F5 (Save State) / F8 (Load State)
    const onHotkey = async (e: KeyboardEvent) => {
      if (e.code === 'F5') {
        e.preventDefault();
        if (ggpoCoreRef.current && !isWasmLockstep) {
          if (ggpoCoreRef.current.saveSlot(11)) {
            setStatusBanner('Ponto salvo em <1ms (F8 para restaurar)!');
          }
        } else if (wasmCoreRef.current?.isRunning()) {
          const state = await wasmCoreRef.current.saveState();
          trainingRef.current.setSavedState(state);
          setStatusBanner(`Save State WASM salvo (${(state.byteLength / 1024).toFixed(0)} KB)`);
        } else if (neoCoreRef.current) {
          trainingRef.current.setSavedState(neoCoreRef.current.serialize());
          setStatusBanner('Save State salvo (F8 para restaurar)');
        }
      } else if (e.code === 'F8') {
        e.preventDefault();
        if (ggpoCoreRef.current && !isWasmLockstep) {
          if (ggpoCoreRef.current.loadSlot(11)) {
            setStatusBanner('Save State restaurado instantaneamente!');
          }
          return;
        }
        const saved = trainingRef.current.getSavedState();
        if (!saved) return;
        if (wasmCoreRef.current?.isRunning()) {
          await wasmCoreRef.current.loadState(saved);
          setStatusBanner('Save State WASM restaurado!');
        } else if (neoCoreRef.current) {
          neoCoreRef.current.unserialize(saved);
          neoCoreRef.current.render();
          setStatusBanner('Save State restaurado!');
        }
      }
    };
    window.addEventListener('keydown', onHotkey);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onHotkey);
      inputMgr.detach();
      lockstepCleanup?.();
      unsubHostStream?.();
      void wasmCoreRef.current?.destroy();
      wasmCoreRef.current = null;
    };
  }, [session, bootNonce]);

  const handleSaveReplay = async () => {
    const snap = neoCoreRef.current?.getSnapshot();
    const file = recorderRef.current.finish(
      { p1: snap?.p1Wins ?? 0, p2: snap?.p2Wins ?? 0 },
      netStats.rttMs
    );
    if (file) {
      await saveReplayToLibrary(file);
      onReplaySaved();
      setStatusBanner(`Replay .fcn salvo! (${file.header.totalFrames} frames)`);
    }
  };

  const handleSeekReplay = (targetFrame: number) => {
    if (!session.replay || !neoCoreRef.current) return;
    const cp = decodeReplayCheckpoint(session.replay, targetFrame);
    if (!cp) return;
    neoCoreRef.current.unserialize(cp.bytes);
    for (let f = cp.frame; f < targetFrame; f++) {
      const p1 = session.replay.inputs[f * 2] ?? 0;
      const p2 = session.replay.inputs[f * 2 + 1] ?? 0;
      neoCoreRef.current.step(p1, p2, f === targetFrame - 1);
    }
    neoCoreRef.current.render();
    replayFrameRef.current = targetFrame;
    setReplayUi((prev) => ({ ...prev, frame: targetFrame }));
  };

  const handleStepFrame = () => {
    if (!session.replay || !neoCoreRef.current) return;
    replayPausedRef.current = true;
    const f = replayFrameRef.current;
    const p1 = session.replay.inputs[f * 2] ?? 0;
    const p2 = session.replay.inputs[f * 2 + 1] ?? 0;
    neoCoreRef.current.step(p1, p2, true);
    replayFrameRef.current = f + 1;
    setReplayUi((prev) => ({ ...prev, frame: f + 1, paused: true }));
  };

  const handleTakeover = (side: 1 | 2 | null) => {
    takeoverSideRef.current = side;
    if (side !== null) {
      takeoverAnchorFrameRef.current = Math.max(0, replayFrameRef.current - 90);
      replayPausedRef.current = false;
      setStatusBanner(`REPLAY TAKEOVER ATIVO — Você está controlando P${side}!`);
    } else {
      setStatusBanner('Retornando ao Replay Original');
    }
    setReplayUi((prev) => ({ ...prev, takeoverSide: side, paused: false }));
  };

  const handleToggleClip = async () => {
    if (!canvasRef.current) return;
    if (!replayUi.recordingClip) {
      const ok = clipExporterRef.current.start(canvasRef.current, 60);
      if (ok) {
        setReplayUi((p) => ({ ...p, recordingClip: true }));
        setStatusBanner('Gravando Clip 60 FPS (WebM)...');
      }
    } else {
      const blob = await clipExporterRef.current.stop();
      setReplayUi((p) => ({ ...p, recordingClip: false }));
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `fightcade-neo-clip-${Date.now()}.webm`;
        a.click();
        URL.revokeObjectURL(url);
        setStatusBanner('Clip WebM 60 FPS exportado!');
      }
    }
  };

  const activeShader = BUILTIN_SHADERS[shader];

  const setTouchBit = (bit: number, down: boolean) => {
    const cur = (inputMgrRef.current as unknown as { virtualTouchMask?: number })?.virtualTouchMask ?? 0;
    inputMgrRef.current?.setVirtualTouchMask(down ? cur | bit : cur & ~bit);
  };

  return (
    <div className="col" style={{ gap: 12 }}>
      {/* Top Arena Controls */}
      <div className="card between">
        <div className="row">
          <button className="btn btn-sm" onClick={onExit}><ArrowLeft size={14} /> Voltar</button>
          <strong>{session.game.title}</strong>
          <span className="pill pill-cyan">{usingWasm ? `WASM: ${session.game.core}` : '60Hz Engine'}</span>
          <span className="muted" style={{ fontSize: 12 }}>{statusBanner}</span>
        </div>

        <div className="row" style={{ gap: 6, flexWrap: 'wrap', position: 'relative' }}>
          {/* Custom React Dropdowns (immune to RetroArch/Emscripten global listeners that block native <select>!) */}
          {isWasmLockstep && (
            <div style={{ position: 'relative' }} onMouseDown={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setOpenMenu((m) => (m === 'delay' ? null : 'delay'))}
              >
                Delay: {autoDelay ? `Auto (${inputDelay}f)` : `${inputDelay}f`} ▾
              </button>
              {openMenu === 'delay' && (
                <div
                  className="card col"
                  style={{
                    position: 'absolute',
                    top: '110%',
                    left: 0,
                    zIndex: 50,
                    minWidth: 190,
                    padding: 6,
                    gap: 4,
                    background: '#11131a',
                    borderColor: 'var(--border)',
                    boxShadow: '0 10px 28px rgba(0,0,0,0.65)',
                  }}
                >
                  {(['auto', '2', '3', '4', '5', '6'] as const).map((val) => {
                    const label =
                      val === 'auto'
                        ? `Auto (${inputDelay}f pelo ping)`
                        : `${val}f (${val === '2' ? '<55ms' : val === '3' ? '55–85ms' : val === '4' ? '85–120ms' : val === '5' ? '120–155ms' : '155ms+'})`;
                    const active = (val === 'auto' && autoDelay) || (!autoDelay && String(inputDelay) === val);
                    return (
                      <button
                        key={val}
                        type="button"
                        className={`btn btn-sm ${active ? 'btn-active' : ''}`}
                        style={{ justifyContent: 'flex-start' }}
                        onClick={() => {
                          if (val === 'auto') {
                            autoDelayRef.current = true;
                            setAutoDelay(true);
                          } else {
                            const n = Number(val);
                            autoDelayRef.current = false;
                            setAutoDelay(false);
                            delayRef.current = n;
                            setInputDelay(n);
                          }
                          setOpenMenu(null);
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {isWasmLockstep && (
            <button
              type="button"
              className="btn btn-sm"
              style={{ borderColor: 'rgba(34, 197, 94, 0.45)', color: '#86efac' }}
              title={
                session.localRole === 'p1'
                  ? 'Auto-Sync ativo (a cada pausa/10s). Clique para forçar ressincronização imediata!'
                  : 'Auto-Sync ativo — recebendo sincronização automática do P1'
              }
              onClick={() => {
                if (session.localRole === 'p1') {
                  manualSyncRef.current?.();
                  setStatusBanner('Sincronizando estado do jogo com o oponente...');
                }
              }}
            >
              ⚡ Auto-Sync {syncCount > 0 ? `(${syncCount})` : 'ON'}
            </button>
          )}

          {isHostStreamHost && session.p2pRoom && (
            <div style={{ position: 'relative' }} onMouseDown={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setOpenMenu((m) => (m === 'stream' ? null : 'stream'))}
              >
                Stream: {streamQuality === 'low-latency' ? 'Baixa Latência (3.0M)' : streamQuality === 'balanced' ? 'Equilibrado (4.5M)' : 'Alta (7.0M)'} ▾
              </button>
              {openMenu === 'stream' && (
                <div
                  className="card col"
                  style={{
                    position: 'absolute',
                    top: '110%',
                    left: 0,
                    zIndex: 50,
                    minWidth: 210,
                    padding: 6,
                    gap: 4,
                    background: '#11131a',
                    borderColor: 'var(--border)',
                    boxShadow: '0 10px 28px rgba(0,0,0,0.65)',
                  }}
                >
                  {([
                    { id: 'low-latency', label: 'Baixa Latência (3.0 Mbps)' },
                    { id: 'balanced', label: 'Equilibrado (4.5 Mbps)' },
                    { id: 'high', label: 'Alta Qualidade (7.0 Mbps)' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`btn btn-sm ${streamQuality === opt.id ? 'btn-active' : ''}`}
                      style={{ justifyContent: 'flex-start' }}
                      onClick={() => {
                        setStreamQuality(opt.id);
                        session.p2pRoom?.setStreamQuality(opt.id);
                        setStatusBanner(`Qualidade do stream alterada: ${opt.label}`);
                        setOpenMenu(null);
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div style={{ position: 'relative' }} onMouseDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setOpenMenu((m) => (m === 'shader' ? null : 'shader'))}
            >
              Shader: {activeShader.name} ▾
            </button>
            {openMenu === 'shader' && (
              <div
                className="card col"
                style={{
                  position: 'absolute',
                  top: '110%',
                  left: 0,
                  zIndex: 50,
                  minWidth: 210,
                  padding: 6,
                  gap: 4,
                  background: '#11131a',
                  borderColor: 'var(--border)',
                  boxShadow: '0 10px 28px rgba(0,0,0,0.65)',
                }}
              >
                {Object.values(BUILTIN_SHADERS).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`btn btn-sm ${shader === s.id ? 'btn-active' : ''}`}
                    style={{ justifyContent: 'flex-start' }}
                    onClick={() => {
                      setShader(s.id as ShaderPreset);
                      setOpenMenu(null);
                    }}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Quick Reset / Undo Selection (Save F5 / Restore F8) */}
          {!isHostStreamViewer && (
            <>
              <button
                type="button"
                className="btn btn-sm"
                onMouseDown={(e) => e.stopPropagation()}
                title="Reiniciar placa arcade (volta para tela inicial / seleção de personagem)"
                onClick={() => {
                  if (ggpoRestartRef.current) {
                    ggpoRestartRef.current(true);
                    setStatusBanner('Reiniciando placa em sincronia GGPO (Frame 0)...');
                  } else if (ggpoCoreRef.current) {
                    ggpoCoreRef.current.reset();
                    session.p2pRoom?.sendRestartMatch(selfName);
                    setStatusBanner('Jogo reiniciado — selecione os personagens novamente!');
                  } else if (wasmCoreRef.current?.isRunning()) {
                    wasmCoreRef.current.restart();
                    session.p2pRoom?.sendRestartMatch(selfName);
                    setStatusBanner('Jogo reiniciado — selecione os personagens novamente!');
                  } else if (neoCoreRef.current) {
                    neoCoreRef.current.reset();
                    session.p2pRoom?.sendRestartMatch(selfName);
                    setStatusBanner('Luta reiniciada!');
                  }
                }}
              >
                <RotateCcw size={13} /> Reiniciar
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onMouseDown={(e) => e.stopPropagation()}
                title="Salvar ponto atual (F5) — útil na tela de seleção de personagem!"
                onClick={async () => {
                  try {
                    if (ggpoCoreRef.current && !isWasmLockstep) {
                      if (ggpoCoreRef.current.saveSlot(11)) {
                        setStatusBanner('Ponto salvo em <1ms! Clique em "Desfazer (F8)" para voltar.');
                      }
                    } else if (wasmCoreRef.current?.isRunning()) {
                      const state = await wasmCoreRef.current.saveState();
                      trainingRef.current.setSavedState(state);
                      setStatusBanner('Ponto salvo! Clique em "Voltar Ponto" (ou F8) para desfazer.');
                    } else if (neoCoreRef.current) {
                      trainingRef.current.setSavedState(neoCoreRef.current.serialize());
                      setStatusBanner('Ponto salvo! Clique em "Voltar Ponto" (ou F8) para desfazer.');
                    }
                  } catch {
                    setStatusBanner('Não foi possível salvar ponto neste momento.');
                  }
                }}
              >
                <Save size={13} /> Salvar (F5)
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onMouseDown={(e) => e.stopPropagation()}
                title="Desfazer / voltar ao último ponto salvo (F8)"
                onClick={async () => {
                  if (ggpoCoreRef.current && !isWasmLockstep) {
                    if (ggpoCoreRef.current.loadSlot(11)) {
                      setStatusBanner('Desfeito! Voltou ao ponto salvo.');
                    } else {
                      setStatusBanner('Salve um ponto antes (F5) ou clique em "Reiniciar"!');
                    }
                    return;
                  }
                  const saved = trainingRef.current.getSavedState();
                  if (!saved) {
                    setStatusBanner('Salve um ponto antes (F5) ou clique em "Reiniciar" para voltar à seleção!');
                    return;
                  }
                  try {
                    if (wasmCoreRef.current?.isRunning()) {
                      await wasmCoreRef.current.loadState(saved);
                      setStatusBanner('Desfeito! Voltou ao ponto salvo.');
                    } else if (neoCoreRef.current) {
                      neoCoreRef.current.unserialize(saved);
                      neoCoreRef.current.render();
                      setStatusBanner('Desfeito! Voltou ao ponto salvo.');
                    }
                  } catch {
                    setStatusBanner('Erro ao restaurar ponto salvo.');
                  }
                }}
              >
                <ArrowLeft size={13} /> Desfazer (F8)
              </button>
            </>
          )}

          <button
            type="button"
            className="btn btn-sm"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => {
              const next = !muted;
              setMuted(next);
              audioRef.current.setMuted(next);
              wasmCoreRef.current?.setMuted(next);
              ggpoCoreRef.current?.setMuted(next);
              if (videoRef.current) videoRef.current.muted = next;
            }}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>

          <button className={`btn btn-sm ${gameFocused ? 'btn-active' : ''}`} onClick={enterGameFocus}>
            <Gamepad2 size={13} /> {gameFocused ? 'Focado (ESC p/ sair)' : 'Focar Jogo'}
          </button>

          <button className="btn btn-sm" onClick={() => void toggleFullscreen()} title="Tela Cheia (ESC para sair)">
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            {isFullscreen ? 'Sair Tela Cheia' : 'Tela Cheia'}
          </button>

          <button className={`btn btn-sm ${showLogs ? 'btn-active' : ''}`} onClick={() => setShowLogs((v) => !v)}>
            <Terminal size={13} /> Logs ({logs.length})
          </button>

          <button className="btn btn-sm" onClick={onOpenControls}>
            Controles / SOCD
          </button>

          <button className={`btn btn-sm ${showTouch ? 'btn-active' : ''}`} onClick={() => setShowTouch((v) => !v)}>
            <Smartphone size={14} /> Touch
          </button>

          {session.mode !== 'replay' && !usingWasm && (
            <button className="btn btn-cyan btn-sm" onClick={() => void handleSaveReplay()}>
              <Save size={14} /> Salvar Replay .fcn
            </button>
          )}

          <button
            className={`btn btn-sm ${replayUi.recordingClip ? 'btn-danger' : ''}`}
            onClick={() => void handleToggleClip()}
          >
            <Camera size={14} /> {replayUi.recordingClip ? 'Parar Clip' : 'Exportar Clip'}
          </button>
        </div>
      </div>

      {/* Main Arcade Stage with CRT Shader, Auto-Hiding Loading Overlay, Game Focus, Fullscreen & Network HUD */}
      <div
        ref={stageWrapperRef}
        className="stage-wrapper"
        onClick={enterGameFocus}
        style={{
          cursor: gameFocused ? 'default' : 'pointer',
          borderRadius: isFullscreen ? '0px' : activeShader.curvaturePx ? `${activeShader.curvaturePx}px` : '12px',
          borderColor: gameFocused ? '#e11d48' : undefined,
          boxShadow: gameFocused
            ? '0 0 0 2px rgba(225, 29, 72, 0.55)'
            : activeShader.vignetteStrength
              ? `inset 0 0 60px rgba(0,0,0,${activeShader.vignetteStrength})`
              : undefined,
        }}
      >
        {/* Loading Overlay on top of the game stage — fades out and disappears once ready */}
        {!session.game.builtIn && session.mode !== 'replay' && bootProgress.percent > 0 && !hideLoadingOverlay && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 20,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
              padding: 24,
              background: 'rgba(9, 10, 14, 0.86)',
              backdropFilter: 'blur(6px)',
              opacity: bootProgress.done && !bootProgress.failed ? 0 : 1,
              transition: 'opacity 0.65s ease',
              pointerEvents: bootProgress.done && !bootProgress.failed ? 'none' : 'auto',
            }}
          >
            <strong style={{ fontSize: 16, letterSpacing: '0.03em' }}>{session.game.title}</strong>
            <div style={{ width: '100%', maxWidth: 420 }} className="col">
              <div className="between" style={{ fontSize: 12 }}>
                <span style={{ color: bootProgress.failed ? '#fca5a5' : bootProgress.done ? '#4ade80' : '#e2e8f0', fontWeight: 600 }}>
                  {bootProgress.stage}
                </span>
                <span className="mono muted">{bootProgress.percent}%</span>
              </div>
              <div style={{ width: '100%', height: 7, background: '#171b26', borderRadius: 999, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${bootProgress.percent}%`,
                    height: '100%',
                    background: bootProgress.failed
                      ? '#ef4444'
                      : bootProgress.done
                        ? '#22c55e'
                        : 'linear-gradient(90deg, #e11d48, #38bdf8)',
                    transition: 'width 0.25s ease',
                  }}
                />
              </div>
            </div>
            {bootProgress.failed && (
              <button className="btn btn-primary btn-sm" onClick={() => setShowLogs(true)}>
                <Terminal size={12} /> Ver Logs do Erro
              </button>
            )}
          </div>
        )}
        {isHostStreamViewer ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={muted}
            className="stage-canvas"
            style={{ filter: activeShader.cssFilter, imageRendering: 'pixelated' }}
          />
        ) : (
          <canvas
            key={bootNonce}
            ref={canvasRef}
            tabIndex={0}
            className="stage-canvas"
            style={{ filter: activeShader.cssFilter, outline: 'none', imageRendering: 'pixelated' }}
          />
        )}
        {!usingWasm && !isHostStreamViewer && <canvas ref={hitboxCanvasRef} className="stage-overlay" />}

        {activeShader.scanlineOpacity > 0 && (
          <div className="crt-scanlines" style={{ opacity: activeShader.scanlineOpacity }} />
        )}

        {/* Paused Overlay (ESC pauses game + syncs to partner over P2P + releases focus/fullscreen) */}
        {isPaused && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              resumeGame();
            }}
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 12,
              background: 'rgba(8, 9, 13, 0.72)',
              backdropFilter: 'blur(3px)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
              cursor: 'pointer',
            }}
          >
            <div className="row" style={{ gap: 8 }}>
              <Pause size={22} color="#e11d48" />
              <strong style={{ fontSize: 20, letterSpacing: '0.08em', color: '#ffffff' }}>
                JOGO PAUSADO{pausedBy ? ` POR ${pausedBy.toUpperCase()}` : ''}
              </strong>
            </div>
            <span className="muted" style={{ fontSize: 12.5 }}>
              Clique na tela ou pressione ESC novamente para continuar
            </span>
            <button
              className="btn btn-primary"
              onClick={(e) => {
                e.stopPropagation();
                resumeGame();
              }}
            >
              <Play size={14} /> Continuar Jogo
            </button>
          </div>
        )}

        {/* Game Focus hint badge (ESC to pause / release focus / exit fullscreen) */}
        {gameFocused && !isPaused && (
          <div
            className="mono"
            style={{
              position: 'absolute',
              bottom: 8,
              left: '50%',
              transform: 'translateX(-50%)',
              background: 'rgba(9, 10, 14, 0.78)',
              border: '1px solid rgba(225, 29, 72, 0.45)',
              borderRadius: 6,
              padding: '3px 10px',
              fontSize: 10.5,
              color: '#fda4af',
              pointerEvents: 'none',
            }}
          >
            FOCO ATIVO — Pressione ESC para pausar / liberar teclado / sair da tela cheia
          </div>
        )}

        {/* Network & Performance HUD */}
        <div className="net-hud mono">
          <span style={{ color: '#22c55e' }}>{netStats.fps} FPS</span>
          {(isWasmLockstep || isHostStreamHost || isHostStreamViewer) && udpActive && (
            <span style={{ color: '#4ade80' }}>UDP PURO</span>
          )}
          {rtcTelemetry?.codec && (
            <span style={{ color: '#a78bfa' }}>
              {rtcTelemetry.codec} {rtcTelemetry.bitrateKbps > 0 ? `${rtcTelemetry.bitrateKbps}k` : ''}
            </span>
          )}
          {rtcTelemetry && (rtcTelemetry.jitterMs > 0 || rtcTelemetry.packetLossPct > 0) && (
            <span style={{ color: rtcTelemetry.packetLossPct > 2 ? '#ef4444' : '#94a3b8' }}>
              Jit {rtcTelemetry.jitterMs}ms • Loss {rtcTelemetry.packetLossPct}%
            </span>
          )}
          {(isHostStreamHost || isHostStreamViewer) && (
            <span style={{ color: '#f43f5e' }}>
              {isHostStreamHost ? `HOST P2P • Relay ${relayPeersCount}` : `P2P STREAM • Relay ${relayPeersCount}`}
            </span>
          )}
          <span style={{ color: '#22d3ee' }}>RTT {netStats.rttMs}ms</span>
          <span>Delay {netStats.inputDelay}f</span>
          <span style={{ color: netStats.rollbackFrames > 0 ? '#f97316' : '#94a3b8' }}>
            RB {netStats.rollbackFrames}f (max {netStats.maxRollbackSeen}f)
          </span>
          {netStats.desyncDetected && <span style={{ color: '#ef4444' }}>DESYNC!</span>}
        </div>

        {/* Training Mode++ Input Display Overlay */}
        {!usingWasm && trainingUi.showInputDisplay && (
          <div className="input-display-overlay mono">
            {inputHistory.slice(0, 12).map((h, i) => (
              <div key={i} className="between" style={{ fontSize: 10.5 }}>
                <span style={{ color: '#22d3ee' }}>{h.directionLabel} {h.buttons.join('+')}</span>
                <span style={{ color: '#94a3b8' }}>{h.frames}f</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Compact Controls Cheat-Sheet for WASM Arcade */}
      {usingWasm && (
        <div className="card between mono" style={{ padding: '8px 14px', fontSize: 11.5 }}>
          <span>
            Mover: <strong style={{ color: '#f1f5f9' }}>{inputProfile.keyboard.UP}/{inputProfile.keyboard.LEFT}/{inputProfile.keyboard.DOWN}/{inputProfile.keyboard.RIGHT}</strong>
          </span>
          <span>
            Socos: <strong style={{ color: '#e11d48' }}>{inputProfile.keyboard.LP}/{inputProfile.keyboard.MP}/{inputProfile.keyboard.HP}</strong> • Chutes:{' '}
            <strong style={{ color: '#38bdf8' }}>{inputProfile.keyboard.LK}/{inputProfile.keyboard.MK}/{inputProfile.keyboard.HK}</strong>
          </span>
          <span>
            Ficha (Coin): <strong style={{ color: '#f59e0b' }}>{inputProfile.keyboard.COIN}</strong> • Start:{' '}
            <strong style={{ color: '#4ade80' }}>{inputProfile.keyboard.START}</strong>
          </span>
          <span className="muted">Controle USB/Bluetooth: Plug &amp; Play</span>
        </div>
      )}

      {/* Live Frame Data Bar */}
      {!usingWasm && trainingUi.showFrameData && (
        <div className="card between mono" style={{ padding: '8px 14px', fontSize: 12 }}>
          <span>Golpe P1: <strong style={{ color: '#f97316' }}>{frameHud.p1Move}</strong></span>
          <span>
            Frame Advantage:{' '}
            <strong style={{ color: frameHud.p1Adv >= 0 ? '#22c55e' : '#ef4444' }}>
              {frameHud.p1Adv >= 0 ? `+${frameHud.p1Adv}F` : `${frameHud.p1Adv}F`}
            </strong>
          </span>
          <span>Combo: <strong style={{ color: '#eab308' }}>{frameHud.p2Combo} hits ({frameHud.p2Dmg} dmg)</strong></span>
          <span>Stun P1: {frameHud.p1Stun}% | P2: {frameHud.p2Stun}%</span>
          <span className="muted">Dica: → rápido = Parry | U/I/O/J/K/L = 6 botões | P = Hadouken | ; = Super Art</span>
        </div>
      )}

      {/* Replay Timeline & Replay Takeover Controls (Stage 6) */}
      {session.mode === 'replay' && session.replay && (
        <div className="card col">
          <div className="between">
            <div className="row">
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  replayPausedRef.current = !replayPausedRef.current;
                  setReplayUi((p) => ({ ...p, paused: replayPausedRef.current }));
                }}
              >
                {replayUi.paused ? <Play size={14} /> : <Pause size={14} />}
                {replayUi.paused ? 'Play' : 'Pausar'}
              </button>
              <button className="btn btn-sm" onClick={handleStepFrame}>
                <SkipForward size={14} /> +1 Frame
              </button>
              {[0.25, 0.5, 1, 2].map((sp) => (
                <button
                  key={sp}
                  className={`btn btn-sm ${replayUi.speed === sp ? 'btn-active' : ''}`}
                  onClick={() => {
                    replaySpeedRef.current = sp;
                    setReplayUi((p) => ({ ...p, speed: sp }));
                  }}
                >
                  <FastForward size={12} /> {sp}x
                </button>
              ))}
            </div>

            <div className="row">
              <button
                className={`btn btn-sm ${replayUi.takeoverSide === 1 ? 'btn-primary' : ''}`}
                onClick={() => handleTakeover(replayUi.takeoverSide === 1 ? null : 1)}
              >
                <Sparkles size={13} /> {replayUi.takeoverSide === 1 ? 'Sair Takeover P1' : 'Assumir P1 (Takeover)'}
              </button>
              <button
                className={`btn btn-sm ${replayUi.takeoverSide === 2 ? 'btn-cyan' : ''}`}
                onClick={() => handleTakeover(replayUi.takeoverSide === 2 ? null : 2)}
              >
                <Sparkles size={13} /> {replayUi.takeoverSide === 2 ? 'Sair Takeover P2' : 'Assumir P2 (Takeover)'}
              </button>
              {replayUi.takeoverSide !== null && (
                <button
                  className="btn btn-sm"
                  onClick={() => handleSeekReplay(takeoverAnchorFrameRef.current)}
                >
                  <RotateCcw size={13} /> Repetir Momento
                </button>
              )}
            </div>
          </div>

          <input
            type="range"
            min={0}
            max={Math.max(1, replayUi.totalFrames)}
            value={Math.min(replayUi.frame, replayUi.totalFrames)}
            onChange={(e) => handleSeekReplay(Number(e.target.value))}
            style={{ width: '100%' }}
          />
          <div className="between muted mono" style={{ fontSize: 11 }}>
            <span>Frame {replayUi.frame} / {replayUi.totalFrames}</span>
            <span>Rounds: {session.replay.header.roundMarkers.join(', ')}</span>
          </div>
        </div>
      )}

      {/* Training Mode++ Control Deck (Stage 5) */}
      {!usingWasm && (session.mode === 'training' || session.mode === 'local') && (
        <div className="card col">
          <div className="between">
            <div className="row">
              <Dumbbell size={15} color="#f97316" />
              <strong style={{ fontSize: 13 }}>Training Mode++ & Diagnóstico de Rollback</strong>
            </div>
            <div className="row">
              <button
                className={`btn btn-sm ${trainingUi.showHitboxes ? 'btn-active' : ''}`}
                onClick={() => {
                  const v = !trainingUi.showHitboxes;
                  trainingRef.current.config.showHitboxes = v;
                  setTrainingUi((p) => ({ ...p, showHitboxes: v }));
                }}
              >
                <Layers size={12} /> Hitboxes
              </button>
              <button
                className={`btn btn-sm ${trainingUi.showInputDisplay ? 'btn-active' : ''}`}
                onClick={() => {
                  const v = !trainingUi.showInputDisplay;
                  trainingRef.current.config.showInputDisplay = v;
                  setTrainingUi((p) => ({ ...p, showInputDisplay: v }));
                }}
              >
                <Activity size={12} /> Input Display
              </button>
              <button
                className={`btn btn-sm ${trainingUi.autoRefill ? 'btn-active' : ''}`}
                onClick={() => {
                  const v = !trainingUi.autoRefill;
                  trainingRef.current.config.autoRefill = v;
                  setTrainingUi((p) => ({ ...p, autoRefill: v }));
                }}
              >
                Auto-Refill
              </button>
              <button className="btn btn-sm" onClick={() => neoCoreRef.current?.resetPositions('left')}>Canto Esq.</button>
              <button className="btn btn-sm" onClick={() => neoCoreRef.current?.resetPositions('center')}>Centro</button>
              <button className="btn btn-sm" onClick={() => neoCoreRef.current?.resetPositions('right')}>Canto Dir.</button>
            </div>
          </div>

          <div className="between">
            <div className="row">
              <span className="muted">Defesa Dummy:</span>
              <select
                className="select"
                style={{ padding: '4px 8px', fontSize: 12 }}
                value={trainingUi.guardMode}
                onChange={(e) => {
                  const val = e.target.value as DummyGuardMode;
                  trainingRef.current.config.guardMode = val;
                  setTrainingUi((p) => ({ ...p, guardMode: val }));
                }}
              >
                <option value="none">Sem Defesa</option>
                <option value="all">Defender Tudo</option>
                <option value="after-first-hit">Defender após 1º Hit</option>
                <option value="random">Aleatória</option>
              </select>

              <span className="muted" style={{ marginLeft: 8 }}>Dummy Slots:</span>
              {[0, 1, 2, 3, 4].map((idx) => (
                <button
                  key={idx}
                  className={`btn btn-sm ${trainingUi.recordingSlot === idx ? 'btn-danger' : trainingUi.activeSlot === idx ? 'btn-active' : ''}`}
                  onClick={() => {
                    if (trainingUi.recordingSlot === idx) {
                      trainingRef.current.stopRecording();
                      setTrainingUi((p) => ({ ...p, recordingSlot: null }));
                    } else {
                      trainingRef.current.startRecordingSlot(idx);
                      setTrainingUi((p) => ({ ...p, activeSlot: idx, recordingSlot: idx, playbackMode: 'off' }));
                    }
                  }}
                >
                  {trainingUi.recordingSlot === idx ? <Square size={10} /> : <Radio size={10} />}
                  S{idx + 1} ({slotLengths[idx]}f)
                </button>
              ))}

              <button
                className={`btn btn-sm ${trainingUi.playbackMode === 'slot' ? 'btn-primary' : ''}`}
                onClick={() => {
                  const next = trainingUi.playbackMode === 'slot' ? 'off' : 'slot';
                  trainingRef.current.config.playbackMode = next;
                  setTrainingUi((p) => ({ ...p, playbackMode: next }));
                }}
              >
                Tocar Slot
              </button>
              <button
                className={`btn btn-sm ${trainingUi.playbackMode === 'random-slots' ? 'btn-cyan' : ''}`}
                onClick={() => {
                  const next = trainingUi.playbackMode === 'random-slots' ? 'off' : 'random-slots';
                  trainingRef.current.config.playbackMode = next;
                  setTrainingUi((p) => ({ ...p, playbackMode: next }));
                }}
              >
                Mixup Aleatório
              </button>
            </div>

            <div className="row">
              <span className="muted">Delay:</span>
              <select
                className="select"
                style={{ padding: '4px 8px', fontSize: 12 }}
                value={inputDelay}
                onChange={(e) => {
                  const d = Number(e.target.value);
                  setInputDelay(d);
                  delayRef.current = d;
                }}
              >
                {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                  <option key={d} value={d}>{d}f</option>
                ))}
              </select>
              <button
                className="btn btn-sm"
                onClick={() => {
                  if (neoCoreRef.current) setBenchmark(benchmarkSaveStates(neoCoreRef.current, 30));
                }}
              >
                <Gauge size={13} /> Benchmark Rollback
              </button>
            </div>
          </div>

          {benchmark && (
            <div className="pill pill-green mono" style={{ width: 'fit-content' }}>
              SaveState: {(benchmark.stateSizeBytes / 1024).toFixed(1)}KB • serialize {benchmark.avgSerializeMs}ms • load {benchmark.avgUnserializeMs}ms • step {benchmark.avgStepMs}ms → Recomendado até {benchmark.recommendedMaxRollback}f rollback
            </div>
          )}
        </div>
      )}

      {/* Emulator Diagnostic Console — cleanly tucked BELOW the game stage */}
      {showLogs && (
        <div className="card col" style={{ gap: 10 }}>
          <div className="between">
            <div className="row">
              <Terminal size={15} color="#e11d48" />
              <strong style={{ fontSize: 13 }}>Console de Diagnóstico do Emulador (RetroArch / {session.game.core.toUpperCase()})</strong>
            </div>
            <div className="row">
              {session.game.core === 'fbneo' && (
                <>
                  <select
                    className="select mono"
                    style={{ padding: '4px 8px', fontSize: 11.5 }}
                    value={fbneoShortnameOverride}
                    onChange={(e) => setFbneoShortnameOverride(e.target.value)}
                    title="O FBNeo identifica jogos de arcade pelo nome curto do .zip"
                  >
                    <option value="">Shortname Auto</option>
                    <option value="sfiii3n.zip">sfiii3n.zip (3rd Strike No-CD)</option>
                    <option value="sfiii3.zip">sfiii3.zip (3rd Strike Parent)</option>
                    <option value="sfiii3nr1.zip">sfiii3nr1.zip (3rd Strike 990512)</option>
                    <option value="sfiii3u.zip">sfiii3u.zip (3rd Strike USA)</option>
                    <option value="kof98.zip">kof98.zip (KOF 98)</option>
                    <option value="ssf2t.zip">ssf2t.zip (Super Turbo)</option>
                    <option value="sfa3.zip">sfa3.zip (Alpha 3)</option>
                    <option value="mvsc.zip">mvsc.zip (Marvel vs Capcom)</option>
                    <option value="garou.zip">garou.zip (Garou)</option>
                  </select>
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setLogs([]);
                      setBootNonce((n) => n + 1);
                    }}
                  >
                    <RotateCcw size={12} /> Reiniciar Core
                  </button>
                </>
              )}
              <button
                className="btn btn-sm"
                onClick={() => {
                  const text = logs
                    .map((l) => `[${new Date(l.timestamp).toLocaleTimeString()}] [${l.level.toUpperCase()}] [${l.source}] ${l.message}`)
                    .join('\n');
                  void navigator.clipboard.writeText(text);
                }}
              >
                <Copy size={12} /> Copiar Logs
              </button>
            </div>
          </div>

          <div
            className="mono"
            style={{
              maxHeight: 200,
              overflowY: 'auto',
              background: '#07080c',
              border: '1px solid var(--border)',
              borderRadius: 6,
              padding: 10,
              fontSize: 11.5,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {logs.length === 0 ? (
              <span className="muted">Nenhum log registrado ainda.</span>
            ) : (
              logs.map((l) => (
                <div
                  key={l.id}
                  style={{
                    color: l.level === 'error' ? '#fca5a5' : l.level === 'warn' ? '#fde68a' : '#cbd5e1',
                    wordBreak: 'break-word',
                  }}
                >
                  <span style={{ color: '#64748b', marginRight: 6 }}>
                    [{new Date(l.timestamp).toLocaleTimeString()}]
                  </span>
                  <span style={{ color: '#38bdf8', marginRight: 6 }}>[{l.source}]</span>
                  {l.message}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Optional Mobile/Tablet Touch Controls (Stage 8) */}
      {showTouch && (
        <div className="touch-pad">
          <div className="row">
            <button className="btn" onPointerDown={() => setTouchBit(InputBit.LEFT, true)} onPointerUp={() => setTouchBit(InputBit.LEFT, false)}>←</button>
            <div className="col" style={{ gap: 4 }}>
              <button className="btn" onPointerDown={() => setTouchBit(InputBit.UP, true)} onPointerUp={() => setTouchBit(InputBit.UP, false)}>↑</button>
              <button className="btn" onPointerDown={() => setTouchBit(InputBit.DOWN, true)} onPointerUp={() => setTouchBit(InputBit.DOWN, false)}>↓</button>
            </div>
            <button className="btn" onPointerDown={() => setTouchBit(InputBit.RIGHT, true)} onPointerUp={() => setTouchBit(InputBit.RIGHT, false)}>→</button>
          </div>
          <div className="col" style={{ gap: 6 }}>
            <div className="row">
              {(['LP', 'MP', 'HP'] as const).map((b) => (
                <button key={b} className="btn btn-primary" onPointerDown={() => setTouchBit(InputBit[b], true)} onPointerUp={() => setTouchBit(InputBit[b], false)}>{b}</button>
              ))}
            </div>
            <div className="row">
              {(['LK', 'MK', 'HK'] as const).map((b) => (
                <button key={b} className="btn btn-cyan" onPointerDown={() => setTouchBit(InputBit[b], true)} onPointerUp={() => setTouchBit(InputBit[b], false)}>{b}</button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
