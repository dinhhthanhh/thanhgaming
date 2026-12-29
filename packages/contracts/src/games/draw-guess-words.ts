import { z } from 'zod';
import { EASY_WORD_BANK, HARD_WORD_BANK, MEDIUM_WORD_BANK } from './draw-guess-wordbank.js';
import { createMulberry32, shuffleInPlace } from './prng.js';

export const DrawGuessDifficultySchema = z.enum(['easy', 'medium', 'hard']);
export type DrawGuessDifficulty = z.infer<typeof DrawGuessDifficultySchema>;

export const DRAWER_POINTS_BY_DIFFICULTY: Readonly<Record<DrawGuessDifficulty, number>> = {
  easy: 100,
  medium: 125,
  hard: 150,
};

export const DRAW_GUESS_DIFFICULTY_LABELS_VI: Readonly<Record<DrawGuessDifficulty, string>> = {
  easy: 'Dễ',
  medium: 'Trung bình',
  hard: 'Khó',
};

export interface DrawGuessOnlineWordPools {
  readonly nouns?: readonly string[];
  readonly idioms?: readonly string[];
}

export interface DrawGuessWordOption {
  readonly word: string;
  readonly difficulty: DrawGuessDifficulty;
  readonly drawerMaxPoints: number;
  readonly category: string;
}

export const VIETNAMESE_EASY_WORDS: readonly string[] = EASY_WORD_BANK;
export const VIETNAMESE_MEDIUM_WORDS: readonly string[] = MEDIUM_WORD_BANK;
export const VIETNAMESE_CA_DAO_HARD_WORDS: readonly string[] = HARD_WORD_BANK;

const PROFANITY_SINGLE_WORDS = new Set([
  'ỉa',
  'đái',
  'cứt',
  'địt',
  'đụ',
  'lồn',
  'cặc',
  'buồi',
  'dái',
  'đĩ',
  'điếm',
  'đéo',
  'vãi',
  'hiếp',
  'dâm',
  'sục',
  'nứng',
  'đần',
  'phò',
  'cave',
  'mả',
]);

const PROFANITY_PHRASES: readonly string[] = [
  'khốn nạn',
  'mẹ kiếp',
  'chó đẻ',
  'mất dạy',
  'làm tình',
  'gái bao',
  'kỹ nữ',
  'lõa lồ',
  'loã lồ',
  'khỏa thân',
  'khoả thân',
  'tự tử',
  'tự sát',
  'chết tiệt',
  'đồ chó',
  'ngu ngốc',
  'thằng ngu',
  'con đĩ',
  'cứt đái',
  'phân người',
  'tinh trùng',
  'âm đạo',
  'dương vật',
  'bú cu',
  'con điếm',
  'đồ điên',
  'làm đĩ',
  'thổ tả',
  'nhà thổ',
  'đánh đập',
  'giết người',
  'treo cổ',
  'mổ bụng',
  'cắt cổ',
  'bố láo',
  'láo toét',
  'vô lại',
  'đồ ngu',
  'lừa đảo',
  'hiếp dâm',
  'cưỡng hiếp',
  'loạn luân',
  'ấu dâm',
  'bán dâm',
  'mại dâm',
  'thủ dâm',
  'giao cấu',
  'giao hợp',
  'đái dầm',
  'ỉa chảy',
  'đồ khốn',
  'thằng khốn',
  'con khốn',
  'chết mẹ',
  'đm',
  'vcl',
  'vl',
  'cc',
  'địt mẹ',
  'đụ mẹ',
  'vãi lồn',
  'vãi cặc',
  'con cặc',
  'cái lồn',
  'mặt lồn',
  'ngu dốt',
  'hôi hám',
  'ghẻ lở',
  'chốc lở',
  'lở loét',
  'độc ác',
  'sát nhân',
  'tử hình',
  'tù nhân',
  'ngục tù',
  'nhà tù',
  'gái điếm',
  'gái nhảy',
  'gái gọi',
  'bầu bì',
  'đẻ rơi',
  'sinh đẻ',
  'nạo phá',
  'phá thai',
  'sảy thai',
  'kinh nguyệt',
  'băng vệ sinh',
  'bao cao su',
  'thuốc lắc',
  'ma túy',
  'ma tuý',
  'thuốc phiện',
  'cần sa',
  'hê rô in',
  'con hoang',
  'bất hiếu',
  'súc sinh',
  'đồ súc vật',
  'chó má',
  'mèo mả',
  'gà đồng',
  'ăn mày',
  'ăn xin',
  'chết đói',
  'đánh ghen',
  'ngoại tình',
  'hôn nhân',
  'ly hôn',
  'tự thiêu',
  'đầu độc',
];

