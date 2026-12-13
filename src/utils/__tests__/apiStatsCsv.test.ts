import { describe, expect, it } from 'vitest';
import type { ApiCallRecord } from '../../stores/useApiStatsStore';
import {
  CSV_BOM,
  apiJournalFilename,
  buildApiJournalCsv,
  escapeCsvField,
} from '../apiStatsCsv';

function record(overrides: Partial<ApiCallRecord> = {}): ApiCallRecord {
  return {
    id: 'rec-1',
    timestamp: new Date('2026-03-04T05:06:07').getTime(),
    agentName: 'Мастер прозы (Writer)',
    provider: 'deepseek',
    model: 'deepseek-chat',
    durationMs: 1234,
    promptTokens: 100,
    completionTokens: 50,
    totalTokens: 150,
    status: 'success',
    source: 'api',
    ...overrides,
  };
}

describe('escapeCsvField', () => {
  it('оставляет простые значения как есть', () => {
    expect(escapeCsvField('Глава 12')).toBe('Глава 12');
    expect(escapeCsvField(42)).toBe('42');
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(undefined)).toBe('');
  });

  it('оборачивает в кавычки поля с разделителем, кавычкой и переводом строки', () => {
    expect(escapeCsvField('a;b')).toBe('"a;b"');
    expect(escapeCsvField('a\nb')).toBe('"a\nb"');
    expect(escapeCsvField('a"b')).toBe('"a""b"');
  });
});

describe('buildApiJournalCsv', () => {
  it('начинается с BOM и отдаёт только шапку для пустого журнала', () => {
    const csv = buildApiJournalCsv([]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    const lines = csv.slice(CSV_BOM.length).trim().split('\r\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('Агент');
    expect(lines[0].split(';').length).toBeGreaterThan(5);
  });

  it('пишет запись с кириллицей и русскими подписями через «;»', () => {
    const csv = buildApiJournalCsv([record()]);
    const lines = csv.slice(CSV_BOM.length).trim().split('\r\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('Мастер прозы (Writer)');
    expect(lines[1]).toContain('deepseek-chat');
    expect(lines[1]).toContain('успех');
    expect(lines[1]).toContain('API');
    // Длительность — с запятой как десятичным знаком и без кавычек.
    expect(lines[1]).toContain(';1,23;');
  });

  it('экранирует текст ошибки с разделителем и кавычками', () => {
    const csv = buildApiJournalCsv([
      record({ status: 'error', errorMessage: 'Сбой; ответ "пустой"' }),
    ]);
    expect(csv).toContain('"Сбой; ответ ""пустой"""');
  });

  it('не ломает строку внешних чатов и пустые номера глав', () => {
    const csv = buildApiJournalCsv([
      record({ source: 'external', agentName: 'Хранитель мира', chapterNumber: 3 }),
    ]);
    expect(csv).toContain('внешний чат');
    expect(csv).toContain(';3;');
  });
});

describe('apiJournalFilename', () => {
  it('содержит бренд и дату в ISO-виде', () => {
    expect(apiJournalFilename(new Date('2026-01-09T23:00:00'))).toBe(
      'orichalc-logos-api-journal-2026-01-09.csv'
    );
  });
});
