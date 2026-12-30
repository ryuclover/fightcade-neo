import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  public state: State = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Erro inesperado na interface.' };
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#0a0b0f',
            color: '#f1f5f9',
            padding: 24,
          }}
        >
          <div className="card col" style={{ maxWidth: 460, gap: 12, padding: 24 }}>
            <strong style={{ fontSize: 18, color: '#f43f5e' }}>Ops! Ocorreu um erro inesperado</strong>
            <span className="muted mono" style={{ fontSize: 12 }}>
              {this.state.message}
            </span>
            <span className="muted" style={{ fontSize: 12.5 }}>
              Suas ROMs e configurações continuam salvas no navegador.
            </span>
            <button
              className="btn btn-primary"
              onClick={() => window.location.reload()}
            >
              Recarregar Fightcade Neo
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
