import { Injectable, InjectionToken, inject } from '@angular/core';
import { Meta } from '@angular/platform-browser';

/**
 * Origen público del entorno (`SITE_URL`, sin `/` final). Solo lo provee la configuración de
 * servidor; en el navegador no existe y `SiteMetaService` no hace nada.
 */
export const SITE_URL = new InjectionToken<string | undefined>('SITE_URL');

/**
 * Fija las etiquetas sociales absolutas (`og:url`, `og:image`, `twitter:image`) con el origen
 * del entorno, para que dev y producción compartan su propia URL. Sin `SITE_URL` (navegador,
 * `ng serve`, rutas `Client`) no añade nada: `index.html` no lleva esas etiquetas.
 */
@Injectable({ providedIn: 'root' })
export class SiteMetaService {
  // ========== Dependencies ==========
  private readonly siteUrl = inject(SITE_URL, { optional: true });
  private readonly meta = inject(Meta);

  // ========== Public methods ==========
  /** Aplica las etiquetas si hay `SITE_URL`; si no, no toca nada. */
  apply(): void {
    if (!this.siteUrl) return;
    const image = `${this.siteUrl}/og-image.png`;
    this.meta.updateTag({ property: 'og:url', content: `${this.siteUrl}/` });
    this.meta.updateTag({ property: 'og:image', content: image });
    this.meta.updateTag({ name: 'twitter:image', content: image });
  }
}
