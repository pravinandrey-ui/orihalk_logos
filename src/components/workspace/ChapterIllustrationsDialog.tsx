import React from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { Button } from '../ui/button';
import { ModalShell } from '../ui/modal-shell';
import { ChapterIllustrations } from './ChapterIllustrations';

interface ChapterIllustrationsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * «Иллюстрации главы» — диалог из меню «…» строки рабочей зоны.
 *
 * Почему диалог, а не раздел полосы: подпись, «К тексту» и очистка сирот нужны
 * раз в несколько глав, а отдельный значок занимал место рядом с «Планом» и
 * «Правками». Вставка картинки как была — кнопка «Иллюстрация» в панели
 * форматирования и маркер в тексте; здесь только управление тем, что уже стоит
 * в главе.
 */
export const ChapterIllustrationsDialog: React.FC<ChapterIllustrationsDialogProps> = ({
  open,
  onOpenChange,
}) => (
  <ModalShell
    open={open}
    onOpenChange={onOpenChange}
    size="lg"
    title="Иллюстрации главы"
    description="Подписи, «К тексту» и очистка картинок, на которые не ссылается ни одна глава."
    icon={<ImageIcon className="h-5 w-5" />}
    testId="chapter-illustrations-dialog"
    footer={
      <Button
        variant="outline"
        size="sm"
        onClick={() => onOpenChange(false)}
        className="rounded-xl text-xs"
      >
        Закрыть
      </Button>
    }
  >
    <ChapterIllustrations />
  </ModalShell>
);
