import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/score/route.ts";
import { SAMPLE_CV_TEXT, SAMPLE_CV_TEXT_EN } from "../app/lib/sample-cv.ts";
import { ERROR_MODEL } from "../lib/score/constants.ts";
import { toolReply, withBedrock } from "./helpers.ts";

const post = (ip: string, body: string) => POST(new Request("http://x/api/score", { method: "POST", body, headers: { "x-forwarded-for": ip } }));

test("/api/score: the error text follows the CV's language (English CV, Spanish CV, unknown)", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    const bad = async () => toolReply({ nonsense: true });
    const en = await withBedrock(bad, () => post("err-en", SAMPLE_CV_TEXT_EN));
    assert.equal(en.status, 502);
    assert.match((await en.json()).error, /^We could not compute your result/);
    assert.equal(en.headers.get("Content-Language"), "en");
    const es = await withBedrock(bad, () => post("err-es", SAMPLE_CV_TEXT));
    assert.deepEqual(await es.json(), { error: ERROR_MODEL });
    assert.equal(es.headers.get("Content-Language"), "es");
    const unknown = await post("err-unk", "hi");
    assert.equal(unknown.status, 400);
    assert.equal((await unknown.json()).error.startsWith("El texto es muy corto"), true); // language not known: Spanish, as before
  } finally {
    console.error = quiet;
  }
});
