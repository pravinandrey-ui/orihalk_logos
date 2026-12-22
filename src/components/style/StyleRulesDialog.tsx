import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Palette, Sparkles } from 'lucide-react';
import { ModalShell } from '../ui/modal-shell';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { cn } from '@/lib/utils';
import { useBookStore } from '../../stores/useBookStore';
import {
  actualStyleFeedback,
  markFeedbackPromoted,
} from '../../stores/chapterStyleFeedback';
import type { Book, BookStyleConfig, Chapter } from '../../types/book';
import {
  STYLE_AVOID_MAX,
  STYLE_RULES_MAX,
  STYLE_RULE_MAX,
  type ChapterStyleFeedback,
} from '../../types/styleFeedback';
import {
  hasStyleRule,
  mergeStyleRules,
  normalizeStyleRule,
  styleRuleKey,
} from '../../utils/styleRules';
import { canonicalizeGenres } from '../../data/genreAliases';
import {
  buildStyleSecretaryChatTask,
  deterministicStyleCandidates,
  runStyleSecretary,
  type MetaChatTask,
  type StyleSecretaryResult,
} from '../../agents/runner';
import { launchMetaChannel } from '../../utils/launchChannel';
import { MetaChatDialog } from '../workspace/MetaChatDialog';
import { reportError } from '../../utils/errorReporter';
import { showError, showSuccess } from '../../utils/toast';

interface StyleRulesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: Book;
  chapter: Chapter;
  /**
   * Формулировка пункта, с карточки которого открыли диалог: она отмечена, а
   * модель не вызывается. Так «В стиль книги» требует текста правила, а не
   * копирует цитату фрагмента.
   */
  seedText?: string;
}

/** Пункт-кандидат: текст редактируется до сохранения, галочка — что берём. */
interface Candidate {
  id: string;
  text: string;
  checked: boolean;
  /** Откуда пришло: «из 2 меток», «из заметки». */
  source: string;
}

function toCandidates(
  texts: string[],
  source: string,
  existing: string[] | undefined,
  max: number
): Candidate[] {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const text of texts) {
    const rule = normalizeStyleRule(text);
    if (!rule) continue;
    const key = styleRuleKey(rule);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: key,
      text: rule,
      // Дубль уже в стиле: показываем, но по умолчанию снимаем галочку.
      checked: !hasStyleRule(existing || [], rule),
      source,
    });
    if (out.length >= max) break;
  }
  return out;
}

/**
 * «Стилевые правила» — единственный путь из примеров главы в стиль книги.
 *
 * Верхний блок обобщает метки в правила, нижний — в «избегать»; каждый пункт
 * можно поправить перед сохранением.
 *
 * **Запрос к модели — только по кнопке «Обобщить».** При открытии диалог
 * показывает детерминированный вариант (формулировки из заметок и «почему» у
 * плохих меток дословно) со статусом «без обобщения» и причиной в подсказке.
 * Тупика нет: записать в книгу можно всегда, даже без ключа.
 */
