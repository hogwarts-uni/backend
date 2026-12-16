import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  apiJson,
  clearSession,
  errorMessage,
  readExpiresAt,
  readToken,
  saveSession,
  type AuthSessionPayload,
  type AuthUser,
} from "@/lib/auth-api";

type Mode = "login" | "register" | "profile" | "logout";

const NAV_ITEMS: { href: string; label: string; mode: Mode }[] = [
  { href: "/login", label: "登录", mode: "login" },
  { href: "/register", label: "注册", mode: "register" },
  { href: "/profile", label: "个人", mode: "profile" },
  { href: "/logout", label: "注销", mode: "logout" },
];

const ENDPOINTS: { method: "GET" | "POST"; path: string; note: string }[] = [
  { method: "POST", path: "/api/v1/auth/register", note: "注册并返回 Bearer token" },
  { method: "POST", path: "/api/v1/auth/login", note: "登录并返回 Bearer token" },
  { method: "GET", path: "/api/v1/me", note: "读取当前用户" },
  { method: "POST", path: "/api/v1/auth/change-password", note: "修改密码并轮换 token" },
  { method: "POST", path: "/api/v1/auth/logout", note: "注销当前 session" },
  { method: "GET", path: "/health", note: "服务健康检查" },
];

function formatTime(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString("zh-CN", { hour12: false });
}

function SessionSummary() {
  const [token, setToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);

  useEffect(() => {
    setToken(readToken());
    setExpiresAt(readExpiresAt());
  }, []);

  return (
    <dl className="summary-grid">
      <div>
        <dt>Token</dt>
        <dd className="mono">{token ? `${token.slice(0, 10)}…${token.slice(-6)}` : "未登录"}</dd>
      </div>
      <div>
        <dt>过期时间</dt>
        <dd>{expiresAt ? formatTime(expiresAt) : "—"}</dd>
      </div>
    </dl>
  );
}

function InfoPanel() {
  return (
    <aside className="side-column">
      <section className="panel">
        <h2 className="panel-title">当前本地会话</h2>
        <SessionSummary />
        <p className="panel-tip">
          演示 token 保存在 localStorage；Flutter 端请改用平台安全存储并通过{" "}
          <code>Authorization: Bearer</code> 发送。
        </p>
      </section>
      <section className="panel">
        <h2 className="panel-title">API 端点</h2>
        <ul className="endpoint-list">
          {ENDPOINTS.map((item) => (
            <li key={`${item.method}-${item.path}`}>
              <span className={`method method-${item.method.toLowerCase()}`}>{item.method}</span>
              <span className="endpoint-path">{item.path}</span>
              <span className="endpoint-note">{item.note}</span>
            </li>
          ))}
        </ul>
      </section>
      <p className="page-note">
        后续图片分析、食物记录和对话接口可以直接按当前网格布局扩展到主栏或侧栏面板。
      </p>
    </aside>
  );
}

function AppShell({ active, children }: { active: Mode; children: ReactNode }) {
  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand-compact" href="/">
          <span className="brand-mark">吃</span>
          <span className="brand-copy">
            <strong>Asfaloth</strong>
            <small>Auth Demo</small>
          </span>
        </a>
        <nav className="topnav" aria-label="演示页面">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className={item.mode === active ? "active" : undefined}
            >
              {item.label}
            </a>
          ))}
        </nav>
      </header>
      <div className="page-grid">
        <main className="main-column">{children}</main>
        <InfoPanel />
      </div>
    </div>
  );
}

function AuthForm({ mode }: { mode: "login" | "register" }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isRegister = mode === "register";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const endpoint = isRegister ? "/api/v1/auth/register" : "/api/v1/auth/login";
      const payload = await apiJson<AuthSessionPayload>(endpoint, {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password }),
      });
      saveSession(payload);
      window.location.assign("/profile");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Auth · {isRegister ? "Register" : "Login"}</p>
          <h1>{isRegister ? "创建账号" : "登录账号"}</h1>
        </div>
        <span className="pill">
          {isRegister ? "POST /api/v1/auth/register" : "POST /api/v1/auth/login"}
        </span>
      </div>
      <p className="muted">
        {isRegister
          ? "提交邮箱和密码（至少 8 位），成功后返回 user / token / expiresAt。"
          : "使用邮箱和密码换取 Bearer token，随后可访问需要鉴权的接口。"}
      </p>
      <form className="auth-form" onSubmit={submit}>
        <div className="field-row">
          <label className="field">
            <span>邮箱</span>
            <input
              className="text-input"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="field">
            <span>密码</span>
            <input
              className="text-input"
              type="password"
              autoComplete={isRegister ? "new-password" : "current-password"}
              placeholder={isRegister ? "至少 8 位" : "请输入密码"}
              minLength={isRegister ? 8 : undefined}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
        </div>
        {error ? <p className="alert alert-error">{error}</p> : null}
        <div className="button-row">
          <button className="primary-button" type="submit" disabled={busy}>
            {busy ? "正在提交..." : isRegister ? "注册并登录" : "登录"}
          </button>
          <a className="secondary-button button-link" href={isRegister ? "/login" : "/register"}>
            {isRegister ? "已有账号，去登录" : "没有账号，去注册"}
          </a>
        </div>
      </form>
      <div className="panel-foot">
        <span>响应字段：user · token · expiresAt</span>
        <span>Cache-Control: no-store</span>
      </div>
    </section>
  );
}

