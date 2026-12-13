import React, { useEffect, useState } from 'react';
import { ContinuityCheckResult } from '../../types/agent';
import { RevisionBrief } from '../../types/revision';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { ModalShell } from '../ui/modal-shell';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { ShieldCheck, AlertTriangle, Info, CheckCircle2, XCircle, Wand2, Cpu, Sparkles } from 'lucide-react';

interface ContinuityDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  result: ContinuityCheckResult | null;
  chapterTitle: string;
  /**
   * Подпись главы результата, если активная глава уже другая («5 · Название»):
   * «Исправить выбранное» уходит в ту главу, по которой получены замечания.
   */
  chapterNote?: string;
  onApplyRevision?: (brief: RevisionBrief) => void;
  isRevising?: boolean;
}

export const ContinuityDrawer: React.FC<ContinuityDrawerProps> = ({
  open,
  onOpenChange,
  result,
  chapterTitle,
  chapterNote,
  onApplyRevision,
  isRevising,
}) => {
  const issues = result?.issues || [];
  const continuityLlm = useSettingsStore(state => state.continuityLlm);
  const continuityStructural = useSettingsStore(state => state.continuityStructural);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!open) return;
    setSelected(new Set(issues.map((_, i) => i)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, result]);

  if (!result) return null;

  /**
   * Проверки выключены — этап не выполнялся. Показывать индекс (100 %) и «текст
   * полностью согласуется с каноном» здесь нельзя: это была бы оценка проверки,
   * которой не было. Одна нейтральная плашка с местом, где проверки включаются.
   */
  if (result.skipped) {
    return (
      <ModalShell
        open={open}
        onOpenChange={onOpenChange}
        size="2xl"
        icon={<ShieldCheck className="h-5 w-5" />}
        iconTone="muted"
        title="Контроль непрерывности (Continuity Checker)"
        description={`Проверки непрерывности выключены для «${chapterTitle}»`}
      >
        <div className="my-2">
          <div className="p-4 rounded-2xl bg-info/10 dark:bg-info/15 border border-info/25 dark:border-info/30 flex items-start gap-2">
            <Info className="w-5 h-5 shrink-0 mt-0.5 text-info dark:text-info" />
            <div className="space-y-1">
              <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Проверки непрерывности выключены
              </div>
              <p className="text-2xs leading-snug text-muted-foreground">
                Этап не выполнялся: и локальная, и ИИ-проверка сняты в настройках. Включите их в
                «Настройках» → «Библия и непрерывность» — тогда этап снова будет отмечен
                выполненным.
              </p>
            </div>
          </div>
        </div>
      </ModalShell>
    );
  }

  const toggle = (index: number) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const handleFixSelected = () => {
    if (!onApplyRevision) return;
    const continuityIssues = issues
      .filter((_, i) => selected.has(i))
      .map(issue => {
        const parts = [`[${issue.severity}] ${issue.issue}`];
        if (issue.explanation) parts.push(`Почему: ${issue.explanation}`);
        if (issue.suggestion) parts.push(`Как исправить: ${issue.suggestion}`);
        return parts.join(' ');
      });
    onApplyRevision({
      weaknesses: [],
      suggestions: [],
      continuityIssues,
      planGaps: [],
      betaPoints: [],
      styleNotes: [],
    });
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      size="2xl"
      icon={<ShieldCheck className="h-5 w-5" />}
      iconTone={result.hasIssues ? 'warning' : 'success'}
      title="Контроль непрерывности (Continuity Checker)"
      description={
        <>
          {`Проверка логической целостности для «${chapterTitle}»`}
          {chapterNote ? (
            <span
              className="mt-0.5 block text-2xs font-normal text-muted-foreground"
              data-testid="continuity-target-chapter"
            >
              Замечания относятся к главе {chapterNote}
            </span>
          ) : null}
        </>
      }
    >

        <div className="space-y-4 my-2">
          {/* Индикатор общего балла */}
          <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Индекс непротиворечивости
              </div>
              <p className="text-2xs text-muted-foreground">
                {result.hasIssues
                  ? 'Обнаружены потенциальные сюжетные или фактологические неувязки'
                  : 'Текст полностью согласуется с Библией мира и каноном'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`text-2xl font-black ${
                  result.score >= 80
                    ? 'text-success'
                    : result.score >= 50
                    ? 'text-warning'
                    : 'text-danger'
                }`}
              >
                {result.score}%
              </span>
            </div>
          </div>

          {/* Экономичный режим: ИИ-проверка выключена, локальная — работает.
              Обе выключены — это уже другая ветка (`result.skipped`). */}
          {continuityStructural && !continuityLlm && (
            <div className="p-3 rounded-2xl bg-info/10 dark:bg-info/15 border border-info/25 dark:border-info/30 text-2xs leading-snug text-info dark:text-info flex items-start gap-2">
              <Cpu className="w-4 h-4 shrink-0 mt-0.5 text-info dark:text-info" />
              <span>
                Показана только локальная проверка; включите ИИ-проверку в настройках для
                смысловых замечаний.
              </span>
            </div>
          )}

          {/* Замечания и проблемы */}
          {issues.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Обнаруженные аномалии ({issues.length})
                </div>
                {onApplyRevision && (
                  <button
                    onClick={() =>
                      setSelected(selected.size === issues.length ? new Set() : new Set(issues.map((_, i) => i)))
                    }
                    className="text-2xs text-primary dark:text-primary underline"
                  >
                    {selected.size === issues.length ? 'Снять все' : 'Отметить все'}
                  </button>
                )}
              </div>

              {issues.map((issue, idx) => {
                const isCrit = issue.severity === 'critical';
                const isWarn = issue.severity === 'warning';
                const isSelected = selected.has(idx);
                // Источник замечания: детерминированная проверка или ИИ (по умолчанию ИИ).
                const isLocal = (issue.source ?? 'llm') === 'local';

                return (
                  <div
                    key={idx}
                    className={`p-3.5 rounded-2xl border ${
                      isCrit
                        ? 'bg-danger/10 dark:bg-danger/15 border-danger/25 dark:border-danger/30'
                        : isWarn
                        ? 'bg-warning/10 dark:bg-warning/15 border-warning/25 dark:border-warning/30'
                        : 'bg-info/10 dark:bg-info/15 border-info/25 dark:border-info/30'
                    } space-y-1.5`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold text-xs min-w-0">
                        {onApplyRevision && (
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggle(idx)}
                            className="shrink-0"
                            aria-label={`Выбрать замечание ${idx + 1}`}
                          />
                        )}
                        {isCrit ? (
                          <XCircle className="w-4 h-4 text-danger shrink-0" />
                        ) : isWarn ? (
                          <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
                        ) : (
                          <Info className="w-4 h-4 text-info shrink-0" />
                        )}
                        <span className="text-zinc-900 dark:text-zinc-100 truncate">{issue.issue}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Badge
                          variant="outline"
                          title={
                            isLocal
                              ? 'Детерминированная проверка инвариантов и упоминаний — без обращения к ИИ'
                              : 'Смысловое замечание ИИ-проверки непрерывности'
                          }
                          className={`text-2xs font-bold rounded-lg shrink-0 gap-1 ${
                            isLocal
                              ? 'text-zinc-600 border-zinc-300 dark:text-zinc-300 dark:border-zinc-600'
                              : 'text-primary border-primary/25 dark:text-primary dark:border-primary/30'
                          }`}
                        >
                          {isLocal ? <Cpu className="w-2.5 h-2.5" /> : <Sparkles className="w-2.5 h-2.5" />}
                          {isLocal ? 'Локально' : 'ИИ'}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={`text-2xs uppercase font-bold rounded-lg shrink-0 ${
                            isCrit
                              ? 'text-danger border-danger/25'
                              : isWarn
                              ? 'text-warning border-warning/25'
                              : 'text-info border-info/25'
                          }`}
                        >
                          {issue.severity}
                        </Badge>
                      </div>
                    </div>

                    {issue.explanation && (
                      <p className="text-xs text-zinc-600 dark:text-muted-foreground pl-5">
                        {issue.explanation}
                      </p>
                    )}

                    {issue.suggestion && (
                      <div className="mt-1 pl-5 pt-1 border-t border-zinc-200/40 text-2xs text-primary dark:text-primary font-medium">
                        Совет по исправлению: {issue.suggestion}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-success/10 dark:bg-success/15 border border-success/25 dark:border-success/30 text-xs text-success dark:text-success flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-success shrink-0" />
              <span>Никаких критических противоречий в тексте главы не выявлено!</span>
            </div>
          )}

          {/* Позитивные моменты */}
          {result.positiveHighlights && result.positiveHighlights.length > 0 && (
            <div className="space-y-1.5 pt-2">
              <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider px-1">
                Сильные стороны логики и последовательности
              </div>
              <div className="space-y-1">
                {result.positiveHighlights.map((hl, i) => (
                  <div key={i} className="text-xs text-zinc-600 dark:text-muted-foreground flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" />
                    <span>{hl}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Один выход у модала — крестик шапки: «Закрыть» в подвале было тем же
            действием в двух местах. Здесь остаётся единственное действие самой
            проверки. */}
        {onApplyRevision && issues.length > 0 && (
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              onClick={handleFixSelected}
              disabled={isRevising || selected.size === 0}
              className="bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs gap-2 font-medium"
            >
              <Wand2 className="w-4 h-4" />
              {isRevising ? 'Переработка текста...' : `Исправить выбранное (${selected.size})`}
            </Button>
          </div>
        )}
    </ModalShell>
  );
};
