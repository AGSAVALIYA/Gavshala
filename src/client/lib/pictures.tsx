import { Bus, Droplets, HardHat, Hammer, Package, Speaker, Sprout, Stethoscope, Truck, Utensils, Wheat, Zap, type LucideIcon } from "lucide-react";

/** A small picture for each kind of expense the app starts with, for people who read slowly. */
const KINDS: Record<string, LucideIcon> = {
  fodder: Wheat,
  feed: Sprout,
  medical: Stethoscope,
  wages: HardHat,
  electricity: Zap,
  water: Droplets,
  building: Hammer,
  vehicle: Truck,
  sound: Speaker,
  travel: Bus,
  food: Utensils,
};

/** Kinds added later in settings get the plain box. */
export function KindIcon({ id }: { id: string }) {
  const Icon = KINDS[id.split(":")[1] ?? ""] ?? Package;
  return <Icon className="size-5 shrink-0" aria-hidden />;
}
