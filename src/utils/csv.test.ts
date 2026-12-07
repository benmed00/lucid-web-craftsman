import { describe, expect, it } from 'vitest';
import { toCsv, toCsvCell } from './csv';

describe('toCsvCell', () => {
  it.each(['=HYPERLINK("http://x","y")', '+cmd|calc', '-2+3', '@SUM(A1)', '\t=1+1'])(
    'neutralises the formula %s',
    (formula) => {
      expect(toCsvCell(formula).startsWith(`"'`)).toBe(true);
    }
  );

  it('keeps plain numbers, including negatives, as numbers', () => {
    expect(toCsvCell(-12.5)).toBe('"-12.5"');
    expect(toCsvCell('+33')).toBe('"+33"');
  });

  it('doubles quotes and keeps commas and newlines inside one cell', () => {
    expect(toCsvCell('a "b", c\nd')).toBe('"a ""b"", c\nd"');
  });

  it('joins rows and cells', () => {
    expect(toCsv([['Nom', 'Total'], ['=1+1', 3]])).toBe(
      '"Nom","Total"\n"\'=1+1","3"'
    );
  });
});
