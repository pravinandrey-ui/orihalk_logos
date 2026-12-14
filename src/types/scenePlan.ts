/**
 * Карточка сцены главы: что герой хочет, что мешает, что меняется и чем платит.
 *
 * Поле `Chapter.scenePlan` опциональное: старые книги живут без него, а промпты
 * получают блок только когда карточка заполнена. Это не второй план главы —
 * план отвечает «что происходит», карточка — «почему это сцена, а не пересказ».
 */
import type { Beat } from './story';

export interface ScenePlan {
  pov?: string;
  place?: string;
  goal?: string;
  obstacle?: string;
  turn?: string;
  decision?: string;
  cost?: string;
  exit?: string;
  /** Нужные предметы/знания: что должно быть доступно до сцены. */
  needs?: string;
  /** Тип сцены — инструмент разнообразия (не обязателен для старых книг). */
  beat?: Beat;
  /** Чего ещё не было в этой книге. */
  uniqueAction?: string;
  /** Что меняется: власть, доверие или знание. */
  powerShift?: 'power' | 'trust' | 'knowledge';
}

export type ScenePlanKey = Exclude<keyof ScenePlan, 'beat' | 'uniqueAction' | 'powerShift'>;

export interface ScenePlanField {
  key: ScenePlanKey;
  label: string;
  hint: string;
  placeholder: string;
}

/** Поля в порядке заполнения: сначала сцена, потом цена и выход. */
export const SCENE_PLAN_FIELDS: ScenePlanField[] = [
  {
    key: 'goal',
    label: 'Цель',
    hint: 'Что герой хочет в этой сцене — действием, а не состоянием.',
    placeholder: 'Получить копию входа до полуночи',
  },
  {
    key: 'obstacle',
    label: 'Препятствие',
    hint: 'Что мешает прямо сейчас.',
    placeholder: 'Страж не пускает без печати',
  },
  {
    key: 'turn',
    label: 'Поворот',
    hint: 'Что меняется: открытие, провал, неожиданный выбор.',
    placeholder: 'Печать оказывается подделкой',
  },
  {
    key: 'decision',
    label: 'Решение',
    hint: 'Что герой выбирает после поворота.',
    placeholder: 'Он рвёт копию и идёт к Дорну',
  },
  {
    key: 'cost',
    label: 'Цена',
    hint: 'Что он теряет этим выбором.',
    placeholder: 'Теряет право вернуться в архив',
  },
  {
    key: 'pov',
    label: 'POV',
    hint: 'Чьими глазами смотрим и почему.',
    placeholder: 'Сомов — он не знает про подделку',
  },
  {
    key: 'place',
    label: 'Место и время',
    hint: 'Где и когда происходит сцена.',
    placeholder: 'Архив, ночь после закрытия',
  },
  {
    key: 'needs',
    label: 'Нужно до сцены',
    hint: 'Предметы/знания, которые должны быть доступны.',
    placeholder: 'Копия входа, печать 2112',
  },
  {
    key: 'exit',
    label: 'Выход',
    hint: 'С каким вопросом/угрозой читатель выходит из сцены.',
    placeholder: 'Кто подделал печать?',
  },
];
