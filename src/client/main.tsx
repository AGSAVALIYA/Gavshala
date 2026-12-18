import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Component, lazy, StrictMode, Suspense, useEffect, useRef, type ComponentType, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { useTranslation } from "react-i18next";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigationType } from "react-router";
import { Shell } from "./components/Shell";
import { Button, Loading, Notice, ToastProvider } from "./components/ui";
import { langReady, setLang } from "./i18n";
import { ApiError, onLoggedOut } from "./lib/api";
import { useErrorText, useMe } from "./lib/data";
import { ChangePin } from "./pages/ChangePin";
import { Home } from "./pages/Home";
import { Login } from "./pages/Login";
import { Setup } from "./pages/Setup";
import "./styles.css";

// Every part of the app is its own file that the phone fetches the first time that part is opened, so the app
// itself starts quickly even on a slow connection. The login and home screens come with the app.
// (A page may take any props, hence `any`.)
function lazyPage<K extends string, M extends Record<K, ComponentType<any>>>(load: () => Promise<M>, name: K) {
  return lazy(() => load().then((m) => ({ default: m[name] })));
}
const parts = {
  Cattle: () => import("./pages/Cattle"),
  Aid: () => import("./pages/Aid"),
  Duties: () => import("./pages/Duties"),
  OrgChart: () => import("./pages/OrgChart"),
  Events: () => import("./pages/Events"),
  Money: () => import("./pages/Money"),
  Statement: () => import("./pages/Statement"),
  Pay: () => import("./pages/Pay"),
  Things: () => import("./pages/Things"),
  Slips: () => import("./pages/Slips"),
  Expenses: () => import("./pages/Expenses"),
  Payback: () => import("./pages/Payback"),
  Land: () => import("./pages/Land"),
  LandBoundary: () => import("./pages/LandBoundary"),
  Me: () => import("./pages/Me"),
  People: () => import("./pages/People"),
  Settings: () => import("./pages/Settings"),
  Teams: () => import("./pages/Teams"),
};
const CattleAdd = lazyPage(parts.Cattle, "CattleAdd");
const CattleEntries = lazyPage(parts.Cattle, "CattleEntries");
const CattleEntryView = lazyPage(parts.Cattle, "CattleEntryView");
const CattleHome = lazyPage(parts.Cattle, "CattleHome");
const CattleMove = lazyPage(parts.Cattle, "CattleMove");
const CattleReport = lazyPage(parts.Cattle, "CattleReport");
const AidHome = lazyPage(parts.Aid, "AidHome");
const AidNew = lazyPage(parts.Aid, "AidNew");
const AidView = lazyPage(parts.Aid, "AidView");
const DutyForm = lazyPage(parts.Duties, "DutyForm");
const DutyList = lazyPage(parts.Duties, "DutyList");
const OrgChart = lazyPage(parts.OrgChart, "OrgChart");
const EventAccountPage = lazyPage(parts.Events, "EventAccountPage");
const EventForm = lazyPage(parts.Events, "EventForm");
const EventList = lazyPage(parts.Events, "EventList");
const EventView = lazyPage(parts.Events, "EventView");
const PledgeForm = lazyPage(parts.Events, "PledgeForm");
const PledgeList = lazyPage(parts.Events, "PledgeList");
const AccountForm = lazyPage(parts.Money, "AccountForm");
const AccountView = lazyPage(parts.Money, "AccountView");
const DepositForm = lazyPage(parts.Money, "DepositForm");
const DepositView = lazyPage(parts.Money, "DepositView");
const MoneyHome = lazyPage(parts.Money, "MoneyHome");
const StatementImport = lazyPage(parts.Statement, "StatementImport");
const TxnList = lazyPage(parts.Statement, "TxnList");
const PayGiveForm = lazyPage(parts.Pay, "PayGiveForm");
const PayHome = lazyPage(parts.Pay, "PayHome");
const PaySetForm = lazyPage(parts.Pay, "PaySetForm");
const PersonPay = lazyPage(parts.Pay, "PersonPay");
const ThingForm = lazyPage(parts.Things, "ThingForm");
const ThingList = lazyPage(parts.Things, "ThingList");
const BookForm = lazyPage(parts.Slips, "BookForm");
const BookList = lazyPage(parts.Slips, "BookList");
const BookView = lazyPage(parts.Slips, "BookView");
const CashPage = lazyPage(parts.Slips, "CashPage");
const DonationForm = lazyPage(parts.Slips, "DonationForm");
const DonationMonth = lazyPage(parts.Slips, "DonationMonth");
const DonationView = lazyPage(parts.Slips, "DonationView");
const HandoverForm = lazyPage(parts.Slips, "HandoverForm");
const SlipsHome = lazyPage(parts.Slips, "SlipsHome");
const ExpenseForm = lazyPage(parts.Expenses, "ExpenseForm");
const ExpenseReport = lazyPage(parts.Expenses, "ExpenseReport");
const ExpensesHome = lazyPage(parts.Expenses, "ExpensesHome");
const ExpenseView = lazyPage(parts.Expenses, "ExpenseView");
const PaybackHome = lazyPage(parts.Payback, "PaybackHome");
const PaybackPerson = lazyPage(parts.Payback, "PaybackPerson");
const LandHome = lazyPage(parts.Land, "LandHome");
const ParcelForm = lazyPage(parts.Land, "ParcelForm");
const ParcelView = lazyPage(parts.Land, "ParcelView");
const ParcelBoundary = lazyPage(parts.LandBoundary, "ParcelBoundary");
const MePage = lazyPage(parts.Me, "MePage");
const PeopleList = lazyPage(parts.People, "PeopleList");
const PersonForm = lazyPage(parts.People, "PersonForm");
const PersonView = lazyPage(parts.People, "PersonView");
const AidSettings = lazyPage(parts.Settings, "AidSettings");
const HistoryList = lazyPage(parts.Settings, "HistoryList");
const ListItemForm = lazyPage(parts.Settings, "ListItemForm");
const ListsPage = lazyPage(parts.Settings, "ListsPage");
const ListPage = lazyPage(parts.Settings, "ListPage");
const OldListAdd = lazyPage(parts.Settings, "OldListAdd");
const PlaceForm = lazyPage(parts.Settings, "PlaceForm");
const PlaceList = lazyPage(parts.Settings, "PlaceList");
const RoleForm = lazyPage(parts.Settings, "RoleForm");
const RoleList = lazyPage(parts.Settings, "RoleList");
const SettingsMenu = lazyPage(parts.Settings, "SettingsMenu");
const TeamForm = lazyPage(parts.Teams, "TeamForm");
const TeamList = lazyPage(parts.Teams, "TeamList");
const TeamView = lazyPage(parts.Teams, "TeamView");

