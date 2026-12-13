import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  AppCommand,
  COMMAND_KINDS,
  emitAppCommand,
  subscribeAppCommands,
} from '../commandBus';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Все UI-исходники: обработчик команды может жить в любом компоненте. */
function collectUiSources(dir = SRC, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry !== '__tests__') collectUiSources(full, out);
      continue;
    }
    if (entry.endsWith('.tsx') || entry.endsWith('.ts')) out.push(readFileSync(full, 'utf8'));
  }
  return out;
}

/** Дренирует очередь шины: подписка-отписка без обработки команд. */
function drainQueue(): void {
  const unsubscribe = subscribeAppCommands(() => {});
  unsubscribe();
}

describe('commandBus', () => {
  it('delivers a command to an active subscriber', () => {
    const received: AppCommand[] = [];
    const unsubscribe = subscribeAppCommands(cmd => received.push(cmd));

    emitAppCommand({ type: 'run-agent', agentId: 'writer' });

    expect(received).toEqual([{ type: 'run-agent', agentId: 'writer' }]);
    unsubscribe();
  });

  it('defers a command until the first subscriber appears', () => {
    drainQueue();
    emitAppCommand({ type: 'run-agent', agentId: 'critic' });
    emitAppCommand({ type: 'switch-chapter', chapterId: 'c-2' });

    const received: AppCommand[] = [];
    const unsubscribe = subscribeAppCommands(cmd => received.push(cmd));

    expect(received).toEqual([
      { type: 'run-agent', agentId: 'critic' },
      { type: 'switch-chapter', chapterId: 'c-2' },
    ]);
    unsubscribe();
  });

  it('queues commands again after the last subscriber leaves', () => {
    drainQueue();
    const received: AppCommand[] = [];
    const unsubscribe = subscribeAppCommands(cmd => received.push(cmd));
    unsubscribe();

    emitAppCommand({ type: 'run-agent', agentId: 'editor' });
    expect(received).toEqual([]);

    const unsubscribeAgain = subscribeAppCommands(cmd => received.push(cmd));
    expect(received).toEqual([{ type: 'run-agent', agentId: 'editor' }]);
    unsubscribeAgain();
  });

  it('stops delivering to an unsubscribed handler', () => {
    drainQueue();
    const first: AppCommand[] = [];
    const second: AppCommand[] = [];
    const unsubscribeFirst = subscribeAppCommands(cmd => first.push(cmd));
    const unsubscribeSecond = subscribeAppCommands(cmd => second.push(cmd));

    emitAppCommand({ type: 'run-agent', agentId: 'writer' });
    unsubscribeFirst();
    emitAppCommand({ type: 'run-agent', agentId: 'reviser' });

    expect(first).toEqual([{ type: 'run-agent', agentId: 'writer' }]);
    expect(second).toHaveLength(2);
    unsubscribeSecond();
  });

  it('доставляет open-library-import из очереди до подписки', () => {
    drainQueue();
    emitAppCommand({
      type: 'open-library-import',
      request: { kind: 'genres', mode: 'enrich', targets: ['Детектив'], origin: 'library-row' },
    });

    const received: AppCommand[] = [];
    const unsubscribe = subscribeAppCommands(cmd => received.push(cmd));

    expect(received).toEqual([
      {
        type: 'open-library-import',
        request: { kind: 'genres', mode: 'enrich', targets: ['Детектив'], origin: 'library-row' },
      },
    ]);
    unsubscribe();
  });

  it('сохраняет workshop-payload у open-agent-tab', () => {
    const received: AppCommand[] = [];
    const unsubscribe = subscribeAppCommands(cmd => received.push(cmd));

    emitAppCommand({
      type: 'open-agent-tab',
      tab: 'external',
      workshop: { tab: 'wrapper', target: { kind: 'agent', agentId: 'writer' } },
    });

    expect(received).toEqual([
      {
        type: 'open-agent-tab',
        tab: 'external',
        workshop: { tab: 'wrapper', target: { kind: 'agent', agentId: 'writer' } },
      },
    ]);
    unsubscribe();
  });

  it('доставляет open-api-settings', () => {
    const received: AppCommand[] = [];
    const unsubscribe = subscribeAppCommands(cmd => received.push(cmd));

    emitAppCommand({ type: 'open-api-settings' });

    expect(received).toEqual([{ type: 'open-api-settings' }]);
    unsubscribe();
  });

  it('доставляет open-api-stats', () => {
    const received: AppCommand[] = [];
    const unsubscribe = subscribeAppCommands(cmd => received.push(cmd));

    emitAppCommand({ type: 'open-api-stats' });

    expect(received).toEqual([{ type: 'open-api-stats' }]);
    unsubscribe();
  });

  it('доставляет open-local-models из очереди до подписки', () => {
    drainQueue();
    emitAppCommand({ type: 'open-local-models' });

    const received: AppCommand[] = [];
    const unsubscribe = subscribeAppCommands(cmd => received.push(cmd));

    expect(received).toEqual([{ type: 'open-local-models' }]);
    unsubscribe();
  });

  it('сохраняет секцию у open-settings', () => {
    const received: AppCommand[] = [];
    const unsubscribe = subscribeAppCommands(cmd => received.push(cmd));

    emitAppCommand({ type: 'open-settings', section: 'errors' });

    expect(received).toEqual([{ type: 'open-settings', section: 'errors' }]);
    unsubscribe();
  });

  it('доставляет open-new-book', () => {
    const received: AppCommand[] = [];
    const unsubscribe = subscribeAppCommands(cmd => received.push(cmd));

    emitAppCommand({ type: 'open-new-book' });

    expect(received).toEqual([{ type: 'open-new-book' }]);
    unsubscribe();
  });
});

/**
 * Страж полноты: каждая команда шины обязана иметь обработчик в UI-слое.
 * Новая команда, добавленная в `COMMAND_KINDS` и нигде не обработанная, роняет
 * этот тест — вместо «нажал, ничего не произошло» через полгода.
 */
describe('commandBus — покрытие обработчиками', () => {
  const sources = collectUiSources();

  for (const kind of Object.keys(COMMAND_KINDS)) {
    it(`команда «${kind}» обработана в UI`, () => {
      const handlerPattern = new RegExp(`command\\.type === '${kind}'`);
      expect(sources.some(text => handlerPattern.test(text))).toBe(true);
    });
  }
});
