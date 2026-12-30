import React, { useState } from 'react';
import { Check, User, X } from 'lucide-react';

export const AVATAR_GALLERY = [
  { id: 'avatar_0', label: 'Kazuya Style', src: '/assets/avatars/avatar_0.png' },
  { id: 'avatar_hd_1', label: 'Crimson Fighter HD', src: '/assets/avatars/avatar_hd_1.png' },
  { id: 'avatar_1', label: 'Blonde Striker', src: '/assets/avatars/avatar_1.png' },
  { id: 'avatar_2', label: 'Blue Kung-Fu', src: '/assets/avatars/avatar_2.png' },
  { id: 'avatar_3', label: 'Red Headband', src: '/assets/avatars/avatar_3.png' },
  { id: 'avatar_4', label: 'Sonic Soldier', src: '/assets/avatars/avatar_4.png' },
  { id: 'avatar_5', label: 'Dark Demon', src: '/assets/avatars/avatar_5.png' },
  { id: 'avatar_6', label: 'Violet Kunoichi', src: '/assets/avatars/avatar_6.png' },
  { id: 'avatar_7', label: 'Street Brawler', src: '/assets/avatars/avatar_7.png' },
  { id: 'avatar_8', label: 'Dragon Master', src: '/assets/avatars/avatar_8.png' },
];

const COUNTRIES = [
  { code: 'BR', label: '🇧🇷 Brasil (BR)' },
  { code: 'JP', label: '🇯🇵 Japão (JP)' },
  { code: 'US', label: '🇺🇸 Estados Unidos (US)' },
  { code: 'KR', label: '🇰🇷 Coreia do Sul (KR)' },
  { code: 'FR', label: '🇫🇷 França (FR)' },
  { code: 'EU', label: '🇪🇺 Europa (EU)' },
  { code: 'GB', label: '🇬🇧 Reino Unido (GB)' },
];

interface ProfileModalProps {
  nickname: string;
  country: string;
  avatarSrc: string;
  onClose: () => void;
  onSave: (data: { nickname: string; country: string; avatarSrc: string }) => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  nickname,
  country,
  avatarSrc,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(nickname);
  const [region, setRegion] = useState(country);
  const [selectedAvatar, setSelectedAvatar] = useState(avatarSrc);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card col" style={{ maxWidth: 520, gap: 16 }} onClick={(e) => e.stopPropagation()}>
        <div className="between">
          <div className="row">
            <User size={17} color="#e11d48" />
            <strong style={{ fontSize: 15 }}>Personalizar Perfil</strong>
          </div>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="row" style={{ gap: 14 }}>
          <img
            src={selectedAvatar}
            alt="Avatar selecionado"
            style={{
              width: 64,
              height: 64,
              borderRadius: '50%',
              objectFit: 'cover',
              border: '2px solid #e11d48',
            }}
          />
          <div className="col" style={{ flex: 1, gap: 8 }}>
            <input
              className="input"
              value={name}
              maxLength={20}
              placeholder="Seu Nickname"
              onChange={(e) => setName(e.target.value)}
            />
            <select className="select" value={region} onChange={(e) => setRegion(e.target.value)}>
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>{c.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="col" style={{ gap: 8 }}>
          <span className="card-title-sm">ESCOLHA SEU AVATAR ARCADE</span>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
              gap: 10,
            }}
          >
            {AVATAR_GALLERY.map((av) => {
              const active = selectedAvatar === av.src;
              return (
                <button
                  key={av.id}
                  type="button"
                  onClick={() => setSelectedAvatar(av.src)}
                  title={av.label}
                  style={{
                    position: 'relative',
                    padding: 4,
                    borderRadius: 10,
                    background: active ? 'rgba(225, 29, 72, 0.16)' : '#0c0e14',
                    border: active ? '2px solid #e11d48' : '1px solid #222634',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <img
                    src={av.src}
                    alt={av.label}
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: '50%',
                      objectFit: 'cover',
                    }}
                  />
                  {active && (
                    <span
                      style={{
                        position: 'absolute',
                        top: 4,
                        right: 4,
                        width: 16,
                        height: 16,
                        borderRadius: '50%',
                        background: '#e11d48',
                        color: '#fff',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Check size={10} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="between">
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button
            className="btn btn-primary"
            onClick={() => {
              onSave({
                nickname: name.trim() || nickname,
                country: region,
                avatarSrc: selectedAvatar,
              });
              onClose();
            }}
          >
            Salvar Perfil
          </button>
        </div>
      </div>
    </div>
  );
};
