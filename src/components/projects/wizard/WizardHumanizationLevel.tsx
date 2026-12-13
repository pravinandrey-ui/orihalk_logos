import { useSettingsStore } from '../../../stores/useSettingsStore';
import { SegmentedControl } from '../../ui/segmented-control';
import {
  HUMANIZATION_LEVEL_LABELS,
  HUMANIZATION_LEVELS,
  HUMANIZATION_LEVEL_HINTS,
  type HumanizationLevel,
} from '../../../utils/humanizationLevel';

/**
 * Интенсивность гуманизации в мастере создания книги.
 *
 * Мастер задаёт **значение по умолчанию для новых книг** — это глобальная
 * настройка, а не поле книги: черновик мастера живёт отдельной схемой, и
 * добавление в него режима сломало бы возврат к сохранённому шагу. После
 * создания книгу можно переопределить в «Стиле» — там переключатель пишет
 * `book.humanizationLevel`.
 *
 * Подписи и пояснения одни на всё приложение (`utils/humanizationLevel.ts`),
 * поэтому мастер, настройки и «Стиль» не расходятся.
 */
export function WizardHumanizationLevel() {
  const level = useSettingsStore(state => state.humanizationLevel);
  const setLevel = useSettingsStore(state => state.setHumanizationLevel);

  return (
    <div className="space-y-2" data-testid="wizard-humanization">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
          Гуманизация текста
        </span>
        <span className="text-2xs text-muted-foreground">общий режим</span>
      </div>
      <SegmentedControl<HumanizationLevel>
        value={level}
        onChange={setLevel}
        ariaLabel="Интенсивность гуманизации по умолчанию"
        options={HUMANIZATION_LEVELS.map(id => ({
          id,
          label: HUMANIZATION_LEVEL_LABELS[id],
        }))}
        size="sm"
        fill
      />
      <p className="text-2xs leading-snug text-muted-foreground">
        {HUMANIZATION_LEVEL_HINTS[level]}
      </p>
      <p className="text-2xs leading-snug text-muted-foreground">
        Это правила против машинных штампов — подписанная мораль в финале, портретная
        анкета, ровный ритм. Тире, списки и авторская грамотность не запрещаются. Книга
        может переопределить режим в «Стиле»; книги без своего выбора следуют этому
        значению.
      </p>
    </div>
  );
}
