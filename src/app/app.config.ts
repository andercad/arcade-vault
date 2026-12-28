import { provideHttpClient } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideClientHydration } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding } from '@angular/router';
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
    provideRouter(routes, withComponentInputBinding()),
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
