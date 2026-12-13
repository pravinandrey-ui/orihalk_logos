import React from 'react';
import { Loader2 } from 'lucide-react';
import { BRAND } from '../../utils/brand';
import { BrandMark } from './BrandMark';

/**
 * Загрузочный экран: показывается, пока `initStorage()` читает драйвер
 * (IndexedDB) и, однажды, мигрирует данные под новое имя хранилища.
 *
 * Знак бренда и подписи берутся из `brand.ts`/`BrandMark` — витрина заставки
 * не дублирует литералы названия.
 *
 * Стили нарочно «нейтральные» и работают в обеих темах: `applyBootTheme()`
 * выставляет класс `dark` на <html> до первого рендера, поэтому заставка
 * совпадает с выбранной темой и не мигает светлым. Цвета — семантические токены
 * (`bg-background`/`text-foreground`), так «Глубина» перекрашивает и заставку.
 */
export const BootSplash: React.FC<{ error?: string | null }> = ({ error = null }) => (
  <div
    data-testid="boot-splash"
    className="flex min-h-screen flex-col items-center justify-center gap-5 bg-background font-sans text-foreground"
  >
    <div className="flex flex-col items-center gap-3 animate-in fade-in duration-300">
      <BrandMark size="lg" />
      <div className="text-center">
        <p className="text-sm font-bold tracking-tight text-foreground">
          {BRAND.name}
        </p>
        <p className="mt-1 text-2xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
          {BRAND.tagline}
        </p>
      </div>
    </div>

    {error ? (
      <div className="max-w-sm rounded-2xl border border-danger/25 bg-danger/10 px-4 py-3 text-center text-xs text-danger dark:border-danger/30 dark:bg-danger/15 dark:text-danger">
        <p className="font-semibold">Не удалось загрузить рабочее пространство</p>
        <p className="mt-1 break-words">{error}</p>
        <p className="mt-2 text-2xs text-danger/80 dark:text-danger/80">
          Обновите страницу. Данные в хранилище не изменялись.
        </p>
      </div>
    ) : (
      <div className="flex items-center gap-2 text-2xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
        <span>Открываю библиотеку…</span>
      </div>
    )}
  </div>
);
