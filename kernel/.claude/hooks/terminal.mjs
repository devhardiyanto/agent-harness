// Semua nilai dinamis melewati clean sebelum diberi warna. Pipa dan JSON tetap memakai format CLI biasa.
import { stripVTControlCharacters } from 'node:util';

export function interactive() {
  // Beberapa terminal Windows meneruskan stdout sebagai pipa.
  return process.env.HARNESS_DASHBOARD === '1' || (!!process.stdout.isTTY && process.env.TERM !== 'dumb');
}

const clean = (value) => stripVTControlCharacters(String(value ?? '—'))
  .replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, ' ').replace(/ +/g, ' ').trim();

const segmenter = new Intl.Segmenter('id', { granularity: 'grapheme' });
const wide = /[\p{Emoji_Presentation}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff01-\uff60\uffe0-\uffe6\ufe0f]/u;
const cells = (segment) => wide.test(segment) ? 2 : 1;
function widthOf(str) {
  let width = 0;
  for (const { segment } of segmenter.segment(str)) width += cells(segment);
  return width;
}

// Bungkus teks panjang tanpa memotong karakter gabungan atau menghilangkan petunjuk perbaikan.
function wrap(str, limit) {
  const rows = [];
  let line = '', size = 0;
  for (const word of str.split(' ')) {
    if (size && size + 1 + widthOf(word) > limit) {
      rows.push(line);
      line = '';
      size = 0;
    }
    if (size) { line += ' '; size++; }
    for (const { segment } of segmenter.segment(word)) {
      if (size + cells(segment) > limit) {
        rows.push(line);
        line = '';
        size = 0;
      }
      line += segment;
      size += cells(segment);
    }
  }
  rows.push(line);
  return rows;
}

const kinds = { ok: ['✓', 32], warn: ['!', 33], error: ['×', 31], info: ['·', 36] };

export function dashboard(title, subtitle = '', options = {}) {
  const columns = options.width ?? process.stdout.columns;
  const width = Math.max(12, Math.min(96, Math.floor(columns || 80)));
  const color = (options.color ?? !!process.stdout.isTTY) && process.env.NO_COLOR === undefined && process.env.TERM !== 'dumb';
  const tint = (code, text) => color ? `\x1b[${code}m${text}\x1b[0m` : text;
  const lines = [];
  const pad = (count) => ' '.repeat(Math.max(0, count));
  const margin = width >= 40 ? '  ' : '';
  const available = width - margin.length;
  const column = Math.min(23, Math.floor(available * 0.4));
  const api = {
    section(text) {
      const label = clean(text).toUpperCase();
      const room = width - widthOf(label) - 2;
      lines.push('');
      for (const row of wrap(label, width)) lines.push(tint('1;36', row) + (room > 1 ? '  ' + tint(2, '─'.repeat(room)) : ''));
      return api;
    },
    line(text) {
      for (const row of wrap(clean(text), available)) lines.push(margin + row);
      return api;
    },
    stat(label, value) {
      const key = clean(label);
      const val = clean(value);
      const offset = Math.max(column, widthOf(key) + 2);
      if (offset + widthOf(val) <= available) lines.push(margin + key + pad(offset - widthOf(key)) + tint(1, val));
      else {
        api.line(key);
        for (const row of wrap(val, available - 2)) lines.push(margin + '  ' + tint(1, row));
      }
      return api;
    },
    bar(label, count, total) {
      if (!Number.isFinite(count) || !Number.isFinite(total) || count < 0 || total <= 0) return api.stat(label, '—');
      const key = clean(label);
      const ratio = count / total;
      const percent = (ratio * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%';
      const fraction = count + '/' + total;
      const offset = Math.max(column, widthOf(key) + 2);
      const tail = fraction.padStart(9) + '  ' + percent.padStart(6);
      const span = Math.min(27, available - offset - 2 - tail.length);
      if (span < 5) return api.stat(key, fraction + ' · ' + percent);
      const fill = count === 0 ? 0 : count >= total ? span : Math.min(span - 1, Math.max(1, Math.round(span * ratio)));
      const bar = tint(36, '█'.repeat(fill)) + tint(2, '░'.repeat(span - fill));
      lines.push(margin + key + pad(offset - widthOf(key)) + bar + '  ' + tint(1, tail));
      return api;
    },
    note(text, kind = 'info') {
      const [mark, code] = Object.hasOwn(kinds, kind) ? kinds[kind] : kinds.info;
      for (const [index, row] of wrap(clean(text), available - 2).entries()) {
        lines.push(margin + (index ? '  ' : tint('1;' + code, mark) + ' ') + row);
      }
      return api;
    },
    toString() { return lines.join('\n'); },
  };
  for (const text of wrap(clean(title), width)) lines.push(tint(1, text));
  if (subtitle) for (const text of wrap(clean(subtitle), width)) lines.push(tint(2, text));
  return api;
}
