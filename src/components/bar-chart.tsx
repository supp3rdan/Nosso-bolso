import { formatMonthBR } from "@/lib/domain/dates";
import { formatBRL } from "@/lib/domain/money";

/**
 * Barras agrupadas por mês (duas séries). Legenda sempre visível, dica ao passar o
 * mouse/focar em cada mês e tabela com os mesmos números logo abaixo.
 */
export function MonthlyBars({
  rows,
  a,
  b,
  title,
}: {
  rows: { month: string; a: number; b: number }[];
  a: string;
  b: string;
  title: string;
}) {
  const W = 720;
  const H = 220;
  const pad = { l: 64, r: 8, t: 12, b: 28 };
  const max = Math.max(1, ...rows.flatMap((r) => [r.a, r.b]));
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const colW = (W - pad.l - pad.r) / rows.length;
  const barW = Math.max(4, Math.min(18, colW / 2 - 4));
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / top);
  const short = (c: number) => (c >= 100000 ? `R$ ${Math.round(c / 100000)} mil` : formatBRL(c).replace(/,\d\d$/, ""));
  const lastWithData = [...rows].reverse().find((r) => r.a || r.b);

  return (
    <figure style={{ margin: 0 }}>
      <figcaption className="sr-only">{title}</figcaption>
      <div className="legend" aria-hidden="true">
        <span><i style={{ background: "var(--chart-a)" }} />{a}</span>
        <span><i style={{ background: "var(--chart-b)" }} />{b}</span>
      </div>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. Os valores estão na tabela abaixo.`}>
        <g className="grid">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">{short(t * 1)}</text>
            </g>
          ))}
        </g>
        {rows.map((r, i) => {
          const cx = pad.l + colW * i + colW / 2;
          const bar = (v: number, x: number, cls: string) => {
            if (v <= 0) return null;
            const yy = y(v);
            const h = H - pad.b - yy;
            const rr = Math.min(4, h / 2, barW / 2);
            // topo arredondado, base reta no eixo
            const d = `M${x},${H - pad.b} V${yy + rr} Q${x},${yy} ${x + rr},${yy} H${x + barW - rr} Q${x + barW},${yy} ${x + barW},${yy + rr} V${H - pad.b} Z`;
            return <path className={cls} d={d} />;
          };
          return (
            <g key={r.month} className="col" tabIndex={0} aria-label={`${formatMonthBR(r.month)}: ${a} ${formatBRL(r.a)}, ${b} ${formatBRL(r.b)}`}>
              <title>{`${formatMonthBR(r.month)}\n${a}: ${formatBRL(r.a)}\n${b}: ${formatBRL(r.b)}`}</title>
              <rect className="hit" x={cx - colW / 2} y={pad.t} width={colW} height={H - pad.t - pad.b} />
              {bar(r.a, cx - barW - 1, "bar-a")}
              {bar(r.b, cx + 1, "bar-b")}
              <text x={cx} y={H - 8} textAnchor="middle">{formatMonthBR(r.month)}</text>
            </g>
          );
        })}
        {lastWithData && (
          <text x={W - pad.r} y={pad.t + 10} textAnchor="end" style={{ fill: "var(--ink-soft)" }}>
            {`${formatMonthBR(lastWithData.month)}: ${formatBRL(lastWithData.b)} pagos`}
          </text>
        )}
      </svg>
      <details className="disclosure">
        <summary>Ver em tabela</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Mês</th><th className="r">{a}</th><th className="r">{b}</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.month}>
                  <td>{formatMonthBR(r.month)}</td>
                  <td className="r money">{formatBRL(r.a)}</td>
                  <td className="r money">{formatBRL(r.b)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

function niceStep(max: number) {
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
}
