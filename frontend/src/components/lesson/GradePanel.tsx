import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Github, Bot, RotateCcw, CheckCircle, Sparkles, RefreshCw, ChevronLeft, Pencil, Unlock, Clock } from 'lucide-react';
import { gradesApi } from '@/api/grades.api';
import { submissionsApi } from '@/api/submissions.api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { MarkdownField } from '@/components/ui/markdown-field';
import { MarkdownRenderer } from '@/components/ui/markdown-renderer';
import { useToast } from '@/components/ui/toast';
import { getApiErrorMessage } from '@/lib/errors';
import { apiFileUrl } from '@/lib/config';
import { AI_AVAILABILITY_QUERY_KEY, useAiAvailability } from '@/hooks/useAiAvailability';
import type { AssignmentDTO, ChecklistResult, GradeDTO, SubmissionDTO } from '@/types';

interface GradeForm {
  submissionScore: string;
  contentScore: string;
  feedback: string;
  checklist: ChecklistResult[];
}

type SaveMode = 'save' | 'approve' | 'next' | 'allow';

/** The finished AI review's score, as the content score it suggests ('' when there is none). */
const aiSuggestion = (s: Pick<SubmissionDTO, 'aiStatus' | 'aiScore'>) =>
  s.aiStatus === 'done' && s.aiScore != null ? String(s.aiScore) : '';

function initialForm(submission: SubmissionDTO, assignment: AssignmentDTO): GradeForm {
  const checklist = assignment.requirements?.map((r) => ({
    id: r.id, text: r.text,
    checked: submission.grade?.checklist?.find((c) => c.id === r.id)?.checked ?? false,
  })) ?? [];
  // Default suggestion: 100, minus 10 for a late submission, minus 5 per unchecked requirement.
  const unchecked = checklist.filter((c) => !c.checked).length;
  const suggested = Math.max(0, 100 - (submission.isLate ? 10 : 0) - unchecked * 5);
  return {
    submissionScore: String(submission.grade?.submissionScore ?? suggested),
    // No content score yet: the finished AI review's score is the suggestion.
    contentScore: submission.grade?.contentScore != null ? String(submission.grade.contentScore) : aiSuggestion(submission),
    feedback: submission.grade?.feedback ?? '',
    checklist,
  };
}

const sameForm = (a: GradeForm, b: GradeForm) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Grading one submission, inline on the assignment page. Mount it with
 * `key={submission.id}`: the form is filled once per submission, so a background
 * refetch (e.g. returning to the window) never wipes what the teacher is typing.
 */
