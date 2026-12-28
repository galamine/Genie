import { describe, expect, it } from 'vitest';
import { classifyReadError, pageProblem } from './reading-errors.js';

const err = (message: string, status?: number, name = 'ApiError') => Object.assign(new Error(message), { name, status });

describe('classifyReadError', () => {
  it.each([
    [err('{"error":{"code":400,"message":"API key not valid.","details":[{"reason":"API_KEY_INVALID"}]}}', 400), 'SERVICE_SETUP', false],
    [err('GEMINI_API_KEY is not set'), 'SERVICE_SETUP', false],
    [err('model not found', 404), 'SERVICE_SETUP', false],
    [err('quota', 429), 'SERVICE_BUSY', true],
    [err('overloaded', 503), 'SERVICE_BUSY', true],
    [err('This operation was aborted', undefined, 'AbortError'), 'SERVICE_TIMEOUT', false],
    [err('internal', 500), 'READ_FAILED', true],
  ])('%s -> %s', (e, code, retry) => expect(classifyReadError(e)).toMatchObject({ code, retry }));

  it('never puts the model reply (passport data) in the log detail', () => {
    let e: unknown;
    try { JSON.parse('{"surname": SECRETNAME'); } catch (x) { e = x; }
    expect((e as Error).message).toContain('SECRET');
    expect(classifyReadError(e).detail).not.toContain('SECRET');
  });
});

describe('pageProblem', () => {
  const pages = (...t: ('data_page' | 'last_page' | 'other')[]) => t.map((page_type, index) => ({ index, page_type }));
  it('finds two photo pages', () => expect(pageProblem(pages('data_page', 'data_page'), 'X1', 'X')).toBe('TWO_FRONT_PAGES'));
  it('finds a missing photo page', () => expect(pageProblem(pages('last_page', 'last_page'), null, null)).toBe('NO_PHOTO_PAGE'));
  it('accepts the front page alone, but not the last page alone', () => {
    expect(pageProblem(pages('data_page'), 'X1', 'X')).toBeNull();
    expect(pageProblem(pages('last_page'), null, null)).toBe('NO_PHOTO_PAGE');
  });
  it('accepts front + last in either order, and front + unknown', () => {
    expect(pageProblem(pages('data_page', 'last_page'), 'X1', 'X')).toBeNull();
    expect(pageProblem(pages('last_page', 'data_page'), 'X1', 'X')).toBeNull();
    expect(pageProblem(pages('data_page', 'other'), 'X1', 'X')).toBeNull();
  });
});
