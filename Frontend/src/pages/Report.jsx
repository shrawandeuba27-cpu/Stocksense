import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import useProducts from "../hooks/useProducts";
import MovementChart from "../ui/MovementChart";
import Donut from "../ui/Donut";
import Icon from "../ui/Icon";
import { Empty, Notice, StatusPill } from "../ui/bits";
import { CURRENCY, money, stockStatus } from "../utils/api";
import {
  addDays,
  fmtDate,
  fromInputDate,
  rangeFor,
  shiftAnchor,
  startOfDay,
  toInputDate,
} from "../utils/format";
import { getProfile, getTransactions } from "../utils/store";

const KINDS = [
  ["day", "Day", "Daily"],
  ["week", "Week", "Weekly"],
  ["month", "Month", "Monthly"],
];

// ring colours: different hue AND lightness, and every slice is also listed with its % in the legend
const CAT_COLORS = ["#047857", "#334155", "#b45309", "#0369a1", "#6d28d9"];
const LOG_LIMIT = 8;
const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

const inRange = (t, r) => {
  const d = new Date(t.date);
  return d >= r.start && d < r.end;
};

const sum = (list, type, id) =>
  list
    .filter((t) => t.type === type && (id === undefined || t.productId === id))
    .reduce((s, t) => s + t.qty, 0);

// Works out the stock position for one period.
// Closing stock = quantity today, minus everything received after the period, plus everything issued after it.
const build = (products, txs, range) => {
  const inPeriod = txs.filter((t) => inRange(t, range));
  const later = txs.filter((t) => new Date(t.date) >= range.end);

  const rows = products
    .filter((p) => new Date(p.createdAt) < range.end)
    .map((p) => {
      const closing = p.quantity - sum(later, "in", p._id) + sum(later, "out", p._id);
      const received = sum(inPeriod, "in", p._id);
      const issued = sum(inPeriod, "out", p._id);
      return { p, opening: closing - received + issued, received, issued, closing, value: closing * p.price };
    })
    .sort((a, b) => a.p.name.localeCompare(b.p.name));

  const total = (key) => rows.reduce((s, r) => s + r[key], 0);
  return {
    inPeriod,
    rows,
    opening: total("opening"),
    received: sum(inPeriod, "in"),
    issued: sum(inPeriod, "out"),
    closing: total("closing"),
    value: total("value"),
    count: inPeriod.length,
  };
};

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

// small "up / down vs previous period" chip. `good` = whether an increase is good news.
const Delta = ({ now, before, kind, fmt = (n) => n.toLocaleString(), good = true }) => {
  const diff = now - before;
  const vs = <span className="rp-delta-vs">vs previous {kind}</span>;
  if (diff === 0) {
    return (
      <span className="rp-delta-wrap">
        <span className="rp-delta flat"><Icon name="dash" size={14} /> No change</span>
        {vs}
      </span>
    );
  }
  const up = diff > 0;
  const pct = before ? Math.round(Math.abs(diff / before) * 100) : null;
  const tone = !good ? "neutral" : up ? "up" : "down";
  return (
    <span className="rp-delta-wrap">
      <span className={`rp-delta ${tone}`}>
        <Icon name={up ? "arrowUp" : "arrowDown"} size={14} />
        <span className="sr-only">{up ? "Up" : "Down"} </span>
        {fmt(Math.abs(diff))}
        {pct !== null ? ` (${pct}%)` : ""}
      </span>
      {vs}
    </span>
  );
};

const Kpi = ({ icon, label, value, loading, sub, children, tone }) => (
  <div className={`rp-kpi ${tone || ""}`}>
    <div className="rp-kpi-top">
      <span className="rp-kpi-label">{label}</span>
      <span className="rp-kpi-icon" aria-hidden="true">
        <Icon name={icon} size={18} />
      </span>
    </div>
    <div className="rp-kpi-value">{loading ? <span className="rp-skel" /> : value}</div>
    {children}
    {sub ? <div className="rp-kpi-sub">{sub}</div> : null}
  </div>
);

