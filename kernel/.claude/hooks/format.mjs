export function table(head, rows) {
  const header = `| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|`;
  const cell = (value) => String(value ?? '').replace(/\|/g, '/');
  const body = rows.map((row) => `| ${row.map(cell).join(' | ')} |`).join('\n');
  return `${header}\n${body}`;
}

export const summaryHint = (n) => `${n} (minta "ringkas memori")`;
