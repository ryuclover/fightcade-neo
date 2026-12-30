import { identifyRomFile, type StoredRomEntry } from '@fightcade-neo/shared';

const DB_NAME = 'fightcade-neo-vault';
const DB_VERSION = 1;
const STORE_ROMS = 'roms';
const STORE_BLOBS = 'rom_blobs';
const OPFS_DIR_NAME = 'fightcade-neo-roms';
const EPHEMERAL_CACHE_NAME = 'fightcade-neo-ephemeral-roms-v1';
const EPHEMERAL_META_KEY = 'fightcade-neo-ephemeral-meta-v1';
const EPHEMERAL_TTL_MS = 60 * 60 * 1000; // 1 hour sliding TTL (renewed on every match)

/** In-tab RAM cache for local vault ROMs (0ms repeat boots during the session). */
const sessionVaultRamCache = new Map<string, Blob>();

/** In-tab RAM mirror for ephemeral P2P ROMs (backed by 1h sliding Cache API). */
const sessionEphemeralRomCache = new Map<string, { fileName: string; blob: Blob; expiresAt: number }>();

interface EphemeralMetaRecord {
  fileName: string;
  expiresAt: number;
}

function readEphemeralMeta(): Record<string, EphemeralMetaRecord> {
  try {
    const raw = localStorage.getItem(EPHEMERAL_META_KEY);
    return raw ? (JSON.parse(raw) as Record<string, EphemeralMetaRecord>) : {};
  } catch {
    return {};
  }
}

function writeEphemeralMeta(meta: Record<string, EphemeralMetaRecord>): void {
  try {
    localStorage.setItem(EPHEMERAL_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage quota errors
  }
}

function ephemeralCacheKey(gameId: string): string {
  return `https://fightcade-neo.local/ephemeral-rom/${gameId.toLowerCase()}`;
}

/** Removes any ephemeral ROM whose 1-hour sliding window has expired. */
export async function purgeExpiredEphemeralRoms(): Promise<void> {
  const now = Date.now();
  const meta = readEphemeralMeta();
  let changed = false;
  const expiredIds: string[] = [];

  for (const [id, rec] of Object.entries(meta)) {
    if (!rec || rec.expiresAt <= now) {
      delete meta[id];
      sessionEphemeralRomCache.delete(id);
      expiredIds.push(id);
      changed = true;
    }
  }
  if (changed) writeEphemeralMeta(meta);

  if (expiredIds.length > 0 && typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(EPHEMERAL_CACHE_NAME);
      await Promise.all(expiredIds.map((id) => cache.delete(ephemeralCacheKey(id))));
    } catch {
      // ignore
    }
  }
}

/**
 * Stores a peer-transferred ROM in RAM + Cache API with a 1-hour sliding TTL.
 * Survives page reloads (F5/Ctrl+F5) during the 1h window and auto-expires after 1h of inactivity.
 */
export function setSessionEphemeralRom(gameId: string, fileName: string, blob: Blob): void {
  const key = gameId.toLowerCase();
  const expiresAt = Date.now() + EPHEMERAL_TTL_MS;
  sessionEphemeralRomCache.set(key, { fileName, blob, expiresAt });

  const meta = readEphemeralMeta();
  meta[key] = { fileName, expiresAt };
  writeEphemeralMeta(meta);

  if (typeof caches !== 'undefined') {
    void caches
      .open(EPHEMERAL_CACHE_NAME)
      .then((cache) =>
        cache.put(
          ephemeralCacheKey(key),
          new Response(blob, { headers: { 'Content-Type': 'application/octet-stream' } })
        )
      )
      .catch(() => {});
  }
}

/** Synchronous RAM check (also renews the 1h sliding TTL on hit). */
export function getSessionEphemeralRom(gameId: string): { fileName: string; blob: Blob } | null {
  const key = gameId.toLowerCase();
  const hit = sessionEphemeralRomCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    sessionEphemeralRomCache.delete(key);
    return null;
  }
  // Renew 1h sliding TTL on every match!
  hit.expiresAt = Date.now() + EPHEMERAL_TTL_MS;
  const meta = readEphemeralMeta();
  meta[key] = { fileName: hit.fileName, expiresAt: hit.expiresAt };
  writeEphemeralMeta(meta);
  return { fileName: hit.fileName, blob: hit.blob };
}

/**
 * Checks RAM first, then 1-hour Cache API (survives F5/reopen!), and renews the 1h TTL on every match.
 */
