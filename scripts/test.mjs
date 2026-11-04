import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
const directory = path.resolve('.test-data');
mkdirSync(directory, { recursive: true });
const database = path.join(directory, `suite-${process.pid}.db`);
const tests = readdirSync('tests').filter(file => file.endsWith('.test.js')).map(file => `tests/${file}`);
const child = spawn(process.execPath, ['--test', '--test-concurrency=1', ...tests], { stdio: 'inherit', windowsHide: true, env: { ...process.env, GANTT_DB_PATH: database } });
child.on('exit', code => {
  for (const suffix of ['', '-wal', '-shm']) rmSync(database + suffix, { force: true });
  process.exitCode = code ?? 1;
});
