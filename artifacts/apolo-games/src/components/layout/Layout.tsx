import React, { useState, useCallback } from "react";
import { Sidebar } from "./Sidebar";
import { Menu, Search, Bell } from "lucide-react";

export function Layout({ children }: { children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const closeSidebar = useCallback(() => setMobileOpen(false), []);

  return (
    <div className="flex min-h-screen bg-background text-foreground font-sans">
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

        <main className="flex-1 overflow-auto">
          <div className="h-full flex flex-col">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
