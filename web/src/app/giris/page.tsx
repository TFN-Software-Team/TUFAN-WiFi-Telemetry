import Link from "next/link";
import { redirect } from "next/navigation";
import { Brand } from "@/components/Brand";
import { ActionForm } from "@/components/ActionForm";
import { login } from "@/app/actions/auth";
import { getUser } from "@/lib/session";
import { userCount } from "@/lib/users";

export const metadata = { title: "Giriş · TUFAN Telemetri" };

export default async function LoginPage({ searchParams }: PageProps<"/giris">) {
  if (await getUser()) redirect("/");
  const firstRun = (await userCount()) === 0;
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : "/";

  return (
    <main className="auth-wrap">
      <div className="panel auth-card">
        <Brand />
        <h1>Giriş yap</h1>
        <p className="lead">Canlı telemetri paneline erişmek için yöneticinin verdiği kullanıcı adı ve şifreyi gir.</p>
        {firstRun ? (
          <div className="msg ok">
            Henüz kullanıcı yok. İlk yönetici hesabını <Link href="/kurulum">kurulum sayfasından</Link> oluştur.
          </div>
        ) : (
          <ActionForm action={login} submit="Giriş yap" resetOnOk={false}>
            <input type="hidden" name="next" value={next} />
            <div className="field">
              <label htmlFor="username">Kullanıcı adı</label>
              <input id="username" name="username" autoComplete="username" autoCapitalize="none" required autoFocus />
            </div>
            <div className="field">
              <label htmlFor="password">Şifre</label>
              <input id="password" name="password" type="password" autoComplete="current-password" required />
            </div>
          </ActionForm>
        )}
        <p className="muted small" style={{ marginTop: 18, marginBottom: 0 }}>
          Hesabın yoksa ya da şifreni unuttuysan takımdaki yöneticiye yaz.
        </p>
      </div>
    </main>
  );
}
