/**
 * Футер мастера импорта: действия шага и честный счётчик разобранного.
 *
 * Вынесен из `BookImportSession`: там он занимал половину файла, а порог
 * размера (`lint:size`) не резиновый. Логики здесь нет — только подписи и
 * доступность кнопок, поэтому и проверять нечего.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import type { BookImportStep, ImportChannel } from '../../../types/bookImport';
import { windowsProgressLabel } from '../../../utils/bookImport/labels';

interface SessionFooterProps {
  step: BookImportStep;
  channel: ImportChannel;
  running: boolean;
  parsing: boolean;
  hasFile: boolean;
  rightsConfirmed: boolean;
  chapterCount: number;
  resultsCount: number;
  windowsCount: number;
  /** Метаданные есть — «К результату» ведёт на заполненный шаг. */
  metaReady: boolean;
  /** Название книги заполнено: без него запись не начинается. */
  canCreate: boolean;
  onClose: () => void;
  onParse: () => void;
  onStep: (step: BookImportStep) => void;
  onStart: () => void;
  /** Без ответа «Паспорта книги»: заполнить метаданные руками, сохранив разбор. */
  onFillMeta: () => void;
  onCreate: () => void;
}

export const SessionFooter: React.FC<SessionFooterProps> = ({
  step,
  channel,
  running,
  parsing,
  hasFile,
  rightsConfirmed,
  chapterCount,
  resultsCount,
  windowsCount,
  metaReady,
  canCreate,
  onClose,
  onParse,
  onStep,
  onStart,
  onFillMeta,
  onCreate,
}) => {
  switch (step) {
    case 'file':
      return (
        <>
          <Button
            variant="ghost"
            onClick={onClose}
            className="rounded-xl text-xs text-muted-foreground"
          >
            Отмена
          </Button>
          <Button
            onClick={onParse}
            disabled={!hasFile || !rightsConfirmed || parsing}
            data-testid="book-import-parse"
            className="rounded-xl text-xs"
          >
            {parsing ? 'Разбираем…' : 'Разобрать файл'}
          </Button>
        </>
      );
    case 'chapters':
      return (
        <>
          <Button
            variant="ghost"
            onClick={() => onStep('file')}
            className="rounded-xl text-xs text-muted-foreground"
          >
            Назад
          </Button>
          <Button
            onClick={() => onStep('style')}
            disabled={chapterCount === 0}
            data-testid="book-import-to-style"
            className="rounded-xl text-xs"
          >
            К стилю и контролю
          </Button>
        </>
      );
    case 'style':
      return (
        <>
          <Button
            variant="ghost"
            onClick={() => onStep('chapters')}
            className="rounded-xl text-xs text-muted-foreground"
          >
            Назад
          </Button>
          <Button
            onClick={onStart}
            disabled={chapterCount === 0}
            data-testid="book-import-start"
            className="rounded-xl text-xs"
          >
            {channel === 'heuristic' ? 'Собрать из текста' : 'Запустить анализ'}
          </Button>
        </>
      );
    case 'analysis':
      return (
        <>
          <Button
            variant="ghost"
            onClick={() => onStep('chapters')}
            disabled={running}
            className="rounded-xl text-xs text-muted-foreground"
          >
            К главам
          </Button>
          <span className="font-mono text-2xs text-muted-foreground" data-testid="book-import-progress">
            {windowsProgressLabel(resultsCount, Math.max(windowsCount, resultsCount))}
          </span>
          {/* «К результату» по-прежнему требует ответа аналитика, но это не
              тупик: если ответа нет, метаданные можно ввести вручную. Разбор
              наборов при этом остаётся на месте — сброс не нужен. */}
          {!metaReady && (
            <Button
              variant="outline"
              onClick={onFillMeta}
              disabled={running || chapterCount === 0}
              data-testid="book-import-fill-meta"
              className="rounded-xl text-xs"
            >
              Заполнить метаданные вручную
            </Button>
          )}
          <Button
            onClick={() => onStep('review')}
            disabled={!metaReady}
            data-testid="book-import-to-review"
            className="rounded-xl text-xs"
          >
            К результату
          </Button>
        </>
      );
    case 'review':
      return (
        <>
          <Button
            variant="ghost"
            onClick={() => onStep('chapters')}
            className="rounded-xl text-xs text-muted-foreground"
          >
            Назад
          </Button>
          <Button
            onClick={onCreate}
            disabled={!canCreate}
            data-testid="book-import-create"
            className="rounded-xl text-xs"
          >
            Создать книгу
          </Button>
        </>
      );
    default:
      return (
        <Button
          variant="outline"
          onClick={onClose}
          className="rounded-xl text-xs"
        >
          Закрыть
        </Button>
      );
  }
};