/** Fetches the other parts in the background once the app is up, so they open at once (and without network) later. */
function fetchPartsLater() {
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  if (saveData) return;
  const all = () => Object.values(parts).forEach((load) => void load().catch(() => undefined));
  setTimeout(() => ("requestIdleCallback" in window ? window.requestIdleCallback(all) : all()), 4000);
}

/** While a part of the app is being fetched: the same red bar, and a calm "loading" below it. */
function PageLoading() {
  return (
    <Shell title="">
      <Loading />
    </Shell>
  );
}

/** A part that could not be fetched (no network on first use, or the app was updated meanwhile). */
class PartGuard extends Component<{ fallback: ReactNode; at: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  // Going to another screen tries again.
  componentDidUpdate(before: { at: string }) {
    if (before.at !== this.props.at && this.state.failed) this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function PartFailed() {
  const { t } = useTranslation();
  return (
    <Shell title={t("app.name")} back="/">
      <div className="space-y-4">
        <Notice>{t("common.pageFailed")}</Notice>
        <Button onClick={() => window.location.reload()}>{t("common.reload")}</Button>
      </div>
    </Shell>
  );
}

const queryClient = new QueryClient({
  // A refusal will not change by asking again, so only other failures (no network) are tried twice.
  defaultOptions: { queries: { staleTime: 15_000, retry: (count, e) => count < 1 && !(e instanceof ApiError && e.status < 500 && e.status > 0) } },
});

// When the session ends while the app is open, forget everything shown and go back to the login screen.
onLoggedOut(() => {
  if (!queryClient.getQueryData(["me"])) return;
  sessionStorage.setItem("gs_expired", "1");
  // "me" is set rather than cleared, so the screen that watches it switches to the login at once.
  queryClient.setQueryData(["me"], null);
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
});

/**
 * Every screen opens at its top, like turning to a new page. Going back opens the screen where it was
 * left, so after looking at one row of a long list the person is at that row again, not at the top.
 */
function ScrollToTop() {
  const { pathname, key } = useLocation();
  const how = useNavigationType();
  const last = useRef(pathname);
  // Where this screen is scrolled to, noted as it moves (by the time it is left, the next screen is already drawn).
  useEffect(() => {
    let frame = 0;
    const note = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        try {
          sessionStorage.setItem(`gs_scroll:${key}`, String(Math.round(window.scrollY)));
        } catch {
          // Private mode: going back opens at the top.
        }
      });
    };
    window.addEventListener("scroll", note, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", note);
    };
  }, [key]);
  useEffect(() => {
    const moved = last.current !== pathname;
    last.current = pathname;
    let saved = 0;
    try {
      saved = how === "POP" ? Number(sessionStorage.getItem(`gs_scroll:${key}`)) || 0 : 0;
    } catch {
      saved = 0;
    }
    if (!saved) {
      if (moved) window.scrollTo(0, 0);
      return;
    }
    // The list may still be growing to its old length; try for a moment until the page is long enough.
    let frame = 0;
    let tries = 0;
    const go = () => {
      window.scrollTo(0, saved);
      if (Math.abs(window.scrollY - saved) > 2 && ++tries < 40) frame = requestAnimationFrame(go);
    };
    go();
    return () => cancelAnimationFrame(frame);
  }, [pathname, key, how]);
  return null;
}

