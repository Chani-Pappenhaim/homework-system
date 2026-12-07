import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Github, CheckCircle, Clock, Bot, Check, BookOpen, ClipboardList, Paperclip, Sparkles, ChevronDown, ChevronUp } from 'lucide-react';
import { lessonsApi } from '@/api/lessons.api';
import { submissionsApi, isVideoFile } from '@/api/submissions.api';
import { gradesApi } from '@/api/grades.api';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { MarkdownRenderer } from '@/components/ui/markdown-renderer';
import { PrintButton } from '@/components/ui/print-button';
import { ContactTeacherText } from '@/components/student/ContactTeacherText';
import { MarkdownField } from '@/components/ui/markdown-field';
import { FileUpload } from '@/components/ui/file-upload';
import { FileGallery } from '@/components/ui/file-gallery';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import useAuthStore from '@/store/authStore';
import QuizContent from '@/components/student/QuizContent';
import { DeleteSubmissionButton } from '@/components/student/DeleteSubmissionButton';
import { cn, formatDateFull, formatDateTime, isOverdue, toExternalUrl } from '@/lib/utils';
import { getApiErrorMessage } from '@/lib/errors';
import { useTeacherRequest } from '@/hooks/useTeacherRequest';
import { unwrap } from '@/lib/api-utils';
import { useTabParam } from '@/hooks/useTabParam';
import { useQueryParam } from '@/hooks/useQueryParam';
import { AI_AVAILABILITY_QUERY_KEY, useAiAvailability } from '@/hooks/useAiAvailability';
import { usePageTitle } from '@/hooks/usePageTitle';
import type { LessonPageProps } from '@/components/lesson/LessonRoute';
import type { AssignmentDTO, MySubmission } from '@/types';
import { AssignmentFlags } from '@/components/lesson/AssignmentFlags';
import { DetailSection } from '@/components/lesson/DetailSection';
import { allowedMethodsLabel, latePenaltyText, submissionMethodLabel } from '@/lib/submission-method';

const TABS = ['content', 'files', 'quiz', 'assignments'] as const;

