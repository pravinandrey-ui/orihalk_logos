import React from 'react';
import { cn } from '@/lib/utils';
import { CHOSEN_MARK, CHOSEN_MARK_TURNS } from '../brand/chosenMark';
import { OrichalcLogosLogo } from '../brand/OrichalcLogosLogo';

/**
 * Знак бренда — единственная точка правды по логотипу в разметке.
 *
 * Выбор сделан (`components/brand/chosenMark.ts`), поэтому компонент больше не
 * читает хранилище: ни варианта, ни скорости. Раньше здесь жили
 * `useLogoVariant`/`useLogoMotion` и подписка `useSyncExternalStore` — 64
 * варианта, из которых использовался один; подсистема выбора ушла, знак остался
 * данными.
 *
 * Рисунок живёт в коде (`components/brand/markGeometry.ts`), поэтому `<img>` и
 * растровых ассетов здесь нет: знак — inline SVG, «О» вращается, «Л» стоит.
 * Ассеты `src/assets/logo.svg` и `public/favicon.svg` остались **снимками** для
 * OG-превью, PWA и старой вкладки — в разметке они не участвуют, поэтому тема
 * перекрашивает знак сама (CSS-переменные `--logo-*`).
 *
 * `motion="never"` — статичная поза (снимок, диалог): вращение остаётся
 * свойством знака в шапке и на заставке.
 */
export type BrandMarkSize = 'sm' | 'lg';

/** `auto` — вращение знака, `never` — статичная поза. */
export type BrandMarkMotion = 'auto' | 'never';

const SIZES: Record<BrandMarkSize, { box: string }> = {
  /** Шапка: 36×36 слева от названия. */
  sm: { box: 'h-9 w-9' },
  /** Заставка: 56×56 над названием и теглайном. */
  lg: { box: 'h-14 w-14' },
};

/**
 * Реэкспорт: для читателя знак доступен из этого же файла. Кладём компонент в
 * `components/brand/`, потому что его рисует и снимок для вкладки, а
 * `serialize → BrandMark → serialize` был бы циклом импортов.
 */
export { OrichalcLogosLogo } from '../brand/OrichalcLogosLogo';

export const BrandMark: React.FC<{
  size?: BrandMarkSize;
  motion?: BrandMarkMotion;
  className?: string;
}> = ({ size = 'sm', motion = 'auto', className }) => {
  const scale = SIZES[size];

  return (
    <span
      data-testid="brand-mark"
      data-logo-variant={CHOSEN_MARK.id}
      aria-hidden
      className={cn(
        'brand-mark flex shrink-0 items-center justify-center transition-transform',
        scale.box,
        className
      )}
    >
      <OrichalcLogosLogo
        spec={CHOSEN_MARK}
        motion={motion}
        turns={CHOSEN_MARK_TURNS}
        className="h-[76%] w-[76%]"
      />
    </span>
  );
};
