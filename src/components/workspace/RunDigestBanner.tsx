import React from 'react';
import { History, X } from 'lucide-react';
import { Button } from '../ui/button';
import { countLabel } from '../../utils/pluralize';
import { describeTokens } from '../../utils/runTokens';
import { tokenTitle } from '../../utils/tokenFormat';
import { formatRunDuration } from '../../utils/runEvents';
import type { RunDigest } from '../../hooks/useRunDigest';

/**
 * Сводка «пока вас не было» — первая строка тела окна прогона.
 *
 * Возврат к вкладке после свёрнутого окна встречает автора не пустым монитором,
 * а фактом: сколько глав добавилось, сколько было пауз и сколько это стоило —
 * в токенах, потому что денег в приложении нет.
 * Кнопки «Открыть монитор» здесь больше нет: сводка живёт **внутри** монитора,
 * и кнопка вела бы в то окно, в котором уже стоишь.
 */
export const RunDigestBanner: React.FC<{
  digest: RunDigest;
  onDismiss: () => void;
}> = ({ digest, onDismiss }) => {
  const away = formatRunDuration(digest.awayMs);
  const parts: string[] = [];
  if (digest.chapters > 0) parts.push(`+${countLabel(digest.chapters, ['глава', 'главы', 'глав'])}`);
  if (digest.pauses > 0) parts.push(countLabel(digest.pauses, ['пауза', 'паузы', 'пауз']));
  if (digest.warnings > 0) {
    parts.push(countLabel(digest.warnings, ['предупреждение', 'предупреждения', 'предупреждений']));
  }
  if (digest.tokens > 0) parts.push(`${describeTokens(digest.tokens)} токенов`);

  return (
    <div
      data-testid="run-digest-banner"
      className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-primary/5 px-2.5 py-1.5 text-2xs text-zinc-700 dark:bg-primary/10 dark:text-zinc-200"
    >
      <History className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0 flex-1" title={digest.tokens > 0 ? tokenTitle(digest.tokens) : undefined}>
        Пока вас не было {away ?? 'меньше минуты'}: {parts.join(' · ')}
      </span>
      <Button
        variant="ghost"
        size="sm"
        className="h-6 w-6 rounded-lg p-0 text-muted-foreground"
        onClick={onDismiss}
        aria-label="Скрыть сводку"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </Button>
    </div>
  );
};
