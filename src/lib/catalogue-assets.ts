/**
 * Bundled catalogue images.
 *
 * The deployed `public.restaurants` / `public.menu_items` tables store the
 * **logical asset key** of `src/assets` (for example `"food-burger.jpg"`), not a
 * URL — no storage bucket exists yet. Importing the files here keeps Vite's hashed
 * asset URLs working exactly as before, and keeps this mapping out of the pure
 * adapter (`catalog.ts`) so it can be unit tested without image imports.
 */
import burger from "@/assets/food-burger.jpg";
import sushi from "@/assets/food-sushi.jpg";
import pizza from "@/assets/food-pizza.jpg";
import biryani from "@/assets/food-biryani.jpg";
import ramen from "@/assets/food-ramen.jpg";
import tacos from "@/assets/food-tacos.jpg";
import dessert from "@/assets/food-dessert.jpg";

export const CATALOGUE_ASSETS: Readonly<Record<string, string>> = Object.freeze({
  "food-burger.jpg": burger,
  "food-sushi.jpg": sushi,
  "food-pizza.jpg": pizza,
  "food-biryani.jpg": biryani,
  "food-ramen.jpg": ramen,
  "food-tacos.jpg": tacos,
  "food-dessert.jpg": dessert,
});
