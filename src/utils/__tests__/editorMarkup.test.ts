import { describe, it, expect } from 'vitest';
import {
  applyMarkToRange,
  countImageMarkers,
  editorMarkupToHtml,
  formatImageMarker,
  imageMarkersToText,
  isDialogueLine,
  parseEditorMarkup,
  parseImageMarker,
  stripEditorMarkup,
  toggleInlineMark,
  toggleQuote,
} from '../editorMarkup';

describe('parseEditorMarkup', () => {
  it('склеенные сегменты дают исходный текст', () => {
    const text = 'Он сказал *тихо*, а потом **громко**: [[СИСТЕМА]].\n> Эпиграф\n__подчёркнуто__';
    expect(parseEditorMarkup(text).map(segment => segment.text).join('')).toBe(text);
  });

  it('различает строчные марки', () => {
    const types = parseEditorMarkup('*курсив* **жирный** __низ__ [[сис]]').map(s => s.type);
    expect(types).toContain('italic');
    expect(types).toContain('bold');
    expect(types).toContain('underline');
    expect(types).toContain('system');
  });

  it('строку с «> » помечает цитатой целиком', () => {
    const quote = parseEditorMarkup('> Эпиграф с *курсивом*').find(s => s.type === 'quote');
    expect(quote?.text).toBe('> Эпиграф с *курсивом*');
  });

  it('вложенную марку отдаёт внешнему сегменту', () => {
    const segments = parseEditorMarkup('**жирный *и курсив* внутри**');
    expect(segments).toHaveLength(1);
    expect(segments[0].type).toBe('bold');
    expect(segments[0].text).toBe('**жирный *и курсив* внутри**');
  });

  it('незакрытый маркер остаётся обычным текстом', () => {
    expect(parseEditorMarkup('*незакрытый').every(s => s.type === 'text')).toBe(true);
  });
});

describe('stripEditorMarkup', () => {
  it('снимает маркеры и префикс цитаты, сохраняя слова', () => {
    const text = '*курсив* **жирный** __низ__ [[сис]]\n> эпиграф';
    expect(stripEditorMarkup(text)).toBe('курсив жирный низ сис\nэпиграф');
  });

  it('на пустом тексте возвращает пустую строку', () => {
    expect(stripEditorMarkup(null)).toBe('');
    expect(stripEditorMarkup(undefined)).toBe('');
  });
});

describe('isDialogueLine', () => {
  it('реплика — это строка с тире в начале', () => {
    expect(isDialogueLine('— Реплика.')).toBe(true);
    expect(isDialogueLine('– Реплика.')).toBe(true);
    expect(isDialogueLine('- Реплика.')).toBe(true);
  });

  it('повествование и дефис без пробела репликой не считаются', () => {
    expect(isDialogueLine('Он сказал тихо.')).toBe(false);
    expect(isDialogueLine('-без пробела')).toBe(false);
    expect(isDialogueLine('')).toBe(false);
  });
});

describe('toggleInlineMark', () => {
  it('оборачивает выделение', () => {
    const edit = toggleInlineMark('Он сказал тихо', 10, 14, 'italic');
    expect(edit.value).toBe('Он сказал *тихо*');
    expect([edit.selectionStart, edit.selectionEnd]).toEqual([11, 15]);
  });

  it('пустая каретка получает пару маркеров и курсор внутри', () => {
    const edit = toggleInlineMark('Текст', 5, 5, 'bold');
    expect(edit.value).toBe('Текст****');
    expect(edit.selectionStart).toBe(7);
  });

  it('снимает маркеры, стоящие снаружи выделения', () => {
    const edit = toggleInlineMark('Он сказал *тихо*', 11, 15, 'italic');
    expect(edit.value).toBe('Он сказал тихо');
    expect([edit.selectionStart, edit.selectionEnd]).toEqual([10, 14]);
  });

  it('снимает маркеры, попавшие в выделение', () => {
    const edit = toggleInlineMark('Он сказал *тихо*', 10, 16, 'italic');
    expect(edit.value).toBe('Он сказал тихо');
    expect([edit.selectionStart, edit.selectionEnd]).toEqual([10, 14]);
  });

  it('снимает марку, внутри которой лежит выделение', () => {
    const edit = toggleInlineMark('Он **сказал** тихо', 5, 9, 'bold');
    expect(edit.value).toBe('Он сказал тихо');
    expect([edit.selectionStart, edit.selectionEnd]).toEqual([3, 7]);
  });

  it('не вкладывает вторую марку: `****` не появляется', () => {
    const edit = toggleInlineMark('**жирный** текст', 5, 8, 'bold');
    expect(edit.value).toBe('жирный текст');
    expect([edit.selectionStart, edit.selectionEnd]).toEqual([3, 6]);
    expect(edit.value).not.toContain('****');
  });

  it('вторая пара того же вида не склеивает два фрагмента', () => {
    // Выделение с «хвостом» за закрывающей парой: слева уже две пары, значит
    // последний `**` — закрывающий, и снимать нечего: текст оборачивается.
    const edit = toggleInlineMark('**a** b', 6, 7, 'bold');
    expect(edit.value).toBe('**a** **b**');
  });
});

