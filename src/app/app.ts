import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NavComponent } from '@shared/components/nav/nav';
import { OfflineBanner } from '@shared/components/offline-banner/offline-banner';
import { UpdateNotice } from '@shared/components/update-notice/update-notice';

/** Shell de la app: fondo, nav, banda offline, aviso de versión, contenido de ruta y footer. */
@Component({
  imports: [RouterOutlet, NavComponent, OfflineBanner, UpdateNotice],
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {}
