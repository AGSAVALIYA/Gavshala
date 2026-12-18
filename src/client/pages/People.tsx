import { useQueryClient } from "@tanstack/react-query";
import {
  ClipboardList,
  EyeOff,
  History,
  KeyRound,
  MessageCircle,
  Network,
  Pencil,
  Phone,
  UserRoundPlus,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import { canGrant } from "../../shared/permissions";
import { formatPhone } from "../../shared/phone";
import { HONORIFICS, PERSON_KINDS } from "../../shared/schemas";
import type { Honorific, Person, PersonKind } from "../../shared/types";
import { type Column, TableList, useParamState, useTable } from "../components/DataView";
import { Shell } from "../components/Shell";
import {
  Avatar,
  bigLink,
  Button,
  CallButton,
  Check,
  Choices,
  Empty,
  Field,
  inputClass,
  Loading,
  matches,
  Notice,
  RowLink,
  SearchBox,
  SectionTitle,
  TextInput,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import {
  fullName,
  useCan,
  useDuties,
  useErrorText,
  useLabel,
  useMe,
  usePeople,
  usePlaces,
  useRoles,
  useTeams,
} from "../lib/data";

const doorLink =
  "pressable flex min-h-14 items-center justify-center gap-2 rounded-2xl border-x border-t border-line bg-card px-3 text-center font-semibold leading-tight";

export function PeopleList() {
  const { t } = useTranslation();
  const people = usePeople();
  const places = usePlaces();
  const label = useLabel();
  const canManage = useCan("people.manage");
  // Kept in the link, so coming back from a member finds the list as it was.
  const [query, setQuery] = useParamState("q");
  const [placeParam, setPlace] = useParamState("place");
  const placeId = placeParam || null;
  const setPlaceId = (id: string | null) => setPlace(id ?? "");
  // A place to choose only where there is more than one; "all" is null.
  const placeChoices = (places.data ?? []).filter((p) => p.isActive);

  const found = useMemo(() => {
    const list = (people.data ?? []).filter(
      (p) =>
        (!placeId || p.placeId === placeId) &&
        // Name, number (typed with or without spaces), what they do, and where.
        matches(
          query,
          fullName(p.name, p.honorific),
          p.name,
          p.phone,
          p.designation,
          t(`kinds.${p.kind}`),
        ),
    );
    return list;
  }, [people.data, query, placeId, t]);
  const placeOf = (p: Person) => label(places.data?.find((x) => x.id === p.placeId));
  const roleOf = (p: Person) => p.designation || t(`kinds.${p.kind}`);
  const columns: Column<Person>[] = [
    { key: "name", label: t("table.col.name"), sort: "text", value: (p) => p.name, cell: (p) => fullName(p.name, p.honorific) },
    { key: "role", label: t("table.col.role"), sort: "text", value: roleOf, cell: (p) => (p.isActive ? roleOf(p) : t("people.inactiveTag")) },
    { key: "place", label: t("table.col.place"), sort: "text", value: placeOf, cell: placeOf },
    { key: "phone", label: t("table.col.phone"), cell: (p) => (p.phone ? <a href={`tel:+91${p.phone}`} className="whitespace-nowrap text-brand underline">{formatPhone(p.phone)}</a> : "—") },
  ];
  // People not serving now go to the end, whatever the order.
  const view = useTable(found, {
    columns,
    sort: { key: "name", dir: "asc" },
    resetKey: `${query}|${placeId}`,
    rank: (p) => (p.isActive ? 0 : 1),
  });

  const side = (
    <>
      {canManage && (
        <Link
          to="/people/new"
          className={`${bigLink("bg-m-people border-m-people-deep")} mb-4`}
        >
          <UserRoundPlus className="size-6" aria-hidden />
          {t("people.add")}
        </Link>
      )}
      <div className="mb-4 grid grid-cols-2 gap-3">
        <Link to="/duties" className={doorLink}>
          <ClipboardList className="size-6 shrink-0" aria-hidden />
          {t("duties.title")}
        </Link>
        <Link to="/people/chart" className={doorLink}>
          <Network className="size-6 shrink-0" aria-hidden />
          {t("chart.title")}
        </Link>
      </div>
      <SearchBox value={query} onChange={setQuery} label={t("people.search")} />
      {placeChoices.length > 1 && (
        <div className="mt-3">
          <Choices<string | null>
            value={placeId}
            onChange={setPlaceId}
            options={[
              { value: null, label: t("people.all") },
              ...placeChoices.map((p) => ({ value: p.id as string | null, label: label(p) })),
            ]}
          />
        </div>
      )}
    </>
  );

  return (
    <Shell title={t("people.title")} back="/" side={side}>
      {people.isLoading ? (
        <Loading />
      ) : found.length === 0 ? (
        <Empty>{query || placeId ? t("people.noMatch") : t("people.empty")}</Empty>
      ) : (
        <>
          <TableList
            view={view}
            label={t("people.title")}
            summary={t("people.count", { count: found.length })}
            rowKey={(p) => p.id}
            href={(p) => `/people/${p.id}`}
            dim={(p) => !p.isActive}
            card={(p) => {
              const sub = [roleOf(p), placeOf(p)].filter(Boolean).join(", ");
              return (
                <li key={p.id}>
                  <RowLink
                    to={`/people/${p.id}`}
                    lead={<Avatar name={p.name} id={p.id} />}
                    title={fullName(p.name, p.honorific)}
                    sub={p.isActive ? sub : t("people.inactiveTag")}
                    dim={!p.isActive}
                    action={p.phone ? <CallButton phone={p.phone} name={p.name} /> : undefined}
                  />
                </li>
              );
            }}
          />
        </>
      )}
    </Shell>
  );
}

export function PersonView() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const people = usePeople();
  const places = usePlaces();
  const teams = useTeams();
  const duties = useDuties();
  const label = useLabel();
  const canManage = useCan("people.manage");
  const canLogins = useCan("users.manage");
  const canHistory = useCan("audit.view");

  const person = people.data?.find((p) => p.id === id);
  if (people.isLoading) return <Shell title={t("people.title")} back="/people"><Loading /></Shell>;
  if (!person) return <Shell title={t("people.title")} back="/people"><Empty>{t("errors.not_found")}</Empty></Shell>;

  const place = places.data?.find((x) => x.id === person.placeId);
  const boss = people.data?.find((x) => x.id === person.reportsTo);
  const myTeams = (teams.data ?? []).filter((x) => person.teamIds.includes(x.id));
  const myDuties = (duties.data ?? []).filter(
    (d) => d.isActive && !d.eventId && (d.mainPersonId === person.id || d.backupPersonId === person.id),
  );

  return (
    <Shell title={t("people.title")} back="/people">
      <div className="flex flex-col items-center text-center">
        <Avatar name={person.name} id={person.id} size="lg" />
        <p className="mt-3 text-3xl font-bold leading-tight">{fullName(person.name, person.honorific)}</p>
        <p className="text-lg text-ink-soft">
          {[person.designation, t(`kinds.${person.kind}`)].filter(Boolean).join(", ")}
        </p>
        {!person.isActive && (
          <p className="mt-1 rounded-full bg-line px-3 py-0.5 text-sm font-semibold">{t("people.inactiveTag")}</p>
        )}
      </div>

      <div className="mt-5 space-y-3">
        {person.phone ? (
          <>
            <p className="text-center text-2xl font-semibold tracking-wide">+91 {formatPhone(person.phone)}</p>
            <div className="grid grid-cols-2 gap-3">
              <a
                href={`tel:+91${person.phone}`}
                className="pressable flex min-h-14 items-center justify-center gap-2 rounded-2xl border-ok-deep bg-ok text-lg font-semibold text-white"
              >
                <Phone className="size-6" aria-hidden />
                {t("people.call")}
              </a>
              <a
                href={`https://wa.me/91${person.phone}`}
                target="_blank"
                rel="noreferrer"
                className="pressable flex min-h-14 items-center justify-center gap-2 rounded-2xl border-x border-t border-line bg-card text-lg font-semibold text-ok"
              >
                <MessageCircle className="size-6" aria-hidden />
                {t("people.whatsapp")}
              </a>
            </div>
          </>
        ) : (
          <p className="flex items-center justify-center gap-2 rounded-2xl bg-line/60 px-4 py-3 text-ink-soft">
            {person.phoneHidden && <EyeOff className="size-5" aria-hidden />}
            {person.phoneHidden ? t("people.phoneHidden") : t("people.noPhone")}
          </p>
        )}
      </div>

      <dl className="mt-5 divide-y divide-line rounded-2xl border border-line bg-card">
        <Detail label={t("people.place")} value={label(place)} />
        <Detail label={t("people.teams")} value={myTeams.map((x) => label(x)).join(", ")} />
        <Detail
          label={t("people.reportsTo")}
          value={boss && <Link className="inline-flex min-h-11 items-center font-semibold text-brand underline" to={`/people/${boss.id}`}>{fullName(boss.name, boss.honorific)}</Link>}
        />
        <Detail
          label={t("duties.title")}
          value={
            myDuties.length > 0 && (
              <Link className="inline-block py-2.5 font-semibold text-brand underline" to="/duties">
                {myDuties.map((d) => (
                  <span key={d.id} className="block">
                    {d.name}
                  </span>
                ))}
              </Link>
            )
          }
        />
      </dl>

      <div className="mt-5 space-y-3">
        {canManage && (
          <LinkButton to={`/people/${person.id}/edit`} icon={<Pencil className="size-5" aria-hidden />}>
            {t("common.edit")}
          </LinkButton>
        )}
        {canHistory && (
          <LinkButton to={`/history?entity=person&entityId=${person.id}`} icon={<History className="size-5" aria-hidden />}>
            {t("common.history")}
          </LinkButton>
        )}
      </div>

      {canLogins && <LoginSection person={person} />}
    </Shell>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  if (!value) return null;
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-3">
      <dt className="min-w-0 flex-1 text-ink-soft">{label}</dt>
      <dd className="max-w-[65%] text-right font-semibold [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

function LinkButton({ to, icon, children }: { to: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      className="pressable flex min-h-14 items-center justify-center gap-2 rounded-2xl border-x border-t border-line bg-card px-5 text-lg font-semibold"
    >
      {icon}
      {children}
    </Link>
  );
}

/** Lets an admin give, change or switch off a member's login. */
function LoginSection({ person }: { person: Person }) {
  const { t, i18n } = useTranslation();
  const me = useMe().data;
  const held = me?.permissions ?? [];
  const roles = useRoles();
  const label = useLabel();
  const errorText = useErrorText();
  const toast = useToast();
  const qc = useQueryClient();
  const login = person.login ?? null;
  const volunteer = roles.data?.find((r) => r.key === "volunteer");
  const [roleIds, setRoleIds] = useState<string[] | null>(null);
  const [pin, setPin] = useState("");
  const [showReset, setShowReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chosen = roleIds ?? login?.roleIds ?? (volunteer ? [volunteer.id] : []);
  // The server refuses the same things; saying so here saves a wasted try.
  const own = !!login && login.userId === me?.userId;
  const grantable = (roleId: string) => canGrant(held, roles.data?.find((r) => r.id === roleId)?.permissions ?? []);
  const theirs = (roles.data ?? []).filter((r) => login?.roleIds.includes(r.id)).flatMap((r) => r.permissions);
  const mayManage = !own && canGrant(held, theirs);
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await qc.invalidateQueries({ queryKey: ["people"] });
      setPin("");
      setShowReset(false);
      setRoleIds(null);
      toast(done);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const rolePicker = (
    <div>
      <p className="mb-1.5 font-semibold">{t("access.roles")}</p>
      <div className="space-y-2">
        {(roles.data ?? []).map((r) => (
          <Check
            key={r.id}
            label={label(r)}
            help={grantable(r.id) ? undefined : t("access.cannotGive")}
            disabled={!grantable(r.id) || (!!login && !mayManage)}
            checked={chosen.includes(r.id)}
            onChange={(on) => setRoleIds(on ? [...chosen, r.id] : chosen.filter((x) => x !== r.id))}
          />
        ))}
      </div>
    </div>
  );
  const pinInput = (labelText: string) => (
    <Field label={labelText} help={t("access.tellThem")}>
      <TextInput
        inputMode="numeric"
        maxLength={6}
        autoComplete="off"
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
        className="text-center text-2xl font-semibold tracking-[0.4em]"
      />
    </Field>
  );

  return (
    <section>
      <SectionTitle>{t("access.title")}</SectionTitle>
      <div className="space-y-4 rounded-2xl border border-line bg-card p-4">
        {!login ? (
          !person.phone ? (
            <p className="text-ink-soft">{t("access.needsPhone")}</p>
          ) : !person.isActive ? (
            <p className="text-ink-soft">{t("errors.person_not_serving")}</p>
          ) : (
            <>
              <p className="text-ink-soft">{t("access.none")}</p>
              {rolePicker}
              {pinInput(t("access.firstPin"))}
              <Button
                icon={<KeyRound className="size-5" aria-hidden />}
                disabled={busy || pin.length !== 6 || chosen.length === 0 || !chosen.every(grantable)}
                onClick={() => run(() => api.post(`/people/${person.id}/login`, { pin, roleIds: chosen }), t("common.saved"))}
              >
                {t("access.give")}
              </Button>
            </>
          )
        ) : (
          <>
            <p className="flex justify-between gap-3">
              <span className="text-ink-soft">{t("access.lastLogin")}</span>
              <span className="font-semibold">
                {login.lastLoginAt
                  ? new Intl.DateTimeFormat(i18n.language === "en" ? "en-IN" : "gu-IN", {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: "Asia/Kolkata",
                    }).format(login.lastLoginAt)
                  : t("access.never")}
              </span>
            </p>
            {!login.isActive && <Notice tone="info">{t("access.isOff")}</Notice>}
            {login.isActive && !person.isActive && <Notice tone="info">{t("access.notServing")}</Notice>}
            {own && <Notice tone="info">{t("access.yourOwn")}</Notice>}
            {!own && !mayManage && <Notice tone="info">{t("access.cannotManage")}</Notice>}
            {mayManage ? (
              rolePicker
            ) : (
              <p className="flex justify-between gap-3">
                <span className="text-ink-soft">{t("access.roles")}</span>
                <span className="text-right font-semibold">
                  {(roles.data ?? []).filter((r) => login.roleIds.includes(r.id)).map((r) => label(r)).join(", ")}
                </span>
              </p>
            )}
            {mayManage && roleIds && (
              <Button
                variant="ok"
                disabled={busy || chosen.length === 0}
                onClick={() => run(() => api.patch(`/users/${login.userId}`, { roleIds: chosen }), t("common.saved"))}
              >
                {t("common.save")}
              </Button>
            )}
            {!mayManage ? null : showReset ? (
              <>
                {pinInput(t("access.newPin"))}
                <Button
                  disabled={busy || pin.length !== 6}
                  onClick={() => run(() => api.post(`/users/${login.userId}/reset-pin`, { pin }), t("access.pinGiven"))}
                >
                  {t("access.resetPin")}
                </Button>
              </>
            ) : (
              <Button variant="plain" icon={<KeyRound className="size-5" aria-hidden />} onClick={() => setShowReset(true)}>
                {t("access.resetPin")}
              </Button>
            )}
            {mayManage && (
              <Button
                variant={login.isActive ? "danger" : "plain"}
                disabled={busy}
                onClick={() => run(() => api.patch(`/users/${login.userId}`, { isActive: !login.isActive }), t("common.saved"))}
              >
                {login.isActive ? t("access.turnOff") : t("access.turnOn")}
              </Button>
            )}
          </>
        )}
        {error && <Notice>{error}</Notice>}
      </div>
    </section>
  );
}

interface FormState {
  name: string;
  honorific: Honorific;
  phone: string;
  kind: PersonKind;
  designation: string;
  placeId: string | null;
  reportsTo: string | null;
  hidePhone: boolean;
  isActive: boolean;
}

const blank: FormState = {
  name: "",
  honorific: null,
  phone: "",
  kind: "volunteer",
  designation: "",
  placeId: null,
  reportsTo: null,
  hidePhone: false,
  isActive: true,
};

export function PersonForm() {
  const { id } = useParams();
  const people = usePeople();
  const { t } = useTranslation();
  const existing = id ? people.data?.find((p) => p.id === id) : undefined;
  if (id && people.isLoading) return <Shell title={t("people.editTitle")} back={`/people/${id}`}><Loading /></Shell>;
  if (id && !existing) return <Shell title={t("people.editTitle")} back="/people"><Empty>{t("errors.not_found")}</Empty></Shell>;
  // Keyed so the form starts fresh for each person.
  return <PersonFormInner key={id ?? "new"} existing={existing} />;
}

function PersonFormInner({ existing }: { existing?: Person }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const label = useLabel();
  const people = usePeople();
  const places = usePlaces();
  const me = useMe().data;
  const canLogins = useCan("users.manage");
  const self = !!existing && existing.id === me?.personId;
  // A login's number and whether its owner still serves are login matters (see the server).
  const loginLocked = !!existing?.hasLogin && !self && !canLogins;
  // "Works under" cannot be this member, nor anyone already under them: that would make a circle.
  const below = useMemo(() => {
    const out = new Set<string>();
    if (!existing) return out;
    const list = people.data ?? [];
    for (let added = true; added; ) {
      added = false;
      for (const p of list) {
        if (p.reportsTo && (p.reportsTo === existing.id || out.has(p.reportsTo)) && !out.has(p.id)) {
          out.add(p.id);
          added = true;
        }
      }
    }
    return out;
  }, [people.data, existing]);
  const [form, setForm] = useState<FormState>(
    existing
      ? {
          name: existing.name,
          honorific: existing.honorific,
          phone: existing.phone ?? "",
          kind: existing.kind,
          designation: existing.designation ?? "",
          placeId: existing.placeId,
          reportsTo: existing.reportsTo,
          hidePhone: existing.hidePhone,
          isActive: existing.isActive,
        }
      : blank,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const backTo = existing ? `/people/${existing.id}` : "/people";

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const payload = { ...form, designation: form.designation.trim() || null };
    try {
      const saved = existing
        ? (await api.patch(`/people/${existing.id}`, payload), existing.id)
        : (await api.post<{ id: string }>("/people", payload)).id;
      await qc.invalidateQueries({ queryKey: ["people"] });
      toast(t("common.saved"));
      navigate(`/people/${saved}`, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={existing ? t("people.editTitle") : t("people.add")} back={backTo}>
      <form className="space-y-5" onSubmit={save}>
        <Field label={t("people.name")}>
          <TextInput value={form.name} onChange={(e) => set("name", e.target.value)} required autoFocus={!existing} />
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("people.honorific")}</p>
          <Choices<Honorific>
            value={form.honorific}
            onChange={(v) => set("honorific", v)}
            options={[
              ...HONORIFICS.map((h) => ({ value: h as Honorific, label: t(`honorific.${h}`) })),
              { value: null, label: t("honorific.none") },
            ]}
          />
        </div>
        <Field label={t("people.phone")} optional help={loginLocked ? t("errors.login_needs_admin") : undefined}>
          <TextInput
            inputMode="numeric"
            autoComplete="off"
            maxLength={14}
            value={form.phone}
            disabled={loginLocked}
            className="disabled:opacity-60"
            onChange={(e) => set("phone", e.target.value)}
          />
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("people.kind")}</p>
          <Choices<PersonKind>
            value={form.kind}
            onChange={(v) => set("kind", v)}
            options={PERSON_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) }))}
          />
        </div>
        <Field label={t("people.designation")} optional>
          <TextInput value={form.designation} onChange={(e) => set("designation", e.target.value)} />
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("people.place")}</p>
          <Choices<string | null>
            value={form.placeId}
            onChange={(v) => set("placeId", v)}
            options={[
              ...(places.data ?? []).filter((p) => p.isActive || p.id === form.placeId).map((p) => ({ value: p.id as string | null, label: label(p) })),
              { value: null, label: t("common.none") },
            ]}
          />
        </div>
        <Field label={t("people.reportsTo")}>
          <select className={inputClass} value={form.reportsTo ?? ""} onChange={(e) => set("reportsTo", e.target.value || null)}>
            <option value="">{t("common.none")}</option>
            {(people.data ?? [])
              .filter((p) => p.id !== existing?.id && !below.has(p.id) && (p.isActive || p.id === form.reportsTo))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {fullName(p.name, p.honorific)}
                </option>
              ))}
          </select>
        </Field>
        <Check checked={form.hidePhone} onChange={(v) => set("hidePhone", v)} label={t("people.hidePhone")} help={t("people.hidePhoneHelp")} />
        {existing && !self && (
          <Check
            checked={form.isActive}
            disabled={loginLocked}
            onChange={(v) => set("isActive", v)}
            label={t("people.isActive")}
            help={loginLocked ? t("errors.login_needs_admin") : undefined}
          />
        )}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}
