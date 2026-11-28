import { redirect } from "next/navigation";
import { appUrl } from "@/components/brand/links";

// Normally handled by src/proxy.ts; this is the fallback.
export default function Root() {
  redirect(appUrl("/"));
}
