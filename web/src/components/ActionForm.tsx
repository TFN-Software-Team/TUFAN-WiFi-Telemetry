"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import type { FormState } from "@/app/actions/auth";

type Action = (state: FormState, form: FormData) => Promise<FormState>;

/** Sunucu eylemiyle çalışan form: hata/başarı mesajını gösterir,
 *  başarıda (resetOnOk) alanları temizler. */
export function ActionForm({
  action, children, submit, className = "form", resetOnOk = true, confirmText, submitClass = "btn",
}: {
  action: Action;
  children?: ReactNode;
  submit: string;
  className?: string;
  resetOnOk?: boolean;
  confirmText?: string;
  submitClass?: string;
}) {
  const [state, run, pending] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const kept = useRef<Record<string, string>>({});
  useEffect(() => {
    const form = ref.current;
    if (!form || !state) return;
    if (state.ok && resetOnOk) { form.reset(); return; }
    // React gönderimden sonra formu sıfırlar; hata varsa şifre dışındaki
    // alanları geri doldur (kullanıcı adını tekrar yazmak zorunda kalınmasın).
    for (const [name, value] of Object.entries(kept.current)) {
      const el = form.elements.namedItem(name);
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) el.value = value;
    }
  }, [state, resetOnOk]);
  return (
    <form
      ref={ref}
      action={run}
      className={className}
      onSubmit={(e) => {
        if (confirmText && !window.confirm(confirmText)) { e.preventDefault(); return; }
        const keep: Record<string, string> = {};
        for (const el of Array.from(e.currentTarget.elements)) {
          if ((el instanceof HTMLInputElement && el.type !== "password" && el.type !== "hidden" && el.name)
            || (el instanceof HTMLSelectElement && el.name)) keep[el.name] = el.value;
        }
        kept.current = keep;
      }}
    >
      {children}
      <button className={submitClass} type="submit" disabled={pending}>
        {pending ? "…" : submit}
      </button>
      {state?.error && <div className="msg error" role="alert">{state.error}</div>}
      {state?.ok && <div className="msg ok" role="status">{state.ok}</div>}
    </form>
  );
}
