// Face ID и Touch ID (WebAuthn). Телефон хранит секретный ключ у себя и подписывает им случайное число, а здесь лежит только открытый ключ.
import { from64, join, text, to64 } from './bytes.js';
import { Refuse } from './db.js';

const no = () => new Refuse(403, 'face');
const find = (bytes, part, from = 0) => {
  outer: for (let i = from; i <= bytes.length - part.length; i++) {
    for (let k = 0; k < part.length; k++) if (bytes[i + k] !== part[k]) continue outer;
    return i;
  }
  return -1;
};

/** Подписано ли именно это число, именно на этой странице, и узнал ли телефон человека в лицо или по пальцу. */
async function check({ client, data, type, challenge, origin }) {
  const told = JSON.parse(new TextDecoder().decode(client));
  if (told.type !== type || !challenge || told.challenge !== challenge || told.origin !== origin) throw no();
  const place = new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(new URL(origin).hostname)));
  const flags = data[32];
  if (data.length < 37 || find(data.subarray(0, 32), place) !== 0 || (flags & 5) !== 5) throw no(); // 1: человек нажал, 4: лицо или палец узнаны
}

/** Новый ключ. Возвращает его номер и открытую часть. */
export async function readPasskey({ client, attestation } = {}, challenge, origin) {
  try {
    const whole = from64(attestation);
    // В ответе телефона после слова authData идёт длина и сами данные.
    const at = find(whole, text.encode('authData')) + 8;
    const long = whole[at] === 0x59;
    if (at < 8 || (!long && whole[at] !== 0x58)) throw no();
    const from = at + (long ? 3 : 2);
    const data = whole.subarray(from, from + (long ? whole[at + 1] * 256 + whole[at + 2] : whole[at + 1]));
    await check({ client: from64(client), data, type: 'webauthn.create', challenge, origin });
    const size = data[53] * 256 + data[54];
    const id = data.subarray(55, 55 + size);
    const key = data.subarray(55 + size);
    // Ключ ES256: две координаты по 32 байта.
    const x = find(key, [0x21, 0x58, 0x20]);
    const y = find(key, [0x22, 0x58, 0x20], x + 35);
    if (!id.length || id.length !== size || x < 0 || y < 0) throw no();
    return { id: to64(id), open: to64(join(new Uint8Array([4]), key.subarray(x + 3, x + 35), key.subarray(y + 3, y + 35))) };
  } catch {
    throw no();
  }
}

/** Подпись приходит в записи DER, а проверке нужны два числа по 32 байта. */
function plain(der) {
  const number = (at) => {
    const size = der[at + 1];
    const bytes = der.subarray(at + 2, at + 2 + size);
    const out = new Uint8Array(32);
    const cut = bytes.subarray(Math.max(0, size - 32));
    out.set(cut, 32 - cut.length);
    return [out, at + 2 + size];
  };
  const [r, next] = number(2);
  return join(r, number(next)[0]);
}
export async function checkPasskey({ client, data, signature } = {}, open, challenge, origin) {
  try {
    const [c, d] = [from64(client), from64(data)];
    await check({ client: c, data: d, type: 'webauthn.get', challenge, origin });
    const key = await crypto.subtle.importKey('raw', from64(open), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const signed = join(d, new Uint8Array(await crypto.subtle.digest('SHA-256', c)));
    if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, plain(from64(signature)), signed)) throw no();
  } catch {
    throw no();
  }
}
