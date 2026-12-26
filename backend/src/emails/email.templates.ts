import type { EmailJobMap, DeadlineReportRow } from './email.types';

// Pure HTML builders — no I/O, no recipient selection. Kept together so the
// worker/service only decide *who* gets an email, not how it is rendered.

/**
 * Every paragraph and quote carries its own direction, not just the wrapper:
 * from the second email of a conversation on, Gmail folds the text it has
 * already shown into a "trimmed content" block rendered outside the wrapper,
 * and that block fell back to left-to-right.
 */
export function wrapRtl(body: string): string {
  const rtlBody = body.replace(/<(p|blockquote)(?=[\s>])/g, '<$1 dir="rtl"');
  return `<!DOCTYPE html><html dir="rtl" lang="he"><body dir="rtl"><div dir="rtl" style="font-family: Arial, sans-serif; text-align: right;">${rtlBody}</div></body></html>`;
}

/** User-written text as plain text in the email: no markup of its own, line breaks kept. */
export function escapeHtml(text: string | null | undefined): string {
  return (text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\r?\n/g, '<br>');
}

function quote(text: string, border: string, color: string): string {
  return `<blockquote style="border-right: 3px solid ${border}; padding-right: 12px; margin: 12px 0; color: ${color}; text-align: right;">${escapeHtml(text)}</blockquote>`;
}

export function formatDate(value?: string | Date | null): string {
  if (!value) return '-';
  return new Date(value).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' });
}

const STATUS_META: Record<DeadlineReportRow['status'], { label: string; color: string; bg: string }> = {
  submitted: { label: 'הגישה', color: '#166534', bg: '#dcfce7' },
  late: { label: 'באיחור', color: '#9a3412', bg: '#ffedd5' },
  missing: { label: 'לא הגישה', color: '#991b1b', bg: '#fee2e2' },
};

export function resetPasswordHtml(data: EmailJobMap['reset-password']): string {
  return wrapRtl(
    `<p>שלום ${escapeHtml(data.name)},</p><p>הסיסמא שלך אופסה. הסיסמא החדשה היא: <strong>12345678</strong></p><p>אנא התחברי ושני את הסיסמא בהקדם.</p>`
  );
}

export function forgotPasswordLinkHtml(data: EmailJobMap['forgot-password-link']): string {
  return wrapRtl(
    `<p>שלום ${escapeHtml(data.name)},</p><p>התקבלה בקשה לאיפוס הסיסמא שלך. לחצי על הקישור הבא כדי לבחור סיסמא חדשה (בתוקף לשעה אחת):</p><p><a href="${data.resetUrl}" style="color:#4f46e5;">איפוס סיסמא</a></p><p>אם לא ביקשת זאת, אפשר להתעלם מהמייל.</p>`
  );
}

export function passwordChangedHtml(data: EmailJobMap['password-changed']): string {
  return wrapRtl(
    `<p>שלום ${escapeHtml(data.name)},</p><p>הסיסמא שלך שונתה זה עתה דרך קישור האיפוס.</p><p>אם לא ביצעת את השינוי, פני למורה בהקדם.</p>`
  );
}

export function verifyEmailHtml(data: EmailJobMap['verify-email']): string {
  return wrapRtl(
    `<p>שלום ${escapeHtml(data.name)},</p><p>כדי לקבל עדכונים מהמורה במייל (תשובות להודעות, ציונים), יש לאשר שזו כתובת המייל שלך:</p><p><a href="${data.verifyUrl}" style="color:#4f46e5;">אישור כתובת המייל</a></p><p>אם לא את נרשמת לאתר, אפשר להתעלם מהמייל.</p>`
  );
}

export function storageAlertHtml(): string {
  return wrapRtl(
    `<p>שלום,</p><p>שטח האחסון בחשבון ה-Cloudinary עבר <strong>80%</strong> מהמכסה.</p><p>מומלץ למחוק קבצים ישנים או להרחיב את המכסה כדי שהגשות חדשות לא ייכשלו.</p>`
  );
}

