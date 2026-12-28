import { isPlayerUrl } from './player-route';

describe('isPlayerUrl', () => {
  it.each(['/juegos/snake/jugar', '/juegos/snake/jugar?x=1', '/juegos/snake/jugar#a'])(
    '%s es el reproductor',
    (url) => expect(isPlayerUrl(url)).toBe(true),
  );

  it.each(['/', '/juegos', '/juegos/snake', '/juegos/snake/jugarx', '/salon-de-la-fama'])(
    '%s no lo es',
    (url) => expect(isPlayerUrl(url)).toBe(false),
  );
});