describe('toggleQuote', () => {
  it('ставит префикс на каждой непустой строке выделения', () => {
    const text = 'Первая\nВторая\nТретья';
    const edit = toggleQuote(text, 0, text.length);
    expect(edit.value).toBe('> Первая\n> Вторая\n> Третья');
  });

  it('повторное нажатие снимает префикс', () => {
    const text = '> Первая\n> Вторая';
    expect(toggleQuote(text, 0, text.length).value).toBe('Первая\nВторая');
  });

  it('работает на каретке в середине строки', () => {
    const edit = toggleQuote('Раз два', 4, 4);
    expect(edit.value).toBe('> Раз два');
    expect(edit.selectionStart).toBe(6);
  });
});

describe('applyMarkToRange', () => {
  it('цитату отдаёт построчному правилу, строчные — оборачиванию', () => {
    expect(applyMarkToRange('Строка', 0, 0, 'quote').value).toBe('> Строка');
    expect(applyMarkToRange('Строка', 0, 6, 'system').value).toBe('[[Строка]]');
  });
});

describe('editorMarkupToHtml', () => {
  it('превращает марки в теги и экранирует текст', () => {
    const html = editorMarkupToHtml('*курсив* **жирный** __низ__ [[сис]] <b>');
    expect(html).toContain('<em>курсив</em>');
    expect(html).toContain('<strong>жирный</strong>');
    expect(html).toContain('<u>низ</u>');
    expect(html).toContain('<span class="system">сис</span>');
    expect(html).toContain('&lt;b&gt;');
  });

  it('строку целиком из [[…]] отдаёт блоку system, цитаты — blockquote', () => {
    const html = editorMarkupToHtml('[[СИСТЕМА]]\n> Эпиграф');
    expect(html).toContain('<p class="system">СИСТЕМА</p>');
    expect(html).toContain('<blockquote>Эпиграф</blockquote>');
  });
});

describe('иллюстрации в разметке', () => {
  it('маркер разбирается на id и подпись, а без подписи — только id', () => {
    expect(parseImageMarker('![[img:a1|Порт на рассвете]]')).toEqual({
      assetId: 'a1',
      caption: 'Порт на рассвете',
    });
    expect(parseImageMarker('![[img:a1]]')).toEqual({ assetId: 'a1', caption: '' });
    expect(parseImageMarker('Обычная строка')).toBeNull();
    expect(parseImageMarker('[[системный блок]]')).toBeNull();
  });

  it('собирает маркер обратно, не ломая блочность подписью с переводом строки', () => {
    expect(formatImageMarker('a1', 'Порт')).toBe('![[img:a1|Порт]]');
    expect(formatImageMarker('a1')).toBe('![[img:a1]]');
    expect(formatImageMarker('a1', 'Порт\nна закате')).toBe('![[img:a1|Порт на закате]]');
  });

  it('`![[` не конфликтует с системным блоком: сегмент блочный', () => {
    const segments = parseEditorMarkup('Начало\n![[img:a1|Порт]]\nКонец');
    const images = segments.filter(segment => segment.type === 'image');
    expect(images).toHaveLength(1);
    expect(images[0].text).toBe('![[img:a1|Порт]]');
    // Склейка сегментов по-прежнему даёт исходный текст.
    expect(segments.map(segment => segment.text).join('')).toBe('Начало\n![[img:a1|Порт]]\nКонец');
  });

  it('stripEditorMarkup не считает маркер прозой — ни id, ни подпись', () => {
    expect(stripEditorMarkup('Начало\n![[img:a1|Порт]]\nКонец')).toBe('Начало\n\nКонец');
  });

  it('countImageMarkers считает иллюстрации для стража потерь', () => {
    expect(countImageMarkers('![[img:a1]]\nтекст\n![[img:a2|Подпись]]')).toBe(2);
    expect(countImageMarkers('')).toBe(0);
    expect(countImageMarkers(null)).toBe(0);
  });

  it('в HTML иллюстрация становится figure, а без файла — честной пометкой', () => {
    const withImage = editorMarkupToHtml('![[img:a1|Порт]]', {
      resolveImage: id => `data:image/jpeg;base64,${id}`,
    });
    expect(withImage).toContain('<figure class="chapter-figure">');
    expect(withImage).toContain('src="data:image/jpeg;base64,a1"');
    expect(withImage).toContain('<figcaption>Порт</figcaption>');

    const lost = editorMarkupToHtml('![[img:gone|Порт]]');
    expect(lost).toContain('chapter-figure--lost');
    expect(lost).toContain('Иллюстрация потеряна');
    expect(lost).toContain('<figcaption>Порт</figcaption>');
  });

  it('плоские выгрузки сохраняют место картинки строкой', () => {
    expect(imageMarkersToText('До\n![[img:a1|Порт]]\nПосле')).toBe(
      'До\n[Иллюстрация: Порт]\nПосле'
    );
    expect(imageMarkersToText('![[img:a1]]')).toBe('[Иллюстрация]');
  });
});
