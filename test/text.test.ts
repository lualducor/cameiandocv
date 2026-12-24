import assert from "node:assert/strict";
import test from "node:test";
import { atsFormat } from "../lib/score/code-criteria.ts";
import { breakMarks, carriesContact, clean, normalise, prepare, redact } from "../lib/score/text.ts";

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

test("clean: a comment is removed, and an unclosed one before it stays", () => {
  assert.equal(clean("a<!-- x\ny -->b<!---->c"), "abc");
  assert.equal(clean("a <!-- b <!-- c --> d"), "a <!-- b  d");
});

test("marks: no double bracket leaves prepare, whatever stands between, and no word is lost", () => {
  let seed = 7;
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 20_000; i++) {
    const s = Array.from({ length: next(24) }, () => ["<", "<", ">", ">", "<<", ">>", "a", "1", "\n", "<b>", "<!--", "-->"][next(12)]).join("");
    assert.doesNotMatch(prepare(s), /<<|>>/, JSON.stringify(s)); // nothing is left for a later step to change
  }
  assert.deepEqual(prepare("<<Proyecto Alfa>> y << EXPERIENCIA >>\nuna << sola\nlínea\nal final >> fin").split(/\s+/).filter(Boolean),
    ["Proyecto", "Alfa", "y", "EXPERIENCIA", "una", "sola", "línea", "al", "final", "fin"]);
  assert.equal(prepare("a < b, c > d, x <- y"), "a < b, c > d, x <- y");
  assert.equal(prepare(">> Atendí clientes\n  >> Cerré la caja"), "- Atendí clientes\n  - Cerré la caja");
});

