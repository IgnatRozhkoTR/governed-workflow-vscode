import { describe, expect, it } from 'vitest';
import { changedContextFields, findLinkProblem } from '../../../webview-ui/src/tabs/settings/sections/ticketLogic';

const SAVED = { ticket_id: 'SHOP-1', ticket_name: 'Cart', context: 'a', notes: 'b', link: '', refs: ['x'], discussions: [] };

describe('findLinkProblem', () => {
  it.each(['', '   ', 'http://shop.example', 'HTTPS://shop.example:8080/a?b=1#c', `  https://shop.example/${'a'.repeat(2000)}  `])(
    'findLinkProblem_shouldAccept_%j',
    (link) => expect(findLinkProblem(link)).toBeUndefined(),
  );

  it.each([
    'shop.example', 'ftp://shop.example', 'javascript:alert(1)', 'mailto:a@shop.example', 'https://', 'https:///path', 'https:shop.example',
    'https://shop.example/a b', 'https://shop.example/a\tb', 'https://shop.example\\a', 'https://shop.example/<x>', 'https://shop.example/"',
    'https://shop.example/\u0085', 'https://:80',
  ])('findLinkProblem_shouldReportInvalid_%j', (link) => expect(findLinkProblem(link)).toBe('invalid'));

  it('findLinkProblem_shouldReportTooLong_whenTrimmedLinkExceeds2048Characters', () => {
    expect(findLinkProblem(`https://shop.example/${'a'.repeat(2048)}`)).toBe('tooLong');
  });
});

describe('changedContextFields', () => {
  it('changedContextFields_shouldBeEmpty_whenNothingChanged', () => {
    expect(changedContextFields(SAVED, { ...SAVED, refs: ['x'] })).toEqual({});
  });

  it('changedContextFields_shouldCarryOnlyChangedValuesIncludingClearedOnes', () => {
    expect(changedContextFields(SAVED, { ...SAVED, notes: '', refs: ['x', 'y'] })).toEqual({ notes: '', refs: ['x', 'y'] });
  });
});
