import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NavComponent, OfflineBanner, UpdateNotice } from '@shared/components';

/** Shell de la app: fondo, nav, banda offline, aviso de versión, contenido de ruta y footer. */
@Component({
  imports: [RouterOutlet, NavComponent, OfflineBanner, UpdateNotice],
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {}
