import { ClipboardCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { todayIST } from "../../shared/dates";
import type { Me } from "../../shared/types";
import { Shell } from "../components/Shell";
import { Avatar } from "../components/ui";
import { fullName, useDayText, useDuties, useEvents } from "../lib/data";
import { useModules, type Module } from "../lib/modules";

const icon = "size-14";

function Tile({ module, label }: { module: Module; label: string }) {
  return (
    <Link
      to={module.to}
      className={`pressable relative flex min-h-36 flex-col items-center justify-center gap-2 rounded-3xl p-3 text-center text-white ${module.color}`}
    >
      <module.Icon className={icon} aria-hidden />
      <span className="text-xl font-bold leading-tight">{label}</span>
    </Link>
  );
}

export function Home({ me }: { me: Me }) {
  const { t } = useTranslation();
  const modules = useModules();

  // Work given to this person at a program or event that is not over yet.
  const today = todayIST();
  const events = useEvents();
  const duties = useDuties();
  const dayText = useDayText();
  const myDuties = (duties.data ?? []).flatMap((d) => {
    const event = events.data?.find((e) => e.id === d.eventId && e.status === "open" && e.toDate >= today);
    const mine = d.mainPersonId === me.personId || d.backupPersonId === me.personId || d.helperIds.includes(me.personId);
    return event && mine && d.isActive ? [{ duty: d, event }] : [];
  }).sort((a, b) => a.event.fromDate.localeCompare(b.event.fromDate));

  return (
    <Shell
      wide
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
                  <span className="block text-sm text-ink-soft">
                    {dayText(event.fromDate, true)}
                    {event.toDate !== event.fromDate && ` – ${dayText(event.toDate, true)}`}
                    {", "}
                    {t(
                      duty.mainPersonId === me.personId
                        ? "events.dutyAsMain"
                        : duty.backupPersonId === me.personId
                          ? "events.dutyAsBackup"
                          : "events.dutyAsHelper",
                    )}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {modules.map((m) => (
          <Tile key={m.key} module={m} label={t(`tiles.${m.key}`)} />
        ))}
      </div>
    </Shell>
  );
}
