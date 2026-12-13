import type { FC } from 'react';
import { Bot, GitBranch, Rocket, Server, Thermometer, Wand2 } from 'lucide-react';
import { LLMProvider } from '../../../types/api';
import { Label } from '../../ui/label';
import { Button } from '../../ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import {
  PROVIDER_LABELS,
  STAGE_MODE_PRESETS,
  TEMP_PRESETS,
  type StageModePresetId,
  type TempPreset,
} from '../setupWizardConfig';
import { WizardTile, WizardTileGrid } from './WizardTile';
import { WizardOptionSegments } from './WizardOptionSegments';
import { countLabel } from '../../../utils/pluralize';
import { WizardStepPipeline } from './WizardStepPipeline';
import { ServiceAgentList } from '../../agents-config/ServiceAgentList';
import { SERVICE_AGENTS } from '../../../data/serviceAgents';
import type { ComponentProps } from 'react';

/** Подпись «как в настройках» — одна строка про глобальные значения. */
function SettingsNote({ children }: { children: React.ReactNode }) {
  return <p className="text-2xs leading-snug text-muted-foreground">{children}</p>;
}

interface WizardStepAgentsProps {
  /** Значения из настроек API — с ними сравнивается правка под книгу. */
  settingsProvider: LLMProvider;
  settingsFallback: LLMProvider | 'none';
  /** Провайдеры книги: совпадение с настройками = ничего не пишем в этапы. */
  defaultProvider: LLMProvider;
  setDefault: (provider: LLMProvider) => void;
  fallbackProvider: LLMProvider | 'none';
  setFallback: (provider: LLMProvider | 'none') => void;
  /** Тон агентов: «По жанру» — температуры набора, остальное — этап книги. */
  tempPreset: TempPreset;
  setTempPreset: (preset: TempPreset) => void;
  /** Канал прогона: пресет режимов этапов. Живёт только здесь, в плитке «Канал». */
  activePreset: StageModePresetId;
  onApplyPreset: (preset: StageModePresetId) => void;
  /** Состав и режимы этапов — тот же блок, что был отдельным шагом. */
  pipeline: ComponentProps<typeof WizardStepPipeline>;
}

/** Агенты, которые срабатывают сами: из реестра, без перечисления в разметке. */
const AUTOMATIC_AGENTS = SERVICE_AGENTS.filter(entry => entry.group === 'during-run');

/**
 * Объединённый шаг «Как работают агенты»: канал → провайдер → тон → этапы.
 *
 * Почему шаги 3 и 4 слились: канал (внешний чат бесплатный и без ключа) и выбор
 * провайдера — одно решение. Пока они стояли на разных шагах, автор узнавал про
 * бесплатный чат уже после того, как выбрал провайдера, и возвращался назад.
 * Порядок плиток теперь повторяет порядок решений, а пары подобраны по высоте:
 * «Канал | Креативность» — оба один сегмент-контрол, «Провайдер | Служебные
 * агенты» — оба раскрываются. Сетка остаётся `items-stretch`: лечим состав пар,
 * а не выравнивание, иначе ряды станут рваными.
 *
 * Пресеты режимов (`Экономный · Бесплатный · Премиум · Свой`) стоят **только** в
 * плитке «Канал»: их сетка дублировалась в «Этапах», и один вопрос задавался на
 * одном шаге дважды.
 */
