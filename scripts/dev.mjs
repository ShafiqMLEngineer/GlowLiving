import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

rmSync(join(process.cwd(), '.next-dev', 'cache', 'webpack'), {
  recursive: true,
  force: true,
});

const rawArgs = process.argv.slice(2);
let port = process.env.PORT || '3000';
let host = '0.0.0.0';
const extraArgs = [];

for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i];
  if (arg.startsWith('--port=')) {
    port = arg.slice('--port='.length) || port;
  } else if (arg === '--port' || arg === '-p') {
    if (rawArgs[i + 1]) {
      port = rawArgs[i + 1];
      i += 1;
    }
  } else if (arg.startsWith('--host=')) {
    host = arg.slice('--host='.length) || host;
  } else if (arg === '--host' || arg === '-H' || arg === '--hostname') {
    if (rawArgs[i + 1]) {
      host = rawArgs[i + 1];
      i += 1;
    }
  } else if (arg.startsWith('--hostname=')) {
    host = arg.slice('--hostname='.length) || host;
  } else {
    extraArgs.push(arg);
  }
}

const localNextBin = join(process.cwd(), 'node_modules', '.bin', 'next');
const cmd = existsSync(localNextBin) ? localNextBin : 'next';

const child = spawn(
  cmd,
  ['dev', '-p', port, '-H', host, ...extraArgs],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: '1',
    },
  }
);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!child.killed) {
      child.kill(signal);
    }
  });
}

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
