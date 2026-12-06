import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import QuizPanel from '@/components/teacher/QuizPanel';
import { cn } from '@/lib/utils';

/**
 * The quiz's questions and their editing, under a heading that folds them away.
 * It starts folded once a quiz exists (the class results are what she opens the
 * quiz for) and open while there is none, where creating it is the whole point.
 * The panel stays mounted while folded, so unsaved edits and generation progress are not lost.
 */
export function QuizEditorSection({ lessonId, hasContent, hasFiles, quizExists }: {
  lessonId: string;
  hasContent: boolean;
  hasFiles: boolean;
  quizExists: boolean;
}) {
  const [open, setOpen] = useState(!quizExists);
  const bodyId = useId();
  return (
    <section>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 py-2 text-right font-sans text-sm font-semibold text-ink/70 hover:text-ink"
      >
        <ChevronDown size={16} className={cn('shrink-0 transition-transform', !open && 'rotate-90')} />
        תוכן החידון ועריכת השאלות
      </button>
      <div id={bodyId} hidden={!open}>
        <QuizPanel lessonId={lessonId} hasContent={hasContent} hasFiles={hasFiles} />
      </div>
    </section>
  );
}
