import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { DomainException } from '../errors/domain.exception.js';

const ARGON2_MEMORY_KIB = 19_456; // OWASP recommended 19 MiB
const ARGON2_PASSES = 2;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LENGTH = 32;
const MAX_CONCURRENT_ARGON2 = 4; // Caps peak Argon2 memory to ~76 MiB to prevent container OOM
const MAX_WAITING_CALLERS = 64;

function runArgon2id(
  password: string,
  nonce: Buffer,
  memory: number,
  passes: number,
  parallelism: number,
  tagLength: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: Buffer.from(password, 'utf8'),
        nonce,
        memory,
        passes,
        parallelism,
        tagLength,
      },
      (err, derivedKey) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

@Injectable()
export class PasswordHasherService {
  private activeCount = 0;
  private readonly waitQueue: Array<() => void> = [];

  private async runWithBoundedConcurrency<T>(fn: () => Promise<T>): Promise<T> {
    if (this.activeCount >= MAX_CONCURRENT_ARGON2) {
      if (this.waitQueue.length >= MAX_WAITING_CALLERS) {
        throw new DomainException(
          'RATE_LIMITED',
          'Máy chủ đang xử lý nhiều yêu cầu xác thực, vui lòng thử lại sau ít giây.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      await new Promise<void>((resolve) => {
        this.waitQueue.push(resolve);
      });
    }

    this.activeCount += 1;
    try {
      return await fn();
    } finally {
      this.activeCount -= 1;
      const next = this.waitQueue.shift();
      if (next) {
        next();
      }
    }
  }

  async hashPassword(password: string): Promise<string> {
    return this.runWithBoundedConcurrency(async () => {
      const salt = randomBytes(16);
      const derived = await runArgon2id(
        password,
        salt,
        ARGON2_MEMORY_KIB,
        ARGON2_PASSES,
        ARGON2_PARALLELISM,
        ARGON2_TAG_LENGTH,
      );
      return `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
    });
  }

  async verifyPassword(storedHash: string, candidatePassword: string): Promise<boolean> {
    const parts = storedHash.split('$');
    // Expected PHC format: ['', 'argon2id', 'v=19', 'm=...,t=...,p=...', salt, hash]
    if (parts.length !== 6 || parts[1] !== 'argon2id') {
      return false;
    }

    const paramsStr = parts[3] ?? '';
    const saltStr = parts[4] ?? '';
    const hashStr = parts[5] ?? '';
    if (!paramsStr || !saltStr || !hashStr) {
      return false;
    }

    const paramMap = new Map<string, number>();
    for (const pair of paramsStr.split(',')) {
      const [k, v] = pair.split('=');
      const num = Number(v);
      if (k && Number.isInteger(num) && num > 0) {
        paramMap.set(k, num);
      }
    }

    const memory = paramMap.get('m');
    const passes = paramMap.get('t');
    const parallelism = paramMap.get('p');
    if (!memory || !passes || !parallelism || memory > 65_536 || passes > 10 || parallelism > 8) {
      return false;
    }

    const salt = Buffer.from(saltStr, 'base64url');
    const expectedHash = Buffer.from(hashStr, 'base64url');
    if (salt.length < 8 || expectedHash.length < 16) {
      return false;
    }

    return this.runWithBoundedConcurrency(async () => {
      try {
        const computed = await runArgon2id(
          candidatePassword,
          salt,
          memory,
          passes,
          parallelism,
          expectedHash.length,
        );
        return computed.length === expectedHash.length && timingSafeEqual(computed, expectedHash);
      } catch {
        return false;
      }
    });
  }
}
