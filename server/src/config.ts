import path from 'node:path';

export interface Config {
  port: number;
  dbPath: string;
  publicUrl: string;
  cookieSecure: boolean;
  webDir: string | null;
  acsEndpoint: string | null;
  acsConnectionString: string | null;
  emailSender: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 3000);
  const publicUrl = (env.PUBLIC_URL ?? `http://localhost:${env.WEB_PORT ?? 5173}`).replace(/\/$/, '');
  return {
    port,
    dbPath: env.DB_PATH ?? path.resolve(env.DATA_DIR ?? './data', 'quizzy.db'),
    publicUrl,
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : publicUrl.startsWith('https://'),
    webDir: env.WEB_DIR ?? null,
    acsEndpoint: env.ACS_ENDPOINT ?? null,
    acsConnectionString: env.ACS_CONNECTION_STRING ?? null,
    emailSender: env.EMAIL_SENDER ?? 'DoNotReply@example.com',
  };
}
