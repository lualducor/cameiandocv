type Seg = { max: number; points: number };

/** The hundred-point bar: one segment per criterion, as wide as its maximum, filled to the points earned. */
export default function ScoreBar({ items, label, large }: { items: Seg[]; label: string; large?: boolean }) {
  return (
    <div role="img" aria-label={label} className={`scorebar${large ? " large" : ""}`}>
      {items.map((s, i) => (
        <span key={i} className="seg" style={{ flexGrow: s.max }}>
          <span className="fill" style={{ width: `${Math.max(0, Math.min(1, s.points / s.max)) * 100}%` }} />
        </span>
      ))}
    </div>
  );
}
