import { createDbFactory } from './db';

describe('createDbFactory', () => {
  it('null si falta DATABASE_URL', () => {
    expect(createDbFactory(() => undefined)()).toBeNull();
    expect(createDbFactory(() => '')()).toBeNull();
  });

  it('crea el cliente y lo reutiliza', () => {
    const read = vi.fn(() => 'postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/neondb');
    const factory = createDbFactory(read);
    const db = factory();
    expect(typeof db).toBe('function');
    expect(factory()).toBe(db);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
