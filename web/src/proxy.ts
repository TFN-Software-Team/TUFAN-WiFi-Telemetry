import { NextResponse, type NextRequest } from "next/server";

// İyimser kontrol: oturum çerezi yoksa sayfaları giriş ekranına yönlendirir.
// Asıl yetki kontrolü her sayfada / API'de sunucu tarafında yapılır
// (lib/session.ts → getUser, imzayı ve kullanıcıyı veritabanından doğrular).
const PUBLIC_PAGES = ["/giris", "/kurulum"];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC_PAGES.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    return NextResponse.next();
  }
  if (!req.cookies.has("tufan_session")) {
    const url = new URL("/giris", req.nextUrl);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // API'ler kendi 401 yanıtını verir; statik dosyalar serbest.
  matcher: ["/((?!api/|_next/|favicon.ico|icon.svg|robots.txt).*)"],
};
