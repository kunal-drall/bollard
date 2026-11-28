import { createFromSource } from "fumadocs-core/search/server";
import { source } from "@/lib/docs/source";

// Full-text search for the docs dialog (RootProvider points its `api` here).
export const { GET } = createFromSource(source);