export function isFamilyFriendlyVietnameseWord(raw: string): boolean {
  const lower = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!lower) return false;
  const tokens = lower.split(' ');
  for (const tok of tokens) {
    if (PROFANITY_SINGLE_WORDS.has(tok)) return false;
  }
  const padded = ` ${lower} `;
  for (const bad of PROFANITY_PHRASES) {
    if (padded.includes(` ${bad} `)) return false;
  }
  return true;
}

// Combinatorial pools for effectively unlimited (>20,000) unique Vietnamese phrases
const PROC_SUBJECTS: readonly string[] = [
  'mèo',
  'chó',
  'vịt',
  'gấu trúc',
  'khủng long',
  'phi hành gia',
  'cướp biển',
  'robot',
  'cá mập',
  'bạch tuộc',
  'chim cánh cụt',
  'ninja',
  'phù thủy',
  'siêu nhân',
  'đầu bếp',
  'bác sĩ',
  'ca sĩ',
  'chú hề',
  'tiên cá',
  'người tuyết',
  'con khỉ',
  'con thỏ',
  'con cáo',
  'con ếch',
  'con cua',
  'con rùa',
  'con cú',
  'nông dân',
  'học sinh',
  'thợ lặn',
  'công chúa',
  'hoàng tử',
  'thám tử',
  'ông già noel',
  'người ngoài hành tinh',
  'ma cà rồng',
];

const PROC_ACTIONS: readonly string[] = [
  'ăn phở',
  'uống trà sữa',
  'đạp xe',
  'lướt ván',
  'câu cá',
  'chơi guitar',
  'đá bóng',
  'ăn kem',
  'nhảy dù',
  'trồng cây',
  'ngủ gật',
  'đọc sách',
  'nấu ăn',
  'tắm biển',
  'trượt tuyết',
  'bắt bướm',
  'chụp ảnh',
  'uống cà phê',
  'ăn bánh mì',
  'lái tên lửa',
  'đánh cầu lông',
  'tưới hoa',
  'làm ảo thuật',
  'thả diều',
  'hát karaoke',
  'chơi game',
  'tập yoga',
  'bơi lội',
  'leo núi',
  'ăn dưa hấu',
];

const PROC_SETTINGS: readonly string[] = [
  'trên mặt trăng',
  'dưới mưa',
  'trên biển',
  'trong rừng',
  'giữa sa mạc',
  'trên mây',
  'trong bếp',
  'trên nóc nhà',
  'dưới đáy biển',
  'trong công viên',
  'trên núi lửa',
  'giữa lớp học',
  'trong thang máy',
  'ở bắc cực',
];

const PROC_ADJECTIVES: readonly string[] = [
  'bay',
  'khổng lồ',
  'tí hon',
  'bốc lửa',
  'băng giá',
  'cầu vồng',
  'đeo kính',
  'đội mũ',
  'biết nói',
  'máy móc',
  'thủy tinh',
  'vàng ròng',
  'đang khóc',
  'đang cười',
  'đang nhảy',
  'đang ngủ',
];

const PROC_NOUNS_EASY: readonly string[] = [
  'cái mũ',
  'bông hoa',
  'ngôi nhà',
  'cây kem',
  'quả táo',
  'chiếc xe',
  'đám mây',
  'con cá',
  'con mèo',
  'con gà',
  'quả bóng',
  'chiếc ô',
  'con vịt',
  'cái cốc',
  'hộp quà',
  'ngôi sao',
  'trái tim',
  'cây đàn',
  'bánh kem',
  'con bướm',
];

