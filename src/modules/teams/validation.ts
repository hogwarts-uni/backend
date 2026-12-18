import { ApiError } from "../../lib/api-error";

export const MAX_TEAM_NAME_LENGTH = 40;
export const MAX_INVITE_CODE_LENGTH = 32;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseTeamName(value: unknown): string {
  if (!isRecord(value) || typeof value.name !== "string") {
    throw new ApiError(400, "invalid-request", "name is required");
  }
  const name = value.name.trim().replace(/\s+/g, " ");
  if (name.length === 0) {
    throw new ApiError(400, "invalid-request", "Team name must not be empty");
  }
  if (name.length > MAX_TEAM_NAME_LENGTH) {
    throw new ApiError(
      400,
      "invalid-request",
      `Team name must be at most ${MAX_TEAM_NAME_LENGTH} characters`,
    );
  }
  return name;
}

export function parseInviteCode(value: unknown): string {
  if (!isRecord(value) || typeof value.inviteCode !== "string") {
    throw new ApiError(400, "invalid-request", "inviteCode is required");
  }
  const inviteCode = value.inviteCode.trim().toUpperCase();
  if (inviteCode.length === 0) {
    throw new ApiError(400, "invalid-request", "Invite code must not be empty");
  }
  if (inviteCode.length > MAX_INVITE_CODE_LENGTH) {
    throw new ApiError(400, "invalid-request", "Invite code is too long");
  }
  return inviteCode;
}
