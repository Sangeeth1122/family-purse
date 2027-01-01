import BrandMark from "@/components/brand-mark";
import { createClient } from "@/lib/supabase/server";
import { failed } from "@/lib/log-supabase-error";
import { getMe } from "@/lib/session";
import { formatDate, formatINR, todayInIndia } from "@/lib/format";
import { parseOffset, parseView, reportPeriod } from "@/lib/report-period";
import type { ReportData, Split } from "@/lib/types";
import { CARD_NAMES, DEFAULT_ORDER, SERIES, SMALL_SPEND, outParts } from "@/lib/report-cards";
import PrintButton from "@/components/reports/print-button";
import { GroupedBars, ProfitBars, RankedBars, SplitBar } from "@/components/reports/chart-kit";
import * as copy from "@/lib/report-copy";

function Section({
  k,
  children,
  take,
}: {
  k: string;
  children?: React.ReactNode;
  take?: string | null;
}) {
  return (
    <section className="p-sec">
      <h2>{CARD_NAMES[k]}</h2>
      {children}
      {take && <p className="p-take">{take}</p>}
    </section>
  );
}

function SplitRows({ split }: { split: Split }) {
  return (
    <>
      <SplitBar
        parts={[
          { value: split.yes, color: SERIES[2], tip: "" },
          { value: split.no, color: SERIES[1], tip: "" },
        ]}
      />
      <p className="p-row">
        <span>Essential</span>
        <span>{formatINR(split.yes)}</span>
      </p>
      <p className="p-row">
        <span>Non-essential</span>
        <span>{formatINR(split.no)}</span>
      </p>
    </>
  );
}

/**
 * The report as one printable page.
 *
 * It opens in a new tab rather than inside the installed app, because that is
 * where an iPhone offers Print and Save to Files. The page carries no app
 * chrome and no interaction, only the same figures in the same order, with
 * the same cards hidden — and, because it is built by the same database
 * function, under the same privacy rules. A PDF can never show more than the
 * person who made it can see on screen.
 */
