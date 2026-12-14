import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { restaurants } from "@/lib/data";

const BASE_URL = "https://yum-delivery-vue.lovable.app";

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export const Route = createFileRoute("/feed.google-shopping.xml")({
  server: {
    handlers: {
      GET: () => {
        const items = restaurants.flatMap((r) =>
          r.menu.map((m) => {
            const link = `${BASE_URL}/restaurant/${r.id}`;
            return [
              "    <item>",
              `      <g:id>${esc(`${r.id}-${m.id}`)}</g:id>`,
              `      <g:title>${esc(`${m.name} — ${r.name}`)}</g:title>`,
              `      <g:description>${esc(`${m.description}. ${r.cuisine.join(", ")} delivery in Bangalore, arriving in about ${r.deliveryMins} minutes.`)}</g:description>`,
              `      <g:link>${link}</g:link>`,
              `      <g:image_link>${BASE_URL}${m.image}</g:image_link>`,
              "      <g:availability>in stock</g:availability>",
              "      <g:condition>new</g:condition>",
              `      <g:price>${m.price.toFixed(2)} INR</g:price>`,
              `      <g:brand>${esc(r.name)}</g:brand>`,
              `      <g:product_type>${esc(`Food, Beverages and Tobacco > ${m.category}`)}</g:product_type>`,
              `      <g:google_product_category>Food, Beverages &amp; Tobacco</g:google_product_category>`,
              `      <g:identifier_exists>no</g:identifier_exists>`,
              "    </item>",
            ].join("\n");
          }),
        );

        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>DoorDrop — Bangalore delivery listings</title>
    <link>${BASE_URL}</link>
    <description>Dishes available for delivery from DoorDrop kitchens in Bangalore.</description>
${items.join("\n")}
  </channel>
</rss>`;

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
