import { useCallback, useEffect, useRef, useState } from 'react';
import type { Book } from '../../../types/book';
import type { BriefIdeaPromptContext } from '../../../utils/externalPrompt';
import { runIdeaDeveloper, runBriefGriller } from '../../../agents/runner';
import type { CreativeBrief } from '../../../types/creativeBrief';
import type { BriefDoctorGap } from '../../../utils/briefDoctor';
import { reportError } from '../../../utils/errorReporter';
import { errorMessage } from '../../../utils/jsonValue';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { sessionOrDefaultChannel } from '../../../utils/launchChannel';
import type { BriefSource } from './BriefSourcePanel';

interface UseBriefDeveloperArgs {
  /** Мастер открыт: при открытии выбираем режим по наличию ключа. */
  open: boolean;
  /** Контекст замысла — тот же, что у промпта внешнего чата. */
  context: BriefIdeaPromptContext;
  /** Книга-заготовка: из неё агент читает настройки и жанр. */
  book: Book;
  /** У основного провайдера есть ключ (или выбрана локальная модель). */
  hasKey: boolean;
  /** Куда положить ответ модели — общее поле ответа на шаге «Запуск». */
  onText: (text: string) => void;
}

interface BriefDeveloper {
  source: BriefSource;
  setSource: (source: BriefSource) => void;
  loading: boolean;
  error: string | null;
  /** Запустить проработку замысла через API. */
  develop: () => void;
}

/**
 * Состояние блока «Проработка замысла» на шаге «Запуск».
 *
 * Живёт отдельно от `SetupWizard` по двум причинам: файл мастера уже в бюджете
 * `lint:size`, а логика «режим по умолчанию → запрос к «Проработчику замысла» →
 * инлайн-ошибка» проверяется и читается целиком, без прокрутки разметки.
 *
 * Режим по умолчанию: API, если у основного провайдера есть ключ, иначе внешний
 * чат — он работает всегда. Ошибка не глушится: `reportError` пишет её в журнал,
 * а текст показывается инлайном в блоке.
 */
export function useBriefDeveloper({
  open,
  context,
  book,
  hasKey,
  onText,
}: UseBriefDeveloperArgs): BriefDeveloper {
  const [source, setSource] = useState<BriefSource>('external');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Свежие входные данные для стабильного `develop` без пересоздания колбэка.
  const latest = useRef({ context, book, hasKey, onText });
  latest.current = { context, book, hasKey, onText };

  useEffect(() => {
    if (!open) return;
    // Источник проработки замысла — от шва (сессия зоны, иначе «Канал по
    // умолчанию»), а не «догадка по наличию ключа»: просили чат — значит чат.
    const settings = useSettingsStore.getState();
    const wantsApi = sessionOrDefaultChannel() === 'api';
    setSource(
      wantsApi && settings.hasKeyForProvider(settings.settings.defaultProvider) ? 'api' : 'external'
    );
    setError(null);
    setLoading(false);
  }, [open]);

  const develop = useCallback(() => {
    const current = latest.current;
    if (!current.hasKey) {
      setError('Нет ключа провайдера — переключитесь на внешний чат.');
      return;
    }
    setError(null);
    setLoading(true);
    void (async () => {
      try {
        const text = await runIdeaDeveloper(current.book, current.context);
        current.onText(text);
      } catch (e: unknown) {
        reportError(e, 'setup-wizard.idea-developer');
        setError(errorMessage(e, 'Не удалось проработать замысел через API.'));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return { source, setSource, loading, error, develop };
}

interface UseBriefGrillerArgs {
  book: Book;
  brief: CreativeBrief | null;
  gaps: BriefDoctorGap[];
  hasKey: boolean;
}

interface BriefGriller {
  loading: boolean;
  error: string | null;
  /** Запустить grill через API; возвращает вопросы для диалога. */
  grill: () => Promise<BriefDoctorGap[]>;
}

/**
 * Состояние точечного grill Q14c: отдельный хук, чтобы мастер не рос и чтобы
 * ошибка модели не смешивалась с ошибкой «Проработчика замысла».
 */
export function useBriefGriller({
  book,
  brief,
  gaps,
  hasKey,
}: UseBriefGrillerArgs): BriefGriller {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef({ book, brief, gaps, hasKey });
  latest.current = { book, brief, gaps, hasKey };

  const grill = useCallback(async (): Promise<BriefDoctorGap[]> => {
    const current = latest.current;
    if (!current.brief || current.gaps.length === 0) return current.gaps;
    if (!current.hasKey) {
      setError('Нет ключа провайдера — используйте промпт для внешнего чата.');
      return current.gaps;
    }
    setError(null);
    setLoading(true);
    try {
      return await runBriefGriller(current.book, current.brief, current.gaps);
    } catch (e: unknown) {
      reportError(e, 'setup-wizard.brief-griller');
      setError(errorMessage(e, 'Не удалось уточнить вопросы моделью.'));
      return current.gaps;
    } finally {
      setLoading(false);
    }
  }, []);

  return { loading, error, grill };
}
