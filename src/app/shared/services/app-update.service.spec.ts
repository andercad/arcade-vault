import { TestBed } from '@angular/core/testing';
import { SwUpdate } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { AppUpdateService } from './app-update.service';
import { NavigationService } from './navigation.service';

function setup(isEnabled = true) {
  const versionUpdates = new Subject<{ type: string }>();
  const unrecoverable = new Subject<unknown>();
  const swUpdate = {
    isEnabled,
    versionUpdates,
    unrecoverable,
    activateUpdate: vi.fn().mockResolvedValue(true),
  };
  const navigation = { reload: vi.fn(), assign: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      { provide: SwUpdate, useValue: swUpdate },
      { provide: NavigationService, useValue: navigation },
    ],
  });
  return {
    service: TestBed.inject(AppUpdateService),
    versionUpdates,
    unrecoverable,
    swUpdate,
    navigation,
  };
}

describe('AppUpdateService', () => {
  it('con el SW desactivado no suscribe nada', () => {
    const { service, versionUpdates, unrecoverable } = setup(false);
    expect(service.updateReady()).toBe(false);
    expect(versionUpdates.observed).toBe(false);
    expect(unrecoverable.observed).toBe(false);
  });

  it('VERSION_READY marca la actualización como lista', () => {
    const { service, versionUpdates } = setup();
    expect(service.updateReady()).toBe(false);
    versionUpdates.next({ type: 'VERSION_READY' });
    expect(service.updateReady()).toBe(true);
  });

  it('otros eventos de versión no la marcan', () => {
    const { service, versionUpdates } = setup();
    versionUpdates.next({ type: 'VERSION_DETECTED' });
    versionUpdates.next({ type: 'NO_NEW_VERSION_DETECTED' });
    expect(service.updateReady()).toBe(false);
  });

  it('reload() activa la versión y recarga', async () => {
    const { service, swUpdate, navigation } = setup();
    await service.reload();
    expect(swUpdate.activateUpdate).toHaveBeenCalledOnce();
    expect(navigation.reload).toHaveBeenCalledOnce();
  });

  it('reload() recarga aunque falle la activación', async () => {
    const { service, swUpdate, navigation } = setup();
    swUpdate.activateUpdate.mockRejectedValue(new Error('x'));
    await service.reload();
    expect(navigation.reload).toHaveBeenCalledOnce();
  });

  it('unrecoverable recarga la página', () => {
    const { unrecoverable, navigation } = setup();
    unrecoverable.next({ reason: 'broken' });
    expect(navigation.reload).toHaveBeenCalledOnce();
  });

  it('no recarga por sí sola al llegar la versión nueva', () => {
    const { versionUpdates, navigation } = setup();
    versionUpdates.next({ type: 'VERSION_READY' });
    expect(navigation.reload).not.toHaveBeenCalled();
  });
});
