import { describe, it, expect } from 'vitest';
import type { PipelineStage } from '../../types/pipeline';
import {
  createRunTimeline,
  markChapterDone,
  markChapterRunning,
  markStageActive,
  markStageFinished,
  stageFinishStatus,
} from '../continuousRunTimeline';

/**
 * Таймлайн прогона — модель «где мы» для монитора.
 *
 * Переходы чистые и неизменяющие: прогон хранит таймлайн в рефе и зеркалит в
 * состояние, поэтому мутация на месте дала бы React тот же массив.
 */
const stage = (id: string, kind: PipelineStage['kind'], label: string): PipelineStage => ({
  id,
  agentId: `agent-${id}`,
  kind,
  label,
  icon: 'pen',
  enabled: true,
  mode: 'api',
});

const STAGES = [stage('plan', 'plan', 'План'), stage('text', 'prose', 'Текст')];

const fresh = () => createRunTimeline({ startNumber: 3, chaptersToGenerate: 2, stages: STAGES });

describe('createRunTimeline', () => {
  it('строит строку на каждую главу прогона и чипс на каждый этап', () => {
    const timeline = fresh();
    expect(timeline.map(row => row.chapterNumber)).toEqual([3, 4]);
    expect(timeline[0].status).toBe('pending');
    expect(timeline[0].stages.map(cell => cell.stageId)).toEqual(['plan', 'text']);
    expect(timeline[0].stages.every(cell => cell.status === 'pending')).toBe(true);
  });

  it('не сдвигает номер первой главы: он задан стартом прогона', () => {
    expect(fresh()[1].chapterNumber).toBe(4);
  });
});

describe('markChapterRunning / markChapterDone', () => {
  it('глава идёт, потом пройдена', () => {
    const running = markChapterRunning(fresh(), 3);
    expect(running[0].status).toBe('running');
    expect(running[1].status).toBe('pending');

    const done = markChapterDone(running, 3);
    expect(done[0].status).toBe('done');
  });

  it('не трогает чужие строки и исходный массив', () => {
    const timeline = fresh();
    const next = markChapterRunning(timeline, 4);
    expect(timeline[0].status).toBe('pending');
    expect(next[1].status).toBe('running');
    // Строка соседней главы осталась тем же объектом — лишних перерисовок нет.
    expect(next[0]).toBe(timeline[0]);
  });
});

describe('markStageActive', () => {
  it('активный этап один: предыдущий закрывается выполненным', () => {
    const started = markStageActive(markChapterRunning(fresh(), 3), 3, 'plan');
    expect(started[0].status).toBe('running');
    expect(started[0].stages[0].status).toBe('running');

    const moved = markStageActive(started, 3, 'text');
    expect(moved[0].stages[0].status).toBe('done');
    expect(moved[0].stages[1].status).toBe('running');
  });

  it('этап другой главы не меняется', () => {
    const started = markStageActive(markChapterRunning(fresh(), 3), 3, 'plan');
    expect(started[1].stages[0].status).toBe('pending');
  });
});

describe('markStageFinished', () => {
  it('пропуск и выполнение различаются', () => {
    const started = markStageActive(markChapterRunning(fresh(), 3), 3, 'plan');
    const skipped = markStageFinished(started, 3, 'plan', 'skipped');
    expect(skipped[0].stages[0].status).toBe('skipped');

    const done = markStageFinished(started, 3, 'plan', 'done');
    expect(done[0].stages[0].status).toBe('done');
  });

  it('сбой этапа закрывает ячейку failed, а не оставляет running', () => {
    const started = markStageActive(markChapterRunning(fresh(), 3), 3, 'plan');
    const failed = markStageFinished(started, 3, 'plan', 'failed');
    expect(failed[0].stages[0].status).toBe('failed');
    expect(failed[0].stages[0].status).not.toBe('running');
  });

  it('повтор того же статуса возвращает тот же массив', () => {
    const started = markStageFinished(
      markStageActive(markChapterRunning(fresh(), 3), 3, 'plan'),
      3,
      'plan',
      'done'
    );
    expect(markStageFinished(started, 3, 'plan', 'done')).toBe(started);
  });
});

describe('stageFinishStatus', () => {
  it('проза не переписывает готовый текст', () => {
    expect(stageFinishStatus('prose', { hasText: true, hadContentAtStart: true })).toBe('skipped');
    expect(stageFinishStatus('prose', { hasText: false, hadContentAtStart: false })).toBe('done');
  });

  it('«Миру» и анализу нечего читать в пустой главе', () => {
    expect(stageFinishStatus('world', { hasText: false, hadContentAtStart: false })).toBe('skipped');
    expect(stageFinishStatus('analysis', { hasText: false, hadContentAtStart: false })).toBe(
      'skipped'
    );
    expect(stageFinishStatus('world', { hasText: true, hadContentAtStart: false })).toBe('done');
  });

  it('ревизия не трогает главу, написанную до старта', () => {
    expect(stageFinishStatus('revision', { hasText: true, hadContentAtStart: true })).toBe('skipped');
    expect(stageFinishStatus('revision', { hasText: true, hadContentAtStart: false })).toBe('done');
  });

  it('прочие этапы считаются выполненными', () => {
    expect(stageFinishStatus('plan', { hasText: false, hadContentAtStart: false })).toBe('done');
  });

  /**
   * Третий признак — «этап сам сказал, что не выполнялся» (проверки
   * непрерывности выключены). У «Анализа» текст в главе есть, поэтому без флага
   * правило `kind` дало бы «Готово» — то есть ложь в таймлайне и в книге.
   */
  it('этап, который не выполнялся, закрывается пропуском, а не «Готово»', () => {
    expect(
      stageFinishStatus('analysis', {
        hasText: true,
        hadContentAtStart: false,
        reportedSkipped: true,
      })
    ).toBe('skipped');
  });

  it('без флага правила для прозы, мира и ревизии не меняются', () => {
    expect(stageFinishStatus('prose', { hasText: true, hadContentAtStart: false })).toBe('skipped');
    expect(stageFinishStatus('world', { hasText: true, hadContentAtStart: false })).toBe('done');
    expect(stageFinishStatus('revision', { hasText: true, hadContentAtStart: false })).toBe('done');
    // Явный `false` — то же самое, что отсутствие флага.
    expect(
      stageFinishStatus('analysis', {
        hasText: true,
        hadContentAtStart: false,
        reportedSkipped: false,
      })
    ).toBe('done');
  });
});
