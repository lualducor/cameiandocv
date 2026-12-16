import type { Part } from "../lib/fix";

/** The correction mark: the wrong word struck through, the fix beside it underlined in the pen colour. */
export default function Marked({ parts }: { parts: Part[] }) {
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          {i > 0 && " "}
          {p.k === "del" ? <del className="mk-del">{p.t}</del> : p.k === "ins" ? <ins className="mk-ins">{p.t}</ins> : p.t}
        </span>
      ))}
    </>
  );
}
