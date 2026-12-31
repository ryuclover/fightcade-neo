import type { FBNeoGgpoCore, InputManager, EmulatorLogEntry } from '@fightcade-neo/engine';
import type { NetworkStats } from '@fightcade-neo/shared';
import type { P2PRoomSession } from './p2p-network.js';

export interface GgpoOnlineSessionOptions {
  ggpo: FBNeoGgpoCore;
  p2pRoom: P2PRoomSession;
  inputMgr: InputManager;
  localRole: 'p1' | 'p2';
  selfName: string;
  initialRttMs?: number;
  getDelay: () => number;
  setDelay: (frames: number) => void;
  isAutoDelay: () => boolean;
  isPaused: () => boolean;
  onUdpActive: (active: boolean) => void;
  onStatusBanner: (text: string) => void;
  onSyncStatus: (status: 'pending' | 'ok' | 'desync') => void;
  onNetStats: (updater: (prev: NetworkStats) => NetworkStats) => void;
  onLog: (level: EmulatorLogEntry['level'], source: string, message: string) => void;
}

export interface GgpoOnlineSessionHandle {
  restartSynced: (broadcast: boolean) => void;
  stop: () => void;
}

/**
 * Runs a deterministic GGPO Rollback Netcode session over WebRTC UDP DataChannel
 * using FBNeoGgpoCore's synchronous retro_run() and 12-slot in-WASM ring buffer.
 */
