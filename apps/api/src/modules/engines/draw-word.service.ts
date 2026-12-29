import { Inject, Injectable } from '@nestjs/common';
import {
  type DrawGuessOnlineWordPools,
  isFamilyFriendlyVietnameseWord,
  normalizeVietnameseGuess,
} from '@thanhgaming/contracts';
import { API_ENV_CONFIG, type ApiEnvConfig } from '../../config/env.config.js';

const MAX_CACHE_SIZE = 80;
const FETCH_LIMIT = 25;
const FETCH_TIMEOUT_MS = 2_000;
const MIN_REFILL_INTERVAL_MS = 20_000;

const CLEAN_VIETNAMESE_TEXT_REGEX = /^[\p{L}\s]+$/u;
const VIETNAMESE_PREFIXES: readonly string[] = [
  'a',
  'b',
  'c',
  'd',
  'đ',
  'g',
  'h',
  'k',
  'l',
  'm',
  'n',
  'o',
  'p',
  'q',
  'r',
  's',
  't',
  'u',
  'v',
  'x',
];

const NOUN_CATEGORY = 'Thể_loại:Danh_từ_tiếng_Việt';
const IDIOM_CATEGORIES: readonly string[] = [
  'Thể_loại:Thành_ngữ_tiếng_Việt',
  'Thể_loại:Tục_ngữ_tiếng_Việt',
];

@Injectable()
export class DrawWordService {
  private readonly nounsCache: string[] = [];
  private readonly idiomsCache: string[] = [];
  private readonly seenNormalized = new Set<string>();
  private isRefilling = false;
  private lastRefillAttemptMs = 0;
  private idiomCatToggle = 0;

  constructor(@Inject(API_ENV_CONFIG) private readonly envConfig: ApiEnvConfig) {}

  getCachedWordPools(): DrawGuessOnlineWordPools {
    if (
      this.envConfig.nodeEnv !== 'test' &&
      (this.nounsCache.length < 24 || this.idiomsCache.length < 24) &&
      !this.isRefilling &&
      Date.now() - this.lastRefillAttemptMs >= MIN_REFILL_INTERVAL_MS
    ) {
      void this.refillFromWiktionary();
    }
    return {
      nouns: this.nounsCache,
      idioms: this.idiomsCache,
    };
  }

  private pickRandomPrefix(): string {
    return VIETNAMESE_PREFIXES[Math.floor(Math.random() * VIETNAMESE_PREFIXES.length)] ?? 'c';
  }

  private async fetchCategoryMembers(categoryTitle: string): Promise<string[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const url = new URL('https://vi.wiktionary.org/w/api.php');
      url.searchParams.set('action', 'query');
      url.searchParams.set('list', 'categorymembers');
      url.searchParams.set('cmtitle', categoryTitle);
      url.searchParams.set('cmnamespace', '0');
      url.searchParams.set('cmstartsortkeyprefix', this.pickRandomPrefix());
      url.searchParams.set('cmlimit', String(FETCH_LIMIT));
      url.searchParams.set('format', 'json');

      const res = await fetch(url.toString(), {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'ThanhGamingArena/1.0 (https://github.com/dinhhthanhh/thanhgaming)',
        },
      });
      if (!res.ok) return [];
      const body = (await res.json()) as {
        readonly query?: {
          readonly categorymembers?: readonly { readonly title?: unknown }[];
        };
      };
      return (body.query?.categorymembers ?? [])
        .map((m) => (typeof m.title === 'string' ? m.title : ''))
        .filter(Boolean);
    } finally {
      clearTimeout(timer);
    }
  }

  private pushFilteredEntries(
    target: string[],
    rawTitles: readonly string[],
    opts: {
      readonly minWords: number;
      readonly maxWords: number;
      readonly minChars: number;
      readonly maxChars: number;
    },
  ): void {
    for (const raw of rawTitles) {
      const cleaned = raw.trim().replace(/\s+/g, ' ');
      if (
        cleaned.length < opts.minChars ||
        cleaned.length > opts.maxChars ||
        !CLEAN_VIETNAMESE_TEXT_REGEX.test(cleaned)
      ) {
        continue;
      }
      // Reject ALL-CAPS abbreviations/acronyms
      if (cleaned === cleaned.toUpperCase() && cleaned !== cleaned.toLowerCase()) {
        continue;
      }
      const words = cleaned.split(' ');
      if (words.length < opts.minWords || words.length > opts.maxWords) {
        continue;
      }
      const lower = cleaned.toLowerCase();
      if (!isFamilyFriendlyVietnameseWord(lower)) {
        continue;
      }
      const norm = normalizeVietnameseGuess(lower);
      if (norm.length < opts.minChars || this.seenNormalized.has(norm)) {
        continue;
      }
      this.seenNormalized.add(norm);
      target.push(lower);
      if (target.length > MAX_CACHE_SIZE) {
        target.shift();
      }
    }
  }

  private async refillFromWiktionary(): Promise<void> {
    this.isRefilling = true;
    this.lastRefillAttemptMs = Date.now();
    try {
      const idiomCategory = IDIOM_CATEGORIES[this.idiomCatToggle % IDIOM_CATEGORIES.length]!;
      this.idiomCatToggle += 1;

      const [nounsRes, idiomsRes] = await Promise.allSettled([
        this.nounsCache.length < MAX_CACHE_SIZE
          ? this.fetchCategoryMembers(NOUN_CATEGORY)
          : Promise.resolve([]),
        this.idiomsCache.length < MAX_CACHE_SIZE
          ? this.fetchCategoryMembers(idiomCategory)
          : Promise.resolve([]),
      ]);

      if (nounsRes.status === 'fulfilled') {
        this.pushFilteredEntries(this.nounsCache, nounsRes.value, {
          minWords: 2,
          maxWords: 3,
          minChars: 4,
          maxChars: 22,
        });
      }
      if (idiomsRes.status === 'fulfilled') {
        this.pushFilteredEntries(this.idiomsCache, idiomsRes.value, {
          minWords: 3,
          maxWords: 9,
          minChars: 8,
          maxChars: 48,
        });
      }
    } catch {
      // Non-fatal: curated Vietnamese dictionary & Ca dao bank always remain available
    } finally {
      this.isRefilling = false;
    }
  }
}
