import { cloud } from './cloud-client.js';
import { publicMediaReader, resourceKey } from './cloud-media.js';
import { publicRequest } from './public-network.js';
import { useRemoteImages } from './images.js';

export async function loadPublicGame(id) {
  if (!cloud) throw new Error('Облако недоступно.');
  const unavailable = () => Object.assign(new Error('Публичная игра недоступна.'), { unavailable: true });
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw unavailable();
  const result = await publicRequest(signal => cloud.rpc('public_game', { p_id: id }, true, signal));
  if (result == null) throw unavailable();
  if (result?.version !== 1 || !Array.isArray(result.game?.elements) || !result.resources) {
    throw new Error('Публичная игра недоступна.');
  }
  for (const resource of Object.values(result.resources)) {
    if (!resourceKey(resource, 'release').startsWith(`${id}/release/`)) throw new Error('Ресурс принадлежит другой игре.');
  }
  const read = publicMediaReader(cloud, result.resources, location.origin);
  useRemoteImages(read);
  return { game: result.game, read };
}
