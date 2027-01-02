import React, { useState } from 'react';
import {
  loginAccount,
  logoutToGuest,
  registerAccount,
  type UserAccount,
} from '../services/account-service.js';
import {
  isSupabaseConfigured,
  signInWithSupabase,
  signOutSupabase,
  signUpWithSupabase,
  updateSupabaseProfile,
} from '../services/supabase-client.js';
import {
  AtSign,
  Check,
  Globe,
  Lock,
  LogIn,
  LogOut,
  Mail,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
  X,
} from 'lucide-react';

const AVATAR_OPTIONS = [
  '/assets/avatars/neo_0.svg',
  '/assets/avatars/neo_1.svg',
  '/assets/avatars/neo_2.svg',
  '/assets/avatars/neo_3.svg',
  '/assets/avatars/neo_4.svg',
  '/assets/avatars/neo_5.svg',
  '/assets/avatars/neo_6.svg',
  '/assets/avatars/neo_7.svg',
];

import type { LegalTab } from './LegalModal.js';

interface AuthModalProps {
  currentAccount: UserAccount;
  onClose: () => void;
  onAccountChange: (account: UserAccount) => void;
  onOpenLegal?: (tab: LegalTab) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  currentAccount,
  onClose,
  onAccountChange,
  onOpenLegal,
}) => {
  const [mode, setMode] = useState<'profile' | 'register' | 'login'>(
    currentAccount.isGuest ? 'register' : 'profile'
  );
  const [username, setUsername] = useState(currentAccount.username);
  const [nickname, setNickname] = useState(currentAccount.nickname);
  const [email, setEmail] = useState(currentAccount.email ?? '');
  const [password, setPassword] = useState('');
  const [country, setCountry] = useState(currentAccount.country);
  const [avatarSrc, setAvatarSrc] = useState(
    currentAccount.avatarSrc?.startsWith('/assets/avatars/neo_') || currentAccount.avatarSrc?.startsWith('data:image/')
      ? currentAccount.avatarSrc
      : AVATAR_OPTIONS[0]
  );
  const [bio, setBio] = useState(currentAccount.bio);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cloudEnabled = isSupabaseConfigured();

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setBusy(true);
    if (cloudEnabled) {
      const res = await signUpWithSupabase({
        username,
        nickname,
        email,
        password,
        country,
        avatarSrc,
        bio,
        favoriteChar: currentAccount.favoriteChar || 'Arcade',
        existingRatings: currentAccount.ratings,
      });
      setBusy(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (res.needsEmailConfirm) {
        setInfoMsg('Conta criada! Verifique seu e-mail (e caixa de spam) para confirmar e depois faça login.');
        setMode('login');
        return;
      }
      onAccountChange(res.account);
      onClose();
      return;
    }

    const res = await registerAccount({
      username,
      nickname,
      email,
      password,
      country,
      avatarSrc,
      bio,
      favoriteChar: currentAccount.favoriteChar || 'Arcade',
      existingRatings: currentAccount.ratings,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onAccountChange(res.account);
    onClose();
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setBusy(true);
    const res = cloudEnabled
      ? await signInWithSupabase(email || username, password)
      : await loginAccount(username, password);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onAccountChange(res.account);
    onClose();
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: UserAccount = {
      ...currentAccount,
      nickname: nickname.trim() || currentAccount.nickname,
      country,
      avatarSrc,
      bio: bio.trim(),
    };
    void updateSupabaseProfile(updated);
    onAccountChange(updated);
    onClose();
  };

  React.useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [onClose]);

  const displayNick = nickname.trim() || currentAccount.nickname || 'Fighter';
  const displayHandle = (username.trim() || currentAccount.username || 'player').replace(/^@/, '');

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Conta e Perfil" onClick={onClose}>
      <div
        className="modal-card col"
        style={{
          maxWidth: 500,
          width: '94vw',
          padding: 0,
          gap: 0,
          overflow: 'hidden',
          border: '1px solid rgba(255,255,255,0.09)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(225, 29, 72, 0.14)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Accent Line */}
        <div
          style={{
            height: 3,
            background: 'linear-gradient(90deg, #e11d48 0%, #fb7185 45%, #38bdf8 100%)',
          }}
        />

        {/* Crisp Single-Row Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'nowrap',
            padding: '16px 20px 12px',
            gap: 10,
          }}
        >
          <div className="row" style={{ gap: 9, minWidth: 0 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                background: 'rgba(225, 29, 72, 0.14)',
                border: '1px solid rgba(225, 29, 72, 0.35)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <User size={16} color="#fb7185" />
            </div>
            <div className="col" style={{ gap: 1, minWidth: 0 }}>
              <div className="row" style={{ gap: 7 }}>
                <strong style={{ fontSize: 15, color: '#ffffff', whiteSpace: 'nowrap' }}>
                  {currentAccount.isGuest ? 'Conta Fightcade Neo' : `@${currentAccount.username}`}
                </strong>
                {cloudEnabled && (
                  <span
                    className="mono"
                    style={{
                      fontSize: 9.5,
                      fontWeight: 800,
                      padding: '2px 6px',
                      borderRadius: 4,
                      background: 'rgba(34, 197, 94, 0.14)',
                      border: '1px solid rgba(34, 197, 94, 0.35)',
                      color: '#4ade80',
                      letterSpacing: '0.04em',
                    }}
                  >
                    CONTA NA NUVEM
                  </span>
                )}
              </div>
              <span className="muted" style={{ fontSize: 11.5 }}>
                Sincronize perfil, amigos e mensagens em qualquer dispositivo
              </span>
            </div>
          </div>

          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Fechar"
            style={{
              width: 30,
              height: 30,
              borderRadius: 7,
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid var(--border)',
              flexShrink: 0,
            }}
          >
            <X size={15} />
          </button>
        </div>

        {/* Full-Width Segmented Tab Switcher */}
        <div style={{ padding: '0 20px 14px' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: currentAccount.isGuest ? '1fr 1fr' : '1fr 1fr 1fr auto',
              gap: 6,
              padding: 4,
              borderRadius: 9,
              background: '#090a0e',
              border: '1px solid var(--border-subtle)',
            }}
          >
            {!currentAccount.isGuest && (
              <button
                type="button"
                onClick={() => { setMode('profile'); setError(null); }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 12,
                  fontWeight: 700,
                  background: mode === 'profile' ? 'var(--crimson)' : 'transparent',
                  color: mode === 'profile' ? '#ffffff' : '#94a3b8',
                  transition: 'all 0.15s ease',
                }}
              >
                <ShieldCheck size={13} /> Perfil
              </button>
            )}
            <button
              type="button"
              onClick={() => { setMode('register'); setError(null); }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '8px 10px',
                borderRadius: 6,
                border: 'none',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 700,
                background: mode === 'register' ? 'var(--crimson)' : 'transparent',
                color: mode === 'register' ? '#ffffff' : '#94a3b8',
                transition: 'all 0.15s ease',
              }}
            >
              <UserPlus size={13} /> Criar Conta
            </button>
            <button
              type="button"
              onClick={() => { setMode('login'); setError(null); }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                padding: '8px 10px',
                borderRadius: 6,
                border: 'none',
                cursor: 'pointer',
                fontSize: 12,
                fontWeight: 700,
                background: mode === 'login' ? 'var(--crimson)' : 'transparent',
                color: mode === 'login' ? '#ffffff' : '#94a3b8',
                transition: 'all 0.15s ease',
              }}
            >
              <LogIn size={13} /> Entrar
            </button>
            {!currentAccount.isGuest && (
              <button
                type="button"
                title="Sair da conta"
                onClick={() => {
                  void signOutSupabase();
                  onAccountChange(logoutToGuest());
                  onClose();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: 'none',
                  cursor: 'pointer',
                  background: 'rgba(239,68,68,0.12)',
                  color: '#fca5a5',
                }}
              >
                <LogOut size={13} />
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="col" style={{ padding: '0 20px 20px', gap: 14, maxHeight: '76vh', overflowY: 'auto' }}>
          {error && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 8,
                border: '1px solid rgba(239,68,68,0.45)',
                background: 'rgba(239,68,68,0.12)',
                fontSize: 12.5,
                color: '#fca5a5',
              }}
            >
              {error}
            </div>
          )}
          {infoMsg && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 8,
                border: '1px solid rgba(34,197,94,0.45)',
                background: 'rgba(34,197,94,0.12)',
                fontSize: 12.5,
                color: '#86efac',
              }}
            >
              {infoMsg}
            </div>
          )}

          {mode === 'login' ? (
            <form className="col" style={{ gap: 12 }} onSubmit={(e) => void handleLogin(e)}>
              <div className="col" style={{ gap: 5 }}>
                <label className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>
                  {cloudEnabled ? 'E-mail cadastrado' : '@Usuário ou E-mail'}
                </label>
                <div style={{ position: 'relative' }}>
                  <Mail size={14} color="#64748b" style={{ position: 'absolute', left: 11, top: 10 }} />
                  <input
                    className="input"
                    style={{ width: '100%', paddingLeft: 34 }}
                    type={cloudEnabled ? 'email' : 'text'}
                    placeholder={cloudEnabled ? 'voce@email.com' : 'ex: kazuya_99'}
                    value={cloudEnabled ? email : username}
                    onChange={(e) => (cloudEnabled ? setEmail(e.target.value) : setUsername(e.target.value))}
                    required
                  />
                </div>
              </div>

              <div className="col" style={{ gap: 5 }}>
                <label className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>Senha</label>
                <div style={{ position: 'relative' }}>
                  <Lock size={14} color="#64748b" style={{ position: 'absolute', left: 11, top: 10 }} />
                  <input
                    className="input"
                    style={{ width: '100%', paddingLeft: 34 }}
                    type="password"
                    placeholder="Digite sua senha"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
              </div>

              <button
                className="btn btn-primary"
                type="submit"
                disabled={busy}
                style={{ padding: '11px 16px', fontSize: 13, fontWeight: 800, marginTop: 4 }}
              >
                <LogIn size={15} /> {busy ? 'Entrando...' : 'Entrar na Minha Conta'}
              </button>
            </form>
          ) : (
            <form
              className="col"
              style={{ gap: 14 }}
              onSubmit={mode === 'register' ? (e) => void handleRegister(e) : handleSaveProfile}
            >
              {/* Live Player Card Preview */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  padding: '12px 14px',
                  borderRadius: 10,
                  background: 'linear-gradient(135deg, rgba(225,29,72,0.12) 0%, rgba(15,18,27,0.95) 65%)',
                  border: '1px solid rgba(225, 29, 72, 0.28)',
                }}
              >
                <img
                  src={avatarSrc}
                  alt="Preview Avatar"
                  style={{
                    width: 58,
                    height: 58,
                    borderRadius: 12,
                    objectFit: 'cover',
                    border: '2px solid #e11d48',
                    boxShadow: '0 0 18px rgba(225, 29, 72, 0.35)',
                    flexShrink: 0,
                  }}
                />
                <div className="col" style={{ gap: 3, minWidth: 0 }}>
                  <div className="row" style={{ gap: 7 }}>
                    <strong style={{ fontSize: 15, color: '#ffffff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {displayNick}
                    </strong>
                    <span className="pill mono" style={{ fontSize: 10 }}>{country}</span>
                  </div>
                  <span className="mono" style={{ fontSize: 11.5, color: '#fda4af' }}>
                    @{displayHandle}
                  </span>
                  <span className="muted" style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {bio.trim() || 'Pronto para desafiar no arcade!'}
                  </span>
                </div>
              </div>

              {/* Crisp 4x2 HD Avatar Picker Grid */}
              <div className="col" style={{ gap: 7 }}>
                <div className="between">
                  <label className="muted" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.04em' }}>
                    ESCOLHA SEU AVATAR
                  </label>
                  <span className="muted mono" style={{ fontSize: 10.5 }}>Ícones de Perfil</span>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, 1fr)',
                    gap: 8,
                  }}
                >
                  {AVATAR_OPTIONS.map((src, idx) => {
                    const selected = avatarSrc === src;
                    return (
                      <button
                        key={src}
                        type="button"
                        onClick={() => setAvatarSrc(src)}
                        style={{
                          position: 'relative',
                          padding: 3,
                          borderRadius: 10,
                          border: selected ? '2px solid #e11d48' : '2px solid #1e222e',
                          background: selected ? 'rgba(225, 29, 72, 0.16)' : '#0c0e14',
                          boxShadow: selected ? '0 0 14px rgba(225, 29, 72, 0.35)' : 'none',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <img
                          src={src}
                          alt={`Fighter ${idx + 1}`}
                          style={{
                            width: '100%',
                            aspectRatio: '1 / 1',
                            borderRadius: 7,
                            objectFit: 'cover',
                            display: 'block',
                          }}
                        />
                        {selected && (
                          <span
                            style={{
                              position: 'absolute',
                              bottom: 5,
                              right: 5,
                              width: 18,
                              height: 18,
                              borderRadius: '50%',
                              background: '#e11d48',
                              color: '#fff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              boxShadow: '0 2px 6px rgba(0,0,0,0.6)',
                            }}
                          >
                            <Check size={11} strokeWidth={3} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Clean Form Fields (NO Personagem Principal) */}
              <div className="grid-2" style={{ gap: 10 }}>
                {mode === 'register' && (
                  <div className="col" style={{ gap: 4 }}>
                    <label className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>@Usuário único</label>
                    <div style={{ position: 'relative' }}>
                      <AtSign size={13} color="#64748b" style={{ position: 'absolute', left: 10, top: 10 }} />
                      <input
                        className="input mono"
                        style={{ width: '100%', paddingLeft: 30 }}
                        placeholder="ex: ryu_br"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                )}
                <div className="col" style={{ gap: 4 }}>
                  <label className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>Nome de Exibição</label>
                  <div style={{ position: 'relative' }}>
                    <User size={13} color="#64748b" style={{ position: 'absolute', left: 10, top: 10 }} />
                    <input
                      className="input"
                      style={{ width: '100%', paddingLeft: 30 }}
                      placeholder="ex: BR_Ryu"
                      value={nickname}
                      onChange={(e) => setNickname(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="col" style={{ gap: 4 }}>
                  <label className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>Região</label>
                  <div style={{ position: 'relative' }}>
                    <Globe size={13} color="#64748b" style={{ position: 'absolute', left: 10, top: 10, pointerEvents: 'none' }} />
                    <select
                      className="select"
                      style={{ width: '100%', paddingLeft: 30 }}
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                    >
                      <option value="BR">BR — Brasil</option>
                      <option value="US">US — Estados Unidos</option>
                      <option value="JP">JP — Japão</option>
                      <option value="AR">AR — Argentina</option>
                      <option value="PT">PT — Portugal</option>
                      <option value="EU">EU — Europa</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="col" style={{ gap: 4 }}>
                <label className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>Bio / Status</label>
                <div style={{ position: 'relative' }}>
                  <Sparkles size={13} color="#64748b" style={{ position: 'absolute', left: 10, top: 10 }} />
                  <input
                    className="input"
                    style={{ width: '100%', paddingLeft: 30 }}
                    placeholder="ex: Aceito FT5 no 3rd Strike!"
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                  />
                </div>
              </div>

              {mode === 'register' && (
                <div className="grid-2" style={{ gap: 10 }}>
                  <div className="col" style={{ gap: 4 }}>
                    <label className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>
                      {cloudEnabled ? 'E-mail' : 'E-mail (opcional)'}
                    </label>
                    <div style={{ position: 'relative' }}>
                      <Mail size={13} color="#64748b" style={{ position: 'absolute', left: 10, top: 10 }} />
                      <input
                        className="input"
                        style={{ width: '100%', paddingLeft: 30 }}
                        type="email"
                        placeholder="voce@email.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required={cloudEnabled}
                      />
                    </div>
                  </div>
                  <div className="col" style={{ gap: 4 }}>
                    <label className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>Senha</label>
                    <div style={{ position: 'relative' }}>
                      <Lock size={13} color="#64748b" style={{ position: 'absolute', left: 10, top: 10 }} />
                      <input
                        className="input"
                        style={{ width: '100%', paddingLeft: 30 }}
                        type="password"
                        placeholder={cloudEnabled ? 'Mínimo 6 caracteres' : 'Mínimo 4 caracteres'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                </div>
              )}

              <button
                className="btn btn-primary"
                type="submit"
                disabled={busy}
                style={{
                  padding: '11px 16px',
                  fontSize: 13,
                  fontWeight: 800,
                  letterSpacing: '0.04em',
                  marginTop: 2,
                }}
              >
                {busy
                  ? 'Salvando...'
                  : mode === 'register'
                    ? 'CRIAR MINHA CONTA'
                    : 'SALVAR ALTERAÇÕES'}
              </button>
              {mode === 'register' && onOpenLegal && (
                <p style={{ margin: '4px 0 0', fontSize: 11.5, color: '#64748b', textAlign: 'center', lineHeight: 1.5 }}>
                  Ao criar uma conta, você concorda com os{' '}
                  <button
                    type="button"
                    onClick={() => onOpenLegal('terms')}
                    style={{ background: 'none', border: 'none', padding: 0, color: '#cbd5e1', textDecoration: 'underline', cursor: 'pointer', fontSize: 11.5 }}
                  >
                    Termos de Uso
                  </button>{' '}
                  e a{' '}
                  <button
                    type="button"
                    onClick={() => onOpenLegal('privacy')}
                    style={{ background: 'none', border: 'none', padding: 0, color: '#cbd5e1', textDecoration: 'underline', cursor: 'pointer', fontSize: 11.5 }}
                  >
                    Política de Privacidade (LGPD)
                  </button>
                  .
                </p>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
