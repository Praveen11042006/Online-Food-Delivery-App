import { restaurants } from "./data";
import pizza from "@/assets/food-pizza.jpg";
import sushi from "@/assets/food-sushi.jpg";
import burger from "@/assets/food-burger.jpg";
import biryani from "@/assets/food-biryani.jpg";
import ramen from "@/assets/food-ramen.jpg";
import tacos from "@/assets/food-tacos.jpg";
import dessert from "@/assets/food-dessert.jpg";

export type TrendingDish = {
  id: string;
  name: string;
  restaurant: string;
  restaurantId: string;
  price: number;
  image: string;
  badge?: string;
};

export const trendingDishes: TrendingDish[] = [
  {
    id: "t1",
    name: "Truffle Bacon Burger",
    restaurant: "Ember & Co.",
    restaurantId: "ember-co",
    price: 379,
    image: burger,
    badge: "Bestseller",
  },
  {
    id: "t2",
    name: "Margherita D.O.P.",
    restaurant: "Fornello",
    restaurantId: "fornello",
    price: 449,
    image: pizza,
    badge: "Chef's pick",
  },
  {
    id: "t3",
    name: "Hyderabadi Dum Biryani",
    restaurant: "Saffron House",
    restaurantId: "saffron-house",
    price: 389,
    image: biryani,
    badge: "Trending",
  },
  {
    id: "t4",
    name: "Dragon Roll",
    restaurant: "Sakura Bay",
    restaurantId: "sakura-bay",
    price: 549,
    image: sushi,
    badge: "New",
  },
  {
    id: "t5",
    name: "Tonkotsu Ramen",
    restaurant: "Noodle House",
    restaurantId: "noodle-house",
    price: 469,
    image: ramen,
    badge: "Hot",
  },
  {
    id: "t6",
    name: "Al Pastor Tacos",
    restaurant: "Casa Lima",
    restaurantId: "casa-lima",
    price: 329,
    image: tacos,
    badge: "Trending",
  },
  {
    id: "t7",
    name: "Molten Lava Cake",
    restaurant: "Saffron House",
    restaurantId: "saffron-house",
    price: 219,
    image: dessert,
    badge: "Sweet",
  },
];

export type Offer = {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  tint: string;
};

export const offers: Offer[] = [
  {
    id: "o1",
    code: "WELCOME50",
    title: "50% OFF up to ₹120",
    subtitle: "On your cart subtotal",
    tint: "from-amber-500/30 to-rose-500/20",
  },
  {
    id: "o2",
    code: "FREESHIP",
    title: "Free delivery",
    subtitle: "On your cart",
    tint: "from-emerald-500/30 to-teal-500/20",
  },
  {
    id: "o3",
    code: "BIRYANI20",
    title: "20% OFF your order",
    subtitle: "On the cart subtotal",
    tint: "from-rose-500/30 to-orange-500/20",
  },
  {
    id: "o4",
    code: "LATE100",
    title: "₹100 OFF your order",
    subtitle: "Flat discount on the cart",
    tint: "from-indigo-500/30 to-sky-500/20",
  },
];

export type Testimonial = {
  id: string;
  name: string;
  city: string;
  quote: string;
  rating: number;
};

export const testimonials: Testimonial[] = [
  {
    id: "r1",
    name: "Anaya Sharma",
    city: "Bangalore",
    quote: "The order page showed each step — placed, confirmed, preparing, ready for pickup.",
    rating: 5,
  },
  {
    id: "r2",
    name: "Rohan Mehta",
    city: "Mumbai",
    quote:
      "Ordering from Fornello feels like dialing the chef directly. Pizza was still crackling when it landed.",
    rating: 5,
  },
  {
    id: "r3",
    name: "Priya Iyer",
    city: "Chennai",
    quote:
      "Best biryani delivery I've used. The packaging keeps the rice fluffy, not steamed-to-death.",
    rating: 5,
  },
  {
    id: "r4",
    name: "Daniel K.",
    city: "Delhi",
    quote: "The order history was easy to follow from start to finish.",
    rating: 4,
  },
];

export type Stat = { value: string; label: string };
export const stats: Stat[] = [
  { value: "6", label: "Kitchens in the catalogue" },
  { value: "4.8★", label: "Top-rated kitchen" },
  { value: "Live", label: "Order status updates" },
  { value: "COD", label: "Cash on delivery" },
];

export const topRated = [...restaurants].sort((a, b) => b.rating - a.rating).slice(0, 4);

export type Review = {
  id: string;
  name: string;
  rating: number;
  date: string;
  text: string;
  verified?: boolean;
};

export const reviewsFor = (restaurantId: string): Review[] => {
  const seed = restaurantId.length;
  const base: Review[] = [
    {
      id: "rv1",
      name: "Anaya Sharma",
      rating: 5,
      date: "2 days ago",
      text: "Portion sizes are honest and the flavors are dialed in. Packaging kept everything piping hot.",
      verified: true,
    },
    {
      id: "rv2",
      name: "Rohan Mehta",
      rating: 5,
      date: "1 week ago",
      text: "This has become my Friday-night default. Never had a miss in 12+ orders.",
      verified: true,
    },
    {
      id: "rv3",
      name: "Priya Iyer",
      rating: 4,
      date: "3 weeks ago",
      text: "Great taste, slightly slow on a Saturday night — but worth the wait.",
      verified: true,
    },
    {
      id: "rv4",
      name: "Daniel K.",
      rating: 5,
      date: "1 month ago",
      text: "Delivery was 6 minutes ahead of ETA. The star item lived up to the hype.",
      verified: false,
    },
  ];
  return base.slice(0, 3 + (seed % 2));
};

export const ratingDistribution = (rating: number) => {
  // Deterministic split centered on the restaurant's rating.
  const five = Math.round(60 + (rating - 4) * 30);
  const four = Math.round(25 - (rating - 4) * 10);
  const three = Math.max(0, 100 - five - four - 6);
  return [
    { stars: 5, pct: five },
    { stars: 4, pct: four },
    { stars: 3, pct: three },
    { stars: 2, pct: 4 },
    { stars: 1, pct: 2 },
  ];
};
