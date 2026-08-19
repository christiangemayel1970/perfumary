import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage();
const errs=[]; p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
p.on('console',m=>{if(m.type()==='error')errs.push('CONSOLE: '+m.text());});
const ok=(n,c)=>{console.log((c?'  PASS  ':'  FAIL  ')+n); if(!c) process.exitCode=1;};

await p.goto('http://127.0.0.1:8099/index.html'); await p.waitForTimeout(300);
console.log('== REGRESSION: calculator must behave exactly as before ==');

ok('legacy globals still exposed', await p.evaluate(()=>['addIngredient','removeRow','calculateFormula','saveFormula','loadFormula','updateFormulaDropdown'].every(f=>typeof window[f]==='function')));

await p.click('#addIngredientBtn'); await p.click('#addIngredientBtn');
ok('Add Ingredient creates rows', (await p.locator('#formulaTable tbody tr').count())===3);

await p.click('#calculateBtn');
ok('empty table -> friendly error', /at least one ingredient/i.test(await p.locator('#messages').innerText()));
ok('empty table -> no Infinity', !/Infinity/.test(await p.evaluate(()=>document.getElementById('results').textContent)));

const fill=async(i,n,w,f,pr)=>{const r=p.locator('#formulaTable tbody tr').nth(i);
 await r.locator('[data-field=name]').fill(n); await r.locator('[data-field=weight]').fill(String(w));
 await r.locator('[data-field=family]').fill(f); if(pr!==undefined) await r.locator('[data-field=price]').fill(String(pr));};
await fill(0,'Hedione HC',40,'Floral',0.5);
await fill(1,'Iso E Super',55,'Woody',0.3);
await fill(2,'Ambroxan',0.05,'Amber',12);
await p.click('#calculateBtn'); await p.waitForTimeout(200);

const summary=await p.locator('#summary').innerText();
const plain=await p.evaluate(()=>document.getElementById('results').textContent);
ok('concentrate = 10.000 g', /10\.000 g/.test(summary));
ok('no NaN', !/NaN/.test(summary+plain));
ok('no Infinity', !/Infinity/.test(summary+plain));
ok('trace flagged as dilution', /dilution/i.test(plain));
ok('carrier reported', /Carrier\/alcohol/i.test(plain));
ok('percentages in results table', /%/.test(await p.locator('#resultsTableWrap').innerText()));
ok('cost shown', /\$/.test(summary));
const nums=await p.evaluate(()=>{const t=document.getElementById('results').textContent;
  const g=re=>{const m=t.match(re);return m?parseFloat(m[1]):null;};
  return {w:g(/Total weighed:\s+([\d.]+)/), c:g(/Carrier\/alcohol:\s+([\d.]+)/)};});
ok('weighed + carrier = 50 g', Math.abs(nums.w+nums.c-50)<0.0005);

// exact numbers must match the previous version
ok('Hedione scales to 4.208 g', /Hedione HC \(Floral\): 4\.208 g/.test(plain));
ok('Iso E scales to 5.786 g',  /Iso E Super \(Woody\): 5\.786 g/.test(plain));
ok('Ambroxan dosed as 0.053 g of 10% dilution', /Ambroxan \(Amber\): 0\.053 g of 10% dilution/.test(plain));
ok('cost total $3.90', /Material cost:\s+\$3\.90/.test(plain));

// division by zero + validation guards
await p.evaluate(()=>{window.confirm=()=>true;});
await p.click('#clearBtn'); await p.waitForTimeout(150);
await fill(0,'Zero',0,'x');
await p.click('#calculateBtn');
ok('all-zero weights -> error not Infinity', /at least one ingredient/i.test(await p.locator('#messages').innerText()));
await p.fill('#batchSize','');
await p.click('#calculateBtn');
ok('blank batch size -> validation error', /Batch size must be/i.test(await p.locator('#messages').innerText()));
await p.fill('#batchSize','50');

// legacy data written by the ORIGINAL version must still load
await p.evaluate(()=>{
  localStorage.setItem('formula_Legacy', JSON.stringify({batchSize:'100',concentration:'25',
    dilutionThreshold:'0.01',dilutionPercentage:'10',
    ingredients:[{name:'Vanillin',weight:'5',family:'Gourmand',price:'0.2'}]}));
  window.updateFormulaDropdown();
});
await p.selectOption('#savedFormulasDropdown','Legacy'); await p.waitForTimeout(250);
ok('legacy formula_<name> still loads', (await p.locator('#formulaTable tbody tr [data-field=name]').first().inputValue())==='Vanillin');
ok('legacy batch size restored', (await p.locator('#batchSize').inputValue())==='100');

// XSS
await p.evaluate(()=>{
  localStorage.setItem('formula_Evil', JSON.stringify({batchSize:'50',concentration:'20',
    dilutionThreshold:'0.01',dilutionPercentage:'10',
    ingredients:[{name:'"><img src=x onerror=window.__pwned=1>',weight:'10',family:'x',price:''}]}));
  window.updateFormulaDropdown();
});
await p.selectOption('#savedFormulasDropdown','Evil'); await p.waitForTimeout(300);
ok('no XSS from saved formula', !(await p.evaluate(()=>window.__pwned)));
ok('malicious name kept literal', (await p.locator('#formulaTable tbody tr [data-field=name]').first().inputValue()).includes('<img'));

console.log('page errors: '+(errs.length?'\n'+errs.join('\n'):'none'));
ok('no console/page errors', errs.length===0);
await b.close();
