// Browser notifications (optional, permission requested from a user gesture in Settings).
export function notify(title, body) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  try {
    new Notification(title, { body, silent: true });
    return true;
  } catch {
    return false;
  }
}

export async function requestNotifyPermission() {
  if (typeof Notification === 'undefined') return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}
