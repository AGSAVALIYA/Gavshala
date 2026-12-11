import { Drum, House, Landmark, MapPinned, NotebookTabs, ReceiptIndianRupee, Settings, Tent, Tractor, UsersRound, Wallet, type LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import { CowIcon } from "../components/CowIcon";
import { useCan } from "./data";

export interface Module {
  /** Also the key of its name in `tiles.*`. */
  key: string;
  to: string;
  Icon: LucideIcon | ComponentType<{ className?: string }>;
  /** Background and darker edge of its colour. */
  color: string;
}

export const HOME: Module = { key: "home", to: "/", Icon: House, color: "bg-brand border-brand-deep" };

/** The parts of the app this person may open, in the order of the home screen. */
export function useModules(): Module[] {
  const settings = [useCan("roles.manage"), useCan("audit.view"), useCan("places.manage"), useCan("lists.manage")].some(Boolean);
  const expenses = [useCan("expenses.add"), useCan("expenses.view_all")].some(Boolean);
  const money = [useCan("finance.view"), useCan("finance.manage")].some(Boolean);
  const pay = [useCan("salary.view"), useCan("salary.manage")].some(Boolean);
  const slips = [useCan("slips.fill"), useCan("slips.view_all"), useCan("slips.manage"), useCan("cash.confirm")].some(Boolean);
  const all: (Module | false)[] = [
    { key: "people", to: "/people", Icon: UsersRound, color: "bg-m-people border-m-people-deep" },
    { key: "teams", to: "/teams", Icon: Drum, color: "bg-m-teams border-m-teams-deep" },
    { key: "cattle", to: "/cattle", Icon: CowIcon, color: "bg-m-cattle border-m-cattle-deep" },
    expenses && { key: "expense", to: "/expenses", Icon: ReceiptIndianRupee, color: "bg-m-expense border-m-expense-deep" },
    slips && { key: "slips", to: "/slips", Icon: NotebookTabs, color: "bg-m-slips border-m-slips-deep" },
    { key: "events", to: "/events", Icon: Tent, color: "bg-m-events border-m-events-deep" },
    money && { key: "bank", to: "/money", Icon: Landmark, color: "bg-m-bank border-m-bank-deep" },
    pay && { key: "pay", to: "/pay", Icon: Wallet, color: "bg-m-pay border-m-pay-deep" },
    { key: "things", to: "/things", Icon: Tractor, color: "bg-m-things border-m-things-deep" },
    { key: "land", to: "/land", Icon: MapPinned, color: "bg-m-land border-m-land-deep" },
    settings && { key: "settings", to: "/settings", Icon: Settings, color: "bg-m-settings border-m-settings-deep" },
  ];
  return all.filter((m): m is Module => !!m);
}
