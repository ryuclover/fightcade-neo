import React, { useRef, useState } from 'react';
import {
  getGameById,
  identifyRomFile,
  type GameCatalogEntry,
  type StoredRomEntry,
} from '@fightcade-neo/shared';
import type { RomFeedItem, RomVault } from '@fightcade-neo/engine';
import {
  CheckCircle2,
  Cpu,
  Download,
  Dumbbell,
  FolderUp,
  Globe,
  Play,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';

interface RomVaultViewProps {
  vault: RomVault;
  roms: StoredRomEntry[];
  onRefresh: () => Promise<void>;
  onLaunchGame: (game: GameCatalogEntry, training: boolean) => void;
}

export const RomVaultView: React.FC<RomVaultViewProps> = ({
  vault,
  roms,
  onRefresh,
  onLaunchGame,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [lastIdentified, setLastIdentified] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [feedItems, setFeedItems] = useState<RomFeedItem[]>(() => {
    try {
      const saved = localStorage.getItem('fightcade-neo-rom-feed');
      return saved ? (JSON.parse(saved) as RomFeedItem[]) : [];
    } catch {
      return [];
    }
  });

  const handleLoadUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    if (!raw) return;
    setUrlError(null);
    setLastIdentified(null);

    try {
      if (raw.toLowerCase().endsWith('.json')) {
        setBusyMsg('Carregando Feed JSON de ROMs...');
        const items = await vault.fetchRomFeed(raw);
        setFeedItems(items);
        localStorage.setItem('fightcade-neo-rom-feed', JSON.stringify(items));
        setLastIdentified(`Feed carregado com ${items.length} ROM(s)! Clique em Baixar p/ Cache para jogar.`);
        setUrlInput('');
      } else {
        setBusyMsg('Baixando ROM direto para o cache do navegador...');
        const saved = await vault.addRomFromUrl(raw, undefined, (loaded, total) => {
          const mb = (loaded / (1024 * 1024)).toFixed(1);
          const pct = total ? ` (${Math.round((loaded / total) * 100)}%)` : '';
          setBusyMsg(`Baixando para o cache: ${mb} MB${pct}...`);
        });
        setLastIdentified(
          `Identificado automaticamente: ${saved.detectedTitle ?? saved.fileName} (${(saved.detectedCore ?? 'fbneo').toUpperCase()})`
        );
        setUrlInput('');
        await onRefresh();
      }
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : 'Erro ao carregar URL.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleDownloadFeedItem = async (item: RomFeedItem) => {
    setUrlError(null);
    setBusyMsg(`Baixando ${item.fileName} para o cache...`);
    try {
      const saved = await vault.addRomFromUrl(item.url, item.fileName, (loaded, total) => {
        const mb = (loaded / (1024 * 1024)).toFixed(1);
        const pct = total ? ` (${Math.round((loaded / total) * 100)}%)` : '';
        setBusyMsg(`Baixando ${item.fileName}: ${mb} MB${pct}...`);
      });
      setLastIdentified(`Pronto no cache: ${saved.detectedTitle ?? saved.fileName}`);
      await onRefresh();
    } catch (err) {
      setUrlError(err instanceof Error ? err.message : 'Falha ao baixar ROM do feed.');
    } finally {
      setBusyMsg(null);
    }
  };

  const ingestFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusyMsg(`Identificando e verificando SHA-256 de ${files.length} arquivo(s)...`);
    try {
      const names: string[] = [];
      for (const file of Array.from(files)) {
        const saved = await vault.addRomFile(file);
        names.push(`${saved.detectedTitle ?? saved.fileName} (${(saved.detectedCore ?? 'fbneo').toUpperCase()})`);
      }
      setLastIdentified(`Identificado automaticamente: ${names.join(', ')}`);
      await onRefresh();
    } finally {
      setBusyMsg(null);
    }
  };

  const gameRoms = roms.filter((r) => !r.isBios);
  const biosRoms = roms.filter((r) => r.isBios);
  const hasNeoGeoBios = biosRoms.some((b) => b.romName === 'neogeo.zip');

  const toLaunchableGame = (rom: StoredRomEntry): GameCatalogEntry => {
    if (rom.matchedGameId) {
      const known = getGameById(rom.matchedGameId);
      if (known) return { ...known, romName: rom.romName };
    }
    const info = identifyRomFile(rom.fileName);
    return {
      id: rom.romName.replace(/\.[^.]+$/, ''),
      romName: rom.romName,
      title: rom.detectedTitle ?? info.title,
      shortTitle: rom.detectedTitle ?? info.title,
      year: 1999,
      publisher: 'Arcade / Retro',
      system: rom.detectedSystem ?? info.system,
      core: rom.detectedCore ?? info.core,
      accentColor: '#e11d48',
      genre: 'fighting',
      maxPlayers: 2,
      description: `ROM identificada automaticamente (${rom.fileName})`,
    };
  };

  return (
    <div className="col" style={{ gap: 16, maxWidth: 980, margin: '0 auto', width: '100%' }}>
      {/* Clean Smart Drop Zone */}
      <div
        className="card col"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void ingestFiles(e.dataTransfer.files);
        }}
        style={{
          borderStyle: 'dashed',
          borderWidth: 2,
          borderColor: dragging ? 'var(--crimson)' : '#282e3f',
          background: dragging ? 'var(--crimson-soft)' : 'var(--bg-1)',
          alignItems: 'center',
          padding: '34px 24px',
          textAlign: 'center',
          gap: 10,
        }}
      >
        <UploadCloud size={38} color={dragging ? '#f43f5e' : '#e11d48'} />
        <strong style={{ fontSize: 17 }}>Arraste qualquer ROM ou BIOS aqui</strong>
        <p className="muted" style={{ margin: 0, maxWidth: 540 }}>
          O Fightcade Neo identifica automaticamente o jogo, sistema e emulador (
          <span className="mono">FBNeo</span>, <span className="mono">Snes9x</span>,{' '}
          <span className="mono">Genesis Plus GX</span>, <span className="mono">Flycast</span>) e salva no seu navegador com hash SHA-256.
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".zip,.7z,.sfc,.smc,.md,.gen,.smd,.bin,.chd,.gdi"
          style={{ display: 'none' }}
          onChange={(e) => void ingestFiles(e.target.files)}
        />
        <button className="btn btn-primary" onClick={() => inputRef.current?.click()}>
          <FolderUp size={15} /> SELECIONAR ARQUIVOS
        </button>

        {busyMsg && <span className="pill pill-cyan">{busyMsg}</span>}
        {lastIdentified && !busyMsg && (
          <span className="pill pill-green">
            <Sparkles size={12} /> {lastIdentified}
          </span>
        )}
      </div>

      {/* Direct ROM URL / JSON Feed Importer (Ctrl+C / Ctrl+V) */}
      <div className="card col" style={{ gap: 10 }}>
        <div className="between">
          <div className="row">
            <Globe size={15} color="#38bdf8" />
            <span className="card-title-sm">CARREGAR POR LINK DIRETO OU FEED JSON (CTRL+V)</span>
          </div>
          <span className="muted" style={{ fontSize: 11 }}>
            Carrega direto no cache do navegador — amigos jogam via Host-Stream P2P sem precisar da ROM
          </span>
        </div>

        <form className="row" onSubmit={(e) => void handleLoadUrl(e)}>
          <input
            className="input mono"
            style={{ flex: 1 }}
            placeholder="https://seu-bucket.r2.dev/sfiii3n.zip  ou  https://.../feed.json"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
          />
          <button className="btn btn-primary" type="submit" disabled={!urlInput.trim() || Boolean(busyMsg)}>
            <Download size={13} /> CARREGAR
          </button>
        </form>

        {urlError && (
          <div className="pill pill-red" style={{ width: 'fit-content', whiteSpace: 'normal', lineHeight: 1.4 }}>
            {urlError}
          </div>
        )}

        {feedItems.length > 0 && (
          <div className="col" style={{ gap: 6, marginTop: 4 }}>
            <div className="between">
              <span className="muted" style={{ fontSize: 11.5 }}>
                ROMs disponíveis no seu Feed JSON ({feedItems.length}):
              </span>
              <button
                className="btn btn-sm"
                onClick={() => {
                  setFeedItems([]);
                  localStorage.removeItem('fightcade-neo-rom-feed');
                }}
              >
                Limpar Feed
              </button>
            </div>
            {feedItems.map((item) => {
              const alreadyCached = roms.some((r) => r.romName === item.fileName.toLowerCase());
              return (
                <div
                  key={item.url}
                  className="between"
                  style={{ padding: '8px 12px', background: '#0c0e14', border: '1px solid var(--border)', borderRadius: 6 }}
                >
                  <div className="col" style={{ gap: 2 }}>
                    <strong style={{ fontSize: 13 }}>{item.title ?? item.fileName}</strong>
                    <span className="muted mono" style={{ fontSize: 10.5 }}>{item.fileName}</span>
                  </div>
                  {alreadyCached ? (
                    <span className="pill pill-green"><CheckCircle2 size={11} /> No Cache</span>
                  ) : (
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={Boolean(busyMsg)}
                      onClick={() => void handleDownloadFeedItem(item)}
                    >
                      <Download size={12} /> Baixar p/ Cache
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Identified Games List (ONLY what the user actually added!) */}
      <div className="card col" style={{ gap: 12 }}>
        <div className="between">
          <div className="row">
            <Cpu size={15} color="#e11d48" />
            <span className="card-title-sm">SUAS ROMS IDENTIFICADAS ({gameRoms.length})</span>
          </div>
          {biosRoms.length > 0 && (
            <span className="pill pill-green">
              BIOS: {biosRoms.map((b) => b.fileName).join(', ')}
            </span>
          )}
        </div>

        {gameRoms.length === 0 ? (
          <div className="muted" style={{ textAlign: 'center', padding: '26px 12px' }}>
            Nenhuma ROM adicionada ainda. Arraste <span className="mono" style={{ color: '#e2e8f0' }}>sfiii3n.zip</span> (ou qualquer outra ROM) na área acima para liberar o jogo instantaneamente.
          </div>
        ) : (
          <div className="col" style={{ gap: 8 }}>
            {gameRoms.map((rom) => {
              const game = toLaunchableGame(rom);
              const needsNeoGeoBios = game.system === 'neogeo' && !hasNeoGeoBios;
              const isInvalid = rom.formatStatus && rom.formatStatus !== 'valid';
              return (
                <div
                  key={rom.romName}
                  className="col"
                  style={{
                    padding: '12px 14px',
                    background: '#0c0e14',
                    border: `1px solid ${isInvalid ? 'rgba(239, 68, 68, 0.55)' : 'var(--border)'}`,
                    borderRadius: 8,
                    gap: 8,
                  }}
                >
                  <div className="between">
                    <div className="col" style={{ gap: 4 }}>
                      <div className="row">
                        <strong style={{ fontSize: 14 }}>{game.title}</strong>
                        <span className="pill mono">{game.system.toUpperCase()} • {game.core.toUpperCase()}</span>
                        {isInvalid ? (
                          <span className="pill pill-red">Formato Incompatível</span>
                        ) : needsNeoGeoBios ? (
                          <span className="pill pill-orange">Adicione neogeo.zip</span>
                        ) : (
                          <span className="pill pill-green">
                            <CheckCircle2 size={11} /> Pronto
                          </span>
                        )}
                      </div>
                      <span className="muted mono" style={{ fontSize: 11 }}>
                        {rom.fileName} • {(rom.sizeBytes / (1024 * 1024)).toFixed(2)} MB • SHA-256: {rom.sha256.slice(0, 14)}…
                      </span>
                    </div>

                    <div className="row">
                      <button
                        className="btn btn-primary btn-sm"
                        disabled={Boolean(needsNeoGeoBios || isInvalid)}
                        onClick={() => onLaunchGame(game, false)}
                      >
                        <Play size={12} /> JOGAR
                      </button>
                      <button
                        className="btn btn-sm"
                        disabled={Boolean(needsNeoGeoBios || isInvalid)}
                        onClick={() => onLaunchGame(game, true)}
                      >
                        <Dumbbell size={12} /> TREINO++
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        title="Remover ROM"
                        onClick={async () => {
                          await vault.deleteRom(rom.romName);
                          await onRefresh();
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  {rom.formatWarning && (
                    <div className="pill pill-red" style={{ whiteSpace: 'normal', lineHeight: 1.45, width: '100%' }}>
                      {rom.formatWarning}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* BIOS Files (only shown if present) */}
      {biosRoms.length > 0 && (
        <div className="card col" style={{ gap: 8 }}>
          <span className="card-title-sm">ARQUIVOS DE BIOS ({biosRoms.length})</span>
          {biosRoms.map((b) => (
            <div
              key={b.romName}
              className="between"
              style={{ padding: '8px 12px', background: '#0c0e14', borderRadius: 6, fontSize: 12 }}
            >
              <span className="mono">{b.fileName} — {b.detectedTitle ?? 'BIOS'}</span>
              <button
                className="btn btn-danger btn-sm"
                onClick={async () => {
                  await vault.deleteRom(b.romName);
                  await onRefresh();
                }}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
