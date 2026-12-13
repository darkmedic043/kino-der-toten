import { setupFallowLook } from './look.js';
import { setupFallowAtmo } from './atmo.js';
import { setupFallowAmbience } from './ambience.js';
import { setupFallowGlass } from './glass.js';
import { setupFallowWeather } from './weather.js';
export default async function setup(api) {
  if (api.map?.id !== 'fallow') return;
  const look = setupFallowLook(api);
  const glass = setupFallowGlass(api, look);   // before the sun's static shadow map and the engine's batching
  await look.ready;
  const atmo = setupFallowAtmo(api, look);   // burn barrels, moths, litter
  const amb = setupFallowAmbience(api, look, { fires: atmo.fires });   // the sound (procedural WebAudio)
  atmo.wind = amb.wind;
  setupFallowWeather(api, look, { glass, wind: amb.wind, amb });   // rain, fog, storms (look.js draws the sky and light side)
}
