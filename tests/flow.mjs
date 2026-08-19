import { chromium } from 'playwright';
const b=await chromium.launch(); const p=await b.newPage({viewport:{width:1100,height:900}});
const errs=[]; p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
p.on('console',m=>{if(m.type()==='error')errs.push('CONSOLE: '+m.text());});
const ok=(n,c)=>{console.log((c?'  PASS  ':'  FAIL  ')+n); if(!c) process.exitCode=1;};

await p.goto('http://127.0.0.1:8099/index.html'); await p.waitForTimeout(300);
await p.evaluate(()=>{window.confirm=()=>true;});

const fields=()=>p.locator('.modal-form input, .modal-form textarea, .modal-form select');
async function fillModal(vals){ const f=fields(); for(let i=0;i<vals.length;i++){ if(vals[i]===null) continue; await f.nth(i).fill(String(vals[i])); } }
async function submitModal(){ await p.locator('.modal-form button[type=submit]').click(); await p.waitForTimeout(350); }

const fill=async(i,n,w,f,pr)=>{const r=p.locator('#formulaTable tbody tr').nth(i);
 await r.locator('[data-field=name]').fill(n); await r.locator('[data-field=weight]').fill(String(w));
 await r.locator('[data-field=family]').fill(f); if(pr!==undefined) await r.locator('[data-field=price]').fill(String(pr));};

console.log('== 1. Save a formula as Mod 1 ==');
await p.click('#addIngredientBtn'); await p.click('#addIngredientBtn');
await fill(0,'Hedione HC',40,'Floral',0.5);
await fill(1,'Iso E Super',55,'Woody',0.3);
await fill(2,'Ambroxan',0.05,'Amber',12);
await p.click('#saveBtn'); await p.waitForTimeout(250);
await fillModal(['Rose No.1','First attempt — quite woody.','Try more floral lift.']);
await submitModal();
ok('formula created with Mod 1', await p.evaluate(()=>Store.listFormulas().length===1 && Store.listFormulas()[0].versions.length===1));
ok('legacy key dual-written', await p.evaluate(()=>!!localStorage.getItem('formula_Rose No.1')));
ok('context bar shows what is being edited', /Rose No\.1/.test(await p.locator('#contextBar').innerText()));

console.log('== 2. Save a second version ==');
await fill(0,'Hedione HC',52,'Floral',0.5);
await p.click('#saveBtn'); await p.waitForTimeout(250);
await fillModal(['Rose No.1','Pushed hedione up for lift.','Check the base holds.']);
await submitModal();
ok('second version added as Mod 2', await p.evaluate(()=>{const f=Store.listFormulas()[0];return f.versions.length===2 && f.versions[1].label==='Mod 2';}));

console.log('== 3. Formulas tab + version diff ==');
await p.click('[data-tab="formulas"]'); await p.waitForTimeout(300);
ok('formula listed', /Rose No\.1/.test(await p.locator('#formulasView').innerText()));
ok('shows 2 mods', /2 mods/.test(await p.locator('#formulasView').innerText()));
ok('next-time advice surfaced', /Next time, try/.test(await p.locator('#formulasView').innerText()));
const cmp=p.locator('#formulasView button:has-text("Compare")');
await cmp.nth(0).click(); await p.waitForTimeout(200);
await p.locator('#formulasView button:has-text("Compare")').nth(1).click(); await p.waitForTimeout(300);
const diff=await p.locator('.compare').innerText();
console.log('--- DIFF ---\n'+diff+'\n------------');
ok('diff shows Hedione changed', /Hedione HC/.test(diff) && /changed/.test(diff));
ok('diff shows a percentage delta', /[+-]\d+\.\d+%/.test(diff));

console.log('== 4. Start a batch ==');
await p.locator('#formulasView button:has-text("Start batch")').first().click(); await p.waitForTimeout(300);
const modalText=await p.locator('.modal').innerText();
ok('batch modal shows the next-time note up front', /Next time, try/.test(modalText));
const f=fields();
ok('batch code prefilled', (await f.nth(0).inputValue()).startsWith('ROSENO'));
await submitModal();
ok('batch created', await p.evaluate(()=>Store.listBatches().length===1));
ok('batch detail open', /ROSENO/.test(await p.locator('#batchesView').innerText()));
const detail=await p.locator('#batchesView').innerText();
ok('weigh sheet rendered', /Weigh sheet/i.test(detail));
ok('carrier shown on batch', /Carrier/i.test(detail));
ok('maceration countdown shown', /Macerating|days left/i.test(detail));

