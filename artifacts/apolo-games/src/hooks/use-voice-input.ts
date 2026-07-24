import { useState, useRef, useCallback } from "react";

// Hook de gravação de voz via SpeechRecognition (pt-BR, sem backend).
// onTranscript é chamado com o texto final de cada fala.
// interim contém o texto parcial enquanto o usuário fala.

type OnTranscript = (text: string) => void;

export function useVoiceInput(onTranscript: OnTranscript) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim]     = useState("");
  const recRef = useRef<SpeechRecognition | null>(null);

  const supported =
    typeof window !== "undefined" &&
    ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

  const stop = useCallback(() => {
    recRef.current?.stop();
    recRef.current = null;
    setListening(false);
    setInterim("");
  }, []);

  const start = useCallback(() => {
    if (!supported || listening) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SR: typeof SpeechRecognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    const rec = new SR();
    rec.lang             = "pt-BR";
    rec.continuous       = false;
    rec.interimResults   = true;

    rec.onresult = (e: SpeechRecognitionEvent) => {
      let finalText   = "";
      let interimText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText   += e.results[i][0].transcript;
        else                       interimText += e.results[i][0].transcript;
      }
      setInterim(interimText);
      if (finalText) { onTranscript(finalText.trim()); setInterim(""); }
    };

    rec.onend   = () => { setListening(false); setInterim(""); recRef.current = null; };
    rec.onerror = () => { setListening(false); setInterim(""); recRef.current = null; };

    recRef.current = rec;
    rec.start();
    setListening(true);
  }, [supported, listening, onTranscript]);

  return { start, stop, listening, interim, supported };
}
