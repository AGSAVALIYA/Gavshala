import { useTranslation } from "react-i18next";
import { canGrant, PERMISSIONS, type Permission } from "../../shared/permissions";
import { Check, Fold } from "../components/ui";

/** The rights a role can have, in the parts of the app they belong to. */
const PARTS: { key: string; rights: Permission[] }[] = [
  { key: "people", rights: ["people.manage", "people.view_hidden_phone", "teams.manage", "duties.manage"] },
  { key: "settings", rights: ["users.manage", "roles.manage", "places.manage", "lists.manage", "audit.view"] },
  { key: "cattle", rights: ["cattle.record", "cattle.manage", "aid.manage"] },
  { key: "expenses", rights: ["expenses.add", "expenses.view_all", "expenses.check", "expenses.check_large", "expenses.refund"] },
  { key: "slips", rights: ["slips.fill", "slips.manage", "slips.view_all", "cash.confirm"] },
  { key: "events", rights: ["events.manage", "events.manage_all"] },
  { key: "bank", rights: ["finance.view", "finance.manage"] },
  { key: "pay", rights: ["salary.view", "salary.manage"] },
  { key: "things", rights: ["assets.manage", "land.manage"] },
];

/** Every part, plus "other" for any right added later and not yet placed in a part, so none is ever left off. */
function parts() {
  const placed = new Set<string>(PARTS.flatMap((p) => p.rights));
  const other = PERMISSIONS.filter((p) => !placed.has(p));
  return other.length ? [...PARTS, { key: "other", rights: other }] : PARTS;
}

/**
 * The role's rights as ticks, one folding group per part of the app, each saying how many are on.
 * `held` are the editor's own rights: nobody can hand out one they do not have (the server refuses it too).
 */
export function RolePermissions({
  perms,
  onChange,
  held,
}: {
  perms: string[];
  onChange: (perms: string[]) => void;
  held: readonly string[];
}) {
  const { t } = useTranslation();
  return (
    <div>
      {parts().map((part) => {
        const on = part.rights.filter((p) => perms.includes(p)).length;
        return (
          <Fold
            key={part.key}
            title={t(`roles.groups.${part.key}`)}
            summary={t("roles.onOf", { count: on, total: part.rights.length })}
          >
            <div className="space-y-2">
              {part.rights.map((p) => (
                <Check
                  key={p}
                  label={t(`permissions.${p}`)}
                  disabled={!canGrant(held, [p])}
                  help={canGrant(held, [p]) ? undefined : t("roles.notYours")}
                  checked={perms.includes(p)}
                  onChange={(yes) => onChange(yes ? [...perms, p] : perms.filter((x) => x !== p))}
                />
              ))}
            </div>
          </Fold>
        );
      })}
    </div>
  );
}
