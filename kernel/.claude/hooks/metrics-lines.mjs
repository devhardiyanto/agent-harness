import fs from 'node:fs';

// Baca JSONL baris demi baris. node:readline memakan sebagian besar waktu hook pada transkrip ratusan MB.
export async function* readLines(file, size = 1048576) {
  let pending = [];
  for await (const chunk of fs.createReadStream(file, { highWaterMark: size })) {
    let from = 0;
    for (let at = chunk.indexOf(10); at >= 0; at = chunk.indexOf(10, from)) {
      const piece = chunk.subarray(from, at);
      yield text(pending.length ? Buffer.concat([...pending, piece]) : piece);
      pending = [];
      from = at + 1;
    }
    if (from < chunk.length) pending.push(chunk.subarray(from));
  }
  if (pending.length) yield text(Buffer.concat(pending));
}

// Byte satu baris tanpa akhiran CR dari Windows.
const text = (bytes) => bytes.toString('utf8', 0, bytes.at(-1) === 13 ? bytes.length - 1 : bytes.length);
