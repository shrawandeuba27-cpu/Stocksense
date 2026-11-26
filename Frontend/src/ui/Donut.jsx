// Ring chart for category share. items = [{ name, value }]; colours come from `colors` by index.
// The legend (with percentages) is drawn by the page, so the ring is never the only source of meaning.
const R = 54;
const C = 2 * Math.PI * R;

const Donut = ({ items, colors, centerTop, centerBottom, title }) => {
  const total = items.reduce((s, i) => s + i.value, 0);
  let offset = 0;
  return (
    <svg className="rp-donut" viewBox="0 0 140 140" role="img" aria-label={title}>
      <circle cx="70" cy="70" r={R} fill="none" strokeWidth="16" className="rp-donut-track" />
      {total > 0
        ? items.map((it, i) => {
            const len = (it.value / total) * C;
            const seg = (
              <circle
                key={it.name}
                cx="70"
                cy="70"
                r={R}
                fill="none"
                strokeWidth="16"
                stroke={colors[i % colors.length]}
                strokeDasharray={`${Math.max(0, len - (items.length > 1 ? 2 : 0))} ${C}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 70 70)"
              />
            );
            offset += len;
            return seg;
          })
        : null}
      <text x="70" y="66" textAnchor="middle" className="rp-donut-top">{centerTop}</text>
      <text x="70" y="85" textAnchor="middle" className="rp-donut-bottom">{centerBottom}</text>
    </svg>
  );
};

export default Donut;
