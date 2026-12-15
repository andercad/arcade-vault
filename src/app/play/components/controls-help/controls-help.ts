import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import type { ControlsHelp } from '@/lib/game-engine';

/**
 * Diálogo modal con los controles del juego (teclado y táctiles). Usa `<dialog>` nativo: foco
 * atrapado, `Esc` y `::backdrop` sin código propio, y el foco vuelve al elemento que lo abrió.
 * Las teclas no salen del diálogo, así que `Esc` no llega al motor (no alterna la pausa).
 * Se abre con `show()`; emite `closed` al cerrarse por cualquier vía.
 * @example
 * ```html
 * <app-controls-help #help [help]="definition().controlsHelp" [coarse]="coarse()" (closed)="resume()" />
 * <button type="button" (click)="help.show()">CONTROLES</button>
 * ```
 */
@Component({
  imports: [NgTemplateOutlet],
  selector: 'app-controls-help',
  templateUrl: './controls-help.html',
  styleUrl: './controls-help.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Las teclas del diálogo no deben llegar al motor (Esc/P alternan la pausa en `window`).
  host: { '(keydown)': '$event.stopPropagation()' },
})
export class ControlsHelpComponent {
  // ========== Inputs ==========
  /** Controles del juego, desde el registro. */
  readonly help = input.required<ControlsHelp>();
  /** Con puntero táctil la lista Táctil va primero. */
  readonly coarse = input(false);

  // ========== Outputs ==========
  /** El diálogo se cerró (ENTENDIDO, `Esc`). */
  readonly closed = output<void>();

  // ========== State ==========
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  // ========== Public methods ==========
  /** Abre el diálogo en modal; no hace nada si ya está abierto. */
  show(): void {
    const el = this.dialog().nativeElement;
    if (!el.open) el.showModal();
  }

  /** Cierra el diálogo. */
  close(): void {
    const el = this.dialog().nativeElement;
    if (el.open) el.close();
  }

  // ========== Private methods ==========
  protected onClose(): void {
    this.closed.emit();
  }
}