export function studentMessageHtml(data: EmailJobMap['student-message']): string {
  const assignmentLine = data.assignmentTitle
    ? `<p>בנוגע למטלה: <strong>${escapeHtml(data.assignmentTitle)}</strong></p>`
    : '';
  const systemUrl = `${process.env.FRONTEND_URL}/teacher/messages?highlight=${data.messageId}`;
  return wrapRtl(
    `<p>התקבלה הודעה חדשה מ<strong>${escapeHtml(data.studentName)}</strong>:</p>${assignmentLine}${quote(data.content, '#ccc', '#333')}${replyButtons(systemUrl, data.studentEmail)}`
  );
}

// Provides two reply paths: jump straight to the thread in the app, or reply
// directly from the mail client.
function replyButtons(systemUrl: string, replyToEmail?: string): string {
  const btn = (href: string, label: string, bg: string) =>
    `<a href="${href}" style="display:inline-block;background:${bg};color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:bold;margin:0 8px 8px 0;">${label}</a>`;
  const mailtoBtn = replyToEmail ? btn(`mailto:${replyToEmail}`, 'השב במייל', '#6b7280') : '';
  return `<p>${btn(systemUrl, 'השב דרך המערכת', '#4f46e5')}${mailtoBtn}</p>`;
}

export function teacherReplyHtml(data: EmailJobMap['teacher-reply']): string {
  const systemUrl = `${process.env.FRONTEND_URL}/student/messages?highlight=${data.messageId}`;
  const adminEmail = process.env.ADMIN_EMAIL;
  return wrapRtl(
    `<p>שלום ${escapeHtml(data.studentName)},</p><p>המורה השיבה להודעה ששלחת:</p>${quote(data.originalContent, '#ccc', '#666')}<p><strong>תשובת המורה:</strong></p>${quote(data.replyContent, '#4f46e5', '#333')}${replyButtons(systemUrl, adminEmail ?? '')}`
  );
}

export function teacherMessageHtml(data: EmailJobMap['teacher-message']): string {
  const systemUrl = `${process.env.FRONTEND_URL}/student/messages?highlight=${data.messageId}`;
  return wrapRtl(
    `<p>שלום ${escapeHtml(data.studentName)},</p><p>התקבלה הודעה חדשה מהמורה:</p>${quote(data.content, '#4f46e5', '#333')}<p><a href="${systemUrl}" style="color:#4f46e5;">צפי בהודעה במערכת</a></p>`
  );
}

export function studentReplyHtml(data: EmailJobMap['student-reply']): string {
  const systemUrl = `${process.env.FRONTEND_URL}/teacher/messages?highlight=${data.messageId}`;
  return wrapRtl(
    `<p>התקבלה תגובה מ<strong>${escapeHtml(data.studentName)}</strong> להודעה ששלחת:</p>${quote(data.originalContent, '#ccc', '#666')}<p><strong>התגובה:</strong></p>${quote(data.replyContent, '#4f46e5', '#333')}${replyButtons(systemUrl, data.studentEmail)}`
  );
}

export function gradeApprovedHtml(data: EmailJobMap['grade-approved']): string {
  const systemUrl = `${process.env.FRONTEND_URL}/student/assignments`;
  return wrapRtl(
    `<p>שלום ${escapeHtml(data.studentName)},</p><p>המורה אישרה ופרסמה ציון תוכן עבור המטלה <strong>${escapeHtml(data.assignmentTitle)}</strong>:</p><p style="font-size: 20px; font-weight: bold; color: #4f46e5;">${data.contentScore}</p><p><a href="${systemUrl}" style="color:#4f46e5;">צפי בציון ובמשוב במערכת</a></p>`
  );
}

