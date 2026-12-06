import { OAuth2Client } from 'google-auth-library';
import { HttpError } from './http.js';
const clientId = process.env.GOOGLE_CLIENT_ID || '';
const client = clientId ? new OAuth2Client(clientId) : null;
export const googleClientId = clientId || null;
/** Verifies a Google ID token server-side (signature, expiry, audience). The browser's claim is never trusted. */
export async function verifyGoogle(credential: string) {
  if (!client) throw new HttpError(503, 'Google sign-in is not configured');
  const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId }).catch(() => { throw new HttpError(401, 'Invalid Google sign-in'); });
  const p = ticket.getPayload();
  if (!p?.sub || !p.email || !p.email_verified) throw new HttpError(401, 'Your Google email is not verified');
  return { sub: p.sub, email: p.email.toLowerCase(), name: p.name || p.email };
}
