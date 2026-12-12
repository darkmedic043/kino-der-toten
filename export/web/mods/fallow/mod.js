// Fallow Crossing (Shelter's own map, .tools/build_fallow_map.py): its look (look.js). Only on that map.
import { setupFallowLook } from './look.js';

export default async function setup(api) {
  if (api.map?.id !== 'fallow') return;
  const look = setupFallowLook(api);
  await look.ready;   // the bake's patch and the sun's shadow tags go on before the engine batches the map and compiles
}
