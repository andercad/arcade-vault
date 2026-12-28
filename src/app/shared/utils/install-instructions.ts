import type { InstallMode, ManualInstallMode } from '@shared/models';

const INSTRUCTIONS: Record<ManualInstallMode, string> = {
  ios: 'PULSA COMPARTIR Y LUEGO «AÑADIR A PANTALLA DE INICIO»',
  'firefox-android': 'ABRE EL MENÚ ⋮ Y PULSA «AÑADIR A PANTALLA DE INICIO»',
  'firefox-windows':
    'PULSA EL ICONO DE APP WEB EN LA BARRA DE DIRECCIONES Y «AÑADIR A LA BARRA DE TAREAS»',
};

/**
 * Pasos para instalar a mano donde el navegador no ofrece diálogo.
 * @param mode Forma de instalar disponible.
 * @returns El texto, o `null` con diálogo nativo (`prompt`) o sin forma de instalar.
 */
export function installInstructions(mode: InstallMode): string | null {
  return mode && mode !== 'prompt' ? INSTRUCTIONS[mode] : null;
}
