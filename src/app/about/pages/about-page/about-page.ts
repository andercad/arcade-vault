import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RevealDirective } from '@shared/directives';
import { AboutHeroComponent, ContactFormComponent } from '@about/components';

/** Ruta `/about` (prerenderizada): hero y bloque de contacto. No lee datos. */
@Component({
  selector: 'app-about-page',
  imports: [RevealDirective, AboutHeroComponent, ContactFormComponent],
  templateUrl: './about-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class AboutPageComponent {}