export function GradePanel({ submission, assignment, onDirtyChange, onNext }: {
  submission: SubmissionDTO;
  assignment: AssignmentDTO;
  /** Unsaved edits, so the page can ask before switching to another student. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Present when there is a next submission — adds "save and go to next". */
  onNext?: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [baseline, setBaseline] = useState(() => initialForm(submission, assignment));
  const [form, setForm] = useState(baseline);
  const [showAiCodeReview, setShowAiCodeReview] = useState(false);
  // Optimistic AI flags until the refetch brings the server's version.
  const [overrides, setOverrides] = useState<Partial<SubmissionDTO>>({});
  useEffect(() => setOverrides({}), [submission]);
  const local = { ...submission, ...overrides };

  // An AI review that finishes (or that she corrects) while the panel is open
  // updates a content score that is still the AI's suggestion and untouched —
  // never one she typed or set herself. A review going back to pending keeps
  // the last suggestion.
  const lastAiSuggestion = useRef(aiSuggestion(submission));
  useEffect(() => {
    const next = aiSuggestion(local);
    const prev = lastAiSuggestion.current;
    if (!next || next === prev) return;
    lastAiSuggestion.current = next;
    if (form.contentScore === baseline.contentScore && (baseline.contentScore === prev || baseline.contentScore === '')) {
      setForm((f) => ({ ...f, contentScore: next }));
      setBaseline((b) => ({ ...b, contentScore: next }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [local.aiStatus, local.aiScore]);

  const dirty = !sameForm(form, baseline);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  // Once the panel is gone, nothing of it is left unsaved.
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  // Closing or reloading the page would drop what she typed: the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const setField = <K extends keyof GradeForm>(key: K, value: GradeForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const invalidateSubmissions = () => qc.invalidateQueries({ queryKey: ['submissions', assignment.id] });

  // Whichever button publishes (or hides) the grade, the same grade state shows at once, until the
  // refetch brings the server's version. Only approving the AI score also marks the AI review approved.
  const markPublished = (published: boolean, contentScore?: number | null, withAi = false) =>
    setOverrides((prev) => ({
      ...prev,
      ...(withAi ? { aiApproved: true } : {}),
      grade: {
        ...(local.grade ?? {}),
        ...(contentScore !== undefined ? { contentScore } : {}),
        contentApproved: published,
      } as GradeDTO,
    }));

  const saveMutation = useMutation({
    mutationFn: async (mode: SaveMode) => {
      await gradesApi.grade(local.id, {
        submissionScore: form.submissionScore ? Number(form.submissionScore) : null,
        // An emptied field is sent as null so the server clears it; undefined would leave the old value.
        contentScore: form.contentScore ? Number(form.contentScore) : null,
        feedback: form.feedback.trim() ? form.feedback : null,
        checklist: form.checklist,
      });
      if (mode === 'approve') await submissionsApi.approveContent(local.id);
      if (mode === 'allow') await submissionsApi.allowChanges(local.id, true);
    },
    onSuccess: (_, mode) => {
      setBaseline(form);
      if (mode === 'approve') markPublished(true, form.contentScore ? Number(form.contentScore) : null);
      if (mode === 'allow') setOverrides((prev) => ({ ...prev, changesAllowed: true }));
      invalidateSubmissions();
      toast.success(mode === 'approve' ? 'הציון נשמר ואושר לתלמידה' : mode === 'allow' ? 'המשוב נשמר והתלמידה יכולה לתקן ולהגיש שוב' : 'הציון נשמר בהצלחה');
      if (mode === 'next') onNext?.();
    },
    onError: (err) => toast.error(getApiErrorMessage(err, 'שמירת הציון נכשלה')),
  });
  const saving = (mode: SaveMode) => saveMutation.isPending && saveMutation.variables === mode;

  const restoreAiScoreMutation = useMutation({
    mutationFn: () => submissionsApi.restoreAiScore(local.id),
    onSuccess: (res) => {
      // The server put the AI's own score and comments back (undoing her edits to them)
      // and now holds that score as the content score, so it is not an unsaved change.
      const restored: Partial<SubmissionDTO> = res?.data?.data?.submission ?? {};
      const aiScore = restored.aiScore ?? local.aiScore;
      const contentScore = aiScore?.toString() ?? '';
      setOverrides((prev) => ({
        ...prev,
        aiScore: aiScore ?? null,
        ...('aiVerbalReview' in restored ? { aiVerbalReview: restored.aiVerbalReview } : {}),
        ...('aiCodeReview' in restored ? { aiCodeReview: restored.aiCodeReview } : {}),
      }));
      setAiEdit(null);
      setForm((prev) => ({ ...prev, contentScore }));
      setBaseline((prev) => ({ ...prev, contentScore }));
      invalidateSubmissions();
      toast.success('ציון ה-AI והערותיו הוחזרו כפי שה-AI כתב');
    },
    onError: (err) => toast.error(getApiErrorMessage(err, 'ההחזרה לציון ה-AI נכשלה')),
  });

  const approveAiMutation = useMutation({
    mutationFn: () => submissionsApi.approveAi(local.id),
    onSuccess: () => {
      markPublished(true, undefined, true);
      invalidateSubmissions();
    },
    onError: (err) => toast.error(getApiErrorMessage(err, 'אישור הציון נכשל')),
  });

  // Only GitHub, ZIP and Word submissions can be reviewed — the backend says the same.
  // An assignment the teacher turned AI review off for gets no new reviews; a past result still shows.
  const aiReviewOff = assignment.aiReviewEnabled === false;
  const aiReviewable = !aiReviewOff && (Boolean(local.githubUrl) || /\.(zip|docx)$/i.test(local.fileName ?? ''));
  const ai = useAiAvailability();

  const rerunAiMutation = useMutation({
    mutationFn: () => submissionsApi.rerunAiReview(local.id),
    onSuccess: () => {
      setOverrides((prev) => ({ ...prev, aiStatus: 'pending', aiApproved: false }));
      invalidateSubmissions();
      toast.success('בדיקת ה-AI הופעלה מחדש - התוצאה תופיע בעוד דקה-שתיים');
    },
    onError: (err: any) => {
      if (err?.response?.status === 503) qc.invalidateQueries({ queryKey: AI_AVAILABILITY_QUERY_KEY });
      toast.error(getApiErrorMessage(err, 'לא ניתן להריץ את הבדיקה מחדש'));
    },
  });

  // Correcting the AI's score and comments.
  const [aiEdit, setAiEdit] = useState<{ aiScore: string; aiVerbalReview: string; aiCodeReview: string } | null>(null);
  const startAiEdit = () => setAiEdit({
    aiScore: local.aiScore?.toString() ?? '',
    aiVerbalReview: local.aiVerbalReview ?? '',
    aiCodeReview: local.aiCodeReview ?? '',
  });
  const aiEditScoreValid = aiEdit != null && aiEdit.aiScore !== ''
    && Number(aiEdit.aiScore) >= 0 && Number(aiEdit.aiScore) <= 100;
  const updateAiMutation = useMutation({
    mutationFn: (edit: { aiScore: number; aiVerbalReview: string | null; aiCodeReview: string | null }) =>
      submissionsApi.updateAiReview(local.id, edit),
    onSuccess: (_, edit) => {
      setOverrides((prev) => ({ ...prev, ...edit }));
      setAiEdit(null);
      invalidateSubmissions();
      toast.success('בדיקת ה-AI עודכנה');
    },
    onError: (err) => toast.error(getApiErrorMessage(err, 'עדכון בדיקת ה-AI נכשל')),
  });
  const saveAiEdit = () => {
    if (!aiEdit || !aiEditScoreValid) return;
    updateAiMutation.mutate({
      aiScore: Number(aiEdit.aiScore),
      aiVerbalReview: aiEdit.aiVerbalReview.trim() ? aiEdit.aiVerbalReview : null,
      aiCodeReview: aiEdit.aiCodeReview.trim() ? aiEdit.aiCodeReview : null,
    });
  };

  const allowExtraAiMutation = useMutation({
    mutationFn: () => submissionsApi.allowExtraAi(local.id),
    onSuccess: () => {
      setOverrides((prev) => ({ ...prev, aiExtraAllowed: true }));
      toast.success('התלמידה תוכל לבקש בדיקת AI נוספת');
    },
  });

  // Once she checked it, the student can no longer delete or replace it unless she allows that here.
  const checked = local.teacherChecked ?? Boolean(local.grade && (local.grade.contentScore != null || local.grade.feedback || local.grade.contentApproved));
  const unapproveMutation = useMutation({
    mutationFn: () => submissionsApi.unapproveContent(local.id),
    onSuccess: () => {
      markPublished(false);
      invalidateSubmissions();
      toast.success('הציון הוסתר מהתלמידה');
    },
    onError: (e) => toast.error(getApiErrorMessage(e, 'ההסתרה נכשלה')),
  });
  const allowChangesMutation = useMutation({
    mutationFn: (allowed: boolean) => submissionsApi.allowChanges(local.id, allowed),
    onSuccess: (_data, allowed) => {
      setOverrides((prev) => ({ ...prev, changesAllowed: allowed }));
      invalidateSubmissions();
      toast.success(allowed ? 'התלמידה תוכל לעדכן או למחוק את ההגשה' : 'ההגשה נעולה שוב לשינויים');
    },
    onError: (e) => toast.error(getApiErrorMessage(e, 'העדכון נכשל')),
  });

  // The teacher clears a late mark (a waived deadline) or puts it back.
  const lateMutation = useMutation({
    mutationFn: (late: boolean) => submissionsApi.setLate(local.id, late),
    onSuccess: (res, late) => {
      setOverrides((prev) => ({ ...prev, isLate: late, lateCancelled: !late }));
      invalidateSubmissions();
      const { scoreRecalculated: rescored, submissionScore } = res.data.data;
      if (rescored && submissionScore != null) {
        // The saved score changed, so it is not an unsaved edit of hers.
        setForm((f) => ({ ...f, submissionScore: String(submissionScore) }));
        setBaseline((b) => ({ ...b, submissionScore: String(submissionScore) }));
      }
      toast.success(late
        ? 'סימון האיחור הוחזר'
        : rescored ? 'האיחור בוטל וציון ההגשה חושב מחדש' : 'האיחור בוטל. ציון ההגשה שהזנת נשאר כפי שהוא - אפשר לעדכן אותו ידנית');
    },
    onError: (e) => toast.error(getApiErrorMessage(e, 'עדכון האיחור נכשל')),
  });
  const [confirmLate, setConfirmLate] = useState(false);

  // One shared state for publishing: while any approve or hide request runs, none of
  // those buttons can be pressed, and once published none of the approve buttons remain.
  const published = Boolean(local.grade?.contentApproved);
  const approvalBusy = saveMutation.isPending || approveAiMutation.isPending || unapproveMutation.isPending;

  return (
    <div className="space-y-4">
      {(local.isLate || local.lateCancelled) && (
        <div className="flex flex-wrap items-center gap-2 rounded-input border border-rule/20 bg-ground/40 px-3 py-2 text-sm">
          <Clock size={14} className="text-clay" />
          {local.isLate ? (
            confirmLate ? (
              <>
                <span>לבטל את האיחור? ההגשה תיחשב כמוגשת במועד, וציון ההגשה האוטומטי יחושב מחדש בלי קנס.</span>
                <Button size="sm" loading={lateMutation.isPending} onClick={() => { lateMutation.mutate(false); setConfirmLate(false); }}>
                  כן, לבטל איחור
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmLate(false)}>לא</Button>
              </>
            ) : (
              <>
                <span>ההגשה מסומנת כמאוחרת.</span>
                <Button size="sm" variant="outline" onClick={() => setConfirmLate(true)}>ביטול איחור</Button>
              </>
            )
          ) : (
            <>
              <span>הוגשה אחרי המועד, והאיחור בוטל על ידך.</span>
              <Button size="sm" variant="outline" loading={lateMutation.isPending} onClick={() => lateMutation.mutate(true)}>
                החזרת סימון איחור
              </Button>
            </>
          )}
        </div>
      )}
      {(local.fileUrl || local.githubUrl) && (
        <div className="flex flex-wrap gap-2">
          {local.fileUrl && (
            <a href={apiFileUrl(local.fileUrl)} target="_blank" rel="noreferrer"
              className="flex items-center gap-2 text-sm text-clay border border-rule/20 rounded-input px-3 py-2 hover:bg-ground/60">
              <ExternalLink size={13} /> פתח קובץ שהוגש{local.fileName ? ` - ${local.fileName}` : ''}
            </a>
          )}
          {local.githubUrl && (
            <a href={local.githubUrl} target="_blank" rel="noreferrer"
              className="flex items-center gap-2 text-sm text-clay border border-rule/20 rounded-input px-3 py-2 hover:bg-ground/60">
              <Github size={13} /> פתח GitHub
            </a>
          )}
        </div>
      )}
      {local.notes && (
        <div className="bg-ground/60 border border-rule/20 rounded-input px-3 py-2 text-sm">
          <span className="font-medium text-xs text-ink/50">הערת תלמידה:</span>
          <MarkdownRenderer content={local.notes} className="text-sm" />
        </div>
      )}

      {local.aiStatus === 'done' && (
        <div className="rounded-input border border-indigo/20 bg-indigo/10 px-3 py-2 text-sm space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 font-medium text-indigo">
              <Bot size={14} /> בדיקת AI - ציון: {local.aiScore ?? '-'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {!aiEdit && (
                <Button size="sm" variant="outline" onClick={startAiEdit}>
                  <Pencil size={12} /> עריכת ציון והערות AI
                </Button>
              )}
              {local.aiApproved || published ? (
                <Badge variant="success"><CheckCircle size={10} className="ml-1" /> אושר לתלמידה</Badge>
              ) : (
                <Button
                  size="sm" variant="secondary"
                  loading={approveAiMutation.isPending}
                  disabled={approvalBusy}
                  onClick={() => approveAiMutation.mutate()}
                >
                  <CheckCircle size={12} /> אשרי ציון AI לתלמידה
                </Button>
              )}
              <Button
                size="sm" variant="outline"
                loading={restoreAiScoreMutation.isPending}
                onClick={() => restoreAiScoreMutation.mutate()}
                disabled={local.aiScore == null}
              >
                <RotateCcw size={12} /> החזירי לציון AI
              </Button>
              {aiReviewOff ? null : local.aiExtraAllowed ? (
                <Badge variant="success"><Sparkles size={10} className="ml-1" /> בדיקה נוספת אושרה</Badge>
              ) : (
                <Button
                  size="sm" variant="outline"
                  loading={allowExtraAiMutation.isPending}
                  onClick={() => allowExtraAiMutation.mutate()}
                >
                  <Sparkles size={12} /> אפשרי בדיקת AI נוספת
                </Button>
              )}
            </div>
          </div>
          {aiEdit ? (
            <div className="space-y-2 pt-1">
              <Input
                label="ציון AI (0-100)" type="number" min={0} max={100}
                value={aiEdit.aiScore}
                onChange={(e) => setAiEdit((prev) => prev && { ...prev, aiScore: e.target.value })}
              />
              <label className="block text-xs font-medium text-ink/70">
                הערה מילולית
                <Textarea
                  className="mt-1" rows={3}
                  value={aiEdit.aiVerbalReview}
                  onChange={(e) => setAiEdit((prev) => prev && { ...prev, aiVerbalReview: e.target.value })}
                />
              </label>
              <label className="block text-xs font-medium text-ink/70">
                הערות מפורטות
                <Textarea
                  className="mt-1 font-mono" rows={5}
                  value={aiEdit.aiCodeReview}
                  onChange={(e) => setAiEdit((prev) => prev && { ...prev, aiCodeReview: e.target.value })}
                />
              </label>
              {!aiEditScoreValid && <p className="text-xs text-coral">ציון ה-AI חייב להיות מספר בין 0 ל-100</p>}
              <div className="flex gap-2">
                <Button size="sm" loading={updateAiMutation.isPending} disabled={!aiEditScoreValid} onClick={saveAiEdit}>
                  שמירת בדיקת ה-AI
                </Button>
                <Button size="sm" variant="outline" disabled={updateAiMutation.isPending} onClick={() => setAiEdit(null)}>
                  ביטול
                </Button>
              </div>
            </div>
          ) : (<>
          {local.aiVerbalReview && (
            <p className="text-xs text-ink/70 whitespace-pre-wrap">{local.aiVerbalReview}</p>
          )}
          {local.aiCodeReview && (
            <div className="pt-1">
              <button className="text-xs text-indigo underline" onClick={() => setShowAiCodeReview((v) => !v)}>
                {showAiCodeReview ? 'הסתירי הערות מפורטות' : 'הצגי הערות מפורטות'}
              </button>
              {showAiCodeReview && (
                <pre className="mt-1 text-xs bg-ground/60 rounded p-2 whitespace-pre-wrap">{local.aiCodeReview}</pre>
              )}
            </div>
          )}
          </>)}
        </div>
      )}

      {aiReviewable && (
        <div className="flex items-center justify-between gap-2 text-xs text-ink/60">
          <span>
            {local.aiStatus === 'pending' ? 'בדיקת AI מתבצעת כעת...'
              : local.aiStatus === 'error' ? `בדיקת ה-AI נכשלה${local.aiError ? `: ${local.aiError}` : '.'}`
              : local.aiStatus === 'done' ? 'אפשר להריץ שוב (למשל אחרי שינוי הנחיות ה-AI) - לא נספר במכסת התלמידה.'
              : 'עוד לא בוצעה בדיקת AI להגשה זו.'}
            {!ai.available && local.aiStatus !== 'pending' && <span className="block text-coral">{ai.message}</span>}
          </span>
          <Button
            size="sm" variant="outline"
            loading={rerunAiMutation.isPending}
            disabled={local.aiStatus === 'pending' || !ai.available}
            onClick={() => rerunAiMutation.mutate()}
          >
            <RefreshCw size={12} /> {local.aiStatus === 'done' ? 'הרצת בדיקת AI מחדש' : 'הרצת בדיקת AI'}
          </Button>
        </div>
      )}

      {form.checklist.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">רשימת בדיקה</p>
          {form.checklist.map((item) => (
            <label key={item.id} className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => setField('checklist',
                  form.checklist.map((c) => c.id === item.id ? { ...c, checked: e.target.checked } : c))}
                className="accent-ink"
              />
              {item.text}
            </label>
          ))}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Input label="ציון הגשה (0-100)" type="number" min={0} max={100} value={form.submissionScore} onChange={(e) => setField('submissionScore', e.target.value)} placeholder="85" />
          {local.grade?.submissionScore == null && (
            <p className="text-xs text-ink/50 mt-1">הצעה אוטומטית: 100 − איחור (10) − דרישות חסרות (5 כ״א)</p>
          )}
        </div>

        <div>
          <Input label="ציון תוכן (0-100)" type="number" min={0} max={100} value={form.contentScore} onChange={(e) => setField('contentScore', e.target.value)} placeholder="90" />
          {local.grade?.contentScore == null && form.contentScore !== '' && form.contentScore === aiSuggestion(local) && (
            <p className="mt-1 flex items-center gap-1 text-xs text-indigo"><Bot size={11} /> הוצע מבדיקת ה-AI - יישמר עם שמירת הציון</p>
          )}
          {local.grade?.contentApproved ? (
            <p className="mt-1 flex items-center gap-1 text-xs text-sage"><CheckCircle size={11} /> מאושר וגלוי לתלמידה</p>
          ) : (
            <p className="mt-1 text-xs text-ink/50">הציון מוסתר מהתלמידה עד שיאושר</p>
          )}
        </div>
      </div>

      <MarkdownField
        id={`grade-feedback-${local.id}`}
        label="משוב"
        value={form.feedback}
        onChange={(feedback) => setField('feedback', feedback)}
        rows={4}
        placeholder="כתבי משוב מפורט..."
      />

      <div className="flex flex-wrap items-center gap-2 border-t border-rule/20 pt-3">
        <Button
          variant="outline"
          loading={saving('save')}
          disabled={saveMutation.isPending}
          onClick={() => saveMutation.mutate('save')}
        >
          שמור ציון
        </Button>
        {local.grade?.contentApproved ? (
          <Button
            variant="outline"
            loading={unapproveMutation.isPending}
            disabled={approvalBusy}
            onClick={() => unapproveMutation.mutate()}
          >
            הסתירי את הציון מהתלמידה
          </Button>
        ) : (
          <Button
            variant={onNext ? 'outline' : 'default'}
            loading={saving('approve')}
            disabled={approvalBusy || !form.contentScore}
            onClick={() => saveMutation.mutate('approve')}
          >
            <CheckCircle size={14} /> שמרי ואשרי לתלמידה
          </Button>
        )}
        {!local.changesAllowed && (
          <Button
            variant="outline"
            loading={saving('allow')}
            disabled={saveMutation.isPending || (!form.contentScore && !form.feedback.trim())}
            onClick={() => saveMutation.mutate('allow')}
          >
            <Unlock size={14} /> שמרי ואפשרי תיקון
          </Button>
        )}
        {dirty && <span className="text-xs text-clay" role="status">יש שינויים שלא נשמרו</span>}
        {onNext && (
          <Button
            className="ms-auto"
            loading={saving('next')}
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate('next')}
          >
            שמרי ועברי לבאה <ChevronLeft size={14} />
          </Button>
        )}
      </div>

      {checked && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink/60">
          {local.changesAllowed ? (
            <>
              <span className="flex items-center gap-1 text-sage"><Unlock size={12} /> התלמידה יכולה לעדכן או למחוק את ההגשה (פעם אחת)</span>
              <Button size="sm" variant="ghost" loading={allowChangesMutation.isPending} onClick={() => allowChangesMutation.mutate(false)}>
                ביטול האישור
              </Button>
            </>
          ) : (
            <>
              <span>ההגשה נבדקה ולכן נעולה - התלמידה לא יכולה לעדכן או למחוק אותה.</span>
              <Button size="sm" variant="outline" loading={allowChangesMutation.isPending} onClick={() => allowChangesMutation.mutate(true)}>
                <Unlock size={12} /> אפשרי לתלמידה לעדכן או למחוק
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
