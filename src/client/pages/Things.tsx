import { useQueryClient } from "@tanstack/react-query";
import { History, Package, Plus, Wrench } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { formatRupees, rupeesToPaise } from "../../shared/money";
import type { Asset } from "../../shared/types";
import { type Column, SortChoice, TableList, useParamState, useSortParam, useTable, useWide } from "../components/DataView";
import { Shell } from "../components/Shell";
import {
  bigLink,
  Button,
  Check,
  Choices,
  Empty,
  Field,
  Fold,
  inputClass,
  Loading,
  matches,
  Notice,
  plainLink,
  SearchBox,
  Stepper,
  TextInput,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import {
  fullName,
  useAssets,
  useCan,
  useErrorText,
  useItems,
  useLabel,
  useLists,
  useMe,
  usePeople,
  usePlaces,
  useTeams,
} from "../lib/data";

const BACK = "/things";
const bigLinkClass = bigLink("bg-m-things border-m-things-deep");

const conditionBadge: Record<Asset["condition"], string> = {
  good: "",
  repair: "bg-saffron/30 text-ink",
  unusable: "bg-bad/10 text-bad",
};

/** The mandals the logged-in member leads; a lead looks after those mandals' equipment. */
function useLedTeams() {
  const me = useMe();
  const teams = useTeams();
  return (teams.data ?? []).filter((x) => x.isActive && !!me.data && x.leadPersonId === me.data.personId);
}

/** One thing in a list: what it is, who keeps it, and whether it needs repair. */
export function ThingRow({ a, canManage = a.canManage }: { a: Asset; canManage?: boolean }) {
  const { t } = useTranslation();
  const people = usePeople();
  const lists = useLists();
  const label = useLabel();
  const keeper = people.data?.find((p) => p.id === a.withPersonId);
  const kind = lists.data?.find((i) => i.id === a.kindId);
  // Equipment left with someone who has since left needs a new keeper.
  const keeperGone = a.isActive && keeper && !keeper.isActive;
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold leading-tight">
          {a.name}
          {a.quantity > 1 && <span className="ml-2 font-bold tabular-nums text-m-things">× {a.quantity}</span>}
        </span>
        <span className="block text-sm leading-snug text-ink-soft">
          {[kind && label(kind), keeper && t("things.withShort", { name: fullName(keeper.name, keeper.honorific) })]
            .filter(Boolean)
            .join(", ")}
        </span>
        {keeperGone && <span className="block text-sm font-semibold leading-snug text-bad">{t("things.keeperLeft")}</span>}
        {a.note && <span className="block text-sm leading-snug text-ink-soft">{a.note}</span>}
      </span>
      {a.condition !== "good" && (
        <span className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-sm font-semibold ${conditionBadge[a.condition]}`}>
          <Wrench className="size-4" aria-hidden />
          {t(`things.conditionShort.${a.condition}`)}
        </span>
      )}
    </>
  );
  const shape = `flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-card px-4 py-2.5 ${a.isActive ? "" : "opacity-60"}`;
  return canManage ? (
    <Link to={`/things/${a.id}`} className={shape}>
      {body}
    </Link>
  ) : (
    <div className={shape}>{body}</div>
  );
}

const CONDITIONS: Asset["condition"][] = ["unusable", "repair", "good"];
const THINGS_SORT = { key: "name", dir: "asc" } as const;

/** The columns of the equipment table, and the orders it offers. */
function useThingColumns(): Column<Asset>[] {
  const { t } = useTranslation();
  const people = usePeople();
  const lists = useLists();
  const label = useLabel();
  const keeper = (a: Asset) => {
    const p = people.data?.find((x) => x.id === a.withPersonId);
    return p ? fullName(p.name, p.honorific) : null;
  };
  const kind = (a: Asset) => label(lists.data?.find((i) => i.id === a.kindId)) || null;
  return [
    {
      key: "name",
      label: t("table.col.thing"),
      sort: "text",
      value: (a) => a.name,
      cell: (a) => (
        <>
          <span className="block">{a.name}</span>
          {a.note && <span className="block text-sm font-normal text-ink-soft">{a.note}</span>}
        </>
      ),
    },
    { key: "kind", label: t("table.col.kind"), sort: "text", value: kind, cell: (a) => kind(a) ?? "—" },
    { key: "keeper", label: t("table.col.keeper"), sort: "text", value: keeper, cell: (a) => keeper(a) ?? "—" },
    {
      key: "condition",
      label: t("table.col.condition"),
      sort: "group",
      value: (a) => CONDITIONS.indexOf(a.condition),
      cell: (a) =>
        a.condition === "good" ? (
          t(`things.conditionShort.${a.condition}`)
        ) : (
          <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-semibold ${conditionBadge[a.condition]}`}>
            <Wrench className="size-4" aria-hidden />
            {t(`things.conditionShort.${a.condition}`)}
          </span>
        ),
    },
    { key: "qty", label: t("table.col.quantity"), sort: "count", end: true, value: (a) => a.quantity, cell: (a) => a.quantity },
  ];
}

