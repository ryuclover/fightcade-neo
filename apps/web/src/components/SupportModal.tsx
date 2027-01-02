import React, { useEffect } from 'react';
import { Coins, ExternalLink, Heart, Server, ShieldCheck, Sparkles, Trophy, X } from 'lucide-react';

const SUPPORT_TIERS = [
  {
    id: 'tier-1',
    title: 'Ficha de Fliperama',
    price: 'R$ 1/mês',
    description: 'Um apoio simbólico que ajuda a manter o projeto vivo e gratuito.',
    url: 'https://mpago.la/1DBbHbg',
    featured: false,
    icon: 'coins' as const,
  },
  {
    id: 'tier-5',
    title: 'Apoio Voluntário',
    price: 'R$ 5/mês',
    description: 'Ajuda nos custos de hospedagem, banco e evolução contínua do netcode.',
    url: 'https://mpago.la/17J3W9T',
    featured: true,
    icon: 'sparkles' as const,
  },
  {
    id: 'tier-25',
    title: 'Patrono do Fliperama',
    price: 'R$ 25/mês',
    description: 'Apoio máximo para acelerar novos recursos, servidores e preservação arcade.',
    url: 'https://mpago.la/2wGQHmf',
    featured: false,
    icon: 'trophy' as const,
  },
];

interface SupportModalProps {
  onClose: () => void;
}

export const SupportModal: React.FC<SupportModalProps> = ({ onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card col"
        role="dialog"
        aria-modal="true"
        aria-label="Apoiar o projeto NEOARCADE"
        style={{ maxWidth: 520, maxHeight: '88vh', overflowY: 'auto', gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="between">
          <div className="row" style={{ gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: 'rgba(225, 29, 72, 0.14)',
                border: '1px solid rgba(225, 29, 72, 0.35)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Heart size={18} color="#fb7185" fill="#e11d48" />
            </div>
            <div className="col" style={{ gap: 2 }}>
              <strong style={{ fontSize: 16 }}>Apoiar o NEOARCADE</strong>
              <span className="muted" style={{ fontSize: 12 }}>
                Projeto open-source, gratuito e sem anúncios
              </span>
            </div>
          </div>
          <button className="btn btn-sm" onClick={onClose} aria-label="Fechar">
            <X size={15} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: '#cbd5e1' }}>
          O <strong>NEOARCADE</strong> é desenvolvido de forma independente para manter os clássicos de arcade jogáveis
          online direto no navegador em 60 FPS. Se o projeto te diverte, qualquer apoio voluntário ajuda a manter a
          infraestrutura e o desenvolvimento ativo.
        </p>

        <div className="col" style={{ gap: 10 }}>
          {SUPPORT_TIERS.map((tier) => (
            <div
              key={tier.id}
              style={{
                padding: 14,
                borderRadius: 12,
                background: tier.featured
                  ? 'linear-gradient(135deg, rgba(225, 29, 72, 0.12), rgba(56, 189, 248, 0.08))'
                  : 'rgba(255, 255, 255, 0.03)',
                border: tier.featured
                  ? '1px solid rgba(244, 63, 94, 0.38)'
                  : '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div className="between">
                <div className="row" style={{ gap: 8 }}>
                  {tier.icon === 'sparkles' ? (
                    <Sparkles size={16} color="#fbbf24" />
                  ) : tier.icon === 'trophy' ? (
                    <Trophy size={16} color="#f59e0b" />
                  ) : (
                    <Coins size={16} color="#38bdf8" />
                  )}
                  <strong style={{ fontSize: 14, color: '#f8fafc' }}>{tier.title}</strong>
                </div>
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 800,
                    padding: '3px 9px',
                    borderRadius: 999,
                    background: tier.featured ? 'rgba(225, 29, 72, 0.2)' : 'rgba(56, 189, 248, 0.14)',
                    color: tier.featured ? '#fda4af' : '#7dd3fc',
                    border: tier.featured
                      ? '1px solid rgba(244, 63, 94, 0.35)'
                      : '1px solid rgba(56, 189, 248, 0.3)',
                  }}
                >
                  {tier.price}
                </span>
              </div>

              <span style={{ fontSize: 12.5, color: '#94a3b8', lineHeight: 1.5 }}>{tier.description}</span>

              <a
                href={tier.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`btn ${tier.featured ? 'btn-primary' : ''}`}
                style={{
                  textDecoration: 'none',
                  justifyContent: 'center',
                  padding: '9px 14px',
                  fontSize: 13,
                  fontWeight: 700,
                  gap: 8,
                }}
              >
                <Heart size={14} /> Apoiar com {tier.price} via Mercado Pago <ExternalLink size={13} />
              </a>
            </div>
          ))}
        </div>

        <div className="row" style={{ gap: 14, justifyContent: 'center', fontSize: 11.5, color: '#94a3b8', flexWrap: 'wrap' }}>
          <span className="row" style={{ gap: 5 }}>
            <ShieldCheck size={13} color="#4ade80" /> Checkout seguro Mercado Pago
          </span>
          <span className="row" style={{ gap: 5 }}>
            <Server size={13} color="#38bdf8" /> Cancele quando quiser
          </span>
        </div>

        <p
          style={{
            margin: 0,
            fontSize: 11.5,
            lineHeight: 1.5,
            color: '#64748b',
            textAlign: 'center',
          }}
        >
          Apoio 100% voluntário. Todos os recursos do NEOARCADE continuam gratuitos para todos — nenhuma ROM, jogo ou
          funcionalidade do emulador é vendida ou bloqueada.
        </p>
      </div>
    </div>
  );
};
