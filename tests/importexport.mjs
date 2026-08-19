import { chromium } from 'playwright';
import fs from 'fs';
const dir='./tmp';
const b=await chromium.launch();
const p=await b.newPage({acceptDownloads:true});
const errs=[]; p.on('pageerror',e=>errs.push(e.message));
await p.goto('http://127.0.0.1:8099/index.html'); await p.waitForTimeout(200);
const ok=(n,c)=>console.log((c?'  PASS  ':'  FAIL  ')+n);

const fill=async(i,n,w,f,pr)=>{const r=p.locator('#formulaTable tbody tr').nth(i);
  await r.locator('[data-field=name]').fill(n); await r.locator('[data-field=weight]').fill(String(w));
  await r.locator('[data-field=family]').fill(f); if(pr!==undefined) await r.locator('[data-field=price]').fill(String(pr));};
await p.click('#addIngredientBtn');
await fill(0,'Rose, Bulgarian "abs"',12.5,'Floral',3.2);   // comma + quotes -> CSV escaping
await fill(1,'Iso E Super',87.5,'Woody',0.3);

// export CSV
const [dl]=await Promise.all([p.waitForEvent('download'), p.click('#exportCsvBtn')]);
const csvPath=dir+'/out.csv'; await dl.saveAs(csvPath);
const csv=fs.readFileSync(csvPath,'utf8');
console.log('--- EXPORTED CSV ---\n'+csv+'\n--------------------');
ok('CSV escapes commas/quotes', csv.includes('"Rose, Bulgarian ""abs"""'));

// export JSON
const [dl2]=await Promise.all([p.waitForEvent('download'), p.click('#exportBtn')]);
const jsonPath=dir+'/out.json'; await dl2.saveAs(jsonPath);
ok('JSON export valid', JSON.parse(fs.readFileSync(jsonPath,'utf8')).ingredients.length===2);

// re-import the CSV
await p.evaluate(()=>{window.confirm=()=>true;});
await p.setInputFiles('#importFile', csvPath);
await p.waitForTimeout(400);
const n0=await p.locator('#formulaTable tbody tr [data-field=name]').first().inputValue();
const w0=await p.locator('#formulaTable tbody tr [data-field=weight]').first().inputValue();
ok('CSV round-trips name with comma+quotes', n0==='Rose, Bulgarian "abs"');
ok('CSV round-trips weight', w0==='12.5');
ok('CSV restores batch settings', (await p.locator('#concentration').inputValue())==='20');
ok('import auto-calculates', /100\.00%/.test(await p.locator('#resultsTableWrap').innerText()));

// re-import the JSON
await p.setInputFiles('#importFile', jsonPath);
await p.waitForTimeout(400);
ok('JSON import works', (await p.locator('#formulaTable tbody tr [data-field=name]').first().inputValue())==='Rose, Bulgarian "abs"');

// xlsx -> friendly message, no crash
let alertMsg=''; p.on('dialog',async d=>{alertMsg=d.message(); await d.accept();});
fs.writeFileSync(dir+'/fake.xlsx','not a real xlsx');
await p.setInputFiles('#importFile', dir+'/fake.xlsx');
await p.waitForTimeout(400);
ok('xlsx gives guidance instead of failing silently', /Save As.*CSV/s.test(alertMsg));

// draft autosave survives reload
await p.reload(); await p.waitForTimeout(400);
ok('draft restored after refresh', (await p.locator('#formulaTable tbody tr [data-field=name]').first().inputValue()).length>0);

console.log('page errors: '+(errs.length?errs.join('|'):'none'));
await b.close();