export async function getSessionEphemeralRomAsync(
  gameId: string
): Promise<{ fileName: string; blob: Blob } | null> {
  void purgeExpiredEphemeralRoms();
  const syncHit = getSessionEphemeralRom(gameId);
  if (syncHit) return syncHit;

  const key = gameId.toLowerCase();
  const meta = readEphemeralMeta();
  const rec = meta[key];
  if (!rec || rec.expiresAt <= Date.now()) return null;

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(EPHEMERAL_CACHE_NAME);
      const resp = await cache.match(ephemeralCacheKey(key));
      if (resp) {
        const blob = await resp.blob();
        if (blob.size > 0) {
          // Renew 1h sliding TTL!
          const nextExpires = Date.now() + EPHEMERAL_TTL_MS;
          sessionEphemeralRomCache.set(key, { fileName: rec.fileName, blob, expiresAt: nextExpires });
          meta[key] = { fileName: rec.fileName, expiresAt: nextExpires };
          writeEphemeralMeta(meta);
          return { fileName: rec.fileName, blob };
        }
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export function clearSessionEphemeralRoms(): void {
  sessionEphemeralRomCache.clear();
  writeEphemeralMeta({});
  if (typeof caches !== 'undefined') {
    void caches.delete(EPHEMERAL_CACHE_NAME).catch(() => {});
  }
}

function opfsSafeName(romName: string): string {
  return romName.toLowerCase().replace(/[^a-z0-9._-]/g, '_');
}

async function getOpfsRomDir(create = false): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null;
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OPFS_DIR_NAME, { create });
  } catch {
    return null;
  }
}

async function opfsReadBlob(romName: string): Promise<Blob | null> {
  try {
    const dir = await getOpfsRomDir(false);
    if (!dir) return null;
    const fh = await dir.getFileHandle(opfsSafeName(romName));
    const file = await fh.getFile();
    return file.size > 0 ? file : null;
  } catch {
    return null;
  }
}

async function opfsWriteBlob(romName: string, blob: Blob): Promise<void> {
  try {
    const dir = await getOpfsRomDir(true);
    if (!dir) return;
    const fh = await dir.getFileHandle(opfsSafeName(romName), { create: true });
    const writable = await fh.createWritable();
    await writable.write(blob);
    await writable.close();
  } catch {
    // OPFS optional — IndexedDB remains the authoritative store
  }
}

async function opfsDeleteBlob(romName: string): Promise<void> {
  try {
    const dir = await getOpfsRomDir(false);
    if (!dir) return;
    await dir.removeEntry(opfsSafeName(romName));
  } catch {
    // ignore if absent
  }
}

function crc32(bytes: Uint8Array): string {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return crc32(bytes);
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ROMS)) {
        db.createObjectStore(STORE_ROMS, { keyPath: 'romName' });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export interface RomFeedItem {
  fileName: string;
  url: string;
  title?: string;
}

interface BinaryInspection {
  formatStatus: 'valid' | 'invalid-archive' | 'wrong-system';
  formatWarning?: string;
  innerFileNames?: string[];
}

/**
 * Inspects actual binary magic bytes (and ZIP entry names if PKZIP) so disguised
 * .7z / .rar archives or Dreamcast .gdi disc images are caught immediately instead
 * of producing a silent black screen in FBNeo WASM.
 */
function inspectRomBinary(bytes: Uint8Array, fileName: string, core: string): BinaryInspection {
  if (bytes.byteLength < 8) {
    return { formatStatus: 'invalid-archive', formatWarning: 'Arquivo muito pequeno ou corrompido.' };
  }

  // 7-Zip magic: 37 7A BC AF 27 1C
  if (
    bytes[0] === 0x37 &&
    bytes[1] === 0x7a &&
    bytes[2] === 0xbc &&
    bytes[3] === 0xaf &&
    bytes[4] === 0x27 &&
    bytes[5] === 0x1c
  ) {
    return {
      formatStatus: 'invalid-archive',
      formatWarning:
        'Este arquivo é um 7-Zip (.7z) — mesmo com extensão .zip — e não é suportado diretamente pelo FBNeo WASM. Para Street Fighter III: 3rd Strike (igual Fightcade), use o romset arcade CPS3 "sfiii3n.zip" (~68 MB, formato ZIP padrão).',
    };
  }

  // RAR magic: 52 61 72 21 ("Rar!")
  if (bytes[0] === 0x52 && bytes[1] === 0x61 && bytes[2] === 0x72 && bytes[3] === 0x21) {
    return {
      formatStatus: 'invalid-archive',
      formatWarning: 'Arquivo em formato RAR (.rar). Extraia ou use um romset arcade em formato ZIP padrão.',
    };
  }

  // PKZIP magic: 50 4B 03 04 — parse central directory entry names
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const names = readZipEntryNames(bytes);
    const hasDiscImage = names.some((n) => /\.(gdi|cdi|cue|iso|chd)$/i.test(n));
    if (hasDiscImage && core === 'fbneo') {
      return {
        formatStatus: 'wrong-system',
        formatWarning:
          'Este ZIP contém uma imagem de disco (Dreamcast/CD: .gdi/.cue/.bin), não uma ROM Arcade CPS3/FBNeo. O FBNeo requer o romset arcade "sfiii3n.zip" (~68 MB).',
        innerFileNames: names,
      };
    }
    return { formatStatus: 'valid', innerFileNames: names };
  }

  if (fileName.toLowerCase().endsWith('.zip')) {
    return {
      formatStatus: 'invalid-archive',
      formatWarning: 'O arquivo tem extensão .zip, mas o cabeçalho binário não é um ZIP válido.',
    };
  }

  return { formatStatus: 'valid' };
}