/** One owner's things, folded away under a heading that says how many and whether any need repair. */
function OwnerFold({ name, items, open, page }: { name: string; items: Asset[]; open: boolean; page: string }) {
  const { t } = useTranslation();
  const columns = useThingColumns();
  // One order for every group, chosen at the top (or by any table's headers); a page of its own for each.
  const view = useTable(items, { columns, sort: THINGS_SORT, pageName: page });
  const toRepair = items.filter((a) => a.isActive && a.condition !== "good").length;
  return (
    <Fold
      title={name}
      count={items.length}
      open={open}
      icon={<Package className="size-6 shrink-0 text-m-things" aria-hidden />}
      summary={
        toRepair > 0 ? (
          <span className="inline-flex items-center gap-1 font-semibold text-ink">
            <Wrench className="size-4 shrink-0" aria-hidden />
            {t("things.toRepair", { count: toRepair })}
          </span>
        ) : (
          t("things.allGood")
        )
      }
    >
      <TableList
        view={view}
        label={name}
        noSort
        rowKey={(a) => a.id}
        href={(a) => (a.canManage ? `/things/${a.id}` : undefined)}
        dim={(a) => !a.isActive}
        card={(a) => (
          <li key={a.id}>
            <ThingRow a={a} />
          </li>
        )}
      />
    </Fold>
  );
}

export function ThingList() {
  const { t } = useTranslation();
  const assets = useAssets();
  const places = usePlaces();
  const teams = useTeams();
  const people = usePeople();
  const lists = useLists();
  const label = useLabel();
  const canManage = useCan("assets.manage");
  const led = useLedTeams();
  const canAdd = canManage || led.length > 0;
  // Kept in the link, so coming back from one thing finds the list as it was.
  const [repair, setRepair] = useParamState("repair");
  const repairOnly = repair === "1";
  const setRepairOnly = (on: boolean) => setRepair(on ? "1" : "");
  const [query, setQuery] = useParamState("q");
  const columns = useThingColumns();
  const [sort, setSort] = useSortParam(columns, THINGS_SORT);
  const wide = useWide();
  if (assets.isLoading) return <Shell title={t("things.title")} back="/"><Loading /></Shell>;

  // Things no longer owned stay visible to whoever may change them, so a mistake can be undone.
  const all = (assets.data ?? []).filter((a) => a.isActive || a.canManage);
  const toRepair = all.filter((a) => a.isActive && a.condition !== "good").length;
  const ownerName = (a: Asset) =>
    a.placeId
      ? label(places.data?.find((p) => p.id === a.placeId))
      : a.teamId
        ? label(teams.data?.find((x) => x.id === a.teamId))
        : t("things.common");
  // A search looks at what it is, its kind, who keeps it, the note and whose it is.
  const found = all.filter((a) => {
    if (repairOnly && !(a.isActive && a.condition !== "good")) return false;
    const keeper = people.data?.find((p) => p.id === a.withPersonId);
    return matches(
      query,
      a.name,
      a.note,
      label(lists.data?.find((i) => i.id === a.kindId)),
      keeper && `${keeper.name} ${fullName(keeper.name, keeper.honorific)}`,
      ownerName(a),
    );
  });
  // One group per place and mandal that owns something, then whatever belongs to the trust as a whole.
  const groups = [
    ...(places.data ?? []).map((p) => ({ key: `p:${p.id}`, name: label(p), items: found.filter((a) => a.placeId === p.id) })),
    ...(teams.data ?? []).map((x) => ({ key: `t:${x.id}`, name: label(x), items: found.filter((a) => !a.placeId && a.teamId === x.id) })),
    { key: "none", name: t("things.common"), items: found.filter((a) => !a.placeId && !a.teamId) },
  ].filter((g) => g.items.length > 0);
  const narrowed = !!query || repairOnly;

  const side = (
    <>
      {canAdd && (
        <Link to="/things/new" className={bigLinkClass}>
          <Plus className="size-7" aria-hidden />
          {t("things.add")}
        </Link>
      )}
      {all.length > 0 && (
        <>
          <p className="mt-3 text-ink-soft">
            {t("things.count", { count: all.filter((a) => a.isActive).length })}
            {toRepair > 0 && `, ${t("things.toRepair", { count: toRepair })}`}
          </p>
          {all.length > 8 && (
            <div className="mt-3">
              <SearchBox value={query} onChange={setQuery} label={t("things.search")} />
            </div>
          )}
          {(toRepair > 0 || repairOnly) && (
            <div className="mt-3">
              <Choices
                value={repairOnly ? "repair" : "all"}
                onChange={(v) => setRepairOnly(v === "repair")}
                options={[
                  { value: "all", label: t("things.all") },
                  { value: "repair", label: t("things.needRepair"), icon: <Wrench className="size-5" aria-hidden /> },
                ]}
              />
            </div>
          )}
        </>
      )}
    </>
  );

  return (
    <Shell title={t("things.title")} back="/" side={side}>
      {all.length === 0 ? (
        <Empty hint={canAdd ? t("common.emptyAddHint", { button: t("things.add") }) : undefined}>{t("things.empty")}</Empty>
      ) : groups.length === 0 ? (
        <Empty>{t("common.noMatch")}</Empty>
      ) : (
        <>
          {!wide && (
            <div className="mb-3">
              <SortChoice columns={columns} sort={sort} onChange={setSort} />
            </div>
          )}
          {groups.map((g, i) => (
            <OwnerFold
              // A new search or filter opens every group it found something in.
              key={`${g.key}:${narrowed ? "found" : ""}:${led.length}`}
              name={g.name}
              items={g.items}
              page={`p${i}`}
              // Open: when looking for something, when there is one group, or the mandal the viewer leads.
              open={narrowed || groups.length === 1 || led.some((x) => g.key === `t:${x.id}`)}
            />
          ))}
        </>
      )}
    </Shell>
  );
}

