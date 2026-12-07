import { describe, it, expect } from 'vitest';
import { sanitizeReturnPath } from '../../src/utils/return-path';

describe('sanitizeReturnPath', () => {
  it('keeps a path inside the site, with its query and hash', () => {
    expect(sanitizeReturnPath('/student/quiz/abc')).toBe('/student/quiz/abc');
    expect(sanitizeReturnPath('/student/messages?thread=1#top')).toBe('/student/messages?thread=1#top');
  });

  it.each([
    ['an absolute URL', 'https://evil.com/x'],
    ['a protocol-relative URL', '//evil.com'],
    ['a backslash trick', '/\\evil.com'],
    ['a javascript scheme', 'javascript:alert(1)'],
    ['a relative path', 'student/quiz'],
    ['a header-splitting newline', '/student\r\nSet-Cookie: x=1'],
    ['an empty value', ''],
    ['a non-string', { a: 1 }],
    ['an over-long value', '/' + 'a'.repeat(600)],
  ])('refuses %s', (_name, value) => {
    expect(sanitizeReturnPath(value)).toBeNull();
  });

  it('refuses the auth pages so the visitor is not bounced back to them', () => {
    expect(sanitizeReturnPath('/login')).toBeNull();
    expect(sanitizeReturnPath('/login?error=x')).toBeNull();
    expect(sanitizeReturnPath('/Auth/Callback/')).toBeNull();
    expect(sanitizeReturnPath('/login-help')).toBe('/login-help');
  });
});
