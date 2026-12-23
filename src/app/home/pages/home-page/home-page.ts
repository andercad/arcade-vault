import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AccountDeletedNoticeComponent,
  ActivitySectionComponent,
  FeaturesSectionComponent,
  FinalCtaSectionComponent,
  GamesSectionComponent,
  PricingSectionComponent,
  SilhouettesComponent,
  StatsSectionComponent,
} from '@home/components';

/** Ruta `/`: hero y secciones de la home. Cada sección con datos los carga por su cuenta. */
@Component({
  selector: 'app-home-page',
  imports: [
    RouterLink,
    AccountDeletedNoticeComponent,
    SilhouettesComponent,
    FeaturesSectionComponent,
    GamesSectionComponent,
    StatsSectionComponent,
    ActivitySectionComponent,
    PricingSectionComponent,
    FinalCtaSectionComponent,
  ],
  templateUrl: './home-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class HomePageComponent {
  // ========== Inputs ==========
  /** Query param `?cuenta=` (binding de la ruta): `eliminada` muestra el aviso. */
  readonly cuenta = input<string>();
}
