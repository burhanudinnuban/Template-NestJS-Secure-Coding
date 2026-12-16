import { csvCell, toCsv } from './csv.util.js';

describe('csv', () => {
  it('neutralises spreadsheet formulas (CSV injection)', () => {
    expect(csvCell('=HYPERLINK("http://evil")')).toBe(`"'=HYPERLINK(""http://evil"")"`);
    for (const start of ['+', '-', '@', '\t', '\r']) {
      expect(csvCell(`${start}1`).startsWith(`"'`)).toBe(true);
    }
    expect(csvCell('a=b')).toBe('"a=b"');
  });

  it('quotes every cell and serialises dates, objects and empty values', () => {
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
    expect(csvCell(new Date('2026-01-01T00:00:00Z'))).toBe('"2026-01-01T00:00:00.000Z"');
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
    expect(csvCell(null)).toBe('""');
    expect(
      toCsv([
        ['h1', 'h2'],
        [1, true],
      ]),
    ).toBe('﻿"h1","h2"\r\n"1","true"\r\n');
  });
});
