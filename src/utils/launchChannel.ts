/**
 * Канал ручного запуска: **единственный** шов, где сессия встречается с
 * резолверами (ARCHITECTURE §6).
 *
 * Зачем отдельный модуль, а не чтение стора внутри резолверов. Соблазн —
 * заставить `resolveStageChannel`/`resolveMetaChannel` самим читать
 * `useManualChannelStore` — проводит сессию туда, где описывается **конфигурация**
 * (карточка этапа, список служебных агентов, валидация пайплайна). Там сессия не
 * применяется: справка должна говорить, что случится при прогоне, а не что
 * выбрано в строке действий. Поэтому резолверы остались чистыми (сессия приходит
 * аргументом, как `resolveMetaChannel` умеет с самого начала), а стор читает
 * только этот модуль.
 *
 * Приоритет один и тот же по всему приложению (первый непустой):
 *
 * 1. явный выбор пользователя в этом месте (сегмент диалога или мастера);
 * 2. сегмент сессии рабочей зоны (`api`/`external`);
 * 3. привычка места (`getLibraryImportChannel()`, `prefs.channel`) или провенанс
 *    книги (`generationConfig.channel`, режим этапа);
 * 4. настройка приложения (`defaultStageChannel`);
 * 5. поправка на ключ: нет ключа — API не предлагается молча.
 *
 * «Пайплайн» в сессии означает «как настроено» — то есть пункты 3–4.
 *
 * Два способа чтения, оба осознанные:
 *
 *  - **решение в момент клика** — без аргумента: `getSessionChannel()`
 *    (`getState`, без подписки), чтобы кнопка и прогон видели один выбор;
 *  - **показ «куда уйдёт» на экране** — компонент подписывается на
 *    `useManualChannelStore(s => s.channel)` и передаёт значение третьим
 *    аргументом. Иначе надпись не обновится при переключении сегмента.
 */
import type { Book, GenerationChannel } from '../types/book';
import type { PipelineStage } from '../types/pipeline';
import { useManualChannelStore } from '../stores/useManualChannelStore';
import { resolveAgentChannel, resolveStageChannel, resolveWorldChannel } from './pipelineResolve';
import { resolveMetaChannel } from './metaChannel';
import { resolveDefaultStageChannel } from './stageChannelDefaults';

/** Сегмент сессии как есть: `pipeline`, `api` или `external`. */
export function getSessionChannel(): GenerationChannel {
  return useManualChannelStore.getState().channel;
}

/**
 * Канал «по умолчанию с поправкой на сессию»: явный сегмент сильнее настройки.
 *
 * Нужен входам, у которых нет провенанса книги (мастер книги, замысел,
 * проработка брифа): там решает настройка приложения, но «работаю через чат»
 * должно её перебивать.
 */
export function sessionOrDefaultChannel(
  session: GenerationChannel = getSessionChannel()
): 'api' | 'external' {
  if (session === 'api' || session === 'external') return session;
  return resolveDefaultStageChannel();
}

/** Канал этапа для ручного запуска: сессия → канал прогона → режим этапа. */
export function launchStageChannel(
  stage: PipelineStage,
  book: Book | null | undefined,
  session: GenerationChannel = getSessionChannel()
): 'api' | 'external' {
  return resolveStageChannel(stage, book, session);
}

/** Канал агента (пункт меню, палитра, свой агент): сессия → провенанс → настройка. */
export function launchAgentChannel(
  book: Book | null | undefined,
  agentId: string,
  session: GenerationChannel = getSessionChannel()
): 'api' | 'external' {
  return resolveAgentChannel(book, agentId, session);
}

/** Канал служебного агента: сессия → канал прогона → настройка агента. */
export function launchMetaChannel(
  book: Book | null | undefined,
  agentId: string,
  session: GenerationChannel = getSessionChannel()
): 'api' | 'external' {
  return resolveMetaChannel(book, agentId, session);
}

/** Канал этапа «Мир»: `null` — этапа в прогоне нет. */
export function launchWorldChannel(
  book: Book | null | undefined,
  session: GenerationChannel = getSessionChannel()
): 'api' | 'external' | null {
  return resolveWorldChannel(book, session);
}
