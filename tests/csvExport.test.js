const { csvCell, toCsv } = require('../utils/csv');

describe('utils/csv — حقن الصيغ + الاقتباس', () => {
  test.each(['=1+1', '+SUM(A1)', '-2+3', '@SUM(A1)', '\tx', '\rx', '=HYPERLINK("http://evil","x")'])(
    'يعطّل النص الذي يبدأ بحرف صيغة: %j',
    (v) => {
      const out = csvCell(v);
      expect(out.replace(/^"/, '').startsWith("'")).toBe(true);
    }
  );

  test('الرقم الحقيقي (حتى السالب) يبقى رقماً بدون فاصلة عليا', () => {
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(0)).toBe('0');
    expect(csvCell(12.5)).toBe('12.5');
  });

  test('null/undefined/NaN تصير خلية فارغة', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(NaN)).toBe('');
  });

  test('اقتباس الفاصلة والسطر والاقتباس المزدوج، والنص العادي يبقى كما هو', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('l1\nl2')).toBe('"l1\nl2"');
    expect(csvCell('l1\r\nl2')).toBe('"l1\r\nl2"');
    expect(csvCell('عادي')).toBe('عادي');
  });

  test('نص خطر + فاصلة: يُعطَّل ويُقتبس معاً', () => {
    expect(csvCell('=A1,B1')).toBe('"\'=A1,B1"');
  });

  test('toCsv يبني رأس + صفوف', () => {
    expect(toCsv(['a', 'b'], [[1, '=x'], [-2, 'ok']])).toBe("a,b\n1,'=x\n-2,ok");
  });
});
