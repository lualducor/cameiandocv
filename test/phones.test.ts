import assert from "node:assert/strict";
import test from "node:test";
import { prepare } from "../lib/score/text.ts";

const masked = [
  "Teléfono (+57) 1 2345678", "Mobile: 07700 900123", "020 7946 0958", "Tel: 601 234 5678", "601 234 5678", "(601) 234-5678", "(1) 234 5678",
  "Tel (1) 234 5678", "Celular 300 123 4567", "Móvil: +57 310 555 1234", "WhatsApp: 3001234567", "Phone: 555 0132", "Cell 415.555.0132", "Cel: 234 5678",
  "07700 900 123", "07700900123", "0161 496 0123", "0161-496-0123", "01632 960001", "+44 20 7946 0958", "+44 (0)20 7946 0958", "+44 7700 900123",
  "(+44) 20 7946 0958", "(415) 555-0132", "(415)555-0132", "415-555-0132", "415 555 0132", "415.555.0132", "+1 (415) 555-0132", "+1 415 555 0132",
  "+34 612 345 678", "300-123-4567", "300 123 4567", "3001234567", "Tel. 2345678", "Fijo: (601) 2345678", "Phone: (020) 7946 0958",
  "612345678", "(604) 444 55 66", "(1) 234 56 78", "4155550132", "Contacto: 612345678", "call: 4155550132", "55 1234 5678", "34 612 345 678", "El 612345678 es mi número personal.",
  "My number is 4155550132, text first.", "612 345 678", "612-345-678", "5512345678", "Contact 4155550132", "Llamar 612345678", "Ph 4155550132",
  "+57 300 123 4567", "+57.300.123.4567", "+57-300-123-4567", "300 123 4567", "300.123.4567", "300-123-4567", "Fijo: 2345678", "Fijo: 612.345.678",
  "Salario fijo. Celular 612.345.678", "Cel $ 612.345.678", "Contacto: 601 234 5678", "Salario: 300 123 4567", "$ 3001234567",
  "M: 2345678", "T: 2345678", "Tel. 601 5551234", "91 123 45 67", "06 12 34 56 78", "+34612345678", "(34) 612 345 678",
];
const kept = [
  "2019 - 2023", "2019-2023", "(2019 - 2023)", "Jan 2019 - Present", "$ 1.200.000", "$1.200.000.000", "45,000", "COP 350.000.000", "1,200 tickets", "350 000 usuarios",
  "45% growth", "Grew sales 120% in 2021", "Served 20000 users in 2020", "Python 3.11", "ISO 9001:2015", "Cell: 2019 - 2023",
  "Mobile applications developed in 2022", "Reduced time from 12 to 8 days (2020 2021 2022)",
  "$ 2.500.000", "Salario Fijo: $1.750.905", "Salario Fijo: $1750905", "Salario Fijo: 1.750.905 (44 horas)", "Fijo: $1.423.500 + 100.000",
  "Contacto: $2.500.000", "Fijo 1.750.905 pesos", "Fijo COP 3.500.000", "Fijo 2.500.000 SMMLV", "Salario: 3.100.000 3.500.000", "Salario: $1'750.905 - 2.000.000",
  "35%", "$1,250,000", "COP 12.500.000", "team of 12", "SW1A 1AA", "ZIP 78701", "C.P. 06600", "12/03/2024", "2024-03-12", "1,200", "3.5 s to 1.2 s", "ISO 27001",
  "Calle 100 # 15-20", "150,000", "10-15 years", "Q3 2023", "1000000 pesos", "25,000,000", "12.4.1", "4500",
  "$ 350000000", "COP 350000000", "350000000 pesos", "123456789%", "1.200.000.000", "2019-03-01 - 2021-05-01", "01/02/2020 - 03/04/2021", "Jan 2019 - Present",
];

for (const p of masked) {
  test(`phone masked: ${p}`, () => {
    const out = prepare(`Contacto ${p} fin`);
    assert.ok(out.includes("[TELÉFONO]"), out);
    assert.ok(!/\d{3}/.test(out), `digits left: ${out}`);
  });
}
for (const k of kept) {
  test(`not a phone: ${k}`, () => assert.ok(!prepare(`Logro ${k} fin`).includes("[TELÉFONO]"), prepare(k)));
}

