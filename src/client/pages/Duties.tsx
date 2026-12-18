import { useQueryClient } from "@tanstack/react-query";
import { MapPin, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { orgTree } from "../../shared/org";
import type { Duty, Person } from "../../shared/types";
import { PeoplePicker } from "../components/PeoplePicker";
import { Shell } from "../components/Shell";
import {
  Avatar,
  bigLink,
  Button,
  CallButton,
  Check,
  Choices,
  EditLink,
  Empty,
  Field,
  Fold,
  inputClass,
  Loading,
  matches,
  Notice,
  SearchBox,
  TextInput,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import { fullName, useCan, useDuties, useErrorText, useLabel, useMe, usePeople, usePlaces } from "../lib/data";

// ---- Who looks after what, place by place

export function Carer({ person, role }: { person: Person | undefined; role: string }) {
  const { t } = useTranslation();
  if (!person) return null;
  return (
    <div className="flex items-center gap-3 border-t border-line px-3 py-2">
      <Link to={`/people/${person.id}`} className="flex min-h-12 min-w-0 flex-1 items-center gap-3">
        <Avatar name={person.name} id={person.id} />
        <span className="min-w-0">
          <span className="block text-lg font-semibold leading-tight">{fullName(person.name, person.honorific)}</span>
          <span className="block text-sm text-ink-soft">{role}</span>
          {/* Someone who has left is still shown, so it is clear who needs replacing. */}
          {!person.isActive && <span className="block text-sm font-semibold text-bad">{t("duties.hasLeft")}</span>}
        </span>
      </Link>
      {person.phone && person.isActive && <CallButton phone={person.phone} name={person.name} />}
    </div>
  );
}

/** Says plainly what is missing: nobody at all, no main person, or a main person who has left. */
function DutyGap({ main, backup }: { main: Person | undefined; backup: Person | undefined }) {
  const { t } = useTranslation();
  const mainOk = main?.isActive;
  const backupOk = backup?.isActive;
  const gap = !mainOk && !backupOk ? "duties.nobody" : !mainOk ? "duties.noMain" : null;
  if (!gap) return null;
  return <p className="border-t border-line px-4 py-2.5 font-semibold text-bad">{t(gap)}</p>;
}

/** True when nobody who is still serving looks after this duty as its main person. */
const hasGap = (d: Duty, find: (id: string | null) => Person | undefined) => !find(d.mainPersonId)?.isActive;

export function DutyList() {
  const { t } = useTranslation();
  const duties = useDuties();
  const people = usePeople();
  const places = usePlaces();
  const me = useMe();
  const label = useLabel();
  const canManage = useCan("duties.manage");
  const [query, setQuery] = useState("");
  const find = (id: string | null) => people.data?.find((p) => p.id === id);
  const myId = me.data?.personId;
  const myPlace = people.data?.find((p) => p.id === myId)?.placeId;

  // Duties at a program or event are shown with that event, not here.
  const live = (duties.data ?? []).filter((d) => !d.eventId && (d.isActive || canManage));
  // A search looks at the work, its note, and the names of who looks after it.
  const found = live.filter((d) =>
    matches(
      query,
      d.name,
      d.note,
      ...[d.mainPersonId, d.backupPersonId].map((id) => {
        const p = find(id);
        return p && `${p.name} ${fullName(p.name, p.honorific)}`;
      }),
    ),
  );
  // One group per place, then the ones that belong to the trust as a whole.
  const groups = [
    ...(places.data ?? []).map((p) => ({ key: p.id as string | null, title: label(p), items: found.filter((d) => d.placeId === p.id) })),
    { key: null, title: t("duties.general"), items: found.filter((d) => !d.placeId) },
  ].filter((g) => g.items.length);
  const mine = (d: Duty) => !!myId && (d.mainPersonId === myId || d.backupPersonId === myId);

  return (
    <Shell title={t("duties.title")} back="/people">
      {canManage && (
        <Link
          to="/duties/new"
          className={`${bigLink("bg-m-people border-m-people-deep")} mb-4`}
        >
          <Plus className="size-6" aria-hidden />
          {t("duties.add")}
        </Link>
      )}
      {live.length > 6 && (
        <div className="mb-4">
          <SearchBox value={query} onChange={setQuery} label={t("duties.search")} />
        </div>
      )}
      {duties.isLoading ? (
        <Loading />
      ) : !live.length ? (
        <Empty hint={canManage ? t("common.emptyAddHint", { button: t("duties.add") }) : undefined}>{t("duties.empty")}</Empty>
      ) : !groups.length ? (
        <Empty>{t("common.noMatch")}</Empty>
      ) : (
        groups.map((g) => {
          const gaps = g.items.filter((d) => d.isActive && hasGap(d, find)).length;
          const yours = g.items.filter((d) => d.isActive && mine(d));
          return (
            // A new search opens every group it found something in.
            <Fold
              key={`${g.key}:${query ? "found" : ""}:${people.isLoading || me.isLoading ? "waiting" : "ready"}`}
              title={g.title}
              count={g.items.length}
              icon={<MapPin className="size-6 shrink-0 text-m-people" aria-hidden />}
              summary={
                <>
                  {gaps > 0 && <span className="block font-semibold text-bad">{t("duties.gaps", { count: gaps })}</span>}
                  {yours.length > 0 && <span className="block">{t("duties.yours", { names: yours.map((d) => d.name).join(", ") })}</span>}
                </>
              }
              // Open: a search, a single group, the viewer's own place, or a group where they have work.
              open={!!query || groups.length === 1 || (!!myPlace && g.key === myPlace) || yours.length > 0}
            >
              <ul className="space-y-3">
                {g.items.map((d) => (
                  <li key={d.id} className={`overflow-hidden rounded-2xl border border-line bg-card ${d.isActive ? "" : "opacity-60"}`}>
                    <div className="flex items-start justify-between gap-3 px-4 py-2.5">
                      <div>
                        <p className="text-xl font-bold leading-tight">{d.name}</p>
                        {d.note && <p className="text-sm text-ink-soft">{d.note}</p>}
                      </div>
                      {canManage && (
                        <EditLink to={`/duties/${d.id}`} />
                      )}
                    </div>
                    <Carer person={find(d.mainPersonId)} role={t("duties.main")} />
                    <Carer person={find(d.backupPersonId)} role={t("duties.backup")} />
                    {d.isActive && <DutyGap main={find(d.mainPersonId)} backup={find(d.backupPersonId)} />}
                  </li>
                ))}
              </ul>
            </Fold>
          );
        })
      )}
    </Shell>
  );
}

export function DutyForm() {
  const { id } = useParams();
  const { t } = useTranslation();
  const duties = useDuties();
  const [params] = useSearchParams();
  const existing = id ? duties.data?.find((x) => x.id === id) : undefined;
  if (id && duties.isLoading) return <Shell title={t("duties.editTitle")} back="/duties"><Loading /></Shell>;
  if (id && !existing) return <Shell title={t("duties.editTitle")} back="/duties"><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <DutyFormInner key={id ?? "new"} existing={existing} eventId={existing ? existing.eventId : params.get("event")} />;
}

function DutyFormInner({ existing, eventId }: { existing?: Duty; eventId: string | null }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const label = useLabel();
  const people = usePeople();
  const places = usePlaces();
  const [name, setName] = useState(existing?.name ?? "");
  const [placeId, setPlaceId] = useState<string | null>(existing?.placeId ?? null);
  const [mainPersonId, setMain] = useState<string | null>(existing?.mainPersonId ?? null);
  const [backupPersonId, setBackup] = useState<string | null>(existing?.backupPersonId ?? null);
  const [helperIds, setHelperIds] = useState<string[]>(existing?.helperIds ?? []);
  // A duty at an event has helpers and no place; a permanent one is the other way round.
  const back = eventId ? `/events/${eventId}` : "/duties";
  const [note, setNote] = useState(existing?.note ?? "");
  const [isActive, setIsActive] = useState(existing?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const candidates = (people.data ?? []).filter(
    (p) => p.isActive || p.id === mainPersonId || p.id === backupPersonId || helperIds.includes(p.id),
  );
  const personSelect = (value: string | null, onChange: (id: string | null) => void, not: string | null = null) => (
    <select className={inputClass} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">{t("common.none")}</option>
      {candidates
        .filter((p) => p.id !== not)
        .map((p) => (
          <option key={p.id} value={p.id}>
            {fullName(p.name, p.honorific)}
            {p.isActive ? "" : ` (${t("duties.hasLeft")})`}
          </option>
        ))}
    </select>
  );

  return (
    <Shell
      title={eventId ? t(existing ? "events.editDuty" : "events.addDuty") : existing ? t("duties.editTitle") : t("duties.add")}
      back={back}
    >
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (mainPersonId && mainPersonId === backupPersonId) return setError(t("errors.same_person"));
          setBusy(true);
          setError(null);
          try {
            const data = {
              name,
              placeId: eventId ? null : placeId,
              mainPersonId,
              backupPersonId,
              helperIds: helperIds.filter((x) => x !== mainPersonId && x !== backupPersonId),
              note: note.trim() || null,
              isActive,
            };
            if (existing) await api.patch(`/duties/${existing.id}`, data);
            else await api.post("/duties", { ...data, eventId });
            await qc.invalidateQueries({ queryKey: ["duties"] });
            toast(t("common.saved"));
            navigate(back, { replace: true });
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label={t("duties.name")} help={t(eventId ? "events.dutyHelp" : "duties.nameHelp")}>
          <TextInput value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
        </Field>
        <div hidden={!!eventId}>
          <p className="mb-1.5 font-semibold">{t("people.place")}</p>
          <Choices
            value={placeId}
            onChange={setPlaceId}
            options={[
              ...(places.data ?? []).filter((p) => p.isActive).map((p) => ({ value: p.id as string | null, label: label(p) })),
              { value: null, label: t("duties.general") },
            ]}
          />
        </div>
        <Field label={t("duties.main")}>
          {personSelect(mainPersonId, (id) => {
            setMain(id);
            // The same person cannot also be their own backup.
            if (id && id === backupPersonId) setBackup(null);
          })}
        </Field>
        <Field label={t("duties.backup")} help={t("duties.backupHelp")}>
          {personSelect(backupPersonId, setBackup, mainPersonId)}
        </Field>
        {eventId && (
          <div>
            <p className="mb-1.5 font-semibold">
              {t("events.helpers")}
              {helperIds.length > 0 && ` (${helperIds.length})`}
            </p>
            <PeoplePicker
              people={candidates.filter((p) => p.id !== mainPersonId && p.id !== backupPersonId)}
              chosen={helperIds}
              onChange={setHelperIds}
              searchLabel={t("people.search")}
              help={(p) => p.designation}
            />
          </div>
        )}
        <Field label={t("cattle.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {existing && <Check checked={isActive} onChange={setIsActive} label={t("common.active")} />}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

// ---- The organisation as a tree, drawn from "works under"

function Branch({ person, children, seen }: { person: Person; children: Map<string, Person[]>; seen: Set<string> }) {
  const { t } = useTranslation();
  const label = useLabel();
  const places = usePlaces();
  // A loop in the data (A under B, B under A) must not draw forever.
  if (seen.has(person.id)) return null;
  const below = children.get(person.id) ?? [];
  const next = new Set(seen).add(person.id);
  const sub = [person.designation || t(`kinds.${person.kind}`), label(places.data?.find((p) => p.id === person.placeId))]
    .filter(Boolean)
    .join(", ");
  return (
    <li>
      <Link
        to={`/people/${person.id}`}
        className="flex min-h-14 items-center gap-3 rounded-2xl border border-line bg-card px-3 py-2"
      >
        <Avatar name={person.name} id={person.id} />
        <span className="min-w-0">
          <span className="block text-lg font-semibold leading-tight">{fullName(person.name, person.honorific)}</span>
          <span className="block text-sm leading-snug text-ink-soft">{sub}</span>
        </span>
      </Link>
      {below.length > 0 && (
        <ul className="ml-6 mt-2 space-y-2 border-l-[3px] border-saffron pl-3">
          {below.map((p) => (
            <Branch key={p.id} person={p} children={children} seen={next} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function OrgChart() {
  const { t } = useTranslation();
  const people = usePeople();
  const { under: children, heads, alone } = orgTree(people.data ?? []);

  return (
    <Shell wide title={t("chart.title")} back="/people">
      {people.isLoading ? (
        <Loading />
      ) : !heads.length ? (
        <Empty>{t("chart.empty")}</Empty>
      ) : (
        <>
          <ul className="space-y-3">
            {heads.map((p) => (
              <Branch key={p.id} person={p} children={children} seen={new Set()} />
            ))}
          </ul>
          {alone.length > 0 && (
            <>
              <h2 className="mb-2 mt-6 text-base font-bold text-ink-soft">{t("chart.others")}</h2>
              <ul className="space-y-2">
                {alone.map((p) => (
                  <Branch key={p.id} person={p} children={children} seen={new Set()} />
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Shell>
  );
}
