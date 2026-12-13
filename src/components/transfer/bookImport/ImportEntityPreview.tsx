/**
 * Предпросмотр Библии на шаге «Результат»: что именно попадёт в книгу.
 *
 * Показываем склеенный результат (`mergeImportedDiffs`) — тот же, что запишется.
 * Длинные списки обрезаются: шаг проверки не должен превращаться в просмотр
 * всей Библии, это делается уже в книге.
 */
import React from 'react';
import { MapPin, Package, Users, Waypoints } from 'lucide-react';
import type { EntitiesState } from '../../../types/entities';

interface ImportEntityPreviewProps {
  entities: EntitiesState;
  /** Сколько строк показывать в каждой группе. */
  limit?: number;
}

const GROUP_LIMIT = 6;

const GROUPS = [
  { key: 'characters' as const, label: 'Персонажи', icon: Users },
  { key: 'locations' as const, label: 'Места', icon: MapPin },
  { key: 'items' as const, label: 'Предметы', icon: Package },
  { key: 'plotLines' as const, label: 'Сюжетные линии', icon: Waypoints },
];

export const ImportEntityPreview: React.FC<ImportEntityPreviewProps> = ({
  entities,
  limit = GROUP_LIMIT,
}) => {
  const total = GROUPS.reduce((sum, group) => sum + entities[group.key].length, 0);

  if (total === 0) {
    return (
      <p
        data-testid="book-import-entities-empty"
        className="rounded-xl bg-zinc-50 px-3 py-2 text-2xs text-muted-foreground dark:bg-zinc-800/40"
      >
        Библия пуста: анализ не нашёл сущностей. Главы запишутся, канон можно будет заполнить
        вручную или этапами пайплайна.
      </p>
    );
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2" data-testid="book-import-entities">
      {GROUPS.map(group => {
        const items = entities[group.key];
        const Icon = group.icon;
        return (
          <div
            key={group.key}
            className="rounded-xl border border-zinc-200 bg-white/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40"
          >
            <p className="flex items-center gap-1.5 text-2xs font-semibold text-zinc-700 dark:text-zinc-200">
              <Icon className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              {group.label}
              <span className="font-mono text-muted-foreground">{items.length}</span>
            </p>
            {items.length === 0 ? (
              <p className="mt-1 text-2xs text-muted-foreground">—</p>
            ) : (
              <ul className="mt-1 space-y-0.5">
                {items.slice(0, limit).map(item => (
                  <li key={item.id} className="truncate text-2xs text-zinc-600 dark:text-zinc-300">
                    {item.name}
                  </li>
                ))}
                {items.length > limit && (
                  <li className="text-2xs text-muted-foreground">
                    и ещё {items.length - limit}…
                  </li>
                )}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
};
