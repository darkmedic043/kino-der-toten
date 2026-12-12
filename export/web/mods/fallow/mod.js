import { setupFallowLook } from './look.js';
import { setupFallowAtmo } from './atmo.js';
import { setupFallowAmbience } from './ambience.js';
export default async function setup(api) {
  if (api.map?.id !== 'fallow') return;
  const look = setupFallowLook(api);
  await look.ready;
  const atmo = setupFallowAtmo(api, look);   // burn barrels, moths, litter
  const amb = setupFallowAmbience(api, look, { fires: atmo.fires });   // the sound (procedural WebAudio)
  atmo.wind = amb.wind;
}
