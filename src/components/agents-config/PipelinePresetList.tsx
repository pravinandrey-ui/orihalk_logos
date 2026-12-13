import { Pipeline } from '../../types/pipeline';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { SegmentedControl } from '../ui/segmented-control';
import { selectableRowClass } from '../ui/selection';
import { presetFacts, type PresetGroups } from '../../data/pipelines';
import { countLabel } from '../../utils/pluralize';
import { BookOpen, RotateCcw } from 'lucide-react';

/**
 * Строка фактов пресета: «8 этапов · внешний чат: 8», «3 этапа из 5 · внешний
 * чат: 0».
 *
 * Включённые и общие этапы различаются словами, а внешний чат печатается
 * всегда — иначе у API-пресета «0» отсутствовал, и читатель не мог сравнить
 * строки между собой.
 */
function factsLine(preset: Pipeline): string {
  const facts = presetFacts(preset);
  const stages =
    facts.enabled === facts.total
      ? countLabel(facts.total, ['этап', 'этапа', 'этапов'])
      : `${countLabel(facts.enabled, ['этап', 'этапа', 'этапов'])} из ${facts.total}`;
  return `${stages} · внешний чат: ${facts.external}`;
}

/**
 * Левая колонка конструктора пайплайнов: переключатель области редактирования,
 * список пресетов двумя группами и карточка книги («Назначить книге» /
 * «Переопределить для книги»).
 *
 * Группы отвечают на вопрос «откуда этот контур»: свои пресеты типа
 * произведения («Пресеты сборника») идут отдельно от универсальных. Без книги
 * группа одна — «Пресеты»: делить нечего.
 *
 * До `xl` список идёт полосой (`sm:grid-cols-2`), но описание видно на всех
 * ширинах (`line-clamp-2`): пресеты различаются не только числом этапов.
 */
export function PipelinePresetList({
  groups,
  ownLabel,
  activePresetId,
  editingId,
  isEditingBook,
  scope,
  hasBookOverride,
  bookTitle,
  onSelectPreset,
  onScopeChange,
  onAssignToBook,
  onOverrideForBook,
  onClearOverride,
}: {
  groups: PresetGroups;
  /** Заголовок группы «своих» пресетов; без книги группа не показывается. */
  ownLabel?: string;
  activePresetId: string;
  editingId?: string;
  isEditingBook: boolean;
  scope: 'global' | 'book';
  hasBookOverride: boolean;
  bookTitle?: string;
  onSelectPreset: (id: string) => void;
  onScopeChange: (scope: 'global' | 'book') => void;
  onAssignToBook: () => void;
  onOverrideForBook: () => void;
  onClearOverride: () => void;
}) {
  const sections: Array<{ label: string; presets: Pipeline[] }> = [
    ...(ownLabel && groups.own.length > 0 ? [{ label: ownLabel, presets: groups.own }] : []),
    {
      label: ownLabel ? 'Универсальные' : 'Пресеты',
      presets: ownLabel ? groups.universal : [...groups.own, ...groups.universal],
    },
  ];

  return (
    <div className="space-y-2 xl:col-span-4">
      {hasBookOverride && (
        <SegmentedControl
          value={scope}
          onChange={onScopeChange}
          ariaLabel="Область редактирования пайплайна"
          size="sm"
          fill
          options={[
            { id: 'global', label: 'Пресет по умолчанию' },
            {
              id: 'book',
              label: 'Пайплайн книги',
              icon: (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                />
              ),
            },
          ]}
        />
      )}
      {sections.map(section => (
        <div key={section.label} className="space-y-1.5">
          <div className="px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {section.label}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1 xl:gap-1.5">
            {section.presets.map(preset => {
              const isSelected = !isEditingBook && editingId === preset.id;
              const isDefault = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  onClick={() => onSelectPreset(preset.id)}
                  data-testid={`pipeline-preset-${preset.id}`}
                  className={`w-full p-3 text-left ${selectableRowClass(isSelected)}`}
                >
                  {/* Имя занимает свою строку целиком, метка — справа от него:
                      в узкой колонке бейдж больше не откусывает буквы.
                      Метки «встроенный» в строке нет: происхождение — состояние
                      Библиотеки, а здесь важно одно состояние — «по умолчанию».
                      Признак «только чтение» печатает шапка открытого пресета
                      (`pipelines-builtin-badge`), то есть там, где он что-то
                      запрещает. */}
                  <span className="flex items-start justify-between gap-2">
                    <span className="block min-w-0 flex-1 line-clamp-2 text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                      {preset.name}
                    </span>
                    <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                      {isDefault && (
                        <Badge variant="accent" size="sm">
                          по умолчанию
                        </Badge>
                      )}
                    </span>
                  </span>
                  <span className="mt-1 block text-2xs text-muted-foreground">
                    {factsLine(preset)}
                  </span>
                  {preset.description && (
                    <span className="mt-0.5 block line-clamp-2 text-2xs leading-snug text-muted-foreground/80">
                      {preset.description}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      {bookTitle && (
        <div className="mt-3 space-y-2 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center gap-1.5 text-2xs font-semibold text-muted-foreground">
            <BookOpen className="h-3.5 w-3.5" /> Пайплайн книги · {bookTitle}
          </div>
          <p className="text-2xs leading-snug text-muted-foreground">
            {hasBookOverride
              ? 'Сейчас действует переопределение этой книги.'
              : 'Сейчас действует глобальный пресет.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {/* Назначение имеет смысл только для внекнижного пресета: книжный
                контур уже стоит у книги, а его id нельзя писать в
                `generationConfig` — резолвер молча откатился бы к другому. */}
            <Button
              size="sm"
              variant="outline"
              onClick={onAssignToBook}
              disabled={isEditingBook}
              title={
                isEditingBook
                  ? 'Вы редактируете контур этой книги — он уже назначен ей'
                  : undefined
              }
              className="h-7 rounded-lg text-2xs"
            >
              Назначить книге
            </Button>
            {!hasBookOverride ? (
              <Button
                size="sm"
                variant="outline"
                onClick={onOverrideForBook}
                className="h-7 rounded-lg text-2xs"
              >
                Переопределить для книги
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={onClearOverride}
                className="h-7 gap-1 rounded-lg text-2xs"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Снять переопределение
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
