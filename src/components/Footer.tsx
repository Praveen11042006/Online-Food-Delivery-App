import { Link } from "@tanstack/react-router";
import {
  Flame,
  Mail,
  Phone,
  MapPin,
  Globe,
  MessageCircle,
  Users,
  MapPinOff,
  ArrowRight,
} from "lucide-react";
import { motion } from "framer-motion";

export function Footer() {
  return (
    <footer className="border-t border-border bg-card/40 backdrop-blur-sm">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 py-16">
        {/* Track Order CTA */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          className="mb-14 rounded-2xl border border-border bg-secondary/40 p-8 md:p-10 flex flex-col md:flex-row items-center md:items-center justify-between gap-6 relative overflow-hidden text-center md:text-left"
        >
          <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-primary/8 blur-3xl" />
          <div className="absolute -left-10 -bottom-10 h-32 w-32 rounded-full bg-primary/8 blur-2xl" />
          <div className="relative flex flex-col sm:flex-row items-center gap-5">
            <div className="h-14 w-14 rounded-2xl bg-amber-gradient grid place-items-center shadow-glow shrink-0">
              <MapPinOff className="h-6 w-6 text-primary-foreground" strokeWidth={2.5} />
            </div>
            <div>
              <h3 className="font-display text-xl md:text-2xl tracking-tight">Track your order</h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                Follow your order from kitchen confirmation to delivery.
              </p>
            </div>
          </div>
          <Link
            to="/tracking"
            search={{ id: "" }}
            className="relative inline-flex items-center gap-2 rounded-xl bg-foreground text-background px-6 py-3 font-medium text-sm hover:scale-[1.03] hover:shadow-lg transition-all duration-500 group shrink-0"
          >
            Track now
            <ArrowRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform duration-500" />
          </Link>
        </motion.div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
          {/* Brand */}
          <div className="space-y-4">
            <Link to="/" className="inline-flex items-center gap-2 group">
              <div className="h-9 w-9 rounded-xl bg-amber-gradient grid place-items-center shadow-glow group-hover:scale-105 transition-transform duration-700">
                <Flame className="h-5 w-5 text-primary-foreground" strokeWidth={2.5} />
              </div>
              <span className="font-display text-2xl tracking-tight">DoorDrop</span>
            </Link>
            <p className="text-sm text-muted-foreground leading-relaxed">
              The neighborhood's best kitchens, on your doorstep. Order status you can follow, every
              order.
            </p>
          </div>

          {/* Quick Links */}
          <div>
            <h4 className="font-display text-lg mb-4">Explore</h4>
            <ul className="space-y-2.5">
              <li>
                <Link
                  to="/"
                  className="text-sm text-muted-foreground hover:text-foreground transition-colors duration-500"
                >
                  Home
                </Link>
              </li>
              <li>
                <Link
                  to="/tracking"
                  search={{ id: "" }}
                  className="text-sm text-muted-foreground hover:text-foreground transition-colors duration-500"
                >
                  Track Order
                </Link>
              </li>
              <li>
                <Link
                  to="/checkout"
                  className="text-sm text-muted-foreground hover:text-foreground transition-colors duration-500"
                >
                  Cart
                </Link>
              </li>
            </ul>
          </div>

          {/* Contact */}
          <div>
            <h4 className="font-display text-lg mb-4">Contact</h4>
            <ul className="space-y-2.5">
              <li className="flex items-center gap-2 text-sm text-muted-foreground">
                <Mail className="h-3.5 w-3.5 text-primary" />
                hello@doordrop.app
              </li>
              <li className="flex items-center gap-2 text-sm text-muted-foreground">
                <Phone className="h-3.5 w-3.5 text-primary" />
                +91 80 1234 5678
              </li>
              <li className="flex items-center gap-2 text-sm text-muted-foreground">
                <MapPin className="h-3.5 w-3.5 text-primary" />
                Indiranagar, Bangalore
              </li>
            </ul>
          </div>

          {/* Social */}
          <div>
            <h4 className="font-display text-lg mb-4">Follow us</h4>
            <div className="flex gap-3">
              <a
                href="https://instagram.com"
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 w-10 rounded-xl bg-card border border-border grid place-items-center hover:border-primary/50 hover:shadow-glow hover:scale-105 transition-all duration-500"
              >
                <Globe className="h-4 w-4 text-muted-foreground" />
              </a>
              <a
                href="https://twitter.com"
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 w-10 rounded-xl bg-card border border-border grid place-items-center hover:border-primary/50 hover:shadow-glow hover:scale-105 transition-all duration-500"
              >
                <MessageCircle className="h-4 w-4 text-muted-foreground" />
              </a>
              <a
                href="https://facebook.com"
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 w-10 rounded-xl bg-card border border-border grid place-items-center hover:border-primary/50 hover:shadow-glow hover:scale-105 transition-all duration-500"
              >
                <Users className="h-4 w-4 text-muted-foreground" />
              </a>
            </div>
          </div>
        </div>

        <div className="mt-12 pt-8 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} DoorDrop. All rights reserved.
          </p>
          <div className="flex gap-6 text-xs text-muted-foreground">
            <span className="hover:text-foreground transition-colors duration-500 cursor-pointer">
              Privacy Policy
            </span>
            <span className="hover:text-foreground transition-colors duration-500 cursor-pointer">
              Terms of Service
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
