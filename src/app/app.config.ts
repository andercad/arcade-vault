import { provideHttpClient } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideClientHydration } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding, withRouterConfig } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import {
  DataPrefetchService,
  InstallService,
  ScoreSyncService,
  SiteMetaService,
} from '@shared/services';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // `computed`: al anular el atrás (SPEC 40) se restaura la posición del historial; con el valor
    // por defecto, cada atrás anulado sobrescribiría una entrada.
    provideRouter(
      routes,
      withComponentInputBinding(),
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
    provideHttpClient(),
    provideClientHydration(),
    // Antes que el resto: `beforeinstallprompt` puede llegar pronto (SPEC 39).
    provideAppInitializer(() => inject(InstallService).watch()),
    provideAppInitializer(() => inject(ScoreSyncService).watch()),
    provideAppInitializer(() => inject(DataPrefetchService).start()),
    provideAppInitializer(() => inject(SiteMetaService).apply()),
    // Solo en producción: en dev una caché obsoleta estorba (SPEC 31).
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
  ],
};
