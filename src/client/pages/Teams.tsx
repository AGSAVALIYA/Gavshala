import { useQueryClient } from "@tanstack/react-query";
import { Drum, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import type { Team } from "../../shared/types";
import { Shell } from "../components/Shell";
import {
  Avatar,
  Button,
  Check,
  Empty,
  Field,
  inputClass,
  Loading,
  Notice,
  RowLink,
  SectionTitle,
  TextInput,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import { fullName, useAssets, useCan, useErrorText, useLabel, useMe, usePeople, useTeams } from "../lib/data";
import { ThingRow } from "./Things";

const addButton =
  "pressable mb-4 flex min-h-14 items-center justify-center gap-2 rounded-2xl border-m-teams-deep bg-m-teams px-5 text-lg font-semibold text-white";

export function TeamList() {
  const { t } = useTranslation();
  const teams = useTeams();
  const people = usePeople();
  const label = useLabel();
  const canManage = useCan("teams.manage");
  const side = canManage && (
    <Link to="/teams/new" className={addButton}>
      <Plus className="size-6" aria-hidden />
      {t("teams.add")}
    </Link>
  );

  return (
    <Shell title={t("teams.title")} back="/" side={side}>
      {teams.isLoading ? (
        <Loading />
      ) : !teams.data?.length ? (
        <Empty>{t("teams.empty")}</Empty>
      ) : (
        <ul className="space-y-2">
          {teams.data.map((team) => {
            const lead = people.data?.find((p) => p.id === team.leadPersonId);
            return (
              <li key={team.id}>
                <RowLink
                  to={`/teams/${team.id}`}
                  dim={!team.isActive}
                  lead={
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-m-teams text-white">
                      <Drum className="size-7" aria-hidden />
                    </span>
                  }
                  title={label(team)}
                  sub={[
                    t("people.count", { count: team.memberIds.length }),
                    lead && `${t("teams.lead")}: ${fullName(lead.name, lead.honorific)}`,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                />
              </li>
            );
          })}
        </ul>
      )}
    </Shell>
  );
}

export function TeamView() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const teams = useTeams();
  const people = usePeople();
  const label = useLabel();
  const canManage = useCan("teams.manage");
  const canAllThings = useCan("assets.manage");
  const me = useMe();
  const assets = useAssets();
  const team = teams.data?.find((x) => x.id === id);
  if (teams.isLoading) return <Shell title={t("teams.title")} back="/teams"><Loading /></Shell>;
  if (!team) return <Shell title={t("teams.title")} back="/teams"><Empty>{t("errors.not_found")}</Empty></Shell>;

  const members = (people.data ?? []).filter((p) => team.memberIds.includes(p.id));
  const things = (assets.data ?? []).filter((a) => a.teamId === team.id && a.isActive);
  // The mandal's lead looks after its equipment too.
  const canThings = canAllThings || (!!me.data && team.leadPersonId === me.data.personId);
  return (
    <Shell title={label(team)} back="/teams">
      {canManage && (
        <Link
          to={`/teams/${team.id}/edit`}
          className="pressable mb-2 flex min-h-14 items-center justify-center gap-2 rounded-2xl border-x border-t border-line bg-card px-5 text-lg font-semibold"
        >
          <Pencil className="size-5" aria-hidden />
          {t("common.edit")}
        </Link>
      )}
      <SectionTitle>
        {t("teams.members")} ({members.length})
      </SectionTitle>
      {members.length === 0 ? (
        <Empty>{t("teams.noMembers")}</Empty>
      ) : (
        <ul className="space-y-2">
          {members.map((p) => (
            <li key={p.id}>
              <RowLink
                to={`/people/${p.id}`}
                lead={<Avatar name={p.name} id={p.id} />}
                title={fullName(p.name, p.honorific)}
                sub={p.id === team.leadPersonId ? t("teams.lead") : p.designation}
              />
            </li>
          ))}
        </ul>
      )}
      <SectionTitle>
        {t("things.ofTeam")} ({things.length})
      </SectionTitle>
      {things.length === 0 ? (
        <Empty>{t("things.noneOfTeam")}</Empty>
      ) : (
        <ul className="space-y-2">
          {things.map((a) => (
            <li key={a.id}>
              <ThingRow a={a} />
            </li>
          ))}
        </ul>
      )}
      {canThings && (
        <Link
          to={`/things/new?team=${team.id}`}
          className="pressable mt-2 flex min-h-14 items-center justify-center gap-2 rounded-2xl border-x border-t border-line bg-card px-5 text-lg font-semibold"
        >
          <Plus className="size-5" aria-hidden />
          {t("things.add")}
        </Link>
      )}
    </Shell>
  );
}

export function TeamForm() {
  const { id } = useParams();
  const { t } = useTranslation();
  const teams = useTeams();
  const existing = id ? teams.data?.find((x) => x.id === id) : undefined;
  if (id && teams.isLoading) return <Shell title={t("teams.editTitle")} back="/teams"><Loading /></Shell>;
  if (id && !existing) return <Shell title={t("teams.editTitle")} back="/teams"><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <TeamFormInner key={id ?? "new"} existing={existing} />;
}

function TeamFormInner({ existing }: { existing?: Team }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const people = usePeople();
  const [nameGu, setNameGu] = useState(existing?.nameGu ?? "");
  const [nameEn, setNameEn] = useState(existing?.nameEn ?? "");
  const [lead, setLead] = useState<string | null>(existing?.leadPersonId ?? null);
  const [memberIds, setMemberIds] = useState<string[]>(existing?.memberIds ?? []);
  const [isActive, setIsActive] = useState(existing?.isActive ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");

  const candidates = (people.data ?? []).filter((p) => p.isActive || memberIds.includes(p.id));
  // Chosen members first, so a long list still shows at a glance who is in the mandal.
  const q = query.trim().toLowerCase();
  const listed = candidates
    .filter((p) => !q || fullName(p.name, p.honorific).toLowerCase().includes(q))
    .sort((a, b) => Number(memberIds.includes(b.id)) - Number(memberIds.includes(a.id)));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    // The lead is always a member too; the mandal and its members are saved in one go.
    const members = lead && !memberIds.includes(lead) ? [...memberIds, lead] : memberIds;
    const details = { nameGu, nameEn, leadPersonId: lead, isActive, memberIds: members };
    try {
      const teamId = existing
        ? (await api.patch(`/teams/${existing.id}`, details), existing.id)
        : (await api.post<{ id: string }>("/teams", details)).id;
      await qc.invalidateQueries({ queryKey: ["teams"] });
      await qc.invalidateQueries({ queryKey: ["people"] });
      toast(t("common.saved"));
      navigate(`/teams/${teamId}`, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={existing ? t("teams.editTitle") : t("teams.add")} back={existing ? `/teams/${existing.id}` : "/teams"}>
      <form className="space-y-5" onSubmit={save}>
        <Field label={t("common.nameGu")}>
          <TextInput value={nameGu} onChange={(e) => setNameGu(e.target.value)} required />
        </Field>
        <Field label={t("common.nameEn")}>
          <TextInput value={nameEn} onChange={(e) => setNameEn(e.target.value)} required />
        </Field>
        <Field label={t("teams.chooseLead")} help={t("teams.leadHelp")}>
          <select
            className={inputClass}
            value={lead ?? ""}
            onChange={(e) => {
              const next = e.target.value || null;
              setLead(next);
              if (next && !memberIds.includes(next)) setMemberIds([...memberIds, next]);
            }}
          >
            <option value="">{t("common.none")}</option>
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>
                {fullName(p.name, p.honorific)}
              </option>
            ))}
          </select>
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">
            {t("teams.choose")} ({memberIds.length})
          </p>
          {candidates.length > 8 && (
            <TextInput
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("teams.search")}
              aria-label={t("teams.search")}
              className="mb-2"
            />
          )}
          <div className="space-y-2">
            {listed.map((p) => (
              <Check
                key={p.id}
                label={fullName(p.name, p.honorific)}
                help={p.id === lead ? t("teams.lead") : (p.designation ?? undefined)}
                // The lead stays a member; choose another lead first to take them out.
                disabled={p.id === lead}
                checked={memberIds.includes(p.id) || p.id === lead}
                onChange={(on) => setMemberIds(on ? [...memberIds, p.id] : memberIds.filter((x) => x !== p.id))}
              />
            ))}
          </div>
        </div>
        {existing && <Check checked={isActive} onChange={setIsActive} label={t("common.active")} />}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}
