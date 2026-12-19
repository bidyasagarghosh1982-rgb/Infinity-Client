import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const server = await createServer();
await server.listen();
const url = `http://localhost:${server.config.server.port}`;
server.printUrls();

const electronBin = (await import('electron')).default;
const child = spawn(electronBin, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url, ELECTRON_ENABLE_LOGGING: '1' }
});

child.on('close', async () => {
  await server.close();
  process.exit(0);
});
