import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import {
  InstallButton,
  InstallNotice,
  NavComponent,
  OfflineBanner,
  ScoreSyncNotice,
  UpdateNotice,
} from '@shared/components';

/** Shell de la app: fondo, nav, banda offline, avisos, contenido de ruta y footer. */
@Component({
  imports: [
    RouterOutlet,
    NavComponent,
    OfflineBanner,
    UpdateNotice,
    ScoreSyncNotice,
    InstallNotice,
    InstallButton,
  ],
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {}
