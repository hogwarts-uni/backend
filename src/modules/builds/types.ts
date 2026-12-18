export type BuildChannel = "debug" | "release";

export interface BuildArtifact {
  key: string;
  name: string;
  sizeBytes: number;
  createdAt: number;
  downloadUrl: string;
}

export type BuildsListResponse = Record<BuildChannel, BuildArtifact[]>;

export interface BuildCleanupResponse {
  deleted: string[];
  kept: Record<BuildChannel, string[]>;
}

export interface StoredBuildObject {
  key: string;
  size: number;
  uploaded: Date;
}

export interface StoredBuildContent {
  body: ReadableStream;
  contentType: string;
  size: number;
  etag?: string;
}