export const WizardStepAgents: FC<WizardStepAgentsProps> = ({
  settingsProvider,
  settingsFallback,
  defaultProvider,
  setDefault,
  fallbackProvider,
  setFallback,
  tempPreset,
  setTempPreset,
  activePreset,
  onApplyPreset,
  pipeline,
}) => {
  const providerIsDefault =
    defaultProvider === settingsProvider && fallbackProvider === settingsFallback;
  const toneIsDefault = tempPreset === 'genre';
  const activeChannel = STAGE_MODE_PRESETS.find(preset => preset.id === activePreset);
  // Сводка «Этапов»: сколько этапов и сколько из них идёт в чате — второе и есть
  // решение о деньгах, ради которого сюда заходят.
  const stageCount = pipeline.orderedSteps.length + pipeline.customStages.length;
  const chatStages = pipeline.orderedSteps.filter(
    step => pipeline.stageModes[step] !== 'api'
  ).length;

  return (
    <div className="space-y-2.5">
      <WizardTileGrid>
        {/* 1. Канал — первым: «внешний чат бесплатный и без ключа» узнаётся до провайдера. */}
        <WizardTile
          icon={Wand2}
          title="Канал"
          summary={activeChannel?.label ?? 'Свой'}
          span={1}
          collapsible={false}
          testId="wizard-tile-channel"
        >
          <WizardOptionSegments<StageModePresetId>
            value={activePreset}
            onChange={onApplyPreset}
            ariaLabel="Канал выполнения этапов"
            testIdPrefix="wizard-channel"
            options={STAGE_MODE_PRESETS.map(preset => ({
              id: preset.id,
              label: preset.label,
              title: preset.hint,
            }))}
            hint={`${activeChannel?.hint ?? 'Режимы этапов задаются вручную'}. Выбор пресета заменит ручные режимы этапов; каждый этап можно поправить ниже.`}
          />
        </WizardTile>

        {/* 2. Креативность (температура) — техника, а не стиль: голос книги
            задаёт «Тон и пожелания» шага «Идея и стиль». Пара к «Каналу»: оба —
            один сегмент-контрол, поэтому плитки одной высоты. */}
        <WizardTile
          icon={Thermometer}
          title="Креативность (температура)"
          summary={
            toneIsDefault
              ? `Как по жанру (${TEMP_PRESETS.genre.hint.toLowerCase()})`
              : TEMP_PRESETS[tempPreset].label
          }
          span={1}
          testId="wizard-tile-creativity"
        >
          <WizardOptionSegments<TempPreset>
            value={tempPreset}
            onChange={setTempPreset}
            ariaLabel="Креативность агентов книги"
            testIdPrefix="wizard-tone"
            options={(Object.keys(TEMP_PRESETS) as TempPreset[]).map(preset => ({
              id: preset,
              label: TEMP_PRESETS[preset].label,
              title: TEMP_PRESETS[preset].hint,
            }))}
            hint={`${TEMP_PRESETS[tempPreset].hint}. Голос книги задаёт тон на шаге «Идея и стиль».`}
          />
        </WizardTile>

        {/* 3. Провайдер — значения по умолчанию из настроек, правка под книгу.
            Пара к «Служебным агентам»: обе плитки раскрываются и держат высоту. */}
        <WizardTile
          icon={Server}
          title="Провайдер"
          summary={
            providerIsDefault
              ? `Как в настройках: ${PROVIDER_LABELS[settingsProvider]}`
              : `${PROVIDER_LABELS[defaultProvider]} · своё для книги`
          }
          span={1}
          defaultOpen
          testId="wizard-tile-provider"
        >
          <div className="space-y-1.5">
            <Label className="text-2xs font-semibold text-muted-foreground">Основной</Label>
            <Select value={defaultProvider} onValueChange={(v: LLMProvider) => setDefault(v)}>
              <SelectTrigger className="rounded-xl text-xs" aria-label="Основной провайдер">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                {(Object.keys(PROVIDER_LABELS) as LLMProvider[]).map(p => (
                  <SelectItem key={p} value={p}>
                    {PROVIDER_LABELS[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-2xs font-semibold text-muted-foreground">Резервный</Label>
            <Select
              value={fallbackProvider}
              onValueChange={(v: LLMProvider | 'none') => setFallback(v)}
            >
              <SelectTrigger className="rounded-xl text-xs" aria-label="Резервный провайдер">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="none">Без резерва</SelectItem>
                {(Object.keys(PROVIDER_LABELS) as LLMProvider[]).map(p => (
                  <SelectItem key={p} value={p} disabled={p === defaultProvider}>
                    {PROVIDER_LABELS[p]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {!providerIsDefault ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDefault(settingsProvider);
                setFallback(settingsFallback);
              }}
              data-testid="wizard-provider-reset"
              className="h-7 rounded-lg text-2xs text-muted-foreground"
            >
              Вернуть как в настройках
            </Button>
          ) : (
            <SettingsNote>
              Как в настройках: {PROVIDER_LABELS[settingsProvider]} · резерв{' '}
              {settingsFallback === 'none' ? 'нет' : PROVIDER_LABELS[settingsFallback]}.
            </SettingsNote>
          )}
        </WizardTile>

        {/* 4. Служебные агенты — те, кого нельзя выбрать этапом, но они срабатывают.
            Свёрнуты по умолчанию: это справка, а не решение шага. */}
        <WizardTile
          icon={Bot}
          title="Служебные агенты"
          summary={`${countLabel(AUTOMATIC_AGENTS.length, ['агент', 'агента', 'агентов'])} вне этапов`}
          span={1}
          defaultOpen={false}
          testId="wizard-tile-service-agents"
        >
          <p className="text-2xs leading-snug text-muted-foreground">
            Они не входят в состав этапов: запускаются сами, когда нужны книге.
          </p>
          <ServiceAgentList testIdPrefix="wizard-service-agent" />
        </WizardTile>
      </WizardTileGrid>

      {/* Этапы — состав, порядок, режимы и оценка расхода: самая длинная плитка шага. */}
      <WizardTile
        icon={GitBranch}
        title="Этапы"
        summary={`${countLabel(stageCount, ['этап', 'этапа', 'этапов'])}${
          chatStages > 0 ? ` · ${chatStages} в чате` : ''
        }`}
        span={2}
        defaultOpen
        collapsible={false}
        testId="wizard-tile-stages"
      >
        <WizardStepPipeline {...pipeline} />
      </WizardTile>

      {/* Промпты под книгу — строка-факт, а не ссылка вперёд: сама адаптация
          живёт на «Запуске», и переход туда мимо «Далее» обходил проверки шага. */}
      <div
        data-testid="wizard-tile-prompt-adaptation"
        className="flex flex-wrap items-center gap-1.5 px-1 text-2xs text-muted-foreground"
      >
        <Rocket className="h-3.5 w-3.5 shrink-0" />
        <span>Промпты под книгу адаптируются на шаге «Запуск».</span>
      </div>
    </div>
  );
};
