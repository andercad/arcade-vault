import { installInstructions } from './install-instructions';

describe('installInstructions', () => {
  it.each([
    ['ios', 'PULSA COMPARTIR Y LUEGO «AÑADIR A PANTALLA DE INICIO»'],
    ['firefox-android', 'ABRE EL MENÚ ⋮ Y PULSA «AÑADIR A PANTALLA DE INICIO»'],
    [
      'firefox-windows',
      'PULSA EL ICONO DE APP WEB EN LA BARRA DE DIRECCIONES Y «AÑADIR A LA BARRA DE TAREAS»',
    ],
  ] as const)('%s → sus pasos', (mode, text) => {
    expect(installInstructions(mode)).toBe(text);
  });

  it.each(['prompt', null] as const)('%s → null', (mode) => {
    expect(installInstructions(mode)).toBeNull();
  });
});
