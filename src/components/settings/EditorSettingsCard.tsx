import React from 'react';
import { Type } from 'lucide-react';
import { SegmentedControl } from '../ui/segmented-control';
import { Checkbox } from '../ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useEditorPrefs } from '../../hooks/useEditorPrefs';
import {
  setEditorPref,
  type EditorPaneMode,
  type EditorTextAlign,
  type MetaRowPref,
} from '../../utils/uiPrefs';
import {
  IDEAS_COUNT_OPTIONS,
  DEFAULT_IDEAS_COUNT,
  setIdeasCount,
} from '../../utils/generationPrefs';
import { useGenerationPrefs } from '../../hooks/useGenerationPrefs';

/**
 * «Редактор» в Настройках → Интерфейс: режим показа текста, свёрнутость рейла
 * форматирования, нижняя строка объёма, сбор паспорта главы и число идей.
 *
 * Переключение действует сразу — предпочтения читаются рабочей зоной через
 * подписки `subscribeEditorPrefs`/`subscribeGenerationPrefs`, перезагрузка не
 * нужна. Формат хранения текста от режима не зависит: разметка остаётся в книге,
 * меняется только слой показа.
 *
 * Число идей живёт в отдельном ключе (`generationPrefs`), а не в `editorPrefs`:
 * оно меняет задание модели, поэтому уезжает в бэкап вместе с книгой.
 */
const MODE_OPTIONS: Array<{ id: EditorPaneMode; label: string }> = [
  { id: 'rich', label: 'Стили (курсив, цитаты)' },
  { id: 'markup', label: 'Разметка видна' },
];

const TEXT_ALIGN_OPTIONS: Array<{ id: EditorTextAlign; label: string }> = [
  { id: 'left', label: 'По левому краю' },
  { id: 'justify', label: 'По ширине' },
];

const META_ROW_OPTIONS: Array<{ id: MetaRowPref; label: string }> = [
  { id: 'auto', label: 'Авто' },
  { id: 'always', label: 'Всегда' },
  { id: 'hidden', label: 'Скрыта' },
];

export const EditorSettingsCard: React.FC = () => {
  const prefs = useEditorPrefs();
  const generation = useGenerationPrefs();

  return (
    <section
      data-testid="editor-settings"
      className="min-w-0 rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
    >
      <header className="flex items-start gap-3">
        <div className="rounded-xl bg-primary/10 p-2 text-primary dark:bg-primary/15">
          <Type className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">Редактор</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Как показывать текст главы и держать ли инструменты свёрнутыми. Разметка книги не
            меняется — меняется только её вид.
          </p>
        </div>
      </header>

      <div className="mt-4 space-y-4">
        <div className="space-y-1.5">
          <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Режим текста
          </span>
          <SegmentedControl
            value={prefs.mode}
            onChange={mode => setEditorPref('mode', mode)}
            ariaLabel="Режим показа текста"
            size="sm"
            fill
            options={MODE_OPTIONS}
          />
          <p className="text-2xs leading-relaxed text-muted-foreground">
            {prefs.mode === 'rich'
              ? 'Курсив и подчёркивание выглядят как в книге; звёздочки и подчёркивания скрыты.'
              : 'Показаны символы разметки — удобно для точной правки.'}
          </p>
        </div>

        <div className="space-y-1.5">
          <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Выравнивание прозы
          </span>
          <SegmentedControl
            value={prefs.textAlign}
            onChange={textAlign => setEditorPref('textAlign', textAlign)}
            ariaLabel="Выравнивание текста главы"
            size="sm"
            fill
            options={TEXT_ALIGN_OPTIONS}
          />
          <p className="text-2xs leading-relaxed text-muted-foreground">
            «По левому краю» не растягивает пробелы при узкой колонке. «По ширине» — как
            страница книги; лучше работает при широкой колонке и включённых переносах.
          </p>
        </div>

        <div className="space-y-1.5">
          <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            Строка объёма
          </span>
          <SegmentedControl
            value={prefs.metaRow}
            onChange={value => setEditorPref('metaRow', value)}
            ariaLabel="Показ строки объёма"
            size="sm"
            fill
            options={META_ROW_OPTIONS}
          />
          <p className="text-2xs leading-relaxed text-muted-foreground">
            «Авто» — на телефоне строки нет, на полной плотности она остаётся. «Всегда» —
            показывать и на телефоне, «Скрыта» — не показывать нигде.
          </p>
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2.5 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60">
          <Checkbox
            checked={prefs.railCollapsed}
            onCheckedChange={checked => setEditorPref('railCollapsed', checked === true)}
            data-testid="format-rail-collapsed"
            className="mt-0.5"
          />
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">
              Панель свёрнута
            </span>
            <span className="mt-0.5 block text-2xs leading-relaxed text-muted-foreground">
              Остаётся одна кнопка `#`: она же разворачивает панель и сворачивает обратно.
            </span>
          </span>
        </label>

        <div className="rounded-xl bg-zinc-50 px-3 py-2.5 dark:bg-zinc-800/50">
          <label className="flex cursor-pointer items-start gap-2.5">
            <Checkbox
              checked={prefs.metaAfterProse}
              onCheckedChange={checked => setEditorPref('metaAfterProse', checked === true)}
              data-testid="meta-after-prose"
              className="mt-0.5"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                Собирать название, итог и идеи для продолжения
              </span>
              <span className="mt-0.5 block text-2xs leading-relaxed text-muted-foreground">
                После прозы приложение отдельно попросит у модели название, итог в 2–3
                предложения и идеи. Один недорогой вызов на главу — текста прозы не касается.
              </span>
            </span>
          </label>

          {prefs.metaAfterProse && (
            <div className="mt-3 space-y-1.5 border-t border-zinc-200/70 pt-3 dark:border-zinc-800">
              <label
                htmlFor="ideas-count"
                className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Сколько идей
              </label>
              <Select
                value={String(generation.ideasCount)}
                onValueChange={value => setIdeasCount(Number(value))}
              >
                <SelectTrigger
                  id="ideas-count"
                  data-testid="ideas-count"
                  className="h-9 w-28 rounded-xl text-xs"
                >
                  <SelectValue placeholder={String(DEFAULT_IDEAS_COUNT)} />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {IDEAS_COUNT_OPTIONS.map(count => (
                    <SelectItem key={count} value={String(count)} className="text-xs">
                      {count}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-2xs leading-relaxed text-muted-foreground">
                Рекомендуем {DEFAULT_IDEAS_COUNT}: больше идей — больше шума в плане следующей
                главы.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
