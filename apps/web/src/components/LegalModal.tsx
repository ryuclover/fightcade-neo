import React, { useEffect, useState } from 'react';
import { FileText, Scale, ShieldCheck, Code2, X } from 'lucide-react';

export type LegalTab = 'terms' | 'privacy' | 'dmca' | 'licenses';

interface LegalModalProps {
  initialTab?: LegalTab;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({ initialTab = 'terms', onClose }) => {
  const [tab, setTab] = useState<LegalTab>(initialTab);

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
        aria-label="Informações Legais e Licenças — NEOARCADE"
        style={{ maxWidth: 680, maxHeight: '86vh', overflow: 'hidden', gap: 14 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="between">
          <div className="row" style={{ gap: 10 }}>
            <Scale size={18} color="#f43f5e" />
            <div className="col" style={{ gap: 2 }}>
              <strong style={{ fontSize: 16 }}>NEOARCADE — Legal &amp; Transparência</strong>
              <span className="muted" style={{ fontSize: 12 }}>
                Termos de Uso, Privacidade (LGPD), DMCA e Licenças Open Source
              </span>
            </div>
          </div>
          <button className="btn btn-sm" onClick={onClose} aria-label="Fechar">
            <X size={15} />
          </button>
        </div>

        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button
            className={`btn btn-sm ${tab === 'terms' ? 'btn-primary' : ''}`}
            onClick={() => setTab('terms')}
          >
            <FileText size={13} /> Termos de Uso
          </button>
          <button
            className={`btn btn-sm ${tab === 'privacy' ? 'btn-primary' : ''}`}
            onClick={() => setTab('privacy')}
          >
            <ShieldCheck size={13} /> Privacidade (LGPD)
          </button>
          <button
            className={`btn btn-sm ${tab === 'dmca' ? 'btn-primary' : ''}`}
            onClick={() => setTab('dmca')}
          >
            <Scale size={13} /> DMCA / Remoção
          </button>
          <button
            className={`btn btn-sm ${tab === 'licenses' ? 'btn-primary' : ''}`}
            onClick={() => setTab('licenses')}
          >
            <Code2 size={13} /> Open Source
          </button>
        </div>

        <div
          style={{
            overflowY: 'auto',
            padding: '14px 16px',
            borderRadius: 10,
            background: 'rgba(255,255,255,0.025)',
            border: '1px solid var(--border-subtle)',
            fontSize: 13,
            lineHeight: 1.65,
            color: '#cbd5e1',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {tab === 'terms' && (
            <>
              <h4 style={{ margin: 0, color: '#f8fafc', fontSize: 14 }}>1. Natureza da Plataforma</h4>
              <p style={{ margin: 0 }}>
                O <strong>NEOARCADE</strong> é um projeto open-source e <strong>não-comercial</strong> que fornece
                emulação de código aberto em WebAssembly (executada localmente no navegador do usuário) e transporte de
                rede ponto a ponto (WebRTC P2P).
              </p>

              <h4 style={{ margin: 0, color: '#f8fafc', fontSize: 14 }}>2. Ausência de Hospedagem de ROMs ou BIOS</h4>
              <p style={{ margin: 0 }}>
                O NEOARCADE <strong>não hospeda, não armazena em servidor, não indexa links e não distribui</strong>{' '}
                arquivos de ROMs, BIOS ou qualquer obra protegida por direitos autorais. Todo arquivo carregado no
                Cofre Local (<em>IndexedDB / OPFS</em>) permanece exclusivamente no dispositivo do próprio usuário.
              </p>

              <h4 style={{ margin: 0, color: '#f8fafc', fontSize: 14 }}>3. Responsabilidade do Usuário &amp; Transporte P2P</h4>
              <p style={{ margin: 0 }}>
                Ao carregar qualquer arquivo local ou utilizar recursos de sincronização direta ponto a ponto (WebRTC)
                entre participantes de uma sala privada, você declara possuir os direitos legais ou cópia de backup
                legítima desse material. Os servidores de sinalização do NEOARCADE atuam apenas na negociação de
                conexão e nunca recebem, inspecionam ou armazenam arquivos trocados diretamente entre navegadores.
              </p>

              <h4 style={{ margin: 0, color: '#f8fafc', fontSize: 14 }}>4. Uso Não-Comercial e Conduta</h4>
              <p style={{ margin: 0 }}>
                O acesso ao emulador e às partidas é gratuito. É proibido utilizar a plataforma para fins comerciais,
                manipulação de ranking, assédio ou compartilhamento de conteúdo ilícito. Contribuições financeiras
                eventuais são estritamente voluntárias para apoio à infraestrutura e desenvolvimento open-source.
              </p>
            </>
          )}

          {tab === 'privacy' && (
            <>
              <h4 style={{ margin: 0, color: '#f8fafc', fontSize: 14 }}>Política de Privacidade (LGPD — Lei nº 13.709/2018)</h4>
              <p style={{ margin: 0 }}>
                Respeitamos sua privacidade e coletamos apenas o mínimo necessário para o funcionamento de contas,
                ranking e lista de amigos.
              </p>

              <h4 style={{ margin: 0, color: '#f8fafc', fontSize: 14 }}>1. Dados Armazenados</h4>
              <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <li>
                  <strong>Modo Visitante (sem cadastro):</strong> apenas apelido local, mapeamento de controles e
                  arquivos do cofre ficam salvos no seu próprio navegador (<code>localStorage</code> /{' '}
                  <code>IndexedDB</code>).
                </li>
                <li>
                  <strong>Conta verificada (Supabase):</strong> e-mail, nome de usuário, apelido, país, avatar,
                  histórico de pontuação ELO/Glicko-2 e lista de amigos, protegidos por autenticação e Row Level
                  Security (RLS).
                </li>
                <li>
                  <strong>Conexões WebRTC P2P:</strong> durante partidas online, seu endereço IP pode ser visível ao
                  outro jogador conectado diretamente na sala, conforme o funcionamento padrão do protocolo WebRTC.
                </li>
              </ul>

              <h4 style={{ margin: 0, color: '#f8fafc', fontSize: 14 }}>2. Seus Direitos (Art. 18 da LGPD)</h4>
              <p style={{ margin: 0 }}>
                Você pode limpar todos os dados locais a qualquer momento em <strong>Controles → Limpar Cache</strong>.
                Para solicitar exportação ou exclusão definitiva da sua conta na nuvem, abra uma solicitação no
                repositório oficial do projeto no GitHub.
              </p>
            </>
          )}

          {tab === 'dmca' && (
            <>
              <h4 style={{ margin: 0, color: '#f8fafc', fontSize: 14 }}>Aviso de Propriedade Intelectual &amp; DMCA</h4>
              <p style={{ margin: 0 }}>
                Todas as marcas registradas, títulos de jogos, artes e personagens eventualmente exibidos como
                referência de catálogo pertencem exclusivamente aos seus respectivos detentores de direitos autorais. O
                NEOARCADE não possui afiliação, patrocínio ou endosso de Capcom, SNK, Sega, Marvel ou qualquer outra
                publicadora.
              </p>

              <h4 style={{ margin: 0, color: '#f8fafc', fontSize: 14 }}>Política de Remoção Rápida</h4>
              <p style={{ margin: 0 }}>
                Caso você seja detentor de direitos autorais ou representante autorizado e identifique qualquer imagem,
                metadado ou referência que deseje remover da plataforma, entre em contato pelo canal oficial do projeto
                informando o material específico e a comprovação de titularidade. Atenderemos prontamente à remoção.
              </p>
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'rgba(244, 63, 94, 0.08)',
                  border: '1px solid rgba(244, 63, 94, 0.25)',
                  fontSize: 12.5,
                }}
              >
                Canal para solicitações de remoção (DMCA / Direitos Autorais):{' '}
                <a
                  href="https://github.com/ryuclover/fightcade-neo/issues"
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: '#fb7185', fontWeight: 600 }}
                >
                  github.com/ryuclover/fightcade-neo/issues
                </a>
              </div>
            </>
          )}

          {tab === 'licenses' && (
            <>
              <h4 style={{ margin: 0, color: '#f8fafc', fontSize: 14 }}>Créditos e Licenças Open Source</h4>
              <p style={{ margin: 0 }}>
                O NEOARCADE é construído sobre softwares de código aberto mantidos pela comunidade:
              </p>
              <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
                <li>
                  <strong>FinalBurn Neo (FBNeo)</strong> — Core de emulação arcade compilado em WebAssembly. Distribuído
                  sob a <strong>Licença Não-Comercial do FBNeo</strong> (uso estritamente gratuito e sem venda do
                  emulador).
                </li>
                <li>
                  <strong>GGPO (Good Game Peace Out)</strong> — Arquitetura de rollback netcode (Licença MIT).
                </li>
                <li>
                  <strong>libretro / RetroArch API</strong> — Especificação de interface de cores (Licença MIT).
                </li>
                <li>
                  <strong>Trystero</strong> — Sinalização WebRTC P2P descentralizada (Licença MIT).
                </li>
                <li>
                  <strong>React, Vite, Lucide Icons &amp; Supabase JS</strong> — Interface, build e backend (Licenças
                  MIT / ISC).
                </li>
              </ul>
            </>
          )}
        </div>

        <div className="between" style={{ fontSize: 11.5, color: '#64748b' }}>
          <span>NEOARCADE • Plataforma Open-Source e Não-Comercial</span>
          <button className="btn btn-primary btn-sm" onClick={onClose}>
            Entendi
          </button>
        </div>
      </div>
    </div>
  );
};
