import { cloud } from './cloud-client.js';
import { publicMediaReader, resourceKey } from './cloud-media.js';
import { useRemoteImages } from './images.js';

export async function loadPublicGame(id) {
  if (!cloud || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Публичная игра недоступна.');
  const result = await cloud.rpc('public_game', { p_id: id }, true);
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
