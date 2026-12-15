import {
  DRAG_STEP_PX,
  FLICK_MIN_VELOCITY,
  JOY_DEADZONE_PX,
  SWIPE_MIN_PX,
  TAP_MAX_MS,
  TAP_MAX_PX,
  classifySwipe,
  dragSteps,
  isFlick,
  isTap,
  joystickKeys,
} from './gestures';

describe('gestures', () => {
  describe('classifySwipe', () => {
    it('clasifica las 4 direcciones por eje dominante', () => {
      expect(classifySwipe(-40, 5)).toBe('left');
      expect(classifySwipe(40, -5)).toBe('right');
      expect(classifySwipe(5, -40)).toBe('up');
      expect(classifySwipe(-5, 40)).toBe('down');
    });

    it('bajo el umbral no es swipe; en el umbral sí', () => {
      expect(classifySwipe(SWIPE_MIN_PX - 1, 0)).toBeNull();
      expect(classifySwipe(SWIPE_MIN_PX, 0)).toBe('right');
      expect(classifySwipe(0, -(SWIPE_MIN_PX - 1))).toBeNull();
      expect(classifySwipe(0, -SWIPE_MIN_PX)).toBe('up');
    });

    it('diagonal exacta → eje horizontal', () => {
      expect(classifySwipe(30, 30)).toBe('right');
      expect(classifySwipe(-30, -30)).toBe('left');
    });

    it('sin movimiento → null', () => {
      expect(classifySwipe(0, 0)).toBeNull();
    });
  });

  describe('isTap', () => {
    it('toque corto y quieto es tap', () => {
      expect(isTap(0, 0, 100)).toBe(true);
    });

    it('límites: justo en el umbral es tap, justo encima no', () => {
      expect(isTap(TAP_MAX_PX, 0, TAP_MAX_MS)).toBe(true);
      expect(isTap(TAP_MAX_PX + 1, 0, 100)).toBe(false);
      expect(isTap(0, 0, TAP_MAX_MS + 1)).toBe(false);
    });

    it('usa la distancia euclídea', () => {
      expect(isTap(8, 8, 100)).toBe(false); // ≈11.3 px
      expect(isTap(7, 7, 100)).toBe(true); // ≈9.9 px
    });
  });

  describe('isFlick', () => {
    it('swipe rápido hacia abajo es flick', () => {
      expect(isFlick(80, 50)).toBe(true);
    });

    it('lento, corto, hacia arriba o sin duración no es flick', () => {
      expect(isFlick(80, 500)).toBe(false);
      expect(isFlick(SWIPE_MIN_PX - 1, 1)).toBe(false);
      expect(isFlick(-80, 50)).toBe(false);
      expect(isFlick(80, 0)).toBe(false);
    });

    it('límite de velocidad', () => {
      const ms = 100;
      expect(isFlick(FLICK_MIN_VELOCITY * ms, ms)).toBe(true);
      expect(isFlick(FLICK_MIN_VELOCITY * ms - 1, ms)).toBe(false);
    });
  });

  describe('dragSteps', () => {
    it('cuenta pasos enteros y devuelve el resto', () => {
      expect(dragSteps(DRAG_STEP_PX * 2 + 5)).toEqual({ steps: 2, remainder: 5 });
    });

    it('bajo un paso → 0 pasos y todo queda de resto', () => {
      expect(dragSteps(DRAG_STEP_PX - 1)).toEqual({ steps: 0, remainder: DRAG_STEP_PX - 1 });
    });

    it('exactamente un paso', () => {
      expect(dragSteps(DRAG_STEP_PX)).toEqual({ steps: 1, remainder: 0 });
    });

    it('negativo: pasos con signo y resto con signo', () => {
      expect(dragSteps(-(DRAG_STEP_PX * 2 + 5))).toEqual({ steps: -2, remainder: -5 });
    });
  });

  describe('joystickKeys', () => {
    const off = JOY_DEADZONE_PX + 1;

    it('dentro de la zona muerta no hay teclas (incluido el borde)', () => {
      expect(joystickKeys(0, 0)).toEqual({ left: false, right: false, up: false });
      expect(joystickKeys(JOY_DEADZONE_PX, -JOY_DEADZONE_PX)).toEqual({
        left: false,
        right: false,
        up: false,
      });
    });

    it('izquierda, derecha y arriba', () => {
      expect(joystickKeys(-off, 0)).toEqual({ left: true, right: false, up: false });
      expect(joystickKeys(off, 0)).toEqual({ left: false, right: true, up: false });
      expect(joystickKeys(0, -off)).toEqual({ left: false, right: false, up: true });
    });

    it('combinaciones: girar y empuje a la vez', () => {
      expect(joystickKeys(-off, -off)).toEqual({ left: true, right: false, up: true });
      expect(joystickKeys(off, -off)).toEqual({ left: false, right: true, up: true });
    });

    it('hacia abajo no activa nada', () => {
      expect(joystickKeys(0, off)).toEqual({ left: false, right: false, up: false });
    });
  });
});
