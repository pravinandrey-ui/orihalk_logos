import type { Dispatch, FC, SetStateAction } from 'react';
import { AlignLeft, BookOpen, ListChecks, Sparkles } from 'lucide-react';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { ChapterVolumeFields } from '../../workspace/ChapterVolumeFields';
import { WizardOptionSegments } from './WizardOptionSegments';
import { WizardTile, WizardTileGrid } from './WizardTile';
import type { BookKind, ChapterWordRange } from '../../../types/book';
import { STORY_CHAPTER_COUNT_MAX, formatChapterWordRange } from '../../../utils/chapterVolume';
import type { ChapterTokenEstimate } from '../../../utils/tokenEstimate';
import {
  AUTHOR_SHEET_CHARS,
  estimateCharacters,
  formatAuthorSheets,
  formatGrouped,
} from '../../../utils/volumeCounters';
import { formatCompactNumber } from '../../../utils/numbers';
import { countLabel } from '../../../utils/pluralize';
import {
  COLLECTION_CHAPTERS_PER_STORY_MAX,
  COLLECTION_CHAPTERS_PER_STORY_MIN,
  COLLECTION_STORY_MAX,
  COLLECTION_STORY_MIN,
} from '../../../utils/collectionDefaults';

interface WizardStepScopeProps {
  /** Тип произведения: для рассказа шаг упрощается до «Объём». */
  kind: BookKind;
  targetChapterCount: number;
  setTargetChapterCount: Dispatch<SetStateAction<number>>;
  outlineMode: 'agent' | 'manual';
  setOutlineMode: Dispatch<SetStateAction<'agent' | 'manual'>>;
  chapterWordRange: ChapterWordRange;
  setChapterWordRange: Dispatch<SetStateAction<ChapterWordRange>>;
  /** Сборник: сколько рассказов и сколько глав в рассказе. */
  storyCount: number;
  setStoryCount: Dispatch<SetStateAction<number>>;
  chaptersPerStory: number;
  setChaptersPerStory: Dispatch<SetStateAction<number>>;
  /**
   * Расход на одну главу (`estimateChapterTokens`). Производные цифры шага
   * считаются **из него**, а не второй формулой: «токены одного прогона» —
   * тот же расчёт, что видит автор на «Запуске».
   */
  tokenEstimate: ChapterTokenEstimate;
}

/**
 * Шаг «Объём и план» — та же сетка плиток, что на первом и четвёртом шагах.
 *
 * Ряды: объём (вся строка) → объём главы | способ плана → итог (вся строка).
 * Раньше здесь были свои `rounded-2xl border p-4` карточки с другим ритмом,
 * поэтому шаг читался как другая форма. Рассказ и сборник сохраняют те же плитки,
 * только без выбора способа плана: состав строки не даёт дырок в сетке.
 */
