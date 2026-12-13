// What the browser remembers between visits: the nickname, and the secret
// token for the room you're in, so a refresh or dropped connection can
// resume. The token is kept per device, never shown on screen.

const KEY = 'sillyhead';

export interface Saved {
  nickname: string;
  token: string | null;
  code: string | null;
}

export interface Storage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function load(storage: Storage): Saved {
  try {
    const data = JSON.parse(storage.getItem(KEY) ?? '{}');
    return {
      nickname: typeof data.nickname === 'string' ? data.nickname : '',
      token: typeof data.token === 'string' ? data.token : null,
      code: typeof data.code === 'string' ? data.code : null,
    };
  } catch {
    return { nickname: '', token: null, code: null };
  }
}

export function save(storage: Storage, saved: Saved): void {
  try {
    storage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // Private browsing can refuse storage; the game still works, it just
    // can't resume after a refresh.
  }
}

const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';

/** Tidy what someone typed into a room code, or null if it can't be one. */
export function cleanCode(input: string): string | null {
  const code = input.trim().toUpperCase();
  if (code.length !== 4) return null;
  return [...code].every((c) => CODE_LETTERS.includes(c)) ? code : null;
}

/** The room code in a shared link like /room/QXBT, if there is one. */
export function codeFromPath(pathname: string): string | null {
  const match = /^\/room\/([^/]+)\/?$/.exec(pathname);
  return match ? cleanCode(decodeURIComponent(match[1]!)) : null;
}
