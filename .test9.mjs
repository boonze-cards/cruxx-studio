import { readFileSync } from "node:fs";
const DB = "http://127.0.0.1:3127";
const token = "cx_s3epjeU5cX8GEzDuHOMsrCg_zfubPLEBkCkzfQfn95M";
console.log("header:", "Authorization|Bearer " + token.slice(0, 8) + "…");
const r = await fetch(DB + "/api/ping", { headers: { authorization: token } });
console.log("ping:", r.status, JSON.stringify(await r.json()));
