import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";

/**
 * Banner de instalação do app (PWA).
 * - Android/Chrome: captura o evento `beforeinstallprompt` e mostra um botão
 *   "Instalar app" que dispara o prompt nativo — sem precisar ir no menu.
 * - iOS/Safari: não existe beforeinstallprompt; mostra instrução de
 *   "Compartilhar → Adicionar à Tela de Início".
 * Não aparece se o app já está instalado (display-mode: standalone)
 * ou se o usuário dispensou nos últimos 7 dias.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "apolo_install_dismissed_at";
const DISMISS_DAYS = 7;

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

function isIosSafari(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    return Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

export function InstallBanner() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIos, setShowIos] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (isStandalone() || recentlyDismissed()) return;

    function onPrompt(e: Event) {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    }
    window.addEventListener("beforeinstallprompt", onPrompt);

    if (isIosSafari()) setShowIos(true);

    function onInstalled() {
      setDeferred(null);
      setShowIos(false);
    }
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* noop */
    }
    setHidden(true);
  }

  async function install() {
    if (!deferred) return;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    setDeferred(null);
    if (choice.outcome === "dismissed") dismiss();
  }

  if (hidden || (!deferred && !showIos)) return null;

  return (
    <div className="fixed bottom-0 inset-x-0 z-30 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
      <div className="flex items-center gap-3 bg-sidebar border border-primary/40 rounded-xl px-4 py-3 shadow-lg shadow-black/40">
        <img src="/icon-192.png" alt="" className="w-9 h-9 rounded-lg flex-shrink-0" />
        <div className="flex-1 min-w-0 leading-snug">
          <p className="text-sm font-semibold text-white">Instale o APOLO GAMES</p>
          {deferred ? (
            <p className="text-xs text-sidebar-foreground/70">
              App na tela inicial, em tela cheia, sem navegador.
            </p>
          ) : (
            <p className="text-xs text-sidebar-foreground/70">
              Toque em <Share className="inline w-3.5 h-3.5 -mt-0.5" /> e depois em{" "}
              <span className="font-semibold text-white">"Adicionar à Tela de Início"</span>.
            </p>
          )}
        </div>
        {deferred && (
          <button
            type="button"
            onClick={() => void install()}
            className="flex-shrink-0 flex items-center gap-1.5 bg-primary hover:bg-primary/90 text-black text-xs font-bold px-3.5 py-2 rounded-lg transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Instalar
          </button>
        )}
        <button
          type="button"
          onClick={dismiss}
          className="flex-shrink-0 p-1 rounded text-sidebar-foreground/50 hover:text-white transition-colors"
          aria-label="Fechar"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
