import { useId, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useQuery } from '@tanstack/react-query';
import { lessonsApi } from '@/api/lessons.api';
import { quizzesApi } from '@/api/quizzes.api';
import QuizPanel from '@/components/teacher/QuizPanel';
import QuizDashboard from '@/components/teacher/QuizDashboard';
import { PageHeader } from '@/components/ui/page-header';
import type { QuizResultsDTO } from '@/types';
import { usePageTitle } from '@/hooks/usePageTitle';

/**
 * Standalone page for managing a lesson's quiz: the class-wide results on top,
 * then the question editor, which can be folded away. The editor stays mounted
 * while folded, so unsaved edits and generation progress are not lost.
 */
export default function TeacherQuizPage() {
  usePageTitle('בוחן');
  const { lessonId } = useParams<{ lessonId: string }>();
  const [editorOpen, setEditorOpen] = useState(true);
  const editorId = useId();

  const { data: lessonData, isLoading } = useQuery({
    queryKey: ['lesson', lessonId],
    queryFn: () => lessonsApi.get(lessonId!),
    enabled: Boolean(lessonId),
  });

  // null here just means "no quiz yet" — the panel below handles that case.
  const { data: resultsData } = useQuery({
    queryKey: ['quiz-results', lessonId],
    queryFn: () => quizzesApi.results(lessonId!),
    enabled: Boolean(lessonId),
    retry: false,
  });

  const lesson = lessonData?.data.data.lesson;
  const results = (resultsData?.data as any)?.data as QuizResultsDTO | undefined;

  if (isLoading) return <div className="p-6 text-ink/50">טוען…</div>;
  if (!lesson) return <div className="p-6 text-coral">שיעור לא נמצא</div>;

  return (
    <div className="space-y-5" dir="rtl">
      <PageHeader
        title="חידון השיעור"
        meta={lesson.topic}
        back={`/teacher/lessons/${lessonId}`}
        backLabel="חזרה לשיעור"
      />

      {results && <QuizDashboard data={results} />}

      <section>
        <button
          type="button"
          aria-expanded={editorOpen}
          aria-controls={editorId}
          onClick={() => setEditorOpen((o) => !o)}
          className="flex w-full items-center gap-2 py-2 text-right font-sans text-sm font-semibold text-ink/70 hover:text-ink"
        >
          <ChevronDown size={16} className={cn('shrink-0 transition-transform', !editorOpen && 'rotate-90')} />
          תוכן החידון ועריכת השאלות
        </button>
        <div id={editorId} hidden={!editorOpen}>
          <QuizPanel
            lessonId={lessonId!}
            hasContent={Boolean(lesson.contentMd?.trim())}
            hasFiles={lesson.files.length > 0}
          />
        </div>
      </section>
    </div>
  );
}
