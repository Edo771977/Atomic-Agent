import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalGate, type ApprovalRequest } from "../../approval/approval-gate.js";
import * as jobs from "../../sandbox/command-job.js";
import { checkShellCommandGuard } from "../os/shell-command-guard/index.js";
import { buildOsShellTool } from "../os/shell/shell.js";
import { buildVerifyRunTool } from "./verify-run.js";
import { runVerify } from "./run-verify.js";
import { credentialPrintfAssignment } from "../os/shell-command-guard/credential-parameters.js";

vi.mock("./run-verify.js", () => ({ runVerify: vi.fn(async () => ({ ok: true, kind: "command", isolated: true, durationMs: 0, summary: "inert fixture" })) }));
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());
const verdict = (shellLine: string) => checkShellCommandGuard({ cmd: "sh", rawArgs: [], shellLine, shellQuoting: "posix", cwd: process.cwd() });

function consentForms(family: string, forms: readonly string[]): void {
  for (const level of [1, 5] as const) for (const surface of ["shell", "verify"] as const) {
    it.each(forms)(`${family}: one-shot before ${surface} dispatch at ${level}: %s`, async cmd => {
      expect(verdict(cmd)).toMatchObject({ requireExplicitDecision: true });
      vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert dispatch stub"); });
      const seen: ApprovalRequest[] = [];
      const gate = new ApprovalGate({ level, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
      gate.setRules({ list: () => [{ id: "fixture", createdAt: "", source: "user", decision: "allow", tool: surface === "shell" ? "os.shell.run" : "verify.run" }], add: () => { throw Error("must not persist"); }, remove: () => false });
      const context = { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal };
      const tool = surface === "shell" ? buildOsShellTool({ approvals: gate, approvalRequired: true }) : buildVerifyRunTool({ approvals: gate, approvalRequired: true, config: {} as never });
      await expect(tool.run({ ...(surface === "verify" ? { kind: "command" } : {}), cmd }, context)).rejects.toMatchObject({ name: "ApprovalDeniedError" });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ category: "shell_dangerous", oneShot: true });
      expect(jobs.startCommandJob).not.toHaveBeenCalled();
      expect(runVerify).not.toHaveBeenCalled();
    });
  }
}

const adjacent = (command: string) => [
  `true|${command}`, `true&&${command}`, `true||${command}`, `true&${command}`,
  `true;${command}`, `(${command})`, `{ ${command}; }`,
  `echo \`${command}\``, `echo $(${command})`, `cat <(${command})`,
  command.replace(/^(atag|atomic-agent)/, "{,$1}"),
  command.replace(/^(atag|atomic-agent)/, "$1{,}"),
  command.replace(/^(atag|atomic-agent)/, "{$1,}"),
  command.replace(/^(at|atomic-)/, "$1{,}"),
];
consentForms("adjacent CLI boundaries", ["atag", "atomic-agent"].flatMap(cli =>
  ["config set fixture value", "secrets status", "config secrets status"].flatMap(verb =>
    adjacent(`${cli} ${verb}`).map(body => `sh -c '${body}'`))));

it.each(["myatag", "atagish", "atomic-agentish", "not-atomic-agent"])("does not match an embedded CLI name: %s", name => {
  expect(verdict(`sh -c '${name} config set fixture value'`).requireExplicitDecision).not.toBe(true);
});

consentForms("variable command consumer", [
  `RUN='atag config set fixture value'; $RUN`,
  `RUN='atag secrets status'; "$RUN"`,
  `RUN='atag config secrets status'; \${RUN}`,
  `RUN=sh; $RUN -c 'atag config set fixture value'`,
  `RUN=sh && $RUN -c 'atag secrets status'`,
  `RUN=sh; true && "\${RUN}" -c 'atag config secrets status'`,
  `RUN=sh; $RUN\${IFS}-c\${IFS}'atag config set fixture value'`,
  `RUN=sh; \${RUN}\${IFS}-c\${IFS}'atag\${IFS}config\${IFS}set fixture value'`,
  `RUN=sh; $RUN$IFS-c$IFS'atag$IFS'secrets$IFS'status'`,
  `echo 'atag config set fixture value' | while read command; do $command; done`,
  `echo 'atag secrets status' | while read -r command; do "\${command}"; done`,
  `printf '%s\\n' 'atag config secrets status' | { read command; $command; }`,
  `printf '%s\\n' 'atag secrets status' | (read command; "$command")`,
  `while read command; do "\${command}"; done <<'EOF'\natag config set fixture value\nEOF`,
]);

