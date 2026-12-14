import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { restaurants } from "@/lib/data";

const BASE_URL = "https://yum-delivery-vue.lovable.app";

export const Route = createFileRoute("/sitemap-pages.xml")({
  server: {
    handlers: {
      GET: () => {
        const paths = [
          { path: "/", priority: "1.0", changefreq: "daily" },
          ...restaurants.map((r) => ({
            path: `/restaurant/${r.id}`,
            priority: "0.8",
            changefreq: "weekly",
          })),
        ];

        const urls = paths
          .map(
            (e) =>
              `  <url>\n    <loc>${BASE_URL}${e.path}</loc>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`,
          )
          .join("\n");

        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;

        return new Response(xml, {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