test("a phone or an e-mail split by marks is never joined; a whole one next to marks is masked", () => {
  for (const s of ["300<<1>>1234567", "300<<x>>1234567", "300<<FIN:x>>1234567", "300<<<<x>>y>>1234567", "300<<>>123<<x>>4567", "300<<<b>x>>1234567", "300<\u200B<x>>1234567", "300<<a\nb>>1234567", "300<<1234567", "300>>1234567", "ana<<x>>@correo.example", "ana@cor<<x>>reo.example"]) {
    assert.doesNotMatch(prepare(s), /3001234567|ana@correo/, s);
    assert.equal(breakMarks(prepare(s)), prepare(s), s);
  }
  for (const [s, want] of [["<< Teléfono >> 604 1234", "Teléfono [TELÉFONO]"], ["3001234567<<casa>>3109876543", "[TELÉFONO] casa [TELÉFONO]"], ["601 234 5678<<x>>604 123 4567", "[TELÉFONO] x [TELÉFONO]"], ["<<ana@correo.example>>", "[CORREO]"]]) {
    assert.equal(prepare(s).replace(/\s+/g, " ").trim(), want);
  }
  assert.doesNotMatch(prepare("[COR<<1>>REO] [COR<<>>REO]"), /\[CORREO\]/); // no forged tag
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

test("contact data cut by a line end, or set in wide letters, is masked whole", () => {
  for (const [text, want] of [
    ["ana.prueba@e\nxample.com", "[CORREO]"], ["Contacto\n\nana.prueba@e\n\nxample.com\n\nBogotá", "Contacto\n\n[CORREO]\n\nBogotá"], ["ana.prue\nba@exampl\ne.com", "[CORREO]"],
    ["ana.prueba\n@example.com", "[CORREO]"], ["ana@example\n.com", "[CORREO]"], ["ana@example.\ncom", "[CORREO]"], ["Correo: ana.prue\nba@example.com", "Correo: [CORREO]"], ["ANA@EXAM\nPLE.COM", "[CORREO]"],
    ["300 000\n0001", "[TELÉFONO]"], ["+57 300 000\n\n0001\nBogotá", "[TELÉFONO]\nBogotá"], ["(601) 000\n0006", "[TELÉFONO]"], ["Tel: 234\n5678", "Tel: [TELÉFONO]"], ["Llamar al 300 000\n0001 en la tarde", "Llamar al [TELÉFONO] en la tarde"],
    ["a n a . p r u e b a @ e x a m p l e . c o m", "[CORREO]"], ["Correo: a n a @ e x a m p l e . c o m", "Correo: [CORREO]"], ["a n a @ e x a\nm p l e . c o m", "[CORREO]"], ["+ 5 7 ( 3 0 0 ) 0 0 0 0 0 0 4", "[TELÉFONO]"],
  ]) assert.equal(prepare(text), want, JSON.stringify(text));
});

test("lines that are not cut contact data stay as they are", () => {
  for (const t of ["Ventas 2019\n2020 fue mejor", "120\n350\n4500", "Ventas: 120 350\n4500 unidades", "$ 300 000\n0000", "Salario 300 000\n0000 pesos", "Atendí 300\n5000000 de pesos", "C.C. 1020\n345678", "Cédula 10 203\n45678",
    "2019 - 2020\n2021 - 2022", "- 2019\n- 2020", "Premios 2016\n- 2017: mejor vendedora", "Logré 45 %\n300 clientes", "1 2 3 4 5 6 7 8", "a b c d e f g h i", "• • • • • • • •", "x . y . z . w . q", "S I N O P S I S G E N E R A L", "Twitter: @ana\nNode.js"]) {
    assert.equal(prepare(t), t);
  }
  for (const line of ["2019", "Perfil", "Node.js", "node.js", "300 000 0001", "3000000001", "Ana Prueba"]) { // the line above or below a whole address is not part of it
    assert.equal(prepare(`${line}\nana@example.com\n${line}`), `${prepare(line)}\n[CORREO]\n${prepare(line)}`, line);
  }
});

test("wide headings, Word's own bullets and a date range cut by a line end are read", () => {
  assert.equal(normalise("E X P E R I E N C I A L A B O R A L"), "Experiencia laboral");
  assert.equal(normalise("\uF0B7 Atendí\n\uF0A7 Vendí\n\uF095 300"), "• Atendí\n• Vendí\n\uF095 300");
  assert.equal(normalise("Cajera, 2022 -\n\nActualidad"), "Cajera, 2022 - Actualidad");
  assert.equal(normalise("Cajera, 2022\n- Actualidad"), "Cajera, 2022 - Actualidad");
  assert.equal(normalise("Cajera, 2018\n- 2020\n• Vendí"), "Cajera, 2018 - 2020\n• Vendí");
});

test("a figure at a line end is not joined to the dates below it", () => {
  for (const t of ["Personas a cargo: 35\n2012-2019", "Lideré un equipo de 32\n\n2019-2023", "Reduje costos en 30\n2015–2018 Auxiliar", "Ana Prueba, 35\n2020-2024 Vendedora", "Equipo de 35\n03-2019 - 05-2021", "Equipo de 350\n2019 -"]) assert.equal(prepare(t), t);
  for (const t of ["Cel 300\n123-4567", "Tel 300 123\n45-67", "Cel 300 201\n2019"]) assert.match(prepare(t), /^(?:Cel|Tel) \[TELÉFONO\]$/, t); // still one phone
});

test("a bullet that starts with Present or Actual is not the end of the date above", () => {
  for (const t of ["Cashier, Sample Store, Jan 2015 - Mar 2018\n- Present monthly figures to the owner", "Cajera, 2015 - 2018\n- Presente informes al dueño", "Cajera, 2018\n- Actual jefe de turno", "Cajera, 2018\n- Actualidad: jefa"]) assert.equal(prepare(t), t);
  for (const end of ["Actualidad", "Presente.", "Present (2 years)", "Actualidad, Bogotá", "Actualidad | Bogotá"]) assert.equal(prepare(`Cajera, 2018\n- ${end}`), `Cajera, 2018 - ${end}`);
});

test("a mobile set in wide letters is masked with its separators", () => {
  for (const t of ["3 0 0 1 2 3 4 5 6 7", "3 0 0 - 1 2 3 - 4 5 6 7", "3 0 0 . 1 2 3 . 4 5 6 7"]) assert.equal(prepare(t), "[TELÉFONO]", t);
});

test("a handle does not take the word above it, and a site above an address stays", () => {
  for (const t of ["Instagram\n@ana.disena", "Excel\n@ana.disena"]) assert.equal(prepare(t), t);
  for (const t of ["ana\n@example.com", "ana\n@example.com.co", "ana\n@example.tech"]) assert.equal(prepare(t), "[CORREO]", t);
  for (const site of ["anaprueba.design", "ana-prueba.vercel.app"]) assert.equal(prepare(`${site}\nana@example.com`), `${site}\n[CORREO]`);
});
