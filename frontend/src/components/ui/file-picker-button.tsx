import { useId, useRef } from 'react';
import { Paperclip } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface FilePickerButtonProps {
  /** Called with the chosen file; the native input is reset so the same file can be chosen again. */
  onFile: (file: File) => void;
  accept?: string;
  label?: string;
  /** Name of the file chosen so far, shown beside the button. */
  fileName?: string;
  emptyText?: string;
  disabled?: boolean;
  className?: string;
}

/** A site-styled file chooser: the browser's native input stays hidden behind a regular button. */
export function FilePickerButton({
  onFile, accept, label = 'בחירת קובץ', fileName, emptyText = 'לא נבחר קובץ', disabled, className,
}: FilePickerButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const nameId = useId();
  return (
    <div className={cn('flex flex-wrap items-center gap-3', className)}>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        hidden
        tabIndex={-1}
        aria-describedby={nameId}
        data-testid="file-picker-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
      <Button type="button" size="sm" variant="secondary" disabled={disabled} onClick={() => inputRef.current?.click()}>
        <Paperclip size={13} /> {label}
      </Button>
      <span id={nameId} dir="auto" className={cn('min-w-0 truncate text-xs', fileName ? 'font-medium text-ink' : 'text-ink-soft')}>
        {fileName || emptyText}
      </span>
    </div>
  );
}
