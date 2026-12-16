"use client";

export default function UploadButton({ onFile, busy, children, primary }: { onFile: (f: File) => void; busy?: boolean; children: React.ReactNode; primary?: boolean }) {
  return (
    <>
      <input
        id="cv-file"
        className="file"
        type="file"
        accept=".pdf,.docx"
        disabled={busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
      <label htmlFor="cv-file" className={`btn ${primary ? "btn-primary" : "btn-secondary"}`}>{children}</label>
    </>
  );
}
