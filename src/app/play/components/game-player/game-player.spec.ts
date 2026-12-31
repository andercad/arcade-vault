import { Component, computed, input, output, signal, type WritableSignal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import {
  GuardsCheckEnd,
  NavigationStart,
  provideRouter,
  Router,
  type RouterStateSnapshot,
} from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import type { GameSnapshot } from '@/lib/game-engine';
import type { GameDefinition } from '@/lib/game-registry';
import type { Game } from '@/lib/games';
import type { LastUser, SessionUser } from '@shared/models';
import {
  InstallService,
  NetworkStatusService,
  ScoreQueueStore,
  ScoresService,
  SessionService,
} from '@shared/services';
import { CoarsePointerService, FullscreenService, PlayNavigation, ZoomLock } from '@play/services';
import { GameCanvasComponent } from '../game-canvas/game-canvas';
import { GamePlayerComponent } from './game-player';

const calls: string[] = [];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const submitScore = vi.fn<(id: string, score: number, clientId: string) => Observable<void>>();
const enqueue = vi.fn<(entry: object) => Promise<boolean>>();
const network = { online: signal(true) };
const user = signal<SessionUser | null>(null);
const offlineUser = signal<LastUser | null>(null);
const session = {
  user,
  offlineUser,
  knownUser: computed(() => user() ?? offlineUser()),
  loading: signal(false),
};
const coarse = signal(false);
const markPlayed = vi.fn();
const leave = vi.fn();
const unlockZoom = vi.fn();
const lockZoom = vi.fn(() => unlockZoom);
const stopKeepOn = vi.fn();
const fullscreen = {
  supported: signal(true),
  active: signal(false),
  enter: vi.fn<(el: HTMLElement, orientation: string) => Promise<void>>(async () => undefined),
  exit: vi.fn(async () => undefined),
  stopKeepOn,
  keepOn: vi.fn<(el: HTMLElement, orientation: string) => () => void>(() => stopKeepOn),
};
const USER: SessionUser = { id: 'u1', name: 'ANDER', avatarUrl: null, hasPassword: true };

/** Canvas falso: jsdom no tiene canvas 2D, y aquí solo importa la API del reproductor. */
@Component({ selector: 'app-game-canvas', template: '' })
class GameCanvasStub {
  readonly definition = input.required<GameDefinition>();
  readonly stateChange = output<GameSnapshot>();
  readonly gameOver = output<number>();
  pause() {
    calls.push('pause');
  }
  resume() {
    calls.push('resume');
  }
  restart() {
    calls.push('restart');
  }
  end() {
    calls.push('end');
  }
  setOption(key: string, value: string) {
    calls.push(`setOption:${key}=${value}`);
  }
  forwardPointer(e: PointerEvent) {
    calls.push(`forward:${e.type}`);
  }
}

const game = (id: string): Game => ({ id, title: id.toUpperCase() }) as Game;

describe('GamePlayerComponent', () => {
  beforeEach(() => {
    localStorage.clear();
    coarse.set(false);
    fullscreen.supported.set(true);
    fullscreen.active.set(false);
    fullscreen.enter.mockClear();
    fullscreen.exit.mockClear();
    fullscreen.keepOn.mockClear();
    fullscreen.stopKeepOn.mockClear();
    // jsdom no implementa el <dialog> modal: se simula open y el evento close.
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
    calls.length = 0;
    markPlayed.mockReset();
    leave.mockReset();
    lockZoom.mockClear();
    unlockZoom.mockClear();
    enqueue.mockReset().mockResolvedValue(true);
    submitScore.mockReset().mockReturnValue(of(undefined));
    session.user.set(null);
    session.offlineUser.set(null);
    session.loading.set(false);
    network.online.set(true);
    TestBed.overrideComponent(GamePlayerComponent, {
      remove: { imports: [GameCanvasComponent] },
      add: { imports: [GameCanvasStub] },
    });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: SessionService, useValue: session },
        { provide: ScoresService, useValue: { submitScore } },
        { provide: ScoreQueueStore, useValue: { add: enqueue } },
        { provide: NetworkStatusService, useValue: network },
        { provide: InstallService, useValue: { markPlayed } },
        { provide: CoarsePointerService, useValue: { coarse } },
        { provide: FullscreenService, useValue: fullscreen },
        { provide: PlayNavigation, useValue: { leave } },
        { provide: ZoomLock, useValue: { lock: lockZoom } },
      ],
    });
  });

  /** `waiting`: deja la espera de «toca para empezar» (táctil); por defecto se salta. */
  function setup(id = 'tetris', waiting = false) {
    const fixture = TestBed.createComponent(GamePlayerComponent);
    fixture.componentRef.setInput('game', game(id));
    if (!waiting)
      (fixture.componentInstance as unknown as { waiting: WritableSignal<boolean> }).waiting.set(
        false,
      );
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const canvas = fixture.debugElement.query((d) => d.name === 'app-game-canvas')
      .componentInstance as GameCanvasStub;
    const emit = (s: Partial<GameSnapshot>) => {
      canvas.stateChange.emit({ score: 0, status: 'playing', hud: [], ...s });
      fixture.detectChanges();
    };
    const finish = (score: number) => {
      canvas.gameOver.emit(score);
      fixture.detectChanges();
    };
    const click = (text: string) => {
      const btn = [...el.querySelectorAll<HTMLElement>('button, a')].find((b) =>
        b.textContent?.trim().includes(text),
      )!;
      btn.click();
      fixture.detectChanges();
      return btn;
    };
    return { fixture, el, emit, finish, click };
  }

  it('HUD: jugador INVITADO, puntuación y campos del adaptador', () => {
    const { el, emit } = setup();
    expect(el.querySelector('.hud-stat .v')?.textContent).toBe('INVITADO');
    emit({
      score: 12345,
      hud: [{ key: 'lines', label: 'Líneas', value: '07' }],
    });
    const stats = [...el.querySelectorAll('.hud-stat')];
    expect(stats[1].querySelector('.v')?.textContent).toBe((12345).toLocaleString('es-ES'));
    expect(stats[2].classList.contains('lines')).toBe(true);
    expect(stats[2].querySelector('.l')?.textContent).toBe('Líneas');
    expect(stats[2].querySelector('.v')?.textContent).toBe('07');
  });

  it('marco CRT; los juegos verticales usan crt-portrait', () => {
    expect(setup('tetris').el.querySelector('.crt')!.classList.contains('crt-portrait')).toBe(true);
    expect(setup('asteroids').el.querySelector('.crt')!.classList.contains('crt-portrait')).toBe(
      false,
    );
  });

  it('pausa: el botón alterna pause/resume y el rótulo; overlay solo en pausa', () => {
    const { el, emit, click } = setup();
    expect(el.querySelector('.pause-overlay')).toBeNull();
    click('PAUSA');
    expect(calls).toEqual(['pause']);
    emit({ status: 'paused' });
    expect(el.querySelector('.pause-overlay')?.textContent).toContain('EN PAUSA');
    expect(el.textContent).toContain('REANUDAR');
    click('REANUDAR');
    expect(calls).toEqual(['pause', 'resume']);
    emit({ status: 'playing' });
    expect(el.querySelector('.pause-overlay')).toBeNull();
  });

  it('la pausa no ofrece REINICIAR en ningún juego y solo lleva opciones live', () => {
    for (const id of ['asteroids', 'tetris', 'arkanoid', 'snake', 'frogger']) {
      const { el, emit } = setup(id);
      emit({ status: 'paused' });
      expect(el.querySelector('.pause-menu'), id).not.toBeNull();
      expect(el.textContent, id).not.toContain('REINICIAR');
    }
  });

  it('fin de partida: modal de invitado con enlaces y puntuación final', () => {
    const { el, emit, finish } = setup('snake');
    expect(el.querySelector('.modal-bd')).toBeNull();
    emit({ score: 900 });
    finish(900);
    const modal = el.querySelector('.modal')!;
    expect(modal.querySelector('.final')?.textContent).toBe('900');
    expect(modal.textContent).toContain('INICIA SESIÓN PARA GUARDAR TU PUNTUACIÓN');
    expect(modal.textContent).not.toContain('GUARDAR PUNTUACIÓN_');
    const hrefs = [...modal.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/login', '/salon-de-la-fama?juego=snake', '/juegos']);
  });

  it('JUGAR DE NUEVO reinicia el motor y cierra el modal', () => {
    const { el, finish, click } = setup();
    finish(500);
    click('JUGAR DE NUEVO');
    expect(calls).toContain('restart');
    expect(el.querySelector('.modal-bd')).toBeNull();
  });

  describe('capa de gestos táctiles', () => {
    const surface = (el: HTMLElement) => el.querySelector('app-touch-surface');

    it('en escritorio no se pinta la capa táctil', () => {
      const { el } = setup('snake');
      expect(surface(el)).toBeNull();
    });

    it('con puntero táctil se pinta dentro de .crt-screen, desactivada solo en pausa y al terminar', () => {
      coarse.set(true);
      const { el, emit, finish } = setup('snake');
      const layer = () => surface(el)!;
      expect(layer().closest('.crt-screen')).toBeTruthy();
      expect(layer().classList.contains('is-disabled')).toBe(false);
      emit({ status: 'paused' });
      expect(layer().classList.contains('is-disabled')).toBe(true);
      emit({ status: 'playing' });
      expect(layer().classList.contains('is-disabled')).toBe(false);
      finish(1);
      expect(layer().classList.contains('is-disabled')).toBe(true);
    });

    it('esquema pointer (Arkanoid): la capa reenvía los eventos al canvas, salvo en pausa', () => {
      coarse.set(true);
      const { el, emit } = setup('arkanoid');
      const touch = () => surface(el)!.dispatchEvent(new PointerEvent('pointerdown'));
      calls.length = 0;
      touch();
      expect(calls).toEqual(['forward:pointerdown']);
      emit({ status: 'paused' });
      calls.length = 0;
      touch();
      expect(calls).toEqual([]);
    });
  });

  describe('ayuda de controles', () => {
    const dialog = (el: HTMLElement) => el.querySelector('dialog')!;

    /** Abre la ayuda como lo hace el reproductor con la partida en marcha (el botón vive en la pausa). */
    const openWhilePlaying = (fixture: { componentInstance: unknown }) =>
      (fixture.componentInstance as { openControls: () => void }).openControls();

    it('CONTROLES (en el menú de pausa) abre el diálogo del juego', () => {
      const { el, emit, click } = setup('snake');
      expect(dialog(el).hasAttribute('open')).toBe(false);
      emit({ status: 'paused' });
      click('CONTROLES');
      expect(dialog(el).hasAttribute('open')).toBe(true);
      expect(calls).toEqual([]);
      expect(dialog(el).textContent).toContain('Flechas / WASD');
    });

    it('con la partida en marcha abre la ayuda y la pausa; al cerrar reanuda', () => {
      const { fixture, el } = setup();
      openWhilePlaying(fixture);
      expect(dialog(el).hasAttribute('open')).toBe(true);
      expect(calls).toEqual(['pause']);
      dialog(el).close();
      expect(calls).toEqual(['pause', 'resume']);
    });

    it('no reanuda si la partida ya estaba pausada', () => {
      const { el, emit, click } = setup();
      emit({ status: 'paused' });
      click('CONTROLES');
      dialog(el).close();
      expect(calls).toEqual([]);
    });

    it('con la partida terminada no pausa ni reanuda', () => {
      const { fixture, el, finish } = setup();
      finish(1);
      openWhilePlaying(fixture);
      expect(dialog(el).hasAttribute('open')).toBe(true);
      dialog(el).close();
      expect(calls).toEqual([]);
    });

    it('cerrar dos veces no reanuda dos veces', () => {
      const { fixture, el } = setup();
      openWhilePlaying(fixture);
      dialog(el).close();
      openWhilePlaying(fixture);
      dialog(el).close();
      expect(calls).toEqual(['pause', 'resume', 'pause', 'resume']);
    });

    it('en táctil se abre sola la primera vez y marca el juego como visto', () => {
      coarse.set(true);
      const { el } = setup('snake');
      expect(dialog(el).hasAttribute('open')).toBe(true);
      expect(calls).toEqual(['pause']);
      expect(localStorage.getItem('av:controls-seen:snake')).toBe('1');
    });

    it('no vuelve a abrirse sola tras recargar ni en otro juego ya visto', () => {
      coarse.set(true);
      localStorage.setItem('av:controls-seen:snake', '1');
      const { el } = setup('snake');
      expect(dialog(el).hasAttribute('open')).toBe(false);
      expect(calls).toEqual([]);
      expect(localStorage.getItem('av:controls-seen:tetris')).toBeNull();
    });

    it('en escritorio no se abre sola', () => {
      const { el } = setup('snake');
      expect(dialog(el).hasAttribute('open')).toBe(false);
      expect(localStorage.getItem('av:controls-seen:snake')).toBeNull();
    });

    it('un localStorage que lanza no rompe la apertura automática', () => {
      coarse.set(true);
      const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('denied');
      });
      const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('denied');
      });
      const { el } = setup('snake');
      expect(dialog(el).hasAttribute('open')).toBe(true);
      get.mockRestore();
      set.mockRestore();
    });
  });

  it('al cambiar de juego el estado queda limpio (snapshot, fin y opciones)', () => {
    const { fixture, el, emit, finish } = setup('tetris');
    emit({ score: 500, status: 'paused' });
    finish(500);
    fixture.componentRef.setInput('game', game('snake'));
    fixture.detectChanges();
    expect(el.querySelector('.modal-bd')).toBeNull();
    expect(el.querySelector('.pause-overlay')).toBeNull();
    expect(el.querySelectorAll('.hud-stat .v')[1].textContent).toBe('0');
  });

  describe('sesión y guardado', () => {
    it('HUD: nombre del usuario, — mientras carga e INVITADO sin sesión', () => {
      session.user.set(USER);
      expect(setup().el.querySelector('.hud-stat .v')?.textContent).toBe('ANDER');
      session.loading.set(true);
      expect(setup().el.querySelector('.hud-stat .v')?.textContent).toBe('—');
    });

    it('con sesión guarda una vez al terminar y muestra GUARDADA', () => {
      session.user.set(USER);
      const { el, emit, finish } = setup('snake');
      emit({ score: 900 });
      finish(900);
      expect(submitScore).toHaveBeenCalledTimes(1);
      expect(submitScore).toHaveBeenCalledWith('snake', 900, expect.stringMatching(UUID));
      const modal = el.querySelector('.modal')!;
      expect(modal.textContent).toContain('PUNTUACIÓN GUARDADA');
      expect(modal.textContent).not.toContain('INICIA SESIÓN');
      expect(modal.querySelector('[role="status"]')).toBeTruthy();
    });

    it('mientras guarda muestra GUARDANDO…', () => {
      session.user.set(USER);
      const pending = new Subject<void>();
      submitScore.mockReturnValue(pending);
      const { el, fixture, finish } = setup();
      finish(500);
      expect(el.querySelector('.modal')!.textContent).toContain('GUARDANDO');
      pending.next();
      pending.complete();
      fixture.detectChanges();
      expect(el.querySelector('.modal')!.textContent).toContain('PUNTUACIÓN GUARDADA');
    });

    it('error: avisa con role=alert y el reintento vuelve a guardar la misma puntuación', () => {
      session.user.set(USER);
      submitScore.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
      const { el, finish, click } = setup('snake');
      finish(42);
      expect(el.querySelector('[role="alert"]')?.textContent).toContain('NO SE PUDO GUARDAR');
      click('GUARDAR PUNTUACIÓN');
      expect(submitScore).toHaveBeenCalledTimes(2);
      // el reintento es la misma partida: mismo clientId
      expect(submitScore.mock.calls[1]).toEqual(submitScore.mock.calls[0]);
      expect(el.querySelector('[role="alert"]')).toBeNull();
      expect(el.querySelector('.modal')!.textContent).toContain('PUNTUACIÓN GUARDADA');
    });

    const failWith = (status: number) =>
      submitScore.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status })));
    const postedId = () => submitScore.mock.calls[0][2];
    const queuedEntry = () => enqueue.mock.calls[0][0] as { clientId: string };
    /** Encolar es asíncrono: espera y repinta. */
    const settle = async (fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const QUEUED = 'SIN CONEXIÓN · SE GUARDARÁ AL VOLVER LA CONEXIÓN';
    const LOST = 'NO SE GUARDÓ';

    for (const status of [0, 504]) {
      it(`fallo de red (status ${status}): encola con el usuario y el mismo clientId`, async () => {
        session.user.set(USER);
        failWith(status);
        const { el, fixture, finish } = setup('snake');
        finish(42);
        await settle(fixture);
        expect(enqueue).toHaveBeenCalledTimes(1);
        expect(enqueue).toHaveBeenCalledWith({
          clientId: postedId(),
          gameId: 'snake',
          gameTitle: 'SNAKE',
          score: 42,
          ownerId: 'u1',
        });
        expect(el.querySelector('.modal [role="status"]')?.textContent).toContain(QUEUED);
        expect(el.querySelector('[role="alert"]')).toBeNull();
        expect(el.querySelector('.modal')!.textContent).not.toContain('GUARDAR PUNTUACIÓN');
      });
    }

    it('fallo de red e IndexedDB no disponible: NO SE GUARDÓ con role=alert y sin reintento', async () => {
      session.user.set(USER);
      failWith(0);
      enqueue.mockResolvedValue(false);
      const { el, fixture, finish } = setup('snake');
      finish(42);
      await settle(fixture);
      expect(el.querySelector('[role="alert"]')?.textContent).toContain(LOST);
      expect(el.querySelector('.modal button.yellow')).toBeNull();
    });

    it('salir del reproductor con el envío en curso no impide encolar si falla la red', () => {
      session.user.set(USER);
      const pending = new Subject<void>();
      submitScore.mockReturnValue(pending);
      const { fixture, finish } = setup('snake');
      finish(42);
      fixture.destroy();
      pending.error(new HttpErrorResponse({ status: 0 }));
      expect(enqueue).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'u1', score: 42 }));
    });

    it('la respuesta tardía de una partida anterior no cambia el estado de la actual', () => {
      session.user.set(USER);
      const first = new Subject<void>();
      submitScore.mockReturnValueOnce(first).mockReturnValueOnce(new Subject<void>());
      const { el, fixture, finish, click } = setup('snake');
      finish(500);
      click('JUGAR DE NUEVO');
      finish(600);
      first.next();
      fixture.detectChanges();
      expect(el.querySelector('.modal')!.textContent).toContain('GUARDANDO');
    });

    it('sin red con usuario recordado: nombre en el HUD, encola sin POST y avisa', async () => {
      session.offlineUser.set({ v: 1, id: 'u1', name: 'ANDER' });
      const { el, fixture, finish } = setup('snake');
      expect(el.querySelector('.hud-stat .v')?.textContent).toBe('ANDER');
      finish(77);
      await settle(fixture);
      expect(submitScore).not.toHaveBeenCalled();
      expect(enqueue).toHaveBeenCalledWith(
        expect.objectContaining({ clientId: expect.stringMatching(UUID), ownerId: 'u1' }),
      );
      expect(el.querySelector('.modal [role="status"]')?.textContent).toContain(QUEUED);
      expect(el.querySelector('.modal')!.textContent).not.toContain('INICIA SESIÓN');
    });

    it('usuario recordado e IndexedDB no disponible: NO SE GUARDÓ', async () => {
      network.online.set(false);
      session.offlineUser.set({ v: 1, id: 'u1', name: 'ANDER' });
      enqueue.mockResolvedValue(false);
      const { el, fixture, finish } = setup('snake');
      finish(77);
      await settle(fixture);
      expect(el.querySelector('[role="alert"]')?.textContent).toContain(`SIN CONEXIÓN · ${LOST}`);
    });

    it('invitado e IndexedDB no disponible: NO SE GUARDÓ sin prometer el guardado', async () => {
      enqueue.mockResolvedValue(false);
      const { el, fixture, finish } = setup('snake');
      finish(77);
      await settle(fixture);
      expect(queuedEntry()).toEqual(expect.objectContaining({ ownerId: null }));
      expect(el.querySelector('[role="alert"]')?.textContent).toContain(LOST);
      expect(el.querySelector('.modal')!.textContent).not.toContain('SE GUARDARÁ');
      expect(el.querySelector('.modal')!.textContent).not.toContain('SIN CONEXIÓN');
    });

    it('error con red: sigue el mensaje de reintento', () => {
      session.user.set(USER);
      submitScore.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
      const { el, finish } = setup('snake');
      finish(42);
      expect(el.querySelector('[role="alert"]')?.textContent).toContain('REINTENTA');
      expect(el.querySelector('[role="alert"]')?.textContent).not.toContain('SIN CONEXIÓN');
    });

    it('el invitado no llama al servidor y ve el aviso', () => {
      const { el, finish } = setup();
      finish(500);
      expect(submitScore).not.toHaveBeenCalled();
      expect(el.querySelector('.modal')!.textContent).toContain(
        'INICIA SESIÓN PARA GUARDAR TU PUNTUACIÓN',
      );
    });

    it('el invitado deja la puntuación pendiente y el modal lo explica', () => {
      const { el, finish } = setup('snake');
      finish(77);
      expect(enqueue).toHaveBeenCalledTimes(1);
      expect(enqueue).toHaveBeenCalledWith({
        clientId: expect.stringMatching(UUID),
        gameId: 'snake',
        gameTitle: 'SNAKE',
        score: 77,
        ownerId: null,
      });
      expect(el.querySelector('.modal')!.textContent).toContain('SE GUARDARÁ AL INICIAR SESIÓN');
    });

    it('con sesión no crea pendiente ni muestra el texto', () => {
      session.user.set(USER);
      const { el, finish } = setup('snake');
      finish(77);
      expect(enqueue).not.toHaveBeenCalled();
      expect(el.querySelector('.modal')!.textContent).not.toContain('SE GUARDARÁ AL INICIAR');
    });

    it('una segunda partida de invitado vuelve a guardar (sustituye)', () => {
      const { finish, click } = setup('snake');
      finish(500);
      click('JUGAR DE NUEVO');
      finish(600);
      expect(enqueue).toHaveBeenCalledTimes(2);
      expect(enqueue).toHaveBeenLastCalledWith(expect.objectContaining({ score: 600 }));
      const [first, second] = enqueue.mock.calls.map(
        (c) => (c[0] as { clientId: string }).clientId,
      );
      expect(second).not.toBe(first);
    });

    it('por debajo del mínimo: no guarda y avisa', () => {
      session.user.set(USER);
      const a = setup('snake');
      a.finish(29);
      expect(submitScore).not.toHaveBeenCalled();
      expect(a.el.querySelector('.modal')!.textContent).toContain('MÍNIMO 30 PUNTOS');
    });

    it('invitado bajo el mínimo: no deja pendiente', () => {
      const { el, finish } = setup('snake');
      finish(29);
      expect(enqueue).not.toHaveBeenCalled();
      expect(el.querySelector('.modal')!.textContent).not.toContain('INICIA SESIÓN');
    });

    it('JUGAR DE NUEVO y terminar otra vez guarda la nueva partida', () => {
      session.user.set(USER);
      const { finish, click } = setup('snake');
      finish(500);
      click('JUGAR DE NUEVO');
      finish(600);
      expect(submitScore).toHaveBeenCalledTimes(2);
      expect(submitScore).toHaveBeenLastCalledWith('snake', 600, expect.stringMatching(UUID));
    });
  });
  describe('pantalla completa', () => {
    const fsButton = (el: HTMLElement) =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        b.textContent?.includes('PANTALLA COMPLETA'),
      );

    it('escritorio: no hay botón de pantalla completa aunque el navegador la soporte', () => {
      const { el } = setup('asteroids');
      expect(fsButton(el)).toBeUndefined();
      expect(fullscreen.enter).not.toHaveBeenCalled();
    });

    it('táctil: no hay botón de pantalla completa y se mantiene a pantalla completa con la orientación del juego', () => {
      coarse.set(true);
      const { el, fixture } = setup('asteroids');
      expect(fsButton(el)).toBeUndefined();
      expect(fullscreen.keepOn).toHaveBeenCalledWith(el.querySelector('.av-player'), 'landscape');
      fixture.destroy();
      expect(fullscreen.stopKeepOn).toHaveBeenCalled();
    });

    it('táctil: Tetris y Arkanoid piden portrait; Snake y Frogger, landscape', () => {
      coarse.set(true);
      for (const [id, o] of [
        ['tetris', 'portrait'],
        ['arkanoid', 'portrait'],
        ['snake', 'landscape'],
        ['frogger', 'landscape'],
      ]) {
        fullscreen.keepOn.mockClear();
        setup(id);
        expect(fullscreen.keepOn.mock.calls[0][1]).toBe(o);
      }
    });

    it('táctil sin soporte: no intenta pantalla completa', () => {
      coarse.set(true);
      fullscreen.supported.set(false);
      setup('tetris');
      expect(fullscreen.keepOn).not.toHaveBeenCalled();
    });

    it('escritorio: no se mantiene a pantalla completa por su cuenta', () => {
      setup('tetris');
      expect(fullscreen.keepOn).not.toHaveBeenCalled();
    });

    it('al destruir el reproductor sale de pantalla completa', () => {
      const { fixture } = setup();
      fixture.destroy();
      expect(fullscreen.exit).toHaveBeenCalled();
    });

    const guardsEnd = (allowed: boolean, url = '/juegos') =>
      (TestBed.inject(Router).events as unknown as Subject<unknown>).next(
        new GuardsCheckEnd(1, url, url, {} as RouterStateSnapshot, allowed),
      );

    it('una navegación que se queda en el reproductor (restaurar el historial) no sale', () => {
      setup();
      guardsEnd(true, '/juegos/tetris/jugar');
      expect(fullscreen.exit).not.toHaveBeenCalled();
    });

    it('sale antes de quitar el DOM cuando los guards dejan salir', () => {
      const { fixture } = setup();
      guardsEnd(true);
      expect(fullscreen.exit).toHaveBeenCalledTimes(1);
      expect(fixture.nativeElement.querySelector('.av-player')).not.toBeNull();
    });

    it('una navegación anulada (atrás) no sale de pantalla completa', () => {
      setup();
      const events = TestBed.inject(Router).events as unknown as Subject<unknown>;
      events.next(new NavigationStart(1, '/juegos'));
      guardsEnd(false);
      expect(fullscreen.exit).not.toHaveBeenCalled();
    });

    it('exit es idempotente: la navegación y destruir lo llaman sin error', () => {
      const { fixture } = setup();
      guardsEnd(true);
      fixture.destroy();
      expect(fullscreen.exit).toHaveBeenCalledTimes(2);
    });

    it('tras destruir deja de escuchar la navegación', () => {
      const { fixture } = setup();
      fixture.destroy();
      fullscreen.exit.mockClear();
      guardsEnd(true);
      expect(fullscreen.exit).not.toHaveBeenCalled();
    });
  });

  describe('partida bloqueada (SPEC 40)', () => {
    beforeEach(() => {
      for (const id of ['tetris', 'snake']) localStorage.setItem(`av:controls-seen:${id}`, '1');
    });
    afterEach(() => vi.useRealTimers());

    interface Player {
      handleBack(): void;
    }
    const back = (fixture: { componentInstance: unknown; detectChanges(): void }) => {
      (fixture.componentInstance as Player).handleBack();
      fixture.detectChanges();
    };
    const resume = (el: HTMLElement) =>
      el.querySelector<HTMLButtonElement>('.pause-menu button')!.click();

    /** Táctil a pantalla completa y con la partida en marcha. */
    function playingFullscreen() {
      coarse.set(true);
      fullscreen.active.set(true);
      const view = setup('snake');
      calls.length = 0;
      return view;
    }
    const loseFullscreen = (fixture: { detectChanges(): void }) => {
      fullscreen.active.set(false);
      fixture.detectChanges();
    };

    it('atrás pausa la partida', () => {
      const { fixture } = setup('snake');
      back(fixture);
      expect(calls).toEqual(['pause']);
    });

    it('atrás en PREPÁRATE quita la espera y deja el menú de pausa', () => {
      const { fixture, el, emit } = setup('snake', true);
      back(fixture);
      emit({ status: 'paused' });
      expect(el.querySelector('.start-overlay')).toBeNull();
      expect(el.querySelector('.pause-menu')).not.toBeNull();
      expect(fullscreen.enter).not.toHaveBeenCalled();
    });

    it('atrás en el modal de fin no hace nada', () => {
      const { fixture, el, finish } = setup('snake');
      finish(100);
      calls.length = 0;
      back(fixture);
      expect(calls).toEqual([]);
      expect(el.querySelector('.modal')).not.toBeNull();
    });

    it('atrás con la ayuda abierta: cerrarla no reanuda', () => {
      const { fixture, el } = setup('snake');
      (fixture.componentInstance as unknown as { openControls(): void }).openControls();
      back(fixture);
      calls.length = 0;
      el.querySelector('dialog')!.close();
      expect(calls).toEqual([]);
    });

    it('perder la pantalla completa pausa; REANUDAR vuelve a entrar y luego arranca', async () => {
      const { fixture, el, emit } = playingFullscreen();
      vi.useFakeTimers();
      loseFullscreen(fixture);
      expect(calls).toEqual(['pause']);
      emit({ status: 'paused' });
      resume(el);
      expect(fullscreen.enter).toHaveBeenCalledWith(el.querySelector('.av-player'), 'landscape');
      expect(calls).toEqual(['pause']);
      await vi.advanceTimersByTimeAsync(700);
      expect(calls).toEqual(['pause', 'resume']);
    });

    it('una pausa normal reanuda sin retraso ni entrada', () => {
      const { el, emit } = playingFullscreen();
      emit({ status: 'paused' });
      resume(el);
      expect(calls).toEqual(['resume']);
      expect(fullscreen.enter).not.toHaveBeenCalled();
    });

    it('atrás mientras se recupera la pantalla completa anula la reanudación', async () => {
      const { fixture, el, emit } = playingFullscreen();
      vi.useFakeTimers();
      loseFullscreen(fixture);
      emit({ status: 'paused' });
      resume(el);
      back(fixture);
      await vi.advanceTimersByTimeAsync(700);
      expect(calls).not.toContain('resume');
    });

    it('PWA (active siempre false): no pausa', () => {
      coarse.set(true);
      const { fixture } = setup('snake');
      calls.length = 0;
      fixture.detectChanges();
      expect(calls).toEqual([]);
    });

    it('en escritorio salir de pantalla completa no pausa', () => {
      fullscreen.active.set(true);
      const { fixture } = setup('snake');
      loseFullscreen(fixture);
      expect(calls).toEqual([]);
    });

    it('SALIR delega en PlayNavigation', () => {
      const { emit, click } = setup('snake');
      emit({ status: 'paused' });
      click('SALIR');
      expect(leave).toHaveBeenCalledWith('snake');
    });

    it('bloquea el zoom mientras vive el reproductor', () => {
      const { fixture } = setup();
      expect(lockZoom).toHaveBeenCalledTimes(1);
      expect(unlockZoom).not.toHaveBeenCalled();
      fixture.destroy();
      expect(unlockZoom).toHaveBeenCalledTimes(1);
    });
  });

  describe('HUD táctil y menú en la pausa', () => {
    // La ayuda se abre sola la primera vez en táctil: aquí ya está vista.
    beforeEach(() => {
      for (const id of ['tetris', 'snake']) localStorage.setItem(`av:controls-seen:${id}`, '1');
    });
    const hudButtons = (el: HTMLElement) =>
      [...el.querySelectorAll('.hud-actions button, .hud-actions a')].map((b) =>
        b.textContent?.trim(),
      );
    const menu = (el: HTMLElement) => el.querySelector<HTMLElement>('.pause-menu');
    const menuLabels = (el: HTMLElement) =>
      [...menu(el)!.querySelectorAll('button, a, .player-option')].map((b) =>
        b.classList.contains('player-option') ? 'OPCION' : b.textContent?.trim(),
      );

    it('escritorio: el HUD solo tiene un botón PAUSA/REANUDAR y ninguna opción live', () => {
      const { el, emit } = setup('tetris');
      expect(hudButtons(el)).toEqual(['PAUSA']);
      expect(el.querySelector('.player-hud .player-option')).toBeNull();
      expect(el.querySelector('.player-hud select')).toBeNull();
      emit({ status: 'paused' });
      expect(hudButtons(el)).toEqual(['REANUDAR']);
    });

    it('táctil: el HUD solo tiene PAUSA, sin PANTALLA COMPLETA ni opciones live', () => {
      coarse.set(true);
      const { el } = setup('tetris');
      expect(hudButtons(el)).toEqual(['PAUSA']);
      expect(el.querySelector('.player-hud .player-option')).toBeNull();
    });

    it('escritorio: la pausa muestra el menú completo y la pista de teclado', () => {
      const { el, emit } = setup('tetris');
      emit({ status: 'paused' });
      expect(menuLabels(el)).toEqual(['REANUDAR', 'OPCION', 'CONTROLES', 'FIN', 'SALIR']);
      expect(el.querySelector('.pause-overlay .pause-hint')?.textContent).toContain('P O ESC');
    });

    it('táctil: la pausa no muestra la pista de teclado', () => {
      coarse.set(true);
      const { el, emit } = setup('tetris');
      emit({ status: 'paused' });
      expect(el.querySelector('.pause-overlay .pause-hint')).toBeNull();
    });

    it('escritorio: el foco va a REANUDAR al pausar', () => {
      const { fixture, el, emit } = setup('tetris');
      document.body.appendChild(el);
      emit({ status: 'paused' });
      fixture.detectChanges();
      expect(document.activeElement).toBe(menu(el)!.querySelector('button'));
      el.remove();
    });

    it('escritorio: REANUDAR, skin, FIN y SALIR del menú funcionan', () => {
      const { fixture, el, emit } = setup('snake');
      emit({ status: 'paused' });
      menu(el)!.querySelector('button')!.click();
      expect(calls).toEqual(['resume']);
      const select = menu(el)!.querySelector('select')!;
      const other = [...select.options].find((o) => o.value !== select.value)!;
      select.value = other.value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(calls).toContain(`setOption:skin=${other.value}`);
      [...menu(el)!.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'FIN')!
        .click();
      expect(calls).toContain('end');
      [...menu(el)!.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'SALIR')!
        .click();
      expect(leave).toHaveBeenCalledWith('snake');
    });

    it('escritorio: CONTROLES desde la pausa no reanuda al cerrar', () => {
      const { el, emit } = setup('tetris');
      emit({ status: 'paused' });
      [...menu(el)!.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'CONTROLES')!
        .click();
      el.querySelector('dialog')!.close();
      expect(calls).toEqual([]);
    });

    it('táctil: todos los juegos tienen el mismo menú: REANUDAR, skin, CONTROLES, FIN y SALIR', () => {
      coarse.set(true);
      for (const id of ['asteroids', 'tetris', 'arkanoid', 'snake', 'frogger']) {
        localStorage.setItem(`av:controls-seen:${id}`, '1');
        const { el, emit } = setup(id);
        emit({ status: 'paused' });
        expect(menuLabels(el), id).toEqual(['REANUDAR', 'OPCION', 'CONTROLES', 'FIN', 'SALIR']);
      }
    });

    it('táctil: Tetris no ofrece REINICIAR ni opciones restart en la pausa', () => {
      coarse.set(true);
      const { el, emit } = setup('tetris');
      emit({ status: 'paused' });
      expect(menuLabels(el)).not.toContain('REINICIAR');
      expect(menu(el)!.querySelectorAll('.player-option').length).toBe(1);
    });

    it('táctil: el foco va a REANUDAR al abrir la pausa', () => {
      coarse.set(true);
      const { fixture, el, emit } = setup('tetris');
      document.body.appendChild(el);
      emit({ status: 'paused' });
      fixture.detectChanges();
      expect(document.activeElement).toBe(menu(el)!.querySelector('button'));
      el.remove();
    });

    it('táctil: REANUDAR del menú reanuda; FIN y la opción skin funcionan', () => {
      coarse.set(true);
      const { fixture, el, emit } = setup('tetris');
      emit({ status: 'paused' });
      const buttons = menu(el)!.querySelectorAll('button');
      buttons[0].click();
      expect(calls).toEqual(['resume']);
      const select = menu(el)!.querySelector('select')!;
      const other = [...select.options].find((o) => o.value !== select.value)!;
      select.value = other.value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(calls).toContain(`setOption:skin=${other.value}`);
      [...menu(el)!.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'FIN')!
        .click();
      expect(calls).toContain('end');
    });

    it('táctil: CONTROLES desde la pausa no reanuda al cerrar', () => {
      coarse.set(true);
      localStorage.setItem('av:controls-seen:tetris', '1');
      const { el, emit } = setup('tetris');
      emit({ status: 'paused' });
      [...menu(el)!.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === 'CONTROLES')!
        .click();
      el.querySelector('dialog')!.close();
      expect(calls).toEqual([]);
    });

    it('táctil: espera un toque para empezar: pausa el motor y el toque lo reanuda', async () => {
      coarse.set(true);
      fullscreen.supported.set(false);
      const { fixture, el } = setup('snake', true);
      fixture.detectChanges();
      expect(el.querySelector('.start-overlay')).toBeTruthy();
      expect(calls).toContain('pause');
      el.querySelector<HTMLElement>('.start-overlay')!.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(el.querySelector('.start-overlay')).toBeNull();
      expect(calls).toContain('resume');
    });

    it('escritorio: también espera un clic para empezar', async () => {
      const { fixture, el } = setup('snake', true);
      expect(el.querySelector('.start-overlay')?.textContent).toContain('HAZ CLIC');
      el.querySelector<HTMLElement>('.start-overlay')!.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(el.querySelector('.start-overlay')).toBeNull();
      expect(calls).toContain('resume');
      expect(fullscreen.enter).not.toHaveBeenCalled();
    });
  });

  describe('partida terminada para el aviso de instalar (SPEC 39)', () => {
    it.each([900, 0])('al terminar con %i puntos llama a markPlayed', (score) => {
      const { finish } = setup('snake');
      finish(score);
      expect(markPlayed).toHaveBeenCalledOnce();
    });

    it('salir sin terminar no la cuenta', () => {
      const { fixture } = setup('snake');
      fixture.destroy();
      expect(markPlayed).not.toHaveBeenCalled();
    });
  });
});
