// A child process that stops when the process that started it is gone (a desktop shell killed without cleaning up).

const WATCH_MS = 2000;

/**
 * @param {string | number | undefined} parentPid nothing to watch when empty
 * @param {() => void} onGone
 */
export function watchParent(parentPid, onGone) {
  let pid = Number(parentPid);
  if (!pid) return;
  let timer = setInterval(() => {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error.code === 'EPERM') return;
      clearInterval(timer);
      onGone();
    }
  }, WATCH_MS);
  timer.unref();
}
