/**
 * Заполняемый шаблон замысла — для копирования автором в чат.
 *
 * Контракт разделов для промптов (`buildBriefSectionContract`) описывает, как
 * отвечать модели, и потому книгонейтрален. Копия в интерфейсе — другое дело:
 * она едет под **открытую книгу**, иначе для новой книги приезжала болванка
 * «из книги по умолчанию». Поэтому здесь шапка с контекстом, инструкция для ИИ
 * (роль, задача, требования к формату, подсказка по каждому блоку) и пустой
 * скелет ответа.
 *
 * Пустые тела скелета — намеренно: `parseCreativeBrief` на таком шаблоне честно
 * возвращает «ноль распознанных компонентов», то есть это скелет, а не бриф.
 * Подсказки по блокам записаны строкой «Блок …: …» и **не начинаются с метки**:
 * иначе разборщик принял бы подсказку за раздел и подменил бриф инструкцией.
 */
import { BRIEF_SECTIONS, type BriefSection } from '../types/creativeBriefSections';

export interface BriefFillContext {
  /** Название книги (в мастере — название черновика). */
  title?: string;
  /** Жанр книги. */
  genre?: string;
  /** Тон/манера: у открытой книги — инструкции стиля. */
  tone?: string;
}

/** Шапка шаблона: только те поля, что реально известны. */
function buildHeader(context: BriefFillContext): string {
  const parts: string[] = [];
  const title = context.title?.trim();
  const genre = context.genre?.trim();
  const tone = context.tone?.trim();
  if (title) parts.push(`Книга: «${title}»`);
  if (genre) parts.push(`жанр: ${genre}`);
  if (tone) parts.push(`тон: ${tone}`);
  return parts.join(' · ');
}

/** Подпись блока без markdown-решётки: `## КОНФЛИКТ` → `КОНФЛИКТ`. */
function blockLabel(section: BriefSection): string {
  return section.marker.replace(/^#+\s*/, '');
}

/** Подсказка блока с маленькой буквы: «Блок АРКА: внутренняя арка…». */
function hintLine(section: BriefSection): string {
  const hint = section.hint.charAt(0).toLowerCase() + section.hint.slice(1);
  return `Блок ${blockLabel(section)}: ${hint}`;
}

/**
 * Шаблон замысла под книгу: роль → контекст → требования к формату → подсказка
 * по каждому блоку → пустой скелет ответа.
 *
 * Метки и подсказки берутся из `BRIEF_SECTIONS`: «что просим» и «что разбираем»
 * не могут разъехаться.
 */
export function buildBriefFillTemplate(context: BriefFillContext = {}): string {
  const header = buildHeader(context);
  const lines: string[] = [
    'Ты — литературный редактор и соавтор. Составь проработанный замысел книги.',
    '',
  ];

  if (header) {
    lines.push(header);
    lines.push('');
  }

  lines.push('Ответь строго по всем блокам ниже. Метка блока — отдельной строкой (## ЗАГОЛОВНЫМИ),');
  lines.push('содержимое блока — под меткой. Ничего кроме этих блоков не пиши.');
  for (const section of BRIEF_SECTIONS) lines.push(hintLine(section));
  lines.push('Не придумывай факты, противоречащие жанру и тону книги.');
  lines.push('');
  lines.push('Формат ответа:');
  lines.push('');

  for (const section of BRIEF_SECTIONS) {
    lines.push(section.marker);
    lines.push('');
  }

  return lines.join('\n').trim();
}
