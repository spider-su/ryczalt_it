const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const context={};vm.runInNewContext(fs.readFileSync(new URL("../../main/resources/static/js/it-calculator.js", "file://"+__filename),"utf8"),context);
const {DEFAULT,calculate,encode,decode}=context.ITCalculator;
test("shared reference scenario with qualifying employment and 150 PLN expenses",()=>{
 const r=calculate({...DEFAULT,leave:0,insurance:"employment",prior:"300000"});
 assert.equal(r.b2b.revenue,30000000n);assert.equal(r.b2b.cost,180000n);assert.equal(r.b2b.health,996696n);assert.equal(r.b2b.social,0n);
});
test("annual employment cap and progressive tax",()=>{const r=calculate({...DEFAULT,salary:"25000"}).employment;assert.equal(r.social,3917076n);assert.equal(r.annual,30000000n);assert.ok(r.tax>1080000n);});
test("equal employer cost and unpaid leave",()=>{const r=calculate({...DEFAULT,equal:true});assert.equal(r.b2b.revenue,r.employment.employer);assert.ok(calculate(DEFAULT).b2b.revenue<calculate({...DEFAULT,leave:0}).b2b.revenue);});
test("versioned share links reject invalid scenarios",()=>{assert.equal(decode(encode(DEFAULT)).rate,DEFAULT.rate);assert.equal(decode("#it-v1=bad"),null);assert.equal(calculate({...DEFAULT,leave:300}),null);});
