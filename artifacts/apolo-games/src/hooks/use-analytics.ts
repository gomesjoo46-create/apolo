import { useEffect, useRef } from "react";
import { useLocation } from "wouter";

const BASE_URL = import.meta.env.BASE_URL ?? "/";
const api = (path: string) => `${BASE_URL}api${path}`;

export function getSessionId(): string {
  let id = localStorage.getItem("apolo_session_id");
  if (!id) {
    id = Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem("apolo_session_id", id);
  }
  return id;
}

// Dispara um page_view silencioso no backend a cada mudança de rota.
// Deve ser chamado dentro do Router (dentro de WouterRouter).
export function useAnalytics() {
  const [location] = useLocation();
  const lastRoute  = useRef<string | null>(null);

  useEffect(() => {
    if (location === lastRoute.current) return;
    lastRoute.current = location;
    const sessionId = getSessionId();
    fetch(api("/analytics/event"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, eventType: "page_view", route: location }),
    }).catch(() => {}); // fire-and-forget
  }, [location]);
}
