import {
  ClipboardCheck,
  Drum,
  Landmark,
  NotebookTabs,
  ReceiptIndianRupee,
  Settings,
  Tent,
  Tractor,
  Wallet,
  UsersRound,
} from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { todayIST } from "../../shared/dates";
import type { Me } from "../../shared/types";
import { CowIcon } from "../components/CowIcon";
import { Shell } from "../components/Shell";
import { Avatar } from "../components/ui";
import { fullName, useCan, useDuties, useEvents } from "../lib/data";

interface TileDef {
  key: string;
  to?: string;
  icon: ReactNode;
  color: string;
}

const icon = "size-14";

function Tile({ def, label, soon }: { def: TileDef; label: string; soon?: string }) {
  const inner = (
    <>
      {def.icon}
      <span className="text-xl font-bold leading-tight">{label}</span>
      {soon && (
        <span className="absolute right-2 top-2 rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-ink">
          {soon}
        </span>
      )}
    </>
  );
  const shape = `relative flex min-h-36 flex-col items-center justify-center gap-2 rounded-3xl p-3 text-center text-white ${def.color}`;
  return def.to ? (
    <Link to={def.to} className={`pressable ${shape}`}>
      {inner}
    </Link>
  ) : (
    <div className={`${shape} border-b-[5px] opacity-45`} aria-disabled>
      {inner}
    </div>
  );
}

export function Home({ me }: { me: Me }) {
  const { t } = useTranslation();
  const settings = [
    useCan("roles.manage"),
    useCan("audit.view"),
    useCan("places.manage"),
    useCan("lists.manage"),
  ].some(Boolean);

  const expenses = [useCan("expenses.add"), useCan("expenses.view_all")].some(Boolean);
  const money = [useCan("finance.view"), useCan("finance.manage")].some(Boolean);
  const pay = [useCan("salary.view"), useCan("salary.manage")].some(Boolean);
  const slips = [useCan("slips.fill"), useCan("slips.view_all"), useCan("slips.manage"), useCan("cash.confirm")].some(Boolean);

  // Work given to this person at a program or event that is not over yet.
  const today = todayIST();
  const events = useEvents();
  const duties = useDuties();
  const myDuties = (duties.data ?? []).flatMap((d) => {
    const event = events.data?.find((e) => e.id === d.eventId && e.status === "open" && e.toDate >= today);
    const mine = d.mainPersonId === me.personId || d.backupPersonId === me.personId || d.helperIds.includes(me.personId);
    return event && mine && d.isActive ? [{ duty: d, event }] : [];
  });

  const ready: TileDef[] = [
    { key: "people", to: "/people", icon: <UsersRound className={icon} strokeWidth={2.2} />, color: "bg-m-people border-m-people-deep" },
    { key: "teams", to: "/teams", icon: <Drum className={icon} strokeWidth={2.2} />, color: "bg-m-teams border-m-teams-deep" },
    { key: "cattle", to: "/cattle", icon: <CowIcon className={icon} />, color: "bg-m-cattle border-m-cattle-deep" },
    ...(expenses
      ? [{ key: "expense", to: "/expenses", icon: <ReceiptIndianRupee className={icon} strokeWidth={2.2} />, color: "bg-m-expense border-m-expense-deep" }]
      : []),
    ...(slips
      ? [{ key: "slips", to: "/slips", icon: <NotebookTabs className={icon} strokeWidth={2.2} />, color: "bg-m-slips border-m-slips-deep" }]
      : []),
    { key: "events", to: "/events", icon: <Tent className={icon} strokeWidth={2.2} />, color: "bg-m-events border-m-events-deep" },
    ...(money
      ? [{ key: "bank", to: "/money", icon: <Landmark className={icon} strokeWidth={2.2} />, color: "bg-m-bank border-m-bank-deep" }]
      : []),
    ...(pay
      ? [{ key: "pay", to: "/pay", icon: <Wallet className={icon} strokeWidth={2.2} />, color: "bg-m-pay border-m-pay-deep" }]
      : []),
    { key: "things", to: "/things", icon: <Tractor className={icon} strokeWidth={2.2} />, color: "bg-m-things border-m-things-deep" },
    ...(settings
      ? [{ key: "settings", to: "/settings", icon: <Settings className={icon} strokeWidth={2.2} />, color: "bg-m-settings border-m-settings-deep" }]
      : []),
  ];

  return (
    <Shell
      title={t("app.name")}
      right={
        <Link to="/me" aria-label={t("me.title")} className="rounded-full border-2 border-white/70">
          <Avatar name={me.name} id={me.personId} />
        </Link>
      }
    >
      <p className="text-lg text-ink-soft">{t("home.greeting")},</p>
      <p className="mb-5 text-3xl font-bold leading-tight">{fullName(me.name, me.honorific)}</p>
      {myDuties.length > 0 && (
        <ul className="mb-4 space-y-2">
          {myDuties.map(({ duty, event }) => (
            <li key={duty.id}>
              <Link
                to={`/events/${event.id}`}
                className="flex items-center gap-3 rounded-2xl border-2 border-m-events bg-card px-4 py-3"
              >
                <ClipboardCheck className="size-8 shrink-0 text-m-events" aria-hidden />
                <span className="min-w-0 flex-1 leading-snug">
                  <span className="block text-sm text-ink-soft">
                    {t("events.myDuty")}, {event.name}
                  </span>
                  <span className="block text-xl font-bold">{duty.name}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-3">
        {ready.map((d) => (
          <Tile key={d.key} def={d} label={t(`tiles.${d.key}`)} />
        ))}
      </div>
    </Shell>
  );
}
