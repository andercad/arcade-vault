import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { DataErrorComponent, LoadingComponent } from '@shared/components';
import { GamesService } from '@shared/services';
import { GameLibraryComponent } from '@library/components';

/** Ruta `/juegos`: carga el catálogo a través del BFF y pinta la biblioteca. */
@Component({
  selector: 'app-library-page',
  imports: [DataErrorComponent, LoadingComponent, GameLibraryComponent],
  templateUrl: './library-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class LibraryPageComponent {
  private readonly games = inject(GamesService);

  // ========== State ==========
  protected readonly catalog = rxResource({ stream: () => this.games.getGames() });
}
