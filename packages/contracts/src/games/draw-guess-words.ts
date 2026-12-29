import { z } from 'zod';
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

const EASY_WORDS: readonly string[] = [
  'con mèo',
  'con chó',
  'con gà',
  'con vịt',
  'con cá',
  'con heo',
  'con bò',
  'con voi',
  'con khỉ',
  'con thỏ',
  'con hổ',
  'con rùa',
  'con ếch',
  'con ong',
  'con bướm',
  'con cua',
  'con tôm',
  'con kiến',
  'con muỗi',
  'con rắn',
  'con chim',
  'con chuột',
  'con cừu',
  'con dê',
  'con ngựa',
  'quả táo',
  'quả cam',
  'quả chuối',
  'quả xoài',
  'quả nho',
  'quả lê',
  'quả dứa',
  'dưa hấu',
  'quả dâu',
  'quả bơ',
  'quả dừa',
  'quả đào',
  'quả chanh',
  'quả ớt',
  'cà chua',
  'cà rốt',
  'bắp cải',
  'khoai tây',
  'củ hành',
  'cây nấm',
  'mặt trời',
  'mặt trăng',
  'ngôi sao',
  'đám mây',
  'cơn mưa',
  'cầu vồng',
  'cây dừa',
  'hoa hồng',
  'hoa sen',
  'lá cây',
  'ngọn núi',
  'dòng sông',
  'bãi biển',
  'hòn đảo',
  'ngôi nhà',
  'cái bàn',
  'cái ghế',
  'cái giường',
  'cái tủ',
  'cái đèn',
  'cái quạt',
  'cái cốc',
  'cái bát',
  'đôi đũa',
  'cái thìa',
  'cái nĩa',
  'cái nồi',
  'cái chảo',
  'con dao',
  'cái kéo',
  'cây bút',
  'quyển vở',
  'quyển sách',
  'cái cặp',
  'cái thước',
  'cục tẩy',
  'cái mũ',
  'cái áo',
  'cái quần',
  'đôi giày',
  'đôi dép',
  'cái ô',
  'kính mắt',
  'đồng hồ',
  'chiếc nhẫn',
  'cái lược',
  'bàn chải',
  'cái gương',
  'cái gối',
  'cái chăn',
  'chìa khóa',
  'ổ khóa',
  'bức thư',
  'cái nón',
  'cái chuông',
  'ngọn nến',
  'bóng đèn',
  'cục pin',
  'xe đạp',
  'ô tô',
  'xe buýt',
  'máy bay',
  'tàu thủy',
  'con diều',
  'quả bóng',
  'cái trống',
  'cây đàn',
  'cái còi',
  'bánh mì',
  'bánh kem',
  'cây kem',
  'kẹo mút',
  'bát phở',
  'ly sữa',
  'trứng ốp',
  'xúc xích',
  'bánh chưng',
  'bánh bao',
  'bánh quy',
  'bỏng ngô',
  'viên bi',
  'con quay',
  'cái xô',
  'cây chổi',
  'cái thang',
  'cái búa',
  'cái cưa',
  'cái xẻng',
  'cây kim',
  'cuộn chỉ',
  'tờ tiền',
  'hộp quà',
  'trái tim',
  'bàn tay',
  'bàn chân',
  'đôi mắt',
  'cái mũi',
  'cái tai',
  'cái miệng',
  'cái răng',
  'bộ tóc',
  'sợi dây',
  'viên đá',
  'hộp sữa',
  'cái lọ',
];

