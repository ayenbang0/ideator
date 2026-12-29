import next from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default [
  ...next,
  ...nextTs,
  // Liquid Glass UI files are installed verbatim and never edited.
  {
    ignores: [
      ".next/**",
      // Static-site build and Cloudflare deploy output.
      "site/**",
      ".wrangler/**",
      "test-results/**",
      "playwright-report/**",
      "next-env.d.ts",
      "src/components/liquid-glass/**",
    ],
  },
];
