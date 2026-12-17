import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { useTranslation } from "react-i18next";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { Button, Loading, Notice, ToastProvider } from "./components/ui";
import { setLang } from "./i18n";
import { ApiError, onLoggedOut } from "./lib/api";
import { useErrorText, useMe } from "./lib/data";
import {
  CattleAdd,
  CattleEntries,
  CattleEntryView,
  CattleHome,
  CattleMove,
  CattleReport,
} from "./pages/Cattle";
import { AidHome, AidNew, AidView } from "./pages/Aid";
import { ChangePin } from "./pages/ChangePin";
import { DutyForm, DutyList, OrgChart } from "./pages/Duties";
import { EventAccountPage, EventForm, EventList, EventView, PledgeForm, PledgeList } from "./pages/Events";
import { AccountForm, AccountView, DepositForm, DepositView, MoneyHome } from "./pages/Money";
import { StatementImport, TxnList } from "./pages/Statement";
import { PayGiveForm, PayHome, PaySetForm, PersonPay } from "./pages/Pay";
import { ThingForm, ThingList } from "./pages/Things";
import {
  BookForm,
  BookList,
  BookView,
  CashPage,
  DonationForm,
  DonationMonth,
  DonationView,
  HandoverForm,
  SlipsHome,
} from "./pages/Slips";
import { ExpenseForm, ExpenseReport, ExpensesHome, ExpenseView } from "./pages/Expenses";
import { PaybackHome, PaybackPerson } from "./pages/Payback";
import { Home } from "./pages/Home";
import { LandHome, ParcelForm, ParcelView } from "./pages/Land";
import { Login } from "./pages/Login";
import { MePage } from "./pages/Me";
import { PeopleList, PersonForm, PersonView } from "./pages/People";
import {
  AidSettings,
  HistoryList,
  ListItemForm,
  ListsPage,
  PlaceForm,
  PlaceList,
  RoleForm,
  RoleList,
  SettingsMenu,
} from "./pages/Settings";
import { Setup } from "./pages/Setup";
import { TeamForm, TeamList, TeamView } from "./pages/Teams";
import "./styles.css";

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

/** Every screen opens at its top, like turning to a new page. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function App() {
  const { t } = useTranslation();
  const me = useMe();
  const errorText = useErrorText();

  // The language saved on the account follows the person to a new phone.
  useEffect(() => {
    if (me.data && !localStorage.getItem("gs_lang")) setLang(me.data.lang);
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
      <Route path="/expenses" element={<ExpensesHome />} />
      <Route path="/expenses/new" element={<ExpenseForm />} />
      <Route path="/expenses/report" element={<ExpenseReport />} />
      <Route path="/expenses/payback" element={<PaybackHome />} />
      <Route path="/expenses/payback/:personId" element={<PaybackPerson />} />
      <Route path="/expenses/:id" element={<ExpenseView />} />
      <Route path="/expenses/:id/edit" element={<ExpenseForm />} />
      <Route path="/settings" element={<SettingsMenu />} />
      <Route path="/settings/lists" element={<ListsPage />} />
      <Route path="/settings/lists/new" element={<ListItemForm />} />
      <Route path="/settings/lists/:id" element={<ListItemForm />} />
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
  );
}

// The app's own files are kept on the phone so it opens fast. Not while developing: there the files change all the time.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => undefined));
}

createRoot(document.getElementById("root")!).render(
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
);
