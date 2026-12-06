import type {
  ParticipantFormat,
  PlayMode,
  RoomMemberRole,
  RoomMemberStatus,
  RoomStatus,
  RoomVisibility,
} from '@thanhgaming/contracts';

export const PLAY_MODE_LABELS: Readonly<Record<PlayMode, string>> = {
  head_to_head: 'Đối kháng',
  elimination: 'Loại dần',
  score_attack: 'Thi đấu tính điểm',
};

export const PARTICIPANT_FORMAT_LABELS: Readonly<Record<ParticipantFormat, string>> = {
  solo: 'Cá nhân (Solo)',
  one_vs_one: '1 đấu 1 (1v1)',
  two_vs_two: '2 đấu 2 (2v2)',
  free_for_all: 'Hỗn chiến (FFA)',
  team_vs_team: 'Đội đấu Đội',
};

export const ROOM_ROLE_LABELS: Readonly<Record<RoomMemberRole, string>> = {
  owner: 'Chủ phòng (Host)',
  co_host: 'Đồng quản trị (Co-host)',
  referee: 'Trọng tài',
  player: 'Người chơi',
  spectator: 'Khán giả',
};

export const ROOM_STATUS_LABELS: Readonly<Record<RoomStatus, string>> = {
  draft: 'Bản nháp',
  waiting: 'Sảnh chờ',
  running: 'Đang thi đấu',
  finished: 'Đã kết thúc',
  cancelled: 'Đã đóng',
  expired: 'Hết hạn',
};

export const ROOM_VISIBILITY_LABELS: Readonly<Record<RoomVisibility, string>> = {
  private: 'Riêng tư',
  unlisted: 'Không niêm yết (Unlisted)',
  public: 'Công khai',
};

export const MEMBER_STATUS_LABELS: Readonly<Record<RoomMemberStatus, string>> = {
  active: 'Đang tham gia',
  left: 'Đã rời phòng',
  kicked: 'Đã mời ra',
  banned: 'Đã cấm',
};
