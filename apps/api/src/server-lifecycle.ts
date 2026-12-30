import type { Server } from "node:http";

interface StartApiServerOptions {
  port: number;
  initializeDatabase: () => Promise<void>;
  listen: (port: number) => Server;
  databaseRetryAttempts?: number;
  databaseRetryDelayMs?: number;
}

export async function startApiServer({
  port,
  initializeDatabase,
  listen,
  databaseRetryAttempts = 10,
  databaseRetryDelayMs = 1_000,
}: StartApiServerOptions): Promise<Server> {
  let databaseError: unknown;
  for (let attempt = 1; attempt <= databaseRetryAttempts + 1; attempt += 1) {
    try {
      await initializeDatabase();
      databaseError = undefined;
      break;
    } catch (error) {
      databaseError = error;
      if (attempt > databaseRetryAttempts) break;
      await new Promise((resolve) => setTimeout(resolve, databaseRetryDelayMs));
    }
  }
  if (databaseError) throw databaseError;

  const server = listen(port);
  return new Promise<Server>((resolve, reject) => {
    const onError = (error: Error) => {
      server.removeListener("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.removeListener("error", onError);
      resolve(server);
    };
    server.once("error", onError);
    server.once("listening", onListening);
  });
}
