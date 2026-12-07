import React, { useEffect, useMemo, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Button } from '../ui/button';
import { ExternalPromptDialog } from '../workspace/ExternalPromptDialog';
import { buildBibleCompactorChatTask, entityKindLabel } from '../../agents/runner';
import {
  applyCompactionResult,
  collectCompactionTargets,
  type CompactionTarget,
} from '../../utils/bibleCompaction';
import { showInfo, showSuccess } from '../../utils/toast';
import type { BibleCompactionResult } from '../../types/agent';
import type { ParsedExternalResponse } from '../../utils/externalPrompt';

interface BibleCompactionChatProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Сжатие Библии во внешнем чате: одна сущность — один промпт.
 *
 * Проход пошаговый, а не «всё сразу»: ответ на каждую сущность автор вставляет
 * сам, поэтому «Применить и следующая» / «Пропустить» / «Стоп» — три честных
 * исхода. Список целей фиксируется на открытии: применённая сущность перестаёт
 * нуждаться в сжатии, и живой пересчёт сдвигал бы очередь под руками.
 */
export const BibleCompactionChat: React.FC<BibleCompactionChatProps> = ({ open, onClose }) => {
  const book = useBookStore(state => state.currentBook);
  const [targets, setTargets] = useState<CompactionTarget[]>([]);
  const [index, setIndex] = useState(0);
  const [applied, setApplied] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [parseError, setParseError] = useState<string | null>(null);

  // Новая сессия — новый список и чистые счётчики.
  useEffect(() => {
    if (!open) return;
    const current = useBookStore.getState().currentBook;
    setTargets(current ? collectCompactionTargets(current.entities) : []);
    setIndex(0);
    setApplied(0);
    setSkipped(0);
    setParseError(null);
  }, [open]);

  const target = targets[index];

  const task = useMemo(() => {
    if (!book || !target) return null;
    return buildBibleCompactorChatTask(book, target.entity, target.type);
  }, [book, target]);

  /**
   * Запись результата в книгу. Сущность берётся из стора заново: пока автор
   * вставлял ответ, её могли поправить вручную, и запись по снимку затёрла бы
   * правку.
   */
  const writeEntity = (source: CompactionTarget, result: BibleCompactionResult) => {
    const store = useBookStore.getState();
    const entities = store.currentBook?.entities;
    if (!entities) return;
    switch (source.type) {
      case 'character': {
        const current = entities.characters.find(item => item.id === source.entity.id);
        if (current) store.updateCharacter(applyCompactionResult(current, result));
        break;
      }
      case 'location': {
        const current = entities.locations.find(item => item.id === source.entity.id);
        if (current) store.updateLocation(applyCompactionResult(current, result));
        break;
      }
      case 'item': {
        const current = entities.items.find(item => item.id === source.entity.id);
        if (current) store.updateItem(applyCompactionResult(current, result));
        break;
      }
      case 'plotLine': {
        const current = entities.plotLines.find(item => item.id === source.entity.id);
        if (current) store.updatePlotLine(applyCompactionResult(current, result));
        break;
      }
    }
  };

  const finish = (compacted: number, total: number) => {
    if (compacted > 0) showSuccess(`Сжато описаний: ${compacted} из ${total}`);
    else showInfo('Ни одна сущность не сжата: ответы не применились, данные остались прежними.');
    onClose();
  };

  /** Переход к следующей сущности; на последней — завершение прохода. */
  const advance = (nextApplied: number, nextSkipped: number) => {
    const nextIndex = index + 1;
    if (nextIndex >= targets.length) {
      setApplied(nextApplied);
      setSkipped(nextSkipped);
      finish(nextApplied, targets.length);
      return;
    }
    setApplied(nextApplied);
    setSkipped(nextSkipped);
    setIndex(nextIndex);
    setParseError(null);
  };

  const handleApply = (parsed: ParsedExternalResponse) => {
    if (!task || !target) return;
    const raw = parsed.text ?? (parsed.json !== undefined ? JSON.stringify(parsed.json) : '');
    const result = task.parse(raw);
    if (!result) {
      // Ответ не разобран — сущность не трогаем и очередь не двигаем.
      setParseError('формат ответа не совпал со схемой агента');
      return;
    }
    writeEntity(target, result);
    advance(applied + 1, skipped);
  };

  const handleSkip = () => {
    if (!target) return;
    advance(applied, skipped + 1);
  };

  if (!open || !target || !task) return null;

  const notice = `Сущность ${index + 1} из ${targets.length} · ${entityKindLabel(
    target.type
  ).toLowerCase()} «${target.entity.name}» · сжато ${applied}, пропущено ${skipped}`;

  return (
    <ExternalPromptDialog
      // Ключ по сущности: поле ответа не должно приходить с прошлым текстом.
      key={`${target.type}:${target.entity.id}`}
      open
      onClose={() => {
        setParseError(null);
        finish(applied, targets.length);
      }}
      testId="bible-compaction-chat"
      agentName={task.agentName}
      agentId={task.agentId}
      systemPrompt={task.systemPrompt}
      userPrompt={task.userPrompt}
      responseFormat={task.responseFormat}
      notice={parseError ? `${notice}\nОтвет не разобран: ${parseError}` : notice}
      applyLabel={index + 1 >= targets.length ? 'Применить и закончить' : 'Применить и следующая'}
      continueLabel={null}
      extraActions={
        <Button
          type="button"
          variant="ghost"
          className="rounded-xl text-muted-foreground"
          onClick={handleSkip}
        >
          Пропустить
        </Button>
      }
      onApply={handleApply}
    />
  );
};