// non-breaking, figure, narrow and thin spaces, soft hyphen, every Unicode dash and the minus sign
const SEPARATORS = ["\u00A0", "\u2007", "\u202F", "\u2009", "\u00AD", "\u058A", "\u2010", "\u2011", "\u2012", "\u2013", "\u2014", "\u2015", "\u2212", "\u2E3A", "\uFE63", "\uFF0D"];
const code = (s: string) => `U+${s.codePointAt(0)!.toString(16)}`;

test("phones with any space, hyphen or dash are masked, in every shape", () => {
  for (const s of SEPARATORS) {
    for (const p of ["300 123 4567", "+57 300 123 4567", "07700 900123", "(415) 555 0132", "+34 612 345 678", "612 345 678", "Phone: 555 0132", "Tel. 601 5551234"]) {
      const out = prepare(`Contacto ${p.replaceAll(" ", s)} fin`);
      assert.ok(out.includes("[TELÉFONO]") && !/\d{3}/.test(out), `${code(s)} ${p}: ${out}`);
    }
  }
});

test("year ranges, salary ranges and dates with those separators are not phones", () => {
  const ranges = ["2019 ~ 2023", "2019~2023", "Cell: 2019~2023", "(2015~2019) (2020~2023)", "$1.750.905~2.000.000", "$ 1.750.905 ~ $ 2.000.000", "Salario: 1.750.905~2.000.000",
    "Fijo: 1.750.905~2.000.000 pesos", "COP 3.000.000~4.500.000", "$3000000~4000000", "2024~03~12", "2019~03~01 ~ 2021~05~01", "01/02/2020~03/04/2021", "Jan 2019~Present"];
  // U+00AD is invisible and removed, so it is not a way to write a range
  for (const s of SEPARATORS.filter((x) => x !== "\u00AD")) {
    for (const r of ranges.map((x) => x.replaceAll("~", s))) assert.ok(!prepare(`Logro ${r} fin`).includes("[TELÉFONO]"), `${code(s)} ${prepare(r)}`);
  }
});

test("phones with tabs, full-width or Arabic digits are masked", () => {
  for (const p of ["300\t123\t4567", "\uFF13\uFF10\uFF10 \uFF11\uFF12\uFF13 \uFF14\uFF15\uFF16\uFF17", "\u0663\u0660\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667", "\u06F3\u06F0\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7"]) {
    const out = prepare(`Contacto ${p} fin`);
    assert.ok(out.includes("[TELÉFONO]"), out);
  }
  for (const k of ["2019\t2023", "2019\t-\t2023", "12/03/2024\t2024-03-12", "$\t1.750.905", "Salario:\t1.750.905\t2.000.000", "\uFF12\uFF10\uFF11\uFF19-\uFF12\uFF10\uFF12\uFF13"]) assert.ok(!prepare(k).includes("[TELÉFONO]"), prepare(k));
});

test("a range of two amounts in millions, tight or spaced, stays visible", () => {
  for (const r of ["5.000.000–7.000.000", "5.000.000-7.000.000", "5.000.000 — 7.000.000", "1.200.000.000‑1.500.000.000"]) assert.equal(prepare(`Presupuesto de ${r} anual`), `Presupuesto de ${r} anual`);
});

test("a salary word or a currency on another line does not make a phone money", () => {
  for (const cv of ["Salario\nFijo: 2.345.678", "Contacto: 2.345.678\nCOP 2.500.000", "COP\nContacto 2.345.678"]) assert.ok(!prepare(cv).includes("2.345.678"), cv);
});

test("a labelled short phone joined to a longer number masks both", () => {
  for (const s of ["-", " - ", " – ", " — ", "\t", "\u00A0"]) {
    const out = prepare(`Tel: 234 5678${s}6012345678 fin`);
    assert.ok(!/234|601/.test(out), `${JSON.stringify(s)} ${out}`);
  }
});
