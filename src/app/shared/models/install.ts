/** Estado del aviso de instalación guardado en el dispositivo (`av_install_prompt`). */
export interface InstallState {
  v: 1;
  /** `true` tras terminar la primera partida. */
  played: boolean;
  /** Veces que se ha rechazado la instalación. */
  dismissals: number;
  /** Fecha ISO del último rechazo. */
  lastDismissedAt: string | null;
}

/** Navegadores sin diálogo nativo, donde se instala siguiendo instrucciones. */
export type ManualInstallMode = 'ios' | 'firefox-android' | 'firefox-windows';

/** Cómo se puede instalar: diálogo nativo, instrucciones o de ninguna forma. */
export type InstallMode = 'prompt' | ManualInstallMode | null;

/** Evento `beforeinstallprompt` (Chromium), que `lib.dom` no declara. */
export interface BeforeInstallPromptEvent extends Event {
  /** Abre el diálogo nativo; requiere un gesto del usuario y solo sirve una vez. */
  prompt(): Promise<unknown>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
