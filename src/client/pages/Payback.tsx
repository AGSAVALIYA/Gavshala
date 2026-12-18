import { useQueryClient } from "@tanstack/react-query";
import { Check as CheckIcon, Paperclip } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { todayIST } from "../../shared/dates";
import { formatRupees } from "../../shared/money";
import { REFUND_MODES } from "../../shared/schemas";
import type { PaybackRow, Reimbursement } from "../../shared/types";
import { PhotoPicker, PhotoRow } from "../components/Photos";
import { type Column, TableList, useParamState, useServerTable, useTable } from "../components/DataView";
import { Shell } from "../components/Shell";
import {
  Avatar,
  Button,
  Check,
  Choices,
  DayChoice,
  Empty,
  Field,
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
import { fullName, useCan, useDayText, useErrorText, useItems, useLabel, useMe, usePayback, usePaybackOf, usePeople } from "../lib/data";

type RefundMode = (typeof REFUND_MODES)[number];

function usePersonName() {
  const people = usePeople();
  return (id: string | null) => {
    const p = people.data?.find((x) => x.id === id);
    return p ? fullName(p.name, p.honorific) : "—";
  };
}

/** Undoing a pay-back made by mistake: a button, then the reason. Nothing for those who may not, or for one's own. */
function CancelGiven({ r }: { r: Reimbursement }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const canRefund = useCan("expenses.refund");
  const me = useMe();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cancel = async () => {
    if (!reason.trim()) return setError(t("errors.reason_required"));
    setBusy(true);
    setError(null);
    try {
      await api.post(`/payback/${r.id}/cancel`, { reason });
      await qc.invalidateQueries({ queryKey: ["expenses"] });
      toast(t("payback.cancelled"));
      setAsking(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  // Nobody undoes money given to themselves: it would be owed to them again.
  if (!canRefund || r.status === "cancelled" || r.personId === me.data?.personId) return null;
  if (!asking) {
    return (
      <div className="mt-3">
        <Button variant="danger" onClick={() => setAsking(true)}>
          {t("payback.cancel")}
        </Button>
      </div>
    );
  }
  return (
    <div className="mt-3 space-y-3 rounded-2xl border-2 border-bad p-3">
      <p>{t("payback.cancelHelp")}</p>
      <Field label={t("payback.cancelWhy")}>
        <TextInput autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
      </Field>
      {error && <Notice>{error}</Notice>}
      <Button variant="bad" disabled={busy} onClick={() => void cancel()}>
        {t("payback.cancelConfirm")}
      </Button>
      <Button variant="plain" onClick={() => setAsking(false)}>
        {t("common.keep")}
      </Button>
    </div>
  );
}

function GivenBadge({ r }: { r: Reimbursement }) {
  const { t } = useTranslation();
  const cancelled = r.status === "cancelled";
  return (
    <span className={`shrink-0 whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-semibold text-white ${cancelled ? "bg-bad" : "bg-ok"}`}>
      {t(cancelled ? "payback.statusCancelled" : "payback.statusGiven")}
    </span>
  );
}

/** How it was given, and for how many expenses; a cancelled one covers none, as its expenses are owed again. */
function useGivenHow() {
  const { t } = useTranslation();
  return (r: Reimbursement) =>
    `${t(`payback.modes.${r.mode}`)}${r.status === "cancelled" ? "" : `, ${t("payback.expenseCount", { count: r.expenseIds.length })}`}`;
}

/** One pay-back that was made: when, how much, how, the proof, and a way to undo a mistake. */
function GivenCard({ r, showPerson }: { r: Reimbursement; showPerson: boolean }) {
  const { t } = useTranslation();
  const dayText = useDayText();
  const personName = usePersonName();
  const how = useGivenHow();
  const cancelled = r.status === "cancelled";

  return (
    <li className={`rounded-2xl border border-line bg-card p-4 ${cancelled ? "opacity-70" : ""}`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className={`text-2xl font-bold tabular-nums ${cancelled ? "line-through" : ""}`}>{formatRupees(r.amountPaise)}</span>
        <GivenBadge r={r} />
      </div>
      {showPerson && <p className="text-lg font-semibold leading-tight">{personName(r.personId)}</p>}
      <p className="text-sm leading-snug text-ink-soft">
        {dayText(r.date, true)}, {how(r)}
        {r.attachmentIds.length > 0 && <Paperclip className="ml-1.5 inline size-4" aria-label={t("payback.proof")} />}
      </p>
      <p className="text-sm text-ink-soft">
        {t("payback.givenBy")}: {personName(r.paidByPersonId)}
      </p>
      {r.note && <p className="mt-1">{r.note}</p>}
      {cancelled && r.cancelReason && (
        <p className="mt-1 text-bad">
          {t("common.reason")}: {r.cancelReason}
        </p>
      )}
      {r.attachmentIds.length > 0 && (
        <div className="mt-3">
          <PhotoRow ids={r.attachmentIds} name={t("payback.proof")} />
        </div>
      )}
      <CancelGiven r={r} />
    </li>
  );
}

/** Pay-backs made, newest first, a page at a time: everyone's, or one member's. Nothing when there are none. */
function GivenList({ personId, title, side }: { personId?: string; title: string; side: boolean }) {
  const { t } = useTranslation();
  const dayText = useDayText();
  const personName = usePersonName();
  const how = useGivenHow();
  const columns: Column<Reimbursement>[] = [
    { key: "date", label: t("table.col.date"), sort: "date", cell: (r) => dayText(r.date, true), className: "w-32" },
    ...(personId ? [] : [{ key: "who", label: t("table.col.member"), cell: (r: Reimbursement) => personName(r.personId) }]),
    {
      key: "how",
      label: t("table.col.how"),
      cell: (r) => (
        <>
          <span className="block">{how(r)}</span>
          <span className="block text-sm text-ink-soft">
            {t("payback.givenBy")}: {personName(r.paidByPersonId)}
          </span>
          {r.note && <span className="block text-sm">{r.note}</span>}
          {r.status === "cancelled" && r.cancelReason && (
            <span className="block text-sm text-bad">
              {t("common.reason")}: {r.cancelReason}
            </span>
          )}
          {r.attachmentIds.length > 0 && (
            <span className="mt-2 block">
              <PhotoRow ids={r.attachmentIds} name={t("payback.proof")} />
            </span>
          )}
          <CancelGiven r={r} />
        </>
      ),
    },
    { key: "status", label: t("table.col.status"), cell: (r) => <GivenBadge r={r} /> },
    {
      key: "amount",
      label: t("table.col.amount"),
      sort: "amount",
      end: true,
      cell: (r) => <span className={`font-bold ${r.status === "cancelled" ? "line-through" : ""}`}>{formatRupees(r.amountPaise)}</span>,
    },
  ];
  const given = useServerTable<Reimbursement>(
    ["expenses", "payback", "given", personId ?? "all"],
    `/payback/given?${personId ? `personId=${personId}` : ""}`,
    { columns, sort: { key: "date", dir: "desc" }, name: "g", side },
  );
  if (given.items.length === 0) return null;
  return (
    <>
      <SectionTitle>{title}</SectionTitle>
      <TableList
        view={given}
        label={title}
        testId="given-list"
        rowKey={(r) => r.id}
        dim={(r) => r.status === "cancelled"}
        card={(r) => <GivenCard key={r.id} r={r} showPerson={!personId} />}
      />
    </>
  );
}

// ---- Who is owed money, and what was given back

export function PaybackHome() {
  const { t } = useTranslation();
  const payback = usePayback();
  const personName = usePersonName();
  const [q, setQ] = useParamState("q");
  const rows = payback.data?.rows ?? [];
  const found = rows.filter((r) => matches(q, personName(r.personId)));
  const columns: Column<PaybackRow>[] = [
    { key: "name", label: t("table.col.member"), sort: "text", value: (r) => personName(r.personId), cell: (r) => personName(r.personId) },
    { key: "count", label: t("table.col.expenses"), sort: "count", value: (r) => r.readyCount, end: true, cell: (r) => r.readyCount },
    {
      key: "waiting",
      label: t("payback.waiting"),
      sort: "amount",
      end: true,
      value: (r) => r.waitingPaise,
      cell: (r) => (r.waitingPaise > 0 ? formatRupees(r.waitingPaise) : "—"),
    },
    {
      key: "ready",
      label: t("table.col.toGive"),
      sort: "amount",
      end: true,
      value: (r) => r.readyPaise,
      cell: (r) => <span className="font-bold">{formatRupees(r.readyPaise)}</span>,
    },
  ];
  const view = useTable(found, { columns, sort: { key: "ready", dir: "desc" }, resetKey: q });
  const total = rows.reduce((s, r) => s + r.readyPaise, 0);
  const waiting = rows.reduce((s, r) => s + r.waitingPaise, 0);

  const side = !payback.isLoading && (
    <>
      <div className="rounded-3xl bg-m-expense px-5 py-4 text-white">
        <p className="text-lg opacity-90">{t("payback.toGive")}</p>
        <p className="text-5xl font-bold leading-tight tabular-nums">{formatRupees(total)}</p>
        {waiting > 0 && (
          <p className="opacity-90">
            {t("payback.waiting")}: {formatRupees(waiting)}
          </p>
        )}
      </div>
      <p className="mt-3 text-ink-soft">{t("payback.help")}</p>
    </>
  );

  return (
    <Shell title={t("payback.title")} back="/expenses" side={side}>
      {payback.isLoading ? (
        <Loading />
      ) : (
        <>
          {rows.length > 10 && (
            <div className="mb-3">
              <SearchBox value={q} onChange={setQ} label={t("payback.search")} />
            </div>
          )}
          {rows.length === 0 ? (
            <Empty>{t("payback.none")}</Empty>
          ) : found.length === 0 ? (
            <Empty>{t("common.noMatch")}</Empty>
          ) : (
            <TableList
              view={view}
              label={t("payback.title")}
              rowKey={(r) => r.personId}
              href={(r) => `/expenses/payback/${r.personId}`}
              card={(r) => (
                <li key={r.personId}>
                  <RowLink
                    to={`/expenses/payback/${r.personId}`}
                    lead={<Avatar name={personName(r.personId)} id={r.personId} />}
                    title={
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0">{personName(r.personId)}</span>
                        <span className="shrink-0 text-xl font-bold tabular-nums">{formatRupees(r.readyPaise)}</span>
                      </span>
                    }
                    sub={
                      <>
                        {r.readyCount > 0 && t("payback.expenseCount", { count: r.readyCount })}
                        {r.readyCount > 0 && r.waitingPaise > 0 && ", "}
                        {r.waitingPaise > 0 && `${t("payback.waiting")}: ${formatRupees(r.waitingPaise)}`}
                      </>
                    }
                  />
                </li>
              )}
            />
          )}

          <GivenList title={t("payback.given")} side={true} />
        </>
      )}
    </Shell>
  );
}

// ---- One member: what is owed to them, giving it back, and what was given before

export function PaybackPerson() {
  const { personId = "" } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const dayText = useDayText();
  const label = useLabel();
  const me = useMe();
  const personName = usePersonName();
  const categories = useItems("expense_category");
  const canRefund = useCan("expenses.refund");
  const owed = usePaybackOf(personId);

  const [skipped, setSkipped] = useState<string[]>([]);
  const [mode, setMode] = useState<RefundMode | null>(null);
  const [date, setDate] = useState(todayIST());
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isMe = personId === me.data?.personId;
  const ready = (owed.data ?? []).filter((e) => e.status === "checked");
  const waiting = (owed.data ?? []).filter((e) => e.status === "open");
  const chosen = ready.filter((e) => !skipped.includes(e.id));
  const total = chosen.reduce((s, e) => s + e.amountPaise, 0);
  const canGive = canRefund && !isMe;
  const kind = (id: string) => label(categories.find((c) => c.id === id));

  const give = async () => {
    if (!chosen.length) return setError(t("errors.expense_required"));
    if (!mode) return setError(t("errors.pay_mode_required"));
    setBusy(true);
    setError(null);
    try {
      await api.post("/payback", {
        personId,
        expenseIds: chosen.map((e) => e.id),
        date,
        mode,
        note: note.trim() || null,
        attachmentIds: photos,
      });
      await qc.invalidateQueries({ queryKey: ["expenses"] });
      toast(t("payback.saved"));
      setPhotos([]);
      setNote("");
      setMode(null);
      setSkipped([]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={isMe ? t("payback.mine") : personName(personId)} back={canRefund ? "/expenses/payback" : "/expenses"}>
      {owed.isLoading ? (
        <Loading />
      ) : owed.isError ? (
        <Empty>{errorText(owed.error)}</Empty>
      ) : (
        <>
          <div className="rounded-3xl bg-m-expense px-5 py-4 text-white">
            <p className="text-lg opacity-90">{t(isMe ? "payback.mineTotal" : "payback.toGive")}</p>
            <p className="text-5xl font-bold leading-tight tabular-nums">
              {formatRupees(ready.reduce((s, e) => s + e.amountPaise, 0))}
            </p>
            {waiting.length > 0 && (
              <p className="opacity-90">
                {t("payback.waiting")}: {formatRupees(waiting.reduce((s, e) => s + e.amountPaise, 0))}
              </p>
            )}
          </div>

          {ready.length === 0 && waiting.length === 0 && (
            <div className="mt-4">
              <Empty>{t(isMe ? "payback.mineNone" : "payback.personNone")}</Empty>
            </div>
          )}

          {ready.length > 0 && (
            <>
              <SectionTitle>{t(canGive ? "payback.choose" : "payback.readyList")}</SectionTitle>
              <ul className="space-y-2">
                {ready.map((e) => {
                  const text = `${formatRupees(e.amountPaise)}, ${kind(e.categoryId)}`;
                  const sub = `${dayText(e.date)}${e.vendor ? `, ${e.vendor}` : ""}`;
                  return (
                    <li key={e.id}>
                      {canGive ? (
                        <Check
                          checked={!skipped.includes(e.id)}
                          onChange={(on) => setSkipped(on ? skipped.filter((x) => x !== e.id) : [...skipped, e.id])}
                          label={text}
                          help={sub}
                        />
                      ) : (
                        <RowLink to={`/expenses/${e.id}`} title={text} sub={sub} />
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {canRefund && isMe && ready.length > 0 && (
            <div className="mt-4">
              <Notice tone="info">{t("payback.notSelf")}</Notice>
            </div>
          )}

          {canGive && ready.length > 0 && (
            <div className="mt-5 space-y-5">
              <div>
                <p className="mb-1.5 font-semibold">{t("payback.mode")}</p>
                <Choices<RefundMode | null>
                  value={mode}
                  onChange={setMode}
                  options={REFUND_MODES.map((m) => ({ value: m, label: t(`payback.modes.${m}`) }))}
                />
              </div>
              <div>
                <p className="mb-1.5 font-semibold">{t("payback.date")}</p>
                <DayChoice value={date} onChange={setDate} />
              </div>
              <div>
                <p className="mb-1.5 font-semibold">{t("payback.photo")}</p>
                <PhotoPicker
                  ids={photos}
                  onChange={setPhotos}
                  onBusy={setUploading}
                  max={4}
                  label={t("payback.addPhoto")}
                  name={t("payback.proof")}
                />
              </div>
              <Field label={t("expenses.note")}>
                <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
              </Field>
              {error && <Notice>{error}</Notice>}
              <Button
                variant="ok"
                disabled={busy || uploading || total === 0}
                icon={<CheckIcon className="size-6 shrink-0" aria-hidden />}
                onClick={() => void give()}
              >
                {t("payback.give", { amount: formatRupees(total) })}
              </Button>
            </div>
          )}

          {waiting.length > 0 && (
            <>
              <SectionTitle>{t("payback.waitingList")}</SectionTitle>
              <p className="mb-2 text-ink-soft">{t("payback.waitingHelp")}</p>
              <ul className="space-y-2">
                {waiting.map((e) => (
                  <li key={e.id}>
                    <RowLink
                      to={`/expenses/${e.id}`}
                      title={`${formatRupees(e.amountPaise)}, ${kind(e.categoryId)}`}
                      sub={`${dayText(e.date)}${e.vendor ? `, ${e.vendor}` : ""}`}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}

          <GivenList personId={personId} title={t(isMe ? "payback.received" : "payback.given")} side={false} />
        </>
      )}
    </Shell>
  );
}
