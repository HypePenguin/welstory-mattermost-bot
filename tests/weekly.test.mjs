import { test } from "node:test";
import assert from "node:assert/strict";
import { inferMonday, mergeWeek } from "../scripts/weekly.ts";
import { floor10Calendar } from "../scripts/floor10.ts";
import { lunch10, readSaved, sourceFor } from "../src/uploaded.ts";
import { multicampus } from "../src/gongjon.ts";
import { formatLunchMessage } from "../src/menu.ts";

const today = "20261231";
const week = { monday:"2027-01-04", fallback:false, rows:[
  {}, {도시락:["  백미밥 "],샌드위치:["샌드위치"]}, {}, {}, {샐러드:["파스타"]}
]};
const current = {days:{20261201:{},20270104:{도시락:["이전"]},20270111:{도시락:["다음"]}},fallback:true};

test("infer Monday across a new year and require corroboration", () => {
  const labels = dates => dates.map(text=>({labels:[[text,1]]}));
  assert.equal(inferMonday(labels(["1.4","1.5","1.6","1.7","1.8"]), today),week.monday);
  assert.equal(inferMonday(labels(["12.28","","12.30","12.31","1.1"]),today),"2026-12-28");
  assert.equal(inferMonday(labels(["1.4","?"]),today),"");
  assert.equal(inferMonday(labels(["1.4","1.5","1.13","1.14"]),today),"");
});
test("reviewed week replaces all five rows, preserving other upcoming dates", () => {
  const {payload,count} = mergeWeek(current,week,today);
  const {days,fallback} = readSaved(payload);
  assert.equal(count,2);
  assert.deepEqual(days["20270104"],{});
  assert.deepEqual(days["20270105"].도시락,["백미밥"]);
  assert.deepEqual(days["20270111"],current.days["20270111"]);
  assert.equal(days["20261201"],undefined);
  assert.equal(fallback,false);
});
test("invalid drafts cannot overwrite saved menus",()=>{
  for(const changes of [{monday:"2027-01-05"},{monday:"2027-02-30"},{rows:[]},
    {rows:Array(5).fill({})},{rows:Array(5).fill({도시락:["a\nb"]})},{fallback:"false"}]){
    assert.throws(()=>mergeWeek(current,{...week,...changes},today));
  }
});
test("no web requests in upload-only mode, including calendar and missing dates",async()=>{
  const saved=readSaved(mergeWeek(current,week,today).payload);
  assert.equal(sourceFor(readSaved(""),"20270105"),"empty");
  let calls=0;
  const request=async()=>{calls++;throw Error();};
  const calendar=await floor10Calendar(request)(today,["20270101"],multicampus,true,saved);
  assert.deepEqual(calendar.status.confirmed,["20270105","20270108","20270111"]);
  assert.equal(calendar.status.incomplete,false);
  const menu=await lunch10("20270105",multicampus,saved,request);
  assert.match(formatLunchMessage("20270105",[],menu).attachments.at(-1).text,/백미밥/);
  assert.equal(await lunch10("20270105","other",saved,request),undefined);
  assert.equal(await lunch10("20270113",multicampus,saved,request),undefined);
  saved.fallback=true;
  assert.equal(sourceFor(saved,"20270113"),"web");
  assert.equal(await lunch10("20270104",multicampus,saved,request),undefined);
  assert.equal(calls,0);
});
