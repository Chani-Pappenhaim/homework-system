import { Download } from 'lucide-react';
import { cn } from '@/lib/utils';

/** The guide for students, a static file of the site; the teacher downloads it to send to her class. */
export const STUDENT_GUIDE = { href: '/student-guide.docx', fileName: 'מדריך לתלמידה.docx' } as const;

export function StudentGuideLink({ className }: { className?: string }) {
  return (
    <a
      href={STUDENT_GUIDE.href}
      download={STUDENT_GUIDE.fileName}
      className={cn('inline-flex items-center gap-1.5 text-xs font-semibold text-indigo hover:underline', className)}
    >
      <Download size={13} /> הורדת מדריך לתלמידה
    </a>
  );
}
