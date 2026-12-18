import { ChevronsDownUp, ChevronsUpDown, Minus, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { branchSizes, orgTree, pathTo, shownWidth, splitLeaves, type OrgTree } from "../../shared/org";
import type { Person } from "../../shared/types";
import { Shell } from "../components/Shell";
import { Avatar, Empty, Loading, matches, PAGE_SIZE, SearchBox, ShowMore } from "../components/ui";
import { fullName, useLabel, usePeople, usePlaces } from "../lib/data";

// ---- The organisation as a flow chart, drawn from "works under"
//
// It opens folded: the people at the top and those directly under them. A + under a box opens that branch
// and says how many people are in it; − folds it again. On a computer screen, when the open branches fit
// side by side, it is drawn top-down like a family tree; otherwise (always on a phone) as an indented list
// with lines down the left, which never needs sideways scrolling.

const SAVED = "gs_chart_open";
/** The width of one column of the top-down drawing: a box (11rem) and the gap beside it. */
const COLUMN_REM = 11.75;
const WIDE = "(min-width: 64rem)";

type Tree = OrgTree<Person>;

interface ChartState {
  tree: Tree;
  sizes: Map<string, number>;
  open: ReadonlySet<string>;
  found: string | null;
  toggle: (id: string) => void;
  sub: (p: Person) => string;
}

function savedOpen(): Set<string> | null {
  try {
    const list = JSON.parse(sessionStorage.getItem(SAVED) ?? "null") as unknown;
    return Array.isArray(list) ? new Set(list.filter((x): x is string => typeof x === "string")) : null;
  } catch {
    return null;
  }
}

/** The + or − under a box. Only people with someone under them have one. */
function Toggle({ person, chart, flat }: { person: Person; chart: ChartState; flat?: boolean }) {
  const { t } = useTranslation();
  const size = chart.sizes.get(person.id);
  if (!size) return null;
  const isOpen = chart.open.has(person.id);
  const name = fullName(person.name, person.honorific);
  return (
    <button
      type="button"
      id={`chart-toggle-${person.id}`}
      aria-expanded={isOpen}
      aria-label={isOpen ? t("chart.hideUnder", { name }) : t("chart.showUnder", { count: size, name })}
      onClick={() => chart.toggle(person.id)}
      className={`flex shrink-0 items-center justify-center gap-0.5 rounded-xl border-2 font-bold tabular-nums ${
        isOpen ? "border-line bg-paper text-ink" : "border-m-people bg-m-people text-white"
      } ${flat ? "m-1.5 min-h-12 min-w-14 px-2 text-lg" : "relative z-10 -mt-3 min-h-10 min-w-14 px-2.5 text-base"}`}
    >
      {isOpen ? <Minus className="size-5" aria-hidden /> : <Plus className="size-5" aria-hidden />}
      {!isOpen && <span>{size}</span>}
    </button>
  );
}

/** A person's box. Pressing it opens their details. */
function Box({ person, chart, flat }: { person: Person; chart: ChartState; flat?: boolean }) {
  const found = chart.found === person.id;
  const ring = found ? "border-saffron bg-saffron/15 ring-4 ring-saffron" : "border-line bg-card";
  const link = (
    <Link
      to={`/people/${person.id}`}
      id={`chart-${person.id}`}
      data-found={found || undefined}
      className={
        flat
          ? "flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-2xl px-3 py-2"
          : "flex w-[11rem] flex-col items-center gap-1 rounded-2xl px-2 pb-4 pt-3 text-center"
      }
    >
      <Avatar name={person.name} id={person.id} />
      <span className="min-w-0">
        <span className="block text-lg font-semibold leading-tight">{fullName(person.name, person.honorific)}</span>
        <span className="block text-sm leading-snug text-ink-soft">{chart.sub(person)}</span>
      </span>
    </Link>
  );
  if (flat) {
    return (
      <div className={`relative flex items-center rounded-2xl border-2 ${ring}`}>
        {link}
        <Toggle person={person} chart={chart} flat />
      </div>
    );
  }
  return (
    <div className="relative flex flex-col items-center">
      <div className={`relative rounded-2xl border-2 ${ring}`}>{link}</div>
      <Toggle person={person} chart={chart} />
    </div>
  );
}

// ---- Indented list (phones, and computer screens when the tree is too wide)

function FlatBranch({ person, chart }: { person: Person; chart: ChartState }) {
  const below = chart.open.has(person.id) ? (chart.tree.under.get(person.id) ?? []) : [];
  return (
    <>
      <Box person={person} chart={chart} flat />
      {below.length > 0 && (
        <ul className="ml-4 mt-2 space-y-2">
          {below.map((p) => (
            // A line down from the boss, and a short arm across to each person; the last one's turns the corner.
            <li
              key={p.id}
              className="relative pl-5 before:absolute before:-top-2 before:bottom-0 before:left-0 before:border-l-2 before:border-ink-soft/45 after:absolute after:left-0 after:top-8 after:w-4 after:border-t-2 after:border-ink-soft/45 last:before:bottom-auto last:before:h-10 last:before:w-4 last:before:rounded-bl-xl last:before:border-b-2 last:after:hidden"
            >
              <FlatBranch person={p} chart={chart} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ---- Top-down tree (computer screens, when it fits)

/** One person in a row of the top-down tree, with the lines up to the bar that joins them to their boss. */
const rowItem =
  "relative flex flex-col items-center px-1.5 pt-5 before:absolute before:right-1/2 before:top-0 before:h-5 before:w-1/2 before:border-t-2 before:border-ink-soft/45 after:absolute after:left-1/2 after:top-0 after:h-5 after:w-1/2 after:border-l-2 after:border-t-2 after:border-ink-soft/45 first:before:border-0 last:after:border-0 last:before:rounded-tr-lg last:before:border-r-2 first:after:rounded-tl-lg only:pt-0 only:before:hidden only:after:hidden";

function TreeBranch({ person, chart }: { person: Person; chart: ChartState }) {
  const below = chart.open.has(person.id) ? (chart.tree.under.get(person.id) ?? []) : [];
  const { leaves, branches } = splitLeaves(chart.tree, below);
  return (
    <>
      <Box person={person} chart={chart} />
      {below.length > 0 && (
        <ul className="relative flex justify-center pt-5 before:absolute before:left-1/2 before:top-0 before:h-5 before:border-l-2 before:border-ink-soft/45">
          {leaves.length > 0 && (
            // Those with nobody under them stand in one column, so the drawing stays narrow.
            <li className={rowItem}>
              <ul className="relative flex flex-col items-center gap-3 before:absolute before:inset-y-0 before:left-1/2 before:border-l-2 before:border-ink-soft/45">
                {leaves.map((p) => (
                  <li key={p.id} className="relative">
                    <Box person={p} chart={chart} />
                  </li>
                ))}
              </ul>
            </li>
          )}
          {branches.map((p) => (
            <li key={p.id} className={rowItem}>
              <TreeBranch person={p} chart={chart} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function OrgChart() {
  const { t } = useTranslation();
  const label = useLabel();
  const people = usePeople();
  const places = usePlaces();
  const tree = useMemo(() => orgTree(people.data ?? []), [people.data]);
  const sizes = useMemo(() => branchSizes(tree), [tree]);
  const everyone = useMemo(() => (people.data ?? []).filter((p) => p.isActive), [people.data]);

  // Which branches are open. Until the person opens or closes one, only the top people's branches are.
  const [chosen, setChosen] = useState<Set<string> | null>(savedOpen);
  const open = useMemo(() => chosen ?? new Set(tree.heads.map((p) => p.id)), [chosen, tree]);
  const choose = (next: Set<string>) => {
    setChosen(next);
    // Coming back from someone's details finds the chart as it was left.
    sessionStorage.setItem(SAVED, JSON.stringify([...next]));
  };

  const [query, setQuery] = useState("");
  const [found, setFound] = useState<string | null>(null);
  const [aloneShown, setAloneShown] = useState(PAGE_SIZE);
  const focusNext = useRef<string | null>(null);

  // Top-down only on a wide screen, and only while the open branches fit side by side.
  const area = useRef<HTMLDivElement>(null);
  const [areaWidth, setAreaWidth] = useState(0);
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const media = window.matchMedia(WIDE);
    const onMedia = () => setWide(media.matches);
    media.addEventListener("change", onMedia);
    const el = area.current;
    const observer = new ResizeObserver(() => setAreaWidth(el?.clientWidth ?? 0));
    if (el) observer.observe(el);
    return () => {
      media.removeEventListener("change", onMedia);
      observer.disconnect();
    };
  }, [people.isLoading]);
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const topDown = wide && areaWidth > 0 && shownWidth(tree, open) * COLUMN_REM * rem <= areaWidth;

  // After a + or − the drawing may change shape; the keyboard stays on the same button.
  useLayoutEffect(() => {
    const id = focusNext.current;
    if (!id) return;
    focusNext.current = null;
    const el = document.getElementById(`chart-${id}`);
    const button = document.getElementById(`chart-toggle-${id}`) ?? el;
    if (found === id && el) {
      el.scrollIntoView({ block: "center", inline: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      el.focus({ preventScroll: true });
    } else if (button && document.activeElement !== button) {
      button.focus({ preventScroll: true });
    }
  });

  const chart: ChartState = {
    tree,
    sizes,
    open,
    found,
    toggle: (id) => {
      const next = new Set(open);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      focusNext.current = id;
      choose(next);
    },
    sub: (p) =>
      [p.designation || t(`kinds.${p.kind}`), label(places.data?.find((x) => x.id === p.placeId))].filter(Boolean).join(", "),
  };

  /** Opens every branch above someone, marks their box, and brings it into view. */
  const reveal = (id: string) => {
    choose(new Set([...open, ...pathTo(tree, id)]));
    const i = tree.alone.findIndex((p) => p.id === id);
    if (i >= aloneShown) setAloneShown(i + 1);
    setFound(id);
    setQuery("");
    focusNext.current = id;
  };

  const byId = new Map(everyone.map((p) => [p.id, p]));
  const bossName = (p: Person) => {
    const boss = pathTo(tree, p.id).at(-1);
    const b = boss ? byId.get(boss) : undefined;
    return b ? t("chart.worksUnder", { name: fullName(b.name, b.honorific) }) : chart.sub(p);
  };
  const hits = query.trim()
    ? everyone.filter((p) => matches(query, p.name, fullName(p.name, p.honorific), p.designation, t(`kinds.${p.kind}`)))
    : [];

  const branchIds = [...tree.under.keys()];
  const allOpen = branchIds.every((id) => open.has(id));
  const tops = tree.heads;
  const alone = tree.alone.slice(0, aloneShown);

  return (
    <Shell wide title={t("chart.title")} back="/people">
      {people.isLoading ? (
        <Loading />
      ) : !tops.length ? (
        <Empty>{t("chart.empty")}</Empty>
      ) : (
        <>
          <div className="mb-4 space-y-3 lg:max-w-2xl">
            <SearchBox
              value={query}
              onChange={(q) => {
                setQuery(q);
                setFound(null);
              }}
              label={t("chart.search")}
            />
            {query.trim() && (
              <div role="region" aria-label={t("chart.search")} className="rounded-2xl border border-line bg-card p-2">
                {hits.length ? (
                  <>
                    <p className="px-2 pb-1 text-sm text-ink-soft" aria-live="polite">
                      {t("chart.found", { count: hits.length })}
                    </p>
                    <ul className="max-h-80 space-y-1 overflow-y-auto">
                      {hits.map((p) => (
                        <li key={p.id}>
                          <button
                            type="button"
                            onClick={() => reveal(p.id)}
                            className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-paper"
                          >
                            <Avatar name={p.name} id={p.id} />
                            <span className="min-w-0 leading-tight">
                              <span className="block text-lg font-semibold">{fullName(p.name, p.honorific)}</span>
                              <span className="block text-sm text-ink-soft">{bossName(p)}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="p-2 text-ink-soft" aria-live="polite">
                    {t("common.noMatch")}
                  </p>
                )}
              </div>
            )}
            <p className="text-sm leading-snug text-ink-soft">{t("chart.help")}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={allOpen}
                onClick={() => choose(new Set(branchIds))}
                className="pressable flex min-h-12 items-center gap-2 rounded-2xl border-x border-t border-line bg-card px-4 font-semibold disabled:opacity-50"
              >
                <ChevronsUpDown className="size-5" aria-hidden />
                {t("chart.openAll")}
              </button>
              <button
                type="button"
                disabled={open.size === 0}
                onClick={() => choose(new Set())}
                className="pressable flex min-h-12 items-center gap-2 rounded-2xl border-x border-t border-line bg-card px-4 font-semibold disabled:opacity-50"
              >
                <ChevronsDownUp className="size-5" aria-hidden />
                {t("chart.closeAll")}
              </button>
            </div>
          </div>

          <div ref={area} data-layout={topDown ? "tree" : "list"} className="-mx-1 overflow-x-auto px-1 pb-2">
            {topDown ? (
              <div className="flex min-w-max flex-col items-center gap-10">
                {tops.map((p) => (
                  <div key={p.id} className="flex flex-col items-center">
                    <TreeBranch person={p} chart={chart} />
                  </div>
                ))}
              </div>
            ) : (
              <ul className="space-y-3 lg:max-w-2xl">
                {tops.map((p) => (
                  <li key={p.id}>
                    <FlatBranch person={p} chart={chart} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          {tree.alone.length > 0 && (
            <section className="mt-8">
              <h2 className="text-xl font-bold leading-tight">
                {t("chart.others")} <span className="text-base font-semibold text-ink-soft">({tree.alone.length})</span>
              </h2>
              <p className="mb-3 text-sm text-ink-soft">{t("chart.othersHelp")}</p>
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {alone.map((p) => (
                  <li key={p.id}>
                    <Box person={p} chart={chart} flat />
                  </li>
                ))}
              </ul>
              <ShowMore left={tree.alone.length - alone.length} onMore={() => setAloneShown((n) => n + PAGE_SIZE)} />
            </section>
          )}
        </>
      )}
    </Shell>
  );
}
