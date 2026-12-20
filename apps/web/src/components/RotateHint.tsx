// Баннер-подсказка поворота телефона в горизонтальную ориентацию (landscape).
// Только для телефонов: у планшетов и раскладных устройств короткая сторона ≥ 600 CSS px,
// и в портрете карта мира достаточно широкая, чтобы играть без поворота (D32).

import type { I18nDictionary } from '@geo/content';
import { useEffect, useState } from 'react';

export interface RotateHintProps {
  dict: I18nDictionary;
}

// Граница «телефон / планшет» по короткой стороне (как compact width в Material Design)
export const PHONE_MAX_SHORT_SIDE_PX = 600;

export function isPortraitPhoneViewport(width: number, height: number): boolean {
  return height > width && Math.min(width, height) < PHONE_MAX_SHORT_SIDE_PX;
}

function readIsPortraitPhone(): boolean {
  if (typeof window === 'undefined') return false;
  return isPortraitPhoneViewport(window.innerWidth, window.innerHeight);
}

export function RotateHint({ dict }: RotateHintProps) {
  const [isPortrait, setIsPortrait] = useState<boolean>(readIsPortraitPhone);

  useEffect(() => {
    function handleResize(): void {
      setIsPortrait(readIsPortraitPhone());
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
