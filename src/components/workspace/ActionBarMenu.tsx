// icon-allow-file: PLAN в подменю и на доске сцен — один смысл «план/сцена», повтор осознан
import React, { useEffect, useState } from 'react';
import { useAgentConfigs } from '../../stores/useAgentConfigs';
import { useBookStore } from '../../stores/useBookStore';
import { hasBookFinale, isStoriesStructure } from '../../data/workTypes';
import { Button } from '../ui/button';
import { MenuHeading, MenuItem, SubTrigger } from './actionBarMenuParts';
import { ActionBarStyleVolumeMenu, VolumeSettingsModal } from './ActionBarStyleVolume';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { emitAppCommand, subscribeAppCommands } from '../../utils/commandBus';
import { BookSearchDialog } from './BookSearchDialog';
import { SceneBoardDialog } from './SceneBoardDialog';
import { WhyThisTextPanel } from './WhyThisTextPanel';
import { ImageStudioDialog } from './ImageStudioDialog';
import { resolveAgentMenuAction } from '../../utils/agentMenuAction';
import { useIssueNotify } from '../../hooks/useIssueNotify';
import { useUiDensity } from '../../hooks/useUiDensity';
import { setChapterNotifyMuted } from '../../utils/issueNotify';
import { AGENT_MENU_GROUPS } from '../../types/pipeline';
import type { GenerationChannel } from '../../types/book';
import { launchAgentChannel } from '../../utils/launchChannel';
import { TOUCH_ROW_H } from './workspaceChrome';
import { ASSIST_NO_CONTINUOUS_HINT } from './assistHint';
import { cn } from '@/lib/utils';
import type { PipelineStepDefinition } from './PipelineStepper';
import { CheckCheck, RefreshCw, ShieldCheck, Star, MessageSquare, FastForward, Bot, Flag, History, Save, GitBranch } from 'lucide-react';
import {
  ADD,
  AI_GENERATE,
  COVER,
  FINALE_AUDIT,
  ILLUSTRATION,
  MORE,
  PLAN,
  REVISION,
  SEARCH,
  STRUCTURE,
  STYLE,
  SUMMARY,
} from '../icons/semantics';

interface ActionBarMenuProps {
  /** Открытая глава — её тумблер уведомлений живёт в блоке «Глава». */
  chapterId: string | null;
  hasPlan: boolean;
  hasContent: boolean;
  isBusy: boolean;
  /** Этапы книги: пункт подменю делает этап текущим по агенту этапа. */
  stages: PipelineStepDefinition[];
  /** Сегмент канала сессии: показываем, куда уйдёт агент вне прогона. */
  sessionChannel: GenerationChannel;
  /** Настроен ли ключ API — честная подпись у «API». */
  hasKey: boolean;
  /** Единственный способ выбрать этап из меню — без запуска. */
  onSelectStage: (stageId: string) => void;
  onOpenBookScenario: () => void;
  /** Граф сюжета: единственный вход в нелинейность. */
  onOpenNarrativeGraph: () => void;
  /** Иллюстрации главы: подписи, «К тексту» и очистка сирот. */
  onOpenIllustrations: () => void;
  onRunCustomAgent: (agentId: string) => void;
  onOpenFinale: () => void;
  onOpenFinaleAudit: () => void;
  /** Непрерывная генерация: на `<md` живёт только здесь. */
  onOpenGenSettings: () => void;
  onOpenStyleSelector?: () => void;
  /** Контур «Я пишу сам»: пункт прогона недоступен с честной подписью. */
  assistantOnly?: boolean;
  /** Минимальная строка автора: только авторские действия и вход к помощникам. */
  soloAuthor?: boolean;
  /** ИИ скрыт режимом сложности/отсутствием подключения. */
  aiHidden?: boolean;
  onRevealHelpers?: () => void;
  compareOpen?: boolean;
  onToggleCompare?: () => void;
}

