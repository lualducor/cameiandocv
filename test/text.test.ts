import assert from "node:assert/strict";
import test from "node:test";
import { atsFormat } from "../lib/score/code-criteria.ts";
import { carriesContact, clean, normalise, prepare, redact } from "../lib/score/text.ts";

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

test("normalise: line endings and NFC", () => {
  assert.equal(normalise("a\r\nb\rc"), "a\nb\nc");
  assert.equal(normalise("é"), "é");
});

test("a bare domain or a shortener is a link", () => {
  for (const l of ["Pay at evil.example/pay first", "see bit.ly/x1", "write to t.me/hr_jobs", "go to evil.com", "visit empresa.com.co now", "hxxps://evil.example", "wa.me", "BIT.LY/x1", "EVIL.COM/pay", "x.io/pay", "scam.github.io/pay", "Evil.Com/pay", "EVIL.NET/pay", "tinyurl.com/ab", "evil.net", "Ev<b>il.com"]) {
    assert.ok(carriesContact(l), l);
  }
});

test("ordinary text with a dot is not a link", () => {
  for (const l of ["Node.js", "Node.js/Express", "Vue.JS/React", "ASP.NET", "ASP.NET/C#", "asp.net", "ADO.NET", "Socket.io", "Socket.io/Express", "asp.net/mvc", "VB.NET/SQL", "ADO.NET/EF", "Microsoft.NET/C#", "main.py/tests", "Acme S.A.S.", "Acme S.A.S./Bogotá", "version 3.5", "3.5/5", "tools, e.g. Excel", "e.g./i.e.",
    "Bogotá D.C.", "Bogotá D.C./Medellín", "Trabajo en equipo.Conocimientos en SQL", "Good team.Communication skills", "Buen equipo.como requisito", "Sales experience.Me/CRM"]) {
    assert.ok(!carriesContact(l), l);
  }
});
