import { describe, it, expect } from 'vitest';
import { allowedMethodsLabel, isVideoName, latePenaltyText, submissionMethodLabel } from '@/lib/submission-method';

describe('submission method wording', () => {
  it('says how a stored submission was made', () => {
    expect(submissionMethodLabel({ githubUrl: 'https://github.com/a/b' })).toBe('קישור GitHub');
    expect(submissionMethodLabel({ fileUrl: 'https://cdn/a.zip', fileName: 'a.zip' })).toBe('קובץ');
    expect(submissionMethodLabel({ fileUrl: 'https://cdn/a.MP4', fileName: 'a.MP4' })).toBe('סרטון');
    expect(submissionMethodLabel({ githubUrl: 'g', fileUrl: 'f', fileName: 'a.zip' })).toBe('קישור GitHub וגם קובץ');
  });

  it('joins the allowed methods with "or", or "and" when both are required', () => {
    const both = { allowGithub: true, allowFile: true, requireBoth: false };
    expect(allowedMethodsLabel(both)).toBe('העלאת קובץ או קישור GitHub');
    expect(allowedMethodsLabel({ ...both, requireBoth: true })).toBe('העלאת קובץ וגם קישור GitHub');
    expect(allowedMethodsLabel({ ...both, allowFile: false })).toBe('קישור GitHub');
  });

  it('recognises video names', () => {
    expect(isVideoName('clip.mov')).toBe(true);
    expect(isVideoName('notes.pdf')).toBe(false);
    expect(isVideoName(null)).toBe(false);
  });

  it('spells out the late penalty with its real numbers', () => {
    expect(latePenaltyText(2, 20)).toBe('הגשה באיחור אפשרית ומורידה 2 נקודות לכל יום איחור, עד 20 נקודות בסך הכול.');
    expect(latePenaltyText(0, 20)).toContain('אינה מורידה');
  });
});
