import React from 'react';
import { useBookStore } from '../../stores/useBookStore';
import {
  characterHistoryFieldLabel,
  formatCharacterHistoryValue,
} from '../../utils/characterHistory';

const SOURCE_LABELS: Record<string, string> = {
  manual: 'Вручную',
  world: 'Мир',
  import: 'Импорт',
  rollback: 'Откат',
};

/**
 * История изменений персонажа: внешность, возраст, характер, локация, статус и
 * положение. Записи живут в книге (`Book.characterHistory`), поэтому видны
 * после перезагрузки и переезжают с бэкапом.
 */
export const CharacterHistoryList: React.FC<{ characterId: string }> = ({ characterId }) => {
  const history = useBookStore(state => state.currentBook?.characterHistory);
  const entries = React.useMemo(
    () =>
      (history ?? [])
        .filter(entry => entry.characterId === characterId)
        .slice()
        .reverse(),
    [history, characterId]
  );

  return (
    <div className="space-y-2" data-testid="character-history">
      <h4 className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
        История изменений
      </h4>
      {entries.length === 0 ? (
        <p className="text-2xs leading-relaxed text-muted-foreground">
          Изменений внешности, возраста, характера и положения пока не было.
        </p>
      ) : (
        <ol className="space-y-1.5">
          {entries.map(entry => (
            <li
              key={entry.id}
              data-testid="character-history-entry"
              className="rounded-xl border border-zinc-200/80 bg-background p-2.5 text-2xs dark:border-zinc-800"
            >
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-muted-foreground">
                <span className="font-semibold text-foreground">
                  {entry.chapterNumber ? `Глава ${entry.chapterNumber} · ` : ''}
                  {SOURCE_LABELS[entry.source] ?? entry.source}
                </span>
                <span className="tabular-nums">
                  {new Date(entry.timestamp).toLocaleString('ru-RU', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <ul className="mt-1.5 space-y-1">
                {entry.changes.map(change => (
                  <li key={change.field} className="leading-relaxed text-zinc-600 dark:text-zinc-300">
                    <span className="font-medium text-foreground">
                      {characterHistoryFieldLabel(change.field)}:
                    </span>{' '}
                    <span className="text-muted-foreground line-through decoration-danger/40">
                      {formatCharacterHistoryValue(change.field, change.before)}
                    </span>{' '}
                    → {formatCharacterHistoryValue(change.field, change.after)}
                  </li>
                ))}
              </ul>
              {entry.note && (
                <p className="mt-1 italic leading-snug text-muted-foreground">{entry.note}</p>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};
