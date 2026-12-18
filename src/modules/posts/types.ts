export const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const;
export type MealType = (typeof MEAL_TYPES)[number];

export type CaloriesSource = "manual" | "llm";

export interface LlmFoodResult {
  name: string;
  calories: number;
}

export interface AuthorAvatar {
  initial: string;
  bgColor: string;
}

export interface AuthorSummary {
  id: string;
  displayName: string | null;
  avatar: AuthorAvatar;
}

export interface PostPhotoResponse {
  id: string;
  r2Key: string;
  position: number;
  totalCalories: number;
  caloriesSource: CaloriesSource;
  llmResults: LlmFoodResult[];
  contentUrl: string;
}

export interface PostLikes {
  count: number;
  likedByMe: boolean;
}

export interface PostResponse {
  id: string;
  author: AuthorSummary;
  createdAt: number;
  mealType: MealType | null;
  totalCalories: number;
  photos: PostPhotoResponse[];
  likes: PostLikes;
}

export interface PostListResponse {
  items: PostResponse[];
  nextCursor: string | null;
}

export interface UploadedPhoto {
  id: string;
  r2Key: string;
  contentType: string;
  sizeBytes: number;
}

export interface CreatePostPhotoInput {
  r2Key: string;
  totalCalories: number;
}

export interface CreatePostInput {
  mealType: MealType | null;
  photos: CreatePostPhotoInput[];
}

export interface PostRow {
  id: string;
  author_id: string;
  meal_type: MealType | null;
  created_at: number;
  updated_at: number;
}

export interface PhotoRow {
  id: string;
  post_id: string;
  position: number;
  r2_key: string;
  total_calories: number;
  calories_source: CaloriesSource;
  llm_results_json: string;
  created_at: number;
  updated_at: number;
}

export interface PostWithLikesRow extends PostRow {
  like_count: number;
  liked_by_me: number;
}

export interface Cursor {
  createdAt: number;
  id: string;
}

export interface NewPostRow {
  id: string;
  authorId: string;
  mealType: MealType | null;
  createdAt: number;
  updatedAt: number;
}

export interface NewPhotoRow {
  id: string;
  postId: string;
  position: number;
  r2Key: string;
  totalCalories: number;
  caloriesSource: CaloriesSource;
  llmResultsJson: string;
  createdAt: number;
  updatedAt: number;
}
