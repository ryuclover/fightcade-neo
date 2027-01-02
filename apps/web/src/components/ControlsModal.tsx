import React, { useEffect, useState } from 'react';
import type { InputButtonName, SocdMode } from '@fightcade-neo/shared';
import {
  DEFAULT_INPUT_PROFILE,
  InputManager,
  loadInputProfile,
  saveInputProfile,
  type InputProfile,
} from '@fightcade-neo/engine';
import { Gamepad2, Keyboard, RotateCcw, ShieldCheck, X } from 'lucide-react';

interface ControlsModalProps {
  gameId: string;
  onClose: () => void;
  onSave: (profile: InputProfile) => void;
  onClearCache?: () => void;
}

function formatKeyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    ShiftRight: 'Right Shift',
    ShiftLeft: 'Left Shift',
    Semicolon: ';',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Space: 'Space',
  };
  return map[code] ?? code;
}

const BUTTON_ORDER: { key: InputButtonName; label: string }[] = [
  { key: 'UP', label: 'Cima (↑)' },
  { key: 'DOWN', label: 'Baixo (↓)' },
  { key: 'LEFT', label: 'Esquerda (←)' },
  { key: 'RIGHT', label: 'Direita (→)' },
  { key: 'LP', label: 'Soco Fraco (LP)' },
  { key: 'MP', label: 'Soco Médio (MP)' },
  { key: 'HP', label: 'Soco Forte (HP)' },
  { key: 'LK', label: 'Chute Fraco (LK)' },
  { key: 'MK', label: 'Chute Médio (MK)' },
  { key: 'HK', label: 'Chute Forte (HK)' },
  { key: 'START', label: 'Start' },
  { key: 'COIN', label: 'Coin / Select' },
];

export const ControlsModal: React.FC<ControlsModalProps> = ({ gameId, onClose, onSave, onClearCache }) => {
  const [profile, setProfile] = useState<InputProfile>(() => loadInputProfile(gameId));
  const [listeningBtn, setListeningBtn] = useState<InputButtonName | null>(null);
  const [gamepads, setGamepads] = useState<{ index: number; id: string; buttons: number }[]>([]);
  const [livePressedButtons, setLivePressedButtons] = useState<number[]>([]);

  useEffect(() => {
    const mgr = new InputManager(profile);
    const timer = setInterval(() => {
      setGamepads(mgr.getConnectedGamepads());
      const pads = navigator.getGamepads?.() ?? [];
      const active: number[] = [];
      for (const pad of pads) {
        if (!pad) continue;
        pad.buttons.forEach((b, idx) => {
          if (b.pressed) active.push(idx);
        });
      }
      setLivePressedButtons(active);
    }, 80);
    return () => clearInterval(timer);
  }, [profile]);

  useEffect(() => {
    if (!listeningBtn) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      setProfile((prev) => ({
        ...prev,
        keyboard: { ...prev.keyboard, [listeningBtn]: e.code },
      }));
      setListeningBtn(null);
    };
    window.addEventListener('keydown', onKey, { once: true });
    return () => window.removeEventListener('keydown', onKey);
  }, [listeningBtn]);

  useEffect(() => {
    if (listeningBtn) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [listeningBtn, onClose]);

  const handleSave = () => {
    saveInputProfile(profile, gameId);
    saveInputProfile(profile);
    onSave(profile);
    onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Controles Competitivos e SOCD" onClick={onClose}>
      <div className="modal-card col" onClick={(e) => e.stopPropagation()}>
        <div className="between">
          <div className="row">
            <Gamepad2 size={18} color="#22d3ee" />
            <strong>Controles Competitivos, Macros & SOCD Cleaner</strong>
          </div>
          <button className="btn btn-sm" onClick={onClose}><X size={14} /></button>
        </div>

        <div className="card col" style={{ background: 'var(--bg-0)' }}>
          <div className="between">
            <div className="row">
              <ShieldCheck size={16} color="#f97316" />
              <span style={{ fontWeight: 700, fontSize: 13 }}>SOCD Cleaner (Teclado / Hitbox)</span>
            </div>
            <select
              className="select"
              value={profile.socdMode}
              onChange={(e) => setProfile((p) => ({ ...p, socdMode: e.target.value as SocdMode }))}
            >
              <option value="neutral">Neutral (CPT Padrão: ←+→ = Neutro, ↑+↓ = Neutro)</option>
              <option value="up-priority">Up-Priority (↑+↓ = ↑, ←+→ = Neutro)</option>
              <option value="last-input">Last-Input Wins (Última direção vence)</option>
            </select>
          </div>
          <div className="muted">
            Controles USB/Bluetooth conectados:{' '}
            {gamepads.length === 0 ? (
              <span>Nenhum detectado (aperte um botão no controle para acordar a Gamepad API)</span>
            ) : (
              <>
                {gamepads.map((g) => (
                  <span key={g.index} className="pill pill-green" style={{ marginLeft: 6 }}>
                    #{g.index} {g.id.slice(0, 36)}
                  </span>
                ))}
                <span className="mono" style={{ marginLeft: 8, fontSize: 11, color: '#38bdf8' }}>
                  Teste ao vivo:{' '}
                  {livePressedButtons.length > 0
                    ? livePressedButtons.map((b) => `B${b}`).join(' + ')
                    : 'aperte qualquer botão do controle'}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="grid-2">
          {BUTTON_ORDER.map(({ key, label }) => (
            <div key={key} className="between" style={{ padding: '6px 10px', background: 'var(--bg-2)', borderRadius: 8 }}>
              <span style={{ fontSize: 12.5 }}>{label}</span>
              <button
                className={`btn btn-sm mono ${listeningBtn === key ? 'btn-primary' : ''}`}
                onClick={() => setListeningBtn(key)}
              >
                <Keyboard size={12} />
                {listeningBtn === key ? 'Pressione tecla...' : formatKeyLabel(profile.keyboard[key])}
              </button>
            </div>
          ))}
        </div>

        <div className="card col" style={{ background: 'var(--bg-0)' }}>
          <strong style={{ fontSize: 12.5 }}>Macros Simultâneas (3P, 3K, Throw, Overhead)</strong>
          <div className="grid-2">
            {profile.macros.map((m) => (
              <div key={m.id} className="between" style={{ fontSize: 12 }}>
                <span>{m.label}</span>
                <span className="pill mono">{formatKeyLabel(m.keyCode)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="between">
          <div className="row" style={{ gap: 8 }}>
            <button
              className="btn"
              onClick={() => setProfile(structuredClone(DEFAULT_INPUT_PROFILE))}
            >
              <RotateCcw size={14} /> Restaurar Padrão
            </button>
            {onClearCache && (
              <button
                className="btn"
                onClick={onClearCache}
                title="Limpar cache e Service Worker do navegador (mantém suas ROMs no ROM Vault)"
              >
                Limpar Cache
              </button>
            )}
          </div>
          <div className="row">
            <button className="btn" onClick={onClose}>Cancelar</button>
            <button className="btn btn-primary" onClick={handleSave}>Salvar Controles</button>
          </div>
        </div>
      </div>
    </div>
  );
};
