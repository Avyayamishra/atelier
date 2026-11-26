"use client";

/**
 * ATELIER — KPI ICON VOCABULARY
 *
 * The curated set of glyphs a headline figure may carry — enough to say
 * "money", "people", "growth", "product", "place" and "time" without
 * turning the board into a sticker sheet.
 */

import {
  Award,
  BarChart3,
  Box,
  Briefcase,
  Calendar,
  CreditCard,
  DollarSign,
  Globe2,
  Hash,
  Heart,
  Layers,
  MapPin,
  Package,
  Percent,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Users,
  Utensils,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export const KPI_ICONS: Record<string, LucideIcon> = {
  trendingUp: TrendingUp,
  trendingDown: TrendingDown,
  dollar: DollarSign,
  percent: Percent,
  wallet: Wallet,
  creditCard: CreditCard,
  receipt: Receipt,
  users: Users,
  userCheck: Users,
  box: Box,
  package: Package,
  shoppingBag: ShoppingBag,
  shoppingCart: ShoppingCart,
  briefcase: Briefcase,
  award: Award,
  target: Target,
  calendar: Calendar,
  clock: Calendar,
  mapPin: MapPin,
  globe: Globe2,
  layers: Layers,
  hash: Hash,
  heart: Heart,
  sparkles: Sparkles,
  chart: BarChart3,
  utensils: Utensils,
};

export const KPI_ICON_NAMES = Object.keys(KPI_ICONS);

export function kpiIcon(name: string | null | undefined): LucideIcon | null {
  if (!name) return null;
  return KPI_ICONS[name] ?? null;
}
