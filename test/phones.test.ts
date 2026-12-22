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

test("a salary word or a currency on another line does not make a phone money", () => {
  for (const cv of ["Salario\nFijo: 2.345.678", "Contacto: 2.345.678\nCOP 2.500.000", "COP\nContacto 2.345.678"]) assert.ok(!prepare(cv).includes("2.345.678"), cv);
});