function ProfileView() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const currentToken = readToken();
    setToken(currentToken);
    setExpiresAt(readExpiresAt());
    setError(null);

    if (!currentToken) {
      setUser(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    apiJson<{ user: AuthUser }>("/api/v1/me")
      .then((payload) => {
        if (!cancelled) setUser(payload.user);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof Error && "status" in err && err.status === 401) {
          clearSession();
          setToken(null);
          setUser(null);
        }
        setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const maskedToken = token ? `${token.slice(0, 10)}…${token.slice(-6)}` : null;

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Session</p>
          <h1>当前用户</h1>
        </div>
        <span className="pill">GET /api/v1/me</span>
      </div>

      {loading ? (
        <div className="state-card">正在验证本地 token...</div>
      ) : user ? (
        <>
          <div className="profile-card">
            <div className="avatar">{user.email.slice(0, 1).toUpperCase()}</div>
            <div>
              <p className="profile-label">已登录</p>
              <p className="profile-email">{user.email}</p>
            </div>
          </div>
          <dl className="meta-grid">
            <div>
              <dt>User ID</dt>
              <dd>{user.id}</dd>
            </div>
            <div>
              <dt>注册时间</dt>
              <dd>{formatTime(user.createdAt)}</dd>
            </div>
            <div>
              <dt>Session 过期</dt>
              <dd>{expiresAt ? formatTime(expiresAt) : "—"}</dd>
            </div>
            <div>
              <dt>Bearer Token</dt>
              <dd className="mono token-preview">{maskedToken ?? "—"}</dd>
            </div>
          </dl>
          <div className="button-row">
            <button
              className="secondary-button"
              type="button"
              onClick={() => setReloadKey((value) => value + 1)}
            >
              刷新 /api/v1/me
            </button>
            <button
              className="primary-button"
              type="button"
              onClick={() => window.location.assign("/logout")}
            >
              退出登录
            </button>
          </div>
        </>
      ) : (
        <div className="state-card">
          <p>尚未登录，或当前 session 已失效。</p>
          {error ? <p className="alert alert-error">{error}</p> : null}
          <div className="button-row">
            <a className="primary-button button-link" href="/login">
              去登录
            </a>
            <a className="secondary-button button-link" href="/register">
              去注册
            </a>
          </div>
        </div>
      )}
    </section>
  );
}

function LogoutView() {
  const [state, setState] = useState<"working" | "done" | "error">("working");
  const [message, setMessage] = useState("正在注销服务端会话...");

  useEffect(() => {
    let cancelled = false;
    async function run() {
      if (!readToken()) {
        clearSession();
        if (!cancelled) {
          setState("done");
          setMessage("当前没有本地 token，无需注销。");
        }
        return;
      }
      try {
        await apiJson<{ success: boolean }>("/api/v1/auth/logout", { method: "POST" });
        clearSession();
        if (!cancelled) {
          setState("done");
          setMessage("已注销：服务端 session 已撤销，本地 token 已清除。");
        }
      } catch (err) {
        clearSession();
        if (!cancelled) {
          setState("error");
          setMessage(`注销请求失败，本地 token 已清除：${errorMessage(err)}`);
        }
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Logout</p>
          <h1>注销登录</h1>
        </div>
        <span className="pill">POST /api/v1/auth/logout</span>
      </div>
      <div className={`state-card ${state === "error" ? "state-error" : ""}`}>
        <p>{message}</p>
      </div>
      <div className="button-row">
        <a className="primary-button button-link" href="/login">
          返回登录
        </a>
        <a className="secondary-button button-link" href="/register">
          注册新账号
        </a>
      </div>
    </section>
  );
}

export function AuthPage({ initialMode }: { initialMode: Mode }) {
  return (
    <AppShell active={initialMode}>
      {initialMode === "login" || initialMode === "register" ? (
        <AuthForm mode={initialMode} />
      ) : initialMode === "profile" ? (
        <ProfileView />
      ) : (
        <LogoutView />
      )}
    </AppShell>
  );
}
