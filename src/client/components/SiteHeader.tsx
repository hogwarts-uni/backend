export type NavPage = "login" | "register" | "profile" | "builds";

const NAV_ITEMS: { href: string; label: string; page: NavPage }[] = [
  { href: "/login", label: "登录", page: "login" },
  { href: "/register", label: "注册", page: "register" },
  { href: "/profile", label: "个人", page: "profile" },
  { href: "/builds", label: "安装包", page: "builds" },
];

export function SiteHeader({ active }: { active: NavPage }) {
  return (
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
            className={item.page === active ? "active" : undefined}
          >
            {item.label}
          </a>
        ))}
      </nav>
    </header>
  );
}
