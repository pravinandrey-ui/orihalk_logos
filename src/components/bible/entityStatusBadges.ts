/**
 * Реестр статусов сущностей Библии: подпись, тон и глиф в одном месте.
 *
 * Живёт отдельным **данным**-модулем, а не рядом с компонентами карточек:
 * `bibleEntityBlocks.tsx` экспортирует компоненты, и объект-реестр в том же файле
 * ломал Fast Refresh (правило `react-refresh/only-export-components` требует,
 * чтобы модуль экспортировал либо компоненты, либо константы).
 *
 * Почему реестр вообще появился: раньше статус собирали четыре функции
 * `get*StatusBadge` в конфигах, и это давало три беды сразу —
 * `className="bg-success/10 text-success"` тянул `hover:bg-primary/90` из
 * варианта `default` (зелёный текст на фиолетовом фоне), `unknown` у локации
 * печатал «Доступна» вместо «Не исследована», а подписи бейджа и формы
 * разъезжались. В форме остались длинные формулировки («Активен (существует)») —
 * это подпись выбора, а не второй бейдж.
 *
 * Статус печатается **один раз** — в строке списка; панель описывает запись, а
 * не повторяет её состояние.
 */
import { CheckCircle2, Clock, Flame, HelpCircle, Skull, type LucideIcon } from 'lucide-react';

/** Вид сущности Библии — ключ реестра статусов. */
export type EntityStatusKind = 'characters' | 'locations' | 'items' | 'plotLines';

interface EntityStatusBadgeSpec {
  /** Подпись в строке: короткая, «статус одним словом». */
  label: string;
  /**
   * Тон бейджа. `hover` приезжает именно отсюда (`variant`), а не из
   * `className`, — поэтому у статуса нет ни `default`, ни ручных `bg-*`.
   */
  variant: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
  icon?: LucideIcon;
}

export const ENTITY_STATUS_BADGES: Record<
  EntityStatusKind,
  Record<string, EntityStatusBadgeSpec>
> = {
  characters: {
    active: { label: 'Активен', variant: 'success' },
    deceased: { label: 'Погиб', variant: 'danger', icon: Skull },
    lost: { label: 'Пропал', variant: 'warning', icon: HelpCircle },
  },
  locations: {
    active: { label: 'Доступна', variant: 'info' },
    destroyed: { label: 'Разрушена', variant: 'danger', icon: Flame },
    unknown: { label: 'Не исследована', variant: 'neutral', icon: HelpCircle },
  },
  items: {
    active: { label: 'Существует', variant: 'success' },
    lost: { label: 'Утерян', variant: 'warning' },
    destroyed: { label: 'Уничтожен', variant: 'danger' },
  },
  plotLines: {
    planned: { label: 'Запланирована', variant: 'neutral' },
    in_progress: { label: 'В развитии', variant: 'warning', icon: Clock },
    resolved: { label: 'Разрешена', variant: 'success', icon: CheckCircle2 },
    abandoned: { label: 'Крючок на продолжение', variant: 'danger' },
  },
};
