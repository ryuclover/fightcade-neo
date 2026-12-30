import type { EmulatorCoreId, ReplayFile, ReplayHeader } from '@fightcade-neo/shared';

const REPLAY_DB = 'fightcade-neo-replays';
const REPLAY_STORE = 'replays';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function openReplayDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(REPLAY_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(REPLAY_STORE)) {
        db.createObjectStore(REPLAY_STORE, { keyPath: 'header.id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Records ultra-compact `.fcn` replays (only input stream + periodic state checkpoints
 * for instant timeline seeking and Replay Takeover).
 */
export class ReplayRecorder {
  private readonly inputs: number[] = [];
  private readonly checkpoints: Record<number, string> = {};
  private readonly roundMarkers: number[] = [0];
  private readonly checkpointInterval = 120; // every 2 seconds at 60fps
  private meta: {
    gameId: string;
    romName: string;
    romHash: string;
    core: EmulatorCoreId;
    p1Name: string;
    p2Name: string;
  } | null = null;
  private frameCount = 0;

  public start(meta: NonNullable<ReplayRecorder['meta']>, initialState?: Uint8Array): void {
    this.meta = meta;
    this.inputs.length = 0;
    for (const k of Object.keys(this.checkpoints)) delete this.checkpoints[Number(k)];
    this.roundMarkers.length = 0;
    this.roundMarkers.push(0);
    this.frameCount = 0;
    if (initialState) {
      this.checkpoints[0] = bytesToBase64(initialState);
    }
  }

  public recordFrame(p1Input: number, p2Input: number, stateProvider?: () => Uint8Array): void {
    if (!this.meta) return;
    if (stateProvider && this.frameCount % this.checkpointInterval === 0 && !this.checkpoints[this.frameCount]) {
      this.checkpoints[this.frameCount] = bytesToBase64(stateProvider());
    }
    this.inputs.push(p1Input & 0xffff, p2Input & 0xffff);
    this.frameCount++;
  }

  public markRoundStart(): void {
    if (this.frameCount > 0) this.roundMarkers.push(this.frameCount);
  }

  public finish(score: { p1: number; p2: number }, avgPingMs: number): ReplayFile | null {
    if (!this.meta || this.frameCount === 0) return null;
    const header: ReplayHeader = {
      version: 1,
      id: `fcn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      gameId: this.meta.gameId,
      romName: this.meta.romName,
      romHash: this.meta.romHash,
      core: this.meta.core,
      p1Name: this.meta.p1Name,
      p2Name: this.meta.p2Name,
      score,
      recordedAt: Date.now(),
      fps: 60,
      totalFrames: this.frameCount,
      avgPingMs,
      roundMarkers: [...this.roundMarkers],
    };
    return {
      header,
      inputs: [...this.inputs],
      checkpoints: { ...this.checkpoints },
    };
  }
}

export async function saveReplayToLibrary(replay: ReplayFile): Promise<void> {
  const db = await openReplayDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(REPLAY_STORE, 'readwrite');
    tx.objectStore(REPLAY_STORE).put(replay);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function listReplaysFromLibrary(): Promise<ReplayFile[]> {
  const db = await openReplayDb();
  const list = await new Promise<ReplayFile[]>((resolve, reject) => {
    const tx = db.transaction(REPLAY_STORE, 'readonly');
    const req = tx.objectStore(REPLAY_STORE).getAll();
    req.onsuccess = () => resolve(req.result as ReplayFile[]);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return list.sort((a, b) => b.header.recordedAt - a.header.recordedAt);
}

export async function deleteReplayFromLibrary(id: string): Promise<void> {
  const db = await openReplayDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(REPLAY_STORE, 'readwrite');
    tx.objectStore(REPLAY_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export function exportReplayBlob(replay: ReplayFile): Blob {
  return new Blob([JSON.stringify(replay)], { type: 'application/json' });
}

export function decodeReplayCheckpoint(replay: ReplayFile, targetFrame: number): { frame: number; bytes: Uint8Array } | null {
  const keys = Object.keys(replay.checkpoints)
    .map(Number)
    .filter((f) => f <= targetFrame)
    .sort((a, b) => b - a);
  if (keys.length === 0) return null;
  const best = keys[0];
  return { frame: best, bytes: base64ToBytes(replay.checkpoints[best]) };
}

/**
 * Browser-native 60 FPS WebM Clip Exporter using Canvas.captureStream + MediaRecorder.
 */
export class ClipExporter {
  private recorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];

  public start(canvas: HTMLCanvasElement, fps = 60): boolean {
    if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) return false;
    this.chunks = [];
    const stream = canvas.captureStream(fps);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    this.recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 });
    this.recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) this.chunks.push(ev.data);
    };
    this.recorder.start();
    return true;
  }

  public stop(): Promise<Blob | null> {
    return new Promise((resolve) => {
      if (!this.recorder || this.recorder.state === 'inactive') {
        resolve(null);
        return;
      }
      this.recorder.onstop = () => {
        const blob = new Blob(this.chunks, { type: 'video/webm' });
        this.recorder = null;
        this.chunks = [];
        resolve(blob);
      };
      this.recorder.stop();
    });
  }
}
