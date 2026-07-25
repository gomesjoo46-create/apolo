import { useState } from "react";
import { ExternalLink, X } from "lucide-react";

/**
 * Detecta browsers embutidos (Instagram, WhatsApp, Facebook, TikTok, etc.)
 * que têm suporte limitado a áudio, câmera e APIs modernas, e mostra um
 * banner recomendando abrir no Chrome ou Safari.
 */
function isInAppBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  // Apps que usam WebView customizado
  const inAppUA = /Instagram|FBAN|FBAV|FB_IAB|Twitter|TiktokBrowser|Line\/|WhatsApp|Snapchat|Pinterest|LinkedIn/i;
  if (inAppUA.test(ua)) return true;
  // iOS WebView (não é o Safari nativo): tem "iPhone/iPad" mas não tem "Safari"
  if (/iPhone|iPad|iPod/.test(ua) && !/Safari/.test(ua) && /AppleWebKit/.test(ua)) return true;
  return false;
}

export function InAppBrowserBanner() {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || !isInAppBrowser()) return null;

  return (
    <div className="relative flex items-start gap-3 px-4 py-3 bg-amber-500/10 border-b border-amber-500/30 text-sm">
      <ExternalLink className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
      <div className="flex-1 leading-snug">
        <span className="font-semibold text-amber-300">Abre no Chrome ou Safari</span>
        <span className="text-amber-200/80 ml-1.5">
          — recursos de áudio e câmera podem não funcionar neste navegador embutido.
        </span>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="flex-shrink-0 p-0.5 rounded text-amber-400/60 hover:text-amber-300 transition-colors"
        aria-label="Fechar aviso"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
