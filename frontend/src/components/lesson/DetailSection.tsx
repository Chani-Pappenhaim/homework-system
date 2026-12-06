import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

/** A part of a page that can be folded away; folded, it keeps a short summary. */
export function DetailSection({ title, summary, children }: { title: string; summary?: string; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  const bodyId = useId();
  return (
    <section>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 py-2.5 text-right text-xs font-semibold text-ink/60 hover:text-ink"
      >
        <ChevronDown size={15} className={cn('shrink-0 transition-transform', !open && 'rotate-90')} />
        {title}
        {!open && summary && <span className="truncate font-normal text-ink/50">· {summary}</span>}
      </button>
      {open && <div id={bodyId} className="pb-3 pr-6 text-sm text-ink/85">{children}</div>}
    </section>
  );
}
