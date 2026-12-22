import React from 'react';
import { Type } from 'lucide-react';
import { SegmentedControl } from '../ui/segmented-control';
import { Checkbox } from '../ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { useEditorPrefs } from '../../hooks/useEditorPrefs';
import {
  EDITOR_FONT_FAMILIES,
  EDITOR_FONT_FAMILY_LABELS,
  EDITOR_FONT_SIZES,
  EDITOR_LINE_HEIGHTS,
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

const MODE_OPTIONS: Array<{ id: EditorPaneMode; label: string }> = [
  { id: 'rich', label: 'Стили' },
  { id: 'markup', label: 'Разметка' },
];

const TEXT_ALIGN_OPTIONS: Array<{ id: EditorTextAlign; label: string }> = [
  { id: 'left', label: 'Слева' },
  { id: 'justify', label: 'По ширине' },
];

const META_ROW_OPTIONS: Array<{ id: MetaRowPref; label: string }> = [
  { id: 'auto', label: 'Авто' },
  { id: 'always', label: 'Всегда' },
  { id: 'hidden', label: 'Скрыта' },
];

/**
 * «Редактор»: один большой образец страницы и компактные строки настроек.
 *
 * Вместо шести одинаковых полос на всю ширину типографика выбирается из трёх
 * коротких списков, а образец сразу показывает результат. Режим текста и
 * выравнивание — два небольших переключателя в отдельных карточках.
 */
export const EditorSettingsCard: React.FC = () => {
  const prefs = useEditorPrefs();
  const generation = useGenerationPrefs();

  return (
    <section
      data-testid="editor-settings"
      className="min-w-0 space-y-3"
    >
      <div className="rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <header className="flex items-start gap-3">
          <div className="rounded-xl bg-primary/10 p-2 text-primary dark:bg-primary/15">
            <Type className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
              Редактор и шрифт рукописи
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Здесь меняется только вид текста главы и предпросмотров — сама рукопись не
              переписывается. Интерфейс остаётся на Inter.
            </p>
          </div>
        </header>

        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(240px,280px)]">
          <div
            className="flex min-h-[168px] flex-col justify-center rounded-xl border border-border bg-muted/30 p-5"
            data-testid="editor-font-preview-panel"
          >
            <p
              className="manuscript-text text-zinc-800 dark:text-zinc-200"
              data-testid="editor-font-preview"
            >
              Тихий вечер опускался на порт. Маяк включился сам, и вода у причала стала
              похожа на тёмное стекло. Виктор поправил воротник и шагнул навстречу ветру.
            </p>
          </div>

          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                Шрифт
              </span>
              <Select
                value={prefs.fontFamily}
                onValueChange={fontFamily =>
                  setEditorPref('fontFamily', fontFamily as typeof prefs.fontFamily)
                }
              >
                <SelectTrigger
                  aria-label="Шрифт рукописи"
                  data-testid="editor-font-family"
                  className="h-9 rounded-xl text-xs"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  {EDITOR_FONT_FAMILIES.map(id => (
                    <SelectItem key={id} value={id} className="text-xs manuscript-text">
                      {EDITOR_FONT_FAMILY_LABELS[id]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Размер
                </span>
                <Select
                  value={String(prefs.fontSize)}
                  onValueChange={value =>
                    setEditorPref('fontSize', Number(value) as typeof prefs.fontSize)
                  }
                >
                  <SelectTrigger
                    aria-label="Размер текста рукописи"
                    data-testid="editor-font-size"
                    className="h-9 rounded-xl text-xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    {EDITOR_FONT_SIZES.map(size => (
                      <SelectItem
                        key={size}
                        value={String(size)}
                        data-testid={`editor-font-size-${size}`}
                        className="text-xs"
                      >
                        {size} px
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>

              <label className="block space-y-1">
                <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Интервал
                </span>
                <Select
                  value={String(prefs.lineHeight)}
                  onValueChange={value =>
                    setEditorPref('lineHeight', Number(value) as typeof prefs.lineHeight)
                  }
                >
                  <SelectTrigger
                    aria-label="Межстрочный интервал рукописи"
                    data-testid="editor-line-height"
                    className="h-9 rounded-xl text-xs"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    {EDITOR_LINE_HEIGHTS.map(height => (
                      <SelectItem key={height} value={String(height)} className="text-xs">
                        {String(height).replace('.', ',')}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="text-xs font-semibold text-foreground">Режим текста</div>
          <p className="mt-0.5 min-h-8 text-2xs leading-relaxed text-muted-foreground">
            {prefs.mode === 'rich'
              ? 'Курсив и подчёркивание выглядят как в книге.'
              : 'Символы разметки видны — удобно для точной правки.'}
          </p>
          <SegmentedControl
            value={prefs.mode}
            onChange={mode => setEditorPref('mode', mode)}
            ariaLabel="Режим показа текста"
            size="xs"
            fill
            className="mt-2"
            options={MODE_OPTIONS}
          />
        </div>

        <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="text-xs font-semibold text-foreground">Выравнивание прозы</div>
          <p className="mt-0.5 min-h-8 text-2xs leading-relaxed text-muted-foreground">
            «По ширине» — как страница книги; «Слева» не растягивает пробелы в узкой колонке.
          </p>
          <SegmentedControl
            value={prefs.textAlign}
            onChange={textAlign => setEditorPref('textAlign', textAlign)}
            ariaLabel="Выравнивание текста главы"
            size="xs"
            fill
            className="mt-2"
            options={TEXT_ALIGN_OPTIONS}
          />
        </div>
      </div>

      <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-foreground">Сноски в рабочей области</div>
            <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
              По умолчанию — справа от текста, как примечания в Word; можно перенести вниз под
              текст. В режиме «Разметка» видны исходные метки.
            </p>
          </div>
          <SegmentedControl
            value={prefs.footnotes}
            onChange={value => setEditorPref('footnotes', value)}
            ariaLabel="Где показывать сноски"
            size="xs"
            testId="editor-footnote-placement"
            options={[
              { id: 'right', label: 'Справа' },
              { id: 'bottom', label: 'Внизу' },
            ]}
          />
        </div>
      </div>

      <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-foreground">Счётчики под текстом</div>
            <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
              «Авто» скрывает строку на телефоне; «Всегда» показывает её везде.
            </p>
          </div>
          <Select
            value={prefs.metaRow}
            onValueChange={value => setEditorPref('metaRow', value as MetaRowPref)}
          >
            <SelectTrigger
              aria-label="Показ счётчиков под текстом"
              data-testid="editor-meta-row"
              className="h-9 w-36 shrink-0 rounded-xl text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="rounded-xl">
              {META_ROW_OPTIONS.map(option => (
                <SelectItem key={option.id} value={option.id} className="text-xs">
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="mt-3 space-y-1 border-t border-border pt-3">
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl px-2 py-2 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/60">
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
            <div className="ml-9 flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <label
                htmlFor="ideas-count"
                className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground"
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
                  className="h-8 w-24 rounded-xl text-xs"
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
              <span className="text-2xs text-muted-foreground">
                Рекомендуем {DEFAULT_IDEAS_COUNT}: меньше шума в плане главы.
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
