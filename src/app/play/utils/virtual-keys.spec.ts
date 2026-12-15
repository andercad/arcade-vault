import { HeldKeys, emitKey } from './virtual-keys';

describe('virtual-keys', () => {
  let events: KeyboardEvent[];
  const listen = (e: Event) => events.push(e as KeyboardEvent);

  beforeEach(() => {
    events = [];
    window.addEventListener('keydown', listen);
    window.addEventListener('keyup', listen);
  });

  afterEach(() => {
    window.removeEventListener('keydown', listen);
    window.removeEventListener('keyup', listen);
  });

  describe('emitKey', () => {
    it('emite code y key en window', () => {
      emitKey('keydown', 'ArrowLeft');
      expect(events).toHaveLength(1);
      expect(events[0].type).toBe('keydown');
      expect(events[0].code).toBe('ArrowLeft');
      expect(events[0].key).toBe('ArrowLeft');
    });

    it('Space usa key " "', () => {
      emitKey('keyup', 'Space');
      expect(events[0].code).toBe('Space');
      expect(events[0].key).toBe(' ');
    });
  });

  describe('HeldKeys', () => {
    it('press no repite keydown de una tecla ya mantenida', () => {
      const held = new HeldKeys();
      held.press('ArrowUp');
      held.press('ArrowUp');
      expect(events.map((e) => e.type)).toEqual(['keydown']);
    });

    it('release emite keyup y permite volver a pulsar', () => {
      const held = new HeldKeys();
      held.press('ArrowUp');
      held.release('ArrowUp');
      held.press('ArrowUp');
      expect(events.map((e) => e.type)).toEqual(['keydown', 'keyup', 'keydown']);
    });

    it('release de una tecla no pulsada no emite', () => {
      new HeldKeys().release('ArrowUp');
      expect(events).toHaveLength(0);
    });

    it('releaseAll emite un keyup por tecla mantenida', () => {
      const held = new HeldKeys();
      held.press('ArrowLeft');
      held.press('ArrowUp');
      events.length = 0;
      held.releaseAll();
      expect(events.map((e) => `${e.type}:${e.code}`).sort()).toEqual([
        'keyup:ArrowLeft',
        'keyup:ArrowUp',
      ]);
      held.releaseAll();
      expect(events).toHaveLength(2);
    });

    it('tap emite keydown y keyup seguidos', () => {
      new HeldKeys().tap('Space');
      expect(events.map((e) => e.type)).toEqual(['keydown', 'keyup']);
    });

    it('tap de una tecla mantenida la suelta antes', () => {
      const held = new HeldKeys();
      held.press('Space');
      events.length = 0;
      held.tap('Space');
      expect(events.map((e) => e.type)).toEqual(['keyup', 'keydown', 'keyup']);
    });
  });
});