console.log('== 5. Bench mode ==');
await p.click('button:has-text("Bench mode")'); await p.waitForTimeout(300);
ok('bench overlay open', await p.locator('.bench').isVisible());
const step1=await p.locator('.bench-body').innerText();
console.log('--- BENCH STEP 1 ---\n'+step1+'\n--------------------');
ok('bench shows material 1 of 3', /Material 1 of 3/i.test(step1));
ok('bench shows a big number', /\d+\.\d{3}/.test(step1));
ok('bench shows cumulative reading', /Scale should read/.test(step1));
await p.click('.bench-confirm'); await p.waitForTimeout(250);
ok('advances to material 2', /Material 2 of 3/i.test(await p.locator('.bench-body').innerText()));
await p.click('.bench-confirm'); await p.waitForTimeout(200);
await p.click('.bench-confirm'); await p.waitForTimeout(200);
ok('reaches alcohol step', /alcohol/i.test(await p.locator('.bench-body').innerText()));
await p.click('.bench-confirm'); await p.waitForTimeout(200);
ok('shows completion with drift', /Batch complete/.test(await p.locator('.bench-body').innerText()));
await p.click('.bench-confirm'); await p.waitForTimeout(300);
ok('weighed progress persisted', await p.evaluate(()=>Object.keys(Store.listBatches()[0].weighed).length===3));

console.log('== 6. Evaluations ==');
await p.locator('.chip:has-text("10 minutes")').click(); await p.waitForTimeout(250);
await fillModal([null,'Citrus bright but vanishes fast.','4']);
await submitModal();
ok('evaluation saved', await p.evaluate(()=>Store.listBatches()[0].evaluations.length===1));
ok('evaluation shows in timeline', /Citrus bright/.test(await p.locator('#batchesView').innerText()));
ok('rating shown', /4\/5/.test(await p.locator('#batchesView').innerText()));

console.log('== 7. Next-time note resurfaces on the NEXT batch ==');
const nt=p.locator('#batchesView textarea').first();
await nt.fill('Cut the aldehyde by half — too sharp.');
await p.click('button:has-text("Save notes")'); await p.waitForTimeout(300);
await p.click('[data-tab="formulas"]'); await p.waitForTimeout(300);
await p.locator('#formulasView button:has-text("Start batch")').first().click(); await p.waitForTimeout(300);
const m2=await p.locator('.modal').innerText();
ok('new batch modal shows the note from the LAST batch', /Cut the aldehyde by half/.test(m2));
await p.locator('.modal-form button:has-text("Cancel")').click(); await p.waitForTimeout(200);

console.log('== 8. Ingredient library + autocomplete ==');
await p.click('[data-tab="library"]'); await p.waitForTimeout(300);
const lib=await p.locator('#libraryView').innerText();
ok('materials auto-collected from formulas', /Hedione HC/.test(lib) && /Iso E Super/.test(lib) && /Ambroxan/.test(lib));
ok('family remembered', /Floral/.test(lib));
ok('price remembered', /\$0\.5/.test(lib));
await p.click('[data-tab="calculator"]'); await p.waitForTimeout(200);
ok('datalist populated for autocomplete', await p.evaluate(()=>document.querySelectorAll('#ingredientList option').length>=3));
await p.click('#clearBtn'); await p.waitForTimeout(200);
const r0=p.locator('#formulaTable tbody tr').nth(0);
await r0.locator('[data-field=name]').fill('Ambroxan');
await r0.locator('[data-field=name]').dispatchEvent('change'); await p.waitForTimeout(200);
ok('autocomplete fills family', (await r0.locator('[data-field=family]').inputValue())==='Amber');
ok('autocomplete fills price', (await r0.locator('[data-field=price]').inputValue())==='12');

console.log('== 9. Backup ==');
await p.click('[data-tab="data"]'); await p.waitForTimeout(300);
const dv=await p.locator('#dataView').innerText();
ok('data panel shows counts', /Formulas/i.test(dv) && /Batches/i.test(dv));
ok('warns about browser-only storage', /this browser only/i.test(dv));
const [dl]=await Promise.all([p.waitForEvent('download'), p.click('button:has-text("Download backup")')]);
const path='./tmp/backup.json';
await dl.saveAs(path);
const fs=await import('fs');
const bk=JSON.parse(fs.readFileSync(path,'utf8'));
ok('backup contains formulas, batches and library',
   Object.keys(bk.data.formulas).length===1 && Object.keys(bk.data.batches).length===1 && Object.keys(bk.data.ingredients).length>=3);

console.log('== 10. Survives reload ==');
await p.reload(); await p.waitForTimeout(500);
ok('data persists across reload', await p.evaluate(()=>Store.listFormulas().length===1 && Store.listBatches().length===1));

console.log('\npage errors: '+(errs.length?'\n'+errs.join('\n'):'none'));
ok('no console/page errors', errs.length===0);
await b.close();