export function ThingForm() {
  const { id } = useParams();
  const { t } = useTranslation();
  const assets = useAssets();
  const existing = id ? assets.data?.find((a) => a.id === id) : undefined;
  if (id && assets.isLoading) return <Shell title={t("things.editTitle")} back={BACK}><Loading /></Shell>;
  if (id && !existing) return <Shell title={t("things.editTitle")} back={BACK}><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <ThingFormInner key={id ?? "new"} existing={existing} />;
}

function ThingFormInner({ existing }: { existing?: Asset }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const [params] = useSearchParams();
  const places = usePlaces();
  const teams = useTeams();
  const people = usePeople();
  const kinds = useItems("asset_kind");
  const label = useLabel();
  const canHistory = useCan("audit.view");
  const canAll = useCan("assets.manage");
  const led = useLedTeams();
  const fromTeam = params.get("team");
  const back = fromTeam ? `/teams/${fromTeam}` : BACK;

  const [name, setName] = useState(existing?.name ?? "");
  const [kindId, setKindId] = useState<string | null>(existing?.kindId ?? null);
  // "p:<id>" for a place, "t:<id>" for a mandal, null for the trust as a whole.
  const [owner, setOwner] = useState<string | null>(
    existing ? (existing.placeId ? `p:${existing.placeId}` : existing.teamId ? `t:${existing.teamId}` : null) : fromTeam ? `t:${fromTeam}` : null,
  );
  const [withPersonId, setWithPersonId] = useState(existing?.withPersonId ?? "");
  const [quantity, setQuantity] = useState(existing?.quantity ?? 1);
  const [condition, setCondition] = useState<Asset["condition"]>(existing?.condition ?? "good");
  const [boughtOn, setBoughtOn] = useState(existing?.boughtOn ?? "");
  const [cost, setCost] = useState(existing?.costPaise ? String(existing.costPaise / 100) : "");
  const [note, setNote] = useState(existing?.note ?? "");
  const [isActive, setIsActive] = useState(existing?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A lead of one mandal adds things to that mandal without having to choose it.
  const ownerShown = owner ?? (!canAll && led.length === 1 ? `t:${led[0]?.id}` : null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quantity) return setError(t("errors.invalid_input"));
    // A mandal lead must say which of their mandals it belongs to.
    if (!canAll && !ownerShown) return setError(t("things.chooseMandal"));
    const data = {
      name,
      kindId,
      placeId: ownerShown?.startsWith("p:") ? ownerShown.slice(2) : null,
      teamId: ownerShown?.startsWith("t:") ? ownerShown.slice(2) : null,
      withPersonId: withPersonId || null,
      quantity,
      condition,
      boughtOn: boughtOn || null,
      costPaise: cost ? rupeesToPaise(cost) : null,
      note: note.trim() || null,
      isActive,
    };
    setBusy(true);
    setError(null);
    try {
      await (existing ? api.patch(`/assets/${existing.id}`, data) : api.post("/assets", data));
      await qc.invalidateQueries({ queryKey: ["assets"] });
      toast(t("common.saved"));
      navigate(back, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const active = (people.data ?? []).filter((p) => p.isActive || p.id === withPersonId);
  const keeperGone = people.data?.find((p) => p.id === withPersonId && !p.isActive);
  // A mandal lead can only keep things in the mandal they lead.
  const owners = canAll
    ? [
        ...(places.data ?? []).filter((p) => p.isActive).map((p) => ({ value: `p:${p.id}` as string | null, label: label(p) })),
        ...(teams.data ?? []).filter((x) => x.isActive).map((x) => ({ value: `t:${x.id}` as string | null, label: label(x) })),
        { value: null, label: t("things.common") },
      ]
    : led.map((x) => ({ value: `t:${x.id}` as string | null, label: label(x) }));
  return (
    <Shell title={t(existing ? "things.editTitle" : "things.add")} back={back}>
      <form className="space-y-5" onSubmit={save}>
        <Field label={t("things.name")} help={t("things.nameHelp")}>
          <TextInput value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("things.howMany")}</p>
          <Stepper value={quantity} onChange={setQuantity} label={t("things.howMany")} max={9999} />
        </div>
        {kinds.length > 0 && (
          <div>
            <p className="mb-1.5 font-semibold">{t("things.kind")}</p>
            <Choices
              value={kindId}
              onChange={(v) => setKindId(v === kindId ? null : v)}
              options={kinds.map((k) => ({ value: k.id as string | null, label: label(k) }))}
            />
          </div>
        )}
        <div>
          <p className="mb-1.5 font-semibold">{t("things.owner")}</p>
          <Choices value={ownerShown} onChange={setOwner} options={owners} />
        </div>
        <Field label={t("things.with")} help={t("things.withHelp")}>
          <select value={withPersonId} onChange={(e) => setWithPersonId(e.target.value)} className={inputClass}>
            <option value="">{t("common.none")}</option>
            {active.map((p) => (
              <option key={p.id} value={p.id}>
                {fullName(p.name, p.honorific)}
                {p.isActive ? "" : ` (${t("things.hasLeft")})`}
              </option>
            ))}
          </select>
        </Field>
        {keeperGone && <Notice>{t("things.keeperLeft")}</Notice>}
        <div>
          <p className="mb-1.5 font-semibold">{t("things.condition")}</p>
          <Choices
            value={condition}
            onChange={setCondition}
            options={(["good", "repair", "unusable"] as const).map((c) => ({ value: c, label: t(`things.conditions.${c}`) }))}
          />
        </div>
        <Field label={t("things.boughtOn")} optional>
          <input type="date" value={boughtOn} onChange={(e) => setBoughtOn(e.target.value)} className={inputClass} />
        </Field>
        <Field label={`${t("things.cost")} (₹)`} optional>
          <TextInput inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value.replace(/[^\d.]/g, ""))} />
        </Field>
        <Field label={t("things.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {existing && <Check checked={isActive} onChange={setIsActive} label={t("things.stillHave")} help={t("things.stillHaveHelp")} />}
        {existing?.costPaise != null && existing.quantity > 1 && (
          <p className="text-sm text-ink-soft">{t("things.costIsTotal", { amount: formatRupees(existing.costPaise) })}</p>
        )}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
        {existing && canHistory && (
          <Link to={`/history?entity=asset&entityId=${existing.id}`} className={plainLink}>
            <History className="size-5" aria-hidden />
            {t("common.history")}
          </Link>
        )}
      </form>
    </Shell>
  );
}
