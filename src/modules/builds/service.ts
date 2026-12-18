import { ApiError } from "../../lib/api-error";
import type { BuildStore } from "./store";
import type {
  BuildArtifact,
  BuildChannel,
  BuildCleanupResponse,
  BuildsListResponse,
  StoredBuildContent,
  StoredBuildObject,
} from "./types";

export const BUILD_CHANNELS: BuildChannel[] = ["debug", "release"];

export const BUILD_PREFIXES: Record<BuildChannel, string> = {
  debug: "builds/android/debug/",
  release: "builds/android/release/",
};

export const BUILD_KEEP_LATEST: Record<BuildChannel, number> = {
  debug: 1,
  release: 2,
};

const BUILD_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;

export function parseBuildKey(key: string): {
  channel: BuildChannel;
  name: string;
} | null {
  const match = /^builds\/android\/(debug|release)\/([^/]+)$/.exec(key);
  if (!match) {
    return null;
  }
  const channel = match[1] as BuildChannel;
  const name = match[2];
  if (!BUILD_NAME_PATTERN.test(name)) {
    return null;
  }
  return { channel, name };
}

function sortNewestFirst(a: StoredBuildObject, b: StoredBuildObject): number {
  return b.uploaded.getTime() - a.uploaded.getTime() || b.key.localeCompare(a.key);
}

export interface BuildServiceDeps {
  store: BuildStore;
  mediaCdnBaseUrl?: string;
}

export class BuildService {
  private readonly store: BuildStore;
  private readonly mediaCdnBaseUrl?: string;

  constructor(deps: BuildServiceDeps) {
    this.store = deps.store;
    this.mediaCdnBaseUrl = deps.mediaCdnBaseUrl;
  }

  async listBuilds(input: { origin: string }): Promise<BuildsListResponse> {
    const [debug, release] = await Promise.all([
      this.listChannel("debug", input.origin),
      this.listChannel("release", input.origin),
    ]);
    return { debug, release };
  }

  async cleanup(): Promise<BuildCleanupResponse> {
    const grouped = await Promise.all(
      BUILD_CHANNELS.map(async (channel) => {
        const prefix = BUILD_PREFIXES[channel];
        const objects = await this.store.list(prefix);
        return {
          channel,
          objects: objects
            .filter((object) => parseBuildKey(object.key)?.channel === channel)
            .sort(sortNewestFirst),
        };
      }),
    );

    const kept: Record<BuildChannel, string[]> = { debug: [], release: [] };
    const deleted: string[] = [];

    for (const { channel, objects } of grouped) {
      const keepCount = BUILD_KEEP_LATEST[channel];
      kept[channel] = objects.slice(0, keepCount).map((object) => object.key);
      deleted.push(...objects.slice(keepCount).map((object) => object.key));
    }

    await this.store.delete(deleted);
    return { deleted, kept };
  }

  async getBuildContent(
    key: string,
  ): Promise<StoredBuildContent & { name: string }> {
    const parsed = parseBuildKey(key);
    if (!parsed) {
      throw new ApiError(400, "invalid-build-key", "Invalid build key");
    }
    const stored = await this.store.get(key);
    if (!stored) {
      throw new ApiError(404, "build-not-found", "Build not found");
    }
    return { ...stored, name: parsed.name };
  }

  private async listChannel(
    channel: BuildChannel,
    origin: string,
  ): Promise<BuildArtifact[]> {
    const prefix = BUILD_PREFIXES[channel];
    const objects = await this.store.list(prefix);
    return objects
      .map((object) => {
        const parsed = parseBuildKey(object.key);
        if (!parsed || parsed.channel !== channel) {
          return null;
        }
        return {
          key: object.key,
          name: parsed.name,
          sizeBytes: object.size,
          createdAt: Math.floor(object.uploaded.getTime() / 1000),
          downloadUrl: this.buildDownloadUrl(object.key, origin),
        };
      })
      .filter((artifact): artifact is BuildArtifact => artifact !== null)
      .sort(
        (a, b) =>
          b.createdAt - a.createdAt || b.name.localeCompare(a.name),
      );
  }

  private buildDownloadUrl(key: string, origin: string): string {
    const base = this.mediaCdnBaseUrl?.trim().replace(/\/+$/, "");
    if (base) {
      const encodedPath = key.split("/").map(encodeURIComponent).join("/");
      return `${base}/${encodedPath}`;
    }
    const normalizedOrigin = origin.replace(/\/+$/, "");
    return `${normalizedOrigin}/api/v1/builds/content?key=${encodeURIComponent(key)}`;
  }
}
