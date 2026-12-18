export interface TeamRow {
  id: string;
  name: string;
  founder_id: string;
  invite_code: string;
  created_at: number;
  updated_at: number;
}

export interface TeamMemberRow {
  team_id: string;
  user_id: string;
  joined_at: number;
}

export interface TeamMemberAvatar {
  initial: string;
  bgColor: string;
}

export interface TeamMemberSummary {
  id: string;
  displayName: string | null;
  avatar: TeamMemberAvatar;
}

export interface TeamResponse {
  id: string;
  name: string;
  founderId: string;
  isFounder: boolean;
  inviteCode: string;
  createdAt: number;
  members: TeamMemberSummary[];
}

export interface TeamListResponse {
  teams: TeamResponse[];
}

export interface NewTeamRow {
  id: string;
  name: string;
  founderId: string;
  inviteCode: string;
  createdAt: number;
  updatedAt: number;
}

export interface NewTeamMemberRow {
  teamId: string;
  userId: string;
  joinedAt: number;
}