/**
 * Меню «…» — единственный дом вторичных действий строки рабочей зоны.
 *
 * Сюда уехало всё, что не является главным запуском этапа: генерация и сценарий
 * книги, граф сюжета, анализ, свои агенты, стиль с объёмом и действия главы
 * («История версий», «Сохранить сейчас»). Действия главы идут командами шины:
 * диалог истории и принудительное сохранение живут в `ChapterEditor`, который
 * владеет текстом и debounce, — состояние не тащим.
 *
 * **Внешнего чата здесь нет.** Запуск этапа в бесплатном чате — это канал
 * «Чат» в сегменте `Пайплайн | API | Чат` плюс главный чипс (`action-bar-primary`),
 * то есть тот же единственный вход запуска, просто другим маршрутом. Пункт меню
 * «Промпт этапа в чат…» был его второй копией и удалён.
 *
 * **Подменю не запускают этапов.** Раньше «Редактура», «Хранитель мира»,
 * «Критика», «Бета-читатель» и «Контроль непрерывности» жили здесь как кнопки
 * запуска — второй список того же действия рядом с чипсами, то есть второй
 * способ потратить токены. Теперь пункт агента **из этапов книги** делает этап
 * текущим (`onSelectStage`), а запуск один: главный чипс строки и
 * `Cmd/Ctrl+Enter` (см. инвариант «один запуск этапа» в `docs/ARCHITECTURE.md`).
 *
 * **Агент вне прогона.** Если агента в этапах книги нет, пункт больше не гаснет:
 * он помечен «вне прогона» и запускает этого агента сразу — тем же диспетчером,
 * что палитра команд (`emitAppCommand({ type: 'run-agent' })`), поэтому
 * встроенный агент идёт своим обработчиком, а не generic-путём своих агентов.
 * Решение «навигация или запуск» принимает `utils/agentMenuAction.ts`.
 */
