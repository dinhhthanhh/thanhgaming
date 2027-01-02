import {
  type DrawAndGuessAuthoritativeState,
  type DrawCanvasCommand,
  type DrawStrokePoint,
  createMulberry32,
  normalizeVietnameseGuess,
} from '@thanhgaming/contracts';

// A 100 × 65 sketch grid maps onto the same normalized strokes used by human drawers.
type Stroke = Extract<DrawCanvasCommand, { kind: 'stroke' }>;
const blue = '#2563eb',
  ink = '#243555',
  red = '#e13c59',
  gold = '#ed920c',
  green = '#059669',
  pink = '#db4c9d';

function line(color: string, ...xy: number[]): Stroke {
  const points: DrawStrokePoint[] = [];
  for (let i = 0; i < xy.length; i += 2)
    points.push([Math.round(xy[i]! * 10), Math.round((xy[i + 1]! * 1000) / 65)]);
  return { kind: 'stroke', color, size: 10, tool: 'brush', points };
}

function arc(color: string, x: number, y: number, rx: number, ry = rx, start = 0, end = 2): Stroke {
  const coords: number[] = [];
  for (let n = 0; n <= 36; n++) {
    const angle = Math.PI * (start + ((end - start) * n) / 36);
    coords.push(x + rx * Math.cos(angle), y + ry * Math.sin(angle));
  }
  return line(color, ...coords);
}

function box(color: string, x: number, y: number, w: number, h: number): Stroke {
  return line(color, x, y, x + w, y, x + w, y + h, x, y + h, x, y);
}

function face(smile: boolean) {
  return [
    arc(gold, 50, 32, 24),
    arc(ink, 42, 26, 1),
    arc(ink, 58, 26, 1),
    smile ? arc(red, 50, 35, 12, 9, 0, 1) : arc(red, 50, 46, 11, 7, 1, 2),
  ];
}

