// Menguraikan argumen curl untuk guard QA. Opsi tak dikenal ditolak: proxy, config, dan pengalihan mengubah tujuan.
const set = (text) => new Set(text.split(' '));
const FLAG = set('s S i v k f N g I silent show-error include verbose insecure fail fail-with-body no-buffer globoff head compressed path-as-is http1.1 http2');
const VALUE = set('H header A user-agent e referer b cookie u user m max-time w write-out r range connect-timeout retry retry-delay');
const DATA = set('d data data-raw data-binary data-urlencode json');
const UPLOAD = set('F form form-string T upload-file');
const FILE = set('o output c cookie-jar D dump-header');

// Tujuan, berkas keluaran, metode, dan opsi tak dikenal dari satu panggilan curl.
export function parseCurl(args) {
  const urls = []; const files = []; const queue = [...args];
  let method; let data = false; let upload = false; let get = false; let unknown;
  while (queue.length && !unknown) {
    const arg = queue.shift();
    const [, long, inline] = /^--([^=]+)(?:=(.*))?$/s.exec(arg) ?? [];
    if (!long && !/^-./.test(arg)) { urls.push(arg); continue; }
    // Opsi pendek boleh digabung, mis. -sSX POST.
    let rest = long ? '' : arg.slice(1);
    do {
      const name = long ?? rest[0];
      rest = rest.slice(1);
      if (FLAG.has(name)) continue;
      if (name === 'G' || name === 'get') { get = true; continue; }
      const value = inline ?? (rest || queue.shift() || '');
      rest = '';
      // -w dapat membaca berkas (@) dan menulis berkas (%output{...}).
      if (/^w/.test(name) && /^@|output\{|\$/.test(value)) unknown = name;
      else if (name === 'X' || name === 'request') method = value.toUpperCase();
      else if (name === 'url') urls.push(value);
      else if (FILE.has(name)) { if (value !== '-') files.push(value); }
      else if (DATA.has(name)) data = true;
      else if (UPLOAD.has(name)) upload = true;
      else if (!VALUE.has(name)) unknown = name;
    } while (rest && !unknown);
  }
  return { urls, files, unknown, writes: upload || !['GET', 'HEAD', 'OPTIONS'].includes(method ?? (data && !get ? 'POST' : 'GET')) };
}
