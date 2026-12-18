import { useEffect, useState } from "react";
import { apiJson, errorMessage } from "@/lib/auth-api";
import { SiteHeader } from "@/components/SiteHeader";

type BuildChannel = "debug" | "release";

type BuildArtifact = {
  key: string;
  name: string;
  sizeBytes: number;
  createdAt: number;
  downloadUrl: string;
};

type BuildsResponse = Record<BuildChannel, BuildArtifact[]>;

type CleanupResponse = {
  deleted: string[];
  kept: Record<BuildChannel, string[]>;
};

const TABS: { id: BuildChannel; label: string; keepLatest: number }[] = [
  { id: "debug", label: "Debug", keepLatest: 1 },
  { id: "release", label: "Release", keepLatest: 2 },
];

function formatTime(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString("zh-CN", { hour12: false });
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${bytes} B`;
}

function BuildsView() {
  const [channel, setChannel] = useState<BuildChannel>("debug");
  const [builds, setBuilds] = useState<BuildsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [cleaning, setCleaning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function fetchBuilds(options: { silent?: boolean } = {}) {
    if (!options.silent) {
      setLoading(true);
    }
    try {
      const payload = await apiJson<BuildsResponse>("/api/v1/builds");
      setBuilds(payload);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      if (!options.silent) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    void fetchBuilds();
  }, []);

  async function cleanup() {
    const confirmed = window.confirm(
      "确认快速清理安装包？debug 保留最近 1 个，release 保留最近 2 个，其余安装包将被删除。",
    );
    if (!confirmed) {
      return;
    }

    setCleaning(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiJson<CleanupResponse>("/api/v1/builds/cleanup", {
        method: "POST",
      });
      setNotice(
        result.deleted.length > 0
          ? `已删除 ${result.deleted.length} 个旧安装包。`
          : "没有需要清理的旧安装包。",
      );
      await fetchBuilds({ silent: true });
    } catch (err) {
      if (err instanceof Error && "status" in err && err.status === 401) {
        setError("快速清理需要登录，请先前往登录页面获取会话后再试。");
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setCleaning(false);
    }
  }

  const activeBuilds = builds?.[channel] ?? [];

  return (
    <div className="app-shell">
      <SiteHeader active="builds" />
      <main className="main-column">
        <section className="panel">
          <div className="panel-head">
            <div>
              <p className="eyebrow">Artifacts</p>
              <h1>安装包</h1>
            </div>
            <button
              className="secondary-button"
              type="button"
              disabled={cleaning || loading}
              onClick={() => void cleanup()}
            >
              {cleaning ? "正在清理..." : "快速清理"}
            </button>
          </div>
          <p className="muted">
            展示归档到 R2 bucket <code>asfaloth</code> 的 Android 安装包。快速清理会保留
            debug 最近 1 个包、release 最近 2 个包，其余安装包全部删除。
          </p>

          <div className="build-tabs" role="tablist" aria-label="安装包类型">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={channel === tab.id}
                className={channel === tab.id ? "tab-button active" : "tab-button"}
                onClick={() => setChannel(tab.id)}
              >
                {tab.label}
                <span className="tab-count">
                  {builds ? builds[tab.id].length : "—"}
                </span>
              </button>
            ))}
          </div>

          {error ? <p className="alert alert-error">{error}</p> : null}
          {notice ? <p className="alert alert-success">{notice}</p> : null}

          {loading ? (
            <div className="state-card">正在读取 R2 安装包...</div>
          ) : activeBuilds.length === 0 ? (
            <div className="state-card">
              当前没有归档的 {channel} 安装包。
            </div>
          ) : (
            <ul className="build-list">
              {activeBuilds.map((artifact) => (
                <li className="build-item" key={artifact.key}>
                  <div className="build-main">
                    <span className="build-name mono">{artifact.name}</span>
                    <span className="build-meta">
                      创建时间：{formatTime(artifact.createdAt)} ·{" "}
                      {formatBytes(artifact.sizeBytes)}
                    </span>
                  </div>
                  <a
                    className="secondary-button button-link build-download"
                    href={artifact.downloadUrl}
                    download={artifact.name}
                    target="_blank"
                    rel="noreferrer"
                  >
                    下载
                  </a>
                </li>
              ))}
            </ul>
          )}

          <div className="panel-foot">
            <span>debug 保留最近 1 个 · release 保留最近 2 个</span>
            <span>GET /api/v1/builds · 清理需要登录</span>
          </div>
        </section>
      </main>
    </div>
  );
}

export function BuildsPage() {
  return <BuildsView />;
}
