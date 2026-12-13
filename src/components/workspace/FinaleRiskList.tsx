import React from 'react';
import { Badge } from '../ui/badge';
import { FinaleRisk } from '../../types/finale';
import { cn } from '@/lib/utils';
import { AlertTriangle, Cpu, Info, Sparkles, XCircle } from 'lucide-react';

const SEVERITY_ORDER: FinaleRisk['severity'][] = ['critical', 'warning', 'info'];

const SEVERITY_LABELS: Record<FinaleRisk['severity'], string> = {
  critical: 'Критические',
  warning: 'Предупреждения',
  info: 'Информационные',
};

/** Иконка и цвета строки риска по уровню. */
function severityLook(severity: FinaleRisk['severity']) {
  if (severity === 'critical') {
    return {
      icon: <XCircle className="h-4 w-4 shrink-0 text-danger" />,
      box: 'bg-danger/10 dark:bg-danger/15 border-danger/25 dark:border-danger/30',
      badge: 'text-danger border-danger/25',
    };
  }
  if (severity === 'warning') {
    return {
      icon: <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />,
      box: 'bg-warning/10 dark:bg-warning/15 border-warning/25 dark:border-warning/30',
      badge: 'text-warning border-warning/25',
    };
  }
  return {
    icon: <Info className="h-4 w-4 shrink-0 text-info" />,
    box: 'bg-info/10 dark:bg-info/15 border-info/25 dark:border-info/30',
    badge: 'text-info border-info/25',
  };
}

/**
 * Риски аудита финала, сгруппированные по уровню. Источник каждого риска
 * помечается бейджем «Локально» / «ИИ» — как в дровере непрерывности.
 *
 * Вынесено из `FinaleAuditPanel`: панель отвечает за решения пользователя,
 * список — только за показ.
 */
export const FinaleRiskList: React.FC<{ risks: FinaleRisk[] }> = ({ risks }) => {
  const grouped = React.useMemo(() => {
    const map: Record<FinaleRisk['severity'], FinaleRisk[]> = {
      critical: [],
      warning: [],
      info: [],
    };
    for (const risk of risks) map[risk.severity].push(risk);
    return map;
  }, [risks]);

  if (risks.length === 0) return null;

  return (
    <div className="space-y-3">
      {SEVERITY_ORDER.filter(severity => grouped[severity].length > 0).map(severity => (
        <div key={severity} className="space-y-2">
          <div className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {SEVERITY_LABELS[severity]} ({grouped[severity].length})
          </div>
          {grouped[severity].map((risk, idx) => {
            const look = severityLook(risk.severity);
            const isLocal = (risk.source ?? 'local') === 'local';
            return (
              <div key={`${severity}-${idx}`} className={cn('space-y-1.5 rounded-2xl border p-3.5', look.box)}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2 text-xs font-bold">
                    {look.icon}
                    <span className="truncate text-zinc-900 dark:text-zinc-100">{risk.issue}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge
                      variant="outline"
                      className={cn(
                        'shrink-0 gap-1 rounded-lg text-2xs font-bold',
                        isLocal
                          ? 'border-zinc-300 text-zinc-600 dark:border-zinc-600 dark:text-zinc-300'
                          : 'border-primary/25 text-primary dark:border-primary/30 dark:text-primary'
                      )}
                    >
                      {isLocal ? <Cpu className="h-2.5 w-2.5" /> : <Sparkles className="h-2.5 w-2.5" />}
                      {isLocal ? 'Локально' : 'ИИ'}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={cn('shrink-0 rounded-lg text-2xs font-bold uppercase', look.badge)}
                    >
                      {risk.severity}
                    </Badge>
                  </div>
                </div>
                {risk.explanation && (
                  <p className="pl-6 text-xs text-zinc-600 dark:text-muted-foreground">{risk.explanation}</p>
                )}
                {risk.suggestion && (
                  <div className="mt-1 border-t border-zinc-200/50 pl-6 pt-1 text-2xs font-medium text-primary dark:border-zinc-800 dark:text-primary">
                    Совет: {risk.suggestion}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};
