// Баннер-подсказка поворота телефона в горизонтальную ориентацию (landscape).

import type { I18nDictionary } from '@geo/content';
import { useEffect, useState } from 'react';

export interface RotateHintProps {
  dict: I18nDictionary;
}

function isPortraitViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth;
}

export function RotateHint({ dict }: RotateHintProps) {
  const [isPortrait, setIsPortrait] = useState<boolean>(isPortraitViewport);

  useEffect(() => {
    function handleResize(): void {
      setIsPortrait(isPortraitViewport());
    }

    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  if (!isPortrait) {
    return null;
  }

  return (
    <div
      data-testid="rotate-hint"
      className="rotate-hint-banner"
      role="status"
      aria-live="polite"
    >
      <div>
        <span className="rotate-hint-title">{dict.rotateHint.title}:</span>
        <span>{dict.rotateHint.message}</span>
      </div>
    </div>
  );
}
