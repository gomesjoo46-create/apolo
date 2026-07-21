import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
globalThis.require = createRequire(import.meta.url);
const dir = path.dirname(fileURLToPath(import.meta.url));
await esbuild({
  entryPoints: [path.resolve(dir, "src/scripts/run-sync-resume.ts")],
  platform: "node", bundle: true, format: "esm",
  outfile: path.resolve(dir, "dist/run-sync-resume.mjs"),
  logLevel: "warning", external: ["*.node", "pg-native"],
  banner: { js: `import { createRequire as __cr } from 'node:module';\nimport __bp from 'node:path';\nimport __bu from 'node:url';\nglobalThis.require = __cr(import.meta.url);\nglobalThis.__filename = __bu.fileURLToPath(import.meta.url);\nglobalThis.__dirname = __bp.dirname(globalThis.__filename);\n` },
});
console.log("Built dist/run-sync-resume.mjs");
