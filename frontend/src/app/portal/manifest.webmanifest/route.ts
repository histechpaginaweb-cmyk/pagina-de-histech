// Portal-only web app manifest. The root manifest (src/app/manifest.ts) keeps
// serving the public site; the portal layout points its metadata here instead.
export const dynamic = "force-static";

const manifest = {
  id: "/portal",
  name: "HisTech Portal Clientes",
  short_name: "HisTech Portal",
  description: "Portal de soporte de HISTECH: cree y consulte sus tickets de servicio.",
  lang: "es",
  start_url: "/portal",
  scope: "/portal/",
  display: "standalone",
  orientation: "portrait",
  background_color: "#2A1458",
  theme_color: "#7C3AED",
  // `?v=` busts cached icons on installed apps when the logo changes.
  icons: [
    { src: "/portal-icons/icon-192.png?v=2", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/portal-icons/icon-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/portal-icons/icon-maskable-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};

export function GET() {
  return new Response(JSON.stringify(manifest), {
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
