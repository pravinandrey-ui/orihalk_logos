import type { ComponentType } from 'react';
import { ExternalLink, Workflow, Zap } from 'lucide-react';
import type { GenerationChannel, GenerationStepId } from '../../types/book';

/** Легаси-пятёрка шагов: ею пользуется мастер настройки, а не диалог прогона. */
export const ALL_STEPS: GenerationStepId[] = ['plan', 'text', 'world', 'critique', 'revision'];

/** Канал прогона: «по пайплайну» — дефолт, у каждого этапа остаётся свой режим. */
export const CHANNEL_OPTIONS: Array<{
  id: GenerationChannel;
  label: string;
  hint: string;
  orderPrefix: string;
  icon: ComponentType<{ className?: string }>;
}> = [
  {
    id: 'pipeline',
    label: 'Как настроено',
    hint: 'Как настроено у книги: у каждого этапа свой режим',
    orderPrefix: 'По пайплайну',
    icon: Workflow,
  },
  {
    id: 'api',
    label: 'API',
    hint: 'Все запуски через провайдера',
    orderPrefix: 'API',
    icon: Zap,
  },
  {
    id: 'external',
    label: 'Внешний чат',
    hint: 'Все запуски вручную, без токенов',
    orderPrefix: 'Внешний чат',
    icon: ExternalLink,
  },
];