const Report = () => {
  const { products, loading, error } = useProducts();
  const [kind, setKind] = useState("week");
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [q, setQ] = useState("");
  const [movedOnly, setMovedOnly] = useState(false);
  const [sort, setSort] = useState("name");
  const [logType, setLogType] = useState("all");
  const [showAll, setShowAll] = useState(false);
  const profile = getProfile();
  const txs = useMemo(() => getTransactions(), []);

  const range = rangeFor(kind, anchor);
  const prevRange = rangeFor(kind, shiftAnchor(kind, anchor, -1));
  const isCurrent = range.end > new Date();
  const [, kindShort, kindAdj] = KINDS.find(([k]) => k === kind);
  const kindName = kindShort.toLowerCase();

  const cur = useMemo(() => build(products, txs, range), [products, txs, range.start.getTime(), range.end.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps
  const prev = useMemo(() => build(products, txs, prevRange), [products, txs, prevRange.start.getTime(), prevRange.end.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps

  // live numbers (today), not tied to the chosen period
  const live = useMemo(() => {
    const byCat = {};
    products.forEach((p) => {
      const c = (byCat[p.category] ||= { products: 0, units: 0, value: 0 });
      c.products += 1;
      c.units += p.quantity;
      c.value += p.quantity * p.price;
    });
    const attention = products.filter((p) => stockStatus(p.quantity) !== "in").sort((a, b) => a.quantity - b.quantity);
    return {
      value: products.reduce((s, p) => s + p.quantity * p.price, 0),
      low: attention.filter((p) => p.quantity > 0).length,
      out: attention.filter((p) => p.quantity <= 0).length,
      attention,
      cats: Object.entries(byCat).sort((a, b) => b[1].value - a[1].value),
    };
  }, [products]);

  // one bar group per day (per hour for a single day)
  const chartData = useMemo(() => {
    const out = [];
    if (kind === "day") {
      for (let h = 0; h < 24; h++) {
        const from = new Date(range.start);
        from.setHours(h, 0, 0, 0);
        const to = new Date(range.start);
        to.setHours(h + 1, 0, 0, 0);
        const slot = cur.inPeriod.filter((t) => new Date(t.date) >= from && new Date(t.date) < to);
        const hh = String(h).padStart(2, "0");
        out.push({ label: hh, name: `${hh}:00 – ${String((h + 1) % 24).padStart(2, "0")}:00`, in: sum(slot, "in"), out: sum(slot, "out") });
      }
      return out;
    }
    for (let d = new Date(range.start); d < range.end; d = addDays(d, 1)) {
      const next = addDays(d, 1);
      const day = cur.inPeriod.filter((t) => new Date(t.date) >= d && new Date(t.date) < next);
      out.push({
        label: kind === "week" ? d.toLocaleDateString(undefined, { weekday: "short" }) : String(d.getDate()),
        name: d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" }),
        in: sum(day, "in"),
        out: sum(day, "out"),
      });
    }
    return out;
  }, [cur, kind, range.start, range.end]);

  // product table: search, "moved only", sort
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = cur.rows.filter(
      (r) =>
        (!term || r.p.name.toLowerCase().includes(term) || r.p.category.toLowerCase().includes(term)) &&
        (!movedOnly || r.received > 0 || r.issued > 0),
    );
    const by = {
      name: (a, b) => a.p.name.localeCompare(b.p.name),
      closing: (a, b) => b.closing - a.closing,
      value: (a, b) => b.value - a.value,
      moved: (a, b) => b.received + b.issued - (a.received + a.issued),
    }[sort];
    return [...list].sort(by);
  }, [cur.rows, q, movedOnly, sort]);

  const totals = useMemo(
    () =>
      rows.reduce(
        (t, r) => ({ opening: t.opening + r.opening, received: t.received + r.received, issued: t.issued + r.issued, closing: t.closing + r.closing, value: t.value + r.value }),
        { opening: 0, received: 0, issued: 0, closing: 0, value: 0 },
      ),
    [rows],
  );
  const maxClosing = Math.max(1, ...rows.map((r) => r.closing));
  const filtered = q.trim() !== "" || movedOnly;

  // movement log, newest first
  const log = useMemo(
    () => [...cur.inPeriod].sort((a, b) => new Date(b.date) - new Date(a.date)).filter((t) => logType === "all" || t.type === logType),
    [cur.inPeriod, logType],
  );
  const logRows = showAll ? log : log.slice(0, LOG_LIMIT);
  const inCount = cur.inPeriod.filter((t) => t.type === "in").length;
  const outCount = cur.count - inCount;
  const net = cur.received - cur.issued;

  const pick = (e) => {
    if (e.target.value) setAnchor(fromInputDate(e.target.value));
  };

  const exportCsv = () => {
    const head = ["Product", "Category", "Price", "Opening", "Received", "Issued", "Closing", "Closing value"];
    const lines = cur.rows.map((r) =>
      [r.p.name, r.p.category, r.p.price, r.opening, r.received, r.issued, r.closing, r.value].map(csvCell).join(","),
    );
    const blob = new Blob([[head.map(csvCell).join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `stocksense-report-${kind}-${toInputDate(range.start)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // make sure the whole movement log is on the printed page
  const printReport = () => {
    setShowAll(true);
    setTimeout(() => window.print(), 80);
  };

  return (
    <div className="rp">
      {/* ---------- hero: title, period and controls ---------- */}
      <section className="rp-hero" aria-label="Report period">
        <div className="rp-hero-top">
          <div className="rp-hero-main">
            <span className="rp-eyebrow">
              <Icon name="report" size={16} /> Inventory report · {kindAdj}
            </span>
            <h1 aria-live="polite">
              <span className="sr-only">Inventory report: </span>
              {range.label}
            </h1>
            <p className="rp-meta">
              <span>Prepared by {profile.name || "—"}{profile.shop ? `, ${profile.shop}` : ""}</span>
              <span>Generated {fmtDate(new Date())}</span>
              <span className={isCurrent ? "rp-status live" : "rp-status done"}>
                <i aria-hidden="true" />
                {isCurrent ? (kind === "day" ? "Today is in progress" : `This ${kindName} is in progress`) : "Closed period"}
              </span>
            </p>
          </div>
          <div className="rp-hero-actions no-print">
            <button type="button" className="rp-btn rp-btn-line" onClick={exportCsv} disabled={cur.rows.length === 0}>
              <Icon name="download" size={18} /> Export CSV
            </button>
            <button type="button" className="rp-btn rp-btn-solid" onClick={printReport}>
              <Icon name="print" size={18} /> Print report
            </button>
          </div>
        </div>

        <div className="rp-controls no-print">
          <div className="rp-seg" role="group" aria-label="Report period">
            {KINDS.map(([k, l]) => (
              <button
                key={k}
                type="button"
                className={kind === k ? "on" : ""}
                aria-pressed={kind === k}
                onClick={() => { setKind(k); setAnchor(startOfDay(new Date())); }}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="rp-step">
            <button type="button" onClick={() => setAnchor(shiftAnchor(kind, anchor, -1))} aria-label={`Previous ${kindName}`}>
              <Icon name="back" size={18} />
            </button>
            <button type="button" onClick={() => setAnchor(shiftAnchor(kind, anchor, 1))} disabled={isCurrent} aria-label={`Next ${kindName}`}>
              <Icon name="right" size={18} />
            </button>
          </div>
          <label className="rp-date">
            <Icon name="calendar" size={16} />
            <span className="sr-only">Go to date</span>
            <input type="date" max={toInputDate(new Date())} value={toInputDate(anchor)} onChange={pick} />
          </label>
          <button type="button" className="rp-link" onClick={() => setAnchor(startOfDay(new Date()))} disabled={isCurrent}>
            Back to current {kindName}
          </button>
        </div>
      </section>

      <Notice>{error}</Notice>

      {/* ---------- KPI cards ---------- */}
      <section className="rp-kpis" aria-label={`Summary for ${range.label}`}>
        <Kpi icon="box" label="Closing stock" value={`${cur.closing.toLocaleString()} units`} loading={loading} sub={`Opening ${cur.opening.toLocaleString()} units`}>
          <Delta now={cur.closing} before={prev.closing} kind={kindName} />
        </Kpi>
        <Kpi icon="down" label="Received" value={cur.received ? `+${cur.received.toLocaleString()}` : "0"} loading={loading} sub={`${inCount} stock-in ${inCount === 1 ? "entry" : "entries"}`} tone="in">
          <Delta now={cur.received} before={prev.received} kind={kindName} />
        </Kpi>
        <Kpi icon="up" label="Issued" value={cur.issued ? `−${cur.issued.toLocaleString()}` : "0"} loading={loading} sub={`${outCount} stock-out ${outCount === 1 ? "entry" : "entries"}`} tone="out">
          <Delta now={cur.issued} before={prev.issued} kind={kindName} good={false} />
        </Kpi>
        <Kpi icon="coins" label="Closing value" value={money(cur.value)} loading={loading} sub="At today's prices">
          <Delta now={cur.value} before={prev.value} kind={kindName} fmt={(n) => money(n)} />
        </Kpi>
      </section>

      {/* ---------- chart + category share ---------- */}
      <div className="rp-grid">
        <section className="panel rp-panel rp-chart-panel">
          <div className="panel-head">
            <div>
              <h2>Stock movement</h2>
              <p className="muted small">Units received and issued {kind === "day" ? "per hour" : "per day"}</p>
            </div>
            <div className="key">
              <span><i className="swatch sw-in" /> Received</span>
              <span><i className="swatch sw-out" /> Issued</span>
            </div>
          </div>
          <MovementChart data={chartData} labelEvery={kind === "month" ? 5 : kind === "day" ? 3 : 1} title={`Units received and issued, ${range.label}`} />
          <dl className="rp-strip">
            <div><dt>Opening</dt><dd>{cur.opening.toLocaleString()}</dd></div>
            <div><dt>Net change</dt><dd className={net > 0 ? "rp-pos" : net < 0 ? "rp-neg" : ""}>{net > 0 ? "+" : net < 0 ? "−" : ""}{Math.abs(net).toLocaleString()}</dd></div>
            <div><dt>Closing</dt><dd>{cur.closing.toLocaleString()}</dd></div>
            <div><dt>Movements</dt><dd>{cur.count.toLocaleString()}</dd></div>
          </dl>
        </section>

        <section className="panel rp-panel rp-cat-panel">
          <div className="panel-head">
            <div>
              <h2>Value by category</h2>
              <p className="muted small">Live, as of {fmtDate(new Date())}</p>
            </div>
          </div>
          {live.cats.length === 0 ? (
            <Empty icon="coins" title="No stock value yet" text="Add products to see how your inventory value is split." />
          ) : (
            <div className="rp-cat">
              <Donut
                items={live.cats.map(([name, c]) => ({ name, value: c.value }))}
                colors={CAT_COLORS}
                centerTop={`${CURRENCY}${compact.format(live.value)}`}
                centerBottom="total value"
                title={`Inventory value by category, total ${money(live.value)}`}
              />
              <ul className="rp-legend">
                {live.cats.map(([name, c], i) => (
                  <li key={name}>
                    <i className="swatch" style={{ background: CAT_COLORS[i % CAT_COLORS.length] }} aria-hidden="true" />
                    <span className="rp-legend-name">
                      {name}
                      <small>{c.products} {c.products === 1 ? "product" : "products"} · {c.units.toLocaleString()} units</small>
                    </span>
                    <span className="rp-legend-val">
                      <strong>{live.value ? Math.round((c.value / live.value) * 100) : 0}%</strong>
                      <small>{money(c.value)}</small>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {/* ---------- stock by product ---------- */}
      <section className="panel rp-panel">
        <div className="panel-head">
          <div>
            <h2>Stock by product</h2>
            <p className="muted small">Opening to closing for {range.label}</p>
          </div>
          <span className="muted small">
            {filtered ? `Showing ${rows.length} of ${cur.rows.length}` : `${cur.rows.length} ${cur.rows.length === 1 ? "product" : "products"}`}
          </span>
        </div>

        <div className="rp-tools no-print">
          <label className="search">
            <Icon name="search" size={18} />
            <span className="sr-only">Search products</span>
            <input type="search" placeholder="Search by name or category" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <button type="button" className={movedOnly ? "rp-chip on" : "rp-chip"} aria-pressed={movedOnly} onClick={() => setMovedOnly((v) => !v)}>
            {movedOnly ? <Icon name="check" size={14} /> : null} Moved this {kindName}
          </button>
          <label className="rp-sort">
            <span>Sort by</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="name">Name (A–Z)</option>
              <option value="closing">Closing stock</option>
              <option value="value">Closing value</option>
              <option value="moved">Most movement</option>
            </select>
          </label>
        </div>

        {loading ? (
          <p className="muted rp-pad">Loading products…</p>
        ) : cur.rows.length === 0 ? (
          <Empty title="No products in this period" text="Nothing had been added to the inventory by then." />
        ) : rows.length === 0 ? (
          <Empty icon="search" title="No products match" text="Try a different search or turn off the filter.">
            <button type="button" className="btn btn-ghost" onClick={() => { setQ(""); setMovedOnly(false); }}>Clear filters</button>
          </Empty>
        ) : (
          <div className="rp-scroll">
            <table className="rp-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">Opening</th>
                  <th className="num">Received</th>
                  <th className="num">Issued</th>
                  <th className="num">Closing</th>
                  <th className="num">Value</th>
                  <th>Status now</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.p._id}>
                    <td>
                      <Link to={`/product/${r.p._id}`} className="row-title">{r.p.name}</Link>
                      <small className="rp-sub">{r.p.category}</small>
                    </td>
                    <td className="num">{r.opening.toLocaleString()}</td>
                    <td className="num">{r.received ? <span className="rp-pos">+{r.received.toLocaleString()}</span> : <span className="rp-zero">0</span>}</td>
                    <td className="num">{r.issued ? <span className="rp-neg">−{r.issued.toLocaleString()}</span> : <span className="rp-zero">0</span>}</td>
                    <td className="num rp-closing">
                      <strong>{r.closing.toLocaleString()}</strong>
                      <span className="rp-meter" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.round((r.closing / maxClosing) * 100))}%` }} /></span>
                    </td>
                    <td className="num">{money(r.value)}</td>
                    <td><StatusPill qty={r.p.quantity} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total{filtered ? " (filtered)" : ""}</td>
                  <td className="num">{totals.opening.toLocaleString()}</td>
                  <td className="num">+{totals.received.toLocaleString()}</td>
                  <td className="num">−{totals.issued.toLocaleString()}</td>
                  <td className="num">{totals.closing.toLocaleString()}</td>
                  <td className="num">{money(totals.value)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* ---------- movement log + needs attention ---------- */}
      <div className="rp-grid rp-grid-log">
        <section className="panel rp-panel">
          <div className="panel-head">
            <div>
              <h2>Movement log</h2>
              <p className="muted small">{cur.count} {cur.count === 1 ? "entry" : "entries"} in this {kindName}</p>
            </div>
            <div className="rp-seg rp-seg-light no-print" role="group" aria-label="Filter movements">
              {[["all", "All"], ["in", "Stock-in"], ["out", "Stock-out"]].map(([k, l]) => (
                <button key={k} type="button" className={logType === k ? "on" : ""} aria-pressed={logType === k} onClick={() => { setLogType(k); setShowAll(false); }}>
                  {l}
                </button>
              ))}
            </div>
          </div>

          {cur.count === 0 ? (
            <Empty icon="report" title="No movements in this period" text="Stock-in and stock-out entries for this period will be listed here." />
          ) : log.length === 0 ? (
            <Empty icon="search" title="Nothing to show" text="There are no entries of this type in this period." />
          ) : (
            <>
              <div className="rp-scroll">
                <table className="rp-table">
                  <thead>
                    <tr>
                      <th>Date and time</th>
                      <th>Product</th>
                      <th>Type</th>
                      <th className="num">Qty</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logRows.map((t) => (
                      <tr key={t.id}>
                        <td className="rp-nowrap">{fmtDate(t.date)}</td>
                        <td>
                          {t.productName}
                          {t.note ? <small className="rp-sub">{t.note}</small> : null}
                        </td>
                        <td>
                          <span className={t.type === "in" ? "tag tag-in" : "tag tag-out"}>
                            <Icon name={t.type === "in" ? "down" : "up"} size={13} />
                            {t.type === "in" ? "Stock-in" : "Stock-out"}
                          </span>
                        </td>
                        <td className="num">{t.type === "in" ? <span className="rp-pos">+{t.qty}</span> : <span className="rp-neg">−{t.qty}</span>}</td>
                        <td>{t.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {log.length > LOG_LIMIT ? (
                <button type="button" className="rp-more no-print" onClick={() => setShowAll((v) => !v)}>
                  {showAll ? "Show fewer" : `Show all ${log.length} entries`}
                </button>
              ) : null}
            </>
          )}
        </section>

        <section className="panel rp-panel">
          <div className="panel-head">
            <div>
              <h2>Needs attention</h2>
              <p className="muted small">{live.low} low · {live.out} out of stock · live</p>
            </div>
          </div>
          {live.attention.length === 0 ? (
            <Empty icon="check" title="All stocked up" text={products.length ? "No product is low or out of stock." : "Products that run low will appear here."} />
          ) : (
            <>
              <ul className="rp-attn">
                {live.attention.slice(0, 6).map((p) => (
                  <li key={p._id}>
                    <span className="rp-attn-name">
                      <Link to={`/product/${p._id}`} className="row-title">{p.name}</Link>
                      <small className="rp-sub">{p.category}</small>
                    </span>
                    <span className="rp-attn-qty">{p.quantity.toLocaleString()} left</span>
                    <StatusPill qty={p.quantity} />
                  </li>
                ))}
              </ul>
              <Link to="/stock-in" className="rp-more no-print">
                <Icon name="plus" size={16} /> Restock products
              </Link>
            </>
          )}
        </section>
      </div>

      <p className="muted small rp-foot">
        Previous {kindName}: {prevRange.label}. Values use today&apos;s prices. Stock movements are recorded in this browser, so earlier periods only reflect entries made here.
      </p>
    </div>
  );
};

export default Report;
