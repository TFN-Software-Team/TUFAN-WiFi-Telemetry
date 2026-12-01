import { TopBar } from "@/components/TopBar";
import { ActionForm } from "@/components/ActionForm";
import { addUser, deleteUser, resetPassword, setRole } from "@/app/actions/admin";
import { requireAdmin } from "@/lib/session";
import { listUsers } from "@/lib/users";

export const metadata = { title: "Kullanıcılar · TUFAN Telemetri" };

const fmt = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "short", timeStyle: "short", timeZone: "Europe/Istanbul",
});

export default async function AdminPage() {
  const me = await requireAdmin();
  const users = await listUsers();

  return (
    <>
      <TopBar user={me} active="yonetim" />
      <main className="page">
        <div className="grid2">
          <section className="panel">
            <h2>Yeni kullanıcı</h2>
            <ActionForm action={addUser} submit="Kullanıcı ekle">
              <div className="field">
                <label htmlFor="nu">Kullanıcı adı</label>
                <input id="nu" name="username" autoCapitalize="none" required
                  pattern="[a-z0-9._\-]{3,32}" title="3–32 karakter: küçük harf, rakam, . _ -" />
              </div>
              <div className="field">
                <label htmlFor="np">Geçici şifre (en az 8 karakter)</label>
                <input id="np" name="password" type="text" autoComplete="off" minLength={8} required />
              </div>
              <div className="field">
                <label htmlFor="nr">Yetki</label>
                <select id="nr" name="role" defaultValue="viewer">
                  <option value="viewer">İzleyici — yalnız paneli görür</option>
                  <option value="admin">Admin — kullanıcıları da yönetir</option>
                </select>
              </div>
            </ActionForm>
          </section>
          <section className="panel help">
            <h2>Nasıl çalışır</h2>
            <span>• <b>İzleyici</b> canlı paneli ve son 1 saati görür, CSV indirir.</span>
            <span>• <b>Admin</b> ayrıca bu sayfadan kullanıcı ekler, siler, şifre sıfırlar.</span>
            <span>• Yeni kullanıcıya geçici şifreyi kendin ilet; o da <b>Hesabım</b> sayfasından değiştirsin.</span>
            <span>• Silinen kullanıcının oturumu bir sonraki tıklamasında kapanır.</span>
            <span>• Son admin silinemez, kimse kendi admin yetkisini kaldıramaz.</span>
          </section>
        </div>

        <section className="panel">
          <h2>Kullanıcılar <span className="badge">{users.length}</span></h2>
          <div style={{ overflowX: "auto" }}>
            <table className="tbl">
              <thead>
                <tr><th>Kullanıcı</th><th>Yetki</th><th>Son giriş</th><th>İşlemler</th></tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <b>{u.username}</b>
                      {u.id === me.id && <span className="muted small"> (sen)</span>}
                      <div className="muted small">eklenme {fmt.format(u.created_at)}</div>
                    </td>
                    <td>
                      <ActionForm action={setRole} submit="Kaydet" className="inline-form" resetOnOk={false}
                        submitClass="btn secondary small">
                        <input type="hidden" name="id" value={u.id} />
                        <select name="role" defaultValue={u.role} aria-label={`${u.username} yetkisi`}>
                          <option value="viewer">İzleyici</option>
                          <option value="admin">Admin</option>
                        </select>
                      </ActionForm>
                    </td>
                    <td className="small">{u.last_login_at ? fmt.format(u.last_login_at) : <span className="muted">hiç</span>}</td>
                    <td>
                      <div className="row-actions">
                        <ActionForm action={resetPassword} submit="Şifre sıfırla" className="inline-form"
                          submitClass="btn secondary small">
                          <input type="hidden" name="id" value={u.id} />
                          <input name="password" type="text" placeholder="yeni şifre" autoComplete="off"
                            minLength={8} required aria-label={`${u.username} yeni şifre`} />
                        </ActionForm>
                        {u.id !== me.id && (
                          <ActionForm action={deleteUser} submit="Sil" className="inline-form"
                            submitClass="btn danger small" confirmText={`"${u.username}" silinsin mi?`}>
                            <input type="hidden" name="id" value={u.id} />
                          </ActionForm>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </>
  );
}
