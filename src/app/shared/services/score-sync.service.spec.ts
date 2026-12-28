import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { QueuedScore, SessionUser } from '@shared/models';
import { NetworkStatusService } from './network-status.service';
import { ScoreQueueStore } from './score-queue.store';
import { ScoreSyncService } from './score-sync.service';
import { SessionService } from './session.service';

const USER: SessionUser = { id: 'u1', name: 'ANDER', avatarUrl: null, hasPassword: true };

const entry = (clientId: string, ownerId: string | null = 'u1', gameId = 'snake'): QueuedScore => ({
  v: 1,
  clientId,
  gameId,
  gameTitle: gameId.toUpperCase(),
  score: 120,
  endedAt: '2026-06-15T12:00:00.000Z',
  ownerId,
});

const tick = () => new Promise((resolve) => setTimeout(resolve));

function setup(entries: QueuedScore[], platform: 'browser' | 'server' = 'browser') {
  const user = signal<SessionUser | null>(null);
  const loading = signal(false);
  const online = signal(true);
  const refresh = vi.fn(async () => undefined);
  const whenLoaded = vi.fn(async () => undefined);
  const router = { url: '/', navigateByUrl: vi.fn().mockResolvedValue(true) };
  let rows = [...entries];
  const queue = {
    list: vi.fn(async () => [...rows]),
    remove: vi.fn(async (id: string) => {
      rows = rows.filter((e) => e.clientId !== id);
    }),
  };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: PLATFORM_ID, useValue: platform },
      { provide: SessionService, useValue: { user, loading, refresh, whenLoaded } },
      { provide: NetworkStatusService, useValue: { online } },
      { provide: ScoreQueueStore, useValue: queue },
      { provide: Router, useValue: router },
    ],
  });
  const service = TestBed.inject(ScoreSyncService);
  const http = TestBed.inject(HttpTestingController);
  TestBed.runInInjectionContext(() => service.watch());

  /** Deja correr effects y promesas. */
  const settle = async () => {
    TestBed.tick();
    await tick();
  };
  const login = async (value: SessionUser = USER) => {
    user.set(value);
    await settle();
  };
  const answer = async (status = 201) => {
    const req = http.expectOne('/api/scores');
    req.flush({}, { status, statusText: 'x' });
    await tick();
    return req.request.body as { clientId: string };
  };
  const left = () => rows.map((e) => e.clientId);
  return {
    user,
    loading,
    online,
    refresh,
    whenLoaded,
    router,
    queue,
    service,
    http,
    ...{ settle, login, answer, left },
  };
}

describe('ScoreSyncService', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('sin sesión no envía', async () => {
    const { settle, http } = setup([entry('a', null)]);
    await settle();
    http.expectNone('/api/scores');
  });

  it('con la sesión cargando no envía', async () => {
    const { loading, login, http } = setup([entry('a')]);
    loading.set(true);
    await login();
    http.expectNone('/api/scores');
  });

  it('sin red no envía', async () => {
    const { online, settle, login, http } = setup([entry('a')]);
    online.set(false);
    await settle();
    await login();
    http.expectNone('/api/scores');
  });

  it('cola vacía: sin resultado ni navegación', async () => {
    const { login, service, router } = setup([]);
    await login();
    expect(service.result()).toBeNull();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('envía en serie solo las propias y la del invitado, con su clientId; 201 borra', async () => {
    const { login, answer, left, service, http } = setup([
      entry('a'),
      entry('b', 'otro'),
      entry('c', null),
    ]);
    await login();
    const first = http.expectOne('/api/scores');
    expect(first.request.body).toEqual({ gameId: 'snake', score: 120, clientId: 'a' });
    first.flush({}, { status: 201, statusText: 'Created' });
    await tick();
    expect((await answer()).clientId).toBe('c');
    expect(left()).toEqual(['b']);
    expect(service.result()?.saved.map((e) => e.clientId)).toEqual(['a', 'c']);
    expect(service.result()).toMatchObject({ failed: [], retryable: false });
  });

  it('otro cambio de sesión en vuelo no duplica el envío', async () => {
    const { login, answer, http } = setup([entry('a')]);
    await login();
    await login({ ...USER });
    await answer();
    http.expectNone('/api/scores');
  });

  it('navega al Salón si canjeó la del invitado', async () => {
    const { login, answer, router } = setup([entry('a'), entry('b', null, 'tetris')]);
    await login();
    await answer();
    await answer();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/salon-de-la-fama?juego=tetris');
  });

  it('sin entradas de invitado no navega', async () => {
    const { login, answer, router } = setup([entry('a')]);
    await login();
    await answer();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('en el reproductor no navega', async () => {
    const { login, answer, router } = setup([entry('a', null)]);
    router.url = '/juegos/snake/jugar';
    await login();
    await answer();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it.each([400, 404])('%i borra la entrada, sin reintento, y sigue la serie', async (status) => {
    const { login, answer, left, service } = setup([entry('a'), entry('b')]);
    await login();
    await answer(status);
    await answer();
    expect(left()).toEqual([]);
    expect(service.result()).toMatchObject({ retryable: false });
    expect(service.result()?.failed.map((e) => e.clientId)).toEqual(['a']);
    expect(service.result()?.saved.map((e) => e.clientId)).toEqual(['b']);
  });

  it.each([401, 500])('%i conserva, admite reintento y detiene la serie', async (status) => {
    const { login, answer, left, service, http } = setup([entry('a'), entry('b')]);
    await login();
    await answer(status);
    http.expectNone('/api/scores');
    expect(left()).toEqual(['a', 'b']);
    expect(service.result()).toMatchObject({ saved: [], retryable: true });
  });

  it('error de red conserva y admite reintento', async () => {
    const { login, left, service, http } = setup([entry('a')]);
    await login();
    http.expectOne('/api/scores').error(new ProgressEvent('error'));
    await tick();
    expect(left()).toEqual(['a']);
    expect(service.result()?.retryable).toBe(true);
  });

  it('retry limpia y reenvía; dismiss oculta', async () => {
    const { login, answer, left, service } = setup([entry('a')]);
    await login();
    await answer(500);
    service.retry();
    expect(service.result()).toBeNull();
    await tick();
    await answer();
    expect(left()).toEqual([]);
    expect(service.result()?.saved).toHaveLength(1);
    service.dismiss();
    expect(service.result()).toBeNull();
  });

  it('al volver la red relee la sesión y después envía', async () => {
    const { online, settle, login, answer, refresh } = setup([entry('a')]);
    online.set(false);
    await settle();
    await login();
    online.set(true);
    await settle();
    expect(refresh).toHaveBeenCalledTimes(1);
    await answer();
  });

  it('al volver la red con la sesión ya releyéndose espera a esa lectura', async () => {
    const { online, loading, settle, refresh, whenLoaded } = setup([]);
    online.set(false);
    await settle();
    loading.set(true);
    online.set(true);
    await settle();
    expect(whenLoaded).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('si cambia el usuario en vuelo, no envía el resto como él y vacía la del nuevo', async () => {
    const { login, answer, left, http } = setup([entry('a'), entry('b'), entry('c', 'u2')]);
    await login();
    await login({ ...USER, id: 'u2' });
    await answer();
    expect((await answer()).clientId).toBe('c');
    http.expectNone('/api/scores');
    expect(left()).toEqual(['b']);
  });

  it('en servidor no hace nada', async () => {
    const { login, queue, http } = setup([entry('a')], 'server');
    await login();
    expect(queue.list).not.toHaveBeenCalled();
    http.expectNone('/api/scores');
  });
});
