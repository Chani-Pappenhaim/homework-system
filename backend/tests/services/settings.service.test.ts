import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/config/prisma', () => ({
  prisma: { appSettings: { findUnique: vi.fn(), upsert: vi.fn() } },
}));

import { prisma } from '../../src/config/prisma';
import { MAX_AI_GENERAL_INSTRUCTIONS } from '../../src/utils/ai-prompt';
import {
  getAiSettings, updateAiSettings, getEmailSettings, updateEmailSettings, emailSenderName, MAX_SENDER_NAME,
  getLatePolicy, updateLatePolicy, getQuietHours, updateQuietHours,
  getSiteNames, updateSiteNames, MAX_SITE_NAME, DEFAULT_SITE_NAMES,
} from '../../src/services/settings.service';

const p = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
});

describe('settings.service.getAiSettings', () => {
  it('reads the saved settings', async () => {
    p.appSettings.findUnique.mockResolvedValue({
      id: 'app', aiPaidFallback: 'NEVER', aiModel: 'gemini-2.5-flash', aiGeneralInstructions: 'כתבי בחום',
    });
    expect(await getAiSettings()).toEqual({ paidFallback: 'NEVER', model: 'gemini-2.5-flash', generalInstructions: 'כתבי בחום' });
    expect(p.appSettings.findUnique).toHaveBeenCalledWith({ where: { id: 'app' } });
  });

  it('falls back to the defaults until the teacher first saves', async () => {
    p.appSettings.findUnique.mockResolvedValue(null);
    expect(await getAiSettings()).toEqual({ paidFallback: 'DAILY_QUOTA', model: null, generalInstructions: null });
  });

  it('falls back to the defaults when the database cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    p.appSettings.findUnique.mockRejectedValue(new Error('connection refused'));
    expect(await getAiSettings()).toEqual({ paidFallback: 'DAILY_QUOTA', model: null, generalInstructions: null });
  });
});

describe('settings.service.updateAiSettings', () => {
  const row = (over = {}) => ({ id: 'app', aiPaidFallback: 'ANY_LIMIT', aiModel: null, aiGeneralInstructions: null, ...over });

  it('saves the single settings row', async () => {
    p.appSettings.upsert.mockResolvedValue(row());
    expect(await updateAiSettings({ paidFallback: 'ANY_LIMIT' })).toEqual({
      paidFallback: 'ANY_LIMIT', model: null, generalInstructions: null,
    });
    expect(p.appSettings.upsert).toHaveBeenCalledWith({
      where: { id: 'app' },
      create: { id: 'app', aiPaidFallback: 'ANY_LIMIT' },
      update: { aiPaidFallback: 'ANY_LIMIT' },
    });
  });

  it.each([['SOMETIMES'], [42]])('rejects the fallback %s', async (paidFallback) => {
    await expect(updateAiSettings({ paidFallback })).rejects.toMatchObject({ status: 400 });
    expect(p.appSettings.upsert).not.toHaveBeenCalled();
  });

  it('rejects an update that changes nothing', async () => {
    await expect(updateAiSettings({})).rejects.toMatchObject({ status: 400 });
    expect(p.appSettings.upsert).not.toHaveBeenCalled();
  });

  it('changes only what was sent', async () => {
    p.appSettings.upsert.mockResolvedValue(row({ aiModel: 'gemini-2.5-pro' }));
    await updateAiSettings({ model: '  gemini-2.5-pro ' });
    expect(p.appSettings.upsert.mock.calls[0][0].update).toEqual({ aiModel: 'gemini-2.5-pro' });
  });

  it('an empty model goes back to the default', async () => {
    p.appSettings.upsert.mockResolvedValue(row());
    await updateAiSettings({ model: '   ' });
    expect(p.appSettings.upsert.mock.calls[0][0].update).toEqual({ aiModel: null });
  });

  it.each([['models/gemini'], ['gemini flash'], ['gemini?key=1'], ['../x'], ['א'], ['a'.repeat(65)], [42]])(
    'refuses the model id %s',
    async (model) => {
      await expect(updateAiSettings({ model })).rejects.toMatchObject({ status: 400 });
      expect(p.appSettings.upsert).not.toHaveBeenCalled();
    }
  );

  it('saves the general instructions trimmed, and an empty text clears them', async () => {
    p.appSettings.upsert.mockResolvedValue(row());
    await updateAiSettings({ generalInstructions: '  כתבי בלשון נקבה\r\nבקצרה  ' });
    expect(p.appSettings.upsert.mock.calls[0][0].update).toEqual({ aiGeneralInstructions: 'כתבי בלשון נקבה\nבקצרה' });
    await updateAiSettings({ generalInstructions: '  ' });
    expect(p.appSettings.upsert.mock.calls[1][0].update).toEqual({ aiGeneralInstructions: null });
  });

  it('refuses general instructions that are too long or not text', async () => {
    await expect(updateAiSettings({ generalInstructions: 'א'.repeat(MAX_AI_GENERAL_INSTRUCTIONS + 1) })).rejects.toMatchObject({ status: 400 });
    await expect(updateAiSettings({ generalInstructions: 5 })).rejects.toMatchObject({ status: 400 });
    expect(p.appSettings.upsert).not.toHaveBeenCalled();
  });
});

