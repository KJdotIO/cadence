/**
 * Checks a detached OpenPGP signature, as far as yt-dlp's releases need: an RSA
 * key and a version 4 signature over a file (RFC 4880).
 */
import { createPublicKey, verify } from 'node:crypto';

/** The number of bytes, and the digest, for each hash that GnuPG picks. */
const HASHES: Record<number, string> = { 8: 'sha256', 10: 'sha512' };

/** The body of each packet, with its tag. */
const packets = (data: Buffer): { tag: number; body: Buffer }[] => {
  const found: { tag: number; body: Buffer }[] = [];
  let at = 0;
  while (at < data.length) {
    const head = data[at++];
    let tag: number;
    let length: number;
    if (head & 0x40) {
      tag = head & 0x3f;
      const first = data[at++];
      if (first < 192) length = first;
      else if (first < 224) length = (first - 192) * 256 + data[at++] + 192;
      else if (first === 255) {
        length = data.readUInt32BE(at);
        at += 4;
      } else throw new Error('Unsupported packet');
    } else {
      tag = (head >> 2) & 0x0f;
      const size = 1 << (head & 3);
      if (size > 4) throw new Error('Unsupported packet');
      length = data.readUIntBE(at, size);
      at += size;
    }
    found.push({ tag, body: data.subarray(at, at + length) });
    at += length;
  }
  return found;
};

/** A number in OpenPGP's form: its length in bits, then its bytes. */
const number = (data: Buffer, at: number) => {
  const bytes = Math.ceil(data.readUInt16BE(at) / 8);
  return { value: data.subarray(at + 2, at + 2 + bytes), end: at + 2 + bytes };
};

const keysIn = (armoured: string) => {
  // The base64 lines, without headers and without the checksum line.
  const base64 = armoured
    .split(/\r?\n/)
    .filter((line) => /^[A-Za-z0-9+/]+=*$/.test(line))
    .join('');
  return packets(Buffer.from(base64, 'base64'))
    .filter(({ tag, body }) => (tag === 6 || tag === 14) && body[0] === 4)
    .filter(({ body }) => body[5] === 1)
    .map(({ body }) => {
      const n = number(body, 6);
      const e = number(body, n.end);
      return createPublicKey({
        format: 'jwk',
        key: {
          kty: 'RSA',
          n: n.value.toString('base64url'),
          e: e.value.toString('base64url'),
        },
      });
    });
};

/** Whether `signature` is one that the key made of exactly these bytes. */
export const signedBy = (
  data: Buffer,
  signature: Buffer,
  armouredKey: string,
): boolean => {
  try {
    const body = packets(signature).find(({ tag }) => tag === 2)?.body;
    // Version 4, of a file as it is, made with RSA.
    if (!body || body[0] !== 4 || body[1] !== 0 || body[2] !== 1) return false;
    const hash = HASHES[body[3]];
    if (!hash) return false;
    const hashed = body.subarray(0, 6 + body.readUInt16BE(4));
    const unhashed = body.readUInt16BE(hashed.length);
    // Two bytes of the digest come before the signature itself.
    const made = number(body, hashed.length + 2 + unhashed + 2).value;
    const trailer = Buffer.from([4, 0xff, 0, 0, 0, 0]);
    trailer.writeUInt32BE(hashed.length, 2);
    const signed = Buffer.concat([data, hashed, trailer]);
    return keysIn(armouredKey).some((key) => {
      // A number with leading zeroes is written shorter than the key.
      const size = key.asymmetricKeyDetails!.modulusLength! / 8;
      const padded = Buffer.concat([Buffer.alloc(size - made.length), made]);
      return verify(hash, signed, key, padded);
    });
  } catch {
    return false;
  }
};