export async function startGgpoOnlineSession(
  opts: GgpoOnlineSessionOptions
): Promise<GgpoOnlineSessionHandle> {
  const { ggpo, p2pRoom, inputMgr, localRole, selfName } = opts;
  let stopped = false;

  const initialRtt = opts.initialRttMs ?? (await p2pRoom.measurePeerRtt());
  let liveRttMs = initialRtt ?? 40;
  if (localRole === 'p1' && initialRtt !== null && opts.isAutoDelay()) {
    const autoFrames = Math.max(2, Math.min(4, Math.floor(initialRtt / 2 / 16.66)));
    opts.setDelay(autoFrames);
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
  let nextSendFrame = Math.max(2, opts.getDelay());
  let maxRollbackSeen = 0;
  let lastRollbackFrames = 0;
  let totalRollbacks = 0;
  let lastTime = performance.now();
  let accumulator = 0;
  let fpsFrames = 0;
  let fpsTimer = lastTime;

  opts.onUdpActive(p2pRoom.hasOpenUdpChannel());
  p2pRoom.onUdpChannelState = (ok) => opts.onUdpActive(ok);

  let pendingRollbackFrame: number | null = null;
  let resetEpoch = 0;

  const restartSynced = (broadcast: boolean) => {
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
    opts.onLog('info', 'ggpo', 'Reinício sincronizado GGPO iniciado — aguardando Frame 0 nos dois PCs...');
    const myEpoch = resetEpoch;
    setTimeout(() => {
      if (stopped || myEpoch !== resetEpoch) return;
      p2pRoom.sendLockstepReady(localRole);
      const retryReset = setInterval(() => {
        if (stopped || remoteReady || myEpoch !== resetEpoch) {
          clearInterval(retryReset);
          return;
        }
        p2pRoom.sendLockstepReady(localRole);
      }, 300);
    }, 160);
  };

  p2pRoom.onLockstepInput = (frame, mask) => {
    if (!remoteReady) return;
    const remoteMap = localRole === 'p1' ? p2Confirmed : p1Confirmed;
    if (!remoteMap.has(frame)) {
      remoteMap.set(frame, mask);
      lastRemoteMask = mask;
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
    if (localRole === 'p2' && sharedDelay >= 2 && sharedDelay <= 6 && sharedDelay !== opts.getDelay()) {
      opts.setDelay(sharedDelay);
    }
    const oneWayFrames = liveRttMs / 2 / 16.6667;
    const instantAdv = currentFrame - (remoteCurrentFrame + oneWayFrames);
    smoothedFrameAdv = smoothedFrameAdv * 0.85 + instantAdv * 0.15;
  };

  p2pRoom.onLockstepReady = (role) => {
    if (role !== localRole && !remoteReady) {
      remoteReady = true;
      ggpo.reset();
      const INIT_DELAY = 3;
      opts.setDelay(INIT_DELAY);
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
      opts.onLog(
        'info',
        'ggpo',
        `GGPO ROLLBACK REAL ATIVO (${localRole.toUpperCase()})! Reset Frame 0 | Delay=${INIT_DELAY}f | MaxRollback=${MAX_ROLLBACK}f | UDP=${String(p2pRoom.hasOpenUdpChannel())}`
      );
      opts.onStatusBanner(`GGPO ROLLBACK REAL — ${localRole.toUpperCase()} • Delay ${INIT_DELAY}f • 0% Desync`);
    }
  };

  const readyPing = setInterval(() => {
    if (stopped || remoteReady) {
      clearInterval(readyPing);
      return;
    }
    p2pRoom.sendLockstepReady(localRole);
  }, 400);
  p2pRoom.sendLockstepReady(localRole);

  const rttTimer = setInterval(() => {
    void p2pRoom.measurePeerRtt().then((ms) => {
      if (ms !== null && !stopped) {
        liveRttMs = ms;
        opts.onNetStats((prev) => ({
          ...prev,
          rttMs: ms,
          inputDelay: opts.getDelay(),
          rollbackFrames: lastRollbackFrames,
          maxRollbackSeen,
          frameAdvantage: Math.round(smoothedFrameAdv),
        }));
      }
    });
  }, 1500);

  const localChecksums = new Map<number, number>();
  p2pRoom.onRemoteGgpoChecksum = (remFrame, remCsum) => {
    if (stopped || !remoteReady) return;
    let localCsum = localChecksums.get(remFrame);
    if (localCsum === undefined && remFrame >= confirmedFrame - RING + 2 && remFrame <= confirmedFrame) {
      localCsum = ggpo.slotChecksum(remFrame % RING);
    }
    if (localCsum === undefined) return;
    if (localCsum === remCsum) {
      opts.onSyncStatus('ok');
      opts.onNetStats((prev) => (prev.desyncDetected ? { ...prev, desyncDetected: false } : prev));
    } else {
      opts.onSyncStatus('desync');
      opts.onNetStats((prev) => ({ ...prev, desyncDetected: true }));
      opts.onLog(
        'warn',
        'ggpo-desync',
        `Divergência de checksum no frame #${remFrame}: local=${localCsum.toString(16).padStart(8, '0')} vs remoto=${remCsum.toString(16).padStart(8, '0')}`
      );
    }
  };

  const diagTimer = setInterval(() => {
    if (stopped || !remoteReady) return;
    const slot = Math.max(0, confirmedFrame) % RING;
    const csumNum = confirmedFrame >= 0 ? ggpo.slotChecksum(slot) : 0;
    const csum = csumNum.toString(16).padStart(8, '0');
    if (confirmedFrame >= 0) {
      localChecksums.set(confirmedFrame, csumNum);
      if (localChecksums.size > 20) {
        const oldest = localChecksums.keys().next().value;
        if (oldest !== undefined) localChecksums.delete(oldest);
      }
      p2pRoom.sendGgpoChecksum(confirmedFrame, csumNum);
    }
    opts.onLog(
      'info',
      'ggpo-diag',
      `role=${localRole} curF=${currentFrame} confF=${confirmedFrame} adv=${smoothedFrameAdv.toFixed(1)}f rtt=${liveRttMs}ms delay=${opts.getDelay()}f | rollbacks=${totalRollbacks} (max ${maxRollbackSeen}f) | csum@${confirmedFrame}=${csum}`
    );
  }, 4000);

  const BASE_STEP_MS = 1000 / 60;
  let ggpoRaf = 0;

  const ggpoLoop = (now: number) => {
    if (stopped) return;
    const dt = Math.min(50, now - lastTime);
    lastTime = now;

    if (remoteReady && !opts.isPaused()) {
      ggpo.resumeAudio();
      const stepMs =
        smoothedFrameAdv > 1.2
          ? BASE_STEP_MS + 0.8
          : smoothedFrameAdv < -1.2
            ? BASE_STEP_MS - 0.8
            : BASE_STEP_MS;
      accumulator += dt;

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
              ggpo.runFrame(p1m, p2m, true);
            }
            lastRollbackFrames = depth;
            if (depth > maxRollbackSeen) maxRollbackSeen = depth;
            totalRollbacks++;
          }
        }
      }

      while (accumulator >= stepMs) {
        accumulator -= stepMs;
        const activeDelay = Math.max(2, opts.getDelay());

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
              if (!stopped) {
                p2pRoom.sendGgpoInputBatch(Math.max(0, highestContiguousRemoteFrame), curF, batchCopy, opts.getDelay());
              }
            }, 8);
          }
          nextSendFrame++;
        }

        while (p1Confirmed.has(confirmedFrame + 1) && p2Confirmed.has(confirmedFrame + 1)) {
          confirmedFrame++;
          const prune = confirmedFrame - RING;
          if (prune >= 0) {
            p1Confirmed.delete(prune);
            p2Confirmed.delete(prune);
            remotePredicted.delete(prune);
          }
        }

        if (currentFrame - confirmedFrame >= MAX_ROLLBACK) {
          if (unackedLocal.length > 0) {
            p2pRoom.sendGgpoInputBatch(Math.max(0, highestContiguousRemoteFrame), currentFrame, [...unackedLocal], activeDelay);
            p2pRoom.sendLockstepBatch([...unackedLocal], true);
          }
          accumulator = 0;
          break;
        }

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
      opts.onNetStats((prev) => ({ ...prev, fps: measured, inputDelay: opts.getDelay() }));
    }

    ggpoRaf = requestAnimationFrame(ggpoLoop);
  };
  ggpoRaf = requestAnimationFrame(ggpoLoop);

  return {
    restartSynced,
    stop: () => {
      stopped = true;
      cancelAnimationFrame(ggpoRaf);
      clearInterval(readyPing);
      clearInterval(rttTimer);
      clearInterval(diagTimer);
      p2pRoom.onLockstepInput = undefined;
      p2pRoom.onGgpoPacket = undefined;
      p2pRoom.onLockstepReady = undefined;
      p2pRoom.onUdpChannelState = undefined;
      p2pRoom.onRemoteGgpoChecksum = undefined;
    },
  };
}