const cloud = () => [
  arc(blue, 36, 26, 10, 10, 0.5, 1.5),
  arc(blue, 50, 16, 14, 11, 1, 2),
  arc(blue, 64, 26, 10, 10, 1.5, 2.5),
  line(blue, 36, 36, 64, 36),
];
const sketches: Readonly<Record<string, () => Stroke[]>> = {
  'ngôi nhà': () => [
    box(blue, 28, 26, 44, 30),
    line(red, 22, 26, 50, 6, 78, 26, 22, 26),
    box(ink, 45, 40, 10, 16),
    box(gold, 32, 33, 8, 8),
    box(gold, 60, 33, 8, 8),
  ],
  'cái bàn': () => [box(gold, 17, 21, 66, 6), box(ink, 22, 27, 5, 27), box(ink, 73, 27, 5, 27)],
  'cái ghế': () => [box(blue, 32, 9, 5, 46), box(blue, 37, 30, 30, 6), box(blue, 62, 36, 5, 19)],
  'cây thông': () => [
    box(gold, 47, 48, 6, 11),
    line(
      green,
      50,
      5,
      65,
      22,
      58,
      22,
      69,
      35,
      61,
      35,
      76,
      49,
      24,
      49,
      39,
      35,
      31,
      35,
      42,
      22,
      35,
      22,
      50,
      5,
    ),
  ],
  'mặt trời': () => [
    arc(gold, 50, 32, 15),
    ...Array.from({ length: 12 }, (_, n) => {
      const a = (n * Math.PI) / 6,
        x = Math.cos(a),
        y = Math.sin(a);
      return line(gold, 50 + x * 20, 32 + y * 20, 50 + x * 26, 32 + y * 26);
    }),
  ],
  'mặt trăng': () => [
    arc(gold, 50, 32, 23, 23, 0.35, 1.65),
    arc(gold, 62, 32, 17, 20.5, 0.52, 1.48),
  ],
  'ngôi sao': () => [
    line(
      gold,
      50,
      5,
      57,
      23,
      78,
      23,
      61,
      36,
      68,
      56,
      50,
      44,
      32,
      56,
      39,
      36,
      22,
      23,
      43,
      23,
      50,
      5,
    ),
  ],
  'đám mây': cloud,
  'cơn mưa': () => [...cloud(), ...[34, 43, 52, 61, 70].map((x) => line(blue, x, 42, x - 4, 53))],
  'cầu vồng': () =>
    [red, gold, green, blue, pink].map((color, i) =>
      arc(color, 50, 50, 36 - i * 4, 36 - i * 4, 1, 2),
    ),
  'tia sét': () => [line(gold, 48, 7, 65, 7, 51, 27, 68, 27, 37, 59, 46, 35, 32, 35, 48, 7)],
  'trái tim': () => [
    arc(red, 37, 23, 13, 13, 1, 2),
    arc(red, 63, 23, 13, 13, 1, 2),
    line(red, 24, 23, 26, 32, 50, 55, 74, 32, 76, 23),
  ],
  'bông hoa': () => [
    line(green, 50, 30, 50, 59),
    arc(green, 58, 48, 8, 3),
    ...Array.from({ length: 6 }, (_, n) =>
      arc(pink, 50 + 12 * Math.cos((n * Math.PI) / 3), 24 + 12 * Math.sin((n * Math.PI) / 3), 6),
    ),
    arc(gold, 50, 24, 6),
  ],
  'mặt cười': () => face(true),
  'mặt buồn': () => face(false),
  'con mèo': () => [
    line(ink, 28, 32, 28, 8, 42, 20, 58, 20, 72, 8, 72, 32),
    arc(ink, 50, 32, 22, 21, 0, 1),
    arc(ink, 41, 30, 1),
    arc(ink, 59, 30, 1),
    line(pink, 47, 36, 53, 36, 50, 39, 47, 36),
    line(ink, 16, 35, 38, 39, 16, 45),
    line(ink, 84, 35, 62, 39, 84, 45),
  ],
  'con cá': () => [
    arc(blue, 44, 32, 25, 15),
    line(gold, 68, 32, 84, 17, 84, 47, 68, 32),
    arc(ink, 30, 29, 2),
    arc(blue, 32, 32, 9, 13, -0.4, 0.4),
  ],
  'thuyền buồm': () => [
    line(blue, 16, 43, 84, 43, 72, 54, 28, 54, 16, 43),
    line(red, 48, 43, 48, 6, 72, 36, 48, 36),
    line(gold, 42, 16, 26, 36, 42, 36, 42, 16),
  ],
  'xe đạp': () => [
    arc(ink, 26, 43, 12),
    arc(ink, 74, 43, 12),
    line(blue, 26, 43, 48, 43, 64, 24, 39, 24, 26, 43),
    line(blue, 48, 43, 36, 16),
    line(ink, 30, 16, 42, 16),
    line(blue, 74, 43, 60, 13, 71, 13),
  ],
  'ô tô': () => [
    line(blue, 17, 43, 17, 29, 28, 29, 39, 15, 61, 15, 72, 29, 83, 29, 83, 43, 77, 43),
    line(blue, 28, 29, 72, 29),
    line(blue, 50, 15, 50, 29),
    arc(ink, 30, 43, 7),
    arc(ink, 70, 43, 7),
    line(blue, 17, 43, 23, 43),
    line(blue, 37, 43, 63, 43),
  ],
  'cái ô': () => [
    arc(red, 50, 31, 30, 22, 1, 2),
    line(red, 20, 31, 80, 31),
    line(ink, 50, 31, 50, 52),
    arc(ink, 44, 52, 6, 6, 0, 1),
  ],
  'con diều': () => [
    line(blue, 50, 5, 69, 21, 50, 45, 31, 21, 50, 5),
    line(red, 31, 21, 69, 21),
    line(red, 50, 5, 50, 45, 44, 50, 51, 54, 44, 61),
  ],
  'cái thang': () => [
    line(ink, 37, 8, 37, 57),
    line(ink, 63, 8, 63, 57),
    ...[13, 23, 33, 43, 53].map((y) => line(gold, 37, y, 63, y)),
  ],
  'cái búa': () => [box(gold, 47, 23, 6, 35), box(ink, 28, 11, 44, 12)],
  'đồng hồ': () => [
    arc(blue, 50, 32, 24),
    line(ink, 50, 16, 50, 32, 61, 38),
    line(red, 50, 32, 39, 43),
    line(ink, 50, 9, 50, 12),
    line(ink, 50, 52, 50, 55),
    line(ink, 27, 32, 30, 32),
    line(ink, 70, 32, 73, 32),
  ],
  'ngọn nến': () => [
    box(red, 42, 27, 16, 30),
    line(ink, 50, 27, 50, 20),
    line(gold, 50, 5, 44, 15, 45, 20, 50, 23, 55, 20, 56, 15, 50, 5),
  ],
  'bóng bay': () => [
    arc(red, 50, 23, 15, 18),
    line(red, 50, 41, 47, 45, 53, 45, 50, 41),
    line(ink, 50, 45, 54, 49, 49, 54, 54, 60),
  ],
  'kẹo mút': () => [
    line(ink, 50, 36, 50, 58),
    arc(pink, 50, 22, 15),
    arc(gold, 50, 22, 9, 9, 0, 1.7),
    arc(red, 50, 22, 4),
  ],
  'cây kem': () => [
    line(gold, 35, 24, 50, 57, 65, 24, 35, 24),
    arc(pink, 50, 24, 15, 16, 1, 2),
    line(gold, 46, 24, 55, 45),
    line(gold, 56, 24, 45, 45),
  ],
  'đèn giao thông': () => [
    box(ink, 40, 5, 20, 47),
    line(ink, 50, 52, 50, 60),
    arc(red, 50, 14, 5),
    arc(gold, 50, 28, 5),
    arc(green, 50, 42, 5),
  ],
  'máy tính': () => [
    box(blue, 21, 10, 58, 34),
    line(ink, 50, 44, 50, 52),
    line(ink, 36, 52, 64, 52),
    box(ink, 21, 56, 58, 5),
  ],
  'điện thoại': () => [
    box(ink, 36, 5, 28, 55),
    box(blue, 39, 12, 22, 38),
    arc(ink, 50, 55, 1.5),
    line(ink, 48, 8, 52, 8),
  ],
  'bức thư': () => [
    box(blue, 18, 13, 64, 38),
    line(blue, 18, 13, 50, 36, 82, 13),
    line(blue, 18, 51, 43, 31),
    line(blue, 82, 51, 57, 31),
  ],
  'lá cờ': () => [
    line(ink, 30, 6, 30, 58),
    box(red, 31, 9, 41, 26),
    line(gold, 51, 13, 56, 29, 43, 19, 59, 19, 46, 29, 51, 13),
  ],
  'bánh kem': () => [
    box(pink, 23, 31, 54, 22),
    line(red, 23, 39, 77, 39),
    line(blue, 16, 54, 84, 54),
    ...[36, 50, 64].flatMap((x) => [line(blue, x, 30, x, 19), arc(gold, x, 13, 1.5, 3)]),
  ],
  'cây nấm': () => [
    box(gold, 43, 32, 14, 23),
    arc(red, 50, 32, 26, 23, 1, 2),
    line(red, 24, 32, 76, 32),
    arc(red, 50, 16, 3),
    arc(red, 38, 24, 3),
    arc(red, 62, 24, 3),
  ],
  'kính mắt': () => [
    arc(ink, 34, 34, 13),
    arc(ink, 66, 34, 13),
    line(ink, 47, 32, 53, 32),
    line(ink, 21, 34, 13, 19),
    line(ink, 79, 34, 87, 19),
  ],
  'quả bóng rổ': () => [
    arc(gold, 50, 32, 24),
    line(ink, 26, 32, 74, 32),
    line(ink, 50, 8, 50, 56),
    arc(ink, 31, 32, 11, 18, -0.5, 0.5),
    arc(ink, 69, 32, 11, 18, 0.5, 1.5),
  ],
  'cà rốt': () => [
    line(gold, 36, 18, 64, 18, 50, 58, 36, 18),
    line(gold, 40, 29, 49, 29),
    line(gold, 55, 41, 50, 41),
    line(green, 39, 9, 50, 17, 50, 5),
    line(green, 61, 9, 50, 17),
  ],
  'ngọn núi': () => [
    line(blue, 13, 53, 45, 8, 75, 53, 13, 53),
    line(blue, 58, 27, 66, 16, 88, 53, 75, 53),
    line(blue, 33, 25, 41, 21, 47, 26, 52, 21, 56, 25),
  ],
  'tên lửa': () => [
    line(blue, 50, 4, 40, 19, 40, 46, 60, 46, 60, 19, 50, 4),
    arc(blue, 50, 25, 5),
    line(red, 40, 30, 30, 49, 40, 43),
    line(red, 60, 30, 70, 49, 60, 43),
    line(gold, 44, 49, 50, 60, 56, 49),
  ],
  'hộp quà': () => [
    box(red, 28, 25, 44, 31),
    box(red, 25, 18, 50, 7),
    line(gold, 50, 18, 50, 56),
    arc(gold, 42, 12, 8, 5),
    arc(gold, 58, 12, 8, 5),
  ],
  'kính lúp': () => [
    arc(blue, 42, 26, 18),
    line(ink, 55, 39, 75, 58),
    arc(blue, 42, 26, 12, 12, 1, 1.4),
  ],
  'mũi tên': () => [line(blue, 18, 32, 82, 32), line(blue, 64, 14, 82, 32, 64, 50)],
  'hình tròn': () => [arc(blue, 50, 32, 23)],
  'hình vuông': () => [box(blue, 28, 10, 44, 44)],
  'hình tam giác': () => [line(green, 50, 9, 77, 55, 23, 55, 50, 9)],
  'hình chữ nhật': () => [box(blue, 16, 15, 68, 34)],
  'hình thoi': () => [line(red, 50, 10, 86, 32, 50, 54, 14, 32, 50, 10)],
  'hình bầu dục': () => [arc(green, 50, 32, 35, 18)],
  'dấu cộng': () => [line(blue, 50, 11, 50, 53), line(blue, 29, 32, 71, 32)],
  'dấu nhân': () => [line(blue, 31, 13, 69, 51), line(blue, 31, 51, 69, 13)],
  'dấu chia': () => [line(blue, 29, 32, 71, 32), arc(blue, 50, 18, 2), arc(blue, 50, 46, 2)],
  'dấu bằng': () => [line(blue, 28, 24, 72, 24), line(blue, 28, 40, 72, 40)],
  'dấu chấm than': () => [line(red, 50, 9, 50, 41), arc(red, 50, 53, 2)],
};

const prompts = Object.keys(sketches);

export function prepareBotPrompt(
  state: DrawAndGuessAuthoritativeState,
): DrawAndGuessAuthoritativeState {
  const start = Math.floor(
    createMulberry32(state.seed + ':sketch:' + state.turnIndex)() * prompts.length,
  );
  const used = new Set(state.usedWordsNormalized);
  const pick = (skip: Set<string>) => {
    for (let i = 0; i < prompts.length; i++) {
      const candidate = prompts[(start + i) % prompts.length]!;
      if (!skip.has(normalizeVietnameseGuess(candidate))) return candidate;
    }
    return undefined;
  };
  // More sketches than total turns. If all were offered, reuse only skipped options.
  const word =
    pick(used) ??
    pick(new Set(state.turnHistory.map((turn) => normalizeVietnameseGuess(turn.word))))!;
  const [easy, medium, hard] = state.wordChoices;
  return { ...state, wordChoices: [{ ...easy, word }, medium, hard] };
}

export function getBotDrawing(word: string | null): Stroke[] {
  return word && Object.hasOwn(sketches, word) ? sketches[word]!() : [];
}
