/** API pública de las utilidades del reproductor. */
export {
  DRAG_STEP_PX,
  FLICK_MIN_VELOCITY,
  JOY_DEADZONE_PX,
  JOY_RADIUS_PX,
  SWIPE_MIN_PX,
  TAP_MAX_MS,
  TAP_MAX_PX,
  classifySwipe,
  dragSteps,
  isFlick,
  isTap,
  joystickAim,
} from './gestures';
export { HeldKeys, emitAim, emitKey } from './virtual-keys';
