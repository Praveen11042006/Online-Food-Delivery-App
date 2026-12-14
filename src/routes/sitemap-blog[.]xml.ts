import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { BLOG_POSTS } from "@/lib/blog";

const BASE_URL = "https://yum-delivery-vue.lovable.app";

export const Route = createFileRoute("/sitemap-blog.xml")({
  server: {
    handlers: {
      GET: () => {
        const entries = [
          {
            path: "/blog/search",
            priority: "0.6",
            changefreq: "weekly",
            lastmod: new Date().toISOString().slice(0, 10),
          },
          ...BLOG_POSTS.map((p) => ({
            path: p.path,
            priority: "0.7",
            changefreq: "weekly",
            lastmod: p.updated,
          })),
        ];

        const urls = entries
          .map(
            (e) =>
              `  <url>\n    <loc>${BASE_URL}${e.path}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority}</priority>\n  </url>`,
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
