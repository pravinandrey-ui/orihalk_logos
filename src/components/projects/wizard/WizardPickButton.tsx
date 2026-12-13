import type { FC } from 'react';
import { Button } from '../../ui/button';

/**
 * Кнопка выбора в плитке мастера — **один** вид на все плитки.
 *
 * Раньше «Жанры» звали «Выбрать», а «Стиль (авторы)» — «Выбрать авторов»: две
 * подписи одного действия заставляли думать, что кнопки делают разное. Теперь
 * подпись одна, а различие несут заголовок и сводка плитки.
 */
export const WizardPickButton: FC<{
  onClick: () => void;
  /** Прежний `data-testid` плитки: на нём держатся e2e-сценарии. */
  testId: string;
  label?: string;
}> = ({ onClick, testId, label = 'Выбрать' }) => (
  <Button
    size="sm"
    variant="outline"
    onClick={onClick}
    data-testid={testId}
    className="h-7 rounded-lg text-2xs"
  >
    {label}
  </Button>
);
