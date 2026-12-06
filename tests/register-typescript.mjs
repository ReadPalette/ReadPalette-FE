import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const sourceRoot = new URL("../src/", import.meta.url);
const isSource = (url) => url?.startsWith(sourceRoot.href);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const alias = specifier.startsWith("@/");
    const relative = specifier.startsWith(".") && isSource(context.parentURL);
    if (alias || relative) {
      const url = alias ? new URL(specifier.slice(2), sourceRoot) : new URL(specifier, context.parentURL);
      for (const suffix of [".ts", ".tsx"]) {
        const candidate = new URL(url.href + suffix);
        if (existsSync(candidate)) return nextResolve(candidate.href, context);
      }
    }
    return nextResolve(specifier === "next/link" ? "next/link.js" : specifier, context);
  },
  load(url, context, nextLoad) {
    if (!isSource(url) || !/\.tsx?$/.test(url)) return nextLoad(url, context);
    const fileName = fileURLToPath(url);
    const { outputText } = ts.transpileModule(readFileSync(fileName, "utf8"), {
      fileName,
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
