/**
 * Runs the action when a button is pressed. One clicked with the mouse gives up the keyboard, so that Space flies up
 * again instead of pressing it. One pressed from the keyboard keeps it.
 */
export function onPress(button: HTMLElement, action: () => void): void {
  button.addEventListener('click', (event) => {
    if (event.detail > 0) button.blur();
    action();
  });
}
