export type BlogPost = {
  slug: string;
  path: string;
  title: string;
  excerpt: string;
  tags: string[];
  updated: string;
};

export const BLOG_POSTS: BlogPost[] = [
  {
    slug: "best-delivery-bangalore",
    path: "/blog/best-delivery-bangalore",
    title: "Best food delivery in Bangalore — 2026 guide",
    excerpt:
      "Top-rated kitchens for delivery across Indiranagar, Koramangala, HSR Layout and Whitefield, ranked by rating and delivery time.",
    tags: ["Bangalore", "Guide", "Delivery", "Indiranagar", "Koramangala", "HSR", "Whitefield"],
    updated: "2026-09-01",
  },
];