function App() {
  const { t } = useTranslation();
  const me = useMe();
  const errorText = useErrorText();
  const { pathname } = useLocation();
  const loggedIn = !!me.data;
  useEffect(() => {
    if (loggedIn) fetchPartsLater();
  }, [loggedIn]);

  // The language saved on the account follows the person to a new phone.
  useEffect(() => {
    if (me.data && !localStorage.getItem("gs_lang")) void setLang(me.data.lang);
  }, [me.data]);

  if (me.isLoading) return <Loading />;
  if (me.isError) {
    return (
      <div className="mx-auto max-w-sm space-y-4 p-6">
        <Notice>{errorText(me.error)}</Notice>
        <Button onClick={() => me.refetch()}>{t("common.retry")}</Button>
      </div>
    );
  }

  const user = me.data;
  if (!user) {
    return (
      <Routes>
        <Route path="/setup" element={<Setup />} />
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  if (user.mustChangePin) return <ChangePin forced />;

  return (
    <PartGuard at={pathname} fallback={<PartFailed />}>
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={<Home me={user} />} />
          <Route path="/me" element={<MePage me={user} />} />
          <Route path="/change-pin" element={<ChangePin />} />
          <Route path="/people" element={<PeopleList />} />
          <Route path="/people/new" element={<PersonForm />} />
          <Route path="/people/chart" element={<OrgChart />} />
          <Route path="/slips" element={<SlipsHome />} />
          <Route path="/slips/new" element={<DonationForm />} />
          <Route path="/slips/month" element={<DonationMonth />} />
          <Route path="/slips/d/:id" element={<DonationView />} />
          <Route path="/slips/d/:id/edit" element={<DonationForm />} />
          <Route path="/slips/books" element={<BookList />} />
          <Route path="/slips/books/new" element={<BookForm />} />
          <Route path="/slips/books/:id" element={<BookView />} />
          <Route path="/slips/books/:id/edit" element={<BookForm />} />
          <Route path="/slips/cash" element={<CashPage />} />
          <Route path="/slips/cash/give" element={<HandoverForm />} />
          <Route path="/events" element={<EventList />} />
          <Route path="/events/new" element={<EventForm />} />
          <Route path="/events/:id" element={<EventView />} />
          <Route path="/events/:id/edit" element={<EventForm />} />
          <Route path="/events/:id/account" element={<EventAccountPage />} />
          <Route path="/events/:id/pledges" element={<PledgeList />} />
          <Route path="/events/:id/pledges/new" element={<PledgeForm />} />
          <Route path="/events/:id/pledges/:pledgeId" element={<PledgeForm />} />
          <Route path="/money" element={<MoneyHome />} />
          <Route path="/money/accounts/new" element={<AccountForm />} />
          <Route path="/money/accounts/:id" element={<AccountView />} />
          <Route path="/money/accounts/:id/edit" element={<AccountForm />} />
          <Route path="/money/accounts/:id/txns" element={<TxnList />} />
          <Route path="/money/accounts/:id/import" element={<StatementImport />} />
          <Route path="/money/fd/new" element={<DepositForm />} />
          <Route path="/money/fd/:id" element={<DepositView />} />
          <Route path="/money/fd/:id/edit" element={<DepositForm />} />
          <Route path="/pay" element={<PayHome />} />
          <Route path="/pay/set" element={<PaySetForm />} />
          <Route path="/pay/:personId" element={<PersonPay myPersonId={user.personId} />} />
          <Route path="/pay/:personId/edit" element={<PaySetForm />} />
          <Route path="/pay/:personId/give" element={<PayGiveForm />} />
          <Route path="/things" element={<ThingList />} />
          <Route path="/things/new" element={<ThingForm />} />
          <Route path="/things/:id" element={<ThingForm />} />
          <Route path="/duties" element={<DutyList />} />
          <Route path="/duties/new" element={<DutyForm />} />
          <Route path="/duties/:id" element={<DutyForm />} />
          <Route path="/people/:id" element={<PersonView />} />
          <Route path="/people/:id/edit" element={<PersonForm />} />
          <Route path="/teams" element={<TeamList />} />
          <Route path="/teams/new" element={<TeamForm />} />
          <Route path="/teams/:id" element={<TeamView />} />
          <Route path="/teams/:id/edit" element={<TeamForm />} />
          <Route path="/cattle" element={<CattleHome />} />
          <Route path="/cattle/in" element={<CattleAdd key="in" direction="in" />} />
          <Route path="/cattle/out" element={<CattleAdd key="out" direction="out" />} />
          <Route path="/cattle/move" element={<CattleMove />} />
          <Route path="/cattle/entries" element={<CattleEntries />} />
          <Route path="/cattle/entries/:id" element={<CattleEntryView />} />
          <Route path="/cattle/report" element={<CattleReport />} />
          <Route path="/cattle/aid" element={<AidHome />} />
          <Route path="/cattle/aid/new" element={<AidNew />} />
          <Route path="/cattle/aid/:id" element={<AidView />} />
          <Route path="/land" element={<LandHome />} />
          <Route path="/land/new" element={<ParcelForm />} />
          <Route path="/land/:id" element={<ParcelView />} />
          <Route path="/land/:id/edit" element={<ParcelForm />} />
          <Route path="/land/:id/boundary" element={<ParcelBoundary />} />
          <Route path="/expenses" element={<ExpensesHome />} />
          <Route path="/expenses/new" element={<ExpenseForm />} />
          <Route path="/expenses/report" element={<ExpenseReport />} />
          <Route path="/expenses/payback" element={<PaybackHome />} />
          <Route path="/expenses/payback/:personId" element={<PaybackPerson />} />
          <Route path="/expenses/:id" element={<ExpenseView />} />
          <Route path="/expenses/:id/edit" element={<ExpenseForm />} />
          <Route path="/settings" element={<SettingsMenu />} />
          <Route path="/settings/lists" element={<ListsPage />} />
          <Route path="/settings/lists/new" element={<OldListAdd />} />
          <Route path="/settings/lists/:list" element={<ListPage />} />
          <Route path="/settings/lists/:list/:id" element={<ListItemForm />} />
          <Route path="/settings/aid" element={<AidSettings />} />
          <Route path="/settings/places" element={<PlaceList />} />
          <Route path="/settings/places/new" element={<PlaceForm />} />
          <Route path="/settings/places/:id" element={<PlaceForm />} />
          <Route path="/settings/roles" element={<RoleList />} />
          <Route path="/settings/roles/new" element={<RoleForm />} />
          <Route path="/settings/roles/:id" element={<RoleForm />} />
          <Route path="/history" element={<HistoryList />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </PartGuard>
  );
}

// The app's own files are kept on the phone so it opens fast. Not while developing: there the files change all the time.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => undefined));
}

// Waits only for the English words of someone who chose English; they come from the phone's own copy after the first time.
void langReady.then(() => createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter>
          <ScrollToTop />
          <App />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
));
