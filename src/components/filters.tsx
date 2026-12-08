import { CATEGORIES } from "@/lib/domain/categories";
import { DEBT_STATUS_LABELS } from "@/lib/domain/status";
import type { Member } from "@/lib/data/family";

/** Filtros em uma linha, via GET (funcionam sem JavaScript e podem ser compartilhados por link). */
export function DebtFilters({ action, members, values }: { action: string; members: Member[]; values: Record<string, string | undefined> }) {
  return (
    <form action={action} method="get" className="inline" aria-label="Filtros" style={{ marginBottom: 16 }}>
      <div className="field">
        <label htmlFor="f-status">Situação</label>
        <select id="f-status" name="status" defaultValue={values.status ?? ""}>
          <option value="">Todas</option>
          {Object.entries(DEBT_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="f-category">Categoria</label>
        <select id="f-category" name="category" defaultValue={values.category ?? ""}>
          <option value="">Todas</option>
          {Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="f-member">Pessoa</label>
        <select id="f-member" name="member" defaultValue={values.member ?? ""}>
          <option value="">Todas</option>
          {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="f-from">De</label>
        <input id="f-from" type="date" name="from" defaultValue={values.from ?? ""} />
      </div>
      <div className="field">
        <label htmlFor="f-to">Até</label>
        <input id="f-to" type="date" name="to" defaultValue={values.to ?? ""} />
      </div>
      <div className="field" style={{ flex: "0 0 auto" }}>
        <button className="btn secondary" type="submit">Filtrar</button>
      </div>
    </form>
  );
}
