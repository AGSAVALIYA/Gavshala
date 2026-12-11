import {
  Drum,
  Landmark,
  NotebookTabs,
  ReceiptIndianRupee,
  Settings,
  Tent,
  UsersRound,
} from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Me } from "../../shared/types";
import { CowIcon } from "../components/CowIcon";
import { Shell } from "../components/Shell";
import { Avatar } from "../components/ui";
import { fullName, useCan } from "../lib/data";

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
  const slips = [useCan("slips.fill"), useCan("slips.view_all"), useCan("slips.manage"), useCan("cash.confirm")].some(Boolean);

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
    ...(settings
      ? [{ key: "settings", to: "/settings", icon: <Settings className={icon} strokeWidth={2.2} />, color: "bg-m-settings border-m-settings-deep" }]
      : []),
  ];
  // Shown greyed so people can see what is coming; they open nothing yet.
  const coming: TileDef[] = [
    { key: "events", icon: <Tent className={icon} strokeWidth={2.2} />, color: "bg-m-events border-m-events-deep" },
    { key: "bank", icon: <Landmark className={icon} strokeWidth={2.2} />, color: "bg-m-bank border-m-bank-deep" },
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
      <div className="grid grid-cols-2 gap-3">
        {ready.map((d) => (
          <Tile key={d.key} def={d} label={t(`tiles.${d.key}`)} />
        ))}
        {coming.map((d) => (
          <Tile key={d.key} def={d} label={t(`tiles.${d.key}`)} soon={t("common.soon")} />
        ))}
      </div>
    </Shell>
  );
}
