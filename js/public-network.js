const temporary = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

export async function publicRequest(run, timeout = 10000) {
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      return await run(controller.signal);
    } catch (error) {
      const retryable = temporary.has(error.status) || error.name === 'TimeoutError' ||
        error.name === 'AbortError' || error instanceof TypeError;
      if (attempt || !retryable) throw error;
    } finally {
      clearTimeout(timer);
    }
    await new Promise(resolve => setTimeout(resolve, 350 + Math.random() * 250));
  }
}

export function limitRequests(limit) {
  let active = 0;
  const waiting = [];
  return async run => {
    if (active >= limit) await new Promise(resolve => waiting.push(resolve));
    else active++;
    try { return await run(); }
    finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
