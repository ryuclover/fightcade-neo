import React, { useEffect } from 'react';
import { ExternalLink, Heart, Server, ShieldCheck, Sparkles, X } from 'lucide-react';

const MONTHLY_SUPPORT_URL = 'https://mpago.la/17J3W9T';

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
        style={{ maxWidth: 480, gap: 16 }}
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
          online direto no navegador em 60 FPS. Se o projeto te diverte, qualquer apoio ajuda a manter a infraestrutura
          e o desenvolvimento ativo.
        </p>

        <div
          style={{
            padding: 16,
            borderRadius: 12,
            background: 'linear-gradient(135deg, rgba(225, 29, 72, 0.1), rgba(56, 189, 248, 0.08))',
            border: '1px solid rgba(244, 63, 94, 0.28)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div className="between">
            <div className="row" style={{ gap: 8 }}>
              <Sparkles size={16} color="#fbbf24" />
              <strong style={{ fontSize: 14, color: '#f8fafc' }}>Apoio Mensal Voluntário</strong>
            </div>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: 999,
                background: 'rgba(56, 189, 248, 0.15)',
                color: '#7dd3fc',
                border: '1px solid rgba(56, 189, 248, 0.3)',
              }}
            >
              Mercado Pago
            </span>
          </div>

          <div className="col" style={{ gap: 6, fontSize: 12.5, color: '#cbd5e1' }}>
            <div className="row" style={{ gap: 8 }}>
              <Server size={13} color="#38bdf8" />
              <span>Ajuda nos custos de hospedagem, banco e evolução do netcode</span>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <ShieldCheck size={13} color="#4ade80" />
              <span>Checkout seguro pelo Mercado Pago • Cancele quando quiser</span>
            </div>
          </div>

          <a
            href={MONTHLY_SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary"
            style={{
              textDecoration: 'none',
              justifyContent: 'center',
              padding: '11px 16px',
              fontSize: 13.5,
              fontWeight: 800,
              gap: 8,
            }}
          >
            <Heart size={15} /> Apoiar via Mercado Pago <ExternalLink size={14} />
          </a>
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