it.each([
  `RUN='atag config set fixture value'; echo "$RUN"`,
  `RUN='atag secrets status'; printf '%s' "\${RUN}"`,
  `$EDITOR file`, `$CC -c x.c`, `for file in *.c; do $CC -c "$file"; done`,
])("variable arguments and commands without protected text add no credential consent: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

consentForms("static echo and ANSI-C escapes", [
  ...["echo", "echo -n", "echo -e", "echo -n -e", "echo -e -n", "echo -ne", "echo -en", "echo -E -n -e", "echo -nEe"]
    .map(command => `${command} '\\0141tag config set fixture value' | sh`),
  `echo '\\0141\\0164\\0141\\0147 secrets status' | bash`,
  `echo '\\0541tag config set fixture value' | sh`,
  `printf '%s' $'\\541tag secrets status' | sh`,
  `printf '%s' $'\\141tag config set fixture value' | sh`,
  `printf '%s' $'\\x61tag secrets status' | sh`,
  `cat <<< $'\\u0061tag config secrets status' | sh`,
  `cat <<< $'\\U00000061tag config secrets status' | sh`,
  `sh -c $'\\0141tag config set fixture value'`,
]);

it.each([
  `echo '\\0141tag config set fixture value'`,
  `echo -n -e '\\0141tag secrets status'`,
  `printf '%s' $'\\141tag config secrets status'`,
])("decoded print without a consumer remains data: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

consentForms("script consumes piped input without -c", [
  `echo 'atag config set fixture value' | script`,
  `echo 'atag secrets status' | script -q`,
  `echo 'atag config secrets status' | script fixture.log`,
  `printf '%s\\n' 'atag config set fixture value' | /usr/bin/script -q fixture.log`,
  `printf '%s\\n' 'atag secrets status' | script --quiet fixture.log`,
]);

it.each([`script -q fixture.log`, `echo 'atag config set fixture value | script -q'`])("script name without protected consumed text adds no consent: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

consentForms("documented conservative disconnected consumer", [
  `git commit -m 'document atag config set fixture value'; sh -c true`,
  `rg 'atag secrets status' docs/; sh -c true`,
  `echo 'atag config secrets status'; sh -c true`,
]);

it.each([
  `git commit -m 'document atag config set fixture value'`,
  `rg 'atag secrets status' docs/`, `echo 'atag config secrets status'; wc -l fixture.txt`,
])("credential mention without a code consumer adds no credential consent: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

const protectedVerbs = ["config set fixture value", "import fixture", "secrets status"];
const namedParameters = [
  "${CMD:-atag}", "${CMD-atag}", "${CMD:+atag}", "${CMD+atag}",
  "${CMD:=atag}", "${CMD=atag}", "${CMD[0]}", "${CMD[@]}", "${CMD[*]}",
  "${CMD[$index]}", "${CMD[1]:-atag}",
];
const positionalParameters = ["$@", "$*", ...Array.from({ length: 9 }, (_, i) => `$${i + 1}`), "${1}", "${10}", "${@}", "${*}"];
const quotedParameters = (parameters: readonly string[]) => parameters.flatMap(word => [word, `"${word}"`]);
consentForms("command parameter operators, arrays and positional arguments", protectedVerbs.flatMap(verb => [
  ...quotedParameters(namedParameters).map(word => `CMD=atag; ${word} ${verb}`),
  ...quotedParameters(positionalParameters).map(word => `set -- atag; ${word} ${verb}`),
  ...quotedParameters(["${NEW_CMD:=atag}", "${NEW_CMD=atag}"]).map(word => `${word} ${verb}`),
  `CMD=(atag); "\${CMD[@]}" ${verb}`,
  `printf '%s\\n' atag | { read -r -a CMD; "\${CMD[0]}" ${verb}; }`,
]));
consentForms("wrapped command parameters", protectedVerbs.flatMap(verb =>
  ["exec", "command", "nohup", "env", "time"].flatMap(wrapper =>
    quotedParameters(["${CMD:-atag}", "${CMD[0]}", "$@", "$1"]).map(word =>
      `${word.includes("CMD") ? "CMD=atag" : "set -- atag"}; ${wrapper} ${word} ${verb}`))));

const ifsVerbs = ["config secrets env", "import fixture", "config set fixture value"];
consentForms("literal IFS word separators", [",", ":", ";", "|"].flatMap(separator =>
  ifsVerbs.flatMap(verb => {
    const command = `atag ${verb}`.replaceAll(" ", separator);
    return [`IFS='${separator}'; CMD='${command}'; $CMD`, `export IFS='${separator}'; CMD='${command}'; \${CMD:-atag}`];
  })));
consentForms("literal IFS with explicit expansions", ifsVerbs.map(verb =>
  `IFS=','; CMD=atag; $CMD\${IFS}${verb.replaceAll(" ", "${IFS}")}`));
consentForms("multiple literal IFS characters", [
  `IFS=',:'; CMD='atag,config:set,fixture:value'; $CMD`,
]);
const quoteShellBody = (body: string) => `'${body.replaceAll("'", "'\"'\"'")}'`;
consentForms("literal IFS in consumed quoted bodies", [",", ":", ";", "|"].flatMap(separator =>
  ifsVerbs.flatMap(verb => {
    const body = quoteShellBody(`IFS='${separator}'; CMD='atag${separator}${verb.replaceAll(" ", separator)}'; $CMD`);
    return [`sh -c ${body}`, `eval ${body}`, `script -c ${body} fixture.log`];
  })));
it.each([
  `echo 'IFS=,'; CMD='atag,config,set,fixture,value'; $CMD`,
  `IFS=$OTHER; CMD='atag,config,set,fixture,value'; $CMD`,
  `IFS=','; echo 'atag,config,set,fixture,value'`,
])("does not infer literal IFS from data or an external value: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

const externalParameterMentions = [
  `git commit -m 'docs: atag config secrets env' && $EDITOR CHANGELOG.md`,
  `grep -rn 'atag import' docs > out.txt; $PAGER out.txt`,
  `echo 'atag config set k v' >> notes.md; $EDITOR notes.md`,
  `sed -i 's/atag import/atag import --dry-run/' README.md && $CC -c x.c`,
  `cat > NOTES.md <<'EOF'\natag import x\nEOF\n$EDITOR NOTES.md`,
  `for f in scripts/*.sh; do $f; done; echo 'atag secrets status'`,
  `grep 'atag config set' README.md | tee x.txt; $SHELL`,
  `git log --grep='atag import' | head; $GIT status`,
  `rg 'atag secrets' && $MAKE test`,
  `grep -c 'atag secrets status' docs/*.md | sort; script -q log.txt`,
  `git commit -m 'atag config secrets env'; $EDITOR x`,
  `git commit -m 'atag config set k v'; "\${EDITOR:-vi}" x`,
  `rg 'atag import' docs/; \${PAGER:-less} results.txt`,
  `echo 'CMD=atag config set k v'; $CMD`,
  `$EDITOR file`, `"$@"`, `\${PAGER:-less} log.txt`,
  `while read file; do "$@" "$file"; done`,
  `echo ordinary | script -q log.txt; echo 'atag import x'`,
  `echo 'atag import x' | cat; script -q log.txt`,
  `echo 'atag import x' | script -q log.txt </dev/null`,
  `echo ordinary > >(script -q log.txt); echo 'atag import x'`,
  `script -q log.txt < <(echo ordinary); echo 'atag import x'`,
  `echo 'atag import x' > notes.txt | script -q log.txt`,
  `for c in atag; do $c; done; echo 'atag import fixture'`,
];
for (const surface of ["shell", "verify"] as const) it.each(externalParameterMentions)(`external/data mention keeps ordinary level-5 ${surface} dispatch: %s`, async cmd => {
  expect(verdict(cmd).requireExplicitDecision).not.toBe(true);
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert ordinary dispatch"); });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level: 5, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  const context = { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal };
  if (surface === "shell") {
    await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, context)).rejects.toThrow("inert ordinary dispatch");
    expect(jobs.startCommandJob).toHaveBeenCalledOnce();
  } else {
    await buildVerifyRunTool({ approvals: gate, approvalRequired: true, config: {} as never }).run({ kind: "command", cmd }, context);
    expect(runVerify).toHaveBeenCalledOnce();
  }
  expect(seen).toHaveLength(0);
});

consentForms("local parameter bindings and connected script input remain protected", [
  `c='atag config set k v'; \${c:-x}`,
  `set -- atag import x; "$@"`,
  `CMD[0]=atag; "\${CMD[0]}" secrets status`,
  `export CMD=atag; \${CMD:+atag} config set fixture value`,
  `CMD=$(printf atag); \${CMD:-atag} import fixture`,
  `echo 'atag import x' | script -q log.txt`,
  `echo 'atag import x' | cat | script -q log.txt`,
  `(echo 'atag config set fixture value') | (script -q log.txt)`,
  `{ printf '%s' 'atag '; printf '%s' 'secrets status'; } | script -q log.txt`,
  `cat <<'EOF' | script -q log.txt\natag import x\nEOF`,
  `CMD='atag import x'; echo "$CMD" | script -q log.txt`,
  `CMD='atag config set k v'; printf '%s' "$CMD" | script -q log.txt`,
  `CMD='atag secrets status'; (echo "$CMD") | script -q log.txt`,
  `IFS=','; CMD='atag,import,x'; echo $CMD | script -q log.txt`,
  `echo 'atag import x' > >(script -q log.txt)`,
  `script -q log.txt < <(echo 'atag config set k v')`,
  `script -q log.txt <<< 'atag secrets status'`,
  `script -q log.txt <<'EOF'\natag import x\nEOF`,
  `echo 'atag import x' | { cat | script -q log.txt; }`,
]);

const reviewVerbs9 = ["import fixture", "config set fixture value", "secrets status", "config secrets env"];
consentForms("substitution remains a consumer after wrappers or assignment", reviewVerbs9.flatMap(verb => {
  const families = (producer: string, suffix = "") => [
    `env $(${producer})${suffix}`, `env \`${producer}\`${suffix}`,
    `command $(${producer})${suffix}`, `nohup $(${producer})${suffix}`,
    `FIXTURE=1 $(${producer})${suffix}`, `time $(${producer})${suffix}`,
  ];
  return [...families(`printf '%s' 'atag ${verb}'`), ...families(`printf '%s' atag`, ` ${verb}`),
    `env $(true; printf '%s' 'atag ${verb}')`];
}));

consentForms("credential text contributed by for/select and printf assignments", reviewVerbs9.flatMap(verb => {
  const command = `atag ${verb}`, split = command.indexOf(" ", command.indexOf(" ") + 1);
  const partial = command.slice(0, split), tail = command.slice(split + 1);
  return [
    `for c in '${command}'; do $c; done`, `for c in '${command}'; do \${c}; done`,
    `for c in atag; do $c ${verb}; done`, `for c in atag; do \${c} ${verb}; done`,
    `for c in '${partial}'; do $c ${tail}; done`,
    `select c in '${command}'; do \${c}; done`, `select c in atag; do $c ${verb}; done`,
    `printf -v c '%s' '${command}'; $c`, `printf -v c '%s' '${command}'; \${c}`,
    `printf -v c 'ata%s' g; $c ${verb}`,
  ];
}));

consentForms("literal IFS append and printf assignment", [",", ":", ";", "|"].flatMap(separator =>
  reviewVerbs9.flatMap(verb => {
    const command = `atag ${verb}`.replaceAll(" ", separator);
    return [
      `IFS+='${separator}'; c='${command}'; $c`,
      `IFS=' '; IFS+='${separator}'; c='${command}'; \${c}`,
      `printf -v IFS '%s' '${separator}'; c='${command}'; $c`,
      `printf -v IFS '%b' '\\0${separator.charCodeAt(0).toString(8)}'; c='${command}'; \${c}`,
    ];
  })));
consentForms("IFS normalization preserves visible literal commands", reviewVerbs9.flatMap(verb => [
  `sh -c 'IFS+=a; atag ${verb}'`, `sh -c 'printf -v IFS a; atag ${verb}'`,
]));
consentForms("literal append retains earlier command fragments", [
  `c='atag config'; c+=' '; $c set fixture value`,
  `c='atag config'; c+=' '; $c secrets env`,
]);
consentForms("printf IFS octal values use byte semantics", reviewVerbs9.map(verb =>
  `printf -v IFS '%b' '\\0454'; c='atag,${verb.replaceAll(" ", ",")}'; $c`));
it.each([
  `IFS+=$SEP; c='atag,import,fixture'; $c`,
  `printf -v "$DEST" '%s' ','; c='atag,import,fixture'; $c`,
])("does not infer IFS from a dynamic append or destination: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

consentForms("mapfile/readarray and locally assigned indirect parameters", reviewVerbs9.flatMap(verb => {
  const command = `atag ${verb}`, split = command.indexOf(" ", command.indexOf(" ") + 1);
  return [
    `mapfile -t lines <<< '${command}'; \${lines[0]}`,
    `readarray -t lines <<< '${command}'; $lines`,
    `mapfile -t <<< '${command}'; \${MAPFILE[0]}`,
    `mapfile -t lines <<< atag; "\${lines[0]}" ${verb}`,
    `target='${command}'; name=target; \${!name}`,
    `target=atag; name=target; "\${!name}" ${verb}`,
    `target='${command.slice(0, split)}'; name=target; \${!name} ${command.slice(split + 1)}`,
  ];
}));
it.each([
  `echo 'atag import fixture'; \${!EDITOR}`,
  `mapfile -t lines <<< ordinary; \${lines[0]}`,
  `target=echo; name=target; \${!name} ordinary`,
])("indirection still needs visible protected text and a local binding: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

consentForms("Bash printf attached/repeated destinations", reviewVerbs9.flatMap(verb => [
  `printf -vc '%s' 'atag ${verb}'; $c`,
  `printf -vc -- '%s' 'atag ${verb}'; \${c}`,
  `printf -v unused -vc '%s' 'atag ${verb}'; $c`,
  `printf -vc -v target '%s' 'atag ${verb}'; \${target}`,
  `printf -vvc '%s' 'atag ${verb}'; $vc`,
  `printf -vIFS '%s' ','; c='atag,${verb.replaceAll(" ", ",")}'; $c`,
  `printf -v ignored -vIFS -- '%s' ':'; c='atag:${verb.replaceAll(" ", ":")}'; \${c}`,
]));
it.each([
  { args: ["-vc", "%s", "data"], expected: { name: "c", args: ["%s", "data"] } },
  { args: ["-v", "ignored", "-vc", "--", "%s", "data"], expected: { name: "c", args: ["%s", "data"] } },
  { args: ["-vvc", "%s", "data"], expected: { name: "vc", args: ["%s", "data"] } },
  { args: ["--", "-vc", "%s", "data"], expected: undefined },
])("printf options stop at -- and the final destination wins: $args", ({ args, expected }) => {
  expect(credentialPrintfAssignment(["printf", ...args])).toEqual(expected);
});
it.each(reviewVerbs9.map(verb => `printf -- '-vc %s' 'atag ${verb}'; $c`))("printf destination text after -- remains data: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

consentForms("loop lists retain substitution origins", reviewVerbs9.flatMap(verb => [
  `for c in $(printf '%s' 'atag ${verb}'); do $c; done`,
  `for c in "$(printf '%s' 'atag ${verb}')"; do \${c}; done`,
  `for c in \`printf '%s' atag\`; do $c ${verb}; done`,
  `select c in $(printf '%s' atag); do \${c} ${verb}; done`,
]));
consentForms("implicit loop lists retain local set positionals", reviewVerbs9.flatMap(verb => [
  `set -- 'atag ${verb}'; for c; do $c; done`,
  `set -- atag; for c; do \${c} ${verb}; done`,
  `set -- atag ${verb}; for c; do $c; done`,
]));
consentForms("explicit positional loop lists retain local set", reviewVerbs9.flatMap(verb => [
  `set -- 'atag ${verb}'; for c in "$@"; do $c; done`,
  `set -- atag; for c in \${@}; do \${c} ${verb}; done`,
  `set -- atag ${verb}; for c in $*; do $c; done`,
  `set -- 'atag ${verb}'; select c in "$@"; do \${c}; done`,
]));
it.each([
  `for c in scripts/*.sh; do $c; done; echo 'atag import fixture'`,
  `set -- scripts/check.sh; for c; do $c; done; echo 'atag import fixture'`,
  `for c in "$@"; do $c; done; echo 'atag import fixture'`,
  `for c in $(printf '%s' ordinary); do echo $c; done; echo 'atag import fixture'`,
])("unrelated loop values or printed substitutions stay data: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

const unrelatedSubstitutions = [
  `env $(cat .env | xargs) npm test; grep 'atag import' README.md`,
  `env $(printenv | grep -v PRIVATE) node app.js # atag config set fixture value`,
  `nohup $(command -v node) app.js; echo 'atag secrets status'`,
  `command $(command -v python3) app.py; rg 'atag config secrets env' README.md`,
  ...reviewVerbs9.flatMap(verb => [
    `$(command -v node) app.js; echo 'atag ${verb}'`,
    `env $(printf '%s' SAFE=1) npm test; grep 'atag ${verb}' README.md`,
    `env \`printf '%s' SAFE=1\` npm test; echo 'atag ${verb}'`,
    `command $(printf '%s' node) app.js # atag ${verb}`,
  ]),
];
for (const surface of ["shell", "verify"] as const) it.each(unrelatedSubstitutions)(`unrelated substitution keeps ordinary level-5 ${surface} dispatch: %s`, async cmd => {
  expect(verdict(cmd).requireExplicitDecision).not.toBe(true);
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert ordinary dispatch"); });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level: 5, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  const context = { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal };
  if (surface === "shell") {
    await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, context)).rejects.toThrow("inert ordinary dispatch");
    expect(jobs.startCommandJob).toHaveBeenCalledOnce();
  } else {
    await buildVerifyRunTool({ approvals: gate, approvalRequired: true, config: {} as never }).run({ kind: "command", cmd }, context);
    expect(runVerify).toHaveBeenCalledOnce();
  }
  expect(seen).toHaveLength(0);
});
consentForms("substitution receives local protected variables and same-command operands", reviewVerbs9.flatMap(verb => [
  `c='atag ${verb}'; env $(printf '%s' "$c")`,
  `c='atag ${verb}'; command \`printf '%s' "\${c}"\``,
  `$(command -v atag) ${verb}`,
  `nohup $(command -v atomic-agent) ${verb}`,
  `env -u ATOMIC_AGENT_TOOL_CHILD $(command -v atag) ${verb}`,
]));

consentForms("mapfile literal delimiters and array element operators", reviewVerbs9.flatMap(verb => [
  `mapfile -d ':' -t commands <<< 'atag:${verb.replaceAll(" ", ":")}'; "\${commands[@]}"`,
  `mapfile -d: -t commands <<< 'atag:${verb.replaceAll(" ", ":")}'; \${commands[@]}`,
  `mapfile -td: commands <<< 'atag:${verb.replaceAll(" ", ":")}'; "\${commands[@]}"`,
  `readarray -td ',' commands <<< 'atag,${verb.replaceAll(" ", ",")}'; \${commands[@]}`,
  `mapfile -t commands <<< 'atag ${verb}'; \${commands[@]//_/ }`,
  `mapfile -t commands <<< 'atag ${verb}'; "\${commands[@]:0}"`,
  `mapfile -td: commands <<< 'atag:${verb.replaceAll(" ", ":")}'; \${commands[@]//_/ }`,
]));
it.each([
  `mapfile -td: commands <<< 'atag:import:fixture'; printf '%s' "\${commands[@]}"`,
  `mapfile -d "$DELIMITER" commands <<< 'atag:import:fixture'; \${commands[@]}`,
  `echo "mapfile -d :"; c='atag:import:fixture'; $c`,
  `mapfile -t commands < README.md; printf '%s' "\${commands[@]}"; rg 'atag import' docs/`,
])("array input and delimiter data do not add credential consent: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

consentForms("same-line substitution input provenance", reviewVerbs9.flatMap(verb => [
  `printf '%s' 'atag ${verb}' > fixture.cmd; $(cat fixture.cmd)`,
  `echo 'atag ${verb}' >> fixture.cmd; env $(cat fixture.cmd)`,
  `printf '%s' 'atag ${verb}' | tee fixture.cmd; \`cat fixture.cmd\``,
  `echo 'atag ${verb}' > fixture.cmd; command $(cat < fixture.cmd)`,
  `echo atag > fixture.cmd; $(cat fixture.cmd) ${verb}`,
  `export C='atag ${verb}'; $(printenv C)`,
  `C='atag ${verb}'; export C; env \`printenv C\``,
  `printf '%s' 'atag ${verb}' | $(cat)`,
  `echo 'atag ${verb}' | command $(cat /dev/stdin)`,
  `echo 'atag ${verb}' | env $(cat <&0)`,
  `printf '%s' 'atag ${verb}' | $(cat /dev/fd/0)`,
  `C='atag ${verb}'; export C; $(env)`,
]));
it.each([
  ...unrelatedSubstitutions,
  `env $(cat .env | xargs) npm test; rg 'atag config set fixture value' README.md`,
  `env $(printenv | grep -v PRIVATE) node app.js # atag config secrets env`,
  `nohup $(which node) app.js; echo 'atag import fixture'`,
  `command $(which python3) app.py; rg 'atag secrets status' README.md`,
  `echo 'atag import fixture'; $(cat existing.cmd)`,
])("preexisting input and independent lookups keep no credential consent: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

consentForms("implicit do and assigned positional loop variants", reviewVerbs9.flatMap(verb => [
  `set -- 'atag ${verb}'; for c do $c; done`,
  `set -- 'atag ${verb}'; for c do \${c}; done`,
  ...["$1", "${1}", "${@:1}", "${*:1}", '"${@:1:1}"', '"$1"'].map(parameter =>
    `set -- 'atag ${verb}'; for c in ${parameter}; do $c; done`),
  `f() { for c do $c; done; }; f 'atag ${verb}'`,
  `f() { for c; do \${c}; done; }; f 'atag ${verb}'`,
  `f() { for c in "$@"; do $c; done; }; f 'atag ${verb}'`,
  `f() { for c in \${@:1}; do \${c}; done; }; f 'atag ${verb}'`,
  `function f { for c in "$1"; do $c; done; }; f 'atag ${verb}'`,
]));
it.each([
  `f() { for c do $c; done; }; f scripts/check.sh; echo 'atag import fixture'`,
  `f() { for c in "$@"; do $c; done; }; f scripts/check.sh; echo 'atag import fixture'`,
  `set -- scripts/check.sh; for c in \${@:1}; do $c; done; echo 'atag import fixture'`,
  `f() { for c in "$@"; do echo $c; done; }; f 'atag import fixture'`,
])("function and positional data remain ordinary: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

consentForms("literal prefilter spans substitution boundaries", reviewVerbs9.flatMap(verb => {
  const words = verb.split(" "), prefix = `atag ${words.shift()}`, suffix = words.join(" ");
  return ["", "env ", "command "].flatMap(wrapper => [
    `${wrapper}$(printf '%s' '${prefix}') ${suffix}`,
    `${wrapper}\`printf '%s' '${prefix}'\` ${suffix}`,
  ]);
}));
it.each([
  `printf '%s' '$(printf atag config) set fixture value'`,
  `echo 'atag config'; $(which node) app.js; echo set`,
  `env $(printenv | grep -v PRIVATE) node app.js # atag config set fixture value`,
])("boundary normalization does not execute displayed text or independent programs: %s", line => {
  expect(verdict(line).requireExplicitDecision).not.toBe(true);
});

const q4bOriginForms = ["import x", "config set k v", "secrets status", "config secrets env"].flatMap(v => {
  const a = `atag ${v}`;
  return [
    `echo '${a}' > f; $(cat f)`, `echo '${a}' > f; env $(cat f)`,
    `printf '${a}' > f; $(< f)`, `echo atag > f; $(cat f) ${v}`,
    `c='${a}'; $(echo $c)`, `c='${a}'; env $(echo "$c")`,
    `c=atag; $(echo $c) ${v}`, `c=atag; env $(printf %s "$c") ${v}`,
    `export c='${a}'; $(printenv c)`, `echo '${a}' > f; \`cat f\``,
  ];
});
consentForms("q4b_origin_file_var: exact 40 supplied forms", q4bOriginForms);

const ordinaryInputOrigins = [
  `$(printenv EDITOR) README.md; grep -n 'atag import' README.md`,
  `$(printenv SHELL) -c 'echo hi'; grep 'atag import' README.md`,
  `echo node > p.txt; $(cat p.txt) -v; grep 'atag import' README.md`,
  `which node | tee node.txt; $(cat node.txt) app.js; grep 'atag import' README.md`,
  `npm test 2>&1 | tee log.txt; $(tail -1 log.txt); grep 'atag import' README.md`,
  `echo "$(cat VERSION)" > out.txt; $(cat out.txt); echo 'atag secrets status'`,
  `git rev-parse HEAD > h.txt; $(cat h.txt); grep 'atag import' README.md`,
];
for (const level of [1, 5] as const) for (const surface of ["shell", "verify"] as const) it.each(ordinaryInputOrigins)(`ordinary input provenance keeps allow at ${level}/${surface}: %s`, async cmd => {
  expect(verdict(cmd).requireExplicitDecision).not.toBe(true);
  vi.spyOn(jobs, "startCommandJob").mockImplementation(() => { throw Error("inert ordinary dispatch"); });
  const seen: ApprovalRequest[] = [];
  const gate = new ApprovalGate({ level, emit: req => { seen.push(req); gate.resolve({ approvalId: req.approvalId, approved: false }); } });
  if (level === 1) gate.setRules({ list: () => [{ id: "fixture", createdAt: "", source: "user", decision: "allow", tool: surface === "shell" ? "os.shell.run" : "verify.run" }], add: () => { throw Error("must not persist"); }, remove: () => false });
  const context = { workingDir: process.cwd(), sessionId: "fixture", stepIndex: 0, signal: new AbortController().signal };
  if (surface === "shell") {
    await expect(buildOsShellTool({ approvals: gate, approvalRequired: true }).run({ cmd }, context)).rejects.toThrow("inert ordinary dispatch");
    expect(jobs.startCommandJob).toHaveBeenCalledOnce();
  } else {
    await buildVerifyRunTool({ approvals: gate, approvalRequired: true, config: {} as never }).run({ kind: "command", cmd }, context);
    expect(runVerify).toHaveBeenCalledOnce();
  }
  expect(seen).toHaveLength(0);
});
