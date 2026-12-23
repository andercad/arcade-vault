import { mergeApplicationConfig, ApplicationConfig } from '@angular/core';
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { SITE_URL } from '@shared/services';
import { appConfig } from './app.config';
import { serverRoutes } from './app.routes.server';

const serverConfig: ApplicationConfig = {
  providers: [
    provideServerRendering(withRoutes(serverRoutes)),
    // Origen del entorno (también en el prerender del build): alimenta las etiquetas og:.
    { provide: SITE_URL, useFactory: () => process.env['SITE_URL']?.replace(/\/+$/, '') },
  ],
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