export default async function ReportPrintPage({
  searchParams,
}: {
  searchParams: Promise<{ v?: string; o?: string }>;
}) {
  const { v, o } = await searchParams;
  const view = parseView(v);
  const offset = parseOffset(o);
  const period = reportPeriod(view, offset);

  const supabase = await createClient();
  const [me, res] = await Promise.all([
    getMe(),
    supabase.rpc("fp_report", { p_from: period.from, p_to: period.to, p_small: SMALL_SPEND }),
  ]);
  if (res.error) throw failed("reports-print", "Could not build your report.", res);
  const d = res.data as ReportData | null;
  if (!d) return <div style={{ padding: 24 }}>Nothing to print yet.</div>;

  const saved = (d.layout?.order ?? []).filter((k) => CARD_NAMES[k]);
  const hidden = d.layout?.hidden ?? [];
  const order = [...saved, ...DEFAULT_ORDER.filter((k) => !saved.includes(k))].filter(
    (k) => !hidden.includes(k),
  );

  const blocks: Record<string, React.ReactNode> = {
    stand: (
      <Section k="stand" take={copy.standTake(d)}>
        <p className="p-big">{d.money.amount === null ? "—" : formatINR(d.money.amount)}</p>
        <p className="p-sub">Money on hand</p>
        {d.budget && (
          <p className="p-row">
            <span>Family budget</span>
            <span>
              {formatINR(d.budget.spent)} of {formatINR(d.budget.amount)}
            </span>
          </p>
        )}
      </Section>
    ),
    series: (
      <Section k="series" take={copy.seriesTake(d)}>
        <GroupedBars
          rows={d.series.map((s) => ({ label: s.label, a: s.income, b: s.expense, parts: outParts(s), tip: "" }))}
        />
        <p className="p-sub">Green is money in. Money out is split into family (terracotta), personal (purple) and projects, specific budgets and loan interest (grey).</p>
      </Section>
    ),
    essential: (
      <Section k="essential" take={copy.essentialTake(d)}>
        <SplitRows split={d.essential} />
      </Section>
    ),
    categories: (
      <Section k="categories" take={copy.categoryTake(d)}>
        <RankedBars
          rows={d.categories.slice(0, 9).map((c) => ({
            label: c.name,
            value: c.amount,
            color: c.essential ? SERIES[2] : SERIES[1],
            tip: "",
          }))}
        />
      </Section>
    ),
    pace: d.budget ? (
      <Section k="pace" take={copy.paceTake(d)}>
        <p className="p-row">
          <span>Spent so far</span>
          <span>
            {formatINR(d.budget.spent)} of {formatINR(d.budget.amount)}
          </span>
        </p>
      </Section>
    ) : null,
    who: (
      <Section k="who" take={copy.whoTake(d)}>
        {d.who.map((w) => (
          <p className="p-row" key={w.user_id}>
            <span>{w.name}</span>
            <span>{formatINR(w.amount)}</span>
          </p>
        ))}
      </Section>
    ),
    small: (
      <Section k="small" take={copy.smallTake(d)}>
        <p className="p-row">
          <span>
            Family, {d.small_spends.count} under {formatINR(d.small)}
          </span>
          <span>{formatINR(d.small_spends.total)}</span>
        </p>
        <p className="p-row">
          <span>
            Your personal, {d.my_small_spends.count} under {formatINR(d.small)}
          </span>
          <span>{formatINR(d.my_small_spends.total)}</span>
        </p>
      </Section>
    ),
    interest: (
      <Section k="interest" take={copy.interestTake(d)}>
        <p className="p-row">
          <span>Paid</span>
          <span>{formatINR(d.interest.paid)}</span>
        </p>
        <p className="p-row">
          <span>Earned</span>
          <span>{formatINR(d.interest.earned)}</span>
        </p>
      </Section>
    ),
    sources: (
      <Section k="sources" take={copy.sourcesTake(d)}>
        {d.sources.mine.map((s) => (
          <p className="p-row" key={s.name}>
            <span>{s.name}</span>
            <span>{formatINR(s.amount)}</span>
          </p>
        ))}
        {d.sources.others.filter((o) => o.total !== 0).map((other) => (
          <p className="p-row" key={other.user_id}>
            <span>{other.name}</span>
            <span>{other.total === null ? (other.view === "none" ? "Not shown" : "In the month only") : formatINR(other.total)}</span>
          </p>
        ))}
      </Section>
    ),
    projects: d.projects.length ? (
      <Section k="projects" take={copy.projectTake(d)}>
        <ProfitBars
          rows={d.projects.map((p) => ({
            label: p.name.length > 9 ? p.name.slice(0, 8) + "…" : p.name,
            value: p.status === "active" ? -(p.spent - p.income) : p.profit,
            running: p.status === "active",
            tip: "",
          }))}
        />
        <p className="p-sub">Grey is a project that is still running, so its bar is where it stands so far.</p>
      </Section>
    ) : null,
    personal: (
      <Section k="personal" take={copy.personalTake(d)}>
        {d.personal.map((p) => (
          <div key={p.user_id}>
            <p className="p-row">
              <span>{p.name}</span>
              <span>{p.amount === null ? (p.privacy === "private" ? "Not shown" : "In the month only") : formatINR(p.amount)}</span>
            </p>
            {p.essential && p.essential.yes + p.essential.no > 0 && <SplitRows split={p.essential} />}
          </div>
        ))}
      </Section>
    ),
    transfers: <Section k="transfers" take={copy.transferTake(d)} />,
  };

  return (
    <div className="p-page">
      <div className="p-bar">
        <PrintButton />
        <span>On an iPhone: Share, then Print, then pinch the preview open to save it as a PDF.</span>
      </div>

      <header className="p-head">
        <div className="p-brand">
          <BrandMark size={34} />
          <h1>Family Purse — {period.label}</h1>
        </div>
        <p>
          Made by {me.name} on{" "}
          {formatDate(todayInIndia())}. It shows what {me.name.split(" ")[0]} can see, and nothing more.
        </p>
        {d.income_hidden.length > 0 && (
          <p className="p-warn">
            {`${d.income_hidden.join(" and ")} ${d.income_hidden.length === 1 ? "keeps" : "keep"} their entries private, so they are left out of every figure here.`}
          </p>
        )}
      </header>

      {order.map((k) => (
        <div key={k}>{blocks[k] ?? null}</div>
      ))}
      <p className="p-foot">Family Purse</p>
    </div>
  );
}
