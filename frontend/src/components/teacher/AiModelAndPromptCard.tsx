import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { aiUsageApi, type AiSettingsStatus } from '@/api/aiUsage.api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import { getApiErrorMessage } from '@/lib/errors';
import { AI_AVAILABILITY_QUERY_KEY } from '@/hooks/useAiAvailability';

/**
 * The teacher's choice of AI model and her general instructions for every AI
 * review, plus where the API keys are set (they are never entered or shown here).
 */
export function AiModelAndPromptCard({ settings, freeKeyConfigured, paidKeyConfigured }: {
  settings: AiSettingsStatus;
  freeKeyConfigured: boolean;
  paidKeyConfigured: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [model, setModel] = useState(settings.model ?? '');
  const [instructions, setInstructions] = useState(settings.generalInstructions ?? '');
  useEffect(() => {
    setModel(settings.model ?? '');
    setInstructions(settings.generalInstructions ?? '');
  }, [settings.model, settings.generalInstructions]);

  const saveMutation = useMutation({
    mutationFn: () => aiUsageApi.updateSettings({ model: model.trim(), generalInstructions: instructions }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['ai-usage-summary'] });
      qc.invalidateQueries({ queryKey: AI_AVAILABILITY_QUERY_KEY });
      toast.success('ההגדרות נשמרו');
      setEditing(false);
    },
    onError: (err) => toast.error(getApiErrorMessage(err, 'שמירת ההגדרות נכשלה')),
  });

  const cancel = () => {
    setModel(settings.model ?? '');
    setInstructions(settings.generalInstructions ?? '');
    setEditing(false);
  };
  const unchanged = model.trim() === (settings.model ?? '') && instructions.trim() === (settings.generalInstructions ?? '');

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold">מודל והנחיות כלליות ל-AI</h2>
          {!editing && (
            <Button type="button" variant="secondary" size="sm" onClick={() => setEditing(true)}>
              עריכת מודל והנחיות
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {editing ? (
          <fieldset disabled={saveMutation.isPending} className="space-y-4">
            <div className="space-y-1">
              <Input
                label="שם המודל"
                dir="ltr"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={settings.defaultModel}
                maxLength={64}
              />
              <p className="text-xs text-ink-soft">
                יש להעתיק את השם בדיוק כפי שגוגל מציגה (למשל gemini-2.5-flash). ריק - ייעשה שימוש במודל ברירת המחדל
                ({settings.defaultModel}). אם השם שגוי, ה-AI יחזיר שגיאה עד שיתוקן. המודל חל על שני המסלולים, החינמי
                והמשולם. חישוב העלות בדוח מבוסס על מחירי מודל ברירת המחדל, ולכן עם מודל אחר הוא עשוי להיות לא מדויק.
              </p>
            </div>
            <div className="space-y-1">
              <label htmlFor="ai-general-instructions" className="block text-sm font-medium text-ink">
                הנחיות כלליות לכל בדיקות ה-AI
              </label>
              <Textarea
                id="ai-general-instructions"
                rows={5}
                maxLength={settings.maxGeneralInstructions}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="למשל: כתבי בטון חם ומעודד; אל תציעי פתרון מלא, רק רמזים..."
              />
              <p className="text-xs text-ink-soft">
                {instructions.length}/{settings.maxGeneralInstructions}. ההנחיות משפיעות על הסגנון והניסוח של ההערות בלבד
                - לא על הציון, על כללי הבדיקה או על מבנה התשובה. ניסוח בלשון נקבה (מורה לתלמידה) כבר מובנה.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                type="button" size="sm" loading={saveMutation.isPending} disabled={unchanged}
                onClick={() => saveMutation.mutate()}
              >
                שמירת הגדרות
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={saveMutation.isPending} onClick={cancel}>
                ביטול עריכה
              </Button>
            </div>
          </fieldset>
        ) : (
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-xs text-ink-soft">מודל</dt>
              <dd dir="ltr" className="text-right font-semibold text-ink">
                {settings.model ?? settings.defaultModel}
                {!settings.model && <span className="font-normal text-ink-soft"> (ברירת מחדל)</span>}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-soft">הנחיות כלליות</dt>
              <dd className="whitespace-pre-wrap text-ink">{settings.generalInstructions ?? 'לא הוגדרו'}</dd>
            </div>
          </dl>
        )}

        <div className="space-y-1 border-t border-rule/20 pt-3 text-xs text-ink-soft">
          <p className="font-semibold text-ink">איפה מגדירים מפתח API?</p>
          <p>
            המפתחות לא מוזנים ולא נשמרים באתר, כדי שלא יהיה אפשר לראות או להדליף אותם. הם מוגדרים בהגדרות השרת
            (משתני סביבה): <code dir="ltr">GEMINI_API_KEY</code> למסלול החינמי ו-<code dir="ltr">GEMINI_API_KEY_PAID</code>{' '}
            למסלול בתשלום. אחרי שינוי יש להפעיל את השרת מחדש. כרגע האתר עובד רק מול Gemini של גוגל; ספק אחר אינו נתמך.
          </p>
          <p>
            מפתח חינמי: {freeKeyConfigured ? 'מוגדר' : 'לא מוגדר'}. מפתח בתשלום: {paidKeyConfigured ? 'מוגדר' : 'לא מוגדר'}.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
