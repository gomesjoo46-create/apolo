import React, { useState } from "react";
import { Mic, MicOff, Send, CheckCircle, Loader2, MessageSquarePlus } from "lucide-react";
import { useVoiceInput } from "@/hooks/use-voice-input";
import { getSessionId } from "@/hooks/use-analytics";
import { toast } from "sonner";

const BASE_URL = import.meta.env.BASE_URL ?? "/";
const api = (path: string) => `${BASE_URL}api${path}`;

export default function Feedback() {
  const [text, setText]       = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent]       = useState(false);

  const voice = useVoiceInput((transcript) => {
    setText(prev => (prev.trim() ? `${prev} ${transcript}` : transcript));
  });

  async function handleSubmit() {
    if (!text.trim() || text.trim().length < 5) {
      toast.error("Escreve um pouco mais antes de enviar.");
      return;
    }
    setSending(true);
    try {
      const resp = await fetch(api("/feedback"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: getSessionId(), text: text.trim() }),
      });
      if (!resp.ok) throw new Error("erro");
      setSent(true);
    } catch {
      toast.error("Erro ao enviar. Tenta de novo.");
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center space-y-4">
        <CheckCircle className="w-16 h-16 text-green-400" />
        <h2 className="text-2xl font-bold text-white">Valeu pelo feedback!</h2>
        <p className="text-gray-400 max-w-xs">
          Mensagem recebida. Fica de olho nas atualizações.
        </p>
        <button
          onClick={() => { setSent(false); setText(""); }}
          className="mt-2 px-6 py-2 border border-gray-700 text-gray-300 hover:text-white rounded-lg text-sm transition-colors"
        >
          Mandar outra mensagem
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto py-10 px-4 space-y-6">
      {/* Header */}
      <div className="space-y-1">
        <div className="flex items-center gap-3">
          <MessageSquarePlus className="w-6 h-6 text-primary" />
          <h1 className="text-2xl font-bold text-white">Feedback</h1>
        </div>
        <p className="text-sm text-gray-400 pl-9">
          Conta o que pode melhorar no app — qualquer sugestão, erro ou ideia. Pode gravar ou digitar.
        </p>
      </div>

      {/* Text area */}
      <div className="relative">
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={
            voice.listening
              ? "Gravando… fala o que quiser."
              : "Ex: \"Seria legal ter filtro por posição na busca de jogadores\""
          }
          rows={6}
          className="w-full bg-card border border-card-border rounded-xl px-4 py-3 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-primary/50 resize-none leading-relaxed"
        />
        {voice.interim && (
          <p className="absolute bottom-3 left-4 right-4 text-xs text-primary/60 italic truncate">
            {voice.interim}…
          </p>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center gap-3">
        {voice.supported && (
          <button
            type="button"
            onClick={voice.listening ? voice.stop : voice.start}
            title={voice.listening ? "Parar gravação" : "Gravar mensagem de voz"}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-medium transition-all ${
              voice.listening
                ? "border-red-500/50 bg-red-500/10 text-red-400 animate-pulse"
                : "border-card-border text-gray-400 hover:border-primary/40 hover:text-white"
            }`}
          >
            {voice.listening ? (
              <><MicOff className="w-4 h-4" /> Parar</>
            ) : (
              <><Mic className="w-4 h-4" /> Gravar</>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={handleSubmit}
          disabled={sending || !text.trim() || text.trim().length < 5}
          className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-primary hover:bg-primary/90 disabled:opacity-40 text-black font-bold rounded-xl text-sm transition-colors"
        >
          {sending ? (
            <><Loader2 className="w-4 h-4 animate-spin" /> Enviando…</>
          ) : (
            <><Send className="w-4 h-4" /> Enviar Feedback</>
          )}
        </button>
      </div>

      <p className="text-xs text-gray-600 text-center">
        Anônimo — não associamos seu feedback a nenhuma conta.
      </p>
    </div>
  );
}
