import { redirect } from "next/navigation";
import { Brand } from "@/components/Brand";
import { ActionForm } from "@/components/ActionForm";
import { setupFirstAdmin } from "@/app/actions/auth";
import { userCount } from "@/lib/users";

export const metadata = { title: "İlk kurulum · TUFAN Telemetri" };
// Her istekte veritabanına bakar; derleme anında çizilmez.
export const dynamic = "force-dynamic";

// Yalnız veritabanında hiç kullanıcı yokken açılır. SETUP_TOKEN, Vercel
// ortam değişkenlerinde tanımlanan tek kullanımlık anahtardır.
export default async function SetupPage() {
  if ((await userCount()) > 0) redirect("/giris");
  return (
    <main className="auth-wrap">
      <div className="panel auth-card">
        <Brand />
        <h1>İlk kurulum</h1>
        <p className="lead">
          İlk yönetici (admin) hesabını oluştur. Kurulum anahtarı, Vercel&apos;de <code>SETUP_TOKEN</code> olarak
          girdiğin değerdir. Bu sayfa ilk hesap açıldıktan sonra kapanır.
        </p>
        <ActionForm action={setupFirstAdmin} submit="Yönetici hesabını oluştur" resetOnOk={false}>
          <div className="field">
            <label htmlFor="token">Kurulum anahtarı</label>
            <input id="token" name="token" type="password" autoComplete="off" required />
          </div>
          <div className="field">
            <label htmlFor="username">Kullanıcı adı</label>
            <input id="username" name="username" autoComplete="username" autoCapitalize="none" required
              pattern="[a-z0-9._\-]{3,32}" title="3–32 karakter: küçük harf, rakam, . _ -" />
          </div>
          <div className="field">
            <label htmlFor="password">Şifre (en az 8 karakter)</label>
            <input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
          </div>
          <div className="field">
            <label htmlFor="password2">Şifre (tekrar)</label>
            <input id="password2" name="password2" type="password" autoComplete="new-password" minLength={8} required />
          </div>
        </ActionForm>
      </div>
    </main>
  );
}
