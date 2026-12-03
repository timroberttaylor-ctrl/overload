/** Public pages, served by GitHub Pages from the repo's /docs folder. */
const SITE = 'https://timroberttaylor-ctrl.github.io/overload';

export const PRIVACY_URL = `${SITE}/privacy.html`;
export const SUPPORT_URL = `${SITE}/`;

/**
 * Where "Email feedback" goes. Leave empty to hide the email option (GitHub only).
 * Use a dedicated address, not a personal one: it's shown to anyone who taps the button.
 */
export const FEEDBACK_EMAIL = '';

/** Pre-filled feedback email with the app version and OS (nothing personal). */
export function feedbackMailto(appVersion: string, os: string): string {
  const body = `What happened, or what would you like?\n\n\n---\nOVRLD ${appVersion} · ${os}`;
  return `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent('OVRLD feedback')}&body=${encodeURIComponent(body)}`;
}

/** New GitHub issue, pre-filled with the app version and OS (nothing personal). */
export function feedbackUrl(appVersion: string, os: string): string {
  const body = `What happened, or what would you like?\n\n\n---\nOVRLD ${appVersion} · ${os}`;
  return `https://github.com/timroberttaylor-ctrl/overload/issues/new?title=${encodeURIComponent('Feedback: ')}&body=${encodeURIComponent(body)}`;
}