export const StyleRulesDialog: React.FC<StyleRulesDialogProps> = ({
  open,
  onOpenChange,
  book,
  chapter,
  seedText,
}) => {
  const updateBookStyle = useBookStore(state => state.updateBookStyle);
  const updateChapterStyleFeedback = useBookStore(state => state.updateChapterStyleFeedback);

  const [feedback, setFeedback] = useState<ChapterStyleFeedback>({ marks: [], notes: [] });
  const [rules, setRules] = useState<Candidate[]>([]);
  const [avoid, setAvoid] = useState<Candidate[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'manual'>('manual');
  const [reason, setReason] = useState<string | null>(null);
  /**
   * Задача чата: при внешнем канале обобщение идёт в чат, а не в API. Промпт и
   * разбор собирает `buildStyleSecretaryChatTask` — тот же текст, что у API.
   */
  const [chatTask, setChatTask] = useState<MetaChatTask<StyleSecretaryResult> | null>(null);

  const badMarks = feedback.marks.filter(mark => mark.verdict === 'bad');

  /**
   * Снимок существующих правил на момент открытия/смены главы/пункта.
   *
   * Раньше он брался из `book.styleConfig` на каждом рендере, а объект `book`
   * новый на каждое автосохранение текста: эффект перезапускался и затирал
   * правки, которые автор уже сделал в диалоге. Снимок — ref, а не state: он
   * нужен функции, которую тот же эффект вызывает сразу же (setState пришёл бы
   * с опозданием на рендер).
   */
  const existingRef = useRef<{ rules?: string[]; avoid?: string[] }>({});
  // Замечания читаются в момент открытия/смены главы; обновление `styleFeedback`
  // после записи правил не должно перезапускать эффект и затирать правки автора.
  const chapterStyleFeedbackRef = useRef(chapter.styleFeedback);
  chapterStyleFeedbackRef.current = chapter.styleFeedback;

  /**
   * Детерминированный набор: заметки дословно и «почему» у плохих меток.
   * Набор берётся **аргументом**: состояние `feedback` в момент открытия ещё
   * старое, и фолбэк иначе показывал бы пустые списки.
   */
  const fillFromFeedback = useCallback(
    (source: ChapterStyleFeedback, message: string, onlyText?: string) => {
      const deterministic = deterministicStyleCandidates(source);
      const bad = source.marks.filter(mark => mark.verdict === 'bad');
      const fromNote =
        source.notes.length > 0 ? `из ${source.notes.length} заметки` : 'из заметки';
      const fromMark = bad.length > 0 ? `из ${bad.length} меток` : 'из метки главы';
      const onlyKey = onlyText ? styleRuleKey(normalizeStyleRule(onlyText)) : '';

      const pick = (texts: string[], from: string, existing: string[] | undefined, max: number) => {
        const candidates = toCandidates(texts, from, existing, max);
        // С карточки открыли конкретный пункт: отмечаем только его, остальное —
        // на выбор автору.
        if (!onlyKey) return candidates;
        return candidates.map(candidate => ({ ...candidate, checked: candidate.id === onlyKey }));
      };

      setRules(pick(deterministic.rules, fromNote, existingRef.current.rules, STYLE_RULES_MAX));
      setAvoid(pick(deterministic.avoid, fromMark, existingRef.current.avoid, STYLE_AVOID_MAX));
      setStatus('manual');
      setReason(message);
    },
    []
  );

  /** Общий шов применения: и API, и чат кладут правила в одни кандидаты. */
  const applySecretaryResult = useCallback(
    (source: ChapterStyleFeedback, result: StyleSecretaryResult) => {
      if (result.rules.length === 0 && result.avoid.length === 0) {
        fillFromFeedback(
          source,
          'Модель не нашла обобщения — берём формулировки из заметок дословно.'
        );
        return;
      }
      const fromMarks = `из ${source.marks.length} меток`;
      const fromNotes = `из ${source.notes.length} заметки`;
      setRules(toCandidates(result.rules, fromNotes, existingRef.current.rules, STYLE_RULES_MAX));
      setAvoid(toCandidates(result.avoid, fromMarks, existingRef.current.avoid, STYLE_AVOID_MAX));
      setStatus('ready');
    },
    [fillFromFeedback]
  );

  const generalize = useCallback(
    async (source: ChapterStyleFeedback) => {
      // В правила идёт только актуальное: применённые и устаревшие замечания
      // уже не про этот текст, и секретарь не должен обобщать потерянные цитаты.
      const sourceChapter: Chapter = { ...chapter, styleFeedback: source };
      // Внешний канал — решение автора: API не вызываем, открываем чат-шаг с тем
      // же промптом и тем же разбором. Канал спрашиваем у шва: сегмент
      // `Пайплайн | API | Чат` сильнее провенанса книги.
      if (launchMetaChannel(book, 'styleSecretary') === 'external') {
        setStatus('manual');
        setReason('Канал «Внешний чат»: обобщение выполняется в чате — нажмите «Обобщить».');
        setChatTask(buildStyleSecretaryChatTask(book, sourceChapter));
        return;
      }
      setStatus('loading');
      setReason(null);
      try {
        const result: StyleSecretaryResult = await runStyleSecretary(book, sourceChapter);
        applySecretaryResult(source, result);
      } catch (error) {
        // Инлайн-плашка в диалоге — единственный след сбоя (тост молчит).
        const appError = reportError(error, 'styleSecretary', { silent: true });
        fillFromFeedback(source, appError.userMessage);
      }
    },
    [book, chapter, fillFromFeedback, applySecretaryResult]
  );

  /**
   * Первый шаг после раскрытия — **без запроса к модели**: детерминированные
   * кандидаты из заметок и «почему» у плохих меток видны сразу, а обобщение
   * уходит в API только по кнопке «Обобщить».
   *
   * Раньше диалог вызывал модель сам при открытии: автор открывал правила,
   * закрывал их, и токены уже были потрачены — без единого его решения.
   */
  useEffect(() => {
    if (!open) return;
    // Живая книга читается из стора: объект `book` в зависимостях эффекта —
    // это перезапуск на каждое автосохранение (и затирание правок автора).
    const live = useBookStore.getState().currentBook;
    existingRef.current = {
      rules: live?.styleConfig?.styleRules,
      avoid: live?.styleConfig?.styleAvoid,
    };
    const source = actualStyleFeedback(chapterStyleFeedbackRef.current);
    setFeedback(source);
    if (seedText) {
      fillFromFeedback(
        source,
        'Формулировки взяты дословно — поправьте их перед записью в книгу.',
        seedText
      );
      return;
    }
    // Внешний канал: детерминированные кандидаты, а обобщение запускает кнопка
    // (она откроет чат-шаг тем же промптом).
    fillFromFeedback(
      source,
      live && launchMetaChannel(live, 'styleSecretary') === 'external'
        ? 'Канал «Внешний чат»: формулировки взяты дословно. Обобщение — по кнопке, в чате.'
        : 'Формулировки взяты дословно. Обобщение — по кнопке: запрос уйдёт в модель и потратит токены.'
    );
    // `chapter.styleFeedback` в зависимостях нет намеренно: эффект перечитывает
    // замечания только при открытии и смене главы/пункта, а после записи правил
    // секретарь обновляет `styleFeedback` (метка «в стиле книги») — зависимость
    // от него перезапустила бы эффект и затёрла поля, которые автор уже
    // поправил. Актуальное значение читается через ref в момент срабатывания.
  }, [open, chapter.id, seedText, fillFromFeedback]);

  const selectedCount = rules.filter(c => c.checked).length + avoid.filter(c => c.checked).length;

  const toggle = (kind: 'rules' | 'avoid', id: string) => {
    const setter = kind === 'rules' ? setRules : setAvoid;
    setter(list =>
      list.map(candidate =>
        candidate.id === id ? { ...candidate, checked: !candidate.checked } : candidate
      )
    );
  };

  const edit = (kind: 'rules' | 'avoid', id: string, text: string) => {
    const setter = kind === 'rules' ? setRules : setAvoid;
    setter(list =>
      list.map(candidate => (candidate.id === id ? { ...candidate, text } : candidate))
    );
  };

  const apply = () => {
    const pickedRules = rules.filter(c => c.checked).map(c => c.text);
    const pickedAvoid = avoid.filter(c => c.checked).map(c => c.text);
    if (pickedRules.length === 0 && pickedAvoid.length === 0) {
      showError('Нечего добавлять: отметьте хотя бы один пункт.');
      return;
    }

    // Книга без стилевого профиля: собираем минимальный конфиг из жанра книги —
    // иначе правила некуда записать (`updateBookStyle` — единственный путь).
    //
    // Конфиг читается **живым**: пока диалог был открыт, правила могли пополниться
    // из другого входа, и запись снимком стёрла бы их.
    const live = useBookStore.getState().currentBook;
    if (!live) return;
    const base: BookStyleConfig = live.styleConfig ?? {
      selectedGenres: canonicalizeGenres(live.genre ? live.genre.split(/[,;/]+/) : []),
      selectedAuthors: [],
    };

    updateBookStyle({
      ...base,
      styleRules: mergeStyleRules(base.styleRules || [], pickedRules, STYLE_RULES_MAX),
      styleAvoid: mergeStyleRules(base.styleAvoid || [], pickedAvoid, STYLE_AVOID_MAX),
    });

    // Провенанс «перенесено»: пункты, чья формулировка стала правилом.
    const usedKeys = new Set([...pickedRules, ...pickedAvoid].map(styleRuleKey));
    const promotedIds = [
      ...feedback.notes.filter(note => usedKeys.has(styleRuleKey(note.text))).map(note => note.id),
      ...badMarks
        .filter(mark => mark.note && usedKeys.has(styleRuleKey(mark.note)))
        .map(mark => mark.id),
    ];
    if (promotedIds.length > 0) {
      updateChapterStyleFeedback(chapter.id, current => markFeedbackPromoted(current, promotedIds));
    }

    showSuccess(
      pickedRules.length + pickedAvoid.length === 1
        ? 'Пункт добавлен в стиль книги'
        : `В стиль книги добавлено: ${pickedRules.length + pickedAvoid.length}`
    );
    onOpenChange(false);
  };

  const renderList = (kind: 'rules' | 'avoid', list: Candidate[], emptyText: string) => {
    if (list.length === 0) {
      return (
      <p className="rounded-2xl bg-zinc-50 p-3 text-center text-2xs text-muted-foreground dark:bg-zinc-800/40">
          {emptyText}
        </p>
      );
    }
    return (
      <div className="space-y-1.5">
        {list.map(candidate => {
          const duplicate = hasStyleRule(
            (kind === 'rules' ? book.styleConfig?.styleRules : book.styleConfig?.styleAvoid) || [],
            candidate.text
          );
          return (
            <div
              key={candidate.id}
              className={cn(
                'rounded-2xl border p-2.5 transition-colors',
                candidate.checked
                  ? 'border-zinc-200/80 bg-white dark:border-zinc-700 dark:bg-zinc-900/60'
                  : 'border-dashed border-zinc-200 bg-zinc-50/60 dark:bg-zinc-900/30'
              )}
            >
              <div className="flex items-start gap-2">
                <Checkbox
                  checked={candidate.checked}
                  onCheckedChange={() => toggle(kind, candidate.id)}
                  className="mt-1 shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <input
                    value={candidate.text}
                    maxLength={STYLE_RULE_MAX}
                    onChange={event => edit(kind, candidate.id, event.target.value)}
                    className="w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-xs leading-relaxed text-zinc-800 outline-none hover:border-zinc-200 focus:border-primary/40 dark:text-zinc-100 dark:hover:border-zinc-700"
                  />
                  <div className="flex flex-wrap items-center gap-1.5 px-1">
                    <span className="text-2xs text-muted-foreground">{candidate.source}</span>
                    {duplicate ? (
                      <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-2xs font-semibold text-muted-foreground dark:bg-zinc-800 dark:text-zinc-400">
                        уже в стиле
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <>
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      testId="style-rules-dialog"
      icon={<Palette className="h-5 w-5" />}
      title="Стилевые правила"
      description="Отметьте формулировки, которые попадут в стиль книги"
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} className="rounded-xl text-xs">
            Отмена
          </Button>
          <Button
            onClick={apply}
            disabled={selectedCount === 0 || status === 'loading'}
            className="gap-2 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90"
          >
            <Sparkles className="h-4 w-4" />
            Добавить в стиль книги ({selectedCount})
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={cn(
              'rounded-full px-2 py-1 text-2xs font-semibold',
              status === 'ready'
                ? 'bg-success/10 text-success'
                : status === 'loading'
                  ? 'bg-primary/10 text-primary'
                  : 'bg-warning/10 text-warning'
            )}
          >
            {status === 'ready'
              ? 'обобщено моделью'
              : status === 'loading'
                ? 'обобщаем…'
                : 'без обобщения'}
          </span>
          {/* Единственный путь к модели из этого диалога: запрос уходит по
              нажатию, а не при открытии. Прервать его можно плашкой «Генерация
              ИИ» — она теперь видна и над модалом. */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => void generalize(feedback)}
            disabled={status === 'loading'}
            data-testid="style-rules-generalize"
            title={reason || 'Обобщить метки и заметки в операторы стиля'}
            className="h-8 gap-1.5 rounded-xl border-zinc-200 text-2xs dark:border-zinc-800"
          >
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            {status === 'ready' ? 'Обобщить снова' : 'Обобщить'}
          </Button>
        </div>

        {reason && status !== 'ready' ? (
          <div className="flex items-start gap-1.5 rounded-2xl border border-warning/25 bg-warning/10 p-2.5 text-2xs leading-relaxed text-warning dark:border-warning/30">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{reason}</span>
          </div>
        ) : null}

        <section className="space-y-2">
          <h3 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Предлагаем обобщить
          </h3>
          {renderList(
            'rules',
            rules,
            'Обобщать нечего: добавьте заметку к стилю или отметьте фрагмент «Плохо».'
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Избегать в этой книге
          </h3>
          {renderList('avoid', avoid, 'Штампов не нашлось — это нормально.')}
        </section>
      </div>
    </ModalShell>

    {/* Чат-шаг обобщения: промпт и разбор — те же, что у API-ветки. */}
    {chatTask && (
      <MetaChatDialog
        open
        onClose={() => setChatTask(null)}
        task={chatTask}
        testId="style-rules-chat"
        successMessage="Правила из чата готовы — проверьте пункты"
        onApply={result => applySecretaryResult(feedback, result)}
      />
    )}
    </>
  );
};
