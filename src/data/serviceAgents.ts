/**
 * Реестр служебных агентов: кто ещё работает в книге, кроме выбранных этапов.
 *
 * Автор выбирает три этапа — а в главе срабатывают ещё паспорт главы, компактор
 * Библии, архитектор и адаптер. Раньше они жили строкой «архитектор, адаптер,
 * компактор…» в свёрнутой секции, то есть были невидимы там, где принимаются
 * решения (пайплайны, мастер, монитор прогона).
 *
 * Имена и роли здесь **не дублируются**: они берутся из дефолтов служебных
 * агентов (`getMetaAgentDefaults`). Этот файл отвечает только за два факта,
 * которых в промптах нет: к какой группе агент относится и когда запускается.
 * Полноту реестра держит `utils/__tests__/serviceAgents.test.ts` — каждый
 * `MetaAgentId` описан ровно один раз.
 */
import type { MetaAgentId } from '../types/agent';
import { getMetaAgentDefaults } from '../agents/prompts/defaults';

/** Когда служебный агент срабатывает по отношению к прогону. */
type ServiceAgentGroup = 'before-run' | 'during-run' | 'outside-run';

interface ServiceAgentEntry {
  id: MetaAgentId;
  group: ServiceAgentGroup;
  /** Когда запускается — одна строка для пайплайнов, мастера и монитора. */
  when: string;
}

/** Группы в порядке показа: сначала то, что готовит прогон, потом фон, потом ручное. */
export const SERVICE_AGENT_GROUPS: Array<{ id: ServiceAgentGroup; label: string }> = [
  { id: 'before-run', label: 'Перед прогоном' },
  { id: 'during-run', label: 'Во время прогона, автоматически' },
  { id: 'outside-run', label: 'Вне прогона' },
];

export const SERVICE_AGENTS: ServiceAgentEntry[] = [
  // Перед прогоном: книга и её промпты готовятся до первой главы.
  {
    id: 'bookArchitect',
    group: 'before-run',
    when: 'При создании книги: список глав и планы',
  },
  {
    id: 'briefSeeder',
    group: 'before-run',
    when: 'Из брифа: разворачивает главы, персонажей и локации',
  },
  {
    id: 'promptAdapter',
    group: 'before-run',
    when: 'До первой генерации: адаптирует промпты под книгу',
  },
  // Во время прогона: срабатывают сами, без выбора этапа.
  {
    id: 'chapterMeta',
    group: 'during-run',
    when: 'После прозы: название, итог и идеи главы — следующим главам',
  },
  {
    id: 'bibleCompactor',
    group: 'during-run',
    when: 'Когда Библия растёт: сжимает канон без потери фактов',
  },
  {
    id: 'finalizer',
    group: 'during-run',
    when: 'В диалоге «Финал» по кнопке: план завершения (прогон лишь ставит паузу)',
  },
  {
    id: 'finaleAuditor',
    group: 'during-run',
    when: 'В диалоге «Финал» по кнопке: аудит написанного финала (прогон лишь ставит паузу)',
  },
  // Вне прогона: ручные и вспомогательные задачи.
  {
    id: 'bookIdeaInventor',
    group: 'outside-run',
    when: '«Придумать с ИИ»: варианты идеи книги',
  },
  {
    id: 'ideaDeveloper',
    group: 'outside-run',
    when: 'Развитие идеи: логлайн и замысел в мастере',
  },
  {
    id: 'briefGriller',
    group: 'outside-run',
    when: 'Grill брифа: уточняющие вопросы по красной зоне в мастере',
  },
  {
    id: 'styleSecretary',
    group: 'outside-run',
    when: 'Настройка стиля: инструкция из выбранных авторов',
  },
  {
    id: 'workSummarizer',
    group: 'outside-run',
    when: 'Саммари произведения для карточки книги',
  },
  {
    id: 'coverArtist',
    group: 'outside-run',
    when: 'Обложка: промпт иллюстрации под книгу',
  },
  {
    id: 'illustrationArtist',
    group: 'outside-run',
    when: 'Иллюстрация главы или сущности: промпт кадра',
  },
  {
    id: 'importAnalyst',
    group: 'outside-run',
    when: 'Импорт книги: разбор пачек глав из файла',
  },
  {
    id: 'importMetaAnalyst',
    group: 'outside-run',
    when: 'Импорт книги: название, жанр и структура',
  },
  {
    id: 'proofreader',
    group: 'outside-run',
    when: 'Вычитка: орфография и пунктуация главы по кнопке или перед экспортом',
  },
];

/** Имя агента и его роль — из дефолтов промптов, а не из этого файла. */
export function serviceAgentInfo(id: MetaAgentId): { name: string; role: string } {
  const config = getMetaAgentDefaults()[id];
  return { name: config?.name ?? id, role: config?.role ?? '' };
}

/** Агенты, которые срабатывают во время прогона: из них собираются чипсы монитора. */
export const RUN_SERVICE_AGENT_IDS: string[] = SERVICE_AGENTS.filter(
  entry => entry.group === 'during-run'
).map(entry => entry.id);

/** Быстрый поиск: служебный ли это агент и что он делает. */
export const SERVICE_AGENT_BY_ID: Record<string, ServiceAgentEntry> = Object.fromEntries(
  SERVICE_AGENTS.map(entry => [entry.id, entry])
);
