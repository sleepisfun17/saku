import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  {
    rules: {
      // Destructuring is used to drop properties from an object (`{ period: _period, ...totals }`), so unused
      // siblings of a rest element and `_`-prefixed names are intentional.
      "@typescript-eslint/no-unused-vars": ["warn", { ignoreRestSiblings: true, argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      // The React Compiler is not enabled in this project, so its "cannot be memoized" advisory for
      // TanStack Table's useReactTable() (the deliberate ledger table library) has nothing to act on.
      "react-hooks/incompatible-library": "off",
    },
  },
  {
    // The Electron main process is plain CommonJS by design (desktop/ is its own npm package).
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  globalIgnores([".next/**", "desktop/dist/**", "desktop/app-server/**", "drizzle/**", "node_modules/**", "promo/.work/**", "promo/out/**", ".npm-cache/**", "next-env.d.ts"]),
]);