interface ZipEntryMeta {
  name: string;
  localHeaderOffset: number;
  compressedSize: number;
  uncompressedSize: number;
  crc32: number;
  compressionMethod: number;
  flags: number;
  modTime: number;
  modDate: number;
}

function parseZipEntries(bytes: Uint8Array): ZipEntryMeta[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minOffset = Math.max(0, bytes.byteLength - 65557);
  let eocd = -1;
  for (let i = bytes.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) return [];

  const totalEntries = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const entries: ZipEntryMeta[] = [];

  for (let i = 0; i < totalEntries; i++) {
    if (offset + 46 > bytes.byteLength || view.getUint32(offset, true) !== 0x02014b50) break;
    const flags = view.getUint16(offset + 8, true);
    const compressionMethod = view.getUint16(offset + 10, true);
    const modTime = view.getUint16(offset + 12, true);
    const modDate = view.getUint16(offset + 14, true);
    const crc = view.getUint32(offset + 16, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));

    entries.push({
      name,
      localHeaderOffset,
      compressedSize,
      uncompressedSize,
      crc32: crc,
      compressionMethod,
      flags,
      modTime,
      modDate,
    });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function readZipEntryNames(bytes: Uint8Array): string[] {
  return parseZipEntries(bytes).map((e) => e.name);
}

/**
 * Zero-recompression Merged-ROM Flattener:
 * Many arcade ROMs (like MAME/FBNeo merged `sfiii3.zip`) store playable No-CD clones
 * inside a subfolder (e.g. `sfiii3n/sfiii3-simm1.0`, `sfiii3n/sfiii3_japan_nocd.29f400.u2`).
 * FBNeo libretro requires those files at the ROOT of `sfiii3n.zip`.
 * This re-packs the selected subfolder entries + root files into a flat ZIP in ~30ms
 * without decompressing or recompressing the payload bytes!
 */
export function flattenMergedArcadeZip(
  bytes: Uint8Array,
  preferredSubfolder?: string
): { bytes: Uint8Array; flattenedFrom: string; outputFileName: string } | null {
  if (bytes.byteLength < 30 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return null;
  const entries = parseZipEntries(bytes);
  if (entries.length === 0) return null;

  // Detect subfolders containing actual files
  const folderCounts = new Map<string, number>();
  for (const e of entries) {
    if (e.name.endsWith('/')) continue;
    const slash = e.name.indexOf('/');
    if (slash > 0) {
      const folder = e.name.slice(0, slash);
      folderCounts.set(folder, (folderCounts.get(folder) ?? 0) + 1);
    }
  }
  if (folderCounts.size === 0) return null;

  // Choose target subfolder: prefer `sfiii3n` / preferredSubfolder, else largest subfolder
  let targetFolder: string | null = null;
  if (preferredSubfolder && folderCounts.has(preferredSubfolder)) {
    targetFolder = preferredSubfolder;
  } else if (folderCounts.has('sfiii3n')) {
    targetFolder = 'sfiii3n';
  } else {
    let bestCount = 0;
    for (const [f, count] of folderCounts.entries()) {
      if (count > bestCount) {
        bestCount = count;
        targetFolder = f;
      }
    }
  }
  if (!targetFolder) return null;

  const prefix = `${targetFolder}/`;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const encoder = new TextEncoder();

  // Select all files inside targetFolder (flattened to root) + root files not shadowed by targetFolder
  const selected: { outName: string; entry: ZipEntryMeta }[] = [];
  const usedNames = new Set<string>();

  for (const e of entries) {
    if (e.name.startsWith(prefix) && !e.name.endsWith('/')) {
      const outName = e.name.slice(prefix.length);
      if (outName && !outName.includes('/')) {
        selected.push({ outName, entry: e });
        usedNames.add(outName.toLowerCase());
      }
    }
  }
  if (selected.length === 0) return null;

  // Include root-level parent ROMs that aren't overridden by the clone folder
  for (const e of entries) {
    if (!e.name.includes('/') && !e.name.endsWith('/')) {
      if (!usedNames.has(e.name.toLowerCase())) {
        selected.push({ outName: e.name, entry: e });
        usedNames.add(e.name.toLowerCase());
      }
    }
  }

  // Compute total output size
  let localTotal = 0;
  let centralTotal = 0;
  const prepared = selected.map(({ outName, entry }) => {
    const nameBytes = encoder.encode(outName);
    const lho = entry.localHeaderOffset;
    const origNameLen = view.getUint16(lho + 26, true);
    const origExtraLen = view.getUint16(lho + 28, true);
    const dataStart = lho + 30 + origNameLen + origExtraLen;
    const dataEnd = dataStart + entry.compressedSize;
    const localOffset = localTotal;
    localTotal += 30 + nameBytes.byteLength + entry.compressedSize;
    centralTotal += 46 + nameBytes.byteLength;
    return { entry, nameBytes, dataStart, dataEnd, localOffset };
  });

  const out = new Uint8Array(localTotal + centralTotal + 22);
  const outView = new DataView(out.buffer);

  // 1. Write Local File Headers + raw compressed data
  for (const item of prepared) {
    const { entry, nameBytes, dataStart, dataEnd, localOffset } = item;
    // Strip data descriptor bit (bit 3) since we write exact sizes in local header
    const cleanFlags = entry.flags & ~0x0008;
    outView.setUint32(localOffset, 0x04034b50, true);
    outView.setUint16(localOffset + 4, 20, true);
    outView.setUint16(localOffset + 6, cleanFlags, true);
    outView.setUint16(localOffset + 8, entry.compressionMethod, true);
    outView.setUint16(localOffset + 10, entry.modTime, true);
    outView.setUint16(localOffset + 12, entry.modDate, true);
    outView.setUint32(localOffset + 14, entry.crc32, true);
    outView.setUint32(localOffset + 18, entry.compressedSize, true);
    outView.setUint32(localOffset + 22, entry.uncompressedSize, true);
    outView.setUint16(localOffset + 26, nameBytes.byteLength, true);
    outView.setUint16(localOffset + 28, 0, true);
    out.set(nameBytes, localOffset + 30);
    out.set(bytes.subarray(dataStart, dataEnd), localOffset + 30 + nameBytes.byteLength);
  }

  // 2. Write Central Directory Headers
  let cdPos = localTotal;
  for (const item of prepared) {
    const { entry, nameBytes, localOffset } = item;
    const cleanFlags = entry.flags & ~0x0008;
    outView.setUint32(cdPos, 0x02014b50, true);
    outView.setUint16(cdPos + 4, 20, true);
    outView.setUint16(cdPos + 6, 20, true);
    outView.setUint16(cdPos + 8, cleanFlags, true);
    outView.setUint16(cdPos + 10, entry.compressionMethod, true);
    outView.setUint16(cdPos + 12, entry.modTime, true);
    outView.setUint16(cdPos + 14, entry.modDate, true);
    outView.setUint32(cdPos + 16, entry.crc32, true);
    outView.setUint32(cdPos + 20, entry.compressedSize, true);
    outView.setUint32(cdPos + 24, entry.uncompressedSize, true);
    outView.setUint16(cdPos + 28, nameBytes.byteLength, true);
    outView.setUint16(cdPos + 30, 0, true);
    outView.setUint16(cdPos + 32, 0, true);
    outView.setUint16(cdPos + 34, 0, true);
    outView.setUint16(cdPos + 36, 0, true);
    outView.setUint32(cdPos + 38, 0, true);
    outView.setUint32(cdPos + 42, localOffset, true);
    out.set(nameBytes, cdPos + 46);
    cdPos += 46 + nameBytes.byteLength;
  }

  // 3. Write End of Central Directory Record
  outView.setUint32(cdPos, 0x06054b50, true);
  outView.setUint16(cdPos + 4, 0, true);
  outView.setUint16(cdPos + 6, 0, true);
  outView.setUint16(cdPos + 8, prepared.length, true);
  outView.setUint16(cdPos + 10, prepared.length, true);
  outView.setUint32(cdPos + 12, centralTotal, true);
  outView.setUint32(cdPos + 16, localTotal, true);
  outView.setUint16(cdPos + 20, 0, true);

  return {
    bytes: out,
    flattenedFrom: targetFolder,
    outputFileName: `${targetFolder}.zip`,
  };
}

/**
 * Fast low-RAM check: reads only the final 65 KB of a ZIP Blob (Central Directory tail)
 * to determine if the archive contains subfolders (merged MAME/FBNeo romset) without
 * allocating a full 67–150 MB Uint8Array copy in RAM when the ZIP is already flat!
 */
export async function zipBlobHasSubfolder(blob: Blob): Promise<boolean> {
  if (blob.size < 22) return false;
  const tailSize = Math.min(blob.size, 65536);
  const tailBytes = new Uint8Array(await blob.slice(blob.size - tailSize).arrayBuffer());
  const view = new DataView(tailBytes.buffer, tailBytes.byteOffset, tailBytes.byteLength);
  let eocd = -1;
  for (let i = tailBytes.byteLength - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return false;
  const cdSize = view.getUint32(eocd + 12, true);
  // If Central Directory fits inside our 65 KB tail, scan entry names directly!
  if (cdSize > eocd) return true; // fallback to full inspection for unusually huge CDs
  const cdStart = eocd - cdSize;
  const decoder = new TextDecoder('utf-8');
  let pos = cdStart;
  while (pos + 46 <= eocd && view.getUint32(pos, true) === 0x02014b50) {
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const name = decoder.decode(tailBytes.subarray(pos + 46, pos + 46 + nameLen));
    if (name.includes('/')) return true;
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return false;
}

export class RomVault {
  public async addRomBytes(fileName: string, arrayBuffer: ArrayBuffer): Promise<StoredRomEntry> {
    let bytes: Uint8Array = new Uint8Array(arrayBuffer);
    let finalFileName = fileName;
    const identified = identifyRomFile(fileName);
    const inspection = inspectRomBinary(bytes, fileName, identified.core);

    // Auto-flatten Merged MAME/FBNeo ZIPs (e.g. sfiii3.zip containing sfiii3n/sfiii3-simm*)
    if (inspection.formatStatus === 'valid' && identified.core === 'fbneo') {
      const flattened = flattenMergedArcadeZip(bytes, identified.matchedGame?.id);
      if (flattened) {
        bytes = flattened.bytes;
        finalFileName = flattened.outputFileName;
        arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      }
    }

    const [sha256, crc] = await Promise.all([sha256Hex(bytes), Promise.resolve(crc32(bytes))]);
    const lower = finalFileName.toLowerCase();
    const finalIdentified = identifyRomFile(finalFileName);

    const entry: StoredRomEntry = {
      romName: lower,
      fileName: finalFileName,
      sizeBytes: bytes.byteLength,
      sha256,
      crc32: crc,
      addedAt: Date.now(),
      matchedGameId: inspection.formatStatus === 'valid' ? finalIdentified.matchedGame?.id : undefined,
      detectedTitle: finalIdentified.title,
      detectedSystem: finalIdentified.system,
      detectedCore: finalIdentified.core,
      isBios: finalIdentified.isBios,
      formatStatus: inspection.formatStatus,
      formatWarning: inspection.formatWarning,
    };

    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_ROMS, STORE_BLOBS], 'readwrite');
      tx.objectStore(STORE_ROMS).put(entry);
      tx.objectStore(STORE_BLOBS).put(arrayBuffer, entry.romName);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();

    return entry;
  }

  public async addRomFile(file: File): Promise<StoredRomEntry> {
    const arrayBuffer = await file.arrayBuffer();
    return this.addRomBytes(file.name, arrayBuffer);
  }

  /**
   * Fetches a ROM directly from a CORS-enabled URL into the browser's IndexedDB cache.
   */
  public async addRomFromUrl(
    url: string,
    explicitFileName?: string,
    onProgress?: (loadedBytes: number, totalBytes: number | null) => void
  ): Promise<StoredRomEntry> {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url.trim());
    } catch {
      throw new Error('URL inválida. Informe um link completo começando com https://');
    }

    let res: Response;
    try {
      res = await fetch(parsedUrl.toString(), { mode: 'cors' });
    } catch {
      throw new Error(
        'O servidor de origem bloqueou o download direto (CORS). Use um link direto com CORS liberado (ex.: Cloudflare R2, Archive.org ou servidor próprio) ou arraste o arquivo.'
      );
    }

    if (!res.ok) {
      throw new Error(`Falha ao baixar arquivo (HTTP ${res.status}).`);
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.includes('text/html')) {
      throw new Error(
        'Esse link aponta para uma página HTML, não para o arquivo direto da ROM (.zip/.sfc/.md). Cole o link direto do arquivo ou de um Feed JSON.'
      );
    }

    const totalHeader = res.headers.get('content-length');
    const totalBytes = totalHeader ? Number(totalHeader) : null;

    let arrayBuffer: ArrayBuffer;
    if (res.body && onProgress) {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let loaded = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.byteLength;
          onProgress(loaded, totalBytes);
        }
      }
      const merged = new Uint8Array(loaded);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.byteLength;
      }
      arrayBuffer = merged.buffer;
    } else {
      arrayBuffer = await res.arrayBuffer();
    }

    const derivedName =
      explicitFileName ||
      decodeURIComponent(parsedUrl.pathname.split('/').pop() || 'custom_rom.zip');

    return this.addRomBytes(derivedName, arrayBuffer);
  }

  /**
   * Loads a Fightcade/webЯcade-style JSON Feed listing direct ROM URLs.
   * Accepts either `RomFeedItem[]` or `{ roms: RomFeedItem[] }`.
   */
  public async fetchRomFeed(feedUrl: string): Promise<RomFeedItem[]> {
    let res: Response;
    try {
      res = await fetch(feedUrl.trim(), { mode: 'cors' });
    } catch {
      throw new Error('Não foi possível ler o Feed JSON (CORS bloqueado ou URL inacessível).');
    }
    if (!res.ok) throw new Error(`Erro ao carregar Feed JSON (HTTP ${res.status}).`);
    const data = (await res.json()) as RomFeedItem[] | { roms?: RomFeedItem[] };
    const list = Array.isArray(data) ? data : data.roms ?? [];
    return list.filter((item) => typeof item?.url === 'string' && typeof item?.fileName === 'string');
  }

  public async listRoms(): Promise<StoredRomEntry[]> {
    const db = await openVaultDb();
    const entries = await new Promise<StoredRomEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_ROMS, 'readonly');
      const req = tx.objectStore(STORE_ROMS).getAll();
      req.onsuccess = () => resolve(req.result as StoredRomEntry[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return entries.sort((a, b) => b.addedAt - a.addedAt);
  }

  public async getRomEntry(romName: string): Promise<StoredRomEntry | null> {
    const db = await openVaultDb();
    const entry = await new Promise<StoredRomEntry | null>((resolve, reject) => {
      const tx = db.transaction(STORE_ROMS, 'readonly');
      const req = tx.objectStore(STORE_ROMS).get(romName.toLowerCase());
      req.onsuccess = () => resolve((req.result as StoredRomEntry) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return entry;
  }

  public async getRomBlob(romName: string): Promise<Blob | null> {
    const key = romName.toLowerCase();

    // 1. Instant RAM session cache (0ms)
    const inRam = sessionVaultRamCache.get(key);
    if (inRam) return inRam;

    // 2. Fast OPFS native-speed read (3-5x faster than IndexedDB for 67-150 MB ROMs)
    const fromOpfs = await opfsReadBlob(key);
    if (fromOpfs) {
      sessionVaultRamCache.set(key, fromOpfs);
      return fromOpfs;
    }

    // 3. Fallback to IndexedDB and asynchronously mirror to OPFS + RAM
    const db = await openVaultDb();
    const buffer = await new Promise<ArrayBuffer | null>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_BLOBS).get(key);
      req.onsuccess = () => resolve((req.result as ArrayBuffer) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!buffer) return null;

    const blob = new Blob([buffer], { type: 'application/octet-stream' });
    sessionVaultRamCache.set(key, blob);
    void opfsWriteBlob(key, blob);
    return blob;
  }

  public async deleteRom(romName: string): Promise<void> {
    const key = romName.toLowerCase();
    sessionVaultRamCache.delete(key);
    void opfsDeleteBlob(key);
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_ROMS, STORE_BLOBS], 'readwrite');
      tx.objectStore(STORE_ROMS).delete(key);
      tx.objectStore(STORE_BLOBS).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }
}
