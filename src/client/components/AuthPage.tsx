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

function formatTime(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString("zh-CN", { hour12: false });
}

function PhoneShell({ children }: { children: ReactNode }) {
  return (
    <main className="demo-stage">
      <section className="phone" aria-label="移动端登录注册模拟示例">
        <div className="phone-status">
          <span>9:41</span>
          <span className="phone-notch" aria-hidden="true" />
          <span>5G · 100%</span>
        </div>
        <div className="phone-screen">{children}</div>
        <div className="phone-home" aria-hidden="true" />
      </section>
    </main>
  );
}

function Brand({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="brand">
      <div className="brand-mark">吃</div>
      <div>
        <p className="brand-kicker">Asfaloth · 移动端 Auth 示例</p>
        <h1 className="brand-title">{title}</h1>
        <p className="brand-subtitle">{subtitle}</p>
      </div>
    </header>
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
    <>
      <Brand
        title={isRegister ? "创建账号" : "欢迎回来"}
        subtitle={
          isRegister
            ? "注册成功后返回 Bearer token，用于 Flutter 客户端鉴权。"
            : "使用邮箱和密码登录，获取 Bearer token。"
        }
      />
      <form className="auth-form" onSubmit={submit}>
        <label className="field">
          <span>邮箱</span>
          <input
            className="phone-input"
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
            className="phone-input"
            type="password"
            autoComplete={isRegister ? "new-password" : "current-password"}
            placeholder={isRegister ? "至少 8 位" : "请输入密码"}
            minLength={isRegister ? 8 : undefined}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error ? <p className="alert alert-error">{error}</p> : null}
        <button className="primary-button" type="submit" disabled={busy}>
          {busy ? "正在提交..." : isRegister ? "注册并登录" : "登录"}
        </button>
      </form>
      <footer className="auth-footer">
        {isRegister ? (
          <p>
            已有账号？<a href="/login">返回登录</a>
          </p>
        ) : (
          <p>
            还没有账号？<a href="/register">去注册</a>
          </p>
        )}
        <p className="demo-hint">
          演示路由：<a href="/login">/login</a> · <a href="/register">/register</a> ·{" "}
          <a href="/profile">/profile</a> · <a href="/logout">/logout</a>
        </p>
      </footer>
    </>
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

  function refresh() {
    setReloadKey((value) => value + 1);
  }

  const maskedToken = token ? `${token.slice(0, 10)}…${token.slice(-6)}` : null;

  return (
    <>
      <Brand title="个人中心" subtitle="通过 Authorization: Bearer <token> 访问 /api/v1/me。" />

      {loading ? (
        <div className="state-card">正在验证本地 token...</div>
      ) : user ? (
        <div className="profile-stack">
          <section className="profile-card">
            <div className="avatar">{user.email.slice(0, 1).toUpperCase()}</div>
            <div>
              <p className="profile-label">当前用户</p>
              <p className="profile-email">{user.email}</p>
            </div>
          </section>
          <dl className="meta-list">
            <div>
              <dt>User ID</dt>
              <dd>{user.id}</dd>
            </div>
            <div>
              <dt>注册时间</dt>
              <dd>{formatTime(user.createdAt)}</dd>
            </div>
            {expiresAt ? (
              <div>
                <dt>Session 过期</dt>
                <dd>{formatTime(expiresAt)}</dd>
              </div>
            ) : null}
            {maskedToken ? (
              <div>
                <dt>Bearer Token</dt>
                <dd className="token-preview">{maskedToken}</dd>
              </div>
            ) : null}
          </dl>
          <div className="button-row">
            <button className="secondary-button" type="button" onClick={refresh}>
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
        </div>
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

      <footer className="auth-footer">
        <p className="demo-hint">
          演示路由：<a href="/login">/login</a> · <a href="/register">/register</a> ·{" "}
          <a href="/profile">/profile</a> · <a href="/logout">/logout</a>
        </p>
      </footer>
    </>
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
          setMessage(`注销请求失败，但本地 token 已清除：${errorMessage(err)}`);
        }
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <Brand title="退出登录" subtitle="POST /api/v1/auth/logout 并撤销 Bearer session。" />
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
      <footer className="auth-footer">
        <p className="demo-hint">
          演示路由：<a href="/login">/login</a> · <a href="/register">/register</a> ·{" "}
          <a href="/profile">/profile</a> · <a href="/logout">/logout</a>
        </p>
      </footer>
    </>
  );
}

export function AuthPage({ initialMode }: { initialMode: Mode }) {
  return (
    <PhoneShell>
      {initialMode === "login" || initialMode === "register" ? (
        <AuthForm mode={initialMode} />
      ) : initialMode === "profile" ? (
        <ProfileView />
      ) : (
        <LogoutView />
      )}
    </PhoneShell>
  );
}
