import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Person } from "../../shared/types";
import { fullName } from "../lib/data";
import { Check, Empty, matches, SearchBox, ShowMore, usePaged } from "./ui";

/**
 * Ticks for choosing several members (a mandal's members, an event duty's helpers).
 * Those already chosen when the form opened come first, a search finds anyone else, and a long list
 * shows a page at a time. The order stays put while ticking, so nothing jumps away under the finger.
 */
export function PeoplePicker({
  people,
  chosen,
  onChange,
  searchLabel,
  help,
  locked,
}: {
  people: Person[];
  chosen: string[];
  onChange: (ids: string[]) => void;
  searchLabel: string;
  help?: (p: Person) => string | null | undefined;
  /** Always chosen and cannot be taken out here (such as a mandal's lead). */
  locked?: (p: Person) => boolean;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [first] = useState(() => new Set(chosen));
  const listed = people
    .filter((p) => matches(query, fullName(p.name, p.honorific), p.name, p.designation, p.phone))
    .sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)));
  const { shown, left, more } = usePaged(listed, query);
  const picked = people.filter((p) => chosen.includes(p.id) || locked?.(p));

  return (
    <div>
      {picked.length > 0 && (
        <p className="mb-2 text-sm leading-snug text-ink-soft">
          {t("teams.picked", { names: picked.map((p) => fullName(p.name, p.honorific)).join(", ") })}
        </p>
      )}
      {people.length > 8 && (
        <div className="mb-2">
          <SearchBox value={query} onChange={setQuery} label={searchLabel} />
        </div>
      )}
      {listed.length === 0 ? (
        <Empty>{t("common.noMatch")}</Empty>
      ) : (
        <div className="space-y-2">
          {shown.map((p) => (
            <Check
              key={p.id}
              label={fullName(p.name, p.honorific)}
              help={help?.(p) ?? undefined}
              disabled={locked?.(p)}
              checked={chosen.includes(p.id) || !!locked?.(p)}
              onChange={(on) => onChange(on ? [...chosen, p.id] : chosen.filter((x) => x !== p.id))}
            />
          ))}
        </div>
      )}
      <ShowMore left={left} onMore={more} />
    </div>
  );
}
