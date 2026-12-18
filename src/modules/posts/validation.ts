import { ApiError } from "../../lib/api-error";
import {
  MEAL_TYPES,
  type CreatePostInput,
  type Cursor,
  type MealType,
} from "./types";

export const MAX_PHOTOS_PER_POST = 9;
export const MAX_CALORIES_PER_PHOTO = 10000;
export const DEFAULT_POST_LIMIT = 20;
export const MAX_POST_LIMIT = 50;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseMealType(value: unknown): MealType | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (
    typeof value !== "string" ||
    !MEAL_TYPES.includes(value as MealType)
  ) {
    throw new ApiError(
      400,
      "invalid-request",
      `mealType must be one of: ${MEAL_TYPES.join(", ")}`,
    );
  }
  return value as MealType;
}

export function parseCreatePostInput(value: unknown): CreatePostInput {
  if (!isRecord(value)) {
    throw new ApiError(400, "invalid-request", "Request body must be a JSON object");
  }
  const mealType = parseMealType(value.mealType);
  const rawPhotos = value.photos;
  if (!Array.isArray(rawPhotos)) {
    throw new ApiError(400, "invalid-request", "photos must be an array");
  }
  if (rawPhotos.length < 1 || rawPhotos.length > MAX_PHOTOS_PER_POST) {
    throw new ApiError(
      400,
      "invalid-request",
      `photos must contain between 1 and ${MAX_PHOTOS_PER_POST} items`,
    );
  }

  const photos = rawPhotos.map((rawPhoto, index) => {
    if (!isRecord(rawPhoto)) {
      throw new ApiError(
        400,
        "invalid-request",
        `photos[${index}] must be an object`,
      );
    }
    const r2Key = rawPhoto.r2Key;
    const totalCalories = rawPhoto.totalCalories;
    if (typeof r2Key !== "string" || r2Key.trim().length === 0) {
      throw new ApiError(
        400,
        "invalid-request",
        `photos[${index}].r2Key must be a non-empty string`,
      );
    }
    if (
      typeof totalCalories !== "number" ||
      !Number.isInteger(totalCalories) ||
      totalCalories < 0 ||
      totalCalories > MAX_CALORIES_PER_PHOTO
    ) {
      throw new ApiError(
        400,
        "invalid-request",
        `photos[${index}].totalCalories must be an integer between 0 and ${MAX_CALORIES_PER_PHOTO}`,
      );
    }
    return { r2Key, totalCalories };
  });

  return { mealType, photos };
}

export function parseBooleanQuery(
  value: string | undefined,
  name: string,
): boolean {
  if (value === undefined || value === "") {
    return false;
  }
  if (value === "true" || value === "1") {
    return true;
  }
  if (value === "false" || value === "0") {
    return false;
  }
  throw new ApiError(
    400,
    "invalid-request",
    `${name} must be true or false`,
  );
}

export function parseMineQuery(value: string | undefined): boolean {
  return parseBooleanQuery(value, "mine");
}

export function parseTeamQuery(value: string | undefined): boolean {
  return parseBooleanQuery(value, "team");
}

export function parseTimestampQuery(
  value: string | undefined,
  name: string,
): number | undefined {
  if (value === undefined || value === "") {
    return undefined;
  }
  const timestamp = Number(value);
  if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new ApiError(
      400,
      "invalid-request",
      `${name} must be a non-negative integer Unix timestamp`,
    );
  }
  return timestamp;
}

export function parseLimit(value: string | undefined): number {
  if (value === undefined || value === "") {
    return DEFAULT_POST_LIMIT;
  }
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_POST_LIMIT) {
    throw new ApiError(
      400,
      "invalid-request",
      `limit must be an integer between 1 and ${MAX_POST_LIMIT}`,
    );
  }
  return limit;
}

export function encodeCursor(cursor: Cursor): string {
  const encoded = btoa(JSON.stringify(cursor));
  return encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function parseCursor(value: string | undefined): Cursor | null {
  if (value === undefined || value === "") {
    return null;
  }
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(
      padded + "=".repeat((4 - (padded.length % 4)) % 4),
    );
    const parsed: unknown = JSON.parse(json);
    if (!isRecord(parsed)) {
      throw new Error("invalid cursor object");
    }
    const createdAt = parsed.createdAt;
    const id = parsed.id;
    if (
      typeof createdAt !== "number" ||
      !Number.isInteger(createdAt) ||
      typeof id !== "string" ||
      id.length === 0
    ) {
      throw new Error("invalid cursor fields");
    }
    return { createdAt, id };
  } catch {
    throw new ApiError(400, "invalid-cursor", "Invalid pagination cursor");
  }
}

export function parseOwnedPhotoKey(
  r2Key: string,
  ownerId: string,
): { photoId: string; extension: string } | null {
  const prefix = `photos/${ownerId}/`;
  if (!r2Key.startsWith(prefix)) {
    return null;
  }
  const remainder = r2Key.slice(prefix.length);
  const match = /^([A-Za-z0-9_-]+)\.(jpg|png|webp)$/.exec(remainder);
  if (!match) {
    return null;
  }
  return { photoId: match[1], extension: match[2] };
}