/** The feedback and, once published, the content score of one submission. */
export function gradeUpdateHtml(data: {
  studentName: string; assignmentTitle: string; feedback: string | null; contentScore: number | null;
}): string {
  const systemUrl = `${process.env.FRONTEND_URL}/student/assignments`;
  const score = data.contentScore != null
    ? `<p>ציון התוכן שפורסם:</p><p style="font-size: 20px; font-weight: bold; color: #4f46e5;">${data.contentScore}</p>`
    : '';
  const feedback = data.feedback?.trim()
    ? `<p><strong>המשוב של המורה:</strong></p>${quote(data.feedback, '#4f46e5', '#333')}`
    : '';
  return wrapRtl(
    `<p>שלום ${escapeHtml(data.studentName)},</p><p>יש עדכון מהמורה על המטלה <strong>${escapeHtml(data.assignmentTitle)}</strong>:</p>${score}${feedback}<p><a href="${systemUrl}" style="color:#4f46e5;">צפי בהגשה במערכת</a></p>`
  );
}

export function deadlineReportHtml(data: EmailJobMap['deadline-report']): string {
  const counts = { submitted: 0, late: 0, missing: 0 };
  for (const row of data.rows) counts[row.status]++;

  const summary = `
    <div style="display: flex; gap: 12px; margin: 16px 0;">
      <div style="background: ${STATUS_META.submitted.bg}; color: ${STATUS_META.submitted.color}; padding: 10px 18px; border-radius: 8px; font-weight: bold;">
        הגישו: ${counts.submitted}
      </div>
      <div style="background: ${STATUS_META.late.bg}; color: ${STATUS_META.late.color}; padding: 10px 18px; border-radius: 8px; font-weight: bold;">
        באיחור: ${counts.late}
      </div>
      <div style="background: ${STATUS_META.missing.bg}; color: ${STATUS_META.missing.color}; padding: 10px 18px; border-radius: 8px; font-weight: bold;">
        לא הגישו: ${counts.missing}
      </div>
    </div>`;

  const tableRows = data.rows
    .map((row) => {
      const meta = STATUS_META[row.status];
      return `
      <tr>
        <td style="padding: 8px 12px; border: 1px solid #e5e7eb;">${escapeHtml(row.name)}</td>
        <td style="padding: 8px 12px; border: 1px solid #e5e7eb;">
          <span style="background: ${meta.bg}; color: ${meta.color}; padding: 3px 10px; border-radius: 12px; font-weight: bold;">${meta.label}</span>
        </td>
        <td style="padding: 8px 12px; border: 1px solid #e5e7eb;">${formatDate(row.submittedAt)}</td>
      </tr>`;
    })
    .join('');

  const submissionsUrl = data.lessonId && data.assignmentId
    ? `${process.env.FRONTEND_URL}/teacher/lessons/${data.lessonId}?assignmentId=${data.assignmentId}&section=submissions`
    : null;
  const submissionsLink = submissionsUrl
    ? `<p><a href="${escapeHtml(submissionsUrl)}" style="color: #2563eb; font-weight: bold;">לצפייה בהגשות באתר</a></p>`
    : '';

  return wrapRtl(`
    <h2 style="margin-bottom: 4px;">דוח הגשות - ${escapeHtml(data.assignmentTitle)}</h2>
    <p style="margin-top: 0; color: #555;">
      קורס: ${escapeHtml(data.courseName)} | מועד הגשה אחרון: ${formatDate(data.deadline)}
    </p>
    ${summary}
    ${submissionsLink}
    <table style="border-collapse: collapse; width: 100%; max-width: 600px;">
      <thead>
        <tr style="background: #f3f4f6;">
          <th style="padding: 8px 12px; border: 1px solid #e5e7eb; text-align: right;">שם התלמידה</th>
          <th style="padding: 8px 12px; border: 1px solid #e5e7eb; text-align: right;">סטטוס</th>
          <th style="padding: 8px 12px; border: 1px solid #e5e7eb; text-align: right;">מועד הגשה</th>
        </tr>
      </thead>
      <tbody>${tableRows}</tbody>
    </table>
  `);
}
