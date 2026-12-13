import React, { useState } from 'react';
import type { EntityCanonFields } from '../../types/entities';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { ModalShell } from '../ui/modal-shell';
import { Archive, ListChecks, Minimize2 } from 'lucide-react';
import { ENTITY_STATUS_BADGES, type EntityStatusKind } from './entityStatusBadges';
import { useBookStore } from '../../stores/useBookStore';
import { useAsset } from '../../hooks/useAsset';
import { assetDataUri } from '../../types/cover';

/**
 * Общие блоки карточек и окна «Подробнее» для всех сущностей Библии.
 *
 * Живут отдельно от `bibleEntityConfigs.tsx`: тот файл экспортирует только данные
 * (конфиги вкладок), а Fast Refresh требует, чтобы компоненты лежали в модуле,
 * который экспортирует одни компоненты.
 */


/** Плитка «подпись → значение» в окне «Подробнее». */
export const DetailField: React.FC<{
  label: string;
  icon?: React.ReactNode;
  /** Дополнительные классы плитки (например, фиксированная минимальная высота). */
  className?: string;
  children: React.ReactNode;
}> = ({ label, icon, className, children }) => (
  <div
    className={`rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/40 ${className ?? ''}`}
  >
    <div className="mb-1 flex items-center gap-1.5 text-2xs font-medium uppercase tracking-wide text-muted-foreground">
      {icon}
      {label}
    </div>
    <div className="text-xs leading-relaxed text-zinc-700 whitespace-pre-wrap dark:text-zinc-200">
      {children}
    </div>
  </div>
);

/** Полное (не обрезанное) описание сущности в окне «Подробнее». */
export const DetailDescription: React.FC<{ text?: string; placeholder?: string }> = ({
  text,
  placeholder,
}) => (
  <div className="space-y-1">
    <div className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">Описание</div>
    <p className="text-sm leading-relaxed text-zinc-700 whitespace-pre-wrap dark:text-zinc-300">
      {text || placeholder || 'Описание не заполнено.'}
    </p>
  </div>
);

/** Изображение сущности: портрет персонажа, вид локации или предмета. */
export const EntityImage: React.FC<{ entity: EntityCanonFields }> = ({ entity }) => {
  const bookId = useBookStore(state => state.currentBook?.id ?? null);
  const asset = useAsset(bookId, entity.imageAssetId ?? null);
  if (!entity.imageAssetId || !asset) return null;
  return (
    <figure className="overflow-hidden rounded-xl border border-border bg-muted/30">
      <img
        src={assetDataUri(asset)}
        alt={asset.name || 'Изображение'}
        className="max-h-[280px] w-full object-cover"
      />
      <figcaption className="px-2 py-1 text-2xs text-muted-foreground">
        Изображение сущности
      </figcaption>
    </figure>
  );
};

/** Бейдж «сжат»: лор свёрнут в `details`, а сводка короткая. */
export const CompactedBadge: React.FC = () => (
  <Badge variant="success" size="sm" className="gap-1 rounded-lg">
    <Minimize2 /> Сжат
  </Badge>
);

/** Бейдж статуса сущности: один тон из реестра, без `hover` и ручных `bg-*`. */
export const EntityStatusBadge: React.FC<{ kind: EntityStatusKind; status: string }> = ({
  kind,
  status,
}) => {
  const spec = ENTITY_STATUS_BADGES[kind][status];
  if (!spec) {
    // Чужой статус из старой книги: показываем как есть, но тоном «признак».
    return (
      <Badge variant="outline" size="sm" className="rounded-lg">
        {status}
      </Badge>
    );
  }
  const Icon = spec.icon;
  return (
    <Badge variant={spec.variant} size="sm" className="rounded-lg">
      {Icon ? <Icon aria-hidden /> : null}
      {spec.label}
    </Badge>
  );
};


/**
 * Блоки «Инварианты» и «Полный лор» в окне «Подробнее».
 * BB-2: длинный лор сворачивается до трёх строк, полный текст открывается в модалке.
 */
export const CanonLoreDetail: React.FC<{ entity: EntityCanonFields & { name?: string } }> = ({
  entity,
}) => {
  const [loreOpen, setLoreOpen] = useState(false);
  const facts = (entity.canonFacts || []).map(f => f.trim()).filter(Boolean);
  const details = (entity.details || '').trim();
  if (facts.length === 0 && !details) return null;

  return (
    <>
      {facts.length > 0 && (
        <DetailField label="Инварианты" icon={<ListChecks className="w-3.5 h-3.5 text-success" />}>
          <ul className="space-y-1">
            {facts.map((fact, idx) => (
              <li key={idx} className="flex items-start gap-1.5">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-success" />
                <span>{fact}</span>
              </li>
            ))}
          </ul>
        </DetailField>
      )}
      {details && (
        <DetailField label="Полный лор" icon={<Archive className="w-3.5 h-3.5 text-muted-foreground" />}>
          <p className="line-clamp-3 whitespace-pre-wrap">{details}</p>
          <button
            type="button"
            onClick={() => setLoreOpen(true)}
            className="mt-1.5 text-2xs font-medium text-primary transition-colors hover:text-primary dark:text-primary"
          >
            Развернуть
          </button>
        </DetailField>
      )}

      <ModalShell
        open={loreOpen}
        onOpenChange={setLoreOpen}
        size="lg"
        title={entity.name ? `Полный лор: ${entity.name}` : 'Полный лор'}
        footer={
          <Button variant="outline" onClick={() => setLoreOpen(false)} className="rounded-xl">
            Закрыть
          </Button>
        }
      >
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
          {details}
        </p>
      </ModalShell>
    </>
  );
};
