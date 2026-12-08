import { cloudConfig } from './cloud-config.js';
import { readLocal, writeLocal } from './storage.js';

const key = 'cloud-session-v1';
const recoveryKey = 'veterok:cloud-recovery-verifier';
const bucket = 'veterok-media';
const base64url = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

export class CloudError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function validCloudConfig(config) {
  if (!config || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.url)) return false;
  if (/^sb_publishable_[a-zA-Z0-9_-]+$/.test(config.publishableKey)) return true;
  try {
    const [, body] = config.publishableKey.split('.');
    return JSON.parse(atob(body.replaceAll('-', '+').replaceAll('_', '/'))).role === 'anon';
  } catch { return false; }
}

export const cloudEnabled = validCloudConfig(cloudConfig);

export function createCloudClient(config, {
  fetcher = (...args) => fetch(...args),
  loadSession = () => readLocal(key, null),
  saveSession = session => writeLocal(key, session),
  recoveryStorage = () => sessionStorage
} = {}) {
  let session = loadSession();
  let refreshing;
  function setSession(next) {
    session = next;
    try { saveSession(next); } catch { /* Continue in memory when local storage is unavailable. */ }
  }

  async function request(path, { method = 'GET', body, token, blob, headers = {}, cache = 'no-store', signal } = {}) {
    const response = await fetcher(config.url + path, {
      method, cache, signal, redirect: 'error',
      headers: { apikey: config.publishableKey, ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body && !blob ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body && !blob ? JSON.stringify(body) : body
    });
    if (!response.ok) {
      const message = response.status === 409 ? 'Облачная версия изменилась.' :
        response.status === 401 || response.status === 403 ? 'Доступ к облаку не подтверждён.' :
        response.status === 429 ? 'Слишком много запросов. Повторите позже.' : `Запрос к облаку не выполнен (HTTP ${response.status}).`;
      throw new CloudError(response.status, message);
    }
    if (blob && method === 'GET') return response.blob();
    return response.status === 204 ? null : response.json();
  }

  function authenticated(result) {
    if (!result?.user?.id || !result.access_token || !result.refresh_token) throw new Error('Вход не подтверждён.');
    const { access_token, refresh_token, user } = result;
    setSession({ access_token, refresh_token, user: { id: user.id, email: user.email },
      expires: Date.now() + (result.expires_in ?? 3600) * 1000 });
    return session;
  }

  async function current() {
    if (!session) return null;
    if (session.expires > Date.now() + 45000) return session;
    if (!refreshing) {
      const previous = session;
      refreshing = request('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', body: { refresh_token: previous.refresh_token }
      }).then(next => session === previous ? authenticated(next) : session).catch(error => {
        if (session === previous && [400, 401, 403].includes(error.status)) setSession(null);
        throw error;
      }).finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  async function userRequest(path, options) {
    const active = await current();
    if (!active) throw new CloudError(401, 'Войдите в личный кабинет.');
    return request(path, { ...options, token: active.access_token });
  }

  const client = {
    get session() { return session; },
    current,
    async signIn(email, password) {
      try {
        return authenticated(await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }));
      } catch (error) {
        if ([400, 401].includes(error.status)) throw new Error('Проверьте электронную почту и пароль.');
        throw error;
      }
    },
    async signOut() {
      const previous = session;
      setSession(null);
      if (previous) await request('/auth/v1/logout?scope=local', { method: 'POST', token: previous.access_token });
    },
    async recovery(email, redirect) {
      const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
      const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
      recoveryStorage().setItem(recoveryKey, verifier);
      await request(`/auth/v1/recover?redirect_to=${encodeURIComponent(redirect)}`, {
        method: 'POST', body: { email, code_challenge: challenge, code_challenge_method: 's256' }
      });
    },
    async exchangeRecovery(code) {
      const verifier = recoveryStorage().getItem(recoveryKey);
      if (!verifier) throw new Error('Откройте ссылку восстановления в том же браузере, где запросили её.');
      authenticated(await request('/auth/v1/token?grant_type=pkce', { method: 'POST', body: { auth_code: code, code_verifier: verifier } }));
      recoveryStorage().removeItem(recoveryKey);
    },
    async setPassword(password) {
      await userRequest('/auth/v1/user', { method: 'PUT', body: { password } });
    },
    rows(table, query = '') { return userRequest(`/rest/v1/veterok_${table}?${query}`); },
    rpc(name, payload, anonymous = false, signal) {
      const call = anonymous ? request : userRequest;
      return call(`/rest/v1/rpc/veterok_${name}`, { method: 'POST', body: payload, signal });
    },
    upload(path, blob) {
      return userRequest(`/storage/v1/object/${bucket}/${path}`, { method: 'POST', body: blob,
        blob: true, headers: { 'Content-Type': blob.type || 'application/octet-stream', 'x-upsert': 'false', 'cache-control': 'max-age=3600' } });
    },
    read(path, anonymous = false) {
      const call = anonymous ? request : userRequest;
      return call(`/storage/v1/object/authenticated/${bucket}/${path}`, {
        blob: true, cache: anonymous ? 'default' : 'no-store',
        ...(anonymous && config.publishableKey.startsWith('eyJ') ? { token: config.publishableKey } : {})
      });
    },
    signPublic(paths, signal) {
      return request(`/storage/v1/object/sign/${bucket}`, {
        method: 'POST', body: { expiresIn: 120, paths }, signal,
        ...(config.publishableKey.startsWith('eyJ') ? { token: config.publishableKey } : {})
      });
    },
    async signed(path, signal) {
      const result = await request(`/storage/v1/object/sign/${bucket}/${path}`, {
        method: 'POST', body: { expiresIn: 120 }, signal,
        ...(config.publishableKey.startsWith('eyJ') ? { token: config.publishableKey } : {})
      });
      return client.downloadSigned(result?.signedURL, path, signal);
    },
    async downloadSigned(signedURL, path, signal) {
      if (typeof signedURL !== 'string' || !signedURL.startsWith('/')) throw new Error('Не получен адрес ресурса.');
      const url = new URL(signedURL.startsWith('/storage/v1/') ? signedURL : `/storage/v1${signedURL}`, config.url);
      if (url.origin !== config.url || url.pathname !== `/storage/v1/object/sign/${bucket}/${path}`) {
        throw new Error('Недопустимый адрес ресурса.');
      }
      const response = await fetcher(url.href, { redirect: 'error', signal });
      if (!response.ok) throw new CloudError(response.status, 'Опубликованный ресурс недоступен.');
      return response.blob();
    }
  };
  return client;
}

export const cloud = cloudEnabled ? createCloudClient(cloudConfig) : null;
