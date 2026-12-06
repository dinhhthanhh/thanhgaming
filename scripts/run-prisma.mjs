import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function parseDotEnvFile(filePath) {
  const result = {};
  if (!existsSync(filePath)) {
    return result;
  }
  const content = readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) {
      continue;
    }
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    result[key] = val;
  }
  return result;
}

const args = process.argv.slice(2);
const subcommand = args[0] ?? '';
const rootDir = process.cwd();

const dotEnv = parseDotEnvFile(resolve(rootDir, '.env'));
const exampleEnv = parseDotEnvFile(resolve(rootDir, '.env.example'));
const mergedEnv = {
  ...process.env,
};

const isOfflineSchemaCmd = subcommand === 'validate' || subcommand === 'generate';

for (const key of ['DATABASE_URL', 'DIRECT_URL']) {
  if (!mergedEnv[key]) {
    if (dotEnv[key]) {
      mergedEnv[key] = dotEnv[key];
    } else if (isOfflineSchemaCmd && exampleEnv[key]) {
      mergedEnv[key] = exampleEnv[key];
    }
  }
}

if (!isOfflineSchemaCmd) {
  const dbUrl = mergedEnv.DATABASE_URL ?? '';
  if (
    !dbUrl ||
    dbUrl.includes('USER:PASSWORD@HOST') ||
    dbUrl.includes('[YOUR-PASSWORD]') ||
    dbUrl.includes('[YOUR-DATABASE-PASSWORD]')
  ) {
    console.error(
      '[db:migrate] Chưa có DATABASE_URL thực tế trong .env. Vui lòng cấu hình thông tin kết nối PostgreSQL/Supabase trước khi chạy migration (xem prisma/README.md).',
    );
    process.exit(1);
  }
}

const prismaResult = spawnSync(
  process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
  ['exec', 'prisma', ...args, '--schema', 'prisma/schema.prisma'],
  {
    cwd: rootDir,
    env: mergedEnv,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  },
);

process.exit(prismaResult.status ?? 1);
