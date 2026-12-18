import type { MetadataRoute } from "next";
import { siteConfig } from "@/lib/site";

// Served as a plain route handler (not the `manifest.ts` file convention) so the
// portal layout can override `metadata.manifest` with its own manifest. Next gives
// the file convention priority over layout metadata, which would hide the portal one.
export const dynamic = "force-static";

export function GET() {
  const manifest: MetadataRoute.Manifest = {
    name: `${siteConfig.legalName}`,
    short_name: siteConfig.name,
    description: siteConfig.description,
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#7C3AED",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json; charset=utf-8" },
  });
}
