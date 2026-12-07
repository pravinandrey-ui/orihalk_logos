import React from 'react';
import { cn } from '@/lib/utils';
import type { BookCover } from '../../types/cover';

interface CoverPreviewProps {
  /** `data:`-URI загруженного изображения (или `null`). */
  imageUri: string | null;
  cover: BookCover;
  /** Название книги: текст на обложке по умолчанию берётся отсюда. */
  fallbackTitle: string;
  className?: string;
  /** `data-testid` корня: крупное превью на телефоне — отдельный экземпляр. */
  testId?: string;
}

/**
 * Живое превью обложки: картинка + наложенный текст.
 *
 * Это не скриншот и не картинка, собранная canvas-ом: превью — настоящая
 * вёрстка, поэтому правка шрифта, положения и затемнения видна сразу, без
 * «сохранить и посмотреть». Canvas нужен только там, где CSS-наложения не
 * понимают: EPUB, FB2 и «Скачать PNG» (`utils/coverRender.ts`).
 */
export const CoverPreview: React.FC<CoverPreviewProps> = ({
  imageUri,
  cover,
  fallbackTitle,
  className,
  testId = 'cover-preview',
}) => {
  const title = cover.title?.trim() || fallbackTitle;
  const hasText = Boolean(cover.showText && (title || cover.author || cover.tagline));
  const darkInk = cover.ink === 'dark';

  return (
    <div
      data-testid={testId}
      className={cn(
        'relative aspect-[2/3] w-full overflow-hidden rounded-2xl bg-zinc-900 ring-1 ring-black/10 dark:ring-white/10',
        className
      )}
    >
      {imageUri ? (
        <img
          src={imageUri}
          alt="Обложка книги"
          className="h-full w-full object-cover transition-opacity duration-300"
        />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center">
          <span className="text-2xs font-semibold uppercase tracking-wide text-zinc-500">
            Обложка
          </span>
          <span className="text-2xs leading-relaxed text-zinc-500">
            Загрузите изображение — превью появится здесь
          </span>
        </div>
      )}

      {/* Скрим — не декор: на светлой фотографии без него не читается ни одна
          строка. Направление зависит от того, где стоит текст. */}
      {hasText && cover.scrim && (
        <div
          aria-hidden
          className={cn(
            'absolute inset-x-0 h-3/5',
            cover.position === 'top'
              ? 'top-0 bg-gradient-to-b from-black/80 to-transparent' // design-allow: скрим над обложкой — градиент нужен для читаемости подписи на произвольной фотографии
              : 'bottom-0 bg-gradient-to-t from-black/80 to-transparent', // design-allow: скрим над обложкой — градиент нужен для читаемости подписи на произвольной фотографии
            darkInk && 'from-white/85'
          )}
        />
      )}

      {hasText && (
        <div
          className={cn(
            'absolute inset-x-0 flex flex-col gap-1 px-[8%]',
            cover.position === 'top' ? 'top-[7%]' : 'bottom-[7%]',
            cover.align === 'center' ? 'items-center text-center' : 'items-start text-left',
            darkInk ? 'text-zinc-900' : 'text-zinc-50'
          )}
          style={{
            textShadow: darkInk
              ? '0 1px 2px rgba(250, 250, 249, 0.55)'
              : '0 1px 10px rgba(12, 10, 9, 0.65)',
          }}
        >
          {title && (
            <p className="font-serif text-[clamp(1rem,3.6vw,1.6rem)] font-bold leading-tight">
              {title}
            </p>
          )}
          {cover.author?.trim() && (
            <p className="text-[clamp(0.6rem,2vw,0.8rem)] font-medium uppercase tracking-wide opacity-90">
              {cover.author}
            </p>
          )}
          {cover.tagline?.trim() && (
            <p className="max-w-[92%] text-[clamp(0.6rem,1.9vw,0.8rem)] italic leading-snug opacity-85">
              {cover.tagline}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
