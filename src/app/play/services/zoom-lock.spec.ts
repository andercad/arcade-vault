import { TestBed } from '@angular/core/testing';
import { ZoomLock } from './zoom-lock';

describe('ZoomLock', () => {
  const ORIGINAL = 'width=device-width, initial-scale=1';
  let meta: HTMLMetaElement;

  beforeEach(() => {
    meta = document.createElement('meta');
    meta.name = 'viewport';
    meta.content = ORIGINAL;
    document.head.prepend(meta);
  });
  afterEach(() => meta.remove());

  const pinch = () => {
    const event = new Event('gesturestart', { cancelable: true });
    document.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('bloquea el viewport y el pellizco de iOS', () => {
    const unlock = TestBed.inject(ZoomLock).lock();
    expect(meta.content).toBe(`${ORIGINAL}, maximum-scale=1, user-scalable=no`);
    expect(pinch()).toBe(true);
    unlock();
  });

  it('deshacer restaura el viewport original y deja pasar el gesto', () => {
    TestBed.inject(ZoomLock).lock()();
    expect(meta.content).toBe(ORIGINAL);
    expect(pinch()).toBe(false);
  });

  it('sin meta viewport no falla', () => {
    meta.remove();
    expect(() => TestBed.inject(ZoomLock).lock()()).not.toThrow();
  });
});
