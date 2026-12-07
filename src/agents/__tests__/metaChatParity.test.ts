import { describe, expect, it } from 'vitest';
import { makeBook, makeChapter } from '../../test/factories/book';
import {
  buildBibleCompactorChatTask,
  buildChapterMetaChatTask,
  buildFinaleAuditChatTask,
  buildFinalizerChatTask,
  buildStyleSecretaryChatTask,
  rawChapterMetaUserPrompt,
} from '../runner/metaChatTasks';
import {
  buildFinaleAuditUserPrompt,
  buildFinalePlanUserPrompt,
} from '../runner/finaleAgents';
import { buildBibleCompactionUserPrompt } from '../runner/bibleCompactor';
import type { CompactableEntity } from '../runner/bibleCompactor';
import { buildStyleSecretaryUserPrompt } from '../runner/styleAgents';
import { normalizeMaxOpenThreads } from '../../types/finale';

/**
 * Паритет каналов: чат и API берут один user-билдер.
 *
 * Тест ловит именно расхождение текста задания — самую тихую форму «в чате
 * просят одно, в API другое». Промпт-обёртка (шаблон чата) намеренно не
 * сравнивается: она про доставку, а не про задание.
 */
describe('служебные агенты: чат и API просят одно и то же', () => {
  const book = makeBook();
  const chapter = makeChapter({ content: 'Проза главы для проверки паритета.' });
  const threads = normalizeMaxOpenThreads(0);

  it('финализатор', () => {
    const task = buildFinalizerChatTask(book, 'closed', 0);
    expect(task.userPrompt).toBe(buildFinalePlanUserPrompt(book, 'closed', threads));
    expect(task.responseFormat).toBe('json');
    expect(task.agentId).toBe('finalizer');
  });

  it('аудитор финала', () => {
    const task = buildFinaleAuditChatTask(book, 'closed', 0);
    expect(task.userPrompt).toBe(
      buildFinaleAuditUserPrompt(book, 'closed', threads)
    );
    expect(task.agentId).toBe('finaleAuditor');
  });

  it('сжатие Библии', () => {
    const entity = {
      id: 'c1',
      name: 'Иван',
      description: 'Герой.',
      details: 'Длинный лор.',
      canonFacts: [],
    } as unknown as CompactableEntity;
    const task = buildBibleCompactorChatTask(book, entity, 'character');
    expect(task.userPrompt).toBe(buildBibleCompactionUserPrompt(entity, 'character'));
    // Разбор — общей Zod-схемой: мусор не должен «примениться частично».
    expect(task.parse('не json')).toBeNull();
    expect(task.parse(JSON.stringify({ description: 'Короткая сводка героя.' }))).not.toBeNull();
  });

  it('секретарь стиля', () => {
    const task = buildStyleSecretaryChatTask(book, chapter);
    expect(task.userPrompt).toBe(buildStyleSecretaryUserPrompt(book, chapter));
    expect(task.agentId).toBe('styleSecretary');
  });

  it('паспорт главы', () => {
    const task = buildChapterMetaChatTask(book, chapter, 5);
    expect(task.userPrompt).toBe(rawChapterMetaUserPrompt(book, chapter, 5));
    expect(task.agentId).toBe('chapterMeta');
  });
});
