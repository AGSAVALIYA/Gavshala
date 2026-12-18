import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  Banknote,
  BookOpen,
  ChevronRight,
  Download,
  History,
  Paperclip,
  Pencil,
  Plus,
  TableProperties,
  Undo2,
  UserRoundCheck,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { cycleOf, todayIST } from "../../shared/dates";
import { asciiDigits } from "../../shared/digits";
import { formatRupees, rupeesToPaise } from "../../shared/money";
import { formatPhone } from "../../shared/phone";
import { HANDOVER_TO, PAY_MODES } from "../../shared/schemas";
import { CASH_LIMIT_PAISE, cashFree, cashTooBigFor80G, cashWith, csvCell, donationProblem, inBookYear } from "../../shared/slips";
import type { BookStatus, Donation, Handover, PayMode, SlipBook } from "../../shared/types";
import { PhotoPicker, PhotoRow, PhotoThumb } from "../components/Photos";
import { EventChoice } from "./Events";
import { WhatsAppButton } from "../components/Share";
import { type Column, TableList, useParamState, useServerTable, useTable, withParam } from "../components/DataView";
import { Shell } from "../components/Shell";
import {
  bigLink,
  Button,
  Check,
  Choices,
  DayChoice,
  Empty,
  Field,
  inputClass,
  Loading,
  matches,
  MonthNav,
  Notice,
  plainLink,
  SearchBox,
  sectionTitle,
  SectionTitle,
  TextInput,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import { useDebounced } from "../lib/paging";
import {
  fullName,
  useBook,
  useBooks,
  useCan,
  useCash,
  useDayText,
  useErrorText,
  useEvents,
  useItems,
  useLabel,
  useLists,
  useMe,
  usePeople,
} from "../lib/data";

const BACK = "/slips";
const bigLinkClass = bigLink("bg-m-slips border-m-slips-deep");

const bookBadge: Record<BookStatus, string> = {
  stock: "bg-line text-ink",
  issued: "bg-ok text-white",
  returned: "bg-saffron text-ink",
  archived: "bg-ink-soft text-white",
};

/** Names for the ids a donation carries. */
function useNames() {
  const { t } = useTranslation();
  const people = usePeople();
  const lists = useLists();
  const label = useLabel();
  return {
    person: (id: string | null) => {
      const p = people.data?.find((x) => x.id === id);
      return p ? fullName(p.name, p.honorific) : "—";
    },
    purpose: (d: Pick<Donation, "purposeId">) => label(lists.data?.find((i) => i.id === d.purposeId)) || t("slips.noPurpose"),
  };
}

/** Keeps what was typed as an amount: Gujarati digits become 0-9, commas and letters drop out. */
const amountTyped = (value: string) => asciiDigits(value).replace(/[^\d.]/g, "");
const sum = (list: { amountPaise: number }[]) => list.reduce((s, d) => s + d.amountPaise, 0);
const slipCount = (b: SlipBook) => b.toNo - b.fromNo + 1;

// ---- First screen: my cash, my books, and the doors to everything else

function BookCard({ book, showHolder }: { book: SlipBook; showHolder?: boolean }) {
  const { t } = useTranslation();
  const names = useNames();
  const used = book.filled + book.cancelled;
  return (
    <Link
      to={`/slips/books/${book.id}`}
      className={`block rounded-2xl border border-line bg-card px-4 py-3 ${book.status === "archived" ? "opacity-70" : ""}`}
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-2xl font-bold leading-tight">{t("slips.book", { no: book.bookNo })}</span>
        <span className="text-xl font-bold tabular-nums">{formatRupees(book.amountPaise)}</span>
      </span>
      <span className="mt-0.5 flex items-center justify-between gap-3 text-ink-soft">
        <span className="leading-snug">
          {t("slips.range", { from: book.fromNo, to: book.toNo })}
          {showHolder && book.holderId && `, ${names.person(book.holderId)}`}
        </span>
        {showHolder && (
          <span className={`shrink-0 whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-semibold ${bookBadge[book.status]}`}>
            {t(`slips.status.${book.status}`)}
          </span>
        )}
      </span>
      <span className="mt-2 block h-2.5 rounded-full bg-m-slips/15">
        <span className="block h-2.5 rounded-full bg-m-slips" style={{ width: `${(used / slipCount(book)) * 100}%` }} />
      </span>
      <span className="mt-1 block text-sm text-ink-soft">
        {t("slips.filledOf", { filled: used, total: slipCount(book) })}
      </span>
    </Link>
  );
}

export function SlipsHome() {
  const { t } = useTranslation();
  const me = useMe();
  const books = useBooks();
  const cash = useCash();
  const canFill = useCan("slips.fill");
  const viewsAll = useCan("slips.view_all");
  const manages = useCan("slips.manage");
  const confirms = useCan("cash.confirm");
  const seesAll = viewsAll || manages;

  const myId = me.data?.personId;
  const mine = (books.data ?? []).filter((b) => b.holderId === myId && b.status === "issued");
  const myCash = cash.data?.rows.find((r) => r.personId === myId);
  const holding = cashWith(myCash);
  const toConfirm = (cash.data?.handovers ?? []).filter((h) => h.canDecide).length;

  const side = canFill && (
        <Link to="/slips/cash" className="pressable block rounded-3xl border-m-slips-deep bg-m-slips px-5 py-4 text-white">
          <span className="flex items-center justify-between gap-3">
            <span>
              <span className="block text-lg opacity-90">{t("slips.myCash")}</span>
              <span className="block text-5xl font-bold leading-tight tabular-nums">{formatRupees(holding)}</span>
            </span>
            <Banknote className="size-12 shrink-0 opacity-80" aria-hidden />
          </span>
          {!!myCash?.waitingPaise && (
            <span className="block opacity-90">{t("slips.waiting", { amount: formatRupees(myCash.waitingPaise) })}</span>
          )}
          <span className="mt-1 flex items-center gap-1 text-lg font-semibold">
            {t("slips.giveCash")}
            <ChevronRight className="size-5" aria-hidden />
          </span>
        </Link>
  );

  return (
    <Shell title={t("slips.title")} back="/" side={side}>
      {canFill && (
        <>
          <h2 className={sectionTitle}>{t("slips.myBooks")}</h2>
          {books.isLoading ? (
            <Loading />
          ) : mine.length === 0 ? (
            <Empty>{t("slips.noBooks")}</Empty>
          ) : (
            <ul className="space-y-3">
              {mine.map((b) => (
                <li key={b.id}>
                  <BookCard book={b} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <div className="mt-6 space-y-3">
        {canFill && (
          <Link to="/slips/new" className={plainLink}>
            <Plus className="size-6 shrink-0" aria-hidden />
            {t("slips.direct")}
          </Link>
        )}
        <Link to="/slips/month" className={plainLink}>
          <TableProperties className="size-6 shrink-0" aria-hidden />
          {t("slips.monthLink")}
        </Link>
        {seesAll && (
          <Link to="/slips/books" className={plainLink}>
            <BookOpen className="size-6 shrink-0" aria-hidden />
            {t("slips.allBooks")}
          </Link>
        )}
        {(seesAll || confirms) && (
          <Link to="/slips/cash" className={`${plainLink} py-2`}>
            <Banknote className="size-6 shrink-0" aria-hidden />
            <span className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
              {t("slips.cashAll")}
              {toConfirm > 0 && (
                <span className="whitespace-nowrap rounded-full bg-saffron px-2.5 py-0.5 text-sm text-ink">
                  {t("slips.toConfirm", { count: toConfirm })}
                </span>
              )}
            </span>
          </Link>
        )}
      </div>
    </Shell>
  );
}

// ---- All books of a year

export function BookList() {
  const { t } = useTranslation();
  const books = useBooks();
  const names = useNames();
  const manages = useCan("slips.manage");
  const [params, setParams] = useSearchParams();
  const current = cycleOf(todayIST());
  const cycles = [...new Set([current, ...(books.data ?? []).map((b) => b.cycle)])].sort().reverse();
  const cycle = params.get("cycle") ?? current;
  const q = params.get("q") ?? "";
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const list = (books.data ?? []).filter((b) => b.cycle === cycle);
  const order: BookStatus[] = ["issued", "stock", "returned", "archived"];
  const sorted = [...list].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.fromNo - b.fromNo);
  // A typed number also finds the book that holds that slip number.
  const typedNo = /^\d+$/.test(asciiDigits(q).trim()) ? Number(asciiDigits(q).trim()) : null;
  const found = sorted.filter(
    (b) =>
      (typedNo !== null && typedNo >= b.fromNo && typedNo <= b.toNo) ||
      matches(q, t("slips.book", { no: b.bookNo }), b.holderId ? names.person(b.holderId) : "", t(`slips.status.${b.status}`)),
  );
  const bookColumns: Column<SlipBook>[] = [
    { key: "book", label: t("table.col.book"), sort: "text", value: (b) => b.bookNo, cell: (b) => t("slips.book", { no: b.bookNo }) },
    {
      key: "from",
      label: t("table.col.slipNos"),
      sort: "number",
      value: (b) => b.fromNo,
      cell: (b) => <span className="whitespace-nowrap tabular-nums">{t("slips.range", { from: b.fromNo, to: b.toNo })}</span>,
    },
    { key: "holder", label: t("table.col.holder"), sort: "text", value: (b) => (b.holderId ? names.person(b.holderId) : null), cell: (b) => (b.holderId ? names.person(b.holderId) : "—") },
    {
      key: "used",
      label: t("table.col.used"),
      sort: "count",
      end: true,
      value: (b) => (b.filled + b.cancelled) / slipCount(b),
      cell: (b) => `${b.filled + b.cancelled} / ${slipCount(b)}`,
    },
    {
      key: "status",
      label: t("table.col.status"),
      sort: "group",
      value: (b) => order.indexOf(b.status),
      cell: (b) => <span className={`whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-semibold ${bookBadge[b.status]}`}>{t(`slips.status.${b.status}`)}</span>,
    },
    { key: "amount", label: t("table.col.amount"), sort: "amount", end: true, value: (b) => b.amountPaise, cell: (b) => <span className="font-bold">{formatRupees(b.amountPaise)}</span> },
  ];
  // The usual order: books out with someone first, then by their first slip number.
  const view = useTable(found, { columns: bookColumns, sort: { key: "status", dir: "asc" }, resetKey: `${cycle}|${q}` });

  const side = (
    <>
      {manages && (
        <Link to={`/slips/books/new?cycle=${cycle}`} className={`${bigLinkClass} mb-4`}>
          <Plus className="size-7" aria-hidden />
          {t("slips.addBook")}
        </Link>
      )}
      {cycles.length > 1 && (
        <div className="mb-4">
          {/* A few years fit as buttons; after many years, one list to pick from takes less room. */}
          {cycles.length <= 4 ? (
            <Choices value={cycle} onChange={(v) => setParams(withParam("cycle", v), { replace: true })} options={cycles.map((c) => ({ value: c, label: c }))} />
          ) : (
            <label className="block">
              <span className="mb-1.5 block font-semibold">{t("slips.cycle")}</span>
              <select className={inputClass} value={cycle} onChange={(e) => setParams(withParam("cycle", e.target.value), { replace: true })}>
                {cycles.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {!books.isLoading && list.length > 0 && (
        <div className="rounded-3xl bg-m-slips px-5 py-4 text-white">
          <p className="text-lg opacity-90">
            {t("slips.total")} ({cycle})
          </p>
          <p className="text-5xl font-bold leading-tight tabular-nums">{formatRupees(sum(list))}</p>
          <p className="opacity-90">{t("slips.books", { count: list.length })}</p>
        </div>
      )}
      {(list.length > 10 || q) && (
        <div className="mt-4">
          <SearchBox value={q} onChange={(v) => set("q", v)} label={t("slips.searchBooks")} />
        </div>
      )}
    </>
  );

  return (
    <Shell title={t("slips.allBooks")} back={BACK} side={side}>
      {books.isLoading ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty hint={manages ? t("common.emptyAddHint", { button: t("slips.addBook") }) : undefined}>{t("slips.noBooksYet")}</Empty>
      ) : found.length === 0 ? (
        <Empty>{t("common.noMatch")}</Empty>
      ) : (
        <>
          <TableList
            view={view}
            label={t("slips.allBooks")}
            listClass="space-y-3"
            testId="book-list"
            rowKey={(b) => b.id}
            href={(b) => `/slips/books/${b.id}`}
            dim={(b) => b.status === "archived"}
            card={(b) => (
              <li key={b.id}>
                <BookCard book={b} showHolder />
              </li>
            )}
          />
        </>
      )}
    </Shell>
  );
}

export function BookForm() {
  const { id } = useParams();
  const { t } = useTranslation();
  const books = useBooks();
  const existing = id ? books.data?.find((b) => b.id === id) : undefined;
  const back = id ? `/slips/books/${id}` : "/slips/books";
  if (books.isLoading) return <Shell title={t("slips.addBook")} back={back}><Loading /></Shell>;
  if (id && !existing) return <Shell title={t("slips.editBook")} back={back}><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <BookFormInner key={id ?? "new"} existing={existing} all={books.data ?? []} />;
}

function BookFormInner({ existing, all }: { existing?: SlipBook; all: SlipBook[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const [params] = useSearchParams();
  const current = cycleOf(todayIST());
  const [cycle, setCycle] = useState(existing?.cycle ?? params.get("cycle") ?? current);

  // A new book usually follows the last one: next book number, next hundred slips.
  const last = all.filter((b) => b.cycle === cycle).sort((a, b) => b.toNo - a.toNo)[0];
  const size = last ? slipCount(last) : 100;
  const guess = {
    bookNo: last && /^\d+$/.test(last.bookNo) ? String(Number(last.bookNo) + 1) : last ? "" : "1",
    fromNo: last ? last.toNo + 1 : 1,
    toNo: last ? last.toNo + size : 100,
  };
  const [bookNo, setBookNo] = useState(existing?.bookNo ?? guess.bookNo);
  const [fromNo, setFromNo] = useState(String(existing?.fromNo ?? guess.fromNo));
  const [toNo, setToNo] = useState(String(existing?.toNo ?? guess.toNo));
  const [note, setNote] = useState(existing?.note ?? "");
  const [eventId, setEventId] = useState<string | null>(existing?.eventId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextCycle = cycleOf(`${Number(current.slice(0, 4)) + 1}-04-01`);
  const cycles = [...new Set([current, nextCycle, cycle])].sort();
  const digits = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) =>
    set(e.target.value.replace(/\D/g, ""));

  return (
    <Shell
      title={t(existing ? "slips.editBook" : "slips.addBook")}
      back={existing ? `/slips/books/${existing.id}` : "/slips/books"}
    >
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!bookNo.trim()) return setError(t("errors.book_no_required"));
          setBusy(true);
          setError(null);
          const data = { bookNo, fromNo: Number(fromNo), toNo: Number(toNo), cycle, eventId, note: note.trim() || null };
          try {
            const bookId = existing
              ? (await api.patch(`/slips/books/${existing.id}`, data), existing.id)
              : (await api.post<{ id: string }>("/slips/books", data)).id;
            await qc.invalidateQueries({ queryKey: ["slips"] });
            toast(t("common.saved"));
            navigate(`/slips/books/${bookId}`, { replace: true });
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <p className="mb-1.5 font-semibold">{t("slips.cycle")}</p>
          <Choices value={cycle} onChange={setCycle} options={cycles.map((c) => ({ value: c, label: c }))} />
        </div>
        <Field label={t("slips.bookNo")}>
          <TextInput value={bookNo} onChange={(e) => setBookNo(e.target.value)} maxLength={20} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("slips.fromNo")}>
            <TextInput inputMode="numeric" value={fromNo} onChange={digits(setFromNo)} />
          </Field>
          <Field label={t("slips.toNo")}>
            <TextInput inputMode="numeric" value={toNo} onChange={digits(setToNo)} />
          </Field>
        </div>
        <EventChoice value={eventId} onChange={setEventId} />
        <Field label={t("slips.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

// ---- One book: every slip number at a glance

export function BookView() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const names = useNames();
  const dayText = useDayText();
  const people = usePeople();
  const manages = useCan("slips.manage");
  const seesHistory = useCan("audit.view");
  const viewsAll = useCan("slips.view_all");
  const data = useBook(id);
  const [panel, setPanel] = useState<"give" | "archive" | null>(null);
  const [personId, setPersonId] = useState("");
  const [date, setDate] = useState(todayIST());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const back = manages || viewsAll ? "/slips/books" : BACK;
  if (data.isLoading) return <Shell title={t("slips.title")} back={back}><Loading /></Shell>;
  if (!data.data) return <Shell title={t("slips.title")} back={back}><Empty>{t("errors.not_found")}</Empty></Shell>;
  const { book, slips } = data.data;

  const byNo = new Map(slips.map((s) => [s.slipNo, s]));
  const numbers = Array.from({ length: slipCount(book) }, (_, i) => book.fromNo + i);
  const next = numbers.find((n) => !byNo.has(n));
  const empty = numbers.length - slips.length;
  // Slips are dated in the book's year; a book of another year can only take slips dated in that year.
  const otherYear = !inBookYear(book.cycle, todayIST());

  const act = async (path: string, body: unknown, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/slips/books/${book.id}/${path}`, body);
      await qc.invalidateQueries({ queryKey: ["slips"] });
      toast(done);
      setPanel(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const facts: [string, string][] = [
    [t("slips.holder"), book.holderId ? names.person(book.holderId) : "—"],
    ...(book.givenOn ? ([[t("slips.givenOn"), dayText(book.givenOn, true)]] as [string, string][]) : []),
    [t("slips.cycle"), book.cycle],
    [t("slips.filled"), String(book.filled)],
    [t("slips.cancelled"), String(book.cancelled)],
    [t("slips.empty"), String(empty)],
    ...(book.note ? ([[t("history.fields.note"), book.note]] as [string, string][]) : []),
  ];

  return (
    <Shell title={t("slips.book", { no: book.bookNo })} back={back}>
      <div className="rounded-3xl bg-m-slips px-5 py-4 text-white">
        <div className="flex items-start justify-between gap-3">
          <p className="text-lg opacity-90">{t("slips.range", { from: book.fromNo, to: book.toNo })}</p>
          <span className={`shrink-0 whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-semibold ${bookBadge[book.status]}`}>
            {t(`slips.status.${book.status}`)}
          </span>
        </div>
        <p className="text-5xl font-bold leading-tight tabular-nums">{formatRupees(book.amountPaise)}</p>
        <p className="opacity-90">{t("slips.filledOf", { filled: slips.length, total: numbers.length })}</p>
      </div>

      {book.canFill && otherYear && (
        <div className="mt-4">
          <Notice tone="info">{t("slips.otherYear", { cycle: book.cycle })}</Notice>
        </div>
      )}
      {book.canFill &&
        (next !== undefined ? (
          <Link to={`/slips/new?book=${book.id}&no=${next}`} className={`${bigLinkClass} mt-4`}>
            <Plus className="size-7" aria-hidden />
            {t("slips.fillNext", { no: next })}
          </Link>
        ) : (
          <div className="mt-4">
            <Notice tone="info">{t("slips.bookFull")}</Notice>
          </div>
        ))}

      <div className="mt-5 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <span className="flex items-center gap-1.5">
          <span className="size-4 rounded border-2 border-line bg-card" /> {t("slips.empty")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-4 rounded bg-ok" /> {t("slips.filled")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-4 rounded bg-bad" /> {t("slips.cancelled")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-4 rounded bg-ink-soft" /> {t("slips.spoiledTag")}
        </span>
      </div>
      {book.canFill && <p className="mt-1 text-sm text-ink-soft">{t("slips.tapHelp")}</p>}
      <ol className="mt-3 grid grid-cols-5 gap-2">
        {numbers.map((n) => {
          const slip = byNo.get(n);
          const shape = "flex min-h-12 items-center justify-center rounded-xl text-lg font-bold tabular-nums";
          return (
            <li key={n}>
              {slip ? (
                <Link
                  to={`/slips/d/${slip.id}`}
                  aria-label={`${t("slips.slipNo", { no: n })}: ${t(slip.status === "ok" ? "slips.filled" : slip.amountPaise ? "slips.cancelled" : "slips.spoiledTag")}`}
                  className={`${shape} text-white ${slip.status === "ok" ? "bg-ok" : slip.amountPaise ? "bg-bad line-through" : "bg-ink-soft line-through"}`}
                >
                  {n}
                </Link>
              ) : book.canFill ? (
                <Link
                  to={`/slips/new?book=${book.id}&no=${n}`}
                  aria-label={`${t("slips.slipNo", { no: n })}: ${t("slips.empty")}`}
                  className={`${shape} border-2 border-line bg-card`}
                >
                  {n}
                </Link>
              ) : (
                <span className={`${shape} border-2 border-line bg-card text-ink-soft`}>{n}</span>
              )}
            </li>
          );
        })}
      </ol>

      <dl className="mt-5 overflow-hidden rounded-2xl border border-line bg-card">
        {facts.map(([k, v], i) => (
          <div key={k} className={`flex items-baseline justify-between gap-4 px-4 py-3 ${i ? "border-t border-line" : ""}`}>
            <dt className="min-w-0 flex-1 text-ink-soft">{k}</dt>
            <dd className="max-w-[65%] text-right font-semibold [overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5 space-y-3">
        {error && !panel && <Notice>{error}</Notice>}
        {manages && book.status !== "archived" && panel !== "give" && (
          <Button
            variant="plain"
            icon={<UserRoundCheck className="size-6 shrink-0" aria-hidden />}
            onClick={() => {
              setPanel("give");
              setError(null);
            }}
          >
            {t(book.status === "issued" ? "slips.move" : "slips.give")}
          </Button>
        )}
        {panel === "give" && (
          <div className="space-y-3 rounded-2xl border-2 border-brand bg-card p-4">
            <Field label={t("slips.giveTo")}>
              <select className={inputClass} value={personId} onChange={(e) => setPersonId(e.target.value)}>
                <option value="">—</option>
                {(people.data ?? [])
                  .filter((p) => p.isActive && p.id !== (book.status === "issued" ? book.holderId : null))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {fullName(p.name, p.honorific)}
                    </option>
                  ))}
              </select>
            </Field>
            <div>
              <p className="mb-1.5 font-semibold">{t("slips.giveDate")}</p>
              <DayChoice value={date} onChange={setDate} />
            </div>
            {error && <Notice>{error}</Notice>}
            <Button
              variant="ok"
              disabled={busy}
              onClick={() =>
                personId ? act("give", { personId, date }, t("slips.given")) : setError(t("errors.person_required"))
              }
            >
              {t("slips.give")}
            </Button>
            <Button variant="plain" onClick={() => setPanel(null)}>
              {t("common.keep")}
            </Button>
          </div>
        )}
        {manages && book.status === "issued" && !panel && (
          <Button
            variant="plain"
            disabled={busy}
            icon={<Undo2 className="size-6 shrink-0" aria-hidden />}
            onClick={() => act("return", {}, t("slips.returned"))}
          >
            {t("slips.returnBook")}
          </Button>
        )}
        {manages && book.status !== "archived" && !panel && (
          <Link to={`/slips/books/${book.id}/edit`} className={plainLink}>
            <Pencil className="size-5" aria-hidden />
            {t("common.edit")}
          </Link>
        )}
        {seesHistory && !panel && (
          <Link to={`/history?entity=slip_book&entityId=${book.id}`} className={plainLink}>
            <History className="size-5" aria-hidden />
            {t("common.history")}
          </Link>
        )}
        {manages && book.status !== "archived" && !panel && (
          <Button
            variant="danger"
            icon={<Archive className="size-5 shrink-0" aria-hidden />}
            onClick={() => {
              setPanel("archive");
              setError(null);
            }}
          >
            {t("slips.archive")}
          </Button>
        )}
        {panel === "archive" && (
          <div className="space-y-3 rounded-2xl border-2 border-bad bg-card p-4">
            <p>{t("slips.archiveHelp")}</p>
            {empty > 0 && <Notice tone="info">{t("slips.archiveEmpty", { count: empty })}</Notice>}
            {error && <Notice>{error}</Notice>}
            <Button variant="bad" disabled={busy} onClick={() => act("archive", {}, t("slips.archived"))}>
              {t("slips.archiveConfirm")}
            </Button>
            <Button variant="plain" onClick={() => setPanel(null)}>
              {t("common.keep")}
            </Button>
          </div>
        )}
        {manages && book.status === "archived" && (
          <Button variant="plain" disabled={busy} onClick={() => act("reopen", {}, t("slips.reopened"))}>
            {t("slips.reopen")}
          </Button>
        )}
      </div>
    </Shell>
  );
}

// ---- Filling a slip, or a donation that came without one

export function DonationForm() {
  const { id } = useParams();
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const existing = useQuery({
    queryKey: ["slips", "one", id],
    queryFn: () => api.get<Donation>(`/donations/${id}`),
    enabled: !!id,
  });
  // A slip being corrected carries its book's number; its writer may no longer hold the book itself.
  const bookId = id ? null : params.get("book");
  const book = useBook(bookId);
  if ((id && existing.isLoading) || (bookId && book.isLoading)) {
    return <Shell title={t("slips.title")} back={BACK}><Loading /></Shell>;
  }
  if ((id && !existing.data) || (bookId && !book.data)) {
    return <Shell title={t("slips.title")} back={BACK}><Empty>{t("errors.not_found")}</Empty></Shell>;
  }
  const slipNo = existing.data?.slipNo ?? (params.get("no") ? Number(params.get("no")) : null);
  return <DonationFormInner key={id ?? `${bookId}:${slipNo}`} existing={existing.data} book={book.data?.book} slipNo={slipNo} />;
}

function DonationFormInner({ existing, book, slipNo }: { existing?: Donation; book?: SlipBook; slipNo: number | null }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const label = useLabel();
  const purposes = useItems("donation_purpose");

  // A receipt for money announced at an event comes with the donor already filled in.
  const [query] = useSearchParams();
  const [amount, setAmount] = useState(existing ? String(existing.amountPaise / 100) : amountTyped(query.get("amount") ?? ""));
  const [mode, setMode] = useState<PayMode | null>(existing?.mode ?? null);
  const [reference, setReference] = useState(existing?.reference ?? "");
  const [donorName, setDonorName] = useState(existing?.donorName ?? query.get("donor") ?? "");
  const [village, setVillage] = useState(existing?.village ?? query.get("village") ?? "");
  const [purposeId, setPurposeId] = useState<string | null>(existing?.purposeId ?? null);
  const [date, setDate] = useState(existing?.date ?? todayIST());
  const [phone, setPhone] = useState(existing?.phone ?? query.get("phone") ?? "");
  const [pan, setPan] = useState(existing?.pan ?? "");
  const [eventId, setEventId] = useState<string | null>(existing ? existing.eventId : (book?.eventId ?? query.get("event")));
  const [note, setNote] = useState(existing?.note ?? "");
  const [photos, setPhotos] = useState<string[]>(existing?.attachmentIds ?? []);
  const [payPhotos, setPayPhotos] = useState<string[]>(existing?.payPhotoIds ?? []);
  const [uploading, setUploading] = useState(false);
  const [spoiling, setSpoiling] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const back = existing
    ? `/slips/d/${existing.id}`
    : book
      ? `/slips/books/${book.id}`
      : query.get("event")
        ? `/events/${query.get("event")}`
        : BACK;
  const title = existing
    ? t("slips.editTitle")
    : book
      ? t("slips.slipTitle", { book: book.bookNo, no: slipNo })
      : t("slips.directTitle");

  const done = async (message: string, to: string) => {
    await qc.invalidateQueries({ queryKey: ["slips"] });
    await qc.invalidateQueries({ queryKey: ["events"] });
    toast(message);
    navigate(to, { replace: true });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountPaise = rupeesToPaise(amount);
    if (!amountPaise) return setError(t("errors.amount_required"));
    if (!mode) return setError(t("errors.mode_required"));
    const problem = donationProblem({ mode, amountPaise, reference: mode === "cash" ? null : reference, payPhotos: payPhotos.length });
    if (problem) return setError(t(`errors.${problem}`));
    setBusy(true);
    setError(null);
    const data = {
      date,
      amountPaise,
      mode,
      reference: mode === "cash" ? null : reference.trim() || null,
      donorName: donorName.trim() || null,
      village: village.trim() || null,
      purposeId,
      eventId,
      phone: phone.trim() || null,
      pan: pan.trim() || null,
      note: note.trim() || null,
      attachmentIds: photos,
      // A screenshot or cheque photo only makes sense when the money did not come as cash.
      payPhotoIds: mode === "cash" ? [] : payPhotos,
    };
    try {
      if (existing) await api.patch(`/donations/${existing.id}`, data);
      else await api.post("/donations", { ...data, bookId: book?.id ?? null, slipNo: book ? slipNo : null });
      await done(t("common.saved"), back);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const spoil = async () => {
    if (!reason.trim()) return setError(t("errors.reason_required"));
    setBusy(true);
    setError(null);
    try {
      await api.post("/donations/spoiled", { bookId: book!.id, slipNo, reason, attachmentIds: photos });
      await done(t("slips.spoiledDone"), back);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={title} back={back}>
      <form className="space-y-5" onSubmit={save}>
        {existing?.slipNo && existing.bookNo && (
          <p className="text-lg font-semibold text-ink-soft">
            {t("slips.slipTitle", { book: existing.bookNo, no: existing.slipNo })}
          </p>
        )}
        {!spoiling && (
          <>
            <Field label={t("slips.amount")}>
              <span className="flex items-center gap-2">
                <span className="text-4xl font-bold text-ink-soft">₹</span>
                <input
                  autoFocus={!existing}
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(amountTyped(e.target.value))}
                  className="block min-h-16 w-full min-w-0 rounded-2xl border-2 border-line bg-card px-4 text-4xl font-bold tabular-nums text-ink focus:border-brand focus:outline-none"
                />
              </span>
            </Field>
            <div>
              <p className="mb-1.5 font-semibold">{t("slips.mode")}</p>
              <Choices<PayMode | null>
                value={mode}
                onChange={setMode}
                options={PAY_MODES.map((m) => ({ value: m, label: t(`slips.modes.${m}`) }))}
              />
            </div>
            {mode === "cash" && (rupeesToPaise(amount) ?? 0) >= CASH_LIMIT_PAISE && <Notice>{t("errors.cash_limit")}</Notice>}
            {mode && mode !== "cash" && (
              <>
                <Field label={t(mode === "cheque" ? "slips.chequeNo" : "slips.reference")} optional help={mode === "cheque" ? undefined : t("slips.referenceHelp")}>
                  <TextInput value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} />
                </Field>
                <div>
                  <p className="mb-1.5 font-semibold">{t("slips.payPhoto")}</p>
                  <PhotoPicker
                    ids={payPhotos}
                    onChange={setPayPhotos}
                    onBusy={setUploading}
                    max={4}
                    label={t(mode === "cheque" ? "slips.addChequePhoto" : "slips.addPayPhoto")}
                  />
                </div>
              </>
            )}
            <Field label={t("slips.donor")} optional>
              <TextInput value={donorName} onChange={(e) => setDonorName(e.target.value)} maxLength={80} />
            </Field>
            <Field label={t("slips.village")} optional>
              <TextInput value={village} onChange={(e) => setVillage(e.target.value)} maxLength={60} />
            </Field>
            <div>
              <p className="mb-1.5 font-semibold">{t("slips.purpose")}</p>
              <Choices
                value={purposeId}
                onChange={(v) => setPurposeId(v === purposeId ? null : v)}
                options={purposes.map((p) => ({ value: p.id as string | null, label: label(p) }))}
              />
            </div>
            {!book?.eventId && <EventChoice value={eventId} onChange={setEventId} />}
            <div>
              <p className="mb-1.5 font-semibold">{t("slips.date")}</p>
              <DayChoice value={date} onChange={setDate} />
            </div>
          </>
        )}
        <div>
          <p className="mb-1.5 font-semibold">{t("slips.photo")}</p>
          <PhotoPicker ids={photos} onChange={setPhotos} onBusy={setUploading} />
        </div>
        {!spoiling && (
          <>
            <Field label={t("slips.phone")}>
              <TextInput inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={15} />
            </Field>
            <Field label={t("slips.pan")}>
              <TextInput
                value={pan}
                onChange={(e) => setPan(e.target.value.toUpperCase())}
                maxLength={10}
                autoCapitalize="characters"
              />
            </Field>
            {cashTooBigFor80G({ mode, amountPaise: rupeesToPaise(amount), pan }) && <Notice tone="info">{t("slips.no80g")}</Notice>}
            <Field label={t("slips.note")}>
              <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
            </Field>
            {error && <Notice>{error}</Notice>}
            <Button type="submit" variant="ok" disabled={busy || uploading}>
              {t("common.save")}
            </Button>
            {!existing && book && (
              <Button
                variant="danger"
                onClick={() => {
                  setSpoiling(true);
                  setError(null);
                }}
              >
                {t("slips.spoiled")}
              </Button>
            )}
          </>
        )}
        {spoiling && (
          <div className="space-y-3 rounded-2xl border-2 border-bad bg-card p-4">
            <p>{t("slips.spoiledHelp")}</p>
            <Field label={t("slips.spoiledWhy")}>
              <TextInput autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
            </Field>
            {error && <Notice>{error}</Notice>}
            <Button variant="bad" disabled={busy || uploading} onClick={spoil}>
              {t("slips.spoiledConfirm")}
            </Button>
            <Button variant="plain" onClick={() => setSpoiling(false)}>
              {t("common.keep")}
            </Button>
          </div>
        )}
      </form>
    </Shell>
  );
}

// ---- One donation

export function DonationView() {
  const { id = "" } = useParams();
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const names = useNames();
  const dayText = useDayText();
  const events = useEvents();
  const seesHistory = useCan("audit.view");
  const donation = useQuery({ queryKey: ["slips", "one", id], queryFn: () => api.get<Donation>(`/donations/${id}`) });
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const d = donation.data;
  const back = d?.bookId ? `/slips/books/${d.bookId}` : "/slips/month";
  if (donation.isLoading) return <Shell title={t("slips.viewTitle")} back={BACK}><Loading /></Shell>;
  if (!d) return <Shell title={t("slips.viewTitle")} back={BACK}><Empty>{t("errors.not_found")}</Empty></Shell>;

  const book = d.bookNo ? { bookNo: d.bookNo } : undefined;
  const when = new Intl.DateTimeFormat(i18n.language === "en" ? "en-IN" : "gu-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
  const maybe = (k: string, v: string | null): [string, string][] => (v ? [[k, v]] : []);
  const cancelled = d.status === "cancelled";
  const facts: [string, string][] = [
    [t("history.fields.bookId"), book ? `${t("slips.book", { no: book.bookNo })}, ${t("slips.slipNo", { no: d.slipNo })}` : t("slips.noBook")],
    [t("slips.date"), dayText(d.date, true)],
    ...(d.amountPaise > 0
      ? ([
          [t("slips.mode"), t(`slips.modes.${d.mode}`)],
          ...maybe(t("slips.reference"), d.reference),
          [t("slips.purpose"), names.purpose(d)],
        ] as [string, string][])
      : []),
    ...maybe(t("history.fields.eventId"), events.data?.find((x) => x.id === d.eventId)?.name ?? null),
    ...maybe(t("slips.village"), d.village),
    ...maybe(t("history.fields.phone"), d.phone && formatPhone(d.phone)),
    ...maybe(t("history.fields.pan"), d.pan),
    ...maybe(t("history.fields.note"), d.note),
    [t("slips.collectedBy"), names.person(d.collectedBy)],
    [t("slips.enteredAt"), when.format(d.createdAt)],
    ...(cancelled ? maybe(t("common.reason"), d.cancelReason ?? "—") : []),
  ];

  const cancel = async () => {
    if (!reason.trim()) return setError(t("errors.reason_required"));
    setBusy(true);
    setError(null);
    try {
      await api.post(`/donations/${d.id}/cancel`, { reason });
      await qc.invalidateQueries({ queryKey: ["slips"] });
      toast(t("slips.cancelDone"));
      setAsking(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={t("slips.viewTitle")} back={back}>
      <div className="text-center">
        <p className={`text-6xl font-bold tabular-nums ${cancelled ? "text-ink-soft line-through" : ""}`}>
          {formatRupees(d.amountPaise)}
        </p>
        <p className="mt-1 text-2xl font-bold">{d.donorName ?? (cancelled && !d.amountPaise ? "" : t("slips.unnamed"))}</p>
        {cancelled && (
          <p className="mt-2">
            <span className="rounded-full bg-bad px-3 py-0.5 text-sm font-semibold text-white">{t("slips.cancelled")}</span>
          </p>
        )}
      </div>

      <dl className="mt-5 overflow-hidden rounded-2xl border border-line bg-card">
        {facts.map(([k, v], i) => (
          <div key={k} className={`flex items-baseline justify-between gap-4 px-4 py-3 ${i ? "border-t border-line" : ""}`}>
            <dt className="min-w-0 flex-1 text-ink-soft">{k}</dt>
            <dd className="max-w-[65%] text-right font-semibold [overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
      </dl>

      <SectionTitle>{t("slips.photo")}</SectionTitle>
      {d.attachmentIds.length ? (
        <ul className="flex flex-wrap gap-2">
          {d.attachmentIds.map((fileId) => (
            <li key={fileId}>
              <PhotoThumb id={fileId} group={d.attachmentIds} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-ink-soft">{t("slips.noPhoto")}</p>
      )}
      {d.payPhotoIds.length > 0 && (
        <>
          <SectionTitle>{t("slips.payPhotoTitle")}</SectionTitle>
          <PhotoRow ids={d.payPhotoIds} name={t("slips.payPhotoTitle")} />
        </>
      )}

      <div className="mt-6 space-y-3">
        {!cancelled && d.amountPaise > 0 && !asking && (
          <WhatsAppButton
            phone={d.phone}
            label={t("slips.thank")}
            text={t("slips.thankText", {
              org: t("app.org"),
              name: d.donorName ? ` ${d.donorName}` : "",
              amount: formatRupees(d.amountPaise),
              day: dayText(d.date, true),
              slip: book ? t("slips.thankSlip", { book: book.bookNo, no: d.slipNo }) : "",
            })}
          />
        )}
        {d.canEdit && !asking && (
          <Link to={`/slips/d/${d.id}/edit`} className={plainLink}>
            <Pencil className="size-5" aria-hidden />
            {t("common.edit")}
          </Link>
        )}
        {seesHistory && !asking && (
          <Link to={`/history?entity=donation&entityId=${d.id}`} className={plainLink}>
            <History className="size-5" aria-hidden />
            {t("common.history")}
          </Link>
        )}
        {d.canCancel && !asking && (
          <Button variant="danger" onClick={() => setAsking(true)}>
            {t("slips.cancel")}
          </Button>
        )}
        {asking && (
          <div className="space-y-3 rounded-2xl border-2 border-bad bg-card p-4">
            <p>{t("slips.cancelHelp")}</p>
            <Field label={t("slips.cancelWhy")}>
              <TextInput autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
            </Field>
            {error && <Notice>{error}</Notice>}
            <Button variant="bad" disabled={busy} onClick={cancel}>
              {t("slips.cancelConfirm")}
            </Button>
            <Button variant="plain" onClick={() => setAsking(false)}>
              {t("common.keep")}
            </Button>
          </div>
        )}
      </div>
    </Shell>
  );
}

// ---- The month: total, three ways of adding it up, the Excel file, and every donation

function Totals({ title, rows }: { title: string; rows: [string, number][] }) {
  const top = Math.max(1, ...rows.map(([, paise]) => paise));
  return (
    <section className="mt-5">
      <h2 className={sectionTitle}>{title}</h2>
      <ul className="overflow-hidden rounded-2xl border border-line bg-card">
        {rows.map(([name, paise], i) => (
          <li key={name} className={`px-4 py-2.5 ${i ? "border-t border-line" : ""}`}>
            <div className="flex items-baseline justify-between gap-3 text-lg">
              <span>{name}</span>
              <span className="font-bold tabular-nums">{formatRupees(paise)}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-m-slips/15">
              <div className="h-2 rounded-full bg-m-slips" style={{ width: `${(paise / top) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A month's totals as the server works them out: per way of paying, per purpose and per collector. */
type DonationSummary = {
  /** Every slip of the month, cancelled ones too. */
  rows: number;
  count: number;
  totalPaise: number;
  byMode: { key: PayMode; paise: number }[];
  byPurpose: { key: string | null; paise: number }[];
  byPerson: { key: string; paise: number }[];
};

/** One line per name (two ids can read the same, e.g. "not written"), biggest first; lines with no money are left out. */
function biggest(rows: [string, number][]): [string, number][] {
  const totals = new Map<string, number>();
  for (const [name, paise] of rows) totals.set(name, (totals.get(name) ?? 0) + paise);
  return [...totals].filter(([, paise]) => paise > 0).sort((a, b) => b[1] - a[1]);
}

export function DonationMonth() {
  const { t } = useTranslation();
  const viewsAll = useCan("slips.view_all");
  const manages = useCan("slips.manage");
  const seesAll = viewsAll || manages;
  const [params, setParams] = useSearchParams();
  const month = params.get("month") ?? todayIST().slice(0, 7);
  const scope = seesAll && params.get("scope") !== "mine" ? "all" : "mine";
  const q = params.get("q") ?? "";
  const noBook = params.get("book") === "none";
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const search = useDebounced(q.trim());
  const summary = useQuery({
    queryKey: ["slips", "summary", month, scope],
    queryFn: () => api.get<DonationSummary>(`/donations/summary?month=${month}&scope=${scope}`),
  });
  // The slips come a page at a time: a busy month, or a search over every month, can be long.
  const names = useNames();
  const dayText = useDayText();
  const donationColumns: Column<Donation>[] = [
    { key: "date", label: t("table.col.date"), sort: "date", cell: (d) => dayText(d.date), className: "w-28" },
    {
      key: "name",
      label: t("table.col.donor"),
      sort: "text",
      cell: (d) => (
        <>
          <span className="block font-semibold">
            {d.donorName ?? (d.amountPaise ? t("slips.unnamed") : t("slips.spoiledDone"))}
            {d.attachmentIds.length > 0 && <Paperclip className="ml-1.5 inline size-4" aria-label={t("slips.photo")} />}
          </span>
          {d.village && <span className="block text-sm text-ink-soft">{d.village}</span>}
        </>
      ),
    },
    {
      key: "slip",
      label: t("table.col.slip"),
      sort: "number",
      cell: (d) =>
        d.bookId ? (
          <span className="whitespace-nowrap">
            {t("slips.book", { no: d.bookNo ?? "" })}, {t("slips.slipNo", { no: d.slipNo })}
          </span>
        ) : (
          t("slips.noBook")
        ),
    },
    ...(scope === "all" ? [{ key: "who", label: t("table.col.collectedBy"), cell: (d: Donation) => names.person(d.collectedBy) }] : []),
    { key: "mode", label: t("table.col.mode"), cell: (d) => (d.status === "cancelled" ? t("slips.cancelled") : t(`slips.modes.${d.mode}`)) },
    {
      key: "amount",
      label: t("table.col.amount"),
      sort: "amount",
      end: true,
      cell: (d) => <span className={`font-bold ${d.status === "cancelled" ? "line-through" : ""}`}>{formatRupees(d.amountPaise)}</span>,
    },
  ];
  // The slips come a page at a time: a busy month, or a search over every month, can be long.
  const slips = useServerTable<Donation>(
    ["slips", "donations", "page", month, scope, search, noBook],
    `/donations/page?month=${month}&scope=${scope}${search ? `&q=${encodeURIComponent(search)}` : ""}${noBook ? "&book=none" : ""}`,
    { columns: donationColumns, sort: { key: "date", dir: "desc" } },
  );
  const errorText = useErrorText();
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sums = summary.data;
  const bookNo = (d: Donation) => d.bookNo ?? "";
  const modeName = (d: Pick<Donation, "mode">) => t(`slips.modes.${d.mode}`);

  // The file has the whole month, whatever is searched, so it is fetched only when asked for.
  const download = async () => {
    setDownloading(true);
    setError(null);
    try {
      const all = await api.get<Donation[]>(`/donations?month=${month}&scope=${scope}`);
      const lines = [
        [t("slips.date"), t("slips.bookNo"), t("history.fields.slipNo"), t("slips.amount"), t("slips.donor"), t("slips.village"), t("history.fields.phone"), t("history.fields.pan"), t("slips.purpose"), t("slips.mode"), t("slips.reference"), t("slips.collectedBy"), t("history.fields.status")],
        ...[...all]
          .reverse()
          .map((d) => [d.date, bookNo(d), d.slipNo ?? "", d.amountPaise / 100, d.donorName ?? "", d.village ?? "", d.phone ?? "", d.pan ?? "", d.amountPaise ? names.purpose(d) : "", d.amountPaise ? modeName(d) : "", d.reference ?? "", names.person(d.collectedBy), t(`slips.status.${d.status}`)]),
      ];
      // The mark at the start tells Excel the file is Unicode, so Gujarati shows correctly.
      const csv = "\uFEFF" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      a.download = `donations-${month}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setDownloading(false);
    }
  };

  const side = (
    <>
      <MonthNav month={month} onChange={(m) => set("month", m)} />
      {seesAll && (
        <div className="mt-3">
          <Choices
            value={scope}
            onChange={(v) => set("scope", v)}
            options={[
              { value: "all", label: t("slips.all") },
              { value: "mine", label: t("slips.mine") },
            ]}
          />
        </div>
      )}
      {sums && sums.rows > 0 && (
        <>
          <div className="mt-4 rounded-3xl bg-m-slips px-5 py-4 text-white">
            <p className="text-lg opacity-90">{t("slips.total")}</p>
            <p className="text-5xl font-bold leading-tight tabular-nums">{formatRupees(sums.totalPaise)}</p>
            <p className="opacity-90">{t("slips.count", { count: sums.count })}</p>
          </div>
          <div className="mt-3">
            <Button variant="plain" disabled={downloading} icon={<Download className="size-5 shrink-0" aria-hidden />} onClick={() => void download()}>
              {t(downloading ? "common.loading" : "slips.download")}
            </Button>
          </div>
          {error && (
            <div className="mt-3">
              <Notice>{error}</Notice>
            </div>
          )}
        </>
      )}
      <div className="mt-4 space-y-3">
        <SearchBox value={q} onChange={(v) => set("q", v)} label={t("slips.searchDonations")} />
        <Check checked={noBook} onChange={(on) => set("book", on ? "none" : null)} label={t("slips.onlyNoBook")} />
      </div>
    </>
  );

  return (
    <Shell title={t("slips.monthTitle")} back={BACK} side={side}>
      {summary.isLoading || slips.isLoading ? (
        <Loading />
      ) : !search && !noBook && !sums?.rows ? (
        <Empty>{t("slips.noDonations")}</Empty>
      ) : (
        <>
          {search ? (
            <p className="text-ink-soft" role="status">{t("slips.searchAllMonths")}</p>
          ) : (
            sums &&
            !noBook && (
              <div className="-mt-5">
                <Totals title={t("slips.byMode")} rows={biggest(sums.byMode.map((r) => [modeName({ mode: r.key }), r.paise]))} />
                <Totals title={t("slips.byPurpose")} rows={biggest(sums.byPurpose.map((r) => [names.purpose({ purposeId: r.key }), r.paise]))} />
                {scope === "all" && <Totals title={t("slips.byPerson")} rows={biggest(sums.byPerson.map((r) => [names.person(r.key), r.paise]))} />}
              </div>
            )
          )}
          {slips.items.length === 0 ? (
            <div className="mt-4">
              <Empty>{t(search ? "common.noMatch" : "slips.noDonations")}</Empty>
            </div>
          ) : (
            <>
              <div className="mt-5">
              <TableList
                view={slips}
                label={t("slips.monthTitle")}
                testId="donation-list"
                stale={slips.isStale}
                rowKey={(d) => d.id}
                href={(d) => `/slips/d/${d.id}`}
                dim={(d) => d.status === "cancelled"}
                card={(d) => (
                  <li key={d.id}>
                    <Link
                      to={`/slips/d/${d.id}`}
                      className={`flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-card px-4 py-2.5 ${d.status === "cancelled" ? "opacity-60" : ""}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={`text-2xl font-bold tabular-nums ${d.status === "cancelled" ? "line-through" : ""}`}>
                            {formatRupees(d.amountPaise)}
                          </span>
                          <span className="shrink-0 rounded-full bg-line px-3 py-0.5 text-sm font-semibold">
                            {d.status === "cancelled" ? t("slips.cancelled") : modeName(d)}
                          </span>
                        </span>
                        <span className="block text-lg font-semibold leading-tight">
                          {d.donorName ?? (d.amountPaise ? t("slips.unnamed") : t("slips.spoiledDone"))}
                          {d.village && `, ${d.village}`}
                        </span>
                        <span className="block text-sm leading-snug text-ink-soft">
                          {d.bookId ? `${t("slips.book", { no: bookNo(d) })}, ${t("slips.slipNo", { no: d.slipNo })}` : t("slips.noBook")}
                          , {dayText(d.date)}
                          {scope === "all" && `, ${names.person(d.collectedBy)}`}
                          {d.attachmentIds.length > 0 && <Paperclip className="ml-1.5 inline size-4" aria-label={t("slips.photo")} />}
                        </span>
                      </span>
                      <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
                    </Link>
                  </li>
                )}
              />
              </div>
            </>
          )}
        </>
      )}
    </Shell>
  );
}

// ---- Cash: who holds how much, handing it over, and confirming it arrived

const handoverBadge: Record<Handover["status"], string> = {
  open: "bg-saffron text-ink",
  confirmed: "bg-ok text-white",
  rejected: "bg-bad text-white",
};

function HandoverCard({ h, showPerson }: { h: Handover; showPerson: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const names = useNames();
  const dayText = useDayText();
  const me = useMe();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const own = h.personId === me.data?.personId;

  const act = async (path: string, body: unknown, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/cash/handovers/${h.id}/${path}`, body);
      await qc.invalidateQueries({ queryKey: ["slips"] });
      toast(done);
      setAsking(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={`rounded-2xl border border-line bg-card px-4 py-3 ${h.status === "rejected" ? "opacity-60" : ""}`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className={`text-2xl font-bold tabular-nums ${h.status === "rejected" ? "line-through" : ""}`}>
          {formatRupees(h.amountPaise)}
        </span>
        <span className={`shrink-0 whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-semibold ${handoverBadge[h.status]}`}>
          {t(`slips.hStatus.${h.status}`)}
        </span>
      </div>
      {showPerson && <p className="text-lg font-semibold leading-tight">{names.person(h.personId)}</p>}
      <p className="text-sm leading-snug text-ink-soft">
        {t(`slips.to.${h.to}`)}, {dayText(h.date)}
        {h.note && `, ${h.note}`}
        {h.status === "rejected" && h.rejectReason && `. ${t("common.reason")}: ${h.rejectReason}`}
        {h.status === "confirmed" && h.decidedByPersonId && `. ${t("slips.confirmed")}: ${names.person(h.decidedByPersonId)}`}
      </p>
      {h.attachmentIds.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {h.attachmentIds.map((fileId) => (
            <li key={fileId}>
              <PhotoThumb id={fileId} group={h.attachmentIds} />
            </li>
          ))}
        </ul>
      )}
      {h.status === "open" && (h.canDecide || own) && (
        <div className="mt-3 space-y-2">
          {error && <Notice>{error}</Notice>}
          {!asking && h.canDecide && (
            <Button variant="ok" disabled={busy} onClick={() => act("confirm", {}, t("slips.confirmed"))}>
              {t("slips.confirm")}
            </Button>
          )}
          {!asking && (
            <Button variant="danger" onClick={() => setAsking(true)}>
              {t(own ? "slips.takeBack" : "slips.notReceived")}
            </Button>
          )}
          {asking && (
            <>
              <Field label={t(own ? "slips.cancelWhy" : "slips.notReceivedWhy")}>
                <TextInput autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
              </Field>
              <Button
                variant="bad"
                disabled={busy}
                onClick={() =>
                  reason.trim()
                    ? act("reject", { reason }, t(own ? "slips.takenBack" : "slips.notReceivedDone"))
                    : setError(t("errors.reason_required"))
                }
              >
                {t(own ? "slips.takeBack" : "slips.notReceived")}
              </Button>
              <Button variant="plain" onClick={() => setAsking(false)}>
                {t("common.keep")}
              </Button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

export function CashPage() {
  const { t } = useTranslation();
  const me = useMe();
  const cash = useCash();
  const names = useNames();
  const canFill = useCan("slips.fill");
  const viewsAll = useCan("slips.view_all");
  const manages = useCan("slips.manage");
  const confirms = useCan("cash.confirm");
  const seesAll = viewsAll || manages || confirms;

  const myId = me.data?.personId;
  const rows = cash.data?.rows ?? [];
  const mine = rows.find((r) => r.personId === myId);
  const holding = cashWith(mine);
  const canGive = cashFree(mine);
  // My own cash at the side, for those who collect it.
  const side0 = !cash.isLoading && canFill && (mine || !seesAll);
  const holders = rows
    .map((r) => ({ ...r, holding: cashWith(r) }))
    .filter((r) => r.holding !== 0 || r.waitingPaise > 0)
    .sort((a, b) => b.holding - a.holding);
  const allHolding = holders.reduce((s, r) => s + r.holding, 0);
  const allWaiting = holders.reduce((s, r) => s + r.waitingPaise, 0);
  const [q, setQ] = useParamState("q");
  const found = holders.filter((r) => matches(q, names.person(r.personId)));
  const dayText = useDayText();
  type Holder = (typeof holders)[number];
  const holderColumns: Column<Holder>[] = [
    { key: "name", label: t("table.col.member"), sort: "text", value: (r) => names.person(r.personId), cell: (r) => names.person(r.personId) },
    {
      key: "waiting",
      label: t("table.col.waiting"),
      sort: "amount",
      end: true,
      value: (r) => r.waitingPaise,
      cell: (r) => (r.waitingPaise > 0 ? formatRupees(r.waitingPaise) : "—"),
    },
    { key: "holding", label: t("table.col.holding"), sort: "amount", end: true, value: (r) => r.holding, cell: (r) => <span className="font-bold">{formatRupees(r.holding)}</span> },
  ];
  const holderView = useTable(found, { columns: holderColumns, sort: { key: "holding", dir: "desc" }, resetKey: q, side: !!side0 });
  const handovers = cash.data?.handovers ?? [];
  const waiting = handovers.filter((h) => h.status === "open");
  const handoverColumns: Column<Handover>[] = [
    { key: "date", label: t("table.col.date"), sort: "date", cell: (h) => dayText(h.date), className: "w-28" },
    ...(seesAll ? [{ key: "who", label: t("table.col.member"), cell: (h: Handover) => names.person(h.personId) }] : []),
    {
      key: "to",
      label: t("table.col.to"),
      cell: (h) => (
        <>
          <span className="block">{t(`slips.to.${h.to}`)}</span>
          {h.note && <span className="block text-sm text-ink-soft">{h.note}</span>}
          {h.status === "rejected" && h.rejectReason && (
            <span className="block text-sm text-bad">
              {t("common.reason")}: {h.rejectReason}
            </span>
          )}
          {h.status === "confirmed" && h.decidedByPersonId && (
            <span className="block text-sm text-ink-soft">
              {t("slips.confirmed")}: {names.person(h.decidedByPersonId)}
            </span>
          )}
          {h.attachmentIds.length > 0 && (
            <span className="mt-2 flex flex-wrap gap-2">
              {h.attachmentIds.map((fileId) => (
                <PhotoThumb key={fileId} id={fileId} />
              ))}
            </span>
          )}
        </>
      ),
    },
    {
      key: "status",
      label: t("table.col.status"),
      cell: (h) => <span className={`whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-semibold ${handoverBadge[h.status]}`}>{t(`slips.hStatus.${h.status}`)}</span>,
    },
    {
      key: "amount",
      label: t("table.col.amount"),
      sort: "amount",
      end: true,
      cell: (h) => <span className={`font-bold ${h.status === "rejected" ? "line-through" : ""}`}>{formatRupees(h.amountPaise)}</span>,
    },
  ];
  // Handovers already settled grow every week, so older ones come a page at a time.
  const rest = useServerTable<Handover>(["slips", "handovers"], "/cash/handovers?", {
    columns: handoverColumns,
    sort: { key: "date", dir: "desc" },
    name: "h",
    side: !!side0,
  });

  const side = side0 && (
            <>
              <div className="rounded-3xl bg-m-slips px-5 py-4 text-white">
                <p className="text-lg opacity-90">{t("slips.myCash")}</p>
                <p className="text-5xl font-bold leading-tight tabular-nums">{formatRupees(holding)}</p>
                {!!mine?.waitingPaise && (
                  <p className="opacity-90">{t("slips.waiting", { amount: formatRupees(mine.waitingPaise) })}</p>
                )}
              </div>
              {canGive > 0 && (
                <Link to="/slips/cash/give" className={`${bigLinkClass} mt-3`}>
                  <Banknote className="size-7" aria-hidden />
                  {t("slips.giveCash")}
                </Link>
              )}
            </>
  );

  return (
    <Shell title={t("slips.cashTitle")} back={BACK} side={side}>
      {cash.isLoading ? (
        <Loading />
      ) : (
        <>
          {waiting.length > 0 && (
            <>
              <SectionTitle>{t("slips.waitingList")}</SectionTitle>
              <ul className="space-y-3">
                {waiting.map((h) => (
                  <HandoverCard key={h.id} h={h} showPerson={seesAll} />
                ))}
              </ul>
            </>
          )}

          {seesAll && (
            <>
              <SectionTitle>{t("slips.cashAll")}</SectionTitle>
              {holders.length > 10 && (
                <div className="mb-3">
                  <SearchBox value={q} onChange={setQ} label={t("slips.searchPeople")} />
                </div>
              )}
              {holders.length === 0 ? (
                <Empty>{t("slips.nobodyHolds")}</Empty>
              ) : (
                <TableList
                  view={holderView}
                  label={t("slips.cashAll")}
                  listClass="overflow-hidden rounded-2xl border border-line bg-card"
                  testId="cash-list"
                  rowKey={(r) => r.personId}
                  href={(r) => `/people/${r.personId}`}
                  summary={
                    holderView.wide && (
                      <span className="text-lg text-ink" data-testid="cash-total-wide">
                        <span className="font-bold">{t("slips.cashTotal")}: </span>
                        <span className="font-bold tabular-nums">{formatRupees(allHolding)}</span>
                        {allWaiting > 0 && <span className="text-ink-soft">, {t("slips.waiting", { amount: formatRupees(allWaiting) })}</span>}
                      </span>
                    )
                  }
                  head={
                    <>
                      <li className="bg-m-slips/10 px-4 py-3" data-testid="cash-total">
                        <div className="flex items-baseline justify-between gap-3 text-lg">
                          <span className="font-bold">{t("slips.cashTotal")}</span>
                          <span className="text-2xl font-bold tabular-nums">{formatRupees(allHolding)}</span>
                        </div>
                        {allWaiting > 0 && (
                          <p className="text-sm text-ink-soft">{t("slips.waiting", { amount: formatRupees(allWaiting) })}</p>
                        )}
                      </li>
                      {found.length === 0 && (
                        <li className="border-t border-line px-4 py-3 text-ink-soft">{t("common.noMatch")}</li>
                      )}
                    </>
                  }
                  card={(r) => (
                      <li key={r.personId} className="border-t border-line px-4 py-3">
                        <div className="flex items-baseline justify-between gap-3 text-lg">
                          <Link to={`/people/${r.personId}`} className="font-semibold">
                            {names.person(r.personId)}
                          </Link>
                          <span className="text-xl font-bold tabular-nums">{formatRupees(r.holding)}</span>
                        </div>
                        {r.waitingPaise > 0 && (
                          <p className="text-sm text-ink-soft">{t("slips.waiting", { amount: formatRupees(r.waitingPaise) })}</p>
                        )}
                      </li>
                  )}
                />
              )}
            </>
          )}

          {rest.items.length > 0 && (
            <>
              <SectionTitle>{t("slips.recent")}</SectionTitle>
              <TableList
                view={rest}
                label={t("slips.recent")}
                listClass="space-y-3"
                rowKey={(h) => h.id}
                dim={(h) => h.status === "rejected"}
                card={(h) => <HandoverCard key={h.id} h={h} showPerson={seesAll} />}
              />
            </>
          )}
        </>
      )}
    </Shell>
  );
}

export function HandoverForm() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const me = useMe();
  const cash = useCash();
  const canGive = cashFree(cash.data?.rows.find((r) => r.personId === me.data?.personId));
  const [amount, setAmount] = useState("");
  const [to, setTo] = useState<(typeof HANDOVER_TO)[number]>("treasurer");
  const [date, setDate] = useState(todayIST());
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (cash.isLoading) return <Shell title={t("slips.giveCash")} back="/slips/cash"><Loading /></Shell>;
  if (canGive <= 0) return <Shell title={t("slips.giveCash")} back="/slips/cash"><Empty>{t("slips.nothingToGive")}</Empty></Shell>;

  return (
    <Shell title={t("slips.giveCash")} back="/slips/cash">
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const amountPaise = rupeesToPaise(amount);
          if (!amountPaise) return setError(t("errors.amount_required"));
          setBusy(true);
          setError(null);
          try {
            await api.post("/cash/handovers", { date, amountPaise, to, note: note.trim() || null, attachmentIds: photos });
            await qc.invalidateQueries({ queryKey: ["slips"] });
            toast(t("slips.handoverSaved"));
            navigate("/slips/cash", { replace: true });
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label={t("slips.handoverAmount")}>
          <span className="flex items-center gap-2">
            <span className="text-4xl font-bold text-ink-soft">₹</span>
            <input
              autoFocus
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(amountTyped(e.target.value))}
              className="block min-h-16 w-full min-w-0 rounded-2xl border-2 border-line bg-card px-4 text-4xl font-bold tabular-nums text-ink focus:border-brand focus:outline-none"
            />
          </span>
        </Field>
        <Button variant="plain" onClick={() => setAmount(String(canGive / 100))}>
          {t("slips.handoverAll", { amount: formatRupees(canGive) })}
        </Button>
        <div>
          <p className="mb-1.5 font-semibold">{t("slips.handoverTo")}</p>
          <Choices value={to} onChange={setTo} options={HANDOVER_TO.map((x) => ({ value: x, label: t(`slips.to.${x}`) }))} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("slips.date")}</p>
          <DayChoice value={date} onChange={setDate} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("slips.handoverPhoto")}</p>
          <PhotoPicker ids={photos} onChange={setPhotos} onBusy={setUploading} />
        </div>
        <Field label={t("slips.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy || uploading}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}
