const FORMULA_LEAD = /^[=+\-@\t\r]/;

function csvCell(value) {
  if (value === null || value === undefined) return '';
  let s;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    s = String(value);
  } else {
    s = String(value);
    if (FORMULA_LEAD.test(s)) s = `'${s}`;
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csvRow(cells) {
  return cells.map(csvCell).join(',');
}

function toCsv(header, rows) {
  return [csvRow(header), ...rows.map(csvRow)].join('\n');
}

module.exports = { csvCell, csvRow, toCsv };