describe('the email sender name', () => {
  beforeEach(() => { process.env.BREVO_SENDER_NAME = 'Teacher Feature'; });

  it('is the site default until the teacher chooses one', async () => {
    p.appSettings.findUnique.mockResolvedValue(null);
    expect(await getEmailSettings()).toEqual({ senderName: null, defaultSenderName: 'Teacher Feature' });
    expect(await emailSenderName()).toBe('Teacher Feature');
  });

  it('saves her name on one line, and an empty one goes back to the default', async () => {
    p.appSettings.upsert.mockResolvedValue({});
    const saved = await updateEmailSettings({ senderName: '  המורה\n עדי שלום ' });
    expect(saved.senderName).toBe('המורה עדי שלום');
    expect(p.appSettings.upsert.mock.calls[0][0].update).toEqual({ emailSenderName: 'המורה עדי שלום' });

    expect((await updateEmailSettings({ senderName: '   ' })).senderName).toBeNull();
    expect(p.appSettings.upsert.mock.calls[1][0].update).toEqual({ emailSenderName: null });
  });

  it('refuses a name that is too long or not text', async () => {
    await expect(updateEmailSettings({ senderName: 'א'.repeat(MAX_SENDER_NAME + 1) })).rejects.toMatchObject({ status: 400 });
    await expect(updateEmailSettings({ senderName: 5 })).rejects.toMatchObject({ status: 400 });
    expect(p.appSettings.upsert).not.toHaveBeenCalled();
  });

  it('sends from her name, and from the default if the database cannot be read', async () => {
    p.appSettings.findUnique.mockResolvedValue({ emailSenderName: 'המורה עדי' });
    expect(await emailSenderName()).toBe('המורה עדי');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    p.appSettings.findUnique.mockRejectedValue(new Error('db down'));
    expect(await emailSenderName()).toBe('Teacher Feature');
    warn.mockRestore();
  });
});

describe('the late penalty', () => {
  it('reads the saved penalty', async () => {
    p.appSettings.findUnique.mockResolvedValue({ id: 'app', latePenaltyPerDay: 5, latePenaltyMax: 50 });
    expect(await getLatePolicy()).toEqual({ perDay: 5, max: 50 });
  });

  it('is 2 points a day up to 20 until the teacher first saves, or when the database cannot be read', async () => {
    p.appSettings.findUnique.mockResolvedValueOnce(null);
    expect(await getLatePolicy()).toEqual({ perDay: 2, max: 20 });
    p.appSettings.findUnique.mockRejectedValueOnce(new Error('db down'));
    expect(await getLatePolicy()).toEqual({ perDay: 2, max: 20 });
  });

  it('saves whole numbers between 0 and 100, also sent as text', async () => {
    expect(await updateLatePolicy({ perDay: '3', max: 0 })).toEqual({ perDay: 3, max: 0 });
    expect(p.appSettings.upsert).toHaveBeenCalledWith({
      where: { id: 'app' },
      create: { id: 'app', latePenaltyPerDay: 3, latePenaltyMax: 0 },
      update: { latePenaltyPerDay: 3, latePenaltyMax: 0 },
    });
  });

  it('refuses a missing, fractional, negative or too large value', async () => {
    for (const bad of [{ max: 10 }, { perDay: 1.5, max: 10 }, { perDay: -1, max: 10 }, { perDay: 2, max: 101 }, { perDay: '', max: 10 }]) {
      await expect(updateLatePolicy(bad)).rejects.toMatchObject({ status: 400 });
    }
    expect(p.appSettings.upsert).not.toHaveBeenCalled();
  });
});

