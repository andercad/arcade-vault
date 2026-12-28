import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { PLATFORM_ID, REQUEST_CONTEXT, TransferState, makeStateKey, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { SessionUser } from '@shared/models';
import { LastUserStore } from './last-user.store';
import { NetworkStatusService } from './network-status.service';
import { SessionService } from './session.service';

const KEY = makeStateKey<SessionUser | null>('session-user');
const RESOLVED = makeStateKey<boolean>('session-resolved');
const USER: SessionUser = { id: 'u1', name: 'ANDER', avatarUrl: null, hasPassword: true };
const LAST = { v: 1, id: 'u1', name: 'ANDER' } as const;
const online = signal(true);
const store = { read: vi.fn(), write: vi.fn(), clear: vi.fn() };

function setup(platform: 'server' | 'browser', extra: object[] = []) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: PLATFORM_ID, useValue: platform },
      { provide: LastUserStore, useValue: store },
      { provide: NetworkStatusService, useValue: { online } },
      ...extra,
    ],
  });
}

/** Crea el servicio en el navegador y responde a su primer `/api/auth/me`. */
async function load(respond: (request: TestRequest) => void) {
  setup('browser');
  const service = TestBed.inject(SessionService);
  const http = TestBed.inject(HttpTestingController);
  respond(http.expectOne('/api/auth/me'));
  await service.whenLoaded();
  TestBed.tick();
  return { service, http };
}

const fail = (status: number) => (request: TestRequest) =>
  status === 0
    ? request.error(new ProgressEvent('error'))
    : request.flush('x', { status, statusText: 'err' });

/** Simula perder y recuperar la red. */
function reconnect(): void {
  online.set(false);
  TestBed.tick();
  online.set(true);
  TestBed.tick();
}

describe('SessionService', () => {
  beforeEach(() => {
    online.set(true);
    vi.resetAllMocks();
    store.read.mockReturnValue(LAST);
  });

  it('servidor: lee REQUEST_CONTEXT y lo vuelca en TransferState', () => {
    setup('server', [{ provide: REQUEST_CONTEXT, useValue: { user: USER } }]);
    const service = TestBed.inject(SessionService);
    expect(service.user()).toEqual(USER);
    expect(service.loading()).toBe(false);
    expect(TestBed.inject(TransferState).get(KEY, null)).toEqual(USER);
  });

  it('servidor sin contexto: invitado', () => {
    setup('server');
    const service = TestBed.inject(SessionService);
    expect(service.user()).toBeNull();
    expect(service.loading()).toBe(false);
  });

  it('navegador: recupera el usuario de TransferState sin llamar a /api/auth/me', () => {
    setup('browser');
    TestBed.inject(TransferState).set(KEY, USER);
    const service = TestBed.inject(SessionService);
    expect(service.user()).toEqual(USER);
    expect(service.loading()).toBe(false);
    TestBed.inject(HttpTestingController).expectNone('/api/auth/me');
  });

  it('navegador sin TransferState: llama a /api/auth/me', async () => {
    setup('browser');
    const service = TestBed.inject(SessionService);
    expect(service.loading()).toBe(true);
    TestBed.inject(HttpTestingController).expectOne('/api/auth/me').flush({ user: USER });
    await service.whenLoaded();
    expect(service.user()).toEqual(USER);
    expect(service.loading()).toBe(false);
  });

  it('refresh() relee la sesión y un error deja al invitado', async () => {
    setup('browser');
    TestBed.inject(TransferState).set(KEY, USER);
    const service = TestBed.inject(SessionService);
    const http = TestBed.inject(HttpTestingController);

    const refreshed = service.refresh();
    expect(service.loading()).toBe(true);
    http.expectOne('/api/auth/me').flush('x', { status: 500, statusText: 'err' });
    await refreshed;
    expect(service.user()).toBeNull();
    expect(service.loading()).toBe(false);
  });

  it('/me con usuario lo recuerda y no hay offlineUser', async () => {
    const { service } = await load((r) => r.flush({ user: USER }));
    expect(store.write).toHaveBeenCalledWith(USER);
    expect(service.offlineUser()).toBeNull();
    expect(service.knownUser()).toEqual(USER);
  });

  it('/me sin usuario olvida al recordado', async () => {
    const { service } = await load((r) => r.flush({ user: null }));
    expect(store.clear).toHaveBeenCalled();
    expect(service.offlineUser()).toBeNull();
    expect(service.knownUser()).toBeNull();
  });

  it.each([0, 504])('fallo de red (%i): user null y offlineUser recordado', async (status) => {
    const { service } = await load(fail(status));
    expect(service.user()).toBeNull();
    expect(service.offlineUser()).toEqual(LAST);
    expect(service.knownUser()).toEqual(LAST);
    expect(service.loading()).toBe(false);
    expect(store.clear).not.toHaveBeenCalled();
  });

  it.each([401, 500, 503])('error %i: sin offlineUser y sin olvidar', async (status) => {
    const { service } = await load(fail(status));
    expect(service.offlineUser()).toBeNull();
    expect(service.knownUser()).toBeNull();
    expect(store.clear).not.toHaveBeenCalled();
  });

  it('online relanza refresh tras un fallo de red y descarta offlineUser', async () => {
    const { service, http } = await load(fail(0));
    reconnect();
    http.expectOne('/api/auth/me').flush({ user: USER });
    await service.whenLoaded();
    expect(service.user()).toEqual(USER);
    expect(service.offlineUser()).toBeNull();

    reconnect();
    http.expectNone('/api/auth/me');
  });

  it.each([
    ['respuesta correcta', (r: TestRequest) => r.flush({ user: USER })],
    ['error 500', fail(500)],
  ])('online no relanza refresh tras %s', async (_case, respond) => {
    const { http } = await load(respond);
    reconnect();
    http.expectNone('/api/auth/me');
  });

  it('TransferState con usuario: lo recuerda', () => {
    setup('browser');
    TestBed.inject(TransferState).set(KEY, USER);
    TestBed.inject(SessionService);
    expect(store.write).toHaveBeenCalledWith(USER);
  });

  it.each([
    [true, 1],
    [false, 0],
  ])('TransferState sin usuario (resuelto: %s): olvida %i veces', (resolved, times) => {
    setup('browser');
    const transfer = TestBed.inject(TransferState);
    transfer.set(KEY, null);
    transfer.set(RESOLVED, resolved);
    TestBed.inject(SessionService);
    expect(store.clear).toHaveBeenCalledTimes(times);
  });

  it.each([
    ['petición', [{ provide: REQUEST_CONTEXT, useValue: { user: null } }], true],
    ['prerender', [], false],
  ])('servidor (%s): marca si la sesión está resuelta', (_case, providers, resolved) => {
    setup('server', providers);
    TestBed.inject(SessionService);
    expect(TestBed.inject(TransferState).get(RESOLVED, !resolved)).toBe(resolved);
  });
});
