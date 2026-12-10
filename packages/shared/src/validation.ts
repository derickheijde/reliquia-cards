import { NICKNAME_MAX_LENGTH, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from './types.ts';

/** Normaliza o que o usuário digitou/colou. Retorna null se não for um código possível. */
export function normalizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 64) return null;
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== ROOM_CODE_LENGTH) return null;
  for (const ch of code) {
    if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
  }
  return code;
}

export type NicknameResult = { ok: true; value: string } | { ok: false; message: string };

export function validateNickname(raw: unknown): NicknameResult {
  if (typeof raw !== 'string') return { ok: false, message: 'Informe um apelido.' };
  const value = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (value.length === 0) return { ok: false, message: 'Informe um apelido.' };
  // Caracteres de controle e invisíveis permitiriam apelidos "em branco" ou enganosos.
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) {
    return { ok: false, message: 'O apelido contém caracteres inválidos.' };
  }
  if ([...value].length > NICKNAME_MAX_LENGTH) {
    return { ok: false, message: `O apelido pode ter no máximo ${NICKNAME_MAX_LENGTH} caracteres.` };
  }
  return { ok: true, value };
}

/** 1 baralho para 2–4 jogadores, 2 baralhos para 5–6. */
export function deckCountFor(playerCount: number): 1 | 2 {
  return playerCount >= 5 ? 2 : 1;
}