const MEDIUM_WORDS: readonly string[] = [
  'cá mập',
  'cá heo',
  'cá voi',
  'bạch tuộc',
  'sứa biển',
  'chim cánh cụt',
  'khủng long',
  'gấu trúc',
  'gấu bắc cực',
  'hươu cao cổ',
  'tê giác',
  'hà mã',
  'cá sấu',
  'sư tử',
  'châu chấu',
  'bọ cạp',
  'tắc kè',
  'bồ câu',
  'chim công',
  'chim cú',
  'đại bàng',
  'sóc nâu',
  'lạc đà',
  'chuột túi',
  'nhím gai',
  'trà sữa',
  'bún chả',
  'bánh xèo',
  'bánh cuốn',
  'gỏi cuốn',
  'cơm tấm',
  'mì tôm',
  'lẩu thái',
  'gà rán',
  'khoai chiên',
  'cà phê',
  'nước dừa',
  'sinh tố',
  'bánh tét',
  'xôi gấc',
  'chè đậu',
  'bánh flan',
  'nem rán',
  'tàu hỏa',
  'tàu ngầm',
  'tên lửa',
  'trực thăng',
  'xe máy',
  'xe cứu hỏa',
  'xe cấp cứu',
  'xe tăng',
  'khinh khí cầu',
  'xích lô',
  'xe lu',
  'cần cẩu',
  'thuyền buồm',
  'ván trượt',
  'bác sĩ',
  'y tá',
  'giáo viên',
  'công an',
  'lính cứu hỏa',
  'đầu bếp',
  'phi công',
  'nông dân',
  'thợ xây',
  'thợ điện',
  'họa sĩ',
  'ca sĩ',
  'chú hề',
  'cướp biển',
  'nhà ảo thuật',
  'phi hành gia',
  'thợ lặn',
  'trọng tài',
  'nhà khoa học',
  'bệnh viện',
  'trường học',
  'công viên',
  'siêu thị',
  'sân bay',
  'nhà ga',
  'chùa một cột',
  'rạp phim',
  'bảo tàng',
  'sở thú',
  'kim tự tháp',
  'ngọn hải đăng',
  'cối xay gió',
  'lâu đài',
  'cầu treo',
  'thác nước',
  'núi lửa',
  'sa mạc',
  'bắc cực',
  'đá bóng',
  'cầu lông',
  'bóng rổ',
  'bóng bàn',
  'bơi lội',
  'leo núi',
  'trượt băng',
  'nhảy dây',
  'bắn cung',
  'câu cá',
  'đánh golf',
  'đấm bốc',
  'đua xe',
  'máy tính',
  'điện thoại',
  'tai nghe',
  'máy ảnh',
  'máy giặt',
  'tủ lạnh',
  'lò vi sóng',
  'máy hút bụi',
  'ti vi',
  'bàn ủi',
  'máy sấy',
  'kính hiển vi',
  'kính thiên văn',
  'la bàn',
  'nam châm',
  'kính lúp',
  'micro',
  'loa kéo',
  'đèn giao thông',
  'đèn lồng',
  'cây thông',
  'hoa hướng dương',
  'cây xương rồng',
  'bù nhìn',
  'người tuyết',
  'đàn guitar',
  'đàn piano',
  'cây sáo',
  'kèn đồng',
  'bàn cờ vua',
  'xúc xắc',
  'rút gỗ',
  'áo mưa',
  'khăn quàng',
  'găng tay',
  'khẩu trang',
];