export function normalizeVietnameseGuess(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;
  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const ca = a[i - 1];
    for (let j = 1; j <= n; j += 1) {
      const cost = ca === b[j - 1] ? 0 : 1;
      curr[j] = Math.min((prev[j] ?? 0) + 1, (curr[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n] ?? Math.max(m, n);
}

export function classifyVietnameseGuess(
  guessRaw: string,
  secretWord: string,
): 'exact' | 'close' | 'miss' {
  const normGuess = normalizeVietnameseGuess(guessRaw);
  const normSecret = normalizeVietnameseGuess(secretWord);
  if (!normGuess || !normSecret) return 'miss';
  if (normGuess === normSecret) return 'exact';

  if (normGuess.length < 2) return 'miss';

  // Close edit distance (handles typos, missing 1-2 letters)
  const maxDist = normSecret.length <= 5 ? 1 : normSecret.length <= 12 ? 2 : 3;
  if (levenshtein(normGuess, normSecret) <= maxDist) {
    return 'close';
  }

  // Multi-word close match: strong substring or matching significant token (>= 3 chars)
  const minSubLen = Math.max(3, Math.ceil(normSecret.length * 0.55));
  if (
    normGuess.length >= minSubLen &&
    (normSecret.includes(normGuess) || normGuess.includes(normSecret))
  ) {
    return 'close';
  }

  const secretNoSpace = normSecret.replace(/\s+/g, '');
  const guessNoSpace = normGuess.replace(/\s+/g, '');
  if (guessNoSpace === secretNoSpace) {
    return 'exact';
  }
  if (levenshtein(guessNoSpace, secretNoSpace) <= maxDist) {
    return 'close';
  }

  const secretTokens = normSecret.split(' ').filter((t) => t.length >= 3);
  const guessTokens = normGuess.split(' ').filter((t) => t.length >= 3);
  if (secretTokens.length >= 2 && guessTokens.length >= 1) {
    let matchedTokens = 0;
    for (const gt of guessTokens) {
      if (secretTokens.some((st) => st === gt || levenshtein(st, gt) <= 1)) {
        matchedTokens += 1;
      }
    }
    const minMatched =
      secretTokens.length >= 4
        ? Math.ceil(secretTokens.length * 0.6)
        : Math.max(1, secretTokens.length - 1);
    if (matchedTokens >= minMatched) {
      return 'close';
    }
  }

  return 'miss';
}

export function computeMaxHintsForWord(secretWord: string): number {
  const nonSpaceCount = Array.from(secretWord).filter((ch) => ch !== ' ').length;
  if (nonSpaceCount <= 2) return 0;
  if (nonSpaceCount <= 4) return 1;
  if (nonSpaceCount <= 7) return 2;
  return 3;
}

export function buildHintRevealOrder(secretWord: string, seed: string): number[] {
  const indices: number[] = [];
  const chars = Array.from(secretWord);
  for (let i = 0; i < chars.length; i += 1) {
    if (chars[i] !== ' ') {
      indices.push(i);
    }
  }
  shuffleInPlace(indices, `${seed}:hints:${secretWord}`);
  return indices.slice(0, computeMaxHintsForWord(secretWord));
}

export function computeTargetHintCount(elapsedRatio: number, maxHints: number): number {
  if (maxHints <= 0) return 0;
  if (maxHints === 1) {
    return elapsedRatio >= 0.55 ? 1 : 0;
  }
  if (maxHints === 2) {
    if (elapsedRatio >= 0.72) return 2;
    if (elapsedRatio >= 0.45) return 1;
    return 0;
  }
  if (elapsedRatio >= 0.8) return Math.min(3, maxHints);
  if (elapsedRatio >= 0.62) return Math.min(2, maxHints);
  if (elapsedRatio >= 0.4) return 1;
  return 0;
}

export function formatMaskedWord(secretWord: string, revealedIndices: readonly number[]): string {
  const revealed = new Set(revealedIndices);
  return Array.from(secretWord)
    .map((ch, idx) => (ch === ' ' ? ' ' : revealed.has(idx) ? ch : '_'))
    .join(' ');
}

function generateProceduralWord(
  rng: () => number,
  difficulty: DrawGuessDifficulty,
  usedSet: ReadonlySet<string>,
): string {
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)]!;
  for (let attempt = 0; attempt < 24; attempt += 1) {
    let candidate = '';
    if (difficulty === 'easy') {
      candidate = `${pick(PROC_NOUNS_EASY)} ${pick(PROC_ADJECTIVES)}`;
    } else if (difficulty === 'medium') {
      candidate = `${pick(PROC_SUBJECTS)} ${pick(PROC_ACTIONS)}`;
    } else {
      candidate = `${pick(PROC_SUBJECTS)} ${pick(PROC_ACTIONS)} ${pick(PROC_SETTINGS)}`;
    }
    if (!usedSet.has(normalizeVietnameseGuess(candidate))) {
      return candidate;
    }
  }
  const fallback =
    difficulty === 'easy'
      ? `${pick(PROC_NOUNS_EASY)} ${pick(PROC_ADJECTIVES)}`
      : difficulty === 'medium'
        ? `${pick(PROC_SUBJECTS)} ${pick(PROC_ACTIONS)}`
        : `${pick(PROC_SUBJECTS)} ${pick(PROC_ACTIONS)} ${pick(PROC_SETTINGS)}`;
  return fallback;
}

function pickFromPool(
  rng: () => number,
  difficulty: DrawGuessDifficulty,
  curatedPool: readonly string[],
  onlineCandidatesRaw: readonly string[],
  usedSet: Set<string>,
): DrawGuessWordOption {
  const onlineCandidates = onlineCandidatesRaw.filter((w) => {
    const clean = w.trim().replace(/\s+/g, ' ');
    const n = normalizeVietnameseGuess(clean);
    if (!n || usedSet.has(n) || !isFamilyFriendlyVietnameseWord(clean)) return false;
    if (difficulty === 'easy') {
      const parts = clean.split(' ');
      return parts.length === 2 && clean.length >= 4 && clean.length <= 14;
    }
    if (difficulty === 'medium') {
      return clean.length >= 4 && clean.length <= 22;
    }
    return clean.length >= 8 && clean.length <= 48;
  });

  const curatedCandidates = curatedPool.filter((w) => !usedSet.has(normalizeVietnameseGuess(w)));

  const curatedCategory =
    difficulty === 'easy'
      ? 'Từ điển · Cơ bản'
      : difficulty === 'medium'
        ? 'Từ điển · Trung bình'
        : 'Ca dao / Thành ngữ';
  const onlineCategory = difficulty === 'hard' ? 'Ca dao · Từ điển Online' : 'Từ điển Online';
  const onlineChance = difficulty === 'easy' ? 0.3 : difficulty === 'medium' ? 0.4 : 0.35;

  let chosenWord: string | null = null;
  let category = curatedCategory;

  const roll = rng();
  if (onlineCandidates.length > 0 && roll < onlineChance) {
    chosenWord = onlineCandidates[Math.floor(rng() * onlineCandidates.length)]!;
    category = onlineCategory;
  } else if (curatedCandidates.length > 0) {
    chosenWord = curatedCandidates[Math.floor(rng() * curatedCandidates.length)]!;
    category = curatedCategory;
  } else if (onlineCandidates.length > 0) {
    chosenWord = onlineCandidates[Math.floor(rng() * onlineCandidates.length)]!;
    category = onlineCategory;
  }

  if (!chosenWord) {
    chosenWord = generateProceduralWord(rng, difficulty, usedSet);
    category = difficulty === 'hard' ? 'Ca dao · Mở rộng' : 'Từ điển · Mở rộng';
  }

  usedSet.add(normalizeVietnameseGuess(chosenWord));
  return {
    word: chosenWord,
    difficulty,
    drawerMaxPoints: DRAWER_POINTS_BY_DIFFICULTY[difficulty],
    category,
  };
}

export function pickWordChoicesForTurn(
  seed: string,
  usedNormalizedWords: readonly string[],
  onlinePools: DrawGuessOnlineWordPools = {},
): readonly [DrawGuessWordOption, DrawGuessWordOption, DrawGuessWordOption] {
  const rng = createMulberry32(seed);
  const usedSet = new Set(usedNormalizedWords.map((w) => normalizeVietnameseGuess(w)));
  const nouns = onlinePools.nouns ?? [];
  const idioms = onlinePools.idioms ?? [];

  const easy = pickFromPool(rng, 'easy', EASY_WORD_BANK, nouns, usedSet);
  const medium = pickFromPool(rng, 'medium', MEDIUM_WORD_BANK, nouns, usedSet);
  const hard = pickFromPool(rng, 'hard', HARD_WORD_BANK, idioms, usedSet);
  return [easy, medium, hard];
}
