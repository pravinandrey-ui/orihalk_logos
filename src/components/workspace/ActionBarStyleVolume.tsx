import React, { useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { ModalShell } from '../ui/modal-shell';
import { ChapterVolumeFields } from './ChapterVolumeFields';
import { MenuItem } from './actionBarMenuParts';
import { Check, Palette, Save, Sparkles } from 'lucide-react';
import { emitAppCommand } from '../../utils/commandBus';
import { ChapterWordRange } from '../../types/book';
import { FINALE_MODE_LABELS } from '../../types/finale';
import { resolveChapterWordRange, STORY_CHAPTER_COUNT_MAX } from '../../utils/chapterVolume';
import {
  DropdownMenuSeparator,
} from '../ui/dropdown-menu';

/**
 * «Стиль и объём» — подменю «…» и deep-link-модал аудита промпта.
 *
 * Объём главы и число глав — единственный источник цифр для промптов
 * (`utils/chapterVolume.ts`), поэтому обе точки входа правят одни и те же поля
 * книги и показывают один и тот же хинт сохранения — иконку в фиксированном
 * слоте `h-6 w-6`.
 */
function useVolumeSettings() {
  const currentBook = useBookStore(state => state.currentBook);
  const [saved, setSaved] = useState(false);

  /** Единый хинт сохранения: `Check` гаснет через 1.5 с. */
  const markSaved = () => {
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1500);
  };

  const applyChapterWordRange = (next: ChapterWordRange) => {
    const store = useBookStore.getState();
    const book = store.currentBook;
    if (!book) return;
    store.updateGenerationConfig({
      ...(book.generationConfig ?? {
        steps: ['plan', 'text', 'critique', 'revision', 'world'],
        targetChapterCount: 5,
        pauseBetweenChapters: true,
      }),
      chapterWordRange: next,
    });
    markSaved();
  };

  /** Число глав клампим той же формулой, что мастер: рассказ — до 3, иначе до 100. */
  const applyTargetChapterCount = (raw: string) => {
    const store = useBookStore.getState();
    const book = store.currentBook;
    if (!book) return;
    const max = book.kind === 'story' ? STORY_CHAPTER_COUNT_MAX : 100;
    const clamped = Math.max(1, Math.min(max, parseInt(raw, 10) || 1));
    store.updateGenerationConfig({
      ...(book.generationConfig ?? {
        steps: ['plan', 'text', 'critique', 'revision', 'world'],
        targetChapterCount: 5,
        pauseBetweenChapters: true,
      }),
      targetChapterCount: clamped,
    });
    markSaved();
  };

  return {
    book: currentBook,
    isStory: currentBook?.kind === 'story',
    wordRange: resolveChapterWordRange(currentBook),
    targetChapterCount: currentBook?.generationConfig?.targetChapterCount ?? 5,
    finaleMode: currentBook?.finaleConfig?.mode ?? 'closed',
    selectedAuthors: currentBook?.styleConfig?.selectedAuthors ?? [],
    saved,
    applyChapterWordRange,
    applyTargetChapterCount,
  };
}

/**
 * Хинт автосохранения объёма — иконка в том же слоте `h-6 w-6`, что и статус
 * сохранения в строке действий.
 *
 * Текста «Сохранено»/«автосохранение» нет: подписи разной ширины дёргали шапку
 * блока, когда значение менялось. Состояния: `rest` — приглушённый `Save`
 * (значение пишется само), `saved` — `Check` в `text-success`, гаснет через
 * 1.5 с. Тексты остаются в `title`/`aria-label`.
 */
const SavedHint: React.FC<{ saved: boolean }> = ({ saved }) => (
  <span
    role="status"
    aria-label={saved ? 'Объём сохранён' : 'Объём сохраняется автоматически'}
    title={saved ? 'Объём сохранён' : 'Объём сохраняется автоматически'}
    data-testid="volume-save-hint"
    data-save-state={saved ? 'saved' : 'rest'}
    className="inline-flex h-6 w-6 shrink-0 items-center justify-center"
  >
    {saved ? (
      <Check className="h-3.5 w-3.5 text-success" />
    ) : (
      <Save className="h-3.5 w-3.5 text-muted-foreground/70" />
    )}
  </span>
);

/**
 * Подменю «Стиль и объём»: стиль авторов, объём главы, число глав и режим финала.
 *
 * Финал здесь — только чтение: единственный вход в финализацию живёт в
 * «Генерация → Финализировать книгу…» (плюс контекстные входы — карточка «Арки
 * и финал» и «Спланировать финал» в полосе прогона). Две кнопки одного действия
 * разъезжались в подписях.
 */