const HARD_WORDS: readonly string[] = [
  'đàn gảy tai trâu',
  'nước đổ đầu vịt',
  'ếch ngồi đáy giếng',
  'bắt cá hai tay',
  'ăn quả nhớ kẻ trồng cây',
  'mò kim đáy biển',
  'vẽ rắn thêm chân',
  'đầu voi đuôi chuột',
  'cháy nhà ra mặt chuột',
  'treo đầu dê bán thịt chó',
  'ném đá giấu tay',
  'thầy bói xem voi',
  'nước đến chân mới nhảy',
  'lên voi xuống chó',
  'vịt hóa thiên nga',
  'gậy ông đập lưng ông',
  'đẽo cày giữa đường',
  'thùng rỗng kêu to',
  'đổ dầu vào lửa',
  'ăn cháo đá bát',
  'cá chậu chim lồng',
  'cành vàng lá ngọc',
  'câm như hến',
  'đứng núi này trông núi nọ',
  'như cá gặp nước',
  'chậm như rùa',
  'nhanh như chớp',
  'khỏe như trâu',
  'nhát như thỏ đế',
  'đắt như tôm tươi',
  'nhẹ như lông hồng',
  'nặng như chì',
  'rẻ như bèo',
  'đen như cột nhà cháy',
  'trắng như tuyết',
  'đỏ như gấc',
  'vàng như nghệ',
  'ngọt như mía lùi',
  'đắng như bồ hòn',
  'chua như giấm',
  'lạnh như tiền',
  'nóng như lửa',
  'mắt tròn mắt dẹt',
  'tay làm hàm nhai',
  'uống nước nhớ nguồn',
  'lá lành đùm lá rách',
  'một cây làm chẳng nên non',
  'có công mài sắt có ngày nên kim',
  'gần mực thì đen gần đèn thì sáng',
  'chó cắn áo rách',
  'mèo mù vớ cá rán',
  'cưỡi ngựa xem hoa',
  'chở củi về rừng',
  'dã tràng xe cát',
  'há miệng chờ sung',
  'kiến tha lâu cũng đầy tổ',
  'chim sa cá lặn',
  'cá nằm trên thớt',
  'trâu buộc ghét trâu ăn',
  'ngựa non háu đá',
  'một con ngựa đau cả tàu bỏ cỏ',
  'cháy thành vạ lây',
  'giậu đổ bìm leo',
  'tiền mất tật mang',
  'mất bò mới lo làm chuồng',
  'tránh vỏ dưa gặp vỏ dừa',
  'lửa thử vàng gian nan thử sức',
  'đi một ngày đàng học một sàng khôn',
  'tốt gỗ hơn tốt nước sơn',
  'cái nết đánh chết cái đẹp',
  'bán anh em xa mua láng giềng gần',
  'học thầy không tày học bạn',
  'không thầy đố mày làm nên',
  'nhất nước nhì phân tam cần tứ giống',
  'chuồn chuồn bay thấp thì mưa',
  'đêm tháng năm chưa nằm đã sáng',
  'cá lớn nuốt cá bé',
  'cõng rắn cắn gà nhà',
  'nuôi ong tay áo',
  'rút dây động rừng',
  'nhìn mặt bắt hình dong',
  'già néo đứt dây',
  'tham thì thâm',
  'dục tốc bất đạt',
  'vỏ quýt dày có móng tay nhọn',
  'máu chảy ruột mềm',
  'môi hở răng lạnh',
  'chị ngã em nâng',
  'con nhà tông không giống lông cũng giống cánh',
  'cha truyền con nối',
  'đồng cam cộng khổ',
  'bốn biển một nhà',
  'đèn nhà ai nấy rạng',
  'ăn chắc mặc bền',
  'cơm áo gạo tiền',
  'ăn cơm trước kẻng',
  'qua cầu rút ván',
  'vắt chanh bỏ vỏ',
  'chỉ tay năm ngón',
  'múa rìu qua mắt thợ',
  'góp gió thành bão',
  'tích tiểu thành đại',
  'nước chảy đá mòn',
  'mưa dầm thấm lâu',
  'rừng vàng biển bạc',
  'non xanh nước biếc',
  'lên thác xuống ghềnh',
  'chân cứng đá mềm',
  'một mũi tên trúng hai đích',
  'một công đôi việc',
  'đánh trống bỏ dùi',
  'vừa ăn cướp vừa la làng',
  'mật ngọt chết ruồi',
  'cẩn tắc vô áy náy',
  'người đẹp vì lụa lúa tốt vì phân',
  'đói cho sạch rách cho thơm',
  'giấy rách phải giữ lấy lề',
  'thuốc đắng dã tật',
  'sự thật mất lòng',
  'ăn vóc học hay',
  'lời nói chẳng mất tiền mua',
];

export const VIETNAMESE_CA_DAO_HARD_WORDS: readonly string[] = HARD_WORDS;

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
    if (!n || usedSet.has(n)) return false;
    if (difficulty === 'easy') {
      const parts = clean.split(' ');
      return parts.length === 2 && clean.length >= 4 && clean.length <= 14;
    }
    if (difficulty === 'medium') {
      return clean.length >= 4 && clean.length <= 22;
    }
    return clean.length >= 8 && clean.length <= 36;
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

  const easy = pickFromPool(rng, 'easy', EASY_WORDS, nouns, usedSet);
  const medium = pickFromPool(rng, 'medium', MEDIUM_WORDS, nouns, usedSet);
  const hard = pickFromPool(rng, 'hard', HARD_WORDS, idioms, usedSet);
  return [easy, medium, hard];
}
