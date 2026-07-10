import React, { useState } from "react";
import { useAuth } from "@/context/AuthContext";

interface Props {
  onClose?: () => void;
  onSuccess?: () => void;
}

export function LoginModal({ onClose, onSuccess }: Props) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      if (mode === "login") await login(username, password);
      else await register(username, password);
      onSuccess?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro desconhecido");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-sm bg-gray-950 border border-gray-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-gray-800 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">
            {mode === "login" ? "Entrar" : "Criar Conta"}
          </h2>
          {onClose && (
            <button onClick={onClose} className="text-gray-500 hover:text-white text-2xl leading-none">×</button>
          )}
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="text-xs text-gray-400 uppercase tracking-wide block mb-1.5">Username</label>
            <input
              type="text"
              value={username}
              onChange={e => setUsername(e.target.value)}
              autoComplete="username"
              required
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:border-green-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="text-xs text-gray-400 uppercase tracking-wide block mb-1.5">Password</label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              required
              className="w-full bg-gray-900 border border-gray-700 rounded-lg px-4 py-2.5 text-sm text-white focus:border-green-500 focus:outline-none"
            />
            {mode === "register" && (
              <p className="text-xs text-gray-600 mt-1">Mínimo 6 caracteres</p>
            )}
          </div>
          {error && <p className="text-sm text-red-400">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 bg-green-500 hover:bg-green-400 disabled:opacity-50 text-black text-sm font-bold rounded-lg transition-colors"
          >
            {loading ? "Aguarde…" : mode === "login" ? "Entrar" : "Criar Conta"}
          </button>
          <p className="text-center text-sm text-gray-500">
            {mode === "login" ? (
              <>Não tem conta?{" "}
                <button type="button" onClick={() => { setMode("register"); setError(""); }}
                  className="text-green-400 hover:text-green-300">Criar agora</button>
              </>
            ) : (
              <>Já tem conta?{" "}
                <button type="button" onClick={() => { setMode("login"); setError(""); }}
                  className="text-green-400 hover:text-green-300">Entrar</button>
              </>
            )}
          </p>
        </form>
      </div>
    </div>
  );
}
