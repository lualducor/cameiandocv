import assert from "node:assert/strict";
import test from "node:test";
import { atsFormat } from "../lib/score/code-criteria.ts";
import { clean, normalise, prepare, redact } from "../lib/score/text.ts";

test("redaction: email and phone become tags", () => {
  const out = redact("Correo: ana.prueba@example.com\nTel: 300 000 0001\nWhatsApp +57 300-000-0002\nCelular: 6041234\nFijo 604 123 45 67");
  assert.match(out, /Correo: \[CORREO\]/);
  assert.equal((out.match(/\[TELÉFONO\]/g) ?? []).length, 4);
  assert.ok(!/\d{3}/.test(out), out);
});

test("redaction is idempotent", () => {
  const once = prepare("a@example.com y 300 000 0001, celular 3001234567, Teléfono: 6041234");
  assert.equal(redact(once), once);
});

test("a salary and a year are not redacted; a 10 digit id number is, as a phone would be", () => {
  const t = "Salario $1.300.000 en 2021.";
  assert.equal(redact(t), t);
  assert.equal(redact("Cédula 1234567890."), "Cédula [TELÉFONO].");
});

test("a CV that writes [CORREO] itself still gets no_email; a real tag counts as found", () => {
  const fake = prepare("Mi [CORREO] y mi [TELÉFONO] van aquí");
  assert.deepEqual(atsFormat(fake).deductions, ["no_email", "no_phone"]);
  const real = prepare("a@example.com 300 000 0001");
  assert.deepEqual(atsFormat(real).deductions, []);
});

test("clean: invisible characters, html and blank-line runs", () => {
  assert.equal(clean("a​b‮c﻿"), "abc");
  assert.equal(clean("x<b>y</b><!-- z -->w"), "xyw");
  assert.equal(clean("a\n\n\n\n\n\nb"), "a\n\n\nb");
  assert.equal(clean("[CORREO] [A_B]"), "(CORREO) (A_B)");
  assert.equal(clean("a\u00ADb\u200Ec\u200Fd\u061Ce"), "abcde");
});

test("clean: a run of angle brackets becomes a space and no word is lost; single brackets stay", () => {
  for (const [raw, want] of [
    ["<< EXPERIENCIA >>", "  EXPERIENCIA  "], ["<<EXPERIENCIA>>", " EXPERIENCIA "], [">> EXPERIENCIA <<", "  EXPERIENCIA  "], ["<<<Name>>>", " Name "],
    ["a<<<<1>>2>>b", "a 1 2 b"], ["C++: cout << nombre; cin >> edad; fin", "C++: cout   nombre; cin   edad; fin"], ["a << b\nc\nd >> e", "a   b\nc\nd   e"],
    ["a<\u200B<1>>b", "a 1 b"], ["x < 3 and y > 2", "x < 3 and y > 2"], ["<", "<"], ["", ""], ["[COR<<1>>REO] [<<CORREO>>]", "[COR 1 REO] [ CORREO ]"],
  ]) assert.equal(clean(raw), want, raw);
});

test("clean: whatever the mix of brackets, no mark is left for the prompt builders to delete", () => {
  const bits = ["<", ">", "<<", ">>", "1", "b", "/", "<b>", "\u200B", "\n", "<!--", "-->"];
  let seed = 7;
  for (let i = 0; i < 20_000; i++) {
    let raw = "";
    for (let k = 0; k < 12; k++) { seed = (seed * 48_271) % 2_147_483_647; raw += bits[seed % bits.length]; }
    assert.ok(!/<<|>>/.test(prepare(raw)), JSON.stringify(raw));
  }
});

test("marks around a label or between two phones do not hide a phone from the mask", () => {
  assert.equal(prepare("<< Teléfono >> 604 1234").trim(), "Teléfono   [TELÉFONO]");
  assert.equal(prepare("3001234567<<casa>>3109876543"), "[TELÉFONO] casa [TELÉFONO]");
  assert.equal(prepare("601 234 5678<<x>>604 123 4567"), "[TELÉFONO] x [TELÉFONO]");
  assert.equal(prepare("<<3001234567>> <<ana@correo.example>>"), " [TELÉFONO]   [CORREO] ");
});

test("normalise: line endings and NFC", () => {
  assert.equal(normalise("a\r\nb\rc"), "a\nb\nc");
  assert.equal(normalise("é"), "é");
});
