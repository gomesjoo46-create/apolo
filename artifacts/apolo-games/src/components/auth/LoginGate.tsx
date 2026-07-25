import React, { useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { Loader2, Lock } from "lucide-react";

/**
 * Bloqueia o app inteiro enquanto o usuário não estiver autenticado.
 * Renderiza uma tela de login em vez do app, sem possibilidade de bypass.
 */
export function LoginGate({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, login } = useAuth();
  const [username, setUsername]   = useState("");
  const [password, setPassword]   = useState("");
  const [error, setError]         = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Enquanto valida o token salvo, mostra spinner discreto
  if (isLoading) {
    return (
      <div className="min-h-screen min-h-dvh flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // Autenticado — renderiza o app normalmente
  if (isAuthenticated) return <>{children}</>;

  // Não autenticado — tela de login fullscreen, sem escape
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await login(username.trim(), password);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Credenciais inválidas");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen min-h-dvh flex flex-col items-center justify-center bg-background px-4">
      {/* Logo / branding */}
      <div className="mb-8 text-center">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 mb-4">
          <Lock className="w-7 h-7 text-primary" />
        </div>
        <h1 className="text-3xl font-black tracking-widest text-white uppercase">APOLO GAMES</h1>
        <p className="text-muted-foreground text-sm mt-1">Plataforma analítica · eFootball 2026</p>
      </div>

      {/* Card de login */}
      <div className="w-full max-w-sm bg-card border border-card-border rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-card-border">
          <h2 className="text-base font-bold text-white">Entrar</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Acesso restrito — somente membros autorizados</p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="text-xs text-muted-foreground uppercase tracking-wide block mb-1.5">
              Usuário
            </label>
            <input
              type="text"
              value={username}
              onChange={e => setUsername(e.target.value)}
              autoComplete="username"
              required
              autoFocus
              placeholder="seu_usuario"
              className="w-full bg-background border border-card-border rounded-lg px-4 py-2.5 text-sm text-white placeholder-muted-foreground focus:border-primary/50 focus:outline-none transition-colors"
            />
          </div>

          <div>
            <label className="text-xs text-muted-foreground uppercase tracking-wide block mb-1.5">
              Senha
            </label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              placeholder="••••••••"
              className="w-full bg-background border border-card-border rounded-lg px-4 py-2.5 text-sm text-white placeholder-muted-foreground focus:border-primary/50 focus:outline-none transition-colors"
            />
          </div>

          {error && (
            <div className="bg-destructive/10 border border-destructive/30 rounded-lg px-3 py-2 text-sm text-red-400">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 bg-primary hover:bg-primary/90 disabled:opacity-50 text-black text-sm font-bold rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {submitting ? "Entrando…" : "Entrar"}
          </button>
        </form>
      </div>

      <p className="text-xs text-muted-foreground/50 mt-6">
        Não tem acesso? Solicite ao administrador do APOLO.
      </p>
    </div>
  );
}
