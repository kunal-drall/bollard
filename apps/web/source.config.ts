import { defineConfig, defineDocs } from "fumadocs-mdx/config";

// Bollard docs content lives in content/docs and is served at /docs.
export const docs = defineDocs({
  dir: "content/docs",
});

export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: {
      themes: { light: "github-light", dark: "github-dark" },
    },
  },
});
