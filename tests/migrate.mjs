import { chromium } from 'playwright';
const b=await chromium.launch(); const p=await b.newPage();
const errs=[]; p.on('pageerror',e=>errs.push(e.message));
const ok=(n,c)=>{console.log((c?'  PASS  ':'  FAIL  ')+n); if(!c) process.exitCode=1;};

// Seed the browser with data as if written by the ORIGINAL Phase 1 app,
// BEFORE the new code ever runs.
await p.goto('http://127.0.0.1:8099/index.html');
await p.evaluate(()=>{
  localStorage.clear();
  const mk=(n,ings)=>localStorage.setItem('formula_'+n, JSON.stringify({
    batchSize:'50',concentration:'20',dilutionThreshold:'0.01',dilutionPercentage:'10',ingredients:ings}));
  mk('Amber Trial',[{name:'Ambroxan',weight:'8',family:'Amber',price:'12'},{name:'Iso E Super',weight:'60',family:'Woody',price:'0.3'}]);
  mk('Citrus Cologne',[{name:'Bergamot',weight:'35',family:'Citrus',price:'0.9'},{name:'Hedione HC',weight:'40',family:'Floral',price:'0.5'}]);
  mk('Rose Study',[{name:'Rose Oxide',weight:'2',family:'Floral',price:'8'}]);
});
await p.reload(); await p.waitForTimeout(600);

console.log('== Migration of pre-existing saved formulas ==');
const names=await p.evaluate(()=>Store.listFormulas().map(f=>f.name));
console.log('  migrated: '+JSON.stringify(names));
ok('all 3 legacy formulas migrated', names.length===3);
ok('each got a Mod 1', await p.evaluate(()=>Store.listFormulas().every(f=>f.versions.length===1 && f.versions[0].label==='Mod 1')));
ok('ingredients preserved exactly', await p.evaluate(()=>{
  const f=Store.listFormulas().find(f=>f.name==='Amber Trial');
  return f.versions[0].ingredients.length===2 && f.versions[0].ingredients[0].name==='Ambroxan' && f.versions[0].ingredients[0].weight==='8';
}));
ok('settings preserved', await p.evaluate(()=>Store.listFormulas()[0].versions[0].settings.concentration==='20'));
ok('library auto-populated from migration', await p.evaluate(()=>Store.listIngredients().length>=5));
ok('ORIGINAL formula_ keys left untouched as backup', await p.evaluate(()=>
  ['formula_Amber Trial','formula_Citrus Cologne','formula_Rose Study'].every(k=>!!localStorage.getItem(k))));
ok('dropdown lists them', (await p.locator('#savedFormulasDropdown option').count())===4);
ok('migration is idempotent (no duplicates on reload)', await (async()=>{
  await p.reload(); await p.waitForTimeout(500);
  return await p.evaluate(()=>Store.listFormulas().length===3);
})());
ok('loading a migrated formula works', await (async()=>{
  await p.selectOption('#savedFormulasDropdown','Rose Study'); await p.waitForTimeout(300);
  return (await p.locator('#formulaTable tbody tr [data-field=name]').first().inputValue())==='Rose Oxide';
})());
ok('and it still calculates', await (async()=>{
  await p.click('#calculateBtn'); await p.waitForTimeout(200);
  return /10\.000 g/.test(await p.locator('#summary').innerText());
})());

console.log('\n== Mobile layout ==');
const m=await b.newPage({viewport:{width:375,height:812}});
await m.goto('http://127.0.0.1:8099/index.html'); await m.waitForTimeout(500);
ok('no horizontal overflow on calculator', !(await m.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1)));
for (const t of ['formulas','batches','library','data']) {
  await m.click(`[data-tab="${t}"]`); await m.waitForTimeout(250);
  ok('no horizontal overflow on '+t, !(await m.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1)));
}
console.log('\npage errors: '+(errs.length?errs.join('|'):'none'));
ok('no page errors', errs.length===0);
await b.close();