export default function StudentLessonDetailPage({ lessonId, lessonNumber }: Partial<LessonPageProps> = {}) {
  const params = useParams<{ id: string }>();
  const id = lessonId ?? params.id;
  const qc = useQueryClient();
  const [tab, setTab] = useTabParam(TABS, 'content');
  // `?assignment=<id>`: the link to one assignment, scrolled to where she submits it.
  const [focusedAssignmentId] = useQueryParam('assignment');

  const { data, isLoading } = useQuery({
    queryKey: ['lesson', id],
    queryFn: () => lessonsApi.get(id!),
  });

  const { data: mineData } = useQuery({
    queryKey: ['mine'],
    queryFn: () => submissionsApi.mine(),
  });

  const lesson = data?.data.data.lesson;
  usePageTitle(lesson?.topic, lessonNumber ? `שיעור ${lessonNumber}` : null);
  const submitted: MySubmission[] = unwrap(mineData)?.submitted ?? [];

  const [progressError, setProgressError] = useState('');
  const contentRef = useRef<HTMLDivElement>(null);

  const progressMutation = useMutation({
    mutationFn: (completed: boolean) => lessonsApi.setProgress(id!, completed),
    onSuccess: () => {
      setProgressError('');
      qc.invalidateQueries({ queryKey: ['lesson', id] });
      qc.invalidateQueries({ queryKey: ['courses'] });
      qc.invalidateQueries({ queryKey: ['course'] });
    },
    onError: (e: any) => setProgressError(e?.response?.data?.error ?? 'לא ניתן לסמן שהשיעור הושלם'),
  });

  const viewFileMutation = useMutation({
    mutationFn: (fileId: string) => lessonsApi.markFileViewed(id!, fileId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lesson', id] }),
  });

  const unviewFileMutation = useMutation({
    mutationFn: (fileId: string) => lessonsApi.unmarkFileViewed(id!, fileId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lesson', id] }),
  });

  if (isLoading) return <div className="p-6 text-ink/50">טוען...</div>;
  if (!lesson) return <div className="p-6 text-coral">שיעור לא נמצא</div>;

  const hasAssignments = lesson.assignments.length > 0;
  const hasFiles = lesson.files.length > 0;
  // `exists` already means "published and available to take" — a draft quiz reads as false.
  const hasQuiz = !!lesson.quiz?.exists;
  const requiredFiles = lesson.files.filter((f) => f.required);
  const pendingRequiredFiles = requiredFiles.filter((f) => !f.viewed);
  const viewedRequiredCount = requiredFiles.length - pendingRequiredFiles.length;

  return (
    <div className="space-y-5" dir="rtl">
      <PageHeader
        title={lesson.topic}
        meta={[lessonNumber && `שיעור ${lessonNumber}`, lesson.lessonDate && formatDateFull(lesson.lessonDate)].filter(Boolean).join(' · ') || undefined}
        back={`/student/courses/${lesson.courseId}`}
        backLabel="חזרה לקורס"
        actions={
          <div className="flex flex-col items-end gap-1">
            <button
              onClick={() => progressMutation.mutate(!lesson.completed)}
              disabled={progressMutation.isPending || (!lesson.completed && pendingRequiredFiles.length > 0)}
              title={!lesson.completed && pendingRequiredFiles.length > 0 ? 'יש לסמן קודם את כל קבצי החובה כנצפו' : undefined}
              className={cn(
                'lift flex shrink-0 items-center gap-1.5 rounded-input border border-rule px-3 py-2 text-sm font-semibold shadow-soft disabled:opacity-50',
                lesson.completed ? 'bg-sage text-sheet' : 'bg-butter/40 text-clay',
              )}
            >
              <Check size={15} strokeWidth={3} />
              {lesson.completed ? 'הושלם - בטלי סימון' : 'סיימתי את השיעור'}
            </button>
            {!lesson.completed && pendingRequiredFiles.length > 0 && (
              <p className="text-xs text-coral">נותרו {pendingRequiredFiles.length} קבצי חובה לצפייה</p>
            )}
            {progressError && <p className="text-xs text-coral">{progressError}</p>}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => setTab('content')}
          className={cn(
            'flex items-center gap-1.5 rounded-lg border border-rule px-4 py-2 text-sm font-semibold transition-colors',
            tab === 'content' ? 'bg-ink text-sheet shadow-soft' : 'bg-sheet text-ink-soft hover:bg-ground',
          )}
        >
          <BookOpen size={15} /> תוכן שיעור
        </button>
        <button
          onClick={() => setTab('files')}
          className={cn(
            'flex items-center gap-1.5 rounded-lg border border-rule px-4 py-2 text-sm font-semibold transition-colors',
            tab === 'files' ? 'bg-ink text-sheet shadow-soft' : 'bg-sheet text-ink-soft hover:bg-ground',
          )}
        >
          <Paperclip size={15} /> חומרי עזר
          {pendingRequiredFiles.length > 0 && (
            <span className="rounded-full bg-coral px-1.5 py-0.5 text-[10px] font-bold text-sheet">
              {pendingRequiredFiles.length}
            </span>
          )}
        </button>
        <button
          onClick={() => setTab('assignments')}
          className={cn(
            'flex items-center gap-1.5 rounded-lg border border-rule px-4 py-2 text-sm font-semibold transition-colors',
            tab === 'assignments' ? 'bg-ink text-sheet shadow-soft' : 'bg-sheet text-ink-soft hover:bg-ground',
          )}
        >
          <ClipboardList size={15} /> מטלות
        </button>
        <button
          onClick={() => hasQuiz && setTab('quiz')}
          disabled={!hasQuiz}
          title={hasQuiz ? undefined : 'אין חידון זמין לשיעור זה'}
          className={cn(
            'flex items-center gap-1.5 rounded-lg border border-rule px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-sheet',
            tab === 'quiz' ? 'bg-ink text-sheet shadow-soft' : 'bg-sheet text-ink-soft hover:bg-ground',
          )}
        >
          <Sparkles size={15} /> חידון
        </button>
      </div>

      {tab === 'content' && (
        <div className="space-y-5">
          {lesson.contentMd ? (
            <Card>
              <CardContent className="space-y-3">
                <div className="flex justify-end"><PrintButton target={contentRef} title={lesson.topic} /></div>
                <div ref={contentRef}><MarkdownRenderer content={lesson.contentMd} /></div>
              </CardContent>
            </Card>
          ) : (
            <p className="text-sm text-ink/50">אין תוכן כתוב לשיעור זה</p>
          )}

          {lesson.githubUrls.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {lesson.githubUrls.map((url, i) => (
                <a key={i} href={toExternalUrl(url)} target="_blank" rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm border border-rule/20 rounded-input px-4 py-2 text-ink hover:bg-ground/60 transition">
                  <Github size={14} /> {lesson.githubUrls.length > 1 ? `קוד השיעור #${i + 1}` : 'קוד השיעור ב-GitHub'}
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'files' && (
        <Card>
          <CardHeader className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold">חומרי עזר</h2>
            {requiredFiles.length > 1 && (
              <span className="text-xs font-semibold text-ink-soft">
                {viewedRequiredCount}/{requiredFiles.length} קבצי חובה נצפו
              </span>
            )}
          </CardHeader>
          <CardContent>
            {hasFiles ? (
              <FileGallery source="lesson"
                files={lesson.files}
                onMarkViewed={(fileId) => viewFileMutation.mutate(fileId)}
                onUnmarkViewed={(fileId) => unviewFileMutation.mutate(fileId)}
              />
            ) : (
              <p className="text-sm text-ink/50">אין חומרי עזר לשיעור זה</p>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'assignments' && (
        <div className="space-y-5">
          {hasAssignments ? (
            lesson.assignments.map((a) => {
              const sub = submitted.find((s) => s.assignmentId === a.id);
              return <AssignmentCard key={a.id} assignment={a} submission={sub} focused={a.id === focusedAssignmentId} />;
            })
          ) : (
            <p className="text-sm text-ink/50">אין מטלות לשיעור זה</p>
          )}
        </div>
      )}

      {tab === 'quiz' && (
        hasQuiz ? <QuizContent lessonId={lesson.id} /> : <p className="text-sm text-ink/50">אין חידון זמין לשיעור זה</p>
      )}
    </div>
  );
}

/** What the AI review of an exercise given in parts reads, and the tags she has to push for it. */
function GitTagsHint({ fromTag, toTag }: { fromTag?: string | null; toTag?: string | null }) {
  const tags = [fromTag, toTag].filter((t): t is string => Boolean(t));
  return (
    <div className="text-xs text-ink/70 space-y-1">
      <p>
        בדיקת ה-AI קוראת את הריפו{' '}
        {toTag ? <>בתגית <code dir="ltr">{toTag}</code></> : 'במצבו העדכני'}
        {fromTag && <>, ואת השינויים מאז התגית <code dir="ltr">{fromTag}</code></>}.
        {' '}לפני שמבקשים בדיקה, צריך ליצור כל תגית על הקומיט של החלק שלה ולדחוף אותה ל-GitHub:
      </p>
      <pre dir="ltr" className="bg-ground/60 rounded p-2 text-left whitespace-pre-wrap">
        {tags.map((t) => `git tag ${t}\ngit push origin ${t}`).join('\n')}
      </pre>
    </div>
  );
}

/** The notices the server attached to an accepted submission. */
function warningsOf(res: unknown): string[] {
  const warnings = (res as { data?: { data?: { warnings?: unknown } } })?.data?.data?.warnings;
  return Array.isArray(warnings) ? warnings.filter((w): w is string => typeof w === 'string') : [];
}

function AssignmentCard({ assignment: a, submission: sub, focused = false }: {
  assignment: AssignmentDTO; submission: MySubmission | undefined; focused?: boolean;
}) {
  const qc = useQueryClient();
  const [repoName, setRepoName] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [showAiReview, setShowAiReview] = useState(false);
  const [aiLimitReached, setAiLimitReached] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  // Things about an accepted submission she should still act on, e.g. a missing git tag.
  const [warnings, setWarnings] = useState<string[]>([]);
  const overdue = Boolean(a.deadline && isOverdue(a.deadline));
  const { data: latePolicyData } = useQuery({
    queryKey: ['late-penalty'], queryFn: () => gradesApi.latePolicy(), enabled: overdue && !sub, staleTime: 5 * 60_000,
  });
  const latePolicy = unwrap(latePolicyData);

  const lateRequest = useTeacherRequest(
    (reason) => `בקשת הגשה מאוחרת עבור "${a.title}"${reason ? `: ${reason}` : ''}`,
    a.id,
    `בקשת הגשה מאוחרת: ${a.title}`,
  );
  const aiExtraRequest = useTeacherRequest(
    (reason) => `בקשה לבדיקת AI נוספת עבור "${a.title}"${reason ? `: ${reason}` : ''}`,
    a.id,
    `בקשה לבדיקת AI נוספת: ${a.title}`,
  );

  const ai = useAiAvailability();
  // The teacher may turn AI review off per assignment; a review she approved before that still shows.
  const aiReviewOff = a.aiReviewEnabled === false;

  const aiReviewMutation = useMutation({
    mutationFn: () => submissionsApi.requestAiReview(sub!.id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['mine'] }); setAiLimitReached(false); setError(''); },
    onError: (e: any) => {
      // The AI ran out since the page loaded — refresh the check so the buttons give way to the note.
      if (e?.response?.status === 503) qc.invalidateQueries({ queryKey: AI_AVAILABILITY_QUERY_KEY });
      if (e?.response?.data?.error === 'AI review limit reached') {
        setAiLimitReached(true);
        setError('');
      } else {
        setError(getApiErrorMessage(e, 'שגיאה בבקשת בדיקה'));
      }
    },
  });

  const fileMutation = useMutation({
    mutationFn: async (file: File) => {
      setUploadProgress(0);
      return isVideoFile(file)
        ? submissionsApi.submitVideo(a.id, file, notes || undefined, setUploadProgress)
        : submissionsApi.submitFile(a.id, file, notes || undefined, setUploadProgress);
    },
    onSuccess: (res) => { qc.invalidateQueries({ queryKey: ['mine'] }); setError(''); setNotes(''); setWarnings(warningsOf(res)); },
    onError: (e: any) => setError(getApiErrorMessage(e, 'שגיאה בהגשה')),
    onSettled: () => setUploadProgress(null),
  });

  const repoMutation = useMutation({
    mutationFn: () => submissionsApi.submitRepo(a.id, repoName, notes || undefined),
    onSuccess: (res) => { qc.invalidateQueries({ queryKey: ['mine'] }); setRepoName(''); setNotes(''); setError(''); setWarnings(warningsOf(res)); },
    onError: (e: any) => setError(getApiErrorMessage(e, 'שגיאה בהגשה')),
  });

  const githubUsername = useAuthStore((s) => s.user?.githubUsername);
  const descriptionRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLDivElement>(null);
  // A long brief pushes the submission to the bottom of the page; hiding it
  // leaves the title and the submission, so it is clear which one is which.
  const [briefHidden, setBriefHidden] = useState(false);

  useEffect(() => {
    if (focused) submitRef.current?.scrollIntoView?.({ block: 'center' });
  }, [focused]);
  // Mirrors the server's normalizeRepoName so the preview matches what gets saved.
  const cleanRepo = repoName.trim().replace(/\/+$/, '').replace(/\.git$/i, '').split('/').pop() ?? '';
  const githubPreview = cleanRepo && githubUsername ? `https://github.com/${githubUsername}/${cleanRepo}` : '';

  const fileInput = a.allowFile && (
    <FileUpload
      confirmLabel="הגש"
      accept={a.allowedTypes.length ? a.allowedTypes.map((t) => `.${t}`).join(',') : undefined}
      onFile={(file) => fileMutation.mutate(file)}
      label={
        fileMutation.isPending
          ? `מעלה... ${uploadProgress ?? 0}%`
          : a.allowedTypes.length ? `קבצים מורשים: ${a.allowedTypes.join(', ')}` : 'גרור קובץ לכאן'
      }
    />
  );
  const repoInput = a.allowGithub && (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input
          placeholder="שם הפרויקט ב-GitHub"
          value={repoName}
          onChange={(e) => setRepoName(e.target.value)}
          wrapperClassName="min-w-0 flex-1"
        />
        <Button
          size="sm"
          variant="outline"
          loading={repoMutation.isPending}
          onClick={() => repoMutation.mutate()}
          disabled={!repoName.trim()}
        >
          הגש
        </Button>
      </div>
      {!githubUsername ? (
        <p className="text-xs text-coral">
          לא הוגדר שם משתמש GitHub בחשבון שלך -{' '}
          <Link to="/student/profile" className="font-semibold underline">יש לעדכן אותו בפרופיל</Link>{' '}
          לפני הגשת ריפו
        </p>
      ) : githubPreview && (
        <a
          href={githubPreview}
          target="_blank"
          rel="noreferrer"
          dir="ltr"
          className="flex w-fit items-center gap-1 text-xs text-clay hover:underline"
        >
          <Github size={11} /> {githubPreview}
        </a>
      )}
    </div>
  );
  // Both parts are required and only one is in: the other can still be added.
  const bothRequired = Boolean(a.requireBoth && a.allowGithub && a.allowFile);
  const missingPart = sub && bothRequired ? (!sub.githubUrl ? 'repo' : !sub.fileUrl ? 'file' : null) : null;

  return (
    <Card className={cn(focused && 'ring-2 ring-clay/60')}>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-display text-base font-bold">
            {a.title}
            <AssignmentFlags optional={a.optional} />
          </h3>
          <div className="flex shrink-0 items-center gap-2">
            {!sub && (
              <button
                type="button"
                onClick={() => submitRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })}
                className="flex items-center gap-1 text-xs text-clay hover:underline"
              >
                <ChevronDown size={12} /> מעבר להגשה
              </button>
            )}
            {a.description && (
              <button
                type="button"
                onClick={() => setBriefHidden(!briefHidden)}
                className="flex items-center gap-1 text-xs text-clay hover:underline"
              >
                {briefHidden ? <><ChevronDown size={12} /> הצגת התיאור</> : <><ChevronUp size={12} /> הסתרת התיאור</>}
              </button>
            )}
            {sub ? (
              <Badge variant="success"><CheckCircle size={10} className="ml-1" /> הוגש</Badge>
            ) : a.deadline && isOverdue(a.deadline) ? (
              <Badge variant="default">פג תוקף</Badge>
            ) : (
              <Badge variant="warning"><Clock size={10} className="ml-1" /> ממתין</Badge>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {a.description && !briefHidden && (
          <>
            <div className="flex justify-end"><PrintButton target={descriptionRef} title={a.title} /></div>
            <div ref={descriptionRef}><MarkdownRenderer content={a.description} className="text-ink/80" /></div>
            {a.description.length > 1500 && (
              <button
                type="button"
                onClick={() => setBriefHidden(true)}
                className="flex items-center gap-1 text-xs text-clay hover:underline"
              >
                <ChevronUp size={12} /> הסתרת התיאור
              </button>
            )}
          </>
        )}
        {a.deadline && (
          <p className="text-xs text-ink/50">מועד אחרון: <span className="font-medium">{formatDateFull(a.deadline)}</span></p>
        )}

        <DetailSection title="אופן ההגשה" summary={allowedMethodsLabel(a)}>
          <span className="text-ink">{allowedMethodsLabel(a)}</span>
          {a.allowFile && a.allowedTypes.length > 0 && (
            <span className="text-xs text-ink/55"> ({a.allowedTypes.join(', ')})</span>
          )}
        </DetailSection>

        <div ref={submitRef} className="space-y-3 border-t border-rule pt-3">
          {!sub && <p className="text-xs font-semibold text-ink-soft">הגשה: {a.title}</p>}
          {sub ? (
            <DetailSection title="ההגשה שלך" summary={`הוגש ${formatDateTime(sub.submittedAt)}`}>
            <div className="space-y-3">
              <div className="bg-sage/10 border border-sage/30 rounded-input p-3 text-sm space-y-1">
                <p className="text-sage font-medium">הגשתך התקבלה בהצלחה ✓</p>
                <p className="text-ink/70 text-xs">הוגש: {formatDateTime(sub.submittedAt)}</p>
                <p className="text-ink/70 text-xs">אופן ההגשה: {submissionMethodLabel(sub)}</p>
                {sub.submittedByTeacher && <p className="text-ink/70 text-xs">הוגש במקומך על ידי המורה</p>}
                {sub.isLate && <Badge variant="warning">הוגש באיחור</Badge>}
                {sub.notes && <div className="text-xs text-ink/70"><span>הערה:</span><MarkdownRenderer content={sub.notes} className="text-xs" /></div>}
                {sub.grade && (
                  <div className="mt-2 space-y-1">
                    {sub.grade.submissionScore != null && <p className="font-semibold">ציון הגשה: {sub.grade.submissionScore}</p>}
                    {sub.grade.contentScore != null && <p className="font-semibold">ציון תוכן: {sub.grade.contentScore}</p>}
                    {sub.grade.feedback && <MarkdownRenderer content={sub.grade.feedback} className="text-xs" />}
                    {sub.grade.checklist?.map((c) => (
                      <div key={c.id} className={`text-xs flex items-center gap-1 ${c.checked ? 'text-sage' : 'text-ink/50'}`}>
                        {c.checked ? '✓' : '✗'} {c.text}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {missingPart && (
                <div className="space-y-2 rounded-input border border-butter bg-butter/30 p-3">
                  <p className="text-xs text-ink/80">
                    {missingPart === 'repo' ? 'חסר קישור ל-GitHub.' : 'חסר קובץ.'} במטלה הזאת מגישים את שניהם; עד שיוגש גם החלק החסר, ציון ההגשה הוא חצי.
                  </p>
                  {missingPart === 'repo' ? repoInput : fileInput}
                  {error && <p className="text-coral text-xs">{error}</p>}
                </div>
              )}
              {warnings.map((w) => (
                <p key={w} role="alert" className="rounded-input border border-coral/40 bg-coral/10 px-3 py-2 text-xs text-ink">{w}</p>
              ))}

              <DeleteSubmissionButton submission={sub} />

              {(sub.githubUrl || sub.fileUrl) && (!aiReviewOff || (sub.aiStatus === 'done' && sub.aiApproved)) && (
                <div className="border border-rule/15 rounded-input p-3 text-sm space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 font-medium text-ink"><Bot size={14} /> בדיקת AI</span>
                    {sub.aiStatus === 'none' && !aiLimitReached && ai.available && (
                      <Button size="sm" variant="outline" loading={aiReviewMutation.isPending}
                        onClick={() => aiReviewMutation.mutate()}>
                        בקשי בדיקה
                      </Button>
                    )}
                    {sub.aiStatus === 'pending' && <Badge variant="warning">בודק...</Badge>}
                    {sub.aiStatus === 'done' && !sub.aiApproved && <Badge variant="success">נבדק ✓</Badge>}
                    {sub.aiStatus === 'error' && (aiLimitReached || !ai.available ? <Badge variant="default">הבדיקה נכשלה</Badge> : (
                      <Button size="sm" variant="outline" loading={aiReviewMutation.isPending}
                        onClick={() => aiReviewMutation.mutate()}>
                        בקשי בדיקה שוב
                      </Button>
                    ))}
                  </div>
                  {sub.githubUrl && !aiReviewOff && (a.aiGitToTag || a.aiGitFromTag) && sub.aiStatus !== 'done' && (
                    <GitTagsHint fromTag={a.aiGitFromTag} toTag={a.aiGitToTag} />
                  )}
                  {sub.aiStatus === 'error' && (
                    <ContactTeacherText
                      className="text-xs text-coral"
                      text={sub.aiError || 'בדיקת ה-AI לא הצליחה. אפשר לבקש בדיקה שוב.'}
                      about={`בנוגע לבדיקת ה-AI של המטלה "${a.title}": `}
                    />
                  )}
                  {aiLimitReached && (
                    <div className="space-y-2 pt-1">
                      <p className="text-xs text-ink/70">נוצל מספר בדיקות ה-AI המותר להגשה זו.</p>
                      {aiExtraRequest.sent ? (
                        <p className="text-xs text-sage font-medium">הבקשה נשלחה למורה ✓</p>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => aiExtraRequest.setFormOpen(!aiExtraRequest.formOpen)}>
                          בקשי בדיקה נוספת מהמורה
                        </Button>
                      )}
                      {aiExtraRequest.formOpen && !aiExtraRequest.sent && (
                        <div className="space-y-2">
                          <MarkdownField
                            label="הסבר קצר לבקשה (אופציונלי)"
                            rows={2}
                            value={aiExtraRequest.reason}
                            onChange={aiExtraRequest.setReason}
                          />
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              loading={aiExtraRequest.sending}
                              onClick={() => aiExtraRequest.send()}
                            >
                              שלחי בקשה
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => { aiExtraRequest.setFormOpen(false); aiExtraRequest.setReason(''); }}>
                              ביטול
                            </Button>
                          </div>
                          {aiExtraRequest.error && <p className="text-coral text-xs">{aiExtraRequest.error}</p>}
                        </div>
                      )}
                    </div>
                  )}
                  {sub.aiStatus === 'done' && (
                    <div className="space-y-2 pt-1">
                      {sub.aiApproved && sub.aiScore != null ? (
                        <p className="font-semibold text-ink">ציון: {sub.aiScore}</p>
                      ) : (
                        <p className="text-xs text-ink/50">הציון יוצג אחרי שהמורה תאשר אותו</p>
                      )}
                      {sub.aiVerbalReview && <p className="text-ink/70 text-xs">{sub.aiVerbalReview}</p>}
                      {sub.aiCodeReview && (
                        <>
                          <button className="text-xs text-clay underline" onClick={() => setShowAiReview(!showAiReview)}>
                            {showAiReview ? 'הסתירי הערות מפורטות' : 'הצגי הערות מפורטות'}
                          </button>
                          {showAiReview && (
                            <pre className="text-xs bg-ground/60 rounded p-2 whitespace-pre-wrap">{sub.aiCodeReview}</pre>
                          )}
                        </>
                      )}
                    </div>
                  )}
                  {/* While the AI is unavailable its note replaces the request buttons and their errors. */}
                  {(sub.aiStatus === 'none' || sub.aiStatus === 'error') && !aiLimitReached && !ai.available ? (
                    <p className="text-xs text-ink/70">{ai.message}</p>
                  ) : error && <p className="text-coral text-xs">{error}</p>}
                </div>
              )}
            </div>
            </DetailSection>
          ) : (
            <>
              {a.requireBoth && a.allowGithub && a.allowFile && (
                <p className="text-xs text-ink/70">
                  במטלה הזאת מגישים קישור GitHub וגם קובץ. אפשר להגיש כל אחד בנפרד, אבל הגשה של אחד בלבד תקבל חצי מציון ההגשה.
                </p>
              )}
              {overdue && (
                <p className="rounded-input border border-butter bg-butter/30 px-3 py-2 text-xs text-ink/80">
                  {latePolicy
                    ? latePenaltyText(latePolicy.perDay, latePolicy.max)
                    : 'הגשה באיחור אפשרית, וייתכן ניכוי נקודות על כל יום איחור.'}
                  {' '}אפשר להגיש כאן גם בלי בקשה; הבקשה למורה (בהמשך העמוד) נועדה למי שרוצה אישור לאיחור.
                </p>
              )}
              {/* Above the upload and the repo field, so the note is written before submitting by either way. */}
              <MarkdownField
                id={`submission-notes-${a.id}`}
                label="הערה למורה (אופציונלי)"
                rows={2}
                value={notes}
                onChange={setNotes}
              />
              {fileInput}
              {repoInput}
              {error && <p className="text-coral text-xs">{error}</p>}
              {/* Below the form: the form is there to use, the request is only for those who want the teacher's approval. */}
              {overdue && (
                <div className="space-y-2 border-t border-rule/30 pt-3">
                  {lateRequest.sent ? (
                    <p className="text-xs text-sage font-medium">הבקשה נשלחה למורה ✓</p>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => lateRequest.setFormOpen(!lateRequest.formOpen)}
                    >
                      בקשי אישור הגשה מאוחרת
                    </Button>
                  )}
                  {lateRequest.formOpen && !lateRequest.sent && (
                    <div className="space-y-2">
                      <MarkdownField
                        label="סיבת האיחור (אופציונלי)"
                        rows={2}
                        value={lateRequest.reason}
                        onChange={lateRequest.setReason}
                      />
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          loading={lateRequest.sending}
                          onClick={() => lateRequest.send()}
                        >
                          שלחי בקשה
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => { lateRequest.setFormOpen(false); lateRequest.setReason(''); }}>
                          ביטול
                        </Button>
                      </div>
                      {lateRequest.error && <p className="text-coral text-xs">{lateRequest.error}</p>}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
