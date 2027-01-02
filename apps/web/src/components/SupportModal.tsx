import React, { useEffect } from 'react';
import { X } from 'lucide-react';

const SUPPORT_TIERS = [
  {
    id: 'tier-1',
    title: 'Ficha de Fliperama',
    price: 'R$ 1',
    description: 'Um apoio simbólico que ajuda a manter o projeto vivo e gratuito.',
    url: 'https://mpago.la/1DBbHbg',
    variant: 'default' as const,
  },
  {
    id: 'tier-5',
    title: 'Apoio Voluntário',
    price: 'R$ 5',
    badge: 'Mais escolhido',
    description: 'Ajuda nos custos de hospedagem, banco e evolução do netcode.',
    url: 'https://mpago.la/17J3W9T',
    variant: 'featured' as const,
  },
  {
    id: 'tier-25',
    title: 'Patrono do Fliperama',
    price: 'R$ 25',
    description: 'Apoio máximo para acelerar novos recursos e preservação arcade.',
    url: 'https://mpago.la/2wGQHmf',
    variant: 'gold' as const,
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
        className="sup-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Apoiar o NEOARCADE"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sup-head">
          <div>
            <h3>Apoie o NEOARCADE</h3>
            <p>100% gratuito, open-source e sem anúncios. Ajude a manter os servidores e o desenvolvimento ativo.</p>
          </div>
          <button type="button" className="sup-close" onClick={onClose} aria-label="Fechar">
            <X size={16} />
          </button>
        </div>

        <div className="sup-cols">
          {SUPPORT_TIERS.map((tier) => (
            <div key={tier.id} className={`sup-col sup-col-${tier.variant}`}>
              {tier.badge && <span className="sup-tag">{tier.badge}</span>}
              <div className="sup-tier-name">{tier.title}</div>
              <div className="sup-price-row">
                <strong>{tier.price}</strong>
                <span>/mês</span>
              </div>
              <p className="sup-desc">{tier.description}</p>
              <a
                href={tier.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`sup-btn sup-btn-${tier.variant}`}
              >
                Apoiar
              </a>
            </div>
          ))}
        </div>

        <div className="sup-foot">
          <span>Checkout seguro via Mercado Pago • Cancele quando quiser</span>
          <span>Apoio 100% voluntário — nenhum recurso é bloqueado</span>
        </div>
      </div>
    </div>
  );
};
