import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { SessionUser } from '@shared/models/session';
import { PendingScoreService } from './pending-score.service';
import { PendingScoreStore } from './pending-score.store';
import { SessionService } from './session.service';

const USER: SessionUser = { id: 'u1', name: 'ANDER', avatarUrl: null, hasPassword: true };
const ENTRY = { gameId: 'snake', gameTitle: 'Snake', score: 120 };

function setup(platform: 'browser' | 'server' = 'browser') {
  const user = signal<SessionUser | null>(null);
  const loading = signal(true);
  const navigateByUrl = vi.fn().mockResolvedValue(true);
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: PLATFORM_ID, useValue: platform },
      { provide: SessionService, useValue: { user, loading } },
      { provide: Router, useValue: { navigateByUrl } },
    ],
  });
  const store = TestBed.inject(PendingScoreStore);
  const service = TestBed.inject(PendingScoreService);
  const http = TestBed.inject(HttpTestingController);
  TestBed.runInInjectionContext(() => service.watch());
  return { user, loading, navigateByUrl, store, service, http };
}

describe('PendingScoreService', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('sin sesión no envía', () => {
    const { store, loading, http } = setup();
    store.save(ENTRY);
    loading.set(false);
    TestBed.tick();
    http.expectNone('/api/scores');
  });

  it('con la sesión cargando no envía', () => {
    const { store, user, http } = setup();
    store.save(ENTRY);
    user.set(USER);
    TestBed.tick();
    http.expectNone('/api/scores');
  });

  it('sesión sin pendiente no envía', () => {
    const { user, loading, http } = setup();
    loading.set(false);
    user.set(USER);
    TestBed.tick();
    http.expectNone('/api/scores');
  });

  it('sesión + pendiente: un solo POST; 201 borra, avisa y navega', () => {
    const { store, user, loading, service, navigateByUrl, http } = setup();
    store.save(ENTRY);
    loading.set(false);
    user.set(USER);
    TestBed.tick();
    const req = http.expectOne('/api/scores');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ gameId: 'snake', score: 120 });
    // otro cambio de sesión mientras está en vuelo no duplica el envío
    user.set({ ...USER });
    TestBed.tick();
    http.expectNone('/api/scores');
    req.flush({}, { status: 201, statusText: 'Created' });
    expect(store.read()).toBeNull();
    expect(service.result()).toEqual({
      gameId: 'snake',
      gameTitle: 'Snake',
      score: 120,
      status: 'saved',
    });
    expect(navigateByUrl).toHaveBeenCalledWith('/salon-de-la-fama?juego=snake');
  });

  it.each([400, 404])('%i descarta la pendiente y el error no admite reintento', (status) => {
    const { store, user, loading, service, navigateByUrl, http } = setup();
    store.save(ENTRY);
    loading.set(false);
    user.set(USER);
    TestBed.tick();
    http.expectOne('/api/scores').flush({}, { status, statusText: 'Error' });
    expect(store.read()).toBeNull();
    expect(service.result()).toMatchObject({ status: 'error', retryable: false });
    expect(navigateByUrl).toHaveBeenCalledWith('/salon-de-la-fama?juego=snake');
  });

  it.each([401, 500])('%i conserva la pendiente y el error admite reintento', (status) => {
    const { store, user, loading, service, navigateByUrl, http } = setup();
    store.save(ENTRY);
    loading.set(false);
    user.set(USER);
    TestBed.tick();
    http.expectOne('/api/scores').flush({}, { status, statusText: 'Error' });
    expect(store.read()).not.toBeNull();
    expect(service.result()).toMatchObject({ status: 'error', retryable: true });
    expect(navigateByUrl).toHaveBeenCalledWith('/salon-de-la-fama?juego=snake');
  });

  it('error de red conserva la pendiente con reintento', () => {
    const { store, user, loading, service, http } = setup();
    store.save(ENTRY);
    loading.set(false);
    user.set(USER);
    TestBed.tick();
    http.expectOne('/api/scores').error(new ProgressEvent('error'));
    expect(store.read()).not.toBeNull();
    expect(service.result()).toMatchObject({ status: 'error', retryable: true });
  });

  it('retry reenvía y, si sale bien, queda guardada', () => {
    const { store, user, loading, service, http } = setup();
    store.save(ENTRY);
    loading.set(false);
    user.set(USER);
    TestBed.tick();
    http.expectOne('/api/scores').flush({}, { status: 500, statusText: 'Error' });
    service.retry();
    expect(service.result()).toBeNull();
    http.expectOne('/api/scores').flush({}, { status: 201, statusText: 'Created' });
    expect(service.result()?.status).toBe('saved');
    expect(store.read()).toBeNull();
  });

  it('dismiss limpia el resultado', () => {
    const { store, user, loading, service, http } = setup();
    store.save(ENTRY);
    loading.set(false);
    user.set(USER);
    TestBed.tick();
    http.expectOne('/api/scores').flush({}, { status: 201, statusText: 'Created' });
    service.dismiss();
    expect(service.result()).toBeNull();
  });

  it('en servidor no hace nada', () => {
    const { user, loading, http } = setup('server');
    loading.set(false);
    user.set(USER);
    TestBed.tick();
    http.expectNone('/api/scores');
  });
});
