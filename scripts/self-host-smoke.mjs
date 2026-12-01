// Real Docker gate. Every mutable resource is uniquely named and ownership-checked.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const option = (name, fallback) => { const i = process.argv.indexOf(name); return i < 0 ? fallback : process.argv[i + 1]; };
const image = option("--image", "atomic-agent:w411-smoke");
const output = resolve(option("--output", mkdtempSync(join(tmpdir(), "w411-evidence-"))));
mkdirSync(output, { recursive: true });
const token = randomUUID();
const prefix = "w411-" + token.slice(0, 12);
const label = "atomic.w411.smoke=" + token;
const containers = [];
const volumes = [];
const fixtureDirs = [];
const report = { image, checks: [], cleanup: [], platform: process.platform };
function docker(args, { input, accept = [0], timeout = 60_000 } = {}) {
  const r = spawnSync("docker", args, { cwd: root, encoding: "utf8", input, timeout, maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  assert.ok(accept.includes(r.status), `docker ${args[0]} failed (${r.status}): ${r.stderr?.slice(-2500)}`);
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const json = (args) => JSON.parse(docker(args).out);
function owned(kind, name) {
  assert.ok(name.startsWith(prefix), "cleanup target outside this gate");
  const r = docker([kind, "inspect", name], { accept: [0, 1] });
  if (r.code !== 0) return false;
  const item = JSON.parse(r.out)[0];
  const labels = kind === "container" ? item.Config.Labels : item.Labels;
  assert.equal(labels?.["atomic.w411.smoke"], token, "cleanup refuses foreign resource");
  return true;
}
function container(name, args) {
  containers.push(name);
  return docker(["run", "--name", name, "--label", label, ...args]);
}
function volume(suffix) {
  const name = prefix + "-" + suffix;
  docker(["volume", "create", "--label", label, name]);
  volumes.push(name);
  assert.ok(owned("volume", name));
  return name;
}
const exec = (name, source, input) => docker(["exec", ...(input === undefined ? [] : ["-i"]), name,
  "node", "--input-type=module", "-e", source], { input });
async function check(name, run) {
  const start = Date.now();
  await run();
  report.checks.push({ name, passed: true, elapsedMs: Date.now() - start });
  process.stdout.write(`PASS ${name}\n`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function healthy(name) {
  const deadline = Date.now() + 40_000;
  while (Date.now() < deadline) {
    const r = docker(["exec", name, "node", "-e", "fetch('http://127.0.0.1:8787/health?llama=0').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"], { accept: [0, 1], timeout: 5000 });
    if (r.code === 0) return;
    await sleep(250);
  }
  throw new Error("runtime health timed out (logs deliberately excluded from failure output)");
}
const defaultArgs = ["serve", "--host", "0.0.0.0", "--port", "8787", "--cwd", "/work", "--api-key-file", "/data/serve-api.key", "--no-parent-exit"];
try {
  await check(process.argv.includes("--skip-build") ? "explicit reuse of built image" : "real image build", () => {
    if (process.argv.includes("--skip-build")) { report.buildReused = true; return; }
    const args = ["build", "--tag", image];
    const ca = option("--build-ca", null);
    if (ca) args.push("--secret", "id=npm_ca,src=" + resolve(ca));
    const r = docker([...args, "."], { timeout: 600_000 });
    writeFileSync(join(output, "build.log"), r.out + r.err);
  });
  report.imageId = json(["image", "inspect", image])[0].Id;
  await check("actual filtered context excludes state and credentials", () => {
    const fixtures = [join(root, "src", "w411-context-" + token), join(root, ".w411-context-" + token)];
    for (const dir of fixtures) {
      assert.ok(!existsSync(dir)); mkdirSync(dir); fixtureDirs.push(dir);
      for (const file of ["serve-api.key", "http-tokens.json", "config.json", "sessions.sqlite", ".env"]) writeFileSync(join(dir, file), "W411-INERT-SECRET-SENTINEL");
    }
    const context = join(output, "context");
    docker(["build", "--target", "context-audit", "--output", "type=local,dest=" + context, "."], { timeout: 120_000 });
    const files = [];
    function walk(dir) { for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name); if (e.isDirectory()) walk(p); else files.push(relative(join(context, "context"), p).split(sep).join("/"));
    } }
    walk(join(context, "context"));
    assert.ok(files.includes("package-lock.json"));
    assert.ok(files.includes("scripts/self-host-key.mjs"));
    assert.ok(!files.some((f) => /(^|\/)(\.git|\.env(?:\..*)?|serve-api\.key|http-tokens\.json|config\.json|node_modules)(\/|$)|\.sqlite/.test(f)));
    report.contextFiles = files.length;
    for (const dir of fixtures) {
      assert.ok(resolve(dir).startsWith(resolve(root) + sep) && dir.endsWith(token), "fixture cleanup target mismatch");
      rmSync(dir, { recursive: true });
    }
  });
  const data = volume("data"), work = volume("work");
  const mounts = ["--mount", `type=volume,source=${data},target=/data`, "--mount", `type=volume,source=${work},target=/work`];
  await check("inert offline fixture with real SQLite state", () => {
    const source = `import fs from 'node:fs'; import {USER_CONFIG_DEFAULTS} from '/app/dist/config/config-schema.js';
      import {SessionStore} from '/app/dist/session/session-store.js'; import {createEmptySessionState} from '/app/dist/session/session-state.js';
      if(fs.existsSync('/data/serve-api.key'))throw new Error('owner key was baked into image');const c=structuredClone(USER_CONFIG_DEFAULTS);c.localModels.mode='external';c.localModels.url='http://127.0.0.1:9';c.network.offline=true;c.browser={...c.browser,enabled:false};c.tasks={...c.tasks,enabled:false};c.analytics={...c.analytics,enabled:true};
      for(const v of Object.values(c.memory))if(v&&typeof v==='object'&&'enabled'in v)v.enabled=false;
      fs.writeFileSync('/data/config.json',JSON.stringify(c),{mode:0o600});fs.writeFileSync('/work/retained.txt','w411-persistent');
      const store=new SessionStore();store.save({...createEmptySessionState({id:'w411-inert',workingDir:'/work'}),status:'completed',turns:[{kind:'user',text:'inert retained chat',at:1}]});store.close();`;
    container(prefix + "-init", ["--network", "none", ...mounts, "--entrypoint", "node", image, "--input-type=module", "-e", source]);
  });
  const name = prefix + "-runtime";
  await check("network-disabled runtime boots with UID/tools/auth and protected key", async () => {
    container(name, ["-d", "--network", "none", "--health-interval=1s", "--health-start-period=0s", ...mounts,
      "--mount", `type=bind,source=${join(root, "scripts/net-intercept-preload.mjs")},target=/test/net.mjs,readonly`,
      "-e", "ATOMIC_AGENT_OFFLINE=1", "-e", "ATOMIC_AGENT_NET_INTERCEPT_LOG=/data/egress.ndjson", "-e", "NODE_OPTIONS=--import=/test/net.mjs", image]);
    await healthy(name);
    report.runtime = JSON.parse(exec(name, `import fs from 'node:fs';import{execFileSync}from'node:child_process';import assert from'node:assert/strict';const pkg=JSON.parse(fs.readFileSync('/app/package.json','utf8'));assert.equal(process.version,'v'+pkg.volta.node);console.log(JSON.stringify({node:process.version,uid:process.getuid(),packages:execFileSync('dpkg-query',['-W','ca-certificates','git','ripgrep','tini'],{encoding:'utf8'})}));`).out);
    const info = json(["container", "inspect", name])[0];
    assert.equal(info.HostConfig.NetworkMode, "none");
    assert.ok(!info.Mounts.some((m) => /docker\.sock/.test(m.Destination)));
    assert.ok(!info.Config.Env.some((e) => e.startsWith("ATOMIC_AGENT_API_KEY=")));
    exec(name, `import assert from 'node:assert/strict';import fs from 'node:fs';import{execFileSync}from'node:child_process';
      assert.notEqual(process.getuid(),0);assert.equal(fs.readFileSync('/proc/1/comm','utf8').trim(),'tini');
      execFileSync('git',['--version']);execFileSync('rg',['--version']);
      const stat=fs.lstatSync('/data/serve-api.key');assert.equal(stat.mode&0o777,0o600);assert.equal(stat.uid,process.getuid());assert.equal(stat.nlink,1);
      assert(!fs.existsSync('/run/secrets/npm_ca'));assert(!process.env.ATOMIC_AGENT_API_KEY);
      const key=fs.readFileSync('/data/serve-api.key','utf8').trim();assert(key.length>=16);
      assert.equal((await fetch('http://127.0.0.1:8787/api/capabilities')).status,401);
      assert.equal((await fetch('http://127.0.0.1:8787/api/capabilities',{headers:{authorization:'Bearer '+key}})).status,200);
      assert.equal((await fetch('http://127.0.0.1:8787/health?llama=0')).status,200);`);
  });
  await check("configured Docker healthcheck reports healthy without a model", async () => {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      if (json(["container", "inspect", name])[0].State.Health.Status === "healthy") return;
      await sleep(250);
    }
    throw new Error("configured Docker healthcheck did not become healthy");
  });
  await check("existing named-token roles and revocation keep their scopes", () => {
    exec(name, `import assert from'node:assert/strict';import{addHttpToken,removeHttpToken}from'/app/dist/http/http-token-store.js';
      for(const role of ['viewer','member','operator','admin']){
        const made=addHttpToken('/data','w411-'+role,role);assert.equal(made.ok,true);
        const headers={authorization:'Bearer '+made.token};
        assert.equal((await fetch('http://127.0.0.1:8787/api/capabilities',{headers})).status,200);
        assert.equal((await fetch('http://127.0.0.1:8787/api/config',{headers})).status,role==='admin'?200:403);
        assert.equal(removeHttpToken('/data','w411-'+role).ok,true);
        assert.equal((await fetch('http://127.0.0.1:8787/api/capabilities',{headers})).status,401);
      }`);
  });
  const fingerprint = () => exec(name, `import fs from 'node:fs';import{createHash}from'node:crypto';console.log(createHash('sha256').update(fs.readFileSync('/data/serve-api.key')).digest('hex'));`).out.trim();
  const keyBefore = fingerprint();
  await check("tini adopts and reaps a real orphan", async () => {
    exec(name, `import fs from 'node:fs';import{spawn}from'node:child_process';const c=spawn(process.execPath,['-e','setTimeout(()=>process.exit(0),100)'],{detached:true,stdio:'ignore'});fs.writeFileSync('/work/reap-pid',String(c.pid));c.unref();`);
    await sleep(500);
    exec(name, `import fs from'node:fs';import assert from'node:assert/strict';assert(!fs.existsSync('/proc/'+fs.readFileSync('/work/reap-pid','utf8')));`);
  });
  await check("SIGTERM exits cleanly and restart retains key/work/chat", async () => {
    docker(["stop", "--time", "30", name], { timeout: 40_000 });
    assert.equal(json(["container", "inspect", name])[0].State.ExitCode, 0);
    assert.match(docker(["logs", name]).err, /SIGTERM received/);
    docker(["start", name]); await healthy(name); assert.equal(fingerprint(), keyBefore);
    exec(name, `import fs from'node:fs';import assert from'node:assert/strict';import{SessionStore}from'/app/dist/session/session-store.js';assert.equal(fs.readFileSync('/work/retained.txt','utf8'),'w411-persistent');const s=new SessionStore();assert.equal(s.load('w411-inert').turns[0].text,'inert retained chat');s.close();`);
  });
  await check("no owner value in logs/metadata and no outbound attempt", () => {
    const logs = docker(["logs", name]);
    const metadata = docker(["container", "inspect", name]).out;
    exec(name, `import fs from'node:fs';import assert from'node:assert/strict';let input='';for await(const c of process.stdin)input+=c;const key=fs.readFileSync('/data/serve-api.key','utf8').trim();assert(!input.includes(key));let checked=false;for(const pid of fs.readFileSync('/proc/1/task/1/children','utf8').trim().split(' ').filter(Boolean)){const cmd=fs.readFileSync('/proc/'+pid+'/cmdline','utf8');const args=cmd.split(String.fromCharCode(0));if(args[1]==='/app/dist/cli/index.js'&&args[2]==='serve'){assert(!cmd.includes(key));assert(!fs.readFileSync('/proc/'+pid+'/environ','utf8').includes(key));checked=true;}}assert(checked,'serve process not found under tini');assert(!fs.existsSync('/data/egress.ndjson')||fs.readFileSync('/data/egress.ndjson','utf8')==='');`, logs.out + logs.err + metadata);
  });
  await check("shim refusal precedes key access or state initialization and preserves markers", () => {
    const audit = join(output, "admission-preload.mjs");
    writeFileSync(audit, `import fs from 'node:fs';import{syncBuiltinESMExports}from'node:module';
      const events=[];const before=process.env.ATOMIC_AGENT_TOOL_CHILD??null;
      const originalList=fs.readdirSync.bind(fs);
      for(const name of ['existsSync','accessSync','statSync','lstatSync','readFileSync','openSync','writeFileSync','appendFileSync','mkdirSync','renameSync','unlinkSync','rmSync']){
        const original=fs[name];fs[name]=function(...args){const p=args[0] instanceof URL?args[0].pathname:String(args[0]);if(p==='/data'||p.startsWith('/data/'))events.push({operation:name,path:p});return original.apply(this,args);};
      }
      syncBuiltinESMExports();
      process.on('exit',()=>process.stdout.write('W411_ADMISSION '+JSON.stringify({before,after:process.env.ATOMIC_AGENT_TOOL_CHILD??null,events,files:originalList('/data')})+String.fromCharCode(10)));
    `);
    for (const marker of [undefined, "1", "0", ""]) {
      const args = marker === undefined ? [...defaultArgs, "--w411-unknown"] : defaultArgs;
      const env = marker === undefined ? [] : ["-e", "ATOMIC_AGENT_TOOL_CHILD=" + marker];
      const command = 'printf inert > /data/existing-sentinel; set +e; /app/scripts/self-host-entrypoint.sh "$@"; result=$?; test "$result" -ne 0 && test ! -e /data/serve-api.key && test "$(cat /data/existing-sentinel)" = inert';
      const result = container(prefix + "-negative-" + containers.length, ["--network", "none", "--tmpfs", "/data:uid=1000,gid=1000,mode=0700", "--tmpfs", "/work:uid=1000,gid=1000,mode=0700", ...env,
        "--mount", `type=bind,source=${audit},target=/test/admission.mjs,readonly`, "-e", "NODE_OPTIONS=--import=/test/admission.mjs",
        "--entrypoint", "sh", image, "-c", command, "sh", ...args]);
      const records = result.out.split("\n").filter((line) => line.startsWith("W411_ADMISSION ")).map((line) => JSON.parse(line.slice(15)));
      assert.ok(records.length > 0);
      for (const record of records) {
        assert.equal(record.before, marker ?? null); assert.equal(record.after, marker ?? null);
        assert.deepEqual(record.files, ["existing-sentinel"]);
        if (marker !== undefined) assert.deepEqual(record.events, [], "marked shim touched state before refusal");
        else assert.ok(!record.events.some((event) => event.path === "/data/serve-api.key" || /write|append|mkdir|rename|unlink|rmSync/.test(event.operation)), "unknown option had state/key effects");
      }
    }
    const result = docker(["exec", "-e", "ATOMIC_AGENT_TOOL_CHILD=1", name, "atag", "http", "tokens", "list"], { accept: [1] });
    assert.match(result.err, /unavailable.*tool child/);
  });
  await check("published socket binds host loopback only", async () => {
    docker(["stop", "--time", "30", name], { timeout: 40_000 });
    const published = prefix + "-published";
    container(published, ["-d", "--network", "bridge", ...mounts, "-e", "ATOMIC_AGENT_OFFLINE=1", "-p", "127.0.0.1::8787", image]);
    await healthy(published);
    const binding = json(["container", "inspect", published])[0].NetworkSettings.Ports["8787/tcp"];
    assert.equal(binding.length, 1); assert.equal(binding[0].HostIp, "127.0.0.1");
    const response = await fetch(`http://127.0.0.1:${binding[0].HostPort}/health?llama=0`);
    assert.equal(response.status, 200);
  });
} catch (error) {
  report.error = error.message;
  process.exitCode = 1;
} finally {
  for (const dir of fixtureDirs) {
    assert.ok(resolve(dir).startsWith(resolve(root) + sep) && dir.endsWith(token), "fixture cleanup target mismatch");
    if (existsSync(dir)) rmSync(dir, { recursive: true });
  }
  for (const name of containers.reverse()) {
    try { if (owned("container", name)) { docker(["container", "rm", "--force", "--volumes", name]); report.cleanup.push(name); } }
    catch (error) { report.cleanup.push({ name, error: error.message }); process.exitCode = 1; }
  }
  for (const name of volumes.reverse()) {
    try { if (owned("volume", name)) { docker(["volume", "rm", name]); report.cleanup.push(name); } }
    catch (error) { report.cleanup.push({ name, error: error.message }); process.exitCode = 1; }
  }
  // Exported context is deliberately retained under the requested evidence dir.
  writeFileSync(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
  process.stdout.write(`Evidence: ${join(output, "report.json")}\n`);
  if (report.error) process.stderr.write(report.error + "\n");
}
