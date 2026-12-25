// Skrip halaman untuk agent QA: hanya nama yang dikenal, sehingga tidak ada jalan mengirim permintaan atau pindah halaman.
const set = (text) => new Set(text.trim().split(/\s+/));
const NAMES = set(`const let return if else for of in typeof new true false null undefined async await
  document window getComputedStyle innerWidth innerHeight devicePixelRatio location screen performance Array JSON Math Number String Boolean Set`);
const MEMBERS = set(`querySelector querySelectorAll getElementById activeElement documentElement body title URL readyState
  getBoundingClientRect textContent innerText tagName id className classList contains value checked disabled type name placeholder href src currentSrc alt
  getAttribute hasAttribute closest matches parentElement children firstElementChild nextElementSibling naturalWidth complete tabIndex role ariaLabel
  width height top left right bottom x y clientWidth clientHeight scrollWidth scrollHeight scrollX scrollY scrollTop scrollLeft offsetWidth offsetHeight
  innerWidth innerHeight devicePixelRatio location pathname origin host getComputedStyle getPropertyValue
  color backgroundColor fontSize fontFamily fontWeight lineHeight display visibility opacity position overflow overflowX zIndex outline outlineStyle outlineWidth cursor
  length map filter find findIndex some every slice join includes forEach reduce sort flatMap flat indexOf startsWith endsWith trim toLowerCase split at push
  entries keys values from isArray stringify round max min abs floor ceil toFixed size has add
  getEntriesByType now duration responseStatus transferSize initiatorType`);
const ACTIONS = set('click focus blur scrollIntoView scrollTo scrollBy');

// Apakah skrip ini hanya mengukur halaman? Mengeklik dan menggulir hanya bila actions diizinkan.
export function measuresOnly(code, actions) {
  const text = code.replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (part) => (/^["']/.test(part) ? ' § ' : ' '))
    .replace(/\.\.\./g, ' ');
  const declared = [...text.matchAll(/\b(?:const|let)\s+([\w$]+)|([\w$]+)\s*=>|\(([\w$\s,]*)\)\s*=>/g)].flatMap((m) => (m[1] ?? m[2] ?? m[3]).split(/[\s,]+/));
  const logic = text.replace(/\b(?:const|let)\s+[\w$]+\s*=(?!=)/g, ' ').replace(/\b(?:return|of|in|else|await)\b/g, ';');
  // Penugasan, akses lewat [nama], escape, template, dan window sebagai nilai bisa menyembunyikan nama lain.
  if (!code.trim() || /\b(?:window|location)\b(?!\s*\.)/.test(text) || /["'`\\#@]|(?<![=!<>])=(?![=>])|[\w$)\]]\s*(?:\?\.)?\s*\[(?!\s*\d+\s*\])/.test(logic)) return false;
  const members = [...text.matchAll(/\.\s*([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
  const names = [...text.replace(/\.\s*[A-Za-z_$][\w$]*/g, ' ').replace(/([{,])\s*[\w$]+\s*:/g, '$1 ').matchAll(/(?<![\w$])[A-Za-z_$][\w$]*/g)].map((m) => m[0]);
  return members.every((m) => MEMBERS.has(m) || (actions && ACTIONS.has(m))) && names.every((n) => NAMES.has(n) || declared.includes(n));
}
