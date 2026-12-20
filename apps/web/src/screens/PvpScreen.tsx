// Экран-заглушка режима PvP (PvpScreen).

import type { I18nDictionary } from '@geo/content';

export interface PvpScreenProps {
  dict: I18nDictionary;
  onBackToMenu: () => void;
}

export function PvpScreen({ dict, onBackToMenu }: PvpScreenProps) {
  return (
    <main data-testid="screen-pvp" className="screen-container">
      <header className="section-header">
        <h1 className="section-title">{dict.pvp.title}</h1>
        <button
          type="button"
          data-testid="btn-back-menu"
          className="btn btn-sm"
          onClick={onBackToMenu}
        >
          {dict.pvp.backToMenu}
        </button>
      </header>

      <div className="card" style={{ textAlign: 'center', padding: '32px 20px' }}>
        <p style={{ fontSize: '16px', margin: '0 0 16px' }}>{dict.pvp.comingSoon}</p>
      </div>
    </main>
  );
}