export const WizardStepScope: FC<WizardStepScopeProps> = ({
  kind,
  targetChapterCount,
  setTargetChapterCount,
  outlineMode,
  setOutlineMode,
  chapterWordRange,
  setChapterWordRange,
  storyCount,
  setStoryCount,
  chaptersPerStory,
  setChaptersPerStory,
  tokenEstimate,
}) => {
  const isStory = kind === 'story';
  const isCollection = kind === 'collection';
  const clamp = (value: string, min: number, max: number, fallback: number) =>
    Math.min(max, Math.max(min, parseInt(value, 10) || fallback));
  const totalChapters = isCollection ? storyCount * chaptersPerStory : targetChapterCount;
  const planAvailable = !isStory && !isCollection;

  /**
   * Производные цифры того же шага — справа от числа глав.
   *
   * Раньше поле стояло одиноким в широкой строке: справа была пустота, а вопрос
   * «сколько это по объёму» оставался без ответа. Считаем **из тех же данных**, а
   * не новой формулой: слова = главы × диапазон, знаки = `estimateCharacters`,
   * токены = `estimateWordsToTokens` (верхняя граница). Диапазон, а не одно
   * число: одна цифра превратила бы ориентир в обещание.
   */
  const wordsMin = totalChapters * chapterWordRange.min;
  const wordsMax = totalChapters * chapterWordRange.max;
  const sheetsMin = formatAuthorSheets(estimateCharacters(wordsMin));
  const sheetsMax = formatAuthorSheets(estimateCharacters(wordsMax));
  // Токены прогона — расход главы × число глав; цифра одна, потому что оценка
  // главы уже посчитана по верхней границе объёма.
  const runTokens = formatCompactNumber(tokenEstimate.total * totalChapters);

  return (
    <WizardTileGrid>
      {/* 1. Объём произведения — вся строка: главное число шага. */}
      <WizardTile
        icon={BookOpen}
        title={
          isCollection
            ? 'Рассказы'
            : isStory
              ? 'Сколько глав в рассказе'
              : 'Сколько глав планируется в книге'
        }
        summary={countLabel(totalChapters, ['глава', 'главы', 'глав'])}
        span={2}
        collapsible={false}
        testId="wizard-tile-volume"
      >
        {isCollection ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-2xs font-medium text-muted-foreground dark:text-muted-foreground">
                Сколько рассказов
              </Label>
              <Input
                type="number"
                data-testid="wizard-story-count"
                min={COLLECTION_STORY_MIN}
                max={COLLECTION_STORY_MAX}
                value={storyCount}
                onChange={e =>
                  setStoryCount(
                    clamp(e.target.value, COLLECTION_STORY_MIN, COLLECTION_STORY_MAX, storyCount)
                  )
                }
                className="h-9 w-full rounded-xl text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-2xs font-medium text-muted-foreground dark:text-muted-foreground">
                Глав в рассказе
              </Label>
              <Input
                type="number"
                data-testid="wizard-chapters-per-story"
                min={COLLECTION_CHAPTERS_PER_STORY_MIN}
                max={COLLECTION_CHAPTERS_PER_STORY_MAX}
                value={chaptersPerStory}
                onChange={e =>
                  setChaptersPerStory(
                    clamp(
                      e.target.value,
                      COLLECTION_CHAPTERS_PER_STORY_MIN,
                      COLLECTION_CHAPTERS_PER_STORY_MAX,
                      chaptersPerStory
                    )
                  )
                }
                className="h-9 w-full rounded-xl text-xs"
              />
            </div>
            <p className="text-2xs leading-snug text-muted-foreground sm:col-span-2">
              Каждый рассказ — законченная история: свои герои, своя развязка.
            </p>
          </div>
        ) : (
          // Число глав и его производные стоят рядом: поле перестало быть
          // одиноким, а ответ «сколько это по объёму» — на том же экране.
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:gap-5">
            <div className="min-w-0 space-y-1.5">
              <Input
                type="number"
                data-testid="wizard-chapter-count"
                min={1}
                max={isStory ? STORY_CHAPTER_COUNT_MAX : 100}
                value={targetChapterCount}
                onChange={e =>
                  setTargetChapterCount(
                    Math.max(
                      1,
                      Math.min(
                        isStory ? STORY_CHAPTER_COUNT_MAX : 100,
                        parseInt(e.target.value, 10) || 1
                      )
                    )
                  )
                }
                className="h-11 w-36 rounded-xl text-base font-semibold"
                aria-label={isStory ? 'Сколько глав в рассказе' : 'Сколько глав в книге'}
              />
              <p className="text-2xs leading-snug text-muted-foreground">
                {isStory
                  ? `Рассказ — короткая форма: рекомендуем 1–${STORY_CHAPTER_COUNT_MAX} главы. Ориентир для структуры и объёма генерации.`
                  : 'Это ориентир для структуры и объём непрерывной генерации за один прогон.'}
              </p>
            </div>

            <DerivedVolume
              testId="wizard-scope-derived"
              words={`${formatGrouped(wordsMin)}–${formatGrouped(wordsMax)}`}
              sheets={`${sheetsMin}–${sheetsMax}`}
              tokens={`≈ ${runTokens}`}
            />
          </div>
        )}
      </WizardTile>

      {/* 2. Объём главы | способ плана. Без способа плана плитка занимает строку. */}
      <WizardTile
        icon={AlignLeft}
        title="Объём главы"
        summary={formatChapterWordRange(chapterWordRange)}
        span={planAvailable ? 1 : 2}
        collapsible={false}
        testId="wizard-tile-chapter-volume"
      >
        <ChapterVolumeFields value={chapterWordRange} onChange={setChapterWordRange} />
        <p className="text-2xs leading-snug text-muted-foreground">
          Целевой диапазон слов — попадает в задания Мастера прозы и Редактора (включая внешний чат).
        </p>
      </WizardTile>

      {planAvailable && (
        <WizardTile
          icon={Sparkles}
          title="Способ плана"
          summary={outlineMode === 'agent' ? 'сгенерировать структуру' : 'строить по ходу'}
          span={1}
          collapsible={false}
          testId="wizard-tile-outline"
        >
          <WizardOptionSegments<'agent' | 'manual'>
            value={outlineMode}
            onChange={setOutlineMode}
            ariaLabel="Как строим общий план книги"
            testIdPrefix="wizard-outline"
            hint={
              outlineMode === 'agent'
                ? '«Архитектор книги» составит список глав с планами сразу при создании.'
                : 'Планы будут составляться постепенно, глава за главой, во время генерации.'
            }
            options={[
              { id: 'agent', label: 'Структура', icon: Sparkles },
              { id: 'manual', label: 'По ходу', icon: BookOpen },
            ]}
          />
        </WizardTile>
      )}

      {/* 3. Итог — вся строка: не повтор цифр из шапки, а их последствия. */}
      <WizardTile
        icon={ListChecks}
        title="Итог"
        summary={`≈ ${countLabel(totalChapters, ['глава', 'главы', 'глав'])} · ${formatChapterWordRange(
          chapterWordRange
        )} · ≈ ${sheetsMin}–${sheetsMax} а.л.`}
        span={2}
        collapsible={false}
        testId="wizard-tile-total"
      >
        <p className="text-2xs leading-snug text-muted-foreground" data-testid="wizard-collection-total">
          {isCollection
            ? `Структура: ${countLabel(storyCount, ['рассказ', 'рассказа', 'рассказов'])}, в каждом ${countLabel(
                chaptersPerStory,
                ['глава', 'главы', 'глав']
              )} — у рассказа свой финал. `
            : 'Структура книги собирается из этих глав, '}
          длина одного прогона — {countLabel(totalChapters, ['глава', 'главы', 'глав'])}, а{' '}
          контекст следующей главы растёт вместе с написанным: длинная книга дороже не только
          объёмом, но и историей перед каждой сценой.
        </p>
        {/* Основание цифры. Авторский лист — 40 000 знаков **с пробелами**, и это
            единственный перевод, который здесь используется (`AUTHOR_SHEET_CHARS`). */}
        <p className="text-2xs leading-snug text-muted-foreground">
          1 а.л. = {formatGrouped(AUTHOR_SHEET_CHARS)} знаков с пробелами; знаки считаются по
          плановому числу слов, поэтому подпись начинается с «≈».
        </p>
      </WizardTile>
    </WizardTileGrid>
  );
};

/**
 * Производные цифры объёма: слова → авторские листы → токены прогона.
 *
 * Подписи стоят **рядом со значениями**, а не в заголовке строки: три числа без
 * имён читались бы как ещё один ряд вводов. Значения приходят уже посчитанными
 * из тех же утилит, что и счётчики книги, — компонент только раскладывает их.
 */
const DerivedVolume: FC<{
  testId: string;
  words: string;
  sheets: string;
  tokens: string;
}> = ({ testId, words, sheets, tokens }) => (
  <div
    data-testid={testId}
    className="min-w-0 rounded-xl bg-zinc-50 px-3 py-2 text-2xs dark:bg-zinc-800/40"
  >
    <dl className="space-y-0.5">
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-muted-foreground">Всего слов</dt>
        <dd className="font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">{words}</dd>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-muted-foreground">≈ авторских листов</dt>
        <dd className="font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">{sheets}</dd>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-muted-foreground">≈ токенов одного прогона</dt>
        <dd className="font-semibold tabular-nums text-zinc-800 dark:text-zinc-100">{tokens}</dd>
      </div>
    </dl>
    <p className="mt-1 leading-snug text-muted-foreground">
      По диапазону объёма главы и верхней границе токенов.
    </p>
  </div>
);
