import React from 'react';
import type { EmulatorLogEntry } from '@fightcade-neo/engine';
import { Copy, RotateCcw, Terminal } from 'lucide-react';

interface DiagnosticConsoleProps {
  coreName: string;
  usingCustomGgpo: boolean;
  fbneoShortnameOverride: string;
  onShortnameChange: (value: string) => void;
  onRestartCore: () => void;
  logs: EmulatorLogEntry[];
}

export const DiagnosticConsole: React.FC<DiagnosticConsoleProps> = ({
  coreName,
  usingCustomGgpo,
  fbneoShortnameOverride,
  onShortnameChange,
  onRestartCore,
  logs,
}) => {
  return (
    <div className="card col" style={{ gap: 10 }}>
      <div className="between">
        <div className="row">
          <Terminal size={15} color="#e11d48" />
          <strong style={{ fontSize: 13 }}>
            Console de Diagnóstico ({usingCustomGgpo ? 'FBNeo GGPO WASM' : `WASM / ${coreName.toUpperCase()}`})
          </strong>
        </div>
        <div className="row">
          {coreName === 'fbneo' && (
            <>
              <select
                className="select mono"
                style={{ padding: '4px 8px', fontSize: 11.5 }}
                value={fbneoShortnameOverride}
                onChange={(e) => onShortnameChange(e.target.value)}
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
              <button className="btn btn-primary btn-sm" onClick={onRestartCore}>
                <RotateCcw size={12} /> Reiniciar Core
              </button>
            </>
          )}
          <button
            className="btn btn-sm"
            onClick={() => {
              const text = logs
                .map(
                  (l) =>
                    `[${new Date(l.timestamp).toLocaleTimeString()}] [${l.level.toUpperCase()}] [${l.source}] ${l.message}`
                )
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
  );
};
