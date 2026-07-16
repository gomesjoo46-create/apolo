---
name: Express body size limit for image uploads
description: Express default 100kb JSON body limit causes 413 errors for base64 image uploads; must be raised in app.ts
---

**Location:** `artifacts/api-server/src/app.ts`

**Fix:**
```ts
app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true, limit: "20mb" }));
```

**Why:** Base64-encoded screenshots (PNG/JPG) from eFootball are typically 500KB–3MB. The default Express `body-parser` JSON limit is 100KB, causing `PayloadTooLargeError` (HTTP 413). Any endpoint that accepts `imageBase64` in the request body needs this limit raised globally.
