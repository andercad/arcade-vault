import { TestBed } from '@angular/core/testing';
import { Meta } from '@angular/platform-browser';
import { SITE_URL, SiteMetaService } from './site-meta.service';

function setup(siteUrl?: string) {
  TestBed.configureTestingModule({
    providers: siteUrl === undefined ? [] : [{ provide: SITE_URL, useValue: siteUrl }],
  });
  const meta = TestBed.inject(Meta);
  const update = vi.spyOn(meta, 'updateTag');
  return { service: TestBed.inject(SiteMetaService), update };
}

describe('SiteMetaService', () => {
  it('fija og:url, og:image y twitter:image con el origen del entorno', () => {
    const { service, update } = setup('https://arcade-vault-dev.vercel.app');
    service.apply();
    expect(update).toHaveBeenCalledWith({
      property: 'og:url',
      content: 'https://arcade-vault-dev.vercel.app/',
    });
    expect(update).toHaveBeenCalledWith({
      property: 'og:image',
      content: 'https://arcade-vault-dev.vercel.app/og-image.png',
    });
    expect(update).toHaveBeenCalledWith({
      name: 'twitter:image',
      content: 'https://arcade-vault-dev.vercel.app/og-image.png',
    });
  });

  it('sin token (navegador) no toca las etiquetas', () => {
    const { service, update } = setup();
    service.apply();
    expect(update).not.toHaveBeenCalled();
  });

  it('con SITE_URL vacío no toca las etiquetas', () => {
    const { service, update } = setup('');
    service.apply();
    expect(update).not.toHaveBeenCalled();
  });
});