describe('the quiet hours', () => {
  it('reads the saved hours', async () => {
    p.appSettings.findUnique.mockResolvedValue({ quietStartMinute: 1320, releaseMinute: 420 });
    expect(await getQuietHours()).toEqual({ startMinute: 1320, releaseMinute: 420 });
  });

  it('are midnight until 10:00 until the teacher first saves, or when the database cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    p.appSettings.findUnique.mockResolvedValueOnce(null);
    expect(await getQuietHours()).toEqual({ startMinute: 0, releaseMinute: 600 });
    p.appSettings.findUnique.mockRejectedValueOnce(new Error('db down'));
    expect(await getQuietHours()).toEqual({ startMinute: 0, releaseMinute: 600 });
  });

  it('saves minutes of the day', async () => {
    expect(await updateQuietHours({ startMinute: 0, releaseMinute: 1439 })).toEqual({ startMinute: 0, releaseMinute: 1439 });
    expect(p.appSettings.upsert).toHaveBeenCalledWith({
      where: { id: 'app' },
      create: { id: 'app', quietStartMinute: 0, releaseMinute: 1439 },
      update: { quietStartMinute: 0, releaseMinute: 1439 },
    });
  });

  it('refuses a missing, fractional, negative or out-of-day value', async () => {
    for (const bad of [{ releaseMinute: 600 }, { startMinute: 0.5, releaseMinute: 600 }, { startMinute: -1, releaseMinute: 600 }, { startMinute: 0, releaseMinute: 1440 }, { startMinute: '0', releaseMinute: 600 }]) {
      await expect(updateQuietHours(bad)).rejects.toMatchObject({ status: 400 });
    }
    expect(p.appSettings.upsert).not.toHaveBeenCalled();
  });
});

describe('the site names', () => {
  beforeEach(() => { process.env.BREVO_SENDER_NAME = 'Teacher Feature'; });

  it('are the defaults until the teacher chooses, per name', async () => {
    p.appSettings.findUnique.mockResolvedValue(null);
    expect(await getSiteNames()).toEqual(DEFAULT_SITE_NAMES);
    p.appSettings.findUnique.mockResolvedValue({ siteBrandName: null, siteTeacherName: 'המורה עדי כהן' });
    expect(await getSiteNames()).toEqual({ brandName: 'Teacher Feature', teacherName: 'המורה עדי כהן' });
  });

  it('fall back to the defaults when the database cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    p.appSettings.findUnique.mockRejectedValue(new Error('db down'));
    expect(await getSiteNames()).toEqual(DEFAULT_SITE_NAMES);
    warn.mockRestore();
  });

  it('are saved on one line, and an empty one goes back to its default', async () => {
    p.appSettings.upsert.mockResolvedValue({});
    const saved = await updateSiteNames({ brandName: '  My\n Site ', teacherName: '   ' });
    expect(saved).toEqual({ brandName: 'My Site', teacherName: DEFAULT_SITE_NAMES.teacherName });
    expect(p.appSettings.upsert.mock.calls[0][0].update).toEqual({ siteBrandName: 'My Site', siteTeacherName: null });
  });

  it('refuse a name that is too long or not text', async () => {
    await expect(updateSiteNames({ brandName: 'א'.repeat(MAX_SITE_NAME + 1) })).rejects.toMatchObject({ status: 400 });
    await expect(updateSiteNames({ teacherName: 5 })).rejects.toMatchObject({ status: 400 });
    expect(p.appSettings.upsert).not.toHaveBeenCalled();
  });

  it('make the default email sender once customized, but never override her own sender name', async () => {
    p.appSettings.findUnique.mockResolvedValue({ emailSenderName: null, siteBrandName: 'My Site', siteTeacherName: null });
    expect(await emailSenderName()).toBe('My Site - המורה עדי שלום');
    p.appSettings.findUnique.mockResolvedValue({ emailSenderName: 'שם משלה', siteBrandName: 'My Site', siteTeacherName: null });
    expect(await emailSenderName()).toBe('שם משלה');
  });
});
