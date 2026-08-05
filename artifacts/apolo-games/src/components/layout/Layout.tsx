import React, { useState, useCallback, useEffect } from "react";
import { Sidebar } from "./Sidebar";
import { InAppBrowserBanner } from "./InAppBrowserBanner";
import { InstallBanner } from "./InstallBanner";
import { Menu, Search, Bell, X, LineChart, Instagram } from "lucide-react";
import { Link } from "wouter";
import { useAuth } from "@/context/AuthContext";

const NOTIF_MESSAGES = [
  "🎯 Já analisou seu time hoje? A APOLO encontra os pontos fracos que você não viu.",
  "⚡ Treinamento novo, time novo. Atualiza a análise do seu time!",
  "🔍 Seu esquema tático está otimizado? Descubra agora na Análise de Time.",
  "🏆 Os melhores jogadores analisam o time antes de jogar. E você?",
  "📊 Nova rodada, nova análise. Mantenha seu time no nível máximo!",
];

function NotificationBar() {
  const { user } = useAuth();
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!user) return;
    // Mostra uma vez por sessão do browser
    const dismissed = sessionStorage.getItem("apolo_notif_dismissed");
    if (dismissed) return;
    // Escolhe mensagem aleatória
    const idx = Math.floor(Math.random() * NOTIF_MESSAGES.length);
    setMessage(NOTIF_MESSAGES[idx]);
    setVisible(true);
  }, [user]);

  function dismiss() {
    sessionStorage.setItem("apolo_notif_dismissed", "1");
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div className="relative flex items-center gap-3 px-4 py-2.5 bg-primary/10 border-b border-primary/20 text-sm">
      <LineChart className="w-4 h-4 text-primary flex-shrink-0" />
      <span className="flex-1 text-sidebar-foreground/90 leading-snug">{message}</span>
      <Link
        href="/analise"
        onClick={dismiss}
        className="flex-shrink-0 text-xs font-semibold text-primary hover:text-primary/80 underline underline-offset-2 transition-colors"
      >
        Analisar agora
      </Link>
      <button
        type="button"
        onClick={dismiss}
        className="flex-shrink-0 p-0.5 rounded text-sidebar-foreground/40 hover:text-sidebar-foreground/80 transition-colors"
        aria-label="Fechar"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const closeSidebar = useCallback(() => setMobileOpen(false), []);

  return (
    <div className="flex min-h-screen min-h-dvh bg-background text-foreground font-sans">
      {/* ── Desktop sidebar (always visible ≥ md) ── */}
      <div className="hidden md:flex">
        <Sidebar onNavigate={undefined} />
      </div>

      {/* ── Mobile drawer backdrop ── */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 md:hidden"
          onClick={closeSidebar}
          aria-hidden="true"
        />
      )}

      {/* ── Mobile sidebar drawer ── */}
      <div
        className={`fixed inset-y-0 left-0 z-50 md:hidden transform transition-transform duration-300 ease-in-out ${
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <Sidebar onNavigate={closeSidebar} />
      </div>

      {/* ── Main content ── */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile top bar */}
        <header className="md:hidden flex items-center px-3 py-2.5 border-b border-sidebar-border bg-sidebar sticky top-0 z-30">
          {/* Left: hamburger */}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="p-2 rounded-md text-sidebar-foreground/70 hover:text-white hover:bg-sidebar-accent/50 transition-colors flex-shrink-0"
            aria-label="Abrir menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          {/* Center: logo */}
          <div className="flex-1 flex justify-center">
            <span className="font-bold text-base text-white tracking-widest uppercase">
              APOLO GAMES
            </span>
          </div>

          {/* Right: search + bell */}
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              type="button"
              className="p-2 rounded-md text-sidebar-foreground/70 hover:text-white hover:bg-sidebar-accent/50 transition-colors"
              aria-label="Buscar"
            >
              <Search className="w-5 h-5" />
            </button>
            <button
              type="button"
              className="p-2 rounded-md text-sidebar-foreground/70 hover:text-white hover:bg-sidebar-accent/50 transition-colors"
              aria-label="Notificações"
            >
              <Bell className="w-5 h-5" />
            </button>
          </div>
        </header>

        <InAppBrowserBanner />
        <NotificationBar />
        <InstallBanner />

        <main className="flex-1 overflow-auto">
          <div className="h-full flex flex-col">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