export const ActionBarStyleVolumeMenu: React.FC<{
  onOpenStyleSelector?: () => void;
}> = ({ onOpenStyleSelector }) => {
  const volume = useVolumeSettings();

  return (
    <>
      <div className="px-3 py-2">
        <div className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Стиль книги
        </div>
        <p className="mt-1 text-2xs leading-snug text-muted-foreground">
          {volume.selectedAuthors.length > 0
            ? volume.selectedAuthors.map(a => `${a.authorName} (${a.weight}%)`).join(', ')
            : 'Авторы не выбраны — используется нейтральный стиль'}
        </p>
      </div>
      <DropdownMenuSeparator />
      <MenuItem
        icon={<Sparkles className="h-4 w-4" />}
        title="Настроить стиль книги"
        description="Комбинация авторов с весами или готовый пресет"
        onSelect={() => onOpenStyleSelector?.()}
      />
      {/* Правила стиля собираются из меток главы. Диалог один и живёт в рабочей
          зоне (`WorkspaceDialogs`), поэтому пункт меню только просит его
          открыть — и он открывается, даже если правая панель закрыта. */}
      <MenuItem
        icon={<Palette className="h-4 w-4" />}
        title="Правила стиля…"
        description="Правила книги и «избегать» из отмеченных фрагментов"
        testId="action-bar-style-rules"
        onSelect={() => emitAppCommand({ type: 'open-style-rules' })}
      />

      {/* ── Объём главы: те же поля, что в мастере (компактный вариант) ──── */}
      <DropdownMenuSeparator />
      <div className="px-3 pb-1 pt-2">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Объём главы
          </span>
          <SavedHint saved={volume.saved} />
        </div>
        <ChapterVolumeFields
          compact
          value={volume.wordRange}
          onChange={volume.applyChapterWordRange}
        />
      </div>

      {/* ── Целевое количество глав: ориентир для структуры и прогона ───── */}
      <DropdownMenuSeparator />
      <div className="px-3 py-2">
        <div className="flex items-center justify-between gap-3">
          <Label
            htmlFor="action-bar-target-chapters"
            className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Целевое количество глав
          </Label>
          <Input
            id="action-bar-target-chapters"
            type="number"
            min={1}
            max={volume.isStory ? STORY_CHAPTER_COUNT_MAX : 100}
            value={volume.targetChapterCount}
            onChange={e => volume.applyTargetChapterCount(e.target.value)}
            className="h-8 w-16 shrink-0 rounded-xl text-center text-xs tabular-nums"
          />
        </div>
        <p className="mt-1.5 text-2xs leading-snug text-muted-foreground">
          {volume.isStory
            ? `Рассказ — короткая форма: рекомендуем 1–${STORY_CHAPTER_COUNT_MAX} главы. Ориентир для структуры и объёма генерации.`
            : 'Это ориентир для структуры и объём непрерывной генерации за один прогон (до 100).'}
        </p>
      </div>

      {/* ── Финал: текущий тип финала, только чтение ────────────────────── */}
      <DropdownMenuSeparator />
      <div className="px-3 py-2">
        <div className="flex items-center justify-between gap-3">
          <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Финал
          </span>
          <span
            data-testid="action-bar-finale-mode"
            className="text-2xs font-medium text-zinc-600 dark:text-zinc-300"
          >
            {FINALE_MODE_LABELS[volume.finaleMode]}
          </span>
        </div>
        <p className="mt-1.5 text-2xs leading-snug text-muted-foreground">
          Тип финала и допуск открытых линий меняются в «Генерация → Финализировать книгу…».
        </p>
      </div>
    </>
  );
};

/**
 * Deep-link аудита промпта: «Изменить объём» открывает те же поля объёма и числа
 * глав, что и подменю «Стиль и объём», но сразу на экране (команда
 * `open-volume-settings`). Заголовок называет то, что внутри: стиля здесь нет.
 */
export const VolumeSettingsModal: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
}> = ({ open, onOpenChange }) => {
  const volume = useVolumeSettings();

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title="Объём и число глав"
      description="Объём главы и целевое число глав — единственный источник цифр для промптов"
      footer={
        <Button className="rounded-xl" onClick={() => onOpenChange(false)}>
          Готово
        </Button>
      }
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
              Объём главы
            </Label>
            <SavedHint saved={volume.saved} />
          </div>
          <ChapterVolumeFields
            compact
            value={volume.wordRange}
            onChange={volume.applyChapterWordRange}
          />
        </div>

        <div className="space-y-1.5">
          <Label
            htmlFor="volume-dialog-target-chapters"
            className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Целевое количество глав
          </Label>
          <Input
            id="volume-dialog-target-chapters"
            type="number"
            min={1}
            max={volume.isStory ? STORY_CHAPTER_COUNT_MAX : 100}
            value={volume.targetChapterCount}
            onChange={e => volume.applyTargetChapterCount(e.target.value)}
            className="h-8 w-24 rounded-xl text-center text-xs tabular-nums"
          />
          <p className="text-2xs leading-snug text-muted-foreground">
            Ориентир для структуры книги и объёма непрерывной генерации.
          </p>
        </div>
      </div>
    </ModalShell>
  );
};
