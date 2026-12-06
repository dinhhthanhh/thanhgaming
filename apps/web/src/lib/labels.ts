import type {
  ParticipantFormat,
  PlayMode,
  RoomMemberRole,
  RoomMemberStatus,
  RoomStatus,
  RoomVisibility,
  StageStatus,
} from '@thanhgaming/contracts';

export const PLAY_MODE_LABELS: Readonly<Record<PlayMode, string>> = {
  head_to_head: 'Đối kháng trực tiếp',
  elimination: 'Vượt ải loại dần',
  score_attack: 'Đua điểm cao',
};

export const PARTICIPANT_FORMAT_LABELS: Readonly<Record<ParticipantFormat, string>> = {
  solo: 'Chơi cá nhân',
  one_vs_one: 'Đấu 1 chọi 1',
  two_vs_two: 'Đấu đội 2v2',
  free_for_all: 'Đấu tự do nhiều người',
  team_vs_team: 'Đấu theo đội',
};

export const ROOM_ROLE_LABELS: Readonly<Record<RoomMemberRole, string>> = {
  owner: 'Chủ phòng',
  co_host: 'Phó phòng',
  referee: 'Trọng tài',
  player: 'Người chơi',
  spectator: 'Khán giả',
};

export const ROOM_STATUS_LABELS: Readonly<Record<RoomStatus, string>> = {
  draft: 'Đang chuẩn bị',
  waiting: 'Đang chờ người chơi',
  running: 'Đang thi đấu',
  finished: 'Đã kết thúc',
  cancelled: 'Đã đóng phòng',
  expired: 'Hết thời gian',
};

export const ROOM_VISIBILITY_LABELS: Readonly<Record<RoomVisibility, string>> = {
  private: 'Phòng kín (cần mã)',
  unlisted: 'Vào bằng mã phòng',
  public: 'Phòng mở công khai',
};

export const MEMBER_STATUS_LABELS: Readonly<Record<RoomMemberStatus, string>> = {
  active: 'Trong phòng',
  left: 'Đã rời phòng',
  kicked: 'Được mời ra',
  banned: 'Đã chặn',
};

export const STAGE_STATUS_LABELS: Readonly<Record<StageStatus, string>> = {
  draft: 'Chưa bắt đầu',
  ready: 'Sẵn sàng mở vòng',
  countdown: 'Đang đếm ngược',
  running: 'Đang diễn ra',
  paused: 'Tạm dừng',
  closing: 'Đang tổng kết',
  completed: 'Đã có kết quả',
  cancelled: 'Đã hủy vòng',
};
