import React, { useEffect, useMemo, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { runBriefSeeder } from '../../agents/runner';
import { Button } from '../ui/button';
import { CopyButton } from '../ui/copy-button';
import { Textarea } from '../ui/textarea';
import { cn } from '@/lib/utils';
import {
  BRIEF_COMPONENT_LABELS,
  buildCreativeBriefContext,
  countRecognizedComponents,
  isBriefComplete,
  parseCreativeBrief,
  unrecognizedBriefTail,
} from '../../types/creativeBrief';
import { BriefSeed, buildBriefSeed } from '../../utils/briefSeed';
import { isBriefStructureCreated } from '../../utils/briefSeedStatus';
import { launchAgentChannel } from '../../utils/launchChannel';
import { CreativeBriefView } from './CreativeBriefView';
import { BriefSeedPanel } from './BriefSeedPanel';
import { BriefFormatHint } from './BriefFormatHint';
import { BriefHealthCard } from './BriefHealthCard';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { Sparkles, Wand2, AlertTriangle, Plus, Pencil, X } from 'lucide-react';

/**
 * Карточка брифа замысла в панели «Контекст». Три состояния:
 * не задан (приглушённый блок) → редактирование (сырой ответ + «Разобрать») →
 * разобран (read-only превью компонентов). После разбора бриф фиксируется:
 * вернуть ввод можно только кнопкой «Изменить».
 *
 * Панель применяет сид прямо из открытой книги — той же кнопкой, что и мастер.
 */
export const CreativeBriefCard: React.FC<{ className?: string }> = ({ className }) => {
  const currentBook = useBookStore(state => state.currentBook);
  const setCreativeBrief = useBookStore(state => state.setCreativeBrief);
  const setCreativeBriefDismissed = useBookStore(state => state.setCreativeBriefDismissed);
  const hasKeyForProvider = useSettingsStore(state => state.hasKeyForProvider);
  const defaultProvider = useSettingsStore(state => state.settings.defaultProvider);

  const bookId = currentBook?.id;
  const savedBrief = currentBook?.creativeBrief ?? null;
  const targetChapterCount = currentBook?.generationConfig?.targetChapterCount;
  const hasWrittenChapters = !!currentBook?.chapters.some(ch => (ch.content || '').trim().length > 0);
  // Провенанс применения: у книги есть отметка `briefSeedAppliedAt` (или её
  // структура совпадает с детерминированным сидом) — панель показывает статус.
  const seedApplied = isBriefStructureCreated(currentBook);

  const [raw, setRaw] = useState(savedBrief?.raw ?? '');
  const [isEditing, setIsEditing] = useState(false);

  // Черновик сбрасывается при переключении книги (правки живут в Book.creativeBrief).
  useEffect(() => {
    setRaw(useBookStore.getState().currentBook?.creativeBrief?.raw ?? '');
    setIsEditing(false);
  }, [bookId]);

  const draftBrief = useMemo(() => parseCreativeBrief(raw), [raw]);
  const draftCount = countRecognizedComponents(draftBrief);
  const draftMissing = unrecognizedBriefTail(draftBrief);
  const recognizedCount = countRecognizedComponents(savedBrief);
  const savedMissing = unrecognizedBriefTail(savedBrief);

  const handleSave = () => {
    if (!raw.trim()) {
      setCreativeBrief(undefined);
    } else {
      setCreativeBrief(parseCreativeBrief(raw));
    }
    setIsEditing(false);
  };

  // Что именно копируем: собранный контекст разобранного брифа либо черновик
  // ответа. Пустой бриф копировать нечего — кнопка гаснет, а не молчит.
  const copyText =
    (savedBrief && !isEditing ? buildCreativeBriefContext(savedBrief, 'full') : raw) || '';
  const copyDisabled =
    !copyText.trim() || (!!savedBrief && !isEditing && recognizedCount === 0);


  const handleApplySeed = async (seed: BriefSeed, opts: { llmRefined: boolean }) => {
    const book = useBookStore.getState().currentBook;
    if (!book) return;
    let finalSeed = seed;
    let refined = false;
    // ИИ-уточнение структуры — такое же обращение к API: идём в него только когда
    // шов говорит «API» (сессия → прогон → настройка) и есть ключ. Иначе
    // применяем разобранный замысел как есть.
    const wantsApi = launchAgentChannel(book, 'briefSeeder') === 'api';
    if (opts.llmRefined && wantsApi && hasKeyForProvider(defaultProvider)) {
      try {
        finalSeed = await runBriefSeeder(book, targetChapterCount ?? seed.chapters.length);
        refined = true;
      } catch {
        finalSeed = seed;
      }
    }
    useBookStore.getState().applyBriefSeed(finalSeed, { llmRefined: refined });
  };

  // Пересборка применённой структуры: тот же путь применения, без ИИ-уточнения —
  // пользователь уже подтвердил замену болванок в диалоге панели.
  const handleRebuildSeed = () => {
    if (!savedBrief) return;
    void handleApplySeed(buildBriefSeed(savedBrief, targetChapterCount), { llmRefined: false });
  };

  const copyButton = (
    <CopyButton
      text={copyText}
      variant="ghost"
      disabled={copyDisabled}
      label="Скопировать замысел"
      testId="creative-brief-copy"
      className="text-muted-foreground hover:text-zinc-700 dark:hover:text-zinc-200"
    />
  );

  return (
    <div className={cn('space-y-2.5', className)} data-testid="context-brief-body">
      {/* Служебная строка раздела: сколько замысла распознано и как его скрыть.
          Раньше это жило в шапке сворачиваемой секции — теперь раздел один на
          панель, и шапка стала строкой внутри содержимого. */}
      {savedBrief && !isEditing && <BriefHealthCard brief={savedBrief} />}

      {savedBrief && !isEditing && (
        <div className="flex items-center justify-between gap-2">
          {recognizedCount > 0 && !isBriefComplete(savedBrief) ? (
            <span className="rounded-full border border-warning/25 bg-warning/10 px-2 py-0.5 text-2xs font-semibold text-warning dark:border-warning/30 dark:bg-warning/15 dark:text-warning">
              {recognizedCount} из {BRIEF_COMPONENT_LABELS.length}
            </span>
          ) : (
            <span className="min-w-0 truncate text-2xs text-muted-foreground">
              Пойдёт в структуру книги
            </span>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="Скрыть замысел из чата"
                onClick={() => setCreativeBriefDismissed(true)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="left" className="text-xs">
              Скрыть — вернуть можно строкой «показать» в этой панели
            </TooltipContent>
          </Tooltip>
        </div>
      )}
      {!savedBrief && !isEditing ? (
        // Пустое состояние — строка-кнопка, а не пунктирная рамка: в панели
        // несколько секций, и большие пустые плашки съедали её целиком.
        <button
          type="button"
          onClick={() => setIsEditing(true)}
          data-testid="creative-brief-add"
          className="flex h-8 w-full items-center gap-2 rounded-lg bg-zinc-50 px-2.5 text-left text-2xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:bg-zinc-800/50 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          <Plus className="h-3.5 w-3.5 shrink-0 text-primary" />
          Добавить бриф
        </button>
      ) : savedBrief && !isEditing ? (
        <div className="space-y-3 rounded-2xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900/60">
          {recognizedCount === 0 ? (
            <p className="flex items-start gap-1.5 text-2xs text-warning dark:text-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Компоненты не распознаны. Нажмите «Изменить» и пришлите более структурированный ответ.
            </p>
          ) : (
            <>
            {savedMissing && (
              <p
                data-testid="creative-brief-missing"
                className="flex items-start gap-1.5 text-2xs text-muted-foreground"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                Распознано {recognizedCount} из {BRIEF_COMPONENT_LABELS.length} · {savedMissing}. Допишите раздел меткой, как в
                шаблоне выше, и разберите заново.
              </p>
            )}
            <CreativeBriefView
              brief={savedBrief}
              actions={
                <>
                  {copyButton}
                  <button
                    type="button"
                    onClick={() => setIsEditing(true)}
                    className="inline-flex items-center gap-1 rounded-lg text-2xs font-medium text-primary transition-colors hover:text-primary dark:text-primary dark:hover:text-primary"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Изменить
                  </button>
                </>
              }
            />
            </>
          )}

          <BriefSeedPanel
            brief={savedBrief}
            targetChapterCount={targetChapterCount}
            allowAiRefine
            hasApiKey={hasKeyForProvider(defaultProvider)}
            onApply={handleApplySeed}
            hasWrittenChapters={hasWrittenChapters}
            applied={seedApplied}
            onRebuild={handleRebuildSeed}
          />
        </div>
      ) : (
        <div className="space-y-2.5 rounded-2xl border border-zinc-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900/60">
          {/* Шаблон копируется под открытую книгу, а не книгонейтральной болванкой. */}
          <BriefFormatHint
            context={{
              title: currentBook?.title,
              genre: currentBook?.genre,
              tone: currentBook?.styleConfig?.customToneInstructions,
            }}
          />
          <Textarea
            value={raw}
            onChange={e => setRaw(e.target.value)}
            rows={6}
            placeholder="Вставьте ответ из внешнего чата — приложение разберёт его по меткам на конфликт, арку, финал, повороты, крючки, персонажей и локации."
            className="resize-y rounded-xl text-2xs leading-relaxed"
          />
          <p
            className={cn(
              'flex items-start gap-1.5 text-2xs',
              draftCount > 0
                ? 'text-success dark:text-success'
                : 'text-warning dark:text-warning'
            )}
          >
            {draftCount > 0 ? (
              <>
                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Распознано компонентов: {draftCount} из {BRIEF_COMPONENT_LABELS.length}
                {draftMissing ? ` · ${draftMissing}` : ''} — сохраните разбор, чтобы он стал
                структурой.
              </>
            ) : (
              <>
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Пока не распознано ни одного компонента. Добавьте метки разделов (см. «Как оформить
                ответ» выше) — конфликт, арку, финал, повороты, крючки, персонажей и локации.
              </>
            )}
          </p>
          {savedBrief && (
            <p className="text-2xs leading-snug text-warning dark:text-warning">
              Повторный разбор пересоберёт структуру из брифа — уже созданные болванки глав и
              сюжетные линии обновятся.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              disabled={!raw.trim()}
              onClick={handleSave}
              className="h-8 gap-1.5 rounded-xl bg-primary text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            >
              <Wand2 className="h-3.5 w-3.5" /> Разобрать и сохранить
            </Button>
            {copyButton}
            {savedBrief && (
              <button
                type="button"
                onClick={() => {
                  setRaw(savedBrief.raw ?? '');
                  setIsEditing(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg text-2xs font-medium text-muted-foreground transition-colors hover:text-zinc-700 dark:text-muted-foreground dark:hover:text-zinc-200"
              >
                Отмена
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
