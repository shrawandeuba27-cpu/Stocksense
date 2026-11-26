import { useState } from "react";

// Grouped bar chart of units received vs issued.
// data = [{ label, name, in, out }]  (label = axis text, name = full text for the tooltip)
// Bars are focusable and show a tooltip on hover, focus or tap, and the numbers
// are always readable, so meaning never depends on colour alone.

const W = 720;
const H = 360;
const LEFT = 40;
const RIGHT = 8;
const TOP = 14;
const BASE = 320;

// 4 even gridline steps with a "round" step size (1, 2 or 5 x 10^k)
const niceScale = (v) => {
  const need = Math.max(v, 4) / 4;
  const pow = 10 ** Math.floor(Math.log10(need));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= need);
  return { step, max: step * 4 };
};

// bar with rounded top corners only
const barPath = (x, y, w, h, r) => {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
};

const MovementChart = ({ data, labelEvery = 1, title }) => {
  const [active, setActive] = useState(null);
  const { step, max } = niceScale(Math.max(0, ...data.map((d) => Math.max(d.in, d.out))));
  const slot = (W - LEFT - RIGHT) / data.length;
  const gw = Math.min(slot * 0.74, 44);
  const bw = Math.max(3, gw / 2 - 1);
  const y = (v) => BASE - (v / max) * (BASE - TOP);
  const empty = data.every((d) => d.in === 0 && d.out === 0);
  const showValues = data.length <= 10;
  const barH = (v) => (v > 0 ? Math.max(2, BASE - y(v)) : 0);
  const on = active === null ? null : data[active];
  const cx = (i) => LEFT + i * slot + slot / 2;

  return (
    <>
    <div className="rp-chart-scroll">
    <div className="rp-chart" onMouseLeave={() => setActive(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={title}>
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i}>
            <line x1={LEFT} x2={W - RIGHT} y1={y(step * i)} y2={y(step * i)} className={i === 0 ? "rp-base-line" : "grid-line"} />
            <text x={LEFT - 8} y={y(step * i) + 4} textAnchor="end" className="axis-text">
              {(step * i).toLocaleString()}
            </text>
          </g>
        ))}

        {data.map((d, i) => {
          const x = cx(i);
          const net = d.in - d.out;
          return (
            <g
              key={i}
              tabIndex={0}
              role="img"
              aria-label={`${d.name}: ${d.in} received, ${d.out} issued, net ${net > 0 ? "+" : ""}${net}`}
              className={active === i ? "rp-col on" : "rp-col"}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              onClick={() => setActive(i)}
            >
              <rect x={x - slot / 2} y={TOP - 6} width={slot} height={BASE - TOP + 6} className="rp-hit" />
              {d.in > 0 ? <path d={barPath(x - bw - 1, y(d.in), bw, barH(d.in), 3)} className="bar-in" /> : null}
              {d.out > 0 ? <path d={barPath(x + 1, y(d.out), bw, barH(d.out), 3)} className="bar-out" /> : null}
              {showValues && d.in > 0 ? <text x={x - bw / 2 - 1} y={y(d.in) - 5} textAnchor="middle" className="val-text">{d.in}</text> : null}
              {showValues && d.out > 0 ? <text x={x + bw / 2 + 1} y={y(d.out) - 5} textAnchor="middle" className="val-text">{d.out}</text> : null}
              {i % labelEvery === 0 ? <text x={x} y={BASE + 20} textAnchor="middle" className="axis-text">{d.label}</text> : null}
            </g>
          );
        })}
      </svg>

      {on ? (
        <div
          className="rp-tip"
          role="status"
          style={{ left: `${Math.min(86, Math.max(14, (cx(active) / W) * 100))}%` }}
        >
          <strong>{on.name}</strong>
          <span><i className="swatch sw-in" /> Received <b>{on.in.toLocaleString()}</b></span>
          <span><i className="swatch sw-out" /> Issued <b>{on.out.toLocaleString()}</b></span>
          <span className="rp-tip-net">Net {on.in - on.out > 0 ? "+" : on.in - on.out < 0 ? "−" : ""}{Math.abs(on.in - on.out).toLocaleString()}</span>
        </div>
      ) : null}

      {empty ? <p className="chart-empty muted">No stock movements in this period.</p> : null}
    </div>
    </div>
    <p className="rp-hint">Scroll sideways to see the full period.</p>
    </>
  );
};

export default MovementChart;
