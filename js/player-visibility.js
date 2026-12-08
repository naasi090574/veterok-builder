export function watchPlayerVisibility(stage, change) {
  let intersecting = typeof IntersectionObserver !== 'function';
  let attached = true;
  let last;
  let paused = [];
  function notify() {
    const visible = attached && intersecting && !document.hidden;
    if (visible === last) return;
    last = visible;
    if (!visible) {
      paused = (stage.getAnimations?.({ subtree: true }) ?? []).filter(animation => animation.playState === 'running');
      for (const animation of paused) animation.pause();
    } else {
      for (const animation of paused) if (animation.playState === 'paused') animation.play();
      paused = [];
    }
    change(visible);
  }
  const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([entry]) => {
    intersecting = entry.isIntersecting && entry.intersectionRatio > 0;
    notify();
  }) : null;
  observer?.observe(stage);
  document.addEventListener('visibilitychange', notify);
  window.addEventListener('pagehide', event => {
    attached = false;
    notify();
    if (!event.persisted) {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', notify);
    }
  });
  window.addEventListener('pageshow', () => { attached = true; notify(); });
  notify();
}
