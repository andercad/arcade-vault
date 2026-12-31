import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { getGameDefinition } from '@/lib/game-registry';
import { DataErrorComponent, NotFoundComponent } from '@shared/components';
import { GamePlayerComponent } from '@play/components';
import type { BackBlocker } from '@play/guards';
import { GamesService } from '@shared/services';

/**
 * Ruta `/juegos/:id/jugar`. Comprueba el registro de forma síncrona y carga el juego con
 * `rxResource` (sin resolver, para poder pintar «CARGANDO…»). Pinta el reproductor con el
 * juego cargado, que retiene el atrás del navegador mientras esté montado (SPEC 40).
 */
@Component({
  selector: 'app-play-page',
  imports: [DataErrorComponent, NotFoundComponent, GamePlayerComponent],
  templateUrl: './play-page.html',
  styleUrl: './play-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class PlayPageComponent implements BackBlocker {
  // ========== Dependencies ==========
  private readonly games = inject(GamesService);

  // ========== Inputs ==========
  /** Segmento `:id` de la ruta (binding de parámetros). */
  readonly id = input.required<string>();

  // ========== State ==========
  /** Reproductor montado; no lo hay mientras carga, con error o sin juego. */
  private readonly player = viewChild<GamePlayerComponent>('player');

  // ========== Computed ==========
  protected readonly definition = computed(() => getGameDefinition(this.id()));

  // ========== State ==========
  protected readonly game = rxResource({
    params: () => (this.definition() ? this.id() : undefined),
    stream: ({ params }) => this.games.getGame(params),
  });

  // ========== Public methods ==========
  /** Con partida, delega en el reproductor (abre la pausa) y anula el atrás. */
  blockBack(): boolean {
    const player = this.player();
    player?.handleBack();
    return !!player;
  }
}
