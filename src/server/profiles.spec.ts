import type { Db } from './db';
import { ensureProfile, sanitizeUsername } from './profiles';

interface Call {
  sql: string;
  values: unknown[];
}

type Reply = unknown[] | Error;

/** Cliente Neon falso: responde con la siguiente respuesta programada y registra la llamada. */
function fakeDb(replies: Reply[], calls: Call[]): Db {
  const db = (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
    calls.push({ sql: strings.join('?').replace(/\s+/g, ' ').trim(), values });
    const reply = replies.shift() ?? [];
    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
  };
  return db as unknown as Db;
}

const unique = Object.assign(new Error('dup'), { code: '23505' });

describe('sanitizeUsername', () => {
  it.each([
    ['Ander', 'ANDER'],
    ['José_Ñu 99', 'JOSE_NU99'],
    ['a-b.c!d', 'ABCD'],
    ['abcdefghijklmnop', 'ABCDEFGHIJ'],
    ['ab', 'PLAYER'],
    ['!!!', 'PLAYER'],
    ['', 'PLAYER'],
  ])('%j → %s', (raw, expected) => {
    expect(sanitizeUsername(raw)).toBe(expected);
  });
});

describe('ensureProfile', () => {
  it('devuelve el perfil existente sin insertar', async () => {
    const calls: Call[] = [];
    const db = fakeDb([[{ username: 'ANDER' }]], calls);
    expect(await ensureProfile(db, 'u1', {})).toBe('ANDER');
    expect(calls).toHaveLength(1);
  });

  it('crea el perfil con el name de Neon Auth', async () => {
    const calls: Call[] = [];
    const db = fakeDb([[], [{ username: 'ANDER' }]], calls);
    const name = await ensureProfile(db, 'u1', {
      name: 'Ander',
      email: 'x@y.z',
    });
    expect(name).toBe('ANDER');
    expect(calls[1].sql).toContain('on conflict (id) do nothing');
    expect(calls[1].values).toEqual(['u1', 'ANDER']);
  });

  it('usa la parte local del email si no hay name', async () => {
    const calls: Call[] = [];
    const db = fakeDb([[], [{ username: 'JUAN' }]], calls);
    await ensureProfile(db, 'u1', { email: 'juan@correo.com' });
    expect(calls[1].values).toEqual(['u1', 'JUAN']);
  });

  it('name vacío cae a la parte local del email', async () => {
    const calls: Call[] = [];
    const db = fakeDb([[], [{ username: 'JUAN' }]], calls);
    await ensureProfile(db, 'u1', { name: '', email: 'juan@correo.com' });
    expect(calls[1].values).toEqual(['u1', 'JUAN']);
  });

  it('PLAYER si no hay datos utilizables', async () => {
    const calls: Call[] = [];
    const db = fakeDb([[], [{ username: 'PLAYER' }]], calls);
    await ensureProfile(db, 'u1', {});
    expect(calls[1].values).toEqual(['u1', 'PLAYER']);
  });

  it('reintenta con sufijo numérico ante 23505 (recortando la base)', async () => {
    const calls: Call[] = [];
    const db = fakeDb([[], unique, unique, [{ username: 'ABCDEFGHI3' }]], calls);
    const name = await ensureProfile(db, 'u1', { name: 'abcdefghij' });
    expect(name).toBe('ABCDEFGHI3');
    expect(calls.map((c) => c.values[1]).slice(1)).toEqual([
      'ABCDEFGHIJ',
      'ABCDEFGHI2',
      'ABCDEFGHI3',
    ]);
  });

  it('relee el perfil si otra petición lo creó a la vez', async () => {
    const calls: Call[] = [];
    const db = fakeDb([[], [], [{ username: 'ANDER' }]], calls);
    expect(await ensureProfile(db, 'u1', { email: 'ander@x.y' })).toBe('ANDER');
  });

  it('propaga errores que no son de unicidad', async () => {
    const db = fakeDb([[], new Error('db down')], []);
    await expect(ensureProfile(db, 'u1', {})).rejects.toThrow('db down');
  });

  it('falla tras agotar los intentos', async () => {
    const db = fakeDb([[], ...Array.from({ length: 50 }, () => unique)], []);
    await expect(ensureProfile(db, 'u1', {})).rejects.toThrow(/username libre/);
  });
});
