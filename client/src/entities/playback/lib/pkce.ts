const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

/** Returns random text for a PKCE verifier or a state. */
export function randomText(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(48)));
}

/** Returns the S256 code challenge of `verifier`. */
export async function challengeOf(verifier: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(hash));
}
