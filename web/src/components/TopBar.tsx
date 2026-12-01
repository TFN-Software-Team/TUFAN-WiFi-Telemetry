import Link from "next/link";
import { logout } from "@/app/actions/auth";
import type { SessionUser } from "@/lib/session";
import { Brand } from "./Brand";

export function TopBar({ user, active }: { user: SessionUser; active: "panel" | "yonetim" | "hesap" }) {
  return (
    <header className="topbar">
      <Brand />
      <nav className="nav">
        <Link href="/" className={active === "panel" ? "active" : ""}>Canlı panel</Link>
        {user.role === "admin" && (
          <Link href="/yonetim" className={active === "yonetim" ? "active" : ""}>Kullanıcılar</Link>
        )}
        <Link href="/hesap" className={active === "hesap" ? "active" : ""}>Hesabım</Link>
      </nav>
      <div className="spacer" />
      <div className="who">
        <span>
          {user.username}
          {user.role === "admin" && <span className="badge info" style={{ marginLeft: 8 }}>admin</span>}
        </span>
        <form action={logout}>
          <button className="btn secondary small" type="submit">Çıkış</button>
        </form>
      </div>
    </header>
  );
}
