/** Web: react-native-web Alert desteklemedigi icin tarayici pencereleri. */
export function confirm(title: string, message: string): Promise<boolean> {
  return Promise.resolve(window.confirm(`${title}\n\n${message}`));
}

export function notify(title: string, message: string) {
  window.alert(`${title}\n\n${message}`);
}
