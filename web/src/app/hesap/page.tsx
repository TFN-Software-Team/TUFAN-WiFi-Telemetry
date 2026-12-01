import { TopBar } from "@/components/TopBar";
import { ActionForm } from "@/components/ActionForm";
import { changeOwnPassword } from "@/app/actions/auth";
import { requireUser } from "@/lib/session";

export const metadata = { title: "Hesabım · TUFAN Telemetri" };

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <>
      <TopBar user={user} active="hesap" />
      <main className="page" style={{ maxWidth: 520 }}>
        <section className="panel">
          <h2>Şifremi değiştir</h2>
          <ActionForm action={changeOwnPassword} submit="Şifreyi değiştir">
            <div className="field">
              <label htmlFor="current">Mevcut şifre</label>
              <input id="current" name="current" type="password" autoComplete="current-password" required />
            </div>
            <div className="field">
              <label htmlFor="password">Yeni şifre (en az 8 karakter)</label>
              <input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
            </div>
            <div className="field">
              <label htmlFor="password2">Yeni şifre (tekrar)</label>
              <input id="password2" name="password2" type="password" autoComplete="new-password" minLength={8} required />
            </div>
          </ActionForm>
        </section>
      </main>
    </>
  );
}
