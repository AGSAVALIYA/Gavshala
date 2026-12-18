import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  History,
  ListPlus,
  MapPin,
  MapPinned,
  NotebookTabs,
  Plus,
  ReceiptIndianRupee,
  ShieldCheck,
  SlidersHorizontal,
  Tractor,
} from "lucide-react";
import { useMemo, useState, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import { ALL, can, type Permission } from "../../shared/permissions";
import { areaNumber, parseDecimal } from "../../shared/land";
import { formatRupees } from "../../shared/money";
import { formatPhone } from "../../shared/phone";
import { LISTS } from "../../shared/schemas";
import type { AuditEntry, LandUse, ListItem, ListName, Named, Place, Role } from "../../shared/types";
import { CowIcon } from "../components/CowIcon";
import { type Column, TableList, useServerTable } from "../components/DataView";
import { Shell } from "../components/Shell";
import { KindIcon } from "../lib/pictures";
import {
  bigLink,
  Button,
  Check,
  Empty,
  Field,
  Fold,
  Loading,
  matches,
  Notice,
  RowLink,
  SearchBox,
  sectionTitle,
  SectionTitle,
  ShowMore,
  TextInput,
  usePaged,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import { PositionPicker } from "./Land";
import { RolePermissions } from "./RolePermissions";
import {
  fullName,
  useAssets,
  useCan,
  useErrorText,
  useLabel,
  useDayText,
  useDuties,
  useEvents,
  useFinance,
  useLand,
  useLists,
  useMe,
  usePeople,
  usePlaces,
  useRoles,
  useSettings,
  useTeams,
} from "../lib/data";

const badge = "flex size-12 shrink-0 items-center justify-center rounded-full bg-m-settings text-white";
const addButton = `${bigLink("bg-m-settings border-m-settings-deep")} mb-4`;

export function SettingsMenu() {
  const { t } = useTranslation();
  const items = [
    { on: useCan("places.manage"), to: "/settings/places", icon: <MapPin className="size-6" aria-hidden />, key: "places" },
    { on: useCan("roles.manage"), to: "/settings/roles", icon: <ShieldCheck className="size-6" aria-hidden />, key: "roles" },
    { on: useCan("lists.manage"), to: "/settings/lists", icon: <ListPlus className="size-6" aria-hidden />, key: "lists" },
    { on: useCan("lists.manage"), to: "/settings/aid", icon: <SlidersHorizontal className="size-6" aria-hidden />, key: "aid" },
    { on: useCan("audit.view"), to: "/history", icon: <History className="size-6" aria-hidden />, key: "history" },
  ];
  return (
    <Shell title={t("settings.title")} back="/">
      <ul className="space-y-2">
        {items
          .filter((i) => i.on)
          .map((i) => (
            <li key={i.key}>
              <RowLink
                to={i.to}
                lead={<span className={badge}>{i.icon}</span>}
                title={t(`settings.${i.key}`)}
                sub={t(`settings.${i.key}Help`)}
              />
            </li>
          ))}
      </ul>
    </Shell>
  );
}

// ---- Places

export function PlaceList() {
  const { t } = useTranslation();
  const places = usePlaces();
  const people = usePeople();
  const label = useLabel();
  const canManage = useCan("places.manage");
  return (
    <Shell title={t("places.title")} back="/settings">
      {canManage && (
        <Link to="/settings/places/new" className={addButton}>
          <Plus className="size-6" aria-hidden />
          {t("places.add")}
        </Link>
      )}
      {places.isLoading ? (
        <Loading />
      ) : (
        <ul className="space-y-2">
          {(places.data ?? []).map((p) => (
            <li key={p.id}>
              <RowLink
                to={`/settings/places/${p.id}`}
                dim={!p.isActive}
                lead={<span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-m-places text-white"><MapPin className="size-6" aria-hidden /></span>}
                title={label(p)}
                sub={t("places.people", { count: (people.data ?? []).filter((x) => x.placeId === p.id).length })}
              />
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}

export function PlaceForm() {
  const { id } = useParams();
  const { t } = useTranslation();
  const places = usePlaces();
  const existing = id ? places.data?.find((x) => x.id === id) : undefined;
  if (id && places.isLoading) return <Shell title={t("places.editTitle")} back="/settings/places"><Loading /></Shell>;
  if (id && !existing) return <Shell title={t("places.editTitle")} back="/settings/places"><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <PlaceFormInner key={id ?? "new"} existing={existing} />;
}

function PlaceFormInner({ existing }: { existing?: Place }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const [nameGu, setNameGu] = useState(existing?.nameGu ?? "");
  const [nameEn, setNameEn] = useState(existing?.nameEn ?? "");
  const [isActive, setIsActive] = useState(existing?.isActive ?? true);
  const [position, setPosition] = useState(
    existing && existing.lat !== null && existing.lng !== null ? { lat: existing.lat, lng: existing.lng } : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Shell title={existing ? t("places.editTitle") : t("places.add")} back="/settings/places">
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const data = { nameGu, nameEn, isActive, lat: position?.lat ?? null, lng: position?.lng ?? null };
            if (existing) await api.patch(`/places/${existing.id}`, data);
            else await api.post("/places", data);
            await qc.invalidateQueries({ queryKey: ["places"] });
            toast(t("common.saved"));
            navigate("/settings/places", { replace: true });
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label={t("common.nameGu")}>
          <TextInput value={nameGu} onChange={(e) => setNameGu(e.target.value)} required />
        </Field>
        <Field label={t("common.nameEn")}>
          <TextInput value={nameEn} onChange={(e) => setNameEn(e.target.value)} required />
        </Field>
        <PositionPicker value={position} onChange={setPosition} name={nameGu} />
        {existing && <Check checked={isActive} onChange={setIsActive} label={t("common.active")} />}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

// ---- Roles

export function RoleList() {
  const { t } = useTranslation();
  const roles = useRoles();
  const label = useLabel();
  const canManage = useCan("roles.manage");
  const summary = (r: Role) =>
    r.permissions.includes(ALL)
      ? t("roles.everything")
      : r.permissions.length
        ? r.permissions.map((p) => t(`permissions.${p}`)).join(", ")
        : t("roles.nothingExtra");
  return (
    <Shell title={t("settings.roles")} back="/settings">
      {canManage && (
        <Link to="/settings/roles/new" className={addButton}>
          <Plus className="size-6" aria-hidden />
          {t("roles.add")}
        </Link>
      )}
      {roles.isLoading ? (
        <Loading />
      ) : (
        <ul className="space-y-2">
          {(roles.data ?? []).map((r) => (
            <li key={r.id}>
              <RowLink
                to={`/settings/roles/${r.id}`}
                lead={<span className={badge}><ShieldCheck className="size-6" aria-hidden /></span>}
                title={label(r)}
                sub={<span className="line-clamp-2">{summary(r)}</span>}
              />
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}

export function RoleForm() {
  const { id } = useParams();
  const { t } = useTranslation();
  const roles = useRoles();
  const existing = id ? roles.data?.find((x) => x.id === id) : undefined;
  if (id && roles.isLoading) return <Shell title={t("roles.editTitle")} back="/settings/roles"><Loading /></Shell>;
  if (id && !existing) return <Shell title={t("roles.editTitle")} back="/settings/roles"><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <RoleFormInner key={id ?? "new"} existing={existing} />;
}

function RoleFormInner({ existing }: { existing?: Role }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const everything = existing?.permissions.includes(ALL) ?? false;
  const [nameGu, setNameGu] = useState(existing?.nameGu ?? "");
  const [nameEn, setNameEn] = useState(existing?.nameEn ?? "");
  const [perms, setPerms] = useState<string[]>(existing?.permissions.filter((p) => p !== ALL) ?? []);
  // Nobody can hand out a right they do not hold (the server refuses it too).
  const held = useMe().data?.permissions ?? [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Shell title={existing ? t("roles.editTitle") : t("roles.add")} back="/settings/roles">
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError(null);
          try {
            const data = { nameGu, nameEn, permissions: perms };
            if (existing) await api.put(`/roles/${existing.id}`, data);
            else await api.post("/roles", data);
            await qc.invalidateQueries({ queryKey: ["roles"] });
            toast(t("common.saved"));
            navigate("/settings/roles", { replace: true });
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label={t("common.nameGu")}>
          <TextInput value={nameGu} onChange={(e) => setNameGu(e.target.value)} required />
        </Field>
        <Field label={t("common.nameEn")}>
          <TextInput value={nameEn} onChange={(e) => setNameEn(e.target.value)} required />
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("roles.can")}</p>
          {everything ? (
            <Notice tone="info">{t("roles.everything")}</Notice>
          ) : (
            <RolePermissions perms={perms} onChange={setPerms} held={held} />
          )}
        </div>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

// ---- Lists an admin can extend: cattle types, reasons, kinds of expense and more

/** The lists, in the groups they are shown in, each with its picture and colour. */
const LIST_GROUPS: { key: "cattle" | "money" | "things"; lists: { list: ListName; Icon: ComponentType<{ className?: string }>; color: string }[] }[] = [
  {
    key: "cattle",
    lists: [
      { list: "cattle_type", Icon: CowIcon, color: "bg-m-cattle" },
      { list: "cattle_in", Icon: ArrowDownToLine, color: "bg-m-cattle" },
      { list: "cattle_out", Icon: ArrowUpFromLine, color: "bg-m-cattle" },
    ],
  },
  {
    key: "money",
    lists: [
      { list: "expense_category", Icon: ReceiptIndianRupee, color: "bg-m-expense" },
      { list: "donation_purpose", Icon: NotebookTabs, color: "bg-m-slips" },
    ],
  },
  {
    key: "things",
    lists: [
      { list: "asset_kind", Icon: Tractor, color: "bg-m-things" },
      { list: "land_use", Icon: MapPinned, color: "bg-m-land" },
    ],
  },
];
const LIST_LOOK = Object.fromEntries(LIST_GROUPS.flatMap((g) => g.lists.map((l) => [l.list, l])));
const isListName = (v: string | undefined): v is ListName => LISTS.some((l) => l === v);

function ListTile({ list, size = "size-12" }: { list: ListName; size?: string }) {
  const { Icon, color } = LIST_LOOK[list]!;
  return (
    <span className={`flex ${size} shrink-0 items-center justify-center rounded-xl text-white ${color}`}>
      <Icon className="size-7" aria-hidden />
    </span>
  );
}

/** The lists themselves, grouped: tap one to see and change what is in it. */
export function ListsPage() {
  const { t } = useTranslation();
  const lists = useLists();
  return (
    <Shell title={t("settings.lists")} back="/settings">
      <p className="mb-2 text-ink-soft">{t("lists.intro")}</p>
      {lists.isLoading ? (
        <Loading />
      ) : (
        LIST_GROUPS.map((group) => (
          <section key={group.key}>
            <SectionTitle>{t(`lists.groups.${group.key}`)}</SectionTitle>
            <ul className="space-y-2">
              {group.lists.map(({ list }) => {
                const items = (lists.data ?? []).filter((i) => i.list === list);
                const off = items.filter((i) => !i.isActive).length;
                return (
                  <li key={list}>
                    <RowLink
                      to={`/settings/lists/${list}`}
                      lead={<ListTile list={list} />}
                      title={t(`lists.${list}`)}
                      sub={
                        <>
                          {t("lists.count", { count: items.length - off })}
                          {off > 0 && `, ${t("lists.offCount", { count: off })}`}
                          <span className="block">{t(`lists.where.${list}`)}</span>
                        </>
                      }
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </Shell>
  );
}

/** One list: add at the top, a search once it is long, the items in use, and the switched-off ones folded away. */
export function ListPage() {
  const { list } = useParams();
  const { t } = useTranslation();
  const lists = useLists();
  const label = useLabel();
  const [query, setQuery] = useState("");
  // In the list's own order, the order people see when they choose from it.
  const all = useMemo(() => (lists.data ?? []).filter((i) => i.list === list), [lists.data, list]);
  const found = all.filter((i) => matches(query, i.nameGu, i.nameEn));
  const on = found.filter((i) => i.isActive);
  const off = found.filter((i) => !i.isActive);
  const paged = usePaged(on, query);

  // An address from before lists had pages of their own (/settings/lists/<item>) still opens that item.
  if (!isListName(list)) {
    const item = lists.data?.find((i) => i.id === list);
    if (item) return <Navigate to={`/settings/lists/${item.list}/${encodeURIComponent(item.id)}`} replace />;
    if (lists.isLoading) return <Shell title={t("settings.lists")} back="/settings/lists"><Loading /></Shell>;
    return <Shell title={t("settings.lists")} back="/settings/lists"><Empty>{t("errors.not_found")}</Empty></Shell>;
  }

  const row = (i: ListItem) => (
    <li key={i.id}>
      <RowLink
        to={`/settings/lists/${list}/${encodeURIComponent(i.id)}`}
        lead={list === "expense_category" ? <span className="flex size-10 items-center justify-center rounded-xl bg-line/50"><KindIcon id={i.id} /></span> : undefined}
        dim={!i.isActive}
        title={label(i)}
        sub={[i.aid && list === "cattle_type" && t("lists.aidShort"), i.key && t("lists.builtInShort")].filter(Boolean).join(", ") || undefined}
      />
    </li>
  );

  return (
    <Shell title={t(`lists.${list}`)} back="/settings/lists">
      <div className="mb-4 flex items-center gap-3">
        <ListTile list={list} />
        <p className="text-ink-soft">{t(`lists.where.${list}`)}</p>
      </div>
      <Link to={`/settings/lists/${list}/new`} className={bigLink("bg-m-settings border-m-settings-deep")}>
        <Plus className="size-7" aria-hidden />
        {t("lists.add")}
      </Link>
      {all.length > 8 && (
        <div className="mt-4">
          <SearchBox value={query} onChange={setQuery} label={t("lists.search")} />
        </div>
      )}
      {lists.isLoading ? (
        <Loading />
      ) : found.length === 0 ? (
        <div className="mt-4"><Empty>{query ? t("common.noMatch") : t("lists.empty")}</Empty></div>
      ) : (
        <>
          <p className="mb-2 mt-4 text-sm text-ink-soft">{t("lists.count", { count: on.length })}</p>
          <ul className="space-y-2">{paged.shown.map(row)}</ul>
          <ShowMore left={paged.left} onMore={paged.more} />
          {off.length > 0 && (
            <div className="mt-6">
              <Fold title={t("lists.off")} count={off.length} summary={t("lists.offSummary")} open={!!query}>
                <ul className="space-y-2">{off.map(row)}</ul>
              </Fold>
            </div>
          )}
        </>
      )}
    </Shell>
  );
}

export function ListItemForm() {
  const { list: listParam, id: idParam } = useParams();
  const { t } = useTranslation();
  const lists = useLists();
  const id = idParam && idParam !== "new" ? idParam : undefined;
  const existing = id ? lists.data?.find((x) => x.id === id) : undefined;
  const list = existing?.list ?? (isListName(listParam) ? listParam : undefined);
  const back = list ? `/settings/lists/${list}` : "/settings/lists";
  if (id && lists.isLoading) return <Shell title={t("lists.editTitle")} back={back}><Loading /></Shell>;
  if (!list || (id && !existing)) return <Shell title={t("lists.editTitle")} back={back}><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <ListItemFormInner key={id ?? "new"} list={list} existing={existing} />;
}

/** The old "add" address (/settings/lists/new?list=...) goes to the list's own add screen. */
export function OldListAdd() {
  const [params] = useSearchParams();
  const list = params.get("list") ?? undefined;
  return <Navigate to={isListName(list) ? `/settings/lists/${list}/new` : "/settings/lists"} replace />;
}

function ListItemFormInner({ list, existing }: { list: ListName; existing?: ListItem }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const [nameGu, setNameGu] = useState(existing?.nameGu ?? "");
  const [nameEn, setNameEn] = useState(existing?.nameEn ?? "");
  const [aid, setAid] = useState(existing?.aid ?? true);
  const [isActive, setIsActive] = useState(existing?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Shell title={t(`lists.${list}`)} back={`/settings/lists/${list}`}>
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const data = { nameGu, nameEn, isActive, ...(list === "cattle_type" ? { aid } : {}) };
            if (existing) await api.patch(`/lists/${encodeURIComponent(existing.id)}`, data);
            else await api.post("/lists", { list, ...data });
            await qc.invalidateQueries({ queryKey: ["lists"] });
            toast(t("common.saved"));
            navigate(`/settings/lists/${list}`, { replace: true });
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label={t("common.nameGu")}>
          <TextInput value={nameGu} onChange={(e) => setNameGu(e.target.value)} required />
        </Field>
        <Field label={t("common.nameEn")}>
          <TextInput value={nameEn} onChange={(e) => setNameEn(e.target.value)} required />
        </Field>
        {list === "cattle_type" && <Check checked={aid} onChange={setAid} label={t("lists.aid")} />}
        {existing &&
          (existing.key ? (
            <Notice tone="info">{t("lists.builtIn")}</Notice>
          ) : (
            <Check checked={isActive} onChange={setIsActive} label={t("common.active")} />
          ))}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

// ---- Government aid: the daily rate and the cap

export function AidSettings() {
  const { t } = useTranslation();
  const settings = useSettings();
  if (!settings.data) return <Shell title={t("settings.aid")} back="/settings"><Loading /></Shell>;
  return (
    <AidForm
      rupees={settings.data.aidRatePaise / 100}
      max={settings.data.aidMaxAnimals}
      trusteeAbove={settings.data.expenseTrusteeAbovePaise / 100}
    />
  );
}

function AidForm({ rupees, max, trusteeAbove }: { rupees: number; max: number; trusteeAbove: number }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const [rate, setRate] = useState(String(rupees));
  const [most, setMost] = useState(String(max));
  const [limit, setLimit] = useState(String(trusteeAbove));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Shell title={t("settings.aid")} back="/settings">
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api.put("/settings", {
              // Read like any number box: Gujarati digits and a decimal comma are fine; a bad number is refused.
              aidRatePaise: Math.round((parseDecimal(rate) ?? Number.NaN) * 100),
              aidMaxAnimals: Math.round(parseDecimal(most) ?? Number.NaN),
              expenseTrusteeAbovePaise: Math.round(Number(limit) * 100),
            });
            await qc.invalidateQueries({ queryKey: ["settings"] });
            toast(t("common.saved"));
            navigate("/settings", { replace: true });
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label={t("aid.rate")}>
          <TextInput inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} required />
        </Field>
        <Field label={t("aid.max")} help={t("aid.maxHelp")}>
          <TextInput inputMode="numeric" value={most} onChange={(e) => setMost(e.target.value)} required />
        </Field>
        <Field label={t("aid.trusteeAbove")}>
          <TextInput inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} required />
        </Field>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

// ---- History: who changed what, and when

const QUIET = ["login", "logout", "setup", "pin_changed", "login_failed", "login_locked"];
/** Entries whose changed fields are worth listing. Adding shows what was added; the others show before and after. */
const SHOW_FIELDS = ["create", "update", "cancel", "reject", "give", "import"];
/** Inner links and counters nobody needs to read. */
const SKIP_FIELDS = ["transferId", "inId", "attachmentIds", "payPhotoIds", "key", "id"];
const PERSON_FIELDS = ["reportsTo", "leadPersonId", "personId", "mainPersonId", "backupPersonId", "collectedBy", "withPersonId", "holderId"];
const DAY_FIELDS = ["fromDate", "toDate", "date", "balanceOn", "startDate", "maturityDate", "closedOn", "boughtOn", "appliedOn", "receivedOn", "paidOn", "leftOn"];

/** The groups the history can be narrowed to; names are the same as on the home screen. */
const GROUPS: { key: string; label: string; entities: string[]; needs?: Permission[] }[] = [
  { key: "people", label: "tiles.people", entities: ["person", "team", "duty"] },
  { key: "logins", label: "history.logins", entities: ["user"] },
  { key: "cattle", label: "tiles.cattle", entities: ["cattle_entry", "aid_claim"] },
  { key: "expense", label: "tiles.expense", entities: ["expense", "reimbursement"] },
  { key: "slips", label: "tiles.slips", entities: ["donation", "slip_book", "handover"] },
  { key: "events", label: "tiles.events", entities: ["event", "pledge"] },
  { key: "bank", label: "tiles.bank", entities: ["bank_account", "deposit"], needs: ["finance.view", "finance.manage"] },
  { key: "pay", label: "tiles.pay", entities: ["staff_pay", "salary_payment"], needs: ["salary.view", "salary.manage"] },
  { key: "things", label: "tiles.things", entities: ["asset"] },
  { key: "land", label: "tiles.land", entities: ["land"] },
  { key: "settings", label: "tiles.settings", entities: ["place", "role", "list_item", "setting"] },
];

export function HistoryList() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const me = useMe().data;
  const entity = params.get("entity") ?? "";
  const entityId = params.get("entityId");
  const filter = new URLSearchParams();
  if (entity) filter.set("entity", entity);
  if (entityId) filter.set("entityId", entityId);
  // The cells use the words for an entry worked out further down; they are only drawn once all of it is ready.
  const columns: Column<AuditEntry>[] = [
    { key: "at", label: t("table.col.when"), sort: "date", cell: (e) => when.format(e.at), className: "w-36" },
    { key: "who", label: t("table.col.who"), cell: (e) => e.userName ?? t("history.system") },
    { key: "what", label: t("table.col.what"), cell: (e) => entryWhat(e) },
    { key: "changes", label: t("table.col.changes"), cell: (e) => entryFields(e) },
  ];
  const log = useServerTable<AuditEntry, AuditEntry[]>(["audit", entity, entityId], `/audit?${filter}`, {
    columns,
    sort: { key: "at", dir: "desc" },
    itemsOf: (page) => page,
    // A full page may have more behind it; the last entry says where the next page starts.
    nextOf: (last, size) => (last.length === size && last.length ? `${last[last.length - 1]!.at}|${last[last.length - 1]!.id}` : null),
    cursorOf: (cursor) => {
      const [at = "", id = ""] = cursor.split("|");
      return `before=${at}&beforeId=${encodeURIComponent(id)}`;
    },
  });
  const entries = log.items;
  const groups = GROUPS.filter((g) => !g.needs || g.needs.some((p) => can(me?.permissions ?? [], p)));
  const people = usePeople();
  const places = usePlaces();
  const teams = useTeams();
  const roles = useRoles();
  const duties = useDuties();
  const events = useEvents();
  const assets = useAssets();
  const land = useLand();
  const finance = useFinance(useCan("finance.view"));
  const dayText = useDayText();
  const lists = useLists();
  const label = useLabel();
  const errorText = useErrorText();
  const monthText = (month: string) =>
    new Intl.DateTimeFormat(i18n.language === "en" ? "en-IN" : "gu-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${month}-01T00:00:00Z`),
    );
  const when = new Intl.DateTimeFormat(i18n.language === "en" ? "en-IN" : "gu-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
  /** A word for a stored code, or nothing at all: a raw key such as "aid_claim" must never reach the screen. */
  const word = (keys: string[]): string | null => {
    const found = keys.find((k) => i18n.exists(k));
    return found ? t(found) : null;
  };

  const person = (id: unknown) => {
    const p = people.data?.find((x) => x.id === id);
    return p ? fullName(p.name, p.honorific) : null;
  };
  const named = (list: Named[] | undefined, id: unknown) => {
    const found = list?.find((x) => x.id === id);
    return found ? label(found) : null;
  };
  const value = (e: AuditEntry, key: string) => e.after?.[key] ?? e.before?.[key];
  /** The member, mandal, place or role an entry is about. */
  const about = (e: AuditEntry) =>
    e.entity === "person"
      ? person(e.entityId)
      : e.entity === "user"
        ? person(e.aboutPersonId)
        : e.entity === "duty"
          ? (duties.data?.find((d) => d.id === e.entityId)?.name ?? null)
          : e.entity === "event"
            ? (events.data?.find((x) => x.id === e.entityId)?.name ?? null)
          : e.entity === "staff_pay"
            ? person(e.entityId)
          : e.entity === "salary_payment" || e.entity === "reimbursement"
            ? person(value(e, "personId"))
          : e.entity === "asset"
            ? (assets.data?.find((x) => x.id === e.entityId)?.name ?? null)
          : e.entity === "bank_account"
            ? (finance.data?.accounts.find((x) => x.id === e.entityId)?.name ?? null)
          : e.entity === "deposit"
            ? (finance.data?.deposits.find((x) => x.id === e.entityId)?.bankName ?? null)
          : e.entity === "land"
            ? (land.data?.find((x) => x.id === e.entityId)?.name ?? null)
          : e.entity === "aid_claim"
            ? value(e, "expectedPaise") !== undefined
              ? formatRupees(Number(value(e, "expectedPaise")))
              : null
          : e.entity === "cattle_entry" && typeof value(e, "count") === "number"
            ? `${String(value(e, "count"))} ${named(lists.data, value(e, "typeId")) ?? ""}`.trim()
          : e.entity === "pledge" || (e.entity === "donation" && value(e, "donorName"))
            ? ((value(e, "donorName") as string | undefined) ?? null)
          : e.entity === "slip_book" && value(e, "bookNo") !== undefined
            ? String(value(e, "bookNo"))
          : named({ team: teams.data, place: places.data, role: roles.data, list_item: lists.data }[e.entity], e.entityId);

  /** A stored value, in words a person would use; null when it is only an inner link. */
  const show = (key: string, v: unknown): string | null => {
    if (v === null || v === undefined || v === "") return "—";
    if (typeof v === "boolean") return t(v ? "common.yes" : "common.no");
    if (key === "placeId" || key === "fromPlaceId" || key === "toPlaceId") return named(places.data, v) ?? "?";
    if (key.endsWith("Paise")) return formatRupees(Number(v));
    if (key === "teamId") return named(teams.data, v) ?? "?";
    if (key === "spentBy") return person(v) ?? "?";
    if (["categoryId", "kindId", "typeId", "reasonId", "purposeId", "useId"].includes(key)) return named(lists.data, v) ?? "?";
    if (key === "condition") return word([`things.conditions.${v}`]);
    if (key === "rateBp") return `${Number(v) / 100}%`;
    if (key === "paidFrom") return word([`expenses.paid.${v}`]);
    if (key === "status") return word([`expenses.status.${v}`, `slips.status.${v}`, `slips.hStatus.${v}`, `aid.status.${v}`]);
    if (key === "ownership") return word([`land.ownership.${v}`]);
    if (key === "areaUnit") return word([`land.units.${v}`]);
    if (key === "areaValue") return areaNumber(Number(v));
    if (key === "boundary" && Array.isArray(v)) return t("land.shape.corners", { count: v.length });
    if (key === "uses" && Array.isArray(v)) {
      return (
        (v as LandUse[])
          .map((u) => `${named(lists.data, u.useId) ?? "?"} ${areaNumber(u.areaValue)} ${t(`land.units.${u.areaUnit}`)}`)
          .join(", ") || "—"
      );
    }
    if (key === "mode") return word([`slips.modes.${v}`, `pay.modes.${v}`]);
    if (key === "month" || key === "fromMonth") return monthText(String(v));
    if (key === "to") return word([`slips.to.${v}`]);
    if (key === "direction") return word([`cattle.${v}`]);
    if (key === "list") return word([`lists.${v}`]);
    if (key === "lang") return v === "en" ? "English" : "ગુજરાતી";
    if (PERSON_FIELDS.includes(key)) return person(v) ?? "?";
    if (key === "kind") return word([`kinds.${v}`, `events.pledgeKind.${v}`, `money.kinds.${v}`, `pay.kinds.${v}`]);
    if (key === "eventId") return events.data?.find((x) => x.id === v)?.name ?? "?";
    if (key === "renewedFrom" || key === "renewedInto") {
      const d = finance.data?.deposits.find((x) => x.id === v);
      return d ? `${d.bankName} · ${formatRupees(d.principalPaise)}` : "?";
    }
    if (DAY_FIELDS.includes(key)) return dayText(String(v), true);
    if (key === "honorific") return word([`honorific.${v}`]);
    if (key === "phone") return v === "******" ? t("history.hiddenPhone") : formatPhone(String(v));
    if (Array.isArray(v)) {
      if (key === "helperIds") return v.map((id) => person(id) ?? "?").join(", ") || "—";
      if (key === "memberIds") return t("people.count", { count: v.length });
      if (key === "roleIds") return v.map((id) => named(roles.data, id) ?? "?").join(", ") || "—";
      if (key === "permissions") {
        return v.map((p) => (p === ALL ? t("roles.everything") : t(`permissions.${p}`))).join(", ") || "—";
      }
      return v.every((x) => typeof x === "string" || typeof x === "number") ? v.join(", ") : null;
    }
    // Ids of things not named above, and anything else built of parts, mean nothing to a reader.
    if (typeof v === "object" || /Id$/.test(key)) return null;
    return String(v);
  };

  /** The changed fields of an entry that can be said in words. */
  const fieldsOf = (e: AuditEntry) =>
    Object.keys({ ...e.before, ...e.after })
      .filter((k) => !SKIP_FIELDS.includes(k) && i18n.exists(`history.fields.${k}`))
      .map((k) => ({ key: k, before: show(k, e.before?.[k]), after: show(k, e.after?.[k]) }))
      .filter((f) => f.after !== null && (e.action === "create" ? f.after !== "—" : f.before !== f.after));

  /** What an entry was about: the kind of thing and which one; on the computer's table, what was done too. */
  const entryWhat = (e: AuditEntry) => {
    const quiet = QUIET.includes(e.action);
    // Money records have no name; their amount says which one it is.
    const amount = typeof e.after?.amountPaise === "number" ? formatRupees(e.after.amountPaise) : null;
    // "Mahesh logged in" needs no second line saying whose login it was.
    const subject = quiet ? null : (about(e) ?? amount);
    const kind = word([`history.entities.${e.entity}`]);
    return (
      <>
        {log.wide && <p>{word([`history.actions.${e.action}`]) ?? t("history.actions.update")}</p>}
        {e.entity !== "user" && kind && !quiet && (
          <p className="font-semibold">
            <span className="font-normal text-ink-soft">
              {kind}
              {subject && ":"}
            </span>{" "}
            {subject}
          </p>
        )}
        {e.entity === "user" && subject && (
          <p className="font-semibold">
            <span className="font-normal text-ink-soft">{t("history.entities.user")}:</span> {subject}
          </p>
        )}
      </>
    );
  };

  /** The fields an entry changed: what was added, or before and after. */
  const entryFields = (e: AuditEntry, card = false) => {
    const fields = SHOW_FIELDS.includes(e.action) ? fieldsOf(e) : [];
    if (!fields.length) return null;
    return (
      <dl className={card ? "mt-2 space-y-1.5 border-t border-line pt-2" : "space-y-1.5"}>
        {fields.map((f) => (
          // What was added reads as one short line each; a change shows before and after below its name.
          <div key={f.key} className={e.action === "create" ? "flex flex-wrap items-baseline gap-x-2" : ""}>
            <dt className="text-sm text-ink-soft">{t(`history.fields.${f.key}`)}</dt>
            <dd className="break-words">
              {e.action !== "create" && (
                <>
                  <span className="text-ink-soft line-through">{f.before}</span>
                  <ArrowRight className="mx-2 inline size-4 text-ink-soft" aria-hidden />
                </>
              )}
              <span className="font-semibold text-ok">{f.after}</span>
            </dd>
          </div>
        ))}
      </dl>
    );
  };

  const side = (
    <div className="space-y-3">
      {entityId ? (
        <>
          <Notice tone="info">{t("history.onlyOne")}</Notice>
          <Button variant="plain" onClick={() => setParams({})}>
            {t("history.showAll")}
          </Button>
        </>
      ) : (
        // One row that scrolls sideways on a phone, so the list itself starts near the top; all shown on a computer.
        <div className="-mx-4 overflow-x-auto px-4 pb-1 lg:mx-0 lg:overflow-visible lg:px-0" role="radiogroup" aria-label={t("settings.history")}>
          <div className="flex w-max gap-2 lg:w-auto lg:flex-wrap">
            {[{ value: "", label: t("history.all") }, ...groups.map((g) => ({ value: g.entities.join(","), label: t(g.label) }))].map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={o.value === entity}
                onClick={() => setParams(o.value ? { entity: o.value } : {})}
                className={`min-h-12 shrink-0 rounded-full border-2 px-5 text-base font-semibold ${
                  o.value === entity ? "border-brand bg-brand text-white" : "border-line bg-card text-ink"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <Shell title={t("settings.history")} back={true} side={side}>
      {log.isLoading ? (
        <Loading />
      ) : log.isError ? (
        <Notice>{errorText(log.error)}</Notice>
      ) : !entries.length ? (
        <Empty>{t("history.empty")}</Empty>
      ) : (
        <>
          <TableList
            view={log}
            label={t("settings.history")}
            rowKey={(e) => e.id}
            moreLabel={t("history.more")}
            card={(e) => (
              <li key={e.id} className="rounded-2xl border border-line bg-card px-4 py-3">
                <p className="text-lg leading-snug">
                  <span className="font-semibold">{e.userName ?? t("history.system")}</span>{" "}
                  {word([`history.actions.${e.action}`]) ?? t("history.actions.update")}
                </p>
                {entryWhat(e)}
                <p className="text-sm text-ink-soft">{when.format(e.at)}</p>
                {entryFields(e, true)}
              </li>
            )}
          />
        </>
      )}
    </Shell>
  );
}
