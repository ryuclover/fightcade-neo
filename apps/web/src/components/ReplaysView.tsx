import React, { useRef } from 'react';
import { getGameById, type ReplayFile } from '@fightcade-neo/shared';
import {
  deleteReplayFromLibrary,
  exportReplayBlob,
  saveReplayToLibrary,
} from '@fightcade-neo/engine';
import { Download, Film, Play, Sparkles, Trash2, Upload } from 'lucide-react';

interface ReplaysViewProps {
  replays: ReplayFile[];
  onRefresh: () => Promise<void>;
  onOpenReplay: (replay: ReplayFile) => void;
}

export const ReplaysView: React.FC<ReplaysViewProps> = ({ replays, onRefresh, onOpenReplay }) => {
  const fileRef = useRef<HTMLInputElement>(null);

  const handleImport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    for (const f of Array.from(files)) {
      try {
        const text = await f.text();
        const parsed = JSON.parse(text) as ReplayFile;
        if (parsed?.header?.id && Array.isArray(parsed.inputs)) {
          await saveReplayToLibrary(parsed);
        }
      } catch {
        // ignore invalid replay
      }
    }
    await onRefresh();
  };

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="card between">
        <div className="row">
          <Film size={18} color="#22d3ee" />
          <div>
            <strong>Biblioteca de Replays (.fcn) & Replay Takeover</strong>
            <div className="muted">
              Arquivos ultra-compactos gravando apenas o stream de inputs + checkpoints de estado para assumir P1/P2 em qualquer frame.
            </div>
          </div>
        </div>
        <div className="row">
          <input
            ref={fileRef}
            type="file"
            accept=".fcn,.json"
            style={{ display: 'none' }}
            onChange={(e) => void handleImport(e.target.files)}
          />
          <button className="btn btn-primary" onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> Importar .fcn
          </button>
        </div>
      </div>

      {replays.length === 0 ? (
        <div className="card muted" style={{ textAlign: 'center', padding: 32 }}>
          Nenhum replay salvo ainda. Jogue uma partida ou sessão de treino e clique em <strong>Salvar Replay .fcn</strong>!
        </div>
      ) : (
        <div className="grid-2">
          {replays.map((r) => {
            const game = getGameById(r.header.gameId);
            const durationSec = (r.header.totalFrames / (r.header.fps || 60)).toFixed(1);
            return (
              <div key={r.header.id} className="card col" style={{ gap: 8 }}>
                <div className="between">
                  <span className="pill pill-orange">{game?.shortTitle ?? r.header.gameId}</span>
                  <span className="muted mono" style={{ fontSize: 11 }}>
                    {durationSec}s • {r.header.totalFrames} frames • {r.header.avgPingMs}ms
                  </span>
                </div>
                <strong style={{ fontSize: 15 }}>
                  {r.header.p1Name} ({r.header.score.p1}) vs ({r.header.score.p2}) {r.header.p2Name}
                </strong>
                <div className="muted" style={{ fontSize: 11.5 }}>
                  Gravado em {new Date(r.header.recordedAt).toLocaleString()}
                </div>
                <div className="row">
                  <button className="btn btn-primary btn-sm" onClick={() => onOpenReplay(r)}>
                    <Play size={12} /> Assistir / <Sparkles size={12} /> Takeover
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() => {
                      const blob = exportReplayBlob(r);
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${r.header.gameId}-${r.header.id}.fcn`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                  >
                    <Download size={12} /> Exportar .fcn
                  </button>
                  <button
                    className="btn btn-danger btn-sm"
                    onClick={async () => {
                      await deleteReplayFromLibrary(r.header.id);
                      await onRefresh();
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
