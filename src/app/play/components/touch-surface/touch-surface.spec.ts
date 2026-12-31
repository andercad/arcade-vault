import { TestBed } from '@angular/core/testing';
import { AIM_EVENT, type TouchGestures } from '@/lib/game-engine';
import { DRAG_STEP_PX, JOY_DEADZONE_PX, SWIPE_MIN_PX } from '@play/utils';
import { TouchSurfaceComponent } from './touch-surface';

const SWIPE: TouchGestures = {
  scheme: 'swipe',
  swipe: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
  tap: 'ArrowUp',
};
const SWIPE_NO_TAP: TouchGestures = { scheme: 'swipe', swipe: { left: 'ArrowLeft' } };
const DRAG: TouchGestures = {
  scheme: 'drag-steps',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  softDrop: 'ArrowDown',
  hardDrop: 'Space',
  tap: 'ArrowUp',
};
const JOY: TouchGestures = {
  scheme: 'joystick',
  fire: 'Space',
};

const WIDTH = 400;
const LEFT_X = 100; // mitad izquierda
const RIGHT_X = 300; // mitad derecha
const OFF = JOY_DEADZONE_PX + 4;

describe('TouchSurfaceComponent', () => {
  let log: string[];
  let aims: (number | null)[];
  const aimListener = (e: Event) => aims.push((e as CustomEvent<number | null>).detail);
  const listener = (e: Event) =>
    log.push(`${e.type === 'keydown' ? '↓' : '↑'}${(e as KeyboardEvent).code}`);

  beforeEach(() => {
    log = [];
    aims = [];
    window.addEventListener(AIM_EVENT, aimListener);
    window.addEventListener('keydown', listener);
    window.addEventListener('keyup', listener);
  });

  afterEach(() => {
    window.removeEventListener(AIM_EVENT, aimListener);
    window.removeEventListener('keydown', listener);
    window.removeEventListener('keyup', listener);
  });

  function setup(gestures: TouchGestures, disabled = false) {
    const fixture = TestBed.createComponent(TouchSurfaceComponent);
    fixture.componentRef.setInput('gestures', gestures);
    fixture.componentRef.setInput('disabled', disabled);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    host.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: WIDTH, height: 600, right: WIDTH, bottom: 600 }) as DOMRect;
    let now = 0;
    const fire = (type: string, id: number, x: number, y: number, t = now) => {
      now = t;
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(e, {
        pointerId: { value: id },
        clientX: { value: x },
        clientY: { value: y },
        timeStamp: { value: t },
      });
      host.dispatchEvent(e);
    };
    return {
      fixture,
      host,
      down: (id: number, x: number, y: number, t = 0) => fire('pointerdown', id, x, y, t),
      move: (id: number, x: number, y: number, t = now + 10) => fire('pointermove', id, x, y, t),
      up: (id: number, x: number, y: number, t = now + 10) => fire('pointerup', id, x, y, t),
      cancel: (id: number, x: number, y: number) => fire('pointercancel', id, x, y),
      setDisabled: (v: boolean) => {
        fixture.componentRef.setInput('disabled', v);
        fixture.detectChanges();
        TestBed.tick();
      },
    };
  }

  it('es aria-hidden', () => {
    expect(setup(SWIPE).host.getAttribute('aria-hidden')).toBe('true');
  });

  describe('swipe', () => {
    it('un swipe emite la tecla de su dirección (pulsa y suelta)', () => {
      const s = setup(SWIPE);
      s.down(1, 100, 100);
      s.move(1, 100 + SWIPE_MIN_PX, 100);
      s.up(1, 100 + SWIPE_MIN_PX, 100);
      expect(log).toEqual(['↓ArrowRight', '↑ArrowRight']);
    });

    it('encadena giros sin levantar el dedo (el origen se reinicia)', () => {
      const s = setup(SWIPE);
      s.down(1, 100, 100);
      s.move(1, 100 + SWIPE_MIN_PX, 100);
      s.move(1, 100 + SWIPE_MIN_PX, 100 + SWIPE_MIN_PX);
      s.move(1, 100, 100 + SWIPE_MIN_PX);
      expect(log.filter((l) => l.startsWith('↓'))).toEqual([
        '↓ArrowRight',
        '↓ArrowDown',
        '↓ArrowLeft',
      ]);
    });

    it('bajo el umbral no emite nada', () => {
      const s = setup(SWIPE);
      s.down(1, 100, 100);
      s.move(1, 100 + SWIPE_MIN_PX - 1, 100);
      expect(log).toEqual([]);
    });

    it('tap emite la tecla de tap (Frogger)', () => {
      const s = setup(SWIPE);
      s.down(1, 100, 100, 0);
      s.up(1, 101, 100, 100);
      expect(log).toEqual(['↓ArrowUp', '↑ArrowUp']);
    });

    it('un swipe no cuenta además como tap', () => {
      const s = setup(SWIPE);
      s.down(1, 100, 100, 0);
      s.move(1, 100, 100 - SWIPE_MIN_PX, 50);
      s.up(1, 100, 100 - SWIPE_MIN_PX, 100);
      expect(log).toEqual(['↓ArrowUp', '↑ArrowUp']);
    });

    it('sin tap declarado, el tap no emite (Snake)', () => {
      const s = setup(SWIPE_NO_TAP);
      s.down(1, 100, 100, 0);
      s.up(1, 100, 100, 50);
      expect(log).toEqual([]);
    });

    it('swipe en una dirección sin tecla no emite', () => {
      const s = setup(SWIPE_NO_TAP);
      s.down(1, 100, 100);
      s.move(1, 100 + SWIPE_MIN_PX, 100);
      expect(log).toEqual([]);
    });
  });

  describe('drag-steps', () => {
    it('tap = girar', () => {
      const s = setup(DRAG);
      s.down(1, 100, 100, 0);
      s.up(1, 100, 100, 80);
      expect(log).toEqual(['↓ArrowUp', '↑ArrowUp']);
    });

    it('arrastre lateral = una celda por paso', () => {
      const s = setup(DRAG);
      s.down(1, 200, 100);
      s.move(1, 200 - DRAG_STEP_PX * 2 - 3, 100);
      expect(log.filter((l) => l.startsWith('↓'))).toEqual(['↓ArrowLeft', '↓ArrowLeft']);
      s.move(1, 200 - DRAG_STEP_PX * 2 - 3 + DRAG_STEP_PX, 100);
      expect(log.filter((l) => l.startsWith('↓ArrowRight'))).toEqual([]);
    });

    it('el resto del arrastre se acumula entre movimientos', () => {
      const s = setup(DRAG);
      s.down(1, 100, 100);
      s.move(1, 100 + DRAG_STEP_PX / 2, 100);
      expect(log).toEqual([]);
      s.move(1, 100 + DRAG_STEP_PX, 100);
      expect(log).toEqual(['↓ArrowRight', '↑ArrowRight']);
    });

    it('arrastre hacia abajo = bajada suave por pasos', () => {
      const s = setup(DRAG);
      s.down(1, 100, 100);
      s.move(1, 100, 100 + DRAG_STEP_PX, 2000);
      s.up(1, 100, 100 + DRAG_STEP_PX, 2010);
      expect(log.filter((l) => l.startsWith('↓'))).toEqual(['↓ArrowDown']);
    });

    it('swipe rápido hacia abajo = caída', () => {
      const s = setup(DRAG);
      s.down(1, 100, 100, 0);
      s.move(1, 100, 180, 40);
      s.up(1, 100, 180, 50);
      expect(log).toContain('↓Space');
    });

    it('arrastre lento hacia abajo no es caída', () => {
      const s = setup(DRAG);
      s.down(1, 100, 100, 0);
      s.move(1, 100, 180, 900);
      s.up(1, 100, 180, 1000);
      expect(log).not.toContain('↓Space');
    });

    it('pointercancel no emite tap ni caída', () => {
      const s = setup(DRAG);
      s.down(1, 100, 100, 0);
      s.cancel(1, 100, 100);
      expect(log).toEqual([]);
    });
  });

  describe('joystick', () => {
    it('mitad izquierda: apunta al dedo y suelta (null) al levantar, sin teclas de flecha', () => {
      const s = setup(JOY);
      s.down(1, LEFT_X, 300);
      s.move(1, LEFT_X, 300 - OFF);
      expect(aims.at(-1)).toBeCloseTo(-Math.PI / 2);
      s.move(1, LEFT_X + OFF, 300);
      expect(aims.at(-1)).toBeCloseTo(0);
      s.up(1, LEFT_X + OFF, 300);
      expect(aims.at(-1)).toBeNull();
      expect(log).toEqual([]);
    });

    it('dentro de la zona muerta no apunta', () => {
      const s = setup(JOY);
      s.down(1, LEFT_X, 300);
      s.move(1, LEFT_X + JOY_DEADZONE_PX, 300);
      expect(aims.every((a) => a === null)).toBe(true);
    });

    it('un solo dedo, en cualquier mitad, es el joystick y no dispara', () => {
      const s = setup(JOY);
      s.down(1, RIGHT_X, 300);
      s.move(1, RIGHT_X, 300 - OFF);
      expect(aims.at(-1)).toBeCloseTo(-Math.PI / 2);
      expect(log).toEqual([]);
    });

    it('segundo dedo en cualquier punto: dispara mientras está puesto', () => {
      const s = setup(JOY);
      s.down(1, RIGHT_X, 300);
      s.down(2, LEFT_X, 300);
      expect(log).toEqual(['↓Space']);
      s.up(2, LEFT_X, 300);
      expect(log).toEqual(['↓Space', '↑Space']);
    });

    it('al levantar el joystick, el dedo de disparo pasa a ser joystick y deja de disparar', () => {
      const s = setup(JOY);
      s.down(1, LEFT_X, 300);
      s.down(2, RIGHT_X, 300);
      s.move(2, RIGHT_X + 5, 300);
      s.up(1, LEFT_X, 300);
      expect(log).toEqual(['↓Space', '↑Space']);
      s.move(2, RIGHT_X + 5, 300 - OFF);
      expect(aims.at(-1)).toBeCloseTo(-Math.PI / 2);
    });

    it('multitáctil: joystick y disparo a la vez', () => {
      const s = setup(JOY);
      s.down(1, LEFT_X, 300);
      s.move(1, LEFT_X + OFF, 300);
      s.down(2, RIGHT_X, 300);
      expect(log).toEqual(['↓Space']);
      s.up(2, RIGHT_X, 300);
      expect(log).toEqual(['↓Space', '↑Space']);
      s.move(1, LEFT_X, 300 + OFF);
      expect(aims.at(-1)).toBeCloseTo(Math.PI / 2);
    });

    it('un segundo dedo no crea otro joystick', () => {
      const s = setup(JOY);
      s.down(1, LEFT_X, 300);
      aims.length = 0;
      s.down(2, LEFT_X + 10, 300);
      s.move(2, LEFT_X - OFF, 300);
      expect(aims).toEqual([]);
    });

    it('un toque corto sin moverse dispara un tiro (pulsa y suelta)', () => {
      const s = setup(JOY);
      s.down(1, LEFT_X, 300);
      s.up(1, LEFT_X, 300);
      expect(log).toEqual(['↓Space', '↑Space']);
    });

    it('toques repetidos disparan uno por toque', () => {
      const s = setup(JOY);
      s.down(1, LEFT_X, 300, 0);
      s.up(1, LEFT_X, 300, 50);
      s.down(1, LEFT_X, 300, 100);
      s.up(1, LEFT_X, 300, 150);
      expect(log.filter((l) => l === '↓Space')).toHaveLength(2);
    });

    it('arrastrar y soltar no dispara', () => {
      const s = setup(JOY);
      s.down(1, LEFT_X, 300);
      s.move(1, LEFT_X + OFF, 300);
      s.up(1, LEFT_X + OFF, 300);
      expect(log).toEqual([]);
    });

    it('mantener quieto más de un toque corto no dispara', () => {
      const s = setup(JOY);
      s.down(1, LEFT_X, 300, 0);
      s.up(1, LEFT_X, 300, 600);
      expect(log).toEqual([]);
    });

    it('no pinta ningún joystick visual', () => {
      const s = setup(JOY);
      s.down(1, LEFT_X, 300);
      s.fixture.detectChanges();
      expect(s.host.children).toHaveLength(0);
    });
  });

  describe('soltar todo', () => {
    function holdAll() {
      const s = setup(JOY);
      s.down(1, LEFT_X, 300);
      s.move(1, LEFT_X - OFF, 300 - OFF);
      s.down(2, RIGHT_X, 300);
      log.length = 0;
      return s;
    }
    const released = () => log.sort();
    const ALL = ['↑Space'];

    it('disabled a mitad de gesto', () => {
      holdAll().setDisabled(true);
      expect(released()).toEqual(ALL);
      expect(aims.at(-1)).toBeNull();
    });

    it('blur de la ventana', () => {
      holdAll();
      window.dispatchEvent(new Event('blur'));
      expect(released()).toEqual(ALL);
    });

    it('visibilitychange', () => {
      holdAll();
      document.dispatchEvent(new Event('visibilitychange'));
      expect(released()).toEqual(ALL);
    });

    it('pointercancel del joystick', () => {
      const s = holdAll();
      s.cancel(1, LEFT_X, 300);
      expect(released()).toEqual(['↑Space']); // el dedo de disparo pasa a joystick
      expect(aims.at(-1)).toBeNull();
    });

    it('al destruirse', () => {
      const s = holdAll();
      s.fixture.destroy();
      expect(released()).toEqual(ALL);
    });
  });

  it('disabled: no emite nada y deja pasar los clics (clase is-disabled)', () => {
    const s = setup(JOY, true);
    s.down(1, RIGHT_X, 300);
    s.down(2, LEFT_X, 300);
    s.move(2, LEFT_X + OFF, 300);
    expect(log).toEqual([]);
    expect(s.host.classList.contains('is-disabled')).toBe(true);
  });

  describe('pointer', () => {
    function forwarding(disabled = false) {
      const s = setup({ scheme: 'pointer' }, disabled);
      const forwarded: string[] = [];
      s.fixture.componentInstance.canvasPointer.subscribe((e) =>
        forwarded.push(`${e.type}:${e.clientX}`),
      );
      return { ...s, forwarded };
    }

    it('reenvía pointerdown y pointermove al canvas, sin teclas', () => {
      const s = forwarding();
      s.down(1, 100, 100);
      s.move(1, 200, 100);
      s.up(1, 200, 100);
      expect(s.forwarded).toEqual(['pointerdown:100', 'pointermove:200']);
      expect(log).toEqual([]);
    });

    it('disabled: no reenvía', () => {
      const s = forwarding(true);
      s.down(1, 100, 100);
      s.move(1, 200, 100);
      expect(s.forwarded).toEqual([]);
    });
  });

  it('los esquemas de teclas no reenvían al canvas', () => {
    const s = setup(SWIPE);
    const forwarded: PointerEvent[] = [];
    s.fixture.componentInstance.canvasPointer.subscribe((e) => forwarded.push(e));
    s.down(1, 100, 100);
    s.move(1, 200, 100);
    expect(forwarded).toEqual([]);
  });
});
