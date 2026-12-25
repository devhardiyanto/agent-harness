// Skrip halaman untuk agent QA: dua bentuk tetap yang dicocokkan utuh, bukan JavaScript bebas yang harus ditebak.
const BOX = '(?:(?:client|scroll|offset)(?:Width|Height|Top|Left))';
const PAGE = `(?:window\\.)?(?:inner(?:Width|Height)|devicePixelRatio)|document\\.(?:documentElement|body)\\.${BOX}|document\\.(?:title|readyState)|(?:window\\.)?location\\.(?:href|pathname)`;
const ELEMENT = `e\\.(?:${BOX}|tagName|id|className|textContent|innerText|checked|disabled|href|src|alt|type|name|placeholder|complete|naturalWidth)`
  + '|e\\.getBoundingClientRect\\(\\)\\.(?:x|y|width|height|top|left|right|bottom)|e\\.getAttribute\\("[\\w-]+"\\)|getComputedStyle\\(e\\)\\.[a-zA-Z]+';
const list = (item) => `\\[(?:${item})(?:, ?(?:${item}))*\\]`;
// Fakta halaman, atau properti tiap elemen dari satu selector.
const FORMS = [list(PAGE), `\\[\\.\\.\\.document\\.querySelectorAll\\("[^"\\\\\\n\\r]*"\\)\\](?:\\.slice\\(\\d+, ?\\d+\\))?\\.map\\(\\(e\\) => ${list(ELEMENT)}\\)`];
const MEASURE = new RegExp(`^(?:${FORMS.flatMap((f) => [f, `JSON\\.stringify\\(${f}\\)`]).join('|')});?$`);

export const EXAMPLE = '[...document.querySelectorAll("h1")].map((e) => [e.textContent, e.getBoundingClientRect().width, getComputedStyle(e).color])';

// Apakah skrip ini hanya mengukur halaman?
export const measuresOnly = (code) => MEASURE.test(code.trim());
