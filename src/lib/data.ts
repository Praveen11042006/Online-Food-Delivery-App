import pizza from "@/assets/food-pizza.jpg";
import sushi from "@/assets/food-sushi.jpg";
import burger from "@/assets/food-burger.jpg";
import biryani from "@/assets/food-biryani.jpg";
import ramen from "@/assets/food-ramen.jpg";
import tacos from "@/assets/food-tacos.jpg";
import dessert from "@/assets/food-dessert.jpg";

export type MenuItem = {
  id: string;
  name: string;
  description: string;
  price: number;
  image: string;
  veg: boolean;
  category: string;
};

export type Restaurant = {
  id: string;
  name: string;
  cuisine: string[];
  image: string;
  rating: number;
  deliveryMins: number;
  priceForTwo: number;
  tagline: string;
  offer?: string;
  menu: MenuItem[];
};

const make = (items: Omit<MenuItem, "id">[]): MenuItem[] =>
  items.map((it, i) => ({ ...it, id: `${it.name}-${i}`.toLowerCase().replace(/\s+/g, "-") }));

export const restaurants: Restaurant[] = [
  {
    id: "ember-co",
    name: "Ember & Co.",
    cuisine: ["American", "Burgers"],
    image: burger,
    rating: 4.7,
    deliveryMins: 22,
    priceForTwo: 420,
    tagline: "Wood-fired smash burgers",
    offer: "50% OFF up to ₹120",
    menu: make([
      {
        name: "Classic Smash",
        description: "Double patty, american cheese, house sauce",
        price: 289,
        image: burger,
        veg: false,
        category: "Burgers",
      },
      {
        name: "Truffle Bacon",
        description: "Smoked bacon, truffle aioli, caramelized onion",
        price: 379,
        image: burger,
        veg: false,
        category: "Burgers",
      },
      {
        name: "Garden Smash",
        description: "Beet patty, smoked gouda, pickled onions",
        price: 269,
        image: burger,
        veg: true,
        category: "Burgers",
      },
      {
        name: "Salted Fries",
        description: "Hand-cut, double fried, sea salt",
        price: 149,
        image: burger,
        veg: true,
        category: "Sides",
      },
    ]),
  },
  {
    id: "sakura-bay",
    name: "Sakura Bay",
    cuisine: ["Japanese", "Sushi"],
    image: sushi,
    rating: 4.8,
    deliveryMins: 28,
    priceForTwo: 780,
    tagline: "Omakase, delivered.",
    offer: "Free miso with orders ₹500+",
    menu: make([
      {
        name: "Salmon Nigiri (6pc)",
        description: "Hand-pressed sushi rice, fresh salmon",
        price: 449,
        image: sushi,
        veg: false,
        category: "Sushi",
      },
      {
        name: "Dragon Roll",
        description: "Eel, avocado, cucumber, sweet glaze",
        price: 549,
        image: sushi,
        veg: false,
        category: "Rolls",
      },
      {
        name: "Avocado Roll",
        description: "Hass avocado, sesame, nori",
        price: 329,
        image: sushi,
        veg: true,
        category: "Rolls",
      },
      {
        name: "Tonkotsu Ramen",
        description: "12-hour pork broth, chashu, ajitama",
        price: 469,
        image: ramen,
        veg: false,
        category: "Hot",
      },
    ]),
  },
  {
    id: "fornello",
    name: "Fornello",
    cuisine: ["Italian", "Pizza"],
    image: pizza,
    rating: 4.6,
    deliveryMins: 30,
    priceForTwo: 560,
    tagline: "Napoli-style sourdough pizza",
    menu: make([
      {
        name: "Margherita D.O.P.",
        description: "San marzano, fior di latte, basil",
        price: 449,
        image: pizza,
        veg: true,
        category: "Pizza",
      },
      {
        name: "Diavola",
        description: "Spicy soppressata, chili oil, mozzarella",
        price: 549,
        image: pizza,
        veg: false,
        category: "Pizza",
      },
      {
        name: "Tartufo",
        description: "Truffle cream, mushrooms, fontina",
        price: 689,
        image: pizza,
        veg: true,
        category: "Pizza",
      },
      {
        name: "Tiramisu",
        description: "Mascarpone, espresso, cocoa",
        price: 249,
        image: dessert,
        veg: true,
        category: "Dolci",
      },
    ]),
  },
  {
    id: "saffron-house",
    name: "Saffron House",
    cuisine: ["Indian", "Biryani"],
    image: biryani,
    rating: 4.5,
    deliveryMins: 35,
    priceForTwo: 480,
    tagline: "Heritage biryanis, dum-cooked.",
    offer: "20% OFF your order",
    menu: make([
      {
        name: "Hyderabadi Dum Biryani",
        description: "Aged basmati, slow-cooked chicken, saffron",
        price: 389,
        image: biryani,
        veg: false,
        category: "Biryani",
      },
      {
        name: "Veg Dum Biryani",
        description: "Garden vegetables, fried onions, mint",
        price: 289,
        image: biryani,
        veg: true,
        category: "Biryani",
      },
      {
        name: "Lava Cake",
        description: "Molten chocolate, vanilla bean ice cream",
        price: 219,
        image: dessert,
        veg: true,
        category: "Dessert",
      },
    ]),
  },
  {
    id: "casa-lima",
    name: "Casa Lima",
    cuisine: ["Mexican", "Tacos"],
    image: tacos,
    rating: 4.4,
    deliveryMins: 25,
    priceForTwo: 450,
    tagline: "Street tacos from Mexico City",
    menu: make([
      {
        name: "Al Pastor Tacos (3)",
        description: "Pineapple-marinated pork, onion, cilantro",
        price: 329,
        image: tacos,
        veg: false,
        category: "Tacos",
      },
      {
        name: "Carnitas Tacos (3)",
        description: "Slow-braised pork, salsa verde",
        price: 349,
        image: tacos,
        veg: false,
        category: "Tacos",
      },
      {
        name: "Hongos Tacos (3)",
        description: "Charred mushrooms, queso fresco",
        price: 289,
        image: tacos,
        veg: true,
        category: "Tacos",
      },
    ]),
  },
  {
    id: "noodle-house",
    name: "Noodle House",
    cuisine: ["Asian", "Ramen"],
    image: ramen,
    rating: 4.6,
    deliveryMins: 32,
    priceForTwo: 520,
    tagline: "Slow-simmered broths, fresh noodles.",
    menu: make([
      {
        name: "Miso Ramen",
        description: "Fermented miso, corn, scallion, butter",
        price: 429,
        image: ramen,
        veg: true,
        category: "Ramen",
      },
      {
        name: "Shoyu Chicken Ramen",
        description: "Soy-based broth, grilled chicken, egg",
        price: 469,
        image: ramen,
        veg: false,
        category: "Ramen",
      },
    ]),
  },
];

export const cuisines = [
  "All",
  "Burgers",
  "Pizza",
  "Sushi",
  "Indian",
  "Mexican",
  "Ramen",
  "Dessert",
];

export const getRestaurant = (id: string) => restaurants.find((r) => r.id === id);
