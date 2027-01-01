import { sessionName } from '@kosmo/core';
import { Hono } from 'hono';
import { deleteCookie, getCookie } from 'hono/cookie';

type RevokeCurrentSessionResponse = {
  data?: { revokeCurrentSession?: { completed?: boolean } | null } | null;
  errors?: unknown[];
};

const revokeCurrentSession = async (token: string): Promise<void> => {
  const response = await globalThis.fetch(new URL('/graphql', process.env.INTERNAL_API_ORIGIN), {
    body: JSON.stringify({ query: 'mutation { revokeCurrentSession { completed } }' }),
    headers: {
      accept: 'application/json',
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    method: 'POST',
  });
  if (!response.ok) {
    throw new Error(`Session revocation failed with HTTP ${response.status}`);
  }

  const { data, errors } = (await response.json()) as RevokeCurrentSessionResponse;
  if (errors?.length || data?.revokeCurrentSession?.completed !== true) {
    throw new Error('Session revocation was not confirmed');
  }
};

const logoutRoutes = new Hono();

logoutRoutes.post('/logout', async (c) => {
  const requestUrl = new URL(c.req.url);
  const publicOrigin = new URL(process.env.PUBLIC_ORIGIN ?? requestUrl.origin);
  if (c.req.header('origin') !== publicOrigin.origin) {
    return c.text('Forbidden', 403);
  }

  c.header('Cache-Control', 'no-store');
  c.header('Pragma', 'no-cache');

  const token = getCookie(c, sessionName);
  if (token) {
    await revokeCurrentSession(token);
  }

  deleteCookie(c, sessionName, {
    httpOnly: true,
    path: '/',
    sameSite: 'Lax',
    secure: publicOrigin.protocol === 'https:',
  });

  return c.body(null, 204);
});

logoutRoutes.all('/logout', (c) => c.text('Method Not Allowed', 405, { Allow: 'POST' }));

export default logoutRoutes;
