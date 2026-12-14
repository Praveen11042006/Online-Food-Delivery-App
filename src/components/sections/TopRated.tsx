import { topRated } from "@/lib/mock-extras";
import { RestaurantCard } from "@/components/RestaurantCard";
import { SectionHeader } from "./SectionHeader";

export function TopRated() {
  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 py-12">
      <SectionHeader
        eyebrow="Top rated"
        title="Highest scoring kitchens"
        subtitle="Explore top-rated kitchens."
      />
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {topRated.map((r, i) => (
          <RestaurantCard key={r.id} r={r} i={i} />
        ))}
      </div>
    </section>
  );
}
