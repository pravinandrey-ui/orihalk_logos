export type AnalyticsSectionId = 'overview' | 'notifications' | 'quality' | 'spend';

export interface AnalyticsSectionMeta {
  id: AnalyticsSectionId;
  label: string;
  hint: string;
  aiOnly: boolean;
}

export const ANALYTICS_SECTIONS: AnalyticsSectionMeta[] = [
  {
    id: 'overview',
    label: 'Обзор',
    hint: 'Прогресс книги, темп и объём',
    aiOnly: false,
  },
  {
    id: 'notifications',
    label: 'Причины уведомлений',
    hint: 'Вердикт, следующий шаг и причины по слоям',
    aiOnly: true,
  },
  {
    id: 'quality',
    label: 'Стиль и качество',
    hint: 'Стиль книги, качество глав, проза и арки',
    aiOnly: true,
  },
  {
    id: 'spend',
    label: 'Расход',
    hint: 'Токены и вызовы по открытой книге',
    aiOnly: true,
  },
];

export function visibleAnalyticsSections(showAi: boolean): AnalyticsSectionMeta[] {
  return ANALYTICS_SECTIONS.filter(section => !section.aiOnly || showAi);
}