export function startGgpoSoloLoop(opts: {
  ggpo: FBNeoGgpoCore;
  inputMgr: InputManager;
  isPaused: () => boolean;
  onFps: (fps: number) => void;
}): () => void {
  const STEP_MS = 1000 / 60;
  let stopped = false;
  let lastTime = performance.now();
  let accumulator = 0;
  let fpsFrames = 0;
  let fpsTimer = lastTime;
  let soloRaf = 0;

  const soloLoop = (now: number) => {
    if (stopped) return;
    const dt = Math.min(50, Math.max(0, now - lastTime));
    lastTime = now;
    if (!opts.isPaused()) {
      accumulator += dt;
      while (accumulator >= STEP_MS) {
        accumulator -= STEP_MS;
        opts.ggpo.runFrame(opts.inputMgr.poll(), 0, false);
        fpsFrames++;
      }
    } else {
      accumulator = 0;
    }
    if (now - fpsTimer >= 1000) {
      const measured = fpsFrames;
      fpsFrames = 0;
      fpsTimer = now;
      opts.onFps(measured);
    }
    soloRaf = requestAnimationFrame(soloLoop);
  };
  soloRaf = requestAnimationFrame(soloLoop);

  return () => {
    stopped = true;
    cancelAnimationFrame(soloRaf);
  };
}
