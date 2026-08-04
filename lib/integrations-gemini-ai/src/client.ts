import { GoogleGenAI } from "@google/genai";

// Duas formas de autenticar:
// 1. Replit AI Integrations (dev): AI_INTEGRATIONS_GEMINI_API_KEY + AI_INTEGRATIONS_GEMINI_BASE_URL
// 2. Hospedagem externa (Vercel/Render): GEMINI_API_KEY com a API pública do Google
const proxyKey = process.env.AI_INTEGRATIONS_GEMINI_API_KEY;
const proxyUrl = process.env.AI_INTEGRATIONS_GEMINI_BASE_URL;
const directKey = process.env.GEMINI_API_KEY;

if (!(proxyKey && proxyUrl) && !directKey) {
  throw new Error(
    "Gemini credentials missing. Set GEMINI_API_KEY (external hosting) or AI_INTEGRATIONS_GEMINI_API_KEY + AI_INTEGRATIONS_GEMINI_BASE_URL (Replit).",
  );
}

export const ai =
  proxyKey && proxyUrl
    ? new GoogleGenAI({
        apiKey: proxyKey,
        httpOptions: { apiVersion: "", baseUrl: proxyUrl },
      })
    : new GoogleGenAI({ apiKey: directKey! });
