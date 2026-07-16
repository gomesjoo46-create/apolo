---
name: Gemini JSON extraction
description: Reliable pattern for extracting JSON from Gemini text responses; avoids truncation and markdown wrapper issues
---

**Problem:** `response.text` may include:
1. Markdown fences (` ```json ... ``` `)
2. Truncated JSON mid-string if `maxOutputTokens` is too low (response cut before closing `}`)

**Solution:**
```ts
// 1. Raise token limit — Portuguese text is token-heavy; 8192 is safe
config: { maxOutputTokens: 8192 }

// 2. Extract JSON robustly — don't rely on regex stripping
const raw = response.text ?? "";
const firstBrace = raw.indexOf("{");
const lastBrace  = raw.lastIndexOf("}");
if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
  // Gemini failed to produce valid JSON — log raw for debugging, return null
  console.error("[module] Gemini no-JSON. Raw:", raw.slice(0, 200));
  return null;
}
const cleaned = raw.slice(firstBrace, lastBrace + 1);
const parsed = JSON.parse(cleaned);
```

**Why:** Simple regex strips like `replace(/^```json/, "")` miss cases where there's leading text or multi-line markdown. Slicing from first `{` to last `}` is robust against all wrapper patterns.

**Prompt tip:** Ask for "APENAS um objeto JSON válido, sem markdown" and provide the expected JSON shape inline as a template. This reduces the chance of Gemini adding preamble text.
