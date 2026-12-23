const LINGER = 20000; // milliseconds

/** Fades the help after a while of play. H brings it back or puts it away. Leaves element.hidden alone. */
export function fadeHelp(element: HTMLElement): void {
  let timer = 0, kept = false;
  const show = (visible: boolean) => element.classList.toggle('faded', !visible);
  const showForAWhile = () => {
    clearTimeout(timer);
    show(true);
    timer = window.setTimeout(() => show(false), LINGER);
  };
  addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'KeyH') {
      clearTimeout(timer);
      kept = element.classList.contains('faded');
      show(kept);
    }
    // The help also names the quality, so a change of quality shows it again.
    if (event.code === 'KeyG' && !kept) showForAWhile();
  });
  showForAWhile();
}
