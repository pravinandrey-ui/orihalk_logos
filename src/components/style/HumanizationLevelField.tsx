import { useBookStore } from '../../stores/useBookStore';
import { SegmentedControl } from '../ui/segmented-control';
import {
  HUMANIZATION_LEVEL_LABELS,
  HUMANIZATION_LEVELS,
  HUMANIZATION_LEVEL_HINTS,
  normalizeHumanizationLevel,
  resolveHumanizationLevel,
  type HumanizationLevel,
} from '../../utils/humanizationLevel';

/**
 * Интенсивность гуманизации для открытой книги.
 *
 * Пишется в книгу (`book.humanizationLevel`), а не в стилевой конфиг: это режим
 * проверки, а не манера. «Как в настройках» — отдельный сегмент: поле тогда не
 * хранится, и книга следует глобальному дефолту.
 */
export function HumanizationLevelField() {
  const book = useBookStore(state => state.currentBook);
  const setLevel = useBookStore(state => state.setHumanizationLevel);
  const effective = resolveHumanizationLevel(book);
  const own = book?.humanizationLevel ?? null;

  return (
    <div className="space-y-1.5" data-testid="book-humanization-level">
      <span className="block text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
        Гуманизация текста
      </span>
      <SegmentedControl<HumanizationLevel | 'default'>
        value={own ? normalizeHumanizationLevel(own) : 'default'}
        onChange={value => setLevel(value === 'default' ? undefined : value)}
        ariaLabel="Интенсивность гуманизации для книги"
        options={[
          { id: 'default', label: 'Как в настройках' },
          ...HUMANIZATION_LEVELS.map(id => ({ id, label: HUMANIZATION_LEVEL_LABELS[id] })),
        ]}
        size="xs"
        fill
      />
      <p className="text-2xs leading-snug text-muted-foreground">
        {HUMANIZATION_LEVEL_HINTS[effective]}
        {own ? ' Режим задан этой книгой.' : ' Действует глобальная настройка.'}
      </p>
      {/* Поле пишет книгу сразу, в отличие от остальных полей этой формы:
          «Отмена» ниже его не откатывает — говорим это до клика. */}
      <p className="text-2xs leading-snug text-muted-foreground">
        Режим сохраняется сразу, без «Применить к книге».
      </p>
    </div>
  );
}
