"use client";

import { useState, useRef, useEffect } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { useUserAccess } from "@/hooks/useUserAccess";
import { aiFetch } from "@/lib/aiFetch";
import { useInstallState } from "@/components/InstallAppBanner";
import { promptInstall } from "@/lib/pwa";
import { PushMenuItem } from "@/components/PushNotifications";
import { clearSessionData } from "@/lib/clearSessionData";
import { disablePushOnLogout } from "@/lib/push";

interface UserMenuProps {
  onEditProfile?: () => void;
}

export default function UserMenu({ onEditProfile }: UserMenuProps) {
  const { user, hasAccess, loading } = useUserAccess();
  const [isOpen, setIsOpen] = useState(false);
  // Borrar la cuenta pide escribir BORRAR: no se puede hacer por un toque accidental
  const [deleting, setDeleting] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const installState = useInstallState();
  const [showIosSteps, setShowIosSteps] = useState(false);

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  // Cierra el menú si haces clic afuera
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleLogin = async () => {
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
  };

  const handleLogout = async () => {
    await disablePushOnLogout();
    await supabase.auth.signOut();
    clearSessionData();
    window.location.href = "/";
  };

  const handleDelete = async () => {
    setBusy(true);
    setDeleteError(null);
    try {
      const res = await aiFetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: confirmText.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No pudimos borrar tu cuenta. Intenta de nuevo.");
      await supabase.auth.signOut();
      clearSessionData();
      window.location.href = "/login";
    } catch (err) {
      setDeleteError((err instanceof Error && err.message) || "No pudimos borrar tu cuenta. Intenta de nuevo.");
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="text-xs text-gray-400">Cargando...</div>;
  }

  if (!user) {
    return (
      <button
        onClick={handleLogin}
        className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold rounded-lg transition-colors"
      >
        Iniciar Sesión
      </button>
    );
  }

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label="Abrir menú de cuenta"
        className="flex items-center gap-1.5 sm:gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg px-1.5 sm:px-2 py-1.5 transition-colors"
      >
        {/* En celular: solo la inicial con un punto de estado; el correo va dentro del menú */}
        <span className="sm:hidden relative w-9 h-9 rounded-full bg-[#0B2545] text-[#f5c518] font-black text-sm flex items-center justify-center">
          {(user.email ?? "?").charAt(0).toUpperCase()}
          <span
            className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full ring-2 ring-white dark:ring-slate-900 ${
              hasAccess ? "bg-green-500" : "bg-red-500"
            }`}
            aria-hidden="true"
          />
        </span>
        <div className="hidden sm:block text-right">
          <p className="text-xs font-semibold text-gray-800 dark:text-slate-100">{user.email}</p>
          <span
            className={`text-xs sm:text-[10px] px-2 py-0.5 rounded-full font-bold ${
              hasAccess
                ? "bg-green-100 text-green-700"
                : "bg-red-100 text-red-700"
            }`}
          >
            {hasAccess ? "PRO ACTIVO" : "SIN MEMBRESÍA"}
          </span>
        </div>
        <svg
          className={`w-4 h-4 text-gray-400 dark:text-slate-500 transition-transform ${isOpen ? "rotate-180" : ""}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="absolute right-0 top-full mt-2 w-56 sm:w-48 bg-white dark:bg-slate-900 rounded-xl shadow-lg border border-slate-100 dark:border-slate-800 py-1.5 z-50">
          <div className="sm:hidden px-4 py-2 border-b border-slate-100 dark:border-slate-800 mb-1">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{user.email}</p>
            <span
              className={`inline-block mt-1 text-xs px-2 py-0.5 rounded-full font-bold ${
                hasAccess ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
              }`}
            >
              {hasAccess ? "PRO ACTIVO" : "SIN MEMBRESÍA"}
            </span>
          </div>
          <button
            onClick={() => {
              setIsOpen(false);
              onEditProfile?.();
            }}
            className="w-full text-left px-4 py-2.5 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2"
          >
            <svg className="w-4 h-4 text-slate-400 dark:text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
            Mi Perfil
          </button>
          <PushMenuItem />
          {installState === "prompt" && (
            <button
              onClick={() => {
                setIsOpen(false);
                promptInstall();
              }}
              className="w-full text-left px-4 py-2.5 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2"
            >
              <svg className="w-4 h-4 text-slate-400 dark:text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v12m0 0l-4-4m4 4l4-4M5 20h14" />
              </svg>
              Instalar app
            </button>
          )}
          {installState === "ios" && (
            <div className="px-4 py-2.5">
              <button
                onClick={() => setShowIosSteps((v) => !v)}
                className="w-full text-left text-sm text-slate-700 dark:text-slate-200 flex items-center gap-2"
              >
                <svg className="w-4 h-4 text-slate-400 dark:text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v12m0 0l-4-4m4 4l4-4M5 20h14" />
                </svg>
                Instalar app
              </button>
              {showIosSteps && (
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Toca Compartir en la barra del navegador y elige <b>Agregar a inicio</b>.
                </p>
              )}
            </div>
          )}
          <div className="h-px bg-slate-100 dark:bg-slate-800 my-1" />
          <button
            onClick={handleLogout}
            className="w-full text-left px-4 py-2.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            Cerrar Sesión
          </button>
          <div className="h-px bg-slate-100 dark:bg-slate-800 my-1" />
          {!deleting ? (
            <button
              onClick={() => setDeleting(true)}
              className="w-full text-left px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Borrar mi cuenta
            </button>
          ) : (
            <div className="px-4 py-2.5 space-y-2">
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Se borrarán tu perfil, tu CV y tus postulaciones. No se puede deshacer. Escribe BORRAR para confirmar.
              </p>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                aria-label="Escribe BORRAR para confirmar"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 dark:text-white px-2 py-1.5 text-xs"
              />
              {deleteError && <p className="text-[11px] text-rose-600 dark:text-rose-400">{deleteError}</p>}
              <div className="flex gap-2">
                <button
                  onClick={handleDelete}
                  disabled={busy || confirmText.trim() !== "BORRAR"}
                  className="flex-1 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold py-1.5"
                >
                  {busy ? "Borrando..." : "Borrar"}
                </button>
                <button
                  onClick={() => {
                    setDeleting(false);
                    setConfirmText("");
                    setDeleteError(null);
                  }}
                  className="text-xs font-semibold text-slate-500 dark:text-slate-400"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}