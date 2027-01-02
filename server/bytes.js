// Байты и строки: общее для напоминаний и аккаунтов.
export const text = new TextEncoder();
export const join = (...parts) => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
};
export const to64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const from64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export const random = (length) => to64(crypto.getRandomValues(new Uint8Array(length)));
export const sha = async (s) => to64(await crypto.subtle.digest('SHA-256', text.encode(s)));
