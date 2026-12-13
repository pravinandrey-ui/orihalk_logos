import { describe, expect, it } from 'vitest';
import { analyzeTextHygiene, hasCjk, sanitizeText } from '../textHygiene';

describe('sanitizeText', () => {
  it('удаляет иероглифы из сгенерированного текста и сообщает о них', () => {
    const result = sanitizeText('Он открыл дверь и 输入 замер.');

    expect(result.text).toBe('Он открыл дверь и замер.');
    expect(result.issues.find(issue => issue.kind === 'cjk')?.count).toBe(2);
  });

  it('не удаляет иероглифы при импорте — только сообщает', () => {
    const result = sanitizeText('Он назвал её 王静 и замолчал.', 'import');

    expect(result.text).toContain('王静');
    expect(result.issues.some(issue => issue.kind === 'cjk')).toBe(true);
  });

  it('удаляет невидимые символы и мягкий перенос', () => {
    const result = sanitizeText('сло\u200Bво и ещё\u00AD одно');

    expect(result.text).toBe('слово и ещё одно');
    expect(result.issues.find(issue => issue.kind === 'invisible')?.count).toBe(2);
  });

  it('снимает артефакты чата', () => {
    const result = sanitizeText('Текст главы【12†source】 и [cite: 3] дальше.');

    expect(result.text).toBe('Текст главы и дальше.');
    expect(result.issues.find(issue => issue.kind === 'chat-artifact')?.count).toBe(2);
  });

  it('чинит омоглифы внутри кириллического слова', () => {
    const result = sanitizeText('Это был сaмый странный день.');

    expect(result.text).toBe('Это был самый странный день.');
    expect(result.issues.find(issue => issue.kind === 'homoglyph')?.samples).toContain('сaмый');
  });

  it('не трогает латинские термины и бренды', () => {
    const raw = 'Он открыл ChatGPT и набрал prompt.';

    expect(sanitizeText(raw).text).toBe(raw);
    expect(sanitizeText(raw).issues).toHaveLength(0);
  });

  it('схлопывает двойные пробелы и пробел перед знаком', () => {
    const result = sanitizeText('Он вошёл ,  потом сел.');

    expect(result.text).toBe('Он вошёл, потом сел.');
    expect(result.issues.some(issue => issue.kind === 'spacing')).toBe(true);
  });

  it('не портит авторскую разметку', () => {
    const raw = 'Он *замер* и **молчал**, затем > ушёл и [[ЗАМЕТКА]].';

    expect(sanitizeText(raw).text).toBe(raw);
  });

  it('просит подтверждение, когда иероглифов слишком много', () => {
    const raw = '输入输出处理数据系统分析结果报告文件内容说明文字符号';
    const result = sanitizeText(raw);

    expect(result.needsConfirmation).toBe(true);
    expect(result.text.trim()).toBe('');
  });

  it('не просит подтверждение за пару знаков', () => {
    expect(sanitizeText('Он сказал «王» и ушёл.').needsConfirmation).toBe(false);
  });

  it('пустой текст — пустой отчёт', () => {
    expect(sanitizeText('')).toEqual({ text: '', issues: [], needsConfirmation: false });
  });
});

describe('analyzeTextHygiene', () => {
  it('возвращает только отчёт, не меняя текст', () => {
    const issues = analyzeTextHygiene('Текст 输入 с мусором【1†source】');

    expect(issues.map(issue => issue.kind)).toEqual(
      expect.arrayContaining(['cjk', 'chat-artifact'])
    );
  });
});

describe('hasCjk', () => {
  it('находит и не находит иероглифы', () => {
    expect(hasCjk('Он 王')).toBe(true);
    expect(hasCjk('Он просто вошёл.')).toBe(false);
  });

  it('не залипает на глобальном регулярном выражении', () => {
    expect(hasCjk('王')).toBe(true);
    expect(hasCjk('нет')).toBe(false);
    expect(hasCjk('王')).toBe(true);
  });
});
