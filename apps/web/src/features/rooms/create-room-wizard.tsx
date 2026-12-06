'use client';

import {
  CreateRoomRequestSchema,
  type GameCatalogItem,
  PLAY_MODE_CATALOG,
  type ParticipantFormat,
  PlayModeSchema,
  type PlayMode,
  type PlayerIdentity,
  ROOM_CREATION_WIZARD_STEPS,
  type RoomVisibility,
} from '@thanhgaming/contracts';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Layers,
  Loader2,
  Lock,
  LogIn,
  Swords,
  Timer,
  Trophy,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { ApiClientError, createRoom, fetchCompatibleGames, fetchMe } from '@/lib/api-client';
import { getPlayModeDescriptor } from '@/lib/env';
import { PARTICIPANT_FORMAT_LABELS, PLAY_MODE_LABELS } from '@/lib/labels';
import { subscribeAuthChanges } from '@/lib/supabase-auth';

const MODE_ICONS: Readonly<Record<PlayMode, typeof Swords>> = {
  head_to_head: Swords,
  elimination: Timer,
  score_attack: Trophy,
};

export function CreateRoomWizard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialModeParam = PlayModeSchema.safeParse(searchParams.get('mode'));

  const [step, setStep] = useState<1 | 2 | 3 | 4>(initialModeParam.success ? 2 : 1);
  const [selectedPlayMode, setSelectedPlayMode] = useState<PlayMode | null>(
    initialModeParam.success ? initialModeParam.data : null,
  );

  const [viewer, setViewer] = useState<PlayerIdentity | null>(null);
  const [isLoadingViewer, setIsLoadingViewer] = useState(true);

  const [catalogGames, setCatalogGames] = useState<readonly GameCatalogItem[]>([]);
  const [isLoadingGames, setIsLoadingGames] = useState(initialModeParam.success);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedGameVersionIds, setSelectedGameVersionIds] = useState<readonly string[]>([]);

  const [selectedFormat, setSelectedFormat] = useState<ParticipantFormat>(() =>
    initialModeParam.success
      ? (getPlayModeDescriptor(initialModeParam.data).typicalFormats[0] ?? 'solo')
      : 'one_vs_one',
  );

  const [roomName, setRoomName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<RoomVisibility>('private');
  const [password, setPassword] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(100);
  const [allowGuests, setAllowGuests] = useState(true);
  const [allowSpectators, setAllowSpectators] = useState(true);

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const syncViewer = async () => {
      try {
        const me = await fetchMe(controller.signal);
        setViewer(me);
      } catch {
        // Ignore viewer probe error until final submit
      } finally {
        setIsLoadingViewer(false);
      }
    };
    void syncViewer();
    const unsubscribe = subscribeAuthChanges(() => {
      void syncViewer();
    });
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!selectedPlayMode) {
      return;
    }

    const controller = new AbortController();
    void (async () => {
      try {
        const result = await fetchCompatibleGames(selectedPlayMode, undefined, controller.signal);
        setCatalogGames(result.items);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setCatalogError(
          err instanceof Error ? err.message : 'Không thể tải danh mục game tương thích.',
        );
      } finally {
        setIsLoadingGames(false);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [selectedPlayMode]);

  const toggleGameSelection = (gameVersionId: string) => {
    setSelectedGameVersionIds((prev) =>
      prev.includes(gameVersionId)
        ? prev.filter((id) => id !== gameVersionId)
        : [...prev, gameVersionId],
    );
  };

  const handleSelectModeAndAdvance = (mode: PlayMode) => {
    const descriptor = getPlayModeDescriptor(mode);
    setSelectedFormat(descriptor.typicalFormats[0] ?? 'solo');
    setSelectedGameVersionIds([]);
    if (mode !== selectedPlayMode) {
      setIsLoadingGames(true);
      setCatalogError(null);
    }
    setSelectedPlayMode(mode);
    setSubmitError(null);
    setStep(2);
  };

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    if (!selectedPlayMode) {
      setSubmitError('Vui lòng chọn loại hình chơi (playMode) ở Bước 1 trước khi tạo phòng.');
      setStep(1);
      return;
    }

    const parsed = CreateRoomRequestSchema.safeParse({
      playMode: selectedPlayMode,
      name: roomName,
      description,
      visibility,
      password,
      maxPlayers,
      allowGuests,
      allowSpectators,
    });

    if (!parsed.success) {
      setSubmitError(parsed.error.issues[0]?.message ?? 'Thông tin phòng chưa hợp lệ.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await createRoom(parsed.data);
      router.push(`/rooms/${created.id}`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setSubmitError(err.message);
      } else {
        setSubmitError('Không thể tạo phòng lúc này. Vui lòng thử lại.');
      }
      setIsSubmitting(false);
    }
  };

  const modeDescriptor = selectedPlayMode ? getPlayModeDescriptor(selectedPlayMode) : null;
  const requiresHostLogin = !isLoadingViewer && (!viewer || viewer.isGuest);

  return (
    <div className="space-y-6">
      {/* Host Authentication Notice */}
      {requiresHostLogin && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
          <div className="flex items-start gap-2.5 text-sm text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-semibold">Cần tài khoản Host để khởi tạo phòng</p>
              <p className="mt-0.5 text-xs text-amber-200/85">
                Phiên Khách (Guest) chỉ dùng để tham gia phòng có sẵn. Hãy đăng nhập tài khoản trước
                khi hoàn tất Bước 4.
              </p>
            </div>
          </div>
          <Link
            href={`/auth?next=${encodeURIComponent(
              selectedPlayMode ? `/rooms/new?mode=${selectedPlayMode}` : '/rooms/new',
            )}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-amber-400"
          >
            <LogIn className="h-3.5 w-3.5" />
            Đăng nhập Host ngay
          </Link>
        </div>
      )}

      {/* Stepper Header */}
      <ol className="grid gap-2.5 sm:grid-cols-4">
        {ROOM_CREATION_WIZARD_STEPS.map((item) => {
          const isActive = step === item.stepNumber;
          const isCompleted = step > item.stepNumber;
          const canJump =
            item.stepNumber === 1 || (selectedPlayMode !== null && item.stepNumber <= step);
          return (
            <li key={item.key}>
              <button
                type="button"
                disabled={!canJump}
                onClick={() => canJump && setStep(item.stepNumber)}
                className={`flex w-full items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                  isActive
                    ? 'border-indigo-400 bg-indigo-500/15 text-white'
                    : isCompleted
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/15'
                      : 'border-slate-800 bg-slate-900/50 text-slate-400'
                } disabled:cursor-not-allowed`}
              >
                <span
                  className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                    isActive
                      ? 'bg-indigo-500 text-white'
                      : isCompleted
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {isCompleted ? <CheckCircle2 className="h-3.5 w-3.5" /> : item.stepNumber}
                </span>
                <span className="truncate text-xs font-semibold">{item.titleVi}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {submitError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{submitError}</span>
        </div>
      )}

      {/* Step 1: Select PlayMode */}
      {step === 1 && (
        <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Bước 1: Chọn loại hình thi đấu (playMode)
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Quy tắc bất biến: <code>playMode</code> được chọn đầu tiên và khóa cố định cho toàn bộ
              phòng trong MVP.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {PLAY_MODE_CATALOG.map((mode) => {
              const Icon = MODE_ICONS[mode.playMode];
              const isSelected = selectedPlayMode === mode.playMode;
              return (
                <button
                  key={mode.playMode}
                  type="button"
                  onClick={() => handleSelectModeAndAdvance(mode.playMode)}
                  className={`flex flex-col justify-between rounded-2xl border p-5 text-left transition ${
                    isSelected
                      ? 'border-indigo-400 bg-indigo-500/15'
                      : 'border-slate-800 bg-slate-950/60 hover:border-indigo-400/60 hover:bg-slate-900'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
                        <Icon className="h-5 w-5" />
                      </span>
                      <code className="rounded bg-slate-900 px-2 py-0.5 text-[11px] text-indigo-300">
                        {mode.playMode}
                      </code>
                    </div>
                    <h3 className="text-base font-bold text-white">{mode.labelVi}</h3>
                    <p className="text-xs leading-relaxed text-slate-300">{mode.summaryVi}</p>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-800 pt-3 text-xs font-semibold text-indigo-300">
                    <span>Engine: {mode.engine}</span>
                    <ArrowRight className="h-4 w-4" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Step 2: Filter Compatible Games */}
      {step === 2 && modeDescriptor && (
        <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">
                Bước 2: Danh mục game tương thích ({modeDescriptor.labelVi})
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Truy vấn trực tiếp <code>GET /api/v1/games?playMode={modeDescriptor.playMode}</code>
                .
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Đổi loại hình chơi
            </button>
          </div>

          {isLoadingGames ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-5 text-sm text-slate-300">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-400" />
              Đang lọc danh mục game tương thích từ máy chủ...
            </div>
          ) : catalogError ? (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
              {catalogError}
            </div>
          ) : catalogGames.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {catalogGames.map((game) => {
                const checked = selectedGameVersionIds.includes(game.gameVersionId);
                return (
                  <button
                    key={game.gameVersionId}
                    type="button"
                    onClick={() => toggleGameSelection(game.gameVersionId)}
                    className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition ${
                      checked
                        ? 'border-indigo-400 bg-indigo-500/15'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="font-semibold text-white">{game.name}</span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                        v{game.version}
                      </span>
                    </div>
                    {game.description && (
                      <p className="text-xs text-slate-400">{game.description}</p>
                    )}
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {game.supportedFormats.map((fmt) => (
                        <span
                          key={fmt}
                          className="rounded bg-slate-900 px-2 py-0.5 text-[11px] text-indigo-300"
                        >
                          {PARTICIPANT_FORMAT_LABELS[fmt]}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-5">
              <p className="text-sm font-medium text-slate-200">
                Hiện chưa có phiên bản game nào được xuất bản trong cơ sở dữ liệu cho loại hình{' '}
                <strong>{modeDescriptor.labelVi}</strong> (Milestone M1).
              </p>
              <p className="text-xs leading-relaxed text-slate-400">
                Các module game thực tế (
                {modeDescriptor.roadmapGames.map((g) => g.displayName).join(', ')}) sẽ được nạp và
                gắn vào từng vòng đấu ở Milestone M3–M5. Bạn vẫn có thể tiếp tục khởi tạo sảnh phòng
                với <code>playMode = {modeDescriptor.playMode}</code> được khóa sẵn.
              </p>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400"
            >
              Tiếp tục cấu hình Format
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* Step 3: Participant Format & Engine Rules */}
      {step === 3 && modeDescriptor && (
        <section className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">
                Bước 3: Định dạng người tham gia &amp; Khung luật vòng đấu
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                <code>participantFormat</code> tách biệt hoàn toàn với <code>playMode</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Quay lại Bước 2
            </button>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Định dạng người tham gia dự kiến cho các vòng đấu
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              {modeDescriptor.typicalFormats.map((fmt) => {
                const isSelected = selectedFormat === fmt;
                return (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setSelectedFormat(fmt)}
                    className={`rounded-xl border p-3.5 text-left transition ${
                      isSelected
                        ? 'border-indigo-400 bg-indigo-500/15 text-white'
                        : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <p className="text-sm font-semibold">{PARTICIPANT_FORMAT_LABELS[fmt]}</p>
                    <code className="mt-1 block text-[11px] text-indigo-300">{fmt}</code>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 sm:grid-cols-2">
            <div className="flex items-start gap-2.5">
              <Layers className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
              <div>
                <p className="text-xs font-semibold text-white">Engine vận hành vòng đấu</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  <code>{modeDescriptor.engine}</code> · Kiểu vòng:{' '}
                  <code>{modeDescriptor.expectedStageType}</code>
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <div>
                <p className="text-xs font-semibold text-white">Xác thực kết quả</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  {modeDescriptor.verificationSummaryVi}
                </p>
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={() => setStep(4)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-400"
            >
              Tiếp tục nhập thông tin phòng
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* Step 4: Room Info & Submit */}
      {step === 4 && selectedPlayMode && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-white">
                Bước 4: Thông tin sảnh phòng &amp; Khởi tạo
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Loại hình khóa cố định:{' '}
                <strong className="text-indigo-300">{PLAY_MODE_LABELS[selectedPlayMode]}</strong> (
                <code>{selectedPlayMode}</code>) · Định dạng ưu tiên:{' '}
                <span>{PARTICIPANT_FORMAT_LABELS[selectedFormat]}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Quay lại Bước 3
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="room-name" className="block text-xs font-medium text-slate-300">
                Tên phòng thi đấu *
              </label>
              <input
                id="room-name"
                type="text"
                required
                maxLength={120}
                placeholder="VD: Giải Vô Địch Cờ Caro Tuần 1"
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="room-description"
                className="block text-xs font-medium text-slate-300"
              >
                Mô tả / Ghi chú cho người chơi (tùy chọn)
              </label>
              <textarea
                id="room-description"
                rows={2}
                maxLength={2000}
                placeholder="Thông báo thời gian điểm danh, thể lệ giải thưởng..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white outline-none transition focus:border-indigo-400"
              />
            </div>

            <div>
              <label htmlFor="room-visibility" className="block text-xs font-medium text-slate-300">
                Chế độ hiển thị phòng
              </label>
              <select
                id="room-visibility"
                value={visibility}
                onChange={(e) => {
                  const val = e.target.value;
                  setVisibility(val === 'public' || val === 'unlisted' ? val : 'private');
                }}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
              >
                <option value="private">Riêng tư (chỉ thành viên xem được sảnh)</option>
                <option value="unlisted">Không niêm yết (vào bằng mã phòng)</option>
                <option value="public">Công khai (ai có link đều xem được sảnh)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="room-max-players"
                className="block text-xs font-medium text-slate-300"
              >
                Sức chứa người chơi tối đa (1–10.000)
              </label>
              <input
                id="room-max-players"
                type="number"
                min={1}
                max={10000}
                required
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value))}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="room-password" className="block text-xs font-medium text-slate-300">
                Mật khẩu vào phòng (tùy chọn — tối thiểu 4 ký tự, băm Argon2id trên server)
              </label>
              <input
                id="room-password"
                type="password"
                minLength={4}
                maxLength={128}
                autoComplete="new-password"
                placeholder="Để trống nếu chỉ cần mã phòng 6 ký tự"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white outline-none transition focus:border-indigo-400"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={allowGuests}
                onChange={(e) => setAllowGuests(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
              />
              <span>Cho phép người chơi Khách (Guest) tham gia không cần tài khoản</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={allowSpectators}
                onChange={(e) => setAllowSpectators(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-indigo-500"
              />
              <span>Cho phép Khán giả (Spectator) vào theo dõi</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="submit"
              disabled={isSubmitting || requiresHostLogin}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Tạo phòng thi đấu
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
