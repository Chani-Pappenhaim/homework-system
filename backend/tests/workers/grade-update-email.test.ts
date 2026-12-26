import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/config/prisma', () => ({
  prisma: { submission: { findUnique: vi.fn() }, user: { findUnique: vi.fn() } },
}));
vi.mock('../../src/services/mailer.service', () => ({ sendMail: vi.fn() }));

import { prisma } from '../../src/config/prisma';
import { sendMail } from '../../src/services/mailer.service';
import { handleEmailJob } from '../../src/emails/email-dispatcher';

const p = prisma as any;
const send = sendMail as unknown as ReturnType<typeof vi.fn>;

const stored = (grade: { feedback: string | null; contentScore: number | null; contentApproved: boolean } | null) => ({
  student: { name: 'רחל', email: 'r@x.com' },
  assignment: { title: 'תרגיל 1' },
  grade,
});

beforeEach(() => {
  vi.clearAllMocks();
  p.user.findUnique.mockResolvedValue({ emailVerifiedAt: new Date(), emailNotifications: true });
});

describe("email 'grade-update'", () => {
  it('sends the latest feedback, without a score that was not published', async () => {
    p.submission.findUnique.mockResolvedValue(stored({ feedback: 'עבודה יפה, חסר טיפול בשגיאות', contentScore: 90, contentApproved: false }));
    await handleEmailJob('grade-update', { submissionId: 's1' });
    const mail = send.mock.calls[0][0];
    expect(mail.to).toBe('r@x.com');
    expect(mail.subject).toBe('משוב חדש מהמורה על "תרגיל 1"');
    expect(mail.html).toContain('עבודה יפה, חסר טיפול בשגיאות');
    expect(mail.html).not.toContain('90');
  });

  it('names a published score in the subject and the body, with the feedback', async () => {
    p.submission.findUnique.mockResolvedValue(stored({ feedback: 'טוב', contentScore: 95, contentApproved: true }));
    await handleEmailJob('grade-update', { submissionId: 's1' });
    const mail = send.mock.calls[0][0];
    expect(mail.subject).toBe('הציון עבור "תרגיל 1" פורסם');
    expect(mail.html).toContain('95');
    expect(mail.html).toContain('טוב');
  });

  it('sends nothing once there is nothing to tell, or the submission is gone', async () => {
    p.submission.findUnique.mockResolvedValue(stored({ feedback: '  ', contentScore: 80, contentApproved: false }));
    await handleEmailJob('grade-update', { submissionId: 's1' });
    p.submission.findUnique.mockResolvedValue(null);
    await handleEmailJob('grade-update', { submissionId: 's1' });
    expect(send).not.toHaveBeenCalled();
  });

  it('respects a student who turned emails off or never confirmed her address', async () => {
    p.submission.findUnique.mockResolvedValue(stored({ feedback: 'טוב', contentScore: null, contentApproved: false }));
    p.user.findUnique.mockResolvedValue({ emailVerifiedAt: new Date(), emailNotifications: false });
    await handleEmailJob('grade-update', { submissionId: 's1' });
    p.user.findUnique.mockResolvedValue({ emailVerifiedAt: null, emailNotifications: true });
    await handleEmailJob('grade-update', { submissionId: 's1' });
    expect(send).not.toHaveBeenCalled();
  });
});
