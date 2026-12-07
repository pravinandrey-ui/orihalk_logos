import { AlertTriangle } from 'lucide-react';
import { AgentInputMode, inputModeHasChapterText } from '../../types/agent';
import { SCHEMA_LABELS } from '../../agents/schemaRegistry';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';

/** Подписи режимов входа — единственный реестр для всех селектов агента. */
const INPUT_MODE_LABELS: Record<AgentInputMode, string> = {
  context: 'Контекст книги (Библия + синопсис)',
  'chapter-content': 'Текст текущей главы',
  plan: 'План текущей главы',
  'context-chapter': 'Контекст + текст главы',
  custom: 'Только задача (customTaskHint)',
};

/** Селект «Что подаётся на вход»: одни и те же режимы в форме создания и редакторе. */
export function InputModeSelect({
  value,
  onChange,
  compact,
}: {
  value: AgentInputMode;
  onChange: (mode: AgentInputMode) => void;
  compact?: boolean;
}) {
  return (
    <Select value={value} onValueChange={v => onChange(v as AgentInputMode)}>
      <SelectTrigger className={compact ? 'h-8 rounded-lg text-xs' : 'rounded-xl text-xs'}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="rounded-xl">
        {(Object.keys(INPUT_MODE_LABELS) as AgentInputMode[]).map(mode => (
          <SelectItem key={mode} value={mode}>
            {INPUT_MODE_LABELS[mode]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Селект «Схема ответа» для своего JSON-агента.
 *
 * Пустое значение — прежнее поведение: JSON очищается от обёрток, но не
 * валидируется. Выбранная схема проверяет ответ на анализе и ревизии так же,
 * как у встроенных агентов.
 */
export function SchemaSelect({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (schemaId: string | undefined) => void;
}) {
  // Radix не принимает пустую строку как значение, поэтому «без схемы» —
  // отдельный маркер `none`.
  const NONE = 'none';
  return (
    <Select
      value={value ?? NONE}
      onValueChange={v => onChange(v === NONE ? undefined : v)}
    >
      <SelectTrigger className="rounded-xl text-xs" data-testid="agent-schema-select">
        <SelectValue placeholder="Без схемы" />
      </SelectTrigger>
      <SelectContent className="rounded-xl">
        <SelectItem value={NONE}>Без схемы (JSON как есть)</SelectItem>
        {(Object.keys(SCHEMA_LABELS) as Array<keyof typeof SCHEMA_LABELS>).map(id => (
          <SelectItem key={id} value={id}>
            {SCHEMA_LABELS[id]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Честное описание того, что реально происходит с ответом агента. Схема
 * проверяется на «Мире» всегда, а на анализе и ревизии — если она выбрана у
 * своего агента; иначе JSON просто очищается от обёрток.
 *
 * Про ревизию сказано отдельно: в текст главы едет не JSON, а поле с текстом
 * правки (`utils/jsonExtract.revisionTextFrom`) — без него этап остановится.
 */
export const JSON_FORMAT_HINT =
  'JSON очищается от обёрток. Схема проверяется автоматически на этапе «Мир», а также на анализе и ревизии — если она выбрана ниже. На ревизии текстом правки считается поле prose (затем revision, text, content, revised): без него этап остановится. Без схемы ответ принимается как есть.';

/**
 * Подсказка под выбором «Что подаётся на вход»: предупреждает, что этап не
 * увидит текст главы. Проверка дублирует валидатор пайплайна, но здесь она
 * видна в момент выбора режима, а не после сборки пайплайна.
 */
export function AgentInputModeHint({ mode }: { mode: AgentInputMode }) {
  if (inputModeHasChapterText(mode)) return null;
  return (
    <p
      className="flex items-start gap-1.5 text-2xs leading-snug text-warning"
      data-testid="agent-input-mode-warning"
    >
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>
        Этап не увидит текст главы: для «Мира», анализа и ревизии выберите «Текст текущей главы» или
        «Контекст + текст главы».
      </span>
    </p>
  );
}
