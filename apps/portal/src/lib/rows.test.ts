import { expect, it } from 'vitest';
import { pageList } from './rows.js';

it('shows the first, the last and the pages around this one', () => {
  const show = (page: number, pages: number) => pageList(page, pages).map((p) => (p === null ? '…' : p + 1)).join(' ');
  expect([show(0, 1), show(1, 2), show(0, 5), show(4, 5)]).toEqual(['1', '1 2', '1 2 3 4 5', '1 2 3 4 5']);
  expect([show(0, 12), show(5, 12), show(11, 12)]).toEqual(['1 2 3 4 … 12', '1 … 5 6 7 … 12', '1 … 9 10 11 12']);
  for (let pages = 1; pages < 15; pages++) for (let page = 0; page < pages; page++) {
    const real = pageList(page, pages).filter((p) => p !== null);
    expect(real).toEqual([...new Set(real)].sort((a, b) => a - b));
    expect(real).toContain(page);
  }
});