export const ActionBarMenu: React.FC<ActionBarMenuProps> = ({
  chapterId,
  hasPlan,
  hasContent,
  isBusy,
  stages,
  sessionChannel,
  hasKey,
  onSelectStage,
  onOpenBookScenario,
  onOpenNarrativeGraph,
  onOpenIllustrations,
  onRunCustomAgent,
  onOpenFinale,
  onOpenFinaleAudit,
  onOpenGenSettings,
  onOpenStyleSelector,
  assistantOnly = false,
  soloAuthor = false,
  aiHidden = false,
  onRevealHelpers,
  compareOpen = false,
  onToggleCompare,
}) => {
  // Меню перечисляет агентов по именам/ролям: они одинаковы во всех наборах
  // (набор меняет текст промпта, а не состав агентов), поэтому берём базовый.
  const agentConfigs = useAgentConfigs();
  const customAgents = Object.values(agentConfigs).filter(a => !a.builtIn);
  // Сборник: книжный сценарий и финал книги недоступны — структуру рассказа
  // задаёт план внутри рассказа, а закрытый финал обеспечивают промпты набора.
  const currentBook = useBookStore(state => state.currentBook);
  const addStory = useBookStore(state => state.addStory);
  const isCollection = isStoriesStructure(currentBook);
  const bookFinaleAvailable = hasBookFinale(currentBook);
  // На `md+` прогон открывается иконочной кнопкой в строке действий — второй
  // вход здесь не нужен (одно действие = один вход). На телефоне иконки нет,
  // поэтому пункт меню остаётся. Источник «телефона» один — плотность.
  const { isCompact } = useUiDensity();
  const isDesktop = !isCompact;
  // Тот же тумблер, что `✕` на бейдже причин: одно состояние, два входа.
  const notifyPrefs = useIssueNotify();
  const chapterMuted = !!chapterId && notifyPrefs.mutedChapters.includes(chapterId);

  // Аудит промпта ведёт сюда по deep-link: те же поля, что в меню, но сразу на экране.
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sceneBoardOpen, setSceneBoardOpen] = useState(false);
  const [whyTextOpen, setWhyTextOpen] = useState(false);
  const [imageStudioOpen, setImageStudioOpen] = useState(false);
  useEffect(
    () =>
      subscribeAppCommands(command => {
        if (command.type === 'open-volume-settings') setVolumeOpen(true);
      }),
    []
  );

  /** Этап книги, который выполняет этот агент (id шага в книге произвольный). */
  const stageForAgent = (agentId: string): PipelineStepDefinition | null =>
    stages.find(step => step.agentId === agentId) ?? null;

  /**
   * Пункт подменю: этап книги делает текущим, агент вне этапов запускается сразу.
   * Что именно случится, решает `resolveAgentMenuAction` — компонент только
   * рендерит решение и зовёт существующие входы (навигация по этапу или команда
   * шины «запустить агента»).
   */
  const stageItem = (params: {
    agentId: string;
    icon: React.ReactNode;
    title: string;
    description: string;
    requiresContent?: boolean;
  }) => {
    const decision = resolveAgentMenuAction({
      stage: stageForAgent(params.agentId),
      agentId: params.agentId,
      description: params.description,
      isBusy,
      requiresContent: params.requiresContent,
      hasContent,
      channel: launchAgentChannel(currentBook, params.agentId, sessionChannel),
      hasKey,
    });
    return (
      <MenuItem
        icon={params.icon}
        title={params.title}
        description={decision.description}
        badge={decision.badge}
        disabled={decision.disabled}
        testId={`action-bar-agent-${params.agentId}`}
        onSelect={() => {
          if (decision.kind === 'stage' && decision.stageId) {
            onSelectStage(decision.stageId);
            return;
          }
          emitAppCommand({ type: 'run-agent', agentId: decision.agentId });
        }}
      />
    );
  };

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Дополнительные действия: генерация, проверки и правка, свои агенты, стиль и объём, глава"
            data-testid="action-bar-menu"
            className={cn(
              // «…» — третье действие: нейтральный hover приходит из `ghost`,
              // высота — одна с чипсами и соседними кнопками строки.
              'h-7 w-7 shrink-0 p-0',
              TOUCH_ROW_H
            )}
          >
            <MORE className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          // Меню выросло: «Изображение» и иллюстрации добавили пункты, и на
          // 900px нижний тумблер уведомлений уезжал за экран. Скролл внутри
          // меню оставляет все действия достижимыми, а не только верхние.
          className="max-h-[calc(100vh-4rem)] w-72 overflow-y-auto rounded-2xl p-1.5"
        >
          {soloAuthor ? (
            <>
              <MenuItem
                icon={<SEARCH className="h-4 w-4" />}
                title="Найти в книге"
                description="Поиск по тексту всех глав с переходом к цитате"
                testId="action-bar-book-search"
                onSelect={() => setSearchOpen(true)}
              />
              <MenuItem
                icon={<PLAN className="h-4 w-4" />}
                title="Доска сцен…"
                description="Карточки сцен: цель, поворот, решение и цена"
                testId="action-bar-scene-board"
                onSelect={() => setSceneBoardOpen(true)}
              />
              <MenuItem
                icon={<History className="h-4 w-4" />}
                title="История версий"
                description="Срезы текста главы: сравнить и откатить"
                testId="action-bar-chapter-history"
                onSelect={() => emitAppCommand({ type: 'open-chapter-history' })}
              />
              <MenuItem
                icon={<Save className="h-4 w-4" />}
                title="Сохранить сейчас"
                description="Записать текст главы сразу, не дожидаясь автосохранения"
                testId="action-bar-save-now"
                onSelect={() => emitAppCommand({ type: 'save-chapter-now' })}
              />
              <MenuItem
                icon={<STYLE className="h-4 w-4" />}
                title="Параметры главы и объёма…"
                description="Целевой объём, число глав и цель книги"
                testId="action-bar-volume-params"
                onSelect={() => setVolumeOpen(true)}
              />
              {!aiHidden && (
                <>
                  <DropdownMenuSeparator />
                  <MenuItem
                    icon={<Bot className="h-4 w-4 text-primary" />}
                    title="Помощники…"
                    description="Показать этапы ИИ: план, проверки, критику и мир"
                    testId="action-bar-reveal-helpers"
                    onSelect={() => onRevealHelpers?.()}
                  />
                </>
              )}
            </>
          ) : (
            <>

          <DropdownMenuSub>
            <SubTrigger icon={<AI_GENERATE className="h-4 w-4 text-primary" />} label="Генерация" />
            <DropdownMenuSubContent className="w-72 rounded-2xl p-1.5">
              <p className="px-2.5 pb-1 pt-2 text-2xs leading-snug text-muted-foreground">
                Пункт делает этап текущим — запуск у главного чипса строки
              </p>
              <MenuHeading>{AGENT_MENU_GROUPS.chapter}</MenuHeading>
              {stageItem({
                agentId: 'outliner',
                icon: <PLAN className="h-4 w-4" />,
                title: hasPlan ? 'Пересоздать план главы' : 'Создать план главы',
                description: 'Архитектор сюжета: структура на основе Библии и активных линий',
              })}
              {!isDesktop && (
                <MenuItem
                  icon={<FastForward className="h-4 w-4" />}
                  title="Непрерывная генерация…"
                  // Контур помощников: не «сломано», а «здесь прогонять нечего».
                  description={
                    assistantOnly
                      ? ASSIST_NO_CONTINUOUS_HINT
                      : 'Размер прогона, паузы, этапы и канал — книга пишется подряд'
                  }
                  disabled={isBusy || assistantOnly}
                  testId="action-bar-menu-continuous"
                  onSelect={onOpenGenSettings}
                />
              )}
              <DropdownMenuSeparator />
              <MenuHeading>{AGENT_MENU_GROUPS.book}</MenuHeading>
              {isCollection ? (
                // Вместо книжных действий — рассказ: единица сборника растёт
                // здесь, а «Сценарий книги» и финал книги сборнику не подходят.
                <MenuItem
                  icon={<ADD className="h-4 w-4" />}
                  title="Добавить рассказ"
                  description="Новый рассказ с одной главой — дальше план и текст"
                  disabled={isBusy}
                  testId="action-bar-menu-add-story"
                  onSelect={() => addStory()}
                />
              ) : (
                <>
                  <MenuItem
                    icon={<STRUCTURE className="h-4 w-4" />}
                    title="Сценарий книги…"
                    description="Какие главы входят в книгу и как они связаны друг с другом"
                    disabled={isBusy}
                    onSelect={onOpenBookScenario}
                  />
                  {bookFinaleAvailable && (
                    <>
                      <MenuItem
                        icon={<Flag className="h-4 w-4" />}
                        title="Финализировать книгу…"
                        description="Тип финала и план завершения по открытым сюжетным линиям"
                        disabled={isBusy}
                        onSelect={onOpenFinale}
                      />
                      <MenuItem
                        icon={<FINALE_AUDIT className="h-4 w-4" />}
                        title="Аудит финала…"
                        description="Проверка: закрыты ли линии и логичен ли финал"
                        disabled={isBusy}
                        onSelect={onOpenFinaleAudit}
                      />
                    </>
                  )}
                </>
              )}
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          {/* «Граф сюжета» переехал сюда с полосы значков правой области: это
              взгляд на форму книги, а не ещё один раздел контекста главы, и его
              место — рядом с остальными книжными действиями строки. */}
          <MenuItem
            icon={<GitBranch className="h-4 w-4" />}
            title="Граф сюжета…"
            description="Развилки, вариантные главы и слияния линий — откроется в «Мир → Сюжет»"
            testId="action-bar-narrative-graph"
            onSelect={onOpenNarrativeGraph}
          />

          {/* Иллюстрации переехали из полосы значков правой области сюда: подпись,
              «К тексту» и очистка сирот нужны редко, а значок занимал место рядом
              с «Планом» и «Правками». Вставка картинки осталась в панели
              форматирования и в тексте. */}
          <MenuItem
            icon={<ILLUSTRATION className="h-4 w-4" />}
            title="Иллюстрации главы…"
            description="Подписи, переход к картинке в тексте и очистка неиспользуемых"
            testId="action-bar-illustrations"
            onSelect={onOpenIllustrations}
          />
          <MenuItem
            icon={<ILLUSTRATION className="h-4 w-4" />}
            title="Изображение…"
            description="Кадр для главы, персонажа, локации или предмета — локально или файлом"
            testId="action-bar-image-studio"
            onSelect={() => setImageStudioOpen(true)}
          />

          <DropdownMenuSub>
            <SubTrigger
              icon={<REVISION className="h-4 w-4 text-muted-foreground" />}
              label="Проверки и правка"
            />
            <DropdownMenuSubContent className="w-72 rounded-2xl p-1.5">
              <p className="px-2.5 pb-1 pt-2 text-2xs leading-snug text-muted-foreground">
                Пункт делает этап текущим — запуск у главного чипса. Агент вне прогона запускается
                сразу
              </p>
              <MenuItem
                icon={<SUMMARY className="h-4 w-4 text-muted-foreground" />}
                title="Почему текст такой…"
                description="Профиль, запреты главы, блоки промпта, модели и проверки"
                testId="action-bar-why-text"
                onSelect={() => setWhyTextOpen(true)}
              />
              <DropdownMenuSeparator />
              {!hasContent && (
                <p className="px-2.5 py-2 text-2xs leading-snug text-muted-foreground">
                  Сначала напишите текст — проверки станут доступны.
                </p>
              )}
              <MenuHeading>{AGENT_MENU_GROUPS.editing}</MenuHeading>
              {stageItem({
                agentId: 'editor',
                icon: <CheckCheck className="h-4 w-4" />,
                title: 'Редактура',
                description: 'Стилистический редактор: слог, повторы, канцелярит',
                requiresContent: true,
              })}
              {stageItem({
                agentId: 'entityExtractor',
                icon: <RefreshCw className="h-4 w-4" />,
                title: 'Обновить Библию мира',
                description: 'Хранитель мира: персонажи, предметы, локации, линии',
                requiresContent: true,
              })}
              {stageItem({
                agentId: 'continuityChecker',
                icon: <ShieldCheck className="h-4 w-4" />,
                title: 'Контроль непрерывности',
                description: 'Поиск противоречий с каноном и хронологией',
                requiresContent: true,
              })}
              <DropdownMenuSeparator />
              <MenuHeading>{AGENT_MENU_GROUPS.critique}</MenuHeading>
              {stageItem({
                agentId: 'betaReader',
                icon: <MessageSquare className="h-4 w-4" />,
                title: 'Бета-читатель',
                description: 'Честный отзыв первого читателя: что увлекает, где провисает',
                requiresContent: true,
              })}
              {stageItem({
                agentId: 'critic',
                icon: <Star className="h-4 w-4" />,
                title: 'Литературная критика',
                description: 'Темп, диалоги и эмоции, конкретные зоны роста',
                requiresContent: true,
              })}
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          {customAgents.length > 0 && (
            <DropdownMenuSub>
              <SubTrigger icon={<Bot className="h-4 w-4 text-muted-foreground" />} label="Свои агенты" />
              <DropdownMenuSubContent className="w-72 rounded-2xl p-1.5">
                <MenuHeading>{AGENT_MENU_GROUPS.custom}</MenuHeading>
                {customAgents.map(agent => (
                  <MenuItem
                    key={agent.id}
                    icon={<Bot className="h-4 w-4" />}
                    title={agent.name}
                    description={agent.description || agent.role}
                    disabled={isBusy}
                    onSelect={() => onRunCustomAgent(agent.id)}
                  />
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}

          <DropdownMenuSeparator />

          {/* «Стиль и объём»: стиль, объём главы, число глав и финал. SubContent
              рендерится внутри корневого Content и сам гасит close-auto-focus,
              поэтому инпуты объёма и числа глав редактируются без закрытия. */}
          <DropdownMenuSub>
            <SubTrigger icon={<STYLE className="h-4 w-4 text-primary" />} label="Стиль и объём" />
            <DropdownMenuSubContent className="w-72 rounded-2xl p-1.5">
              <ActionBarStyleVolumeMenu onOpenStyleSelector={onOpenStyleSelector} />
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSeparator />

          {/* Обложка книги: тот же диалог, что и с карточки в «Проектах». */}
          <MenuItem
            icon={<COVER className="h-4 w-4" />}
            title="Обложка…"
            description="Изображение, текст поверх и промпт для генератора изображений"
            testId="action-bar-cover"
            onSelect={() => emitAppCommand({ type: 'open-cover' })}
          />

          <DropdownMenuSeparator />

          {/* ── Глава: действия, которые раньше жили в шапке редактора ─────── */}
          <MenuHeading>Глава</MenuHeading>
          <MenuItem
            icon={<SEARCH className="h-4 w-4" />}
            title="Найти в книге"
            description="Поиск по тексту всех глав с переходом к цитате"
            testId="action-bar-book-search"
            onSelect={() => setSearchOpen(true)}
          />
          <MenuItem
            icon={<PLAN className="h-4 w-4" />}
            title="Доска сцен…"
            description="Карточки сцен всех глав: цель, поворот, решение и цена"
            testId="action-bar-scene-board"
            onSelect={() => setSceneBoardOpen(true)}
          />
          <MenuItem
            icon={<STRUCTURE className="h-4 w-4" />}
            title={compareOpen ? 'Выйти из сравнения глав' : 'Две главы'}
            description="Две главы рядом: редактирование, подсветка различий и синхронная прокрутка"
            testId="action-bar-compare-chapters"
            onSelect={() => onToggleCompare?.()}
          />
          <MenuItem
            icon={<History className="h-4 w-4" />}
            title="История версий"
            description="Последние срезы текста: сравнить и откатить"
            testId="action-bar-chapter-history"
            onSelect={() => emitAppCommand({ type: 'open-chapter-history' })}
          />
          <MenuItem
            icon={<Save className="h-4 w-4" />}
            title="Сохранить сейчас"
            description="Не ждать автосохранения — записать текст сразу"
            testId="action-bar-save-now"
            onSelect={() => emitAppCommand({ type: 'save-chapter-now' })}
          />
          <DropdownMenuCheckboxItem
            checked={chapterMuted}
            disabled={!chapterId}
            // Пункт-переключатель: галочка и `aria-checked` — одно состояние с
            // `✕` на бейдже причин.
            onCheckedChange={checked => chapterId && setChapterNotifyMuted(chapterId, checked)}
            data-testid="action-bar-issue-notify-chapter"
            className="rounded-xl px-2.5 py-2 pl-8 text-xs font-medium text-zinc-800 dark:text-zinc-100"
          >
            Не уведомлять о предупреждениях этой главы
          </DropdownMenuCheckboxItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <VolumeSettingsModal open={volumeOpen} onOpenChange={setVolumeOpen} />
      {currentBook && (
        <BookSearchDialog open={searchOpen} onOpenChange={setSearchOpen} book={currentBook} />
      )}
      {currentBook && (
        <SceneBoardDialog
          open={sceneBoardOpen}
          onOpenChange={setSceneBoardOpen}
          book={currentBook}
        />
      )}
      {currentBook && (
        <WhyThisTextPanel open={whyTextOpen} onOpenChange={setWhyTextOpen} chapterId={chapterId} />
      )}
      {currentBook && (
        <ImageStudioDialog open={imageStudioOpen} onOpenChange={setImageStudioOpen} />
      )}
    </>
  );
};
