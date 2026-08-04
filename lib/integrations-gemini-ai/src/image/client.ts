import { GoogleGenAI, Modality } from "@google/genai";

// Mesmas duas formas de autenticar do client principal:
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

export async function generateImage(
  prompt: string
): Promise<{ b64_json: string; mimeType: string }> {
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash-image",
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    config: {
      responseModalities: [Modality.TEXT, Modality.IMAGE],
    },
  });

  const candidate = response.candidates?.[0];
  const imagePart = candidate?.content?.parts?.find(
    (part: { inlineData?: { data?: string; mimeType?: string } }) => part.inlineData
  );

  if (!imagePart?.inlineData?.data) {
    throw new Error("No image data in response");
  }

  return {
    b64_json: imagePart.inlineData.data,
    mimeType: imagePart.inlineData.mimeType || "image/png",
  };
}
